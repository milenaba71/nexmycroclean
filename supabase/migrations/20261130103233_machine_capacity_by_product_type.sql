-- Explicit per-type garment limits. Mixed loads use the most restrictive configured limit.
create function laundry_private.machine_load_capacity(machine jsonb,codes text[]) returns integer
language sql stable security invoker set search_path='' as $$
 select coalesce(min(coalesce((profile->>'capacity')::integer,(machine->>'capacity')::integer)),(machine->>'capacity')::integer,0)
 from unnest(codes) c
 left join public.laundry_products p on p.id=c
 left join public.laundry_types t on lower(btrim(t.name))=lower(btrim(p.data->>'type'))
 left join lateral (select value profile from jsonb_array_elements(coalesce(machine->'productCapacities','[]')) where value->>'typeId'=t.id limit 1) config on true;
$$;
revoke all on function laundry_private.machine_load_capacity(jsonb,text[]) from public,anon,authenticated;
create function laundry_private.machine_product_types(batch uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'quantity',quantity)),'[]') from (
 select t.id,coalesce(nullif(p.data->>'type',''),'Da definire') name,count(*) quantity
 from public.laundry_wash_items i left join public.laundry_products p on p.id=i.code left join public.laundry_types t on lower(btrim(t.name))=lower(btrim(p.data->>'type'))
 where i.batch_id=batch group by t.id,coalesce(nullif(p.data->>'type',''),'Da definire')) types;
$$;
revoke all on function laundry_private.machine_product_types(uuid) from public,anon,authenticated;
create function laundry_private.machine_validate_capacities(machine jsonb) returns void
language plpgsql stable security invoker set search_path='' as $$
declare profile jsonb; ids text[]:='{}';
begin
 if not machine ? 'productCapacities' then return;end if;
 if jsonb_typeof(machine->'productCapacities') is distinct from 'array' then raise exception 'INVALID_PRODUCT_CAPACITY';end if;
 for profile in select value from jsonb_array_elements(machine->'productCapacities') loop
  if jsonb_typeof(profile) is distinct from 'object' or jsonb_typeof(profile->'capacity') is distinct from 'number' or coalesce(profile->>'capacity','') !~ '^[1-9][0-9]{0,5}$' or (profile->>'capacity')::integer>100000 or nullif(profile->>'typeId','') is null then raise exception 'INVALID_PRODUCT_CAPACITY';end if;
  if profile->>'typeId'=any(ids) or not exists(select 1 from public.laundry_types where id=profile->>'typeId') then raise exception 'INVALID_PRODUCT_CAPACITY_TYPE';end if;
  ids:=array_append(ids,profile->>'typeId');
 end loop;
end $$;
revoke all on function laundry_private.machine_validate_capacities(jsonb) from public,anon,authenticated;

do $patch$
declare src text; edits jsonb; change jsonb; needle text;
begin
 src:=pg_get_functiondef('laundry_private.wash_batch_control_single(text,jsonb)'::regprocedure);
 edits:=$changes$[["  select candidate.* into b from public.laundry_wash_batches candidate", "  select data->'rows'->-1->>'code' into code_value from public.laundry_lots where id=lid;\n  cap:=laundry_private.machine_load_capacity(m,array[code_value]);\n  select candidate.* into b from public.laundry_wash_batches candidate"], ["and candidate.load_group_id is null and candidate.capacity=cap\n    and (select count(*) from public.laundry_wash_items i where i.batch_id=candidate.id)<cap", "and candidate.load_group_id is null\n    and (select count(*)+1 from public.laundry_wash_items i where i.batch_id=candidate.id)<=laundry_private.machine_load_capacity(m,array(select i.code from public.laundry_wash_items i where i.batch_id=candidate.id)||array[code_value])"], ["  update public.laundry_wash_batches set state=case when n>=cap then 'ready' else 'gathering' end where id=b.id;", "  cap:=laundry_private.machine_load_capacity(m,array(select i.code from public.laundry_wash_items i where i.batch_id=b.id));\n  update public.laundry_wash_batches set capacity=cap,state=case when n>=cap then 'ready' else 'gathering' end where id=b.id;"], ["   if m is null or m->>'kind' is distinct from b.machine_kind or nullif(m->>'capacity','')::integer is null or (m->>'capacity')::integer<n then raise exception 'MACHINE_CAPACITY_REQUIRED';end if;", "   cap:=laundry_private.machine_load_capacity(m,array(select i.code from public.laundry_wash_items i where i.batch_id=b.id));\n   if m is null or m->>'kind' is distinct from b.machine_kind or cap<1 or cap<n then raise exception 'MACHINE_CAPACITY_REQUIRED';end if;"], ["capacity=(m->>'capacity')::integer,duration_minutes", "capacity=cap,duration_minutes"], ["jsonb_build_object('quantity',(select count(*) from public.laundry_wash_items i where i.batch_id=x.id))", "jsonb_build_object('quantity',(select count(*) from public.laundry_wash_items i where i.batch_id=x.id),'productTypes',laundry_private.machine_product_types(x.id))"], [" lid:=nullif(p->>'lotId','')::bigint;", " lid:=nullif(p->>'lotId','')::bigint;\n if p_action='read' then\n  with pending as (select wb.id,laundry_private.machine_load_capacity(mach,array(select i.code from public.laundry_wash_items i where i.batch_id=wb.id)) capacity,\n   (select count(*) from public.laundry_wash_items i where i.batch_id=wb.id) quantity\n   from public.laundry_wash_batches wb join jsonb_array_elements(d->'machines') mach on mach->>'id'=wb.machine_id\n   where wb.archived_at is null and wb.started_at is null and wb.load_group_id is null and wb.state in ('gathering','ready'))\n  update public.laundry_wash_batches wb set capacity=pending.capacity,state=case when pending.quantity>=pending.capacity then 'ready' else 'gathering' end\n   from pending where wb.id=pending.id and pending.capacity>0 and wb.capacity is distinct from pending.capacity;\n end if;"]]$changes$::jsonb;
 for change in select value from jsonb_array_elements(edits) loop
  needle:=change->>0;
  if (length(src)-length(replace(src,needle,'')))/length(needle)<>1 then raise exception 'MACHINE_CAPACITY_SOURCE_CHANGED: wash_batch_control_single';end if;
  src:=replace(src,needle,change->>1);
 end loop;
 execute src;
