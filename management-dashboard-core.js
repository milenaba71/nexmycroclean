/* Read-only management metrics. Missing records never become estimated production. */
(function(root){
'use strict';
const PC=typeof module!=='undefined'?require('./production-core.js'):root.ProductionCore;
const MC=typeof module!=='undefined'?require('./supabase/functions/mycroclean-assistant/maintenance-core.js'):root.MaintenanceCore;
const list=v=>Array.isArray(v)?v:[];
const dateFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'});
const partsFormat=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function validDate(v){return /^\d{4}-\d{2}-\d{2}$/.test(v||'')&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;}
function day(value){
 const v=String(value||'');
 if(validDate(v))return v;
 const local=v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,?\s+\d{1,2}:\d{2}(?::\d{2})?)?$/);
 if(local){const d=local[3]+'-'+local[2].padStart(2,'0')+'-'+local[1].padStart(2,'0');return validDate(d)?d:'';}
 if(/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/.test(v)&&Number.isFinite(Date.parse(v)))return dateFormat.format(new Date(v));
 return '';
}
function midnight(d){
 if(!validDate(d))throw Error('Seleziona una data valida.');
 const [y,m,n]=d.split('-').map(Number),base=Date.UTC(y,m-1,n);let utc=base;
 for(let i=0;i<3;i++){const p=Object.fromEntries(partsFormat.formatToParts(new Date(utc)).map(x=>[x.type,x.value]));utc+=base-Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second);}
 return utc;
}
function period(from,to,now){
 if(!validDate(from)||!validDate(to)||from>to)throw Error('Controlla le date del periodo.');
 if((Date.parse(to)-Date.parse(from))/86400000>366)throw Error('Seleziona un periodo di massimo 367 giorni.');
 return {from,to,start:midnight(from),end:Math.min(midnight(PC.dateAdd(to,1)),now)};
}
const departments={clean:'Clean room / Light',water:'Acqua',site:'Cantieri',sewing:'Cucito / confezionamento',unknown:'Da definire'};
function taskLots(t){return [...new Set([...list(t.items).map(i=>String(i.lotId)),...list(t.lotIds).map(String),...(t.routeLotId!=null?[String(t.routeLotId)]:[])])];}
function tasksOf(state){const rows=list(state.tasks),ids=new Set(rows.map(t=>t.id));return [...rows,...list(state.plan?.lotTasks).filter(t=>!ids.has(t.id))];}
function pending(row){return !['Uscito','Dismesso'].includes(row.state)&&!row.lifecycleClosed&&!row.replacedBy&&!row.administrativelyClosed;}
function deliveries(lots,state,now){
 const today=dateFormat.format(new Date(now)),tasks=tasksOf(state),allocations=new Map(list(state.plan?.allocations).map(a=>[a.taskId,a])),issues=new Map(list(state.plan?.issues).map(i=>[i.taskId,i.reason]));
 const fresh=!!state.plan&&!state.plan.stale,rows=[];let undated=0;
 for(const lot of lots){
  if(lot.archived)continue;
  const garments=list(lot.rows),remaining=garments.filter(pending).length,open=remaining>0||garments.length===0;
  const scheduled=list(state.calendars).filter(c=>!c.cancelled&&String(c.lotId)===String(lot.id)&&c.due).map(c=>c.due).sort()[0];
  let due=String(lot.due||scheduled||'');if(due.length===10&&scheduled?.startsWith(due))due=scheduled;
  const dueDay=due.slice(0,10);if(!validDate(dueDay)){if(open)undated++;continue;}
  const related=tasks.filter(t=>!['completed','cancelled'].includes(t.status)&&taskLots(t).includes(String(lot.id)));
  const overdue=open&&dueDay<today,reasons=[];
  if(overdue)reasons.push('Consegna scaduta');
  if(open&&dueDay===today)reasons.push(garments.length?'Capi ancora da registrare in uscita':'Lotto senza capi caricati');
  if(open&&fresh&&related.some(t=>allocations.get(t.id)?.late))reasons.push('Il piano prevede il completamento oltre la scadenza');
  if(open&&fresh&&dueDay<=PC.dateAdd(today,7)&&related.some(t=>issues.has(t.id)))reasons.push('Attività non pianificabile: '+[...new Set(related.map(t=>issues.get(t.id)).filter(Boolean))].join('; '));
  if(dueDay!==today&&!reasons.length)continue;
  rows.push({id:lot.id,client:lot.client||'',due,remaining,total:garments.length,overdue,today:dueDay===today,risk:open&&!overdue&&reasons.length>0,reasons,status:overdue?'In ritardo':!open?'Uscite completate':dueDay===today?'Da completare oggi':'A rischio'});
 }
 rows.sort((a,b)=>a.due.localeCompare(b.due)||Number(a.id)-Number(b.id));
 return {today,rows,todayCount:rows.filter(r=>r.today).length,overdue:rows.filter(r=>r.overdue).length,risk:rows.filter(r=>r.risk).length,undated,planStale:!fresh};
}
function report({lots=[],state={},routes={},from,to,now=Date.now()}){
 const range=period(from,to,now),today=dateFormat.format(new Date(now));
 const inRange=d=>!!d&&d>=from&&d<=to&&d<=today;
 const groups=new Map(Object.entries(departments).map(([id,name])=>[id,{id,name,entry:new Set(),work:new Set(),out:new Set()}]));
 const totals={entry:new Set(),work:new Set(),out:new Set()},rewashes=[],discards=new Set(),details=new Map();let unknownDates=0,unclassified=0,pendingRewash=0,pendingDiscard=0;
 const record=(phase,dept,lot,code,date)=>{
  if(!date){unknownDates++;return;}if(!inRange(date))return;
  const id=String(lot.id)+'|'+String(code),group=groups.get(dept)||groups.get('unknown');
  group[phase].add(id);totals[phase].add(id);
  if(group.id==='unknown')unclassified++;
  const key=String(lot.id)+'|'+group.id,entry=details.get(key)||{lotId:lot.id,client:lot.client||'',department:group.name,entry:new Set(),work:new Set(),out:new Set()};entry[phase].add(id);details.set(key,entry);
 };
 for(const lot of lots){
  const rows=list(lot.rows),byCode=new Map(rows.map(r=>[String(r.code).toUpperCase(),r])),seenOut=new Set(),seenFold=new Set();
  for(const event of list(lot.events)){
   const row=byCode.get(String(event.code||'').toUpperCase());if(!row)continue;
   const code=row.code,action=String(event.action||''),date=day(event.at)||day(event.time),dept=routes[code]||'unknown';let phase='';
   if(/^Entrata(?: ·|$)/i.test(action))phase='entry';
   else if(/^(?:Uscita|Smistamento in uscita)(?: ·|$)/i.test(action)){phase='out';if(date)seenOut.add(code);}
   else if(/^(?:Piegatura completata|Piegatura|Piegato|Lavorazione completata|Lavorazione contabilizzata in uscita|Rilavaggio completato|Rilavaggio contabilizzato in uscita)(?: ·|$)/i.test(action)){phase='work';if(date&&/^Pieg/i.test(action))seenFold.add(code);}
   else if(/^Intervento (?:eseguito|completato) ·/i.test(action))phase='sewing';
   if(phase)record(phase==='sewing'?'work':phase,phase==='sewing'?'sewing':dept,lot,code,date);
   if(/^Rilavaggio (?:completato|contabilizzato in uscita)(?: ·|$)/i.test(action)&&inRange(date))rewashes.push({lotId:lot.id,code,date});
   if(/^(?:Segnalato: Scarto|Scarto da restituire al cliente)$/.test(action)&&inRange(date))discards.add(lot.id+'|'+code);
  }
  for(const row of rows){
   const dept=routes[row.code]||'unknown';
   if(row.foldedAt&&!seenFold.has(row.code))record('work',dept,lot,row.code,day(row.foldedAt));
   if(row.exitRecordedAt&&!seenOut.has(row.code)&&!row.administrativelyClosed)record('out',dept,lot,row.code,day(row.exitRecordedAt));
   for(const work of list(row.repairWork))record('work','sewing',lot,row.code,day(work.completedAt));
   if(!lot.archived&&pending(row)){if(row.rewashPending||(row.rewash&&!row.completed&&!row.washed))pendingRewash++;if(row.discard||row.discardForReturn)pendingDiscard++;}
  }
 }
 const timeRows=[],types=new Map([...list(state.types),...list(state.plan?.lotTypes)].map(t=>[t.id,t]));let running=0;
 for(const task of tasksOf(state)){
  if(task.status==='running')running++;
  if(task.status!=='completed'||!inRange(day(task.completedAt)))continue;
  const snap=task.standardSnapshot,estimate=snap?PC.estimate(snap.type,snap.quantity,snap.machine):null,sessions=list(task.sessions);
  const valid=sessions.length>0&&sessions.every(s=>s.seconds!==null&&s.seconds!==undefined&&s.seconds!==''&&Number.isFinite(Number(s.seconds))&&Number(s.seconds)>=0);
  const standard=estimate&&!estimate.error?estimate.labor:null,actual=valid?sessions.reduce((n,s)=>n+Number(s.seconds)/60,0):null;
  timeRows.push({id:task.id,title:task.title||types.get(task.typeId)?.name||'Attività',station:list(state.stations).find(s=>s.id===(snap?.type?.station||types.get(task.typeId)?.station))?.name||'Postazione non indicata',standard,actual,comparable:standard!==null&&actual!==null,lotIds:taskLots(task)});
 }
 const compared=timeRows.filter(t=>t.comparable),standard=compared.reduce((n,t)=>n+t.standard,0),actual=compared.reduce((n,t)=>n+t.actual,0);
 const machines=new Map(list(state.machines).map(m=>[m.id,{id:m.id,name:m.name,spans:[],unknown:0,blocking:false,faults:0,planned:0}]));let excludedTests=0;
 for(const ticket of list(state.tickets)){
  if(MC.isTest(ticket)){excludedTests++;continue;}
  const info=MC.downtime(ticket,now),spans=info.spans.map(s=>({start:Math.max(s.start,range.start),end:Math.min(s.end,range.end)})).filter(s=>s.end>s.start);
  const m=machines.get(ticket.machineId)||{id:ticket.machineId,name:ticket.machineId||'Macchina non indicata',spans:[],unknown:0,blocking:false,faults:0,planned:0};
  m.spans.push(...spans);m.blocking ||=ticket.blocking===true&&ticket.status!=='closed';
  if(info.unknown&&Date.parse(ticket.createdAt)<range.end)m.unknown++;
  if(inRange(day(ticket.createdAt))){if(ticket.maintenance?.kind==='planned')m.planned++;else m.faults++;}
  machines.set(ticket.machineId,m);
 }
 const machineRows=[...machines.values()].map(m=>({...m,minutes:MC.union(m.spans).reduce((n,s)=>n+(s.end-s.start)/60000,0)}));
 return {from,to,asOf:new Date(now).toISOString(),deliveries:deliveries(lots,state,now),
  departments:[...groups.values()].map(g=>({id:g.id,name:g.name,entry:g.entry.size,work:g.work.size,out:g.out.size})),
  totals:Object.fromEntries(Object.entries(totals).map(([k,v])=>[k,v.size])),details:[...details.values()].map(d=>({...d,entry:d.entry.size,work:d.work.size,out:d.out.size})),unknownDates,unclassified,
  quality:{rewashes:rewashes.length,discards:discards.size,pendingRewash,pendingDiscard,complaints:null},
  time:{rows:timeRows,compared:compared.length,missing:timeRows.length-compared.length,standard:compared.length?standard:null,actual:compared.length?actual:null,delta:compared.length?actual-standard:null,running},
  machines:machineRows,downtime:machineRows.reduce((n,m)=>n+m.minutes,0),downtimeUnknown:machineRows.reduce((n,m)=>n+m.unknown,0),excludedTests};
}
root.ManagementDashboard={day,midnight,period,report,deliveries,tasksOf};
if(typeof module!=='undefined')module.exports=root.ManagementDashboard;
})(typeof window!=='undefined'?window:globalThis);
