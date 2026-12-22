/* Drying after water-wash carts. The server decides who may start and when folding unlocks. */
let dryState=null,dryBusy=false,dryError='';
const dryMessages={DRYING_REQUIRED:'Asciugatura da completare: avviala dalla postazione lavaggio ad acqua e attendi la fine prevista.',DRYING_NOT_REQUIRED:'Questo carrello non richiede asciugatura: passa direttamente alla piegatura.',DRYING_ALREADY_DONE:'Asciugatura già terminata: il carrello è da piegare.',INVALID_DRY_PROGRAM:'Scegli un programma di asciugatura attivo (Programmi e macchine, tipo Asciugatura).',INVALID_DRY_MACHINE:'Scegli un essiccatoio attivo.',STATION_SKILL_REQUIRED:'Non sei abilitato alla postazione di questo programma di asciugatura. L’abilitazione si imposta in Produzione → Operatori e turni.',STATION_INACTIVE:'La postazione del programma di asciugatura è disattivata.'};
const washMessageBeforeDrying=washMessage;washMessage=function(e){return dryMessages[e?.message]||washMessageBeforeDrying(e)};
async function dryRpc(action,payload={}){let {data,error}=await authRpcResult(()=>appSupabase.rpc('laundry_dry_cycles',{p_action:action,p_payload:payload}));if(error)throw Error(washMessage(error));if(data?.carts){dryState=data;dryError=''}return data}
function dryPrograms(){return (dryState?.types||[]).filter(t=>t.active!==false&&(dryState.stations||[]).some(s=>s.id===t.station&&s.active!==false))}
function dryAllowedPrograms(){let mine=new Set(dryState?.myStations||[]);return dryPrograms().filter(t=>dryState.admin||mine.has(t.station))}
function dryCanStart(){return userCan('production_execute')&&dryAllowedPrograms().length>0}
function dryStationNames(){return [...new Set(dryPrograms().map(t=>(dryState.stations||[]).find(s=>s.id===t.station)?.name||t.station))].join(', ')||'da configurare'}
function dryStatus(c){let y=c.cycle;if(!y)return 'Da asciugare';if(y.state==='running')return `In asciugatura · ${esc(y.machine_name)} · ${Math.max(0,Math.ceil((new Date(y.expected_end)-Date.now())/60000))} min · fine prevista ${washTime(y.expected_end)}`;if(y.state==='blocked')return 'Asciugatura interrotta · '+esc(y.machine_name)+' · da riavviare';return 'Asciugatura terminata · '+esc(y.machine_name)+' · fine prevista '+washTime(y.expected_end)}
function dryCartNumber(c){return c.cartNumber||(washState?.batches||[]).find(b=>b.id===c.batchId)?.cart_number||''}
function dryCartHeader(c){
 const number=dryCartNumber(c),state=c.cycle?.state||'pending';
 const creation=washCartCreationMarkup(c.cartCreatedAt||(washState?.batches||[]).find(b=>b.id===c.batchId)?.created_at);
 const label={pending:'DA ASCIUGARE',running:'ASCIUGATURA',blocked:'ASCIUGATURA INTERROTTA',estimated:'ASCIUGATURA TERMINATA'}[state]||state;
 return '<div class="dry-cart-number"><span>CARRELLO</span><strong>'+(number?'N° '+esc(number):'Numero non disponibile')+'</strong>'+creation+'<b>'+esc(label)+'</b></div>';
}
function dryCompleted(){return (dryState?.carts||[]).filter(c=>Number(c.quantity)>0&&c.cycle?.state==='estimated').sort((a,b)=>String(b.cycle.expected_end||'').localeCompare(String(a.cycle.expected_end||'')))}
function dryCard(c){let l=db.lots.find(l=>l.id===c.lotId),y=c.cycle,state=y?.state||'pending',can=dryCanStart(),exec=userCan('production_execute'),actions='';
 if(state==='pending'||state==='blocked')actions+=can?`<button class="btn" onclick="dryStartDialog('${c.batchId}')">${state==='blocked'?'Riavvia asciugatura':'Avvia asciugatura'}</button>`:`<p class="muted">Avvio riservato agli operatori abilitati a: ${esc(dryStationNames())}.</p>`;
 if(state==='estimated'&&l&&!l.archived&&window.floor?.openDryLot)actions+=`<button class="btn secondary" onclick="floor.openDryLot(${Number(c.lotId)})">Apri lotto in piegatura</button>`;
 if(state==='running'&&exec&&(dryState.admin||dryAllowedPrograms().some(t=>t.id===y.program_id)))actions+=machineEndButton('dry',y,'Ferma · asciugatura terminata');
 if(state==='running'&&exec)actions+=`<button class="btn secondary" onclick="dryInterrupt('${y.id}')">Segnala interruzione</button>`;
 if(['running','blocked'].includes(state)&&exec)actions+=`<button class="link" onclick="dryResetDialog('${y.id}')">Annulla avvio</button>`;
 return `<article class="wash-cart dry-cart ${state}" data-dry-batch="${esc(c.batchId)}" data-dry-state="${esc(state)}">${dryCartHeader(c)}${MachineLoadException.history(y?.events)}<div><b>${esc(c.washProgram)} · ${esc(c.washMachine)}</b>${washLotIdentity({lot_id:c.lotId})}</div><strong>${c.quantity} prodotti</strong><p data-dry-timer>${dryStatus(c)}</p><div class="tools">${actions}${washCartNoteButton({id:c.batchId})}</div></article>`}
