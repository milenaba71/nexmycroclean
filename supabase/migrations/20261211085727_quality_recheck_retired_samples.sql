-- Retiring a failed sample removes it from dispatch eligibility, not from history.
-- Missing samples remain unresolved: only an explicit Dismesso row is excluded.
create or replace function laundry_private.quality_live_samples(lot_rows jsonb, samples_value jsonb)
returns jsonb language sql immutable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(s.value order by s.ordinality),'[]'::jsonb)
 from jsonb_array_elements(coalesce(samples_value,'[]')) with ordinality s
 where not exists(select 1 from jsonb_array_elements(lot_rows) r
  where r->>'code'=s.value->>'code' and r->>'state'='Dismesso')
$$;
create or replace function laundry_private.quality_sample_target(lot_rows jsonb, samples_value jsonb, expanded_value boolean)
returns integer language sql immutable security invoker set search_path='' as $$
 select case when expanded_value then least(3,(select count(*)::integer
  from jsonb_array_elements(lot_rows) r where r->>'state'<>'Dismesso'))
 else greatest(1,jsonb_array_length(laundry_private.quality_live_samples(lot_rows,samples_value))) end
$$;
create or replace function laundry_private.quality_samples_resolved(lot_rows jsonb, samples_value jsonb, expanded_value boolean)
returns boolean language sql immutable security invoker set search_path='' as $$
 select laundry_private.quality_sample_target(lot_rows,samples_value,expanded_value)>0
 and jsonb_array_length(laundry_private.quality_live_samples(lot_rows,samples_value))
  >=laundry_private.quality_sample_target(lot_rows,samples_value,expanded_value)
 and not exists(select 1 from jsonb_array_elements(laundry_private.quality_live_samples(lot_rows,samples_value)) s
  where s->>'outcome' is distinct from 'pass' or not exists(
   select 1 from jsonb_array_elements(lot_rows) r where r->>'code'=s->>'code' and r->>'state'<>'Dismesso'))
$$;
revoke all on function laundry_private.quality_live_samples(jsonb,jsonb),
 laundry_private.quality_sample_target(jsonb,jsonb,boolean),
 laundry_private.quality_samples_resolved(jsonb,jsonb,boolean) from public,anon,authenticated;

create or replace function laundry_private.quality_released(lid bigint, r jsonb) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare latest public.laundry_quality_checks; config public.laundry_lot_quality; lot_rows jsonb;
begin
 if not coalesce(laundry_private.quality_row_ready_for_lot(lid,r),false) then return false;end if;
 select * into latest from public.laundry_quality_checks where lot_id=lid order by lot_revision desc limit 1;
 if latest.id is null then return false;end if;
 if latest.sample_code is not null then
  select * into config from public.laundry_lot_quality where lot_id=lid;
  select data->'rows' into lot_rows from public.laundry_lots where id=lid;
  if not laundry_private.quality_samples_resolved(lot_rows,config.samples,config.expanded) then return false;end if;
  return coalesce(latest.scope->>(r->>'code')=laundry_private.quality_sample_fingerprint(r),false);
 end if;
 if latest.outcome<>'pass' then return false;end if;
 return exists(select 1 from public.laundry_quality_checks c where c.lot_id=lid and c.outcome='pass'
 and c.lot_revision>coalesce((select max(f.lot_revision) from public.laundry_quality_checks f where f.lot_id=lid and f.outcome='fail'),0)
 and c.scope->>(r->>'code')=laundry_private.quality_fingerprint(r));
end $$;
revoke all on function laundry_private.quality_released(bigint,jsonb) from public,anon,authenticated;

-- Patch only sampling decisions and response fields in the current RPC.
do $$
declare d text; needle text; replacement text;
begin
 select pg_get_functiondef('laundry_private.quality_control(text,jsonb)'::regprocedure) into d;
 needle:=$old$  if slot is null then
   if jsonb_array_length(samples_value)>=3$old$;
 replacement:=$new$  if slot is null then
   -- Reuse a retired slot; the original failed check remains in the history table.
   select s.ordinality::integer into slot from jsonb_array_elements(samples_value) with ordinality s
    where exists(select 1 from jsonb_array_elements(l->'rows') r where r->>'code'=s.value->>'code' and r->>'state'='Dismesso')
    order by s.ordinality limit 1;
  end if;
  if slot is null then
   if jsonb_array_length(samples_value)>=3$new$;
 if position(needle in d)=0 then raise exception 'Unexpected quality sample slots';end if;
 d:=replace(d,needle,replacement);
 needle:=$old$status_value:=case when jsonb_array_length(samples_value)>=target and not exists(select 1 from jsonb_array_elements(samples_value) s where s->>'outcome'<>'pass') then 'pass' else 'fail' end;$old$;
 replacement:=$new$status_value:=case when laundry_private.quality_samples_resolved(l->'rows',samples_value,expanded_value) then 'pass' else 'fail' end;$new$;
 if position(needle in d)=0 then raise exception 'Unexpected quality aggregate';end if;
 d:=replace(d,needle,replacement);
 needle:=$old$'samples',coalesce(config.samples,'[]'),'expanded'$old$;
 replacement:=$new$'samples',laundry_private.quality_live_samples(l->'rows',config.samples),
  'retired_samples',coalesce((select jsonb_agg(s) from jsonb_array_elements(config.samples) s where exists(select 1 from jsonb_array_elements(l->'rows') r where r->>'code'=s->>'code' and r->>'state'='Dismesso')),'[]'),
  'expanded'$new$;
 if position(needle in d)=0 then raise exception 'Unexpected quality samples response';end if;
 d:=replace(d,needle,replacement);
 needle:=$old$'sample_target',case when config.expanded then least(3,(select count(*) from jsonb_array_elements(l->'rows') r where r->>'state'<>'Dismesso')) else greatest(1,jsonb_array_length(coalesce(config.samples,'[]'))+case when additional_allowed then 1 else 0 end) end,$old$;
 replacement:=$new$'sample_target',laundry_private.quality_sample_target(l->'rows',config.samples,config.expanded)+case when additional_allowed and not config.expanded then 1 else 0 end,$new$;
 if position(needle in d)=0 then raise exception 'Unexpected quality sample target';end if;
 d:=replace(d,needle,replacement);
 needle:=$old$or jsonb_array_length(coalesce(config.samples,'[]'))<(case when config.expanded then 3 else 1 end)$old$;
 replacement:=$new$or jsonb_array_length(coalesce(config.samples,'[]'))<(case when config.expanded then 3 else 1 end)
    or exists(select 1 from jsonb_array_elements(config.samples) s where exists(select 1 from jsonb_array_elements(l->'rows') retired where retired->>'code'=s->>'code' and retired->>'state'='Dismesso'))$new$;
 if position(needle in d)=0 then raise exception 'Unexpected quality sample candidates';end if;
 d:=replace(d,needle,replacement);
 execute d;
end $$;
