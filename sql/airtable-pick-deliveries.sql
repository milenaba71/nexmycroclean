create or replace function laundry_private.airtable_pick_deliveries_read()
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform laundry_private.laundry_authenticated('version','{}'::jsonb);
 return (
  with pending as (
   select p.id,p.data,
    case when dates.with_due=dates.links and dates.different_dates=1 then dates.due end as due
   from laundry_private.airtable_pick p
   cross join lateral (
    select count(*) as links,count(valid.due) as with_due,
     count(distinct valid.due) as different_dates,min(valid.due) as due
    from jsonb_array_elements_text(p.data->'orderIds') as link(id)
    left join public.laundry_airtable_orders o on o.id=link.id
    cross join lateral (
     select case when o.data->>'due' ~ '^\d{4}-\d{2}-\d{2}$'
       and pg_input_is_valid(o.data->>'due','date') then (o.data->>'due')::date end as due
    ) valid
   ) dates
   where regexp_replace(lower(btrim(p.data->>'status')),'^[^a-z]+','')
    in ('da evadere','parzialmente evaso','da consegnare','parzialmente consegnato')
    and (p.data->>'requested')::numeric > greatest(0,(p.data->>'departing')::numeric)
  )
  select jsonb_build_object(
   'today',(now() at time zone 'Europe/Rome')::date,
   'sourceReadAt',(select max(source_read_at) from laundry_private.airtable_pick),
   'items',coalesce(jsonb_agg(data||jsonb_build_object('id',id,'due',due)
    order by due nulls last,data->>'number',id),'[]')
  )
  from pending
 );
end $$;

create or replace function public.laundry_airtable_pick_deliveries()
returns jsonb language sql security invoker set search_path='' as $$
 select laundry_private.airtable_pick_deliveries_read();
$$;
revoke all on function laundry_private.airtable_pick_deliveries_read(),public.laundry_airtable_pick_deliveries()
 from public,anon,authenticated;
grant execute on function laundry_private.airtable_pick_deliveries_read(),public.laundry_airtable_pick_deliveries()
 to authenticated;
