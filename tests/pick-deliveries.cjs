const assert=require('node:assert/strict');
const fs=require('node:fs');
const { PGlite }=require('@electric-sql/pglite');
const { JSDOM }=require('jsdom');

async function main(){
 const db=new PGlite(),dom=new JSDOM('<main></main>',{runScripts:'outside-only'});
 try{
  await db.exec(`
   create role anon;
   create role authenticated;
   create role service_role;
   create schema laundry_private;
   grant usage on schema laundry_private to authenticated;
   create function laundry_private.laundry_authenticated(text,jsonb) returns jsonb language sql as
    $$select '{}'::jsonb$$;
   create table public.laundry_airtable_orders(id text primary key,data jsonb);
   insert into public.laundry_airtable_orders values
    ('rec10000000000001','{"due":"2026-12-17"}'),
    ('rec10000000000002','{"due":"2026-12-18"}'),
    ('rec10000000000003','{"due":"2026-12-01"}');
  `);
  await db.exec(fs.readFileSync('sql/airtable-pick.sql','utf8'));
  const sample=[
   ['rec20000000000001','P-01','🔴 Da evadere',['rec10000000000001']],
   ['rec20000000000002','P-02','🟢 Evaso',['rec10000000000001']],
   ['rec20000000000003','P-03','🟡 Parzialmente evaso',['rec10000000000001','rec10000000000002']],
   ['rec20000000000004','P-04','🔴 Da evadere',[]],
   ['rec20000000000005','P-05','🔴 Da evadere',['rec10000000000003']]
  ];
  for(const [id,number,status,orderIds] of sample){
   const data={number,status,orderIds,clients:['Alfa <test>'],orders:['123'],articles:['AB-1'],
    pickDate:'2026-12-15',fulfilledDate:'2026-12-04'};
   await db.query('insert into laundry_private.airtable_pick(id,source_read_at,data) values($1,now(),$2)',[id,JSON.stringify(data)]);
  }
  await db.exec(fs.readFileSync('sql/airtable-pick-deliveries.sql','utf8'));
  await db.exec('set role anon');
  await assert.rejects(()=>db.query('select public.laundry_airtable_pick_deliveries()'),/permission denied/);
  await db.exec('set role authenticated');
  const snapshot=(await db.query('select public.laundry_airtable_pick_deliveries() as data')).rows[0].data;
  assert.deepEqual(snapshot.items.map(row=>[row.number,row.due]),[
   ['P-05','2026-12-01'],['P-01','2026-12-17'],['P-03',null],['P-04',null]
  ]);

  const w=dom.window,$=selector=>w.document.querySelector(selector);
  Object.assign(w,{$,cloudUser:{email:'test@example.test'},
   esc:value=>String(value??'').replace(/[<>&]/g,char=>({'<':'&lt;','>':'&gt;','&':'&amp;'})[char]),
   appSupabase:{rpc:async name=>{assert.equal(name,'laundry_airtable_pick_deliveries');return {data:{...snapshot,today:'2026-12-14'}};}}
  });
  w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
  w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new w.Event('close'));};
  w.eval(fs.readFileSync('pick-deliveries.js','utf8'));
  const week={start:'2026-12-14',end:'2026-12-20',currentWeek:true};
  await w.PickDeliveries.loadCalendar($('main'),week);
  const calendar=$('main').textContent;
  assert.match(calendar,/P-01 · Consegna · 17\/12\/2026/);
  assert.match(calendar,/P-05 · Scaduta/);
  assert.match(calendar,/P-03 · Consegna da programmare/);
  assert(!calendar.includes('P-02'));
  assert.equal($('test'),null);
  w.PickDeliveries.renderCalendar($('main'),snapshot,{...week,query:'P-04'});
  assert.match($('main').textContent,/P-04/);
  assert(!$('main').textContent.includes('P-03'));
  await w.PickDeliveries.showPopup(()=>false);
  assert.equal($('#pickDeliveryNotice'),null);
  await w.PickDeliveries.showPopup(()=>true);
  assert($('#pickDeliveryNotice').open);
  assert.match($('#pickDeliveryNotice').textContent,/4 Pick aperti/);
  $('#pickDeliveryNotice button').click();
  assert.equal($('#pickDeliveryNotice'),null);
  console.log('PASS open Pick status, linked CEO dates only, overdue/undated rows, calendar search, private read and assistant popup');
 }finally{
  dom.window.close();
  await db.close();
 }
}

main().catch(error=>{console.error(error);process.exitCode=1;});
