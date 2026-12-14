-- Keep the product types and quantities as recorded at the start of each wash.
create table laundry_private.wash_trace_cycles (
 batch_id uuid not null,
 started_at timestamptz not null,
 state text not null,
 completed_at timestamptz,
 details jsonb not null,
 primary key(batch_id,started_at)
);
create index wash_trace_started_at on laundry_private.wash_trace_cycles(started_at);
alter table laundry_private.wash_trace_cycles enable row level security;
revoke all on laundry_private.wash_trace_cycles from public,anon,authenticated;

create function laundry_private.wash_trace_completion(p_events jsonb,p_started timestamptz)
returns timestamptz language sql stable set search_path='' as $$
 select max(recorded_at)
 from (
  select case when pg_input_is_valid(e->>'at','timestamp with time zone') then (e->>'at')::timestamptz end as recorded_at
  from jsonb_array_elements(p_events) e
  where e->>'action' in ('operator_cycle_end','manual_completion_reported_by_user')
 ) ends
 where p_started is null or recorded_at>=p_started;
$$;

create function laundry_private.wash_trace_details(p_batch public.laundry_wash_batches)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
  'lotId',p_batch.lot_id,'lotDate',l.data->>'date','client',l.data->>'client',
  'department',l.data->>'departmentName','cartNumber',p_batch.cart_number,
  'program',p_batch.program_name,'machine',p_batch.machine_name,'machineKind',p_batch.machine_kind,
  'durationMinutes',p_batch.duration_minutes,'expectedEnd',p_batch.expected_end,
  'types',laundry_private.machine_product_types(p_batch.id)
 )
 from (select 1) base left join public.laundry_lots l on l.id=p_batch.lot_id;
$$;

create function laundry_private.wash_trace_capture()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
  if old.state in ('running','blocked') then
   update laundry_private.wash_trace_cycles set state='removed'
   where batch_id=old.id and started_at=old.started_at;
  end if;
  return null;
 end if;

 if tg_op='UPDATE' and old.started_at is not null and new.started_at is null then
  update laundry_private.wash_trace_cycles set state='cancelled',completed_at=null
  where batch_id=old.id and started_at=old.started_at;
 end if;
 if new.started_at is null then return null; end if;

 if tg_op='INSERT' or new.started_at is distinct from old.started_at then
  insert into laundry_private.wash_trace_cycles(batch_id,started_at,state,completed_at,details)
  values(new.id,new.started_at,new.state,laundry_private.wash_trace_completion(new.events,new.started_at),
    laundry_private.wash_trace_details(new))
  on conflict do nothing;
 elsif new.state is distinct from old.state or new.events is distinct from old.events then
  update laundry_private.wash_trace_cycles
  set state=new.state,completed_at=laundry_private.wash_trace_completion(new.events,new.started_at)
  where batch_id=new.id and started_at=new.started_at;
 end if;
 return null;
end $$;

revoke all on function laundry_private.wash_trace_completion(jsonb,timestamptz),
 laundry_private.wash_trace_details(public.laundry_wash_batches),laundry_private.wash_trace_capture()
 from public,anon,authenticated;

create trigger wash_trace_capture
after insert or update of started_at,state,events or delete on public.laundry_wash_batches
for each row execute function laundry_private.wash_trace_capture();

create function laundry_private.wash_trace_read(p_from date,p_to date,p_type text,p_offset integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 range_start timestamptz;
 range_end timestamptz;
 query text:=lower(btrim(coalesce(p_type,'')));
begin
 perform laundry_private.laundry_authenticated('version','{}'::jsonb);
 if p_from is null or p_to is null or p_to<p_from or coalesce(p_offset,-1)<0 or length(query)>120 then
  raise exception 'INVALID_WASH_TRACE_FILTER';
 end if;
 range_start:=p_from::timestamp at time zone 'Europe/Rome';
 range_end:=(p_to+1)::timestamp at time zone 'Europe/Rome';
 return (
  with cycles as (
   select t.batch_id,t.started_at as cycle_at,t.started_at,t.state,t.completed_at,t.details,false as reconstructed
   from laundry_private.wash_trace_cycles t where t.started_at>=range_start and t.started_at<range_end
   union all
   select b.id,legacy.cycle_at,b.started_at,b.state,legacy.completed_at,
    laundry_private.wash_trace_details(b),true
   from public.laundry_wash_batches b
   cross join lateral (
    select laundry_private.wash_trace_completion(b.events,b.started_at) as completed_at
   ) completion
   cross join lateral (
    select completion.completed_at,coalesce(b.started_at,completion.completed_at,b.expected_end) as cycle_at
   ) legacy
   where (b.started_at is not null or b.state='estimated')
    and legacy.cycle_at>=range_start and legacy.cycle_at<range_end
    and not exists (
     select 1 from laundry_private.wash_trace_cycles t where t.batch_id=b.id and t.started_at=b.started_at
    )
  ), matched as materialized (
   select c.batch_id,c.cycle_at,c.started_at,c.state,c.completed_at,c.reconstructed,c.details-'types' as details,
    t->>'name' as product_type,(t->>'quantity')::integer as quantity
   from cycles c cross join lateral jsonb_array_elements(c.details->'types') t
   where query='' or strpos(lower(t->>'name'),query)>0
  ), page as (
   select * from matched order by cycle_at desc,batch_id,product_type offset p_offset limit 30
  )
  select jsonb_build_object('total',(select count(*) from matched),
   'items',coalesce(jsonb_agg(to_jsonb(page) order by cycle_at desc,batch_id,product_type),'[]'::jsonb))
  from page
 );
end $$;

create function public.laundry_wash_trace(p_from date,p_to date,p_type text default '',p_offset integer default 0)
returns jsonb language sql security invoker set search_path='' as $$
 select laundry_private.wash_trace_read(p_from,p_to,p_type,p_offset);
$$;
revoke all on function laundry_private.wash_trace_read(date,date,text,integer),public.laundry_wash_trace(date,date,text,integer)
 from public,anon,authenticated;
grant execute on function laundry_private.wash_trace_read(date,date,text,integer),public.laundry_wash_trace(date,date,text,integer)
 to authenticated;
