/* Date-based, read-only view of open Pick records. */
window.PickDeliveries=(function(){
 const base='https://airtable.com/appfq4D7MKC9YxUZi/tblb6h1b7LJw0zOQk/viw4ybZe5h7GqEtt5/';
 const date=value=>value?value.split('-').reverse().join('/'):'—';
 const normalize=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
 const source=snapshot=>snapshot.sourceReadAt
  ?'Ultimo aggiornamento Pick · '+new Date(snapshot.sourceReadAt).toLocaleString('it-IT',{timeZone:'Europe/Rome'})
  :'In attesa della prima sincronizzazione Pick.';
 async function read(){
  const {data,error}=await appSupabase.rpc('laundry_airtable_pick_deliveries');
  if(error||!Array.isArray(data?.items))throw Error('Pick da consegnare non disponibili.');
  return data;
 }
 function row(pick,today){
  const validId=/^rec[A-Za-z0-9]{14}$/.test(pick.id);
  const title='Pick '+(pick.number||'—');
  const label=validId?'<a href="'+base+encodeURIComponent(pick.id)+'" target="_blank" rel="noopener noreferrer">'+esc(title)+'</a>':esc(title);
  const info=[(pick.clients||[]).join(' · '),(pick.orders||[]).length?'CEO '+pick.orders.join(' · '):'',
   (pick.articles||[]).join(' · '),pick.status].filter(Boolean).join(' · ');
  const when=pick.due?(pick.due<today?'Scaduta · ':pick.due===today?'Oggi · ':'Consegna · ')+date(pick.due):'Consegna da programmare';
  return '<li style="margin:8px 0"><strong>'+label+'</strong> · '+esc(when)+
   (info?'<br>'+esc(info):'')+'</li>';
 }
 function renderCalendar(host,snapshot,{start,end,query='',client='',currentWeek}){
  if(snapshot===undefined){host.textContent='Caricamento Pick da consegnare…';return;}
  if(!snapshot){host.textContent='Pick da consegnare non disponibili.';return;}
  const terms=normalize(query).split(/\s+/).filter(Boolean);
  const items=snapshot.items.filter(pick=>{
   const text=normalize([pick.number,...(pick.clients||[]),...(pick.orders||[]),...(pick.articles||[])].join(' '));
   return (!client||(pick.clients||[]).some(name=>normalize(name)===normalize(client)))&&terms.every(term=>text.includes(term));
  });
  const dated=items.filter(pick=>pick.due&&pick.due>=start&&pick.due<=end);
  const overdue=currentWeek?items.filter(pick=>pick.due&&pick.due<start):[];
  const toPlan=currentWeek?items.filter(pick=>!pick.due):[];
  const groups=[['Consegne della settimana',dated],['Scaduti prima di questa settimana',overdue],['Da programmare',toPlan]];
  host.innerHTML='<section class="panel" style="padding:12px;margin:8px 0"><h3>Pick da consegnare</h3>'+
   (groups.some(([,rows])=>rows.length)?groups.filter(([,rows])=>rows.length).map(([title,rows])=>
    '<h4>'+title+'</h4><ul>'+rows.map(pick=>row(pick,snapshot.today)).join('')+'</ul>').join(''):
    '<p>Nessun Pick da consegnare per questa settimana e questi filtri.</p>')+
   '<small>'+esc(source(snapshot))+'</small></section>';
 }
 async function loadCalendar(host,options){
  if(!host)return;
  renderCalendar(host,undefined,options);
  const snapshot=await read().catch(()=>null);
  if(host.isConnected)renderCalendar(host,snapshot,options);
 }
 async function showPopup(active){
  const owner=cloudUser?.email;
  const snapshot=await read().catch(()=>null);
  const sameSession=()=>active()&&cloudUser?.email===owner;
  if(!sameSession()||!snapshot?.items.length||$('#pickDeliveryNotice'))return;
  const modal=document.createElement('dialog');
  modal.id='pickDeliveryNotice';
  modal.setAttribute('aria-labelledby','pickDeliveryNoticeTitle');
  modal.style.cssText='width:min(92vw,560px);max-height:82dvh;overflow:auto;padding:18px;border:1px solid #ccd7e4;border-radius:12px';
  modal.innerHTML=`<h2 id="pickDeliveryNoticeTitle">Pick da consegnare</h2>
   <p data-pick-popup-count role="status"></p>
   <ul data-pick-popup-rows></ul>
   <p><small data-pick-popup-source></small></p>
   <p data-pick-popup-status role="status" hidden></p>
   <div class="tools">
    <button class="btn" type="button" data-pick-popup-close>Ho capito</button>
    <button class="btn secondary" type="button" data-pick-popup-refresh>Aggiorna elenco</button>
   </div>`;
  const count=modal.querySelector('[data-pick-popup-count]'),rows=modal.querySelector('[data-pick-popup-rows]');
  const sourceLabel=modal.querySelector('[data-pick-popup-source]'),status=modal.querySelector('[data-pick-popup-status]');
  const refreshButton=modal.querySelector('[data-pick-popup-refresh]');
  let rendered='',reading=false,shownSnapshot;
  function paint(next){
   const key=JSON.stringify(next);
   if(key===rendered)return;
   rendered=key;shownSnapshot=next;
   const total=next.items.length;
   count.textContent=total?total+' '+(total===1?'Pick aperto':'Pick aperti'):'Nessun Pick da consegnare.';
   rows.hidden=!total;
   rows.innerHTML=next.items.map(pick=>row(pick,next.today)).join('');
   sourceLabel.textContent=source(next);
  }
  function feedback(message){
   status.textContent=message;
   status.hidden=!message;
  }
  const visible=()=>modal.open&&modal.isConnected&&sameSession();
  async function refresh(manual=false){
   if(!visible()||reading||(!manual&&document.hidden))return;
   reading=true;refreshButton.disabled=true;
   if(manual)feedback('Controllo elenco…');
   try{
    const next=await read();
    if(!visible())return;
    const sourceChanged=next.sourceReadAt!==shownSnapshot.sourceReadAt;
    paint(next);
    feedback(manual?(sourceChanged?'Ricevuti dati aggiornati da Airtable.':'Elenco verificato. L’ultima sincronizzazione Airtable è indicata sopra.'):'');
   }catch{
    if(visible())feedback('Aggiornamento non riuscito. L’elenco mostra gli ultimi dati disponibili.');
   }finally{
    reading=false;
    if(visible())refreshButton.disabled=false;
   }
  }
  const onReturn=()=>void refresh();
  refreshButton.onclick=()=>void refresh(true);
  modal.querySelector('[data-pick-popup-close]').onclick=()=>modal.close();
  paint(snapshot);
  document.body.append(modal);
  modal.showModal();
  const timer=setInterval(()=>{
   if(!visible()){clearInterval(timer);if(modal.open)modal.close();return;}
   void refresh();
  },30000);
  document.addEventListener('visibilitychange',onReturn);
  modal.addEventListener('close',()=>{
   clearInterval(timer);
   document.removeEventListener('visibilitychange',onReturn);
   modal.remove();
  },{once:true});
 }
 return {read,renderCalendar,loadCalendar,showPopup};
})();
