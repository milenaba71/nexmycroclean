CREATE OR REPLACE FUNCTION laundry_private.transfer_scanned_products(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $fn$
DECLARE who jsonb; src text; dst text; dept text; typ text; ownership jsonb; code text; g jsonb; old_g jsonb; next_g jsonb; pid text; reason text; result jsonb:='[]'; seen text[]:='{}'; updated integer:=0; rev bigint; l jsonb;
BEGIN
 who:=laundry_private.laundry_authenticated('version','{}')->'user';
 PERFORM laundry_private.require_permission('products_manage');
 PERFORM laundry_private.require_permission('lots_work');
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR jsonb_typeof(p->'codes') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'codes') NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'INVALID_SELECTION';END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p->'codes') v WHERE jsonb_typeof(v)<>'string') THEN RAISE EXCEPTION 'INVALID_BARCODE';END IF;
 src:=nullif(p->>'source','');dst:=nullif(p->>'target','');dept:=coalesce(p->>'dept','');
 IF src IS NULL OR dst IS NULL OR src=dst THEN RAISE EXCEPTION 'INVALID_CLIENT';END IF;
 IF p ? 'rental' AND jsonb_typeof(p->'rental') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'INVALID_OWNERSHIP';END IF;
 ownership:=p->'rental';
 -- Serialize only this small write batch with existing production writes.
 SELECT revision INTO rev FROM public.laundry_meta WHERE id FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM public.laundry_clients WHERE data->>'name'=src) OR NOT EXISTS(SELECT 1 FROM public.laundry_clients WHERE data->>'name'=dst AND coalesce((data->>'active')::boolean,true)) THEN RAISE EXCEPTION 'INVALID_CLIENT';END IF;
 IF nullif(p->>'type_id','') IS NOT NULL THEN
  SELECT name INTO typ FROM public.laundry_types WHERE id=p->>'type_id' AND active;
  IF typ IS NULL THEN RAISE EXCEPTION 'INVALID_PRODUCT_TYPE';END IF;
 END IF;
 IF dept<>'' AND NOT EXISTS(SELECT 1 FROM public.laundry_departments d JOIN public.laundry_clients c ON c.id=d.client_id WHERE c.data->>'name'=dst AND d.name=dept AND d.active) THEN RAISE EXCEPTION 'INVALID_DESTINATION_DEPARTMENT';END IF;
 IF nullif(p->>'lot_id','') IS NOT NULL THEN
  SELECT data INTO l FROM public.laundry_lots WHERE id=(p->>'lot_id')::bigint;
  IF l IS NULL OR l->>'client' IS DISTINCT FROM dst OR coalesce(l->>'departmentName','')<>dept OR coalesce((l->>'archived')::boolean,false) OR l->>'status' IN ('closed','Chiuso') THEN RAISE EXCEPTION 'LOT_DESTINATION_CHANGED';END IF;
 END IF;
 FOR code IN SELECT value FROM jsonb_array_elements_text(p->'codes') LOOP
  reason:=NULL;pid:=NULL;g:=NULL;old_g:=NULL;
  IF length(code) NOT BETWEEN 1 AND 200 OR code~'[[:cntrl:]]' THEN reason:='Barcode non valido';
  ELSE
   BEGIN
    g:=laundry_private.tag_lookup(code);
   EXCEPTION WHEN raise_exception THEN
    IF SQLERRM IN ('TAG_NOT_IN_USE','ASSET_NOT_IN_SERVICE') THEN reason:=SQLERRM; ELSE RAISE;END IF;
   END;
   IF reason IS NULL AND g IS NULL THEN reason:='Codice non in anagrafica';END IF;
  END IF;
  IF reason IS NULL THEN
   pid:=g->>'id';
   SELECT data INTO old_g FROM public.laundry_products WHERE id=pid FOR UPDATE;
   IF old_g IS NULL THEN reason:='Prodotto non più presente';
   ELSIF pid=ANY(seen) THEN reason:='Altro barcode dello stesso capo già selezionato';
   ELSIF old_g->>'client'=dst THEN
    IF (typ IS NULL OR old_g->>'type'=typ) AND (ownership IS NULL OR old_g->'rental'=ownership) THEN
     result:=result||jsonb_build_array(jsonb_build_object('code',code,'id',pid,'status','already_target','message','Già assegnato alla destinazione'));seen:=array_append(seen,pid);CONTINUE;
    ELSE reason:='Già assegnato alla destinazione: tipo o proprietà diversi; verifica la scheda';END IF;
   ELSIF old_g->>'client' IS DISTINCT FROM src THEN reason:='Cliente di origine diverso da quello selezionato';
   ELSIF old_g->'rental'='true'::jsonb THEN reason:='Capo a noleggio: usare il flusso dedicato';
   ELSIF (old_g->'rental' IS NULL OR old_g->'rental'='null'::jsonb) AND ownership IS NULL THEN reason:='Proprietà non definita: selezionala prima del trasferimento';
   ELSIF old_g->'rental' IS DISTINCT FROM 'false'::jsonb AND old_g->'rental' IS DISTINCT FROM 'null'::jsonb AND old_g->'rental' IS NOT NULL THEN reason:='Proprietà non valida';
   ELSIF EXISTS(SELECT 1 FROM public.laundry_lots q CROSS JOIN LATERAL jsonb_array_elements(q.data->'rows') lr WHERE lr->>'code'=pid AND lr->>'state' NOT IN ('Uscito','Dismesso')) THEN reason:='Cambio cliente bloccato: prodotto in un lotto aperto';
   ELSIF nullif(old_g->'rentalContract','null'::jsonb) IS NOT NULL OR nullif(old_g->>'airtableOrderId','') IS NOT NULL OR EXISTS(SELECT 1 FROM laundry_private.assets WHERE product_id=pid) THEN reason:='Cambio cliente bloccato: noleggio, cespite o ordine collegato';
   END IF;
  END IF;
  IF reason IS NOT NULL THEN result:=result||jsonb_build_array(jsonb_build_object('code',code,'id',pid,'status','skipped','message',reason));CONTINUE;END IF;
  seen:=array_append(seen,pid);
  next_g:=old_g||jsonb_build_object('client',dst,'dept',dept);
  next_g:=jsonb_set(next_g,'{raw}',coalesce(nullif(old_g->'raw','null'::jsonb),'{}'::jsonb)||jsonb_build_object('AZIENDA',dst,'REPARTO',dept));
  IF typ IS NOT NULL THEN next_g:=jsonb_set(jsonb_set(next_g,'{type}',to_jsonb(typ)),'{raw,TIPO}',to_jsonb(typ));END IF;
  IF ownership IS NOT NULL THEN next_g:=jsonb_set(jsonb_set(next_g,'{rental}',ownership),'{raw,GESTIONE}',to_jsonb(CASE WHEN ownership='true'::jsonb THEN 'Mycroclean · Noleggio' ELSE 'Proprietà cliente' END));END IF;
  UPDATE public.laundry_products SET data=next_g WHERE id=pid;
  INSERT INTO public.laundry_audit(actor_email,actor_id,action,details) VALUES(who->>'email',auth.uid()::text,'product_customer_transfer',jsonb_build_object('id',pid,'code',code,'source',src,'target',dst,'previous',old_g,'type',typ,'rental',ownership));
  updated:=updated+1;
  result:=result||jsonb_build_array(jsonb_build_object('code',code,'id',pid,'status','updated','message','Cliente trasferito'));
 END LOOP;
 IF updated>0 THEN UPDATE public.laundry_meta SET revision=revision+1 WHERE id;END IF;
 SELECT revision INTO rev FROM public.laundry_meta WHERE id;
 RETURN jsonb_build_object('results',result,'updated',updated,'revision',rev);
END;$fn$;
REVOKE ALL ON FUNCTION laundry_private.transfer_scanned_products(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION laundry_private.transfer_scanned_products(jsonb) TO authenticated;
CREATE OR REPLACE FUNCTION public.laundry_transfer_scanned_products(p jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO '' AS $fn$SELECT laundry_private.transfer_scanned_products(p)$fn$;
REVOKE ALL ON FUNCTION public.laundry_transfer_scanned_products(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.laundry_transfer_scanned_products(jsonb) TO authenticated;