/* Read-only wash history. "Fine prevista" comes from the program, not a sensor. */
window.WashTrace=(function(){
 const dateTime=new Intl.DateTimeFormat('it-IT',{timeZone:'Europe/Rome',dateStyle:'short',timeStyle:'short'});
 const todayInRome=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'});
 const dateLabel=value=>value?dateTime.format(new Date(value)):'—';
 const pageSize=30;
 function rowMarkup(row){
  const detail=row.details;
  const lot=detail.lotId?lotno({id:detail.lotId,date:detail.lotDate||row.cycle_at}):'Lotto non disponibile';
  const identity=[lot,detail.cartNumber?'Carrello N° '+detail.cartNumber:null,detail.client,detail.department].filter(Boolean).join(' · ');
  const status=row.state==='estimated'?(row.completed_at?'Fine registrata':'Fine stimata'):
   ({running:'In lavaggio',blocked:'Interrotto',cancelled:'Avvio annullato',removed:'Carrello rimosso'})[row.state]||'Stato non disponibile';
  const ended=row.completed_at?'<p>Fine registrata · '+esc(dateLabel(row.completed_at))+'</p>':
   detail.expectedEnd&&['estimated','running'].includes(row.state)?'<p>Fine prevista · '+esc(dateLabel(detail.expectedEnd))+'</p>':'';
  return '<article class="panel" style="padding:12px;margin:8px 0">'+
   '<strong>'+esc(row.product_type)+' · '+esc(row.quantity)+(row.quantity===1?' capo':' capi')+'</strong> · '+esc(status)+
   '<p>'+esc(identity)+'</p><p><b>'+esc(detail.program||'Programma non disponibile')+'</b> · '+esc(detail.machine||'Macchina non disponibile')+
   (detail.durationMinutes?' · '+esc(detail.durationMinutes)+' min programmati':'')+'</p>'+
   '<p>'+(row.started_at?'Avvio':'Data registrata')+' · '+esc(dateLabel(row.started_at||row.cycle_at))+'</p>'+ended+
   (row.reconstructed?'<small>Tipo ricostruito dalla scheda attuale</small>':'')+'</article>';
 }
 function open(){
  if(lotBusy()||washBusy||dryBusy)return notify('Attendi la registrazione in corso.');
  const today=todayInRome.format(new Date()),owner=cloudUser?.email;
  show(`<section id="washTrace"><h2>Storico lavaggi</h2>
   <form>
    <label>Tipo di prodotto<input name="type" type="search" maxlength="120" placeholder="Es. Tuta ignifuga"></label>
    <label>Dal<input name="from" type="date" required value="${PC.dateAdd(today,-27)}"></label>
    <label>Al<input name="to" type="date" required value="${today}"></label>
    <button class="btn" type="submit">Cerca</button>
    <button class="btn secondary" type="button" data-trace-close>Chiudi</button>
   </form>
   <p role="status" data-trace-status></p><div data-trace-results></div><div class="tools" data-trace-pages></div></section>`);
  const modal=$('#modal'),section=$('#washTrace'),form=section.querySelector('form');
  const status=section.querySelector('[data-trace-status]'),results=section.querySelector('[data-trace-results]');
  const pages=section.querySelector('[data-trace-pages]');
  let request=0;
  section.querySelector('[data-trace-close]').onclick=()=>modal.close();
  async function search(offset=0,filters){
   const id=++request;
   const args={...(filters||{p_from:form.elements.from.value,p_to:form.elements.to.value,p_type:form.elements.type.value.trim()}),p_offset:offset};
   results.replaceChildren();pages.replaceChildren();
   if(args.p_from>args.p_to){status.textContent='La data iniziale deve precedere o coincidere con quella finale.';return;}
   status.textContent='Caricamento lavaggi…';
   const active=()=>id===request&&section.isConnected&&modal.open&&cloudUser?.email===owner;
   try{
    const {data,error}=await appSupabase.rpc('laundry_wash_trace',args);
    if(!active())return;
    if(error||!Array.isArray(data?.items))throw Error();
    status.textContent=data.total?'Risultati '+(offset+1)+'–'+(offset+data.items.length)+' di '+data.total:'Nessun lavaggio registrato per questi filtri.';
    results.innerHTML=data.items.map(rowMarkup).join('');
    for(const [label,start] of [['Precedenti',offset-pageSize],['Successivi',offset+pageSize]]){
     if(start<0||start>=data.total)continue;
     const button=document.createElement('button');
     button.type='button';button.className='btn secondary';button.textContent=label;
     button.onclick=()=>void search(start,args);
     pages.append(button);
    }
   }catch{if(active())status.textContent='Storico non disponibile. Riprova.';}
  }
  form.onsubmit=event=>{event.preventDefault();void search();};
  void search();
 }
 return {open};
})();
