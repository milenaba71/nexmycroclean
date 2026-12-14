create table laundry_private.airtable_pick (
 id text primary key check(id ~ '^rec[A-Za-z0-9]{14}$'),
 source_read_at timestamptz not null,
 data jsonb not null check(jsonb_typeof(data)='object')
);
create table laundry_private.airtable_pick_sync (
 id boolean primary key default true check(id),
 key_hash text not null check(key_hash ~ '^[a-f0-9]{64}$')
);
alter table laundry_private.airtable_pick enable row level security;
alter table laundry_private.airtable_pick_sync enable row level security;
revoke all on laundry_private.airtable_pick,laundry_private.airtable_pick_sync from public,anon,authenticated;

create function laundry_private.airtable_pick_upsert(p_payload jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare stamp timestamptz; total integer;
begin
 if p_payload->>'baseId' is distinct from 'appfq4D7MKC9YxUZi'
  or p_payload->>'tableId' is distinct from 'tblb6h1b7LJw0zOQk' then raise exception 'INVALID_PICK_SOURCE'; end if;
 if jsonb_typeof(p_payload->'records') is distinct from 'array' or jsonb_array_length(p_payload->'records')>200 then
  raise exception 'INVALID_PICK_RECORDS';
 end if;
 stamp:=(p_payload->>'readAt')::timestamptz;
 if stamp is null or stamp>now()+interval '5 minutes' then raise exception 'INVALID_READ_TIME'; end if;

 insert into laundry_private.airtable_pick(id,source_read_at,data)
 select row->>'id',stamp,row->'data' from jsonb_array_elements(p_payload->'records') row
 on conflict(id) do update set source_read_at=excluded.source_read_at,data=excluded.data
 where laundry_private.airtable_pick.source_read_at<excluded.source_read_at;
 get diagnostics total=row_count;
 return jsonb_build_object('upserted',total);
end $$;

create function laundry_private.airtable_pick_ingest(p_key text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if p_key is null or p_key!~'^[a-f0-9]{64}$' or not exists(
  select 1 from laundry_private.airtable_pick_sync where id and key_hash=encode(sha256(convert_to(p_key,'UTF8')),'hex')
 ) then raise exception 'UNAUTHORIZED_PICK_SYNC'; end if;
 return laundry_private.airtable_pick_upsert(p_payload);
end $$;

create function public.laundry_airtable_pick_ingest(p_key text,p_payload jsonb)
returns jsonb language sql security invoker set search_path='' as $$
 select laundry_private.airtable_pick_ingest(p_key,p_payload);
$$;

create function laundry_private.airtable_pick_read()
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform laundry_private.laundry_authenticated('version','{}'::jsonb);
 return (
  select jsonb_build_object('sourceReadAt',max(source_read_at),
   'records',coalesce(jsonb_agg(data||jsonb_build_object('id',id)
    order by data->>'pickDate' desc nulls last,id),'[]'))
  from laundry_private.airtable_pick
 );
end $$;

create function public.laundry_airtable_pick()
returns jsonb language sql security invoker set search_path='' as $$
 select laundry_private.airtable_pick_read();
$$;

revoke all on function laundry_private.airtable_pick_upsert(jsonb),laundry_private.airtable_pick_ingest(text,jsonb),
 public.laundry_airtable_pick_ingest(text,jsonb),laundry_private.airtable_pick_read(),public.laundry_airtable_pick()
 from public,anon,authenticated;
grant execute on function laundry_private.airtable_pick_ingest(text,jsonb),public.laundry_airtable_pick_ingest(text,jsonb) to service_role;
grant execute on function laundry_private.airtable_pick_read(),public.laundry_airtable_pick() to authenticated;
