const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const core=require('../supabase/functions/mycroclean-assistant/airtable-orders-core.js');
const now=new Date('2026-12-08T23:30:00Z'); // Already December 9 in Rome.
const order=(id,due,remaining,extra={})=>({id,sourceReadAt:'2026-12-08T10:00:00Z',data:{code:id,clients:[{name:'Cliente A'}],quantity:100,remaining,due,...extra}});
const snapshot={metadata:{lastReadAt:'2026-12-08T10:00:00Z'},orders:[order('future','2026-12-10',10),order('today','2026-12-09',20),order('old','2026-12-01',30),order('closed','2026-11-01',0),order('unknown','2026-11-01',null),order('undated',null,5),order('invalid','2026-02-30',2)]};
const e=core.evidence(snapshot,{now});
assert.equal(e.today,'2026-12-09');assert.deepEqual(e.orders.map(o=>o.code),['old','today','future','invalid','undated','unknown']);
assert.equal(e.totalPendingOrders,5);assert.equal(e.totalKnownRemaining,67);assert.equal(e.unknownRemainingOrders,1);assert.equal(e.overdueOrders,1);assert.equal(e.undatedOrders,2);
assert.equal(e.orders[0].delivered,70);assert.equal(e.orders[0].daysOverdue,8);assert.equal(e.orders.at(-1).delivered,null);assert.equal(e.asOf,snapshot.metadata.lastReadAt);
assert.equal(core.evidence(snapshot,{query:'CLIENTE A',now}).totalMatches,6);assert.equal(core.evidence(snapshot,{query:'closed',now}).totalMatches,0);
const negative=core.evidence({orders:[order('negative','2026-12-01',-8),order('zero','2026-12-01',0),order('pending','2026-12-01',3)]},{now});
assert.equal(negative.totalPendingOrders,1);assert.equal(negative.totalKnownRemaining,3);assert.equal(negative.unknownRemainingOrders,1);assert.equal(negative.orders.some(o=>o.code==='zero'),false);assert.equal(negative.orders.find(o=>o.code==='negative').priority,'Quantità da verificare');assert.match(negative.orders.find(o=>o.code==='negative').quantityWarning,/Residuo negativo \(-8\)/);
assert.throws(()=>core.evidence({},{}),/ORDERS_UNAVAILABLE/);assert.throws(()=>core.evidence(snapshot,{page:-1}),/INVALID_FILTER/);
const many={orders:Array.from({length:45},(_,i)=>order(String(i).padStart(2,'0'),'2026-12-10',1))};
assert.equal(core.evidence(many,{page:0,now}).nextPage,1);assert.equal(core.evidence(many,{page:2,now}).orders.length,5);assert.equal(core.evidence(many,{page:2,now}).nextPage,null);assert.equal(core.evidence(many,{now}).asOf,null);
const inconsistent=core.evidence({orders:[order('x',null,120)]},{now}).orders[0];assert.equal(inconsistent.delivered,null);assert(inconsistent.quantityWarning);
// Invoke the actual Edge handler with mocked HTTP responses, retaining the
// authenticated RPC path and its authorization failures.
const source=require('node:module').stripTypeScriptTypes(fs.readFileSync('supabase/functions/mycroclean-assistant/index.ts','utf8').replace(/^import '\.\/[^']+';\n/gm,''));
async function run(denied=false,badPage=false){
 let handler,step=0,seen,requests=[];
 vm.runInNewContext(source,{Response,Request,AbortSignal,Date,JSON,String,Set,Array,Object,Number,Error,Intl,AirtableOrdersCore:core,console:{warn:()=>{}},Deno:{env:{get:k=>k==='PRODUCT_PHOTO_OPENAI_KEY'?'test':'https://example.test'},serve:f=>handler=f},fetch:async(url,opts)=>{
  const body=JSON.parse(opts.body);requests.push({url,body,authorization:opts.headers.Authorization});
  if(url.includes('knowledge'))return Response.json({});if(url.includes('quota'))return Response.json({allowed:true});
  if(url.includes('/rpc/laundry_airtable_orders'))return Response.json(snapshot,{status:denied?403:200});
  assert(url.includes('api.openai.com'));
  if(++step===1){assert(body.tools.some(t=>t.name==='airtable_orders'));return Response.json({status:'completed',output:[{type:'function_call',call_id:'order-read',name:'airtable_orders',arguments:JSON.stringify({query:'',page:badPage?-1:0})}]});}
  seen=JSON.parse(body.input.find(i=>i.type==='function_call_output').output);
  return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({answer:badPage?'Dati non verificati.':'Ordini da consegnare in priorità.',sourceIds:badPage?[]:[seen.sourceId]})}]}]});
 }});
 const response=await handler(new Request('https://example.test',{method:'POST',headers:{Authorization:'Bearer operator'},body:JSON.stringify({question:'Ordini Airtable CEO: cosa resta da consegnare?'})}));
 return {status:response.status,body:await response.json(),seen,requests};
}
(async()=>{
 const r=await run();assert.equal(r.status,200);assert.equal(r.seen.data.totalKnownRemaining,67);assert.equal(r.body.sources[0].updatedAt,snapshot.metadata.lastReadAt);
 assert.equal(r.requests.find(r=>r.url.includes('/rpc/laundry_airtable_orders')).authorization,'Bearer operator');
 assert.equal((await run(true)).status,403);
 const bad=await run(false,true);assert.equal(bad.seen.error,'INVALID_FILTER');assert(!bad.requests.some(r=>r.url.includes('/rpc/laundry_airtable_orders')));
 assert(!r.requests.some(r=>/save|ingest|update/.test(r.url)));
 console.log('PASS delivery priorities, Rome date, partial quantities, unknowns, invalid dates, pagination, source freshness and authenticated read-only Edge tool');
})().catch(e=>{console.error(e);process.exitCode=1});
