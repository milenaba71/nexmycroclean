-- An exception changes only the quantity check; normal permissions and machine guards remain mandatory.
create function laundry_private.machine_capacity_exception(cap integer,quantity integer,p jsonb) returns jsonb
language plpgsql set search_path='' as $fn$
declare reason text;
begin
 if cap is null or cap<1 or quantity is null or quantity<1 then raise exception 'MACHINE_CAPACITY_REQUIRED';end if;
 if quantity<=cap then return null;end if;
 if p->'capacityOverride' is distinct from 'true'::jsonb then raise exception 'CAPACITY_EXCEPTION_REQUIRED';end if;
 reason:=btrim(regexp_replace(coalesce(p->>'capacityReason',''),'[[:space:]]+',' ','g'));
 if reason='' or length(reason)>1000 then raise exception 'CAPACITY_REASON_REQUIRED';end if;
 if p->'expectedQuantity' is distinct from to_jsonb(quantity) or p->'expectedCapacity' is distinct from to_jsonb(cap) then raise exception 'CAPACITY_CHANGED_REFRESH';end if;
 return jsonb_build_object('quantity',quantity,'standardCapacity',cap,'extraQuantity',quantity-cap,'reason',reason);
end $fn$;
revoke all on function laundry_private.machine_capacity_exception(integer,integer,jsonb) from public,anon,authenticated;

do $patch$
declare src text; old text; replacement text; pair jsonb;
begin
 select pg_get_functiondef('laundry_private.wash_batch_control_single(text,jsonb)'::regprocedure) into src;
 for pair in select value from jsonb_array_elements($edits$[["code_value text; actor text;", "code_value text; actor text; capacity_exception jsonb;"], ["   select count(*) into n from public.laundry_wash_items where batch_id=b.id;\n   cap:=laundry_private.machine_load_capacity(m,array(select i.code from public.laundry_wash_items i where i.batch_id=b.id));\n   if m is null or m->>'kind' is distinct from b.machine_kind or cap<1 or cap<n then raise exception 'MACHINE_CAPACITY_REQUIRED';end if;", "   select count(*) into n from public.laundry_wash_items i join public.laundry_wash_batches wb on wb.id=i.batch_id where wb.id=b.id or (b.load_group_id is not null and wb.load_group_id=b.load_group_id);\n   cap:=laundry_private.machine_load_capacity(m,array(select i.code from public.laundry_wash_items i join public.laundry_wash_batches wb on wb.id=i.batch_id where wb.id=b.id or (b.load_group_id is not null and wb.load_group_id=b.load_group_id)));\n   if m is null or m->>'kind' is distinct from b.machine_kind then raise exception 'MACHINE_CAPACITY_REQUIRED';end if;\n   capacity_exception:=laundry_private.machine_capacity_exception(cap,n,p);"], ["'previousProcessingId',b.processing_id,'minutes',t->'value'", "'previousProcessingId',b.processing_id,'minutes',t->'value','capacityOverride',capacity_exception"], ["'programId',p->>'programId'));end if;", "'programId',p->>'programId','capacityOverride',capacity_exception));end if;"]]$edits$::jsonb) loop
 old:=pair->>0;replacement:=pair->>1;
 if (length(src)-length(replace(src,old,'')))/length(old)<>1 then raise exception 'CAPACITY_EXCEPTION_SOURCE_CHANGED: wash_batch_control_single';end if;
 src:=replace(src,old,replacement);
 end loop;
 execute src;
end $patch$;

do $patch$
declare src text; old text; replacement text; pair jsonb;
begin
 select pg_get_functiondef('laundry_private.wash_batch_control(text,jsonb)'::regprocedure) into src;
 for pair in select value from jsonb_array_elements($edits$[["first_id uuid; c integer;", "first_id uuid; c integer; capacity_exception jsonb;"], ["  IF m IS NULL OR laundry_private.machine_load_capacity(m,array(select i.code from public.laundry_wash_items i where i.batch_id=any(ids)))<n OR n=0 THEN RAISE EXCEPTION 'COMBINED_CAPACITY_EXCEEDED'; END IF;", "  IF m IS NULL OR n=0 THEN RAISE EXCEPTION 'COMBINED_CAPACITY_EXCEEDED'; END IF;\n  capacity_exception:=laundry_private.machine_capacity_exception(laundry_private.machine_load_capacity(m,array(select i.code from public.laundry_wash_items i where i.batch_id=any(ids))),n,p);"], ["'quantity',n,'machineId',p->>'machineId'", "'quantity',n,'machineId',p->>'machineId','capacityOverride',capacity_exception"]]$edits$::jsonb) loop
 old:=pair->>0;replacement:=pair->>1;
 if (length(src)-length(replace(src,old,'')))/length(old)<>1 then raise exception 'CAPACITY_EXCEPTION_SOURCE_CHANGED: wash_batch_control';end if;
 src:=replace(src,old,replacement);
 end loop;
 execute src;
end $patch$;

do $patch$
declare src text; old text; replacement text; pair jsonb;
begin
 select pg_get_functiondef('laundry_private.dry_cycle_control(text,jsonb)'::regprocedure) into src;
 for pair in select value from jsonb_array_elements($edits$[["n integer; admin boolean;", "n integer; admin boolean; capacity_exception jsonb;"], ["  if laundry_private.machine_load_capacity(m,array(select i.code from public.laundry_wash_items i where i.batch_id=b.id))<greatest(n,1) then raise exception 'MACHINE_CAPACITY_REQUIRED';end if;", "  capacity_exception:=laundry_private.machine_capacity_exception(laundry_private.machine_load_capacity(m,array(select i.code from public.laundry_wash_items i where i.batch_id=b.id)),n,p);"], ["'action','start','actor',actor,'machineId',m->>'id','minutes',t->'value'", "'action','start','actor',actor,'machineId',m->>'id','minutes',t->'value','capacityOverride',capacity_exception"], ["'action','restart','actor',actor,'machineId',m->>'id','minutes',t->'value'", "'action','restart','actor',actor,'machineId',m->>'id','minutes',t->'value','capacityOverride',capacity_exception"], ["'programId',p->>'programId','machineId',p->>'machineId'", "'programId',p->>'programId','machineId',p->>'machineId','capacityOverride',capacity_exception"]]$edits$::jsonb) loop
 old:=pair->>0;replacement:=pair->>1;
 if (length(src)-length(replace(src,old,'')))/length(old)<>1 then raise exception 'CAPACITY_EXCEPTION_SOURCE_CHANGED: dry_cycle_control';end if;
 src:=replace(src,old,replacement);
 end loop;
 execute src;
end $patch$;
