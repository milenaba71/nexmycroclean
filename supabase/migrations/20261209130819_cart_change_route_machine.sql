-- Change program and destination machine for a pending cart without starting or recreating it.
-- Omitting machineId keeps the old-machine behavior for clients already open.
create or replace function laundry_private.cart_change_program(p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare who jsonb; b public.laundry_wash_batches; d jsonb; l jsonb; t jsonb; m jsonb;
 proc_id text; proc_name text; codes text[]; n integer; cap integer; next_state text; ev jsonb;
begin
 who:=laundry_private.laundry_authenticated('version','{}')->'user';
 perform laundry_private.require_permission('production_execute');
 if coalesce(who->>'role','') not in ('admin','operator') then raise exception 'FORBIDDEN';end if;
 -- Same serialization lock used by scans, route changes and machine starts.
 perform 1 from public.laundry_meta where id for update;
 select data into d from public.laundry_production where id for update;
 select * into b from public.laundry_wash_batches where id=(p->>'batchId')::uuid for update;
 if b.id is null then raise exception 'BATCH_NOT_FOUND';end if;
 perform laundry_private.require_water_batch_skill(b.id);
 if b.archived_at is not null or b.started_at is not null or b.load_group_id is not null
  or b.state not in ('gathering','ready') then raise exception 'CART_PROGRAM_ALREADY_STARTED';end if;
 select data into l from public.laundry_lots where id=b.lot_id for update;
 if l is null or l->>'archived'='true' then raise exception 'CARTS_CHANGED_REFRESH';end if;
 select array_agg(code order by code),count(*) into codes,n from public.laundry_wash_items where batch_id=b.id;
 if n=0 or p->>'expectedProgramId' is distinct from b.program_id
  or p->>'expectedMachineId' is distinct from b.machine_id
  or (p->>'expectedQuantity')::integer is distinct from n
  or (p->>'expectedEvents')::integer is distinct from jsonb_array_length(b.events)
 then raise exception 'CARTS_CHANGED_REFRESH';end if;
 if (select count(*) from jsonb_array_elements(l->'rows') r where r->>'code'=any(codes))<>n
  or exists(select 1 from jsonb_array_elements(l->'rows') r where r->>'code'=any(codes) and
   (coalesce(r->>'state','') not in ('Entrato','In lavorazione') or r->>'washed'='true'
    or r->>'completed'='true' or nullif(r->>'foldedAt','') is not null))
 then raise exception 'BATCH_PRODUCTS_ALREADY_PROCESSED';end if;
 select x into t from jsonb_array_elements(d->'types') x where x->>'id'=p->>'programId'
  and coalesce(x->>'active','true')='true' and x->>'mode'='machine' and x->>'machineKind' in ('water','decon','dry');
 select x into m from jsonb_array_elements(d->'machines') x where x->>'id'=coalesce(nullif(p->>'machineId',''),b.machine_id)
  and coalesce(x->>'active','true')='true' and x->>'kind'=t->>'machineKind';
 if t is null or m is null then raise exception 'INVALID_PROGRAM_LINK';end if;
 if coalesce((t->>'value')::numeric,0)<=0 then raise exception 'CYCLE_DURATION_REQUIRED';end if;
 select w.processing_id,lp.data->>'name' into proc_id,proc_name from public.laundry_wash_links w
 join public.laundry_processing lp on lp.id=w.processing_id and lp.data->>'active'='true' and lp.data->>'wash'='true'
 where w.program_id=t->>'id';
 if proc_id is null then raise exception 'INVALID_PROGRAM_LINK';end if;
 if not exists(select 1 from jsonb_array_elements(d->'stations') s where s->>'id'=t->>'station'
  and coalesce(s->>'active','true')='true') then raise exception 'STATION_INACTIVE';end if;
 if t->>'machineKind'='water' and who->>'role'<>'admin' and not exists(
  select 1 from jsonb_array_elements(d->'operators') o where lower(o->>'email')=lower(who->>'email')
  and coalesce(o->>'active','true')='true' and coalesce(o->'skills','[]') ? (t->>'station'))
 then raise exception 'STATION_SKILL_REQUIRED';end if;
 cap:=laundry_private.machine_load_capacity(m,codes);
 if cap is null or cap<1 or n>cap then raise exception 'MACHINE_CAPACITY_REQUIRED';end if;
 next_state:=case when n>=cap then 'ready' else 'gathering' end;
 ev:=jsonb_build_object('at',now(),'time',to_char(now() at time zone 'Europe/Rome','DD/MM/YYYY, HH24:MI:SS'),
  'action','Programma del carrello modificato','actor',who->>'name','actorEmail',who->>'email',
  'batchId',b.id,'cartNumber',b.cart_number,'previousProgramId',b.program_id,'previousProgramName',b.program_name,
  'programId',t->>'id','programName',t->>'name','quantity',n,
  'previousMachineId',b.machine_id,'previousMachineName',b.machine_name,'previousMachineKind',b.machine_kind,
  'machineId',m->>'id','machineName',m->>'name','machineKind',m->>'kind');
 update public.laundry_wash_batches set program_id=t->>'id',program_name=t->>'name',processing_id=proc_id,
  machine_id=m->>'id',machine_name=m->>'name',machine_kind=m->>'kind',
  capacity=cap,state=next_state,events=events||jsonb_build_array(ev) where id=b.id;
 update public.laundry_lots set data=jsonb_set(jsonb_set(l,'{rows}',(
  select jsonb_agg(case when r->>'code'=any(codes) then r||jsonb_build_object('processingId',proc_id,
   'processingName',proc_name,'washProgramId',t->>'id','washProgramName',t->>'name','washBatchState',next_state)
   else r end order by ord) from jsonb_array_elements(l->'rows') with ordinality x(r,ord))),
  '{events}',coalesce(l->'events','[]')||jsonb_build_array(ev)) where id=b.lot_id;
 update public.laundry_meta set revision=revision+1 where id;
 insert into public.laundry_audit(actor_email,actor_id,action,details)
 values(who->>'email',auth.uid()::text,'wash_cart_change_program',ev);
 return jsonb_build_object('programChanged',true,'batchId',b.id,'cartNumber',b.cart_number,'quantity',n);
end $$;
revoke all on function laundry_private.cart_change_program(jsonb) from public,anon;
grant execute on function laundry_private.cart_change_program(jsonb) to authenticated;

