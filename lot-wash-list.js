/* Entry groups and read-only contents of one physical cart. */
(()=>{
 const E=window.EntryWashList={};
 E.route=function(row){
  const batch=(washState?.batches||[]).find(b=>b.id===row.washBatchId);
  const id=batch?.program_id||row.washProgramId;
  const name=batch?.program_name||row.washProgramName||row.processingName||'Lavaggio da assegnare';
  const label=batch?[(batch.cart_number?'Carrello N° '+batch.cart_number:'Carrello senza numero'),'Programma: '+name,'Macchina: '+(batch.machine_name||'Da assegnare')].join(' · '):name;
  return {key:batch?'cart:'+batch.id:id?'program:'+id:row.processingId?'processing:'+row.processingId:'name:'+name,name:label,started:batch?!!(batch.started_at||batch.archived_at||!['gathering','ready'].includes(batch.state)):row.state!=='Entrato'};
 };
 E.order=function(){
  const latest=new Map(),index=new Map();
  (current?.rows||[]).forEach((r,i)=>{latest.set(E.route(r).key,i);index.set(r.code,i)});
  return (a,b)=>{const x=E.route(a),y=E.route(b);return Number(x.started)-Number(y.started)||(latest.get(y.key)||0)-(latest.get(x.key)||0)||(index.get(b.code)||0)-(index.get(a.code)||0)};
 };
 E.sort=function(rows){return rows.sort(E.order())};
 E.group=function(table,codeFor){
  if(!table||!current)return;
  const totals=new Map(),groups=new Map();
  for(const row of current.rows){const key=E.route(row).key;totals.set(key,(totals.get(key)||0)+1)}
  for(const tr of table.querySelectorAll('tbody tr')){
   const row=current.rows.find(r=>r.code===codeFor(tr));if(!row)continue;
   const route=E.route(row);if(!groups.has(route.key))groups.set(route.key,{...route,firstRow:row,rows:[]});
   groups.get(route.key).rows.push(tr);
  }
  if(!groups.size)return;
  const columns=table.tHead?.rows[0]?.cells.length||1;
  table.querySelectorAll('tbody').forEach(body=>body.remove());
  const compare=E.order();
  for(const group of [...groups.values()].sort((a,b)=>compare(a.firstRow,b.firstRow))){
   group.rows.sort((a,b)=>(current.rows.findIndex(r=>r.code===codeFor(b)))-(current.rows.findIndex(r=>r.code===codeFor(a))));
   const body=document.createElement('tbody'),heading=document.createElement('tr'),cell=document.createElement('th');
   heading.className='entry-wash-heading';cell.colSpan=columns;cell.scope='rowgroup';
   cell.textContent=group.name+' · '+(group.started?'Già avviati':'Da lavorare')+' · '+totals.get(group.key)+' capi nel lotto'+(group.rows.length!==totals.get(group.key)?' · '+group.rows.length+' visualizzati':'');
   heading.append(cell);body.append(heading,...group.rows);table.append(body);
  }
 };
 const draw=window.floor.drawProducts;
 floor.drawProducts=function(...args){const result=draw.apply(this,args);if(floor.phase==='entry')E.group($('#floorProductCards table'),tr=>tr.dataset.floorProductCode);return result};
 const officeRows=renderLotRows;
 renderLotRows=function(...args){const result=officeRows.apply(this,args);if(stage==='Entrata')E.group($('#lotRows table'),tr=>tr.querySelector('input.pick')?.value);return result};

 const C=window.CartContents={token:0};
 C.data=function(id,drying=false){
  const batch=(washState?.batches||[]).find(b=>b.id===id);
  const dry=drying?(dryState?.carts||[]).find(c=>c.batchId===id):null;
  if(drying?!dry:!batch)return null;
  const lot=db.lots.find(l=>String(l.id)===String(dry?.lotId??batch?.lot_id));
  const codes=drying?new Set(dry.codes||[]):null;
  const rows=(lot?.rows||[]).filter(r=>drying?codes.has(r.code):r.washBatchId===id);
  return {id,drying,lot,rows,quantity:Number(dry?.quantity??batch?.quantity??0),number:batch?.cart_number,
   program:dry?.washProgram||batch?.program_name||'Programma non indicato',machine:dry?.cycle?.machine_name||dry?.washMachine||batch?.machine_name||''};
 };
 C.draw=function(data,query=''){
  const host=$('#cartContentsRows');if(!host)return;
  const words=query.trim().toLocaleLowerCase('it').split(/\s+/).filter(Boolean);
  const garments=new Map(db.garments.map(g=>[g.id,g]));
  const rows=data.rows.filter(r=>{const g=garments.get(r.code);const text=[r.code,productBarcode(g),g?.name,g?.type,g?.size,g?.dept,r.notes].join(' ').toLocaleLowerCase('it');return words.every(w=>text.includes(w))});
  $('#cartContentsCount').textContent=rows.length+' capi visualizzati / '+data.rows.length+' nel carrello';
  host.innerHTML=rows.length?'<table class="floor-products-table"><thead><tr><th>Codice</th><th>Utilizzatore</th><th>Tipo / Taglia</th><th>Reparto</th><th>Stato</th><th>Note</th></tr></thead><tbody>'+rows.map(r=>{
   const g=garments.get(r.code);
   return '<tr data-cart-product="'+esc(r.code)+'"><td data-label="Codice"><strong>'+esc(productBarcode(g)||r.code)+'</strong></td><td data-label="Utilizzatore">'+esc(g?.name||'Non indicato')+'</td><td data-label="Tipo / Taglia">'+esc(g?.type||'Non indicato')+' · '+esc(g?.size||'—')+'</td><td data-label="Reparto">'+esc(g?.dept||'Non indicato')+'</td><td data-label="Stato">'+esc(lotRowStatus(r))+'</td><td data-label="Note">'+esc(r.notes||'—')+'</td></tr>';
  }).join('')+'</tbody></table>':'<p>Nessun capo trovato in questo carrello.</p>';
 };
 C.open=async function(id,drying=false){
  if(lotBusy()||washBusy||dryBusy)return notify('Attendi la registrazione in corso.');
  const token=++C.token;
  show('<section class="cart-contents"><h2>Contenuto del carrello</h2><p role="status">Caricamento capi…</p><button type="button" class="btn secondary" data-cart-close>Chiudi</button></section>');
  const modal=$('#modal'),section=modal.querySelector('.cart-contents');
  section.querySelector('[data-cart-close]').onclick=()=>{C.token++;modal.close()};
  try{
   await cloudFlush();
   const initial=C.data(id,drying);
   await washRpc('read',{lotId:initial?.lot?.id});
   if(drying)await dryRpc('read');
   cloudAccept(await cloudRequest(),false);
   if(C.token!==token||!modal.open||!section.isConnected)return;
   const data=C.data(id,drying);
   if(!data)throw Error('Carrello non più disponibile. Aggiorna la vista.');
   section.innerHTML='<h2>'+(data.number?'Carrello N° '+esc(data.number):'Contenuto del carrello')+(drying?' · Asciugatura':'')+'</h2><p><strong>'+esc(data.lot?lotno(data.lot):'Lotto non disponibile')+' · '+esc(data.lot?.client||'Cliente non disponibile')+'</strong></p><p>'+esc(data.program)+' · '+esc(data.machine)+'</p><p>Solo i capi di questo carrello.</p>'+(data.rows.length!==data.quantity?'<p role="alert" class="notice">Il conteggio del carrello è '+data.quantity+', ma sono disponibili '+data.rows.length+' schede. Aggiorna per verificare.</p>':'')+'<label>Cerca nel carrello<input id="cartContentsSearch" type="search" placeholder="Codice, utilizzatore, tipo o reparto"></label><p id="cartContentsCount" role="status"></p><div id="cartContentsRows" class="scroll"></div><div class="tools"><button type="button" class="btn secondary" data-cart-refresh>Aggiorna</button><button type="button" class="btn secondary" data-cart-close>Chiudi</button></div>';
   section.querySelector('[data-cart-close]').onclick=()=>{C.token++;modal.close()};
   section.querySelector('[data-cart-refresh]').onclick=()=>C.open(id,drying);
   $('#cartContentsSearch').oninput=e=>C.draw(data,e.target.value);
   C.draw(data);
  }catch(error){
   if(C.token!==token||!modal.open||!section.isConnected)return;
   const message=document.createElement('p');message.setAttribute('role','alert');message.textContent='Impossibile caricare il carrello: '+error.message;section.prepend(message);
  }
 };
 // A mixed machine load still contains distinct physical carts: choose one first.
 C.choose=function(batch){
  const members=washLoadMembers(batch);
  if(members.length===1)return C.open(batch.id);
  show('<h2>Scegli il carrello</h2><p>Ogni elenco contiene soltanto i capi del carrello scelto.</p><div class="tools">'+members.map(b=>'<button type="button" class="btn" data-cart-choice="'+esc(b.id)+'">Carrello '+esc(b.cart_number||'senza numero')+' · '+esc(washLotLabel({...b,load_group_id:null}))+' · '+Number(b.quantity)+' capi</button>').join('')+'</div><button type="button" class="btn secondary" data-cart-close>Chiudi</button>');
  $('#modal [data-cart-close]').onclick=()=>$('#modal').close();
  $('#modal').querySelectorAll('[data-cart-choice]').forEach(button=>button.onclick=()=>C.open(button.dataset.cartChoice));
 };
 const dryCardBeforeContents=dryCard;
 dryCard=function(cart){return dryCardBeforeContents(cart).replace('</article>','<button type="button" class="link" data-cart-contents="'+esc(cart.batchId)+'">Vedi capi del carrello</button></article>')};
 document.addEventListener('click',event=>{
  const target=event.target,card=target.closest?.('#app .wash-cart');if(!card)return;
  const control=target.closest('button,a,input,label,select,textarea,[role="button"]');
  if(control&&!control.hasAttribute('data-cart-contents'))return;
  if(card.dataset.dryBatch)return void C.open(card.dataset.dryBatch,true);
  const member=target.closest('[data-cart-member]'),id=control?.dataset.cartContents||member?.dataset.cartMember;
  if(id)return void C.open(id);
  const batch=(washState?.batches||[]).find(b=>b.id===card.dataset.washBatch);
  if(batch)void C.choose(batch);
 });
})();
