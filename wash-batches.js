/* Entry-driven carts. Shared server state, no local-only machine reservations. */
let washState=null,washChoice='',washBusy=false,washLoading=false,washError='',washNoticeSeen=new Set();
function washKey(p,m){return encodeURIComponent(p)+'|'+encodeURIComponent(m)}
function washChoiceParts(){let key=activeScanJob?.washChoice??washChoice;return key?.includes('|')?key.split('|').map(decodeURIComponent):null}
function washPrograms(){return (washState?.types||[]).filter(t=>t.active!==false&&t.mode==='machine'&&['water','decon','dry'].includes(t.machineKind)&&(washState.stations||[]).some(s=>s.id===t.station&&s.active!==false))}
function washMachineBusy(id,exceptBatch){return (washState?.batches||[]).some(b=>b.machine_id===id&&b.id!==exceptBatch&&['running','blocked'].includes(b.state))}
function washOptions(){return washPrograms().flatMap(t=>{let link=washState.links.find(l=>l.program_id===t.id);if(!link||!ensureProcessing().some(p=>p.id===link.processing_id&&p.active))return [];return washState.machines.filter(m=>m.active!==false&&m.kind===t.machineKind&&(!t.machineId||m.id===t.machineId)).map(m=>({key:washKey(t.id,m.id),t,m,processingId:link.processing_id}))})}
function washMessage(e){return ({INVALID_PROGRAM_LINK:'Collega il programma alla lavorazione di entrata in Configura collegamenti.',CAPACITY_EXCEPTION_REQUIRED:'Il carico supera la capacità standard: usa Avvia oltre capacità e inserisci la motivazione.',CAPACITY_REASON_REQUIRED:'Inserisci una motivazione da 1 a 1000 caratteri.',CAPACITY_CHANGED_REFRESH:'Quantità o capacità sono cambiate. Riapri l’avvio e verifica il carico aggiornato.',MACHINE_CAPACITY_REQUIRED:'Imposta una capacità valida nella scheda della macchina.',CYCLE_DURATION_REQUIRED:'Imposta la durata del programma in Produzione → Tempi lavorazioni.',PROGRAM_MACHINE_MISMATCH:'Questo programma è associato a un’altra macchina. Aggiorna e scegli la macchina indicata.',MACHINE_BUSY:'Macchina occupata. Attendi oppure scegli un’altra macchina compatibile.',MACHINE_UNAVAILABLE:'La macchina ha un guasto bloccante.',BATCH_PRODUCTS_ALREADY_PROCESSED:'Alcuni prodotti sono già lavorati o usciti: questa macchinata non può partire.',BATCH_ALREADY_FINISHED:'Ciclo già terminato.',BATCH_NOT_RUNNING:'Questa macchinata non è in corso.',CYCLE_ALREADY_ELAPSED:'Il tempo previsto è già trascorso. Per un nuovo trattamento usa il rilavaggio nel lotto.',PRODUCT_NOT_READY_FOR_EXIT:'Registra prima la piegatura nella fase 2.',PRODUCT_INTERVENTIONS_PENDING:'Completa riparazione, etichettatura, verifica o rilavaggio prima di segnare il prodotto pronto.',PRODUCT_ALREADY_EXITED:'Prodotto già uscito.',WASH_BATCH_IN_PROGRESS:'Prodotto nel carrello o in lavaggio: avvia la macchinata e attendi la fine prevista.',FORBIDDEN:'Il tuo ruolo non consente questa operazione.'})[e.message]||e.message}
async function washRpc(action,payload={}){let {data,error}=await authRpcResult(()=>appSupabase.rpc('laundry_wash_batches',{p_action:action,p_payload:payload}));if(error){const failure=Error(washMessage(error));if(/REVISION_CONFLICT/.test(error.message||''))failure.status=409;throw failure}if(data?.batches){washState=data;washError='';washSyncChoices()}return data}
async function washRefresh(){if(washLoading||!cloudUser)return;washLoading=true;try{await cloudFlush();await washRpc('read',{lotId:current?.id});cloudAccept(await cloudRequest(),false);washRender();if(current&&$('#lotRows')){renderLotRows();let summaryPanel=$('#lotTypeCounts')?.closest('.panel');if(summaryPanel)summaryPanel.outerHTML=lotTypeSummary(current);}}catch(e){washError=washMessage(e);washRender()}finally{washLoading=false}}
const entryBeforeWashBatches=entryProcessing;
entryProcessing=function(){let opts=washOptions(),nonWash=ensureProcessing().filter(p=>p.active&&!p.wash);return `<div class="tools" style="align-items:end"><label style="display:grid;gap:8px;flex:1;min-width:0">Lavaggio e macchina *<select id="entryProcessing" data-native-select aria-label="Lavaggio e macchina" onchange="washSelect(this.value)" ${lotWritable()?'':'disabled'}><option value="">${washState?'Scegli programma e macchina…':'Caricamento macchine…'}</option>${opts.map(o=>`<option value="${esc(o.key)}" ${washChoice===o.key?'selected':''}>${esc(o.t.name)} · ${esc(o.m.name)}${washMachineBusy(o.m.id)?' · In coda · Macchina occupata':''}${!o.m.capacity?' · Capacità da definire':''}${!o.t.value?' · Durata da definire':''}</option>`).join('')}${nonWash.map(p=>`<option value="plain:${esc(p.id)}" ${washChoice==='plain:'+p.id?'selected':''}>${esc(p.name)} · Senza macchina</option>`).join('')}</select></label><button type="button" class="btn secondary" onclick="washUpdateSelectedRoute()" ${lotWritable()&&!washBusy?'':'disabled'}>Aggiorna</button><button type="button" class="link" onclick="washRefresh()">Ricarica elenco</button>${userCan('production_manage')?'<button type="button" class="link" onclick="washLinkDialog()">Configura collegamenti</button>':''}</div>`};
function washSelect(value){if(lotBusy()||washBusy){notify('Attendi le scansioni in corso.');return}if(value.includes('|')&&!washOptions().some(o=>o.key===value)){washSyncChoices();notify('Macchina non disponibile. Scegli macchina e programma.');return}washChoice=value;let o=washOptions().find(o=>o.key===value);chosenProcessing=o?.processingId||(value.startsWith('plain:')?value.slice(6):'');if(current){current.entryProcessingId=chosenProcessing;current.entryWashChoice=value;save()}washRender();$('#scan')?.focus()}
const selectedBeforeWashBatches=selectedProcessing;
selectedProcessing=function(){let pair=washChoiceParts();if(pair){let o=washOptions().find(o=>o.t.id===pair[0]&&o.m.id===pair[1]);return ensureProcessing().find(p=>p.id===o?.processingId&&p.active)}return selectedBeforeWashBatches()};
const enqueueBeforeWashBatches=enqueueBarcode;
enqueueBarcode=function(value){if(washBusy||!washState)return notify('Attendi il caricamento di macchine e carrelli.');if(stage==='Entrata'&&!washChoice)return notify('Scegli prima lavaggio e macchina.');if(stage==='Entrata'&&washChoiceParts()){let o=washOptions().find(o=>o.key===washChoice);if(!o)return notify('Macchina non disponibile. Scegli un’altra macchina.');if(!o.m.capacity)return notify('Capacità macchina da definire in Produzione → Macchine.')}const queued=enqueueBeforeWashBatches(value);/* drain starts synchronously: capture both the active and queued job */if(activeScanJob?.phase==='Entrata'&&activeScanJob.washChoice===undefined)activeScanJob.washChoice=washChoice;for(let j of scanQueue)if(j.phase==='Entrata'&&j.washChoice===undefined)j.washChoice=washChoice;return queued};
const requestBeforeWashBatches=cloudRequest;
cloudRequest=async function(action,payload){let pair=washChoiceParts();if(action==='lot_acquire'&&pair){return washRpc('acquire',{...payload,lotId:payload.lot_id,programId:pair[0],machineId:pair[1]})}if(action==='lot_acquire_new'&&pair){payload={...payload,program_id:pair[0],machine_id:pair[1]}}return requestBeforeWashBatches(action,payload)};
const checkedBeforeWashBatches=checkedProcess;
checkedProcess=async function(code){
 const lotId=current?.id,phase=stage,pair=washChoiceParts();
 const err=await checkedBeforeWashBatches(code);
 if(!err&&phase==='Entrata'&&stage===phase&&current?.id===lotId&&pair){
  try{
   const batchId=current.rows.find(r=>r.code===resolveBarcode(code))?.washBatchId;
   if(activeScanJob?.entryBatchId&&window.EntryBarcodeBatch){window.EntryBarcodeBatch.deferCart(lotId,batchId,pair);}
   else{await washRpc('read',{lotId});if(current?.id===lotId&&stage===phase)washPopupReady(batchId,pair);}
  }catch(e){notify('Entrata salvata. Riepilogo carrelli da aggiornare: '+washMessage(e))}
 }
 return err;
};
const openBeforeWashBatches=openLot;
openLot=function(id){if(lotBusy()||washBusy)return notify('Attendi l’operazione in corso.');openBeforeWashBatches(id);if(current?.id!==id)return;washChoice=current.entryWashChoice||'';chosenProcessing=washOptions().find(o=>o.key===washChoice)?.processingId||(washChoice.startsWith('plain:')?washChoice.slice(6):'');detail();if(lotWritable()){washBusy=true;cloudFlush().then(()=>washRpc('switch',{lotId:id})).then(()=>{washRender()}).catch(e=>{washError=washMessage(e);washRender()}).finally(()=>{washBusy=false;washRender()})}else void washRefresh()};
const detailBeforeWashBatches=detail;
detail=function(){detailBeforeWashBatches();washRender();if(!washState&&!washLoading)void washRefresh()};
function washTime(x){return x?new Date(x).toLocaleTimeString('it-IT',{timeZone:'Europe/Rome',hour:'2-digit',minute:'2-digit'}):'—'}
function washStatus(b){if(Number(b.quantity)===0&&['running','blocked'].includes(b.state))return 'Nessun capo associato dopo la correzione · ciclo macchina ancora '+(b.state==='running'?'in corso':'interrotto');if(['gathering','ready'].includes(b.state)&&washMachineBusy(b.machine_id,b.id))return (b.state==='gathering'?'Carrello in preparazione · ':'Carrello pronto · ')+'In coda · '+b.machine_name;return {gathering:'Carrello in preparazione',ready:'Carrello pronto',running:'Ciclo in corso',estimated:'Lavaggio terminato (tempo previsto) · da lavorare in fase 2',blocked:'Ciclo interrotto · da riavviare'}[b.state]||b.state}
function washLotLabel(batch){const l=db.lots.find(l=>String(l.id)===String(batch?.lot_id));return (l?lotno(l):'Lotto '+(batch?.lot_id??'non indicato'))+' · '+(l?.client||'Cliente non disponibile')+' · '+(l?.departmentName||'Reparto non indicato')}
function washLotIdentity(batch){const l=db.lots.find(l=>String(l.id)===String(batch?.lot_id));return '<div class="wash-lot-identity"><b>'+esc(l?lotno(l):'Lotto '+(batch?.lot_id??'non indicato'))+'</b><div class="wash-client"><span>Cliente</span><strong>'+esc(l?.client||'Cliente non disponibile')+'</strong></div><div class="wash-department"><span>Reparto</span><strong>'+esc(l?.departmentName||'Reparto non indicato')+'</strong></div></div>'}
function washOccupiedLabel(batch){const active=(washState?.batches||[]).find(b=>b.machine_id===batch.machine_id&&b.id!==batch.id&&['running','blocked'].includes(b.state));return active?(active.state==='running'?'In lavaggio: ':'Ciclo interrotto: ')+washLotLabel(active):''}
function washCartCreationMarkup(value,cartNumber){
 if(!value)return '';
 const created=new Date(value);
 if(!Number.isFinite(created.getTime()))return '';
 const date=created.toLocaleDateString('it-IT',{timeZone:'Europe/Rome',day:'2-digit',month:'2-digit',year:'numeric'});
 const prefix=cartNumber?'N° '+esc(String(cartNumber))+' · ':'';
 return `<small style="display:block;margin-top:4px">${prefix}Creato il <time datetime="${created.toISOString()}">${date} alle ${washTime(created)}</time></small>`;
}
function washCartNumberMarkup(batch){
 const members=typeof washLoadMembers==='function'?washLoadMembers(batch):[batch];
 const numbers=members.map(b=>b.cart_number).filter(n=>Number(n)>0);
 const creation=members.map(b=>washCartCreationMarkup(b.created_at,members.length>1?b.cart_number:null)).join('');
 if(!numbers.length&&!creation)return '';
 return '<div class="wash-cart-number" style="padding:12px 16px;margin-bottom:12px;border-radius:12px;background:#213d75;color:white"><span style="display:block;font-size:14px;font-weight:700">'+(members.length>1?'CARRELLI':'CARRELLO')+'</span>'+
  (numbers.length?'<strong style="display:block;font-size:36px;line-height:1.2;overflow-wrap:anywhere">'+numbers.map(n=>'N° '+esc(String(n))).join(' · ')+'</strong>':'')+creation+
  '<div data-wash-running-label'+(batch.state==='running'?'':' hidden')+' style="margin-top:10px;padding:6px 10px;border-radius:6px;background:#fff0aa;color:#213d75;font-size:22px;font-weight:800;letter-spacing:1px">LAVAGGIO</div></div>';
}
function washFinishedMarkup(batch){
 if(batch.state!=='estimated')return '';
 return '<div role="status" style="border:2px solid #22824c;border-radius:10px;padding:10px 14px;background:#dff5e7;color:#12552e"><strong style="display:block;font-size:22px">FINE LAVAGGIO</strong><span>Durata prevista del ciclo raggiunta</span></div>';
}
const washCartNoteBadges=new Map();
const washCartNoteQueue=new Set();
let washCartNoteTimer;
function updateWashCartNoteBadge(id,hasNote,revision){
 if((washCartNoteBadges.get(id)?.revision??-1)>revision)return;
 washCartNoteBadges.set(id,{hasNote,revision,readAt:Date.now()});
 for(const control of document.querySelectorAll('[data-cart-note-badge]')){
  if(control.dataset.cart!==id)continue;
  control.querySelector('span').hidden=!hasNote;
  control.setAttribute('aria-label',hasNote?'Note carrello · 1 nota salvata':'Note carrello');
 }
}
function queueWashCartNoteBadge(id){
 if(Date.now()-(washCartNoteBadges.get(id)?.readAt??0)<15000)return;
 washCartNoteQueue.add(id);
 if(washCartNoteTimer)return;
 washCartNoteTimer=setTimeout(async()=>{
  washCartNoteTimer=null;
  const ids=[...washCartNoteQueue];
  washCartNoteQueue.clear();
  for(let offset=0;offset<ids.length;offset+=200){
   try{
    const {data,error}=await appSupabase.rpc('laundry_wash_cart_note_badges',{p_batches:ids.slice(offset,offset+200)});
    if(!error)for(const item of data||[])updateWashCartNoteBadge(item.batch_id,item.has_note,item.revision);
   }catch{/* Il pulsante resta disponibile anche se il badge non si aggiorna. */}
  }
 },50);
}
function washCartNoteButton(batch){
 if(!batch?.id)return '';
 const hasNote=washCartNoteBadges.get(batch.id)?.hasNote;
 queueWashCartNoteBadge(batch.id);
 return '<button type="button" class="btn secondary" style="position:relative" aria-label="'+
  (hasNote?'Note carrello · 1 nota salvata':'Note carrello')+'" onclick="openWashCartNote(this.dataset.cart)" data-cart="'+esc(batch.id)+'" data-cart-note-badge>Note carrello'+
  '<span aria-hidden="true"'+(hasNote?'':' hidden')+' style="position:absolute;top:-9px;right:-7px;min-width:20px;padding:1px 5px;border:2px solid white;border-radius:20px;background:#b81749;color:#fff;font-size:12px;font-weight:700;text-align:center">1</span></button>';
}
async function openWashCartNote(batchId){
 if(lotBusy())return notify('Attendi la registrazione in corso.');
 const modal=$('#modal');
 show('<h2>Note carrello</h2><form id="washCartNoteForm"><label>Nota condivisa<textarea name="note" rows="5" maxlength="2000" disabled></textarea></label><p role="status">Caricamento…</p><div class="tools"><button type="submit" class="btn" hidden>Salva nota</button><button type="button" class="btn secondary">Chiudi</button></div></form>');
 const form=$('#washCartNoteForm'),field=form.elements.note,status=form.querySelector('[role=status]'),saveButton=form.querySelector('[type=submit]');
 form.querySelector('[type=button]').onclick=()=>modal.close();
 const request=async payload=>{
  const {data,error}=await appSupabase.rpc('laundry_wash_cart_note',{p_batch:batchId,...payload});
  if(error)throw Error(error.message);
  return data;
 };
 try{
  const loaded=await request({});
  if(!form.isConnected||!modal.open)return;
  status.textContent='';
  updateWashCartNoteBadge(batchId,!!loaded.note,loaded.revision);
  field.value=loaded.note;
  field.disabled=false;
  field.readOnly=!userCan('lots_work');
  saveButton.hidden=field.readOnly;
  form.onsubmit=async event=>{
   event.preventDefault();
   if(saveButton.disabled||field.readOnly)return;
   saveButton.disabled=true;field.readOnly=true;
   try{
    const saved=await request({p_note:field.value,p_revision:loaded.revision});
    loaded.revision=saved.revision;
    field.value=saved.note;
    updateWashCartNoteBadge(batchId,!!saved.note,saved.revision);
    status.textContent='Nota condivisa salvata.';
   }catch(error){
    status.textContent=error.message.includes('CART_NOTE_CONFLICT')?'Un collega ha modificato la nota. Copia il tuo testo, poi riapri la nota per vedere la versione aggiornata.':error.message;
   }finally{saveButton.disabled=false;field.readOnly=false;}
  };
 }catch(error){status.textContent='Nota non disponibile. '+error.message;}
}
function washCard(b){let remaining=Math.max(0,Math.ceil((new Date(b.expected_end)-Date.now())/60000)),l=db.lots.find(l=>l.id===b.lot_id);return `<article class="wash-cart ${b.state}" data-wash-batch="${esc(b.id)}" data-wash-state="${esc(b.state)}">${washCartNumberMarkup(b)}${washFinishedMarkup(b)}${MachineLoadException.history(b.events)}<div><b>${esc(b.program_name)} · ${esc(b.machine_name)}</b>${washLotIdentity(b)}</div><strong>${b.quantity}/${b.capacity} prodotti</strong><p data-wash-timer>${washStatus(b)}${b.state==='running'?` · ${remaining} min · fine prevista ${washTime(b.expected_end)}`:''}</p>${['gathering','ready','blocked'].includes(b.state)&&userCan('production_execute')?`<button class="btn" onclick="washStartDialog('${b.id}')">${b.state==='blocked'?'Riavvia ciclo completo':b.quantity<b.capacity?'Avvia macchinata parziale':'Avvia macchinata'}</button>`:''}${b.state==='running'&&userCan('production_execute')?`<button class="btn secondary" onclick="washInterrupt('${b.id}')">Segnala interruzione</button>`:''}${washCartNoteButton(b)}</article>`}
function washLotCartGroups(batches){
 const pending=[],started=[];
 for(const b of washDistinctLoads(batches)){
  const members=washLoadMembers(b);
  (members.some(m=>m.started_at||m.archived_at||!['gathering','ready'].includes(m.state))?started:pending).push(b);
 }
 const newest=(a,b)=>Number(b.cart_number||0)-Number(a.cart_number||0)||String(b.created_at||'').localeCompare(String(a.created_at||''));
 return {pending:pending.sort(newest),started:started.sort(newest)};
}
function washArrangeLotCarts(){
 if(stage!=='Entrata')return;
 const scan=$('#scan'),panel=scan?.closest('.lot-workspace')||scan?.closest('.panel');if(!panel)return;
 const list=document.body.classList.contains('floor-mode')?$('#floorProducts'):panel.querySelector('.lot-products-section');
 const anchor=list||panel.querySelector('.office-entry-line')||scan.closest('.lot-work-section'),carts=$('#washCarts');
 if(carts&&anchor&&anchor.nextElementSibling!==carts)anchor.after(carts);
}
function washRender(){
 if(!current)return;const scan=$('#scan'),panel=scan?.closest('.panel');if(!panel)return;
 let root=$('#washCarts');if(!root){root=document.createElement('section');root.id='washCarts';root.className='lot-work-section';panel.append(root)}
 const batches=(washState?.batches||[]).filter(b=>b.lot_id===current.id),groups=washLotCartGroups(batches),entry=stage==='Entrata',o=washOptions().find(o=>o.key===washChoice);
 root.innerHTML='<h2>Carrelli e macchinate</h2>'+(washError?'<p class="notice">'+esc(washError)+' <button class="link" onclick="washRefresh()">Riprova</button></p>':'')+'<div class="wash-carts">'+[...groups.pending,...groups.started].map(washCard).join('')+'</div>'+(entry&&!batches.length?'<p>Nessun carrello da lavare. Scegli il percorso e scansiona i capi per prepararne uno.</p>':'');
 if(o)root.insertAdjacentHTML('beforeend','<p>'+esc(o.t.name)+' · '+esc(o.m.name)+' — capacità '+esc(MachineCapacity.summary(o.m))+' · ciclo '+(o.t.value?esc(o.t.value)+' min':'da definire')+'</p>');
 root.insertAdjacentHTML('beforeend','<p class="muted">Passando a un altro lotto, i carrelli parziali diventano pronti. Puoi preparare altri carrelli per una macchina occupata: restano in coda e l’avvio si sblocca quando termina il ciclo precedente. Il tempo parte da “Avvia macchinata”. La fine è stimata dal programma, senza sensore sulla macchina.</p>');
 washArrangeLotCarts();
 if(washState&&entry){const old=$('#entryProcessing');if(old&&document.activeElement!==old){const holder=old.closest('.tools');holder.outerHTML=entryProcessing()}}
}
// Notify entry operators too: permission to start machinery is checked separately.
const washNoticePending=new Map();
function washNoticeKey(id){return 'mycroclean.cart-ready.'+id}
function washNoticeWasSeen(id){try{return washNoticeSeen.has(id)||sessionStorage.getItem(washNoticeKey(id))==='1'}catch{return washNoticeSeen.has(id)}}
function washPopupReady(batchId,pair=washChoiceParts()){
 if(!batchId||!pair||stage!=='Entrata'||!current)return;
 washNoticePending.set(batchId,{lotId:current.id,pair});
 washShowReadyNotice();
}
function washShowReadyNotice(){
 if($('#modal')?.open)return;
 for(const [id,notice] of washNoticePending){
  washNoticePending.delete(id);
  if(stage!=='Entrata'||!current||current.archived||String(current.id)!==String(notice.lotId)||!userCan('lots_work')||washNoticeWasSeen(id))continue;
  const b=(washState?.batches||[]).find(b=>b.id===id&&String(b.lot_id)===String(current.id)&&b.program_id===notice.pair[0]&&b.machine_id===notice.pair[1]);
  if(!b||b.state!=='ready'||b.started_at||b.archived_at||b.load_group_id||!(Number(b.capacity)>0)||!(Number(b.quantity)>=Number(b.capacity)))continue;
  const canStart=washCanOperate(b),waiting=washQueueWaiting(b);
  washNoticeSeen.add(id);try{sessionStorage.setItem(washNoticeKey(id),'1')}catch{}
  show(`<h2>Il tuo carrello è pronto</h2>${washCartNumberMarkup(b)}<p><strong>${b.quantity}/${b.capacity} prodotti</strong> · ${esc(b.program_name)}</p><p>${esc(b.machine_name)} · ${esc(lotno(db.lots.find(l=>String(l.id)===String(b.lot_id))||{id:b.lot_id,date:new Date().toISOString()}))}</p>${waiting?'<p>Carrello completo, in coda: la macchina è occupata.</p>':!canStart?'<p>Carrello completo. Può essere avviato dall’operatore abilitato al lavaggio.</p>':''}<div class="tools">${canStart?`<button class="btn" ${waiting?'disabled':''} onclick="washQuickStart('${b.id}')">${waiting?'In coda · Macchina occupata':'Avvia macchinata'}</button>`:''}<button class="btn secondary" onclick="$('#modal').close();$('#scan')?.focus({preventScroll:true})">Continua le scansioni</button></div>`);
  return;
 }
}
// Preserve a ready notification if a product dialog was still open at the threshold.
document.addEventListener('close',event=>{if(event.target.id==='modal')setTimeout(washShowReadyNotice,0)},true);
function washStartPrograms(batch){
 return washPrograms().filter(t=>t.machineKind===batch.machine_kind&&Number(t.value)>0&&
  (batch.machine_kind!=='water'||washState.admin===true||(washState.myStations||[]).includes(t.station))&&
  washState.links.some(l=>l.program_id===t.id&&ensureProcessing().some(p=>p.id===l.processing_id&&p.active&&p.wash)));
}
function washStartMachines(batch,program){
 return !batch||!program||washLoadQuantity(batch)<=0?[]:washState.machines.filter(m=>m.kind===program.machineKind&&(!program.machineId||m.id===program.machineId)&&m.active!==false&&MachineCapacity.forBatches(m,washLoadMembers(batch))>0&&!washMachineBusy(m.id,batch.id)&&!(washState.tickets||[]).some(t=>t.machineId===m.id&&t.blocking&&t.status!=='closed'));
}
function washStartDuration(){
 const id=$('#washStartProgram')?.value,t=(washState?.types||[]).find(t=>t.id===id);
 const el=$('#washStartDuration');if(el)el.textContent=t?(washCartProgramIssue(t)||'Durata del ciclo: '+t.value+' minuti.'):'Scegli un programma con durata definita.';
 const select=$('#washStartMachine');if(!select)return;
 const batch=washState.batches.find(b=>b.id===select.dataset.batchId),machines=washStartMachines(batch,t),value=select.value;
 select.innerHTML=machines.length?machines.map(m=>`<option value="${esc(m.id)}" ${m.id===value?'selected':''}>${esc(m.name)} · ${MachineCapacity.forBatches(m,washLoadMembers(batch))} capi per questo carico</option>`).join(''):'<option value="">Nessuna macchina disponibile per questo programma</option>';
 select.dispatchEvent(new Event('change',{bubbles:true}));
 const button=$('#washStartButton');if(button)button.disabled=washBusy||!machines.length||!t||!washStartPrograms(batch).some(p=>p.id===t.id);washStartCapacity();
}
function washStartCapacity(){const select=$('#washStartMachine'),b=washState?.batches.find(b=>b.id===select?.dataset.batchId),m=washState?.machines.find(m=>m.id===select?.value);MachineLoadException.update('washStart',m&&b?MachineCapacity.forBatches(m,washLoadMembers(b)):0,b?washLoadQuantity(b):0,'washStartButton','Avvia macchina')}
function washStartDialog(id){
 const b=washState?.batches.find(b=>b.id===id);if(!b)return;
 const programs=washPrograms().filter(t=>t.machineKind===b.machine_kind),machines=washState.machines.filter(m=>m.kind===b.machine_kind&&m.active!==false&&MachineCapacity.forBatches(m,washLoadMembers(b))>0&&!washMachineBusy(m.id,id)&&!(washState.tickets||[]).some(t=>t.machineId===m.id&&t.blocking&&t.status!=='closed'));
 const waterView=window.floor?.active&&floor.screen==='water';
 show(`<h2>${b.state==='blocked'?'Riavvia':'Avvia'} macchina</h2>${washCartNumberMarkup(b)}${waterView?WaterStart.summary(b):`<p>${washLoadQuantity(b)} prodotti${b.load_group_id?' · Tutti i lotti del carico unificato':''}</p>`}
 <label style="display:grid;gap:8px">Macchina<select id="washStartMachine" data-batch-id="${esc(id)}" onchange="washStartCapacity()">${machines.length?'':'<option value="">Nessuna macchina disponibile</option>'}${machines.map(m=>`<option value="${esc(m.id)}" ${m.id===b.machine_id?'selected':''}>${esc(m.name)} · ${MachineCapacity.forBatches(m,washLoadMembers(b))} capi per questo carico</option>`).join('')}</select></label>
 <label style="display:grid;gap:8px;margin-top:16px">Programma di lavaggio<select id="washStartProgram" data-native-select onchange="washStartDuration()">${programs.length?'':'<option value="">Nessun programma disponibile</option>'}${programs.map(t=>`<option value="${esc(t.id)}" ${t.id===b.program_id?'selected':''} ${washCartProgramIssue(t)?'disabled':''}>${esc(t.name)} · ${Number(t.value)>0?esc(String(t.value))+' min':'Durata da definire'}${washCartProgramIssue(t)?' · '+esc(washCartProgramIssue(t)):''}</option>`).join('')}</select></label>
 ${MachineLoadException.markup('washStart')}<p id="washStartDuration"></p><p>Sono disponibili i programmi compatibili con il tipo di macchina e le tue abilitazioni. Premi Avvia quando la macchina parte realmente. ${b.state==='blocked'?'Il ciclo ripartirà con l’intera durata del programma scelto.':''}</p>
 <div class="tools"><button id="washStartButton" class="btn" ${machines.length&&programs.length?'':'disabled'} onclick="washStart('${id}')">Avvia macchina</button><button class="btn secondary" onclick="$('#modal').close()">Annulla</button></div>`);
 washStartDuration();
}
async function washStart(id,machineId){
 const b=washState?.batches.find(b=>b.id===id);if(!b)return;
 const programId=machineId?b.program_id:$('#washStartProgram')?.value;
 machineId=machineId||$('#washStartMachine')?.value;
 if(!programId||!washStartPrograms(b).some(t=>t.id===programId))return notify('Scegli un programma compatibile con durata definita.');
 if(!machineId||!washStartMachines(b,washStartPrograms(b).find(t=>t.id===programId)).some(m=>m.id===machineId))return notify('Macchina non disponibile. Aggiorna e scegli una macchina libera.');
 if(washBusy||lotBusy())return notify('Attendi le scansioni in corso.');
 let exception;try{const m=washState.machines.find(m=>m.id===machineId);exception=MachineLoadException.payload('washStart',MachineCapacity.forBatches(m,washLoadMembers(b)),washLoadQuantity(b))}catch(e){return notify(e.message)}
 washBusy=true;let button=$('#washStartButton');if(button)button.disabled=true;
 try{await cloudFlush();await washRpc('start',{batchId:id,machineId,programId,lotId:b.lot_id,...exception});$('#modal').close();await washRefresh();notify('Macchinata avviata con il programma scelto. Il conteggio è condiviso con gli altri operatori.')}
 catch(e){notify(washMessage(e));if(button)button.disabled=false}finally{washBusy=false}
}
async function washInterrupt(id){if(washBusy)return;washBusy=true;try{await cloudFlush();await washRpc('interrupt',{batchId:id,lotId:current?.id});await washRefresh();notify('Ciclo interrotto: la fine automatica è sospesa.')}catch(e){notify(washMessage(e))}finally{washBusy=false}}
async function washFinishEntry(){if(!lotMutationAllowed()||washBusy)return;washBusy=true;try{await cloudFlush();await washRpc('finish',{lotId:current.id});washRender()}catch(e){notify(washMessage(e))}finally{washBusy=false}}
function washLinkDialog(){if(!userCan('production_manage'))return;let programs=washPrograms(),ps=ensureProcessing().filter(p=>p.active&&p.wash);show(`<h2>Collega programmi e lavaggi</h2><p>Una sola volta per programma. Capacità e durata si modificano in Produzione → Macchine / Tempi lavorazioni.</p><form onsubmit="washSaveLink(event)"><label class="wide">Programma<select name="programId" required>${programs.map(t=>`<option value="${esc(t.id)}">${esc(t.name)}${washState.links.some(l=>l.program_id===t.id)?' · Collegato':''}</option>`).join('')}</select></label><label class="wide">Lavorazione registrata in entrata<select name="processingId" required>${ps.map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></label><div class="wide"><button class="btn">Salva collegamento</button> <button type="button" class="btn secondary" onclick="$('#modal').close()">Annulla</button></div></form><p>Se manca una lavorazione, aggiungila nella tabella Lavorazioni.</p>`)}
async function washSaveLink(e){e.preventDefault();let button=e.submitter;button.disabled=true;try{await washRpc('link',Object.fromEntries(new FormData(e.target)));$('#modal').close();if(current)detail();notify('Collegamento salvato.')}catch(err){notify(washMessage(err));button.disabled=false}}
const pDrawBeforeWashBatches=pDraw;pDraw=function(){pDrawBeforeWashBatches();if(page==='Produzione'&&!current&&['board','mine','machines'].includes(prodTab)){let el=document.createElement('section');el.id='productionWashCarts';el.innerHTML='<h2>Carrelli e macchinate dall’entrata</h2><div class="wash-carts">'+washDistinctLoads((washState?.batches||[]).filter(b=>b.state!=='estimated')).sort(cartDeliveryOrder).map(washCard).join('')+'</div>';$('#prodBody')?.prepend(el)}};
const pLoadBeforeWashBatches=pLoad;pLoad=async function(){await washRpc('read');await pLoadBeforeWashBatches()};
const styleWash=document.createElement('style');styleWash.textContent='.wash-carts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:12px}.wash-cart{border:1px solid #dce3f1;border-left:5px solid #315caa;border-radius:12px;padding:16px;background:white;overflow-wrap:anywhere}.wash-cart.ready{border-left-color:#d00078;background:#fff5fb}.wash-cart.estimated{border-left-color:#36866c}.wash-cart.blocked{border-left-color:#c73c32}.wash-cart small{display:block;margin:6px 0;color:#71809b}.wash-cart .btn{max-width:100%;white-space:normal}#washCarts h2{font-size:18px;margin-top:0}#washCarts p{font-size:13px}#entryProcessing{max-width:100%;width:100%}@media(max-width:760px){.wash-carts{grid-template-columns:1fr}.wash-cart .btn{width:100%}}';document.head.appendChild(styleWash);
// Background polling must not replace the page, selectors or open activity details.
let washPollBusy=false;
async function washPoll(){
 // Fold/exit scans validate on the server; background machine reads must not contend with saves.
 if(current&&['Uscita','Lavorazione'].includes(stage))return;

 if(washPollBusy||washBusy||washLoading||!cloudUser||lotBusy()||cloudBusy||cloudQueue.length||$('#modal').open||document.hidden||!(current||page==='Produzione'))return;
 washPollBusy=true;
 try{
  const before=JSON.stringify(washState?.batches||[]),lotId=current?.id,view=page;
  await washRpc('read',{lotId});
  if(current?.id!==lotId||page!==view)return;
  washSyncChoices();
  for(const card of document.querySelectorAll('[data-wash-batch]')){
   const batch=washState.batches.find(b=>b.id===card.dataset.washBatch),timer=card.querySelector('[data-wash-timer]');
   const runningLabel=card.querySelector('[data-wash-running-label]');
   if(runningLabel)runningLabel.hidden=batch?.state!=='running';
   if(!batch||!timer)continue;
   const minutes=Math.max(0,Math.ceil((new Date(batch.expected_end)-Date.now())/60000));
   timer.textContent=washStatus(batch)+(batch.state==='running'?' · '+minutes+' min · fine prevista '+washTime(batch.expected_end):'');
   if(card.dataset.washState!==batch.state||card.dataset.queueBusy!==String(washQueueWaiting(batch))||washQueueWaiting(batch))cloudUpdatesAvailable();
  }
  if(before!==JSON.stringify(washState.batches)&&!$('#washUpdates')){
   const host=$('#washCarts')||$('#productionWashCarts');
   if(host){const message=document.createElement('div');message.id='washUpdates';message.className='notice';message.innerHTML='Carrelli aggiornati. <button class="link" onclick="washApplyUpdates()">Mostra aggiornamenti</button>';host.append(message)}
  }
 }catch(e){washError=washMessage(e)}finally{washPollBusy=false}
}
async function washApplyUpdates(){const y=scrollY;if(current)await washRefresh();else await productionView();$('#washUpdates')?.remove();scrollTo(0,y)}
setInterval(()=>{void washPoll()},15000);
// Feed live machine occupancy to the existing finite-capacity planner.
const planBeforeWashBatches=PC.plan;
PC.plan=function(state,first,days=7,...rest){let reservations=[];for(let b of washState?.batches||[]){if(!['running','blocked'].includes(b.state))continue;let start=new Date(b.started_at),end=new Date(b.expected_end),startDay=start.toLocaleDateString('sv-SE',{timeZone:'Europe/Rome'}),endDay=end.toLocaleDateString('sv-SE',{timeZone:'Europe/Rome'});for(let i=0;i<days;i++){let date=PC.dateAdd(first,i);if(date<startDay||(b.state==='running'&&date>endDay))continue;let minute=x=>{let text=x.toLocaleTimeString('it-IT',{timeZone:'Europe/Rome',hour:'2-digit',minute:'2-digit'});return PC.minute(text)};reservations.push({machineId:b.machine_id,date,start:date===startDay?minute(start):0,end:b.state==='blocked'||date<endDay?1440:minute(end)+1})}}return planBeforeWashBatches({...state,machineReservations:reservations},first,days,...rest)};
const pErrorBeforeWashBatches=pError;pError=function(e){return e.message==='WASH_BATCH_IN_PROGRESS'?washMessage(e):pErrorBeforeWashBatches(e)};

