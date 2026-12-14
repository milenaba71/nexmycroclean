create function laundry_private.calendar_warehouse_arrival_read(p_start date)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform laundry_private.laundry_authenticated('version','{}'::jsonb);
 if p_start is null then raise exception 'INVALID_WEEK'; end if;
 return (
  select coalesce(jsonb_agg(jsonb_build_object(
   'id',a.appointment_id,'arrival',a.arrival,'markedByName',nullif(btrim(m.name),'')
  )),'[]'::jsonb)
  from laundry_private.calendar_warehouse_arrivals a
  left join auth.users u on u.id=a.marked_by
  left join public.laundry_members m on m.email=lower(u.email)
  where a.arrival>=to_char(p_start,'YYYY-MM-DD') and a.arrival<to_char(p_start+7,'YYYY-MM-DD')
 );
end $$;

create function public.laundry_calendar_warehouse_arrival_read(p_start date)
returns jsonb language sql security invoker set search_path='' as $$
 select laundry_private.calendar_warehouse_arrival_read(p_start);
$$;

revoke all on function laundry_private.calendar_warehouse_arrival_read(date),public.laundry_calendar_warehouse_arrival_read(date) from public,anon,authenticated;
grant execute on function laundry_private.calendar_warehouse_arrival_read(date),public.laundry_calendar_warehouse_arrival_read(date) to authenticated;
