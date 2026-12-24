
// I codici restano selezionabili con i comandi standard del browser.
function lotCopyCodeButton() { return ''; }
/* Reparto: an operational view over the existing authenticated workflows. */
(function(){
const F=window.floor={active:false,screen:'home',phase:'entry',loading:false,error:'',feedback:null,stopped:false,request:0};
const phaseNames={quality:'Controllo qualità',finished:'Lotti finiti',entry:'Entrata',wash:'Lavaggio',dry:'Asciugatura',fold:'Piegatura',out:'Uscita',repair:'Reparto cucito'};
const attr=v=>esc(String(v));
const arg=v=>assetArg(v);
const busy=()=>lotBusy()||washBusy||dryBusy||prodBusy||cloudBusy;
const openRows=l=>(l.rows||[]).filter(r=>!['Uscito','Dismesso'].includes(r.state));
const foldWithoutWash=r=>lotRequiresFolding(r)&&r.washRequired===false&&!r.washBatchId&&!!r.processingId&&!r.rewashPending;
const foldRows=l=>openRows(l).filter(r=>lotRequiresFolding(r)&&(r.washed||foldWithoutWash(r))&&!r.rewashPending&&!r.foldedAt&&(!r.completed||!!r.washBatchId)&&(!r.requiresDrying||r.dryState==='done'));
const office=()=>cloudUser?.role==='admin'||userCan('production_manage');
function setMode(on){F.active=on;document.body.classList.toggle('floor-mode',on)}
function button(label,fn,kind='secondary',extra=''){return `<button type="button" class="floor-button ${kind}" onclick="${fn}" ${extra}>${label}</button>`}
function operator(){return prod?.operators?.find(o=>o.email===cloudUser?.email)}
function station(){const o=operator();if(!o)return 'Postazione da assegnare';return prod.stations?.find(s=>s.id===o.station)?.name||'Postazione da verificare'}
function entryListVisible(){return F.screen==='lots'&&F.phase==='entry'}
function repartoBar(){
 const selected=F.screen==='lots'&&F.phase==='fold'&&F.foldDepartment==='site'?'cantieri':F.screen==='repair'?'repairs':F.screen;
 const links=[
  ['Consulta prodotti','Consulta prodotti','floor.products()','M3 3h7v7H3Z M14 3h7v7h-7Z M3 14h7v7H3Z M14 14h7v7h-7Z'],
  ...(waterVisible()?[['Acqua','Reparto acqua','floor.water()','M12 2C10 6 5 11 5 15a7 7 0 0 0 14 0C19 11 14 6 12 2Z M9 15q0 3 3 3']]:[]),
  ['Cantieri','Piegatura reparto cantieri','floor.cantieri()','M3 16v-2a9 9 0 0 1 6-8 M15 6a9 9 0 0 1 6 8v2 M9 11V4h6v7 M2 16h20v4H2Z'],
  ['Cucito','Reparto cucito','floor.repairs()','M3 3l16 16M5 5l2 2M8 3a3.5 3.5 0 0 0-5 5l18 13Z M2 17c0 6 9 4 9 1s-5-2-5-6'],
  ['DDT','DDT fornitori','floor.ddt()','M5 2h10l4 4v16H5Z M14 2v6h5 M9 12h6 M9 16h6'],
  ['Mascherine','Mascherine','floor.mask()','M5 6q7-3 14 0v9q-7 8-14 0Z M5 8C0 5 0 14 5 14 M19 8c5-3 5 6 0 6 M9 10h6 M9 14h6'],
  ['Arrivi','Arrivi e consegne','floor.arrivals()','M2 17V5h13v12H9 M15 9h4l3 4v4h-1 M7 17a2 2 0 1 0 0 .1 M20 17a2 2 0 1 0 0 .1'],
  ['Sostitutivi','Consegne sostitutivi','ReplacementDispatch.list()','M3 7h17l-4-4 M21 17H4l4 4 M20 7l-4 4 M4 17l4-4']
 ];
 const deliveries=db.lots.filter(l=>!l.archived).reduce((n,l)=>n+l.rows.filter(row=>row.substituteFor&&row.state==='Uscito'&&!row.deliveryReceipt).length,0);
 const arrow=(direction,label)=>`<button type="button" class="reparto-arrow" aria-label="${label}" onclick="const bar=this.parentElement.querySelector('nav');bar.scrollBy({left:${direction}*bar.clientWidth*.85,behavior:'smooth'})">${direction<0?'‹':'›'}</button>`;
 return `<div class="reparto-bar">
  ${arrow(-1,'Comandi precedenti')}
  <nav class="floor-tabs" aria-label="Vista reparto">
   ${links.map(([label,title,action,path])=>`<button type="button" title="${title}"${action==="floor.products()"?' class="reparto-product-shortcut"':''}${action==="floor."+selected+"()"?' aria-current="page"':''} aria-label="${title}${label==='Sostitutivi'?' · '+deliveries+' da confermare':''}" onclick="${action}">
    <svg aria-hidden="true" viewBox="0 0 24 24"><path d="${path}"/></svg>${label}${label==='Sostitutivi'?`<strong>${deliveries}</strong>`:''}</button>`).join('')}
  </nav>
  ${arrow(1,'Altri comandi')}
 </div>`;
}
function top(title,phase){return `<div class="floor-top"><button type="button" class="floor-brand" onclick="floor.home()" aria-label="NEX Reparto · Mycroclean · Torna alla schermata iniziale"><span class="floor-logo-crop"><img src="assets/microclean-reparto-original.jpeg" alt="Mycroclean" width="1290" height="629"></span><span>NEX Reparto</span></button><div class="floor-person"><b>${esc(cloudUser?.name||'')}</b><span>${esc(station())}</span></div></div>${repartoBar()}<div class="floor-title phase-${phase||'entry'}">${F.screen!=='home'?button('← Indietro', 'floor.back()'):''}<div><span class="floor-eyebrow">${current?esc(lotno(current)+' · '+current.client):'UNA COSA ALLA VOLTA'}</span><h1>${title}</h1>${lotOrderMarkup(current)}</div>${F.screen==='chat'?'':button('Segnala un problema','floor.problem()','problem')}</div>`}
function coursesLink(){return `<a class="nex-courses" href="/corsi/" target="_blank" rel="noopener" title="Apri NEX Academy in una nuova scheda"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"/></svg>Corsi</a>`}
function repartoDock(){
 const active=F.screen==='home'?'Home':F.screen==='chat'?'Chat':F.screen==='lots'&&F.phase==='finished'?'Lotti finiti':'';
 const item=(label,action,path,extra='')=>`<button type="button"${label===active?' aria-current="page"':''} onclick="${action}"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="${path}"/></svg>${label}${extra}</button>`;
 const finished=db.lots.filter(l=>!l.archived&&lotSignal(l).key==='finished').length;
 return `<div role="navigation" class="floor-dock" aria-label="Scorciatoie reparto">
 ${item('Home',F.screen!=='home'?'floor.home()':"window.scrollTo({top:0,behavior:'instant'})",'M3 10 12 3 21 10V21H15V14H9V21H3Z')}
 ${item('Chat','floor.chat()','M3 4H21V17H9L3 21Z M7 9H17 M7 13H14','<span data-chat-count></span>')}
 ${office()?item('Ufficio','floor.office()','M5 21V3H19V21 M3 21H21 M9 7H10 M14 7H15 M9 11H10 M14 11H15 M10 21V16H14V21') : ''}
 ${item('Lotti finiti',"floor.list('finished')",'M3 7 12 3 21 7V17L12 21 3 17Z M3 7 12 11 21 7 M12 11V21',`<strong>${finished}</strong>`)}
 ${coursesLink()}
 </div>`;
}
// Un aggiornamento della stessa vista conserva lo scorrimento e il focus.
function positionRepartoPage(app){
 const view=[F.screen,F.phase,F.machineDepartment,current?.id].join('|');
 if(app.dataset.repartoView!==view){
  app.dataset.repartoView=view;
  window.scrollTo({top:0,behavior:'instant'});
 }
 const tabs=app.querySelector('.reparto-bar nav');
 const active=tabs?.querySelector('[aria-current]');
 if(active&&tabs.scrollWidth>tabs.clientWidth){
  tabs.scrollLeft=active.getBoundingClientRect().left-tabs.getBoundingClientRect().left;
 }
}
// Alcune viste hanno un proprio renderer. Mantieni i controlli locali e aggiungi
// la stessa navigazione senza ricreare moduli, campi di scansione o iframe.
function mountRepartoHeader(header){
 const app=$('#app');
 app.querySelector(':scope > .reparto-header')?.remove();
 app.querySelector(':scope > .floor-dock')?.remove();
 header.classList.add('reparto-header');
 app.prepend(header);
 app.insertAdjacentHTML('beforeend',repartoDock());
 positionRepartoPage(app);
}
function shell(content,title,phase){
 const app=$('#app');
 app.classList.remove('floor-lot','floor-repairs');
 app.innerHTML=top(title,phase)+content+`<footer class="floor-footer">
  ${button('Il mio lavoro','floor.work()')}${button('Esempi e guida alla vista','floor.guide()')}${button('Esci','standaloneLogout()')}
  <a href="assets/department-icons-credits.txt" target="_blank" rel="noopener" style="font-size:12px;align-self:center">Crediti icone</a>
 </footer>${repartoDock()}`;
 positionRepartoPage(app);
}
function floorCalendarWeek(appointments,start){
 const days=Array.from({length:7},(_,index)=>PC.dateAdd(start,index));
 const buckets=new Map(days.map(day=>[day,{arrivals:[],deliveries:[]}]));
 for(const item of appointments){
  if(item.cancelled)continue;
  buckets.get(item.arrival?.slice(0,10))?.arrivals.push({item,time:item.arrival});
  buckets.get(item.due?.slice(0,10))?.deliveries.push({item,time:item.due});
 }
 return days.map(day=>({day,...buckets.get(day)}));
}
function normalizeArrivalSearch(value){
 return value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLocaleLowerCase('it');
}
F.arrivals=async function(){
 if(busy())return notify('Attendi la registrazione in corso.');
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome'}).format(new Date());
 let start=monday(today);
 show(`<section id="floorArrivals"><h2>Arrivi e consegne</h2><div class="tools">${button('Chiudi',"$('#modal').close()")}</div><div id="floorArrivalsBody" aria-live="polite">Caricamento calendario…</div></section>`);
 const panel=$('#floorArrivals'),body=$('#floorArrivalsBody'),modal=$('#modal');
 const isOpen=()=>panel.isConnected&&modal.open;
 async function readCalendar(){
  const {data,error}=await appSupabase.rpc('laundry_floor_calendar');
  if(error)throw Error(error.message);
  if(!Array.isArray(data?.appointments)||!Array.isArray(data?.schedules))throw Error('Calendario non disponibile.');
  return data;
 }
 try{
  let calendar=await readCalendar();
  if(!isOpen())return;
  let calendarVersion=JSON.stringify(calendar);
  const nameFor=item=>calendar.clientNames?.[item.clientId]||clientName(item.clientId);
  const shortDate=day=>day.slice(8,10)+'/'+day.slice(5,7)+'/'+day.slice(0,4);
  const dayTime=value=>{
   if(!value)return 'Da definire';
   const day=value.slice(0,10),time=value.slice(11,16);
   return weekDays[PC.weekday(day)]+' '+shortDate(day)+(time?' alle '+time:'');
  };
  const cleanTitle='<strong style="display:block;padding:6px 8px;border-radius:6px;background:#e8f0fa;color:#193e65">Riconsegna del pulito</strong>';
  const party=item=>esc(nameFor(item))+' · '+esc(calendarDepartmentName(item));
  const arrivalKey=(id,arrival)=>JSON.stringify([id,arrival]);
  let warehouse=new Map();
  const pending=new Set();
  let warehouseReady=false;
  let weekRequest=0;
  let warehouseWrites=0;
  let warehouseMessage='',arrivalEntryMessage='';
  const itemList=(entries,delivery)=>entries.length?'<ul>'+[...entries].sort((a,b)=>a.time.localeCompare(b.time)).map(({item,time})=>{
   const key=arrivalKey(item.id,item.arrival),received=!delivery&&warehouse.has(key);
   const markedBy=warehouse.get(key);
   const operator=received&&markedBy!==undefined?' · <strong data-arrival-operator>'+esc(markedBy||'Utente non disponibile')+'</strong>':'';
   const check=!delivery&&item.id?'<label style="display:inline-flex;min-height:36px;align-items:center;gap:8px"><input type="checkbox" style="width:20px;height:20px;margin:0;flex:none;accent-color:#136338" data-warehouse-arrival="'+attr(key)+'"'+
    (received?' checked':'')+(!warehouseReady||pending.size||!userCan('lots_work')?' disabled':'')+'><span>Arrivato · in magazzino'+operator+'</span></label>':'';
   return '<li style="margin-bottom:8px"><strong'+(received?' style="color:#12552e;background:#dff5e7;padding:2px 6px;border-radius:4px"':'')+'>'+
    esc(time.slice(11,16)||'Orario da definire')+' · '+party(item)+'</strong><br>'+
    (delivery?'Arrivo dello sporco: ':'Riconsegna del pulito: ')+'<strong>'+esc(dayTime(delivery?item.arrival:item.due))+'</strong>'+(check?'<div>'+check+'</div>':'')+'</li>';
  }).join('')+'</ul>':'<p class="muted">Nessun movimento previsto.</p>';
  body.innerHTML=`<div class="tools" style="align-items:center;flex-wrap:wrap">
   <label style="display:flex;align-items:center;gap:8px;flex:1 1 200px;min-width:0"><strong>Cerca</strong><input id="floorArrivalsSearch" type="search" placeholder="Cliente o reparto" style="width:100%;min-width:0"></label>
   ${button('Settimana precedente','', 'secondary','data-week="-7"')}${button('Questa settimana','','secondary','data-week="0"')}${button('Settimana successiva','','secondary','data-week="7"')}</div>
   <details style="margin:12px 0"><summary><strong>Giorni fissi · Programmi ricorrenti</strong></summary><div data-arrivals-fixed></div></details><p data-warehouse-status role="status"></p><div data-floor-pick-deliveries></div><div data-arrivals-results></div>`;
  const search=body.querySelector('#floorArrivalsSearch');
  const results=body.querySelector('[data-arrivals-results]');
  const warehouseStatus=body.querySelector('[data-warehouse-status]');
  const picks=body.querySelector('[data-floor-pick-deliveries]');
  let pickSnapshot,pickLoading=false;
  function paintPicks(){
   window.PickDeliveries?.renderCalendar(picks,pickSnapshot,{start,end:PC.dateAdd(start,6),
    query:search.value,currentWeek:start===monday(today)});
  }
  async function refreshPicks(){
   if(!window.PickDeliveries||pickLoading||!isOpen())return;
   pickLoading=true;
   try{pickSnapshot=await window.PickDeliveries.read();}
   catch{pickSnapshot=pickSnapshot??null;}
   finally{pickLoading=false;if(isOpen())paintPicks();}
  }
  const render=(focusKey=document.activeElement?.dataset.warehouseArrival)=>{
   const {appointments,schedules}=calendar;
   warehouseStatus.textContent=warehouseMessage||arrivalEntryMessage;
   paintPicks();
   const terms=normalizeArrivalSearch(search.value).split(/\s+/).filter(Boolean);
   const matches=item=>{
    const label=normalizeArrivalSearch(nameFor(item)+' '+calendarDepartmentName(item));
    return terms.every(term=>label.includes(term));
   };
   const filtered=terms.length?appointments.filter(matches):appointments;
   const activeSchedules=schedules.filter(rule=>rule.active===true&&(!rule.end||rule.end>=today)&&matches(rule))
    .sort((a,b)=>((Number(a.weekday)+6)%7)-((Number(b.weekday)+6)%7)||String(a.arrivalTime).localeCompare(String(b.arrivalTime)));
   body.querySelector('[data-arrivals-fixed]').innerHTML=activeSchedules.map(rule=>{
    const weekday=Number(rule.weekday),delay=Number(rule.deliveryDays),due=weekDays[(weekday+delay)%7];
    const after=delay===0?'in giornata':delay===1?'il giorno dopo':'dopo '+delay+' giorni';
    return '<section class="panel" style="padding:10px;margin:6px 0"><strong>'+party(rule)+'</strong>'+
     '<p>Arrivo dello sporco: <b>'+esc(weekDays[weekday]+' '+(rule.arrivalTime||''))+'</b><br>'+
     'Riconsegna del pulito: <b style="color:#12552e">'+esc(due+' '+(rule.deliveryTime||'')+' · '+after)+'</b></p>'+
     (rule.start?'<small>Valido dal '+esc(shortDate(rule.start))+(rule.end?' al '+esc(shortDate(rule.end)):'')+'</small>':'')+'</section>';
   }).join('')||'<p>Nessun programma fisso attivo o futuro per questa ricerca.</p>';
   const days=floorCalendarWeek(filtered,start);
   const hasMatches=days.some(day=>day.arrivals.length||day.deliveries.length);
   results.innerHTML=`<p><strong>${shortDate(start)} – ${shortDate(days[6].day)}</strong></p>
    ${terms.length&&!hasMatches?'<p>Nessun arrivo o consegna corrisponde alla ricerca in questa settimana.</p>':days.map(({day,arrivals,deliveries})=>`<section class="panel" style="padding:12px;margin:8px 0"><h3>${weekDays[PC.weekday(day)]} ${shortDate(day)}</h3><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));gap:12px"><div><strong>Arrivo dello sporco</strong>${itemList(arrivals,false)}</div><div>${cleanTitle}${itemList(deliveries,true)}</div></div></section>`).join('')}`;
   if(focusKey)Array.from(results.querySelectorAll('[data-warehouse-arrival]'))
    .find(input=>input.dataset.warehouseArrival===focusKey)?.focus({preventScroll:true});
  };
  async function readWarehouse(week){
   const {data:rows,error}=await appSupabase.rpc('laundry_calendar_warehouse_arrival_read',{p_start:week});
   if(error||!Array.isArray(rows))throw Error('Stato magazzino non disponibile.');
   return new Map(rows.map(row=>[arrivalKey(row.id,row.arrival),row.markedByName??null]));
  }
  async function loadWarehouse(){
   const request=++weekRequest;
   warehouseReady=false;
   warehouse.clear();
   warehouseMessage='Caricamento stato magazzino…';
   arrivalEntryMessage='';
   render();
   try{
    const receipts=await readWarehouse(start);
    if(request!==weekRequest||!isOpen())return;
    warehouse=receipts;
    warehouseReady=true;
    warehouseMessage='';
   }catch{
    if(request!==weekRequest||!panel.isConnected||!modal.open)return;
    warehouseMessage='Stato magazzino non disponibile. Riapri il calendario per riprovare.';
   }
   render();
  }
  async function openArrivalEntry(id,arrival,request){
   const owner=cloudUser?.email;
   const stillHere=()=>isOpen()&&request===weekRequest&&cloudUser?.email===owner;
   const ready=()=>!busy()&&!cloudStopped&&!cloudQueue.length;
   if(!ready())throw Error('Attendi il completamento del salvataggio prima di aprire il lotto.');
   const latest=await readCalendar();
   if(!stillHere())return;
   const appointment=latest.appointments.find(item=>item.id===id&&item.arrival===arrival&&!item.cancelled);
   if(!appointment)throw Error('Appuntamento cambiato. Aggiorna il calendario per aprire il lotto.');
   const lotId=Number(appointment.lotId);
   if(!lotId&&!userCan('lots_create'))throw Error('Il lotto non è ancora collegato. Serve il permesso di creare lotti.');
   if(!lotId||!db.lots.some(lot=>lot.id===lotId)){
    const snapshot=await cloudRequest('snapshot',{});
    if(!stillHere())return;
    if(!ready()||snapshot.user?.email!==owner)throw Error('I dati della postazione sono cambiati. Riprova da Controllo entrata.');
    cloudAccept(snapshot,false);
   }
   if(!ready())throw Error('Attendi il completamento del salvataggio prima di aprire il lotto.');
   if(lotId&&!db.lots.some(lot=>lot.id===lotId))throw Error('Il lotto collegato non è disponibile in Controllo entrata.');
   modal.close();
   if(lotId){await F.openLot(lotId,'entry');return;}
   const opening=newLot('',appointment.id),form=modal.querySelector('form');
   await opening;
   if(form?.isConnected&&modal.open&&form.elements.calendarId?.value!==appointment.id){
    modal.close();
    notify('Arrivo registrato. L’appuntamento non è più disponibile per aprire un nuovo lotto.');
   }
  }
  results.addEventListener('change',async event=>{
   const control=event.target.closest('[data-warehouse-arrival]'),key=control?.dataset.warehouseArrival;
   if(!key||!warehouseReady||pending.size||!userCan('lots_work'))return;
   const [id,arrival]=JSON.parse(key),received=control.checked;
   const request=weekRequest;
   pending.add(key);
   warehouseWrites++;
   results.querySelectorAll('[data-warehouse-arrival]').forEach(input=>{input.disabled=true});
   warehouseMessage='Salvataggio in corso…';
   arrivalEntryMessage='';
   warehouseStatus.textContent=warehouseMessage;
   try{
    const {data:state,error}=await appSupabase.rpc('laundry_calendar_warehouse_arrivals',{p_appointment:id,p_arrival:arrival,p_received:received});
    if(error||state?.received!==received)throw Error();
    if(request!==weekRequest||!panel.isConnected||!modal.open)return;
    if(received)warehouse.set(key,undefined);else warehouse.delete(key);
    warehouseMessage='';
    requestRefresh();
    if(received){
     warehouseStatus.textContent='Arrivo registrato. Apertura del lotto…';
     try{await openArrivalEntry(id,arrival,request);}
     catch(error){
      const message='Arrivo registrato. '+error.message;
      if(isOpen())arrivalEntryMessage=message;else notify(message);
     }
    }
   }catch{
    if(request!==weekRequest||!panel.isConnected||!modal.open)return;
    warehouseMessage='Modifica non confermata. Riapri il calendario per verificare lo stato.';
   }finally{
    pending.delete(key);
    if(request===weekRequest&&panel.isConnected&&modal.open){
     const active=document.activeElement;
     const focused=active?.dataset.warehouseArrival||(active===document.body?key:null);
     render(focused);
     if(refreshQueued)requestRefresh();
    }
   }
  });
  search.addEventListener('input',()=>render());
  body.querySelectorAll('[data-week]').forEach(control=>control.onclick=()=>{
   if(pending.size)return;
   const offset=Number(control.dataset.week);
   start=offset?PC.dateAdd(start,offset):monday(new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome'}).format(new Date()));
   void loadWarehouse();
   requestRefresh();
  });

  // Refresh only this open calendar. A short debounce groups office writes and receipt updates.
  let refreshQueued=false,refreshRunning=false,refreshTimer=null;
  function requestRefresh(){
   if(!isOpen()||document.hidden)return;
   refreshQueued=true;
   if(!refreshRunning&&!pending.size&&!refreshTimer)refreshTimer=setTimeout(refreshCalendar,180);
  }
  async function refreshCalendar(){
   refreshTimer=null;
   if(!isOpen()||document.hidden||pending.size)return;
   refreshQueued=false;
   refreshRunning=true;
   void refreshPicks();
   const request=weekRequest,writes=warehouseWrites;
   try{
    const [next,receipts]=await Promise.all([readCalendar(),readWarehouse(start)]);
    if(!isOpen())return;
    if(request!==weekRequest||writes!==warehouseWrites||pending.size){refreshQueued=true;return;}
    const nextVersion=JSON.stringify(next);
    const sameReceipts=receipts.size===warehouse.size&&Array.from(receipts).every(([key,name])=>warehouse.get(key)===name);
    if(nextVersion===calendarVersion&&warehouseReady&&sameReceipts&&!warehouseMessage)return;
    calendar=next;
    calendarVersion=nextVersion;
    warehouse=receipts;
    warehouseReady=true;
    warehouseMessage='';
    render();
   }catch{
    if(isOpen()&&!warehouseReady&&request===weekRequest)warehouseStatus.textContent='Stato magazzino non disponibile. Riprovo automaticamente.';
   }finally{
    refreshRunning=false;
    if(refreshQueued)requestRefresh();
   }
  }

  void refreshPicks();
  await loadWarehouse();
  if(!isOpen())return;
  let liveConnected=false,lastRefreshCheck=Date.now();
  const channel=appSupabase.channel('mycroclean:calendar',{config:{private:true}})
   .on('broadcast',{event:'changed'},requestRefresh)
   .subscribe(status=>{
    liveConnected=status==='SUBSCRIBED';
    if(liveConnected)requestRefresh();
   });
  const refreshCheck=setInterval(()=>{
   if(!isOpen()){stopLiveCalendar();return;}
   if(!liveConnected||Date.now()-lastRefreshCheck>=60000){
    lastRefreshCheck=Date.now();
    requestRefresh();
   }
  },12000);
  function stopLiveCalendar(){
   clearInterval(refreshCheck);
   clearTimeout(refreshTimer);
   document.removeEventListener('visibilitychange',requestRefresh);
   window.removeEventListener('online',requestRefresh);
   modal.removeEventListener('close',stopLiveCalendar);
   void appSupabase.removeChannel(channel);
  }
  modal.addEventListener('close',stopLiveCalendar);
  document.addEventListener('visibilitychange',requestRefresh);
  window.addEventListener('online',requestRefresh);
 }catch(error){
  if(panel.isConnected&&modal.open)body.textContent='Impossibile caricare il calendario. Chiudi e riprova. '+calendarError(error);
 }
};
F.products=function(){if(busy())return notify('Attendi la registrazione in corso.');if(!cloudUser)return;setMode(true);F.screen='products';current=null;page='Reparto';F.drawProductsConsult()};
F.drawProductsConsult=function(){
 if($('#productConsultRoot'))return;
 shell('<section id="productConsultRoot" class="product-consult"></section>','Consulta prodotti','entry');
 window.ProductConsult?.mount($('#productConsultRoot'));
};
F.chat=function(){if(busy())return notify('Attendi la registrazione in corso.');setMode(true);F.screen='chat';current=null;page='Reparto';F.drawChat()};
F.drawChat=function(){shell('<div id="lotChatRoot"></div>','Chatta','entry');window.LotChat?.render()};
F.home=function(){if(busy())return notify('Attendi la registrazione in corso.');setMode(true);F.screen='home';F.feedback=null;current=null;page='Reparto';F.draw();window.scrollTo({top:0,behavior:'instant'});void F.refresh()};
F.ddt=function(){if(busy())return notify('Attendi la registrazione in corso.');if(!window.DdtReturns)return notify('Ricarica la pagina per aprire i DDT.');setMode(true);F.screen='ddt';F.feedback=null;current=null;page='DDT fornitori · Airtable';DdtReturns.view()};
F.labels=function(){
 if(busy())return notify('Attendi la registrazione in corso.');
 if(!userCan('products_manage'))return notify('Non sei abilitato alla gestione delle etichette.');
 if(F.screen!=='labels')F.labelsReturn=current?{id:current.id,phase:F.phase}:null;
 setMode(true);F.screen='labels';current=null;page='Etichette';F.drawLabels();
};
F.drawLabels=function(){
 // Do not rebuild the iframe on background data refresh: preserve layout edits.
 if($('#floorLabelsHeader')&&$('#app iframe'))return;
 labelsView();$('#app').classList.remove('floor-lot','floor-repairs');
 $('#app .heading')?.remove();
 // L'editor incorpora già la propria intestazione. Non spostare l'iframe:
 // il browser lo ricaricherebbe, perdendo le modifiche locali al layout.
 const app=$('#app'),header=document.createElement('div');
 header.id='floorLabelsHeader';
 header.innerHTML=`<details class="labels-nav"><summary>Menu reparto</summary>
  ${repartoBar()}${repartoDock()}
  ${button('Segnala un problema','floor.problem()','problem')}
 </details>`;
 const select=$('#app button[onclick="go(\'Prodotti\')"]');
 if(select){select.textContent=F.labelsReturn?'← Torna al lotto':'← Torna al reparto';select.onclick=()=>F.back();header.prepend(select);}
 app.prepend(header);
 positionRepartoPage(app);
};
F.mask=function(){if(busy())return notify('Attendi la registrazione in corso.');if(!window.MaskStock)return notify('Ricarica la pagina per aprire le mascherine.');setMode(true);F.screen='mask';F.feedback=null;current=null;page='Mascherine · Confezionamento';MaskStock.view()};
F.decorateMask=function(){if(!F.active||F.screen!=='mask')return;const app=$('#app');app.classList.remove('floor-lot','floor-repairs');app.querySelector('.heading')?.remove();const header=document.createElement('div');header.id='floorMaskHeader';header.innerHTML=top('Mascherine · Carico e scarico','entry')+'<div class="tools"><button class="floor-button" onclick="MaskStock.load()">Aggiorna giacenza</button><button class="floor-button" onclick="floor.instructions()">Come si usa</button></div>';mountRepartoHeader(header)};
F.decorateDdt=function(){if(!F.active||F.screen!=='ddt')return;const app=$('#app');app.classList.remove('floor-lot','floor-repairs');app.querySelector('.heading')?.remove();const header=document.createElement('div');header.id='floorDdtHeader';header.innerHTML=top('DDT fornitori · Rientri','entry')+'<p>Conta i pezzi ricevuti, scegli fornitore e DDT, poi premi Registra rientro.</p><button class="floor-button" onclick="DdtReturns.load()">Aggiorna elenco DDT</button>';mountRepartoHeader(header)};
F.back=function(){if(busy())return notify('Attendi la registrazione in corso.');if(F.screen==='labels'){const back=F.labelsReturn;F.labelsReturn=null;if(back)return F.openLot(back.id,back.phase);return F.home()}if(F.screen==='repair'){if(repairProductCode)repairDetail(repairLotId);else F.repairs()}else if(F.screen==='lot')F.list(F.finishedReturn?'finished':F.phase);else if(F.screen==='machines'&&F.machineDepartment)F.machines();else F.home()};
F.office=function(){if(busy())return notify('Attendi la registrazione in corso.');setMode(false);current=null;go('Dashboard')};
F.refresh=async function(background=false){
 if(background){await cloudCheckView();return;}
 if(F.loading||busy())return;
 const request=++F.request,controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
 const screen=F.screen,phase=F.phase,lotId=current?.id,owner=cloudUser?.email;
 const sameView=()=>F.active&&request===F.request&&F.screen===screen&&F.phase===phase&&current?.id===lotId&&cloudUser?.email===owner;
 const scannerInUse=()=>screen==='lot'&&!!$('#scan')?.value.trim();
 F.loading=true;F.error='';
 try{
  await cloudFlush();
  if(!sameView()||busy()||scannerInUse())return;
  const revision=cloudRevision;
  const snap=await cloudBootDeadline(cloudRequest(),controller.signal);
  if(!sameView()||busy()||cloudStopped||cloudQueue.length||cloudRevision!==revision||snap.revision<revision||scannerInUse())return;
  cloudAccept(snap,false);
  await cloudBootDeadline(Promise.all([pRpc('read'),washRpc('read'),dryRpc('read')]),controller.signal);
 }catch(e){if(sameView())F.error=pError(e)}finally{
  clearTimeout(timer);F.loading=false;
  if(sameView()&&!busy()&&!scannerInUse()){if(screen==='lot')F.decorate();else F.draw()}
 }
};
F.draw=function(){if(!F.active||!cloudUser)return;if(F.screen==='products')return F.drawProductsConsult();if(F.screen==='labels')return F.drawLabels();if(F.screen==='ddt')return window.DdtReturns?.view();if(F.screen==='mask')return window.MaskStock?.view();if(F.screen==='lot')return F.decorate();if(F.screen==='maintenance')return drawMaintenance();if(F.screen==='chat')return F.drawChat();if(F.screen==='machines')return drawMachines();if(F.screen==='water')return drawWater();if(F.screen==='lots')return drawLots();if(F.screen==='work')return drawWork();if(F.screen==='instructions')return;if(F.screen==='repairs')return drawRepairOverview();if(F.screen==='repair')return repairProductCode?drawRepairProduct(repairLotId,repairProductCode):drawRepairLot(repairLotId);
 const lots=db.lots.filter(l=>!l.archived&&(!l.rows.length||openRows(l).length));const batches=washState?.batches||[],dry=dryState?.carts||[];
 const garments=dispatchGarments();
 const counts=[lots.length,activeWashCarts().filter(b=>b.state!=='running').length+dry.filter(c=>!c.cycle||c.cycle.state==='blocked').length,lots.reduce((n,l)=>n+foldRows(l).length,0),lots.reduce((n,l)=>n+dispatchReadyRows(l,garments).length,0),db.lots.filter(l=>!l.archived).reduce((n,l)=>n+pendingRows(l).length,0)];
 shell(`<div class="floor-home-grid">${[['entry','1','Entrata','lotti aperti','floor.list(\'entry\')'],['wash','2','Lavaggio','carrelli in attesa','floor.machines()'],['fold','3','Piegatura','capi da piegare','floor.list(\'fold\')'],['out','4','Uscita','capi pronti','floor.list(\'out\')'],['repair','5','Reparto cucito','capi da riparare o etichettare','floor.repairs()']].map(([phase,n,title,unit,fn],i)=>`<button class="floor-home-card phase-${phase}" onclick="${fn}">${['entry','fold','repair','out','wash'].includes(phase)?'<span class="floor-fold-icon-label '+(['entry','repair'].includes(phase)?'floor-control-entry-label':'')+'"><img src="'+({wash:'assets/reparto-lavaggio-operatore.jpeg',entry:'assets/reparto-controllo-entrata.jpeg',fold:'assets/reparto-piegatura-operatore.jpeg',repair:'assets/reparto-cucito-operatore.jpeg',out:'assets/reparto-uscita-operatore.jpeg'}[phase])+'" alt="" width="96" height="64"><span>'+({wash:'Lavaggio',entry:'Controllo entrata',fold:'Piegatura',repair:'Reparto cucito',out:'Uscita'}[phase])+'</span></span>':['entry','wash','repair'].includes(phase)?'<img class="floor-department-icon '+(phase==='entry'?'floor-entry-icon':'')+'" src="'+({entry:'assets/reparto-entrata.jpeg',wash:'assets/reparto-lavaggio-operatore.jpeg',fold:'assets/reparto-piegatura-operatore.jpeg',repair:'assets/reparto-cucito-operatore.jpeg'}[phase])+'" alt="" width="100" height="100">':'<span class="floor-step">'+n+'</span>'}${['entry','fold','repair','out','wash'].includes(phase)?'':'<h2>'+title+'</h2>'}<strong>${i===1&&(!washState||!dryState)?'—':counts[i]}</strong><span>${unit}</span><span class="floor-card-link">Apri →</span></button>`).join('')}<button type="button" class="floor-home-card phase-quality" onclick="floor.list('quality')">
 <img class="home-quality-icon" src="assets/reparto-qualita.svg" alt=""><h2>Controllo qualità</h2><strong>${db.lots.filter(qualityLot).length}</strong>
 <span>lotti aperti con capi</span><span class="floor-card-link">Apri →</span>
 </button><button type="button" class="floor-home-card phase-repair" onclick="floor.maintenance()"><span class="floor-fold-icon-label floor-maintenance-icon-label"><img src="assets/reparto-guasti-manutenzioni.jpeg" alt="" width="96" height="64"><span>Guasti e manutenzioni</span></span><strong>${prod?(prod.tickets||[]).filter(t=>t.status!=='closed').length:'—'}</strong><span>segnalazioni aperte</span><span class="floor-card-link">Apri →</span></button><button class="floor-home-card phase-entry" onclick="floor.ddt()"><span class="floor-step">DDT</span><h2>DDT fornitori</h2><span>Conta e registra i rientri manuali</span><span class="floor-card-link">Apri →</span></button><button class="floor-home-card phase-entry" onclick="floor.mask()"><span class="floor-step">MASK</span><h2>Mascherine</h2><span>Carica gli imbustati · Scarica 250 pezzi</span><span class="floor-card-link">Apri →</span></button></div>${F.error?`<div class="floor-warning" role="alert">Dati da aggiornare: ${esc(F.error)} ${button('Riprova','floor.refresh()')}</div>`:''}<p class="floor-updated">${F.loading?'Aggiornamento in corso…':'Dati condivisi del reparto. Verifica sempre il lotto prima di lavorare.'} ${button('Aggiorna','floor.refresh()')}</p>`,'Il tuo lavoro, da qui','entry');
};
F.list=function(phase){if(busy())return notify('Attendi la registrazione in corso.');if(phase!==F.phase&&(phase==='quality'||F.phase==='quality'))F.lotQuery='';F.phase=phase;F.finishedReturn=false;F.screen='lots';F.feedback=null;current=null;page='Reparto';setMode(true);drawLots()};
function lotSignal(l){const rows=l.rows||[];if(lotStatus(l)==='Chiuso')return {key:'finished',label:'Finito'};if(lotStatus(l)==='In lavorazione'||rows.some(r=>r.washed||r.foldedAt||['running','blocked','done'].includes(r.dryState)||r.state==='Dismesso'))return {key:'working',label:'In lavorazione'};return {key:'open',label:'Aperto'}}
const lotSearchText=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('it-IT');
function lotSearchIndex(l,products){
 const dates=[l.date,l.due].map(v=>v&&!Number.isNaN(new Date(v).getTime())?new Date(v).toLocaleDateString('it-IT'):'');
 return lotSearchText([lotno(l),l.id,l.client,l.departmentName,l.departmentId,l.date,l.due,l.airtableOrderCode,l.airtableCustomerOrder,...dates,l.notes,l.colli,lotSignal(l).label,lotStatus(l),...(l.rows||[]).flatMap(r=>{const g=products.get(r.code)||{};return [r.code,r.substituteTag,g.barcode,...(g.barcodeAliases||[]),g.name,g.type,g.dept,g.size,g.color,r.notes,r.processingName,lotRowStatus(r)]})].join(' '));
}
function deliveryKey(lot){return lotDeliveryKey(lot)}

function mountPhaseRfid(scanRow) {
 if (!scanRow || !navigator.userAgent.includes('MycrocleanRFID/') ||
     !['fold','out'].includes(F.phase) || !userCan('lots_work') || !current || current.archived ||
     scanRow.querySelector('[data-phase-rfid]')) return;
 const button=document.createElement('button');
 button.type='button'; button.className='btn'; button.dataset.phaseRfid='1';
 button.textContent=F.phase==='fold'?'Scansiona piegatura RFID':'Scansiona uscita RFID';
 button.onclick=openPhaseRfid;
 scanRow.append(button);
}
async function openPhaseRfid() {
 if (busy() || F.stopped || F.loading) return notify('Attendi il termine dell’operazione in corso.');
 const phase=F.phase, lotId=current?.id, operation=phase==='fold'?'piegatura':'uscita';
 const valid=()=>F.active && F.screen==='lot' && F.phase===phase && current?.id===lotId &&
   !current.archived && stage===(phase==='fold'?'Lavorazione':'Uscita') && userCan('lots_work');
 if(!valid()) return;
 const garments=phase==='out'?dispatchGarments():null;
 if(phase==='out'&&!readyForDispatch(current,garments)) return notify('Nessun capo pronto per l’uscita: completa almeno un capo.');
 if(phase==='out'&&!openRows(current).some(row=>readyForDiscardReturn(current,row,garments))){
   try{
     const quality=await window.LotQuality.rpc('read',{lot_id:lotId});
     if(!valid()) return;
     if(quality.enabled&&!openRows(current).some(row=>quality.released.includes(row.code))){
       show('<h2>Uscita RFID in attesa del controllo qualità</h2><p>'+esc(lotno(current))+' · '+esc(current.client)+'</p><p>Per registrare le uscite serve un controllo qualità conforme che comprenda i capi da spedire.</p><button class="btn" id="rfidOpenQuality">Controllo qualità</button> <button class="btn secondary" id="rfidCloseQuality">Chiudi</button>');
       $('#rfidOpenQuality').onclick=()=>window.LotQuality.open(lotId);
       $('#rfidCloseQuality').onclick=()=>$('#modal').close();
       return;
     }
   }catch(error){return notify('Verifica qualità prima della lettura RFID: '+error.message);}
 }
 const modal=$('#modal'), lotLabel=lotno(current);
 show('<h2>Registra '+operation+' RFID</h2><p>'+esc(lotno(current))+' · '+esc(current.client)+'</p>'+
   '<form id="phaseRfidForm"><label>Numero massimo di tag<input name="goal" type="number" value="100" min="1" max="1000" required></label><button class="btn">Inizia lettura</button></form>'+
   '<p id="phaseRfidStatus" role="status"></p><button class="btn" id="phaseRfidApply" hidden></button> <button class="btn secondary" id="phaseRfidClose">Chiudi</button>');
 const form=$('#phaseRfidForm'),status=$('#phaseRfidStatus'),apply=$('#phaseRfidApply');
 let token='', tags=[],goal=0;
 function received(event){
   const result=event.detail;
   if(!token||result?.token!==token||!modal.open||!form.isConnected) return;
   token=''; form.hidden=false;
   if(!valid()){status.textContent='Lotto o fase cambiati. Riapri la lettura.';return;}
   if(!Array.isArray(result.tags)||result.tags.length>goal||!result.tags.every(t=>typeof t==='string'&&/^(?:[A-F0-9]{2}){1,62}$/.test(t))){
     status.textContent='Lettura non valida. Ripeti la scansione.';return;
   }
   tags=[...new Set(result.tags)];
   if(!tags.length){status.textContent='Nessun tag letto.';return;}
   form.hidden=true;status.textContent=tags.length+' tag letti.';
   apply.textContent='Registra '+operation;apply.hidden=false;
 }
 window.addEventListener('mycro-rfid-result',received);
 modal.addEventListener('close',()=>window.removeEventListener('mycro-rfid-result',received),{once:true});
 $('#phaseRfidClose').onclick=()=>modal.close();
 form.onsubmit=e=>{
   e.preventDefault();if(!valid())return;
   goal=Number(form.elements.goal.value);
   token=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
   location.href='mycro-rfid://scan?count='+goal+'&token='+token;
 };
 apply.onclick=async()=>{
   if(!valid()||busy()||F.stopped||F.loading)return notify('Attendi e verifica il lotto prima di registrare.');
   apply.disabled=true; modal.close(); scanningBatch=true;
   let saved=0, index=0, interrupted='';
   const issues=[],seen=new Set();
   try{
     await cloudFlush();cloudAccept(await cloudRequest(),false);
     const exitGarments=phase==='out'?dispatchGarments():null;
     for(;index<tags.length;index++){
       const epc=tags[index];
       if(!valid()) throw Error('Lotto o fase cambiati.');
       const {rows}=await productsRead({mode:'lookup',code:epc});
       if(!valid()) throw Error('Lotto o fase cambiati.');
       if(rows.length!==1){issues.push(epc+' · '+(rows.length?'associazione ambigua':'tag sconosciuto'));continue;}
       const id=rows[0].id,row=current.rows.find(r=>r.code===id);
       if(!row){issues.push(epc+' · fuori lotto');continue;}
       if(seen.has(id)||['Uscito','Dismesso'].includes(row.state)||(phase==='fold'&&row.foldedAt)){
         issues.push(epc+' · già elaborato o dismesso');continue;
       }
       if(exitGarments){
         exitGarments.set(id,rows[0]);
         if(!readyForDispatch(current,exitGarments))throw Error('Nessun capo pronto per l’uscita. I capi in attesa restano nel lotto.');
       }
       productsHydrate(rows);productRemote.pinned=[id];
       const error=await checkedProcess(epc);
       if(error){issues.push(epc+' · '+error);continue;}
       await cloudFlush();seen.add(id);saved++;
     }
   }catch(e){interrupted='Interrotto al tag '+(index+1)+' di '+tags.length+'. '+e.message;}
   finally{scanningBatch=false;}
   if(valid())detail();
   show('<h2>Riepilogo '+operation+' RFID</h2><p>'+esc(lotLabel)+
     ' · Registrati: '+saved+' su '+tags.length+'</p>'+(interrupted?'<p>'+esc(interrupted)+'</p>':'')+
     (issues.length?'<ul>'+issues.map(m=>'<li>'+esc(m)+'</li>').join('')+'</ul>':'')+
     '<button class="btn" id="phaseRfidDone">Chiudi</button>');
   $('#phaseRfidDone').onclick=()=>modal.close();
 };
}

function dispatchGarments(){
 return new Map(db.garments.map(garment=>[garment.id,garment]));
}
function dispatchReadyRows(lot,garments=dispatchGarments()){
 return openRows(lot).filter(r=>(lotReady(r)&&r.completed&&!pendingFlags(r).length&&(!r.requiresDrying||r.dryState==='done'))||readyForDiscardReturn(lot,r,garments));
}
function readyForDiscardReturn(lot,row,garments){
 const garment=garments.get(row.code);
 return !row.held&&!!garment&&garment.client===lot.client&&customerDiscardReturnCandidate(row,garment);
}
function readyForDispatch(lot,garments){return dispatchReadyRows(lot,garments).length>0;}
function labelsPending(lot){return openRows(lot).filter(r=>r.relabel)}
function foldingLabels(lot){
 const rows=labelsPending(foldScope(lot));
 if(!rows.length)return '<p>Nessun capo da etichettare.</p>';
 const products=new Map(db.garments.map(g=>[g.id,g]));
 return '<details class="floor-missing"><summary>Da etichettare · '+rows.length+'</summary>'+rows.map(r=>{
  const garment=products.get(r.code);
  return '<div>'+productCodeLink(r.code)+'<span>'+esc(garment?.type||'Tipo non indicato')+'</span><small>'+esc(garment?.name||'')+'</small></div>';
 }).join('')+'</details>';
}
function foldingPending(lot){return openRows(lot).some(r=>lotRequiresFolding(r)&&(!(r.foldedAt||(!r.washBatchId&&r.completed))||r.relabel))}
function foldingWorked(lot){return !lot.archived&&!foldingPending(lot)&&(lot.rows||[]).some(r=>r.foldedAt||r.completed)}
function foldScope(lot){return F.phase==='fold'?{...lot,rows:lot.rows.filter(r=>lotRequiresFolding(r)&&(!F.foldDepartment||foldingDepartment(r,washState)===F.foldDepartment))}:lot}
F.cantieri=function(){F.selectFoldDepartment('site')};
F.selectFoldDepartment=function(key){if(busy())return;F.foldDepartment=key;F.lastPhaseScan=null;F.feedback=null;F.productStatus='';F.productQuery='';F.productPage=1;F.lotQuery='';F.workedFoldQuery='';F.list('fold')};
function foldingTiles(){
 const rows=db.lots.filter(l=>!l.archived).flatMap(l=>foldRows(l));
 return '<div class="floor-fold-departments">'+[['clean','Piegatura in clean room'],['water','Piegatura reparto acqua'],['site','Piegatura reparto cantieri']].map(([key,label])=>'<button type="button" class="floor-fold-department '+(F.foldDepartment===key?'selected':'')+'" aria-pressed="'+(F.foldDepartment===key)+'" onclick="floor.selectFoldDepartment(\''+key+'\')">'+'<img class="floor-department-icon" src="'+({clean:'assets/reparto-clean-room-operatore.jpeg',water:'assets/reparto-piegatura-acqua.png',site:'assets/reparto-cantieri.jpeg'}[key])+'" alt="" width="100" height="100">'+'<h2>'+label+'</h2><strong>'+rows.filter(r=>foldingDepartment(r,washState)===key).length+'</strong><span>capi da piegare</span></button>').join('')+'</div><p class="floor-explain">La destinazione segue Tipo lavorazione nella scheda prodotto: Acqua, Cantieri o Clean room. Il lavaggio a secco non assegna automaticamente la Clean room.</p>'+button('Tutti i reparti','floor.selectFoldDepartment(null)')+(rows.some(r=>foldingDepartment(r,washState)==='unknown')?button('Percorso da verificare','floor.selectFoldDepartment(\'unknown\')'):'');
}
F.openQuality=function(id){
 if(busy())return notify('Attendi la registrazione in corso.');
 const lot=db.lots.find(l=>l.id===id);
 if(!lot||!qualityLot(lot)){drawLots();return notify('Lotto non più disponibile.')}
 const revision=cloudRevision;
 $('#modal').addEventListener('close',()=>{
  if(F.active&&F.screen==='lots'&&F.phase==='quality'&&revision!==cloudRevision)drawLots();
 },{once:true});
 return window.LotQuality.open(id);
};
function qualityLot(l){return !l.archived&&openRows(l).length>0}
function drawLots(){
 const garments=F.phase==='out'?dispatchGarments():null;
 const lots=db.lots.filter(l=>F.phase==='quality'?qualityLot(l):!l.archived&&(F.phase==='finished'?lotSignal(l).key==='finished':F.phase==='entry'?lotSignal(l).key!=='finished':F.phase==='fold'?foldingPending(foldScope(l)):readyForDispatch(l,garments))).sort(lotDeliveryOrder);
 const products=new Map(db.garments.map(g=>[g.id,g]));
 F.lotSearchRows=lots.map(l=>({lot:foldScope(l),text:lotSearchIndex(foldScope(l),products)}));
 F.workedFoldRows=F.phase==='fold'?db.lots.filter(l=>!l.archived&&lotSignal(l).key!=='finished'&&foldingWorked(foldScope(l))).sort(lotDeliveryOrder).map(l=>({lot:foldScope(l),text:lotSearchIndex(foldScope(l),products)})):[];
 shell(`${F.phase==='fold'?foldingTiles():''}${F.phase==='entry'?`<div class="floor-new-lot">${button('Apri nuovo lotto','floor.newLot()','primary',userCan('lots_create')?'':'disabled')}${!userCan('lots_create')?'<p>Creazione lotti riservata agli operatori abilitati.</p>':''}${button('Lotti finiti · '+db.lots.filter(l=>!l.archived&&lotSignal(l).key==='finished').length,"floor.list('finished')")}</div>`:''}<p class="floor-lead">${F.phase==='quality'?'Scegli un lotto per registrare il controllo o ricontrollare un capo sistemato.':F.phase==='finished'?'Qui trovi automaticamente i lotti con tutti i capi usciti o dismessi.':'Scegli il lotto.'}${F.phase==='quality'?'':' Controlla reparto e cliente prima di scansionare.'}</p>
 <div class="floor-lot-search"><label for="floorLotSearch">Cerca lotti</label><div><input id="floorLotSearch" type="search" value="${esc(F.lotQuery||'')}" placeholder="Numero lotto, reparto, azienda, codice capo, utilizzatore…" oninput="floor.searchLots(this.value)"><button type="button" class="floor-button" onclick="floor.clearLotSearch()">Azzera ricerca</button></div><p id="floorLotSearchCount" role="status" aria-live="polite"></p></div>
 ${F.phase==='entry'?'<p class="floor-lot-legend"><span class="legend-open">Aperto</span><span class="legend-working">In lavorazione</span><span class="legend-finished">Finito</span></p>':''}<div class="floor-lots" id="floorLotResults"></div>
 ${F.phase==='fold'?`<details id="workedFoldingLots" ${F.workedFoldOpen?'open':''} ontoggle="floor.workedFoldOpen=this.open"><summary><b>Lotti già lavorati · ${F.workedFoldRows.length}</b></summary><div class="floor-lot-search"><label for="workedFoldSearch">Cerca nei lotti già lavorati</label><div><input id="workedFoldSearch" type="search" value="${esc(F.workedFoldQuery||'')}" placeholder="Numero lotto, cliente, reparto o codice capo…" oninput="floor.searchWorkedFolding(this.value)"><button type="button" class="floor-button" onclick="floor.clearWorkedFolding()">Azzera ricerca</button></div><p id="workedFoldCount" role="status" aria-live="polite"></p></div><div id="workedFoldResults" class="floor-lots"></div></details>`:''}`,entryListVisible()?'Controllo entrata':phaseNames[F.phase],F.phase);
 F.drawLotResults();
 F.drawWorkedFolding();
}
F.searchWorkedFolding=function(value){F.workedFoldQuery=value;F.drawWorkedFolding()};
F.clearWorkedFolding=function(){F.workedFoldQuery='';const input=$('#workedFoldSearch');if(input)input.value='';F.drawWorkedFolding();input?.focus()};
F.drawWorkedFolding=function(){
 const host=$('#workedFoldResults');if(!host)return;
 const words=lotSearchText(F.workedFoldQuery||'').trim().split(/\s+/).filter(Boolean);
 const all=F.workedFoldRows||[],lots=all.filter(x=>words.every(w=>x.text.includes(w))).map(x=>x.lot);
 $('#workedFoldCount').textContent=lots.length+' lotti trovati su '+all.length;
 host.innerHTML=lots.map(l=>`<button data-floor-lot-id="${Number(l.id)}" class="floor-lot-choice phase-fold" onclick="floor.openLot(${Number(l.id)},'fold')"><span>${esc(lotno(l))}</span>${lotOrderMarkup(l)}<strong>${esc(l.client)}</strong><span>${esc(l.departmentName||'Reparto non indicato')}</span>${String(l.notes||'').trim()?`<span class="lot-list-notes"><b>Note del lotto</b><span>${esc(l.notes)}</span></span>`:''}<span>Piegatura completata · ${l.rows.length} capi nel lotto</span><b>Apri lotto →</b></button>`).join('')||'<p class="floor-empty">'+(words.length?'Nessun lotto lavorato corrisponde alla ricerca.':'Nessun lotto già lavorato.')+'</p>';
};
F.searchLots=function(value){F.lotQuery=value;F.drawLotResults()};
F.clearLotSearch=function(){F.lotQuery='';const input=$('#floorLotSearch');if(input)input.value='';F.drawLotResults();input?.focus()};
F.drawLotResults=function(){
 const host=$('#floorLotResults');if(!host)return;
 const words=lotSearchText(F.lotQuery||'').trim().split(/\s+/).filter(Boolean);
 const all=F.lotSearchRows||[],lots=all.filter(x=>words.every(w=>x.text.includes(w))).map(x=>x.lot);
 $('#floorLotSearchCount').textContent=lots.length+' lotti trovati su '+all.length;
 const card=l=>{
  const missing=F.phase==='out'?openRows(l).length:null;
  return `<button data-floor-lot-id="${Number(l.id)}" class="floor-lot-choice phase-${F.phase==='finished'?'entry':F.phase} ${['entry','finished'].includes(F.phase)?'floor-lot-'+lotSignal(l).key:''}" onclick="${F.phase==='quality'?'floor.openQuality('+Number(l.id)+')':"floor.openLot("+Number(l.id)+",'"+F.phase+"')"}">
 <span class="floor-lot-identity"><small>REPARTO</small><strong>${esc(l.departmentName||'Reparto non indicato')}</strong></span>
 <span class="floor-lot-identity floor-lot-client"><small>CLIENTE</small><strong>${esc(l.client||'Cliente non indicato')}</strong></span>${String(l.notes||'').trim()?`<span class="lot-list-notes"><b>Note del lotto</b><span>${esc(l.notes)}</span></span>`:''}
 <span>${esc(lotno(l))}</span>${lotOrderMarkup(l)}${['entry','finished'].includes(F.phase)?`<span class="floor-lot-state">${lotSignal(l).label}</span><span class="floor-lot-arrival">Arrivo: ${esc(l.date?lotDate(l.date):'Data non indicata')}</span>`:''}
 ${F.phase==='fold'&&foldRows(l).some(r=>r.substituteFor)?'<strong>Sostitutivo da piegare · '+foldRows(l).filter(r=>r.substituteFor).map(r=>esc(r.substituteTag)).join(', ')+'</strong>':''}
 <span>${F.phase==='fold'?foldRows(l).length+' da piegare · '+labelsPending(l).length+' da etichettare':l.rows.length+(l.rows.length===1?' capo nel lotto':' capi nel lotto')+(F.phase==='entry'?' · '+l.rows.filter(r=>r.state==='Uscito').length+' usciti · '+openRows(l).length+' da completare':'')}${missing===null?'':` · <b>${missing} ${missing===1?'capo mancante':'capi mancanti'}</b>`}</span><span class="floor-delivery-box${deliveryKey(l)==='9999'?' is-unset':''}"><small>CONSEGNA</small><strong>${esc(deliveryKey(l)==='9999'?'Da definire':lotDeliveryDate(deliveryKey(l)))}</strong></span>${typeof pAssignmentPlaceholder==='function'?pAssignmentPlaceholder(l.id):''}<b>${F.phase==='quality'?'Apri controllo':'Apri'} →</b></button>`;
 };
 const visible=lots.filter(l=>F.phase==='finished'?lotSignal(l).key==='finished':lotSignal(l).key!=='finished');
 $('#floorLotSearchCount').textContent=visible.length+' lotti trovati su '+all.filter(x=>F.phase==='finished'?lotSignal(x.lot).key==='finished':lotSignal(x.lot).key!=='finished').length;
 host.innerHTML=visible.map(card).join('')||'<div class="floor-empty">'+(F.phase==='finished'?'Nessun lotto finito'+(words.length?' corrisponde alla ricerca.':'.'):words.length?'Nessun lotto attivo corrisponde alla ricerca.':'Nessun lotto in attesa per questa fase.')+'</div>';
};
F.openLot=async function(id,phase,fromHistory=false){const fromFinished=phase==='finished';if(fromFinished)phase='entry';if(!db.lots.some(l=>l.id===Number(id)))return notify('Lotto non disponibile. Aggiorna i dati.');if(busy())return notify('Attendi la registrazione in corso.');if(phase==='out'&&!readyForDispatch(db.lots.find(l=>l.id===Number(id))))return notify('Nessun capo pronto per l’uscita. I capi in attesa restano nel lotto.');if(F.productsLot!==Number(id)||F.phase!==phase){F.productsLot=Number(id);F.productQuery='';F.productStatus='';F.productPage=1}F.finishedReturn=fromFinished;F.phase=phase;F.screen='lot';F.feedback=null;setMode(true);openLot(Number(id));if(!current)return;lotSetStage({entry:'Entrata',fold:'Lavorazione',out:'Uscita',repair:'Riparazioni'}[phase]);
 if(!fromHistory&&!fromFinished&&!current.archived&&current.id===Number(id)&&userCan('lots_work')&&['entry','fold','out','repair'].includes(phase)){
  void appSupabase.rpc('laundry_record_lot_work_open',{p_lot:Number(id),p_phase:phase}).then(()=>{},()=>{});
 }
 await F.refresh();F.focus()};
F.newLot=async function(){if(busy()||F.creatingLot)return notify('Attendi la registrazione in corso.');if(!userCan('lots_create'))return notify('Non hai il permesso di creare lotti.');try{await newLot()}catch(e){notify(e.message)}};
const floorCreateLot=createLot;createLot=async function(e){if(!F.active)return floorCreateLot(e);if(!userCan('lots_create')){e.preventDefault();return notify('Non hai il permesso di creare lotti.')}if(F.creatingLot){e.preventDefault();return}F.creatingLot=true;try{return await floorCreateLot(e)}finally{F.creatingLot=false;if(F.active&&F.screen==='lot')F.decorate()}};
const floorOpenCreatedLot=openLot;openLot=function(id){if(F.active&&F.creatingLot){F.screen='lot';F.phase='entry';F.feedback=null;F.productQuery='';F.productPage=1;F.productsLot=Number(id);F.productsOpen=false;}return floorOpenCreatedLot(id)};
F.focus=function(){if(!F.active||F.screen!=='lot'||F.stopped||$('#modal').open||window.getSelection?.()?.toString())return;const focused=document.activeElement;if(focused&&focused!==document.body&&focused.id!=='scan'&&focused.matches('input,select,textarea,button,a'))return;$('#scan')?.focus({preventScroll:true})};
function entryCart(){
 const choice=washChoiceParts();
 const batches=(washState?.batches||[]).filter(b=>b.lot_id===current?.id&&b.program_id===choice?.[0]&&b.machine_id===choice?.[1]&&['gathering','ready','blocked'].includes(b.state));
 return batches.find(b=>b.state==='gathering')||batches.at(-1);
}
function progress(){
 const b=entryCart(),o=washOptions().find(o=>o.key===washChoice),q=b?.quantity||0,cap=b?.capacity||o?.m.capacity;
 const allowed=!!b&&q>0&&washCanOperate(b),waiting=b&&washQueueWaiting(b);
 return `<div class="floor-counter phase-entry"><span>CARRELLO IN PREPARAZIONE</span>${washLotIdentity(b||{lot_id:current?.id})}<strong>${q} <small>/ ${cap||'—'} capi</small></strong><span>${esc(b?.program_name||o?.t.name||'Scegli il programma e la macchina qui sopra')}</span><progress value="${q}" max="${cap||1}" aria-label="Riempimento carrello"></progress><div class="floor-start-actions">${button('Avvia macchina','floor.startEntryMachine()','primary',allowed?'':'disabled')}<p>${!b||!q?'Scansiona almeno un capo per avviare la macchina.':!allowed?'Avvio riservato agli operatori abilitati.':waiting?esc(washOccupiedLabel(b))+'. La macchina scelta è occupata. Puoi scegliere un’altra macchina libera compatibile oppure attendere.':'Puoi avviare anche un carrello parziale. Scegli macchina e programma, poi conferma la partenza.'}</p></div></div>`;
}
F.startEntryMachine=function(){
 if(!F.active||F.screen!=='lot'||F.phase!=='entry'||!current)return;
 if(busy())return notify('Attendi la registrazione in corso.');
 const b=entryCart();
 if(!b||!(b.quantity>0))return notify('Scansiona almeno un capo nel carrello selezionato.');
 if(!washCanOperate(b))return notify(washSkillMessage());
 washStartDialog(b.id);
};
function phaseProgressMarkup(lot,phase,garments,lastCode){
 const folding=phase==='fold', doneLabel=folding?'Piegati':'Usciti', leftLabel=folding?'Da piegare':'Da uscire';
 const products=new Map(garments.map(g=>[g.id,g])), groups=new Map();
 let done=0,total=0;
 const phaseRows=(folding?foldScope(lot):lot).rows;
 for(const row of phaseRows){
   if(row.state==='Dismesso')continue;
   const g=products.get(row.code);
   const type=String(g?.type||row.type||'Tipo non indicato').trim()||'Tipo non indicato';
   const key=type.toLocaleLowerCase('it');
   if(!groups.has(key))groups.set(key,{type,done:0,left:[]});
   const group=groups.get(key);
   const finished=row.state==='Uscito'||(folding&&(row.foldedAt||(!row.washBatchId&&row.completed)));
   total++;
   if(finished){group.done++;done++;}
   else group.left.push(productBarcode(g)||row.code);
 }
 const exited=phaseRows.filter(r=>r.state==='Uscito').length;
 if(folding&&lastCode&&!phaseRows.some(row=>row.code===lastCode))lastCode=null;
 const last=products.get(lastCode);
 const lastLine=lastCode?'<p><b>Ultimo capo registrato</b> · '+esc(last?.type||'Tipo non indicato')+' · '+esc(productBarcode(last)||lastCode)+'</p>':'';
 const body=[...groups.values()].sort((a,b)=>a.type.localeCompare(b.type,'it')).map(g=>{
   const label=g.left.length?'<details><summary>'+esc(g.type)+'</summary>'+g.left.map(code=>'<div><code>'+esc(code)+'</code></div>').join('')+'</details>':esc(g.type);
   return '<tr><td>'+label+'</td><td>'+g.done+'</td><td>'+g.left.length+'</td></tr>';
 }).join('');
 return '<h2>'+ (folding?'Piegatura':'Uscita')+' · '+esc(lotno(lot))+'</h2><p><b>'+done+' '+doneLabel.toLowerCase()+' · '+(total-done)+' '+leftLabel.toLowerCase()+'</b> · '+total+' capi nel lotto</p>'+(folding?'<p><b>'+exited+' uscite registrate</b> · '+(total-exited)+' capi ancora da completare. Per i prodotti previsti, l’uscita è automatica dopo piegatura e controllo qualità conforme.</p>':'')+lastLine+
   (body?'<table style="width:100%;table-layout:auto;min-width:0"><thead><tr><th>Tipologia</th><th>'+doneLabel+'</th><th>'+leftLabel+'</th></tr></thead><tbody>'+body+'</tbody></table>':'');
}
function updatePhaseProgress(){
 const counter=document.getElementById('floorScanOutcome');
 if(counter&&F.phase==='fold')counter.innerHTML=foldCounterMarkup();
 const exitTotals=document.getElementById('floorExitTotals');
 if(exitTotals&&F.phase==='out'&&current){
  const markup=exitSummary();
  if(exitTotals._progressMarkup!==markup){exitTotals.innerHTML=markup;exitTotals._progressMarkup=markup;}
 }
 const host=document.getElementById('floorPhaseProgress');
 if(!host||!current||!['fold','out'].includes(F.phase))return;
 const lot=F.phase==='out'?{...current,rows:exitDisplayRows()}:current;
 const markup=phaseProgressMarkup(lot,F.phase,db.garments,F.lastPhaseScan?.lot===current.id&&F.lastPhaseScan.phase===F.phase?F.lastPhaseScan.code:null);
 if(host._progressMarkup!==markup){host.innerHTML=markup;host._progressMarkup=markup;}
}
function exitDisplayRows(){return cloudBase?.lots?.find(l=>l.id===current.id)?.rows||current.rows;}
function exitSummary(){const rows=exitDisplayRows().filter(r=>r.state!=='Dismesso'),loaded=rows.filter(r=>r.state==='Uscito').length,missing=rows.filter(r=>r.state!=='Uscito'),working=missing.filter(r=>!lotReady(r)).length;return `<div class="floor-exit-numbers"><div><strong>${loaded}</strong><span>CARICATI</span></div><div><strong>${working}</strong><span>IN LAVORAZIONE</span></div><div><strong>${missing.length}</strong><span>MANCANTI</span></div></div><p class="floor-explain">Mancanti alla spedizione: capi del lotto non ancora usciti, compresi quelli in lavorazione. Non indica uno smarrimento.</p><button type="button" class="floor-button secondary" onclick="floor.showMissingProducts()">Mostra i mancanti (${missing.length})</button>`}
function foldingLotContext(lot){
 const notes=String(lot.notes||'');
 return '<section class="floor-fold-lot-context" aria-label="Dati e note del lotto"><div class="floor-fold-lot-identity"><span>Cliente</span><strong>'+esc(lot.client||'Cliente non indicato')+'</strong><span>Reparto</span><strong>'+esc(lot.departmentName||'Reparto non indicato')+'</strong></div><div class="floor-fold-lot-notes"><h2>Note del lotto</h2><p dir="auto">'+esc(notes.trim()?notes:'Nessuna nota per questo lotto.')+'</p></div></section>';
}
F.decorate=function(){if(!F.active||F.screen!=='lot'||!current)return;const scanWasFocused=document.activeElement===$('#scan'),scanLot=current.id,scanPhase=F.phase,scanX=window.scrollX,scanY=window.scrollY;const app=$('#app');app.classList.add('floor-lot');app.dataset.floorPhase=F.phase;app.querySelector('#floorLotHeader')?.remove();const header=document.createElement('div');header.id='floorLotHeader';header.innerHTML=top(lotSignal(current).key==='finished'?'Lotto finito':phaseNames[F.phase],F.phase)+(lotSignal(current).key==='finished'?'<p class="notice">Tutti i capi sono usciti o dismessi. Questo lotto è nella sezione Lotti finiti. '+button('Vai ai lotti finiti',"floor.list('finished')")+'</p>':'')+(F.phase==='fold'?foldingLotContext(current):'')+(window.ReplacementDispatch?.summary(current)||'');mountRepartoHeader(header);
 const scan=$('#scan'),scanRow=scan?.closest('.scan');if(scan){scan.placeholder='Scansiona qui il codice';scan.setAttribute('aria-label','Scansiona il codice del capo');scan.autocomplete='off';scan.disabled=F.stopped||!userCan('lots_work')||(F.phase==='entry'&&!F.entryReady());scanRow?.classList.add('floor-scan-row');mountPhaseRfid(scanRow);const section=scanRow?.closest('.lot-work-section'),panel=section?.closest('.lot-workspace');if(F.phase!=='entry'&&section&&panel&&panel.firstElementChild!==section)panel.prepend(section);}
 app.querySelector('.floor-missing')?.remove();const summary=app.querySelector('#floorLotSummary')||document.createElement('section');summary.id='floorLotSummary';const summaryMarkup=F.phase==='entry'?progress():F.phase==='out'?'<div id="floorExitTotals">'+exitSummary()+'</div>':`<p class="floor-lead">${F.foldDepartment==='clean'?'Clean Room · ':F.foldDepartment==='water'?'Rep. Acqua · ':F.foldDepartment==='site'?'Piegatura reparto cantieri · ':''}Controlla e piega il capo. Poi scansiona il tag.</p>${foldingLabels(current)}`;if(summary.innerHTML!==summaryMarkup)summary.innerHTML=summaryMarkup;if(F.phase!=='entry'||!summary.isConnected)header.after(summary);if(['fold','out'].includes(F.phase)){const counts=document.createElement('section');counts.id='floorPhaseProgress';counts.className='panel';counts.style.padding='12px';summary.prepend(counts);updatePhaseProgress();}
 app.querySelector('#floorScanOutcome')?.remove();
 if(['entry','fold','out'].includes(F.phase)&&scanRow){
  const feedback=document.createElement('div');feedback.id='floorScanOutcome';
  feedback.hidden=F.phase==='entry'&&!F.feedback;
  if(!feedback.hidden)feedback.innerHTML=feedbackMarkup();
  scanRow.before(feedback);
 }
 else if(F.phase!=='fold'&&F.feedback){const feedback=document.createElement('div');feedback.innerHTML=feedbackMarkup();summary.append(feedback)}
 if(!$('#floorLotTools')){const tools=document.createElement('div');tools.id='floorLotTools';tools.className='floor-lot-tools';tools.innerHTML=(F.phase==='entry'&&userCan('lots_create')?button('Apri nuovo lotto','floor.newLot()','primary'):'')+button('Il mio lavoro','floor.work()')+button('Cambia lotto','floor.list(\''+F.phase+'\')')+button('Reparto cucito del lotto','floor.repairLot('+current.id+')')+button('Aggiorna','floor.refresh()')+(F.phase==='fold'?button('Vedi 4 esempi','floor.examples(0)'):'');app.append(tools)}
 if(!userCan('production_execute'))app.querySelectorAll('button[onclick^="washStartDialog"],button[onclick^="washInterrupt"]').forEach(b=>b.disabled=true);
 if(F.phase==='entry'){const carts=$('#washCarts');if(carts)for(const card of carts.querySelectorAll('[data-wash-batch]')){const b=washState?.batches.find(b=>b.id===card.dataset.washBatch);card.hidden=!b||!['gathering','ready','blocked','running','estimated'].includes(b.state);for(const btn of card.querySelectorAll('button[onclick^="washStartDialog"]'))btn.hidden=!b||!['gathering','ready','blocked'].includes(b.state);card.querySelectorAll('button[onclick*="delete_batch"]').forEach(el=>el.hidden=true)} }
 F.entryOrder();
 // Camera controls must remain outside the office-only collapsed section.
 const cameraTools=$('#phoneScanTools');
 if(scanRow&&cameraTools){scanRow.after(cameraTools);cameraTools.classList.add('floor-camera-tools');cameraTools.querySelectorAll('button,select').forEach(el=>el.disabled=!!scan?.disabled);}
 F.entryTypeSummary();F.productList();F.focus();
 // Moving a focused scanner section detaches it and drops keyboard focus in browsers.
 // Keep the operator's position through cart refreshes, including the next layout frame.
 if(scanWasFocused){
  const restore=()=>{
   const input=$('#scan'),focused=document.activeElement;
   if(!F.active||F.screen!=='lot'||current?.id!==scanLot||F.phase!==scanPhase||F.stopped||$('#modal')?.open||!input||input.disabled||input.readOnly)return;
   if(focused&&focused!==document.body&&focused!==input)return;
   input.focus({preventScroll:true});
   window.scrollTo({left:scanX,top:scanY,behavior:'instant'});
  };
  restore();requestAnimationFrame(restore);
 }
};
F.entryReady=function(){if(!washState||!washChoice)return false;const option=washOptions().find(o=>o.key===washChoice);return !!(option&&Number(option.m.capacity)>0)||washChoice.startsWith('plain:')&&ensureProcessing().some(p=>p.id===washChoice.slice(6)&&p.active&&!p.wash)};
F.entryOrder=function(){if(F.phase!=='entry')return;const route=$('#entryProcessing')?.closest('.lot-work-section'),scan=$('#scan'),section=scan?.closest('.lot-work-section'),panel=section?.closest('.lot-workspace'),summary=$('#floorLotSummary');if(!route||!section||!panel||route===section)return;route.classList.add('floor-route');if(!route.querySelector('.floor-route-title'))route.insertAdjacentHTML('afterbegin','<h2 class="floor-route-title">1. Scegli il percorso e il tipo di lavaggio</h2>');if(panel.firstElementChild!==route)panel.prepend(route);if(route.nextElementSibling!==summary)route.after(summary);if(summary.nextElementSibling!==section)summary.after(section);if(!section.querySelector('.floor-scan-step'))section.insertAdjacentHTML('afterbegin','<h2 class="floor-scan-step">2. Scansiona il codice del capo</h2>');let help=section.querySelector('.floor-route-help');if(!help){help=document.createElement('p');help.className='floor-route-help';help.setAttribute('role','status');section.querySelector('.floor-scan-step').after(help)}const ready=F.entryReady();help.textContent=ready?'Percorso scelto. Ora puoi scansionare i capi.':'Prima scegli il percorso qui sopra. Poi potrai scansionare il codice.';scan.placeholder=ready?'Scansiona qui il codice':'Scegli prima il percorso';section.querySelectorAll('.scan button').forEach(b=>b.disabled=!ready||F.stopped||!userCan('lots_work'));};
function entryTypeCounts(lot,garments){
 const products=new Map((garments||[]).map(g=>[String(g.id),g])),counts=new Map(),seen=new Set();
 for(const row of lot?.rows||[]){
  const code=String(row.code);if(seen.has(code))continue;seen.add(code);
  const label=String(products.get(code)?.type||'Tipo non indicato').trim()||'Tipo non indicato';
  const key=label.toLocaleLowerCase('it-IT'),group=counts.get(key)||{label,count:0};group.count++;counts.set(key,group);
 }
 return {total:seen.size,groups:[...counts.values()].sort((a,b)=>a.label.localeCompare(b.label,'it'))};
}
function entryPendingSummary(rows){
 const counts=new Map(Object.keys(flagLabels).map(key=>[key,new Set()]));
 for(const row of rows){
  for(const key of pendingFlags(row))counts.get(key).add(row.code);
 }
 const badges=[...counts].filter(([,codes])=>codes.size).map(([key,codes])=>
  '<span><b>'+codes.size+'</b> '+flagLabels[key]+'</span>');
 return '<div class="floor-entry-total">Interventi da fare</div><div class="floor-entry-types">'+
  (badges.join('')||'<span>Nessun intervento aperto</span>')+'</div>';
}
F.entryPendingSummary=entryPendingSummary;
function entryCompletedCounts(lot){
 let labels=0,rewashes=0,repairMinutes=0;
 const positive=n=>Math.max(0,Number(n)||0);
 const legacyLabels=new Set((lot?.events||[]).filter(e=>/^(Intervento completato|Completata:).*etichett/i.test(e.action||'')).map(e=>String(e.code)));
 for(const row of lot?.rows||[]){
   const work=row.repairWork||[],labelWork=work.filter(w=>w.kind==='relabel');
   labels+=labelWork.length?labelWork.reduce((n,w)=>n+positive(w.quantity),0):(legacyLabels.has(String(row.code))?1:0);
   rewashes+=positive(row.rewashCycles);
   repairMinutes+=work.filter(w=>w.kind==='repair').reduce((n,w)=>n+positive(w.minutesHundredths),0)/100;
 }
 return {labels,rewashes,repairMinutes};
}
function entryCompletedSummary(lot){
 const counts=entryCompletedCounts(lot),format=n=>n.toLocaleString('it-IT',{maximumFractionDigits:2});
 return '<div class="floor-entry-completed" aria-label="Lavorazioni eseguite nel lotto">'+
 [['Etichette fatte',counts.labels],['Rilavaggi eseguiti',counts.rewashes],['Minuti di riparazione',counts.repairMinutes]].map(([label,n])=>'<div><strong>'+format(n)+'</strong><span>'+label+'</span></div>').join('')+'</div>';
}

F.entryTypeSummary=function(){
 const existing=$('#floorEntryTypes');
 if(!F.active||F.screen!=='lot'||F.phase!=='entry'||!current){existing?.remove();return}
 const heading=$('#app .floor-scan-step');if(!heading)return;
 let host=existing;if(!host){host=document.createElement('div');host.id='floorEntryTypes';host.setAttribute('role','status');host.setAttribute('aria-live','polite');heading.after(host)}
 const latest=current.rows?.at(-1)?.code;
 if(F.entryCountLot===current.id&&latest!==F.entryCountLatest)F.productPage=1;
 F.entryCountLot=current.id;F.entryCountLatest=latest;
 const {total,groups}=entryTypeCounts(current,db.garments);
 const html='<div class="floor-entry-total">Capi entrati nel lotto <strong>'+total+'</strong></div><div class="floor-entry-types">'+(groups.map(g=>'<span><b>'+g.count+'</b> '+esc(g.label)+'</span>').join('')||'<span>Nessun capo acquisito</span>')+'</div>';
 const summary=html+entryCompletedSummary(current)+entryPendingSummary(current.rows);
 if(host.innerHTML!==summary)host.innerHTML=summary;
};

function foldCounterMarkup(){
 const rows=current?foldScope(current).rows.filter(r=>r.state!=='Dismesso'):[];
 const done=rows.filter(r=>r.state==='Uscito'||r.foldedAt||(!r.washBatchId&&r.completed)).length;
 return `<section class="floor-feedback ready" role="status" aria-live="polite" aria-atomic="true"><div class="floor-feedback-heading"><strong>PIEGATI / TOTALE</strong><span class="floor-feedback-count"><b>${done} / ${rows.length}</b></span></div></section>`;
}
function feedbackMarkup(){
 if(F.phase==='fold'&&!F.feedback)return foldCounterMarkup();
 const f=F.feedback||{tone:'ready',title:'PRONTO',message:'Leggi un codice. Aspetta la risposta prima del capo successivo.'};
 const rows=F.phase==='out'&&current?exitDisplayRows().filter(r=>r.state!=='Dismesso'):null;
 const counter=rows?`<span class="floor-feedback-count"><b>${rows.filter(r=>r.state==='Uscito').length} / ${rows.length}</b><span>CARICATI</span></span>`:'';
 return `<section class="floor-feedback ${f.tone}${rows?' floor-feedback-exit':''}" role="status" aria-live="polite"><div class="floor-feedback-heading"><strong>${f.title}</strong>${counter}</div><p>${esc(f.message)}</p>${f.name?`<b>${esc(f.name)}</b>`:''}${f.bin?`<div class="floor-bin">CESTO ${esc(f.bin)}</div>`:''}</section>`;
}
// The large outcome must describe this scan, including failures before the
// workflow is reached, instead of leaving the previous garment's green result.
F.scanStatus=function(kind,code,message){
 if(!F.active||F.screen!=='lot'||!['entry','fold','out'].includes(F.phase))return;
 if(kind==='pending')F.feedback={tone:'ready',title:'REGISTRAZIONE IN CORSO',message:'Verifica e salvataggio del codice '+code+'…'};
 if(kind==='error'){
  const duplicate=F.phase==='out'&&exitAlreadyRecorded(message);
  F.feedback=duplicate?{tone:'aside',title:'GIÀ USCITO',message:'L’uscita del capo '+code+' è già conteggiata.'}
    :{tone:'stop',title:'REGISTRAZIONE NON COMPLETATA',message:(message||'Riprova la lettura.')+' · Codice: '+code};
  if(duplicate)updatePhaseProgress();
 }
 const host=$('#floorScanOutcome');if(host){host.hidden=false;host.innerHTML=feedbackMarkup();}
};
const foldDiscardMessage='DEVI IMBUSTARE CON SACCHETTO BOLLO ROSSO';
function foldDiscard(r,g){return !!(r?.discardForReturn||r?.discard||(r?.discardReview&&r?.verify)||(g&&productIsDiscard(g)))}
function asideFor(r,g){if(!r?.discardForReturn&&!productAtWashLimit(g)&&foldDiscard(r,g))return ['SCARTI DA VERIFICARE',foldDiscardMessage,'ATTENZIONE SCARTO'];if(r?.repair)return ['RIPARAZIONI','Riparazione ancora aperta. Non registrare la piegatura.'];if(r?.rewashPending)return ['RILAVAGGIO','Il capo deve essere rilavato.'];if(r?.relabel)return ['ETICHETTE','Etichettatura da completare.'];if(r?.verify||r?.replacement)return ['VERIFICHE','Serve il controllo del responsabile.'];return null}
function acknowledge(title,message,tone='stop',bin,registered=false){F.ack=(F.ack||0)+1;F.stopped=true;return new Promise(resolve=>{show(`<section class="floor-feedback ${tone}" role="alertdialog" aria-labelledby="floorAlertTitle"><h2 id="floorAlertTitle">${title}</h2><p>${esc(message)}</p>${bin?`<div class="floor-bin">CESTO ${esc(bin)}</div>`:''}<p>${registered?'Piegatura registrata.':'Questo passaggio non è stato registrato.'}</p><button type="button" class="floor-button" id="floorAcknowledge">${registered||tone==='stop'?'HO CAPITO':'MESSO DA PARTE'}</button></section>`);const modal=$('#modal');const prevent=e=>e.preventDefault();const key=e=>{if(e.key==='Enter'||e.key==='Tab'){e.preventDefault();e.stopPropagation()}};modal.addEventListener('cancel',prevent);modal.addEventListener('keydown',key,true);$('#scan')?.setAttribute('disabled','');$('#floorAcknowledge').onclick=()=>{modal.removeEventListener('cancel',prevent);modal.removeEventListener('keydown',key,true);F.stopped=false;modal.close();$('#scan')?.removeAttribute('disabled');resolve();F.focus()}})}
F.scanBlocked=async function(code,message){
 if(!F.active||F.screen!=='lot')return;
 F.feedback={tone:'stop',title:'USCITA NON REGISTRATA',message:message+' Codice: '+code};
 await acknowledge('USCITA NON REGISTRATA',message+' Codice: '+code);
};
const oldMismatch=showLotMismatch;showLotMismatch=function(code,info){if(!F.active)return oldMismatch(code,info);const lots=info.others?.length?' Lotto'+(info.others.length>1?'i':'')+' di appartenenza: '+info.others.map(l=>lotno(l)).join(', ')+'.':'';const message=info.reason+lots+' Codice: '+code;F.feedback={tone:'stop',title:'FERMATI',message};return acknowledge('FERMATI',message)};
const oldAlert=timedProductAlert;timedProductAlert=async function(title,lines,seconds,code){if(title==='Attenzione prodotto'&&(productAtWashLimit(db.garments.find(g=>g.id===code))||(['Lavorazione','Uscita'].includes(stage)&&current?.rows.find(r=>r.code===code)?.discardForReturn))){
 lines=lines.filter(line=>!line.startsWith('Prodotto segnato come SCARTO.')&&!line.startsWith('Limite lavaggi RAGGIUNTO O SUPERATO:'));
 if(!lines.length)return true;
}if(!F.active)return oldAlert(title,lines,seconds,code);F.feedback={tone:'stop',title:'FERMATI',message:lines.join(' ')};await acknowledge('FERMATI',lines.join(' ')+' Codice: '+code);return false};
// Existing mismatch checks refresh the snapshot before warningCheck is called.
// This hook routes an already-flagged garment without an extra full database read.
const oldWarning=warningCheck;warningCheck=async function(code){if(F.active&&F.screen==='lot'&&stage==='Lavorazione'){const g=db.garments.find(g=>g.id===code),r=current?.rows.find(r=>r.code===code),aside=asideFor(r,g);if(aside){const title=aside[2]||'METTI DA PARTE';F.feedback={tone:'aside',title,message:aside[1],name:g?.name,bin:aside[0]};await acknowledge(title,aside[1],'aside',aside[0]);return aside[1]}}return oldWarning(code)};
// Called after the scan refresh and customer/lot checks, before any write.
F.foldScanError=function(id){
 if(!F.active||F.screen!=='lot'||F.phase!=='fold'||!F.foldDepartment||stage!=='Lavorazione')return null;
 const row=current?.rows.find(r=>r.code===id);
 if(!row||row.state==='Dismesso')return null;
 const label='Lotto '+current.id+' · '+current.client+'. ';
 if(row.state==='Uscito')return label+'Capo già uscito. Non ripetere la piegatura.';
 const destination=foldingDepartment(row,washState);
 if(destination===F.foldDepartment)return null;
 const department={clean:'Clean Room',water:'Acqua',site:'Cantieri'}[destination];
 if(!department)return label+'Reparto di piegatura non definito. Verifica la scheda del prodotto.';
 return label+'Apri Piegatura → '+department+' per questo capo.';
};
function entryRegisteredMessage(garment,code){
 const message='Il capo '+(productBarcode(garment)||code)+' è entrato nel lotto.';
 if(!productIsDiscard(garment))return message;
 return message+(garment.rental===false?' SCARTO · Proprietà cliente.':' SCARTO.');
}
function exitRegisteredMessage(garment,code){
 if(current?.rows.find(r=>r.code===code)?.discardReturnedAt)return 'Scarto uscito';
 return 'Uscita registrata per '+(productBarcode(garment)||code)+'. Passa al capo successivo.';
}
const oldChecked=checkedProcess;checkedProcess=async function(code){if(!F.active||F.screen!=='lot')return oldChecked(code);const phase=stage,ackBefore=F.ack||0;try{const error=await oldChecked(code),productId=phase==='Entrata'?resolveBarcode(code):code,g=db.garments.find(g=>g.id===productId);if(error){if(error==='Entrata annullata.'||phase==='Uscita'&&exitAlreadyRecorded(error))return error;if((F.ack||0)===ackBefore){F.feedback={tone:'stop',title:'FERMATI',message:error,name:g?.name};await acknowledge('FERMATI',error)}}else {if(current&&['Lavorazione','Uscita'].includes(phase))F.lastPhaseScan={lot:current.id,phase:phase==='Uscita'?'out':'fold',code};updatePhaseProgress();F.feedback=phase==='Lavorazione'?null:{tone:'done',title:phase==='Entrata'?'PRODOTTO REGISTRATO':'FATTO',message:phase==='Uscita'?exitRegisteredMessage(g,code):entryRegisteredMessage(g,code),name:g?.name};if(phase==='Lavorazione'&&foldDiscard(current?.rows.find(r=>r.code===code),g)){F.feedback={tone:'aside',title:'ATTENZIONE SCARTO',message:foldDiscardMessage,name:g?.name};await acknowledge('ATTENZIONE SCARTO',foldDiscardMessage,'aside',null,true);}}return error}catch(e){F.feedback={tone:'stop',title:'FERMATI',message:e.message};await acknowledge('FERMATI',e.message);return e.message}};
const oldEnqueue=enqueueBarcode;enqueueBarcode=function(value){if(F.active&&F.stopped)return;if(F.active&&F.screen==='lot'&&F.phase==='entry'&&!F.entryReady())return notify('Scegli prima il percorso e il tipo di lavaggio.');return oldEnqueue(value)};
function machineInfo(m){const fault=prod?.tickets?.some(t=>t.machineId===m.id&&t.blocking!==false&&t.status!=='closed');if(fault)return {tone:'fault',title:'GUASTO',detail:'Avvio bloccato'};if(m.active===false)return {tone:'off',title:'NON DISPONIBILE',detail:'Macchina disattivata'};const wash=washState?.batches?.find(b=>b.machine_id===m.id&&['running','blocked'].includes(b.state));const dry=dryState?.carts?.find(c=>c.cycle?.machine_id===m.id&&['running','blocked'].includes(c.cycle.state))?.cycle;const cycle=wash||dry;if(cycle){if(cycle.state==='blocked')return {tone:'fault',title:'INTERROTTO',detail:'Da verificare prima di riavviare'+(wash?' · '+washLotLabel(wash):'')};return {tone:'running',title:Math.max(0,Math.ceil((new Date(cycle.expected_end)-Date.now())/60000))+' MIN',detail:'Tempo rimasto previsto'+(wash?' · '+washLotLabel(wash):'')}}const task=prod?.tasks?.find(t=>['running','paused'].includes(t.status)&&prod.plan?.allocations?.some(a=>a.taskId===t.id&&a.machineId===m.id));if(task)return {tone:'running',title:'OCCUPATO',detail:'Attività avviata · verifica il lavoro assegnato'};return {tone:'free',title:'LIBERO',detail:(m.capacity||'—')+' capi di capacità'}}
F.machineInfo=machineInfo;
F.machines=function(kind=null){if(busy())return notify('Attendi la registrazione in corso.');setMode(true);F.screen='machines';F.machineDepartment=['water','decon','dry','dryer'].includes(kind)?kind:null;current=null;page='Reparto';drawMachines();void F.refresh()};

function activeWashCarts(kind){return washDistinctLoads((washState?.batches||[]).filter(b=>(!kind||b.machine_kind===kind)&&['gathering','ready','running','blocked'].includes(b.state)&&(Number(b.quantity)>0||['running','blocked'].includes(b.state)))).sort(cartDeliveryOrder)}
function waterDate(){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())}
function waterAssigned(op,date=waterDate()){
 if(!op||op.active===false)return false;
 const changes=(prod?.overrides||[]).filter(x=>x.email===op.email&&x.date===date);
 if(changes.length)return !changes.some(x=>x.absent)&&changes.some(x=>pStationKind(x.station)==='water');
 return pStationKind(op.station)==='water';
}
function waterVisible(){return office()||(prod?.operators||[]).some(o=>o.email===cloudUser?.email&&waterAssigned(o))}
function waterRoster(){
 const date=waterDate();
 return (prod?.operators||[]).filter(o=>waterAssigned(o,date)).map(o=>{
  const slots=PC.daySlots(prod,o,date).slots.filter(s=>pStationKind(s.station)==='water');
  return {op:o,slots};
 }).filter(x=>x.slots.length);
}
F.water=function(){
 if(busy())return notify('Attendi la registrazione in corso.');
 if(!waterVisible())return notify('Vista riservata agli operatori assegnati al Reparto acqua e ai responsabili.');
 setMode(true);F.screen='water';current=null;page='Reparto';drawWater();void F.refresh();
};
function waterCartSearch(ids){
 return lotSearchText(ids.map(id=>{const l=db.lots.find(l=>String(l.id)===String(id));return l?[lotno(l),l.id,l.client,l.departmentName,l.departmentId,l.departmentName?'':'Reparto non indicato'].join(' '):String(id)}).join(' '));
}
F.filterWater=function(value){
 F.waterQuery=value;
 const tokens=lotSearchText(value).trim().split(/\s+/).filter(Boolean);
 document.querySelectorAll('[data-water-queue]').forEach(section=>{
  const cards=[...section.querySelectorAll('[data-water-search]')];let count=0;
  cards.forEach(card=>{card.hidden=!tokens.every(t=>card.dataset.waterSearch.includes(t));if(!card.hidden)count++;
   if(card.hidden)card.querySelectorAll('input[type="checkbox"]:checked').forEach(input=>{input.checked=false;input.dispatchEvent(new Event('change',{bubbles:true}))});
  });
  section.querySelector('[data-water-count]').textContent=tokens.length?count+' di '+cards.length:String(cards.length);
  section.querySelector('[data-water-empty]').hidden=count>0;
 });
 const clear=document.getElementById('waterSearchClear');if(clear)clear.disabled=!value;
};
function washQueueSearchMarkup(){
 return '<section class="floor-lot-search" style="margin:0 0 24px;padding:20px;background:white;border:1px solid #dce3ef;border-radius:16px"><label for="waterLotSearch"><b>Cerca lotto o carrello</b></label><div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:8px"><input id="waterLotSearch" type="search" placeholder="Numero lotto, carrello, cliente o reparto…" value="'+attr(F.waterQuery||'')+'" oninput="floor.filterWater(this.value)" style="flex:1;min-width:180px;font-size:18px;padding:14px"><button id="waterSearchClear" type="button" class="floor-button secondary">Mostra tutti</button></div><small>Filtra i carrelli da lavare, da asciugare e le asciugature terminate. Le macchine restano sempre visibili.</small></section>';
}
function drawWater(){
 if(!waterVisible()){shell('<p class="floor-empty">Non risulti assegnato al Reparto acqua. Chiedi al responsabile di verificare la postazione e le variazioni giornaliere.</p>','Reparto acqua','wash');return}
 const machines=(prod?.machines||[]).filter(m=>['water','dryer'].includes(m.kind));
 const washes=activeWashCarts('water');
 const dryers=(dryState?.carts||[]).filter(dryActive).sort(cartDeliveryOrder);
 const waiting=washes.filter(b=>b.state!=='running'),dryWaiting=dryers.filter(c=>c.cycle?.state!=='running');
 const deadlines=new Map(db.lots.map(l=>[String(l.id),deliveryKey(l)]));
 const washDue=b=>washLoadMembers(b).map(m=>deadlines.get(String(m.lot_id))||'9999').sort()[0]||'9999';
 waiting.sort((a,b)=>washDue(a).localeCompare(washDue(b)));
 dryWaiting.sort((a,b)=>(deadlines.get(String(a.lotId))||'9999').localeCompare(deadlines.get(String(b.lotId))||'9999'));
 const roster=waterRoster();
 function machineCard(m){
  const status=machineInfo(m),isDry=m.kind==='dryer';
  const cycles=isDry?dryers.filter(c=>c.cycle?.machine_id===m.id&&c.cycle.state==='running').map(dryCard):washes.filter(b=>b.machine_id===m.id&&b.state==='running').map(washCard);
  return '<article class="floor-machine '+status.tone+' phase-'+(isDry?'dry':'wash')+'"><span class="floor-machine-phase">'+(isDry?'ESSICCATOIO':'LAVATRICE AD ACQUA')+'</span><h2>'+esc(m.name)+'</h2><strong><i aria-hidden="true"></i>'+esc(status.title)+'</strong><p>'+esc(status.detail)+'</p>'+cycles.join('')+'</article>';
 }
 const free=machines.filter(m=>machineInfo(m).tone==='free'),other=machines.filter(m=>machineInfo(m).tone!=='free');
 const search=washQueueSearchMarkup();
 shell('<div class="tools">'+button('Storico lavaggi','WashTrace.open()')+'</div>'+search+'<section data-water-queue class="water-queue floor-carts phase-wash"><h2>Carrelli da lavare · <span data-water-count>'+waiting.length+'</span></h2><div class="wash-carts">'+waiting.map(b=>'<div data-water-search="'+attr(waterCartSearch(washLoadMembers(b).map(m=>m.lot_id))+' '+washLoadMembers(b).map(m=>m.cart_number||'').join(' '))+'">'+WashLoads.card(b)+'</div>').join('')+'</div><p data-water-empty hidden>Nessun carrello da lavare corrisponde alla ricerca.</p>'+WashLoads.toolbar(waiting)+'</section>'+
 '<section data-water-queue class="water-queue floor-carts phase-dry"><h2>Carrelli da asciugare · <span data-water-count>'+dryWaiting.length+'</span></h2><div class="wash-carts">'+dryWaiting.map(c=>'<div data-water-search="'+attr(waterCartSearch([c.lotId])+' '+dryCartNumber(c)+' '+(c.cycle?.machine_name||''))+'">'+dryCard(c)+'</div>').join('')+'</div><p data-water-empty hidden>Nessun carrello da asciugare corrisponde alla ricerca.</p></section>'+
 dryQueueMarkup(dryCompleted(),'Asciugature terminate · ultime 24 ore')+
 '<h2>Macchine libere · '+free.length+'</h2><div class="floor-machines">'+(free.map(machineCard).join('')||'<p>Nessuna macchina libera.</p>')+'</div>'+
 (other.length?'<h2>Macchine in uso o non disponibili</h2><div class="floor-machines">'+other.map(machineCard).join('')+'</div>':'')+
 '<div class="floor-water-toolbar">'+(userCan('production_execute')?button('Avvia macchina','WaterStart.open()','primary'):'')+button('Tutti i lavaggi · acqua, secco e decontaminazione','floor.machines()')+button('Aggiorna','floor.refresh()')+'</div>'+
 '<section class="floor-water-people"><h2>Operatori del reparto acqua · oggi</h2>'+ (roster.map(({op,slots})=>'<span><b>'+esc(pMember(op.email))+'</b> · '+slots.map(s=>PC.clock(s.start)+'–'+PC.clock(s.end)).join(' / ')+'</span>').join('')||'<p>Nessun operatore con turno valido assegnato oggi al reparto acqua.</p>')+'</section>'+
 (F.error?'<p class="floor-warning" role="alert">'+esc(F.error)+'</p>':''),'Reparto acqua','wash');
 if(document.getElementById('waterSearchClear'))document.getElementById('waterSearchClear').onclick=()=>{const input=document.getElementById('waterLotSearch');input.value='';F.filterWater('');input.focus()};
 F.filterWater(F.waterQuery||'');
 document.querySelectorAll('#app button[onclick*="delete_batch"]').forEach(b=>b.hidden=true);
}

