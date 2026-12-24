/* Read products on demand. Hydration is not a user edit and never enters a save delta. */
const productRemote={meta:null,metaRevision:-1,metaOwner:null,metaRequest:null,rows:[],total:0,request:0,timer:null,scopes:new Map(),pinned:[]};
const productSnapshotScopes=new WeakMap();
const productRpcOriginal=appSupabase.rpc.bind(appSupabase);
const productCompactRpcs=new Set(['laundry_app','laundry_product_save','laundry_wash_batches','laundry_dry_cycles','laundry_assets','laundry_airtable_lot_create','laundry_planning_delete','laundry_production_bulk_delete','laundry_client_calendar']);
function productsScreenRpc(name,args,options,scope){
 const ids=[...new Set([...productRemote.pinned,...(db?.garments||[]).slice(-500).map(g=>g.id)])].slice(0,1000);
 return productRpcOriginal('laundry_screen',{p_rpc:name,p_args:args,p_ids:ids,p_scope:scope},options);
}
appSupabase.rpc=function(name,args={},options){
 if(!productCompactRpcs.has(name))return productRpcOriginal(name,args,options);
 const action=args.p_action;
 if((name==='laundry_app'&&action==='version')||
    (['laundry_wash_batches','laundry_dry_cycles'].includes(name)&&action==='read'))
  return productRpcOriginal(name,args,options);
 return productsScreenRpc(name,args,options,productsScreenScope());
};
async function productsSnapshotRequest(payload){
 const scope=productsScreenScope();
 const response=await productsScreenRpc('laundry_app',{p_action:'snapshot',p_payload:payload||{}},undefined,scope);
 const snapshot=response.data;
 if(!response.error&&scope!==null&&snapshot?.db?.productsPaged&&Array.isArray(snapshot.db.garments)&&Number.isSafeInteger(snapshot.revision)){
  productSnapshotScopes.set(snapshot,JSON.stringify(scope));
 }
 return response;
}
async function productsRead(p={},signal){
 const {data,error}=await authRpcResult(()=>{
  const request=productRpcOriginal('laundry_products_query',{p});
  return signal&&typeof request.abortSignal==='function'?request.abortSignal(signal):request;
 },signal);
 if(error){
  if(String(error.message).includes('REVISION_CONFLICT'))
   throw Object.assign(Error('I dati sono cambiati. Aggiorna e riprova.'),{status:409});
  throw Error(error.message);
 }
 if(data.revision!==cloudRevision&&cloudBase&&!p.ids&&p.mode!=='lookup')
  throw Error('I dati sono cambiati. Premi Aggiorna dati prima di continuare.');
 return data;
}
// A colleague's scan changes the global revision even when these filters are unchanged.
// Refresh read-only screens without weakening revision checks on bulk actions or writes.
async function productsReadScreen(params){
 const screen=page,lot=current?.id;
 for(let attempt=0;;attempt++){
  try{return await productsRead(params)}catch(error){
   if(attempt>=2||!/^I dati sono cambiati\./.test(error.message))throw error;
   await cloudFlush();
   const fresh=await cloudRequest();
   if(page!==screen||current?.id!==lot)throw Error('Schermata cambiata.');
   if(cloudBusy||cloudStopped||cloudQueue.length)throw Error('Salvataggio in corso. Riprova tra un momento.');
   if(fresh.revision>=cloudRevision)cloudAccept(fresh,false);
  }
 }
}
function productsHydrate(rows){
 const baseline=new Map((cloudBase?.garments||[]).map(g=>[g.id,JSON.stringify(g)]));const dirty=new Set(db.garments.filter(g=>baseline.has(g.id)&&JSON.stringify(g)!==baseline.get(g.id)).map(g=>g.id));
 const merge=items=>{let m=new Map((items||[]).map(g=>[g.id,g]));for(const g of rows){if(dirty.has(g.id))continue;m.set(g.id,clone(g));}return [...m.values()]};
 db.garments=merge(db.garments);if(cloudBase)cloudBase.garments=merge(cloudBase.garments);
 // Previously queued edits must not mistake these fetched rows for insertions.
 for(const snapshot of cloudQueue){const ids=new Set(snapshot.garments.map(g=>g.id));snapshot.garments.push(...rows.filter(g=>!ids.has(g.id)).map(clone))}
}
async function productsMetadata(){
 const owner=cloudUser?.email;
 if(productRemote.metaOwner===owner&&productRemote.metaRevision===cloudRevision)return productRemote.meta;
 const key=JSON.stringify([owner,cloudRevision,page,current?.id]);
 if(productRemote.metaRequest?.key===key)return productRemote.metaRequest.promise;
 const pending={key,promise:productsReadScreen({mode:'meta'}).then(result=>{
  if(cloudUser?.email!==owner||result.revision!==cloudRevision)throw Error('I dati sono cambiati. Aggiorna e riprova.');
  productRemote.meta=result;
  productRemote.metaRevision=result.revision;
  productRemote.metaOwner=owner;
  return result;
 })};
 productRemote.metaRequest=pending;
 try{
  return await pending.promise;
 }finally{
  if(productRemote.metaRequest===pending)productRemote.metaRequest=null;
 }
}
async function productsCollect(params={}){const result=[];let revision;for(let offset=0;;offset+=1000){const r=await productsRead({...params,limit:1000,offset,...(revision===undefined?{}:{revision})});revision=r.revision;result.push(...r.rows);if(offset+r.rows.length>=r.total)break;if(!r.rows.length)throw Error('Risposta incompleta: riprova.')}return result}
async function productsLoadScope(params={}){
 await cloudFlush();const key=JSON.stringify(params);
 if(productRemote.scopes.get(key)===cloudRevision)return;
 for(let attempt=0;;attempt++){
  // Reconcile an old screen revision before collecting a consistent multi-page scope.
  await productsReadScreen({mode:'meta'});
  const revision=cloudRevision;
  try{
   const rows=await productsCollect(params);
   if(cloudRevision!==revision)throw Error('I dati sono cambiati. Riprova.');
   productsHydrate(rows);productRemote.scopes.set(key,revision);return;
  }catch(error){if(attempt>=2||!/^I dati sono cambiati\./.test(error.message))throw error;}
 }
}
async function productsLoadIds(ids){await cloudFlush();productRemote.pinned=ids.slice(0,500);const rows=[];let revision;for(let offset=0;offset<ids.length;offset+=1000){const r=await productsRead({ids:ids.slice(offset,offset+1000),limit:1000,...(revision===undefined?{}:{revision})});revision=r.revision;rows.push(...r.rows)}productsHydrate(rows);return rows}
const productAcceptBeforePaging=cloudAccept;
cloudAccept=function(result,redraw=true){
 if(Array.isArray(result.db?.garments))result.db.garments=[...new Map(result.db.garments.map(g=>[g.id,g])).values()];
 productRemote.scopes.clear();
 productRemote.metaRevision=-1;
 const key=productSnapshotScopes.get(result);
 if(key!==undefined)productRemote.scopes.set(key,result.revision);
 return productAcceptBeforePaging(result,redraw);
};
function productRemoteParams(){return {query:query.trim(),prop,filters:clone(productFilters),rules:clone(productRules)}}
const productFieldsBeforePaging=productFields;
productFields=function(){return [...new Map([...productFieldsBeforePaging(),...(productRemote.meta?.rawKeys||[]).map(k=>['raw:'+k,k+' (scheda)'])])];};
filterOptions=function(key){if(key==='dept'&&productFilters.client){const id=clientByName(productFilters.client)?.id;return catalogRows('dept').filter(d=>d.client_id===id).map(d=>d.name).sort((a,b)=>a.localeCompare(b,'it'))}if(productRemote.meta?.facets?.[key])return productRemote.meta.facets[key];if(key==='rental')return ['Mycroclean · Noleggio','Proprietà cliente','Da definire'];if(key==='discard')return ['SI','NO'];if(key==='workState')return [...new Set(['Disponibile',...db.lots.flatMap(l=>l.rows.map(r=>r.state))])];if(key==='rentalContract')return [...new Set(['Associazione automatica preesistente','Scorta · senza contratto',...db.clientRecords.flatMap(c=>rentalContracts(c).map(k=>k.number))])];return []};
const garmentsBeforePaging=garments;
garments=async function(){const requestedPage=page;$('#app').innerHTML='<div class="empty" role="status">Caricamento elenco prodotti…</div>';try{await productsMetadata();if(page!==requestedPage||current)return;garmentsBeforePaging();const count=$('#app .panelhead span');if(count)count.textContent=productRemote.meta.total.toLocaleString('it-IT')+' prodotti';}catch(e){if(page===requestedPage)$('#app').innerHTML='<div class="notice">'+esc(e.message)+' <button class="btn secondary" onclick="garments()">Riprova</button></div>'}};
// Keep the existing table markup (including mobile labels), but supply only server rows.

