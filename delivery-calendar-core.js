/* Calendar dates use local Rome wall time; date arithmetic uses UTC to avoid DST drift. */
(function(root){
 const add=(day,n)=>{const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
 const weekday=day=>new Date(day+'T12:00:00Z').getUTCDay();
 function nowRome(){return new Date().toLocaleString('sv-SE',{timeZone:'Europe/Rome',hour12:false}).replace(' ','T').slice(0,16)}
 function calculate({clientId,departmentId='',arrived=nowRome(),rules=[],calendar=[]}){
  const day=arrived.slice(0,10),dep=departmentId||'';
  let eligible=rules.filter(s=>s.clientId===clientId&&s.active===true&&['',dep].includes(s.departmentId||'')&&s.start<=day&&(!s.end||s.end>=day));
  const scope=dep&&eligible.some(s=>s.departmentId===dep)?dep:'';eligible=eligible.filter(s=>(s.departmentId||'')===scope);
  const regular=eligible.some(s=>Number(s.weekday)===weekday(day));if(regular)eligible=eligible.filter(s=>Number(s.weekday)===weekday(day));
  let best=null;
  for(const s of eligible){
   const days=Number(s.deliveryDays);if(!Number.isInteger(days)||days<0||days>14||!/^\d{2}:\d{2}$/.test(s.deliveryTime))continue;
   for(let n=regular?0:-days;n<=366;n++){
    const sourceDate=add(day,n);if(s.end&&sourceDate>s.end)break;if(weekday(sourceDate)!==Number(s.weekday))continue;
    const events=calendar.filter(e=>e.clientId===clientId&&(e.departmentId||'')===scope&&e.recurrenceId===s.id&&e.sourceDate===sourceDate);
    const event=events.find(e=>e.exception===true)||events[0];if(event?.cancelled)continue;
    const deliveryAt=(event?.due||add(sourceDate,days)+'T'+s.deliveryTime).slice(0,16);
    if(deliveryAt<=arrived||deliveryAt.slice(0,10)<s.start)continue;
    const proposal={due:deliveryAt.slice(0,10),deliveryAt,dueSource:'client_schedule',deliveryScheduleId:s.id,deliverySourceDate:sourceDate,deliveryCalculation:regular?'scheduled_arrival':'next_delivery'};
    if(!best||deliveryAt<best.deliveryAt)best=proposal;
   }
  }
  return best;
 }
 const api={calculate,nowRome};if(typeof module==='object'&&module.exports)module.exports=api;else root.ClientDelivery=api;
})(typeof window==='undefined'?globalThis:window);
