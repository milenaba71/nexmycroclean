/* Pure planning functions: minutes in Europe/Rome local business dates, no UTC/DST arithmetic. */
(function(root){
'use strict';
const stations={entry:'Entrata, preparazione e lavaggio',clean:'Clean room · controllo e piegatura',repair:'Riparazioni',out:'Smistamento e controllo uscita'};
function dateAdd(day,n){let d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
function weekday(day){return new Date(day+'T12:00:00Z').getUTCDay()}
function minute(v){if(!/^\d\d:\d\d$/.test(v||''))return null;let [h,m]=v.split(':').map(Number);return h<24&&m<60?h*60+m:null}
function clock(n){return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')}
function positive(v){return Number.isFinite(Number(v))&&Number(v)>0}
function stationList(state){return state.stations||Object.entries(stations).map(([id,name])=>({id,name,kind:id,active:true}))}
function initial(){return {stations:stationList({}),operators:[],overrides:[],machines:[...['1','2','4'].map(n=>({id:'decon-'+n,name:'Lavaggio e decontaminazione '+n,kind:'decon',capacity:50,active:true})),{id:'dry-3',name:'Lavaggio a secco 3',kind:'dry',capacity:50,active:true},...[1,2,3,4].map(n=>({id:'water-'+n,name:'Lavatrice ad acqua '+n,kind:'water',capacity:null,active:true})),...[1,2,3].map(n=>({id:'dryer-'+n,name:'Essiccatoio '+n,kind:'dryer',capacity:null,active:true}))],types:[{id:'entry',name:'Controllo in entrata',station:'entry',mode:'rate',value:85,setup:0,active:true},{id:'fold',name:'Controllo e piegatura in clean room',station:'clean',mode:'rate',value:75,setup:0,active:true},{id:'exit',name:'Smistamento e controllo uscita',station:'out',mode:'rate',value:120,setup:0,active:true},{id:'repair-unknown',name:'Cucito · tempo standard per capo',station:'repair',mode:'piece',value:20,setup:0,active:true}],calendars:[],tasks:[],tickets:[],plan:null,planHistory:[]}}
function defaultShift(station){return {start:'08:00',end:station==='entry'?'14:00':station==='out'?'17:00':'16:00',days:[],breaks:[{name:'Pausa mattina',start:'',minutes:15},{name:'Pranzo',start:'',minutes:station==='out'?60:null},...(station==='entry'?[]:[{name:'Pausa pomeriggio',start:'',minutes:15}])]}}
function intervals(shift){let a=minute(shift?.start),b=minute(shift?.end);if(a===null||b===null||b<=a)return {slots:[],error:'Orario turno incompleto'};let rests=[];for(let p of shift.breaks||[]){if(Number(p.minutes)===0&&p.minutes!==null&&p.minutes!=='')continue;let s=minute(p.start),n=Number(p.minutes);if(s===null||!positive(p.minutes)||s<a||s+n>b)return {slots:[],error:'Orario o durata delle pause da completare'};rests.push([s,s+n])}rests.sort((a,b)=>a[0]-b[0]);let slots=[],cursor=a;for(let [s,e] of rests){if(s<cursor)return {slots:[],error:'Pause sovrapposte'};if(s>cursor)slots.push([cursor,s]);cursor=e}if(cursor<b)slots.push([cursor,b]);return {slots,error:null}}
function shiftForDay(op,day){const hours=op.dayHours?.[day]||{};return {...op,start:hours.start||op.start,end:hours.end||op.end}}
function daySlots(state,op,date){let overrides=state.overrides.filter(x=>x.email===op.email&&x.date===date);if(overrides.length){let all=[],errors=[];for(let x of overrides){if(x.absent)continue;let r=intervals(x);if(r.error)errors.push(r.error);all.push(...r.slots.map(([a,b])=>({start:a,end:b,station:x.station,stations:x.stations})))}all.sort((a,b)=>a.start-b.start);if(overrides.some(x=>x.absent)&&overrides.length>1||all.some((s,i)=>i&&s.start<all[i-1].end))errors.push('Fasce operative sovrapposte');return {slots:errors.length?[]:all,error:errors.join('; ')}}
 if(!op.active||!(op.days||[]).includes(weekday(date)))return {slots:[],error:null};let r=intervals(shiftForDay(op,weekday(date)));return {slots:r.slots.map(([a,b])=>({start:a,end:b,station:op.station})),error:r.error}}
function machineAvailable(state,m){return m.active!==false&&!state.tickets.some(t=>t.machineId===m.id&&t.blocking&&t.status!=='closed')}
function estimate(type,quantity,machine){let q=Number(quantity);if(!type||!positive(q))return {error:'Quantità o lavorazione mancante'};let setup=Number(type.setup||0);if(!Number.isFinite(setup)||setup<0)return {error:'Tempo preparazione non valido'};if(type.mode==='machine'){if(!machine||!positive(machine.capacity)||!positive(type.value)||type.operatorMinutes===null||type.operatorMinutes===''||!Number.isFinite(Number(type.operatorMinutes))||Number(type.operatorMinutes)<0)return {error:'Capacità, durata ciclo o tempo operatore da definire'};let cycles=Math.ceil(q/machine.capacity);return {labor:Math.ceil(setup+cycles*Number(type.operatorMinutes)),machine:Math.ceil(cycles*Number(type.value)),cycles}}
 if(!positive(type.value))return {error:'Tempo da stimare'};return {labor:Math.ceil(setup+(type.mode==='rate'?q*60/Number(type.value):type.mode==='piece'?q*Number(type.value):Number(type.value))),machine:0,cycles:0}}
function overlaps(a,b){return a.start<b.end&&b.start<a.end}
function subtract(slots,busy){let result=[];for(let slot of slots){let parts=[slot];for(let r of busy){parts=parts.flatMap(p=>!overlaps(p,r)?[p]:[...(r.start>p.start?[{...p,end:r.start}]:[]),...(r.end<p.end?[{...p,start:r.end}]:[])])}result.push(...parts)}return result}
function plan(state,first,days=7,nowDay='',nowMinute=0){
 const dates=Array.from({length:days},(_,i)=>dateAdd(first,i)),allocations=[],issues=[],opBusy={},macBusy={},finished=new Map(),pending=new Map(state.tasks.filter(t=>!['completed','cancelled'].includes(t.status)).map(t=>[t.id,t]));
 const users=state.operators.filter(o=>o.active!==false),types=new Map(state.types.map(t=>[t.id,t]));
 const key=(id,d)=>id+'|'+d,absolute=(d,m)=>dates.indexOf(d)*1440+m;
 for(let r of state.machineReservations||[]){if(dates.includes(r.date)&&r.end>r.start)(macBusy[key(r.machineId,r.date)]??=[]).push({start:r.start,end:r.end})}
 // Started/paused assignments are frozen, never silently reassigned.
 for(let t of state.tasks){if(t.status==='completed'){finished.set(t.id,-1);let old=state.plan?.allocations?.find(a=>a.taskId===t.id);if(old)allocations.push({...old,completed:true});}if(['running','paused'].includes(t.status)){let old=state.plan?.allocations?.find(a=>a.taskId===t.id);pending.delete(t.id);if(old){allocations.push({...old,frozen:true});for(let s of old.segments){(opBusy[key(old.email,s.date)]??=[]).push(s)}if(old.machineId)for(let span of old.machineSpans||[{date:old.date,start:old.machineStart,end:old.machineEnd}])(macBusy[key(old.machineId,span.date)]??=[]).push(span);issues.push({taskId:t.id,reason:'Attività avviata: assegnazione conservata; completare prima di pianificare le successive'})}else issues.push({taskId:t.id,reason:'Attività avviata senza piano valido'});}}
 function compatibleMachines(type){
  if(type?.mode==='machine')return state.machines.filter(m=>m.kind===type.machineKind&&(!type.machineId||m.id===type.machineId)&&machineAvailable(state,m));
  if(type?.machineId)return state.machines.filter(m=>m.id===type.machineId&&machineAvailable(state,m));
  return [null];
 }
 function candidate(t,op,m,ready){
  const type=types.get(t.typeId),est=estimate(type,t.quantity,m);
  if(est.error)return null;
  if(type.mode==='machine')return machineCandidate(t,op,m,ready,est,type);
  const plannedLabor=t.remainingMinutes==null?est.labor:Math.ceil(Number(t.remainingMinutes));
  let remaining=plannedLabor;
  const segments=[];
  const machineStart=m?minute(m.start):0,machineEnd=m?minute(m.end):1440;
  if(machineStart===null||machineEnd===null||machineEnd<=machineStart)return null;
  for(const date of dates){
   if(date<(t.releaseDate||first)||date<nowDay)continue;
   const floor=Math.max(machineStart,date===nowDay?nowMinute:0,ready>=0?ready-dates.indexOf(date)*1440:0);
   const available=daySlots(state,op,date).slots.filter(s=>s.stations?s.stations.includes(type.station):s.station===type.station);
   const busy=[...(opBusy[key(op.email,date)]||[]),...(m?macBusy[key(m.id,date)]||[]:[])];
   for(const slot of subtract(available,busy)){
    const start=Math.max(slot.start,floor),end=Math.min(slot.end,machineEnd);
    if(start>=end)continue;
    const used=Math.min(remaining,end-start);
    segments.push({date,start,end:start+used});
    remaining-=used;
    if(remaining===0){
     const finish=absolute(date,start+used);
     return {taskId:t.id,email:op.email,segments,date,machineId:m?.id||null,
      machineStart:m?start:null,machineEnd:m?start+used:null,
      ...(m?{machineSpans:segments}:{}),cycles:0,labor:plannedLabor,finish,
      late:!!t.due&&(date+'T'+clock(finish%1440)>t.due)};
    }
   }
  }
  return null;
 }

 function machineCandidate(t,op,m,ready,est,type){
  let machineSpans=[],segments=[],floor=ready,ma=minute(m.start),mb=minute(m.end);if(ma===null||mb===null||mb<=ma)return null;
  for(let cycle=0;cycle<est.cycles;cycle++){
   let labor=Math.ceil(Number(type.operatorMinutes)+(cycle===0?Number(type.setup||0):0)),found=false;
   for(let date of dates){if(date<(t.releaseDate||first)||date<nowDay)continue;
    let available=daySlots(state,op,date).slots.filter(s=>s.stations?s.stations.includes(type.station):s.station===type.station),busy=[...(opBusy[key(op.email,date)]||[]),...segments.filter(s=>s.date===date)];
    for(let s of subtract(available,busy)){
     let start=Math.max(s.start,ma,date===nowDay?nowMinute:0,floor>=0?floor-dates.indexOf(date)*1440:0);
     for(let x=start;x+labor<=s.end&&x+labor+Math.ceil(Number(type.value))<=mb;x++){
      let span={date,start:x,end:x+labor+Math.ceil(Number(type.value))};
      if([...(macBusy[key(m.id,date)]||[]),...machineSpans.filter(s=>s.date===date)].some(b=>overlaps(span,b)))continue;
      if(labor)segments.push({date,start:x,end:x+labor});machineSpans.push(span);floor=absolute(date,span.end);found=true;break;
     }if(found)break;
    }if(found)break;
   }if(!found)return null;
  }
  let firstSpan=machineSpans[0],last=machineSpans.at(-1);return {taskId:t.id,email:op.email,segments,date:firstSpan.date,machineId:m.id,machineStart:firstSpan.start,machineEnd:last.end,machineSpans,cycles:est.cycles,labor:segments.reduce((n,s)=>n+s.end-s.start,0),finish:floor,late:!!t.due&&(last.date+'T'+clock(last.end)>t.due)};
 }
 const durationMemo=new Map();
 function remainingChain(t,visiting=new Set()){
  if(durationMemo.has(t.id))return durationMemo.get(t.id);if(visiting.has(t.id))return 0;let nextSeen=new Set(visiting);nextSeen.add(t.id);
  let type=types.get(t.typeId),estimates=compatibleMachines(type).map(m=>estimate(type,t.quantity,m)).filter(e=>!e.error),own=estimates.length?Math.min(...estimates.map(e=>(t.remainingMinutes??e.labor)+e.machine)):0;
  let after=state.tasks.filter(x=>!['completed','cancelled'].includes(x.status)&&(x.dependsOn||[]).includes(t.id));let result=own+Math.max(0,...after.map(x=>remainingChain(x,nextSeen)));durationMemo.set(t.id,result);return result;
 }
 function slack(t){if(!t.due)return Infinity;let day=Math.round((Date.parse(t.due.slice(0,10)+'T12:00:00Z')-Date.parse(first+'T12:00:00Z'))/86400000);return day*1440+(minute(t.due.slice(11,16))??1439)-remainingChain(t)-(t.priority?480:0)}
 let ordered=[...pending.values()].sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999')||slack(a)-slack(b)||a.id.localeCompare(b.id));
 while(ordered.length){let progressed=false;for(let t of [...ordered]){let deps=t.dependsOn||[];if(deps.some(id=>!finished.has(id)))continue;let type=types.get(t.typeId);if(!stationList(state).some(s=>s.id===type?.station&&s.active!==false)){issues.push({taskId:t.id,reason:'Postazione disattivata o non disponibile'});ordered=ordered.filter(x=>x.id!==t.id);progressed=true;continue}let ready=Math.max(-1,...deps.map(id=>finished.get(id))),eligible=users.filter(o=>(o.skills||[]).includes(type?.station)&&(!t.assignee||t.assignee===o.email));let machines=compatibleMachines(type);let best=null;for(let op of eligible)for(let m of machines){let c=candidate(t,op,m,ready);if(c&&(!best||c.finish<best.finish||c.finish===best.finish&&c.email<best.email))best=c}if(best){allocations.push(best);for(let s of best.segments)(opBusy[key(best.email,s.date)]??=[]).push(s);if(best.machineId)for(let span of best.machineSpans||[{date:best.date,start:best.machineStart,end:best.machineEnd}])(macBusy[key(best.machineId,span.date)]??=[]).push(span);finished.set(t.id,best.finish)}else{issues.push({taskId:t.id,reason:!type?'Lavorazione mancante':!eligible.length?'Nessun operatore abilitato/assegnato':!machines.length?'Nessuna macchina disponibile':type.mode!=='machine'&&estimate(type,t.quantity).error||'Capacità, turni, pause o tempi insufficienti / da completare'})}ordered=ordered.filter(x=>x.id!==t.id);progressed=true;break}if(!progressed)break}
 for(let t of ordered)issues.push({taskId:t.id,reason:'In attesa di attività precedenti non pianificabili o non completate'});
 return {first,days,createdAt:new Date().toISOString(),allocations,issues};
}
function loadRows(state,first,days=7){return state.operators.filter(o=>o.active!==false).flatMap(o=>Array.from({length:days},(_,i)=>{let date=dateAdd(first,i),av=daySlots(state,o,date),available=av.slots.reduce((n,s)=>n+s.end-s.start,0),reportPlan=[...(state.planHistory||[]),state.plan].filter(p=>p&&date>=p.first&&date<dateAdd(p.first,p.days)).at(-1),assigned=(reportPlan?.allocations||[]).filter(a=>a.email===o.email).flatMap(a=>a.segments).filter(s=>s.date===date).reduce((n,s)=>n+s.end-s.start,0);let actual=state.tasks.flatMap(t=>t.sessions||[]).filter(s=>s.email===o.email&&s.date===date).reduce((n,s)=>n+Number(s.seconds||0)/60,0);return {email:o.email,date,available,assigned,actual,error:av.error}}))}
root.ProductionCore={stations,stationList,initial,defaultShift,dateAdd,weekday,minute,clock,intervals,shiftForDay,daySlots,machineAvailable,estimate,plan,loadRows};
if(typeof module!=='undefined')module.exports=root.ProductionCore;
})(typeof window!=='undefined'?window:globalThis);
