/* DDT-linked packing, pooled inventory, fixed and custom-quantity shipments. */
(function(){
'use strict';
const name='Mascherine · Confezionamento',M=window.MaskStock={query:'',offset:0,rows:[],request:0,stock:0,historyRows:[],historyRequest:0};
const loadInfo=r=>r.last_loaded_at?'Ultimo carico: '+new Date(r.last_loaded_at).toLocaleString('it-IT',{timeZone:'Europe/Rome'})+' · Caricato da: '+(r.last_loaded_by||'Utente non disponibile'):'Nessun carico registrato';
const fmt=n=>Number(n||0).toLocaleString('it-IT');
const err=e=>Object.entries({INSUFFICIENT_GLOBAL_STOCK:'Giacenza complessiva insufficiente per la quantità richiesta. Aggiorna la giacenza e verifica gli scarichi.',GLOBAL_SHIPMENT_REQUIRED:'Lo scarico è ora unico e svincolato dal DDT. Aggiorna la pagina e usa Scarica 250 mascherine.',SHIPMENT_MUST_BE_250:'Ogni scarico è di 250 pezzi. Per eliminare uno scarico errato usa Annulla movimento.',EXCEEDS_RECEIVED:'Non puoi imbustare più pezzi di quelli rientrati e ancora da confezionare.',INSUFFICIENT_STOCK:'Quantità insufficiente: verifica gli scarichi precedenti prima di ridurre o annullare il carico.',RETURN_PENDING:'Attendi la sincronizzazione del rientro o dello storno DDT.',SYNC_STALE:'Sincronizzazione Airtable non aggiornata. Attendi e aggiorna.',CANCEL_REASON_REQUIRED:'Inserisci il motivo.',MOVEMENT_ALREADY_REVERSED:'Movimento già modificato o annullato. Riapri lo storico.',REQUEST_CONFLICT:'Richiesta già utilizzata. Chiudi e riapri la finestra.',INVALID_MOVEMENT:'Movimento non modificabile.',SUPPLIER_DDT_REQUIRED:'Inserisci il numero del DDT del fornitore (massimo 120 caratteri).',INVALID_EXPECTED_QUANTITY:'Inserisci i pezzi previsti per questo carico, da 0 a 1.000.000.',INVALID_QUANTITY:'Inserisci un numero intero di pezzi maggiore di zero.',PERMISSION_DENIED:'Non hai il permesso per questa operazione.'}).find(([k])=>(e.message||'').includes(k))?.[1]||e.message||'Operazione non completata';
M.rpc=async(a,p={})=>{const {data,error}=await appSupabase.rpc('laundry_mask_stock',{p_action:a,p});if(error)throw error;return data};
M.open=()=>window.floor?.active?floor.mask():go(name);
const controls=r=>`${userCan('lots_work')?`<button class="btn" onclick="MaskStock.move('${r.id}')">Carica imbustati</button>`:''}<button class="btn secondary" onclick="MaskStock.history('${r.id}')">${userCan('planning_delete')?'Modifica / Annulla':'Storico carichi'}</button>`;
const ddtLink=r=>`<button class="link mask-ddt" onclick="MaskStock.openLoad('${r.id}')">DDT ${esc(r.data.number)} →</button>`;
M.view=function(){
 current=null;const app=$('#app');app.classList.remove('floor-lot','floor-repairs');app.classList.toggle('mask-floor-view',!!window.floor?.active);
 app.innerHTML=heading(name,'Carichi per DDT. Scarichi da 250 pezzi o con quantità a scelta dalla giacenza complessiva.',`<button class="btn secondary" onclick="window.floor?.active?floor.instructions():go('Istruzioni')">Come si usa</button><button class="btn secondary" id="maskRefresh" onclick="MaskStock.load()">Aggiorna elenco</button>`)+`<section class="panel mask-global"><h2>Magazzino mascherine imbustate</h2><p id="maskTotals" role="status">Caricamento giacenza…</p><div class="tools">${userCan('lots_work')?'<button class="btn" onclick="MaskStock.move()">Nuovo carico imbustati</button><button class="btn" id="maskShip" onclick="MaskStock.ship()" disabled>Scarica 250 mascherine imbustate</button><button class="btn secondary" id="maskShipCustom" onclick="MaskStock.ship(true)" disabled>Scarica quantità a scelta</button>':''}<button class="btn secondary" onclick="MaskStock.history(null)">Scarichi · Storico / Correzioni</button></div><p id="maskRefreshStatus" class="mask-hint" role="status"></p><p class="mask-hint">Lo scarico riguarda il totale del magazzino, anche con mascherine provenienti da DDT diversi. Non aggiorna Airtable.</p></section><section class="panel"><div class="tools"><label>Cerca fornitore, DDT o articolo<input class="search" value="${esc(M.query)}" oninput="MaskStock.query=this.value;MaskStock.offset=0;clearTimeout(MaskStock.timer);MaskStock.timer=setTimeout(()=>MaskStock.load(),300)"></label></div><p class="mask-hint">Elenco dal carico più recente. Per caricare: scegli il DDT e inserisci solo i pezzi imbustati adesso.</p><div id="maskRows" class="scroll"></div><div class="tools"><button class="btn secondary" onclick="MaskStock.export(false)">Esporta carichi CSV</button><button class="btn secondary" onclick="MaskStock.export(true)">Esporta carichi Excel</button></div></section>`;
 window.floor?.decorateMask?.();M.load();
};
M.load=async function(){const n=++M.request;const refresh=$('#maskRefresh'),status=$('#maskRefreshStatus');
 if(refresh){refresh.disabled=true;refresh.textContent='Aggiornamento…'}
 if(status)status.textContent='Lettura giacenza ed elenco dal database…';
 let timer;try{
 const d=await Promise.race([M.rpc('read',{query:M.query,offset:M.offset}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Aggiornamento non completato entro 20 secondi. Premi Aggiorna elenco per riprovare.')),20000)})]);if(n!==M.request||page!==name||!$('#maskRows'))return;M.rows=d.rows;M.stock=Number(d.stock);if(status)status.textContent='Elenco e giacenza aggiornati alle '+new Date().toLocaleTimeString('it-IT')+'. I rientri DDT arrivano dalla sincronizzazione Airtable, prevista ogni 5 minuti.';
 $('#maskTotals').innerHTML=`<strong class="mask-stock-number">${fmt(d.stock)} disponibili</strong><span>Imbustati: ${fmt(d.packed)} · Scaricati: ${fmt(d.shipped)} · Totali di tutto il magazzino</span>`;
 if($('#maskShip'))$('#maskShip').disabled=M.stock<250;
 if($('#maskShipCustom'))$('#maskShipCustom').disabled=M.stock<1;
 const warn=r=>Number(r.returned)<Number(r.packed)?'<p>Imbustati superiori ai rientri registrati di '+fmt(Number(r.packed)-Number(r.returned))+' pezzi. Vedi DDT fornitore e differenze nello storico carichi.</p>':'';
 const body=window.floor?.active?`<div class="mask-floor-list">${d.rows.map(r=>`<article class="mask-floor-card"><h2>${esc(r.data.supplierName)}</h2>${ddtLink(r)}<span class="mask-hint">${esc(r.data.date||'')}</span><p>${esc(r.data.description)}</p><p><b>${esc(loadInfo(r))}</b></p><dl><div><dt>Rientrati</dt><dd>${fmt(r.returned)}</dd></div><div><dt>Da imbustare</dt><dd>${fmt(Math.max(0,Number(r.returned)-Number(r.packed)))}</dd></div><div><dt>Imbustati</dt><dd>${fmt(r.packed)}</dd></div></dl>${warn(r)}<div class="mask-actions">${controls(r)}</div></article>`).join('')}</div>`:`<table class="mask-table"><thead><tr><th>Fornitore / DDT / Articolo</th><th>Rientrati</th><th>Da imbustare</th><th>Imbustati</th><th>Azioni</th></tr></thead><tbody>${d.rows.map(r=>`<tr><td data-label="Articolo"><b>${esc(r.data.supplierName)}</b><br>${ddtLink(r)} · ${esc(r.data.date||'')}<p>${esc(r.data.description)}</p><p><b>${esc(loadInfo(r))}</b></p>${warn(r)}</td><td data-label="Rientrati">${fmt(r.returned)}</td><td data-label="Da imbustare">${fmt(Math.max(0,Number(r.returned)-Number(r.packed)))}</td><td data-label="Imbustati">${fmt(r.packed)}</td><td data-label="Azioni">${controls(r)}</td></tr>`).join('')}</tbody></table>`;
 $('#maskRows').innerHTML=(d.rows.length?body:'<p class="empty">Nessuna riga DDT mascherine trovata.</p>')+`<div class="tools"><button class="btn secondary" ${M.offset===0?'disabled':''} onclick="MaskStock.offset-=50;MaskStock.load()">Precedente</button><span>${d.total} righe · pagina ${Math.floor(M.offset/50)+1}</span><button class="btn secondary" ${M.offset+50>=d.total?'disabled':''} onclick="MaskStock.offset+=50;MaskStock.load()">Successiva</button></div>`;
 }catch(e){if(n===M.request&&page===name&&$('#maskRows')){if(status)status.textContent='Aggiornamento non riuscito. '+err(e);$('#maskRows').innerHTML=`<p role="alert">${esc(err(e))}</p>`;if($('#maskShip'))$('#maskShip').disabled=true;if($('#maskShipCustom'))$('#maskShipCustom').disabled=true;}}finally{clearTimeout(timer);if(n===M.request&&page===name&&refresh){refresh.disabled=false;refresh.textContent='Aggiorna elenco'}}
};
M.openLoad=id=>userCan('lots_work')?M.move(id):M.history(id);
M.move=async function(id){
 if(!userCan('lots_work'))return;
 const request=M.receiptRequest=(M.receiptRequest||0)+1;
 show('<h2>Carica mascherine imbustate</h2><p id="maskDdtLoading">Caricamento DDT…</p>');
 try{
  const rows=[];
  for(let offset=0;;offset+=50){
   const d=await M.rpc('read',{query:'',offset});
   if(request!==M.receiptRequest||!$('#maskDdtLoading')||!$('#modal').open)return;
   rows.push(...d.rows);if(offset+50>=Number(d.total||0)||!d.rows.length)break;
  }
  M.receiptRows=rows;
  show(`<h2>Carica mascherine imbustate</h2><form id="maskMove">
  <label class="wide">DDT del fornitore<input name="supplierDdt" maxlength="120" placeholder="Numero del DDT ricevuto dal fornitore" required></label>
  <label class="wide">Nostro DDT di riferimento<select name="lineId" id="maskReceiptDdt" required onchange="MaskStock.receiptDdtChanged()"><option value="">Seleziona il nostro DDT…</option>${rows.map(r=>`<option value="${esc(r.id)}" ${r.id===id?'selected':''}>DDT ${esc(r.data.number)} · ${esc(r.data.supplierName)} · ${esc(r.data.date||'')} · ${esc(r.data.description)} · ${esc(loadInfo(r))}</option>`).join('')}</select></label>
  <p class="wide" id="maskReceiptInfo"></p>
  <label>Pezzi previsti per questo carico<input name="expectedQuantity" id="maskExpected" type="number" min="0" max="1000000" step="1" required oninput="MaskStock.receiptDifference()"></label>
  <label>Pezzi effettivi ricevuti imbustati<input name="quantity" id="maskActual" type="number" min="1" max="1000000" step="1" required oninput="MaskStock.receiptDifference()"></label>
  <p class="wide" id="maskDifference" role="status"></p>
  <p class="wide">Inserisci solo i pezzi di questo carico, non il totale già registrato. Puoi indicare più o meno pezzi del previsto. La giacenza aumenta dei pezzi effettivi; i dati originali del DDT in Airtable non vengono modificati.</p>
  <label class="wide">Note<textarea name="notes" maxlength="2000"></textarea></label><p class="wide" id="maskError" role="alert"></p>
  <div class="wide"><button class="btn" type="submit" ${rows.length?'':'disabled'}>Conferma carico</button><button class="btn secondary" type="button" onclick="$('#modal').close()">Indietro</button></div></form>`);
  M.receiptDdtChanged();M.submitMove(null,'pack');
 }catch(e){if(request===M.receiptRequest&&$('#maskDdtLoading'))show(`<p role="alert">${esc(err(e))}</p><button class="btn secondary" onclick="MaskStock.move()">Riprova</button>`)}
};
M.receiptDdtChanged=function(){
 const r=M.receiptRows?.find(r=>r.id===$('#maskReceiptDdt')?.value);
 $('#maskExpected').value=r?Math.max(0,Number(r.returned||r.sent||0)-Number(r.packed||0)):'';
 $('#maskActual').value='';
 $('#maskReceiptInfo').textContent=r?'DDT '+r.data.number+' · '+r.data.supplierName+' · Inviati: '+fmt(r.sent)+' · Rientrati registrati: '+fmt(r.returned)+' · Già caricati imbustati: '+fmt(r.packed):'Seleziona il DDT da collegare al carico.';
 M.receiptDifference();
};
M.receiptDifference=function(){
 const actual=$('#maskActual').value,expected=$('#maskExpected').value,difference=Number(actual)-Number(expected);
 $('#maskDifference').textContent=actual===''||expected===''?'Indica i pezzi previsti ed effettivi per vedere la differenza.':'Differenza: '+(difference>0?'+':'')+fmt(difference)+' pezzi · Da aggiungere alla giacenza: '+fmt(actual);
};
M.receiptSummary=function(r){
 const d=r.receipt_data;if(!d?.supplierDdt)return '';
 const difference=Math.abs(Number(r.quantity))-Number(d.expectedQuantity);
 return `<p><b>DDT fornitore:</b> ${esc(d.supplierDdt)} · <b>Nostro DDT:</b> ${esc(d.ddtNumber)} · ${esc(d.supplierName)}</p><p>Previsti per il carico: ${fmt(d.expectedQuantity)} · Effettivi: ${fmt(Math.abs(Number(r.quantity)))} · Differenza: ${difference>0?'+':''}${fmt(difference)}</p>`;
};
M.ship=function(custom=false){if(!userCan('lots_work'))return;if(custom){
 if(M.stock<1)return notify('Nessuna mascherina disponibile da scaricare.');
 show(`<h2>Scarica quantità a scelta</h2><p>Giacenza complessiva visualizzata: <b>${fmt(M.stock)}</b> pezzi.</p><form id="maskMove"><label>Mascherine da scaricare<input type="number" inputmode="numeric" name="quantity" min="1" max="${Math.min(M.stock,1000000)}" step="1" required autofocus></label><p class="wide">Inserisci il numero di singole mascherine che escono dal magazzino. La quantità confermata verrà sottratta alla giacenza, senza scegliere un DDT.</p><label class="wide">Destinazione / note<textarea name="notes" maxlength="2000"></textarea></label><p class="wide" id="maskError" role="alert"></p><div class="wide"><button class="btn" type="submit">Conferma scarico</button><button class="btn secondary" type="button" onclick="$('#modal').close()">Indietro</button></div></form>`);
 M.submitMove(null,'ship');return;
 }if(M.stock<250)return notify('Servono almeno 250 mascherine imbustate disponibili.');
 show(`<h2>Scarica 250 mascherine imbustate</h2><p>Giacenza complessiva visualizzata: <b>${fmt(M.stock)}</b> pezzi.<br>Dopo questo scarico: <b>${fmt(M.stock-250)}</b> pezzi, salvo movimenti di altri operatori.</p><form id="maskMove"><input type="hidden" name="quantity" value="250"><p class="wide"><b>250 pezzi</b> · Nessun DDT da scegliere. Conferma solo quando escono dal magazzino.</p><label class="wide">Destinazione / note<textarea name="notes" maxlength="2000"></textarea></label><p class="wide" id="maskError" role="alert"></p><div class="wide"><button class="btn" type="submit">Conferma scarico di 250</button><button class="btn secondary" type="button" onclick="$('#modal').close()">Indietro</button></div></form>`);
 M.submitMove(null,'ship');
};
M.submitMove=function(lineId,kind){const requestId=crypto.randomUUID();$('#maskMove').onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector('[type=submit]');if(b.disabled)return;b.disabled=true;const f=new FormData(e.target),quantity=Number(f.get('quantity'));try{if(!Number.isSafeInteger(quantity)||quantity<1||quantity>1000000)throw new Error('INVALID_QUANTITY');if(kind==='ship'&&quantity>M.stock)throw new Error('INSUFFICIENT_GLOBAL_STOCK');await M.rpc('move',{requestId,lineId:kind==='pack'?f.get('lineId'):lineId,kind,quantity,notes:f.get('notes'),...(kind==='pack'?{supplierDdt:f.get('supplierDdt'),expectedQuantity:Number(f.get('expectedQuantity'))}:{})});$('#modal').close();notify(kind==='ship'?`Scaricate ${fmt(quantity)} mascherine. Giacenza aggiornata.`:'Carico imbustati registrato.');M.load()}catch(ex){$('#maskError').textContent=err(ex);b.disabled=false}}};
M.historyText=function(r){
 const status=r.reverses_id?'Storno':r.corrected?'Modificato':r.reversed?'Annullato':r.corrects_id?'Corretto':'';
 return [r.kind==='pack'?'Carico imbustati':'Scarico',r.quantity,fmt(r.quantity),r.created_at,new Date(r.created_at).toLocaleString('it-IT'),r.actor_name,r.actor_email,r.receipt_data?.supplierDdt,r.receipt_data?.ddtNumber,r.receipt_data?.supplierName,r.notes,r.correction_reason,status,r.ddt_data?.number,r.ddt_data?.supplierName,r.ddt_data?.description].join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('it-IT');
};
M.filterHistory=function(value){
 M.historyQuery=value;M.historyOffset=0;M.drawHistory();
};
M.drawHistory=function(){
 if(!$('#maskHistoryResults'))return;
 const words=(M.historyQuery||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('it-IT').trim().split(/\s+/).filter(Boolean);
 const rows=M.historyRows.filter(r=>{const text=M.historyText(r);return words.every(w=>text.includes(w))});
 M.historyOffset=Math.min(M.historyOffset||0,Math.max(0,Math.ceil(rows.length/50)-1)*50);
 const offset=M.historyOffset;
 $('#maskHistoryResults').innerHTML=rows.slice(offset,offset+50).map(r=>`<article class="bottom"><b>${r.kind==='pack'?'Carico imbustati':'Scarico'}: ${fmt(r.quantity)} pezzi ${r.reverses_id?'· Storno':r.corrected?'· Modificato':r.reversed?'· Annullato':r.corrects_id?'· Corretto':''}</b><p>${esc(new Date(r.created_at).toLocaleString('it-IT'))} · ${esc(r.actor_name)}</p>${r.kind==='ship'?`<p>${r.line_id?'Scarico precedente collegato al DDT '+esc(r.ddt_data?.number||''):'Scarico complessivo · senza DDT'}</p>`:''}${M.receiptSummary(r)}<p>${esc(r.notes)}</p>${r.correction_reason?`<p>Motivo: ${esc(r.correction_reason)}</p>`:''}${userCan('planning_delete')&&!r.reversed&&!r.reverses_id?`<div class="tools"><button class="btn" onclick="MaskStock.correct('${r.id}')">${r.line_id?'Modifica':'Modifica note'}</button><button class="btn secondary" onclick="MaskStock.cancel('${r.id}')">Annulla movimento</button></div>`:''}</article>`).join('')||'<p>Nessun movimento trovato.</p>';
 $('#maskHistoryCount').textContent=rows.length+' movimenti trovati su '+M.historyRows.length+' · Pagina '+(Math.floor(offset/50)+1)+' di '+Math.max(1,Math.ceil(rows.length/50));
 $('#maskHistoryPrev').disabled=offset===0;$('#maskHistoryNext').disabled=offset+50>=rows.length;
};
M.historyPage=function(delta){M.historyOffset=Math.max(0,(M.historyOffset||0)+delta);M.drawHistory()};
M.history=async function(id,offset=0){
 const n=++M.historyRequest;
 if(M.historyContext!==id)M.historyQuery='';
 M.historyContext=id;M.historyOffset=offset;
 show('<h2>Movimenti</h2><p id="maskHistoryLoading" role="status">Caricamento dello storico…</p>');
 try{
  const rows=[];
  for(let start=0;;start+=50){
   const d=await M.rpc('history',id?{lineId:id,offset:start}:{scope:'shipments',offset:start});
   if(n!==M.historyRequest||!$('#maskHistoryLoading')||!$('#modal').open)return;
   rows.push(...d.rows);
   $('#maskHistoryLoading').textContent='Caricamento dello storico: '+rows.length+' di '+Number(d.total||rows.length)+' movimenti…';
   if(start+50>=Number(d.total||0)||!d.rows.length)break;
  }
  M.historyRows=rows.sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)||String(b.id).localeCompare(String(a.id)));
  show(`<h2>${id?'Carichi del DDT':'Scarichi del magazzino'}</h2><p>Scegli il movimento da modificare o annullare. La giacenza viene ricalcolata.</p><div class="tools"><label style="flex:1">Cerca nello storico<input id="maskHistorySearch" type="search" class="search" style="width:100%" value="${esc(M.historyQuery||'')}" placeholder="Data, quantità, operatore, destinazione o note…" oninput="MaskStock.filterHistory(this.value)"></label><button class="btn secondary" onclick="$('#maskHistorySearch').value='';MaskStock.filterHistory('');$('#maskHistorySearch').focus()">Azzera ricerca</button></div><p id="maskHistoryCount" role="status"></p><div id="maskHistoryResults"></div><div class="tools"><button id="maskHistoryPrev" class="btn secondary" onclick="MaskStock.historyPage(-50)">Precedente</button><button id="maskHistoryNext" class="btn secondary" onclick="MaskStock.historyPage(50)">Successiva</button><button class="btn secondary" onclick="$('#modal').close()">Chiudi</button></div>`);
  M.drawHistory();
 }catch(e){if(n===M.historyRequest&&$('#maskHistoryLoading')&&$('#modal').open)show(`<p role="alert">${esc(err(e))}</p><button class="btn secondary" onclick="MaskStock.history(MaskStock.historyContext)">Riprova</button>`)}
};
M.cancel=function(id){if(!userCan('planning_delete'))return;const r=M.historyRows.find(x=>x.id===id);if(!r)return;const context=M.historyContext;show(`<h2>Annulla ${r.kind==='pack'?'carico':'scarico'} di ${fmt(r.quantity)} pezzi</h2><form id="maskCancel"><label class="wide">Motivo<textarea name="notes" required maxlength="2000"></textarea></label><p class="wide">La quantità sarà stornata e la giacenza aggiornata. Il movimento resta nello storico.</p><p id="maskError" class="wide" role="alert"></p><div class="wide"><button class="btn" type="submit">Conferma annullamento</button><button class="btn secondary" type="button" onclick="MaskStock.history(MaskStock.historyContext)">Indietro</button></div></form>`);$('#maskCancel').onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector('[type=submit]');if(b.disabled)return;b.disabled=true;try{await M.rpc('cancel',{movementId:id,notes:new FormData(e.target).get('notes')});notify('Movimento annullato. Giacenza aggiornata.');M.load();await M.history(context)}catch(ex){$('#maskError').textContent=err(ex);b.disabled=false}}};
M.correct=function(id){if(!userCan('planning_delete'))return;const r=M.historyRows.find(x=>x.id===id);if(!r||r.reversed||r.reverses_id)return;const requestId=crypto.randomUUID(),context=M.historyContext,fixed=!r.line_id&&r.kind==='ship';
 show(`<h2>Modifica ${r.kind==='pack'?'carico imbustati':'scarico'}</h2><p>Movimento originale: ${fmt(r.quantity)} pezzi.</p><form id="maskCorrect">${fixed?`<p class="wide">Scarico di ${fmt(r.quantity)} pezzi. Per cambiarne la quantità, annulla il movimento e registra lo scarico corretto.</p><input type="hidden" name="quantity" value="${Number(r.quantity)}">`:`<label>Quantità corretta di questo movimento<input name="quantity" type="number" inputmode="numeric" min="1" max="1000000" step="1" value="${Number(r.quantity)}" required></label>`}<label class="wide">Note / destinazione<textarea name="notes" maxlength="2000">${esc(r.notes||'')}</textarea></label><label class="wide">Motivo della modifica<textarea name="reason" maxlength="2000" required></textarea></label><p id="maskError" class="wide" role="alert"></p><div class="wide"><button class="btn" type="submit">Salva modifica</button><button class="btn secondary" type="button" onclick="MaskStock.history(MaskStock.historyContext)">Indietro</button></div></form>`);
 $('#maskCorrect').onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector('[type=submit]');if(b.disabled)return;b.disabled=true;const f=new FormData(e.target);try{await M.rpc('correct',{requestId,movementId:id,quantity:Number(f.get('quantity')),notes:f.get('notes'),reason:f.get('reason')});notify('Movimento corretto.');M.load();await M.history(context)}catch(ex){$('#maskError').textContent=err(ex);b.disabled=false}};
};
M.export=async function(excel){try{let rows=[];const query=M.query;for(let offset=0;;offset+=50){const d=await M.rpc('read',{query,offset});rows.push(...d.rows);if(offset+50>=d.total)break}const t=[['Fornitore','DDT','Articolo','Rientrati','Da imbustare','Imbustati'],...rows.map(r=>[r.data.supplierName,r.data.number,r.data.description,r.returned,Math.max(0,Number(r.returned)-Number(r.packed)),r.packed])];if(excel){const w=XLSX.utils.book_new();XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet(t),'Carichi mascherine');XLSX.writeFile(w,'carichi-mascherine.xlsx')}else rentalCsv(t,'carichi-mascherine.csv')}catch(e){notify(err(e))}};
const style=document.createElement('style');style.textContent=`.mask-global{padding:20px}.mask-global .tools{padding:0}#maskTotals{display:flex;flex-direction:column;gap:8px}.mask-stock-number{font-size:28px;color:#243d79}.mask-hint{padding:0 20px;color:#637089;line-height:1.5}.mask-global .mask-hint{padding:0}.mask-ddt{font-size:inherit;font-weight:bold;white-space:normal}.mask-table{width:100%;table-layout:fixed}.mask-table th,.mask-table td{white-space:normal!important;overflow-wrap:anywhere;vertical-align:top;padding:12px!important}.mask-table th:first-child{width:40%}.mask-table th:last-child{width:25%}.mask-table td button{margin:5px 0;max-width:100%;white-space:normal}.mask-table td:last-child button{display:block}.mask-floor-list{display:grid;gap:16px;padding:16px}.mask-floor-card{border:1px solid #dce3ed;border-radius:16px;padding:20px;background:white;overflow-wrap:anywhere}.mask-floor-card h2{margin:0 0 8px}.mask-floor-card dl{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.mask-floor-card dl div{padding:12px;background:#f4f6fb;border-radius:10px}.mask-floor-card dd{margin:6px 0 0;font-size:25px;font-weight:bold;color:#243d79}.mask-floor-card dt{font-size:14px}.mask-actions{display:flex;gap:12px;flex-wrap:wrap}.mask-floor-view .btn,.mask-floor-view .mask-ddt{min-height:48px;font-size:17px}.floor-mode #maskMove input,.floor-mode #maskCorrect input{font-size:24px;min-height:56px}.floor-mode #maskMove .btn,.floor-mode #maskCorrect .btn,.floor-mode #maskCancel .btn{min-height:52px;font-size:18px}@media(max-width:700px){.mask-table,.mask-table tbody{display:block}.mask-table thead{display:none}.mask-table tr{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border-bottom:2px solid #ddd}.mask-table td{display:block;border:0}.mask-table td:first-child,.mask-table td:last-child{grid-column:1/-1}.mask-table td:before{content:attr(data-label);display:block;font-size:12px;font-weight:bold}.mask-floor-card{padding:14px}.mask-floor-list{padding:10px}.mask-actions .btn{flex:1 1 100%}.mask-floor-card dl div{padding:8px}.mask-floor-card dd{font-size:22px}}`;document.head.append(style);
const prev=render;render=function(...a){if(window.floor?.active&&floor.screen==='mask'){M.view();return}const r=prev.apply(this,a);if(!cloudUser)return r;const nav=$('#nav');if(nav&&!$('#maskNav')){const b=document.createElement('button');b.id='maskNav';b.textContent='▤ '+name;b.onclick=M.open;const ddt=$('#ddtNav');nav.insertBefore(b,ddt?.nextSibling||[...nav.children].find(x=>/Istruzioni|Utenti/.test(x.textContent))||null)}if(page===name&&!current)M.view();return r};
})();
