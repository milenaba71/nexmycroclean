CREATE OR REPLACE FUNCTION laundry_private.dry_guard_lot()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if exists(select 1 from public.laundry_wash_items wi join public.laundry_wash_batches b on b.id=wi.batch_id
 cross join lateral jsonb_array_elements(new.data->'rows') r
 where wi.lot_id=new.id and r->>'code'=wi.code and b.requires_drying and not laundry_private.dry_done(b.id)
 and (nullif(r->>'foldedAt','') is not null or r->>'state'='Uscito')
 and not exists(select 1 from jsonb_array_elements(old.data->'rows') o where o->>'code'=wi.code and coalesce(o->>'foldedAt','')=coalesce(r->>'foldedAt','') and o->>'state'=r->>'state')) then raise exception 'DRYING_REQUIRED';end if;
 return new;
end $function$;

CREATE OR REPLACE FUNCTION laundry_private.product_requires_folding(code text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select not coalesce((select (case when lower(btrim(coalesce(data->>'type',''))) not in ('','da definire') then btrim(data->>'type') else id end)
 ~* '^([0-9]+[[:space:]]+)?materass[oi]($|[[:space:]-])' from public.laundry_products where id=code),false)
$function$;

CREATE OR REPLACE FUNCTION laundry_private.quality_row_ready(r jsonb)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce(r->>'state','') in ('Entrato','In lavorazione')
 and r->>'completed'='true'
 and not exists(select 1 from unnest(array['repair','relabel','verify','rewashPending','discard','discardReview']) k where r->>k='true')
 and (coalesce(r->>'washBatchId','')='' or (r->>'completed'='true' and (coalesce(r->>'foldedAt','')<>'' or not laundry_private.product_requires_folding(r->>'code'))))
 and (coalesce(r->>'requiresDrying','false')<>'true' or r->>'dryState'='done');
$function$;

CREATE OR REPLACE FUNCTION laundry_private.wash_batch_guard_lot()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if exists(select 1 from public.laundry_wash_items wi join public.laundry_wash_batches b on b.id=wi.batch_id
 cross join lateral jsonb_array_elements(new.data->'rows') r
 where wi.lot_id=new.id and r->>'code'=wi.code and b.state<>'estimated'
 and (r->>'state'='Uscito' or r->>'washed'='true' or r->>'completed'='true')
 and not exists(select 1 from jsonb_array_elements(old.data->'rows') o where o->>'code'=wi.code and o->>'state'=r->>'state' and coalesce(o->>'washed','false')=coalesce(r->>'washed','false') and coalesce(o->>'completed','false')=coalesce(r->>'completed','false'))) then raise exception 'WASH_BATCH_IN_PROGRESS';end if;
 if exists(select 1 from public.laundry_wash_items wi join public.laundry_wash_batches b on b.id=wi.batch_id
 cross join lateral jsonb_array_elements(new.data->'rows') r
 where wi.lot_id=new.id and r->>'code'=wi.code and r->>'state'='Uscito'
 and exists(select 1 from jsonb_array_elements(old.data->'rows') o where o->>'code'=wi.code and o->>'state'<>'Uscito')
 and (not exists(select 1 from jsonb_array_elements(old.data->'rows') o where o->>'code'=wi.code and o->>'completed'='true' and (nullif(o->>'foldedAt','') is not null or not laundry_private.product_requires_folding(o->>'code')))
 or r->>'repair'='true' or r->>'relabel'='true' or r->>'verify'='true' or r->>'rewashPending'='true')) then raise exception 'PRODUCT_NOT_READY_FOR_EXIT';end if;
 return new;
end $function$;