F.openDryLot=function(id){if(busy())return notify('Attendi la registrazione in corso.');F.foldDepartment=null;return F.openLot(Number(id),'fold')};
function dryQueueMarkup(carts,title){
 return '<section data-water-queue class="water-queue floor-carts phase-dry"><h2>'+esc(title)+' · <span data-water-count>'+carts.length+'</span></h2><div class="wash-carts">'+carts.map(c=>'<div data-water-search="'+attr(waterCartSearch([c.lotId])+' '+dryCartNumber(c)+' '+(c.cycle?.machine_name||''))+'">'+dryCard(c)+'</div>').join('')+'</div><p data-water-empty hidden>Nessun carrello corrisponde alla ricerca.</p></section>';
}
function drawMachines(){
 const departments=[['water','Rep Acqua'],['dryer','Essiccatoi'],['decon','Rep Dec'],['dry','Rep Secco']],kind=F.machineDepartment;
 const selected=departments.find(([key])=>key===kind),dryers=(dryState?.carts||[]).filter(dryActive).sort(cartDeliveryOrder),completed=dryCompleted();
 const tiles='<div class="floor-wash-departments">'+departments.map(([key,label])=>{
  const isDry=key==='dryer',carts=isDry?dryers:activeWashCarts(key),waiting=carts.filter(b=>(isDry?b.cycle?.state:b.state)!=='running').length,running=carts.length-waiting;
  return '<button type="button" class="floor-wash-department phase-'+(isDry?'dry':'wash')+' '+(kind===key?'selected':'')+'" data-wash-department="'+key+'" aria-pressed="'+(kind===key)+'" onclick="floor.machines(&quot;'+key+'&quot;)"><h2>'+label+'</h2><strong>'+waiting+'</strong><span>carrelli in attesa</span><small>'+running+(isDry?' in asciugatura · '+completed.length+' terminate nelle ultime 24 ore':' in lavaggio')+'</small><span class="floor-department-open">Apri reparto →</span></button>';
 }).join('')+'</div>';
 let detail='';
 if(selected){
  const carts=kind==='dryer'?[]:activeWashCarts(kind),machines=(prod?.machines||[]).filter(m=>m.kind===kind||(kind==='water'&&m.kind==='dryer'));
  detail=washQueueSearchMarkup();
  if(kind!=='dryer')detail+='<section data-water-queue class="water-queue floor-carts phase-wash"><h2>'+selected[1]+' · Carrelli · <span data-water-count>'+carts.length+'</span></h2><div class="wash-carts">'+carts.map(b=>'<div data-water-search="'+attr(waterCartSearch(washLoadMembers(b).map(m=>m.lot_id))+' '+washLoadMembers(b).map(m=>m.cart_number||'').join(' '))+'">'+WashLoads.card(b)+'</div>').join('')+'</div><p data-water-empty hidden>Nessun carrello corrisponde alla ricerca.</p>'+WashLoads.toolbar(carts)+'</section>';
  if(kind==='water'||kind==='dryer')detail+=dryQueueMarkup(dryers,'Carrelli da asciugare e in asciugatura')+dryQueueMarkup(completed,'Asciugature terminate · ultime 24 ore');
  detail+='<h2>Macchine del reparto</h2><div class="floor-machines">'+(machines.map(m=>{const status=machineInfo(m);return '<article class="floor-machine '+status.tone+' phase-'+(m.kind==='dryer'?'dry':'wash')+'"><span class="floor-machine-phase">'+(m.kind==='dryer'?'ESSICCATOIO':selected[1])+'</span><h2>'+esc(m.name)+'</h2><strong><i aria-hidden="true"></i>'+esc(status.title)+'</strong><p>'+esc(status.detail)+'</p></article>'}).join('')||'<p>Nessuna macchina configurata per questo reparto.</p>')+'</div>';
 }
 shell('<div class="tools">'+button('Storico lavaggi','WashTrace.open()')+'</div><p class="floor-lead">Scegli il reparto di lavaggio oppure Essiccatoi per i carrelli da asciugare, in corso e terminati.</p>'+tiles+detail+
  '<div class="tools">'+button('Aggiorna','floor.refresh()')+'</div>'+
  (selected?'<p class="floor-explain">I pulsanti registrano l’avvio: non comandano la macchina reale.</p>':'')+
  (F.error?'<p role="alert">'+esc(F.error)+'</p>':''),'Lavaggio e asciugatura','wash');
 if(document.getElementById('waterSearchClear'))document.getElementById('waterSearchClear').onclick=()=>{const input=document.getElementById('waterLotSearch');input.value='';F.filterWater('');input.focus()};
 F.filterWater(F.waterQuery||'');
 document.querySelectorAll('#app button[onclick*="delete_batch"]').forEach(b=>b.hidden=true);
 if(!userCan('production_execute'))document.querySelectorAll('#app button[onclick^="washStartDialog"],#app button[onclick^="washInterrupt"]').forEach(b=>b.disabled=true);
}
const oldWashRefresh=washRefresh;washRefresh=async function(...args){const result=await oldWashRefresh(...args);if(F.active&&F.screen==='machines')F.draw();return result};
const oldDryAfter=dryAfterChange;dryAfterChange=async function(...args){const result=await oldDryAfter(...args);if(F.active&&['machines','water','work'].includes(F.screen))F.draw();return result};
function propose(selectId,ownMachine){if(!F.active)return;const s=document.getElementById(selectId);if(!s)return;const machines=prod?.machines||[];const options=[...s.options].filter(o=>o.value&&(machineInfo(machines.find(m=>m.id===o.value)||{id:o.value}).tone==='free'||(o.value===ownMachine&&!prod?.tickets?.some(t=>t.machineId===o.value&&t.blocking===true&&!['closed','resolved'].includes(t.status))))).sort((a,b)=>(machines.find(m=>m.id===a.value)?.capacity||Infinity)-(machines.find(m=>m.id===b.value)?.capacity||Infinity));for(const option of [...s.options])if(option.value&&!options.includes(option))option.disabled=true;if(!options.length){s.value='';const b=document.getElementById(selectId==='dryMachine'?'dryStartButton':'washStartButton');if(b)b.disabled=true;}if(options.length){const currentOption=options.find(o=>o.value===s.value);s.value=(currentOption||options[0]).value;const p=document.createElement('p');p.className='floor-proposal';p.textContent='Macchina proposta: '+s.selectedOptions[0].textContent+'. Controlla che sia quella usata realmente.';s.parentElement.after(p)}}
const oldWashStart=washStartDialog;washStartDialog=function(id){if(F.active&&!userCan('production_execute'))return notify('Avvio riservato agli operatori autorizzati.');oldWashStart(id);propose('washStartMachine')};

