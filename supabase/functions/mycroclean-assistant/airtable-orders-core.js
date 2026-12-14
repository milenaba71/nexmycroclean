/* Deterministic priorities from the authenticated Airtable mirror. No writes. */
(function(root){
'use strict';
const text=v=>typeof v==='string'?v:'';
const norm=v=>text(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
const quantity=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null;
function day(v){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return null;const t=Date.parse(v+'T00:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===v?v:null}
function evidence(snapshot,{query='',page=0,now=new Date()}={}){
 if(!snapshot||!Array.isArray(snapshot.orders))throw Error('ORDERS_UNAVAILABLE');
 if(typeof query!=='string'||query.length>120||!Number.isInteger(page)||page<0||page>1000)throw Error('INVALID_FILTER');
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const needle=norm(query),rows=[];
 for(const item of snapshot.orders){
  const o=item?.data;if(!o||typeof o!=='object')continue;
  const clients=(Array.isArray(o.clients)?o.clients:[]).map(c=>text(c?.name)).filter(Boolean);
  if(needle&&!norm([o.code,o.customerOrder,o.productionLot,o.texoCode,...clients].join(' ')).includes(needle))continue;
  const remaining=quantity(o.remaining),ordered=quantity(o.quantity),due=day(o.due);
  if(remaining===0)continue;
  rows.push({id:item.id,code:text(o.code),customerOrder:text(o.customerOrder),clients,due,
   priority:remaining===null?'Quantità da verificare':!due?'Data da definire':due<today?'Scaduto':due===today?'Oggi':'Prossime consegne',
   daysOverdue:due&&due<today?Math.round((Date.parse(today)-Date.parse(due))/86400000):0,
   quantity:ordered,remaining,delivered:ordered!==null&&remaining!==null&&remaining<=ordered?ordered-remaining:null,
   quantityWarning:remaining===null?(typeof o.remaining==='number'&&Number.isFinite(o.remaining)&&o.remaining<0?'Residuo negativo ('+o.remaining+'): verificare in Airtable':'Quantità residua non disponibile'):ordered!==null&&remaining>ordered?'Residuo superiore alla quantità ordinata: verificare':null,
   status:text(o.status),productionLot:text(o.productionLot),texoCode:text(o.texoCode),notes:text(o.notes).slice(0,300),
   sourceReadAt:item.sourceReadAt||null,syncedAt:item.syncedAt||null});
 }
 // Unknown quantities are retained for verification, never reported as zero.
 rows.sort((a,b)=>(a.remaining===null)-(b.remaining===null)||(a.due===null)-(b.due===null)||(a.due||'').localeCompare(b.due||'')||a.code.localeCompare(b.code,'it')||text(a.id).localeCompare(text(b.id)));
 const known=rows.filter(r=>r.remaining!==null),size=20,start=page*size;
 const stamps=rows.map(r=>r.sourceReadAt).filter(v=>typeof v==='string'&&Number.isFinite(Date.parse(v))).sort();
 return {source:'Ordini clienti Airtable importati in Next Microclean',asOf:snapshot.metadata?.lastReadAt||snapshot.metadata?.lastSyncAt||null,
  lastSyncAt:snapshot.metadata?.lastSyncAt||null,oldestOrderReadAt:stamps[0]||null,today,timeZone:'Europe/Rome',query,page,pageSize:size,
  totalPendingOrders:known.length,totalKnownRemaining:known.reduce((sum,r)=>sum+r.remaining,0),unknownRemainingOrders:rows.length-known.length,
  overdueOrders:known.filter(r=>r.due&&r.due<today).length,undatedOrders:known.filter(r=>!r.due).length,
  totalMatches:rows.length,nextPage:start+size<rows.length?page+1:null,orders:rows.slice(start,start+size),
  limits:['Dati dell’ultimo aggiornamento ricevuto, non una lettura diretta in tempo reale di Airtable.',
   'Il residuo proviene da Airtable: non sottrarre nuovamente le uscite dei lotti né confonderlo con barcode o capi presenti in reparto.',
   'Il dettaglio degli articoli ordinati non è importato: non dedurlo dalle note o dai prodotti collegati.',
   'Le eliminazioni alla fonte non cancellano automaticamente lo storico importato; segnalare dati datati o stati in conflitto con il residuo.']};
}
root.AirtableOrdersCore={evidence};
if(typeof module!=='undefined')module.exports=root.AirtableOrdersCore;
})(globalThis);
