-- Article refreshes have their own timestamp and never overwrite order headers.
create or replace function laundry_private.airtable_order_articles_upsert(p_payload jsonb)
returns integer language plpgsql set search_path='' as $$
declare stamp timestamptz; total integer;
begin
 if p_payload->>'baseId' is distinct from 'appfq4D7MKC9YxUZi' or p_payload->>'tableId' is distinct from 'tblGSZRKEPOHtUlQM'
  or jsonb_typeof(p_payload->'records') is distinct from 'array' or jsonb_array_length(p_payload->'records')>100 then
  raise exception 'INVALID_SOURCE';
 end if;
 stamp:=(p_payload->>'readAt')::timestamptz;
 if stamp is null or stamp>now()+interval '5 minutes' then raise exception 'INVALID_READ_TIME';end if;
 update public.laundry_airtable_orders o
 set data=o.data||jsonb_build_object('articles',a.value->'articles','articlesReadAt',stamp)
 from jsonb_array_elements(p_payload->'records') a
 where o.id=a.value->>'id' and jsonb_typeof(a.value->'articles')='array'
  and (o.data->>'articlesReadAt' is null or (o.data->>'articlesReadAt')::timestamptz<stamp);
 get diagnostics total=row_count;
 return total;
end $$;

create or replace function public.laundry_airtable_order_articles_ingest(p_key text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if p_key is null or p_key!~'^[a-f0-9]{64}$' or not exists (
  select 1 from laundry_private.airtable_order_sync where id and key_hash=encode(sha256(convert_to(p_key,'UTF8')),'hex')
 ) then raise exception 'UNAUTHORIZED_SYNC';end if;
 return jsonb_build_object('upserted',laundry_private.airtable_order_articles_upsert(p_payload));
end $$;
revoke all on function laundry_private.airtable_order_articles_upsert(jsonb),public.laundry_airtable_order_articles_ingest(text,jsonb)
 from public,anon,authenticated;
grant execute on function public.laundry_airtable_order_articles_ingest(text,jsonb) to service_role;

-- The already deployed header webhooks may still send only header fields.
do $$
declare d text; needle constant text:='set data=excluded.data,source_read_at=excluded.source_read_at';
begin
 d:=pg_get_functiondef('laundry_private.airtable_orders_ingest(text,jsonb)'::regprocedure);
 if strpos(d,needle)>0 then
  execute replace(d,needle,$patch$set data=excluded.data||case when laundry_airtable_orders.data ? 'articles'
   then jsonb_build_object('articles',laundry_airtable_orders.data->'articles','articlesReadAt',laundry_airtable_orders.data->'articlesReadAt')
   else '{}'::jsonb end,source_read_at=excluded.source_read_at$patch$);
 elsif strpos(d,'laundry_airtable_orders.data ? ''articles''')=0 then
  raise exception 'Unexpected order ingestion definition';
 end if;
end $$;
