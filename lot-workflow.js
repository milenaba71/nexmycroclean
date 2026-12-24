/* Keyboard scanners, lot annotations and the three registration phases. */
let lotFilters={query:'',types:[],notes:'',state:'',flag:''};
let lotPicks=new Set(),scanQueue=[],scanResults=[],scanErrors=[],scanTimer=null,activeScanJob=null,lotActionBusy=false,lotTypeChoice='';
const selectedProcessingBeforeQueue=selectedProcessing;
selectedProcessing=function(){if(activeScanJob?.phase==='Entrata')return ensureProcessing().find(p=>p.id===activeScanJob.processingId&&p.active);return selectedProcessingBeforeQueue()};
const assignProcessingBeforeQueue=assignProcessing;assignProcessing=function(){if(lotMutationAllowed())assignProcessingBeforeQueue()};
const openLotRepairsBeforeQueue=openLotRepairs;openLotRepairs=function(id){if(lotBusy())return notify('Attendi le scansioni in corso.');openLotRepairsBeforeQueue(id)};
function lotWritable(){return cloudUser&&cloudUser.role!=='viewer'}
function lotBusy(){return scanningBatch||scanQueue.length>0||lotActionBusy}
function lotMutationAllowed(){if(!lotWritable()){notify('Utente in sola lettura.');return false}if(lotBusy()){notify('Attendi il completamento delle scansioni in coda.');return false}return true}
function resolveBarcode(value){let code=String(value||'').trim(),exact=db.garments.find(g=>g.id===code);if(exact)return exact.id;let matches=db.garments.filter(g=>g.id.toUpperCase()===code.toUpperCase());return matches.length===1?matches[0].id:code}
// The server supplies this routing flag from the product type, never from a folding scan.
function lotRequiresFolding(r={}){
 const g=db.garments.find(g=>g.id===r.code),type=String(g?.type||'').trim();
 if(g){const label=type&&type.toLowerCase()!=='da definire'?type:String(g.id||'');return !/^(?:[0-9]+\s+)?materass[oi](?:$|[\s-])/i.test(label)}
 return !(r.requiresFolding===false&&r.foldingSkipReason==='mattress');
}
const rewashPendingMessage='Il capo è in attesa di rilavaggio. Confermalo in Uscita quando il lavoro risulta eseguito sul registro cartaceo.';
const rewashExitCancelled='Uscita rinviata. Rilavaggio ancora in sospeso.';
function rewashHistoryLabel(row){return Number(row.rewashCycles)>0?'RILAVATO':row.rewash?'Rilavaggio segnalato':''}
function rewashConfirmationButton(row,writable){
 if(stage!=='Uscita'||!writable||!row.rewashPending||!['Entrato','In lavorazione'].includes(row.state)||!userCan('lots_work'))return '';
 return '<button type="button" class="btn secondary" onclick="confirmLotRewash('+assetArg(row.code)+')">Conferma rilavaggio in Uscita</button>';
}
async function confirmLotRewash(code){
 if(!lotMutationAllowed()||window.floor?.flagSaving)return;
 lotActionBusy=true;
 try{
  const result=await promptExitRewash(code);
  if(result===null){detail();notify('Rilavaggio confermato. Scansiona il capo per registrare l’uscita.');}
  else if(result!==rewashExitCancelled)notify(result);
 }catch(error){notify(error.message);}
 finally{lotActionBusy=false}
}
async function promptExitRewash(code){
 const lotId=current?.id,owner=cloudUser?.email;
 const sameExit=()=>!!lotId&&!!owner&&current?.id===lotId&&stage==='Uscita'&&cloudUser?.email===owner;
 if(!sameExit()||!lotWritable()||!userCan('lots_work')||current.archived)return rewashPendingMessage;
 await cloudFlush();
 if(!sameExit())return 'Schermata cambiata. Riapri il lotto e riprova.';
 const expected=(cloudBase?.lots.find(lot=>lot.id===lotId)||current).rows.find(row=>row.code===code);
 if(!expected?.rewashPending)return 'Segnalazione cambiata. Aggiorna il lotto e riprova.';
 const garment=db.garments.find(item=>item.id===code);
 const needsFolding=lotRequiresFolding(expected),needsDrying=!!expected.requiresDrying;
 return new Promise(resolve=>{
  let result=rewashExitCancelled,saving=false;
  show(`<h2>Conferma rilavaggio in Uscita</h2><p>Capo <strong>${esc(productBarcode(garment)||code)}</strong></p>
   <form id="exitRewashForm">
    <label class="wide"><span><input type="checkbox" name="confirmed" required> Il capo è stato rilavato e l’intervento è registrato su carta.</span></label>
    ${needsFolding?'<label class="wide"><span><input type="checkbox" name="folding" required> Il capo è già stato piegato dopo il rilavaggio.</span></label>':''}
    ${needsDrying?'<label class="wide"><span><input type="checkbox" name="drying" required> Il capo è già stato asciugato dopo il rilavaggio.</span></label>':''}
    <p class="wide" role="status"></p><div class="wide tools"><button type="submit" class="btn">Conferma rilavaggio</button>
    <button type="button" class="btn secondary" data-rewash-cancel>Annulla</button></div>
   </form>`);
  const modal=$('#modal'),form=$('#exitRewashForm');
  const controls=[...form.querySelectorAll('button,input')],status=form.querySelector('[role=status]');
  const preventCancel=event=>{if(saving)event.preventDefault()};
  modal.addEventListener('cancel',preventCancel);
  modal.addEventListener('close',()=>{
   modal.removeEventListener('cancel',preventCancel);
   resolve(result);
  },{once:true});
  form.querySelector('[data-rewash-cancel]').onclick=()=>modal.close();
  form.onsubmit=async event=>{
   event.preventDefault();
   if(saving||!form.reportValidity())return;
   if(!sameExit()){status.textContent='Schermata cambiata. Riapri il lotto e riprova.';return;}
   const flags=new FormData(form);
   saving=true;controls.forEach(control=>control.disabled=true);
   status.textContent='Salvataggio in corso…';
   try{
    const {data,error}=await authRpcResult(()=>appSupabase.rpc('laundry_confirm_rewash',{p_payload:{
     lot_id:lotId,code,expected_row:expected,confirmed:flags.has('confirmed'),
     folding_confirmed:flags.has('folding'),drying_confirmed:flags.has('drying')
    }}));
    if(error)throw error;
    if(!['saved','already_completed'].includes(data?.status)||data.lot?.id!==lotId)
     throw Error('REWASH_CONFIRMATION_UNCERTAIN');
    if(!sameExit()){
     result='Rilavaggio confermato. Riapri il lotto per registrare l’uscita.';
    }else{
     sewingApplyResult(data);
     result=null;
    }
    modal.close();
   }catch(error){
    const messages={
     LOT_ITEM_CHANGED:'Il capo è cambiato. Aggiorna il lotto prima di confermare.',
     REWASH_ORIGINAL_CYCLE_OPEN:'Il ciclo originale del capo è ancora aperto. Verifica lo stato del capo.',
     REWASH_ORIGINAL_DRYING_OPEN:'L’asciugatura del ciclo originale risulta ancora aperta.',
     REWASH_FOLD_CONFIRMATION_REQUIRED:'Conferma che il capo è già stato piegato.',
     REWASH_DRY_CONFIRMATION_REQUIRED:'Conferma che il capo è già stato asciugato.'
    };
    status.textContent=messages[error.message]||'Conferma non ricevuta. Premi di nuovo Conferma rilavaggio per verificare la stessa registrazione.';
    if(!messages[error.message])result='Conferma del rilavaggio da verificare prima di registrare l’uscita.';
   }finally{
    saving=false;
    controls.forEach(control=>control.disabled=false);
   }
  };
 });
}
function lotReady(r){if(r.substituteFor&&(!r.completed||!r.foldedAt))return false;if(r.held)return false;if(!lotRequiresFolding(r)&&(!r.completed||(!r.washed&&r.washRequired!==false)||(r.requiresDrying&&r.dryState!=='done')))return false;return ['Entrato','In lavorazione'].includes(r.state)&&!r.repair&&!r.relabel&&!r.verify&&!r.rewashPending&&(!r.washBatchId||r.completed&&(!!r.foldedAt||!lotRequiresFolding(r)))}
function lotRowStatus(r){if(r.held&&!['Uscito','Dismesso'].includes(r.state))return 'Trattenuto';if(r.state==='Uscito')return r.discardReturnedAt?'Scarto uscito':'Uscito';if(r.state==='In lavaggio')return r.washBatchState==='blocked'?'Lavaggio interrotto':'In lavaggio';if(!lotRequiresFolding(r)&&lotReady(r)&&r.completed)return 'Pronto per l’uscita · Senza piegatura';if(r.rewashPending)return 'Da rilavare';if(r.washBatchId&&r.washed&&!r.completed)return r.repair||r.relabel||r.verify||r.rewashPending?'Interventi da completare':'Da lavorare · Piegatura';return lotReady(r)&&r.state==='In lavorazione'?'Pronto per l’uscita':r.state}
function restoreLotProcessing(){let active=ensureProcessing().filter(p=>p.active),previous=current.entryProcessingId||current.rows.at(-1)?.processingId;chosenProcessing=active.find(p=>p.id===previous)?.id||(active.length===1?active[0].id:'')}
openLot=function(id){if(lotBusy())return notify('Scansioni in corso.');clearTimeout(scanTimer);current=db.lots.find(l=>l.id===id);if(!current)return;page=current.archived?'Storico':'Lotti';stage='Entrata';lotFilters={query:'',types:[],notes:'',state:'',flag:''};lotPicks.clear();scanResults=[];scanErrors=[];restoreLotProcessing();render();$('#scan')?.focus()};
function lotSetStage(value){if(lotBusy())return notify('Attendi le scansioni in corso.');clearTimeout(scanTimer);stage=value;lotPicks.clear();if(stage==='Entrata')restoreLotProcessing();detail();$('#scan')?.focus()}
function lotAddProducts(){if(!lotMutationAllowed())return;lotFilters={query:'',types:[],notes:'',state:'',flag:''};lotSetStage('Entrata');notify('Scansiona nuovi prodotti: i barcode sconosciuti creeranno automaticamente la scheda del cliente del lotto. Nessun codice doppio viene accettato.')}
function lotClose(){if(lotBusy())return notify('Attendi le scansioni in corso.');clearTimeout(scanTimer);current=null;lotPicks.clear();render()}
const goBeforeScanner=go;go=function(p){if(current&&lotBusy())return notify('Attendi le scansioni in corso.');clearTimeout(scanTimer);goBeforeScanner(p)};
entryProcessing=function(){let list=ensureProcessing().filter(p=>p.active);return `<div class="tools" style="background:#f5f7fc;align-items:end"><label style="display:flex;flex-direction:column;gap:8px;flex:1">Lavaggio / lavorazione da eseguire *<select id="entryProcessing" ${lotWritable()?'':'disabled'} onchange="rememberLotProcessing(this.value)"><option value="">Seleziona una lavorazione…</option>${list.map(p=>`<option value="${esc(p.id)}" ${chosenProcessing===p.id?'selected':''}>${esc(p.name)}${p.wash?' · Con lavaggio':' · Senza lavaggio'}</option>`).join('')}</select></label><button class="btn secondary" ${lotWritable()?'':'disabled'} onclick="assignProcessing()">Assegna ai prodotti selezionati</button></div>`};
function rememberLotProcessing(value){chosenProcessing=value;if(lotWritable()){current.entryProcessingId=value;save()}$('#scan')?.focus()}
function lotFilterOptions(key){return [...new Set(current.rows.map(r=>String(db.garments.find(g=>g.id===r.code)?.[key]||'Da definire')))].sort((a,b)=>a.localeCompare(b,'it'))}
function lotFilterSelect(key,label){return `<label style="display:flex;flex-direction:column;gap:5px">${label}<select aria-label="Filtra lotto per ${label}" onchange="lotFilters.${key}=this.value;renderLotRows()"><option value="">Tutti</option>${lotFilterOptions(key).map(v=>`<option value="${esc(v)}" ${lotFilters[key]===v?'selected':''}>${esc(v)}</option>`).join('')}</select></label>`}
function lotProductSearch(query){
 const normalize=value=>String(value??'').normalize('NFD')
  .replace(/[\u0300-\u036f\u200b-\u200d\ufeff]/g,'').replace(/['’ʼ]/g,' ').toLocaleLowerCase('it');
 const text=normalize(query).trim();
 if(!text)return ()=>true;
 const words=text.split(/\s+/);
 const phrase=words.join(' ');
 const compact=text.replace(/[\s-]/g,'');
 return (row,product)=>{
  const raw=product?.raw;
  const aliases=Array.isArray(product?.barcodeAliases)?product.barcodeAliases:[];
  // Some printed labels keep the previous barcode in Iniziali.
  const codes=[row.code,product?.barcode,...aliases,raw?.CODICE,raw?.INIZIALI,raw?.ESTERNA,raw?.MATRICOLA];
  if(compact&&codes.some(code=>normalize(code).replace(/[\s-]/g,'').includes(compact)))return true;
  const fields=[...codes,product?.name,raw?.['NOME E COGNOME'],product?.type,product?.dept,
   product?.size,product?.color,row.notes,raw?.NOTE,row.processingName];
  if(normalize(fields.join(' ')).replace(/\s+/g,' ').includes(phrase))return true;
  const nameWords=normalize(product?.name||raw?.['NOME E COGNOME']).split(/\s+/);
  return words.every(word=>nameWords.some(name=>name.startsWith(word)));
 };
}
function filteredLotRows(){const products=new Map(db.garments.map(g=>[g.id,g])),matches=lotProductSearch(lotFilters.query);return current.rows.filter(r=>{const g=products.get(r.code)||{};return matches(r,g)&&(!lotFilters.types.length||lotFilters.types.includes(g.type||'Da definire'))&&[r.notes,g.raw?.NOTE].filter(Boolean).join(' ').toLowerCase().includes(lotFilters.notes.toLowerCase())&&(!lotFilters.state||(lotFilters.state==='ready'?lotReady(r):lotFilters.state==='fold'?lotRequiresFolding(r)&&r.washed&&!r.completed&&r.state!=='Uscito':r.state===lotFilters.state))&&(!lotFilters.flag||(lotFilters.flag==='discard'?r.discardForReturn||r.discard||(r.discardReview&&r.verify)||productIsDiscard(g):lotFilters.flag==='rewash'?!!r.rewashPending:!!r[lotFilters.flag]))})}
detail=function(){if(!current)return;let l=current,writable=lotWritable();$('#app').innerHTML=heading(lotno(l),esc(l.client)+' · '+summary(l),`<div class="tools"><button class="btn secondary" onclick="lotClose()">← Tutti i lotti</button><button class="btn" ${writable?'':'disabled'} onclick="lotAddProducts()">＋ Aggiungi prodotti</button><button class="btn secondary" onclick="openLotRepairs(${l.id})">Riparazioni</button></div>`)+lotTypeSummary(l)+`<div class="panel"><div class="steps">${['Entrata','Lavorazione','Uscita'].map((s,i)=>`<button class="step ${stage===s?'on':''}" onclick="lotSetStage('${s}')">0${i+1} &nbsp; ${s}</button>`).join('')}</div>${stage==='Entrata'?entryProcessing():''}<div class="scan"><label for="scan"><b>${stage==='Entrata'?'Acquisisci un prodotto':stage==='Lavorazione'?'Piega e scansiona: pronto per l’uscita':'Registra un’uscita'}</b></label><input id="scan" aria-label="Codice prodotto" autocomplete="off" placeholder="Scrivi il codice e premi Invio, oppure scansiona" ${writable?'':'disabled'}><button class="btn" ${writable?'':'disabled'} onclick="scanCode()">Registra manualmente</button></div><div class="hint">${stage==='Entrata'?'Scegli la lavorazione. Se scrivi a mano, completa il codice e premi Invio o Registra manualmente. Il lettore registra con Invio o Tab a fine scansione. Per un codice nuovo scegli il tipo: la scheda prodotto viene creata automaticamente per il cliente del lotto. I duplicati sono bloccati.':stage==='Lavorazione'?'Piega il prodotto, poi scansiona il barcode: diventa pronto per l’uscita. Il lavaggio è già conteggiato dalla macchinata e non viene aggiunto di nuovo. Riparazioni o rilavaggi aperti vanno risolti prima.':'Per i prodotti del carrello, registra prima la piegatura nella fase 2. Poi scansiona qui per registrare la riconsegna.'}</div><div id="scanFeedback" role="status" class="bottom" aria-live="polite"></div><div class="tools"><div style="display:grid;gap:5px;min-width:240px;flex:1"><label for="lotQuery">Cerca prodotti</label><input id="lotQuery" class="search" aria-label="Cerca prodotti nel lotto" placeholder="Codice, utilizzatore, reparto…" value="${esc(lotFilters.query)}" oninput="lotFilters.query=this.value;renderLotRows()">${lotTypeFilter()}</div><label style="display:flex;flex-direction:column;gap:5px">Note<input aria-label="Filtra note nel lotto" placeholder="Cerca nelle note…" value="${esc(lotFilters.notes)}" oninput="lotFilters.notes=this.value;renderLotRows()"></label><label style="display:flex;flex-direction:column;gap:5px">Stato<select id="lotStateFilter" aria-label="Filtra stato nel lotto" onchange="lotFilters.state=this.value;renderLotRows()"><option value="">Tutti</option><option value="Entrato">Entrato</option><option value="In lavaggio">In lavaggio</option><option value="fold">Da lavorare · Piegatura</option><option value="In lavorazione">In lavorazione</option><option value="ready">Pronto all’uscita</option><option value="Uscito">Uscito</option><option value="Dismesso">Dismesso</option></select></label><label style="display:flex;flex-direction:column;gap:5px">Segnalazione<select id="lotFlagFilter" aria-label="Filtra segnalazione nel lotto" onchange="lotFilters.flag=this.value;renderLotRows()"><option value="">Tutte</option>${[['repair','Da riparare'],['relabel','Da etichettare'],['verify','In verifica'],['replacement','Sostituzione'],['rewash','Rilavaggio'],['discard','Scarto']].map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label></div><div class="tools"><button class="btn secondary" ${writable?'':'disabled'} onclick="pickAllLotRows()">Seleziona tutto il lotto</button><button class="btn secondary" ${writable?'':'disabled'} onclick="pickVisibleLotRows(true)">Seleziona risultati filtrati</button><button class="btn secondary" onclick="lotPicks.clear();renderLotRows()">Deseleziona tutto</button>${stage!=='Entrata'?`<button class="btn" ${writable?'':'disabled'} onclick="bulk()">${stage==='Lavorazione'?'Conferma piegatura selezionati':'Registra uscita selezionati'}</button>`:''}<button class="btn secondary" onclick="exportLotDetails()">Esporta risultati CSV</button>${stage==='Uscita'?'<button class="btn secondary" onclick="printLot()">Stampa riepilogo uscita</button>':''}<span id="lotSelectionCount"></span></div><div class="tools"><label style="display:flex;flex-direction:column;gap:6px">Tipo prodotto da assegnare<select id="lotProductType" aria-label="Tipo prodotto per selezionati" ${writable?'':'disabled'} onchange="lotTypeChoice=this.value"><option value="">Seleziona tipo prodotto</option>${catalogRows('type').filter(t=>t.active).map(t=>`<option value="${esc(t.id)}" ${lotTypeChoice===t.id?'selected':''}>${esc(t.name)}</option>`).join('')}</select></label><button class="btn secondary" style="align-self:end" ${writable?'':'disabled'} onclick="assignLotProductType()">Assegna tipo ai selezionati</button></div><div id="lotRows" class="scroll"></div></div><div class="panel"><div class="panelhead"><h2>Registro del lotto</h2><span class="muted">Operatore: ${esc(cloudUser?.name||'')}</span></div>${l.events.slice().reverse().slice(0,20).map(e=>`<div class="bottom"><b>${esc(e.action)}</b> · ${esc(e.code)}<span style="float:right">${esc(e.time)} · ${esc(e.actor||'')}</span></div>`).join('')||'<div class="bottom">Le operazioni saranno registrate con data, ora e operatore.</div>'}</div>`;$('#lotStateFilter').value=lotFilters.state;$('#lotFlagFilter').value=lotFilters.flag;renderLotRows();bindAutoScanner($('#scan'));renderScanFeedback();cloudDecorate()};
function renderLotRows(){let rows=filteredLotRows(),writable=lotWritable();const actorMarkup=window.LotActors?.rowMarkupFor(current);if(stage==='Entrata')rows=[...rows].reverse();$('#lotRows').innerHTML=`<table><thead><tr><th><input type="checkbox" aria-label="Seleziona risultati del lotto" ${writable?'':'disabled'} onchange="pickVisibleLotRows(this.checked)"></th><th>Scarto</th><th>Codice / utilizzatore</th><th>Tipo</th><th>Reparto</th><th>Taglia / colore</th><th>Lavorazione</th><th>Stato</th><th>Interventi / segnalazioni</th><th>Note nel lotto</th><th>Azioni</th></tr></thead><tbody>${rows.map(r=>{let g=db.garments.find(g=>g.id===r.code)||{},code=encodeURIComponent(r.code);return `<tr><td><input class="pick" value="${esc(r.code)}" type="checkbox" aria-label="Seleziona ${esc(r.code)}" ${lotPicks.has(r.code)?'checked':''} ${writable?'':'disabled'} onchange="toggleLotPick(decodeURIComponent('${code}'),this.checked)"></td>${lotDiscardCell(g,r)}<td>${productCodeLink(r.code)} ${lotCopyCodeButton(productBarcode(g)||r.code)}<br>${esc(g.name)}</td><td>${esc(g.type)}</td><td>${esc(g.dept||'—')}</td><td>${esc(g.size)} · ${esc(g.color)}</td><td>${esc(r.processingName||'Da assegnare')}</td><td>${badge(esc(lotRowStatus(r)))}${actorMarkup?.(r)||''}</td><td>${[['repair','Da riparare'],['relabel','Da etichettare'],['verify','In verifica'],['replacement','Sostituzione richiesta'],['rewash','Rilavaggio'],['discardReview','Scarto da verificare']].filter(([key])=>key!=='discardReview'||g.rental===true).map(([key,label])=>`<label style="display:block"><input aria-label="${label} ${esc(r.code)}" type="checkbox" ${(key==='discardReview'?repairDiscardPending(r):key==='rewash'?r.rewashPending:r[key])?'checked':''} ${!writable||['Uscito','Dismesso'].includes(r.state)||(key==='rewash'&&stage==='Uscita'&&r.rewashPending)||(key==='discardReview'&&(r.discard||productIsDiscard(g)))?'disabled':''} onchange="setRegisteredFlag(decodeURIComponent('${code}'),'${key}',this.checked)"> ${label}</label>`).join('')}${rewashHistoryLabel(r)?'<small>'+rewashHistoryLabel(r)+'</small>':''}${rewashConfirmationButton(r,writable)}</td><td style="white-space:normal;min-width:180px;max-width:280px"><div>${esc(r.notes||'—')}</div><button class="link" ${writable?'':'disabled'} onclick="editLotRowNotes(decodeURIComponent('${code}'))">Note</button>${!['Uscito','Dismesso'].includes(r.state)?`<label><input type="checkbox" ${r.held?'checked':''} ${userCan('lots_work')&&!current.archived?'':'disabled'} onchange="setLotHold(${assetArg(r.code)},this)"> Trattenuto</label>`:''}</td><td>${stage==='Uscita'&&lotReady(r)?`<button class="btn secondary" ${writable?'':'disabled'} onclick="enqueueBarcode(decodeURIComponent('${code}'))">Registra uscita</button>`:stage==='Lavorazione'&&lotRequiresFolding(r)&&r.state!=='Uscito'&&(!r.rewashPending&&(r.washBatchId?r.washed&&!r.completed:!r.completed&&!r.washed))?`<button class="btn secondary" ${writable?'':'disabled'} onclick="enqueueBarcode(decodeURIComponent('${code}'))">Conferma piegatura</button>`:''}${repairAvailableKinds(current,r).length?`<button class="btn secondary" onclick="openRepairWorkOptions(${current.id},decodeURIComponent('${code}'))">Registra intervento</button>`:''}<button class="link" onclick="lotOpenProduct(decodeURIComponent('${code}'))">Scheda prodotto</button></td></tr>`}).join('')||'<tr><td colspan="11" class="empty">Nessun prodotto nei risultati. Usa Entrata per aggiungere nuovi prodotti.</td></tr>'}</tbody></table>`;$('#lotSelectionCount').textContent=`${rows.length} risultati / ${current.rows.length} prodotti · ${lotPicks.size} selezionati`;let header=$('#lotRows thead input'),n=rows.filter(r=>lotPicks.has(r.code)).length;header.checked=rows.length>0&&n===rows.length;header.indeterminate=n>0&&n<rows.length}
function toggleLotPick(code,value){if(value)lotPicks.add(code);else lotPicks.delete(code);$('#lotSelectionCount').textContent=`${filteredLotRows().length} risultati / ${current.rows.length} prodotti · ${lotPicks.size} selezionati`}
function pickVisibleLotRows(value){for(let r of filteredLotRows()){if(value)lotPicks.add(r.code);else lotPicks.delete(r.code)}renderLotRows()}
selected=function(){return current.rows.filter(r=>lotPicks.has(r.code)).map(r=>r.code)};
function editLotRowNotes(code){if(!lotMutationAllowed())return;let r=current.rows.find(r=>r.code===code);show(`<h2>Note nel lotto · ${esc(code)}</h2><p>Le note riguardano questo ingresso del prodotto e restano nello storico del lotto.</p><form onsubmit="saveLotRowNotes(event,decodeURIComponent('${encodeURIComponent(code)}'))"><label class="wide">Note<textarea name="notes" rows="5" maxlength="2000" style="padding:12px">${esc(r.notes||'')}</textarea></label><div class="wide"><button class="btn">Salva note</button> <button type="button" class="btn secondary" onclick="$('#modal').close()">Annulla</button></div></form>`)}
function saveLotRowNotes(e,code){e.preventDefault();if(!lotMutationAllowed())return;let r=current.rows.find(r=>r.code===code),note=new FormData(e.target).get('notes').trim();r.notes=note;log('Note aggiornate · '+note,code);$('#modal').close();detail()}
function setRegisteredFlag(code,kind,value){if(!lotMutationAllowed()){renderLotRows();return}let r=current.rows.find(r=>r.code===code);if(!r||['Uscito','Dismesso'].includes(r.state))return renderLotRows();if(kind==='discard'&&!value&&productIsDiscard(db.garments.find(g=>g.id===code))){notify('Scarto imposto dalla scheda prodotto o dal limite lavaggi.');renderLotRows();return}if(kind==='discardReview'){if(value&&db.garments.find(g=>g.id===code)?.rental!==true){notify('Scarto da verificare è disponibile solo per i capi a noleggio.');renderLotRows();return}if(!value&&(r.discard||productIsDiscard(db.garments.find(g=>g.id===code)))){notify('Scarto imposto dalla scheda prodotto o dal limite lavaggi.');renderLotRows();return}if(value)r.verify=true;}if(kind==='relabel'&&value)r.relabelRequested=true;if(kind==='rewash'){
 if(r.rewashPending===value||stage==='Uscita'&&r.rewashPending&&!value)return renderLotRows();
 if(value){r.rewashPending=true;if(r.completed||r.washed){r.rewashRestore={completed:!!r.completed,washed:!!r.washed};r.completed=false;r.washed=false}}
 else {
  if(!window.confirm('Annullare la richiesta di rilavaggio? Usa «Conferma rilavaggio eseguito» per registrare il lavoro svolto.'))return renderLotRows();
  if(r.rewashPending&&r.rewashRestore)Object.assign(r,r.rewashRestore);
  r.rewashPending=false;delete r.rewashRestore;
 }
 }r[kind]=kind==='rewash'?(value||!!r.rewash):value;let labels={repair:'Riparazione',relabel:'Etichettatura',verify:'Verifica',replacement:'Sostituzione',rewash:'Rilavaggio',discard:'Scarto',discardReview:'Scarto da verificare'};log((value?'Segnalato: ':'Rimossa segnalazione: ')+labels[kind],code);detail()}
const lotFlagBeforeWorkflow=lotFlag;lotFlag=function(code,kind,value){setRegisteredFlag(code,kind,value)};repair=function(code,value){setRegisteredFlag(code,'repair',value)};
const processBeforeWorkflow=process;
const exitAlreadyRecordedMessage='Prodotto già uscito: nessun duplicato.';
function exitAlreadyRecorded(message){return message===exitAlreadyRecordedMessage;}
process=function(code){
 if(!lotWritable())return 'Utente in sola lettura.';
 const row=current.rows.find(item=>item.code===code),garment=db.garments.find(item=>item.id===code);
 const openInterventions='Capo bloccato: completa riparazione, etichetta o verifica ancora aperte.';
 if(stage==='Uscita'){
  if(!row||!garment)return 'Prodotto non presente nel lotto.';
  if(row.substituteFor&&(!row.completed||!row.foldedAt))return 'Sostitutivo da piegare. Conferma prima la piegatura.';
  if(row.held)return 'Capo trattenuto. Rimuovi la spunta Trattenuto da Segnalazioni e note prima di registrare l’uscita.';
  if(row.state==='Uscito')return exitAlreadyRecordedMessage;
  if(row.rewashPending)return rewashPendingMessage;
  const needsFolding=lotRequiresFolding(row);
  if(!needsFolding&&!lotReady(row))return 'Materasso: completa lavaggio, eventuale asciugatura e interventi aperti. La piegatura non è richiesta.';
  if(row.washBatchId&&(!row.completed||(needsFolding&&!row.foldedAt)))return 'Registra prima la piegatura nella fase 2: il prodotto non è pronto per l’uscita.';
  if(row.repair||row.relabel||row.verify)return openInterventions;
  if(row.washBatchId?row.washed&&!row.completed:!row.completed&&!row.washed){
   row.state='In lavorazione';
   row.completed=true;
   if(row.washRequired!==false){row.washed=true;garment.wash=Number(garment.wash||0)+1}
   log('Lavorazione contabilizzata in uscita',code);
  }
  row.state='Uscito';
  log('Uscita',code);
  return null;
 }
 if(stage!=='Lavorazione'){
  const error=processBeforeWorkflow(code);
  if(!error&&stage==='Entrata'){
   const added=current.rows.find(item=>item.code===code);
   added.notes='';added.replacement=false;added.rewash=false;
   save();
  }
  return error;
 }
 if(!lotRequiresFolding(row||{code}))return 'Materasso: piegatura non prevista. Completa le lavorazioni richieste e passa in Uscita.';
 if(!garment||!row)return 'Prodotto non presente nel lotto: registralo prima in entrata.';
 if(row.state==='Uscito')return 'Prodotto già uscito.';
 if(row.state!=='Entrato'&&row.state!=='In lavorazione')return 'Stato del prodotto non valido.';
 if(row.rewashPending)return rewashPendingMessage;
 if(row.completed||row.washed)return 'Lavorazione già registrata: nessun lavaggio aggiuntivo.';
 if(!row.processingId)return 'Assegna la lavorazione nella fase Entrata.';
 row.state='In lavorazione';
 row.completed=true;
 if(row.washRequired!==false){row.washed=true;garment.wash=Number(garment.wash||0)+1}
 const noWash=row.washRequired===false&&!row.washBatchId;
 if(noWash){row.foldedAt=new Date().toISOString();row.foldedBy=cloudUser.email}
 log((noWash?'Piegatura completata · Senza lavaggio':'Lavorazione completata')+' · '+(row.processingName||''),code);
 return null;
};
checkedProcess=async function(code){if(stage==='Lavorazione'&&!lotRequiresFolding(current?.rows.find(r=>r.code===code)||{code}))return 'Materasso: piegatura non prevista. Passa in Uscita dopo le lavorazioni richieste.';let lotId=current?.id,phase=stage;try{await cloudFlush();if(current?.id!==lotId||stage!==phase)return 'Schermata cambiata: scansione non registrata.';
 if(phase==='Uscita'){
  const row=current.rows.find(r=>r.code===code),garment=db.garments.find(g=>g.id===code);
  if(row?.state==='Uscito'&&row.discardReturnedAt)return exitAlreadyRecordedMessage;
  if(customerDiscardReturnCandidate(row,garment))return await registerCustomerDiscardReturn(lotId,code);
 }
 let warning=await warningCheck(phase==='Entrata'?resolveBarcode(code):code);if(warning)return warning;if(current?.id!==lotId||stage!==phase)return 'Schermata cambiata: scansione non registrata.';if(phase==='Entrata'){let p=selectedProcessing();if(!p)return 'Seleziona prima il tipo di lavorazione in entrata.';await acquireLotProductWithType(lotId,code,p);return null}if(phase==='Lavorazione'&&current.rows.find(r=>r.code===code)?.washBatchId){let data=await washRpc('fold',{lotId,code});cloudAccept(data,false);if(data.alreadyFolded)return 'Piegatura già registrata: nessun duplicato.';return null}let error=process(code);if(error)return error;await cloudFlush();if(phase==='Uscita'&&cloudBase?.lots?.find(l=>l.id===lotId)?.rows.find(r=>r.code===code)?.state!=='Uscito')return 'Il salvataggio dell’uscita è da verificare. Aggiorna il lotto e controlla questo codice.';return null}catch(e){if(/altro cliente|LOT_PRODUCT_CLIENT_MISMATCH/.test(e.message))await timedProductAlert('Attenzione: prodotto di un altro cliente',['Il prodotto non appartiene al cliente di questo lotto. La registrazione è stata bloccata.'],5,code);return e.message}};
function bindAutoScanner(input){
 if(!input)return;
 clearTimeout(scanTimer);
 const boundLot=current?.id,boundPhase=stage;
 // A pause is not an end-of-code marker: manual input and slow scanners may pause.
 // Keyboard readers submit with their Enter/Tab suffix; camera scans enqueue directly.
 input.addEventListener('input',()=>clearTimeout(scanTimer));
 if(input.id==='scan')input.addEventListener('paste',event=>{
   const text=event.clipboardData?.getData('text/plain')||'';
   if(!/[\r\n\t]/.test(text.trim()))return;
   event.preventDefault();
   if(input.disabled||!input.isConnected||current?.id!==boundLot||stage!==boundPhase||!lotWritable())return;
   if(input.value.trim())return notify('Svuota il campo prima di incollare un elenco.');
   const codes=[...new Set(text.split(/[\r\n\t]+/).map(code=>code.trim()).filter(Boolean))];
   if(!codes.length||!window.confirm('Registrare '+codes.length+' codici nel lotto '+lotno(current)+' · '+stage+'?'))return;
   for(const code of codes)enqueueBarcode(code);
 });
 input.addEventListener('keydown',e=>{
  if(e.isComposing||e.keyCode===229||!(e.key==='Enter'||e.key==='Tab')||!input.value.trim())return;
  e.preventDefault();e.stopPropagation();clearTimeout(scanTimer);
  if(input.disabled||input.isConnected===false||current?.id!==boundLot||stage!==boundPhase)return;
  const code=input.value;input.value='';enqueueBarcode(code);
 });
}
function newEntryLookupIsCurrent(code){
 return stage==='Entrata'&&activeScanJob?.phase===stage&&activeScanJob.lotId===current?.id
   &&activeScanJob.rawCode===code&&(activeScanJob.missingAtRevision===cloudRevision||
    activeScanJob.entryLookupRevision===cloudRevision&&(activeScanJob.lookupOwner===cloudUser?.email||
      activeScanJob.entryBatchId&&activeScanJob.batchEntryChoice?.owner===cloudUser?.email));
}
function scanLookupIsCurrent(code){
 return newEntryLookupIsCurrent(code)||stage==='Uscita'&&activeScanJob?.phase===stage&&activeScanJob.lotId===current?.id
  &&activeScanJob.lookupCode===code&&activeScanJob.lookupOwner===cloudUser?.email&&activeScanJob.lookupRevision===cloudRevision;
}
function enqueueBarcode(value){if(window.floor?.noWashFoldSaving)return notify('Attendi la conferma della piegatura, poi scansiona per l’uscita.');if(!current)return;if(!lotWritable())return notify('Utente in sola lettura.');let code=resolveBarcode(value);if(!code)return;scanQueue.push({code,rawCode:String(value).trim(),lotId:current.id,phase:stage,processingId:chosenProcessing,washChoice:stage==='Entrata'&&typeof washChoice!=='undefined'?washChoice:undefined});if(typeof cloudPersistPending==='function')cloudPersistPending();renderScanFeedback();return drainBarcodeQueue()}
// Restore keyboard-scanner focus after the final DOM layout of a registered entry.
function restoreEntryScanFocus(lotId){
 const focus=()=>{
  const input=$('#scan');
  if(current?.id!==lotId||stage!=='Entrata'||$('#modal')?.open||window.floor?.stopped||!input||input.disabled||input.readOnly)return;
  input.focus({preventScroll:true});
 };
 focus();
 requestAnimationFrame(focus);
}
scanCode=function(){clearTimeout(scanTimer);let input=$('#scan');if(!input?.value.trim())return;let code=input.value;input.value='';enqueueBarcode(code);if(stage==='Entrata')restoreEntryScanFocus(current?.id)};
// Keep each dispatched scan separately until the server confirms the operation.
function scanReviewPrefix(){return 'mycro-scan-review-v1:'+encodeURIComponent(String(cloudUser?.email||'').toLowerCase())+':'}
function scanReviewKey(job){return scanReviewPrefix()+job.reviewId}
function scanReviewTab(){
 try{
  const key='mycro-scan-tab-v1',saved=sessionStorage.getItem(key);
  if(saved)return saved;
  const id=crypto.randomUUID();
  sessionStorage.setItem(key,id);return id;
 }catch{return null;}
}
function scanReviewRecords(lotId){
 if(!cloudUser?.email)return [];
 const items=[],tab=scanReviewTab();
 try{for(let n=0;n<localStorage.length;n++){const key=localStorage.key(n);if(!key?.startsWith(scanReviewPrefix()))continue;
  const item=JSON.parse(localStorage.getItem(key));if(item?.job?.lotId===lotId&&(!item.tab||item.tab===tab))items.push(item);
 }}catch{}
 return items.sort((a,b)=>a.at.localeCompare(b.at));
}
function scanReviewBegin(job){
 if(!cloudUser?.email)throw Error('Sessione non disponibile.');
 job.reviewId ||= crypto.randomUUID();
 const key=scanReviewKey(job),previous=localStorage.getItem(key);
 if(previous)return false;
 localStorage.setItem(key,JSON.stringify({job,tab:scanReviewTab(),at:new Date().toISOString(),state:'sent'}));return true;
}
function scanReviewMark(job,error){localStorage.setItem(scanReviewKey(job),JSON.stringify({job,tab:scanReviewTab(),at:new Date().toISOString(),state:'review',error:String(error)}))}
function scanReviewClear(job){localStorage.removeItem(scanReviewKey(job))}
function scanReviewAcknowledge(id){
 if(scanningBatch||!cloudUser?.email)return;
 const item=scanReviewRecords(current?.id).find(x=>x.job.reviewId===id);
 if(!item||!window.confirm('Hai verificato sul gestionale il codice '+item.job.code+' nella fase '+item.job.phase+'? Confermare chiude solo la segnalazione locale, non registra il capo.'))return;
 try{scanReviewClear(item.job);renderScanFeedback()}catch{notify('Impossibile chiudere la segnalazione locale.')}
}
function scanReviewRender(){
 const el=$('#scanFeedback');if(!el||!current)return;
 const items=scanReviewRecords(current.id);if(!items.length)return;
 el.insertAdjacentHTML('beforeend','<details class="notice" style="margin-top:10px"><summary>'+items.length+' scansioni da verificare · conservate su questo dispositivo</summary><p>Controlla lo stato del capo nel lotto prima di ripetere una registrazione. Chiudere la segnalazione non modifica il database.</p>'+items.map(x=>'<div>'+esc(x.job.code)+' · '+esc(x.job.phase)+' · '+esc(x.error||'Esito non confermato')+' <button class="link" data-scan-review="'+esc(x.job.reviewId)+'">Verificata</button></div>').join('')+'</details>');
 for(const button of el.querySelectorAll('[data-scan-review]'))button.onclick=()=>scanReviewAcknowledge(button.dataset.scanReview);
}
async function drainBarcodeQueue(){
 if(scanningBatch||lotActionBusy||cloudStopped)return;
 scanningBatch=true;let batchLot=null,batchOwner=null;
 try{
  while(scanQueue.length){
   if(current?.id!==scanQueue[0].lotId||stage!==scanQueue[0].phase){notify('Scansioni conservate: torna al lotto '+scanQueue[0].lotId+' · '+scanQueue[0].phase+' per riprenderle.');break}
   if(typeof navigator!=='undefined'&&navigator.onLine===false){
    notify('Connessione assente. Le scansioni in coda riprenderanno quando torna la rete.');
    break;
   }
   const job=scanQueue.shift(),owner=cloudUser?.email;let error=null,started=false,batchSent=false,dispatched=false;
   activeScanJob=job;if(job.entryBatchId){batchLot=job.lotId;batchOwner=owner;}
   try{
    const locks=typeof navigator==='undefined'?null:navigator.locks;
    started=job.reviewId&&locks?await locks.request(scanReviewKey(job),()=>cloudUser?.email===owner&&scanReviewBegin(job)):scanReviewBegin(job);
   }catch{
    scanQueue.unshift(job);activeScanJob=null;cloudStopped=true;cloudPersistPending();
    cloudPendingNotice(Error('Memoria locale non disponibile. Scansione non inviata, conservata in coda finché la pagina rimane aperta.'));break;
   }
   cloudPersistPending();
   try{
    if(!started)error='Esito precedente non confermato: verifica il capo prima di ripetere.';
    else if(current?.id!==job.lotId||stage!==job.phase)error='Schermata cambiata: scansione non registrata.';
    else if(job.entryBatchId&&!(batchSent=window.EntryBarcodeBatch?.mark(job,'sent')))error='Impossibile aggiornare la lista conservata. Nessuna registrazione inviata.';
    else{dispatched=true;error=await checkedProcess(job.code);}
   }catch(e){error=e?.message||'Esito della scansione non confermato.'}
   if(cloudUser?.email!==owner){activeScanJob=null;break}
   if(batchSent)window.EntryBarcodeBatch?.mark(job,error?'review':'confirmed',error);
   const needsReview=error&&error!=='Entrata annullata.'&&error!==rewashExitCancelled&&!(job.phase==='Uscita'&&exitAlreadyRecorded(error));
   if(needsReview){
    if(started)try{if(dispatched)scanReviewMark(job,error);else scanReviewClear(job)}catch{/* The original sent record remains for review. */}
    scanErrors.unshift({code:job.code,error});
   }
   scanResults.unshift({code:job.code,error,phase:job.phase});scanResults=scanResults.slice(0,12);lotPicks.delete(job.code);
   activeScanJob=null;cloudPersistPending();
   if(!needsReview)try{scanReviewClear(job)}catch{/* A stale review is safer than silently losing it. */}
   if(current?.id===job.lotId&&!job.entryBatchId)redrawLotKeepingScan();renderScanFeedback();
   if(!error&&job.phase==='Entrata')restoreEntryScanFocus(job.lotId);
   if(cloudStopped)break;
  }
 }finally{
  activeScanJob=null;
  try{if(batchLot!==null&&current?.id===batchLot&&stage==='Entrata'&&cloudUser?.email===batchOwner){await window.EntryBarcodeBatch?.flushCarts(batchLot);if(current?.id===batchLot&&stage==='Entrata'&&cloudUser?.email===batchOwner)redrawLotKeepingScan();}}catch(e){notify('Aggiorna il riepilogo del lotto: '+e.message)}
  scanningBatch=false;renderScanFeedback();if(current){if(stage==='Entrata')restoreEntryScanFocus(current.id);else if(!$('#modal')?.open)$('#scan')?.focus({preventScroll:true})}
 }
}
function renderScanFeedback(){let el=$('#scanFeedback');if(el)el.innerHTML=`<b>${cloudStopped?'Salvataggio in attesa · scansioni in coda conservate':scanQueue.length?scanQueue.length+' scansioni in coda':scanningBatch?'Registrazione in corso…':'Lettura automatica attiva'}</b>${scanErrors.length?`<details style="color:#b52255;margin:7px 0"><summary>${scanErrors.length} scansioni da controllare</summary>${scanErrors.map(e=>`<div>${esc(e.code)} · ${esc(e.error)}</div>`).join('')}<button class="link" onclick="download(JSON.stringify(scanErrors,null,2),'scansioni-da-controllare.json','application/json')">Scarica scansioni da controllare</button></details>`:''}${scanResults.slice(0,4).map(s=>`<div style="margin-top:5px;color:${s.error?'#b52255':'#345b9d'}">${s.error?'⚠':'✓'} ${esc(s.code)} · ${esc(s.error||s.phase+' salvata su Supabase')}</div>`).join('')}`}
const timedAlertBeforeQueue=timedProductAlert;
timedProductAlert=function(...args){let result=timedAlertBeforeQueue(...args),queueInput=null;if(scanningBatch&&current){let box=document.createElement('label');box.style='display:block;margin-top:20px';box.textContent='Puoi continuare a scansionare: i codici saranno messi in coda.';let input=document.createElement('input');input.setAttribute('aria-label','Barcode in coda durante avviso');input.placeholder='Scansiona il prossimo prodotto';input.autocomplete='off';input.style='display:block;width:100%;margin-top:8px';box.appendChild(input);$('#modal').appendChild(box);bindAutoScanner(input);queueInput=input;input.focus()}return result.then(accepted=>{if(queueInput?.value&&current){let partial=queueInput.value;queueInput.value='';clearTimeout(scanTimer);let main=$('#scan');if(main){main.value=partial;main.focus();main.dispatchEvent(new Event('input',{bubbles:true}))}}return accepted})};
bulk=async function(){if(!lotMutationAllowed())return;if(stage==='Entrata')return pickVisibleLotRows(true);let ids=selected();if(!ids.length)return notify('Seleziona almeno un prodotto.');for(let id of ids)scanQueue.push({code:id,rawCode:productBarcode(db.garments.find(g=>g.id===id))||id,lotId:current.id,phase:stage});cloudPersistPending();renderScanFeedback();await drainBarcodeQueue()};
completeWash=async function(){if(stage!=='Lavorazione')return notify('Apri la fase Lavorazione.');await bulk()};
simulate=function(){if(!current||!lotWritable())return;let code=stage==='Entrata'?db.garments.find(g=>g.client===current.client&&!current.rows.some(r=>r.code===g.id)&&!db.lots.some(l=>l.rows.some(r=>r.code===g.id&&r.state!=='Uscito')))?.id:current.rows.find(r=>stage==='Uscita'?lotReady(r):r.state!=='Uscito'&&(!r.rewashPending&&(r.washBatchId?r.washed&&!r.completed:!r.completed&&!r.washed)))?.code;if(code)enqueueBarcode(code);else notify('Nessun prodotto disponibile per questo passaggio.')};
function exportLotDetails(){let fields=['Lotto','Cliente','Codice','Utilizzatore','Tipo','Reparto','Taglia','Colore','Stato','Note lotto','Etichetta','Sostituzione','Rilavaggio','Cicli rilavaggio','Scarto'],q=v=>'"'+String(v??'').replace(/"/g,'""')+'"',rows=filteredLotRows().map(r=>{let g=db.garments.find(g=>g.id===r.code)||{};return [lotno(current),current.client,g.barcode||r.code,g.name,g.type,g.dept,g.size,g.color,lotRowStatus(r),r.notes,r.relabel||r.relabelRequested?'SI':'NO',r.replacement?'SI':'NO',r.rewash||r.rewashCycles?'SI':'NO',r.rewashCycles||0,r.discardForReturn||r.discard||productIsDiscard(g)?'SI':'NO']});download('\ufeff'+[fields,...rows].map(row=>row.map(q).join(';')).join('\r\n'),'prodotti-'+lotno(current)+'.csv','text/csv;charset=utf-8')}
if(cloudUser&&current)detail();

function lotOpenProduct(code){if(lotBusy())return notify('Attendi le scansioni in corso.');showGarment(code)}

function pickAllLotRows(){for(let r of current.rows)lotPicks.add(r.code);renderLotRows()}
function redrawLotKeepingScan(){
 const partial=$('#scan')?.value||'',x=window.scrollX,y=window.scrollY,lotId=current?.id,phase=stage;
 const focused=document.activeElement;
 const searchId=focused?.matches('#floorProductSearch,#lotQuery')?focused.id:null;
 const selection=searchId?[focused.selectionStart,focused.selectionEnd,focused.selectionDirection]:null;
 clearTimeout(scanTimer);detail();
 const input=$('#scan');
 if(input){
  input.value=partial;
  if(!searchId)input.focus({preventScroll:true});
  if(partial)input.dispatchEvent(new Event('input',{bubbles:true}));
 }
 if(searchId&&current?.id===lotId&&stage===phase&&!$('#modal')?.open){
  const search=document.getElementById(searchId);
  if(search){
   const list=search.closest('#floorProducts');
   if(list)list.open=true;
   search.focus({preventScroll:true});
   search.setSelectionRange(...selection);
  }
 }
 const restore=()=>{if(current?.id===lotId&&stage===phase&&!$('#modal')?.open)window.scrollTo({left:x,top:y,behavior:'instant'})};
 restore();requestAnimationFrame(restore);
}
async function lotAtomicRequest(action,payload){
 const owner=cloudUser?.email,lotId=current?.id,phase=stage;
 const additive=action==='lot_acquire'||action==='lot_acquire_new';
 const department=value=>value==null?null:String(value);
 const context=additive&&current?.client?{
  client:current.client,departmentId:department(current.departmentId),departmentName:department(current.departmentName)
 }:null;
 const editedCodes=action==='lot_set_type'?new Set(payload.codes):null;
 const productStates=()=>new Map(db.garments.filter(g=>editedCodes.has(g.id)).map(g=>[g.id,{type:g.type,rental:g.rental}]));
 const editedProducts=editedCodes?productStates():null;
 for(let attempt=0;;attempt++){
  if(cloudUser?.email!==owner||current?.id!==lotId||stage!==phase)throw Error('Sessione o lotto cambiati. Verifica prima di ripetere.');
  try{return await cloudRequest(action,{...payload,revision:cloudRevision,...(context?{lot_context:context}:{})})}
  catch(error){
   if(additive&&/LOT_DESTINATION_CHANGED/.test(error.message))throw Error('Cliente o reparto del lotto cambiati. Aggiorna il lotto e ripeti la scansione.');
   if(error.status!==409||attempt>=(additive?3:1))throw error;
   if(additive)await new Promise(resolve=>setTimeout(resolve,80*(attempt+1)+Math.floor(Math.random()*80)));
   const fresh=await cloudRequest();
   if(cloudUser?.email!==owner||current?.id!==lotId||stage!==phase||fresh.user?.email!==owner)throw Error('Sessione o lotto cambiati. Verifica prima di ripetere.');
   cloudAccept(fresh,false);
   if(editedProducts){
    const refreshedProducts=productStates();
    for(const code of editedCodes){
     const before=editedProducts.get(code),after=refreshedProducts.get(code);
     if(!before||!after||before.type!==after.type||('rental' in payload&&before.rental!==after.rental))
      throw Error('Tipo o proprietà del capo modificati da un’altra postazione. Verifica la scheda prima di ripetere.');
    }
   }
  }
 }
}
async function assignLotProductType(){if(!lotMutationAllowed())return;let codes=selected(),typeId=$('#lotProductType').value;if(!codes.length)return notify('Seleziona almeno un prodotto.');if(!typeId)return notify('Seleziona il tipo prodotto.');let id=current.id;lotActionBusy=true;try{await cloudFlush();let result=await lotAtomicRequest('lot_set_type',{lot_id:id,type_id:typeId,codes});cloudAccept(result,false);redrawLotKeepingScan();notify('Tipo aggiornato nelle schede di '+codes.length+' prodotti.')}catch(error){notify(error.message)}finally{lotActionBusy=false;if(scanQueue.length)void drainBarcodeQueue()}}

function chooseNewLotProductType(code,relabel=false){
 const types=catalogRows('type').filter(t=>t.active);
 if(!types.length){
  notify('Nessun tipo prodotto attivo. Un amministratore deve aggiungerlo nelle anagrafiche.');
  return Promise.resolve(null);
 }
 return new Promise(resolve=>{
  const dialog=$('#modal');
  let done=false;
  const finish=value=>{
   if(done)return;
   done=true;
   dialog.removeEventListener('close',closed);
   dialog.removeEventListener('cancel',cancelled);
   dialog.close();
   resolve(value);
  };
  const closed=()=>finish(null),cancelled=e=>{e.preventDefault();finish(null)};
  dialog.style.maxWidth='560px';
  show(`<h2>Nuovo prodotto · ${esc(code)}</h2>
   <p>Scegli il tipo e la proprietà del prodotto da abbinare a questo codice.</p>
   <label style="display:grid;gap:8px;margin-top:22px">Tipo prodotto
    <select id="newLotProductType" aria-label="Tipo prodotto da abbinare al codice" required><option value="">Scegli il tipo di prodotto…</option>${types.map(t=>`<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</select>
   </label>
   <label style="display:grid;gap:8px;margin-top:18px">Proprietà
    <select id="newLotProductOwnership" aria-label="Proprietà del nuovo prodotto" data-native-select required><option value="">Scegli la proprietà…</option><option value="client">Proprietà cliente</option><option value="rental">Noleggio</option></select>
   </label>
   <label style="display:flex;align-items:center;gap:10px;margin-top:18px">
    <input type="checkbox" id="newLotProductRelabel" aria-describedby="newLotProductRelabelHelp" style="width:20px;min-height:20px;appearance:auto" ${relabel?'checked':''}>
    Da etichettare
   </label>
   <p id="newLotProductRelabelHelp" style="font-size:13px">Se selezioni la casella, il capo compare nel Reparto cucito.</p>
   <p id="newLotProductRequired" role="status">Scegli il tipo di prodotto e la proprietà per registrare il capo.</p>
   <button type="button" class="btn" id="confirmNewLotProduct" aria-describedby="newLotProductRequired" disabled>Registra prodotto</button>
   <button type="button" class="btn secondary" id="cancelNewLotProduct">Annulla</button>`);
  dialog.addEventListener('close',closed);
  dialog.addEventListener('cancel',cancelled);
  $('#cancelNewLotProduct').onclick=()=>finish(null);
  const typeInput=$('#newLotProductType'),ownerInput=$('#newLotProductOwnership'),relabelInput=$('#newLotProductRelabel'),confirm=$('#confirmNewLotProduct');
  const required=$('#newLotProductRequired');
  const validType=()=>types.some(t=>String(t.id)===typeInput.value);
  const validOwnership=()=>['client','rental'].includes(ownerInput.value);
  const valid=()=>validType()&&validOwnership();
  typeInput.onchange=ownerInput.onchange=()=>{
   confirm.disabled=!valid();
   required.textContent=validType()?(validOwnership()?'':'Scegli la proprietà per registrare il capo.')
    :(validOwnership()?'Scegli il tipo di prodotto per registrare il capo.':'Scegli il tipo di prodotto e la proprietà per registrare il capo.');
  };
  confirm.onclick=()=>{if(valid())finish({typeId:typeInput.value,rental:ownerInput.value==='rental',relabel:relabelInput.checked})};
 });
}

let pendingLotTypes=[];try{pendingLotTypes=JSON.parse(sessionStorage.getItem('mycro-pending-lot-types')||'[]');if(!Array.isArray(pendingLotTypes))pendingLotTypes=[]}catch{pendingLotTypes=[]}
function savePendingLotTypes(){sessionStorage.setItem('mycro-pending-lot-types',JSON.stringify(pendingLotTypes))}
function pendingTypeFor(lotId,code){return pendingLotTypes.find(p=>p.email===cloudUser?.email&&p.lotId===lotId&&resolveBarcode(p.code)===resolveBarcode(code))}
function rememberLotType(lotId,code,typeId,rental,relabel){let old=pendingTypeFor(lotId,code);if(old)Object.assign(old,{typeId,rental,relabel});else pendingLotTypes.push({lotId,code,typeId,rental,relabel,email:cloudUser.email});savePendingLotTypes()}
function forgetLotType(lotId,code){let pending=pendingTypeFor(lotId,code);pendingLotTypes=pendingLotTypes.filter(p=>p!==pending);savePendingLotTypes()}
async function acquireLotProductWithType(lotId,code,processing){
 const pending=pendingTypeFor(lotId,code);
 let typeId=pending?.typeId||'',rental=pending?.rental,relabel=pending?.relabel===true;
 if(pending){
  cloudAccept(await cloudRequest(),false);
  if(!catalogRows('type').some(t=>t.id===typeId&&t.active))typeId='';
 }
 const known=db.garments.some(g=>g.id===resolveBarcode(code));
 const prepared=activeScanJob?.newEntryChoice;
 const confirmedChoice=prepared?.code===code&&prepared.owner===cloudUser?.email&&activeScanJob.lotId===lotId&&activeScanJob.phase==='Entrata'?prepared:null;
 if(known&&confirmedChoice)throw Error('Il codice è stato registrato nel frattempo. Ripeti la scansione del capo esistente.');
 if(!known||pending&&(!typeId||typeof rental!=='boolean')){
  const choice=confirmedChoice||await chooseNewLotProductType(code,relabel);
  if(!choice)throw Error('Acquisizione annullata: nessun nuovo prodotto registrato.');
  typeId=choice.typeId;
  rental=choice.rental;
  relabel=choice.relabel===true;
 }
 if(current?.id!==lotId||stage!=='Entrata')throw Error('Schermata cambiata: scansione non registrata.');
 if(!pending&&typeId){
  const owner=cloudUser?.email;
  try{
   const result=await lotAtomicRequest('lot_acquire_new',{
    lot_id:lotId,code,processing_id:processing.id,type_id:typeId,rental,relabel,response_scope:'lot'
   });
   if(cloudUser?.email!==owner||current?.id!==lotId||stage!=='Entrata')throw Error('Capo registrato. Riapri il lotto per vedere l’entrata.');
   if(result.db){
    cloudAccept(result,false);
   }else if(result.baseRevision===cloudRevision&&result.user?.email===owner&&result.lot?.id===lotId){
    sewingApplyResult(result);
    for(const state of [db,cloudBase])state.repairs=[...state.repairs.filter(row=>String(row.lot_id)!==String(lotId)),...result.repairs.map(clone)];
    cloudUser=result.user;
   }else{
    const snapshot=await cloudRequest();
    if(cloudUser?.email!==owner||current?.id!==lotId||stage!=='Entrata')throw Error('Capo registrato. Riapri il lotto per vedere l’entrata.');
    cloudAccept(snapshot,false);
   }
   return;
  }catch(error){
   // During rollout the previous path is available until Supabase exposes the RPC.
   if(error.code!=='PGRST202')throw error;
  }
 }
 if(typeId)rememberLotType(lotId,code,typeId,rental,relabel);
 let canonical=resolveBarcode(code);
 const alreadyPending=!!pending&&current.rows.some(r=>r.code===canonical);
 if(!alreadyPending){
  try{
   const owner=cloudUser?.email;
   const compact=!!owner&&activeScanJob?.lotId===lotId&&activeScanJob.phase==='Entrata'&&activeScanJob.rawCode===code;
   const result=await lotAtomicRequest('lot_acquire',{lot_id:lotId,code,processing_id:processing.id,
     ...(compact?{response_scope:'entry_batch_lot'}:{})});
   if(result.db){
    cloudAccept(result,false);
   }else if(compact){
    const sameScreen=user=>user?.email===owner&&cloudUser?.email===owner&&current?.id===lotId&&stage==='Entrata';
    if(!sameScreen(result.user))throw Error('Capo registrato. Riapri il lotto per vedere l’entrata.');
    if(result.baseRevision===cloudRevision&&result.lot?.id===lotId&&Array.isArray(result.products)){
     sewingApplyResult(result);
     cloudUser=result.user;
    }else{
     const snapshot=await cloudRequest();
     if(!sameScreen(snapshot.user))throw Error('Capo registrato. Riapri il lotto per vedere l’entrata.');
     cloudAccept(snapshot,false);
    }
   }else{
    cloudAccept(result,false);
   }
  }catch(error){
   if(!typeId)throw error;
   cloudAccept(await cloudRequest(),false);
   canonical=resolveBarcode(code);
   if(!current.rows.some(r=>r.code===canonical))throw error;
  }
 }
 if(typeId){
  canonical=resolveBarcode(code);
  const selected=catalogRows('type').find(t=>t.id===typeId),product=db.garments.find(g=>g.id===canonical);
  if(!selected||!product)throw Error('Tipo prodotto da completare: ripeti la lettura del codice.');
  if(product.type!==selected.name||product.rental!==rental){
   try{
    const result=await lotAtomicRequest('lot_set_type',{lot_id:lotId,type_id:typeId,codes:[canonical],rental});
    cloudAccept(result,false);
   }catch(error){throw Error('Prodotto già registrato nel lotto; tipo o proprietà ancora da completare. Premi Completa scheda o ripeti la lettura. '+error.message)}
  }
  if(relabel){
   try{
    if(current?.id!==lotId||stage!=='Entrata')throw Error('Riapri il lotto in Entrata.');
    if(!current.rows.find(r=>r.code===canonical)?.relabel){
     const {data,error}=await appSupabase.rpc('laundry_sewing_work',{p_action:'request',p_payload:{
      lotId,requestId:crypto.randomUUID(),items:[{code:canonical,kind:'relabel'}]
     }});
     if(error)throw error;
     sewingApplyResult(data);
    }
   }catch(error){throw Error('Capo registrato. Segnalazione da etichettare da completare. Premi Completa scheda o rileggi il codice. '+sewingError(error))}
  }
  forgetLotType(lotId,code);
 }
}
async function retryPendingLotType(code){if(!lotMutationAllowed())return;enqueueBarcode(code)}
const renderFeedbackBeforePendingTypes=renderScanFeedback;renderScanFeedback=function(){renderFeedbackBeforePendingTypes();let pending=pendingLotTypes.filter(p=>p.email===cloudUser?.email&&p.lotId===current?.id);if(pending.length)$('#scanFeedback')?.insertAdjacentHTML('beforeend',`<div class="notice" style="margin-top:12px">${pending.map(p=>`<div>Scheda prodotto da completare · ${esc(p.code)} <button class="link" onclick="retryPendingLotType(decodeURIComponent('${encodeURIComponent(p.code)}'))">Completa scheda</button></div>`).join('')}</div>`)};

function lotTypeFilter(){return `<details id="lotTypesFilter" style="border:1px solid #dce2ef;border-radius:8px;padding:10px;background:white"><summary style="cursor:pointer">Tipi prodotto: <span id="lotTypesCount">${lotFilters.types.length?lotFilters.types.length+' selezionati':'tutti'}</span></summary><div style="max-height:220px;overflow:auto;padding-top:10px"><button type="button" class="link" onclick="lotFilters.types=[];document.querySelectorAll('#lotTypesFilter input').forEach(i=>i.checked=false);updateLotTypes()">Tutti i tipi</button>${lotFilterOptions('type').map(v=>`<label style="display:flex;align-items:center;gap:8px;padding:7px"><input type="checkbox" style="width:auto;min-height:20px;appearance:auto" value="${esc(v)}" ${lotFilters.types.includes(v)?'checked':''} onchange="lotFilters.types=Array.from(document.querySelectorAll('#lotTypesFilter input:checked'),i=>i.value);updateLotTypes()">${esc(v)}</label>`).join('')}</div></details>`}
function updateLotTypes(){$('#lotTypesCount').textContent=lotFilters.types.length?lotFilters.types.length+' selezionati':'tutti';renderLotRows()}



const renderFeedbackBeforeScanReview=renderScanFeedback;
renderScanFeedback=function(){renderFeedbackBeforeScanReview();scanReviewRender()};

// A hold belongs to one admission, independent of sewing or quality checks.
async function setLotHold(code,input){
 const lotId=current?.id, row=current?.rows.find(r=>r.code===code), held=input.checked;
 input.checked=!!row?.held;
 if(!row||current.archived||['Uscito','Dismesso'].includes(row.state)||!userCan('lots_work')||lotBusy()||window.floor?.flagSaving)return notify('Operazione non disponibile. Controlla il lotto e i permessi.');
 if(!held&&!confirm('Rimuovere Trattenuto? Se previsto, il capo pronto potrà uscire automaticamente.'))return;
 const modal=input.closest('dialog'),status=modal?.querySelector('#floorFlagStatus');
 const controls=modal?[...modal.querySelectorAll('input:enabled,button:enabled')]:[input];
 controls.forEach(el=>el.disabled=true);
 lotActionBusy=true;
 let saved=false,message='';
 try{
  await cloudFlush();
  if(current?.id!==lotId||!input.isConnected)throw Error('Riapri il lotto e riprova.');
  const result=await appSupabase.rpc('laundry_set_held',{p_lot:lotId,p_code:code,p_held:held,p_revision:cloudRevision});
  if(result.error)throw Error(result.error.message);
  saved=true;
  input.checked=held;
  cloudAccept(await cloudRequest(),false);
  const updated=current?.rows.find(r=>r.code===code);
  message=updated?.state==='Uscito'?'Trattenuto rimosso. Uscita automatica registrata.':held?'Capo trattenuto. Uscita bloccata.':'Trattenuto rimosso. Restano validi i controlli previsti.';
 }catch(error){
  message=saved?'Modifica salvata. Aggiorna il lotto per vedere lo stato attuale.':/REVISION_CONFLICT|LOT_ITEM_CHANGED/.test(error.message)?'Il lotto è cambiato. Aggiorna e riprova.':'Modifica non confermata. Aggiorna il lotto. '+error.message;
 }finally{
  lotActionBusy=false;
  controls.forEach(el=>el.disabled=false);
 }
 if(saved&&current?.id===lotId){
  detail();
  if(modal?.open&&input.isConnected)floor.flags(code);
 }
 const feedback=modal?.open?(status?.isConnected?status:modal.querySelector('#floorFlagStatus')):null;
 if(feedback)feedback.textContent=message;
 else notify(message);
}