// Change only the options: keep the scan field, page and scroll position intact.
function washSyncChoices(){
 const select=document.getElementById('entryProcessing');if(!select||stage!=='Entrata')return;
 if(washChoice.includes('|')&&!washOptions().some(o=>o.key===washChoice)){
  washChoice='';chosenProcessing='';
 }
 const holder=document.createElement('div');holder.innerHTML=entryProcessing();
 const next=holder.querySelector('select');
 if(next&&select.innerHTML!==next.innerHTML){select.innerHTML=next.innerHTML;select.value=washChoice;}
}

const washCardBeforeCorrections=washCard;
washCard=function(b){
 let html=washCardBeforeCorrections(b);
 if(b.state==='estimated')return html;
 let actions='';
 if(b.state==='running' && washCanOperate(b) && userCan('production_execute'))actions+=machineEndButton('wash',b,'Ferma · lavaggio terminato');
 if(['running','blocked'].includes(b.state)&&userCan('production_execute'))actions+=`<button class="btn secondary" onclick="washCorrectionDialog('${b.id}','reset_batch')">Annulla avvio e riprendi le scansioni</button>`;
 if(cloudUser?.role==='admin')actions+=`<button class="link" onclick="washCorrectionDialog('${b.id}','delete_batch')">Elimina macchinata</button>`;
 return html.replace('</article>',`<div class="tools">${actions}</div></article>`);
};
function washCorrectionDialog(id,action){
 const b=washState?.batches.find(x=>x.id===id);if(!b)return;
 if(action==='delete_batch'&&cloudUser?.role!=='admin')return;
 show(`<h2>${action==='delete_batch'?'Elimina macchinata':'Annulla avvio e riprendi le scansioni'}</h2><p>${esc(b.program_name)} · ${esc(b.machine_name)} · ${b.quantity} prodotti</p><p>La macchina fisica va fermata dalla pulsantiera. Il gestionale annulla il conteggio e riporta i prodotti nel carrello, conservando le scansioni del lotto. ${action==='delete_batch'?'La macchinata viene eliminata e sostituita da un carrello da preparare.':''}</p><p>Il prossimo avvio farà ripartire l’intera durata del programma.</p><div class="tools"><button class="btn" id="washCorrectionButton" onclick="washCorrect('${id}','${action}')">Conferma · macchina ferma</button><button class="btn secondary" onclick="$('#modal').close()">Annulla</button></div>`);
}
async function washCorrect(id,action){
 if(washBusy||lotBusy())return notify('Attendi le scansioni in corso.');
 const batch=washState?.batches.find(b=>b.id===id);if(!batch)return;
 washBusy=true;const button=$('#washCorrectionButton');if(button)button.disabled=true;
 try{
  await cloudFlush();await washRpc(action,{batchId:id,lotId:batch.lot_id});
  $('#modal').close();
  if(current){washChoice=washKey(batch.program_id,batch.machine_id);await washRefresh();$('#scan')?.focus()}
  else if(page==='Produzione')await productionView();
  notify('Prodotti conservati nel carrello. Puoi riprendere le scansioni.');
 }catch(e){notify(washMessage(e));if(button)button.disabled=false}finally{washBusy=false}
}


