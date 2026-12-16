create function laundry_private.assistant_lot_customer_ownership(p_action text, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  who jsonb;
  lot_ref text[] := regexp_match(trim(p->>'target'), '^([0-9]{1,9})(-([0-9]{4}))?$');
  lot_id bigint;
  lot jsonb;
  lot_year text;
  lot_label text;
  target text;
  codes text[];
  entries jsonb;
  affected jsonb;
  report jsonb;
  version text;
  total integer;
  owned integer;
  rented integer;
  unclassified integer;
  contracts integer;
  invalid integer;
  changed integer;
  updated integer;
  unexpected integer;
begin
  who := laundry_private.laundry_authenticated('version', '{}'::jsonb)->'user';
  perform laundry_private.require_permission('assistant_edit');
  perform laundry_private.require_permission('products_manage');

  if p_action is null or p_action not in ('preview', 'commit') then raise exception 'INVALID_ACTION'; end if;
  if p->>'entity' is distinct from 'lot' or p->>'field' is distinct from 'ownership'
     or p->'value' is distinct from '"Proprietà cliente"'::jsonb then raise exception 'INVALID_EDIT'; end if;
  if lot_ref is null or lot_ref[1]::bigint < 1 then raise exception 'INVALID_LOT_ID'; end if;
  lot_id := lot_ref[1]::bigint;
  if p_action = 'commit' then
    if p->'confirmed' is distinct from 'true'::jsonb then raise exception 'CONFIRMATION_REQUIRED'; end if;
    perform 1 from public.laundry_meta where id for update;
    select l.data into lot from public.laundry_lots l where l.id = lot_id for update;
  else
    select l.data into lot from public.laundry_lots l where l.id = lot_id;
  end if;
  if lot is null then raise exception 'TARGET_NOT_UNIQUE'; end if;
  lot_year := substring(lot->>'date' from '^([0-9]{4})-');
  if lot_ref[3] is not null and lot_year is distinct from lot_ref[3] then raise exception 'INVALID_LOT_ID'; end if;
  if coalesce((lot->>'archived')::boolean, false) then raise exception 'LOT_ARCHIVED'; end if;
  target := lot_id::text || coalesce('-' || lot_year, '');
  lot_label := 'Lotto ' || target || ' · ' || coalesce(lot->>'client', '');

  select array_agg(distinct row->>'code' order by row->>'code') into codes
    from jsonb_array_elements(coalesce(lot->'rows','[]'::jsonb)) row;
  if codes is null then raise exception 'LOT_HAS_NO_PRODUCTS'; end if;
  if array_position(codes,null) is not null then raise exception 'LOT_OWNERSHIP_PRODUCT_MISMATCH'; end if;
  if p_action = 'commit' then
    perform g.id from public.laundry_products g where g.id=any(codes) order by g.id for update;
  end if;

  select count(g.id),
    count(*) filter(where g.data->'rental' = 'false'::jsonb),
    count(*) filter(where g.data->'rental' = 'true'::jsonb),
    count(*) filter(where coalesce(g.data->'rental','null'::jsonb) = 'null'::jsonb),
    count(*) filter(where nullif(g.data->'rentalContract','null'::jsonb) is not null),
    count(*) filter(where g.data->>'client' is distinct from lot->>'client'
      or coalesce(g.data->'rental','null'::jsonb) not in ('true','false','null')
      or coalesce(jsonb_typeof(nullif(g.data->'raw','null'::jsonb)), 'object') <> 'object'),
    coalesce(jsonb_agg(jsonb_build_array(g.id, g.data->>'client', g.data->'rental',
      g.data#>>'{raw,GESTIONE}', g.data->'rentalContract') order by g.id),'[]'::jsonb),
    coalesce(jsonb_agg(jsonb_build_object('id',g.id,'beforeRental',g.data->'rental',
      'beforeLabel',g.data#>>'{raw,GESTIONE}') order by g.id)
      filter(where g.data->'rental' is distinct from 'false'::jsonb
       or g.data#>>'{raw,GESTIONE}' is distinct from 'Proprietà cliente'),'[]'::jsonb)
  into total,owned,rented,unclassified,contracts,invalid,entries,affected
  from public.laundry_products g where g.id=any(codes);

  if total<>cardinality(codes) or invalid<>0 or nullif(lot->>'client','') is null then
    raise exception 'LOT_OWNERSHIP_PRODUCT_MISMATCH';
  end if;
  changed := jsonb_array_length(affected);
  version := md5(jsonb_build_array(who->>'email',lot_id,lot->>'date',lot->>'client',entries)::text);
  report := jsonb_build_object('entity','lot','target',target,'field','ownership',
    'value','Proprietà cliente','label',lot_label,'version',version,'unchanged',changed=0 and contracts=0,
    'counts',jsonb_build_object('total',total,'owned',owned,'rented',rented,
      'unclassified',unclassified,'toUpdate',changed,'withContracts',contracts));
  if p_action='preview' then return report; end if;
  if p->>'version' is distinct from version then raise exception 'ASSISTANT_EDIT_CONFLICT'; end if;
  if contracts>0 then raise exception 'LOT_OWNERSHIP_RENTAL_CONTRACT'; end if;
  if changed=0 then return jsonb_build_object('saved',false,'unchanged',true,'updated',0); end if;

  with planned as (
    select g.id, g.data || jsonb_build_object('rental',false,'raw',
      coalesce(nullif(g.data->'raw','null'::jsonb),'{}'::jsonb) ||
      '{"GESTIONE":"Proprietà cliente"}'::jsonb) as expected
    from public.laundry_products g join jsonb_array_elements(affected) a on g.id=a->>'id'
  ), saved as (
    update public.laundry_products g set data=planned.expected from planned where g.id=planned.id
    returning g.data,planned.expected
  )
  select count(*),count(*) filter(where data is distinct from expected) into updated,unexpected from saved;
  if updated<>changed or unexpected<>0 then raise exception 'ASSISTANT_EDIT_CONFLICT'; end if;

  update public.laundry_meta set revision=revision+1 where id;
  insert into public.laundry_audit(actor_email,actor_id,action,details)
  values(who->>'email',auth.uid()::text,'assistant_lot_ownership_confirmed',
    jsonb_build_object('lot_id',lot_id,'lot',target,'client',lot->>'client',
      'after','Proprietà cliente','updated_count',updated,'products',affected));
  return jsonb_build_object('saved',true,'label',lot_label,'updated',updated,'total',total);
end;
$$;
revoke all on function laundry_private.assistant_lot_customer_ownership(text,jsonb) from public,anon,authenticated;
grant execute on function laundry_private.assistant_lot_customer_ownership(text,jsonb) to authenticated;

create or replace function public.laundry_assistant_edit(p_action text,p jsonb default '{}') returns jsonb
language sql security invoker set search_path = '' as $$
  select case when p->>'entity'='lot' and p->>'field'='ownership'
    then laundry_private.assistant_lot_customer_ownership(p_action,p)
    else laundry_private.assistant_edit(p_action,p)
  end
$$;
