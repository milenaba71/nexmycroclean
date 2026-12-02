/* Office dashboard; all reads use the existing authenticated application APIs. */
(function(){
 const title='Cruscotto direzione',core=ManagementDashboard;
 const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Rome'});
 const allowed=()=>!!cloudUser&&!window.floor?.active&&(cloudUser.role==='admin'||userCan('production_manage'));
 let from=today(),to=today(),generation=0,snapshot=null,lastReport=null;
 const h=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const num=value=>Number(value).toLocaleString('it-IT',{maximumFractionDigits:1});
 const hours=value=>value===null?'Non disponibile':num(value/60)+' h';
 const date=value=>String(value||'').slice(0,10).split('-').reverse().join('/');
 const table=(headers,rows,empty)=>rows.length?'<div class="md-scroll"><table><thead><tr>'+headers.map(x=>'<th scope="col">'+x+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':'<p class="md-empty">'+h(empty)+'</p>';
 const lotLink=id=>'<button type="button" class="link" data-md-lot="'+h(id)+'">'+h(lotno({id:Number(id)}))+'</button>';
 const card=(label,value,note,tone='')=>'<article class="md-card '+tone+'"><span>'+h(label)+'</span><strong>'+h(value)+'</strong><small>'+h(note)+'</small></article>';
 const section=(name,body,lead='')=>'<section class="panel md-section"><div class="md-section-heading"><h2>'+h(name)+'</h2>'+(lead?'<p>'+h(lead)+'</p>':'')+'</div>'+body+'</section>';
 function active(token,owner){return token===generation&&page===title&&!current&&allowed()&&cloudUser.email===owner;}
 async function load(force=false){
  if(!allowed())return;
  if(!force&&snapshot?.owner===cloudUser.email&&snapshot.revision===cloudRevision&&snapshot.productionRevision===prodRevision&&Date.now()-snapshot.now<15000){draw();return;}
  const token=++generation,owner=cloudUser.email;
  $('#app').innerHTML=heading(title,'Consegne, produzione, tempi e anomalie.')+'<section class="panel md-loading" aria-live="polite">Caricamento dei dati aggiornati…</section>';
  try{
   await pLoad();if(!active(token,owner))return;
   const revision=cloudRevision,productionRevision=prodRevision,lots=clone(db.lots),state=clone(prod),ids=[...new Set(lots.flatMap(l=>(l.rows||[]).map(r=>r.code)).filter(Boolean))],routes={};
   for(let offset=0;offset<ids.length;offset+=1000){
    const data=await productsRead({ids:ids.slice(offset,offset+1000),limit:1000,revision});
    if(!active(token,owner))return;
    if(data.revision!==revision||cloudRevision!==revision||prodRevision!==productionRevision)throw Error('I dati sono cambiati durante la lettura. Premi Riprova per caricare un riepilogo coerente.');
    for(const product of data.rows||[])routes[product.id]=productProcessingDepartment(product)||'unknown';
   }
   if(!active(token,owner))return;
   snapshot={owner,revision,productionRevision,lots,state,routes,now:Date.now()};draw();
  }catch(error){
   if(active(token,owner)){$('#app').innerHTML=heading(title,'Consegne, produzione, tempi e anomalie.')+'<section class="panel md-loading"><p role="alert">'+h(error.message||'Dati non disponibili.')+'</p><button class="btn" data-md-retry>Riprova</button></section>';$('#app [data-md-retry]').onclick=()=>load(true);}
  }
 }
 function draw(){
  if(!snapshot||!allowed()||page!==title||current)return;
  let r;try{r=core.report({...snapshot,from,to});}catch(error){notify(error.message);return;}
  lastReport=r;
  const due=r.deliveries,time=r.time,max=Math.max(1,...r.departments.flatMap(d=>[d.entry,d.work,d.out]));
  const chart=r.departments.map(d=>'<div class="md-flow-row"><strong>'+h(d.name)+'</strong><div>'+[['Entrati',d.entry,'entry'],['Lavorati',d.work,'work'],['Usciti',d.out,'out']].map(([label,n,key])=>'<div class="md-bar-row"><span>'+label+'</span><div class="md-track"><span class="'+key+'" style="width:'+n/max*100+'%"></span></div><b>'+num(n)+'</b></div>').join('')+'</div></div>').join('');
  const deliveryRows=due.rows.map(l=>[lotLink(l.id)+'<br><span>'+h(l.client)+'</span>',h(date(l.due))+(l.due.length>10?'<br>'+h(l.due.slice(11,16)):''),'<span class="md-status '+(l.overdue?'danger':l.risk?'warning':'success')+'">'+h(l.status)+'</span>',num(l.remaining)+' / '+num(l.total),h(l.reasons.join(' · ')||'Tutti i capi risultano usciti')]);
  const machineRows=r.machines.filter(m=>m.minutes||m.unknown||m.blocking||m.faults||m.planned).map(m=>[h(m.name),hours(m.minutes)+(m.unknown?' · parziale':''),num(m.faults),num(m.planned),m.blocking?'<span class="md-status danger">Ferma adesso</span>':'Nessun fermo aperto']);
  const delta=time.delta===null?'Non disponibile':(time.delta>0?'+':'')+hours(time.delta);
  $('#app').innerHTML=heading(title,'Il quadro operativo della lavanderia.', '<button class="btn secondary" data-md-monthly>Analisi mensili</button> <button class="btn" data-md-refresh>Aggiorna dati</button>')+
   '<div class="md-dashboard"><p class="md-updated">Dati letti il '+h(new Date(r.asOf).toLocaleString('it-IT',{timeZone:'Europe/Rome'}))+' · Ora italiana</p>'+
   section('Consegne di oggi e lotti a rischio',
    '<div class="md-cards">'+card('Consegne previste oggi',num(due.todayCount),date(due.today))+card('Lotti in ritardo',num(due.overdue),'Scadenza superata, uscita da completare',due.overdue?'danger':'')+card('Lotti a rischio',num(due.risk),'Da finire oggi o segnalati dal piano',due.risk?'warning':'')+card('Lotti senza scadenza',num(due.undated),'Aperti, data da definire')+'</div>'+
    (due.planStale?'<p class="md-notice">Piano assente o da aggiornare: i ritardi già maturati sono visibili, ma le previsioni del piano non vengono usate per stimare il rischio.</p>':'')+
    table(['Lotto / cliente','Consegna prevista','Situazione','Capi ancora da uscire / totali','Motivo di attenzione'],deliveryRows,'Nessuna consegna prevista oggi e nessun lotto segnalato a rischio.')+
    '<p class="md-note">Situazione attuale, indipendente dal periodo sotto. Un lotto ancora da completare oggi è segnalato in via prudenziale; non è una previsione certa di ritardo. Le uscite completate non certificano la ricezione del cliente.</p>')+
   '<form class="panel md-filters" id="managementFilters"><div><strong>Periodo delle analisi</strong><p>Produzione, tempi, rilavaggi, scarti e fermi.</p></div><label>Dal<input name="from" type="date" required value="'+h(from)+'"></label><label>Al<input name="to" type="date" required value="'+h(to)+'"></label><button class="btn" type="submit">Applica</button><div class="md-presets"><button type="button" class="btn secondary" data-md-period="today">Oggi</button><button type="button" class="btn secondary" data-md-period="week">Questa settimana</button><button type="button" class="btn secondary" data-md-period="month">Questo mese</button><button type="button" class="btn secondary" data-md-export>Esporta CSV</button></div><p data-md-filter-error role="alert"></p></form>'+
   section('Capi per reparto',
    '<div class="md-cards three">'+card('Capi entrati',num(r.totals.entry),'Ingressi registrati nel periodo')+card('Capi lavorati',num(r.totals.work),'Almeno una lavorazione registrata')+card('Capi usciti',num(r.totals.out),'Uscita registrata dal gestionale')+'</div>'+
    '<div class="md-flow-chart" aria-label="Confronto entrati, lavorati e usciti per reparto">'+chart+'</div>'+
    table(['Reparto','Entrati','Lavorati','Usciti'],r.departments.map(d=>[h(d.name),num(d.entry),num(d.work),num(d.out)]),'Nessun movimento.')+
    '<p class="md-note">Un capo conta una volta per lotto e fase nel periodo. Le lavorazioni includono completamenti, piegatura e interventi eseguiti. Un capo può essere lavorato sia nel proprio reparto sia in cucito: il totale generale elimina questi duplicati. I reparti seguono la destinazione attuale del prodotto, non il reparto del cliente. Gli archiviati sono inclusi; le righe annullate sono escluse.</p>'+
    (r.unknownDates?'<p class="md-notice">'+num(r.unknownDates)+' registrazioni senza data leggibile sono escluse dai conteggi temporali.</p>':'')+
    '<details><summary>Dettaglio per lotto e reparto</summary>'+table(['Lotto','Cliente','Reparto','Entrati','Lavorati','Usciti'],r.details.map(d=>[lotLink(d.lotId),h(d.client),h(d.department),num(d.entry),num(d.work),num(d.out)]),'Nessuna registrazione nel periodo.')+'</details>',date(from)+' – '+date(to))+
   section('Ore effettive rispetto ai tempi previsti',
    '<div class="md-cards three">'+card('Ore previste',hours(time.standard),'Standard conservato all’avvio')+card('Ore effettive',hours(time.actual),'Timer chiusi delle stesse attività')+card('Scostamento',delta,time.delta===null?'Dati insufficienti per il confronto':time.delta>0?'Tempo superiore allo standard':'Tempo entro lo standard',time.delta>0?'warning':'')+'</div>'+
    '<p class="md-note">'+time.compared+' attività confrontabili completate nel periodo. '+time.missing+' escluse per standard storico o timer mancanti. '+time.running+' timer attualmente aperti, esclusi. Le ore sono ore-persona totali delle attività completate, anche se iniziate prima del periodo; non sono ore autonome delle macchine.</p>'+
    '<details><summary>Dettaglio attività e copertura dei dati</summary>'+table(['Attività','Postazione','Lotti','Ore previste','Ore effettive'],time.rows.map(t=>[h(t.title),h(t.station),t.lotIds.map(lotLink).join(' '),hours(t.standard),hours(t.actual)]),'Nessuna attività completata con un consuntivo nel periodo.')+'</details>')+
   section('Rilavaggi, scarti, reclami e fermi macchina',
    '<div class="md-cards">'+card('Rilavaggi registrati',num(r.quality.rewashes),'Cicli completati nel periodo')+card('Capi segnalati come scarto',num(r.quality.discards),'Segnalazioni datate nel periodo')+card('Reclami clienti','Non disponibile','Registro reclami dedicato non presente')+card('Ore di fermo documentate',hours(r.downtime),r.downtimeUnknown?'Storico parziale: '+r.downtimeUnknown+' ticket incompleti':'Intervalli sovrapposti uniti per macchina',r.downtimeUnknown?'warning':'')+'</div>'+
    '<p class="md-note">Adesso nei lotti aperti: '+num(r.quality.pendingRewash)+' capi con rilavaggio da eseguire e '+num(r.quality.pendingDiscard)+' capi segnalati come scarto ancora da uscire. Sono situazioni attuali, non nuovi eventi del periodo. Le segnalazioni di scarto non equivalgono a dismissioni definitive. I rilavaggi senza un evento di completamento datato non sono ricostruiti.</p>'+
    table(['Macchina','Ore di fermo nel periodo','Nuovi guasti','Manutenzioni programmate','Situazione attuale'],machineRows,'Nessun fermo o guasto documentato per il periodo selezionato.')+
    '<p class="md-note">Ore solari di indisponibilità, comprese quelle fuori turno; non sono ore di produzione perse. Le prove sono escluse. Le manutenzioni programmate restano distinte dai guasti. Durate mancanti non vengono stimate. I controlli qualità non vengono conteggiati come reclami.</p>')+'</div>';
  bind();
 }
 function bind(){
  const app=$('#app');
  app.querySelector('[data-md-refresh]').onclick=()=>load(true);
  app.querySelector('[data-md-monthly]').onclick=()=>go('Dashboard');
  app.querySelectorAll('[data-md-lot]').forEach(button=>button.onclick=()=>{generation++;page='Lotti';openLot(Number(button.dataset.mdLot));});
  app.querySelectorAll('[data-md-period]').forEach(button=>button.onclick=()=>{
   to=today();from=button.dataset.mdPeriod==='month'?to.slice(0,7)+'-01':button.dataset.mdPeriod==='week'?ProductionCore.dateAdd(to,-((ProductionCore.weekday(to)+6)%7)):to;draw();
  });
  app.querySelector('#managementFilters').onsubmit=event=>{
   event.preventDefault();const f=new FormData(event.target),nextFrom=f.get('from'),nextTo=f.get('to');
   try{core.period(nextFrom,nextTo,snapshot.now);from=nextFrom;to=nextTo;draw();}catch(error){event.target.querySelector('[data-md-filter-error]').textContent=error.message;}
  };
  app.querySelector('[data-md-export]').onclick=()=>{
   const r=lastReport,rows=[['Cruscotto direzione','Dal',r.from,'Al',r.to,'Lettura',r.asOf],[],['Reparto','Entrati','Lavorati','Usciti'],...r.departments.map(d=>[d.name,d.entry,d.work,d.out]),[],['Indicatore','Valore','Unità / significato'],['Ore previste',r.time.standard===null?'Non disponibile':r.time.standard/60,'ore-persona'],['Ore effettive',r.time.actual===null?'Non disponibile':r.time.actual/60,'ore-persona'],['Attività confrontabili',r.time.compared],['Rilavaggi completati',r.quality.rewashes],['Capi segnalati scarto',r.quality.discards],['Reclami','Non disponibile'],['Fermo documentato',r.downtime/60,'ore solari'],[],['Consegne attuali',r.deliveries.today],['Lotto','Cliente','Scadenza','Situazione','Capi da uscire'],...r.deliveries.rows.map(l=>[l.id,l.client,l.due,l.status,l.remaining])];
   const cell=value=>{let s=String(value??'');if(/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
   download('\ufeff'+rows.map(row=>row.map(cell).join(';')).join('\r\n'),'cruscotto-direzione-'+from+'_'+to+'.csv','text/csv;charset=utf-8');
  };
 }
 const previousRender=render;
 render=function(...args){
  const result=previousRender.apply(this,args),nav=$('#nav');
  if(!allowed()){generation++;snapshot=null;lastReport=null;$('#managementDashboardNav')?.remove();return result;}
  if(nav&&!$('#managementDashboardNav')){const b=document.createElement('button');b.id='managementDashboardNav';b.textContent=title;b.onclick=()=>go(title);nav.prepend(b);}
  $('#managementDashboardNav')?.classList.toggle('active',page===title);
  if(page===title&&!current)void load();else generation++;
  return result;
 };
 const oldDashboard=intakeDashboard;
 intakeDashboard=function(...args){const result=oldDashboard.apply(this,args);if(allowed()){
  const block=document.createElement('section');block.className='panel md-entry';block.innerHTML='<div><h2>Cruscotto direzione</h2><p>Consegne di oggi, produzione per reparto, tempi e anomalie.</p></div><button type="button" class="btn">Apri cruscotto</button>';block.querySelector('button').onclick=()=>go(title);$('#app .heading')?.after(block);
 }return result;};
 if(cloudUser)render();
})();
