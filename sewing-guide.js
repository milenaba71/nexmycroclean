/* Contextual, optional sewing guide. Actions open the existing checked forms only. */
(function(){
 const allowed=()=>!!cloudUser;
 const conversations=new Map();let generation=0,controller=null,context=null,lastOwner='';
 const dialog=document.createElement('dialog');dialog.id='sewingGuideDialog';dialog.setAttribute('aria-label','La tua guida IA');document.body.append(dialog);
 const key=()=> 'mycroclean-guide-hidden:'+cloudUser?.email;
 const isHidden=()=>{try{return sessionStorage.getItem(key())==='true'}catch{return false}};
 const hide=value=>{try{sessionStorage.setItem(key(),String(value))}catch{};document.getElementById('sewingGuidePanel')?.remove();refresh()};
 const currentContext=()=>{
  if(!allowed()||!window.floor?.active||floor.screen==='home'||(floor.screen==='lots'&&floor.phase==='entry'))return null;
  const screen=floor.screen,phase=floor.phase;
  const department=screen==='repair'||screen==='repairs'?'Reparto cucito':screen==='lot'||screen==='lots'?({entry:'Controllo entrata',fold:'Piegatura · '+({clean:'Clean room',water:'Acqua',site:'Cantieri'}[floor.foldDepartment]||'Indumenti'),out:'Uscita',wash:'Lavaggio'}[phase]||'Produzione'):({water:'Reparto acqua',machines:'Lavaggio e asciugatura',maintenance:'Manutenzione',mask:'Mascherine',labels:'Etichette',ddt:'DDT fornitori',work:'Il mio lavoro',products:'Consulta prodotti',home:'Produzione',chat:'Chat aziendale',instructions:'Istruzioni'}[screen]||'Produzione');
  const lotId=screen==='repair'?Number(repairLotId):screen==='lot'?Number(current?.id):null;
  return {lotId:Number.isSafeInteger(lotId)&&lotId>0?lotId:null,code:screen==='repair'?repairProductCode||'':'',department,screen,phase};
 };
 const contextKey=c=>c?String(c.lotId)+'|'+c.department+'|'+c.screen:'';
 const valid=()=>dialog.open&&allowed()&&context?.email===cloudUser?.email&&contextKey(currentContext())===contextKey(context);
 const button=(label,action)=>`<button type="button" class="btn secondary" data-guide-action="${action}">${label}</button>`;
 dialog.addEventListener('close',()=>{generation++;controller=null;dialog.replaceChildren()});
 async function open(){
  const selected=currentContext();if(!selected)return;
  if(lotBusy()||washBusy||dryBusy||cloudBusy)return notify('Attendi la registrazione in corso.');
  const id=++generation;context={...selected,email:cloudUser.email};controller=null;
  const lot=selected.lotId?db.lots.find(l=>l.id===selected.lotId):null;if(selected.lotId&&!lot)return;
  dialog.innerHTML=`<div class="sewing-guide-heading"><div><h2>NEX Assist · Ti aiuto io</h2><p>${esc(selected.department)}${lot?' · '+esc(lotno(lot)+' · '+lot.client):''}</p></div>${button('Chiudi guida','close')}</div>
   <p class="support-intro">Un passo alla volta: ti aiuto nel reparto in cui stai lavorando.</p>
   <div class="sewing-guide-prompts">${button('Da dove inizio?','priority')}${button('Cosa manca?','remaining')}${button('Ho un problema','problem')}</div>
   <section data-maintenance-due aria-live="polite"></section>
   <details class="sewing-guide-actions"><summary>Azioni sul capo</summary>
    <label>Codice / tag del capo<input data-guide-code type="text" autocomplete="off" placeholder="Scansiona o scrivi il codice"></label>
    <div>${button('Apri capo','product')}${userCan('lots_work')?button('Registra etichettatura','label')+button('Registra riparazione','repair')+button('Segnala intervento da fare','request'):''}${button('Apri elenco del lotto','list')}</div>
    <p>Questi pulsanti aprono le schermate di lavoro. Controlla il capo e conferma lì la registrazione.</p><p data-guide-error role="alert"></p>
   </details><div data-guide-chat>Caricamento guida…</div><small data-guide-quota></small>`;
  dialog.querySelector('[data-guide-code]').value=selected.code;if(!lot)dialog.querySelector('.sewing-guide-actions').remove();
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const due=String(lot?.due||'').slice(0,10);
  if(lot&&!lot.archived&&/^\d{4}-\d{2}-\d{2}$/.test(due)&&due<today&&lot.rows.some(r=>!['Uscito','Dismesso'].includes(r.state)&&!r.lifecycleClosed&&!r.replacedBy)){const warning=document.createElement('p');warning.className='support-overdue';warning.textContent='Consegna scaduta il '+due.split('-').reverse().join('/')+': il lotto è in ritardo e ha priorità.';dialog.querySelector('.support-intro').after(warning)}
  dialog.showModal();
  void window.OrdinaryMaintenance?.showUpcoming(dialog.querySelector('[data-maintenance-due]'),()=>valid()&&id===generation);
  void window.PickDeliveries?.showPopup(()=>valid()&&id===generation);
  try{
   await import('./assistant-memory.js?v=20261216-proprieta-lotto');
   if(!valid()||id!==generation)return;
   const historyKey=context.email+'|'+contextKey(selected);
   if(!conversations.has(historyKey))conversations.set(historyKey,[]);
   controller=await window.openCompanyAssistant(dialog.querySelector('[data-guide-chat]'),{
    active:()=>valid()&&id===generation,support:true,...(lot?{guide:{lotId:selected.lotId,department:selected.department,...(selected.code?{code:selected.code}:{})}}:{}),conversation:conversations.get(historyKey),
    showQuota:n=>{if(valid())dialog.querySelector('[data-guide-quota]').textContent='Domande senza limite giornaliero.'}
   });
   if(valid()&&id===generation&&conversations.get(historyKey).length===0)controller.ask('Sono in '+selected.department+(lot?', lotto '+selected.lotId:'')+'. Guidami: verifica lavoro assegnato e priorità, poi dimmi il primo passo concreto per questo reparto.');
  }catch{if(valid()&&id===generation)dialog.querySelector('[data-guide-chat]').textContent='Guida non disponibile. Chiudi e riprova.'}
 }
 let actionBusy=false;
 dialog.addEventListener('click',async event=>{
  const action=event.target.closest('[data-guide-action]')?.dataset.guideAction;if(!action)return;
  if(action==='close'){dialog.close();hide(true);return}
  if(!valid()||actionBusy)return;
  const prompts={priority:'Quale lavoro dovrei fare prima? Verifica consegne, priorità e assegnazioni prima di propormi di cambiare lotto.',remaining:'Cosa manca per completare il lavoro in '+context.department+'? Rileggi i dati aggiornati.',problem:'Ho un problema su questo lotto. Aiutami a capire cosa verificare: chiedimi che cosa mi impedisce di procedere.'};
  if(prompts[action]){controller?.ask(prompts[action]);return}
  if(lotBusy()||washBusy||dryBusy||cloudBusy)return notify('Attendi la registrazione in corso.');
  if(action==='list'){const lotId=context.lotId;dialog.close();if(context.screen==='repair')floor.repairLot(lotId);else floor.openLot(lotId,context.phase);return}
  const error=dialog.querySelector('[data-guide-error]'),code=dialog.querySelector('[data-guide-code]').value.trim(),saved={...context},token=generation;
  if(!code){error.textContent='Scansiona o scrivi il codice del capo.';return}
  if(['label','repair','request'].includes(action)&&!userCan('lots_work')){error.textContent='Non sei abilitato alla registrazione degli interventi.';return}
  actionBusy=true;error.textContent='Verifica del capo nel lotto…';
  try{
   await cloudFlush();const snapshot=await cloudRequest();
   if(!valid()||token!==generation)return;
   cloudAccept(snapshot,false);
   const found=await productsRead({mode:'lookup',code});
   if(!valid()||token!==generation)return;
   const lot=db.lots.find(l=>l.id===saved.lotId),product=found.rows?.[0],row=lot?.rows.find(r=>r.code===product?.id);
   if(!row)throw Error('Questo capo non risulta nel lotto '+saved.lotId+'. Controlla il codice.');
   if(action!=='product'&&(lot.archived||['Uscito','Dismesso'].includes(row.state)||row.lifecycleClosed||row.replacedBy))throw Error('Il capo o il lotto è chiuso. Chiedi al responsabile.');
   productsHydrate(found.rows);dialog.close();
   if(action==='product')repairProductDetail(lot.id,row.code);
   else if(action==='request')requestRepairWork(lot.id,row.code);
   else registerRepairWork(lot.id,row.code,action==='label'?'relabel':'repair');
  }catch(e){if(valid()&&token===generation)error.textContent=e.message||'Verifica non riuscita. Riprova.'}
  finally{actionBusy=false}
 });
 function refresh(){
  if(lastOwner!==cloudUser?.email){conversations.clear();lastOwner=cloudUser?.email||'';if(dialog.open)dialog.close()}
  const selected=currentContext(),existing=document.getElementById('sewingGuidePanel');
  if(!selected){existing?.remove();if(dialog.open)dialog.close();return}
  if(dialog.open&&contextKey(context)!==contextKey(selected))dialog.close();
  if(existing&&existing.dataset.context===contextKey(selected))return;
  existing?.remove();const host=document.createElement('section');host.id='sewingGuidePanel';host.dataset.lot=selected.lotId;host.dataset.context=contextKey(selected);host.className='sewing-guide-panel';
  host.innerHTML=isHidden()?button('Riapri guida IA','open'):`<div><strong>NEX Assist · ${esc(selected.department)}</strong><p>Hai bisogno di una mano? Chiedimi da dove iniziare.</p></div>${button('Ti aiuto io','open')}${button('Chiudi guida','hide')}`;
  host.addEventListener('click',event=>{const action=event.target.closest('[data-guide-action]')?.dataset.guideAction;if(action==='open')void open();if(action==='hide')hide(true)});
  const title=document.querySelector('#app .floor-title');if(title)title.after(host);else document.getElementById('app').prepend(host);
 }
 const decorate=cloudDecorate;cloudDecorate=function(...args){try{return decorate.apply(this,args)}finally{refresh()}};
 new MutationObserver(refresh).observe(document.getElementById('app'),{childList:true,subtree:true});
 refresh();
})();