F.maintenance=function(){if(busy())return notify('Attendi la registrazione in corso.');setMode(true);current=null;page='Reparto';F.screen='maintenance';drawMaintenance();void F.refresh()};
function drawMaintenance(){shell(`<p class="floor-lead">Segnala un guasto, consulta gli interventi e aggiorna lo stato della manutenzione.</p><div class="tools">${userCan('tickets_manage')?button('Nuova segnalazione','floor.problem()'):''}${button('Aggiorna','floor.refresh()')}</div>${F.error?'<p class="floor-warning" role="alert">'+esc(F.error)+'</p>':''}<div id="prodBody">Caricamento segnalazioni…</div>`,'Guasti e manutenzioni','repair');if(prod){pTickets();if(!userCan('tickets_manage'))document.querySelectorAll('#prodBody [data-prod-action="ticketEdit"]').forEach(b=>b.remove())}}

F.problem=function(){if(userCan('tickets_manage')){if(!prod)return notify('Carica prima i dati delle macchine con Aggiorna.');pEditTicket();return}show('<h2>Segnala un problema</h2><p>Avvisa il responsabile indicando:</p><ul><li>La macchina o il numero del lotto.</li><li>Che cosa è successo.</li><li>Il codice del capo, se presente.</li></ul><p>Il tuo account non può aprire ticket. Nessuna segnalazione è stata inviata automaticamente.</p>'+button('HO CAPITO',"document.querySelector('#modal').close()"))};
F.work=function(){if(busy())return;setMode(true);current=null;page='Reparto';F.screen='work';drawWork();void F.refresh()};
function drawWork(){const tasks=pVisibleTasks().filter(t=>{const assigned=t.status==='pending'&&t.assignee?t.assignee:prod?.plan?.allocations?.find(a=>a.taskId===t.id)?.email||t.assignee;return assigned===cloudUser.email&&!['completed','cancelled'].includes(t.status)}).sort(pTaskPriorityOrder);shell(`<p class="floor-lead">Apri il lavoro assegnato. Il timer personale misura il tuo lavoro; il timer macchina parte con Avvia lavaggio o Avvia asciugatura.</p><div class="floor-work">${tasks.map(t=>pTaskCard(t,true)).join('')||'<p class="floor-empty">Non hai attività assegnate.</p>'}</div>${pUnassignedWork()}`,'Il mio lavoro','entry');document.querySelectorAll('.floor-work [data-prod-action="lot"],.floor-work [data-prod-action="repairLot"]').forEach(b=>{const t=pVisibleTasks().find(t=>t.id===b.closest('[data-task-id]')?.dataset.taskId);b.onclick=e=>{e.stopPropagation();const type=pType(t?.typeId);if(type?.mode==='machine')return F.machines();if(pTaskLotAction(t)==='repairLot')return F.repairLot(Number(b.dataset.prodId));return F.openLot(Number(b.dataset.prodId),pStationKind(type?.station)==='entry'?'entry':pStationKind(type?.station)==='out'?'out':'fold')}})}
F.repairLot=function(id){if(busy())return;setMode(true);current=null;page='Riparazioni';F.screen='repair';repairDetail(id)};
function repairHeader(title){if(!F.active||F.screen!=='repair')return;$('#app').classList.remove('floor-lot','floor-repairs');$('#app .heading')?.remove();const h=document.createElement('div');h.innerHTML=top(title,'fold');mountRepartoHeader(h);$('#app').classList.add('floor-repairs');}
const floorOldRepairDetail=repairDetail;repairDetail=function(...args){if(F.active&&F.screen==='repair')return drawRepairLot(...args);const r=floorOldRepairDetail(...args);repairHeader('Interventi del lotto');return r};
const floorOldRepairProduct=repairProductDetail;repairProductDetail=function(...args){if(F.active&&F.screen==='repair')return drawRepairProduct(...args);const r=floorOldRepairProduct(...args);repairHeader('Intervento sul capo');return r};
const floorProductionAction=pAction;pAction=async function(action,id){
 if(F.active&&action==='taskDetail')F.detailTask=id;
 if(F.active&&['lot','repairLot'].includes(action)){
  $('#modal').close();
  if(action==='repairLot')return F.repairLot(Number(id));
  const task=prod?.tasks?.find(t=>t.id===F.detailTask),type=pType(task?.typeId);
  if(type?.mode==='machine')return F.machines();
  return F.openLot(Number(id),pStationKind(type?.station)==='entry'?'entry':pStationKind(type?.station)==='out'?'out':'fold');
 }
 return floorProductionAction(action,id);
};
const floorOldPDraw=pDraw;pDraw=function(...args){if(F.active&&F.screen==='maintenance')return drawMaintenance();if(F.active&&F.screen==='water')return drawWater();if(F.active&&F.screen==='work')return drawWork();return floorOldPDraw(...args)};
F.instructions=function(){if(busy())return;setMode(true);current=null;F.screen='instructions';page='Istruzioni';window.drawOperatingInstructions()};
F.decorateInstructions=function(){if(!F.active||F.screen!=='instructions')return;$('#app').classList.remove('floor-lot','floor-repairs');$('#app .heading')?.remove();const h=document.createElement('div');h.innerHTML=top('Istruzioni','entry');mountRepartoHeader(h);};

