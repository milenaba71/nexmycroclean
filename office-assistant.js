/* Unified conversation with fresh, permission-checked server sources. */
(function () {
  const allowed=()=>!!cloudUser;
  let generation=0,lastOwner='',autoTimer=null;
 const seenKey=email=>'mycroclean-briefing-seen:'+email;
  const editLabels={name:'Nome utilizzatore',size:'Taglia',color:'Colore',notes:'Note',colli:'Colli',date:'Data ingresso',due:'Data consegna'};
  function editError(error){
    const message=String(error?.message||error||'');
    if(/PERMISSION_DENIED|FORBIDDEN/.test(message))return 'Non hai l’abilitazione Assistente IA e/o il permesso necessario su prodotti o lotti.';
    if(/ASSISTANT_EDIT_CONFLICT/.test(message))return 'Il record è cambiato. Nessuna modifica salvata: ripeti la richiesta per verificare i valori aggiornati.';
    if(/TARGET_NOT_UNIQUE|INVALID_LOT_ID/.test(message))return 'Prodotto o lotto non individuato in modo univoco. Indica il codice o numero esatto.';
    if(/AIRTABLE_DELIVERY_MANAGED/.test(message))return 'La consegna di questo lotto viene da Airtable: correggila nell’ordine collegato.';
    if(/CALENDAR_DATE_MANAGED/.test(message))return 'Correggi la data nell’appuntamento collegato al lotto.';
    if(/LOT_ARCHIVED/.test(message))return 'Il lotto è archiviato e non è modificabile dall’assistente.';
    if(/INVALID_|UNSUPPORTED_FIELD/.test(message))return 'Modifica non supportata o valore non valido. Usa la scheda del prodotto o del lotto.';
    return 'Operazione non completata. '+message;
  }
  async function previewEdit(plan,target){
    const id=generation;
    if(!userCan('assistant_edit')){target.textContent='Il tuo utente non è abilitato alle modifiche tramite assistente.';return}
    target.textContent='Verifica del record e dei permessi…';
    try{
      const {data,error}=await appSupabase.rpc('laundry_assistant_edit',{p_action:'preview',p:plan});
      if(!dialog.open||id!==generation||!allowed())return;
      if(error)throw error;
      target.replaceChildren();
      const heading=document.createElement('h3');heading.textContent=data.label;
      const field=document.createElement('p');field.textContent=editLabels[data.field]||data.field;
      const before=document.createElement('p');before.textContent='Valore attuale: '+(data.before??'Non indicato');
      const after=document.createElement('p');after.textContent='Nuovo valore: '+data.value;
      const status=document.createElement('p');status.setAttribute('role','status');
      target.append(heading,field,before,after,status);
      if(data.unchanged){status.textContent='Il valore è già quello richiesto. Nessuna modifica necessaria.';return}
      status.textContent='Controlla il valore: il salvataggio avviene soltanto dopo la tua conferma.';
      const confirm=document.createElement('button'),cancel=document.createElement('button');
      confirm.type=cancel.type='button';confirm.className='btn';cancel.className='btn secondary';
      confirm.textContent='Conferma modifica';cancel.textContent='Annulla';
      target.append(confirm,cancel);
      cancel.onclick=()=>{target.textContent='Modifica annullata. Nessun dato salvato.'};
      let saving=false;
      confirm.onclick=async()=>{
        if(saving||id!==generation||!allowed())return;
        saving=true;confirm.disabled=true;cancel.disabled=true;
        status.textContent='Salvataggio…';
        try{
          const result=await appSupabase.rpc('laundry_assistant_edit',{p_action:'commit',p:{entity:data.entity,target:data.target,field:data.field,value:data.value,version:data.version,confirmed:true}});
          if(result.error)throw result.error;
          if(dialog.open&&id===generation){confirm.remove();cancel.remove();status.textContent=result.data.saved?'Modifica salvata.':'Il valore era già aggiornato.'}
        }catch(e){if(dialog.open&&id===generation){status.textContent=editError(e);confirm.remove();cancel.remove()}}
        finally{saving=false;}
      };
    }catch(e){if(dialog.open&&id===generation)target.textContent=editError(e)}
  }
  const button=document.createElement('button');button.id='mycrocleanAssistantButton';button.type='button';button.innerHTML='<span aria-hidden="true" style="display:inline-block;vertical-align:middle;margin-right:8px">🤖</span><span style="display:inline-block;vertical-align:middle"><strong style="display:block;font-size:17px">Ti aiuto io</strong><small style="display:block;font-size:11px">Responsabile IA</small></span>';button.setAttribute('aria-label','Ti aiuto io · Apri Responsabile IA');button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','mycrocleanAssistantDialog');button.title='Ti aiuto io · Responsabile IA';button.hidden=true;
  button.style.cssText='position:fixed;right:max(12px,env(safe-area-inset-right));bottom:calc(56px + env(safe-area-inset-bottom));z-index:20;border:1px solid #ccd7e4;border-radius:28px;background:white;height:48px;width:auto;min-height:48px;padding:0 16px;font-size:16px;font-weight:800;color:#172b4d;cursor:pointer;box-shadow:0 2px 8px #203b7826';
  const dialog=document.createElement('dialog');dialog.id='mycrocleanAssistantDialog';dialog.setAttribute('aria-label','Assistente IA Mycroclean');dialog.style.cssText='width:min(94vw,760px);max-height:88dvh;overflow:auto;padding:18px;border:1px solid #ccd7e4;border-radius:12px';

  dialog.innerHTML='<div style="display:flex;justify-content:space-between;align-items:center;gap:12px"><h2>🤖 Consegne e priorità</h2><button class="btn secondary" type="button" data-close>Chiudi</button></div><div data-briefing></div><div data-conversation></div><small data-quota aria-live="polite"></small>';
  const target=dialog.querySelector('[data-conversation]'),quotaLabel=dialog.querySelector('[data-quota]');
  function showQuota(){quotaLabel.textContent='Domande senza limite giornaliero.';}
  dialog.querySelector('[data-close]').onclick=()=>dialog.close();
  dialog.onclose=()=>{generation++;target.replaceChildren()};
  async function openAssistant(){
    if(!allowed())return;
    dialog.showModal();const id=++generation,active=()=>dialog.open&&id===generation&&allowed();
    target.textContent='Apertura assistente…';quotaLabel.textContent='';void loadBriefing(active);
    try{
      await import('./assistant-memory.js?v=20261202-voice');
      if(active())await window.openCompanyAssistant(target,{active,showQuota,previewEdit,support:true});
    }catch{if(active())target.textContent='Assistente non disponibile. Chiudi e riprova.'}
  };
  button.onclick=openAssistant;
  async function loadBriefing(active){
   const box=dialog.querySelector('[data-briefing]');box.textContent='Controllo i lotti da consegnare e le scadenze…';
   try{const {data,error}=await appSupabase.rpc('laundry_assistant_briefing',{});if(!active())return;if(error)throw error;
    box.replaceChildren();const text=(tag,value,parent=box)=>{const e=document.createElement(tag);e.textContent=value;parent.append(e);return e};
    text('p','Ciao '+(data.name||'')+'. Ecco da dove iniziare.').style.fontWeight='700';
    const lots=data.deliveries||[],late=lots.filter(l=>l.due&&l.due.slice(0,10)<data.today);
    const renderLots=(rows,host)=>{for(const l of rows){const row=text('section','',host);row.className='support-message support-assistant';text('strong','Lotto '+l.id+' · '+(l.client||'Cliente non indicato'),row);const due=l.due?.slice(0,10),overdue=due&&due<data.today;const days=overdue?Math.round((Date.parse(data.today)-Date.parse(due))/86400000):0;text('p',due?(overdue?'IN RITARDO DI '+days+' GIORNI · PRIORITÀ. Consegna scaduta: ':due===data.today?'DA CONSEGNARE OGGI · ':'Consegna: ')+due.split('-').reverse().join('/'):'Data di consegna da definire',row).style.color=overdue?'#9e1b16':'#172b4d';if(overdue){const next=l.nextDelivery;if(next?.status==='scheduled'){text('p','PROSSIMA CONSEGNA UTILE: '+next.date.split('-').reverse().join('/')+(next.time?' · ore '+next.time:' · orario da definire'),row).style.cssText='color:#12653d;font-weight:800';text('small',next.scope+' · '+next.source+'. Data proposta: da confermare in base al lavoro ancora da fare e al trasporto.',row)}else text('p',next?.reason||'Prossima consegna da verificare nel programma arrivi e consegne del cliente e reparto.',row)};text('p',l.total===0?'Lotto senza capi caricati: verifica il carico.':l.remaining+' capi ancora da registrare in uscita su '+l.total+'.',row)}};
    text('h3',late.length?'Lotti in ritardo da consegnare · '+late.length:'Nessun lotto in ritardo');renderLots(late,box);
    const todayLots=lots.filter(l=>l.due?.slice(0,10)===data.today);if(todayLots.length){text('h3','Consegne di oggi');renderLots(todayLots,box)}
    const upcoming=lots.filter(l=>!l.due||l.due.slice(0,10)>data.today);if(upcoming.length){const more=text('details','');text('summary','Prossime consegne e date da definire · '+upcoming.length,more);renderLots(upcoming,more)}
    if(data.planStale&&data.assigned?.length)text('p','Le assegnazioni di lavoro sotto riportate devono essere aggiornate. Le scadenze sopra sono lette direttamente dai lotti.');
    const render=(rows,host)=>{for(const t of rows){const row=document.createElement('section');row.className='support-message support-assistant';text('strong',t.title||'Lavorazione',row);text('p',(t.lots||[]).map(l=>'Lotto '+l.id+' · '+l.client).join(' / '),row);if(t.due){const due=t.due.slice(0,10),late=due<data.today;text('p',(late?'Consegna scaduta: in ritardo, priorità. ':'Consegna: ')+due.split('-').reverse().join('/'),row).style.color=late?'#9e1b16':'#172b4d'}text('p',(t.quantity??'—')+' capi · '+(t.status==='running'?'Lavoro avviato':t.status==='paused'?'In pausa':'Da svolgere'),row);const slots=t.segments||[];if(slots.length)text('small','Pianificato: '+[...new Set(slots.map(s=>s.date))].map(d=>d.split('-').reverse().join('/')).join(', '),row);host.append(row)}};
    if(data.assigned?.length){text('h3',data.planStale?'Precedente lavoro assegnato':'Il tuo lavoro · prima le scadenze più vicine');render(data.assigned.slice(0,3),box);if(data.assigned.length>3){const more=text('details','');text('summary','Altre attività assegnate',more);render(data.assigned.slice(3),more)}}

    if(data.unassigned?.length){const more=text('details','');text('summary','Priorità ancora da assegnare · verifica con il responsabile',more);render(data.unassigned,more)}
   }catch{if(active()){box.textContent='Non riesco a leggere il piano. Non posso confermare le priorità: riprova.';const retry=document.createElement('button');retry.type='button';retry.className='btn secondary';retry.textContent='Riprova';retry.onclick=()=>loadBriefing(active);box.append(retry)}}
  }
  function refresh(){
   const owner=cloudUser?.email||'';button.hidden=!allowed();
   if(lastOwner&&owner!==lastOwner){try{sessionStorage.removeItem(seenKey(lastOwner))}catch{};if(dialog.open)dialog.close()}
   lastOwner=owner;if(button.hidden){if(dialog.open)dialog.close();return}
   let seen=false;try{seen=sessionStorage.getItem(seenKey(owner))==='true'}catch{}
   if(!seen&&!autoTimer){autoTimer=setTimeout(()=>{autoTimer=null;if(!allowed()||cloudUser.email!==owner)return;if(document.querySelector('dialog[open]')){refresh();return}try{sessionStorage.setItem(seenKey(owner),'true')}catch{};void openAssistant()},600)}
  }
  document.body.append(button,dialog);refresh();
  if(typeof cloudDecorate==='function'){const decorate=cloudDecorate;cloudDecorate=function(...args){try{return decorate.apply(this,args)}finally{refresh()}};}
  new MutationObserver(refresh).observe(document.querySelector('#app'),{childList:true});
  new MutationObserver(refresh).observe(document.body,{attributes:true,attributeFilter:['class']});
})();
