begin;

do $migration$
declare
  definition text;
  original_clause constant text := $original$  if not laundry_private.quality_samples_resolved(lot_rows,config.samples,config.expanded) then return false;end if;
  if coalesce(latest.scope->>(r->>'code')=laundry_private.quality_sample_fingerprint(r),false) then return true;end if;$original$;
  updated_clause constant text := $updated$  if not laundry_private.quality_samples_resolved(lot_rows,config.samples,config.expanded) then return false;end if;
  if coalesce(latest.scope->>(r->>'code')=laundry_private.quality_sample_fingerprint(r),false) then return true;end if;

  -- Three conforming samples cover other ready garments in the same lot.
  if latest.outcome = 'pass'
    and jsonb_array_length(laundry_private.quality_live_samples(lot_rows, config.samples)) = 3
    and laundry_private.quality_individual_item_ready(lid, r)
    and not coalesce((
      select item.outcome = 'fail'
      from laundry_private.quality_item_verifications item
      where item.lot_id = lid and item.code = r->>'code'
        and item.sample_revision = latest.lot_revision
      order by item.id desc
      limit 1
    ), false)
  then
    return true;
  end if;$updated$;
begin
  select pg_get_functiondef('laundry_private.quality_released(bigint,jsonb)'::regprocedure)
    into definition;
  if strpos(definition, original_clause) = 0
    or strpos(definition, updated_clause) > 0
    or strpos(definition, 'quality_item_verifications') = 0
  then
    raise exception 'Unexpected definition of laundry_private.quality_released';
  end if;
  execute replace(definition, original_clause, updated_clause);
end
$migration$;

commit;
