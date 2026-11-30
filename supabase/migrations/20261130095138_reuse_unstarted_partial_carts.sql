-- Reuse the oldest unstarted compatible partial cart, even after a finish/switch.
-- Both callers already hold laundry_meta FOR UPDATE: scans cannot overfill a cart.
-- Preserve function ACLs, authentication and all existing phase/start guards.
do $migration$
declare definition text;
begin
 select pg_get_functiondef('laundry_private.lot_update_route(jsonb)'::regprocedure) into definition;
 if position($before$select b.id into bid from public.laundry_wash_batches b where b.lot_id=lid and b.program_id=t->>'id' and b.machine_id=m->>'id' and b.state='gathering' and b.started_at is null and b.capacity=cap
         and (select count(*) from public.laundry_wash_items i where i.batch_id=b.id)<cap order by b.created_at limit 1 for update;$before$ in definition)=0 then raise exception 'Unexpected definition for lot_update_route(jsonb)';end if;
 definition:=replace(definition,$before$select b.id into bid from public.laundry_wash_batches b where b.lot_id=lid and b.program_id=t->>'id' and b.machine_id=m->>'id' and b.state='gathering' and b.started_at is null and b.capacity=cap
         and (select count(*) from public.laundry_wash_items i where i.batch_id=b.id)<cap order by b.created_at limit 1 for update;$before$,$after$select b.id into bid from public.laundry_wash_batches b where b.lot_id=lid and b.program_id=t->>'id' and b.machine_id=m->>'id'
         and b.state in ('gathering','ready') and b.started_at is null and b.archived_at is null and b.load_group_id is null and b.capacity=cap
         and (select count(*) from public.laundry_wash_items i where i.batch_id=b.id)<cap order by b.created_at,b.id limit 1 for update;$after$);
 execute definition;
 select pg_get_functiondef('laundry_private.lot_update_route(jsonb)'::regprocedure) into definition;
 if position($before$if n>=cap then update public.laundry_wash_batches set state='ready' where id=bid; end if;$before$ in definition)=0 then raise exception 'Unexpected definition for lot_update_route(jsonb)';end if;
 definition:=replace(definition,$before$if n>=cap then update public.laundry_wash_batches set state='ready' where id=bid; end if;$before$,$after$update public.laundry_wash_batches set state=case when n>=cap then 'ready' else 'gathering' end where id=bid;$after$);
 execute definition;
 select pg_get_functiondef('laundry_private.wash_batch_control_single(text,jsonb)'::regprocedure) into definition;
 if position($before$select * into b from public.laundry_wash_batches where lot_id=lid and program_id=t->>'id' and machine_id=m->>'id' and archived_at is null and state='gathering' and load_group_id is null and capacity=cap order by created_at limit 1 for update;$before$ in definition)=0 then raise exception 'Unexpected definition for wash_batch_control_single(text,jsonb)';end if;
 definition:=replace(definition,$before$select * into b from public.laundry_wash_batches where lot_id=lid and program_id=t->>'id' and machine_id=m->>'id' and archived_at is null and state='gathering' and load_group_id is null and capacity=cap order by created_at limit 1 for update;$before$,$after$select candidate.* into b from public.laundry_wash_batches candidate
  where candidate.lot_id=lid and candidate.program_id=t->>'id' and candidate.machine_id=m->>'id'
    and candidate.archived_at is null and candidate.started_at is null
    and candidate.state in ('gathering','ready') and candidate.load_group_id is null and candidate.capacity=cap
    and (select count(*) from public.laundry_wash_items i where i.batch_id=candidate.id)<cap
  order by candidate.created_at,candidate.id limit 1 for update;$after$);
 execute definition;
 select pg_get_functiondef('laundry_private.wash_batch_control_single(text,jsonb)'::regprocedure) into definition;
 if position($before$if n>=cap then update public.laundry_wash_batches set state='ready' where id=b.id;end if;$before$ in definition)=0 then raise exception 'Unexpected definition for wash_batch_control_single(text,jsonb)';end if;
 definition:=replace(definition,$before$if n>=cap then update public.laundry_wash_batches set state='ready' where id=b.id;end if;$before$,$after$update public.laundry_wash_batches set state=case when n>=cap then 'ready' else 'gathering' end where id=b.id;$after$);
 execute definition;
end $migration$;
