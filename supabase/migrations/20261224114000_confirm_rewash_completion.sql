-- A rewash request is cleared by an acknowledged machine cycle or by an explicit
-- confirmation on the garment. An elapsed timer alone is not confirmation.
create function laundry_private.record_completed_rewash(
  lot jsonb, lid bigint, code text, event_data jsonb, count_wash boolean
) returns jsonb language plpgsql set search_path='' as $$
declare
  row_position integer;
  row_data jsonb;
  completed_at jsonb := event_data->'at';
begin
  select value, (position-1)::integer into strict row_data,row_position
  from jsonb_array_elements(lot->'rows') with ordinality r(value,position)
  where value->>'code'=code;

  row_data:=(row_data-'foldedAt'-'foldedBy'-'rewashRestore')||jsonb_build_object(
    'state','In lavorazione','washed',true,'completed',not laundry_private.product_requires_folding(code),
    'rewash',true,'rewashPending',false,
    'rewashCycles',coalesce((row_data->>'rewashCycles')::integer,0)+1,
    'rewashCompletedAt',completed_at,'washCompletionSource',event_data->>'source');
  lot:=jsonb_set(lot,array['rows',row_position::text],row_data);
  lot:=jsonb_set(lot,'{events}',coalesce(lot->'events','[]'::jsonb)||jsonb_build_array(event_data));
  update public.laundry_products set data=data||jsonb_build_object(
    'wash',coalesce((data->>'wash')::integer,0)+count_wash::integer,
    'history',coalesce(data->'history','[]'::jsonb)||jsonb_build_array(event_data||
      jsonb_build_object('lotId',lid,'lot','L.'||lpad(lid::text,greatest(6,length(lid::text)),'0')||'-2026')))
  where id=code;
  return lot;
end
$$;

create function laundry_private.finish_batch_rewashes(
  lot jsonb, batch public.laundry_wash_batches, codes text[]
) returns jsonb language plpgsql set search_path='' as $$
declare
  confirmation jsonb;
  row_data jsonb;
begin
  select value into confirmation from jsonb_array_elements(batch.events) with ordinality e(value,position)
    where value->>'action'='operator_cycle_end' and value->>'at' is not null
      and (value->>'at')::timestamptz>=batch.started_at and nullif(value->>'actor','') is not null
    order by position desc limit 1;
  if confirmation is null then return lot;end if;

  for row_data in select value from jsonb_array_elements(lot->'rows')
    where value->>'code'=any(codes) and value->>'rewashPending'='true'
      and value->>'state'='In lavorazione'
      and nullif(value->>'rewashRequestedAt','') is not null
      and (value->>'rewashRequestedAt')::timestamptz < batch.started_at
  loop
    lot:=laundry_private.record_completed_rewash(lot,batch.lot_id,row_data->>'code',
      jsonb_build_object('action','Rilavaggio completato','at',confirmation->'at',
        'time',to_char((confirmation->>'at')::timestamptz at time zone 'Europe/Rome','DD/MM/YYYY, HH24:MI:SS'),
        'code',row_data->>'code','actor',confirmation->>'actor','actorEmail',confirmation->>'actor',
        'source','rewash_machine_confirmation','batchId',batch.id),false);
  end loop;
  return lot;
end
$$;

