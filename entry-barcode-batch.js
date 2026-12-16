/* One entry confirmation for mixed existing/new physical barcodes.
 * Existing scan queue and server validations remain authoritative. */
(function(){
 const B=window.EntryBarcodeBatch={};
 const MAX=100, prefix='mycro-entry-barcode-batch-v1:';
 const owner=()=>String(cloudUser?.email||'');
 const key=(email,lot)=>prefix+encodeURIComponent(email.toLowerCase())+':'+lot;
 const valid=()=>!!current&&stage==='Entrata'&&!current.archived&&!!owner()&&userCan('lots_work')&&lotWritable();
 const get=()=>JSON.parse(localStorage.getItem(key(owner(),current.id))||'null');
 const put=batch=>localStorage.setItem(key(batch.owner,batch.lotId),JSON.stringify(batch));
 const codesFrom=text=>String(text).split(/[\r\n\t]+/).map(x=>x.trim()).filter(Boolean);
 function appendCodes(codes,raw){
  let repeated=0,invalid=0,overflow=0;
  const seen=new Set(codes.map(x=>x.toLowerCase()));
  for(const code of codesFrom(raw)){
   if(code.length>200||/[\x00-\x1f\x7f]/.test(code)){invalid++;continue;}
   if(seen.has(code.toLowerCase())){repeated++;continue;}
   if(codes.length>=MAX){overflow++;continue;}
   codes.push(code);seen.add(code.toLowerCase());
  }
  return {repeated,invalid,overflow};
 }
 B.appendCodes=appendCodes;
 B.confirmMismatchTransfer=function(job,product){
  if(!valid()||!userCan('products_manage')||!job.entryBatchId||job.lotId!==current.id||job.batchEntryChoice?.owner!==owner()||activeScanJob!==job)throw Error('Cambio cliente: serve un utente autorizzato alla modifica delle schede prodotto.');
  if(product.rental!==false)throw Error('Capo di altro cliente: proprietà non definita o noleggio. Trasferimento non consentito.');
  const from=product.client,to=current.client,dept=String(current.departmentName||'');
  if(!from||!to||from===to)throw Error('Cliente di origine non valido.');
  if(!window.confirm('Il capo '+product.id+' appartiene a '+from+'. Trasferire al cliente '+to+' tutti i capi di proprietà di '+from+' presenti in questa lista? Il cambio cliente può restare salvato se la successiva entrata non riesce.'))throw Error('Trasferimento annullato: capo non registrato.');
  const batch=get();if(batch?.id!==job.entryBatchId||batch.owner!==owner()||batch.lotId!==current.id)throw Error('Lista cambiata: trasferimento non avviato.');
  const transfer={from,to,dept};batch.choice={...batch.choice,transfer};put(batch);
  job.batchEntryChoice.transfer=transfer;
  for(const next of scanQueue)if(next.entryBatchId===batch.id)next.batchEntryChoice.transfer=transfer;
  cloudPersistPending();return transfer;
 };
 // Collect cart refreshes for a batch instead of locking/reloading them on every scan.
 const dirtyCarts=new Map();
 B.deferCart=function(lotId,batchId,pair){if(pair)dirtyCarts.set(batchId||'lot:'+lotId,{lotId,pair,batchId});};
 B.flushCarts=async function(lotId){
  const entries=[...dirtyCarts].filter(([,v])=>v.lotId===lotId);if(!entries.length)return;
  try{await washRpc('read',{lotId});for(const [id,v] of entries){dirtyCarts.delete(id);if(v.batchId&&current?.id===lotId&&stage==='Entrata')washPopupReady(v.batchId,v.pair);}}
  catch(e){notify('Entrate salvate: aggiornare i carrelli. '+(e.message||''));}
 };
 B.mark=function(job,state,error){
  if(!job.entryBatchId||!owner()||job.batchEntryChoice?.owner!==owner())return false;
  try{
   const batch=JSON.parse(localStorage.getItem(key(owner(),job.lotId))||'null');
   if(batch?.id!==job.entryBatchId)return false;
   const item=batch.items.find(x=>x.id===job.reviewId);if(!item)return false;
   if(state==='sent'&&item.state!=='queued')return false;
   item.state=state;item.message=String(error||((state==='confirmed'&&job.transferredFrom)?'Cliente trasferito da '+job.transferredFrom:''));put(batch);progress(batch);return true;
  }catch{return false;}
 };
 function progress(batch){
  const host=document.getElementById('entryBatchProgress');if(!host||batch.lotId!==current?.id)return;
  const confirmed=batch.items.filter(x=>x.state==='confirmed').length,review=batch.items.filter(x=>x.state==='review').length,done=confirmed+review;
  host.hidden=false;host.textContent=(batch.mode==='transferOnly'?'Trasferimento cliente: ':'Acquisizione multipla: ')+done+' / '+batch.items.length+' elaborati · '+confirmed+' confermati · '+review+' da verificare';
 }
 function mount(){
  const anchor=document.getElementById('entryNewProduct')||document.getElementById('scan')?.closest('.scan');
  if(!anchor||!valid()||document.getElementById('entryBarcodeBatch'))return;
  const b=document.createElement('button');b.type='button';b.id='entryBarcodeBatch';b.className='btn secondary';
  b.textContent='Acquisizione multipla barcode';b.onclick=open;anchor.after(b);
  const t=document.createElement('button');t.type='button';t.id='entryBatchTransferButton';t.className='btn secondary';t.textContent='Trasferisci cliente';t.onclick=()=>openTransfer();b.after(t);
  const status=document.createElement('p');status.id='entryBatchProgress';status.setAttribute('role','status');status.hidden=true;t.after(status);
  try{const batch=get();if(batch)progress(batch)}catch{}
 }
 function summary(batch){
  const n=state=>batch.items.filter(x=>x.state===state).length;
  show('<h2>'+(batch.mode==='transferOnly'?'Trasferimento cliente':'Acquisizione multipla')+' · riepilogo</h2><p><b>'+esc(lotno(current))+'</b> · '+esc(current.client)+'</p><p><b>'+n('confirmed')+' / '+batch.items.length+' confermati</b> · '+n('queued')+' non avviati · '+(n('sent')+n('review'))+' da verificare.</p><p>Controlla i capi da verificare prima di ripetere una scansione. Non sono reinviati automaticamente.</p>'+(batch.choice.transfer?'<p>Trasferimento autorizzato: '+esc(batch.choice.transfer.from)+' → '+esc(batch.choice.transfer.to)+'. Verifica anche il cliente in anagrafica per i capi non confermati.</p>':'')+'<div style="max-height:40vh;overflow:auto"><ol>'+batch.items.map(x=>'<li>'+esc(x.code)+' · '+({confirmed:batch.mode==='transferOnly'?'Cliente confermato':'Registrato',queued:'Non avviato',sent:'Esito da verificare',review:'Da verificare'})[x.state]+(x.message?' · '+esc(x.message):'')+'</li>').join('')+'</ol></div><div class="tools">'+(batch.items.some(x=>x.state==='queued')?'<button type="button" class="btn" id="entryBatchResume">Riprendi solo non avviati</button>':'')+'<button type="button" class="btn secondary" id="entryBatchNew">Nuova lista</button><button type="button" class="btn secondary" id="entryBatchClose">Chiudi</button></div>');
  const close=()=>document.getElementById('modal').close();
  document.getElementById('entryBatchClose').onclick=close;
  document.getElementById('entryBatchNew').onclick=()=>{
   if(lotBusy())return notify('Attendi il completamento delle scansioni in coda.');
   if(batch.items.some(x=>x.state!=='confirmed')&&!window.confirm('Hai verificato o copiato i codici non confermati? La nuova lista sostituirà questo riepilogo locale.'))return;
   form();
  };
  const resume=document.getElementById('entryBatchResume');
  if(resume)resume.onclick=()=>void submit(batch,true);
 }
 function open(){
  if(!valid())return;
  if(lotBusy()||washBusy||cloudStopped)return notify('Attendi o recupera le registrazioni in corso.');
  try{const batch=get();if(batch){summary(batch);return;}}catch{return notify('Memoria locale non accessibile: acquisizione multipla non avviata.');}
  form();
 }
 function openTransfer(){
  if(!valid())return;
  if(!userCan('products_manage'))return notify('Trasferimento cliente: serve il permesso Modificare schede prodotto e barcode. Chiedi a un amministratore.');
  if(lotBusy()||washBusy||cloudStopped)return notify('Attendi o recupera le registrazioni in corso.');
  try{const batch=get();if(batch&&batch.items.some(x=>x.state!=='confirmed')){summary(batch);return notify('Verifica la lista precedente, poi scegli Nuova lista.');}}catch{return notify('Memoria locale non accessibile.');}
  form(true);
 }
 function form(transferMode=false){
  if(!valid()||lotBusy())return;
  const lotId=current.id,email=owner(),codes=[];
  const types=catalogRows('type').filter(t=>t.active);
  const canTransfer=userCan('products_manage');
  const clients=canTransfer?ensureClients().filter(c=>c.active!==false&&c.name):[];
  const clientOptions=clients.map(c=>'<option value="'+esc(c.name)+'">'+esc(c.name)+'</option>').join('');
  const transferControls=canTransfer?'<fieldset style="margin:14px 0;padding:12px;border:1px solid #dce2ef;border-radius:8px"><legend>Trasferimento proprietà cliente</legend><label><input id="entryBatchTransfer" type="checkbox"> Trasferisci i capi di proprietà di un altro cliente</label><label>Cliente di origine (A)<select id="entryBatchSource" data-native-select disabled><option value="">Scegli cliente di origine…</option>'+clientOptions+'</select></label><label>Cliente di destinazione (B)<select id="entryBatchTarget" data-native-select disabled><option value="">Scegli cliente di destinazione…</option>'+clientOptions+'</select></label><label><input id="entryBatchRegister" type="checkbox" checked> Registra anche in entrata nel lotto corrente</label><p id="entryBatchTransferHint" role="status"></p><p>Solo capi di proprietà del cliente A, non impegnati in lotti o contratti. Il cambio cliente è distinto dall’entrata.</p><label><input id="entryBatchExistingOnly" type="checkbox"> Solo capi già in anagrafica (non creare nuovi prodotti)</label></fieldset>':'<p class="notice"><b>Trasferisci cliente:</b> questa postazione non ha il permesso di modificare le schede prodotto. Per il cambio cliente serve un utente autorizzato.</p>';
  show('<h2>Acquisizione multipla barcode</h2><p><b>'+esc(lotno(current))+'</b> · '+esc(current.client)+' · '+esc(current.departmentName||'Reparto non indicato')+'</p>'+transferControls+'<p>Scansiona i codici consecutivamente (Invio o Tab), oppure incolla un elenco. Massimo '+MAX+' codici per lista.</p><label>Barcode<input id="entryBatchInput" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Scansiona qui il prossimo codice"></label><button type="button" class="btn secondary" id="entryBatchAdd">Aggiungi codice</button><p id="entryBatchCount" role="status" aria-live="polite"></p><details open><summary>Codici raccolti</summary><ol id="entryBatchList" style="max-height:25vh;overflow:auto"></ol></details><p><b>Solo per i capi nuovi</b> · i capi esistenti mantengono la loro scheda.</p><label>Tipologia<select id="entryBatchType" data-native-select><option value="">Scegli tipologia…</option>'+types.map(t=>'<option value="'+esc(t.id)+'">'+esc(t.name)+'</option>').join('')+'</select></label><label>Proprietà<select id="entryBatchOwner" data-native-select><option value="">Scegli proprietà…</option><option value="client">Proprietà cliente</option><option value="rental">Noleggio Mycroclean</option></select></label><label><input id="entryBatchRelabel" type="checkbox"> Da etichettare (solo nuovi)</label><p>Cliente e reparto del lotto vengono assegnati ai nuovi capi. Il percorso selezionato viene utilizzato per tutti.</p><div class="tools"><button type="button" class="btn" id="entryBatchSave">Registra tutti</button><button type="button" class="btn secondary" id="entryBatchCancel">Annulla</button></div>');
  const el=id=>document.getElementById(id),input=el('entryBatchInput');let repeated=0,overflow=0,invalid=0;
  function refresh(){
   el('entryBatchCount').textContent=codes.length+' codici distinti'+(repeated?' · '+repeated+' duplicati ignorati':'')+(invalid?' · '+invalid+' non validi':'')+(overflow?' · '+overflow+' oltre il limite, da scansionare in una nuova lista':'');
   el('entryBatchList').innerHTML=codes.map((c,n)=>'<li>'+esc(c)+' <button type="button" class="link" data-remove-code="'+n+'">Rimuovi</button></li>').join('');
   for(const b of el('entryBatchList').querySelectorAll('[data-remove-code]'))b.onclick=()=>{codes.splice(Number(b.dataset.removeCode),1);refresh();input.focus()};
  }
  function add(raw){const result=appendCodes(codes,raw);repeated+=result.repeated;invalid+=result.invalid;overflow+=result.overflow;input.value='';refresh();input.focus()}
  input.onkeydown=e=>{if(e.isComposing||!['Enter','Tab'].includes(e.key))return;if(e.key==='Tab'&&!input.value.trim())return;e.preventDefault();e.stopPropagation();add(input.value)};
  input.onpaste=e=>{const text=e.clipboardData?.getData('text')||'';if(/[\r\n\t]/.test(text)){e.preventDefault();add(text)}};
  el('entryBatchAdd').onclick=()=>add(input.value);
  if(canTransfer){
   const sync=()=>{
    const transfer=el('entryBatchTransfer').checked,same=el('entryBatchTarget').value===current.client;
    el('entryBatchSource').disabled=!transfer;el('entryBatchTarget').disabled=!transfer;
    el('entryBatchRegister').disabled=!transfer||!same;
    if(!same)el('entryBatchRegister').checked=false;
    const only=transfer&&(!same||!el('entryBatchRegister').checked);
    if(only)el('entryBatchExistingOnly').checked=true;
    el('entryBatchExistingOnly').disabled=!transfer||only;
    const existingOnly=transfer&&el('entryBatchExistingOnly').checked;
    for(const id of ['entryBatchType','entryBatchOwner','entryBatchRelabel'])el(id).disabled=existingOnly;
    el('entryBatchTransferHint').textContent=!transfer?'':only?'Solo trasferimento in anagrafica. Nessun ingresso nel lotto corrente; il reparto precedente viene svuotato.':'Destinazione = cliente del lotto. Reparto del lotto assegnato; ingresso eseguito dopo il cambio cliente.';
    el('entryBatchSave').textContent=only?'Trasferisci tutti':'Registra tutti';
   };
   el('entryBatchTarget').value=current.client;
   el('entryBatchTransfer').checked=transferMode;el('entryBatchExistingOnly').checked=transferMode;
   for(const id of ['entryBatchTransfer','entryBatchTarget','entryBatchRegister','entryBatchExistingOnly'])el(id).onchange=sync;
   sync();
  }
  el('entryBatchCancel').onclick=()=>{if(!codes.length||window.confirm('Annullare questa lista non ancora inviata?'))document.getElementById('modal').close()};
  el('entryBatchSave').onclick=()=>{
   if(input.value.trim())add(input.value);
   if(!valid()||current.id!==lotId||owner()!==email||lotBusy())return notify('Lotto o sessione cambiati.');
   const processing=selectedProcessing(),typeId=el('entryBatchType').value,rental=el('entryBatchOwner').value;
   if(!codes.length)return notify('Scansiona almeno un codice.');
   const transferEnabled=canTransfer&&el('entryBatchTransfer').checked;
   const transferOnly=transferEnabled&&(!el('entryBatchRegister').checked||el('entryBatchTarget').value!==current.client);
   if(!transferOnly&&(!washState||!washChoice||!processing||(window.floor?.active&&!window.floor.entryReady())))return notify('Scegli prima un percorso valido.');
   const existingOnly=transferEnabled&&(transferOnly||el('entryBatchExistingOnly').checked);
   if(!existingOnly&&(!types.some(t=>t.id===typeId)||!['client','rental'].includes(rental)))return notify('Scegli tipologia e proprietà per i nuovi capi.');
   let transfer=null;
   if(canTransfer&&el('entryBatchTransfer').checked){
    const from=el('entryBatchSource').value,to=el('entryBatchTarget').value,dept=transferOnly?'':String(current.departmentName||'');
    if(!userCan('products_manage')||!clients.some(c=>c.name===from)||!clients.some(c=>c.name===to)||from===to||!to)return notify('Seleziona due clienti diversi e attivi.');
    const explanation=transferOnly?'Verrà cambiato il cliente in anagrafica e svuotato il reparto precedente, senza registrare entrate.':'Il cambio cliente può restare salvato anche se la successiva entrata non riesce.';
    if(!window.confirm('Trasferire i capi di proprietà di '+from+' al cliente '+to+'? '+explanation+' Gli altri capi non cambiano cliente.'))return;
    transfer={from,to,dept};
   }
   const batch={id:crypto.randomUUID(),owner:email,lotId,route:transferOnly?null:washChoice,processingId:transferOnly?null:processing.id,mode:transferOnly?'transferOnly':'entry',choice:{typeId,rental:rental==='rental',relabel:el('entryBatchRelabel').checked,owner:email,existingOnly,...(transfer?{transfer}:{})},items:codes.map(code=>({id:crypto.randomUUID(),code,state:'queued',message:''}))};
   void submit(batch,false);
  };
  refresh();input.focus();
 }
 // A transfer to another customer does not register entry in the open lot.
 // Lookups are read-only; a single existing protected edit RPC is revision-guarded.
 async function submitTransferOnly(batch,resume){
  const tr=batch.choice?.transfer;
  const same=()=>valid()&&owner()===batch.owner&&current.id===batch.lotId&&userCan('products_manage');
  if(!tr||!same()||lotBusy()||washBusy||cloudStopped)return notify('Trasferimento non disponibile: verifica autorizzazione, lotto e salvataggi.');
  if(!tr.from||!tr.to||tr.from===tr.to||tr.dept!=='')return notify('Destinazione del trasferimento non valida.');
  if(!ensureClients().some(c=>c.active!==false&&c.name===tr.to))return notify('Cliente di destinazione non più attivo.');
  try{
   if(resume){const latest=get();if(latest?.id!==batch.id||latest.mode!=='transferOnly')return notify('Lista cambiata. Riaprila.');batch=latest;}
   if(JSON.stringify(batch.choice.transfer)!==JSON.stringify(tr))return notify('Destinazione cambiata. Riapri la lista.');
   if(!batch.items.some(x=>x.state==='queued'))return notify('Nessun codice da avviare.');
   put(batch);
  }catch(e){return notify('Impossibile conservare la lista. Nessun trasferimento avviato.');}
  lotActionBusy=true;const modal=document.getElementById('modal');
  let submitted=[];
  try{
   modal.close();progress(batch);await cloudFlush();if(!same())throw Error('Sessione o lotto cambiati.');
   const items=batch.items.filter(x=>x.state==='queued'),lookups=[];
   for(let offset=0;offset<items.length;offset+=6){
    if(!same())throw Error('Sessione o lotto cambiati.');
    const group=items.slice(offset,offset+6);
    const results=await Promise.all(group.map(async item=>{try{return {item,result:await productsLookupForScan(item.code)}}catch(e){return {item,error:e.message||'Ricerca non riuscita'}}}));
    lookups.push(...results);
   }
   if(!same())throw Error('Sessione o lotto cambiati.');
   const revisions=new Set(lookups.filter(x=>x.result).map(x=>x.result.revision));
   if(revisions.size>1)throw Error('Dati aggiornati da un’altra postazione durante la verifica. Nessun trasferimento avviato: riprendi la lista.');
   const revision=[...revisions][0],byId=new Map();
   for(const x of lookups){
    const item=x.item,rows=x.result?.rows;
    if(x.error||rows?.length!==1){item.state='review';item.message=x.error||(!rows?.length?'Codice non in anagrafica':'Associazione non univoca');continue}
    const g=rows[0];
    if(g.rental!==false){item.state='review';item.message='Proprietà non definita o noleggio: non trasferito';continue}
    if(g.client===tr.to){item.state='confirmed';item.message='Già assegnato al cliente di destinazione';continue}
    if(g.client!==tr.from){item.state='review';item.message='Cliente di origine diverso: non trasferito';continue}
    if(!g.id){item.state='review';item.message='Identificativo mancante';continue}
    if(byId.has(g.id)){item.state='review';item.message='Altro barcode dello stesso capo già selezionato';continue}
    byId.set(g.id,item);
   }
   if(!byId.size){put(batch);return;}
   if(!same()||!Number.isSafeInteger(revision)||!userCan('products_manage'))throw Error('Revisione o autorizzazione non valida.');
   submitted=[...byId.values()];for(const item of submitted){item.state='sent';item.message='Esito da verificare';}put(batch);progress(batch);
   const {data,error}=await appSupabase.rpc('laundry_edit_products',{p_ids:[...byId.keys()],p_patch:{client:tr.to,dept:''},p_revision:revision});
   if(error){
    if(error.message==='REVISION_CONFLICT'){for(const item of submitted){item.state='queued';item.message='Conflitto: nessuna modifica eseguita';}put(batch);throw Error('Dati cambiati: riprendi la lista per verificare di nuovo.');}
    throw Error(error.message||'Esito non confermato');
   }
   if(!Array.isArray(data?.updated_ids)||!Array.isArray(data?.unchanged_ids)||!Array.isArray(data?.skipped))throw Error('Risposta incompleta: verifica le schede prima di ripetere.');
   for(const [id,item] of byId){
    const skipped=data.skipped.find(x=>x.id===id);
    if(data.updated_ids.includes(id)){item.state='confirmed';item.message='Cliente trasferito da '+tr.from+' a '+tr.to;}
    else if(data.unchanged_ids.includes(id)){item.state='confirmed';item.message='Cliente già conforme';}
    else{item.state='review';item.message=skipped?.reason||'Esito non confermato';}
   }
   put(batch);
   if(same()&&data.user?.email===batch.owner&&data.db){cloudAccept(data,false);if(same())redrawLotKeepingScan();}
  }catch(e){notify('Trasferimento cliente: '+(e.message||'esito da verificare')); }
  finally{
   lotActionBusy=false;
   if(same()){progress(batch);if(!$('#modal')?.open){const latest=get();if(latest?.id===batch.id)summary(latest);}}
  }
 }
 async function submit(batch,resume){
  if(batch.mode==='transferOnly')return submitTransferOnly(batch,resume);
  if(!valid()||current.id!==batch.lotId||owner()!==batch.owner||lotBusy()||washBusy||cloudStopped||!washState||washChoice!==batch.route||selectedProcessing()?.id!==batch.processingId)return notify('Riapri il lotto e seleziona il percorso originale prima di registrare.');
  try{
   if(resume){const latest=get();if(latest?.id!==batch.id)return notify('La lista è cambiata. Riaprila.');batch=latest;}
   if(batch.choice.transfer&&(!userCan('products_manage')||current.client!==batch.choice.transfer.to||String(current.departmentName||'')!==batch.choice.transfer.dept))return notify('Trasferimento non autorizzato o destinazione cambiata.');
   if(!batch.choice.existingOnly&&!catalogRows('type').some(t=>t.active&&t.id===batch.choice.typeId))return notify('Tipologia non più attiva.');
   const items=batch.items.filter(x=>x.state==='queued');
   if(!items.length)return notify('Nessun codice non avviato.');
   put(batch);progress(batch);
   scanQueue.push(...items.map(x=>({code:resolveBarcode(x.code),rawCode:x.code,lotId:batch.lotId,phase:'Entrata',processingId:batch.processingId,washChoice:batch.route,reviewId:x.id,entryBatchId:batch.id,batchEntryChoice:batch.choice})));
   cloudPersistPending();
   document.getElementById('modal').close();renderScanFeedback();
   await drainBarcodeQueue();
   if(valid()&&current.id===batch.lotId&&owner()===batch.owner&&!$('#modal')?.open&&!scanningBatch){const latest=get();if(latest?.id===batch.id)summary(latest);}
  }catch(e){notify('Acquisizione multipla: '+(e.message||'errore locale')+'. Verifica la lista prima di ripetere.');}
 }
 let queued=false;
 new MutationObserver(()=>{if(!queued){queued=true;queueMicrotask(()=>{queued=false;mount()})}}).observe(document.getElementById('app'),{childList:true,subtree:true});mount();
})();