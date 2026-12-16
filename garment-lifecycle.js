/* Garments and physical tags: no implicit prices, depreciation bands or invoices. */
let assetData=null,assetTab='garments',assetSearch='',assetLoading=false,assetLoadPromise=null,assetLoadError='';
const assetPage='Capi, tag e sostituzioni';
const assetNewReplacement='__new_replacement__';
const assetReasons={employee_left:'Personale dimesso',size_change:'Cambio taglia',wear:'Usura normale',wash_limit:'Fine vita per lavaggi',breakage:'Rottura',permanent_stain:'Macchia permanente',improper_damage:'Danno improprio',lost:'Smarrimento',not_returned:'Mancato reso a fine contratto'};
const assetStates={stock:'Scorta',in_service:'In servizio',retired:'Dismesso',reconditioning:'Da ricondizionare',bought_out:'Riscattato'};
const tagStates={in_use:'In uso',check:'Da verificare',free:'Libero',destroyed:'Distrutto'};
const chargeStates={incomplete:'Da completare',pending:'Da approvare',approved:'Approvato',rejected:'Respinto'};
const assetErrors={INVALID_REPLACEMENT_SIZE:'Scegli una nuova taglia attiva, diversa da quella attuale.',RETURN_CONFIRMATION_REQUIRED:'Conferma il rientro fisico del capo.',SIZE_CHANGE_REQUIRES_REPLACEMENT:'Il cambio taglia richiede un capo sostitutivo.',ASSET_MACHINE_BUSY:'Il capo appartiene a un carrello non ancora completato. Completa lavaggio e asciugatura prima di dismetterlo o trasferire il tag.',ASSET_TASK_BUSY:'Il capo ha un’attività avviata: completala prima di proseguire.',STOCK_IN_OPEN_LOT:'Il capo scelto dalla scorta è ancora in un lotto aperto.',REPLACEMENT_NOT_STOCK:'Il sostituto deve essere in scorta e senza contratto.',STOCK_MISMATCH:'Tipo, taglia e colore del sostituto devono corrispondere.',STOCK_UNUSABLE:'Il capo in scorta non è utilizzabile.',TAG_INSPECTION_REQUIRED:'Conferma che il tag sia termosaldato e cucito, recuperato e controllato.',TAG_NOT_VERIFIED_FREE:'Il tag deve risultare libero e verificato nel registro.',TAG_UNAVAILABLE:'Tag non disponibile.',BARCODE_ALREADY_EXISTS:'Il codice è già assegnato o riservato. Usa il registro tag per un riutilizzo.',TAG_NOT_IN_USE:'Tag libero, da verificare o distrutto: associalo a un capo prima di scansionarlo.',SERVICE_VALUES_FROZEN:'I dati della messa in servizio sono congelati nello storico.',INVALID_POLICY_BANDS:'Le fasce devono partire da zero, essere consecutive e non sovrapporsi; percentuali da 0 a 100.',POLICY_FINAL_BAND_OPEN:'Lascia vuoto il limite finale dell’ultima fascia.',CLOSE_CONTRACT_FIRST:'Chiudi prima il contratto nella sezione Noleggi e dotazioni.',ASSET_ALREADY_CLOSED:'Il capo è già dismesso o riscattato.',ASSET_RETIRED:'Il capo è dismesso: consulta lo storico.',RELEASE_CURRENT_TAG_FIRST:'Recupera prima il tag attualmente assegnato.',REVISION_CONFLICT:'Dati cambiati da un’altra postazione. Aggiorna e riapri la finestra.',DISCARD_REASON_REQUIRED:'Scegli il motivo dello scarto.',SERVICE_DATE_REQUIRED:'Inserisci la data effettiva di messa in servizio.',INVALID_FINANCIAL_DATA:'Controlla prezzo e data: la messa in servizio deve precedere la dismissione.',CHARGE_NOT_PENDING:'La proposta non è più in attesa di approvazione.',PERMISSION_DENIED:'Non hai il permesso di gestire i prodotti.'};
function assetArg(x){return "decodeURIComponent('"+encodeURIComponent(String(x)).replace(/'/g,'%27')+"')"}
function assetMoney(c){return c==null?'Da completare':new Intl.NumberFormat('it-IT',{style:'currency',currency:'EUR'}).format(c/100)}
function assetDate(d){return d?new Date(d.length===10?d+'T12:00:00Z':d).toLocaleDateString('it-IT',{timeZone:'Europe/Rome'}):'Non documentata'}
function assetRecord(id){return assetData?.assets.find(a=>a.product_id===id)}
function assetCurrentTag(id){let link=assetData?.assignments.find(a=>a.product_id===id&&!a.released_at);return assetData?.tags.find(t=>t.code===link?.tag_code)}
function assetPolicyOptions(id='',policies=assetData?.policies||[]){return '<option value="">Da definire</option>'+policies.map(p=>`<option value="${esc(p.id)}" ${id===p.id?'selected':''}>${esc(p.name)} · ${p.base==='months'?'mesi':'lavaggi'}</option>`).join('')}
async function assetRpc(action,payload={}){const {data,error}=await appSupabase.rpc('laundry_assets',{p_action:action,p_payload:payload});if(error){let key=Object.keys(assetErrors).find(k=>String(error.message).includes(k));throw Object.assign(Error(key?assetErrors[key]:error.message),{code:key||error.code})}return data}
function assetLoad(){if(assetLoadPromise)return assetLoadPromise;assetLoading=true;assetLoadError='';
 assetLoadPromise=(async()=>{let timer;try{assetData=await Promise.race([assetRpc('read'),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Caricamento troppo lungo. Premi Riprova.')),20000)})]);return assetData}catch(e){assetLoadError=e.message;if(page!==assetPage)notify(e.message);return null}finally{clearTimeout(timer);assetLoading=false;assetLoadPromise=null;if(page===assetPage)assetDraw()}})();return assetLoadPromise}
async function assetOpen(){current=null;go(assetPage);try{await cloudFlush();await assetLoad()}catch(e){assetLoadError=e.message;assetDraw()}}
function assetDraw(){if(!assetData){$('#app').innerHTML=heading(assetPage,'')+'<section class="panel" style="padding:24px"><p role="status">'+esc(assetLoadError||'Caricamento capi e tag…')+'</p>'+(assetLoadError?'<button class="btn secondary" onclick="assetLoad()">Riprova</button>':'')+'</section>';return}const manage=userCan('products_manage');let content='';
 if(assetTab==='garments'){let q=assetSearch.toLocaleLowerCase('it'),rows=db.garments.filter(g=>[g.id,productBarcode(g),g.client,g.name,g.type,g.dept,assetStates[g.lifecycleState]].join(' ').toLocaleLowerCase('it').includes(q));content=`<label>Cerca capo, tag, cliente o utilizzatore<input class="search" value="${esc(assetSearch)}" id="assetSearch" oninput="assetSearch=this.value;let caret=this.selectionStart;assetDraw();let field=document.getElementById('assetSearch');field.focus();field.setSelectionRange(caret,caret)"></label><p>${rows.length} capi · visualizzati al massimo 100 risultati. Lo storico dei capi dismessi resta consultabile.</p><div class="scroll"><table><thead><tr><th>Capo / tag</th><th>Utilizzatore e cliente</th><th>Stato</th><th>Listino congelato</th><th>In servizio dal</th><th>Azioni</th></tr></thead><tbody>${rows.slice(0,100).map(g=>{let a=assetRecord(g.id),closed=['retired','bought_out'].includes(a?.state);return `<tr><td>${productCodeLink(g)}<small style="display:block">${esc(g.type)} · ${esc(g.size)} · ${esc(g.color)}</small></td><td>${esc(g.name)}<br>${esc(g.client)} · ${esc(g.dept)}</td><td>${assetStates[a?.state]||'Preesistente · da configurare'}</td><td>${assetMoney(a?.price_cents)}</td><td>${assetDate(a?.service_date)}</td><td><button class="link" onclick="assetHistory(${assetArg(g.id)})">Storico</button>${manage&&!closed?`<button class="link" onclick="assetConfigure(${assetArg(g.id)})">Dati del capo</button><button class="link" onclick="assetReplace(${assetArg(g.id)})">Scarta / Sostituisci</button><button class="link" onclick="assetTagDialog(${assetArg(g.id)})">Tag</button>${a?.state==='reconditioning'?`<button class="link" onclick="assetEndDialog(${assetArg(g.id)},'recondition')">Ricondiziona</button>`:`<button class="link" onclick="assetEndDialog(${assetArg(g.id)},'return')">Reso fine contratto</button><button class="link" onclick="assetEndDialog(${assetArg(g.id)},'buyout')">Riscatto</button>`}`:''}</td></tr>`}).join('')}</tbody></table></div>`;
 }else if(assetTab==='tags'){content=`<p>Solo i tag <b>termosaldati e cuciti</b>, recuperati e verificati, possono tornare liberi. Le date originarie non documentate restano indicate come sconosciute.</p><div class="scroll"><table><thead><tr><th>Tag</th><th>Stato</th><th>Controllo</th><th>Capo attuale</th><th>Azioni</th></tr></thead><tbody>${assetData.tags.filter(t=>t.state!=='in_use').map(t=>{return `<tr><td>${esc(t.display_code)}</td><td>${tagStates[t.state]}</td><td>${assetDate(t.verified_at)}</td><td>—</td><td><button class="link" onclick="assetTagHistory(${assetArg(t.code)})">Storico associazioni</button>${manage&&['check','free'].includes(t.state)?`<button class="btn secondary" onclick="assetVerify(${assetArg(t.code)})">Controlla tag</button>`:''}</td></tr>`}).join('')||'<tr><td colspan="5">Nessun tag libero o da verificare. Apri un capo per recuperarne il tag.</td></tr>'}</tbody></table></div><p>I tag in uso sono consultabili dalla scheda del capo.</p>`;
 }else if(assetTab==='policies'){content=`<p>Inserisci liberamente tutte le fasce. Il limite iniziale è incluso, quello finale escluso: al confine si applica la fascia successiva. L’ultima fascia non ha limite finale. Le nuove versioni non cambiano i capi già messi in servizio.</p>${manage?'<button class="btn" onclick="assetPolicyDialog()">Nuova tabella di ammortamento</button>':''}${assetData.policies.map(p=>`<section class="panel"><h2>${esc(p.name)} · ${p.base==='months'?'Mesi interi in servizio':'Lavaggi dalla messa in servizio'}</h2><table><thead><tr><th>Da incluso</th><th>A escluso</th><th>Percentuale</th></tr></thead><tbody>${p.bands.map(b=>`<tr><td>${b.from}</td><td>${b.to??'Senza limite'}</td><td>${b.percent}%</td></tr>`).join('')}</tbody></table>${manage?`<button class="link" onclick="assetPolicyDialog(${assetArg(p.id)})">Crea nuova versione</button>`:''}</section>`).join('')||'<p>Nessuna fascia configurata.</p>'}`;
 }else{content=`<p>Proposte di addebito, mai fatture. Usura, limite lavaggi, rottura e macchia permanente non generano addebiti con queste regole. Le righe incomplete non sono approvabili.</p><button class="btn secondary" onclick="assetExportCharges()">Esporta approvati CSV</button><div class="scroll"><table><thead><tr><th>Capo</th><th>Motivo</th><th>Calcolo</th><th>Importo</th><th>Stato</th><th>Azioni</th></tr></thead><tbody>${assetData.charges.map(c=>`<tr><td>${esc(c.product_id)}</td><td>${assetReasons[c.reason]||(c.reason==='buyout'?'Riscatto concordato':esc(c.reason))}</td><td>${c.calculation.percent==null?'Dati mancanti':esc(c.calculation.age)+' '+(c.calculation.policy?.base==='months'?'mesi':'lavaggi')+' · '+c.calculation.percent+'%'}</td><td>${assetMoney(c.amount_cents)}</td><td>${chargeStates[c.state]}</td><td>${manage&&c.state==='incomplete'?`<button class="link" onclick="assetCompleteCharge(${assetArg(c.id)})">Completa dati</button>`:manage&&c.state==='pending'?`<button class="link" onclick="assetDecide(${assetArg(c.id)},'approved')">Approva</button><button class="link" onclick="assetDecide(${assetArg(c.id)},'rejected')">Respingi</button>`:''}</td></tr>`).join('')||'<tr><td colspan="6">Nessuna proposta.</td></tr>'}</tbody></table></div>`}
 $('#app').innerHTML=heading(assetPage,'Capo, tag fisico e contratto conservano storie distinte.',`<button class="btn secondary" onclick="assetLoad()">Aggiorna</button>`)+`<div class="tools">${[['garments','Capi'],['tags','Tag liberi / da verificare'],['policies','Fasce di ammortamento'],['charges','Addebiti da approvare']].map(([id,label])=>`<button class="btn ${assetTab===id?'':'secondary'}" onclick="assetTab='${id}';assetDraw()">${label}</button>`).join('')}</div><section class="panel asset-content">${content}</section>`;
}
function assetForm(title,body,handler,revision=assetData.revision){show(`<h2>${title}</h2><form id="assetForm" onsubmit="${handler}">${body}<p class="wide" id="assetFormError" role="alert" tabindex="-1"></p><div class="wide tools"><button class="btn" type="submit">Conferma</button><button class="btn secondary" type="button" onclick="$('#modal').close()">Annulla</button></div></form>`);$('#assetForm').dataset.revision=revision;$('#assetForm').dataset.requestId=crypto.randomUUID()}
function assetField(label,name,value='',type='text',extra=''){return `<label>${label}<input name="${name}" type="${type}" value="${esc(value??'')}" ${extra}></label>`}
function assetCents(value){if(value==='')return null;if(!/^\d+(?:[.,]\d{1,2})?$/.test(String(value)))throw Error('Inserisci un prezzo positivo con al massimo due decimali.');return Math.round(Number(String(value).replace(',','.'))*100)}
async function assetSubmit(e,action,payload){
 e.preventDefault();
 const form=e.target,button=e.submitter,error=form.querySelector('#assetFormError');
 if(button.disabled||form.dataset.submitting||form.dataset.refreshRequired)return;
 form.dataset.submitting='true';
 button.disabled=true;
 error.textContent='';
 try{
  await cloudFlush();
  const request={...payload,revision:Number(form.dataset.revision),requestId:form.dataset.requestId};
  assetData=await (action==='configure'?assetSaveConfiguration(form,request):assetRpc(action,request));
  cloudAccept(await cloudRequest(),false);
  $('#modal').close();render();notify('Operazione registrata.');
 }catch(err){
  if(!form.isConnected||!form.closest('dialog')?.open)return;
  delete form.dataset.submitting;
  error.textContent=err.message;
  if(((action==='replace'||action==='configure')&&err.code==='REVISION_CONFLICT')||err.code==='ASSET_CONFIGURATION_CHANGED'){
   form.dataset.refreshRequired='true';
   error.textContent=action==='configure'
    ?'I dati sono cambiati durante il salvataggio. Aggiorna la scheda, verifica i dati e conferma di nuovo.'
    :'I dati sono cambiati durante la sostituzione. Aggiorna la scheda, verifica le scelte e conferma di nuovo.';
   const reload=document.createElement('button');
   reload.type='button';
   reload.className='btn secondary';
   reload.textContent='Aggiorna scheda';
   reload.onclick=async()=>{
    reload.disabled=true;
    const draft=new FormData(form);
    try{
     await cloudFlush();
     if(!form.isConnected||!form.closest('dialog')?.open)return;
     if(action==='configure')return await assetConfigure(payload.productId,form.dataset.fromStock==='true',draft);
     const snapshot=await cloudRequest();
     if(!form.isConnected||!form.closest('dialog')?.open)return;
     cloudAccept(snapshot,false);
     await assetReplace(payload.productId,draft);
    }catch(error){notify(error.message)}
    finally{if(reload.isConnected)reload.disabled=false}
   };
   error.append(' ',reload);
  }else{
   button.disabled=false;
  }
  error.focus({preventScroll:true});
  error.scrollIntoView({block:'nearest'});
 }
}
async function assetSaveConfiguration(form,request){
 try{return await assetRpc('configure',request);}
 catch(conflict){
  if(conflict.code!=='REVISION_CONFLICT')throw conflict;
  const baseline=form.assetConfiguration;
  form.querySelector('#assetFormError').textContent='Controllo dei dati aggiornati…';
  for(let attempt=0;attempt<2;attempt++){
   const [latest,products]=await Promise.all([assetLoad(),productsRead({ids:[request.productId],limit:1})]);
   if(!latest||!form.isConnected||!form.closest('dialog')?.open)throw conflict;
   if(latest.revision!==products.revision)continue;
   const g=products.rows.find(row=>row.id===request.productId),a=latest.assets.find(row=>row.product_id===request.productId);
   const policy=latest.policies.find(row=>row.id===request.policyId);
   if(productSaveFingerprint([g,a])!==baseline.subject||productSaveFingerprint(policy)!==baseline.policies.get(request.policyId||'')){
    throw Object.assign(Error('La scheda del capo o la fascia selezionata è cambiata.'),{code:'ASSET_CONFIGURATION_CHANGED'});
   }
   try{return await assetRpc('configure',{...request,revision:latest.revision});}
   catch(error){if(error.code!=='REVISION_CONFLICT')throw error;}
  }
  throw conflict;
 }
}
async function assetConfigure(id,openStock=false,draft=null,officeButton=null){
 const sourceForm=draft?$('#assetForm'):openStock&&$('#productForm');
 const owner=cloudUser?.email;
 const isOpen=()=>officeButton
  ?officeButton.isConnected&&cloudUser?.email===owner&&userCan('products_manage')&&!$('#modal').open
  :sourceForm?.isConnected&&sourceForm.closest('dialog')?.open;
 if(officeButton&&!isOpen())return;
 const data=openStock||draft||!assetData?await assetLoad():assetData;
 if(!data)return;
 if((sourceForm||officeButton)&&!isOpen())return;
 let garments=db.garments;
 if(openStock||draft){
  try{garments=await productsLoadIds([id]);}
  catch(error){if(isOpen())notify(error.message);return;}
  if(!isOpen())return;
 }
 const a=data.assets.find(row=>row.product_id===id),g=garments.find(g=>g.id===id);
 if(!g)return notify('Capo non disponibile. Riapri la scheda prodotto.');
 if(['retired','bought_out'].includes(a?.state))return assetHistory(id);
 if(a?.service_date&&a.state==='in_service'){
  if(!openStock)return assetHistory(id);
  return show(`<h2>Capo in servizio · ${esc(productBarcode(g))}</h2><p>Per rimetterlo in scorta, registra prima il rientro e il ricondizionamento.</p><div class="tools"><button type="button" class="btn secondary" onclick="assetHistory(${assetArg(id)})">Apri storico</button><button type="button" class="btn secondary" onclick="$('#modal').close()">Chiudi</button></div>`);
 }
 if(openStock&&a?.state==='reconditioning')return assetEndDialog(id,'recondition');
 const stock=draft?draft.get('state')==='stock':openStock||a?.state==='stock';
 assetForm((openStock?'Scorta per sostituzioni':'Dati del capo')+' · '+esc(productBarcode(g)),`
 <p class="wide">Imposta <strong>Scorta</strong> per un capo a magazzino destinato alle sostituzioni. Per la messa in servizio inserisci solo dati documentati.</p>
 <input type="hidden" name="productId" value="${esc(id)}">
 <label>Stato del capo<select name="state"><option value="stock" ${stock?'selected':''}>Scorta</option><option value="in_service" ${stock?'':'selected'}>In servizio</option></select></label>
 ${assetField('Prezzo di listino €','price',a?.price_cents==null?'':(a.price_cents/100).toFixed(2),'text','inputmode="decimal"')}
 ${assetField('Data effettiva messa in servizio','serviceDate',a?.service_date||'','date')}
 ${assetField('Lavaggi già presenti alla messa in servizio','washBaseline',a?.wash_baseline??0,'number',`min="0" max="${Number(g.wash)}" step="1" required`)}
 <label>Tabella da congelare<select name="policyId">${assetPolicyOptions(a?.policy?.id,data.policies)}</select></label>
 <div class="wide notice" id="assetStockConfirmation">
 ${g.rentalContract?'<p>La messa in scorta rimuove l’assegnazione di questo capo al contratto di noleggio attuale.</p>':''}
 <label><input type="checkbox" name="stockChecked"> Confermo che il capo è a magazzino e posso destinarlo alle sostituzioni.</label>
 </div>`,`assetConfigureSubmit(event)`,data.revision);
 const form=$('#assetForm'),state=form.elements.state,stockChecked=form.elements.stockChecked;
 form.dataset.fromStock=String(openStock);
 form.assetConfiguration={subject:productSaveFingerprint([g,a]),policies:new Map(data.policies.map(policy=>[policy.id,productSaveFingerprint(policy)]))};
 const update=()=>{
  const isStock=state.value==='stock';
  const needsConfirmation=isStock&&(a?.state!=='stock'||!!g.rentalContract);
  form.elements.serviceDate.closest('label').hidden=isStock;
  $('#assetStockConfirmation').hidden=!needsConfirmation;
  stockChecked.required=needsConfirmation;
  stockChecked.disabled=!needsConfirmation;
  if(!needsConfirmation)stockChecked.checked=false;
 };
 state.addEventListener('change',update);
 if(draft){
  for(const name of ['price','serviceDate','washBaseline'])form.elements[name].value=draft.get(name)??form.elements[name].value;
  const policy=draft.get('policyId');
  if([...form.elements.policyId.options].some(option=>option.value===policy))form.elements.policyId.value=policy;
  $('#assetFormError').textContent='Scheda aggiornata. Controlla i dati e conferma di nuovo.';
 }
 update();
 if(openStock)form.closest('dialog').scrollTop=0;
}
function assetStockStatus(garment){
 return assetStates[garment?.lifecycleState]||'Non in scorta';
}
function assetAddNewProductStock(form){
 const panel=document.createElement('section');
 panel.className='wide notice';
 panel.innerHTML='<label style="display:flex;align-items:center;gap:8px"><input type="checkbox" name="newProductStock" style="width:auto"> Metti in scorta</label><p>Registra il capo nella scorta per le sostituzioni, senza assegnarlo a un contratto di noleggio.</p>';
 const checkbox=panel.querySelector('input');
 checkbox.addEventListener('change',()=>{
  const contract=form.elements.namedItem('rentalContractId');
  if(contract)contract.closest('label').hidden=checkbox.checked;
  const preview=form.querySelector('#productRentalPreview');
  if(preview)preview.hidden=checkbox.checked;
 });
 form.prepend(panel);
}
async function assetOpenOfficeStock(id,button){
 if(!userCan('products_manage'))return ProductConsult.open(id,{showStock:true});
 button.disabled=true;
 try{await assetConfigure(id,true,null,button)}
 finally{button.disabled=false}
}
function assetConfigureSubmit(e){e.preventDefault();try{const f=new FormData(e.target),state=f.get('state'),check=e.target.elements.stockChecked;if(check.required&&!check.checked)throw Error('Conferma che il capo è a magazzino.');return assetSubmit(e,'configure',{productId:f.get('productId'),state,priceCents:assetCents(f.get('price')),serviceDate:state==='stock'?null:f.get('serviceDate')||null,washBaseline:Number(f.get('washBaseline')),policyId:f.get('policyId')||null})}catch(err){$('#assetFormError').textContent=err.message}}
async function assetReplace(id,draft=null){
 if(!draft)show(`<h2>Sostituzione e rientro capo</h2><p id="assetReplacementLoading" role="status">Caricamento del capo e delle scorte…</p><div class="tools"><button type="button" class="btn secondary" id="assetReplacementRetry" hidden onclick="assetReplace(${assetArg(id)})">Riprova</button><button type="button" class="btn secondary" onclick="$('#modal').close()">Annulla</button></div>`);
 const pending=draft?$('#assetForm'):$('#assetReplacementLoading');
 const isOpen=()=>pending?.isConnected&&pending.closest('dialog')?.open;
 let g,stocks;
 try{
  const data=await assetLoad();
  if(!isOpen())return;
  if(!data)throw Error(assetLoadError);
  const stockIds=data.assets.filter(a=>a.product_id!==id&&a.state==='stock').map(a=>a.product_id);
  const products=await productsLoadIds([id,...stockIds]);
  if(!isOpen())return;
  g=products.find(x=>x.id===id);
  if(!g)throw Error('Capo non disponibile. Riapri la scheda prodotto.');
  const inLot=new Set(db.lots.flatMap(l=>l.rows.filter(r=>!['Uscito','Dismesso'].includes(r.state)).map(r=>r.code)));
  stocks=products.filter(x=>x.id!==id&&!x.rentalContract&&rentalUsable(x)&&!inLot.has(x.id));
 }catch(error){
  if(!isOpen())return;
  if(draft)return notify(error.message);
  pending.textContent='Caricamento della sostituzione non riuscito. '+error.message;
  $('#assetReplacementRetry').hidden=false;
  return;
 }
 const a=assetRecord(id),tag=assetCurrentTag(id)||assetData.tags.find(t=>assetData.assignments.some(x=>x.product_id===id&&x.tag_code===t.code&&x.released_at)&&['check','free'].includes(t.state));
 if(a?.state==='bought_out'||a?.replaced_by)return assetHistory(id);
 assetForm('Sostituzione e rientro capo · '+esc(productBarcode(g)),`
 <p class="wide"><strong>Capo attuale</strong> · ${esc([g.client,g.type,g.size&&'taglia '+g.size,g.color,g.name].filter(Boolean).join(' · '))}</p>
 <input type="hidden" name="productId" value="${esc(id)}">
 <h3 class="wide">Motivo e operazione</h3>
 <label>${productAtWashLimit(g)?'Motivo già riconosciuto dal limite lavaggi':'Motivo obbligatorio'}<select name="reason" required><option value="">Scegli motivo</option>${Object.entries(assetReasons).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label>
 <label>Operazione<select name="action"><option value="replace">Sostituisci capo</option><option value="retire">Solo scarto e dismissione</option><option value="employee_return">Rientro per personale dimesso</option></select></label>
 <h3 class="wide" id="assetReplacementHeading">Scelta del sostituto</h3>
 <label>Nuova taglia<select name="newSize"><option value="">Scegli la nuova taglia</option>${(db.catalogs?.size||[]).filter(s=>s.active&&s.name!==g.size).map(s=>`<option value="${esc(s.name)}">${esc(s.name)}</option>`).join('')}</select></label>
 <label>Capo sostitutivo<select name="replacementId" aria-describedby="assetStockInfo"></select></label>
 <p class="wide notice" id="assetStockInfo" role="status"></p>
 ${assetField('Listino del capo sostitutivo € (facoltativo)','price','','text','inputmode="decimal"')}
 <label>Fasce del sostituto<select name="policyId">${assetPolicyOptions()}</select></label>
 <h3 class="wide" id="assetReplacementTagHeading">Tag da applicare al sostituto</h3>
 <label>Tag del sostituto<select name="tagMode"><option value="new">Leggi nuovo tag / barcode automatico se vuoto</option><option value="reuse" ${tag?'':'disabled'}>Riusa lo stesso tag ${esc(tag?.display_code||'')}</option><option value="free">Tag libero verificato</option></select></label>
 ${assetField('Codice tag · vuoto = barcode automatico (solo nuovo)','tag')}
 <label class="wide"><input name="checked" type="checkbox"> Confermo: il tag da riutilizzare è termosaldato e cucito, recuperato, controllato e idoneo.</label>
 <label class="wide"><input name="returned" type="checkbox"> Confermo che il capo è stato restituito e deve essere controllato e ricondizionato prima del rientro in scorta.</label>
 <p class="wide" id="assetOutcome"></p><div class="wide notice" id="assetQuote">Seleziona il motivo per vedere la proposta di addebito.</div>`,`assetReplaceSubmit(event)`);
 const form=$('#assetForm'),el=form.elements;let quoteRequest=0;el.tag.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();el.tag.blur()}});
 if(productAtWashLimit(g))el.reason.value='wash_limit';
 if(a?.state==='retired'){el.reason.value=a.reason;el.reason.disabled=true;el.action.value='replace';el.action.disabled=true;form.dataset.retiredReason=a.reason}
 let previousSize,previousNeedsSize;
 const stockInfo=$('#assetStockInfo');
 const updateStock=(size,needsSize)=>{
  if(previousSize===size&&previousNeedsSize===needsSize)return;
  previousSize=size;
  previousNeedsSize=needsSize;
  const previous=el.replacementId.value;
  const compatible=needsSize?[]:stocks.filter(x=>x.type===g.type&&x.color===g.color&&(x.size??null)===size);
  const placeholder=new Option('Scegli il sostituto','');
  placeholder.disabled=true;
  el.replacementId.replaceChildren(placeholder,new Option('Registra un capo nuovo',assetNewReplacement),...compatible.map(x=>new Option([productBarcode(x),x.type,x.size,x.color,x.wash+' lavaggi'].filter(Boolean).join(' · '),x.id)));
  el.replacementId.value=[...el.replacementId.options].some(option=>option.value===previous)?previous:'';
  if(needsSize)stockInfo.textContent='Scegli la nuova taglia per vedere i capi compatibili.';
  else if(compatible.length)stockInfo.textContent=compatible.length+' '+(compatible.length===1?'capo compatibile in scorta':'capi compatibili in scorta')+' per '+[g.type,size,g.color].filter(Boolean).join(' · ')+'. Se hai un esemplare nuovo da inserire, scegli “Registra un capo nuovo”.';
  else stockInfo.textContent='Nessun capo compatibile in scorta per '+[g.type,size,g.color].filter(Boolean).join(' · ')+'. Se hai un esemplare nuovo, scegli “Registra un capo nuovo”. Da Gestione ufficio → Prodotti, usa Stato scorta per un capo già censito oppure spunta “Metti in scorta” in Nuovo prodotto.';
 };
 const update=()=>{
  const left=el.reason.value==='employee_left',resize=el.reason.value==='size_change';
  if(left)el.action.value='employee_return';else if(resize||el.action.value==='employee_return')el.action.value='replace';
  el.action.disabled=left||resize||!!form.dataset.retiredReason;
  const replacing=!left&&el.action.value==='replace',reuse=replacing&&el.tagMode.value==='reuse';
  const size=resize?el.newSize.value:g.size??null;
  updateStock(size,resize&&!size);
  $('#assetReplacementHeading').hidden=!replacing;
  $('#assetReplacementTagHeading').hidden=!replacing;
  stockInfo.hidden=!replacing;
  for(const name of ['replacementId','price','policyId','tagMode','newSize','tag','checked','returned']){
   const visible=name==='newSize'?resize:name==='replacementId'?replacing&&(!resize||!!size):name==='tag'?replacing&&!reuse:name==='checked'?reuse:name==='returned'?left||resize:replacing;
   el[name].disabled=!visible;el[name].closest('label').style.display=visible?'':'none';
  }
  el.newSize.required=false;el.returned.required=left||resize;el.checked.required=reuse;el.tag.required=replacing&&el.tagMode.value==='free';
  $('#assetOutcome').textContent=left?'Il capo passa a Da ricondizionare, senza sostituto né addebito. L’assegnazione personale viene chiusa e il contratto del cliente rimane attivo.':resize?'Il sostituto mantiene utilizzatore, reparto e contratto con la nuova taglia. Il capo restituito passa a Da ricondizionare, senza addebito.':replacing?'Il sostituto prende cliente, utilizzatore, reparto e contratto del capo attuale. Il capo scartato resta nello storico.':'Il capo scartato viene dismesso e conservato nello storico.';
  if(replacing&&el.tagMode.value==='reuse'&&db.lots.some(l=>!l.archived&&l.rows.some(r=>r.code===id&&!['Uscito','Dismesso'].includes(r.state))))$('#assetOutcome').textContent+=' Il nuovo capo entrerà nello stesso lotto da piegare. Scansiona poi il tag in Uscita e registra la consegna al cliente.';
  form.querySelector('button[type=submit]').disabled=(replacing&&!el.replacementId.value)||(resize&&!el.newSize.value)||!!form.dataset.submitting||!!form.dataset.refreshRequired;
 };
 el.reason.onchange=async()=>{update();const request=++quoteRequest;if(!el.reason.value)return;try{const q=await assetRpc('quote',{productId:id,reason:el.reason.value});if(request!==quoteRequest||!form.isConnected)return;$('#assetQuote').textContent=q.state==='not_chargeable'?'Nessun addebito previsto per questo motivo.':q.state!=='pending'?'Addebito da completare: mancano prezzo, data o fasce del capo vecchio.':'Proposta da approvare: '+assetMoney(q.amountCents)+' · '+q.percent+'%'}catch(err){if(request===quoteRequest&&form.isConnected&&!form.dataset.refreshRequired)$('#assetFormError').textContent=err.message}};
 el.action.onchange=()=>{if(el.action.value==='employee_return'){el.reason.value='employee_left';el.reason.dispatchEvent(new Event('change',{bubbles:true}))}update()};
 for(const name of ['newSize','replacementId','tagMode'])el[name].addEventListener('change',update);
 if(draft){
  for(const name of ['reason','action','newSize','policyId','tagMode']){
   const field=el[name],value=draft.get(name);
   if(!field.disabled&&[...field.options].some(option=>option.value===value&&!option.disabled))field.value=value;
  }
  el.price.value=draft.get('price')||'';
  el.tag.value=draft.get('tag')||'';
  update();
  const replacement=draft.get('replacementId');
  if([...el.replacementId.options].some(option=>!option.disabled&&option.value===replacement))el.replacementId.value=replacement;
  void el.reason.onchange();
  $('#assetFormError').textContent='Scheda aggiornata. Controlla le scelte e ripeti le conferme richieste.';
 }
 update();
 if(!draft&&el.reason.value)void el.reason.onchange();
}
function assetReplaceSubmit(e){e.preventDefault();try{const f=new FormData(e.target),reason=e.target.dataset.retiredReason||f.get('reason'),action=reason==='employee_left'?'employee_return':reason==='size_change'||e.target.dataset.retiredReason?'replace':f.get('action'),replacement=f.get('replacementId');if(action==='replace'&&!replacement)throw Error('Scegli il capo sostitutivo.');return assetSubmit(e,action,{productId:f.get('productId'),reason,newSize:f.get('newSize')||null,replacementId:replacement===assetNewReplacement?null:replacement,priceCents:assetCents(f.get('price')||''),policyId:f.get('policyId')||null,tagMode:f.get('tagMode'),tag:String(f.get('tag')||'').trim(),checked:action==='employee_return'?f.has('returned'):f.has('checked'),returned:f.has('returned'),attachment:f.has('checked')?'heatsealed_sewn':null})}catch(err){$('#assetFormError').textContent=err.message}}
function assetPolicyDialog(id){let p=assetData.policies.find(p=>p.id===id);assetForm(p?'Nuova versione delle fasce':'Nuova tabella di ammortamento',`${assetField('Nome tabella / versione','name',p?.name||'','text','required')}<label>Base<select name="base"><option value="months" ${p?.base!=='washes'?'selected':''}>Mesi interi in servizio</option><option value="washes" ${p?.base==='washes'?'selected':''}>Numero lavaggi dalla messa in servizio</option></select></label><p class="wide">Compila da zero tutte le fasce e le percentuali. Nessun valore di ammortamento è preimpostato.</p><div class="wide" id="assetBands"></div><button type="button" class="btn secondary" onclick="assetAddBand()">Aggiungi fascia</button>`,`assetPolicySubmit(event)`);for(const b of p?.bands||[{}])assetAddBand(b)}
function assetAddBand(b={}){let row=document.createElement('div');row.className='asset-band tools';row.innerHTML=assetField('Da incluso','from',b.from??'','number','min="0" step="1" required')+assetField('A escluso (vuoto = infinito)','to',b.to??'','number','min="1" step="1"')+assetField('Percentuale %','percent',b.percent??'','number','min="0" max="100" step="0.01" required')+'<button type="button" class="link" onclick="this.parentNode.remove()">Rimuovi fascia</button>';$('#assetBands').append(row)}
function assetPolicySubmit(e){e.preventDefault();const f=new FormData(e.target),bands=[...e.target.querySelectorAll('.asset-band')].map(r=>({from:Number(r.querySelector('[name=from]').value),to:r.querySelector('[name=to]').value===''?null:Number(r.querySelector('[name=to]').value),percent:Number(r.querySelector('[name=percent]').value)}));return assetSubmit(e,'policy',{name:f.get('name'),base:f.get('base'),bands})}
function assetVerify(code){assetForm('Verifica tag · '+esc(code),`<label>Esito<select name="outcome"><option value="free">Idoneo: rendi libero</option><option value="destroyed">Non idoneo: distrutto</option></select></label><label class="wide"><input type="checkbox" name="checked"> Tag termosaldato e cucito, recuperato, controllato e idoneo al riuso.</label>`,`assetSubmit(event,'verify_tag',{tag:${assetArg(code)},outcome:new FormData(event.target).get('outcome'),checked:new FormData(event.target).has('checked'),attachment:'heatsealed_sewn'})`)}
async function assetTagDialog(id){await assetLoad();let t=assetCurrentTag(id);assetForm('Gestione tag',t?`<p class="wide">Tag attuale: <b>${esc(t.display_code)}</b>. Recuperalo fisicamente prima di confermare. Passerà a “Da verificare”.</p><label class="wide"><input type="checkbox" required> Confermo il recupero fisico del tag.</label>`:`<label>Provenienza<select name="newTag"><option value="true">Tag nuovo</option><option value="false">Tag libero già verificato</option></select></label>${assetField('Codice tag · vuoto = barcode automatico (solo nuovo)','tag')}<p class="wide">Liberi: ${assetData.tags.filter(t=>t.state==='free').map(t=>esc(t.display_code)).join(', ')||'nessuno'}</p>`,t?`assetSubmit(event,'release_tag',{productId:${assetArg(id)}})`:`assetSubmit(event,'assign_tag',{productId:${assetArg(id)},tag:new FormData(event.target).get('tag'),newTag:new FormData(event.target).get('newTag')==='true'})`)}
function assetEndDialog(id,action){const text={return:'Registra il reso dopo la chiusura del contratto. Il capo passa a Da ricondizionare e il tag a Da verificare.',buyout:'Registra il riscatto concordato dopo la chiusura del contratto. Il valore residuo genera una proposta da approvare, mai una fattura. Il tag rimane associato al capo riscattato ed è escluso dal riuso.',recondition:'Conferma di avere completato controllo e ricondizionamento. Il capo torna in scorta come usato, conserva lavaggi e storico e perde l’assegnazione personale.'};assetForm({return:'Reso a fine contratto',buyout:'Riscatto capo',recondition:'Rientro in scorta usato'}[action],`<p class="wide">${text[action]}</p><label class="wide"><input name="checked" type="checkbox" required> Confermo l’operazione e i controlli.</label>`,`assetSubmit(event,'${action}',{productId:${assetArg(id)},checked:true})`)}
function assetDecide(id,decision){assetForm(decision==='approved'?'Approva proposta':'Respingi proposta',`<p class="wide">La decisione sarà registrata con data e operatore. Non viene generata una fattura.</p>${assetField('Nota di approvazione / rifiuto','note','','text','minlength="3" required')}`,`assetSubmit(event,'charge_decide',{chargeId:${assetArg(id)},decision:'${decision}',note:new FormData(event.target).get('note')})`)}
function assetCompleteCharge(id){let c=assetData.charges.find(c=>c.id===id);assetForm('Completa proposta di addebito',`<p class="wide">Inserisci solo dati documentati. Completi la proposta senza riscrivere i dati già congelati sul capo.</p>${assetField('Listino alla consegna €','price',c.calculation.priceCents==null?'':(c.calculation.priceCents/100).toFixed(2),'text','inputmode="decimal"')}${assetField('Data effettiva messa in servizio','serviceDate',c.calculation.serviceDate||'','date')}<label>Fasce applicabili<select name="policyId">${assetPolicyOptions(c.calculation.policy?.id)}</select></label>`,`assetCompleteSubmit(event,${assetArg(id)})`)}
function assetCompleteSubmit(e,id){e.preventDefault();try{let f=new FormData(e.target);return assetSubmit(e,'charge_complete',{chargeId:id,priceCents:assetCents(f.get('price')),serviceDate:f.get('serviceDate')||null,policyId:f.get('policyId')||null})}catch(err){$('#assetFormError').textContent=err.message}}
async function assetHistory(id){if(!assetData)await assetLoad();let g=db.garments.find(g=>g.id===id),a=assetRecord(id);show(`<h2>Storico capo · ${esc(productBarcode(g))}</h2><p>ID interno: ${esc(id)}</p><p>${assetStates[a?.state]||'Preesistente'} · Listino ${assetMoney(a?.price_cents)} · In servizio dal ${assetDate(a?.service_date)} · ${g?.wash||0} lavaggi</p>${a?.replaces?`<p>Sostituisce: <button class="link" onclick="assetHistory(${assetArg(a.replaces)})">${esc(a.replaces)}</button></p>`:''}${a?.state==='retired'&&!a?.replaced_by&&userCan('products_manage')?`<button class="btn" onclick="assetReplace(${assetArg(id)})">Sostituisci capo dismesso</button>`:''}${a?.replaced_by?`<p>Sostituito da: <button class="link" onclick="assetHistory(${assetArg(a.replaced_by)})">${esc(a.replaced_by)}</button></p>`:''}<h3>Tag associati nel tempo</h3>${assetData.assignments.filter(x=>x.product_id===id).map(x=>`<p><button class="link" onclick="assetTagHistory(${assetArg(x.tag_code)})">${esc(x.tag_code)}</button> · dal ${assetDate(x.assigned_at)} · ${x.released_at?(x.source==='legacy_release_date_unknown'?'fine associazione non documentata':'al '+assetDate(x.released_at)):'attuale'}</p>`).join('')}<h3>Eventi</h3>${(a?.events||[]).map(x=>`<p>${assetDate(x.at)} · ${esc(x.action)} · ${assetReasons[x.reason]||''} · ${esc(x.actor)}</p>`).join('')||'<p>Nessun evento di ciclo vita.</p>'}<button class="btn secondary" onclick="$('#modal').close()">Chiudi</button>`)}
function assetTagHistory(code){show(`<h2>Storico tag · ${esc(code)}</h2>${assetData.assignments.filter(a=>a.tag_code===code).map(a=>`<p><button class="link" onclick="assetHistory(${assetArg(a.product_id)})">Capo ${esc(a.product_id)}</button> · dal ${assetDate(a.assigned_at)} · ${a.released_at?(a.source==='legacy_release_date_unknown'?'fine associazione non documentata':'al '+assetDate(a.released_at)):'attuale'} · ${esc(a.actor)}</p>`).join('')}<button class="btn secondary" onclick="$('#modal').close()">Chiudi</button>`)}
function assetExportCharges(){rentalCsv([['Proposta','Capo ID','Cliente','Utilizzatore','Motivo','Listino EUR','Base','Età','Percentuale','Addebito EUR','Approvato da','Data approvazione'],...assetData.charges.filter(c=>c.state==='approved').map(c=>{let g=db.garments.find(g=>g.id===c.product_id)||{};return[c.id,c.product_id,g.client,g.name,assetReasons[c.reason]||(c.reason==='buyout'?'Riscatto concordato':c.reason),c.calculation.priceCents/100,c.calculation.policy?.base,c.calculation.age,c.calculation.percent,c.amount_cents/100,c.decided_by,c.decided_at]})],'addebiti-approvati.csv')}
// Integrate the existing product, rental and lot screens without changing historical IDs.
const productBarcodeBeforeAssets=productBarcode;productBarcode=function(g){let b=productBarcodeBeforeAssets(g);return /^__(untagged|retired)__:/.test(b)?'Senza tag · '+g.id:b};
const resolveBarcodeBeforeAssets=resolveBarcode;resolveBarcode=function(value){let s=String(value).trim().toLowerCase(),active=db.garments.find(g=>!['retired','bought_out'].includes(g.lifecycleState)&&String(g.barcode||g.id).toLowerCase()===s);return active?.id||resolveBarcodeBeforeAssets(value)};
const rentalUsableBeforeAssets=rentalUsable;rentalUsable=function(g){return !['retired','reconditioning','bought_out'].includes(g?.lifecycleState)&&rentalUsableBeforeAssets(g)};
const lotReadyBeforeAssets=lotReady;lotReady=function(r){return r.state!=='Dismesso'&&lotReadyBeforeAssets(r)};
const lotRowStatusBeforeAssets=lotRowStatus;lotRowStatus=function(r){
 if(r.state==='Dismesso'&&r.replacedBy)return 'Dismesso · Sostituito';
 if(r.substituteFor)return 'Sostitutivo · '+ReplacementDispatch.status(r);
 if(r.discard===true&&['Uscito','Dismesso'].includes(r.state))return 'Uscito · Scarto'+(assetReasons[r.discardReason]?' · '+assetReasons[r.discardReason]:'');return r.state==='Dismesso'?'Dismesso · '+(assetReasons[r.discardReason]||'Fine contratto'):lotRowStatusBeforeAssets(r)};
const summaryBeforeAssets=summary;summary=function(l){let closed=l.rows.filter(r=>['Uscito','Dismesso'].includes(r.state)).length;return l.rows.length&&closed===l.rows.length?'Chiuso':closed?'Uscita / dismissione parziale':summaryBeforeAssets(l)};
const flagsBeforeAssets=setRegisteredFlag;setRegisteredFlag=function(code,kind,value){let r=current?.rows.find(r=>r.code===code);if(r?.state==='Dismesso')return notify('Capo dismesso: consulta lo storico.');if(kind==='discard'&&value){if(!userCan('products_manage')){notify('Scarto e sostituzione richiedono il permesso Gestione prodotti.');renderLotRows();return}return assetReplace(code)}return flagsBeforeAssets(code,kind,value)};
const rowsBeforeAssets=renderLotRows;renderLotRows=function(){rowsBeforeAssets();document.querySelectorAll('#lotRows tbody tr').forEach(tr=>{let pick=tr.querySelector('input.pick'),r=current?.rows.find(r=>r.code===pick?.value);if(!r)return;if(r.state==='Dismesso'){tr.querySelectorAll('input,button').forEach(el=>el.disabled=true);let b=document.createElement('button');b.className='link';b.textContent='Storico dismissione';b.onclick=()=>assetHistory(r.code);tr.lastElementChild.append(b)}else if(r.state!=='Uscito'&&userCan('products_manage')){let b=document.createElement('button');b.type='button';b.className='btn secondary';b.textContent='Valuta scarto / sostituzione';b.onclick=()=>assetReplace(r.code);const signals=tr.querySelector('input[aria-label^="Scarto da verificare"]')?.closest('td');(signals||tr.lastElementChild).append(b)}})};
const productCardBeforeAssets=productCard;productCard=async function(id){await productCardBeforeAssets(id);let form=$('#productForm');if(!form)return;
 if(!id){
  if(page==='Prodotti'&&!form.productEntryContext&&userCan('products_manage'))assetAddNewProductStock(form);
  return;
 }
 let g=db.garments.find(g=>g.id===id);if(g?.lifecycleState){form.querySelectorAll('[name=id]').forEach(x=>{x.readOnly=true;x.value=g.barcode||g.id});form.querySelectorAll('[name=barcodeMode]').forEach(x=>{x.value='manual';x.disabled=true});if(['retired','bought_out'].includes(g.lifecycleState))form.querySelectorAll('input,select,textarea,button[type=submit]').forEach(x=>x.disabled=true)}let box=document.createElement('div');box.className='wide tools';let b=document.createElement('button');b.type='button';b.className='btn secondary';b.textContent='Ciclo vita e storico tag';b.onclick=()=>assetHistory(id);box.append(b);if(userCan('products_manage')&&!['retired','bought_out'].includes(g?.lifecycleState)){
 const stockPanel=document.createElement('section');
 stockPanel.className='wide notice product-stock-control';
 stockPanel.setAttribute('aria-label','Scorta per sostituzioni');
 const stockTitle=document.createElement('strong');
 stockTitle.textContent=g?.lifecycleState==='stock'?'In scorta per sostituzioni':'Scorta per sostituzioni';
 const stock=document.createElement('button');
 const stockLabel=g?.lifecycleState==='stock'?'Gestisci scorta':'Metti in scorta';
 stock.type='button';stock.className='btn secondary';stock.textContent=stockLabel;
 stock.onclick=async()=>{
  stock.disabled=true;
  stock.textContent='Caricamento…';
  try{await assetConfigure(id,true);}
  finally{if(stock.isConnected){stock.disabled=false;stock.textContent=stockLabel;}}
 };
 stockPanel.append(stockTitle,stock);
 form.prepend(stockPanel);
 let replace=document.createElement('button');replace.type='button';replace.className='btn';replace.textContent=productAtWashLimit(g)?'Sostituisci capo / ciclo vita':'Scarta / Sostituisci capo';replace.onclick=()=>assetReplace(id);box.append(replace)}form.append(box)};
const renderBeforeAssets=render;render=function(){renderBeforeAssets();if(!cloudUser)return;let nav=$('#nav');if(nav&&!$('#assetsNav')){let b=document.createElement('button');b.id='assetsNav';b.textContent='Capi e tag';b.className=page===assetPage?'active':'';b.onclick=assetOpen;let products=[...nav.children].find(x=>x.textContent.replace(/^[^A-Za-zÀ-ÿ]+/,'').trim()==='Prodotti');if(products)products.after(b);else nav.append(b)}if(page===assetPage&&!current)assetDraw()};

const assetStyle=document.createElement('style');assetStyle.textContent='.asset-content>p,.asset-content>label{display:block;margin:16px 20px}.asset-content>.btn{margin:16px 20px}.asset-content>.panel{margin:16px 20px}.product-stock-control{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px}#assetForm label:has(input[type=checkbox]){display:flex;flex-direction:row;align-items:flex-start;gap:10px;line-height:1.5}#assetForm input[type=checkbox]{width:18px;min-width:18px;height:18px;margin:2px 0;flex:none}#assetForm .notice{line-height:1.6}.asset-band{border-bottom:1px solid #e2e8f0;padding:12px 0}.asset-band label{flex:1;min-width:120px}@media(max-width:620px){#assetForm{grid-template-columns:1fr}#assetForm .wide{grid-column:1}.asset-content .scroll{max-width:100%}}';document.head.appendChild(assetStyle);

