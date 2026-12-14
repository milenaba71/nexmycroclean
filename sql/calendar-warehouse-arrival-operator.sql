alter table laundry_private.calendar_warehouse_arrivals
 add column marked_by_name text;

update laundry_private.calendar_warehouse_arrivals a
set marked_by_name=nullif(btrim(m.name),'')
from auth.users u
join public.laundry_members m on m.email=lower(u.email)
where u.id=a.marked_by and nullif(btrim(m.name),'') is not null;

create or replace function laundry_private.calendar_warehouse_arrivals(p_start date,p_appointment text,p_arrival text,p_received boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 operator_name text;
 receipt jsonb;
begin
 operator_name:=nullif(btrim(laundry_private.laundry_authenticated('version','{}'::jsonb)#>>'{user,name}'),'');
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
   insert into laundry_private.calendar_warehouse_arrivals(appointment_id,arrival,marked_by,marked_by_name)
   values(p_appointment,p_arrival,auth.uid(),operator_name) on conflict do nothing;
   select jsonb_build_object('received',true,'markedByName',a.marked_by_name) into receipt
   from laundry_private.calendar_warehouse_arrivals a
   where a.appointment_id=p_appointment and a.arrival=p_arrival;
   return coalesce(receipt,jsonb_build_object('received',false));
  end if;
  delete from laundry_private.calendar_warehouse_arrivals where appointment_id=p_appointment and arrival=p_arrival;
  return jsonb_build_object('received',false);
 end if;
 if p_start is null then raise exception 'INVALID_WEEK';end if;
 return (select coalesce(jsonb_agg(jsonb_build_object(
   'id',a.appointment_id,'arrival',a.arrival,'markedByName',a.marked_by_name
  )),'[]'::jsonb)
  from laundry_private.calendar_warehouse_arrivals a
  where a.arrival>=to_char(p_start,'YYYY-MM-DD') and a.arrival<to_char(p_start+7,'YYYY-MM-DD'));
end $$;
