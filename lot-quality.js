/* Quality releases and administration reports use server-authorized, fresh lot data. */
(function(){
'use strict';
const Q=window.LotQuality={request:0};
const labels={clean:'Pulizia: assenza di sporco e macchie',dry:'Asciugatura completata',integrity:'Integrità del capo',identity:'Tag, cliente e utilizzatore corretti',packing:'Piegatura e confezionamento'};
const outcome=x=>x==='pass'?'Conforme':'Non conforme';
const valueLabel=x=>({ok:'Conforme',ko:'Non conforme',na:'Non applicabile'}[x]||'Non indicato');
const date=x=>x?new Date(x).toLocaleString('it-IT',{timeZone:'Europe/Rome'}):'Non registrata';
const entryConflict='I dati del lotto sono stati aggiornati. Riapri lo stesso lotto e controlla l’elenco dei capi. Se manca l’ultimo capo, scansiona di nuovo solo quello.';
const err=(e,context)=>{const s=e.message||String(e);
 if(s.includes('QUALITY_INDIVIDUAL_UNAVAILABLE'))return 'La verifica individuale non è disponibile per questo capo. Riapri la scheda Qualità.';
 if(e.status===409||s.includes('REVISION_CONFLICT')){
  if(context==='quality')return 'I dati del lotto sono stati aggiornati. Riapri Controllo qualità e verifica i capi prima di confermare.';
  if(context==='entry')return entryConflict;
  return 'I dati sono stati aggiornati. Aggiorna la schermata e riprova.';
 }
 return Object.entries({QUALITY_RELEASE_REQUIRED:'Uscita bloccata: registra un controllo qualità conforme.',QUALITY_RECHECK_REQUIRED:'Il capo è nuovo o è cambiato dopo il controllo: ripeti la verifica qualità.',QUALITY_NOT_ENABLED:'Attiva prima il controllo qualità sul lotto.',INCOMPLETE_CHECKLIST:'Compila tutti i controlli.',QUALITY_CHECKS_FAILED:'Per dare esito conforme risolvi le non conformità della checklist.',QUALITY_REASON_REQUIRED:'Descrivi il motivo della non conformità.',QUALITY_SAMPLE_LIMIT:'Sono consentiti al massimo tre capi distinti: correggi uno dei campioni già registrati.',QUALITY_SAMPLE_NOT_READY:'Scegli un capo del lotto con lavorazione completata e senza interventi aperti.',INVALID_SAMPLE_COUNT:'Inserisci quanti capi hai controllato, entro il numero indicato.',PERMISSION_DENIED:'Non hai il permesso di lavorare sui lotti.'}).find(([k])=>s.includes(k))?.[1]||s};
Q.rpc=async function(action,p){const {data,error}=await appSupabase.rpc('laundry_quality',{p_action:action,p});if(error)throw Error(err(error,['record','verify_item'].includes(action)?'quality':undefined));return data};
function qualityCodeLabel(code){const g=db.garments.find(g=>g.id===code);return g?.barcode&&!g.barcode.startsWith('__untagged__:')?g.barcode:code}
function history(q){return q.checks.length?`<details><summary>Controlli registrati (${q.checks.length})</summary>${q.checks.map(c=>`<article class="quality-history"><b>${outcome(c.sample_outcome||c.outcome)}</b> · ${esc(date(c.checked_at))}<p>${esc(c.actor_name)} · ${c.sample_code?`campione ${esc(qualityCodeLabel(c.sample_code))}`:`${c.sample_count} capi controllati`}</p><ul>${Object.entries(labels).map(([k,l])=>`<li>${l}: ${valueLabel(c.checks[k])}</li>`).join('')}</ul><p>${esc(c.notes||'Nessuna nota')}</p>${c.evidence?`<p>Riferimento prova / documento: ${esc(c.evidence)}</p>`:''}</article>`).join('')}</details>`:'<p>Nessun controllo registrato.</p>'}
Q.open=async function(id,scannedCode){
 const ticket=++Q.request;
 show('<h2>Controllo qualità</h2><p role="status">Caricamento…</p>');
 try{
  await cloudFlush();const q=await Q.rpc('read',{lot_id:id});
  if(ticket!==Q.request||!$('#modal').open)return;
  const l=db.lots.find(l=>l.id===id),samples=q.samples||[],target=q.sample_target||1;
  const remaining=q.rows.filter(r=>!['Uscito','Dismesso'].includes(r.state));
  const complete=remaining.length>0&&remaining.every(r=>q.released.includes(r.code));
  const canAdd=samples.length<target;
  const options=q.rows.filter(r=>q.sample_candidates?q.sample_candidates.includes(r.code):q.eligible.includes(r.code)&&(canAdd||samples.some(s=>s.code===r.code)));
  const individual=q.individual_candidates||[],individualChecks=q.individual_checks||[];
  const canVerify=userCan('lots_work')&&q.enabled&&!complete&&individual.length>0;
  const fieldset=Object.entries(labels).map(([k,label])=>`<label>${label}<select name="${k}" required><option value="">Scegli esito</option><option value="ok">Conforme</option><option value="ko">Non conforme</option>${['dry','packing'].includes(k)?'<option value="na">Non applicabile</option>':''}</select></label>`).join('');
  const noSampleMessage=!q.eligible.length
   ? 'Nessun capo è ancora pronto per il controllo. Completa le lavorazioni e gli interventi aperti, poi riapri questa scheda.'
   : samples.length>=3
    ? 'Hai raggiunto il limite di tre campioni e quelli già registrati non sono disponibili per il ricontrollo. I capi già autorizzati si possono registrare in Uscita. Per gli altri, rivolgiti al responsabile qualità.'
    : 'I campioni già registrati non sono disponibili per il ricontrollo. Chiedi al responsabile qualità di verificare il lotto.';
  const codeLabel=qualityCodeLabel;
  const failedSamples=samples.filter(s=>s.outcome==='fail'),retiredSamples=q.retired_samples||[];
  show(`<h2>Qualità · ${esc(l?lotno(l):String(id))}</h2><p>${esc(l?.client||'')}</p>
   <p class="notice">Un capo iniziale. Se il primo è non conforme, controlla altri due capi. Il campionamento prevede al massimo tre capi distinti per lotto. I campioni non conformi devono essere sistemati e ricontrollati.</p>
   <p>${q.eligible.length} capi pronti al controllo · ${remaining.filter(r=>!r.held&&q.released.includes(r.code)).length} autorizzati all’uscita.</p>
   ${remaining.some(r=>r.held)?`<p class="notice">Trattenuti in lavanderia · ${remaining.filter(r=>r.held).map(r=>esc(codeLabel(r.code))).join(', ')}. Il controllo qualità non rimuove il blocco.</p>`:''}
   ${samples.length?`<h3>Campioni registrati: ${samples.length} / ${target}</h3><ul>${samples.map((s,i)=>`<li>Capo ${i+1} · <b>${esc(codeLabel(s.code))}</b>: ${outcome(s.outcome)}${s.outcome==='fail'&&userCan('lots_work')?(options.some(r=>r.code===s.code)?` <button type="button" class="btn secondary" data-quality-recheck="${esc(s.code)}">Ricontrolla capo sistemato</button>`:' · Completa le lavorazioni e gli interventi del capo per ricontrollarlo.'):''}</li>`).join('')}</ul>`:''}
   ${retiredSamples.length?`<details><summary>Campioni dismessi: ${retiredSamples.length} · conservati nello storico</summary><ul>${retiredSamples.map(s=>`<li>${esc(codeLabel(s.code))} · Dismesso · esito precedente: ${outcome(s.outcome)}</li>`).join('')}</ul><p>Non sono più capi da spedire e non bloccano quelli conformi. Non vengono trasformati in conformi.</p></details>`:''}
   ${failedSamples.length?'<p class="notice">Dopo aver sistemato il capo, ricontrolla lo stesso codice e registra il nuovo esito. Il ricontrollo non aggiunge un nuovo campione e il precedente esito resta nello storico.</p>':''}
   ${q.additional_sample_allowed?'<p class="notice" role="status">Il controllo precedente resta nello storico. I dati di alcuni capi sono cambiati e il campione precedente non è più disponibile: seleziona e controlla un capo tra quelli ancora da autorizzare.</p>':''}
   ${complete?'<p role="status"><b>Controllo conforme già salvato.</b> I prodotti con uscita automatica vengono completati senza un’altra scansione. Per gli altri, continua in Uscita.</p>':''}
   ${userCan('lots_work')?(!q.enabled?'<button type="button" class="btn" id="qualityEnable">Attiva controllo qualità</button>':remaining.length&&!complete?(options.length?`<form id="qualityForm">
   <label class="wide">Capo controllato a campione<select name="sample_code" required><option value="">Seleziona il capo effettivamente controllato</option>${options.map(r=>`<option value="${esc(r.code)}">${esc(codeLabel(r.code))}</option>`).join('')}</select></label>
   ${fieldset}
   <label>Esito di questo capo<select name="outcome" required><option value="">Scegli esito</option><option value="pass">Conforme</option><option value="fail">Non conforme</option></select></label>
   <label class="wide">Note / motivo della non conformità<textarea name="notes" maxlength="2000" rows="3"></textarea></label>
   <label class="wide">Riferimento prova o documento (facoltativo)<input name="evidence" maxlength="1000"></label>
   <p class="wide">Registra solo controlli realmente eseguiti. Questa scheda non certifica risultati microbiologici o particellari.</p>
   <p class="wide" id="qualityError" role="alert"></p><div class="wide"><button class="btn" type="submit">Registra controllo</button></div></form>`:canVerify?'':`<p role="status">${esc(noSampleMessage)}</p>`):''):'<p>Registrazione riservata agli utenti con permesso di lavorare sui lotti.</p>'}
   ${canVerify?`<h3>Verifica individuale per l’uscita</h3><p>I tre campioni del lotto sono già registrati. Questa verifica riguarda solo il capo selezionato.</p>
   <form id="qualityIndividualForm">
    <label class="wide">Capo verificato<select name="item_code" required><option value="">Seleziona il capo verificato</option>${individual.map(code=>`<option value="${esc(code)}"${code===scannedCode?' selected':''}>${esc(qualityCodeLabel(code))}</option>`).join('')}</select></label>
    ${fieldset}
    <label>Esito del capo<select name="outcome" required><option value="">Scegli esito</option><option value="pass">Conforme</option><option value="fail">Non conforme</option></select></label>
    <label class="wide">Nota sulla verifica<textarea name="notes" minlength="3" maxlength="2000" rows="2" required></textarea></label>
    <label class="wide">Riferimento prova o documento (facoltativo)<input name="evidence" maxlength="1000"></label>
    <p class="wide" id="qualityIndividualError" role="alert"></p>
    <div class="wide"><button class="btn" type="submit">Registra verifica del capo</button></div>
   </form>`:''}
   ${individualChecks.length?`<details><summary>Verifiche individuali (${individualChecks.length})</summary>${individualChecks.map(c=>`<article class="quality-history"><b>${esc(qualityCodeLabel(c.code))} · ${outcome(c.outcome)}</b><p>${esc(c.actor_name)} · ${esc(date(c.checked_at))}</p><p>${esc(c.notes)}</p></article>`).join('')}</details>`:''}
   ${history(q)}<div class="tools"><button class="btn secondary" type="button" id="qualityReport">Report amministrazione / PDF</button><button type="button" class="btn secondary" onclick="document.querySelector('#modal').close()">Chiudi</button></div>`);
  for(const button of document.querySelectorAll('[data-quality-recheck]'))button.onclick=()=>{const select=$('#qualityForm [name=sample_code]');if(!select)return;select.value=button.dataset.qualityRecheck;select.dispatchEvent(new Event('change',{bubbles:true}));$('#qualityForm').scrollIntoView({block:'start'});};
  $('#qualityReport').onclick=()=>Q.report(id);
  if($('#qualityEnable'))$('#qualityEnable').onclick=async e=>{e.currentTarget.disabled=true;try{await Q.rpc('enable',{lot_id:id});cloudAccept(await cloudRequest(),false);await Q.open(id)}catch(ex){notify(err(ex));e.target.disabled=false}};
  if($('#qualityForm'))$('#qualityForm').onsubmit=async e=>{
   e.preventDefault();const b=e.submitter,f=new FormData(e.target);b.disabled=true;
   try{
    await cloudFlush();
    const saved=await Q.rpc('record',{lot_id:id,revision:q.revision,rows:q.rows,sample_code:f.get('sample_code'),outcome:f.get('outcome'),checks:Object.fromEntries(Object.keys(labels).map(k=>[k,f.get(k)])),sample_count:1,notes:f.get('notes'),evidence:f.get('evidence')});
    cloudAccept(await cloudRequest(),false);
    if(saved.checks[0]?.outcome==='pass'){
     $('#modal').close();notify('Controllo conforme salvato. Uscita automatica registrata per i capi previsti e pronti; gli altri restano da completare.');
    }else{await Q.open(id);notify('Campione salvato. Completa i campioni richiesti e ricontrolla quelli non conformi.');}
   }catch(ex){const error=$('#qualityError');if(error)error.textContent=err(ex);b.disabled=false}
  };
  if($('#qualityIndividualForm'))$('#qualityIndividualForm').onsubmit=async e=>{
   e.preventDefault();const button=e.submitter,data=new FormData(e.target),code=data.get('item_code');button.disabled=true;
   try{
    await cloudFlush();
    const saved=await Q.rpc('verify_item',{lot_id:id,revision:q.revision,rows:q.rows,item_code:code,
     item_fingerprint:q.individual_fingerprints?.[code],outcome:data.get('outcome'),
     checks:Object.fromEntries(Object.keys(labels).map(k=>[k,data.get(k)])),notes:data.get('notes'),evidence:data.get('evidence')});
    cloudAccept(await cloudRequest(),false);
    if(saved.released){$('#modal').close();notify('Capo conforme. Ripeti la scansione in Uscita.');}
    else{await Q.open(id,code);notify('Verifica salvata. Il capo resta bloccato in Uscita.');}
   }catch(ex){const error=$('#qualityIndividualError');if(error)error.textContent=err(ex);button.disabled=false}
  };
 }catch(e){if(ticket===Q.request)show(`<h2>Controllo qualità non caricato</h2><p role="alert">${esc(err(e))}</p><button class="btn secondary" onclick="document.querySelector('#modal').close()">Chiudi</button>`)}
};
Q.decorate=function(){if(!current||!cloudUser)return;let host=window.floor?.active?$('#floorLotTools'):$('#app .heading .tools');if(!host)return;for(const [key,text,fn] of [['qualityOpen','Controllo qualità',Q.open],['qualityPdf','Report amministrazione / PDF',Q.report],['repairPdf','Report reparto cucito / PDF',id=>Q.report(id,'repairs')]]){if(document.getElementById(key))continue;const b=document.createElement('button');b.id=key;b.type='button';b.className=window.floor?.active?'floor-button secondary':'btn secondary';b.textContent=text;const id=current.id;b.onclick=()=>fn(id);host.append(b)}};
const beforeDetail=detail;detail=function(...args){const result=beforeDetail.apply(this,args);Q.decorate();return result};
if(window.floor){const beforeFloor=window.floor.decorate;window.floor.decorate=function(...args){const result=beforeFloor.apply(this,args);Q.decorate();return result}};
// Check before mutating the local lot, so a normal quality hold does not stop the save queue.
async function qualityScanBlocked(code,message,qualityLotId){
 if(window.floor?.active&&window.floor.screen==='lot'&&window.floor.scanBlocked){
  await window.floor.scanBlocked(code,message);
  if(qualityLotId&&current?.id===qualityLotId&&stage==='Uscita'){
   await Q.open(qualityLotId,code);
   // Keep queued scans paused while the operator records the quality check.
   const modal=$('#modal');
   if(modal?.open)await new Promise(resolve=>modal.addEventListener('close',resolve,{once:true}));
  }
 }
 return message;
}
const beforeQualityScan=checkedProcess;
checkedProcess=async function(code){
 if(stage==='Uscita'&&current?.rows.some(r=>r.code===code&&r.state!=='Uscito')){
  if(current.rows.some(r=>r.code===code&&r.held))return qualityScanBlocked(code,'Capo trattenuto. Togli la spunta Trattenuto in Segnalazioni e note prima di registrare l’uscita.');
  const row=current.rows.find(r=>r.code===code);
  const garment=db.garments.find(g=>g.id===code);
  if(customerDiscardReturnCandidate(row,garment))return beforeQualityScan.apply(this,arguments);
  const id=current.id;
  try{
   if(row.rewashPending){
    const pending=await promptExitRewash(code);
    if(pending)return pending;
    if(customerDiscardReturnCandidate(current.rows.find(item=>item.code===code),db.garments.find(item=>item.id===code)))
     return beforeQualityScan.apply(this,arguments);
   }
   await cloudFlush();const q=await Q.rpc('read',{lot_id:id,scan_code:code});
   if(current?.id!==id||stage!=='Uscita')return 'Schermata cambiata: scansione non registrata.';
   if(q.enabled&&!q.eligible.includes(code)){
    // The operator may have opened the lot before this garment exited on another station.
    const shared=await cloudRequest(),savedLot=shared.db?.lots.find(l=>l.id===id);
    if(current?.id!==id||stage!=='Uscita'||(savedLot&&shared.user?.email!==cloudUser?.email))return 'Schermata cambiata: scansione non registrata.';
    if(savedLot?.rows.some(r=>r.code===code&&r.state==='Uscito')){
     cloudAccept(shared,false);
     return exitAlreadyRecordedMessage;
    }
    const row=current.rows.find(r=>r.code===code);
    const foldingOnly=row&&lotRequiresFolding(row)&&row.washRequired===false&&!row.washBatchId&&row.processingId&&!row.completed&&!['repair','relabel','verify','rewashPending','discardReview','replacement'].some(k=>row[k]);
    if(savedLot?.rows.some(item=>item.code===code&&item.rewashPending)&&!row?.rewashPending){
     cloudAccept(shared,false);
     if(current?.rows.some(item=>item.code===code&&item.rewashPending))return checkedProcess(code);
    }
    if(row?.rewashPending)return qualityScanBlocked(code,rewashPendingMessage);
    return await qualityScanBlocked(code,!lotRequiresFolding(row)?'Materasso senza piegatura: completa lavaggio, eventuale asciugatura e interventi aperti. La conformità già registrata resta salvata.':foldingOnly?'Percorso senza lavaggio: manca la conferma di piegatura. Apri Piegatura, conferma il capo e poi torna in Uscita. La conformità già registrata resta salvata.':'Il capo non è pronto per l’uscita: completa lavorazione, piegatura e interventi aperti. La conformità già registrata resta salvata.');
   }
   if(q.enabled&&!q.released.includes(code)){
    if(q.can_verify_item){
     return await qualityScanBlocked(code,'Premi HO CAPITO per aprire la verifica individuale del capo. Dopo aver registrato l’esito conforme, ripeti la scansione in Uscita.',id);
    }
    if(q.can_record_sample===false){
     const reason=q.sample_limit_reached
      ? 'Hai raggiunto il limite di tre campioni e quelli già registrati non sono disponibili per il ricontrollo.'
      : 'Al momento non è disponibile un campione da controllare.';
     return await qualityScanBlocked(code,'Questo capo non è autorizzato all’uscita. '+reason+' Premi HO CAPITO per consultare i controlli.',id);
    }
    const instruction=q.can_record_sample
     ? 'Premi HO CAPITO per aprire Controllo qualità. Registra il controllo eseguito, poi ripeti la scansione in Uscita.'
     : 'Premi HO CAPITO per verificare lo stato in Controllo qualità.';
    return await qualityScanBlocked(code,'Questo capo non è ancora autorizzato all’uscita. '+instruction,id);
   }
  }catch(e){return await qualityScanBlocked(code,err(e))}
 }
 return beforeQualityScan.apply(this,arguments);
};
const beforeRequest=cloudRequest;cloudRequest=async function(...args){try{return await beforeRequest.apply(this,args)}catch(e){e.message=err(e,args[0]==='lot_acquire'||(typeof stage!=='undefined'&&stage==='Entrata'&&typeof activeScanJob!=='undefined'&&activeScanJob)?'entry':undefined);throw e}};
const css=document.createElement('style');css.textContent='.quality-history{padding:14px 0;border-top:1px solid #dce3ef}.quality-history p{white-space:pre-wrap}#qualityForm{margin:16px 0}#qualityForm textarea{width:100%;padding:12px;border:1px solid #dce3ef;border-radius:6px}';document.head.append(css);

// Compact administration view: movement quantities and executed work, never requests.
Q.adminReportHtml=function(data){
 const l=data.lot, rows=l.rows||[], products=new Map((data.products||[]).map(g=>[String(g.id),g]));
 const text=v=>esc(String(v??'—')), num=v=>Number(v||0).toLocaleString('it-IT'), positive=v=>Math.max(0,Number(v)||0);
 const badge=v=>`<span class="qty ${v>0?'green':'zero'}">${text(num(v))}</span>`;
 const table=(heads,items)=>`<table><thead><tr>${heads.map(h=>`<th>${text(h)}</th>`).join('')}</tr></thead><tbody>${items.length?items.map(c=>`<tr>${c.map(v=>`<td>${v}</td>`).join('')}</tr>`).join(''):`<tr><td colspan="${heads.length}">Nessuna quantità registrata</td></tr>`}</tbody></table>`;
 const groups=new Map(), services=new Map(), notes=[], rewashed=[];
 let out=0,replacements=0,rewashes=0;
 for(const r of rows){
  const g=products.get(String(r.code))||{};
  if(r.state==='Uscito'){
   out++;const parts=[g.type||'Non indicato',g.size||'—',g.dept||'—',r.processingName||'Non indicato'],key=JSON.stringify(parts);
   if(!groups.has(key))groups.set(key,{parts,qty:0});groups.get(key).qty++;
   rewashes+=positive(r.rewashCycles);
  }
  if(positive(r.rewashCycles))rewashed.push([text(g.barcode||r.code),'RILAVATO',text(r.state),badge(r.rewashCycles)]);
  if(r.replacedBy||(r.disposition==='replace'&&r.lifecycleClosed))replacements++;
  for(const w of r.repairWork||[]){
   const kind={repair:'Riparazione',relabel:'Etichettatura',verify:'Verifica',replacement:'Sostituzione'}[w.kind]||'Intervento';
   const parts=[kind,w.name||'Non indicato',w.unit==='piece'?'Pezzi':'Minuti'],key=JSON.stringify(parts);
   if(!services.has(key))services.set(key,{parts,qty:0,minutes:0});
   const s=services.get(key);s.qty+=positive(w.quantity);s.minutes+=positive(w.minutesHundredths)/100;
   if(w.notes)notes.push([g.barcode||r.code,`${kind} · ${w.name||''}`,w.notes]);
  }
  if(r.notes)notes.push([g.barcode||r.code,'Prodotto',r.notes]);
 }
 const remaining=rows.filter(r=>!['Uscito','Dismesso'].includes(r.state)).length;
 const replacementLabel='Sostituzioni eseguite (capi)', rewashLabel='Rilavaggi registrati sui prodotti usciti';
 return `<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Report amministrazione ${text(lotno(l))}</title><style>
 @page{size:A4;margin:14mm}*{box-sizing:border-box}body{font:14px Arial,sans-serif;color:#243655;max-width:1000px;margin:24px auto;padding:0 18px}h1{font-size:25px;color:#243d79}h2{font-size:18px;margin:0 0 14px}p{line-height:1.5}.tools{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:24px}button{padding:12px;border:0;border-radius:8px;background:#243d79;color:white;cursor:pointer}.brand{color:#cf2180;font-weight:bold;letter-spacing:2px}.meta{color:#637089;font-size:12px}.card{padding:18px;margin:18px 0;border-radius:12px;border:1px solid #dce3ed;background:#f2f7ff}.card.sewing{background:#fff9e5}.card.other{background:#f5effb}.summary{display:flex;align-items:center;gap:14px;padding:16px;background:#edf7f0;border-radius:12px}.qty{display:inline-flex;align-items:center;justify-content:center;min-width:34px;min-height:34px;padding:7px;border-radius:50%;font-weight:bold}.green{background:#168347;color:#fff;border:1px solid #116936}.zero{background:#e9edf2;color:#5b6574}.hint{font-size:12px;color:#526078}table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{text-align:left;vertical-align:middle;padding:10px 7px;border-bottom:1px solid #d9dfE8;overflow-wrap:anywhere}th{font-size:12px}thead{display:table-header-group}tr{break-inside:avoid}.notes td{white-space:pre-wrap}footer{font-size:11px;margin-top:22px;color:#637089}@media(max-width:600px){body{font-size:12px;padding:0 10px}.card{padding:10px}th,td{padding:8px 3px}.qty{min-width:28px;min-height:28px;padding:5px}}@media print{*{-webkit-print-color-adjust:exact;print-color-adjust:exact}.tools{display:none}body{margin:0;padding:0;font-size:11px}h1{font-size:21px}.card{padding:12px}th,td{padding:7px}body.without-notes .notes{display:none}}
 </style><div class="tools"><button onclick="document.body.classList.remove('without-notes');window.print()">Stampa con note</button><button onclick="document.body.classList.add('without-notes');window.print()">Stampa senza note</button></div>
 <div class="brand"><img src="assets/nex-mycroclean.png" alt="" style="height:28px;width:28px;vertical-align:middle;margin-right:8px">NEX · Gestionale Mycroclean</div><h1>Riepilogo per la fatturazione</h1><p><b>${text(l.client)} · ${text(lotno(l))}</b><br>Ingresso: ${text(l.date?lotDate(l.date):'—')} · Consegna: ${text(l.due?lotDeliveryDate(l.due):'—')}</p>
 <div class="summary">${badge(out)} <b>Prodotti usciti da fatturare</b></div><p class="hint">${remaining?`${remaining} prodotti ancora da riconsegnare: esclusi dalle quantità dei prodotti da fatturare.`:'Nessun prodotto ancora da riconsegnare.'} Entrati: ${rows.length}. Il bollino verde indica quantità registrate, non richieste da eseguire.</p>
 <section class="card"><h2>1. Prodotti usciti</h2>${table(['Tipo prodotto','Taglia / reparto','Lavaggio / lavorazione','Quantità da fatturare'],[...groups.values()].map(g=>[text(g.parts[0]),text(g.parts[1]+' / '+g.parts[2]),text(g.parts[3]),badge(g.qty)]))}</section>
 <section class="card sewing"><h2>2. Interventi eseguiti · Reparto cucito</h2>${table(['Intervento','Tipo conteggio','Pezzi eseguiti','Minuti eseguiti'],[...services.values()].map(s=>[text(s.parts[0]+' · '+s.parts[1]),text(s.parts[2]),badge(s.qty),badge(s.minutes)]))}<p class="hint">Solo interventi consuntivati. Per gli interventi a minuti usare i minuti; per quelli a pezzi usare i pezzi. Le due colonne non si sommano. Gli interventi sono mostrati anche se il capo deve ancora uscire.</p></section>
 <section class="card other"><h2>3. Sostituzioni e rilavaggi</h2>${table(['Operazione','Quantità'],[[text(replacementLabel),badge(replacements)],[text(rewashLabel),badge(rewashes)]])}<p class="hint">Le sostituzioni richieste e i flag di rilavaggio non sono conteggiati. Le sostituzioni indicano i capi sostituiti: non sommarle a un eventuale intervento di sostituzione già riportato sopra.</p>${rewashed.length?table(['Codice / tag','Segnalazione storica','Stato del capo','Cicli completati'],rewashed):''}</section>
 ${window.ReplacementDispatch?.report(l)||""}
 ${data.individual_checks?.length?`<section class="card"><h2>Verifiche individuali per l’uscita</h2>${table(
  ['Codice / tag','Esito','Operatore','Data','Riferimento'],
  data.individual_checks.map(c=>[products.get(String(c.code))?.barcode||c.code,outcome(c.outcome),c.actor_name,date(c.checked_at),c.evidence||'—'].map(text))
 )}</section>`:''}
 <section class="notes"><h2>Note</h2>${table(['Codice / tag','Riferimento','Nota'],notes.map(n=>n.map(text)))}</section>
 <footer>Quantità per l’amministrazione: applicare prezzi e condizioni del contratto. Questo riepilogo non è una fattura.<br>Generato il ${text(date(data.generated_at))} · ${text(data.generated_by)} · Revisione ${text(data.data_revision)}</footer></html>`;
};

Q.reportHtml=function(data,mode){
 if(mode!=='repairs')return Q.adminReportHtml(data);
 const repairsOnly=mode==='repairs';
 const sewingKinds={repair:'Riparazione',relabel:'Etichettatura',verify:'Verifica',replacement:'Sostituzione richiesta',discardReview:'Scarto da verificare',rewashPending:'Rilavaggio richiesto'};
 const openKinds=r=>['Uscito','Dismesso'].includes(r.state)?[]:Object.keys(sewingKinds).filter(k=>r[k]);
 const reasons={size_change:'Cambio taglia',employee_left:'Personale dimesso',wear:'Usura normale',wash_limit:'Fine vita per lavaggi',breakage:'Rottura',permanent_stain:'Macchia permanente',improper_damage:'Danno improprio',not_returned:'Mancato reso',buyout:'Riscatto',lost:'Smarrimento'};
 const l=data.lot,products=new Map(data.products.map(g=>[String(g.id),g])),rows=l.rows||[],money=n=>(Number(n||0)/1000).toLocaleString('it-IT',{minimumFractionDigits:3,maximumFractionDigits:3})+' €';
 const text=v=>esc(String(v??'—')),table=(headers,items)=>`<table><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${items.length?items.map(cells=>`<tr>${cells.map(c=>`<td>${text(c)}</td>`).join('')}</tr>`).join(''):`<tr><td colspan="${headers.length}">Nessuna registrazione</td></tr>`}</tbody></table>`;
 const groups=new Map(),works=[],processing=new Map();
 for(const r of rows){const g=products.get(String(r.code))||{},key=[g.type||'Non indicato',g.size||'—',g.dept||'—'].join('|');if(!groups.has(key))groups.set(key,{type:g.type||'Non indicato',size:g.size||'—',dept:g.dept||'—',total:0,out:0,retired:0,missing:0});const x=groups.get(key);x.total++;if(r.state==='Uscito')x.out++;else if(r.state==='Dismesso')x.retired++;else x.missing++;for(const w of r.repairWork||[])works.push({...w,code:g.barcode||r.code,garment:`${g.type||'—'} / ${g.size||'—'}`,wearer:`${g.name||'—'} / ${g.dept||'—'}`});const pn=r.processingName||'Non indicata';if(!processing.has(pn))processing.set(pn,{total:0,done:0,rewash:0});const p=processing.get(pn);p.total++;if(r.completed||r.washed)p.done++;p.rewash+=Number(r.rewashCycles||0);}
 const out=rows.filter(r=>r.state==='Uscito').length,retired=rows.filter(r=>r.state==='Dismesso').length,missing=rows.length-out-retired;
 const known=works.filter(w=>w.unit==='piece'),total=known.reduce((n,w)=>n+Number(w.costMills||0),0),mins=works.reduce((n,w)=>n+Number(w.minutesHundredths||0),0)/100;
 return `<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${repairsOnly?'Report reparto cucito':'Report amministrazione'} ${text(lotno(l))}</title><style>@page{size:A4;margin:15mm 12mm}*{box-sizing:border-box}body{font:11px Arial,sans-serif;color:#20334c;max-width:1050px;margin:25px auto;padding:0 20px}h1{font-size:24px;color:#203b78;margin:10px 0}h2{font-size:15px;margin:22px 0 8px;break-after:avoid}p{line-height:1.5;white-space:pre-wrap}table{width:100%;border-collapse:collapse;table-layout:fixed;margin:8px 0 14px}thead{display:table-header-group}th,td{padding:7px 5px;border:1px solid #d7dfe9;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#eef2f8}tr{break-inside:avoid}.brand{font-size:18px;font-weight:bold;color:#203b78}.meta{color:#52647d}.totals{display:flex;gap:20px;padding:14px;background:#eef2f8}.totals b{font-size:18px}.notice{padding:10px;border-left:4px solid #db187b;background:#fff3f9}.tools{padding:16px;background:#eef2f8;position:sticky;top:0}button{padding:12px;border:0;background:#203b78;color:white;border-radius:6px;cursor:pointer}.quality{break-inside:avoid;border-bottom:1px solid #d7dfe9;padding:8px 0}footer{margin-top:24px;border-top:1px solid #d7dfe9;padding-top:10px;color:#52647d}@media print{body{margin:0;padding:0;max-width:none;font-size:9px}.tools{display:none}h1{font-size:20px}th,td{padding:5px}.totals{background:#f3f5fa}a{color:inherit}}</style>
 <div class="tools"><button onclick="window.print()">Stampa / Salva come PDF</button> Nella finestra di stampa scegli “Salva come PDF”.</div>
 <div class="brand"><img src="assets/nex-mycroclean.png" alt="" style="height:28px;width:28px;vertical-align:middle;margin-right:8px">NEX · Gestionale Mycroclean</div><h1>${repairsOnly?'Report reparto cucito del lotto':'Report lotto per l’amministrazione'}</h1><p><b>${text(lotno(l))} · ${text(l.client)}</b><br>Ingresso: ${text(l.date?lotDate(l.date):'Non registrato')} · Consegna prevista: ${text(l.due?lotDeliveryDate(l.due):'Non indicata')}<br>Ordine Airtable: ${text(l.airtableOrderCode||'Non collegato')} · Riferimento cliente: ${text(l.airtableCustomerOrder||'—')}<br>Colli dichiarati: ${text(l.colli)} · ${l.archived?'Archiviato':'Lotto attivo'}</p>
 <p class="meta">Generato il ${text(date(data.generated_at))} da ${text(data.generated_by)} · Revisione dati ${text(data.data_revision)}</p>
 <div class="notice">${missing?'REPORT PARZIALE: ci sono capi ancora da riconsegnare.':'RIEPILOGO: nessun capo ancora da riconsegnare.'} Documento interno di consuntivo. Non è una fattura, un DDT o una certificazione di decontaminazione.</div>
 ${window.ReplacementDispatch?.report(l)||''}
 <div class="totals"><span><b>${rows.length}</b> entrati</span><span><b>${out}</b> usciti</span><span><b>${missing}</b> da riconsegnare</span><span><b>${retired}</b> dismessi</span></div>
 ${repairsOnly?'':`<h2>1. Riepilogo indumenti e reparti</h2>${table(['Indumento','Taglia','Reparto','Entrati','Usciti','Da riconsegnare','Dismessi'],[...groups.values()].map(g=>[g.type,g.size,g.dept,g.total,g.out,g.missing,g.retired]))}
 <h2>2. Lavorazioni registrate</h2>${table(['Lavorazione','Capi assegnati','Completati / lavati','Cicli di rilavaggio registrati'],[...processing].map(([name,p])=>[name,p.total,p.done,p.rewash]))}
 <p>Le quantità rappresentano registrazioni del gestionale. Temperature, dosaggi ed esiti di laboratorio non vengono misurati da questo report.</p>`}
 <h2>${repairsOnly?'1':'3'}. Interventi registrati del reparto cucito</h2>${table(['Codice / tag','Indumento / taglia / utilizzatore / reparto','Intervento','Quantità','Minuti','Importo a pezzi','Operatore / data','Note'],works.map(w=>[w.code,`${w.garment} · ${w.wearer}`,`${sewingKinds[w.kind]||'Intervento'} · ${w.name}`,w.quantity,(Number(w.minutesHundredths||0)/100).toLocaleString('it-IT'),w.unit==='piece'?money(w.costMills):'Da valorizzare a minuti',`${w.completedBy||'—'} · ${date(w.completedAt)}`,w.notes||'—']))}
 <p><b>Totale importi registrati a pezzi: ${money(total)} · Tempo registrato: ${mins.toLocaleString('it-IT')} minuti.</b><br>Gli interventi a minuti non hanno un importo calcolato. Lavaggi, canoni e altri addebiti non sono valorizzati qui: applicare i contratti nel gestionale amministrativo. Questo non è un totale da fatturare.</p>
 ${repairsOnly?`<h2>2. Sostituzioni e dismissioni registrate nel lotto</h2>${table(['Codice / tag','Indumento / taglia / utilizzatore','Operazione','Motivo','Capo sostitutivo (ID)'],rows.filter(r=>r.lifecycleClosed||r.replacedBy||r.disposition).map(r=>{const g=products.get(String(r.code))||{};return [g.barcode||r.code,`${g.type||'—'} / ${g.size||'—'} · ${g.name||'—'}`,({replace:'Sostituzione',retire:'Dismissione',return:'Reso',employee_return:'Reso personale dimesso',buyout:'Riscatto'}[r.disposition]||r.disposition||'Chiusura capo'),reasons[r.discardReason]||r.discardReason||'—',r.replacedBy||'—']}))}<p>Gli identificativi dei capi sostitutivi sono riferimenti interni. Eventuali addebiti sono gestiti separatamente.</p>
 <h2>3. Attività ancora aperte del reparto cucito</h2>${table(['Codice / tag','Indumento / taglia','Utilizzatore / reparto','Attività richieste','Note'],rows.filter(r=>openKinds(r).length).map(r=>{const g=products.get(String(r.code))||{};return [g.barcode||r.code,`${g.type||'—'} / ${g.size||'—'}`,`${g.name||'—'} / ${g.dept||'—'}`,openKinds(r).map(k=>sewingKinds[k]).join(' · '),r.notes||'—']}))}<p>Riparazioni, etichette, verifiche, sostituzioni e scarti da verificare restano aperti finché non vengono completati. Le segnalazioni non sono interventi eseguiti.</p>
 <h2>4. Registro delle attività del reparto</h2>${table(['Data / ora','Operazione','Codice','Operatore'],(l.events||[]).filter(e=>/ripar|etichett|verific|sostit|scart|intervento|cucit/i.test(e.action||'')).map(e=>[e.time||e.at||'—',e.action,e.code||'—',e.actor||'—']))}<p>Il registro comprende anche le attività completate senza consuntivo. Non si somma agli importi degli interventi, per evitare duplicazioni.</p>`:`<h2>4. Controlli qualità</h2><p>${data.enabled?'Controllo qualità attivo.':'Lotto preesistente: controllo qualità non attivato.'} ${data.checks.length?'':'Nessun controllo registrato: non equivale a esito conforme.'}</p>${data.checks.map(c=>`<div class="quality"><b>${outcome(c.outcome)} · ${text(date(c.checked_at))}</b><p>Operatore: ${text(c.actor_name)} · Capi controllati: ${c.sample_count}</p>${table(['Controllo','Esito'],Object.entries(labels).map(([k,label])=>[label,valueLabel(c.checks[k])]))}<p>Note: ${text(c.notes||'—')}<br>Riferimento prova / documento: ${text(c.evidence||'Non indicato')}</p></div>`).join('')}
 <h2>5. Elenco capi e segnalazioni</h2>${table(['Codice / tag','Indumento / taglia','Utilizzatore / reparto','Stato','Segnalazioni / note'],rows.map(r=>{const g=products.get(String(r.code))||{};return [g.barcode||r.code,`${g.type||'—'} / ${g.size||'—'}`,`${g.name||'—'} / ${g.dept||'—'}`,r.state,[...Object.entries({held:'Trattenuto',repair:'Riparazione',relabel:'Etichetta',verify:'Verifica',replacement:'Sostituzione',rewashPending:'Rilavaggio',discard:'Scarto'}).filter(([k])=>r[k]).map(([,v])=>v),r.notes].filter(Boolean).join(' · ')||'—']}))}
 <h2>6. Registro operazioni del lotto</h2>${table(['Data / ora','Operazione','Codice','Operatore'],(l.events||[]).map(e=>[e.time||e.at||'—',e.action,e.code||'—',e.actor||'—']))}` }
 <footer>NEX Mycroclean · ${text(lotno(l))} · Report generato dai dati salvati su Supabase. Conservare il PDF con la documentazione amministrativa del periodo.</footer></html>`;
};
Q.report=function(id,mode){
 if(window.floor?.active&&mode!=='repairs')return window.printLotSummary(id,true);
 const title=mode==='repairs'?'Report reparto cucito':'Report amministrazione';
 return window.openLotReport(id,title,data=>Q.reportHtml(data,mode));
};
Q.decorate();
})();