// Queueing is preparation, not a reservation or an automatic physical start.
// The server serializes start operations and rejects overlapping machine cycles.
function washQueueWaiting(batch){
 return ['gathering','ready'].includes(batch.state)&&washMachineBusy(batch.machine_id,batch.id);
}
const washCardBeforeQueue=washCard;
washCard=function(batch){
 let html=washCardBeforeQueue(batch),waiting=washQueueWaiting(batch);
 html=html.replace('data-wash-batch=', 'data-queue-busy="'+String(waiting)+'" data-wash-batch=');
 if(waiting){
  html=html.replace(/<button class="btn" onclick="washStartDialog\('[^']+'\)">[^<]*<\/button>/,
   '<button class="btn secondary" disabled>In coda · Macchina occupata</button>');
  const active=washState.batches.find(b=>b.machine_id===batch.machine_id&&b.id!==batch.id&&['running','blocked'].includes(b.state));
  const info=(washOccupiedLabel(batch)?esc(washOccupiedLabel(batch))+'<br>':'')+(active?.state==='running'?'Fine prevista '+washTime(active.expected_end)+'. Il pulsante di avvio si abilita al termine.':'Ciclo interrotto: la macchina resta occupata fino alla risoluzione.');
  html=html.replace('<p data-wash-timer>','<p class="muted" data-queue-info>'+info+'</p><p data-wash-timer>');
 }
 return html;
};


