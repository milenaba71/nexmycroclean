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
 B.mark=function(job,state,error){
  if(!job.entryBatchId||!owner()||job.batchEntryChoice?.owner!==owner())return false;
  try{
   const batch=JSON.parse(localStorage.getItem(key(owner(),job.lotId))||'null');
   if(batch?.id!==job.entryBatchId)return false;
   const item=batch.items.find(x=>x.id===job.reviewId);if(!item)return false;
   if(state==='sent'&&item.state!=='queued')return false;
   item.state=state;item.message=String(error||'');put(batch);return true;
  }catch{return false;}
 };
 function mount(){
  const anchor=document.getElementById('entryNewProduct')||document.getElementById('scan')?.closest('.scan');
  if(!anchor||!valid()||document.getElementById('entryBarcodeBatch'))return;
  const b=document.createElement('button');b.type='button';b.id='entryBarcodeBatch';b.className='btn secondary';
  b.textContent='Acquisizione multipla barcode';b.onclick=open;anchor.after(b);
 }
 function summary(batch){
  const n=state=>batch.items.filter(x=>x.state===state).length;
  show('<h2>Acquisizione multipla · riepilogo</h2><p><b>'+esc(lotno(current))+'</b> · '+esc(current.client)+'</p><p><b>'+n('confirmed')+' / '+batch.items.length+' confermati</b> · '+n('queued')+' non avviati · '+(n('sent')+n('review'))+' da verificare.</p><p>Controlla i capi da verificare prima di ripetere una scansione. Non sono reinviati automaticamente.</p>'+(batch.choice.transfer?'<p>Trasferimento autorizzato: '+esc(batch.choice.transfer.from)+' → '+esc(batch.choice.transfer.to)+'. Verifica anche il cliente in anagrafica per i capi non confermati.</p>':'')+'<div style="max-height:40vh;overflow:auto"><ol>'+batch.items.map(x=>'<li>'+esc(x.code)+' · '+({confirmed:'Registrato',queued:'Non avviato',sent:'Esito da verificare',review:'Da verificare'})[x.state]+(x.message?' · '+esc(x.message):'')+'</li>').join('')+'</ol></div><div class="tools">'+(batch.items.some(x=>x.state==='queued')?'<button type="button" class="btn" id="entryBatchResume">Riprendi solo non avviati</button>':'')+'<button type="button" class="btn secondary" id="entryBatchNew">Nuova lista</button><button type="button" class="btn secondary" id="entryBatchClose">Chiudi</button></div>');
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
 function form(){
  if(!valid()||lotBusy())return;
  const lotId=current.id,email=owner(),codes=[];
  const types=catalogRows('type').filter(t=>t.active);
  const canTransfer=userCan('products_manage');
  const sources=canTransfer?ensureClients().filter(c=>c.active!==false&&c.name&&c.name!==current.client):[];
  const transferControls=canTransfer?'<fieldset style="margin:14px 0;padding:12px;border:1px solid #dce2ef;border-radius:8px"><legend>Trasferimento proprietà cliente</legend><label><input id="entryBatchTransfer" type="checkbox"> Trasferisci i capi di proprietà di un altro cliente</label><label>Cliente di origine (A)<select id="entryBatchSource" data-native-select disabled><option value="">Scegli cliente di origine…</option>'+sources.map(c=>'<option value="'+esc(c.name)+'">'+esc(c.name)+'</option>').join('')+'</select></label><p>Destinazione (B): <b>'+esc(current.client)+'</b> · '+esc(current.departmentName||'Nessun reparto')+'. Solo capi del cliente A, non impegnati in lotti o contratti. Il trasferimento è salvato prima dell’entrata e può restare valido se l’entrata fallisce.</p></fieldset>':'';
  show('<h2>Acquisizione multipla barcode</h2><p><b>'+esc(lotno(current))+'</b> · '+esc(current.client)+' · '+esc(current.departmentName||'Reparto non indicato')+'</p><p>Scansiona i codici consecutivamente (Invio o Tab), oppure incolla un elenco. Massimo '+MAX+' codici per lista.</p><label>Barcode<input id="entryBatchInput" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Scansiona qui il prossimo codice"></label><button type="button" class="btn secondary" id="entryBatchAdd">Aggiungi codice</button><p id="entryBatchCount" role="status" aria-live="polite"></p><details open><summary>Codici raccolti</summary><ol id="entryBatchList" style="max-height:25vh;overflow:auto"></ol></details><p><b>Solo per i capi nuovi</b> · i capi esistenti mantengono la loro scheda.</p><label>Tipologia<select id="entryBatchType" data-native-select><option value="">Scegli tipologia…</option>'+types.map(t=>'<option value="'+esc(t.id)+'">'+esc(t.name)+'</option>').join('')+'</select></label><label>Proprietà<select id="entryBatchOwner" data-native-select><option value="">Scegli proprietà…</option><option value="client">Proprietà cliente</option><option value="rental">Noleggio Mycroclean</option></select></label><label><input id="entryBatchRelabel" type="checkbox"> Da etichettare (solo nuovi)</label><p>Cliente e reparto del lotto vengono assegnati ai nuovi capi. Il percorso selezionato viene utilizzato per tutti.</p>'+transferControls+'<div class="tools"><button type="button" class="btn" id="entryBatchSave">Registra tutti</button><button type="button" class="btn secondary" id="entryBatchCancel">Annulla</button></div>');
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
  if(canTransfer)el('entryBatchTransfer').onchange=()=>{el('entryBatchSource').disabled=!el('entryBatchTransfer').checked;};
  el('entryBatchCancel').onclick=()=>{if(!codes.length||window.confirm('Annullare questa lista non ancora inviata?'))document.getElementById('modal').close()};
  el('entryBatchSave').onclick=()=>{
   if(input.value.trim())add(input.value);
   if(!valid()||current.id!==lotId||owner()!==email||lotBusy())return notify('Lotto o sessione cambiati.');
   const processing=selectedProcessing(),typeId=el('entryBatchType').value,rental=el('entryBatchOwner').value;
   if(!codes.length)return notify('Scansiona almeno un codice.');
   if(!washState||!washChoice||!processing||(window.floor?.active&&!window.floor.entryReady()))return notify('Scegli prima un percorso valido.');
   if(!types.some(t=>t.id===typeId)||!['client','rental'].includes(rental))return notify('Scegli tipologia e proprietà per i nuovi capi.');
   let transfer=null;
   if(canTransfer&&el('entryBatchTransfer').checked){
    const from=el('entryBatchSource').value,to=current.client,dept=String(current.departmentName||'');
    if(!userCan('products_manage')||!sources.some(c=>c.name===from)||from===to||!to)return notify('Seleziona un cliente di origine diverso dal cliente del lotto.');
    if(!window.confirm('Trasferire i capi di proprietà di '+from+' al cliente '+to+'? Il cambio cliente può restare salvato anche se la successiva entrata non riesce. Gli altri capi non cambiano cliente.'))return;
    transfer={from,to,dept};
   }
   const batch={id:crypto.randomUUID(),owner:email,lotId,route:washChoice,processingId:processing.id,choice:{typeId,rental:rental==='rental',relabel:el('entryBatchRelabel').checked,owner:email,...(transfer?{transfer}:{})},items:codes.map(code=>({id:crypto.randomUUID(),code,state:'queued',message:''}))};
   void submit(batch,false);
  };
  refresh();input.focus();
 }
 async function submit(batch,resume){
  if(!valid()||current.id!==batch.lotId||owner()!==batch.owner||lotBusy()||washBusy||cloudStopped||!washState||washChoice!==batch.route||selectedProcessing()?.id!==batch.processingId)return notify('Riapri il lotto e seleziona il percorso originale prima di registrare.');
  try{
   if(resume){const latest=get();if(latest?.id!==batch.id)return notify('La lista è cambiata. Riaprila.');batch=latest;}
   if(batch.choice.transfer&&(!userCan('products_manage')||current.client!==batch.choice.transfer.to||String(current.departmentName||'')!==batch.choice.transfer.dept))return notify('Trasferimento non autorizzato o destinazione cambiata.');
   if(!catalogRows('type').some(t=>t.active&&t.id===batch.choice.typeId))return notify('Tipologia non più attiva.');
   const items=batch.items.filter(x=>x.state==='queued');
   if(!items.length)return notify('Nessun codice non avviato.');
   put(batch);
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