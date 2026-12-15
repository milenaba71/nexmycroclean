-- The entry transaction needs only the revision from its intermediate writes.
-- The normal snapshot remains available to other requests.
do $migration$
declare
 definition text;
 snapshot_start constant text := $anchor$ if p_action='snapshot' then
  select revision into rev from public.laundry_meta where id;$anchor$;
 revision_only constant text := $guard$
  if current_setting('laundry.entry_revision_only',true)='on' then
   return jsonb_build_object('revision',rev);
  end if;$guard$;
begin
 definition:=pg_get_functiondef('laundry_private.laundry_core(jsonb,text,jsonb)'::regprocedure);
 if strpos(definition,revision_only)=0 then
  if strpos(definition,snapshot_start)=0 then
   raise exception 'ENTRY_SNAPSHOT_ANCHOR_MISSING';
  end if;
  execute replace(definition,snapshot_start,snapshot_start||revision_only);
 end if;
end $migration$;

create or replace function laundry_private.scan_new_entry(p jsonb)
returns jsonb language plpgsql security definer
set search_path=''
set laundry.compact_snapshot='on'
set laundry.entry_revision_only='off'
as $function$
declare
 lid bigint := (p->>'lot_id')::bigint;
 code text := trim(coalesce(p->>'code',''));
 rev bigint;
 lot jsonb;
 existing jsonb;
 acquired jsonb;
 entry jsonb;
begin
 perform laundry_private.laundry_authenticated('version','{}');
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

 return laundry_private.laundry_authenticated('snapshot','{}');
end $function$;

revoke all on function laundry_private.scan_new_entry(jsonb) from public,anon;
grant execute on function laundry_private.scan_new_entry(jsonb) to authenticated;

create or replace function public.laundry_scan_new_entry(p_payload jsonb)
returns jsonb language sql security invoker set search_path=''
as $function$
 select laundry_private.scan_new_entry(p_payload);
$function$;

revoke all on function public.laundry_scan_new_entry(jsonb) from public,anon;
grant execute on function public.laundry_scan_new_entry(jsonb) to authenticated;