// Every intervention keeps its original lot, garment identity and server controls.
const flagLabels={repair:'Da riparare',relabel:'Da etichettare',verify:'Da verificare',replacement:'Sostituzione richiesta',discardReview:'Scarto da verificare',rewash:'Da rilavare'};
const previousDiscardPending=repairDiscardPending;
repairDiscardPending=function(row){if(row?.discardForReturn)return false;const g=db.garments.find(g=>g.id===row?.code);if(productAtWashLimit(g)&&!(row?.discardReview&&row?.verify))return false;return previousDiscardPending(row)};
const previousReturnStatus=lotRowStatus;
lotRowStatus=function(row){
 if(row.state==='Uscito'&&row.discardReturnedAt)return 'Scarto uscito';
 const label=previousReturnStatus(row);
 if(productAtWashLimit(db.garments.find(g=>g.id===row.code)))return label+' · SCARTO · Da restituire al cliente';
 return row.discardForReturn&&!label.includes('Scarto')?label+' · Scarto':label;
};
function pendingFlags(r){if(['Uscito','Dismesso'].includes(r.state))return [];return Object.keys(flagLabels).filter(k=>k==='discardReview'?repairDiscardPending(r):k==='rewash'?!!r.rewashPending:!!r[k]);}
function pendingRows(l){return (l?.rows||[]).filter(r=>pendingFlags(r).length)}
function flagBadges(r){return sewingRepairedBadge(r,current?.rows.includes(r)?current.events:[])+pendingFlags(r).map(k=>`<span class="floor-flag">${flagLabels[k]}</span>`).join('')}
function garmentLine(r){const g=db.garments.find(g=>g.id===r.code);return `${productCodeLink(r.code)}${productAtWashLimit(g)?'<p class="floor-flag"><b>SCARTO · Da restituire al cliente</b></p>':''}<p>${esc(g?.name||'Utilizzatore non indicato')}</p><p>${esc(g?.type||'Tipo non indicato')} · ${esc(g?.size||'—')} · ${esc(g?.dept||'Reparto non indicato')}</p>`}
F.repairs=function(){if(busy())return notify('Attendi la registrazione in corso.');setMode(true);current=null;repairProductCode=null;F.screen='repairs';page='Reparto';drawRepairOverview();void F.refresh()};
function sewingDeparture(lot,today,now){
 const due=deliveryKey(lot);
 if(due==='9999')return '<strong>Partenza da definire</strong>';
 const day=due.slice(0,10);
 const late=day<today||(day===today&&due.length>=16&&due.slice(11,16)<now);
 const label=late?'Partenza scaduta':day===today?'Parte oggi':'Deve partire il';
 const color=late?'#9f1239':day===today?'#854d0e':'#163b65';
 return '<strong style="color:'+color+'">'+label+' · '+esc(lotDeliveryDate(due))+'</strong>';
}
function sewingLotMatches(lot,query,products){
 const normalize=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('it');
 const terms=normalize(query).trim().split(/\s+/).filter(Boolean);
 const search=normalize([lot.id,lotno(lot),lot.client,lot.departmentName,lotOrderLabel(lot),
  ...lot.rows.flatMap(row=>[row.code,products.get(row.code)])].join(' '));
 return terms.every(term=>search.includes(term));
}
function filterSewingLots(lots){
 const query=F.sewingQuery?.trim()||'';
 const products=query?new Map(db.garments.map(product=>[product.id,productBarcode(product)])):null;
 const visible=new Set(lots.filter(lot=>!query||sewingLotMatches(lot,query,products)).map(lot=>Number(lot.id)));
 const history=$('#workedSewingLots');
 for(const card of $('#app').querySelectorAll('[data-sewing-lot]')){
  card.style.display=visible.has(Number(card.dataset.sewingLot))?'':'none';
 }
 history.open=query?Array.from(history.querySelectorAll('[data-sewing-lot]')).some(card=>visible.has(Number(card.dataset.sewingLot))):!!F.workedSewingOpen;
 $('#floorSewingSearchStatus').textContent=query?(visible.size===1?'1 lotto trovato':visible.size?visible.size+' lotti trovati':'Nessun lotto trovato'):'';
}
function drawRepairOverview(){const previousInput=$('#floorSewingSearch'),selection=document.activeElement===previousInput&&previousInput?[previousInput.selectionStart,previousInput.selectionEnd]:null;const clock=new Date(),today=clock.toLocaleDateString('sv-SE',{timeZone:'Europe/Rome'}),now=clock.toLocaleTimeString('it-IT',{timeZone:'Europe/Rome',hour:'2-digit',minute:'2-digit'});const lots=db.lots.filter(l=>!l.archived&&(pendingRows(l).length||sewingHasHistory(l))).sort(lotDeliveryOrder);const worked=lots.filter(l=>!pendingRows(l).length);shell(`<p class="floor-lead">Qui arrivano riparazioni, etichette, verifiche, sostituzioni, scarti da verificare e rilavaggi.</p><div class="floor-lot-search"><label for="floorSewingSearch">Cerca nel reparto cucito</label><div><input id="floorSewingSearch" type="search" placeholder="Numero lotto, cliente o codice capo" value="${esc(F.sewingQuery||'')}"></div><p id="floorSewingSearchStatus" role="status"></p></div><div class="floor-lots">${lots.filter(l=>pendingRows(l).length).map(l=>`<button class="floor-lot-choice phase-repair" data-sewing-lot="${Number(l.id)}" onclick="floor.repairLot(${Number(l.id)})">${sewingDeparture(l,today,now)}<span>${esc(lotno(l))}</span>${lotOrderMarkup(l)}<strong>${esc(l.client)}</strong><span>${pendingRows(l).length} capi con interventi aperti</span><span>${Object.keys(flagLabels).map(k=>{const n=pendingRows(l).filter(r=>pendingFlags(r).includes(k)).length;return n?n+' '+flagLabels[k].toLowerCase():''}).filter(Boolean).join(' · ')}</span>${typeof pAssignmentPlaceholder==='function'?pAssignmentPlaceholder(l.id):''}<b>Apri interventi →</b></button>`).join('')||'<p class="floor-empty">Nessun intervento aperto.</p>'}</div><details id="workedSewingLots" ${F.workedSewingOpen?'open':''} ontoggle="if(!floor.sewingQuery?.trim())floor.workedSewingOpen=this.open"><summary><b>Lotti già lavorati · ${worked.length}</b></summary><div class="floor-lots">${worked.map(l=>`<button class="floor-lot-choice phase-repair" data-sewing-lot="${Number(l.id)}" onclick="floor.repairLot(${Number(l.id)})"><span>${esc(lotno(l))}</span>${lotOrderMarkup(l)}<strong>${esc(l.client)}</strong><b>Apri storico interventi →</b></button>`).join('')||'<p>Nessun lotto già lavorato.</p>'}</div></details>${F.error?`<p class="floor-warning">${esc(F.error)}</p>`:''}${button('Aggiorna','floor.refresh()')}`,'Reparto cucito','repair');
 const input=$('#floorSewingSearch');
 input.addEventListener('input',()=>{F.sewingQuery=input.value;filterSewingLots(lots)});
 filterSewingLots(lots);
 if(selection){input.focus({preventScroll:true});input.setSelectionRange(...selection)}
}
function drawRepairLot(id){repairLotId=Number(id);repairProductCode=null;const l=db.lots.find(l=>l.id===repairLotId);if(!l)return F.repairs();const rows=pendingRows(l),actorMarkup=window.LotActors?.rowMarkupFor?.(l);shell(`<p class="floor-lead">${esc(lotno(l))} · ${esc(l.client)} · ${rows.length} capi da controllare</p>${repairNotesMarkup(l.notes,'Note del lotto')}<div class="floor-product-cards">${rows.map(r=>`<article class="floor-product-card">${garmentLine(r)}${sewingWashLimitNotice(db.garments.find(g=>g.id===r.code))}<div>${flagBadges(r)}</div>${repairNotesMarkup(r.notes)}${actorMarkup?.(r)||''}${button('Apri capo',`repairProductDetail(${repairCall(l.id,r.code)})`)}</article>`).join('')||'<p class="floor-empty">Tutti gli interventi del lotto sono completati. Gli interventi eseguiti restano nello storico.</p>'}</div>${sewingDetailsPanel(l)}${button('Elenco completo del lotto',`floor.openLotProducts(${l.id})`)}`,'Interventi del lotto','repair');}
function drawRepairProduct(id,code){repairLotId=Number(id);repairProductCode=code;const l=db.lots.find(l=>l.id===repairLotId),r=l?.rows.find(r=>r.code===code);if(!r)return drawRepairLot(id);const flags=pendingFlags(r),writable=!l.archived&&userCan('lots_work')&&!['Uscito','Dismesso'].includes(r.state),review=flags.includes('discardReview')||flags.includes('replacement');shell(`<p class="floor-lead">${esc(lotno(l))} · ${esc(l.client)}</p>${repairNotesMarkup(l.notes,'Note del lotto')}<article class="floor-product-card">${garmentLine(r)}${sewingWashLimitNotice(db.garments.find(g=>g.id===r.code))}<div>${flagBadges(r)}</div>${repairNotesMarkup(r.notes)}<div class="floor-repair-actions">${repairWorkActions(l,r)}${repairRequestAction(l,r)}${review?(userCan('products_manage')?button('Valuta scarto / sostituzione',`assetReplace(${arg(code)})`):'<p>Scarto e sostituzione: conferma riservata al responsabile abilitato.</p>'):''}${flags.includes('rewash')?button('Apri entrata per il rilavaggio',`floor.openLot(${id},'entry')`):''}${button('Segnalazioni e note',`floor.openLotProducts(${id},${arg(code)})`)}</div></article>${sewingDetailsPanel(l,code)}`,'Intervento sul capo','repair');repairWashDecorate();void repairWashRefresh();}
F.openLotProducts=async function(id,code){
 if(busy())return notify('Attendi la registrazione in corso.');
 F.productsOpen=true;
 await F.openLot(id,'entry');
 if(current?.id!==Number(id)||F.screen!=='lot'||F.phase!=='entry')return;
 const panel=$('#floorProducts');
 if(panel)panel.open=true;
 F.productsOpen=true;
 if(code)F.flags(code);else panel?.scrollIntoView({block:'start'});
};
const productPageSizes=[10,50,100,1000];
try{const stored=Number(localStorage.getItem('mycroclean.reparto.pageSize'));F.productPageSize=productPageSizes.includes(stored)?stored:10}catch{F.productPageSize=10}
F.productPage=1;
// Coalesce keyboard/scanner bursts; stale callbacks must not redraw another lot.
F.queueProductSearch=function(input){
 clearTimeout(F.productSearchTimer);
 const lotId=current?.id,phase=F.phase;
 F.productSearchTimer=setTimeout(()=>{
  if(!input.isConnected||current?.id!==lotId||F.phase!==phase||!F.active||F.screen!=='lot')return;
  F.drawProducts();
 },120);
};
// A catalogue result is read-only and must never become a selectable lot row.
let entryLookup=null;
function entryCatalogueResult(host,query){
 const code=query.trim().replace(/[\u200b-\u200d\ufeff]/g,'').toUpperCase();
 const owner=cloudUser?.email,lot=current,revision=cloudRevision;
 if(!owner||!code||typeof productsLookupForScan!=='function')return;
 const key=JSON.stringify([owner,lot.id,revision,code]);
 const active=()=>host.isConnected&&host===$('#floorProductCards')&&F.active&&F.screen==='lot'&&
  F.phase==='entry'&&current?.id===lot.id&&cloudUser?.email===owner&&F.productQuery===query&&
  host.firstChild===status;
 const status=document.createElement('p');
 status.setAttribute('role','status');
 status.textContent='Nessun capo trovato nel lotto. Cerco il codice in anagrafica…';
 host.replaceChildren(status);
 const retry=()=>{
  const b=document.createElement('button');b.type='button';b.className='btn secondary';
  b.textContent='Riprova';b.onclick=()=>{entryLookup=null;F.drawProducts()};host.append(b);
 };
 const lookup=async()=>{
  if(!active())return;
  try{
   if(entryLookup?.key!==key)entryLookup={key,request:productsLookupForScan(code)};
   const result=await entryLookup.request;
   if(!active())return;
   const rows=result.rows||[];
   if(rows.length!==1){
    status.textContent=rows.length?'Più schede corrispondono al codice. Verifica il tag.':'Nessun capo trovato nel lotto o in anagrafica con questo codice.';
    return;
   }
   const g=rows[0],member=current.rows.some(r=>r.code===g.id);
   const noted=String(current.notes||'').toUpperCase().split(/[^A-Z0-9_-]+/).includes(code);
   const info=[productBarcode(g)||g.id,g.type,g.client].filter(Boolean).join(' · ');
   status.textContent=info+'. '+(member?'Presente nel lotto. Aggiorna i dati per vedere la riga.':
    (noted?'Codice presente nelle note. ':'')+'Prodotto in anagrafica, non inserito nel lotto '+lot.id+'.');
   if(window.ProductConsult?.open){
    const open=document.createElement('button');open.type='button';open.className='btn primary';
    open.textContent='Apri scheda prodotto';open.onclick=()=>{if(active())window.ProductConsult.open(g.id)};
    host.append(open);
   }
  }catch{
   if(!active())return;
   status.textContent='Nessun capo trovato nel lotto. Ricerca in anagrafica non riuscita.';
   retry();
  }
 };
 if(entryLookup?.key===key)void lookup();
 else F.catalogueTimer=setTimeout(lookup,220);
}
F.productList=function(){
 if(!F.active||F.screen!=='lot'||!current)return;
 let panel=$('#floorProducts');
 if(!panel){
  panel=document.createElement('details');
  panel.id='floorProducts';
  panel.className='floor-products';
  panel.dataset.lotId=String(current.id);
  panel.dataset.phase=F.phase;
  panel.open=!!F.productsOpen;
  panel.innerHTML='<summary>Elenco capi del lotto</summary><label>Cerca codice o utilizzatore<input id="floorProductSearch" type="search" placeholder="Codice, nome, tipo o reparto"></label><div class="floor-pagination"><label>Capi per pagina<select id="floorProductPageSize" data-native-select aria-label="Capi per pagina" onchange="floor.setProductPageSize(this.value)"><option value="10">10</option><option value="50">50</option><option value="100">100</option><option value="1000">1.000</option></select></label><button type="button" class="floor-button" id="floorProductPrevious" onclick="floor.productPageTo(floor.productPage-1)">Precedente</button><span id="floorProductPage" role="status"></span><button type="button" class="floor-button" id="floorProductNext" onclick="floor.productPageTo(floor.productPage+1)">Successiva</button></div><p id="floorProductCount" role="status"></p><div id="floorProductCards" class="floor-product-list"></div>';
  panel.ontoggle=()=>{if(panel.isConnected)F.productsOpen=panel.open};
  const scan=$('#scan')?.closest('.lot-work-section');
  if(scan)scan.after(panel);else $('#app').append(panel);
  const input=panel.querySelector('#floorProductSearch');
  input.value=F.productQuery||'';
  const reset=document.createElement('button');
  reset.type='button';reset.className='btn secondary';reset.textContent='Azzera filtri';
  reset.id='floorClearProductSearch';reset.hidden=!input.value;
  input.closest('label').after(reset);
  reset.onclick=()=>{
   input.value='';F.productQuery='';F.productStatus='';F.productPage=1;
   panel.open=F.productsOpen=true;F.drawProducts();input.focus({preventScroll:true});
  };
  input.onkeydown=e=>{
   if(e.key!=='Enter'||e.isComposing)return;
   e.preventDefault();e.stopPropagation();panel.open=F.productsOpen=true;
   F.productQuery=input.value;F.productPage=1;F.drawProducts();
   $('#floorProductCards')?.scrollIntoView?.({block:'nearest'});
  };
  input.oninput=()=>{
   panel.open=F.productsOpen=true;
   reset.hidden=!input.value;
   F.productQuery=input.value;
   F.productPage=1;
   F.queueProductSearch(input);
  };
 }
 F.drawProducts();
};
F.foldListed=function(id,code,control){
 if(!F.active||F.screen!=='lot'||F.phase!=='fold'||stage!=='Lavorazione'||current?.id!==id||current.archived||!userCan('lots_work'))return;
 if(busy()||F.stopped)return notify('Attendi la conferma della registrazione in corso.');
 const row=current.rows.find(r=>r.code===code);
 if(!row||!foldRows(foldScope(current)).includes(row))return notify('Aggiorna il lotto per verificare lo stato del capo.');
 control.disabled=true;
 try{enqueueBarcode(productBarcode(db.garments.find(g=>g.id===code))||code)}finally{control.disabled=false;}
};
const foldingStatusFlags={held:'Trattenuto',repair:'Da riparare',relabel:'Da etichettare',verify:'In verifica',rewash:'Da rilavare',discard:'Scarto'};
F.productRowStatus=function(row){
 if(row.state==='Uscito'&&row.discardReturnedAt)return 'Scarto uscito';
 if(row.substituteFor||row.replacedBy)return lotRowStatus(row);
 if(row.held&&!['Uscito','Dismesso'].includes(row.state))return 'Trattenuto';
 if(F.phase!=='out')return lotRowStatus(row);
 let state;
 if(row.state==='Uscito')return 'Uscito';
 else if(row.state==='Dismesso')state='Dismesso';
 else if(lotReady(row)&&row.completed&&!pendingFlags(row).length&&(!row.requiresDrying||row.dryState==='done'))state='Da uscire';
 else {
  const pending=[];
  if(row.rewashPending)pending.push('Da rilavare');
  else if(row.washBatchId){
   if(!row.washed)pending.push(row.washBatchState==='blocked'?'Lavaggio interrotto':row.washBatchState==='running'||row.state==='In lavaggio'?'In lavaggio':'Da lavare');
   else if(row.requiresDrying&&row.dryState!=='done')pending.push(row.dryState==='blocked'?'Asciugatura interrotta':row.dryState==='running'?'In asciugatura':'Da asciugare');
   else if(lotRequiresFolding(row)&&!row.foldedAt)pending.push('Da piegare');
  }
  if(foldWithoutWash(row)&&!row.completed)pending.push('Da piegare');
  if(row.repair)pending.push('Da riparare');
  if(row.relabel)pending.push('Da etichettare');
  if(row.verify)pending.push('Da verificare');
  state=pending.length>1?'Entrato':pending[0]||'Completamento da verificare';
 }
 return state+(row.discardForReturn?' · Scarto da restituire al cliente':'');
};
F.showMissingProducts=function(){
 F.productStatus='exit:missing';F.productQuery='';F.productPage=1;F.productsOpen=true;F.productList();
 const panel=$('#floorProducts');if(panel){panel.open=true;$('#floorProductSearch').value='';panel.scrollIntoView({block:'start'});}
};
F.matchesProductStatus=function(row){
 if(!F.productStatus)return true;
 if(F.productStatus==='exit:missing')return !['Uscito','Dismesso'].includes(row.state);
 if(F.productStatus==='exit:out')return row.state==='Uscito';
 if(F.productStatus==='exit:working')return !['Uscito','Dismesso'].includes(row.state)&&!lotReady(row);
 if(F.productStatus==='exit:retired')return row.state==='Dismesso';
 if(F.productStatus.startsWith('state:'))return lotRowStatus(row)===F.productStatus.slice(6);
 const flag=F.productStatus.slice(5);
 return flag==='rewash'?!!row.rewashPending:!!row[flag];
};
F.setProductStatus=function(value){F.productStatus=value;F.productPage=1;F.drawProducts()};
F.productStatusControl=function(){
 let label=$('#floorProductStatusLabel');
 if(!label){label=document.createElement('label');label.id='floorProductStatusLabel';label.innerHTML='Filtra per stato<select id="floorProductStatus" data-native-select aria-label="Filtra capi per stato"></select>';$('#floorProductSearch').closest('label').after(label);
 label.querySelector('select').onchange=e=>F.setProductStatus(e.target.value);}
 label.hidden=false;
 const visibleRows=F.phase==='fold'?foldScope(current).rows:current.rows;
 const options=F.phase==='out'?new Map([['exit:missing','Da uscire (mancanti)'],['exit:out','Usciti'],['exit:working','Passaggi da completare'],['exit:retired','Dismessi']]):new Map([...new Set(visibleRows.map(lotRowStatus))].sort((a,b)=>a.localeCompare(b,'it')).map(s=>['state:'+s,s]));
 for(const [key,name] of Object.entries(foldingStatusFlags))if(visibleRows.some(r=>key==='rewash'?r.rewashPending:r[key]))options.set('flag:'+key,name);
 if(F.productStatus&&!options.has(F.productStatus))options.set(F.productStatus,F.productStatus.startsWith('state:')?F.productStatus.slice(6):foldingStatusFlags[F.productStatus.slice(5)]);
 const select=label.querySelector('select');const html='<option value="">Tutti gli stati</option>'+[...options].map(([value,name])=>'<option value="'+esc(value)+'">'+esc(name)+'</option>').join('');if(select._optionsSource!==html){select.innerHTML=html;select._optionsSource=html}select.value=F.productStatus||'';
};
// Complete the missing no-wash folding through the same authenticated workflow.
// Keep the exit screen and prevent navigation/scans until that operation finishes.
F.confirmNoWashFromExit=async function(code){
 if(!F.active||F.screen!=='lot'||F.phase!=='out'||stage!=='Uscita'||!current||!userCan('lots_work'))return;
 if(busy()||F.loading||F.stopped||F.noWashFoldSaving)return notify('Attendi il completamento della registrazione in corso.');
 const id=current.id,previousDepartment=F.foldDepartment;
 const allowed=()=>current?.id===id&&!current.archived&&userCan('lots_work')&&current.rows.some(r=>r.code===code&&['Entrato','In lavorazione'].includes(r.state)&&foldWithoutWash(r)&&!r.completed&&!pendingFlags(r).length&&(!r.requiresDrying||r.dryState==='done'));
 if(!allowed())return notify('Il capo richiede altri passaggi oppure è già completato. Aggiorna il lotto.');
 F.noWashFoldSaving=true;lotActionBusy=true;F.scanStatus('pending',code);
 const scan=$('#scan');if(scan)scan.disabled=true;
 try{
  await cloudFlush();cloudAccept(await cloudRequest(),false);
  if(!allowed()||F.phase!=='out'||stage!=='Uscita')throw Error('Lo stato del capo è cambiato. Aggiorna il lotto.');
  const result=await productsRead({ids:[code],limit:1,revision:cloudRevision});productsHydrate(result.rows);
  if(result.rows.length!==1||result.rows[0].id!==code)throw Error('Scheda del capo non disponibile. Aggiorna il lotto.');
  if(!allowed()||!F.active||F.screen!=='lot'||F.phase!=='out'||stage!=='Uscita')throw Error('Lo stato del capo è cambiato. Aggiorna il lotto.');
  F.phase='fold';F.foldDepartment=null;stage='Lavorazione';
  const error=await checkedProcess(productBarcode(result.rows[0]));
  if(error)throw Error(error);
  F.feedback={tone:'ready',title:'PIEGATURA SALVATA',message:'Ora scansiona il codice per registrare l’uscita.'};
 }catch(error){F.feedback={tone:'stop',title:'PIEGATURA NON CONFERMATA',message:error.message};notify(error.message)}
 finally{
  if(current?.id===id&&F.screen==='lot'){F.phase='out';stage='Uscita'}
  F.foldDepartment=previousDepartment;lotActionBusy=false;F.noWashFoldSaving=false;
  if(scan?.isConnected)scan.disabled=false;
  if(current?.id===id&&F.active&&F.screen==='lot')redrawLotKeepingScan();
 }
};
function noWashExitButton(r){
 if(customerDiscardReturnCandidate(r,db.garments.find(g=>g.id===r.code)))return '';
 return F.phase==='out'&&!current.archived&&userCan('lots_work')&&['Entrato','In lavorazione'].includes(r.state)&&foldWithoutWash(r)&&!r.completed&&!pendingFlags(r).length&&(!r.requiresDrying||r.dryState==='done')?
 button('Conferma piegatura senza lavaggio',`floor.confirmNoWashFromExit(${arg(r.code)})`,'primary'):'';
}
function foldListedButton(r){
 if(F.phase!=='fold'||!lotRequiresFolding(r))return '';
 const reason=current.archived?'Lotto archiviato':!userCan('lots_work')?'Non abilitato':r.state==='Uscito'?'Capo già uscito':r.state==='Dismesso'?'Capo dismesso':r.foldedAt||(!r.washBatchId&&r.completed)?'Piegatura già confermata':!r.washed&&!foldWithoutWash(r)?'Attendi il lavaggio':r.requiresDrying&&r.dryState!=='done'?'Attendi l’asciugatura':'';
 return button('Conferma piegatura',`floor.foldListed(${Number(current.id)},${arg(r.code)},this)`,'primary',reason?'disabled title="'+attr(reason)+'"':'')+(reason?'<small>'+esc(reason)+'</small>':'');
}
F.drawProducts=function(){
 if(!current||!$('#floorProductCards'))return;
 clearTimeout(F.productSearchTimer);
 clearTimeout(F.catalogueTimer);
 F.productStatusControl();
 const products=new Map(db.garments.map(g=>[g.id,g])),scope=foldScope(current).rows;
 const actorMarkup=window.LotActors?.rowMarkupFor(current);
 const matches=lotProductSearch(F.productQuery);
 const found=(F.phase==='entry'?[...scope].reverse():scope).filter(row=>matches(row,products.get(row.code)));
 const rows=found.filter(row=>F.matchesProductStatus(row));
 const limit=F.productPageSize||10,pages=Math.max(1,Math.ceil(rows.length/limit));
 F.productPage=Math.max(1,Math.min(F.productPage||1,pages));if(F.phase==='entry'&&window.EntryWashList)EntryWashList.sort(rows);const start=(F.productPage-1)*limit;$('#floorProductPageSize').value=String(limit);$('#floorProductPage').textContent='Pagina '+F.productPage+' di '+pages;$('#floorProductPrevious').disabled=F.productPage===1;$('#floorProductNext').disabled=F.productPage===pages;$('#floorProductCount').textContent=rows.length+' capi trovati / '+scope.length+' inseriti nel reparto';$('#floorProducts summary').textContent='Elenco capi del lotto · '+scope.length;$('#floorProductCards').innerHTML=rows.length?`<table class="floor-products-table"><caption class="floor-list-caption">Capi del lotto</caption><thead><tr><th scope="col">Codice</th><th scope="col">Utilizzatore</th><th scope="col">Tipo / Taglia</th><th scope="col">Reparto</th><th scope="col">Stato e segnalazioni</th><th scope="col">Azioni</th></tr></thead><tbody>${rows.slice(start,start+limit).map(r=>{const g=products.get(r.code);return `<tr data-floor-product-code="${esc(r.code)}"><td data-label="Codice"><strong style="user-select:text;-webkit-user-select:text">${esc(productBarcode(g)||r.code)}</strong> ${lotCopyCodeButton(productBarcode(g)||r.code)}</td><td data-label="Utilizzatore">${esc(g?.name||'Non indicato')}</td><td data-label="Tipo / Taglia">${esc(g?.type||'Non indicato')}<small>${esc(g?.size||'—')}</small></td><td data-label="Reparto">${esc(g?.dept||'Non indicato')}</td><td data-label="Stato e segnalazioni">${r.foldedAt&&!(['Uscito','Dismesso'].includes(r.state))?'<strong class="floor-folded-label">PIEGATO</strong>':''}${badge(esc(F.productRowStatus(r)))}${actorMarkup?.(r)||''}<div>${flagBadges(r)}${g?.rental===false&&productIsDiscard(g)?'<span class="floor-flag">Scarto · Proprietà cliente</span>':''}</div>${r.notes?`<p class="floor-list-note" style="white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text;cursor:text">${esc(r.notes)}</p>`:''}</td><td class="floor-list-actions">${foldListedButton(r)}${noWashExitButton(r)}${button('Segnalazioni e note',`floor.flags(${arg(r.code)})`,'primary floor-product-notes')}${(F.phase==='entry'||window.EntryRemove?.admin())&&userCan('lots_work')?button('Rimuovi dal lotto',`EntryRemove.open([${arg(r.code)}])`,'problem floor-product-remove'):''}</td></tr>`}).join('')}</tbody></table>`:found.length&&F.productQuery?.trim()&&F.productStatus
  ?'<p>La ricerca ha trovato dei capi esclusi dal filtro di stato.</p>'+button('Mostra tutti gli stati',"floor.setProductStatus('')")
  :'<p>Nessun capo trovato.</p>';
 if(F.phase==='entry'&&!found.length&&F.productQuery?.trim()&&typeof cloudRevision!=='undefined'){
  entryCatalogueResult($('#floorProductCards'),F.productQuery);
 }
};
F.setProductPageSize=function(value){const size=Number(value);if(!productPageSizes.includes(size))return;F.productPageSize=size;F.productPage=1;try{localStorage.setItem('mycroclean.reparto.pageSize',String(size))}catch{}F.drawProducts()};
F.productPageTo=function(page){F.productPage=page;F.drawProducts();$('#floorProducts')?.scrollIntoView({block:'start'})};
const floorRows=renderLotRows;renderLotRows=function(...args){const r=floorRows(...args);if(F.active&&F.screen==='lot'){F.entryTypeSummary();updatePhaseProgress();F.drawProducts()}return r};
function floorCustomerDiscardOption(row,garment,writable){
 const owned=garment?.rental===false;
 const reason=owned?'':garment?.rental===true?'Non disponibile per capi a noleggio.':'Imposta prima Proprietà cliente nella scheda prodotto.';
 return `<label><input type="checkbox" data-floor-flag="discardForReturn" ${row.discardForReturn?'checked':''} ${writable&&owned?'':'disabled'} onchange="floor.flag(${assetArg(row.code)},'discardForReturn',this.checked)"> Scarto · da restituire al cliente</label>${reason?`<p class="muted">${reason}</p>`:''}`;
}