function dryActive(c){return (Number(c.quantity)>0||['running','blocked'].includes(c.cycle?.state))&&(!c.cycle||c.cycle.state!=='estimated')}
function drySection(carts,title){return `<h2>${title}</h2>${dryError?`<p class="notice">${esc(dryError)} <button class="link" onclick="dryRefresh()">Riprova</button></p>`:''}<div class="wash-carts">${carts.map(dryCard).join('')}</div><p class="muted">Dopo il lavaggio ad acqua il carrello va in asciugatura prima della piegatura. Lavaggio e decontaminazione è un ciclo unico e passa direttamente alla piegatura. La fine è stimata dalla durata del programma.</p>`}
function dryRenderLot(){if(!current)return;let root=$('#washCarts'),carts=(dryState?.carts||[]).filter(c=>c.lotId===current.id&&(Number(c.quantity)>0||['running','blocked'].includes(c.cycle?.state))),el=$('#dryCarts');if(!root||!carts.length){el?.remove();return}if(!el){el=document.createElement('section');el.id='dryCarts';el.className='lot-work-section';root.after(el)}el.innerHTML=drySection(carts,'Asciugatura dopo il lavaggio ad acqua')}
function dryRenderProduction(){if(page!=='Produzione'||current||!['board','mine','machines'].includes(prodTab))return;let carts=(dryState?.carts||[]).filter(dryActive).sort(cartDeliveryOrder),completed=dryCompleted(),el=$('#productionDryCarts');if(!carts.length&&!completed.length){el?.remove();return}if(!el){el=document.createElement('section');el.id='productionDryCarts';let wash=$('#productionWashCarts');if(wash)wash.after(el);else $('#prodBody')?.prepend(el)}el.innerHTML=drySection(carts,'Essiccatoi · carrelli da asciugare e in corso')+(completed.length?'<h2>Asciugature terminate · ultime 24 ore</h2><div class="wash-carts">'+completed.map(dryCard).join('')+'</div>':'')}
function dryRenderAll(){dryRenderLot();dryRenderProduction()}
async function dryRefresh(){if(!cloudUser)return;try{await dryRpc('read')}catch(e){dryError=washMessage(e)}dryRenderAll()}
function dryStartDialog(batchId){
 const cart=dryState?.carts.find(c=>c.batchId===batchId);
 if(!cart)return;
 if(Number(cart.quantity)<=0)return notify('Nessun capo associato dopo la correzione. Verifica e chiudi il ciclo macchina prima di un nuovo avvio.');
 const restart=cart.cycle?.state==='blocked';
 show(`<h2>${restart?'Riavvia':'Avvia'} asciugatura</h2>
  <p>${cart.quantity} prodotti · ${esc(cart.washProgram)} · ${esc(cart.washMachine)}</p>
  <label style="display:grid;gap:8px">Programma di asciugatura<select id="dryProgram" onchange="dryProgramChanged()"></select></label>
  <label style="display:grid;gap:8px">Essiccatoio<select id="dryMachine" data-batch-id="${esc(batchId)}" onchange="dryValidateStart()"></select></label>
  <div id="dryAvailability"></div>
  ${MachineLoadException.markup('dryStart')}
  <p id="dryStartStatus" role="status"></p>
  ${restart?'<p>Il riavvio riparte dall’intera durata del programma.</p>':''}
  <div class="tools">
   <button id="dryStartButton" class="btn" disabled onclick="dryStart('${batchId}')">Avvia asciugatura</button>
   <button id="dryRefreshAvailability" type="button" class="btn secondary" onclick="dryRefreshStartAvailability()">Aggiorna disponibilità</button>
   <button class="btn secondary" onclick="$('#modal').close()">Annulla</button>
  </div>`);
 dryRenderPrograms();
 dryProgramChanged();
}
function dryRenderPrograms(){
 const select=$('#dryProgram'),previous=select.value;
 select.innerHTML='<option value="">Scegli il programma</option>'+dryAllowedPrograms().map(t=>{
  const ready=Number(t.value)>0;
  return `<option value="${esc(t.id)}" ${ready?'':'disabled'}>${esc(t.name)}${ready?' · '+esc(t.value)+' min':' · durata da impostare'}</option>`;
 }).join('');
 const retained=[...select.options].some(o=>o.value===previous&&!o.disabled);
 select.value=retained?previous:'';
 select.dispatchEvent(new Event('change',{bubbles:true}));
}
function dryMachineChoices(cart,program){
 if(!cart||Number(cart.quantity)<=0||(cart.cycle&&cart.cycle.state!=='blocked'))return [];
 const production=typeof prod==='undefined'?null:prod;
 const tickets=dryState.tickets??production?.tickets??[];
 return (dryState.machines||[]).map(machine=>{
  const capacity=MachineCapacity.forTypes(machine,cart.productTypes);
  const cycle=dryState.carts.find(c=>c.batchId!==cart.batchId&&c.cycle?.machine_id===machine.id&&['running','blocked'].includes(c.cycle.state))?.cycle;
  const fault=tickets.some(t=>t.machineId===machine.id&&t.blocking===true&&t.status!=='closed');
  const assigned=production?.tasks?.some(t=>['running','paused'].includes(t.status)&&production.plan?.allocations?.some(a=>a.taskId===t.id&&a.machineId===machine.id));
  let reason='';
  if(machine.active===false)reason='Disattivato';
  else if(fault)reason='Guasto bloccante';
  else if(cycle?.state==='blocked')reason='Ciclo interrotto da verificare';
  else if(cycle)reason='Occupato · fine prevista alle '+washTime(cycle.expected_end);
  else if(assigned)reason='Occupato da un’attività di produzione';
  else if(!capacity)reason='Capacità da impostare';
  else if(program?.machineId&&program.machineId!==machine.id)reason='Non associato al programma scelto';
  return {machine,capacity,reason};
 });
}
function dryProgramChanged(){
 const program=dryAllowedPrograms().find(t=>t.id===$('#dryProgram')?.value);
 const select=$('#dryMachine');
 if(!select)return;
 const cart=dryState?.carts.find(c=>c.batchId===select.dataset.batchId);
 const choices=dryMachineChoices(cart,program);
 const available=choices.filter(choice=>!choice.reason);
 const preferred=available.find(({machine})=>machine.id===select.value)
  ||available.find(({machine})=>machine.id===cart?.cycle?.machine_id)
  ||available[0];
 select.innerHTML='<option value="">'+(available.length?'Scegli l’essiccatoio':'Nessun essiccatoio disponibile')+'</option>'
  +choices.map(({machine,capacity,reason})=>`<option value="${esc(machine.id)}" ${reason?'disabled':''}>${esc(machine.name)} · ${esc(reason||capacity+' capi per questo carico')}</option>`).join('');
 select.value=preferred?.machine.id||'';
 $('#dryAvailability').innerHTML=available.length||!choices.length?'':'<ul>'+choices.map(({machine,reason})=>`<li><strong>${esc(machine.name)}</strong> · ${esc(reason)}</li>`).join('')+'</ul>';
 select.dispatchEvent(new Event('change',{bubbles:true}));
 dryValidateStart();
}
function dryValidateStart(){
 const programs=dryAllowedPrograms(),program=programs.find(t=>t.id===$('#dryProgram')?.value);
 const select=$('#dryMachine'),cart=dryState?.carts.find(c=>c.batchId===select?.dataset.batchId);
 const choices=dryMachineChoices(cart,program);
 const selected=choices.find(({machine,reason})=>machine.id===select?.value&&!reason);
 const refreshing=$('#dryRefreshAvailability')?.disabled;
 const valid=!!(Number(program?.value)>0&&selected&&!dryBusy&&!refreshing);
 const button=$('#dryStartButton'),status=$('#dryStartStatus');
 if(button)button.disabled=!valid;
 if(status){
  if(refreshing)status.textContent='Verifica della disponibilità in corso…';
  else if(!cart||Number(cart.quantity)<=0||(cart.cycle&&cart.cycle.state!=='blocked'))status.textContent='Il carrello non è più da avviare. Chiudi e aggiorna la schermata.';
  else if(!programs.length)status.textContent='Nessun programma di asciugatura attivo per la tua postazione.';
  else if(!programs.some(t=>Number(t.value)>0))status.textContent='I programmi disponibili sono senza durata. Chiedi al responsabile di impostarla in Programmi e macchine.';
  else if(!choices.some(choice=>!choice.reason))status.textContent='Nessun essiccatoio disponibile'+(program?' per il programma scelto':'')+'. Aggiorna la disponibilità prima di riprovare.';
  else if(!program)status.textContent='Scegli un programma con durata impostata.';
  else if(!selected)status.textContent='Scegli un essiccatoio disponibile.';
  else status.textContent='Durata: '+program.value+' minuti. Premi Avvia quando parte l’essiccatoio.';
 }
 MachineLoadException.update('dryStart',selected?.capacity||0,Number(cart?.quantity||0),'dryStartButton','Avvia asciugatura');
 return valid;
}
async function dryRefreshStartAvailability(){
 const button=$('#dryRefreshAvailability'),modal=$('#modal');
 if(!button||button.disabled||dryBusy||lotBusy())return;
 button.disabled=true;
 dryValidateStart();
 let failure;
 try{
  await pRpc('read');
  await dryRpc('read');
 }catch(error){failure=error}
 if(!modal.open||$('#dryRefreshAvailability')!==button)return;
 button.disabled=false;
 dryRenderPrograms();
 dryProgramChanged();
 if(failure)$('#dryStartStatus').textContent='Disponibilità non aggiornata. Riprova. '+failure.message;
}
async function dryAfterChange(){cloudAccept(await cloudRequest(),false);if(current&&$('#lotRows'))renderLotRows();dryRenderAll()}
async function dryRun(action,payload,done){if(dryBusy||lotBusy())return notify('Attendi le scansioni in corso.');dryBusy=true;let button=$('#dryStartButton')||$('#dryResetButton');if(button)button.disabled=true;try{if($('#dryStartStatus'))$('#dryStartStatus').textContent='Avvio in corso…';await cloudFlush();await dryRpc(action,payload);if($('#modal').open)$('#modal').close();await dryAfterChange();notify(done)}catch(e){if($('#dryStartStatus'))$('#dryStartStatus').textContent=e.message;notify(e.message);if(button)button.disabled=false}finally{dryBusy=false}}
function dryStart(batchId){if($('#dryMachine')?.dataset.batchId!==batchId||!dryValidateStart())return;let programId=$('#dryProgram')?.value,machineId=$('#dryMachine')?.value;if(!programId||!machineId)return notify('Scegli programma ed essiccatoio.');let exception;try{const c=dryState.carts.find(c=>c.batchId===batchId),m=dryState.machines.find(m=>m.id===machineId);exception=MachineLoadException.payload('dryStart',MachineCapacity.forTypes(m,c.productTypes),Number(c.quantity))}catch(e){return notify(e.message)}return dryRun('start',{batchId,programId,machineId,...exception},'Asciugatura avviata. Il conteggio è condiviso con gli altri operatori.')}
function dryInterrupt(cycleId){return dryRun('interrupt',{cycleId},'Asciugatura interrotta: la fine automatica è sospesa.')}
function dryResetDialog(cycleId){show(`<h2>Annulla avvio asciugatura</h2><p>L’essiccatoio fisico va fermato dalla pulsantiera. Il carrello torna “Da asciugare” e il prossimo avvio farà ripartire l’intera durata del programma.</p><div class="tools"><button class="btn" id="dryResetButton" onclick="dryRun('reset',{cycleId:'${cycleId}'},'Avvio annullato: il carrello è di nuovo da asciugare.')">Conferma · essiccatoio fermo</button><button class="btn secondary" onclick="$('#modal').close()">Annulla</button></div>`)}
// Lot rows and wash cards show the extra phase.
const lotRowStatusBeforeDrying=lotRowStatus;lotRowStatus=function(r){if(r.requiresDrying&&r.state!=='Uscito'&&r.washed&&!r.foldedAt){if(r.dryState==='pending')return 'Da asciugare';if(r.dryState==='running')return 'In asciugatura';if(r.dryState==='blocked')return 'Asciugatura interrotta'}return lotRowStatusBeforeDrying(r)};
const washStatusBeforeDrying=washStatus;washStatus=function(b){if(b.state==='estimated'&&b.requires_drying)return 'Lavaggio terminato (tempo previsto) · da asciugare';return washStatusBeforeDrying(b)};
const washRenderBeforeDrying=washRender;washRender=function(){washRenderBeforeDrying();dryRenderLot()};
let dryLotLoaded=null;
const detailBeforeDrying=detail;detail=function(){detailBeforeDrying();dryRenderLot();if(current&&dryLotLoaded!==current.id){dryLotLoaded=current.id;void dryRefresh()}};
const pDrawBeforeDrying=pDraw;pDraw=function(){pDrawBeforeDrying();dryRenderProduction()};
const pLoadBeforeDrying=pLoad;pLoad=async function(){try{await dryRpc('read')}catch(e){dryError=washMessage(e)}await pLoadBeforeDrying()};
// A drying task assigned in planning opens the same start action for its carts.
const pTaskCardBeforeDrying=pTaskCard;pTaskCard=function(t,...args){let html=pTaskCardBeforeDrying(t,...args);if(pType(t.typeId)?.machineKind!=='dryer'||['completed','cancelled'].includes(t.status))return html;
 let carts=(dryState?.carts||[]).filter(c=>dryActive(c)&&(t.items||[]).some(i=>Number(i.lotId)===c.lotId&&c.codes.includes(i.code)));if(!carts.length)return html;
 let extra=`<div class="dry-task-carts">${carts.map(c=>{let l=db.lots.find(l=>l.id===c.lotId),state=c.cycle?.state;return `<p>${l?lotno(l):'Lotto '+c.lotId} · ${c.quantity} prodotti · ${dryStatus(c)}</p>${(!state||state==='blocked')&&dryCanStart()?`<button class="btn" onclick="dryStartDialog('${c.batchId}')">${state==='blocked'?'Riavvia asciugatura':'Avvia asciugatura'}</button>`:''}`}).join('')}</div>`;
 let at=html.lastIndexOf('</article>');return at<0?html+extra:html.slice(0,at)+extra+html.slice(at)};
