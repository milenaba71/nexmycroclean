begin;

-- A scan records a new event against the current lot. A stale global revision
-- is acceptable only for a scan with the same destination, never for a save.
create function laundry_private.entry_lot_context_matches(lot jsonb, context jsonb)
returns boolean language sql immutable set search_path='' as $$
 select lot->>'client' is not null
  and not coalesce((lot->>'archived')::boolean,false)
  and coalesce(lot->>'status','') not in ('closed','Chiuso')
  and context=jsonb_build_object('client',lot->>'client','departmentId',lot->>'departmentId','departmentName',lot->>'departmentName');
$$;
revoke all on function laundry_private.entry_lot_context_matches(jsonb,jsonb) from public,anon,authenticated;

do $migration$
declare
 d text;
 guard constant text := $s$if p_action<>'lot_create' and (p_payload->>'revision')::bigint is distinct from rev then raise exception 'REVISION_CONFLICT';end if;$s$;
 inspect_lot constant text := $s$if p_action='lot_acquire' then
   garment_code:=trim$s$;
 new_guard constant text := $s$if (p->>'revision')::bigint is distinct from rev then
  raise exception 'REVISION_CONFLICT';
 end if;$s$;
 new_lookup constant text := $s$ existing:=laundry_private.tag_lookup(code);$s$;
 new_machine_args constant text := $s$'lotId',lid,'code',code,'programId',p->>'program_id','machineId',p->>'machine_id','revision',rev));$s$;
 sync_filter constant text := $s$from public.laundry_lots ll where exists(select 1 from public.laundry_wash_items i where i.lot_id=ll.id) for update loop$s$;
 old_acquire constant text := $s$result:=laundry_private.laundry_authenticated('lot_acquire',jsonb_build_object('lot_id',lid,'code',code_value,'processing_id',proc_id,'revision',p->'revision'));$s$;
 old_sync constant text := $s$if p_action in ('acquire','start','interrupt') then perform laundry_private.wash_sync_product_phases();end if;$s$;
begin
 d:=pg_get_functiondef('laundry_private.laundry_core(jsonb,text,jsonb)'::regprocedure);
 if strpos(d,guard)=0 or strpos(d,inspect_lot)=0 then raise exception 'Unexpected lot acquisition definition';end if;
 d:=replace(d,guard,$s$if p_action<>'lot_create' and (p_payload->>'revision')::bigint is distinct from rev
  and not coalesce(p_action='lot_acquire' and p_payload ? 'lot_context'
      and (p_payload->>'revision')::bigint between 0 and rev,false) then raise exception 'REVISION_CONFLICT';end if;$s$);
 execute replace(d,inspect_lot,$s$if p_action='lot_acquire' then
   if p_payload ? 'lot_context' and laundry_private.entry_lot_context_matches(l,p_payload->'lot_context') is not true then
    raise exception 'LOT_DESTINATION_CHANGED';
   end if;
   garment_code:=trim$s$);

 d:=pg_get_functiondef('laundry_private.scan_new_entry(jsonb)'::regprocedure);
 if strpos(d,new_guard)=0 or strpos(d,new_lookup)=0 or strpos(d,new_machine_args)=0 then raise exception 'Unexpected new entry definition';end if;
 d:=replace(d,new_guard,$s$if (p->>'revision')::bigint is distinct from rev
  and not coalesce(p ? 'lot_context' and (p->>'revision')::bigint between 0 and rev,false) then
  raise exception 'REVISION_CONFLICT';
 end if;$s$);
 d:=replace(d,new_lookup,$s$ if p ? 'lot_context' and laundry_private.entry_lot_context_matches(lot,p->'lot_context') is not true then
  raise exception 'LOT_DESTINATION_CHANGED';
 end if;

 existing:=laundry_private.tag_lookup(code);$s$);
 execute replace(d,new_machine_args,$s$'lotId',lid,'code',code,'programId',p->>'program_id','machineId',p->>'machine_id','revision',rev)
   || case when p ? 'lot_context' then jsonb_build_object('lot_context',p->'lot_context') else '{}'::jsonb end);$s$);

 -- Keep the global synchronizer for machine transitions. Immediately after an
 -- acquisition only the selected lot's batch membership can have changed.
 d:=pg_get_functiondef('laundry_private.wash_sync_product_phases()'::regprocedure);
 if strpos(d,sync_filter)=0 then raise exception 'Unexpected wash synchronization definition';end if;
 d:=replace(d,'FUNCTION laundry_private.wash_sync_product_phases()','FUNCTION laundry_private.wash_sync_product_phases(p_lot_id bigint)');
 execute replace(d,sync_filter,$s$from public.laundry_lots ll
  where (p_lot_id is null or ll.id=p_lot_id)
   and exists(select 1 from public.laundry_wash_items i where i.lot_id=ll.id) for update loop$s$);

 d:=pg_get_functiondef('laundry_private.wash_batch_control_single(text,jsonb)'::regprocedure);
 if strpos(d,old_acquire)=0 or strpos(d,old_sync)=0 or strpos(d,'result jsonb; old_lid')=0 then
  raise exception 'Unexpected wash acquisition definition';
 end if;
 d:=replace(d,'result jsonb; old_lid','previous_response text; old_lid');
 d:=replace(d,old_acquire,$s$previous_response:=current_setting('laundry.entry_revision_only',true);
  perform set_config('laundry.entry_revision_only','on',true);
  perform laundry_private.laundry_authenticated('lot_acquire',jsonb_build_object(
   'lot_id',lid,'code',code_value,'processing_id',proc_id,'revision',p->'revision')
   || case when p ? 'lot_context' then jsonb_build_object('lot_context',p->'lot_context') else '{}'::jsonb end);
  perform set_config('laundry.entry_revision_only',coalesce(previous_response,''),true);$s$);
 execute replace(d,old_sync,$s$if p_action='acquire' then
  perform laundry_private.wash_sync_product_phases(lid);
 elsif p_action in ('start','interrupt') then
  perform laundry_private.wash_sync_product_phases();
 end if;$s$);
end $migration$;

revoke all on function laundry_private.wash_sync_product_phases(bigint) from public,anon,authenticated;

create or replace function laundry_private.wash_sync_product_phases()
returns void language sql security definer set search_path='' as $$
 select laundry_private.wash_sync_product_phases(null::bigint);
$$;

commit;
