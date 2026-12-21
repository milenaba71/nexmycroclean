const assert=require('node:assert/strict');
const fs=require('node:fs');
const { PGlite }=require('@electric-sql/pglite');
const { JSDOM }=require('jsdom');

async function main(){
 const db=new PGlite(),dom=new JSDOM('<main></main>',{runScripts:'outside-only',pretendToBeVisual:true});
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
   ['rec20000000000001','P-01','🔴 Da evadere',['rec10000000000001'],10,null],
   ['rec20000000000002','P-02','🟢 Evaso',['rec10000000000001'],10,0],
   ['rec20000000000003','P-03','🟡 Parzialmente evaso',['rec10000000000001','rec10000000000002'],10,8],
   ['rec20000000000004','P-04','🔴 Da evadere',[],2,0],
   ['rec20000000000005','P-05','🔴 Da evadere',['rec10000000000003'],1,0],
   ['rec20000000000006','66','🔴 Da evadere',[],null,null],
   ['rec20000000000007','P-07','🔴 Da evadere',[],0,null],
   ['rec20000000000008','P-08','🟡 Parzialmente evaso',[],10,10]
  ];
  for(const [id,number,status,orderIds,requested,departing] of sample){
   const data={number,status,orderIds,requested,departing,clients:['Alfa <test>'],orders:['123'],articles:['AB-1'],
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
  let current={...snapshot,today:'2026-12-14'},offline=false,repeat,reads=0;
  w.setInterval=(callback,interval)=>{assert.equal(interval,30000);repeat=callback;return 1;};
  w.clearInterval=()=>{repeat=null;};
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  Object.assign(w,{$,cloudUser:{email:'test@example.test'},
   esc:value=>String(value??'').replace(/[<>&]/g,char=>({'<':'&lt;','>':'&gt;','&':'&amp;'})[char]),
   appSupabase:{rpc:async name=>{assert.equal(name,'laundry_airtable_pick_deliveries');reads++;return offline?{error:{message:'Offline'}}:{data:current};}}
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
  const dialog=$('#pickDeliveryNotice'), refresh=$('[data-pick-popup-refresh]');
  offline=true;refresh.click();await flush();
  assert.match($('[data-pick-popup-status]').textContent,/Aggiornamento non riuscito/);
  assert.match(dialog.textContent,/4 Pick aperti/);
  offline=false;
  current={...current,items:current.items.slice(1),sourceReadAt:'2026-12-21T14:40:00Z'};
  refresh.click();await flush();
  assert.equal($('#pickDeliveryNotice'),dialog);
  assert.match(dialog.textContent,/3 Pick aperti/);
  assert(!dialog.textContent.includes('P-05'));
  assert.match($('[data-pick-popup-source]').textContent,/21\/12\/2026/);
  current={...current,items:[]};
  repeat();await flush();
  assert.match(dialog.textContent,/Nessun Pick da consegnare/);
  assert.equal($('[data-pick-popup-rows]').querySelectorAll('li').length,0);
  const completedReads=reads;
  $('[data-pick-popup-close]').click();
  assert.equal($('#pickDeliveryNotice'),null);
  assert.equal(repeat,null);
  w.document.dispatchEvent(new w.Event('visibilitychange'));await flush();
  assert.equal(reads,completedReads);
  console.log('PASS open Pick statuses, CEO dates, calendar and popup refresh, stale data on error, cleanup on close');
 }finally{
  dom.window.close();
  await db.close();
 }
}

main().catch(error=>{console.error(error);process.exitCode=1;});
