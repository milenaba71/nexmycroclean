/* Ask about lot quantities. All operational records stay in the active session. */
(function () {
  const metrics = {all:'capi', entered:'capi entrati', fold:'capi pronti da piegare', repair:'capi da riparare', relabel:'capi da etichettare', verify:'capi da verificare', out:'capi usciti'};
  const examples = new Map([
    ['Chat aziendale · insegna all’IA', 'conversation'],
    ['Fermi macchina e manutenzioni', 'maintenance'],
    ['Lavoro svolto per utente', 'users'],
    ['Quanti capi ci sono nei lotti attivi?', 'all'],
    ['Quanti capi sono entrati?', 'entered'],
    ['Quanti capi sono ancora da piegare?', 'fold'],
    ['Quanti capi sono usciti?', 'out'],
    ['Quanti capi sono da riparare?', 'repair'],
    ['Quanti capi sono da etichettare?', 'relabel']
  ]);
  const allowed = () => typeof userCan === 'function' && userCan('assistant_edit') === true;
  const fold = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  function matchesMetric(row, metric) {
    if (metric==='all' || metric==='entered') return true;
    if (metric==='out') return row.state==='Uscito';
    if (metric==='fold') {
      return !['Uscito','Dismesso'].includes(row.state) && row.washed && !row.foldedAt &&
        (!row.requiresDrying || row.dryState==='done');
    }
    return row.state!=='Uscito' && row[metric]===true;
  }
  function userWork(target,plan={}) {
    const container=document.createElement('section');target.replaceChildren(container);
    const filter=document.createElement('input');filter.type='search';filter.placeholder='Nome operatore';filter.setAttribute('aria-label','Cerca operatore');filter.value=plan.user||'';
    const period=document.createElement('select');period.setAttribute('aria-label','Periodo del lavoro');
    for(const [value,label] of [['today','Oggi'],['yesterday','Ieri'],['all','Tutto lo storico']])period.add(new Option(label,value));period.value=plan.period||'today';
    const phase=document.createElement('select');phase.setAttribute('aria-label','Fase lavorata');
    const labels={entry:'Entrata',fold:'Piegatura',out:'Uscita',repair:'Riparazione',relabel:'Etichettatura',verify:'Verifica'};
    for(const [value,label] of Object.entries({all:'Tutte le fasi registrate',...labels}))phase.add(new Option(label,value));phase.value=plan.phase||'all';
    const reload=document.createElement('button');reload.type='button';reload.className='btn';reload.textContent='Cerca / Aggiorna';
    const result=document.createElement('div');result.setAttribute('aria-live','polite');
    const help=document.createElement('p');help.textContent='Capi distinti per lotto: lo stesso capo in più fasi conta una volta nel totale. Sono incluse le registrazioni dei lotti archiviati. Avvii macchina, attività pianificate e modifiche anagrafiche non sono capi completati.';
    container.append(filter,period,phase,reload,help,result);
    let version=0;
    async function load(){
      const request=++version,active=()=>request===version&&target.contains(container)&&allowed()&&dialog.open;
      reload.disabled=true;result.textContent='Lettura delle lavorazioni registrate sul database…';
      try{
        const {data,error}=await appSupabase.rpc('laundry_assistant_work',{p_user:filter.value.trim(),p_period:period.value,p_phase:phase.value,p_lot:plan.lot?Number(plan.lot):null});
        if(!active())return;
        if(error||!data||!Array.isArray(data.users))throw error||Error('INVALID_REPORT');
        result.replaceChildren();
        const stamp=document.createElement('p');stamp.textContent='Dati aggiornati al '+new Date(data.asOf).toLocaleString('it-IT',{timeZone:'Europe/Rome'})+(plan.lot?' · Lotto '+plan.lot:'');result.append(stamp);
        for(const user of data.users){
          const heading=document.createElement('h3');heading.textContent=user.name+' · '+user.garments+' capi distinti per lotto';result.append(heading);
          for(const lot of user.lots){
            const title=document.createElement('strong');title.textContent=lotno({id:lot.lot})+' · '+(lot.client||'Cliente non indicato');result.append(title);
            const list=document.createElement('ul');
            for(const p of lot.phases){const li=document.createElement('li');li.textContent=(labels[p.phase]||p.phase)+': '+p.garments+' capi · '+p.operations+' registrazioni';list.append(li)}result.append(list);
          }
        }
        if(!data.users.length){const empty=document.createElement('p');empty.textContent='Nessuna lavorazione registrata trovata con questi filtri. Verifica nome e periodo: questo non significa che l’operatore non stia lavorando.';result.append(empty)}
        if(data.unknownDates){const warning=document.createElement('p');warning.textContent=data.unknownDates+' registrazioni senza data leggibile escluse dal conteggio.';result.append(warning)}
      }catch{if(active())result.textContent='Lavorazioni non disponibili: impossibile verificare il conteggio. Premi Cerca / Aggiorna per riprovare.'}
      finally{if(active())reload.disabled=false}
    }
    reload.onclick=load;filter.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();load()}};period.onchange=load;phase.onchange=load;load();
  }
  function answer(plan, target) {
    if(plan.action==='edit'){previewEdit(plan,target);return}
    if(plan.metric==='users'){userWork(target,plan);return}
    if(plan.metric==='conversation'){
      const id=generation,active=()=>dialog.open&&id===generation&&allowed();
      target.textContent='Apertura chat aziendale…';
      import('./assistant-memory.js?v=20261127-pdf').then(()=>{if(active())return window.openCompanyAssistant(target,{active,showQuota})}).catch(()=>{if(active())target.textContent='Impossibile aprire la chat. Riprova.'});return;
    }
    if(plan.metric==='maintenance'){
      const id=generation,active=()=>dialog.open&&id===generation&&allowed();
      target.textContent='Apertura manutenzioni…';
      import('./maintenance-assistant.js?v=20261126-maintenance').then(()=>{if(active())window.openMaintenanceAssistant(target,{active,showQuota,machine:plan.machine||'',days:plan.days})}).catch(()=>{if(active())target.textContent='Impossibile aprire le manutenzioni. Riprova.'});return;
    }
    target.replaceChildren();
    if (!Object.hasOwn(metrics,plan.metric)) {
      target.textContent='Per dialogare sulle procedure e insegnare regole, apri «Chat aziendale · insegna all’IA». Qui posso analizzare fermi macchina e manutenzioni, oppure contare i capi per lotto, cliente, reparto e intervento. Per modificare, indica un solo codice prodotto o numero lotto e un solo valore. Campi supportati: nome utilizzatore, taglia, colore e note prodotto; colli, date e note lotto.';
      return;
    }
    let total=0;
    const sources=document.createElement('ul');
    for(const lot of db.lots) {
      if (lot.archived || (plan.lot && String(lot.id)!==String(plan.lot)) ||
          !fold(lot.client).includes(fold(plan.client)) || !fold(lot.departmentName).includes(fold(plan.department))) continue;
      const count=lot.rows.filter(row=>matchesMetric(row,plan.metric)).length;
      if(!count)continue;
      total+=count;
      const li=document.createElement('li');li.textContent=lotno(lot)+' · '+lot.client+' · '+(lot.departmentName||'Reparto non indicato')+' · '+count;
      sources.append(li);
    }
    const heading=document.createElement('strong');heading.textContent=total+' '+metrics[plan.metric]+' nei lotti non archiviati';
    target.append(heading,sources);
  }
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
      cancel.onclick=()=>{generation++;target.textContent='Modifica annullata. Nessun dato salvato.'};
      let saving=false;
      confirm.onclick=async()=>{
        if(saving||id!==generation||!allowed())return;
        saving=true;confirm.disabled=true;cancel.disabled=true;ask.disabled=true;
        status.textContent='Salvataggio…';
        try{
          const result=await appSupabase.rpc('laundry_assistant_edit',{p_action:'commit',p:{entity:data.entity,target:data.target,field:data.field,value:data.value,version:data.version,confirmed:true}});
          if(result.error)throw result.error;
          if(dialog.open&&id===generation){confirm.remove();cancel.remove();status.textContent=result.data.saved?'Modifica salvata.':'Il valore era già aggiornato.'}
        }catch(e){if(dialog.open&&id===generation){status.textContent=editError(e);confirm.remove();cancel.remove()}}
        finally{saving=false;if(id===generation)ask.disabled=false}
      };
    }catch(e){if(dialog.open&&id===generation)target.textContent=editError(e)}
  }
  const button=document.createElement('button');button.id='mycrocleanAssistantButton';button.type='button';button.textContent='🤖';button.setAttribute('aria-label','Apri assistente Mycroclean');button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','mycrocleanAssistantDialog');button.title='Assistente IA';button.hidden=true;
  button.style.cssText='position:fixed;right:max(12px,env(safe-area-inset-right));bottom:calc(56px + env(safe-area-inset-bottom));z-index:20;border:1px solid #ccd7e4;border-radius:50%;background:white;height:56px;width:56px;min-height:56px;padding:0;font-size:26px;cursor:pointer;box-shadow:0 2px 8px #203b7826';
  const dialog=document.createElement('dialog');dialog.id='mycrocleanAssistantDialog';dialog.setAttribute('aria-label','Assistente IA Mycroclean');dialog.style.cssText='width:min(92vw,500px);max-height:80vh;overflow:auto;padding:18px;border:1px solid #ccd7e4;border-radius:12px';
  dialog.innerHTML='<h2>Chiedi al gestionale</h2><p>Apri la chat aziendale per parlare con l’IA e insegnarle procedure, oppure consulta i dati operativi del gestionale.</p><div data-examples></div><p data-quota aria-live="polite">Massimo 10 domande libere al giorno per utente abilitato.</p><label>Domanda<input type="text" maxlength="450" style="width:100%" placeholder="Quanti capi da riparare ha Marelli?"></label><small>La domanda viene interpretata da OpenAI. I conteggi restano nel gestionale; per analizzare manutenzioni, vengono inviate le relative note e i riepiloghi selezionati. Le modifiche richiedono abilitazione e conferma; nessun salvataggio automatico.</small><p><button class="btn" type="button" data-ask>Chiedi</button> <button class="btn secondary" type="button" data-close>Chiudi</button></p><div role="status"></div>';
  const target=dialog.querySelector('[role=status]'),input=dialog.querySelector('input'),ask=dialog.querySelector('[data-ask]');
  let voiceBusy=false;
  const voice=window.attachDictation?.(input,{isActive:()=>dialog.open&&allowed()&&(!ask.disabled||voiceBusy),onBusy:busy=>{voiceBusy=busy;ask.disabled=busy}});if(voice)input.closest('label').after(voice.element);
  const quotaLabel=dialog.querySelector('[data-quota]');
  function showQuota(remaining){
    if(Number.isInteger(remaining))quotaLabel.textContent='Domande libere rimaste oggi: '+remaining+' su 10. Rinnovo a mezzanotte (Italia).';
  }
  async function refreshQuota(){
    const id=generation;
    const {data}=await appSupabase.functions.invoke('lot-question',{body:{statusOnly:true}});
    if(dialog.open&&id===generation&&allowed()&&data){
      showQuota(data.remaining);
      if(data.configured===false)quotaLabel.textContent+=' Lettura IA da configurare.';
    }
  }
  let generation=0;
  for(const [question,metric] of examples) {
    const example=document.createElement('button');example.type='button';example.className='link';example.textContent=question;
    example.onclick=()=>{if(!allowed())return;voice?.cancel();generation++;ask.disabled=false;input.value=question;answer({metric},target)};
    dialog.querySelector('[data-examples]').append(example);
  }
  ask.onclick=async()=>{
    if(!allowed()||!input.value.trim()||ask.disabled)return;
    const question=input.value.trim(),id=++generation;
    if(examples.has(question)){answer({metric:examples.get(question)},target);return}
    ask.disabled=true;target.textContent='Lettura della domanda…';
    try {
      const {data,error}=await appSupabase.functions.invoke('lot-question',{body:{question}});
      if(!dialog.open||id!==generation||!allowed())return;
      if(error){
        const detail=await error.context?.json?.().catch(()=>null);
        if(!dialog.open||id!==generation||!allowed())return;
        showQuota(detail?.remaining);
        if(detail?.error){target.textContent=detail.error;return}
        throw Error();
      }
      showQuota(data.remaining);
      answer(data,target);
    } catch {if(dialog.open&&id===generation)target.textContent='Domande libere al momento indisponibili. Puoi usare le domande qui sopra.'}
    finally {if(id===generation)ask.disabled=false}
  };
  input.onkeydown=e=>{if(e.key==='Enter')ask.click()};
  dialog.querySelector('[data-close]').onclick=()=>dialog.close();
  dialog.onclose=()=>{voice?.cancel();generation++;ask.disabled=false;target.replaceChildren();input.value=''};
  button.onclick=()=>{if(allowed()){dialog.showModal();quotaLabel.textContent='Massimo 10 domande libere al giorno per utente abilitato.';refreshQuota().catch(()=>{})}};
  function refresh(){button.hidden=!allowed();if(button.hidden&&dialog.open)dialog.close()}
  document.body.append(button,dialog);refresh();
  // Permission refreshes do not always redraw the current department screen.
  if(typeof cloudDecorate==='function'){
    const decorate=cloudDecorate;
    cloudDecorate=function(...args){try{return decorate.apply(this,args)}finally{refresh()}};
  }
  new MutationObserver(refresh).observe(document.querySelector('#app'),{childList:true});
  new MutationObserver(refresh).observe(document.body,{attributes:true,attributeFilter:['class']});
})();
