-- Read-only cart evidence, shared by the authenticated assistant context RPC.
-- No cycle tick, workflow update, notification or machine start is performed here.
CREATE OR REPLACE FUNCTION laundry_private.assistant_cart_context(p_query text,p_lot bigint,p_archived boolean)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
WITH config AS (SELECT data d FROM public.laundry_production WHERE id),
candidates AS (
 SELECT b.*,l.data lot_data FROM public.laundry_wash_batches b JOIN public.laundry_lots l ON l.id=b.lot_id
 WHERE (p_archived OR (b.archived_at IS NULL AND coalesce(l.data->>'archived','false')<>'true'))
 AND (p_lot IS NULL OR b.lot_id=p_lot)
 AND (coalesce(p_query,'')='' OR b.cart_number::text=p_query OR b.lot_id::text=p_query
  OR b.machine_name ILIKE '%'||p_query||'%' OR b.program_name ILIKE '%'||p_query||'%'
  OR l.data->>'client' ILIKE '%'||p_query||'%' OR l.data->>'departmentName' ILIKE '%'||p_query||'%'
  OR EXISTS(SELECT 1 FROM public.laundry_wash_items i WHERE i.batch_id=b.id AND i.code ILIKE '%'||p_query||'%'))
), selected AS (
 SELECT * FROM candidates ORDER BY (archived_at IS NOT NULL),CASE state WHEN 'ready' THEN 0 WHEN 'gathering' THEN 1 WHEN 'blocked' THEN 2 WHEN 'running' THEN 3 ELSE 4 END,created_at DESC,id LIMIT 20
), cart_data AS (
 SELECT b.id,b.created_at,jsonb_build_object(
  'cart',b.cart_number,'lot',b.lot_id,'client',b.lot_data->>'client','department',b.lot_data->>'departmentName',
  'machineId',b.machine_id,'machine',b.machine_name,'machineKind',b.machine_kind,'program',b.program_name,
  'programActive',(SELECT t->>'active' IS DISTINCT FROM 'false' FROM config,jsonb_array_elements(d->'types') t WHERE t->>'id'=b.program_id),
  'programMachineId',(SELECT t->>'machineId' FROM config,jsonb_array_elements(d->'types') t WHERE t->>'id'=b.program_id),
  'state',b.state,'stateLabel',CASE b.state WHEN 'gathering' THEN 'In preparazione' WHEN 'ready' THEN 'Pronto, da avviare' WHEN 'running' THEN 'LAVAGGIO' WHEN 'blocked' THEN 'Ciclo interrotto' WHEN 'estimated' THEN 'Tempo di lavaggio trascorso' ELSE b.state END,
  'awaitingStart',b.state IN ('gathering','ready','blocked'),'capacity',b.capacity,
  'quantity',(SELECT count(*) FROM public.laundry_wash_items i WHERE i.batch_id=b.id),
  'garmentTypes',(SELECT coalesce(jsonb_agg(jsonb_build_object('type',kind,'quantity',n) ORDER BY kind),'[]') FROM (
   SELECT coalesce(nullif(p.data->>'type',''),'Da definire') kind,count(*) n FROM public.laundry_wash_items i LEFT JOIN public.laundry_products p ON p.id=i.code WHERE i.batch_id=b.id GROUP BY 1) q),
  'items',CASE WHEN p_lot IS NOT NULL OR coalesce(p_query,'')<>'' THEN
   (SELECT coalesce(jsonb_agg(jsonb_build_object('code',code,'type',kind) ORDER BY match DESC,code),'[]') FROM (
    SELECT i.code,p.data->>'type' kind,coalesce(p_query,'')<>'' AND i.code ILIKE '%'||p_query||'%' match
    FROM public.laundry_wash_items i LEFT JOIN public.laundry_products p ON p.id=i.code WHERE i.batch_id=b.id ORDER BY match DESC,i.code LIMIT 10) q) ELSE NULL END,
  'itemLimit',10,'itemsLimited',(SELECT count(*)>10 FROM public.laundry_wash_items i WHERE i.batch_id=b.id),
  'startedAt',b.started_at,'expectedEnd',b.expected_end,'expectedEndRome',to_char(b.expected_end AT TIME ZONE 'Europe/Rome','DD/MM/YYYY HH24:MI'),
  'archived',b.archived_at IS NOT NULL,'lotArchived',coalesce(b.lot_data->>'archived','false')='true',
  'visibleInWashQueue',b.archived_at IS NULL AND b.state IN ('gathering','ready','running','blocked') AND EXISTS(SELECT 1 FROM public.laundry_wash_items i WHERE i.batch_id=b.id),
  'washPath',CASE b.machine_kind WHEN 'water' THEN jsonb_build_array('Lavoro','Lavaggio','Rep Acqua','Carrello '||b.cart_number) WHEN 'decon' THEN jsonb_build_array('Lavoro','Lavaggio','Rep Dec','Carrello '||b.cart_number) WHEN 'dry' THEN jsonb_build_array('Lavoro','Lavaggio','Rep Secco','Carrello '||b.cart_number) ELSE NULL END,
  'drying',CASE WHEN b.requires_drying THEN jsonb_build_object('state',coalesce(dc.state,'pending'),'machineId',dc.machine_id,'machine',dc.machine_name,'program',dc.program_name,'expectedEnd',dc.expected_end,'path',jsonb_build_array('Lavoro','Lavaggio','Rep Acqua','Asciugatura','Carrello '||b.cart_number)) ELSE NULL END
 ) item FROM selected b LEFT JOIN public.laundry_dry_cycles dc ON dc.wash_batch_id=b.id
), occupancy AS (
 SELECT b.machine_id,jsonb_build_object('phase','wash','cart',b.cart_number,'lot',b.lot_id,'state',b.state,'expectedEnd',b.expected_end,'expectedEndRome',to_char(b.expected_end AT TIME ZONE 'Europe/Rome','DD/MM/YYYY HH24:MI'),'estimateElapsed',b.expected_end<=statement_timestamp()) item
 FROM public.laundry_wash_batches b WHERE b.archived_at IS NULL AND b.state IN ('running','blocked')
 UNION ALL
 SELECT dc.machine_id,jsonb_build_object('phase','dry','cart',b.cart_number,'lot',b.lot_id,'state',dc.state,'expectedEnd',dc.expected_end,'expectedEndRome',to_char(dc.expected_end AT TIME ZONE 'Europe/Rome','DD/MM/YYYY HH24:MI'),'estimateElapsed',dc.expected_end<=statement_timestamp())
 FROM public.laundry_dry_cycles dc JOIN public.laundry_wash_batches b ON b.id=dc.wash_batch_id WHERE b.archived_at IS NULL AND dc.state IN ('running','blocked')
), machine_data AS (
 SELECT m->>'id' id,jsonb_build_object('id',m->>'id','name',m->>'name','kind',m->>'kind','active',m->>'active' IS DISTINCT FROM 'false','capacity',m->'capacity',
  'occupiedBy',(SELECT coalesce(jsonb_agg(o.item),'[]') FROM occupancy o WHERE o.machine_id=m->>'id'),
  'blockingFaults',(SELECT count(*) FROM jsonb_array_elements(coalesce(d->'tickets','[]')) t WHERE t->>'machineId'=m->>'id' AND t->>'blocking'='true' AND t->>'status'<>'closed'),
  'activeProductionTasks',(SELECT count(*) FROM jsonb_array_elements(coalesce(d->'tasks','[]')) t JOIN jsonb_array_elements(coalesce(d#>'{plan,allocations}','[]')) a ON a->>'taskId'=t->>'id' WHERE a->>'machineId'=m->>'id' AND t->>'status' IN ('running','paused'))
 ) item FROM config,jsonb_array_elements(coalesce(d->'machines','[]')) m
)
SELECT jsonb_build_object(
 'meaning','Situazione registrata, non controllo fisico. Un carrello pronto non è già in lavaggio. expectedEnd/expectedEndRome sono stime: un ciclo running con stima trascorsa richiede aggiornamento/verifica, non è confermato libero. occupiedBy comprende anche altri lotti. Avvio solo dalla schermata operativa, con macchina disponibile e utente abilitato. In Piegatura i capi ancora da lavare non sono pronti da piegare.',
 'matches',(SELECT count(*) FROM candidates),'limit',20,'limited',(SELECT count(*)>20 FROM candidates),
 'carts',coalesce((SELECT jsonb_agg(item ORDER BY created_at DESC,id) FROM cart_data),'[]'),
 'machines',coalesce((SELECT jsonb_agg(item ORDER BY id) FROM machine_data),'[]'));
$$;
REVOKE ALL ON FUNCTION laundry_private.assistant_cart_context(text,bigint,boolean) FROM PUBLIC,anon,authenticated;

-- Preserve the existing authenticated scope/permission checks and all other contexts.
DO $patch$
DECLARE definition text; start_at integer; end_at integer; old_branch text;
BEGIN
 definition:=pg_get_functiondef('laundry_private.assistant_context(text,text,bigint,boolean)'::regprocedure);
 start_at:=strpos(definition,E' else\n  select jsonb_build_object(''meaning'',''Stato registrato al momento della lettura.');
 end_at:=strpos(definition,E' end if;\n return jsonb_build_object(''asOf''');
 IF start_at=0 OR end_at<=start_at THEN RAISE EXCEPTION 'ASSISTANT_MACHINE_CONTEXT_SOURCE_CHANGED';END IF;
 old_branch:=substring(definition FROM start_at FOR end_at-start_at);
 definition:=replace(definition,old_branch,E' else\n  result:=laundry_private.assistant_cart_context(p_query,p_lot,p_archived);\n');
 EXECUTE definition;
END $patch$;
