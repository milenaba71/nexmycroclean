begin;

do $migration$
declare
  definition text := pg_get_functiondef('laundry_private.laundry_core(jsonb,text,jsonb)'::regprocedure);
  existing_end constant text := $old$  insert into public.laundry_audit(actor_email,actor_id,action,details) values(actor_email,actor_id,p_action,p_payload);
  return laundry_private.laundry_core(p_actor,'snapshot','{}'::jsonb);
 end if;

 if p_action='catalog_save' then$old$;
  scoped_end constant text := $new$  insert into public.laundry_audit(actor_email,actor_id,action,details) values(actor_email,actor_id,p_action,p_payload);
  if p_action='lot_acquire' and p_payload->>'response_scope'='entry_batch_lot'
    and (p_payload->>'revision')::bigint=rev then
   return jsonb_build_object('baseRevision',rev,'revision',rev+1,
    'user',laundry_private.laundry_core(p_actor,'version','{}'::jsonb)->'user',
    'lot',(select data from public.laundry_lots where id=(l->>'id')::bigint),
    'products',(select jsonb_build_array(data) from public.laundry_products where id=garment_code));
  end if;
  return laundry_private.laundry_core(p_actor,'snapshot','{}'::jsonb);
 end if;

 if p_action='catalog_save' then$new$;
begin
  if strpos(definition,existing_end)=0 then
   raise exception 'Unexpected lot acquisition response';
  end if;
  execute replace(definition,existing_end,scoped_end);
end
$migration$;

create function laundry_private.scan_ready_exit(p jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare
  lid bigint := (p->>'lot_id')::bigint;
  code text := trim(coalesce(p->>'code',''));
  barcode text := trim(coalesce(p->>'barcode',''));
  who jsonb;
  lot jsonb;
  row_data jsonb;
  product jsonb;
  event_data jsonb;
  saved jsonb;
  rev bigint;
  fallback constant jsonb := '{"status":"fallback"}';
begin
  who:=laundry_private.laundry_authenticated('version','{}')->'user';
  perform laundry_private.require_permission('lots_work');
  if lid is null or length(code) not between 1 and 200 or length(barcode) not between 1 and 200
    or code~'[[:cntrl:]]' or barcode~'[[:cntrl:]]' then
    return fallback;
  end if;

  -- Read the current rows under the same lock used by a regular save.
  select revision into rev from public.laundry_meta where id for update;
  select data into lot from public.laundry_lots where id=lid for update;
  if laundry_private.entry_lot_context_matches(lot,p->'lot_context') is not true then
    return fallback;
  end if;
  select value into row_data from jsonb_array_elements(lot->'rows') where value->>'code'=code;
  if row_data is null then return fallback;end if;

  select data into product from public.laundry_products where id=code for update;
  if product is null or laundry_private.tag_lookup(barcode)->>'id' is distinct from code
     or lower(btrim(product->>'client')) is distinct from lower(btrim(lot->>'client')) then
    return fallback;
  end if;
  if row_data->>'state'='Uscito' then
    return jsonb_build_object('status','already_exited','baseRevision',rev,'revision',rev,
      'user',who,'lot',lot,'products',jsonb_build_array(product));
  end if;

  -- Exceptions keep their original workflow and operator prompts.
  if row_data is distinct from p->'expected_row' or row_data->>'state' is distinct from 'In lavorazione'
     or row_data->'completed' is distinct from 'true'::jsonb or nullif(row_data->>'foldedAt','') is null
     or (row_data->'requiresDrying'='true'::jsonb and row_data->>'dryState' is distinct from 'done')
     or exists(select from unnest(array['held','discard','discardForReturn','discardReview','repair',
       'relabel','verify','replacement','rewash','rewashPending']) flag where row_data->flag='true'::jsonb)
     or nullif(row_data->>'substituteFor','') is not null or nullif(row_data->>'replacedBy','') is not null
     or coalesce(product#>>'{custody,status}','active')<>'active'
     or exists(select from unnest(array['SCARTO','SMARRITO','RESO','ALLERGICO']) flag
       where lower(btrim(coalesce(product->'raw'->>flag,''))) not in ('','no','false','0'))
     or coalesce(product->>'wash','') !~ '^[0-9]{1,9}$' or coalesce(product->>'max','') !~ '^[0-9]{1,9}$' then
    return fallback;
  end if;
  if (product->>'wash')::integer >= (product->>'max')::integer then return fallback;end if;
  if exists(select from public.laundry_lots other
   where other.id<>lid and other.data->'rows' @> jsonb_build_array(jsonb_build_object('code',code))
    and exists(select from jsonb_array_elements(other.data->'rows') r
      where r->>'code'=code and r->>'state' is distinct from 'Uscito')) then
    return fallback;
  end if;

  event_data:=jsonb_build_object('action','Uscita','code',code,'at',now(),'time',
   to_char(now() at time zone 'Europe/Rome','DD/MM/YYYY, HH24:MI:SS'),
   'actor',who->>'name','actorEmail',who->>'email');
  lot:=jsonb_set(lot,'{rows}',(
    select jsonb_agg(case when value->>'code'=code then value||'{"state":"Uscito"}'::jsonb else value end order by position)
    from jsonb_array_elements(lot->'rows') with ordinality r(value,position)));
  lot:=jsonb_set(lot,'{events}',coalesce(lot->'events','[]'::jsonb)||jsonb_build_array(event_data));
  product:=jsonb_set(product,'{history}',coalesce(product->'history','[]'::jsonb)||
   jsonb_build_array(event_data||jsonb_build_object('lot','L.'||lpad(lid::text,greatest(6,length(lid::text)),'0')||'-2026')));

  -- The standard write enforces the same permission, workflow and quality triggers.
  saved:=laundry_private.laundry_authenticated('save',jsonb_build_object('revision',rev,
    'changes',jsonb_build_object('lots',jsonb_build_array(lot),'garments',jsonb_build_array(product))));
  lot:=saved->'savedLots'->0;
  if not exists(select from jsonb_array_elements(lot->'rows') r where r->>'code'=code and r->>'state'='Uscito') then
    raise exception 'EXIT_NOT_CONFIRMED';
  end if;
  select data into product from public.laundry_products where id=code;
  return jsonb_build_object('status','saved','baseRevision',rev,'revision',saved->'revision',
    'user',who,'lot',lot,'products',jsonb_build_array(product));
end
$function$;

create function public.laundry_scan_ready_exit(p_payload jsonb)
returns jsonb language sql security invoker set search_path=''
as $function$
  select laundry_private.scan_ready_exit(p_payload);
$function$;

revoke all on function laundry_private.scan_ready_exit(jsonb),public.laundry_scan_ready_exit(jsonb) from public,anon;
grant execute on function laundry_private.scan_ready_exit(jsonb),public.laundry_scan_ready_exit(jsonb) to authenticated;

commit;