end $patch$;

do $patch$
declare src text; edits jsonb; change jsonb; needle text;
begin
 src:=pg_get_functiondef('laundry_private.lot_update_route(jsonb)'::regprocedure);
 edits:=$changes$[["     if t is not null then\n", "     if t is not null then\n       cap:=laundry_private.machine_load_capacity(m,array[code_value]);\n"], ["and b.load_group_id is null and b.capacity=cap\n         and (select count(*) from public.laundry_wash_items i where i.batch_id=b.id)<cap", "and b.load_group_id is null\n         and (select count(*)+1 from public.laundry_wash_items i where i.batch_id=b.id)<=laundry_private.machine_load_capacity(m,array(select i.code from public.laundry_wash_items i where i.batch_id=b.id)||array[code_value])"], ["       update public.laundry_wash_batches set state=case when n>=cap then 'ready' else 'gathering' end where id=bid;", "       cap:=laundry_private.machine_load_capacity(m,array(select i.code from public.laundry_wash_items i where i.batch_id=bid));\n       update public.laundry_wash_batches set capacity=cap,state=case when n>=cap then 'ready' else 'gathering' end where id=bid;"]]$changes$::jsonb;
 for change in select value from jsonb_array_elements(edits) loop
  needle:=change->>0;
  if (length(src)-length(replace(src,needle,'')))/length(needle)<>1 then raise exception 'MACHINE_CAPACITY_SOURCE_CHANGED: lot_update_route';end if;
  src:=replace(src,needle,change->>1);
 end loop;
 execute src;
end $patch$;

do $patch$
declare src text; edits jsonb; change jsonb; needle text;
begin
 src:=pg_get_functiondef('laundry_private.wash_batch_control(text,jsonb)'::regprocedure);
 edits:=$changes$[["coalesce((m->>'capacity')::integer,0)<n", "laundry_private.machine_load_capacity(m,array(select i.code from public.laundry_wash_items i where i.batch_id=any(ids)))<n"]]$changes$::jsonb;
 for change in select value from jsonb_array_elements(edits) loop
  needle:=change->>0;
  if (length(src)-length(replace(src,needle,'')))/length(needle)<>1 then raise exception 'MACHINE_CAPACITY_SOURCE_CHANGED: wash_batch_control';end if;
  src:=replace(src,needle,change->>1);
 end loop;
 execute src;
end $patch$;

do $patch$
declare src text; edits jsonb; change jsonb; needle text;
begin
 src:=pg_get_functiondef('laundry_private.dry_cycle_control(text,jsonb)'::regprocedure);
 edits:=$changes$[["nullif(m->>'capacity','')::integer is null or (m->>'capacity')::integer<n", "laundry_private.machine_load_capacity(m,array(select i.code from public.laundry_wash_items i where i.batch_id=b.id))<greatest(n,1)"], ["   'codes',(select", "   'productTypes',laundry_private.machine_product_types(b2.id),\n   'codes',(select"]]$changes$::jsonb;
 for change in select value from jsonb_array_elements(edits) loop
  needle:=change->>0;
  if (length(src)-length(replace(src,needle,'')))/length(needle)<>1 then raise exception 'MACHINE_CAPACITY_SOURCE_CHANGED: dry_cycle_control';end if;
  src:=replace(src,needle,change->>1);
 end loop;
 execute src;
end $patch$;

do $patch$
declare src text; edits jsonb; change jsonb; needle text;
begin
 src:=pg_get_functiondef('laundry_private.production_validate(jsonb)'::regprocedure);
 edits:=$changes$[["for x in select value from jsonb_array_elements(d->'machines') loop", "for x in select value from jsonb_array_elements(d->'machines') loop\n  perform laundry_private.machine_validate_capacities(x);"]]$changes$::jsonb;
 for change in select value from jsonb_array_elements(edits) loop
  needle:=change->>0;
  if (length(src)-length(replace(src,needle,'')))/length(needle)<>1 then raise exception 'MACHINE_CAPACITY_SOURCE_CHANGED: production_validate';end if;
  src:=replace(src,needle,change->>1);
 end loop;
 execute src;
end $patch$;
