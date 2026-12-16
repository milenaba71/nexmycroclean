-- Keep product creation and the existing audited stock operation in one transaction.
create or replace function laundry_private.product_save_authenticated(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare
  identity_result jsonb;
  identity_actor jsonb;
  saved jsonb;
  saved_product jsonb;
  stock_request uuid := (p_payload->>'stock_request_id')::uuid;
begin
  -- user_permission_guard
  perform laundry_private.require_permission('products_manage');
  identity_result := laundry_private.laundry_authenticated('version', '{}'::jsonb);
  identity_actor := jsonb_build_object('id', auth.uid()::text, 'email', identity_result->'user'->>'email');

  if stock_request is null then
    return laundry_private.product_save_core(identity_actor, p_payload);
  end if;
  if nullif(p_payload->>'original_id', '') is not null then
    raise exception 'STOCK_REQUIRES_NEW_PRODUCT';
  end if;

  -- Use the same write lock as product_save_core and asset_control before
  -- looking up a retry of an already committed save with an automatic barcode.
  perform 1 from public.laundry_meta where id for update;
  select response->'new_stock_product' into saved_product
    from laundry_private.asset_requests
    where id = stock_request and actor = identity_result->'user'->>'email';
  if found and saved_product is null then
    raise exception 'STOCK_REQUEST_ALREADY_USED';
  end if;

  if not found then
    saved := laundry_private.product_save_core(identity_actor, p_payload);
    perform laundry_private.asset_control('configure', jsonb_build_object(
      'productId', saved->>'saved_id',
      'state', 'stock',
      'washBaseline', 0,
      'revision', saved->'revision',
      'requestId', stock_request
    ));
    saved_product := jsonb_build_object('saved_id', saved->>'saved_id', 'saved_code', saved->>'saved_code');
    update laundry_private.asset_requests
      set response = response || jsonb_build_object('new_stock_product', saved_product)
      where id = stock_request and actor = identity_result->'user'->>'email';
  end if;

  return laundry_private.laundry_core(identity_actor, 'snapshot', '{}'::jsonb) || saved_product;
end;
$function$;
