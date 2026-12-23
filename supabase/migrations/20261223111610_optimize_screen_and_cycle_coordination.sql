-- Keep immediate timer transitions when a screen is read. The existing cron calls
-- also perform the periodic reconciliation of older rows across all lots.

create function laundry_private.cycle_machine_unavailable(d jsonb, machine_id text) returns boolean
language sql stable set search_path = '' as $$
 select not exists(select 1 from jsonb_array_elements(d->'machines') m
   where m->>'id'=machine_id and coalesce(m->>'active','true')='true')
 or exists(select 1 from jsonb_array_elements(d->'tickets') t
   where t->>'machineId'=machine_id and t->>'blocking'='true' and t->>'status'<>'closed');
$$;

create function laundry_private.elapsed_wash_task_ids(d jsonb) returns text[]
language sql stable set search_path = '' as $$
 select coalesce(array_agg(t->>'id'),array[]::text[]) from jsonb_array_elements(d->'tasks') t
 where t->>'status'='pending' and coalesce(t->'sessions','[]')='[]'::jsonb
 and jsonb_array_length(coalesce(t->'items','[]'))>0
 and exists(select 1 from jsonb_array_elements(d->'types') typ
   where typ->>'id'=t->>'typeId' and typ->>'mode'='machine' and typ->>'machineKind' in ('water','decon','dry'))
 and not exists(select 1 from jsonb_array_elements(t->'items') i where not exists(
   select 1 from public.laundry_wash_items wi join public.laundry_wash_batches wb on wb.id=wi.batch_id
   where wi.lot_id=(i->>'lotId')::bigint and wi.code=i->>'code' and wb.state='estimated'));
$$;

create function laundry_private.elapsed_dry_task_ids(d jsonb) returns text[]
language sql stable set search_path = '' as $$
 select coalesce(array_agg(t->>'id'),array[]::text[]) from jsonb_array_elements(d->'tasks') t
 where t->>'status'='pending' and coalesce(t->'sessions','[]')='[]'::jsonb
 and jsonb_array_length(coalesce(t->'items','[]'))>0
 and exists(select 1 from jsonb_array_elements(d->'types') typ
   where typ->>'id'=t->>'typeId' and typ->>'mode'='machine' and typ->>'machineKind'='dryer')
 and not exists(select 1 from jsonb_array_elements(t->'items') i where not exists(
   select 1 from public.laundry_wash_items wi join public.laundry_dry_cycles dc on dc.wash_batch_id=wi.batch_id
   where wi.lot_id=(i->>'lotId')::bigint and wi.code=i->>'code' and dc.state='estimated'));
$$;

create function laundry_private.changed_wash_cart_capacities(d jsonb)
returns table(id uuid, capacity integer, state text)
language sql stable set search_path = '' as $$
 select pending.id,pending.new_capacity,
   case when pending.quantity>=pending.new_capacity then 'ready' else 'gathering' end
 from (
   select wb.id,wb.capacity as old_capacity,count(i.code) as quantity,
     laundry_private.machine_load_capacity(machine,array_agg(i.code) filter(where i.code is not null)) as new_capacity
   from public.laundry_wash_batches wb
   join jsonb_array_elements(d->'machines') machine on machine->>'id'=wb.machine_id
   left join public.laundry_wash_items i on i.batch_id=wb.id
   where wb.archived_at is null and wb.started_at is null and wb.load_group_id is null
     and wb.state in ('gathering','ready')
   group by wb.id,wb.capacity,machine
 ) pending
 where pending.new_capacity>0 and pending.old_capacity is distinct from pending.new_capacity;
$$;

