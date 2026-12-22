begin;

-- The basket workflow follows the product's folding department.
-- Washing in a water machine does not make a clean-room item eligible.
do $migration$
declare
 activated_at timestamptz := clock_timestamp();
 target regprocedure;
 definition text;
 gate constant text := $gate$laundry_private.product_auto_exit_after_fold(r->>'code')$gate$;
 replacement constant text := $gate$laundry_private.fold_destination_allows_auto_exit(r->>'code',r->>'foldedAt')$gate$;
begin
 execute replace($create$
 create function laundry_private.fold_destination_allows_auto_exit(code text, folded_at text)
 returns boolean language sql stable set search_path='' as $fn$
  with garment as (
   select lower(btrim(coalesce(data#>>'{raw,REPARTO PIEGATURA}',''))) as setting,
          upper(btrim(coalesce(data->>'type',''))) as kind
   from public.laundry_products where id=code
  )
  select coalesce((select
   kind not in ('','DA DEFINIRE','NON INDICATO')
   and laundry_private.product_requires_folding(code)
   and case
    when setting='cantieri' then laundry_private.product_auto_exit_after_fold(code)
    when setting='acqua' or (
     setting='' and kind not in ('TUTA','TUTA DA CONFEZIONARE')
     and kind !~ '^(CAMIC(E|I)|GAMBAL[EI]|MASCHERIN[AE]|CAPPUCC(IO|I)|MASK|MASKBOTTONI|10MASK)([^A-Z0-9]|$)'
    ) then laundry_private.product_auto_exit_after_fold(code)
      or case when pg_input_is_valid(folded_at,'timestamp with time zone')
        then folded_at::timestamptz between __ACTIVATED_AT__::timestamptz and statement_timestamp()+interval '5 minutes'
        else false end
    else false
   end
  from garment),false)
 $fn$;
 $create$,'__ACTIVATED_AT__',quote_literal(activated_at));

 foreach target in array array[
  'laundry_private.complete_fold_dispatch(bigint)'::regprocedure,
  'laundry_private.fold_dispatch_without_separate_quality(bigint,jsonb)'::regprocedure
 ] loop
  definition:=pg_get_functiondef(target);
  if strpos(definition,gate)=0 then
   raise exception 'Unexpected folding eligibility definition: %',target;
  end if;
  execute replace(definition,gate,replacement);
 end loop;
end $migration$;

revoke all on function laundry_private.fold_destination_allows_auto_exit(text,text) from public,anon,authenticated;
commit;
