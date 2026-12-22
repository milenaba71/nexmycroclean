/* Multi-product sewing work: one revision-checked save, one audit entry per garment. */
(function(){
 let selected=new Set(),lotId=null,searchQuery='',viewMode='cards',knownProducts=new Set(),labelOpening=false;
 try{viewMode=localStorage.getItem('mycroclean.sewing.view')==='list'?'list':'cards'}catch{}
 const kinds=['repair','relabel','verify'];
 function eligible(l,r,k){return !l.archived&&!['Uscito','Dismesso'].includes(r.state)&&(!k||r[k])&&kinds.some(x=>r[x])&&!repairWashMessage(l.id,r.code)}
 function names(r){return [...new Set((r.repairWork||[]).map(w=>w.completedBy||w.completedByEmail).filter(Boolean))].join(', ')}
 function labelEligible(l,r){return !l.archived&&!['Uscito','Dismesso'].includes(r.state)&&knownProducts.has(r.code)}
 function selectable(l,r){return userCan('lots_work')&&eligible(l,r)||userCan('products_manage')&&labelEligible(l,r)}
 function currentSelection(){const l=db.lots.find(l=>l.id===lotId);return {l,rows:l?l.rows.filter(r=>selected.has(r.code)):[]}}
 const sewingGo=go;
 go=function(destination){
  if(destination==='Etichette'&&window.floor?.active&&floor.screen==='repair'){
   if(!userCan('products_manage'))return notify('Non sei abilitato alla gestione delle etichette.');
   show('<h2>Editor etichette</h2><button type="button" class="btn secondary" onclick="this.closest(&quot;dialog&quot;).close()">Torna al reparto</button><iframe title="Editor etichette Mycroclean" src="etichette.html?v=20261218-label-light" style="width:100%;height:75vh;border:0"></iframe>');
   const modal=document.getElementById('modal'),width=modal.style.width,max=modal.style.maxWidth;
   modal.style.width='96vw';modal.style.maxWidth='1400px';
   modal.addEventListener('close',()=>{modal.style.width=width;modal.style.maxWidth=max},{once:true});
   return;
  }
  return sewingGo(destination);
 };
 function decorate(){
  if(page!=='Riparazioni'||repairProductCode||repairLotId===null)return;
  const l=db.lots.find(l=>l.id===Number(repairLotId));if(!l)return;
  if(lotId!==l.id){selected.clear();searchQuery='';lotId=l.id}
  knownProducts=new Set(db.garments.map(g=>g.id));
  selected=new Set([...selected].filter(c=>l.rows.some(r=>r.code===c&&selectable(l,r))));
  document.querySelectorAll('[data-sewing-bulk]').forEach(e=>e.remove());
  const products=new Map(db.garments.map(g=>[g.id,g])),lotRows=new Map(l.rows.map(r=>[r.code,r]));
  const normalize=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('it').trim();
  const matches=code=>{const g=products.get(code)||{},r=lotRows.get(code)||{};return normalize([code,repairCode(code),g.name,g.type,g.size,g.color,g.dept,g.client,r.notes].join(' ')).includes(normalize(searchQuery))};
  const summary=document.querySelector('#app .sewing-products');
  const cards=[...document.querySelectorAll('#app .repair-card,#app .floor-product-card')],cardRows=[],represented=new Set();
  function codeFrom(el){const action=el.getAttribute('onclick')||'',m=action.match(/decodeURIComponent\('([^']*)'\)/);return m?decodeURIComponent(m[1]):null}
  function addSelection(host,r,withText){
   if(!selectable(l,r))return;
   const label=document.createElement('label'),box=document.createElement('input');label.className='sewing-pick';
   box.type='checkbox';box.dataset.sewingPick=r.code;box.checked=selected.has(r.code);box.setAttribute('aria-label','Seleziona capo '+repairCode(r.code));
   box.onchange=()=>{box.checked?selected.add(r.code):selected.delete(r.code);syncSelection()};
   label.append(box);if(withText)label.append(document.createTextNode('Seleziona capo'));host.append(label);
  }
  for(const card of cards){const action=card.querySelector('button[onclick*="repairProductDetail("]'),code=action&&codeFrom(action),r=lotRows.get(code);if(!r)continue;
   card.dataset.sewingSearchCode=code;represented.add(code);cardRows.push({card,r});
   const el=document.createElement('div');el.dataset.sewingBulk='';addSelection(el,r,true);
   const n=names(r);if(n){const p=document.createElement('p');p.textContent='Lavorato da: '+n;el.append(p)}card.prepend(el);
  }
  if(summary){
   const head=document.createElement('th');head.dataset.sewingBulk='';head.textContent='Seleziona';summary.querySelector('thead tr')?.prepend(head);
   for(const row of summary.querySelectorAll('tbody tr')){const action=row.querySelector('.sewing-row-open'),code=action&&codeFrom(action),r=lotRows.get(code);if(!r)continue;
    row.dataset.sewingSearchCode=code;represented.add(code);const cell=document.createElement('td');cell.dataset.sewingBulk='';addSelection(cell,r,false);if(!cell.childNodes.length)cell.textContent='—';row.prepend(cell);
   }
  }
  const grid=cardRows[0]?.card.parentElement||document.querySelector('#app .floor-product-cards,#app .repair-cards');
  const first=grid||summary;if(!first)return;
  const list=document.createElement('section');list.id='sewingProductList';list.dataset.sewingBulk='';list.className='panel sewing-product-list';
  list.innerHTML='<div class="scroll"><table><caption class="sr-only">Capi del lotto · elenco dettagliato</caption><thead><tr>'+['Seleziona','Codice','Utilizzatore','Tipo','Taglia / colore','Reparto','Stato / attività','Note / operatore','Azioni'].map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody></tbody></table></div>';
  const actorMarkup=window.LotActors?.rowMarkupFor?.(l);
  for(const {r} of cardRows){const g=products.get(r.code)||{},tr=document.createElement('tr');tr.dataset.sewingSearchCode=r.code;
   const flags=repairPendingKinds(r).map(k=>repairPendingLabel(k)),wash=repairWashMessage(l.id,r.code);
   tr.innerHTML='<td></td><td>'+productCodeLink(r.code,repairCode(r.code))+'</td><td>'+esc(g.name||'Utilizzatore non indicato')+'</td><td>'+esc(g.type||'Da definire')+'</td><td>'+esc([g.size,g.color].filter(Boolean).join(' · ')||'—')+'</td><td>'+esc(g.dept||'Reparto non indicato')+'</td><td>'+[r.state,...flags,wash].filter(Boolean).map(x=>'<span class="sewing-list-status">'+esc(x)+'</span>').join('')+'</td><td>'+esc(r.notes||'—')+(names(r)?'<br><small>Lavorato da: '+esc(names(r))+'</small>':'')+(actorMarkup?.(r)||'')+'</td><td><button type="button" class="btn secondary" data-sewing-open>Apri capo</button></td>';
   addSelection(tr.firstElementChild,r,false);tr.querySelector('[data-sewing-open]').onclick=()=>repairProductDetail(l.id,r.code);list.querySelector('tbody').append(tr);
  }
  if(!cardRows.length)list.querySelector('tbody').innerHTML='<tr><td colspan="9">Nessun intervento aperto. Consulta lo storico delle lavorazioni sotto.</td></tr>';
  first.before(list);
  const toolbar=document.createElement('section');toolbar.dataset.sewingBulk='';toolbar.className='panel sewing-toolbar';
  toolbar.innerHTML='<div class="sewing-view-tools"><div><label for="sewingCodeSearch">Cerca capi nel lotto</label><input id="sewingCodeSearch" type="search" autocomplete="off" placeholder="Codice, utilizzatore, tipo, taglia o reparto…"></div><div role="group" aria-label="Vista capi"><button type="button" class="btn secondary" data-sewing-view="cards">Schede</button><button type="button" class="btn secondary" data-sewing-view="list">Elenco</button></div></div><p id="sewingCodeSearchCount" role="status"></p><div class="sewing-selection-tools"><button type="button" class="btn secondary" id="sewingSelectAll">Seleziona risultati</button><button type="button" class="btn secondary" id="sewingClear">Deseleziona tutto</button><span id="sewingBulkCount" role="status"></span></div><div class="sewing-selection-tools">'+(userCan('products_manage')?'<button type="button" class="btn" id="sewingPrintLabels">Stampa etichette selezionate (0)</button><button type="button" class="btn secondary" id="sewingEditProducts">Modifica selezionati</button><button type="button" class="btn secondary" id="sewingNewProduct">Nuovo prodotto</button>':'')+(userCan('lots_work')?'<button type="button" class="btn secondary" id="sewingBulkOpen">Registra lavorazione</button><button type="button" class="btn secondary" id="sewingBulkLabels">Registra etichettatura eseguita</button>':'')+'</div><p class="sewing-selection-hint">La selezione è la stessa in Schede ed Elenco. La stampa prepara le etichette; registra l’etichettatura dopo averla eseguita sui capi.</p>';
  list.before(toolbar);
  function syncSelection(){document.querySelectorAll('#app [data-sewing-pick]').forEach(box=>box.checked=selected.has(box.dataset.sewingPick));updateCount()}
  function applyView(){if(grid)grid.classList.toggle('sewing-view-hidden',viewMode==='list');list.hidden=viewMode!=='list';toolbar.querySelectorAll('[data-sewing-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.sewingView===viewMode)))}
  function applySearch(){let found=0;for(const code of represented)if(matches(code))found++;document.querySelectorAll('#app [data-sewing-search-code]').forEach(el=>el.hidden=!matches(el.dataset.sewingSearchCode));$('#sewingCodeSearchCount').textContent=found+' capi trovati su '+represented.size;const tableCount=$('#sewingTableSearchCount');if(tableCount)tableCount.textContent=[...summary.querySelectorAll('tbody tr[data-sewing-search-code]')].filter(r=>!r.hidden).length+' prodotti trovati';syncSelection()}
  const input=$('#sewingCodeSearch');input.value=searchQuery;input.oninput=()=>{searchQuery=input.value;const tableInput=$('#sewingTableSearch');if(tableInput)tableInput.value=searchQuery;applySearch()};
  toolbar.querySelectorAll('[data-sewing-view]').forEach(b=>b.onclick=()=>{viewMode=b.dataset.sewingView;try{localStorage.setItem('mycroclean.sewing.view',viewMode)}catch{}applyView()});
  $('#sewingSelectAll').onclick=()=>{for(const code of represented){const r=lotRows.get(code);if(matches(code)&&selectable(l,r))selected.add(code)}syncSelection()};
  $('#sewingClear').onclick=()=>{selected.clear();syncSelection()};
  if($('#sewingNewProduct'))$('#sewingNewProduct').onclick=()=>{if(userCan('products_manage'))newGarment()};
  if($('#sewingBulkOpen'))$('#sewingBulkOpen').onclick=()=>open();
  if($('#sewingBulkLabels'))$('#sewingBulkLabels').onclick=()=>open('relabel');
  if($('#sewingPrintLabels'))$('#sewingPrintLabels').onclick=async()=>{
   if(!userCan('products_manage'))return notify('Non sei abilitato alla gestione delle etichette.');
   const {l:lot,rows}=currentSelection(),codes=rows.filter(r=>labelEligible(lot,r)).map(r=>r.code);
   if(!codes.length||lotActionBusy||labelOpening)return;labelOpening=true;const b=$('#sewingPrintLabels');b.disabled=true;
   try{await openLabelEditor(codes)}catch(e){notify(e.message||'Impossibile aprire le etichette.')}finally{labelOpening=false;updateCount()}
  };
  if($('#sewingEditProducts'))$('#sewingEditProducts').onclick=async()=>{
   if(!userCan('products_manage')||lotActionBusy)return;
   const {l:lot,rows}=currentSelection(),codes=rows.filter(r=>labelEligible(lot,r)).map(r=>r.code);if(!codes.length)return;
   const editedLot=lotId;
   await productEditDialog(codes,done=>{if(lotId===editedLot)done.forEach(code=>selected.delete(code));if(window.floor?.active)floor.draw();else repairDetail(editedLot)});
  };
  if(summary){
   const tools=toolbar.cloneNode(true);tools.classList.add('sewing-table-tools');
   tools.querySelector('[role=group]')?.remove();tools.querySelector('#sewingNewProduct')?.remove();
   const mirroredIds=new Map([['sewingCodeSearch','sewingTableSearch'],['sewingCodeSearchCount','sewingTableSearchCount']]);
   for(const el of tools.querySelectorAll('[id]')){const id=el.id;el.id=mirroredIds.get(id)||id+'Table';if(!mirroredIds.has(id))el.dataset.sewingMirror=id;}
   tools.querySelector('label').htmlFor='sewingTableSearch';tools.querySelector('label').textContent='Cerca prodotti e interventi';
   const tableInput=tools.querySelector('input');tableInput.value=searchQuery;tableInput.oninput=()=>{searchQuery=tableInput.value;input.value=searchQuery;applySearch()};
   for(const b of tools.querySelectorAll('button[data-sewing-mirror]'))b.onclick=()=>document.getElementById(b.dataset.sewingMirror)?.click();
   const select=tools.querySelector('[data-sewing-mirror="sewingSelectAll"]');select.textContent='Seleziona tutti i risultati';
   select.onclick=()=>{for(const row of summary.querySelectorAll('tbody tr[data-sewing-search-code]')){const r=lotRows.get(row.dataset.sewingSearchCode);if(!row.hidden&&r&&selectable(l,r))selected.add(r.code)}syncSelection()};
   const header=summary.querySelector('.panelhead');if(header)header.after(tools);else summary.prepend(tools);
  }
  applyView();applySearch();
 }
 function updateCount(){
  const {l,rows}=currentSelection(),work=rows.filter(r=>eligible(l,r)),labels=userCan('products_manage')?rows.filter(r=>labelEligible(l,r)):[];
  const all=$('#sewingSelectAll');if(all)all.disabled=!l||l.archived||!userCan('lots_work')&&!userCan('products_manage');
  const clear=$('#sewingClear');if(clear)clear.disabled=!selected.size;
  const count=$('#sewingBulkCount');if(count)count.textContent=selected.size+' capi selezionati';
  const b=$('#sewingBulkOpen');if(b)b.disabled=!work.length||lotActionBusy;
  const labelWork=$('#sewingBulkLabels');if(labelWork)labelWork.disabled=!work.some(r=>r.relabel)||lotActionBusy;
  const edit=$('#sewingEditProducts');if(edit){edit.disabled=!labels.length||lotActionBusy;edit.textContent='Modifica selezionati ('+labels.length+')'}
  const print=$('#sewingPrintLabels');if(print){print.disabled=!labels.length||lotActionBusy||labelOpening;print.textContent='Stampa etichette selezionate ('+labels.length+')'}
  document.querySelectorAll('[data-sewing-mirror]').forEach(el=>{const original=document.getElementById(el.dataset.sewingMirror);if(!original)return;if(el.dataset.sewingMirror!=='sewingSelectAll')el.textContent=original.textContent;if('disabled' in el)el.disabled=original.disabled});
 }
 function open(preferredKind){if(!lotMutationAllowed()||!userCan('lots_work')||!selected.size)return;show(`<h2>Registra lavorazione · ${selected.size} capi selezionati</h2><p>Riparato da: <b>${esc(cloudUser.name||cloudUser.email)}</b></p><p>Lo stesso intervento sarà registrato sui capi indicati nel riepilogo qui sotto. Quantità e minuti sono <b>per singolo capo</b>. Viene chiusa solo l’attività scelta.</p><form id="sewingBulkForm"><label>Attività da completare<select name="kind">${kinds.map(k=>`<option value="${k}">${esc(repairKinds[k])}</option>`).join('')}</select></label><label>Tipo intervento<select name="type" required onchange="repairWorkDefaults(this.form)"><option value="">Seleziona…</option>${repairTypes().filter(t=>t.repairActive).map(t=>`<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</select></label><label>Quantità per capo<input name="quantity" type="number" min="1" step="1" value="1" required oninput="repairWorkDefaults(this.form)"></label><label>Minuti per capo<input name="minutes" type="number" min="0" step="0.01" value="0" required></label><p id="repairWorkPrice" class="wide"></p><div id="sewingBulkPreview" class="wide" role="status"></div><label class="wide">Note per ogni capo<textarea name="notes" maxlength="500"></textarea></label><label class="wide"><span><input type="checkbox" name="allowRepeat"> Confermo di ripetere eventuali interventi già registrati</span></label><p class="wide" id="sewingBulkError" role="alert"></p><div class="wide"><button class="btn">Salva intervento sui selezionati</button><button type="button" class="btn secondary" onclick="document.querySelector('#modal').close()">Annulla</button></div></form>`);const codes=[...selected],id=lotId;const form=$('#sewingBulkForm');const l=db.lots.find(l=>l.id===id);form.elements.kind.value=preferredKind||kinds.find(k=>codes.some(c=>l.rows.some(r=>r.code===c&&eligible(l,r,k))))||'repair';form.addEventListener('change',()=>preview(form,id,codes));form.addEventListener('input',()=>preview(form,id,codes));form.onsubmit=e=>submit(e,id,form.sewingCodes||[]);preview(form,id,codes)}
 function preview(form,id,codes){
  const l=db.lots.find(l=>l.id===id),kind=form.elements.kind.value,ready=[],excluded=[];
  for(const code of codes){const r=l?.rows.find(r=>r.code===code);if(r&&eligible(l,r,kind))ready.push(code);else excluded.push({code,reason:!r?'Capo non disponibile':repairWashMessage(id,code)||(['Uscito','Dismesso'].includes(r.state)?r.state:l.archived?'Lotto archiviato':'Attività “'+repairKinds[kind]+'” non aperta')})}
  form.sewingCodes=ready;
  $('#sewingBulkPreview').innerHTML='<b>'+ready.length+' di '+codes.length+' capi saranno lavorati</b><p>'+ready.map(c=>esc(repairCode(c))).join(', ')+'</p>'+(excluded.length?'<p>Restano esclusi:</p><ul>'+excluded.map(x=>'<li>'+esc(repairCode(x.code))+' · '+esc(x.reason)+'</li>').join('')+'</ul>':'')+(!ready.length?'<p>Scegli un’altra attività oppure modifica la selezione.</p>':'');
  const b=form.querySelector('button:not([type])');b.textContent='Salva intervento su '+ready.length+' capi';b.disabled=!ready.length||lotActionBusy;
  const t=repairTypes().find(t=>t.id===form.elements.type.value),q=Number(form.elements.quantity.value);if(t&&t.unit==='piece'&&Number.isFinite(q))$('#repairWorkPrice').textContent='Importo per capo: '+euro3(t.priceMills*q)+' · Totale '+ready.length+' capi: '+euro3(t.priceMills*q*ready.length);
 }
 async function submit(e,id,codes){
  e.preventDefault();const form=e.target;if(form.sewingRequest){const req=form.sewingRequest;await sewingPerform(form,req.action,id,req.payload.items,()=>{req.payload.items.forEach(x=>selected.delete(x.code));repairDetail(id)});updateCount();return}const f=new FormData(form),kind=f.get('kind'),quantity=Number(f.get('quantity')),minutes=Math.round(Number(f.get('minutes'))*100),err=$('#sewingBulkError');
  if(!codes.length||!kinds.includes(kind)||!f.get('type')||!Number.isSafeInteger(quantity)||quantity<1||!Number.isSafeInteger(minutes)||minutes<0){err.textContent='Controlla tipo, quantità e minuti.';return}
  await sewingPerform(form,'add',id,codes.map(code=>({code,kind,typeId:f.get('type'),quantity,minutesHundredths:minutes,notes:String(f.get('notes')||'').trim(),complete:true,requirePending:true,allowRepeat:f.has('allowRepeat')})),()=>{codes.forEach(c=>selected.delete(c));repairDetail(id);notify(codes.length+' capi: intervento salvato.')});
  updateCount();
 }

 const style=document.createElement('style');style.textContent=`
.sewing-toolbar{padding:16px;margin:16px 0}.sewing-view-tools{display:flex;align-items:end;gap:16px;flex-wrap:wrap}.sewing-view-tools>div:first-child{flex:1;min-width:220px}.sewing-view-tools label{display:block;margin-bottom:6px}.sewing-view-tools input{width:100%;box-sizing:border-box}.sewing-view-tools [role=group]{display:flex;gap:8px}.sewing-view-tools [aria-pressed=true]{background:#233c74;color:#fff;border-color:#233c74}.sewing-selection-tools{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:12px}.sewing-selection-hint{font-size:13px;color:#65748c}.sewing-pick{display:inline-flex!important;align-items:center;gap:10px;cursor:pointer;min-height:44px;margin:0}.sewing-pick input{width:24px!important;height:24px;min-height:24px!important;flex:none;padding:0}.sewing-product-list{max-width:100%;min-width:0}.sewing-product-list .scroll{overflow-x:auto;max-width:100%}.sewing-product-list table{width:100%;min-width:1000px}.sewing-product-list td{white-space:normal;overflow-wrap:anywhere;vertical-align:top;padding:12px}.sewing-product-list th{white-space:nowrap}.sewing-list-status{display:block;margin-bottom:5px}.sewing-view-hidden,.sewing-product-list[hidden],#app [data-sewing-search-code][hidden]{display:none!important}.sewing-product-list caption{text-align:left;padding:12px;font-weight:bold}@media(max-width:600px){.sewing-toolbar{padding:12px}.sewing-view-tools>div:first-child{min-width:0;flex-basis:100%}.sewing-view-tools [role=group]{width:100%}.sewing-view-tools [role=group] button{flex:1}.sewing-selection-tools .btn{white-space:normal;min-height:44px}.sewing-selection-tools>span{flex-basis:100%}}
`;document.head.append(style);
 const old=repairDetail;repairDetail=function(...args){const result=old(...args);decorate();return result};
 if(window.floor){const draw=floor.draw;floor.draw=function(...args){const r=draw.apply(this,args);decorate();return r}}
})();
