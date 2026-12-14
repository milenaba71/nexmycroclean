create function laundry_private.floor_calendar()
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 calendar jsonb := laundry_private.client_calendar('read','{}');
 appointments jsonb := coalesce(calendar#>'{production,data,calendars}','[]');
 schedules jsonb := coalesce(calendar->'schedules','[]');
begin
 return jsonb_build_object(
  'appointments',appointments,
  'schedules',schedules,
  'clientNames',(
   select coalesce(jsonb_object_agg(c.id,c.data->>'name'),'{}')
   from public.laundry_clients c
   join (
    select value->>'clientId' as id from jsonb_array_elements(appointments)
    union
    select value->>'clientId' from jsonb_array_elements(schedules)
   ) calendar_client on calendar_client.id=c.id
  )
 );
end $$;

create function public.laundry_floor_calendar()
returns jsonb language sql security invoker set search_path='' as $$
 select laundry_private.floor_calendar();
$$;

revoke all on function laundry_private.floor_calendar(),public.laundry_floor_calendar() from public,anon,authenticated;
grant execute on function laundry_private.floor_calendar(),public.laundry_floor_calendar() to authenticated;

create policy "calendar broadcast for current laundry sessions"
on realtime.messages for select to authenticated
using (
 extension='broadcast'
 and (select realtime.topic())='mycroclean:calendar'
 and (select laundry_private.laundry_authenticated('version','{}'::jsonb)) is not null
);

create function laundry_private.broadcast_calendar_change()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform realtime.send('{}'::jsonb,'changed','mycroclean:calendar',true);
 return null;
end $$;

revoke all on function laundry_private.broadcast_calendar_change() from public,anon,authenticated;

create trigger floor_calendar_appointments_changed
after update of data on public.laundry_production
for each row when ((old.data->'calendars') is distinct from (new.data->'calendars'))
execute function laundry_private.broadcast_calendar_change();

create trigger floor_calendar_schedules_changed
after insert or update or delete on laundry_private.client_schedules
for each statement execute function laundry_private.broadcast_calendar_change();

create trigger floor_calendar_receipts_changed
after insert or delete on laundry_private.calendar_warehouse_arrivals
for each row execute function laundry_private.broadcast_calendar_change();
