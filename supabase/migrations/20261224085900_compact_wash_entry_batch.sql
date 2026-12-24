begin;

do $migration$
declare
  definition text := pg_get_functiondef('laundry_private.wash_batch_control_single(text,jsonb)'::regprocedure);
  before_tick constant text := ' perform laundry_private.wash_batch_tick(false);';
  with_revision constant text := $sql$
 if p_action='acquire' and (
   p->>'response_scope'='entry_batch_lot'
   or current_setting('laundry.entry_revision_only',true)='on'
 ) then
  select revision into scan_base_revision from public.laundry_meta where id;
 end if;
 perform laundry_private.wash_batch_tick(false);
 if scan_base_revision is not null then
  select revision into scan_tick_revision from public.laundry_meta where id;
 end if;$sql$;
  before_return constant text := ' if p_action=''acquire'' then return laundry_private.laundry_authenticated(''snapshot'',''{}'');end if;';
  with_compact_return constant text := $sql$
 if p_action='acquire' then
  if previous_response='on' then
   -- A new-product operation builds its own response after assigning the type.
   if scan_tick_revision is distinct from scan_base_revision then
    perform set_config('laundry.entry_response_full','on',true);
   end if;
   return jsonb_build_object('revision',(select revision from public.laundry_meta where id));
  end if;
  if p->>'response_scope'='entry_batch_lot'
     and scan_base_revision=(p->>'revision')::bigint
     and scan_tick_revision=scan_base_revision then
   select revision into scan_saved_revision from public.laundry_meta where id;
   select data into scan_lot from public.laundry_lots where id=lid;
   select data into scan_product from public.laundry_products where id=code_value;
   if scan_saved_revision between scan_base_revision+1 and scan_base_revision+2
      and scan_lot is not null and scan_product is not null then
    return jsonb_build_object('baseRevision',scan_base_revision,'revision',scan_saved_revision,
     'user',who,'lot',scan_lot,'products',jsonb_build_array(scan_product));
   end if;
  end if;
  return laundry_private.laundry_authenticated('snapshot','{}');
 end if;$sql$;
begin
  if strpos(definition, before_tick)=0 or strpos(definition, before_return)=0
    or strpos(definition, 'actor text; capacity_exception jsonb;')=0
    or strpos(definition, 'perform laundry_private.wash_sync_product_phases(lid);')=0
  then
    raise exception 'Unexpected wash acquisition definition';
  end if;
  definition := replace(definition, 'actor text; capacity_exception jsonb;',
    'actor text; capacity_exception jsonb; scan_base_revision bigint; scan_tick_revision bigint; scan_saved_revision bigint; scan_lot jsonb; scan_product jsonb;');
  definition := replace(definition, before_tick, with_revision);
  execute replace(definition, before_return, with_compact_return);
end
$migration$;

commit;
