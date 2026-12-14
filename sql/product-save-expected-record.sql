-- Product forms that send the original row can save across unrelated global revisions.
-- Older forms still use the global revision. All checks happen under the same lock.
do $migration$
declare
 definition text:=pg_get_functiondef('laundry_private.product_save_core(jsonb,jsonb)'::regprocedure);
 revision_guard text:=$old$ if (p_payload->>'revision')::bigint is distinct from rev then raise exception 'REVISION_CONFLICT';end if;$old$;
 record_lookup text:=$old$ if original_id is not null then select data into previous from public.laundry_products where id=original_id;if previous is null then raise exception 'UNKNOWN_PRODUCT';end if;end if;$old$;
begin
 if length(definition)-length(replace(definition,revision_guard,''))<>length(revision_guard)
  or length(definition)-length(replace(definition,record_lookup,''))<>length(record_lookup) then
  raise exception 'Unexpected product save definition';
 end if;
 definition:=replace(definition,revision_guard,$new$
 if (nullif(p_payload->>'original_id','') is null or not (p_payload ? 'expected_product'))
   and (p_payload->>'revision')::bigint is distinct from rev then raise exception 'REVISION_CONFLICT';end if;$new$);
 definition:=replace(definition,record_lookup,$new$
 if original_id is not null then
  select data into previous from public.laundry_products where id=original_id for update;
  if previous is null then raise exception 'UNKNOWN_PRODUCT';end if;
  if p_payload ? 'expected_product' and (p_payload->'expected_product') is distinct from previous then
   raise exception 'PRODUCT_CHANGED_DURING_EDIT';
  end if;
 end if;$new$);
 execute definition;
end
$migration$;
