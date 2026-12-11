-- Explicit workflow requested for shirts, waistcoats, jackets, trousers, fleece
-- and gowns. Folding is sufficient; do not invent a quality check or a pass.
create or replace function laundry_private.fold_dispatch_without_separate_quality(lid bigint, r jsonb)
returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce(
  r->>'state'='In lavorazione' and r->>'completed'='true'
  and nullif(r->>'foldedAt','') is not null
  and (r->>'washed'='true' or r->>'washRequired'='false')
  and laundry_private.product_auto_exit_after_fold(r->>'code')
  and exists(select 1 from public.laundry_products p where p.id=r->>'code'
   and p.data->>'type' ~* '(^|[^[:alpha:]])(camicia|camicie|gilet|giubbott[oi]|pantalon[ei]|pile|vestagli[ae])([^[:alpha:]]|$)')
  and laundry_private.quality_row_ready(r)
  and not exists(select 1 from public.laundry_wash_items wi
   join public.laundry_wash_batches b on b.id=wi.batch_id
   where wi.lot_id=lid and wi.code=r->>'code'
    and (b.state<>'estimated' or (b.requires_drying and not laundry_private.dry_done(b.id))))
  -- An explicitly recorded, unresolved failure still needs correction.
  and coalesce((select c.outcome from public.laundry_quality_checks c
   where c.lot_id=lid order by c.lot_revision desc limit 1),'')<>'fail'
 ,false)
$$;
revoke all on function laundry_private.fold_dispatch_without_separate_quality(bigint,jsonb) from public,anon,authenticated;

create or replace function laundry_private.quality_exit_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare r jsonb; previous jsonb;
begin
 if not exists(select 1 from public.laundry_lot_quality where lot_id=new.id and required) then return new;end if;
 for r in select value from jsonb_array_elements(new.data->'rows') loop
  select value into previous from jsonb_array_elements(old.data->'rows') where value->>'code'=r->>'code';
  if r->>'state'='Uscito' and coalesce(previous->>'state','')<>'Uscito' then
   if not (laundry_private.fold_dispatch_without_separate_quality(new.id,previous)
    and laundry_private.fold_dispatch_without_separate_quality(new.id,r||jsonb_build_object('state',previous->>'state')))
    and not laundry_private.quality_released(new.id,r||jsonb_build_object('state',previous->>'state'))
    then raise exception 'QUALITY_RELEASE_REQUIRED';end if;
  end if;
 end loop;
 return new;
end $$;
revoke all on function laundry_private.quality_exit_guard() from public,anon,authenticated;

-- Keep the existing dispatch implementation and its guards. Abort on unexpected
-- upstream changes instead of replacing unrelated logic.
do $$
declare d text; needle text:='or laundry_private.quality_released(lid,r)) then';
begin
 select pg_get_functiondef('laundry_private.complete_fold_dispatch(bigint)'::regprocedure) into d;
 if position(needle in d)=0 then raise exception 'Unexpected fold dispatch definition';end if;
 execute replace(d,needle,'or laundry_private.quality_released(lid,r) or laundry_private.fold_dispatch_without_separate_quality(lid,r)) then');
end $$;