function drawRemoteProducts(){let rows=productRemote.rows,pages=Math.max(1,Math.ceil(productRemote.total/officePageSize('products')));$('#garmentTable').innerHTML=officeProductPager()+`<table><thead><tr><th><input type="checkbox" data-label-select="true" id="pageProductSelection" aria-label="Seleziona prodotti della pagina" onchange="toggleProductPage(this.checked)"></th><th>Codice / tag</th><th>Tipo</th><th>Taglia</th><th>Colore</th><th>Proprietà</th><th>Cliente</th><th>Utilizzatore</th><th>Reparto</th><th>Data personalizzazione</th><th>Lavaggi</th><th>Stato</th><th></th></tr></thead><tbody>${rows.map(g=>`<tr><td><input type="checkbox" data-label-select="true" aria-label="Seleziona prodotto ${esc(g.id)}" ${labelSelection.has(g.id)?'checked':''} onchange="toggleProductSelection(decodeURIComponent('${encodeURIComponent(g.id)}'),this.checked)"></td><td class="code">${productCodeLink(g)}</td><td><b>${esc(g.type)}</b></td><td>${esc(g.size)}</td><td>${esc(g.color)}</td><td>${esc(ownership(g))}</td><td>${esc(g.client)}</td><td>${esc(g.name)}</td><td>${esc(g.dept||'—')}</td><td>${esc(dateLabel(g.raw?.['DATA DI PERSONALIZZAZIONE'])||'—')}</td><td>${g.wash} / ${g.max}</td><td>${badge(state(g.id))}${productIsDiscard(g)?' · <span style="color:#d62245">● Scarto</span>':''}<br><button type="button" class="link" onclick="assetOpenOfficeStock(${assetArg(g.id)},this)">Stato scorta</button></td><td><button class="link" onclick="showGarment(decodeURIComponent('${encodeURIComponent(g.id)}'))">Scheda →</button></td></tr>`).join('')||emptyProductResults()}</tbody></table><div class="tools"><button class="btn secondary" ${garmentPage===0?'disabled':''} onclick="garmentPage--;garmentTable()">← Precedenti</button><span style="padding:12px">Pagina ${garmentPage+1} / ${pages} · ${productRemote.total} prodotti</span><button class="btn secondary" ${garmentPage+1>=pages?'disabled':''} onclick="garmentPage++;garmentTable()">Successivi →</button></div>`;let all=$('#pageProductSelection'),n=rows.filter(g=>labelSelection.has(g.id)).length;all.checked=rows.length>0&&n===rows.length;all.indeterminate=n>0&&n<rows.length;updateProductSelection()}
garmentTable=function(){const request=++productRemote.request;clearTimeout(productRemote.timer);const host=$('#garmentTable');if(!host)return;host.setAttribute('aria-busy','true');productRemote.timer=setTimeout(async()=>{try{const params=productRemoteParams(),r=await productsReadScreen({...params,limit:officePageSize('products'),offset:garmentPage*officePageSize('products')});if(request!==productRemote.request||!host.isConnected)return;productsHydrate(r.rows);productRemote.rows=r.rows;productRemote.total=r.total;const last=Math.max(0,Math.ceil(r.total/officePageSize('products'))-1);if(garmentPage>last){garmentPage=last;return garmentTable()}drawRemoteProducts();}catch(e){if(request===productRemote.request&&host.isConnected){const info=$('#selectionInfo');if(info)info.textContent=labelSelection.size+' selezionati · risultati da aggiornare';host.innerHTML='<div class="notice">'+esc(e.message)+' <button class="btn secondary" onclick="garmentTable()">Riprova</button></div>'}}finally{if(request===productRemote.request)host.removeAttribute('aria-busy')}},200)};
updateProductSelection=function(){const el=$('#selectionInfo');if(el)el.textContent=labelSelection.size+' selezionati totali · '+productRemote.total+' risultati';updateLabelCount();for(const id of ['selectPageFrom','selectPageTo'])if($('#'+id))$('#'+id).max=Math.max(1,Math.ceil(productRemote.total/officePageSize('products')))};
toggleProductPage=function(checked){for(const g of productRemote.rows){if(checked)labelSelection.add(g.id);else labelSelection.delete(g.id)}drawRemoteProducts()};
toggleProductSelection=function(id,checked){if(checked)labelSelection.add(id);else labelSelection.delete(id);drawRemoteProducts()};
clearProductSelection=function(){labelSelection.clear();drawRemoteProducts()};
selectProductResults=async function(){try{notify('Selezione dei risultati dal database…');const ids=await productsCollect({...productRemoteParams(),mode:'ids'});for(const id of ids)labelSelection.add(id);if($('#garmentTable'))drawRemoteProducts()}catch(e){notify(e.message)}};
selectProductPages=async function(){const from=Number($('#selectPageFrom').value),to=Number($('#selectPageTo').value),size=officePageSize('products'),last=Math.ceil(productRemote.total/size);if(!Number.isInteger(from)||!Number.isInteger(to)||from<1||to<from||to>last)return notify('Intervallo non valido. Pagine disponibili: '+last);try{const params=productRemoteParams(),ids=[];let revision;for(let offset=(from-1)*size;offset<to*size;offset+=1000){const r=await productsRead({...params,mode:'ids',offset,limit:Math.min(1000,to*size-offset),...(revision===undefined?{}:{revision})});revision=r.revision;ids.push(...r.rows)}for(const id of ids)labelSelection.add(id);if($('#garmentTable'))drawRemoteProducts()}catch(e){notify(e.message)}};
const productCardBeforePaging=productCard;
productCard=async function(id){try{if(id)await productsLoadIds([id]);return await productCardBeforePaging(id)}catch(e){notify(e.message)}};
const productLabelsBeforePaging=openLabelEditor;
openLabelEditor=async function(ids){try{if(ids?.length)await productsLoadIds(ids);return productLabelsBeforePaging(ids)}catch(e){notify(e.message)}};
const productExportBeforePaging=exportData;
exportData=async function(format,template=false){if(template)return productExportBeforePaging(format,true);try{await cloudFlush();const scope=$('#exportScope')?.value;notify('Preparazione esportazione dal database…');const rows=scope==='selected'?await productsLoadIds([...labelSelection]):await productsCollect(scope==='filtered'?productRemoteParams():{});const before=db.garments,beforeFiltered=filteredGarments;try{db.garments=rows;filteredGarments=()=>rows;return productExportBeforePaging(format,false)}finally{db.garments=before;filteredGarments=beforeFiltered}}catch(e){notify(e.message)}};
// Imports explicitly require existing rows to preserve history/fields omitted from the file.
const productImportBeforePaging=previewImport;
previewImport=async function(file){try{await productsLoadScope({});return await productImportBeforePaging(file)}catch(e){notify(e.message)}};
// A printed barcode may not be in the local cache when it enters the queue.
// Resolve it after hydration, before quality checks and the actual write.
async function productsLookupForScan(code){
 const controller=new AbortController();let timer;
 try{return await Promise.race([productsRead({mode:'lookup',code},controller.signal),new Promise((_,reject)=>{timer=setTimeout(()=>{reject(Error('Ricerca del codice non completata. Nessuna registrazione avviata: riprova.'));controller.abort()},20000)})])}
 finally{clearTimeout(timer)}
}
// Transfer is opt-in and uses the existing server-validated product edit.
async function entryBatchTransfer(job,lookupCode,r,sameScreen){
 const transfer=job.batchEntryChoice?.transfer;
 if(!transfer||r.rows.length!==1)return {lookup:r,transferred:false};
 const valid=()=>sameScreen()&&activeScanJob===job&&userCan('products_manage')&&userCan('lots_work')&&lotWritable()&&current.client===transfer.to&&!current.archived&&!['closed','Chiuso'].includes(current.status)&&String(current.departmentName||'')===transfer.dept;
 if(!valid())throw Error('Trasferimento non autorizzato o lotto di destinazione cambiato.');
 const g=r.rows[0];
 if(g.client===transfer.to)return {lookup:r,transferred:false};
 if(g.client!==transfer.from)throw Error('Cliente di origine diverso da quello autorizzato: trasferimento non eseguito.');
 if(g.rental===true)throw Error('Capo a noleggio: usare il flusso dedicato.');
 if(g.rental==null&&typeof transfer.rental!=='boolean')throw Error('Proprietà non definita: selezionala prima del trasferimento.');
 const payload={codes:[lookupCode],source:transfer.from,target:transfer.to,dept:transfer.dept,lot_id:current.id,...(transfer.typeId?{type_id:transfer.typeId}:{}),...(typeof transfer.rental==='boolean'?{rental:transfer.rental}:{})};
 const response=await appSupabase.rpc('laundry_transfer_scanned_products',{p:payload});
 if(response.error)throw Error('Trasferimento non confermato: '+response.error.message+'. Verifica la scheda prima di ripetere.');
 const result=response.data?.results?.[0];
 if(result?.code!==lookupCode||!['updated','already_target'].includes(result.status))throw Error(result?.message||'Trasferimento non confermato: verifica la scheda.');
 try{
  if(!valid())throw Error('Sessione o lotto cambiati.');
  const fresh=await cloudRequest();
  if(!valid()||fresh.user?.email!==job.batchEntryChoice.owner)throw Error('Sessione o lotto cambiati.');
  cloudAccept(fresh,false);
  if(!valid())throw Error('Lotto cambiato.');
  const latest=await productsLookupForScan(lookupCode);
  if(!valid()||latest.rows.length!==1||latest.rows[0].id!==g.id||latest.rows[0].client!==transfer.to||(typeof transfer.rental==='boolean'&&latest.rows[0].rental!==transfer.rental))throw Error('Scheda aggiornata non verificabile.');
  return {lookup:latest,transferred:result.status==='updated'};
 }catch(e){throw Error('Trasferimento cliente confermato; entrata non avviata. '+e.message)}
}
const checkedBeforePaging=checkedProcess;
checkedProcess=async function(code){
 const lotId=current?.id,phase=stage,owner=cloudUser?.email;
 const sameScreen=()=>!!owner&&cloudUser?.email===owner&&current?.id===lotId&&stage===phase;
 const job=typeof activeScanJob!=='undefined'?activeScanJob:null;
 const matchesJob=job?.code===code&&job.lotId===lotId&&job.phase===phase;
 const lookupCode=matchesJob?job.rawCode||code:code;
 const status=(kind,message)=>{if(sameScreen())window.floor?.scanStatus?.(kind,lookupCode,message)};
 const failure=message=>{status('error',message);return message;};
 let r=null,earlyChoice=null,transferCompleted=false;
 const batchChoice=phase==='Entrata'&&matchesJob?job.batchEntryChoice:null;
 status('pending');
 try{
  // A read-only lookup can run before pending snapshot saves. Only a genuinely
  // new barcode opens the form here; all existing validation runs before writing.
  if(!batchChoice&&phase==='Entrata'&&matchesJob&&sameScreen()&&!cloudStopped&&lotWritable()&&selectedProcessing()&&
     !db.garments.some(g=>g.id===resolveBarcode(lookupCode))&&!pendingTypeFor(lotId,lookupCode)&&!$('#modal')?.open){
   r=await productsLookupForScan(lookupCode);
   if(!sameScreen()||activeScanJob!==job)return 'Schermata cambiata: scansione non registrata.';
   if(r.rows.length===0){
    earlyChoice=await chooseNewLotProductType(lookupCode,false);
    if(!sameScreen()||activeScanJob!==job)return 'Schermata cambiata: scansione non registrata.';
    if(!earlyChoice)return failure('Acquisizione annullata.');
    job.newEntryChoice={...earlyChoice,code:lookupCode,owner};
   }
  }
  await cloudFlush();
  if(!sameScreen())return 'Schermata cambiata: scansione non registrata.';
  // Recheck after pending writes or a concurrent revision change; keep the server
  // lookup authoritative and do not apply a new-product choice to an existing code.
  if(!r||r.revision!==cloudRevision)r=await productsLookupForScan(lookupCode);
  if(!sameScreen())return 'Schermata cambiata: scansione non registrata.';
  if(earlyChoice&&r.rows.length!==0)return failure('Il codice è stato registrato nel frattempo. Ripeti la scansione del capo esistente.');
  if(batchChoice){
   if(batchChoice.owner!==owner||!sameScreen()||activeScanJob!==job)return failure('Sessione o lotto cambiati.');
   if(pendingTypeFor(lotId,lookupCode))return failure('Scheda già in attesa di completamento: usa Completa scheda per questo codice.');
   if(r.rows.length===1&&r.rows[0].client!==current.client&&!batchChoice.transfer&&job.entryBatchId){
    window.EntryBarcodeBatch.confirmMismatchTransfer(job,r.rows[0]);
   }
   if(batchChoice.transfer&&r.rows.length){
    const transferred=await entryBatchTransfer(job,lookupCode,r,sameScreen);
    r=transferred.lookup;transferCompleted=transferred.transferred;if(transferCompleted)job.transferredFrom=batchChoice.transfer.from;
   }
   if(r.rows.length===0){
    if(batchChoice.existingOnly)return failure('Codice nuovo: lista riservata ai capi già in anagrafica.');
    if(!catalogRows('type').some(t=>t.active&&t.id===batchChoice.typeId)||typeof batchChoice.rental!=='boolean')return failure('Tipologia o proprietà dei nuovi capi non valida.');
    job.newEntryChoice={typeId:batchChoice.typeId,rental:batchChoice.rental,relabel:batchChoice.relabel===true,code:lookupCode,owner};
   }
  }
  if(phase==='Entrata'&&matchesJob){
   job.missingAtRevision=r.rows.length===0?r.revision:null;
   job.entryLookupRevision=r.rows.length===1?r.revision:null;
  }
  if(r.rows.length)productsHydrate(r.rows);
  productRemote.pinned=r.rows.map(g=>g.id);
  const canonical=r.rows.length===1?r.rows[0].id:resolveBarcode(lookupCode);
  if(matchesJob){
   job.lookupOwner=owner;
   job.lookupCode=canonical;
   job.lookupRevision=r.rows.length===1?r.revision:null;
  }
  const error=await checkedBeforePaging(phase==='Entrata'?lookupCode:canonical);
  const outcome=error&&transferCompleted?'Cliente trasferito; entrata non confermata: '+error:error;
  status(outcome?'error':'refresh',outcome);
  return outcome;
 }catch(e){return failure((transferCompleted?'Cliente trasferito; entrata non confermata: ':'')+(e.message||'Registrazione non completata.'))}
 finally{if(matchesJob)delete job.newEntryChoice}
};
// Legacy aggregate screens are loaded only when requested, with their own scope.
// They must never calculate totals from an accidentally partial page cache.
function productsScreenScope(){
 if(current||!cloudUser)return null;
 if(page==='Clienti'&&clientProfileId){const c=db.clientRecords.find(c=>c.id===clientProfileId);return c?{client:c.name}:null}
 if(page===rentalPage||page==='Dashboard')return {prop:'rent'};
 // The label editor receives only selected rows through sessionStorage.
 // Loading every product here delays printing and conflicts with ongoing scans.
 if(page===custodyPage||page===assetPage)return {};
 return null;
}
let productScreenRequest=0;
const renderBeforeProductPaging=render;
render=function(...args){const scope=productsScreenScope(),key=scope===null?null:JSON.stringify(scope);if(key!==null&&productRemote.scopes.get(key)!==cloudRevision){const request=++productScreenRequest;$('#app').innerHTML='<div class="empty" role="status">Caricamento dati della sezione…</div>';void productsLoadScope(scope).then(()=>{if(request===productScreenRequest&&JSON.stringify(productsScreenScope())===key)render(...args)}).catch(e=>{if(request===productScreenRequest)$('#app').innerHTML='<div class="notice">'+esc(e.message)+' <button class="btn secondary" onclick="render()">Riprova</button></div>'});return}productScreenRequest++;return renderBeforeProductPaging(...args)};
// Counts for the client list are database aggregates, not cache lengths.
const clientTableBeforeProductPaging=clientTable;
clientTable=function(){if(productRemote.metaRevision!==cloudRevision){const el=$('#clientTable');if(!el)return;el.innerHTML='<div class="empty">Caricamento conteggi clienti…</div>';void productsMetadata().then(()=>{if(el.isConnected)clientTable()}).catch(e=>{if(el.isConnected)el.innerHTML='<div class="notice">'+esc(e.message)+'</div>'});return}clientTableBeforeProductPaging();for(const row of document.querySelectorAll('#clientTable tbody tr')){const id=row.querySelector('[data-client-open]')?.dataset.clientOpen,c=db.clientRecords.find(c=>c.id===id),v=productRemote.meta.clients[c?.name]||{};if(c&&row.cells.length===9)[v.total||0,v.rent||0,v.owned||0,v.unknown||0].forEach((n,i)=>row.cells[i+5].textContent=n)}};
