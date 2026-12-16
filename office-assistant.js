/* Unified conversation with fresh, permission-checked server sources. */
(function () {
  const allowed=()=>!!cloudUser;
  let generation=0,lastOwner='',autoTimer=null,lotReturn=null,navigationClosePending=false;
 const seenKey=email=>'mycroclean-briefing-seen:'+email;
  const editLabels={name:'Nome utilizzatore',size:'Taglia',color:'Colore',notes:'Note',colli:'Colli',date:'Data ingresso',due:'Data consegna',ownership:'Proprietà dei capi'};
  function editError(error){
    const message=String(error?.message||error||'');
    if(/PERMISSION_DENIED|FORBIDDEN/.test(message))return 'Non hai l’abilitazione Assistente IA e/o il permesso necessario su prodotti o lotti.';
    if(/ASSISTANT_EDIT_CONFLICT/.test(message))return 'Il record è cambiato. Nessuna modifica salvata: ripeti la richiesta per verificare i valori aggiornati.';
    if(/TARGET_NOT_UNIQUE|INVALID_LOT_ID/.test(message))return 'Prodotto o lotto non individuato in modo univoco. Indica il codice o numero esatto.';
    if(/AIRTABLE_DELIVERY_MANAGED/.test(message))return 'La consegna di questo lotto viene da Airtable: correggila nell’ordine collegato.';
    if(/CALENDAR_DATE_MANAGED/.test(message))return 'Correggi la data nell’appuntamento collegato al lotto.';
    if(/LOT_ARCHIVED/.test(message))return 'Il lotto è archiviato e non è modificabile dall’assistente.';
    if(/LOT_HAS_NO_PRODUCTS/.test(message))return 'Il lotto è vuoto.';
    if(/LOT_OWNERSHIP_PRODUCT_MISMATCH/.test(message))return 'Nel lotto ci sono schede mancanti o non coerenti con il cliente. Verifica i capi prima di ripetere la richiesta.';
    if(/LOT_OWNERSHIP_RENTAL_CONTRACT/.test(message))return 'Alcuni capi sono assegnati a un contratto di noleggio. Verifica le assegnazioni prima di modificare la proprietà del lotto.';
    if(/INVALID_|UNSUPPORTED_FIELD/.test(message))return 'Modifica non supportata o valore non valido. Usa la scheda del prodotto o del lotto.';
    return 'Operazione non completata. '+message;
  }
  async function previewEdit(plan,target){
    const id=generation,owner=cloudUser?.email,bulk=plan.entity==='lot'&&plan.field==='ownership';
    const active=()=>(dialog.open||lotReturn)&&id===generation&&allowed()&&cloudUser?.email===owner;
    if(!userCan('assistant_edit')){target.textContent='Il tuo utente non è abilitato alle modifiche tramite assistente.';return}
    target.textContent=bulk?'Verifica dei capi del lotto e dei permessi…':'Verifica del record e dei permessi…';
    try{
      if(bulk)await cloudFlush();
      if(!active())return;
      const {data,error}=await appSupabase.rpc('laundry_assistant_edit',{p_action:'preview',p:plan});
      if(!active())return;
      if(error)throw error;
      target.replaceChildren();
      const heading=document.createElement('h3');heading.textContent=data.label;
      const field=document.createElement('p');field.textContent=editLabels[data.field]||data.field;
      const before=document.createElement('p'),after=document.createElement('p');
      if(bulk){
        const {counts}=data;
        before.textContent=counts.total+' capi nel lotto · '+counts.owned+' di proprietà cliente · '+counts.rented+' a noleggio · '+counts.unclassified+' da definire';
        after.textContent=counts.toUpdate+' schede da aggiornare a Proprietà cliente';
      }else{
        before.textContent='Valore attuale: '+(data.before??'Non indicato');
        after.textContent='Nuovo valore: '+data.value;
      }
      const status=document.createElement('p');status.setAttribute('role','status');
      target.append(heading,field,before,after,status);
      if(bulk&&data.counts.withContracts){
        status.textContent=data.counts.withContracts+' capi assegnati a un contratto di noleggio. Verifica le assegnazioni prima di modificare la proprietà del lotto.';
        return;
      }
      if(data.unchanged){status.textContent=bulk?'Tutti i capi del lotto sono già di proprietà del cliente.':'Il valore è già quello richiesto. Nessuna modifica necessaria.';return}
      status.textContent=bulk?'Controlla il lotto e il numero di schede prima di confermare.':'Controlla il valore: il salvataggio avviene soltanto dopo la tua conferma.';
      const confirm=document.createElement('button'),cancel=document.createElement('button');
      confirm.type=cancel.type='button';confirm.className='btn';cancel.className='btn secondary';
      confirm.textContent=bulk?'Conferma proprietà cliente':'Conferma modifica';cancel.textContent='Annulla';
      target.append(confirm,cancel);
      cancel.onclick=()=>{target.textContent='Modifica annullata. Nessun dato salvato.'};
      let saving=false;
      confirm.onclick=async()=>{
        if(saving||!active())return;
        saving=true;confirm.disabled=true;cancel.disabled=true;
        status.textContent='Salvataggio…';
        try{
          if(bulk)await cloudFlush();
          if(!active())return;
          const result=await appSupabase.rpc('laundry_assistant_edit',{p_action:'commit',p:{entity:data.entity,target:data.target,field:data.field,value:data.value,version:data.version,confirmed:true}});
          if(result.error)throw result.error;
          if(active()){
            confirm.remove();cancel.remove();
            status.textContent=bulk&&result.data.saved
              ?result.data.updated+' schede aggiornate. Tutti i '+result.data.total+' capi del lotto sono ora di proprietà del cliente.'
              :result.data.saved?'Modifica salvata.':'Il valore era già aggiornato.';
            if(bulk&&result.data.saved&&typeof cloudCheckView==='function')void cloudCheckView();
          }
        }catch(e){if(active()){status.textContent=editError(e);confirm.remove();cancel.remove()}}
        finally{saving=false;}
      };
    }catch(e){if(active())target.textContent=editError(e)}
  }
  const button=document.createElement('button');button.id='mycrocleanAssistantButton';button.type='button';button.innerHTML='<span aria-hidden="true" style="display:inline-block;vertical-align:middle;margin-right:8px">🤖</span><span style="display:inline-block;vertical-align:middle"><strong style="display:block;font-size:17px">Ti aiuto io</strong><small style="display:block;font-size:11px">Responsabile IA</small></span>';button.setAttribute('aria-label','Ti aiuto io · Apri Responsabile IA');button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','mycrocleanAssistantDialog');button.title='Ti aiuto io · Responsabile IA';button.hidden=true;
  button.style.cssText='position:fixed;right:max(12px,env(safe-area-inset-right));bottom:calc(56px + env(safe-area-inset-bottom));z-index:20;border:1px solid #ccd7e4;border-radius:28px;background:white;height:48px;width:auto;min-height:48px;padding:0 16px;font-size:16px;font-weight:800;color:#172b4d;cursor:pointer;box-shadow:0 2px 8px #203b7826';
  const dialog=document.createElement('dialog');dialog.id='mycrocleanAssistantDialog';dialog.setAttribute('aria-label','Assistente IA Mycroclean');dialog.style.cssText='width:min(94vw,760px);max-height:88dvh;overflow:auto;padding:18px;border:1px solid #ccd7e4;border-radius:12px';

  dialog.innerHTML='<div style="display:flex;justify-content:space-between;align-items:center;gap:12px"><h2>🤖 Consegne e priorità</h2><button class="btn secondary" type="button" data-close>Chiudi</button></div><section data-maintenance-due aria-live="polite"></section><div data-briefing></div><div data-conversation></div><small data-quota aria-live="polite"></small>';
  const target=dialog.querySelector('[data-conversation]'),quotaLabel=dialog.querySelector('[data-quota]');
  function showQuota(){quotaLabel.textContent='Domande senza limite giornaliero.';}
  dialog.querySelector('[data-close]').onclick=()=>dialog.close();
  dialog.onclose=()=>{if(navigationClosePending){navigationClosePending=false;return}lotReturn=null;generation++;target.replaceChildren();updateLotBack()};
  function updateLotBack(){
    const app=document.querySelector('#app');if(!app)return;
    const visible=lotReturn&&lotReturn.owner===cloudUser?.email&&current?.id===lotReturn.lotId&&
      (window.floor?.active?floor.screen==='lot':['Lotti','Storico'].includes(page));
    let bar=document.getElementById('assistantLotReturn');
    if(!visible){bar?.remove();return}
    if(!bar){bar=document.createElement('div');bar.id='assistantLotReturn';bar.style.cssText='margin:0 0 12px';
      const back=document.createElement('button');back.type='button';back.className='btn secondary';back.textContent='← Torna indietro';back.setAttribute('aria-label','Torna indietro all’assistente virtuale');back.onclick=resumeAssistant;bar.append(back);app.prepend(bar)}
  }
  function resumeAssistant(){
    if(!lotReturn||lotReturn.owner!==cloudUser?.email||!allowed())return;
    const saved=lotReturn;lotReturn=null;updateLotBack();
    if(!dialog.open)dialog.showModal();
    for(const [element,top,left] of saved.scrolls){element.scrollTop=top;element.scrollLeft=left}
    if(saved.focus?.isConnected)saved.focus.focus({preventScroll:true});
  }
  async function visitAssistantLot(id){
    if(!allowed()||!dialog.open||lotReturn)return;
    if(lotBusy()||washBusy||dryBusy||prodBusy||cloudBusy)return notify('Attendi la registrazione in corso.');
    if(!db.lots.some(l=>l.id===id))return notify('Lotto non disponibile nella vista corrente. Aggiorna i dati e riprova.');
    lotReturn={lotId:id,owner:cloudUser.email,focus:document.activeElement,scrolls:[dialog,...dialog.querySelectorAll('*')].filter(e=>e===dialog||e.scrollTop||e.scrollLeft).map(e=>[e,e.scrollTop,e.scrollLeft])};
    navigationClosePending=true;dialog.close();
    try{
      if(window.floor?.active)await floor.openLot(id,'entry');else openLot(id);
      if(current?.id!==id)throw Error('LOT_NOT_OPENED');
      updateLotBack();
    }catch{resumeAssistant();notify('Impossibile aprire il lotto. Riprova dalla scheda del lotto.')}
  }
  // Link only lot references in assistant output; never rewrite user input or controls.
  function linkAssistantLots(){
    const roots=[...dialog.querySelectorAll('[data-briefing] strong,[data-briefing] p,[data-conversation] .support-assistant > p')];
    for(const root of roots){
      const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),nodes=[];
      while(walker.nextNode()){const node=walker.currentNode;if(!node.parentElement.closest('button,a,input,textarea,select'))nodes.push(node)}
      for(const node of nodes){
        const pattern=/\b(?:lotto\s+(?:n[°º.]?\s*)?(\d+)|L\.(\d+)-\d{2,4})\b/gi,content=node.nodeValue;
        let match,last=0,changed=false;const fragment=document.createDocumentFragment();
        while((match=pattern.exec(content))){const id=Number(match[1]||match[2]);
          const delivery=node.parentElement.closest('[data-delivery-kind="lot"]');
          if(!Number.isSafeInteger(id)||(!db.lots.some(l=>l.id===id)&&Number(delivery?.dataset.deliveryId)!==id))continue;
          fragment.append(document.createTextNode(content.slice(last,match.index)));
          const link=document.createElement('button');link.type='button';link.className='link';link.dataset.assistantLot=String(id);link.textContent=match[0];link.title='Apri il lotto '+id;link.style.cssText='font:inherit;text-decoration:underline;padding:0;cursor:pointer';link.onclick=()=>visitAssistantLot(id);fragment.append(link);last=pattern.lastIndex;changed=true;
        }
        if(changed){fragment.append(document.createTextNode(content.slice(last)));node.replaceWith(fragment)}
      }
    }
  }
  new MutationObserver(linkAssistantLots).observe(dialog,{childList:true,subtree:true});
  async function openAssistant(){
    if(!allowed())return;
    if(lotReturn){resumeAssistant();return}
    dialog.showModal();const id=++generation,active=()=>(dialog.open||!!lotReturn)&&id===generation&&allowed();
    target.textContent='Apertura assistente…';quotaLabel.textContent='';void loadBriefing(active);
    void window.OrdinaryMaintenance?.showUpcoming(dialog.querySelector('[data-maintenance-due]'),active);
    void window.PickDeliveries?.showPopup(()=>dialog.open&&active());
    try{
      await import('./assistant-memory.js?v=20261216-proprieta-lotto');
      if(active())await window.openCompanyAssistant(target,{active,showQuota,previewEdit,support:true,lotOwnershipPreview:true});
    }catch{if(active())target.textContent='Assistente non disponibile. Chiudi e riprova.'}
  };
  button.onclick=openAssistant;
  async function loadBriefing(active){
   const box=dialog.querySelector('[data-briefing]');box.textContent='Controllo lotti, ordini Airtable e scadenze…';
   try{
    const [lotResult,orderResult]=await Promise.allSettled([appSupabase.rpc('laundry_assistant_briefing',{}),appSupabase.rpc('laundry_airtable_orders',{})]);
    if(!active())return;
    const lotError=lotResult.status==='rejected'||!!lotResult.value?.error||!lotResult.value?.data;
    const orderError=orderResult.status==='rejected'||!!orderResult.value?.error||!Array.isArray(orderResult.value?.data?.orders);
    const data=lotError?{name:cloudUser?.name||'',assigned:[],unassigned:[]}:lotResult.value.data;
    box.replaceChildren();const text=(tag,value,parent=box)=>{const e=document.createElement(tag);e.textContent=value;parent.append(e);return e};
    text('p','Ciao '+(data.name||'')+'. Ecco da dove iniziare.').style.fontWeight='700';
    const {lotsPanel}=AssistantDeliveries.renderViews(box,{briefing:data,orders:orderError?null:orderResult.value.data,lotError,orderError});
    if(lotError||orderError){const retry=text('button','Riprova il caricamento');retry.type='button';retry.className='btn secondary';retry.onclick=()=>loadBriefing(active);}
    if(data.planStale&&data.assigned?.length)text('p','Le assegnazioni di lavoro sotto riportate devono essere aggiornate. Le scadenze sopra sono lette direttamente dai lotti.',lotsPanel);
    const render=(rows,host)=>{for(const t of rows){const row=document.createElement('section');row.className='support-message support-assistant';text('strong',t.title||'Lavorazione',row);text('p',(t.lots||[]).map(l=>'Lotto '+l.id+' · '+l.client).join(' / '),row);if(t.due){const due=t.due.slice(0,10),late=due<data.today;text('p',(late?'Consegna scaduta: in ritardo, priorità. ':'Consegna: ')+due.split('-').reverse().join('/'),row).style.color=late?'#9e1b16':'#172b4d'}text('p',(t.quantity??'—')+' capi · '+(t.status==='running'?'Lavoro avviato':t.status==='paused'?'In pausa':'Da svolgere'),row);const slots=t.segments||[];if(slots.length)text('small','Pianificato: '+[...new Set(slots.map(s=>s.date))].map(d=>d.split('-').reverse().join('/')).join(', '),row);host.append(row)}};
    if(data.assigned?.length){text('h3',data.planStale?'Precedente lavoro assegnato':'Il tuo lavoro · prima le scadenze più vicine',lotsPanel);render(data.assigned.slice(0,3),lotsPanel);if(data.assigned.length>3){const more=text('details','',lotsPanel);text('summary','Altre attività assegnate',more);render(data.assigned.slice(3),more)}}

    if(data.unassigned?.length){const more=text('details','',lotsPanel);text('summary','Priorità ancora da assegnare · verifica con il responsabile',more);render(data.unassigned,more)}
   }catch{if(active()){box.textContent='Non riesco a leggere il piano. Non posso confermare le priorità: riprova.';const retry=document.createElement('button');retry.type='button';retry.className='btn secondary';retry.textContent='Riprova';retry.onclick=()=>loadBriefing(active);box.append(retry)}}
  }
  function refresh(){
   const owner=cloudUser?.email||'';button.hidden=!allowed();
   if(lastOwner&&owner!==lastOwner){lotReturn=null;generation++;target.replaceChildren();updateLotBack();try{sessionStorage.removeItem(seenKey(lastOwner))}catch{};if(dialog.open)dialog.close()}
   lastOwner=owner;updateLotBack();if(button.hidden){if(dialog.open)dialog.close();return}
   let seen=false;try{seen=sessionStorage.getItem(seenKey(owner))==='true'}catch{}
   if(!seen&&!autoTimer){autoTimer=setTimeout(()=>{autoTimer=null;if(!allowed()||cloudUser.email!==owner)return;if(lotReturn||document.querySelector('dialog[open]')){refresh();return}try{sessionStorage.setItem(seenKey(owner),'true')}catch{};void openAssistant()},600)}
  }
  document.body.append(button,dialog);refresh();
  if(typeof cloudDecorate==='function'){const decorate=cloudDecorate;cloudDecorate=function(...args){try{return decorate.apply(this,args)}finally{refresh()}};}
  new MutationObserver(refresh).observe(document.querySelector('#app'),{childList:true});
  new MutationObserver(refresh).observe(document.body,{attributes:true,attributeFilter:['class']});
})();