F.flags=function(code){const r=current?.rows.find(r=>r.code===code);if(!r)return notify('Capo non presente nel lotto aperto. Aggiorna il lotto e riprova.');const writable=userCan('lots_work')&&!current.archived&&!['Uscito','Dismesso'].includes(r.state);show(`<h2>Segnalazioni del capo</h2>${garmentLine(r)}<p>Spunta gli interventi da inviare al Reparto cucito.</p><div class="floor-flag-options">${floorCustomerDiscardOption(r,db.garments.find(g=>g.id===code),writable)}${Object.entries(flagLabels).filter(([k])=>k!=='discardReview'||db.garments.find(g=>g.id===code)?.rental===true).map(([k,label])=>`<label><input type="checkbox" data-floor-flag="${k}" ${pendingFlags(r).includes(k)?'checked':''} ${writable&&!(k==='rewash'&&stage==='Uscita'&&r.rewashPending)&&!(k==='discardReview'&&(r.discard||productIsDiscard(db.garments.find(g=>g.id===code))))?'':'disabled'} onchange="floor.flag(${arg(code)},'${k}',this.checked)"> ${label}</label>`).join('')}</div>
 <div class="notice"><label><input type="checkbox" data-hold-item ${r.held?'checked':''} ${writable?'':'disabled'} onchange="setLotHold(${arg(code)},this)"> <strong>Trattenuto</strong></label>
 <p>Il capo resta nel lotto e può essere rilavorato. Per sbloccarlo, togli la spunta e conferma. L’uscita è bloccata solo per questo capo. Togliendo la spunta, l’uscita automatica può avvenire subito se prevista.</p></div>
 <p>Al limite lavaggi il capo resta SCARTO e può proseguire per la restituzione al cliente. Per gli altri scarti, l’opzione manuale Scarto da restituire è riservata alla proprietà cliente. La nota resta visibile; puoi piegare il capo e registrare l’uscita per restituirlo. Scarto da verificare è disponibile solo per i capi a noleggio e richiede un controllo.</p><p id="floorFlagStatus" role="status"></p>${writable?`<h3>Intervento già eseguito</h3><p>Registra qui anche una riparazione o un’etichettatura scoperta in questa fase.</p><div class="tools">${repairWorkActions(current,r)}</div>`:''}${rewashHistoryLabel(r)?'<p>'+rewashHistoryLabel(r)+'</p>':''}${rewashConfirmationButton(r,writable)}${button('Note del capo',`editLotRowNotes(${arg(code)})`,'secondary',writable?'':'disabled')}${userCan('products_manage')&&!['Uscito','Dismesso'].includes(r.state)?button('Valuta scarto / sostituzione',`assetReplace(${arg(code)})`):''}${button('Chiudi',"document.querySelector('#modal').close()")}`)};