// Water-department skill controls machine start as well as the existing execute permission.
function washCanOperate(batch){
 if(!userCan('production_execute'))return false;
 if(batch?.machine_kind!=='water')return true;
 const program=(washState?.types||[]).find(t=>t.id===batch.program_id);
 return !!program&&(washState?.admin===true||(washState?.myStations||[]).includes(program.station));
}
function washSkillMessage(){return 'Avvio riservato agli operatori abilitati a Reparto Acqua con permesso di eseguire la produzione.'}
const washCardBeforeSkills=washCard;washCard=function(batch){let html=washCardBeforeSkills(batch);if(!washCanOperate(batch))html=html.replace(/<button\b[^>]*onclick="(?:washStartDialog|washInterrupt)\([^\"]*"[^>]*>[^<]*<\/button>/g,'<p class="muted">'+washSkillMessage()+'</p>');return html};
const washStartDialogBeforeSkills=washStartDialog;washStartDialog=function(id){const b=washState?.batches.find(x=>x.id===id);if(!washCanOperate(b))return notify(washSkillMessage());return washStartDialogBeforeSkills(id)};
const washStartBeforeSkills=washStart;washStart=async function(id,machineId){const b=washState?.batches.find(x=>x.id===id);if(!washCanOperate(b))return notify(washSkillMessage());return washStartBeforeSkills(id,machineId)};
const washMessageBeforeSkills=washMessage;washMessage=function(e){return String(e.message||e).includes('STATION_SKILL_REQUIRED')?washSkillMessage():washMessageBeforeSkills(e)};

