-- Jackets and flame-resistant coveralls on the dry-cleaning route can dispatch
-- after a saved fold. Preserve the separate quality flow for clean-room garments.
create or replace function laundry_private.dry_outerwear_dispatch(lid bigint,r jsonb)
returns boolean language sql stable set search_path='' as $$
 select r->>'washed'='true' and exists (
  select 1 from public.laundry_products p
  join public.laundry_wash_items wi on wi.code=p.id and wi.lot_id=lid
  join public.laundry_wash_batches b on b.id=wi.batch_id and b.id::text=r->>'washBatchId'
  where p.id=r->>'code'
   and upper(btrim(p.data->>'type')) in ('GIACCA','TUTA IGNIFUGA')
   and lower(btrim(coalesce(p.data#>>'{raw,REPARTO PIEGATURA}',''))) in ('','acqua','cantieri')
   and b.machine_kind='dry' and b.state='estimated' and not b.requires_drying
 ) and not exists (
  select 1 from public.laundry_lot_quality q where q.lot_id=lid and q.required
   and (q.expanded or q.samples @> jsonb_build_array(jsonb_build_object('code',r->>'code')))
 );
$$;
revoke all on function laundry_private.dry_outerwear_dispatch(bigint,jsonb) from public,anon,authenticated;

create or replace function laundry_private.fold_dispatch_without_separate_quality(lid bigint,r jsonb)
returns boolean language sql stable set search_path='' as $$
 select coalesce(
  r->>'state'='In lavorazione' and r->>'completed'='true'
  and nullif(r->>'foldedAt','') is not null
  and (r->>'washed'='true' or r->>'washRequired'='false')
  and (laundry_private.dry_outerwear_dispatch(lid,r) or (
   laundry_private.product_auto_exit_after_fold(r->>'code')
   and exists(select 1 from public.laundry_products p where p.id=r->>'code'
    and p.data->>'type' ~* '(^|[^[:alpha:]])(camicia|camicie|gilet|giubbott[oi]|pantalon[ei]|pile|vestagli[ae])([^[:alpha:]]|$)')
  ))
  and laundry_private.quality_row_ready(r)
  and not exists(select 1 from public.laundry_wash_items wi
   join public.laundry_wash_batches b on b.id=wi.batch_id
   where wi.lot_id=lid and wi.code=r->>'code'
    and (b.state<>'estimated' or (b.requires_drying and not laundry_private.dry_done(b.id))))
  and coalesce((select c.outcome from public.laundry_quality_checks c
   where c.lot_id=lid order by c.lot_revision desc limit 1),'')<>'fail'
 ,false)
$$;

do $$
declare definition text; gate constant text := $gate$and laundry_private.product_auto_exit_after_fold(r->>'code')$gate$;
begin
 select pg_get_functiondef('laundry_private.complete_fold_dispatch(bigint)'::regprocedure) into definition;
 if strpos(definition,'laundry_private.fold_dispatch_without_separate_quality(lid,r)')=0 then
  raise exception 'Missing quality validation for automatic dispatch';
 end if;
 if strpos(definition,gate)>0 then
  execute replace(definition,gate,$gate$and (laundry_private.product_auto_exit_after_fold(r->>'code') or laundry_private.dry_outerwear_dispatch(lid,r))$gate$);
 elsif strpos(definition,'laundry_private.dry_outerwear_dispatch(lid,r)')=0 then
  raise exception 'Unexpected automatic dispatch definition';
 end if;
end $$;
