CREATE OR REPLACE FUNCTION laundry_private.dry_cycle_control(p_action text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare who jsonb; actor text; d jsonb; t jsonb; m jsonb; b public.laundry_wash_batches; c public.laundry_dry_cycles; n integer; admin boolean;
begin
 if p_action not in ('read','start','interrupt','reset') then raise exception 'INVALID_ACTION';end if;
 if p_action<>'read' then perform laundry_private.require_permission('production_execute');end if;
 who:=laundry_private.laundry_authenticated('version','{}')->'user';actor:=who->>'email';admin:=who->>'role'='admin';
 if p_action<>'read' and who->>'role' not in ('admin','operator') then raise exception 'FORBIDDEN';end if;
 perform 1 from public.laundry_meta where id for update;
 perform laundry_private.wash_batch_tick();
 perform laundry_private.dry_cycle_tick();
 select data into d from public.laundry_production where id for update;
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
  if laundry_private.machine_load_capacity(m,array(select i.code from public.laundry_wash_items i where i.batch_id=b.id))<greatest(n,1) then raise exception 'MACHINE_CAPACITY_REQUIRED';end if;
  if exists(select 1 from jsonb_array_elements(d->'tickets') x where x->>'machineId'=m->>'id' and x->>'blocking'='true' and x->>'status'<>'closed') then raise exception 'MACHINE_UNAVAILABLE';end if;
  if exists(select 1 from public.laundry_dry_cycles where machine_id=m->>'id' and state in ('running','blocked') and wash_batch_id<>b.id) then raise exception 'MACHINE_BUSY';end if;
  if exists(select 1 from jsonb_array_elements(d->'tasks') x join lateral jsonb_array_elements(d#>'{plan,allocations}') a on a->>'taskId'=x->>'id' where x->>'status' in ('running','paused') and a->>'machineId'=m->>'id') then raise exception 'MACHINE_BUSY';end if;
  if exists(select 1 from public.laundry_wash_items wi join public.laundry_lots ll on ll.id=wi.lot_id cross join lateral jsonb_array_elements(ll.data->'rows') r where wi.batch_id=b.id and r->>'code'=wi.code and (r->>'state'='Uscito' or nullif(r->>'foldedAt','') is not null)) then raise exception 'BATCH_PRODUCTS_ALREADY_PROCESSED';end if;
  if c.id is null then
   insert into public.laundry_dry_cycles(wash_batch_id,program_id,program_name,machine_id,machine_name,duration_minutes,expected_end,started_by,events)
   values(b.id,t->>'id',t->>'name',m->>'id',m->>'name',(t->>'value')::numeric,now()+((t->>'value')::numeric*interval '1 minute'),actor,jsonb_build_array(jsonb_build_object('at',now(),'action','start','actor',actor,'machineId',m->>'id','minutes',t->'value'))) returning * into c;
  else
   update public.laundry_dry_cycles set state='running',program_id=t->>'id',program_name=t->>'name',machine_id=m->>'id',machine_name=m->>'name',duration_minutes=(t->>'value')::numeric,started_at=now(),expected_end=now()+((t->>'value')::numeric*interval '1 minute'),started_by=actor,
   events=events||jsonb_build_array(jsonb_build_object('at',now(),'action','restart','actor',actor,'machineId',m->>'id','minutes',t->'value')) where id=c.id returning * into c;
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
  perform laundry_private.dry_sync_product_phases();
  update public.laundry_meta set revision=revision+1 where id;
  insert into public.laundry_audit(actor_email,actor_id,action,details) values(actor,auth.uid()::text,'dry_cycle_'||p_action,jsonb_build_object('batchId',coalesce(b.id,c.wash_batch_id),'cycleId',c.id,'programId',p->>'programId','machineId',p->>'machineId'));
 end if;
 return jsonb_build_object('serverTime',now(),
 'machines',(select coalesce(jsonb_agg(x),'[]') from jsonb_array_elements(d->'machines') x where x->>'kind'='dryer'),
 'types',(select coalesce(jsonb_agg(x),'[]') from jsonb_array_elements(d->'types') x where x->>'mode'='machine' and x->>'machineKind'='dryer'),
 'tickets',d->'tickets','stations',d->'stations','admin',admin,
 'myStations',case when admin then (select coalesce(jsonb_agg(s->'id'),'[]') from jsonb_array_elements(d->'stations') s) else coalesce((select o->'skills' from jsonb_array_elements(coalesce(d->'operators','[]')) o where lower(o->>'email')=lower(actor) and coalesce(o->>'active','true')='true' limit 1),'[]') end,
 'carts',(select coalesce(jsonb_agg(jsonb_build_object('batchId',b2.id,'cartNumber',b2.cart_number,'lotId',b2.lot_id,'washProgram',b2.program_name,'washMachine',b2.machine_name,'washEnd',b2.expected_end,
   'quantity',(select count(*) from public.laundry_wash_items i where i.batch_id=b2.id),
   'productTypes',laundry_private.machine_product_types(b2.id),
   'codes',(select coalesce(jsonb_agg(i.code order by i.code),'[]') from public.laundry_wash_items i where i.batch_id=b2.id),
   'cycle',to_jsonb(c2)) order by b2.expected_end),'[]')
  from public.laundry_wash_batches b2 left join public.laundry_dry_cycles c2 on c2.wash_batch_id=b2.id
  where b2.archived_at is null and b2.requires_drying and b2.state='estimated' and (c2.id is null or c2.state<>'estimated' or c2.expected_end>now()-interval '1 day')));
end $function$
;
CREATE OR REPLACE FUNCTION laundry_private.wash_batch_control(p_action text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE who jsonb; ids uuid[]; gid uuid; b public.laundry_wash_batches; d jsonb; m jsonb; n integer; program text; action text; first_id uuid; c integer;
BEGIN
 who:=laundry_private.laundry_authenticated('version','{}')->'user';
 IF p_action NOT IN ('merge_start','start','interrupt','reset_batch','delete_batch') THEN
  RETURN laundry_private.wash_batch_control_single(p_action,p);
 END IF;
 PERFORM laundry_private.require_permission('production_execute');
 IF who->>'role' NOT IN ('admin','operator') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 PERFORM 1 FROM public.laundry_meta WHERE id FOR UPDATE;
 IF p_action='merge_start' THEN
  IF jsonb_typeof(p->'batchIds') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'SELECT_AT_LEAST_TWO_CARTS'; END IF;
  SELECT array_agg(DISTINCT value::uuid) INTO ids FROM jsonb_array_elements_text(p->'batchIds');
  IF coalesce(cardinality(ids),0)<2 THEN RAISE EXCEPTION 'SELECT_AT_LEAST_TWO_CARTS'; END IF;
  SELECT count(*),count(DISTINCT program_id),min(program_id) INTO n,c,program FROM public.laundry_wash_batches WHERE id=ANY(ids);
  IF n<>cardinality(ids) THEN RAISE EXCEPTION 'BATCH_NOT_FOUND'; END IF;
  IF c<>1 THEN RAISE EXCEPTION 'CART_PROGRAMS_DIFFERENT'; END IF;
  IF EXISTS(SELECT 1 FROM public.laundry_wash_batches WHERE id=ANY(ids) AND
    (machine_kind NOT IN ('water','decon','dry') OR state NOT IN ('gathering','ready') OR started_at IS NOT NULL OR load_group_id IS NOT NULL)) THEN
   RAISE EXCEPTION 'CARTS_CHANGED_REFRESH';
  END IF;
  IF nullif(p->>'programId','') IS NOT NULL AND p->>'programId'<>program THEN RAISE EXCEPTION 'CART_PROGRAMS_DIFFERENT'; END IF;
  IF EXISTS(SELECT 1 FROM public.laundry_wash_batches w WHERE w.id=ANY(ids) AND
    (NOT EXISTS(SELECT 1 FROM public.laundry_wash_items i WHERE i.batch_id=w.id) OR
     EXISTS(SELECT 1 FROM public.laundry_lots l WHERE l.id=w.lot_id AND l.data->>'archived'='true'))) THEN RAISE EXCEPTION 'CARTS_CHANGED_REFRESH'; END IF;
  IF jsonb_typeof(p->'expectedQuantities') IS DISTINCT FROM 'object' OR EXISTS(
   SELECT 1 FROM public.laundry_wash_batches w WHERE w.id=ANY(ids) AND
   coalesce((p->'expectedQuantities'->>w.id::text)::integer,-1)<>(SELECT count(*) FROM public.laundry_wash_items i WHERE i.batch_id=w.id)
  ) THEN RAISE EXCEPTION 'CARTS_CHANGED_REFRESH'; END IF;
  gid:=gen_random_uuid();action:='start';
 ELSE
  SELECT * INTO b FROM public.laundry_wash_batches WHERE id=(p->>'batchId')::uuid;
  IF b.id IS NULL THEN RAISE EXCEPTION 'BATCH_NOT_FOUND'; END IF;
  IF b.load_group_id IS NULL THEN RETURN laundry_private.wash_batch_control_single(p_action,p); END IF;
  gid:=b.load_group_id;
  SELECT array_agg(id ORDER BY created_at,id) INTO ids FROM public.laundry_wash_batches WHERE load_group_id=gid;
  program:=coalesce(nullif(p->>'programId',''),b.program_id);action:=p_action;
 END IF;
 first_id:=ids[1];
 IF (SELECT count(DISTINCT machine_kind) FROM public.laundry_wash_batches WHERE id=ANY(ids))<>1 THEN
  RAISE EXCEPTION 'CART_PROGRAMS_DIFFERENT';
 END IF;
 -- Every existing station/permission check remains mandatory for each source cart.
 FOR b IN SELECT * FROM public.laundry_wash_batches WHERE id=ANY(ids) ORDER BY id FOR UPDATE LOOP
  PERFORM laundry_private.require_water_batch_skill(b.id);
 END LOOP;
 IF action='start' THEN
  IF NOT EXISTS(SELECT 1 FROM public.laundry_wash_batches WHERE id=ANY(ids) AND state<>'running') THEN
   RETURN laundry_private.wash_batch_control_single('read','{}');
  END IF;
  IF EXISTS(SELECT 1 FROM public.laundry_wash_batches WHERE id=ANY(ids) AND state NOT IN ('gathering','ready','blocked')) THEN RAISE EXCEPTION 'CARTS_CHANGED_REFRESH'; END IF;
  SELECT data INTO d FROM public.laundry_production WHERE id FOR UPDATE;
  SELECT value INTO m FROM jsonb_array_elements(d->'machines') WHERE value->>'id'=coalesce(nullif(p->>'machineId',''),(SELECT machine_id FROM public.laundry_wash_batches WHERE id=first_id)) AND value->>'kind'=(SELECT machine_kind FROM public.laundry_wash_batches WHERE id=first_id) AND coalesce(value->>'active','true')='true';
  SELECT count(*) INTO n FROM public.laundry_wash_items WHERE batch_id=ANY(ids);
  IF m IS NULL OR laundry_private.machine_load_capacity(m,array(select i.code from public.laundry_wash_items i where i.batch_id=any(ids)))<n OR n=0 THEN RAISE EXCEPTION 'COMBINED_CAPACITY_EXCEEDED'; END IF;
  IF p_action='merge_start' THEN
   UPDATE public.laundry_wash_batches SET load_group_id=gid,
    events=events||jsonb_build_array(jsonb_build_object('action','combined_load','at',now(),'actor',who->>'email','groupId',gid,'batchIds',to_jsonb(ids)))
    WHERE id=ANY(ids);
  END IF;
 END IF;
 FOR b IN SELECT * FROM public.laundry_wash_batches WHERE id=ANY(ids) ORDER BY id LOOP
  PERFORM laundry_private.wash_batch_control_single(action,p||jsonb_build_object('batchId',b.id,'programId',program));
 END LOOP;
 INSERT INTO public.laundry_audit(actor_email,actor_id,action,details)
 VALUES(who->>'email',auth.uid()::text,'wash_load_'||p_action,jsonb_build_object('groupId',gid,'batchIds',to_jsonb(ids),'quantity',n,'machineId',p->>'machineId'));
 RETURN laundry_private.wash_batch_control_single('read','{}');
END $function$
;
CREATE OR REPLACE FUNCTION laundry_private.wash_batch_control_single(p_action text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare who jsonb; d jsonb; m jsonb; t jsonb; proc_id text; b public.laundry_wash_batches; bid uuid; lid bigint; n integer; cap integer; fold_row jsonb; fold_event jsonb; result jsonb; old_lid bigint; code_value text; actor text;
begin
 -- user_permission_guard
 if p_action='link' then perform laundry_private.require_permission('production_manage');elsif p_action in ('acquire','switch','finish','fold') then perform laundry_private.require_permission('lots_work');elsif p_action in ('start','interrupt') then perform laundry_private.require_permission('production_execute');end if;
 who:=laundry_private.laundry_authenticated('version','{}')->'user';actor:=who->>'email';
 if p_action not in ('read','link','acquire','start','interrupt','switch','finish','fold','reset_batch','delete_batch') then raise exception 'INVALID_ACTION';end if;
 if p_action<>'read' and who->>'role' not in ('admin','operator') then raise exception 'FORBIDDEN';end if;
 if p_action='link' then perform laundry_private.require_permission('production_manage');end if;
 perform 1 from public.laundry_meta where id for update;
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
 perform laundry_private.wash_batch_tick();
 select data into d from public.laundry_production where id for update;
 lid:=nullif(p->>'lotId','')::bigint;
 if p_action='read' then
  with pending as (select wb.id,laundry_private.machine_load_capacity(mach,array(select i.code from public.laundry_wash_items i where i.batch_id=wb.id)) capacity,
   (select count(*) from public.laundry_wash_items i where i.batch_id=wb.id) quantity
   from public.laundry_wash_batches wb join jsonb_array_elements(d->'machines') mach on mach->>'id'=wb.machine_id
   where wb.archived_at is null and wb.started_at is null and wb.load_group_id is null and wb.state in ('gathering','ready'))
  update public.laundry_wash_batches wb set capacity=pending.capacity,state=case when pending.quantity>=pending.capacity then 'ready' else 'gathering' end
   from pending where wb.id=pending.id and pending.capacity>0 and wb.capacity is distinct from pending.capacity;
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
  result:=laundry_private.laundry_authenticated('lot_acquire',jsonb_build_object('lot_id',lid,'code',code_value,'processing_id',proc_id,'revision',p->'revision'));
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
   select count(*) into n from public.laundry_wash_items where batch_id=b.id;
   cap:=laundry_private.machine_load_capacity(m,array(select i.code from public.laundry_wash_items i where i.batch_id=b.id));
   if m is null or m->>'kind' is distinct from b.machine_kind or cap<1 or cap<n then raise exception 'MACHINE_CAPACITY_REQUIRED';end if;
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
   events=events||jsonb_build_array(jsonb_build_object('at',now(),'action','start','actor',actor,'machineId',m->>'id','programId',t->>'id','previousProgramId',b.program_id,'previousProcessingId',b.processing_id,'minutes',t->'value')) where id=b.id;
   update public.laundry_lots ll set data=jsonb_set(ll.data,'{rows}',(select coalesce(jsonb_agg(case when exists(select 1 from public.laundry_wash_items wi where wi.lot_id=ll.id and wi.batch_id=b.id and wi.code=r->>'code') then r||jsonb_build_object('processingId',proc_id,'processingName',(select data->>'name' from public.laundry_processing where id=proc_id),'washProgramId',t->>'id','washProgramName',t->>'name') else r end order by x.ord),'[]'::jsonb) from jsonb_array_elements(ll.data->'rows') with ordinality x(r,ord))) where ll.id=b.lot_id;
  end if;
 end if;
 if p_action in ('acquire','start','interrupt') then perform laundry_private.wash_sync_product_phases();end if;
 if p_action not in ('read','switch') then insert into public.laundry_audit(actor_email,actor_id,action,details) values(actor,auth.uid()::text,'wash_batch_'||p_action,jsonb_build_object('lotId',lid,'batchId',coalesce(b.id,null),'programId',p->>'programId'));end if;
 if p_action='acquire' then return laundry_private.laundry_authenticated('snapshot','{}');end if;
 return jsonb_build_object('admin',who->>'role'='admin','myStations',coalesce((select o->'skills' from jsonb_array_elements(d->'operators') o where lower(o->>'email')=lower(actor) and coalesce(o->>'active','true')='true' limit 1),'[]'::jsonb),'serverTime',now(),'machines',d->'machines','types',d->'types','tickets',d->'tickets','stations',d->'stations',
 'links',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from public.laundry_wash_links x),
 'batches',(select coalesce(jsonb_agg(to_jsonb(x)||jsonb_build_object('quantity',(select count(*) from public.laundry_wash_items i where i.batch_id=x.id),'productTypes',laundry_private.machine_product_types(x.id)) order by x.created_at),'[]') from (select * from public.laundry_wash_batches where archived_at is null) x where x.state<>'estimated' or x.lot_id=lid or x.load_group_id in (select g.load_group_id from public.laundry_wash_batches g where g.lot_id=lid and g.load_group_id is not null) or x.expected_end>now()-interval '1 day'));
end $function$
;