// The selected cart already contains its program and machine. Start it atomically,
// directly from gathering/ready; the server still checks skills, capacity and faults.
const washCardBeforeDirectStart=washCard;
washCard=function(b){let html=washCardBeforeDirectStart(b);if(['gathering','ready'].includes(b.state)&&washCanOperate(b)&&!washQueueWaiting(b)){
 html=html.replace(/onclick="washStartDialog\('[^']+'\)"/,`onclick="washQuickStart('${b.id}')"`);
 html=html.replace('</article>',`<p class="muted">Con Avvia scegli macchina e programma, poi confermi la partenza del timer.</p><button class="link" onclick="washStartDialog('${b.id}')">Scegli un’altra macchina</button></article>`);
}return html};
async function washQuickStart(id){const b=washState?.batches.find(x=>x.id===id);if(!b||!['gathering','ready'].includes(b.state))return;if(!washCanOperate(b))return notify(washSkillMessage());if(washBusy||lotBusy())return notify('Attendi le scansioni in corso.');return washStartDialog(id)}

const washIdentityStyle=document.createElement('style');washIdentityStyle.textContent='.wash-lot-identity{margin:8px 0;padding:8px 0;border-top:1px solid #e2e8f1}.wash-lot-identity>b{font-size:15px;color:#193d68}.wash-lot-identity small{margin:3px 0;color:#536784;line-height:1.4}';document.head.append(washIdentityStyle);

