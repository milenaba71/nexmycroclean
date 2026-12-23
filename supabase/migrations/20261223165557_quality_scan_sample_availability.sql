begin;

-- Share the existing sample selection rules between the dialog and scan preflight.
create function laundry_private.quality_sample_candidates(
 lid bigint, lot_rows jsonb, samples_value jsonb, expanded_value boolean, additional_allowed boolean
) returns jsonb
language sql stable set search_path='' as $$
 with sampling as (
  select jsonb_array_length(coalesce(samples_value,'[]')) <
    (case when expanded_value then 3 else 1 end) or exists (
    select 1 from jsonb_array_elements(samples_value) s
    join jsonb_array_elements(lot_rows) retired on retired->>'code'=s->>'code'
    where retired->>'state'='Dismesso'
  ) as slot_available
 )
 select coalesce(jsonb_agg(r->>'code' order by position),'[]')
 from jsonb_array_elements(lot_rows) with ordinality as rows(r,position)
 cross join sampling
 where case
  when slot_available or exists (
   select 1 from jsonb_array_elements(samples_value) s where s->>'code'=r->>'code'
  ) then laundry_private.quality_row_ready_for_lot(lid,r)
  when additional_allowed then
   laundry_private.quality_row_ready_for_lot(lid,r) and not laundry_private.quality_released(lid,r)
  else false
 end;
$$;
revoke all on function laundry_private.quality_sample_candidates(bigint,jsonb,jsonb,boolean,boolean) from public,anon,authenticated;

do $migration$
declare
 definition text;
 scan_tail text := $old$  if not found then raise exception 'LOT_NOT_FOUND';end if;
  return result;
 end if;
 -- Same lock order as normal lot writes, preventing a release racing an exit.$old$;
 full_options text := $old$  'sample_candidates',coalesce((select jsonb_agg(r->>'code') from jsonb_array_elements(l->'rows') r
   where laundry_private.quality_row_ready_for_lot(lid,r) and (
    exists(select 1 from jsonb_array_elements(coalesce(config.samples,'[]')) s where s->>'code'=r->>'code')
    or jsonb_array_length(coalesce(config.samples,'[]'))<(case when config.expanded then 3 else 1 end)
    or exists(select 1 from jsonb_array_elements(config.samples) s where exists(select 1 from jsonb_array_elements(l->'rows') retired where retired->>'code'=s->>'code' and retired->>'state'='Dismesso'))
    or (additional_allowed and not laundry_private.quality_released(lid,r)))),'[]'),$old$;
begin
 select pg_get_functiondef('laundry_private.quality_control(text,jsonb)'::regprocedure) into definition;
 if strpos(definition,scan_tail)=0 or strpos(definition,full_options)=0 then
  raise exception 'Unexpected quality_control definition';
 end if;
 definition:=replace(definition,scan_tail,$new$  if not found then raise exception 'LOT_NOT_FOUND';end if;
  if result->'enabled'='true' and result->'eligible'<>'[]' and result->'released'='[]' then
   -- Only blocked exits need the selection state. These reads acquire no write locks.
   select q.data into l from public.laundry_lots q where q.id=lid;
   select * into config from public.laundry_lot_quality where lot_id=lid;
   additional_allowed:=laundry_private.quality_additional_sample_allowed(lid,l->'rows',config.samples,config.expanded);
   result:=result||jsonb_build_object(
    'can_record_sample',laundry_private.quality_sample_candidates(
      lid,l->'rows',config.samples,config.expanded,additional_allowed)<>'[]',
    'sample_limit_reached',jsonb_array_length(config.samples)>=3);
  end if;
  return result;
 end if;
 -- Same lock order as normal lot writes, preventing a release racing an exit.$new$);
 definition:=replace(definition,full_options,$new$  'sample_candidates',laundry_private.quality_sample_candidates(lid,l->'rows',config.samples,config.expanded,additional_allowed),$new$);
 execute definition;
end $migration$;

commit;
