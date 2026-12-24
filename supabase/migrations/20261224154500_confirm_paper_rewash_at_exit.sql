-- The rewash is tracked on paper. This transaction records the operator's
-- confirmation at dispatch and leaves the normal exit scan and quality checks in place.
create function laundry_private.confirm_rewash(p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  lid bigint := (p->>'lot_id')::bigint;
  item_code text := nullif(btrim(p->>'code'),'');
  expected jsonb := p->'expected_row';
  who jsonb;
  lot jsonb;
  row_data jsonb;
  row_position integer;
  product jsonb;
  original_batch public.laundry_wash_batches;
  rev bigint;
  stamp timestamptz;
  event_data jsonb;
  needs_folding boolean;
  needs_drying boolean;
  status text := 'already_completed';
begin
  who:=laundry_private.laundry_authenticated('version','{}')->'user';
  perform laundry_private.require_permission('lots_work');
  if p->'confirmed' is distinct from 'true'::jsonb or lid is null or item_code is null
    or expected->>'code' is distinct from item_code or expected->>'rewashPending' is distinct from 'true'
  then raise exception 'REWASH_CONFIRMATION_REQUIRED';end if;

  select revision into rev from public.laundry_meta where id for update;
  select data into lot from public.laundry_lots where id=lid for update;
  select value,(position-1)::integer into row_data,row_position
  from jsonb_array_elements(lot->'rows') with ordinality r(value,position) where value->>'code'=item_code;
  select data into product from public.laundry_products where id=item_code for update;
  if row_data is null or product is null
    or lower(btrim(product->>'client')) is distinct from lower(btrim(lot->>'client'))
  then raise exception 'LOT_ITEM_CHANGED';end if;

  if row_data->>'rewashPending' is distinct from 'false' or row_data->>'rewashCompletedAt' is null
    or row_data->'rewashRequestedAt' is distinct from expected->'rewashRequestedAt'
    or (row_data->>'rewashCycles')::integer is distinct from coalesce((expected->>'rewashCycles')::integer,0)+1
  then
    if row_data is distinct from expected or lot->>'archived'='true'
      or coalesce(row_data->>'state','') not in ('Entrato','In lavorazione','In lavaggio')
      or row_data->>'lifecycleClosed'='true' or nullif(row_data->>'replacedBy','') is not null
    then raise exception 'LOT_ITEM_CHANGED';end if;

    -- Keep the original cart and its guards. The paper rewash has no software cart.
    select b.* into original_batch from public.laundry_wash_items item
      join public.laundry_wash_batches b on b.id=item.batch_id
      where item.lot_id=lid and item.code=item_code;
    if row_data->>'state'='In lavaggio'
      or (original_batch.id is not null and original_batch.state<>'estimated')
      or row_data->>'dryState' in ('running','blocked')
    then raise exception 'REWASH_ORIGINAL_CYCLE_OPEN';end if;
    if original_batch.requires_drying and not laundry_private.dry_done(original_batch.id)
    then raise exception 'REWASH_ORIGINAL_DRYING_OPEN';end if;

    needs_folding:=laundry_private.product_requires_folding(item_code);
    needs_drying:=coalesce(original_batch.requires_drying,false) or coalesce(row_data->>'requiresDrying'='true',false);
    if needs_folding and p->'folding_confirmed' is distinct from 'true'::jsonb
    then raise exception 'REWASH_FOLD_CONFIRMATION_REQUIRED';end if;
    if needs_drying and p->'drying_confirmed' is distinct from 'true'::jsonb
    then raise exception 'REWASH_DRY_CONFIRMATION_REQUIRED';end if;

    stamp:=clock_timestamp();
    event_data:=jsonb_build_object('action','Rilavaggio completato · Confermato in Uscita',
      'at',stamp,'time',to_char(stamp at time zone 'Europe/Rome','DD/MM/YYYY, HH24:MI:SS'),
      'code',item_code,'actor',who->>'name','actorEmail',who->>'email','source','rewash_paper_at_exit',
      'foldingConfirmed',needs_folding,'dryingConfirmed',needs_drying);
    row_data:=(row_data-'rewashRestore')||jsonb_build_object(
      'state','In lavorazione','washed',true,'completed',true,
      'rewash',true,'rewashPending',false,
      'rewashCycles',coalesce((row_data->>'rewashCycles')::integer,0)+1,
      'rewashCompletedAt',stamp,'washCompletionSource','rewash_paper_at_exit');
    if needs_folding then
      row_data:=row_data||jsonb_build_object('foldedAt',stamp,'foldedBy',who->>'email');
    end if;
    if needs_drying then
      row_data:=row_data||'{"dryState":"done"}'::jsonb;
    end if;

    product:=product||jsonb_build_object('wash',coalesce((product->>'wash')::integer,0)+1,
      'history',coalesce(product->'history','[]')||jsonb_build_array(event_data||
        jsonb_build_object('lotId',lid,'lot','L.'||lpad(lid::text,greatest(6,length(lid::text)),'0')||'-2026')));
    lot:=jsonb_set(lot,array['rows',row_position::text],row_data)||
      jsonb_build_object('events',coalesce(lot->'events','[]')||jsonb_build_array(event_data));

    perform set_config('laundry.confirm_rewash_lot',lid::text,true);
    update public.laundry_products set data=product where id=item_code returning data into product;
    update public.laundry_lots set data=lot where id=lid returning data into lot;
    perform set_config('laundry.confirm_rewash_lot','',true);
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

revoke all on function laundry_private.confirm_rewash(jsonb),public.laundry_confirm_rewash(jsonb) from public,anon,authenticated;
grant execute on function laundry_private.confirm_rewash(jsonb),public.laundry_confirm_rewash(jsonb) to authenticated;

-- Preserve the existing definitions, owners and grants outside the targeted checks.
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

  original:=pg_get_functiondef('laundry_private.complete_fold_dispatch(bigint)'::regprocedure);
  body:=replace(original,$old$   and not (r ? 'substituteFor') and laundry_private.fold_destination_allows_auto_exit(r->>'code',r->>'foldedAt')$old$,
$new$   -- Paper folding is acknowledged in Uscita, which still records the shipping scan.
   and r->>'washCompletionSource' is distinct from 'rewash_paper_at_exit'
   and not (r ? 'substituteFor') and laundry_private.fold_destination_allows_auto_exit(r->>'code',r->>'foldedAt')$new$);
  if body=original then raise exception 'Unexpected automatic dispatch definition';end if;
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
  if (previous->>'rewash'='true' or r->>'rewashPending'='true') and r->>'rewash' is distinct from 'true' then
   r:=r||'{"rewash":true}'::jsonb;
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
