const assert=require('node:assert/strict');
const fs=require('node:fs');
const { PGlite }=require('@electric-sql/pglite');
const { JSDOM }=require('jsdom');

async function main(){
 const core=await import('../supabase/functions/mycroclean-airtable-pick/normalize.mjs');
 const {fields,tableId,baseId}=core;
 const rid='rec12345678901234',orderId='recABCDEFGHIJKLMN';
 const payload={baseId,tableId,readAt:'2026-12-01T10:00:00Z',records:[{
  id:rid,cellValuesByFieldId:{
   [fields.serial]:42,[fields.orderLinks]:[{id:orderId,name:'CEO 123'}],
   [fields.orderCodes]:{linkedRecordIds:[orderId],valuesByLinkedRecordId:{[orderId]:[123]}},
   [fields.clients]:{valuesByLinkedRecordId:{[orderId]:[{name:'Cliente <test>'}]}},
   [fields.stockCode]:['B123'],[fields.stockName]:['Tuta'],[fields.requested]:15,[fields.departing]:0,
   [fields.pickDate]:'2026-12-01',[fields.status]:'Parzialmente evaso'
  }
 }]};
 const normalized=core.normalizePickPayload(payload);
 const row=normalized.records[0].data;
 assert.equal(row.number,'42');
 assert.deepEqual(row.orders,['123']);
 assert.deepEqual(row.orderIds,[orderId]);
 assert.deepEqual(row.articles,['B123']);
 assert.strictEqual(row.departing,0);
 assert.throws(()=>core.normalizePickPayload({...payload,tableId:'other'}),/INVALID_PAYLOAD/);

 const db=new PGlite(),dom=new JSDOM('<main></main>',{runScripts:'outside-only'});
 try{
  await db.exec(`
   create role anon;
   create role authenticated;
   create role service_role;
   create schema laundry_private;
   create table public.laundry_airtable_orders(id text primary key,data jsonb);
   grant usage on schema laundry_private to authenticated,service_role;
   create function laundry_private.laundry_authenticated(text,jsonb) returns jsonb language sql as
    $$select '{}'::jsonb$$;
  `);
  await db.exec(fs.readFileSync('sql/airtable-pick.sql','utf8'));
  const key='a'.repeat(64),b=JSON.stringify(normalized);
  await db.query("insert into laundry_private.airtable_pick_sync(key_hash) values(encode(sha256(convert_to($1,'UTF8')),'hex'))",[key]);
  await db.exec('set role service_role');
  const ingest=async(token,body)=>(await db.query('select public.laundry_airtable_pick_ingest($1,$2::jsonb) as result',[token,body])).rows[0].result;
  await assert.rejects(()=>ingest('b'.repeat(64),b),/UNAUTHORIZED_PICK_SYNC/);
  assert.deepEqual(await ingest(key,b),{upserted:1});
  assert.deepEqual(await ingest(key,b),{upserted:0});
  assert.deepEqual(await ingest(key,JSON.stringify({...normalized,readAt:'2026-12-01T09:00:00Z'})),{upserted:0});
  await db.exec('set role anon');
  await assert.rejects(()=>db.query('select public.laundry_airtable_pick()'),/permission denied/);
  await db.exec('set role authenticated');
  await assert.rejects(()=>db.query('select * from laundry_private.airtable_pick'),/permission denied/);
  const snapshot=(await db.query('select public.laundry_airtable_pick() as snapshot')).rows[0].snapshot;
  assert.equal(snapshot.records.length,1);

  await db.exec('reset role');
  await db.exec(fs.readFileSync('sql/airtable-pick-deliveries.sql','utf8'));
  const fixtures=[
   ['rec00000000000001','P-CHIUSO','🟢 Evaso','rec00000000000011','2026-12-01',15],
   ['rec00000000000002','P-APERTO','🔴 Da evadere','rec00000000000012','2026-12-03',null],
   ['rec00000000000003','P-RESIDUO','🟡 Parzialmente evaso','rec00000000000013','2026-12-02',8.5]
  ];
  for(const [id,number,status,linkedOrder,due,departing] of fixtures){
   await db.query('insert into public.laundry_airtable_orders values($1,$2)',[linkedOrder,JSON.stringify({due})]);
   await db.query('insert into laundry_private.airtable_pick values($1,now(),$2)',[id,JSON.stringify({
    ...row,number,status,departing,orderIds:[linkedOrder]
   })]);
  }
  await db.exec('set role authenticated');
  const pending=(await db.query('select public.laundry_airtable_pick_deliveries() as snapshot')).rows[0].snapshot;

  const w=dom.window;
  const $=selector=>w.document.querySelector(selector);
  Object.assign(w,{$,cloudUser:{email:'test@example.test'},
   esc:value=>String(value??'').replace(/[<>&"']/g,char=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'})[char]),
   airtableOrderUrl:id=>'https://airtable.com/orders/'+id,
   appSupabase:{rpc:async name=>{assert.equal(name,'laundry_airtable_pick_deliveries');return {data:pending};}}
  });
  w.eval(fs.readFileSync('airtable-cards.js','utf8'));
  w.eval(fs.readFileSync('airtable-pick.js','utf8'));
  w.eval(fs.readFileSync('pick-deliveries.js','utf8'));
  w.eval(fs.readFileSync('assistant-deliveries.js','utf8'));
  w.AssistantDeliveries.renderViews($('main'),{briefing:{today:'2026-12-01'}});
  [...w.document.querySelectorAll('button')].find(button=>button.textContent==='Pick').click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.match($('[data-pick-results]').textContent,/Cliente <test>/);
  assert.match($('[data-pick-results]').textContent,/B123/);
  assert.equal($('test'),null);
  const cards=[...w.document.querySelectorAll('[data-pick-results] .pick-summary-card')];
  assert.deepEqual(cards.map(card=>card.querySelector('h4').textContent),['Pick P-RESIDUO','Pick P-APERTO','Pick 42']);
  assert.match(cards[0].querySelector('.pick-summary-status').textContent,/Consegna prevista 02\/12\/2026/);
  assert.match(cards[0].querySelector('.pick-summary-details').textContent,/Cliente \/ indirizzo[\s\S]*Cliente <test>[\s\S]*Prodotto[\s\S]*B123/);
  assert.equal(cards[0].querySelector('.pick-summary-quantities div:last-child dd').textContent,'6,5');
  assert.equal($('[data-pick-results] table'),null);
  const input=$('[data-pick-search]');
  input.value='P-CHIUSO';input.dispatchEvent(new w.Event('input'));
  assert.equal(w.document.querySelectorAll('[data-pick-results] .pick-summary-card').length,0);
  input.value='inesistente';input.dispatchEvent(new w.Event('input'));
  assert.match($('[data-pick-results]').textContent,/Nessun Pick/);
  console.log('PASS Pick normalization and CEO identity, authenticated mirror, ingestion retry/ordering, assistant tab, escaping and search');
 }finally{
  dom.window.close();
  await db.close();
 }
}

main().catch(error=>{console.error(error);process.exitCode=1;});
