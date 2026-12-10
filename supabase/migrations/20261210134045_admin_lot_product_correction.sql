-- Administrative unlinking keeps garment records, recorded washes, sessions and cycle history.
-- Called only after authentication, lots_work permission and the administrator check below.
CREATE OR REPLACE FUNCTION laundry_private.admin_remove_lot_products(p jsonb,who jsonb,l jsonb,removed jsonb,codes text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE bids uuid[]; reason text:=btrim(coalesce(p->>'reason','')); event jsonb; d jsonb; tasks jsonb:='[]'; t jsonb; kept jsonb; detached jsonb; changed boolean:=false;
BEGIN
 IF coalesce(who->>'role','')<>'admin' AND coalesce(who->>'isSuperAdmin','false')<>'true' THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 IF length(reason)<3 OR length(reason)>1000 THEN RAISE EXCEPTION 'CORRECTION_REASON_REQUIRED';END IF;
 IF jsonb_typeof(p->'expectedRows') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'expectedRows')<>jsonb_array_length(removed)
   OR NOT ((p->'expectedRows') @> removed AND removed @> (p->'expectedRows')) THEN RAISE EXCEPTION 'LOT_ROWS_CHANGED';END IF;
 SELECT array_agg(r->>'code') INTO codes FROM jsonb_array_elements(removed) r;
 SELECT array_agg(DISTINCT batch_id) INTO bids FROM public.laundry_wash_items WHERE lot_id=(l->>'id')::bigint AND code=ANY(codes);
 SELECT data INTO d FROM public.laundry_production WHERE id FOR UPDATE;
 event:=jsonb_build_object('at',now(),'time',to_char(now() AT TIME ZONE 'Europe/Rome','DD/MM/YYYY, HH24:MI:SS'),
  'action','Correzione amministratore · capo rimosso dal lotto','actor',who->>'name','actorEmail',who->>'email','lot',l->>'id','reason',reason);
 INSERT INTO public.laundry_audit(actor_email,actor_id,action,details) VALUES(who->>'email',auth.uid()::text,'lot_entry_remove',
  jsonb_build_object('transaction_id',txid_current()::text,'lot_id',l->>'id','rows',removed,'reason',reason,'adminCorrection',true,
   'previousBatches',(SELECT coalesce(jsonb_agg(to_jsonb(b)),'[]') FROM public.laundry_wash_batches b WHERE b.id=ANY(bids)),
   'previousDryCycles',(SELECT coalesce(jsonb_agg(to_jsonb(c)),'[]') FROM public.laundry_dry_cycles c WHERE c.wash_batch_id=ANY(bids)),
   'previousTasks',(SELECT coalesce(jsonb_agg(x),'[]') FROM jsonb_array_elements(coalesce(d->'tasks','[]')) x WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(x->'items','[]')) i WHERE i->>'lotId'=l->>'id' AND i->>'code'=ANY(codes)))));
 DELETE FROM public.laundry_wash_items WHERE lot_id=(l->>'id')::bigint AND code=ANY(codes);
 -- Retain running/blocked cycles even if their last garment was entered by mistake.
 UPDATE public.laundry_wash_batches b SET
  state=CASE WHEN b.started_at IS NULL AND b.state IN ('gathering','ready') THEN CASE WHEN (SELECT count(*) FROM public.laundry_wash_items i WHERE i.batch_id=b.id)>=b.capacity THEN 'ready' ELSE 'gathering' END ELSE b.state END,
  events=coalesce(b.events,'[]')||jsonb_build_array(event||jsonb_build_object('codes',to_jsonb(codes))),
  archived_at=CASE WHEN NOT EXISTS(SELECT 1 FROM public.laundry_wash_items i WHERE i.batch_id=b.id)
    AND b.state NOT IN ('running','blocked')
    AND NOT EXISTS(SELECT 1 FROM public.laundry_dry_cycles c WHERE c.wash_batch_id=b.id AND c.state IN ('running','blocked'))
    AND NOT EXISTS(SELECT 1 FROM public.laundry_wash_batches g WHERE g.load_group_id=b.load_group_id AND g.state IN ('running','blocked'))
    THEN coalesce(b.archived_at,now()) ELSE b.archived_at END
 WHERE b.id=ANY(bids);
 -- Detach current planning references; retain recorded time, snapshots and correction history.
 FOR t IN SELECT value FROM jsonb_array_elements(coalesce(d->'tasks','[]')) LOOP
  SELECT coalesce(jsonb_agg(i ORDER BY ord),'[]') INTO detached FROM jsonb_array_elements(coalesce(t->'items','[]')) WITH ORDINALITY a(i,ord) WHERE i->>'lotId'=l->>'id' AND i->>'code'=ANY(codes);
  IF jsonb_array_length(detached)>0 THEN
   SELECT coalesce(jsonb_agg(i ORDER BY ord),'[]') INTO kept FROM jsonb_array_elements(coalesce(t->'items','[]')) WITH ORDINALITY a(i,ord) WHERE NOT (i->>'lotId'=l->>'id' AND i->>'code'=ANY(codes));
   t:=t||jsonb_build_object('items',kept,'quantity',CASE WHEN jsonb_array_length(kept)>0 THEN jsonb_array_length(kept) ELSE greatest(coalesce((t->>'quantity')::int,1),1) END,
    'status',CASE WHEN jsonb_array_length(kept)=0 AND t->>'status'='pending' THEN 'cancelled' ELSE t->>'status' END,
    'events',coalesce(t->'events','[]')||jsonb_build_array(event||jsonb_build_object('removedItems',detached,'previousQuantity',t->'quantity')));
   changed:=true;
  END IF;
  tasks:=tasks||jsonb_build_array(t);
 END LOOP;
 IF changed THEN
  d:=jsonb_set(d,'{tasks}',tasks);
  IF jsonb_typeof(d->'plan')='object' THEN d:=jsonb_set(d,'{plan,stale}','true');END IF;
  UPDATE public.laundry_production SET data=d,revision=revision+1 WHERE id;
 END IF;
 UPDATE public.laundry_products g SET data=jsonb_set(g.data,'{history}',coalesce(g.data->'history','[]')||jsonb_build_array(event||jsonb_build_object('code',g.id))) WHERE g.id=ANY(codes);
 l:=jsonb_set(l,'{rows}',(SELECT coalesce(jsonb_agg(r ORDER BY ord),'[]') FROM jsonb_array_elements(l->'rows') WITH ORDINALITY a(r,ord) WHERE NOT (r->>'code'=ANY(codes))));
 l:=jsonb_set(l,'{events}',coalesce(l->'events','[]')||(SELECT jsonb_agg(event||jsonb_build_object('code',r->>'code')) FROM jsonb_array_elements(removed) r));
 UPDATE public.laundry_lots SET data=l WHERE id=(l->>'id')::bigint;
 UPDATE public.laundry_meta SET revision=revision+1 WHERE id;
 RETURN laundry_private.laundry_authenticated('snapshot','{}')||jsonb_build_object('removed_count',jsonb_array_length(removed),'admin_correction',true);