create function laundry_private.confirm_rewash(p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  lid bigint := (p->>'lot_id')::bigint;
  item_code text := nullif(btrim(p->>'code'),'');
  expected jsonb := p->'expected_row';
  who jsonb;
  lot jsonb;
  row_data jsonb;
  product jsonb;
  batch public.laundry_wash_batches;
  rev bigint;
  stamp timestamptz;
  event_data jsonb;
  counted boolean;
  status text := 'already_completed';
begin
  who:=laundry_private.laundry_authenticated('version','{}')->'user';
  perform laundry_private.require_permission('lots_work');
  if p->'confirmed' is distinct from 'true'::jsonb or lid is null or item_code is null
    or expected->>'code' is distinct from item_code or expected->>'rewashPending' is distinct from 'true'
  then raise exception 'REWASH_CONFIRMATION_REQUIRED';end if;

  select revision into rev from public.laundry_meta where id for update;
  select data into lot from public.laundry_lots where id=lid for update;
  select value into row_data from jsonb_array_elements(lot->'rows') where value->>'code'=item_code;
  select data into product from public.laundry_products where id=item_code for update;
  if row_data is null or product is null
    or lower(btrim(product->>'client')) is distinct from lower(btrim(lot->>'client'))
  then raise exception 'LOT_ITEM_CHANGED';end if;

  if row_data->>'rewashPending' is distinct from 'false' or row_data->>'rewashCompletedAt' is null
    or row_data->'rewashRequestedAt' is distinct from expected->'rewashRequestedAt'
    or (row_data->>'rewashCycles')::integer is distinct from coalesce((expected->>'rewashCycles')::integer,0)+1
  then
    if row_data is distinct from expected or lot->>'archived'='true'
      or row_data->>'state' not in ('Entrato','In lavorazione','In lavaggio')
      or row_data->>'lifecycleClosed'='true' or nullif(row_data->>'replacedBy','') is not null
    then raise exception 'LOT_ITEM_CHANGED';end if;

    select b.* into batch from public.laundry_wash_items item
      join public.laundry_wash_batches b on b.id=item.batch_id
      where item.lot_id=lid and item.code=item_code;
    if row_data->>'state'='In lavaggio' or (batch.id is not null and batch.state<>'estimated')
      or row_data->>'dryState' in ('running','blocked')
    then raise exception 'REWASH_MACHINE_IN_PROGRESS';end if;

    -- With a previously finished dryer cycle the operator must confirm fresh drying.
    -- A pending new dryer cycle stays pending and continues through the usual queue.
    if (batch.requires_drying or row_data->>'requiresDrying'='true')
      and row_data->>'dryState' is distinct from 'pending'
      and (row_data->>'dryState' is distinct from 'done' or p->'drying_confirmed' is distinct from 'true'::jsonb)
    then raise exception 'REWASH_DRY_CONFIRMATION_REQUIRED';end if;

    counted:=batch.started_at is not null and row_data->>'washed'='true'
      and row_data->>'washCompletionSource'='program_estimate' and row_data->>'washBatchId'=batch.id::text and
      batch.started_at > nullif(row_data->>'rewashRequestedAt','')::timestamptz;
    stamp:=clock_timestamp();
    event_data:=jsonb_build_object('action','Rilavaggio completato','at',stamp,
      'time',to_char(stamp at time zone 'Europe/Rome','DD/MM/YYYY, HH24:MI:SS'),
      'code',item_code,'actor',who->>'name','actorEmail',who->>'email','source','rewash_operator_confirmation',
      'dryingConfirmed',p->'drying_confirmed'='true'::jsonb);
    perform set_config('laundry.confirm_rewash_lot',lid::text,true);
    lot:=laundry_private.record_completed_rewash(lot,lid,item_code,event_data,not coalesce(counted,false));
    update public.laundry_lots set data=lot where id=lid returning data into lot;
    perform set_config('laundry.confirm_rewash_lot','',true);
    select data into product from public.laundry_products where id=item_code;
    insert into public.laundry_audit(actor_email,actor_id,action,details)
      values(who->>'email',auth.uid()::text,'product_rewash_confirmed',
        jsonb_build_object('lotId',lid,'code',item_code,'event',event_data));
    update public.laundry_meta set revision=revision+1 where id;
    status:='saved';
  end if;
  return jsonb_build_object('status',status,'lot',lot,'products',jsonb_build_array(product),
    'baseRevision',rev,'revision',rev+(status='saved')::integer);
end
$$;

create function public.laundry_confirm_rewash(p_payload jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select laundry_private.confirm_rewash(p_payload);
$$;

revoke all on function laundry_private.record_completed_rewash(jsonb,bigint,text,jsonb,boolean),
  laundry_private.finish_batch_rewashes(jsonb,public.laundry_wash_batches,text[]),
  laundry_private.confirm_rewash(jsonb),public.laundry_confirm_rewash(jsonb)
  from public,anon,authenticated;
grant execute on function laundry_private.confirm_rewash(jsonb),public.laundry_confirm_rewash(jsonb) to authenticated;

-- Edit the live definitions in place, preserving their owners, grants and unrelated rules.
do $migration$
declare
  body text;
  original text;
begin
  original:=pg_get_functiondef('laundry_private.quality_individual_item_ready(bigint,jsonb)'::regprocedure);
  body:=replace(original,'''discardReview'',''rewash'',''rewashPending''','''discardReview'',''rewashPending''');
  if body=original then raise exception 'Unexpected individual quality definition';end if;
  execute body;

  original:=pg_get_functiondef('laundry_private.scan_ready_exit(jsonb)'::regprocedure);
  body:=replace(original,'''replacement'',''rewash'',''rewashPending''','''replacement'',''rewashPending''');
  if body=original then raise exception 'Unexpected exit scan definition';end if;
  execute body;

  original:=pg_get_functiondef('laundry_private.production(text,jsonb)'::regprocedure);
  body:=replace(original,'row_data->>''rewash''','row_data->>''rewashPending''');
  if body=original then raise exception 'Unexpected station workflow definition';end if;
  execute body;

  original:=pg_get_functiondef('laundry_private.wash_batch_tick(boolean)'::regprocedure);
  body:=replace(original,'  update public.laundry_lots set data=l where id=b.lot_id;',
$entry$  if b.events @> '[{"action":"operator_cycle_end"}]'::jsonb then
   perform set_config('laundry.confirm_rewash_lot',b.lot_id::text,true);
   l:=laundry_private.finish_batch_rewashes(l,b,codes);
  end if;
  update public.laundry_lots set data=l where id=b.lot_id;
  perform set_config('laundry.confirm_rewash_lot','',true);$entry$);
  if body=original then raise exception 'Unexpected wash timer definition';end if;
  execute body;

  original:=pg_get_functiondef('laundry_private.validate_lot_flow()'::regprocedure);
  body:=replace(original,'prior_rows jsonb; new_codes jsonb;','prior_rows jsonb; new_codes jsonb; row_position integer; original_row jsonb;');
  if body=original then raise exception 'Unexpected lot flow declarations';end if;
  original:=body;
  body:=replace(original,$old$ for r in select value from jsonb_array_elements(new.data->'rows') loop
  previous:=prior_rows->(r->>'code');$old$,
$new$ for original_row,row_position in select value,(position-1)::integer
   from jsonb_array_elements(new.data->'rows') with ordinality x(value,position) loop
  r:=original_row;
  previous:=prior_rows->(r->>'code');
  if previous->>'rewash'='true' or r->>'rewashPending'='true' then
   if r->>'rewash' is distinct from 'true' then r:=r||'{"rewash":true}'::jsonb;end if;
  end if;
  if r->>'rewashPending'='true' then
   if previous->>'rewashPending' is distinct from 'true' then
    r:=r||jsonb_build_object('rewashRequestedAt',clock_timestamp());
   elsif previous ? 'rewashRequestedAt' then
    r:=r||jsonb_build_object('rewashRequestedAt',previous->'rewashRequestedAt');
   else
    r:=r-'rewashRequestedAt';
   end if;
  end if;
  if previous->>'rewashPending'='true' and r->>'rewashPending' is distinct from 'true'
   and current_setting('laundry.confirm_rewash_lot',true) is distinct from new.id::text
   and (r->'rewashCycles' is distinct from previous->'rewashCycles'
        or r->'rewashCompletedAt' is distinct from previous->'rewashCompletedAt'
        or r->'foldedAt' is distinct from previous->'foldedAt'
        or r->>'state'='Uscito') then raise exception 'REWASH_CONFIRMATION_REQUIRED';end if;
  if r is distinct from original_row then
   new.data:=jsonb_set(new.data,array['rows',row_position::text],r);
  end if;$new$);
  if body=original then raise exception 'Unexpected lot row validation';end if;
  execute body;
end
$migration$;