function machineEndButton(phase,cycle,label){
 return `<button class="btn" onclick="endMachineCycle('${phase}','${esc(cycle.id)}','${esc(cycle.started_at)}')">${label}</button>`;
}
async function endMachineCycle(phase,id,start){
 if(washBusy||dryBusy||lotBusy())return notify('Attendi il completamento della registrazione.');
 const washing=phase==='wash';
 if(!confirm(washing?'Confermi che la macchinata è finita? Tutti i carrelli della macchinata passeranno alla fase successiva.':'Confermi che l’asciugatura è finita? I capi saranno disponibili per la piegatura.'))return;
 washBusy=dryBusy=true;
 try{
  await cloudFlush();
  const {error}=await appSupabase.rpc('laundry_end_machine_cycle',{phase,cycle_id:id,cycle_start:start});
  if(error)throw Error(washMessage(error));
  await washRefresh();
  await dryRefresh();
  await dryAfterChange();
  notify(washing?'Lavaggio terminato. Carrello disponibile per la fase successiva.':'Asciugatura terminata. Puoi iniziare la piegatura.');
 }catch(e){notify(e.message)}finally{washBusy=dryBusy=false}
}

// Apply the chosen entry route atomically to the selected garments.
async function washUpdateSelectedRoute(explicitCodes,explicitChoice,expectedLotId,onError){
 const fail=message=>{notify(message);if(typeof onError==='function')onError(message);return false};
 if(!lotMutationAllowed())return fail('Non puoi modificare questo lotto: verifica le abilitazioni e che non sia archiviato.');
 if(washBusy)return fail('Attendi la registrazione in corso, poi riprova.');
 const lotId=current?.id,codes=Array.isArray(explicitCodes)?[...new Set(explicitCodes)]:selected(),choice=explicitChoice??washChoice;
 if(expectedLotId!=null&&lotId!==expectedLotId)return fail('Schermata cambiata: percorso non aggiornato.');
 if(stage!=='Entrata'||!lotId)return fail('Apri la fase Entrata del lotto per cambiare il percorso dei prodotti selezionati.');
 if(!codes.length)return fail('Seleziona i capi da aggiornare oppure premi Seleziona tutto il lotto.');
 if(!choice)return fail('Scegli il nuovo percorso prima di aggiornare.');
 const option=washOptions().find(o=>o.key===choice);
 const plain=choice.startsWith('plain:')&&ensureProcessing().find(p=>p.id===choice.slice(6)&&p.active&&!p.wash);
 if(!option&&!plain)return fail('Percorso non disponibile: ricarica l’elenco e scegli di nuovo.');
 washBusy=true;
 try{
  await cloudFlush();
  if(current?.id!==lotId||stage!=='Entrata')throw Error('Schermata cambiata: percorso non aggiornato.');
  // The revision covers the entire application, including unrelated background work.
  // Rebase only when the selected rows are unchanged; never retry an uncertain write.
  const stable=value=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
  const expected=new Map(codes.map(code=>[code,stable(current.rows.find(r=>r.code===code))]));
  let result;
  for(let attempt=0;attempt<3;attempt++){
   const snapshot=await cloudRequest(),lot=snapshot.db.lots.find(l=>l.id===lotId);
   if(current?.id!==lotId||stage!=='Entrata')throw Error('Schermata cambiata: percorso non aggiornato.');
   if(!lot||lot.archived)throw Error('Il lotto non è più modificabile.');
   for(const code of codes){
    const row=lot.rows.find(r=>r.code===code);
    if(!row||expected.get(code)===undefined)throw Error('PRODUCT_NOT_IN_LOT');
    if(stable(row)!==expected.get(code))throw Error('ROUTE_SELECTION_CHANGED');
   }
   const payload={lotId,codes,revision:snapshot.revision,...(option?{programId:option.t.id,machineId:option.m.id}:{processingId:plain.id})};
   try{result=await washRpc('update_route',payload);break}
   catch(e){if(e.message!=='ROUTE_CONFLICT'||attempt===2)throw e}
  }
  cloudAccept(result,false);
  notify(result.routeUpdated+' capi aggiornati al percorso '+(plain?.name||option.t.name)+'.');
  try{await washRpc('read',{lotId})}catch(e){washError='Percorso salvato. Ricarica l’elenco dei carrelli.'}
  detail();
  return true;
 }catch(e){
  return fail(({ROUTE_CONFLICT:'Il gestionale si sta aggiornando. Nessun percorso modificato: riprova tra pochi secondi.',ROUTE_SELECTION_CHANGED:'I dati dei prodotti selezionati sono cambiati. Ricarica il lotto e verifica la selezione prima di riprovare.',ROUTE_ALREADY_STARTED:'Nessun capo aggiornato: nella selezione ci sono capi già avviati, lavorati o usciti. Seleziona solo quelli ancora in entrata.',SELECT_PRODUCTS:'Seleziona almeno un capo.',PRODUCT_NOT_IN_LOT:'La selezione non è più valida. Ricarica il lotto.'})[e.message]||washMessage(e));
 }finally{washBusy=false;washRender()}
}