F.flag=async function(code,kind,value){if(!userCan('lots_work')||busy()||F.flagSaving){if(!F.flagSaving)F.flags(code);return notify('Operazione non disponibile: verifica permessi o attendi il salvataggio.');}const id=current?.id,r=current?.rows.find(r=>r.code===code);if(!r||current.archived||['Uscito','Dismesso'].includes(r.state)||(kind!=='discardForReturn'&&!Object.hasOwn(flagLabels,kind)))return;F.flagSaving=true;$('#modal').querySelectorAll('input,button').forEach(b=>b.disabled=true);try{await cloudFlush();cloudAccept(await cloudRequest(),false);const row=current?.rows.find(r=>r.code===code);if(!userCan('lots_work')||current?.id!==id||current.archived||!row||['Uscito','Dismesso'].includes(row.state))throw Error('Il capo è cambiato. Aggiorna il lotto.');if(kind==='discardForReturn'){
 if(db.garments.find(g=>g.id===code)?.rental!==false)throw Error('Questa opzione è riservata ai capi di proprietà del cliente.');
 setCustomerDiscardReturn(row,db.garments.find(g=>g.id===code),value);
 log(value?'Scarto da restituire al cliente':'Annullata restituzione come scarto',code);detail();
}else if(kind==='discardReview'){if(value&&db.garments.find(g=>g.id===code)?.rental!==true)throw Error('Scarto da verificare è disponibile solo per i capi a noleggio.');row.discardReview=value;if(value)row.verify=true;log(value?'Richiesta: scarto da verificare':'Rimossa richiesta: scarto da verificare',code);detail();}else setRegisteredFlag(code,kind,value);await cloudFlush();F.flags(code);$('#floorFlagStatus').textContent=kind==='discardForReturn'?'Salvato. Note aggiornate. Il capo resta disponibile per piegatura e restituzione al cliente.':'Salvato. Elenco Reparto cucito aggiornato.';}catch(e){if(!cloudStopped){F.flags(code);$('#floorFlagStatus').textContent='Non salvato: '+e.message;}notify(e.message);}finally{F.flagSaving=false}};
const examples=[['ready','PRONTO','Controlla e piega il capo. Poi scansiona.','Giulia Rossi · Camice M'],['done','CONTATORE AGGIORNATO','Il numero dei capi piegati aumenta dopo il salvataggio. Passa al capo successivo.','Giulia Rossi · Camice M'],['aside','METTI DA PARTE','Riparazione ancora aperta.','Marco Bianchi · Pantalone L','RIPARAZIONI'],['stop','FERMATI','Il capo appartiene a un altro cliente. Non registrarlo in questo lotto.','Elena Verdi · Camice S']];
F.examples=function(i){const [tone,title,message,name,bin]=examples[i];show(`<div class="floor-example"><p class="floor-example-label">ESEMPIO ${i+1} / 4 · NOMI INVENTATI · NESSUNA REGISTRAZIONE</p><section class="floor-feedback ${tone}"><h2>${title}</h2><p>${message}</p><b>${name}</b>${bin?`<div class="floor-bin">CESTO ${bin}</div>`:''}</section><div class="floor-example-nav">${button(i===3?'HO CAPITO':'Esempio successivo',i===3?"document.querySelector('#modal').close()":'floor.examples('+(i+1)+')')}${button('Chiudi esempio',"document.querySelector('#modal').close()")}</div></div>`)};
F.guide=function(){show(`<h2>Reparto e ufficio</h2><p>Ultimo aggiornamento: 18/11/2026. Per le procedure passo passo apri Istruzioni.</p><p>Stessi dati e stessi controlli. Cambia il modo di lavorare sullo schermo.</p><div class="scroll"><table><thead><tr><th>Reparto</th><th>Ufficio</th></tr></thead><tbody><tr><td>Scansioni, carrelli, cicli e capi da consegnare</td><td>Clienti, contratti, listini e addebiti</td></tr><tr><td>Lavoro assegnato e segnalazione problemi</td><td>Ruoli, permessi, abilità, turni e pianificazione</td></tr><tr><td>Esito chiaro: FATTO, METTI DA PARTE, FERMATI</td><td>Storici, verifiche, scarti e sostituzioni</td></tr></tbody></table></div><h3>Le sei regole</h3><ol><li>Un colore stabile per ogni fase.</li><li>Un’azione principale per schermata.</li><li>Pulsanti grandi e parole brevi.</li><li>Conferma visibile per ogni scansione.</li><li>Un errore bloccante richiede HO CAPITO.</li><li>Numeri reali: mai simulazioni nel lavoro.</li></ol><h3>Quattro passi per introdurla</h3><ol><li>Il responsabile verifica permessi, abilità e turni.</li><li>Etichetta i cesti fisici: RIPARAZIONI, ETICHETTE, VERIFICHE, RILAVAGGIO, SCARTI DA VERIFICARE.</li><li>Prova un lotto completo con un operatore, controllando ogni passaggio.</li><li>Usa la vista reparto e mantieni configurazione e amministrazione in ufficio.</li></ol><p>La vista semplificata non aggiunge permessi e non limita da sola l’accesso ai dati.</p>${button('Vedi 4 esempi di piegatura','floor.examples(0)')}${button('Chiudi',"document.querySelector('#modal').close()")}`)};
const oldDetail=detail;detail=function(...args){
 const list=$('#floorProducts');
 const sameList=F.active&&F.screen==='lot'&&list?.dataset.lotId===String(current?.id)&&list.dataset.phase===F.phase;
 const search=sameList?list.querySelector('#floorProductSearch'):null;
 const selection=search&&document.activeElement===search?[search.selectionStart,search.selectionEnd,search.selectionDirection]:null;
 // A redraw can replace the list before its native toggle event is delivered.
 if(sameList)F.productsOpen=list.open;
 const result=oldDetail(...args);
 F.decorate();
 if(selection&&!$('#modal')?.open){
  const field=$('#floorProductSearch');
  field?.focus({preventScroll:true});
  field?.setSelectionRange(...selection);
 }
 return result;
};
const oldWashRender=washRender;washRender=function(...args){const result=oldWashRender(...args);F.decorate();return result};
const oldRender=render;render=function(...args){$('#app')?.classList.remove('floor-lot','floor-repairs');if(F.active&&(['repairs','repair','ddt','mask','labels'].includes(F.screen)||page==='Reparto'&&!current)){F.draw();return}const result=oldRender(...args);if(cloudUser&&!$('#floorNav')){const b=document.createElement('button');b.id='floorNav';b.textContent='Vista reparto';b.onclick=F.home;$('#nav')?.prepend(b)}return result};
const oldAccept=cloudAccept;let firstUser=null;cloudAccept=function(result,redraw=true){const first=result?.user?.email!==firstUser;if(first){firstUser=result?.user?.email;if(result?.user?.role==='operator'&&!result?.user?.permissions?.production_manage){setMode(true);F.screen='home';page='Reparto';current=null}}const out=oldAccept(result,redraw);if(first&&F.active)setTimeout(()=>void F.refresh(),0);return out};
const oldLogin=standaloneLogin;standaloneLogin=function(...args){setMode(false);firstUser=null;F.request++;return oldLogin(...args)};
const oldGo=go;go=function(destination){if(F.active){if(destination==='Etichette')return F.labels();if(destination==='Mascherine · Confezionamento')return F.mask();if(destination==='DDT fornitori · Airtable')return F.ddt();if(destination==='Riparazioni')return F.repairs();if(destination==='Istruzioni')return F.instructions();if(destination==='Produzione')return F.work();if(destination==='Lotti')return F.list(F.phase);if(destination!=='Reparto')return F.home()}return oldGo(destination)};
document.addEventListener('pointerdown',e=>{if(F.active&&F.screen==='lot'&&!e.target.closest('input,select,textarea,button,a,summary,dialog,.floor-products-table,[contenteditable]'))setTimeout(F.focus,0)});
// La cronologia conserva solo un indice. Le destinazioni restano nella
// scheda corrente e vengono invalidate al cambio di utente.
if(window.history?.pushState && window.MutationObserver && $('#app')){
 let owner=null,session='',index=-1;
 const routes=[];
 function destination(){
  if(!F.active)return {screen:'office',page,id:current?.id};
  const screen=F.screen,route={screen};
  if(screen==='lot'||screen==='lots'){
   route.phase=F.finishedReturn&&screen==='lot'?'finished':F.phase;
   if(F.phase==='fold')route.department=F.foldDepartment;
   if(screen==='lot')route.id=current?.id;
  }
  if(screen==='machines')route.kind=F.machineDepartment;
  if(screen==='repair'){route.id=repairLotId;route.code=repairProductCode}
  if(screen==='labels')route.back=F.labelsReturn;
  return route;
 }
 function state(){return {nexSession:session,nexIndex:index}}
 function remember(){
  const user=cloudUser?.email;
  if(!user)return;
  if(owner!==user){
   owner=user;session=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);routes.length=0;index=-1;
  }
  const route=destination();
  if(JSON.stringify(route)===JSON.stringify(routes[index]))return;
  routes.splice(++index,Infinity,route);
  if(index===0)history.replaceState(state(),'');
  else history.pushState(state(),'');
 }
 function restore(r){
  if(r.screen==='office'){
   if(F.active&&!office())return F.home();
   setMode(false);current=null;
   if(r.id&&db.lots.some(l=>l.id===r.id))return openLot(r.id);
   return go(r.page);
  }
  if(r.phase==='fold')F.foldDepartment=r.department;
  switch(r.screen){
   case 'lots':return F.list(r.phase);
   case 'lot':
    if(!db.lots.some(l=>l.id===r.id))return F.list(r.phase);
    return F.openLot(r.id,r.phase,true);
   case 'machines':return F.machines(r.kind);
   case 'repair':
    F.repairLot(r.id);
    if(r.code&&F.screen==='repair')repairProductDetail(r.id,r.code);
    return;
   case 'labels':F.labels();F.labelsReturn=r.back;return;
   default:return F[r.screen]();
  }
 }
 new MutationObserver(remember).observe($('#app'),{childList:true});
 window.addEventListener('popstate',event=>{
  const target=event.state?.nexIndex;
  if(!owner||owner!==cloudUser?.email||event.state?.nexSession!==session||!routes[target]||target===index)return;
  const dialog=document.querySelector('dialog[open]');
  if(busy()||dialog){
   history.go(index-target);
   if(busy())notify('Attendi la registrazione in corso.');
   else if(dialog.dispatchEvent(new Event('cancel',{cancelable:true})))dialog.close();
   return;
  }
  index=target;
  restore(routes[index]);
  routes[index]=destination();
 });
 const resetLogin=standaloneLogin;
 standaloneLogin=function(...args){owner=null;routes.length=0;index=-1;return resetLogin(...args)};
}
})();
