/* Unified conversation with fresh, permission-checked server sources. */
(function () {
  const allowed=()=>typeof userCan==='function'&&userCan('assistant_edit')===true;
  let generation=0;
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
  const button=document.createElement('button');button.id='mycrocleanAssistantButton';button.type='button';button.textContent='🤖';button.setAttribute('aria-label','Apri assistente Mycroclean');button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','mycrocleanAssistantDialog');button.title='Assistente IA';button.hidden=true;
  button.style.cssText='position:fixed;right:max(12px,env(safe-area-inset-right));bottom:calc(56px + env(safe-area-inset-bottom));z-index:20;border:1px solid #ccd7e4;border-radius:50%;background:white;height:56px;width:56px;min-height:56px;padding:0;font-size:26px;cursor:pointer;box-shadow:0 2px 8px #203b7826';
  const dialog=document.createElement('dialog');dialog.id='mycrocleanAssistantDialog';dialog.setAttribute('aria-label','Assistente IA Mycroclean');dialog.style.cssText='width:min(94vw,760px);max-height:88dvh;overflow:auto;padding:18px;border:1px solid #ccd7e4;border-radius:12px';

  dialog.innerHTML='<div style="display:flex;justify-content:space-between;align-items:center;gap:12px"><h2>Assistente Mycroclean</h2><button class="btn secondary" type="button" data-close>Chiudi</button></div><div data-conversation></div><small data-quota aria-live="polite"></small>';
  const target=dialog.querySelector('[data-conversation]'),quotaLabel=dialog.querySelector('[data-quota]');
  function showQuota(n){if(Number.isInteger(n))quotaLabel.textContent='Domande disponibili oggi: '+n+' su 10. Rinnovo a mezzanotte (Italia).'}
  dialog.querySelector('[data-close]').onclick=()=>dialog.close();
  dialog.onclose=()=>{generation++;target.replaceChildren()};
  button.onclick=async()=>{
    if(!allowed())return;
    dialog.showModal();const id=++generation,active=()=>dialog.open&&id===generation&&allowed();
    target.textContent='Apertura assistente…';quotaLabel.textContent='';
    try{
      await import('./assistant-memory.js?v=20261130-live-chat');
      if(active())await window.openCompanyAssistant(target,{active,showQuota,previewEdit});
    }catch{if(active())target.textContent='Assistente non disponibile. Chiudi e riprova.'}
  };
  function refresh(){button.hidden=!allowed();if(button.hidden&&dialog.open)dialog.close()}
  document.body.append(button,dialog);refresh();
  if(typeof cloudDecorate==='function'){const decorate=cloudDecorate;cloudDecorate=function(...args){try{return decorate.apply(this,args)}finally{refresh()}};}
  new MutationObserver(refresh).observe(document.querySelector('#app'),{childList:true});
  new MutationObserver(refresh).observe(document.body,{attributes:true,attributeFilter:['class']});
})();
