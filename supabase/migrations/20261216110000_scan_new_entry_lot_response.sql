-- Keep the full response for existing callers. A scan can return just its changed records
-- when the wash synchronizer has preserved the other lots.
do $migration$
declare
 definition text;
 previous constant text := $anchor$if next_rows is distinct from l.data->'rows' then update public.laundry_lots set data=jsonb_set(data,'{rows}',next_rows) where id=l.id;changed:=true;end if;$anchor$;
 replacement constant text := $anchor$if next_rows is distinct from l.data->'rows' then
   update public.laundry_lots set data=jsonb_set(data,'{rows}',next_rows) where id=l.id;
   changed:=true;
   if nullif(current_setting('laundry.entry_response_lot',true),'') is not null
      and current_setting('laundry.entry_response_lot',true)<>l.id::text then
    perform set_config('laundry.entry_response_full','on',true);
   end if;
  end if;$anchor$;
begin
 definition:=pg_get_functiondef('laundry_private.wash_sync_product_phases()'::regprocedure);
 if strpos(definition,replacement)=0 then
  if strpos(definition,previous)=0 then raise exception 'ENTRY_WASH_SYNC_ANCHOR_MISSING';end if;
  execute replace(definition,previous,replacement);
 end if;
end $migration$;

create or replace function laundry_private.scan_new_entry(p jsonb)
returns jsonb language plpgsql security definer
set search_path=''
as $function$
declare
 lid bigint := (p->>'lot_id')::bigint;
 code text := trim(coalesce(p->>'code',''));
 rev bigint;
 saved_revision bigint;
 requested_scope boolean := coalesce(p->>'response_scope'='lot',false);
 who jsonb;
 saved_product jsonb;
 lot jsonb;
 existing jsonb;
 acquired jsonb;
 entry jsonb;
begin
 who:=laundry_private.laundry_authenticated('version','{}')->'user';
 perform laundry_private.require_permission('lots_work');

 if length(code) not between 1 and 200 or code~'[[:cntrl:]]' then
  raise exception 'INVALID_BARCODE';
 end if;
 if jsonb_typeof(p->'rental') is distinct from 'boolean' then
  raise exception 'INVALID_OWNERSHIP';
 end if;
 if p ? 'relabel' and jsonb_typeof(p->'relabel') is distinct from 'boolean' then
  raise exception 'INVALID_SEWING';
 end if;

 select revision into rev from public.laundry_meta where id for update;
 if (p->>'revision')::bigint is distinct from rev then
  raise exception 'REVISION_CONFLICT';
 end if;
 select data into lot from public.laundry_lots where id=lid;
 if lot is null or coalesce((lot->>'archived')::boolean,false)
    or lot->>'status' in ('closed','Chiuso') then
  raise exception 'LOT_NOT_WRITABLE';
 end if;

 existing:=laundry_private.tag_lookup(code);
 if existing is not null then
  if exists(select 1 from jsonb_array_elements(lot->'rows') row
            where row->>'code'=existing->>'id' and row->>'state'<>'Dismesso') then
   raise exception 'DUPLICATE_SCAN';
  end if;
  raise exception 'ENTRY_PRODUCT_EXISTS';
 end if;

 perform set_config('laundry.entry_response_lot',case when requested_scope then lid::text else '' end,true);
 perform set_config('laundry.entry_response_full','off',true);
 perform set_config('laundry.entry_revision_only','on',true);
 if nullif(p->>'program_id','') is not null then
  acquired:=laundry_private.wash_batch_control('acquire',jsonb_build_object(
   'lotId',lid,'code',code,'programId',p->>'program_id','machineId',p->>'machine_id','revision',rev));
 else
  acquired:=laundry_private.laundry_authenticated('lot_acquire',jsonb_build_object(
   'lot_id',lid,'code',code,'processing_id',p->>'processing_id','revision',rev));
 end if;

 entry:=jsonb_build_object('lot_id',lid,'codes',jsonb_build_array(code),'type_id',p->>'type_id',
                           'rental',p->'rental','revision',acquired->'revision');
 perform laundry_private.laundry_authenticated('lot_set_type',entry);
 if p->'relabel'='true'::jsonb then
  perform laundry_private.sewing_work('request',jsonb_build_object(
   'lotId',lid,'requestId',gen_random_uuid(),'items',jsonb_build_array(
    jsonb_build_object('code',code,'kind','relabel'))));
 end if;
 perform set_config('laundry.entry_revision_only','off',true);
 perform set_config('laundry.entry_response_lot','',true);

 -- Only acknowledge the shared revision if this transaction changed the expected records.
 if requested_scope and current_setting('laundry.entry_response_full',true)='off' then
  select revision into saved_revision from public.laundry_meta where id;
  if (acquired->>'revision')::bigint between rev+1 and rev+(case when nullif(p->>'program_id','') is not null then 2 else 1 end)
     and saved_revision=(acquired->>'revision')::bigint+(case when p->'relabel'='true'::jsonb then 2 else 1 end) then
   select data into lot from public.laundry_lots where id=lid;
   select data into saved_product from public.laundry_products where id=code;
   if saved_product is not null and exists(select 1 from jsonb_array_elements(lot->'rows') row where row->>'code'=code) then
    return jsonb_build_object('lot',lot,'products',jsonb_build_array(saved_product),'user',who,
      'repairs',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from public.laundry_repairs r where r.lot_id=lid),'[]'::jsonb),
      'baseRevision',rev,'revision',saved_revision);
   end if;
  end if;
 end if;
 perform set_config('laundry.compact_snapshot','on',true);

 return laundry_private.laundry_authenticated('snapshot','{}');
end $function$;