// Background polling updates only the drying sections and timers.
async function dryPoll(){
 // Fold/exit scans validate on the server; background machine reads must not contend with saves.
 if(current&&['Uscita','Lavorazione'].includes(stage))return;
if(dryBusy||!cloudUser||lotBusy()||cloudBusy||cloudQueue.length||$('#modal').open||document.hidden||!(current||page==='Produzione'))return;let before=JSON.stringify(dryState?.carts||[]);try{await dryRpc('read')}catch(e){dryError=washMessage(e);return}if(before!==JSON.stringify(dryState.carts)){cloudUpdatesAvailable();let host=$('#dryCarts')||$('#productionDryCarts');if(current&&host&&!$('#dryUpdates')){let message=document.createElement('div');message.id='dryUpdates';message.className='notice';message.innerHTML='Asciugatura aggiornata. <button class="link" onclick="washApplyUpdates()">Mostra aggiornamenti</button>';host.append(message)}}else for(let card of document.querySelectorAll('[data-dry-batch]')){let c=dryState.carts.find(c=>c.batchId===card.dataset.dryBatch),timer=card.querySelector('[data-dry-timer]');if(c&&timer)timer.innerHTML=dryStatus(c)}}
setInterval(()=>{void dryPoll()},15000);
const styleDry=document.createElement('style');styleDry.textContent='.dry-cart-number{padding:12px 16px;margin-bottom:12px;border-radius:12px;background:#213d75;color:white}.dry-cart-number span,.dry-cart-number strong,.dry-cart-number b{display:block}.dry-cart-number strong{font-size:36px;line-height:1.2}.dry-cart-number b{margin-top:10px;padding:6px 10px;border-radius:6px;background:#fff0aa;color:#213d75;font-size:20px}.dry-cart.estimated .dry-cart-number b{background:#dff4e6} .dry-cart{border-left-color:#d08a00}.dry-cart.running{border-left-color:#315caa}.dry-cart.blocked{border-left-color:#c73c32}.dry-cart.estimated{border-left-color:#36866c}#dryCarts h2,#productionDryCarts h2{font-size:18px;margin-top:0}#dryCarts p{font-size:13px}.dry-task-carts{border-top:1px solid #dce3f1;margin-top:10px;padding-top:10px}.dry-task-carts .btn{max-width:100%;white-space:normal}@media(max-width:760px){.dry-task-carts .btn{width:100%}}';document.head.appendChild(styleDry);