// Edit a pending cart without starting a machine or replacing its identity.
let washProgramEdit=null;
function washCanChangeProgram(b){
 return !!b&&['gathering','ready'].includes(b.state)&&!b.started_at&&!b.archived_at&&!b.load_group_id&&washCanOperate(b);
}
const washCardBeforeProgramChange=washCard;
washCard=function(b){
 const html=washCardBeforeProgramChange(b);
 return washCanChangeProgram(b)?html.replace('</article>',`<button class="btn secondary" onclick="washChangeProgramDialog('${b.id}')">Cambia programma</button></article>`):html;
};
function washCartPrograms(){
 return washPrograms();
}
function washCartProgramIssue(t){
 if(!t)return 'Programma non disponibile';
 if(!(Number(t.value)>0))return 'Imposta la durata in Programmi e macchine';
 if(t.machineKind==='water'&&washState.admin!==true&&!(washState.myStations||[]).includes(t.station))return 'Abilitazione alla postazione richiesta';
 if(!(washState.links||[]).some(l=>l.program_id===t.id&&ensureProcessing().some(p=>p.id===l.processing_id&&p.active&&p.wash)))return 'Collegamento alla lavorazione da configurare';
 return '';
}
function washChangeProgramOptions(initial=false){
 const select=$('#washChangeProgram');if(!select)return;
 const kind=$('#washChangeKind')?.value||'',previous=initial?washProgramEdit?.expectedProgramId:select.value;
 const kinds={water:'Lavaggio ad acqua',decon:'Decontaminazione',dry:'Lavaggio a secco'},programs=washCartPrograms();
 select.innerHTML='<option value="">Scegli il programma…</option>'+Object.entries(kinds).filter(([id])=>!kind||kind===id).map(([id,label])=>{
  const list=programs.filter(t=>t.machineKind===id);
  return list.length?`<optgroup label="${esc(label)}">${list.map(t=>{const issue=washCartProgramIssue(t);return `<option value="${esc(t.id)}" ${issue?'disabled':''}>${esc(t.name)} · ${Number(t.value)>0?esc(String(t.value))+' min':'Durata da definire'}${issue?' · '+esc(issue):''}</option>`}).join('')}</optgroup>`:'';
 }).join('');
 select.value=programs.some(t=>t.id===previous&&(!kind||t.machineKind===kind)&&!washCartProgramIssue(t))?previous:'';
 const count=programs.filter(t=>!kind||t.machineKind===kind).length;
 if($('#washChangeProgramCount'))$('#washChangeProgramCount').textContent=count+' programmi attivi'+(kind?' · '+kinds[kind]:' · Tutti i tipi')+'. Le voci non selezionabili indicano cosa manca.';
 washChangeProgramMachines(initial);
}
function washCartProgramMachines(programId){
 const t=washCartPrograms().find(t=>t.id===programId);
 return t&&!washCartProgramIssue(t)?(washState.machines||[]).filter(m=>m.active!==false&&m.kind===t.machineKind&&(!t.machineId||m.id===t.machineId)):[];
}
function washChangeProgramDialog(id){
 const b=washState?.batches.find(x=>x.id===id);
 if(!washCanChangeProgram(b))return notify('Puoi cambiare il programma solo su un carrello ancora da avviare e con le abilitazioni richieste.');
 if(washBusy||lotBusy())return notify('Attendi le scansioni in corso.');
 const kinds={water:'Lavaggio ad acqua',decon:'Decontaminazione',dry:'Lavaggio a secco'},kind=washCartPrograms().find(t=>t.id===b.program_id)?.machineKind||b.machine_kind;
 washProgramEdit={batchId:id,lotId:b.lot_id,expectedProgramId:b.program_id,expectedMachineId:b.machine_id,expectedQuantity:Number(b.quantity),expectedEvents:(b.events||[]).length};
 show(`<h2>Cambia programma e macchina</h2>${washCartNumberMarkup(b)}
 <p>${esc(b.machine_name)} · ${b.quantity} capi</p><p>Programma attuale: <strong>${esc(b.program_name)}</strong></p>
 <label style="display:grid;gap:8px">Tipo di lavaggio<select id="washChangeKind" data-native-select aria-label="Tipo di lavaggio" onchange="washChangeProgramOptions()">${Object.entries(kinds).map(([id,label])=>`<option value="${id}" ${id===kind?'selected':''}>${esc(label)}</option>`).join('')}<option value="">Tutti i tipi · cambia percorso</option></select></label>
 <label style="display:grid;gap:8px;margin-top:12px">Nuovo programma<select id="washChangeProgram" data-native-select aria-label="Nuovo programma di lavaggio" onchange="washChangeProgramMachines()"></select></label>
 <p id="washChangeProgramCount" class="muted"></p>
 <label style="display:grid;gap:8px;margin-top:12px">Macchina di destinazione<select id="washChangeMachine" data-native-select aria-label="Macchina di destinazione" onchange="washChangeProgramPreview()"></select></label>
 <p id="washChangeProgramPreview"></p><p>La modifica si applica a tutti i capi di questo carrello. Il numero del carrello resta invariato. Il lavaggio partirà solo quando premi Avvia macchina.</p>
 <p id="washChangeProgramStatus" role="status"></p><div class="tools"><button class="btn" id="washChangeProgramSave" onclick="washSaveCartProgram()">Salva programma</button><button class="btn secondary" id="washChangeProgramCancel" onclick="washProgramEdit=null;$('#modal').close()">Annulla</button></div>`);
 washChangeProgramOptions(true);
}
function washChangeProgramMachines(initial=false){
 const select=$('#washChangeMachine');if(!select)return;
 const previous=initial?washProgramEdit?.expectedMachineId:select.value,b=washState?.batches.find(x=>x.id===washProgramEdit?.batchId);
 const machines=washCartProgramMachines($('#washChangeProgram')?.value);
 select.innerHTML='<option value="">Scegli la macchina…</option>'+machines.map(m=>{const cap=MachineCapacity.forBatches(m,[b]),fits=cap>=Number(b?.quantity)&&cap>0;return `<option value="${esc(m.id)}" ${fits?'':'disabled'}>${esc(m.name)} · ${cap||'Capacità da definire'} capi${fits?'':' · Capacità insufficiente'}</option>`}).join('');
 select.value=machines.some(m=>m.id===previous&&MachineCapacity.forBatches(m,[b])>=Number(b?.quantity))?previous:'';
 washChangeProgramPreview();
}
function washChangeProgramPreview(){
 const t=washCartPrograms().find(t=>t.id===$('#washChangeProgram')?.value),m=washCartProgramMachines(t?.id).find(m=>m.id===$('#washChangeMachine')?.value),b=washState?.batches.find(x=>x.id===washProgramEdit?.batchId);
 const unchanged=t?.id===washProgramEdit?.expectedProgramId&&m?.id===washProgramEdit?.expectedMachineId;
 const fits=!!m&&MachineCapacity.forBatches(m,[b])>=Number(b?.quantity)&&Number(b?.quantity)>0;
 if($('#washChangeProgramPreview'))$('#washChangeProgramPreview').textContent=!t?'Scegli un programma di lavaggio.':!m?'Scegli la macchina di destinazione per questo programma.':!fits?'La macchina scelta non può contenere tutti i capi del carrello.':unchanged?'Seleziona un programma o una macchina diversi per abilitare Salva programma.':'Programma scelto: '+t.name+' · '+m.name+' · Durata: '+t.value+' minuti.';
 if($('#washChangeProgramSave'))$('#washChangeProgramSave').disabled=!t||!m||!fits||unchanged;
}
async function washSaveCartProgram(){
 if(washBusy||lotBusy())return notify('Attendi le scansioni in corso.');
 const edit=washProgramEdit,b=washState?.batches.find(x=>x.id===edit?.batchId),programId=$('#washChangeProgram')?.value,machineId=$('#washChangeMachine')?.value;
 if(!edit||!washCanChangeProgram(b))return notify('Carrello non più modificabile. Aggiorna la schermata.');
 const machine=washCartProgramMachines(programId).find(m=>m.id===machineId);
 if(!machine||MachineCapacity.forBatches(machine,[b])<Number(b.quantity)||(programId===edit.expectedProgramId&&machineId===edit.expectedMachineId))return notify('Scegli un programma e una macchina compatibili con i capi del carrello.');
 washBusy=true;
 const button=$('#washChangeProgramSave'),cancel=$('#washChangeProgramCancel'),status=$('#washChangeProgramStatus'),program=$('#washChangeProgram'),destination=$('#washChangeMachine'),kind=$('#washChangeKind');
 if(kind)kind.disabled=true;if(button)button.disabled=true;if(cancel)cancel.disabled=true;if(program)program.disabled=true;if(destination)destination.disabled=true;if(status)status.textContent='Salvataggio in corso…';
 try{
  await cloudFlush();await washRpc('change_program',{...edit,programId,machineId});
  if(current?.id===edit.lotId&&washChoice===washKey(edit.expectedProgramId,edit.expectedMachineId))washChoice=washKey(programId,machineId);
  washProgramEdit=null;$('#modal').close();
  try{
   await washRefresh();
   const saved=washState?.batches.find(x=>x.id===edit.batchId);
   if(washError||saved?.program_id!==programId||saved?.machine_id!==machineId)throw Error('Refresh required');
   if(window.floor?.active&&['machines','water','work'].includes(floor.screen))floor.draw();
   else if(!current&&page==='Produzione')await productionView();
  }catch(e){notify('Programma e macchina salvati. Aggiorna la schermata per visualizzarli.');return}
  notify('Programma e macchina aggiornati per tutti i capi del carrello. Lavaggio non ancora avviato.');
 }catch(e){
  const message=String(e.message||e).includes('CART_PROGRAM_ALREADY_STARTED')?'Il carrello è già stato avviato o archiviato. Programma non modificato.':String(e.message||e).includes('CARTS_CHANGED_REFRESH')?'Il carrello è cambiato durante la modifica. Chiudi, aggiorna e riprova.':washMessage(e);
  if(status)status.textContent=message;if(button)button.disabled=false;notify(message);
 }finally{washBusy=false;if(kind)kind.disabled=false;if(cancel)cancel.disabled=false;if(program)program.disabled=false;if(destination)destination.disabled=false}
}