revoke all on function laundry_private.cycle_machine_unavailable(jsonb,text),
 laundry_private.elapsed_wash_task_ids(jsonb), laundry_private.elapsed_dry_task_ids(jsonb),
 laundry_private.changed_wash_cart_capacities(jsonb) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION laundry_private.dry_sync_product_phases(p_lot_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare l record; next_rows jsonb; changed boolean:=false;
begin
 for l in select ll.* from public.laundry_lots ll where (p_lot_id is null or ll.id=p_lot_id) and exists(select 1 from public.laundry_wash_items i join public.laundry_wash_batches b on b.id=i.batch_id where i.lot_id=ll.id and b.requires_drying) for update loop
  select jsonb_agg(case when b.id is null or not b.requires_drying or r->>'state' in ('Uscito','Dismesso') then r
   when b.state<>'estimated' then (r-'dryCycleId')||jsonb_build_object('requiresDrying',true,'dryState','waiting_wash')
   when c.id is null then (r-'dryCycleId')||jsonb_build_object('requiresDrying',true,'dryState','pending')
   else r||jsonb_build_object('requiresDrying',true,'dryState',case when c.state='estimated' then 'done' else c.state end,'dryCycleId',c.id) end order by n)
  into next_rows from jsonb_array_elements(l.data->'rows') with ordinality x(r,n)
  left join public.laundry_wash_items wi on wi.lot_id=l.id and wi.code=r->>'code'
  left join public.laundry_wash_batches b on b.id=wi.batch_id
  left join public.laundry_dry_cycles c on c.wash_batch_id=b.id;
  if next_rows is distinct from l.data->'rows' then update public.laundry_lots set data=jsonb_set(data,'{rows}',next_rows) where id=l.id;changed:=true;end if;
 end loop;
 if changed then update public.laundry_meta set revision=revision+1 where id;end if;
end $function$;

revoke all on function laundry_private.dry_sync_product_phases(bigint) from public,anon,authenticated;

create or replace function laundry_private.dry_sync_product_phases() returns void
language plpgsql security definer set search_path = '' as $$
begin
 perform laundry_private.dry_sync_product_phases(null::bigint);
end $$;

CREATE OR REPLACE FUNCTION laundry_private.wash_batch_tick(reconcile_all boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d jsonb; old_d jsonb; b public.laundry_wash_batches; l jsonb; row_item jsonb; codes text[]; changed boolean:=false; completed_ids text[]; lid bigint; affected_lots bigint[]:=array[]::bigint[];
begin
 if not reconcile_all then
  -- Inspect committed state without queueing behind a transaction that owns the write lock.
  select data into d from public.laundry_production where id;
  if not exists(
   select 1 from public.laundry_wash_batches x where x.state='running' and
   (x.expected_end is null or x.expected_end<=now() or laundry_private.cycle_machine_unavailable(d,x.machine_id))
  ) and cardinality(laundry_private.elapsed_wash_task_ids(d))=0 then
   return;
  end if;
 end if;
 perform 1 from public.laundry_meta where id for update;
 select data into d from public.laundry_production where id for update; old_d:=d;
 for b in select * from public.laundry_wash_batches where state='running'
  and (expected_end is null or expected_end<=now() or laundry_private.cycle_machine_unavailable(d,machine_id))
  order by created_at for update loop
  if laundry_private.cycle_machine_unavailable(d,b.machine_id) then
   update public.laundry_wash_batches set state='blocked',events=events||jsonb_build_array(jsonb_build_object('at',now(),'action','blocked_by_ticket')) where id=b.id;
   affected_lots:=array_append(affected_lots,b.lot_id);
   continue;
  end if;
  if b.expected_end>now() then continue;end if;
  update public.laundry_wash_batches set state='estimated' where id=b.id;
  select data into l from public.laundry_lots where id=b.lot_id for update;
  select array_agg(code) into codes from public.laundry_wash_items where batch_id=b.id;
  for row_item in select value from jsonb_array_elements(l->'rows') where value->>'code'=any(codes) loop
   if row_item->>'state' not in ('Uscito','Dismesso') and coalesce(row_item->>'washed','false')<>'true' then
    update public.laundry_products set data=jsonb_set(data,'{wash}',to_jsonb(coalesce((data->>'wash')::integer,0)+1)) where id=row_item->>'code';
   end if;
  end loop;
  l:=jsonb_set(l,'{rows}',(select coalesce(jsonb_agg(case when r->>'code'=any(codes) and r->>'state' not in ('Uscito','Dismesso') then r||jsonb_build_object('state','In lavorazione','washed',true,'completed',false,'washBatchState','estimated','requiresFolding',true,'washBatchId',b.id,'washCompletionSource','program_estimate') else r end order by n),'[]'::jsonb) from jsonb_array_elements(l->'rows') with ordinality a(r,n)));
  l:=jsonb_set(l,'{events}',coalesce(l->'events','[]')||jsonb_build_array(jsonb_build_object('time',to_char(now() at time zone 'Europe/Rome','DD/MM/YYYY, HH24:MI:SS'),'action','Fine ciclo prevista · '||b.program_name||' · '||b.machine_name,'code','','actor','Sistema · durata programma')));
  update public.laundry_lots set data=l where id=b.lot_id;
  update public.laundry_wash_batches set state='estimated',events=events||jsonb_build_array(jsonb_build_object('at',now(),'action','expected_cycle_end')) where id=b.id;
  affected_lots:=array_append(affected_lots,b.lot_id);
  changed:=true;
 end loop;
 -- An acquisition that also advances a different lot needs the full response.
 if nullif(current_setting('laundry.entry_response_lot',true),'') is not null
  and exists(select from unnest(affected_lots) x(lot_id)
    where x.lot_id::text<>current_setting('laundry.entry_response_lot',true)) then
  perform set_config('laundry.entry_response_full','on',true);
 end if;
 -- Reconcile only unstarted wash tasks fully covered by these new, elapsed batches.
 completed_ids:=laundry_private.elapsed_wash_task_ids(d);
 if cardinality(completed_ids)>0 then
  d:=jsonb_set(d,'{tasks}',(select jsonb_agg(case when t->>'id'=any(completed_ids) then t||jsonb_build_object('status','completed','completedAt',now(),'completionSource','machine_program_estimate','events',coalesce(t->'events','[]')||jsonb_build_array(jsonb_build_object('at',now(),'action','wash_batches_elapsed'))) else t end order by n) from jsonb_array_elements(d->'tasks') with ordinality a(t,n)));
  if jsonb_typeof(d->'plan')='object' then
   d:=jsonb_set(d,'{plan,allocations}',(select coalesce(jsonb_agg(a),'[]') from jsonb_array_elements(d#>'{plan,allocations}') a where not(a->>'taskId'=any(completed_ids))));
   d:=jsonb_set(d,'{plan,issues}',(select coalesce(jsonb_agg(a),'[]') from jsonb_array_elements(d#>'{plan,issues}') a where not(a->>'taskId'=any(completed_ids))));
   d:=jsonb_set(d,'{plan,stale}','true');
  end if;
  update public.laundry_production set data=d,revision=revision+1 where id;
 end if;
 if reconcile_all then
  perform laundry_private.wash_sync_product_phases();
  perform laundry_private.dry_sync_product_phases();
 else
  for lid in select distinct unnest(affected_lots) order by 1 loop
   perform laundry_private.wash_sync_product_phases(lid);
   perform laundry_private.dry_sync_product_phases(lid);
  end loop;
 end if;
 if changed then update public.laundry_meta set revision=revision+1 where id;end if;
end $function$;

revoke all on function laundry_private.wash_batch_tick(boolean) from public,anon,authenticated;

create or replace function laundry_private.wash_batch_tick() returns void
language plpgsql security definer set search_path = '' as $$
begin
 perform laundry_private.wash_batch_tick(true);
end $$;

CREATE OR REPLACE FUNCTION laundry_private.dry_cycle_tick(reconcile_all boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d jsonb; c public.laundry_dry_cycles; lid bigint; changed boolean:=false; completed_ids text[]; affected_lots bigint[]:=array[]::bigint[];
begin
 if not reconcile_all then
  -- Inspect committed state without queueing behind a transaction that owns the write lock.
  select data into d from public.laundry_production where id;
  if not exists(
   select 1 from public.laundry_dry_cycles x where x.state='running' and
   (x.expected_end is null or x.expected_end<=now() or laundry_private.cycle_machine_unavailable(d,x.machine_id))
  ) and cardinality(laundry_private.elapsed_dry_task_ids(d))=0 then
   return;
  end if;
 end if;
 perform 1 from public.laundry_meta where id for update;
 select data into d from public.laundry_production where id for update;
 for c in select * from public.laundry_dry_cycles where state='running'
  and (expected_end is null or expected_end<=now() or laundry_private.cycle_machine_unavailable(d,machine_id))
  order by started_at for update loop
  if laundry_private.cycle_machine_unavailable(d,c.machine_id) then
   update public.laundry_dry_cycles set state='blocked',events=events||jsonb_build_array(jsonb_build_object('at',now(),'action','blocked_by_ticket')) where id=c.id;
   select lot_id into lid from public.laundry_wash_batches where id=c.wash_batch_id;
   affected_lots:=array_append(affected_lots,lid);
   changed:=true;continue;
  end if;
  if c.expected_end>now() then continue;end if;
  select lot_id into lid from public.laundry_wash_batches where id=c.wash_batch_id;
  update public.laundry_lots set data=jsonb_set(data,'{events}',coalesce(data->'events','[]')||jsonb_build_array(jsonb_build_object('time',to_char(now() at time zone 'Europe/Rome','DD/MM/YYYY, HH24:MI:SS'),'action','Fine asciugatura prevista · '||c.program_name||' · '||c.machine_name,'code','','actor','Sistema · durata programma'))) where id=lid;
  update public.laundry_dry_cycles set state='estimated',events=events||jsonb_build_array(jsonb_build_object('at',now(),'action','expected_cycle_end')) where id=c.id;
  affected_lots:=array_append(affected_lots,lid);
  changed:=true;
 end loop;
 -- Reconcile only unstarted drying tasks fully covered by elapsed drying cycles.
 completed_ids:=laundry_private.elapsed_dry_task_ids(d);
 if cardinality(completed_ids)>0 then
  d:=jsonb_set(d,'{tasks}',(select jsonb_agg(case when t->>'id'=any(completed_ids) then t||jsonb_build_object('status','completed','completedAt',now(),'completionSource','machine_program_estimate','events',coalesce(t->'events','[]')||jsonb_build_array(jsonb_build_object('at',now(),'action','dry_cycles_elapsed'))) else t end order by n) from jsonb_array_elements(d->'tasks') with ordinality a(t,n)));
  if jsonb_typeof(d->'plan')='object' then
   d:=jsonb_set(d,'{plan,allocations}',(select coalesce(jsonb_agg(a),'[]') from jsonb_array_elements(d#>'{plan,allocations}') a where not(a->>'taskId'=any(completed_ids))));
   d:=jsonb_set(d,'{plan,issues}',(select coalesce(jsonb_agg(a),'[]') from jsonb_array_elements(d#>'{plan,issues}') a where not(a->>'taskId'=any(completed_ids))));
   d:=jsonb_set(d,'{plan,stale}','true');
  end if;
  update public.laundry_production set data=d,revision=revision+1 where id;
 end if;
 if reconcile_all then
  perform laundry_private.dry_sync_product_phases();
 else
  for lid in select distinct unnest(affected_lots) order by 1 loop
   perform laundry_private.dry_sync_product_phases(lid);
  end loop;
 end if;
 if changed then update public.laundry_meta set revision=revision+1 where id;end if;
end $function$;

revoke all on function laundry_private.dry_cycle_tick(boolean) from public,anon,authenticated;

create or replace function laundry_private.dry_cycle_tick() returns void
language plpgsql security definer set search_path = '' as $$
begin
 perform laundry_private.dry_cycle_tick(true);
end $$;

CREATE OR REPLACE FUNCTION laundry_private.wash_batch_control_single(p_action text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare who jsonb; d jsonb; m jsonb; t jsonb; proc_id text; b public.laundry_wash_batches; bid uuid; lid bigint; n integer; cap integer; fold_row jsonb; fold_event jsonb; previous_response text; old_lid bigint; code_value text; actor text; capacity_exception jsonb;
begin
 -- user_permission_guard
 if p_action='link' then perform laundry_private.require_permission('production_manage');elsif p_action in ('acquire','switch','finish','fold') then perform laundry_private.require_permission('lots_work');elsif p_action in ('start','interrupt') then perform laundry_private.require_permission('production_execute');end if;
 who:=laundry_private.laundry_authenticated('version','{}')->'user';actor:=who->>'email';
 if p_action not in ('read','link','acquire','start','interrupt','switch','finish','fold','reset_batch','delete_batch') then raise exception 'INVALID_ACTION';end if;
 if p_action<>'read' and who->>'role' not in ('admin','operator') then raise exception 'FORBIDDEN';end if;
 if p_action='link' then perform laundry_private.require_permission('production_manage');end if;
 if p_action<>'read' then perform 1 from public.laundry_meta where id for update;end if;
 if p_action in ('start','interrupt','reset_batch') then perform laundry_private.require_water_batch_skill((p->>'batchId')::uuid);end if;
 if p_action in ('reset_batch','delete_batch') then
  if p_action='reset_batch' then perform laundry_private.require_permission('production_execute');
  elsif who->>'role'<>'admin' then raise exception 'FORBIDDEN';end if;
  select * into b from public.laundry_wash_batches where archived_at is null and id=(p->>'batchId')::uuid for update;
  if b.id is null then raise exception 'BATCH_NOT_FOUND';end if;
  if b.state='estimated' or (b.state='running' and b.expected_end<=now()) then raise exception 'BATCH_ALREADY_FINISHED';end if;
  if exists(select 1 from public.laundry_wash_items wi join public.laundry_lots ll on ll.id=wi.lot_id cross join lateral jsonb_array_elements(ll.data->'rows') r where wi.batch_id=b.id and r->>'code'=wi.code and (r->>'state'='Uscito' or r->>'washed'='true' or r->>'completed'='true')) then raise exception 'BATCH_PRODUCTS_ALREADY_PROCESSED';end if;
  select count(*) into n from public.laundry_wash_items where batch_id=b.id;
  insert into public.laundry_audit(actor_email,actor_id,action,details) values(actor,auth.uid()::text,'wash_batch_'||p_action,jsonb_build_object('previousBatch',to_jsonb(b),'items',(select coalesce(jsonb_agg(to_jsonb(i)),'[]') from public.laundry_wash_items i where i.batch_id=b.id)));
  bid:=b.id;
  if p_action='delete_batch' then
   insert into public.laundry_wash_batches(lot_id,program_id,processing_id,machine_id,program_name,machine_name,machine_kind,capacity,created_by,state,events)
   values(b.lot_id,b.program_id,b.processing_id,b.machine_id,b.program_name,b.machine_name,b.machine_kind,b.capacity,actor,case when n>=b.capacity then 'ready' else 'gathering' end,jsonb_build_array(jsonb_build_object('at',now(),'action','cart_restored','actor',actor,'previousBatchId',b.id))) returning id into bid;
   update public.laundry_wash_items set batch_id=bid where batch_id=b.id;
   delete from public.laundry_wash_batches where id=b.id;
  else
   update public.laundry_wash_batches set state=case when n>=capacity then 'ready' else 'gathering' end,started_at=null,expected_end=null,started_by=null,duration_minutes=null,
   events=events||jsonb_build_array(jsonb_build_object('at',now(),'action','start_cancelled','actor',actor)) where id=b.id;
  end if;
  update public.laundry_lots ll set data=jsonb_set(ll.data,'{rows}',(select coalesce(jsonb_agg(case when exists(select 1 from public.laundry_wash_items wi where wi.lot_id=ll.id and wi.batch_id=bid and wi.code=r->>'code') then (r-'foldedAt'-'foldedBy'-'washCompletionSource')||jsonb_build_object('state','Entrato','washed',false,'completed',false,'washBatchId',bid,'washBatchState',case when n>=b.capacity then 'ready' else 'gathering' end,'requiresFolding',true) else r end order by x.ord),'[]'::jsonb) from jsonb_array_elements(ll.data->'rows') with ordinality x(r,ord))) where ll.id=b.lot_id;
  update public.laundry_meta set revision=revision+1 where id;
  return laundry_private.wash_batch_control('read',jsonb_build_object('lotId',b.lot_id));
 end if;
 perform laundry_private.wash_batch_tick(false);
 lid:=nullif(p->>'lotId','')::bigint;
 if p_action='read' then
  select data into d from public.laundry_production where id;
  if exists(select from laundry_private.changed_wash_cart_capacities(d)) then
   -- Recalculate under the same locks as starts, resets and capacity changes.
   perform 1 from public.laundry_meta where id for update;
   select data into d from public.laundry_production where id for update;
   update public.laundry_wash_batches wb set capacity=changed.capacity,state=changed.state
   from laundry_private.changed_wash_cart_capacities(d) changed where wb.id=changed.id;
  end if;
 else
  select data into d from public.laundry_production where id for update;
 end if;
 if p_action='fold' then
  code_value:=trim(p->>'code');
  select r into fold_row from public.laundry_lots ll cross join lateral jsonb_array_elements(ll.data->'rows') r where ll.id=lid and r->>'code'=code_value;
  if fold_row is null then raise exception 'PRODUCT_NOT_IN_LOT';end if;
  if not laundry_private.product_requires_folding(code_value) then raise exception 'FOLDING_NOT_REQUIRED';end if;
  select wb.* into b from public.laundry_wash_items wi join public.laundry_wash_batches wb on wb.id=wi.batch_id where wi.lot_id=lid and wi.code=code_value;
  if b.id is null then raise exception 'WASH_BATCH_NOT_FOUND';end if;
  if b.state<>'estimated' or coalesce(fold_row->>'washed','false')<>'true' then raise exception 'WASH_BATCH_IN_PROGRESS';end if;
  if fold_row->>'state'='Uscito' then raise exception 'PRODUCT_ALREADY_EXITED';end if;
  if fold_row->>'repair'='true' or fold_row->>'relabel'='true' or fold_row->>'verify'='true' or fold_row->>'rewashPending'='true' then raise exception 'PRODUCT_INTERVENTIONS_PENDING';end if;
  if fold_row->>'completed'='true' and nullif(fold_row->>'foldedAt','') is not null then return laundry_private.laundry_authenticated('snapshot','{}')||jsonb_build_object('alreadyFolded',true);end if;
  fold_event:=jsonb_build_object('time',to_char(now() at time zone 'Europe/Rome','DD/MM/YYYY, HH24:MI:SS'),'at',now(),'action','Piegatura completata · Pronto per l’uscita','code',code_value,'actor',who->>'name','actorEmail',actor);
  update public.laundry_lots ll set data=jsonb_set(jsonb_set(ll.data,'{rows}',(select jsonb_agg(case when r->>'code'=code_value then r||jsonb_build_object('state','In lavorazione','completed',true,'foldedAt',now(),'foldedBy',actor) else r end order by x.n) from jsonb_array_elements(ll.data->'rows') with ordinality x(r,n))),'{events}',coalesce(ll.data->'events','[]')||jsonb_build_array(fold_event)) where ll.id=lid;
  update public.laundry_products set data=jsonb_set(data,'{history}',coalesce(data->'history','[]')||jsonb_build_array(fold_event||jsonb_build_object('lotId',lid))) where id=code_value;
  update public.laundry_meta set revision=revision+1 where id;
  insert into public.laundry_audit(actor_email,actor_id,action,details) values(actor,auth.uid()::text,'product_fold_scan',jsonb_build_object('lotId',lid,'code',code_value,'batchId',b.id));
  return laundry_private.laundry_authenticated('snapshot','{}');
 end if;
 if p_action='link' then
  select value into t from jsonb_array_elements(d->'types') where value->>'id'=p->>'programId' and value->>'mode'='machine' and value->>'machineKind' in ('water','decon','dry');
  if t is null or not exists(select 1 from public.laundry_processing where id=p->>'processingId' and data->>'active'='true' and data->>'wash'='true') then raise exception 'INVALID_PROGRAM_LINK';end if;
  insert into public.laundry_wash_links values(p->>'programId',p->>'processingId') on conflict(program_id) do update set processing_id=excluded.processing_id;
 elsif p_action in ('switch','finish') then
  select lot_id into old_lid from public.laundry_entry_sessions where email=actor and closed_at is null;
  if p_action='finish' then old_lid:=lid;end if;
  if old_lid is not null and (p_action='finish' or old_lid is distinct from lid) then
   update public.laundry_wash_batches set state='ready' where lot_id=old_lid and state='gathering';
   update public.laundry_entry_sessions set closed_at=now() where email=actor;
  end if;
  if p_action='switch' then
   if not exists(select 1 from public.laundry_lots where id=lid) then raise exception 'LOT_NOT_FOUND';end if;
   insert into public.laundry_entry_sessions(email,lot_id) values(actor,lid) on conflict(email) do update set lot_id=excluded.lot_id,closed_at=null;
  end if;
 elsif p_action='acquire' then
  select value into t from jsonb_array_elements(d->'types') where value->>'id'=p->>'programId' and coalesce(value->>'active','true')='true' and value->>'mode'='machine' and value->>'machineKind' in ('water','decon','dry');
  select value into m from jsonb_array_elements(d->'machines') where value->>'id'=p->>'machineId' and coalesce(value->>'active','true')='true';
  select processing_id into proc_id from public.laundry_wash_links where program_id=p->>'programId';
  cap:=nullif(m->>'capacity','')::integer;
  if t is null or m is null or t->>'machineKind' is distinct from m->>'kind' or proc_id is null then raise exception 'INVALID_PROGRAM_LINK';end if;
  if cap is null or cap<1 then raise exception 'MACHINE_CAPACITY_REQUIRED';end if;
  if not exists(select 1 from jsonb_array_elements(d->'stations') s where s->>'id'=t->>'station' and coalesce(s->>'active','true')='true') then raise exception 'STATION_INACTIVE';end if;
  code_value:=trim(p->>'code');
  -- Core acquisition and batch membership commit together; duplicate scans still fail in the core.
  previous_response:=current_setting('laundry.entry_revision_only',true);
  perform set_config('laundry.entry_revision_only','on',true);
  perform laundry_private.laundry_authenticated('lot_acquire',jsonb_build_object(
   'lot_id',lid,'code',code_value,'processing_id',proc_id,'revision',p->'revision')
   || case when p ? 'lot_context' then jsonb_build_object('lot_context',p->'lot_context') else '{}'::jsonb end);
  perform set_config('laundry.entry_revision_only',coalesce(previous_response,''),true);
  select data->'rows'->-1->>'code' into code_value from public.laundry_lots where id=lid;
  cap:=laundry_private.machine_load_capacity(m,array[code_value]);
  select candidate.* into b from public.laundry_wash_batches candidate
  where candidate.lot_id=lid and candidate.program_id=t->>'id' and candidate.machine_id=m->>'id'
    and candidate.archived_at is null and candidate.started_at is null
    and candidate.state in ('gathering','ready') and candidate.load_group_id is null
    and (select count(*)+1 from public.laundry_wash_items i where i.batch_id=candidate.id)<=laundry_private.machine_load_capacity(m,array(select i.code from public.laundry_wash_items i where i.batch_id=candidate.id)||array[code_value])
  order by candidate.created_at,candidate.id limit 1 for update;
  if b.id is null then
   insert into public.laundry_wash_batches(lot_id,program_id,processing_id,machine_id,program_name,machine_name,machine_kind,capacity,created_by)
   values(lid,t->>'id',proc_id,m->>'id',t->>'name',m->>'name',m->>'kind',cap,actor) returning * into b;
  end if;
  select data->'rows'->-1->>'code' into code_value from public.laundry_lots where id=lid;
  insert into public.laundry_wash_items values(lid,code_value,b.id);
  select count(*) into n from public.laundry_wash_items where batch_id=b.id;
  cap:=laundry_private.machine_load_capacity(m,array(select i.code from public.laundry_wash_items i where i.batch_id=b.id));
  update public.laundry_wash_batches set capacity=cap,state=case when n>=cap then 'ready' else 'gathering' end where id=b.id;
  insert into public.laundry_entry_sessions(email,lot_id) values(actor,lid) on conflict(email) do update set lot_id=excluded.lot_id,closed_at=null;
 elsif p_action in ('start','interrupt') then
  select * into b from public.laundry_wash_batches where archived_at is null and id=(p->>'batchId')::uuid for update;
  if b.id is null then raise exception 'BATCH_NOT_FOUND';end if;
  if p_action='interrupt' then
   if b.state not in ('running','estimated') then raise exception 'BATCH_NOT_RUNNING';end if;
   if b.state='estimated' then raise exception 'CYCLE_ALREADY_ELAPSED';end if;
   update public.laundry_wash_batches set state='blocked',events=events||jsonb_build_array(jsonb_build_object('at',now(),'action','interrupted','actor',actor)) where id=b.id;
  else
   if b.state='running' then return jsonb_build_object('alreadyStarted',true);end if;
   if b.state not in ('gathering','ready','blocked') then raise exception 'BATCH_ALREADY_FINISHED';end if;
   select value into t from jsonb_array_elements(d->'types') where value->>'id'=coalesce(nullif(p->>'programId',''),b.program_id) and coalesce(value->>'active','true')='true' and value->>'mode'='machine' and value->>'machineKind'=b.machine_kind;
   select value into m from jsonb_array_elements(d->'machines') where value->>'id'=coalesce(nullif(p->>'machineId',''),b.machine_id) and coalesce(value->>'active','true')='true';
   select count(*) into n from public.laundry_wash_items i join public.laundry_wash_batches wb on wb.id=i.batch_id where wb.id=b.id or (b.load_group_id is not null and wb.load_group_id=b.load_group_id);
   cap:=laundry_private.machine_load_capacity(m,array(select i.code from public.laundry_wash_items i join public.laundry_wash_batches wb on wb.id=i.batch_id where wb.id=b.id or (b.load_group_id is not null and wb.load_group_id=b.load_group_id)));
   if m is null or m->>'kind' is distinct from b.machine_kind then raise exception 'MACHINE_CAPACITY_REQUIRED';end if;
   capacity_exception:=laundry_private.machine_capacity_exception(cap,n,p);
   if t is null or coalesce((t->>'value')::numeric,0)<=0 then raise exception 'CYCLE_DURATION_REQUIRED';end if;
   select processing_id into proc_id from public.laundry_wash_links where program_id=t->>'id';
   if proc_id is null or not exists(select 1 from public.laundry_processing where id=proc_id and data->>'active'='true' and data->>'wash'='true') then raise exception 'INVALID_PROGRAM_LINK';end if;
   if not exists(select 1 from jsonb_array_elements(d->'stations') s where s->>'id'=t->>'station' and coalesce(s->>'active','true')='true') then raise exception 'STATION_INACTIVE';end if;
   if b.machine_kind='water' and who->>'role'<>'admin' and not exists(select 1 from jsonb_array_elements(d->'operators') o where lower(o->>'email')=lower(actor) and coalesce(o->>'active','true')='true' and coalesce(o->'skills','[]') ? (t->>'station')) then raise exception 'STATION_SKILL_REQUIRED';end if;
   if exists(select 1 from jsonb_array_elements(d->'tickets') x where x->>'machineId'=m->>'id' and x->>'blocking'='true' and x->>'status'<>'closed') then raise exception 'MACHINE_UNAVAILABLE';end if;
   if exists(select 1 from public.laundry_wash_batches where machine_id=m->>'id' and state in ('running','blocked') and id<>b.id and (b.load_group_id is null or load_group_id is distinct from b.load_group_id)) then raise exception 'MACHINE_BUSY';end if;
   if exists(select 1 from jsonb_array_elements(d->'tasks') x join lateral jsonb_array_elements(d#>'{plan,allocations}') a on a->>'taskId'=x->>'id' where x->>'status' in ('running','paused') and a->>'machineId'=m->>'id') then raise exception 'MACHINE_BUSY';end if;
   if exists(select 1 from public.laundry_wash_items wi join public.laundry_lots ll on ll.id=wi.lot_id cross join lateral jsonb_array_elements(ll.data->'rows') r where wi.batch_id=b.id and r->>'code'=wi.code and (r->>'state'='Uscito' or r->>'washed'='true')) then raise exception 'BATCH_PRODUCTS_ALREADY_PROCESSED';end if;
   update public.laundry_wash_batches set state='running',program_id=t->>'id',program_name=t->>'name',processing_id=proc_id,machine_id=m->>'id',machine_name=m->>'name',capacity=cap,duration_minutes=(t->>'value')::numeric,started_at=now(),expected_end=now()+((t->>'value')::numeric*interval '1 minute'),started_by=actor,
   events=events||jsonb_build_array(jsonb_build_object('at',now(),'action','start','actor',actor,'machineId',m->>'id','programId',t->>'id','previousProgramId',b.program_id,'previousProcessingId',b.processing_id,'minutes',t->'value','capacityOverride',capacity_exception)) where id=b.id;
   update public.laundry_lots ll set data=jsonb_set(ll.data,'{rows}',(select coalesce(jsonb_agg(case when exists(select 1 from public.laundry_wash_items wi where wi.lot_id=ll.id and wi.batch_id=b.id and wi.code=r->>'code') then r||jsonb_build_object('processingId',proc_id,'processingName',(select data->>'name' from public.laundry_processing where id=proc_id),'washProgramId',t->>'id','washProgramName',t->>'name') else r end order by x.ord),'[]'::jsonb) from jsonb_array_elements(ll.data->'rows') with ordinality x(r,ord))) where ll.id=b.lot_id;
  end if;
 end if;
 if p_action='acquire' then
  perform laundry_private.wash_sync_product_phases(lid);
 elsif p_action in ('start','interrupt') then
  perform laundry_private.wash_sync_product_phases(b.lot_id);
 end if;
 if p_action not in ('read','switch') then insert into public.laundry_audit(actor_email,actor_id,action,details) values(actor,auth.uid()::text,'wash_batch_'||p_action,jsonb_build_object('lotId',lid,'batchId',coalesce(b.id,null),'programId',p->>'programId','capacityOverride',capacity_exception));end if;
 if p_action='acquire' then return laundry_private.laundry_authenticated('snapshot','{}');end if;
 return jsonb_build_object('admin',who->>'role'='admin','myStations',coalesce((select o->'skills' from jsonb_array_elements(d->'operators') o where lower(o->>'email')=lower(actor) and coalesce(o->>'active','true')='true' limit 1),'[]'::jsonb),'serverTime',now(),'machines',d->'machines','types',d->'types','tickets',d->'tickets','stations',d->'stations',
 'links',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from public.laundry_wash_links x),
 'batches',(select coalesce(jsonb_agg(to_jsonb(x)||jsonb_build_object('quantity',(select count(*) from public.laundry_wash_items i where i.batch_id=x.id),'productTypes',laundry_private.machine_product_types(x.id)) order by x.created_at),'[]') from (select * from public.laundry_wash_batches where archived_at is null) x where x.state<>'estimated' or x.lot_id=lid or x.load_group_id in (select g.load_group_id from public.laundry_wash_batches g where g.lot_id=lid and g.load_group_id is not null) or x.expected_end>now()-interval '1 day'));
end $function$;

CREATE OR REPLACE FUNCTION laundry_private.dry_cycle_control(p_action text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare who jsonb; actor text; d jsonb; t jsonb; m jsonb; b public.laundry_wash_batches; c public.laundry_dry_cycles; n integer; admin boolean; capacity_exception jsonb;
begin
 if p_action not in ('read','start','interrupt','reset') then raise exception 'INVALID_ACTION';end if;
 if p_action<>'read' then perform laundry_private.require_permission('production_execute');end if;
 who:=laundry_private.laundry_authenticated('version','{}')->'user';actor:=who->>'email';admin:=who->>'role'='admin';
 if p_action<>'read' and who->>'role' not in ('admin','operator') then raise exception 'FORBIDDEN';end if;
 if p_action<>'read' then perform 1 from public.laundry_meta where id for update;end if;
 perform laundry_private.wash_batch_tick(false);
 perform laundry_private.dry_cycle_tick(false);
 if p_action='read' then
  select data into d from public.laundry_production where id;
 else
  select data into d from public.laundry_production where id for update;
 end if;
 if p_action='start' then
  select * into b from public.laundry_wash_batches where archived_at is null and id=(p->>'batchId')::uuid for update;
  if b.id is null then raise exception 'BATCH_NOT_FOUND';end if;
  if not b.requires_drying then raise exception 'DRYING_NOT_REQUIRED';end if;
  if b.state<>'estimated' then raise exception 'WASH_BATCH_IN_PROGRESS';end if;
  select * into c from public.laundry_dry_cycles where wash_batch_id=b.id for update;
  if c.state='running' then return jsonb_build_object('alreadyStarted',true);end if;
  if c.state='estimated' then raise exception 'DRYING_ALREADY_DONE';end if;
  select value into t from jsonb_array_elements(d->'types') where value->>'id'=p->>'programId' and coalesce(value->>'active','true')='true' and value->>'mode'='machine' and value->>'machineKind'='dryer';
  if t is null then raise exception 'INVALID_DRY_PROGRAM';end if;
  if not exists(select 1 from jsonb_array_elements(d->'stations') s where s->>'id'=t->>'station' and coalesce(s->>'active','true')='true') then raise exception 'STATION_INACTIVE';end if;
  -- Operators start drying only at a station they are enabled for, as in planning assignments.
  if not admin and not exists(select 1 from jsonb_array_elements(coalesce(d->'operators','[]')) o where lower(o->>'email')=lower(actor) and coalesce(o->>'active','true')='true' and coalesce(o->'skills','[]') ? (t->>'station')) then raise exception 'STATION_SKILL_REQUIRED';end if;
  if coalesce((t->>'value')::numeric,0)<=0 then raise exception 'CYCLE_DURATION_REQUIRED';end if;
  select value into m from jsonb_array_elements(d->'machines') where value->>'id'=p->>'machineId' and coalesce(value->>'active','true')='true' and value->>'kind'='dryer';
  if m is null then raise exception 'INVALID_DRY_MACHINE';end if;
  select count(*) into n from public.laundry_wash_items where batch_id=b.id;
  capacity_exception:=laundry_private.machine_capacity_exception(laundry_private.machine_load_capacity(m,array(select i.code from public.laundry_wash_items i where i.batch_id=b.id)),n,p);
  if exists(select 1 from jsonb_array_elements(d->'tickets') x where x->>'machineId'=m->>'id' and x->>'blocking'='true' and x->>'status'<>'closed') then raise exception 'MACHINE_UNAVAILABLE';end if;
  if exists(select 1 from public.laundry_dry_cycles where machine_id=m->>'id' and state in ('running','blocked') and wash_batch_id<>b.id) then raise exception 'MACHINE_BUSY';end if;
  if exists(select 1 from jsonb_array_elements(d->'tasks') x join lateral jsonb_array_elements(d#>'{plan,allocations}') a on a->>'taskId'=x->>'id' where x->>'status' in ('running','paused') and a->>'machineId'=m->>'id') then raise exception 'MACHINE_BUSY';end if;
  if exists(select 1 from public.laundry_wash_items wi join public.laundry_lots ll on ll.id=wi.lot_id cross join lateral jsonb_array_elements(ll.data->'rows') r where wi.batch_id=b.id and r->>'code'=wi.code and (r->>'state'='Uscito' or nullif(r->>'foldedAt','') is not null)) then raise exception 'BATCH_PRODUCTS_ALREADY_PROCESSED';end if;
  if c.id is null then
   insert into public.laundry_dry_cycles(wash_batch_id,program_id,program_name,machine_id,machine_name,duration_minutes,expected_end,started_by,events)
   values(b.id,t->>'id',t->>'name',m->>'id',m->>'name',(t->>'value')::numeric,now()+((t->>'value')::numeric*interval '1 minute'),actor,jsonb_build_array(jsonb_build_object('at',now(),'action','start','actor',actor,'machineId',m->>'id','minutes',t->'value','capacityOverride',capacity_exception))) returning * into c;
  else
   update public.laundry_dry_cycles set state='running',program_id=t->>'id',program_name=t->>'name',machine_id=m->>'id',machine_name=m->>'name',duration_minutes=(t->>'value')::numeric,started_at=now(),expected_end=now()+((t->>'value')::numeric*interval '1 minute'),started_by=actor,
   events=events||jsonb_build_array(jsonb_build_object('at',now(),'action','restart','actor',actor,'machineId',m->>'id','minutes',t->'value','capacityOverride',capacity_exception)) where id=c.id returning * into c;
  end if;
  update public.laundry_lots set data=jsonb_set(data,'{events}',coalesce(data->'events','[]')||jsonb_build_array(jsonb_build_object('time',to_char(now() at time zone 'Europe/Rome','DD/MM/YYYY, HH24:MI:SS'),'action','Asciugatura avviata · '||c.program_name||' · '||c.machine_name,'code','','actor',coalesce(who->>'name',actor),'actorEmail',actor))) where id=b.lot_id;
 elsif p_action in ('interrupt','reset') then
  select * into c from public.laundry_dry_cycles where id=(p->>'cycleId')::uuid for update;
  if c.id is null then raise exception 'BATCH_NOT_FOUND';end if;
  if c.state='estimated' then raise exception 'CYCLE_ALREADY_ELAPSED';end if;
  if p_action='interrupt' then
   if c.state<>'running' then raise exception 'BATCH_NOT_RUNNING';end if;
   update public.laundry_dry_cycles set state='blocked',events=events||jsonb_build_array(jsonb_build_object('at',now(),'action','interrupted','actor',actor)) where id=c.id;
  else
   -- Cancelling a start returns the cart to "Da asciugare"; the audit keeps the cancelled cycle.
   insert into public.laundry_audit(actor_email,actor_id,action,details) values(actor,auth.uid()::text,'dry_cycle_reset_previous',jsonb_build_object('previousCycle',to_jsonb(c)));
   delete from public.laundry_dry_cycles where id=c.id;
  end if;
 end if;
 if p_action<>'read' then
  perform laundry_private.dry_sync_product_phases(
   coalesce(b.lot_id,(select lot_id from public.laundry_wash_batches where id=c.wash_batch_id)));
  update public.laundry_meta set revision=revision+1 where id;
  insert into public.laundry_audit(actor_email,actor_id,action,details) values(actor,auth.uid()::text,'dry_cycle_'||p_action,jsonb_build_object('batchId',coalesce(b.id,c.wash_batch_id),'cycleId',c.id,'programId',p->>'programId','machineId',p->>'machineId','capacityOverride',capacity_exception));
 end if;
 return jsonb_build_object('serverTime',now(),
 'machines',(select coalesce(jsonb_agg(x),'[]') from jsonb_array_elements(d->'machines') x where x->>'kind'='dryer'),
 'types',(select coalesce(jsonb_agg(x),'[]') from jsonb_array_elements(d->'types') x where x->>'mode'='machine' and x->>'machineKind'='dryer'),
 'tickets',d->'tickets','stations',d->'stations','admin',admin,
 'myStations',case when admin then (select coalesce(jsonb_agg(s->'id'),'[]') from jsonb_array_elements(d->'stations') s) else coalesce((select o->'skills' from jsonb_array_elements(coalesce(d->'operators','[]')) o where lower(o->>'email')=lower(actor) and coalesce(o->>'active','true')='true' limit 1),'[]') end,
 'carts',(select coalesce(jsonb_agg(jsonb_build_object('batchId',b2.id,'cartNumber',b2.cart_number,'cartCreatedAt',b2.created_at,'lotId',b2.lot_id,'washProgram',b2.program_name,'washMachine',b2.machine_name,'washEnd',b2.expected_end,
   'quantity',(select count(*) from public.laundry_wash_items i where i.batch_id=b2.id),
   'productTypes',laundry_private.machine_product_types(b2.id),
   'codes',(select coalesce(jsonb_agg(i.code order by i.code),'[]') from public.laundry_wash_items i where i.batch_id=b2.id),
   'cycle',to_jsonb(c2)) order by b2.expected_end),'[]')
  from public.laundry_wash_batches b2 left join public.laundry_dry_cycles c2 on c2.wash_batch_id=b2.id
  where b2.archived_at is null and b2.requires_drying and b2.state='estimated' and (c2.id is null or c2.state<>'estimated' or c2.expected_end>now()-interval '1 day')));
end $function$;

CREATE OR REPLACE FUNCTION laundry_private.validate_lot_flow()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare r jsonb; previous jsonb; prior_rows jsonb; new_codes jsonb;
begin
 if exists(select 1 from jsonb_array_elements(new.data->'rows') as duplicate_row(value) group by lower(duplicate_row.value->>'code') having count(*)>1) then raise exception 'DUPLICATE_SCAN';end if;
 if tg_op='UPDATE' then
  select jsonb_object_agg(value->>'code',value order by position desc) into prior_rows
  from jsonb_array_elements(old.data->'rows') with ordinality x(value,position) where value->>'code' is not null;
  select jsonb_object_agg(value->>'code',true) into new_codes
  from jsonb_array_elements(new.data->'rows') x(value) where value->>'code' is not null;
 end if;
 if tg_op='UPDATE' and exists(select 1 from jsonb_array_elements(old.data->'rows') prior
  where not coalesce(new_codes ? (prior->>'code'),false) and not exists(
   select 1 from public.laundry_audit a where a.action='lot_entry_remove'
   and a.details->>'transaction_id'=txid_current()::text
   and a.details->>'lot_id'=new.id::text
   and a.details->'rows' @> jsonb_build_array(prior))) then
  raise exception 'CANNOT_REMOVE_LOT_PRODUCT';
 end if;
 for r in select value from jsonb_array_elements(new.data->'rows') loop
  previous:=prior_rows->(r->>'code');
  if r->'discardReturnedAt' is distinct from previous->'discardReturnedAt'
   and not laundry_private.is_discard_return_write(new.id,r) then raise exception 'DISCARD_RETURN_IMMUTABLE';end if;
  if previous->>'discardReturnedAt' is not null and r->>'state' is distinct from previous->>'state'
   then raise exception 'DISCARD_RETURN_IMMUTABLE';end if;
  if length(coalesce(r->>'notes',''))>2000 then raise exception 'LOT_NOTE_TOO_LONG';end if;
  if previous is null and not exists(select 1 from public.laundry_products where id=r->>'code' and data->>'client'=new.data->>'client') then raise exception 'LOT_PRODUCT_CLIENT_MISMATCH';end if;
  if r->>'state'='Uscito' and coalesce(previous->>'state','')<>'Uscito' and not laundry_private.is_discard_return_write(new.id,r) then
   if not (coalesce((r->>'completed')::boolean,false) or coalesce((r->>'washed')::boolean,false)) then raise exception 'WORK_NOT_COMPLETED';end if;
   if coalesce((r->>'repair')::boolean,false) or coalesce((r->>'relabel')::boolean,false) or coalesce((r->>'verify')::boolean,false) or coalesce((r->>'rewashPending')::boolean,false) then raise exception 'OPEN_INTERVENTIONS';end if;
  end if;
 end loop;
 return new;
end;$function$;

CREATE OR REPLACE FUNCTION laundry_private.normalize_fold_dispatch()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r jsonb; prior jsonb; b public.laundry_wash_batches; rows_value jsonb='[]'; ev jsonb; history_event jsonb; prior_rows jsonb;
begin
 select jsonb_object_agg(value->>'code',value order by position desc) into prior_rows
 from jsonb_array_elements(old.data->'rows') with ordinality x(value,position) where value->>'code' is not null;
 ev=coalesce(new.data->'events','[]');
 for history_event in select value from jsonb_array_elements(old.data->'events') where value->>'source'='fold_auto_exit' loop
  if not ev @> jsonb_build_array(history_event) then ev=ev||jsonb_build_array(history_event);end if;
 end loop;
 for r in select value from jsonb_array_elements(new.data->'rows') loop
  prior:=prior_rows->(r->>'code');
  -- Old open browser tabs must not undo an automatic exit or erase its event.
  if r->>'state'='Uscito' and prior->>'state' is distinct from 'Uscito'
   and not laundry_private.is_discard_return_write(new.id,r)
   and (nullif(prior->>'foldedAt','') is null or nullif(r->>'foldedAt','') is null or prior->>'completed' is distinct from 'true')
   and exists(select from public.laundry_products p where p.id=r->>'code' and laundry_private.manual_exit_type(p.data->>'type'))
  then raise exception 'FOLDING_REQUIRED';end if;
  if prior->>'state'='Uscito' and r->>'state' not in ('Uscito','Dismesso')
   and exists(select 1 from jsonb_array_elements(old.data->'events') e where e->>'code'=r->>'code' and e->>'source'='fold_auto_exit')
   and not (r->>'state'='Entrato' and r->>'completed'='false' and not (r ? 'foldedAt') and exists(
    select 1 from public.laundry_audit a
    join public.laundry_members m on lower(m.email)=lower(a.actor_email) and m.active and m.role='admin'
    join auth.users u on u.id=auth.uid() and lower(u.email)=lower(m.email)
    where a.action='admin_lot_return_entered' and a.actor_id=auth.uid()::text
     and a.details->>'transaction_id'=txid_current()::text and a.details->>'lotId'=new.id::text
     and a.details->'previousLot'=old.data and a.details->'restoredRows'=new.data->'rows'
   )) then
   raise exception 'REVISION_CONFLICT';
  end if;
  if r->>'state' not in ('Uscito','Dismesso') then
   select wb.* into b from public.laundry_wash_items wi join public.laundry_wash_batches wb on wb.id=wi.batch_id
    where wi.lot_id=new.id and wi.code=r->>'code' and wb.id::text=r->>'washBatchId';
   -- Decontamination can retain obsolete water-cycle flags after changing program.
   if found and not b.requires_drying and r->>'requiresDrying'='true' then
    r=(r-'dryCycleId')||jsonb_build_object('requiresDrying',false,'dryState','not_required');
   end if;
  end if;
  rows_value=rows_value||jsonb_build_array(r);
 end loop;
 new.data=new.data||jsonb_build_object('rows',rows_value,'events',ev);
 return new;
end $function$;

-- Accumulate the ordered product values as a PostgreSQL array, then build
-- JSONB once. The existing scopes, item order, and empty arrays are preserved.
CREATE OR REPLACE FUNCTION laundry_private.snapshot_products()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
 ids text[];
 scope jsonb;
 result jsonb;
begin
 if current_setting('laundry.compact_snapshot',true)='on' then
  scope:=nullif(current_setting('laundry.product_scope',true),'')::jsonb;
 end if;

 if current_setting('laundry.compact_snapshot',true) is distinct from 'on'
    or scope='{}'::jsonb then
  select coalesce(to_jsonb(array_agg(g.data order by g.id)),'[]'::jsonb)
  into result from public.laundry_products g;
  return result;
 end if;

 ids:=array(
  select jsonb_array_elements_text(coalesce(nullif(current_setting('laundry.product_ids',true),''),'[]')::jsonb)
  union
  select r->>'code' from public.laundry_lots l cross join lateral jsonb_array_elements(l.data->'rows') r
 );

 if scope is null then
  select coalesce(to_jsonb(array_agg(g.data order by g.id)),'[]'::jsonb)
  into result from public.laundry_products g where g.id=any(ids);
 elsif scope=jsonb_build_object('client',scope->'client') then
  select coalesce(to_jsonb(array_agg(g.data order by g.id)),'[]'::jsonb)
  into result
  from (
   select unnest(ids) id
   union
   select p.id from public.laundry_products p
   where p.data->>'client'=scope->>'client'
     or (scope->>'client' is null and p.data->>'client' is null)
  ) selected join public.laundry_products g using(id);
 elsif scope='{"prop":"rent"}'::jsonb then
  select coalesce(to_jsonb(array_agg(g.data order by g.id)),'[]'::jsonb)
  into result
  from (
   select unnest(ids) id
   union
   select p.id from public.laundry_products p where p.data->>'rental'='true'
  ) selected join public.laundry_products g using(id);
 else
  select coalesce(to_jsonb(array_agg(g.data order by g.id)),'[]'::jsonb)
  into result from public.laundry_products g
  where g.id=any(ids) or laundry_private.product_matches(g.data,scope);
 end if;
 return result;
end $function$;