END $$;
REVOKE ALL ON FUNCTION laundry_private.admin_remove_lot_products(jsonb,jsonb,jsonb,jsonb,text[]) FROM PUBLIC,anon,authenticated;

DO $patch$
DECLARE definition text; anchor text; old_line text; new_line text; signature text; patched integer;
BEGIN
 definition:=pg_get_functiondef('laundry_private.remove_entry_products(jsonb)'::regprocedure);
 anchor:=' perform laundry_private.require_permission(''lots_work'');';
 IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'REMOVE_ENTRY_SOURCE_CHANGED';END IF;
 definition:=replace(definition,anchor,anchor||E'\n if p->''adminCorrection''=''true''::jsonb and coalesce(who->>''role'','''')<>''admin'' and coalesce(who->>''isSuperAdmin'',''false'')<>''true'' then raise exception ''FORBIDDEN'';end if;');
 anchor:=' if exists(select 1 from jsonb_array_elements(removed) r where r->>''state'' is distinct from ''Entrato''';
 IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'REMOVE_ENTRY_SOURCE_CHANGED';END IF;
 definition:=replace(definition,anchor,E' if p->''adminCorrection''=''true''::jsonb then return laundry_private.admin_remove_lot_products(p,who,l,removed,codes);end if;\n'||anchor);
 EXECUTE definition;
 -- A corrected lot may be empty while a cycle is still running. Completion/reset must retain [].
 FOREACH signature IN ARRAY ARRAY['laundry_private.wash_batch_tick()','laundry_private.wash_batch_control_single(text,jsonb)'] LOOP
  definition:=pg_get_functiondef(signature::regprocedure);patched:=0;
  FOR old_line IN SELECT line FROM unnest(string_to_array(definition,E'\n')) line WHERE line LIKE '%jsonb_set(%''{rows}'',(select jsonb_agg(case%' AND (line LIKE '%order by n) from%' OR line LIKE '%order by x.ord) from%') LOOP
   new_line:=replace(old_line,'(select jsonb_agg(case','(select coalesce(jsonb_agg(case');
   new_line:=replace(new_line,'order by n) from','order by n),''[]''::jsonb) from');
   new_line:=replace(new_line,'order by x.ord) from','order by x.ord),''[]''::jsonb) from');
   IF new_line=old_line OR new_line NOT LIKE '%''[]''::jsonb) from%' THEN RAISE EXCEPTION 'EMPTY_CYCLE_SOURCE_CHANGED';END IF;
   definition:=replace(definition,old_line,new_line);patched:=patched+1;
  END LOOP;
  IF patched=0 THEN RAISE EXCEPTION 'EMPTY_CYCLE_SOURCE_CHANGED %',signature;END IF;
  EXECUTE definition;
 END LOOP;
END $patch$;
