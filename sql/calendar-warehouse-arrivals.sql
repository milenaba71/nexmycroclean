create table laundry_private.calendar_warehouse_arrivals (
 appointment_id text not null,
 arrival text not null,
 marked_at timestamptz not null default now(),
 marked_by uuid not null,
 primary key(appointment_id,arrival)
);
create index on laundry_private.calendar_warehouse_arrivals(arrival);
alter table laundry_private.calendar_warehouse_arrivals enable row level security;
revoke all on laundry_private.calendar_warehouse_arrivals from public,anon,authenticated;

create function laundry_private.calendar_warehouse_arrivals(p_start date,p_appointment text,p_arrival text,p_received boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform laundry_private.laundry_authenticated('version','{}'::jsonb);
 if p_appointment is not null then
  perform laundry_private.require_permission('lots_work');
  if p_arrival is null or p_received is null then raise exception 'APPOINTMENT_UNAVAILABLE'; end if;
  perform 1 from public.laundry_production p
  where p.id and exists (
   select 1 from jsonb_array_elements(p.data->'calendars') c
   where c->>'id'=p_appointment and c->>'arrival'=p_arrival and c->>'cancelled' is distinct from 'true'
  ) for share;
  if not found then raise exception 'APPOINTMENT_UNAVAILABLE'; end if;
  if p_received then
   insert into laundry_private.calendar_warehouse_arrivals(appointment_id,arrival,marked_by)
   values(p_appointment,p_arrival,auth.uid()) on conflict do nothing;
  else
   delete from laundry_private.calendar_warehouse_arrivals where appointment_id=p_appointment and arrival=p_arrival;
  end if;
  return jsonb_build_object('received',p_received);
 end if;
 if p_start is null then raise exception 'INVALID_WEEK';end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',a.appointment_id,'arrival',a.arrival)),'[]'::jsonb)
  from laundry_private.calendar_warehouse_arrivals a
  where a.arrival>=to_char(p_start,'YYYY-MM-DD') and a.arrival<to_char(p_start+7,'YYYY-MM-DD'));
end $$;

create function public.laundry_calendar_warehouse_arrivals(p_start date default null,p_appointment text default null,p_arrival text default null,p_received boolean default null)
returns jsonb language sql security invoker set search_path='' as $$
 select laundry_private.calendar_warehouse_arrivals(p_start,p_appointment,p_arrival,p_received);
$$;
revoke all on function laundry_private.calendar_warehouse_arrivals(date,text,text,boolean),public.laundry_calendar_warehouse_arrivals(date,text,text,boolean) from public,anon,authenticated;
grant execute on function laundry_private.calendar_warehouse_arrivals(date,text,text,boolean),public.laundry_calendar_warehouse_arrivals(date,text,text,boolean) to authenticated;
