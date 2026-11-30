/* One physical water load, with source lots and items preserved. */
function washLoadMembers(batch){return batch?.load_group_id?(washState?.batches||[]).filter(b=>b.load_group_id===batch.load_group_id):[batch].filter(Boolean)}
function washLoadQuantity(batch){return washLoadMembers(batch).reduce((n,b)=>n+Number(b.quantity||0),0)}
function washDistinctLoads(batches){const seen=new Set();return batches.filter(b=>{const key=b.load_group_id||b.id;if(seen.has(key))return false;seen.add(key);return true})}
const washIdentityBeforeLoads=washLotIdentity;
function washFloorLotLinks(){
 return window.floor?.active && ['water','machines'].includes(window.floor.screen);
}
washLotIdentity=function(batch){
 const members=washLoadMembers(batch);
 return (batch?.load_group_id?'<b class="wash-mixed-label">Lotti misti · unico carico</b>':'')+members.map(b=>{
  const identity=washIdentityBeforeLoads(b)+(members.length>1?'<small>'+b.quantity+' capi di questo carrello</small>':'');
  const id=Number(b.lot_id);
  if(!washFloorLotLinks()||!Number.isSafeInteger(id)||id<=0)return identity;
  return '<div data-cart-lot="'+id+'" style="cursor:pointer">'+identity+'<button type="button" class="link" data-open-cart-lot="'+id+'">Apri lotto</button></div>';
 }).join('');
};
document.addEventListener('click',event=>{
 if(!washFloorLotLinks())return;
 const target=event.target,card=target.closest?.('#app .wash-cart');
 if(!card)return;
 const control=target.closest('button,a,input,label,select,textarea,[role="button"]');
 if(control&&!control.hasAttribute('data-open-cart-lot'))return;
 const member=target.closest('[data-cart-lot]');
 const ids=[...new Set([...card.querySelectorAll('[data-cart-lot]')].map(el=>Number(el.dataset.cartLot)))];
 if(member||ids.length===1){
  floor.openLot(Number(member?.dataset.cartLot||ids[0]),'entry');
 }else if(ids.length>1){
  show('<h2>Scegli il lotto da aprire</h2><div class="tools">'+ids.map(id=>{
   const lot=db.lots.find(l=>l.id===id);
   return '<button type="button" class="btn" data-cart-choice="'+id+'">'+esc(lot?lotno(lot)+' · '+lot.client:'Lotto '+id)+'</button>';
  }).join('')+'</div><button type="button" class="btn secondary" data-close-cart-choice>Chiudi</button>');
  const modal=document.getElementById('modal');
  modal.querySelector('[data-close-cart-choice]').onclick=()=>modal.close();
  modal.querySelectorAll('[data-cart-choice]').forEach(button=>button.onclick=()=>{
   modal.close();floor.openLot(Number(button.dataset.cartChoice),'entry');
  });
 }
});
const washLabelBeforeLoads=washLotLabel;
washLotLabel=function(batch){return washLoadMembers(batch).map(washLabelBeforeLoads).join(' / ')};
washMachineBusy=function(id,exceptBatch){const own=washState?.batches.find(b=>b.id===exceptBatch);return (washState?.batches||[]).some(b=>b.machine_id===id&&b.id!==exceptBatch&&(!own?.load_group_id||b.load_group_id!==own.load_group_id)&&['running','blocked'].includes(b.state))};
const washCardBeforeLoads=washCard;
washCard=function(batch){
 const html=washCardBeforeLoads({...batch,quantity:washLoadQuantity(batch)});
 return !batch.started_at&&!batch.load_group_id&&['gathering','ready'].includes(batch.state)
  ? washArchiveButton(html,batch.id,'wash',batch.quantity) : html;
};
function washArchiveButton(html,id,phase,quantity){
 if(!washFloorLotLinks()||!userCan('production_execute'))return html;
 return html.replace('</article>',`<button type="button" class="btn secondary" onclick="archiveFloorCart('${esc(id)}','${phase}',${Number(quantity)})">Archivia</button></article>`);
}
const dryCardBeforeArchive=dryCard;
dryCard=function(cart){
 const html=dryCardBeforeArchive(cart);
 return cart.cycle ? html : washArchiveButton(html,cart.batchId,'dry',cart.quantity);
};
async function archiveFloorCart(id,phase,quantity){
 if(washBusy||dryBusy||lotBusy())return notify('Attendi la registrazione in corso.');
 const batch=washState?.batches.find(b=>b.id===id);
 const lotId=batch?.lot_id || dryState?.carts.find(c=>c.batchId===id)?.lotId;
 if(!confirm('Archiviare il carrello del lotto '+lotno({id:lotId})+' ('+quantity+' capi)? Verrà tolto dalla coda. I capi e lo storico resteranno nel lotto.'))return;
 washBusy=true;
 try{
  await cloudFlush();
  const {error}=await appSupabase.rpc('laundry_archive_cart',{batch:id,phase,pieces:quantity});
  if(error)throw Error(washMessage(error));
  WashLoads.selected.delete(id);
  notify('Carrello archiviato.');
 }catch(e){notify(e.message)}finally{washBusy=false;await floor.refresh()}
}
const washCorrectionBeforeLoads=washCorrectionDialog;
washCorrectionDialog=function(id,action){washCorrectionBeforeLoads(id,action);const b=washState?.batches.find(x=>x.id===id);if(b?.load_group_id)$('#modal h2')?.insertAdjacentHTML('afterend','<p class="notice">Carico unificato: questa operazione riguarda tutti i carrelli e i lotti del carico.</p>')};
const washMessageBeforeLoads=washMessage;
washMessage=function(e){return ({SELECT_AT_LEAST_TWO_CARTS:'Seleziona almeno due carrelli.',CART_PROGRAMS_DIFFERENT:'Puoi unire soltanto carrelli con lo stesso programma di lavaggio.',CARTS_CHANGED_REFRESH:'I carrelli sono cambiati. Aggiorna e selezionali nuovamente.',COMBINED_CAPACITY_EXCEEDED:'Il totale supera la capacità della lavatrice scelta.'})[e.message]||washMessageBeforeLoads(e)};
const WashLoads=window.WashLoads={selected:new Set(),saving:false};
WashLoads.eligible=b=>['water','decon','dry'].includes(b.machine_kind)&&!b.load_group_id&&!b.started_at&&['gathering','ready'].includes(b.state)&&Number(b.quantity)>0&&washCanOperate(b);
WashLoads.selection=()=> (washState?.batches||[]).filter(b=>WashLoads.selected.has(b.id)&&WashLoads.eligible(b));
WashLoads.toolbar=function(waiting){
 const valid=new Set(waiting.filter(WashLoads.eligible).map(b=>b.id));
 for(const id of WashLoads.selected)if(!valid.has(id))WashLoads.selected.delete(id);
 const rows=WashLoads.selection(),qty=rows.reduce((n,b)=>n+Number(b.quantity),0),same=new Set(rows.map(b=>b.machine_kind+':'+b.program_id)).size===1;
 return '<div id="washLoadToolbar" class="wash-load-toolbar"><strong>'+rows.length+' carrelli selezionati · '+qty+' capi</strong><button class="floor-button primary" onclick="WashLoads.dialog()" '+(rows.length>1&&same?'':'disabled')+'>Unisci in una macchinata</button><button class="floor-button" onclick="WashLoads.clear()">Deseleziona</button><p>Seleziona carrelli con lo stesso programma. '+(rows.length>1&&!same?'I programmi selezionati sono diversi.':'Lotti, clienti e reparti restano distinti.')+'</p></div>';
};
WashLoads.card=function(b){return '<div class="wash-load-choice">'+(WashLoads.eligible(b)?'<label><input type="checkbox" '+(WashLoads.selected.has(b.id)?'checked':'')+' onchange="WashLoads.pick(\''+b.id+'\',this.checked)" aria-label="Seleziona carrello da '+Number(b.quantity)+' capi"> Seleziona · '+Number(b.quantity)+' capi</label>':'')+washCard(b)+'</div>'};
WashLoads.pick=function(id,on){if(WashLoads.saving)return;if(on)WashLoads.selected.add(id);else WashLoads.selected.delete(id);const bar=$('#washLoadToolbar');if(bar)bar.outerHTML=WashLoads.toolbar((washState?.batches||[]).filter(b=>b.state!=='running'))};
WashLoads.clear=function(){WashLoads.selected.clear();floor.draw()};
WashLoads.dialog=function(){
 const rows=WashLoads.selection();if(rows.length<2||new Set(rows.map(b=>b.machine_kind+':'+b.program_id)).size!==1)return notify('Seleziona almeno due carrelli con lo stesso programma.');
 const qty=rows.reduce((n,b)=>n+Number(b.quantity),0),program=washStartPrograms(rows[0]).find(t=>t.id===rows[0].program_id);
 if(!program)return notify('Programma non disponibile o durata da configurare.');
 const machines=(washState?.machines||[]).filter(m=>m.kind===rows[0].machine_kind&&m.active!==false&&MachineCapacity.forBatches(m,rows)>=qty&&!washMachineBusy(m.id)&&!(washState.tickets||[]).some(t=>t.machineId===m.id&&t.blocking&&t.status!=='closed'));
 WashLoads.pending={batchIds:rows.map(b=>b.id),programId:program.id,expectedQuantities:Object.fromEntries(rows.map(b=>[b.id,Number(b.quantity)]))};
 show('<h2>Unisci i carrelli in una macchinata</h2><p><b>'+qty+' capi totali · '+rows.length+' carrelli</b></p><div class="wash-load-review">'+rows.map(b=>'<div>'+washIdentityBeforeLoads(b)+'<b>'+b.quantity+' capi</b></div>').join('')+'</div><p>Programma comune: <b>'+esc(program.name)+'</b> · '+program.value+' minuti</p><label>Macchina<select id="washLoadMachine" onchange="WashLoads.capacity()">'+(machines.map(m=>'<option value="'+esc(m.id)+'">'+esc(m.name)+' · '+qty+' / '+MachineCapacity.forBatches(m,rows)+' capi</option>').join('')||'<option value="">Nessuna macchina libera con capacità sufficiente</option>')+'</select></label><p id="washLoadCapacity"></p><p>Conferma dopo avere caricato fisicamente i capi. L’avvio e le eventuali interruzioni riguarderanno tutto il carico.</p><div class="tools"><button class="btn" id="washLoadConfirm" onclick="WashLoads.start()" '+(machines.length?'':'disabled')+'>Conferma unione e avvia</button><button class="btn secondary" onclick="$(\'#modal\').close()">Annulla</button></div>');
 WashLoads.capacity();
};
WashLoads.capacity=function(){const m=washState?.machines.find(m=>m.id===$('#washLoadMachine')?.value),qty=Object.values(WashLoads.pending?.expectedQuantities||{}).reduce((a,b)=>a+b,0);$('#washLoadCapacity').textContent=m?qty+' capi su '+MachineCapacity.forBatches(m,WashLoads.selection())+' · '+(MachineCapacity.forBatches(m,WashLoads.selection())-qty)+' posti liberi':'Attendi una macchina libera oppure seleziona meno carrelli.'};
WashLoads.start=async function(){
 if(WashLoads.saving||washBusy||lotBusy())return;
 const machineId=$('#washLoadMachine')?.value;if(!machineId||!WashLoads.pending)return;
 WashLoads.saving=true;washBusy=true;$('#washLoadConfirm').disabled=true;
 try{await cloudFlush();await washRpc('merge_start',{...WashLoads.pending,machineId});WashLoads.selected.clear();$('#modal').close();notify('Carrelli uniti: lavaggio avviato in una sola macchina.');}
 catch(e){notify(washMessage(e));if($('#washLoadConfirm'))$('#washLoadConfirm').disabled=false}
 finally{washBusy=false;WashLoads.saving=false;await floor.refresh()}
};
