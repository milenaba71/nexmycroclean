const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');
const { JSDOM } = require('jsdom');

async function main(){
 const db=new PGlite();
 const dom=new JSDOM('<dialog id="modal"></dialog>',{runScripts:'outside-only'});
 try{
  await db.exec(`
   create role anon;
   create role authenticated;
   create schema laundry_private;
   grant usage on schema laundry_private to authenticated;
   create table public.laundry_lots(id bigint primary key,data jsonb);
   create table public.laundry_products(id text primary key,data jsonb);
   create table public.laundry_types(id text,name text);
   create table public.laundry_wash_batches(id uuid primary key,lot_id bigint,cart_number bigint,
    program_name text,machine_name text,machine_kind text,duration_minutes numeric,
    started_at timestamptz,expected_end timestamptz,state text,events jsonb not null default '[]');
   create table public.laundry_wash_items(batch_id uuid,lot_id bigint,code text);
   create function laundry_private.laundry_authenticated(text,jsonb) returns jsonb language sql as
    $$select '{}'::jsonb$$;
   insert into public.laundry_lots values(12,'{"date":"2026-12-01","client":"Cliente prova","departmentName":"Reparto A"}');
   insert into public.laundry_products values('C1','{"type":"Tuta ignifuga"}'),('C2','{"type":"Camice"}');
   insert into public.laundry_wash_batches
   values ('00000000-0000-0000-0000-000000000001',12,42,'Acqua delicati','Lavatrice 1','water',45,
     '2026-12-01T22:59:00Z','2026-12-01T23:44:00Z','estimated','[]'),
    ('00000000-0000-0000-0000-000000000002',12,43,'Acqua 60','Lavatrice 2','water',null,null,null,'ready','[]');
   insert into public.laundry_wash_items values
    ('00000000-0000-0000-0000-000000000001',12,'C1'),
    ('00000000-0000-0000-0000-000000000002',12,'C1'),
    ('00000000-0000-0000-0000-000000000002',12,'C2');
  `);
  const capacity=fs.readFileSync('supabase/migrations/20261130103233_machine_capacity_by_product_type.sql','utf8');
  await db.exec(capacity.slice(capacity.indexOf('create function laundry_private.machine_product_types'),capacity.indexOf('create function laundry_private.machine_validate_capacities')));
  await db.exec(fs.readFileSync('sql/wash-traceability.sql','utf8'));
  const rpc=async (from,to,type='',offset=0)=>(await db.query('select public.laundry_wash_trace($1,$2,$3,$4) as history',[from,to,type,offset])).rows[0].history;
  await db.exec('set role anon');
  await assert.rejects(()=>rpc('2026-12-01','2026-12-07'),/permission denied/);
  await db.exec('set role authenticated');
  await assert.rejects(()=>db.query('select * from laundry_private.wash_trace_cycles'),/permission denied/);
  assert.equal((await rpc('2026-12-02','2026-12-02','tuta')).total,0,'local Italian date excludes this late UTC cycle');
  const old=await rpc('2026-12-01','2026-12-01','tuta');
  assert.equal(old.total,1);
  assert.equal(old.items[0].reconstructed,true);
  assert.equal(old.items[0].details.program,'Acqua delicati');

  await db.exec(`
   reset role;
   update public.laundry_wash_batches set started_at='2026-12-10T09:00:00Z',expected_end='2026-12-10T10:00:00Z',duration_minutes=60,state='running'
    where cart_number=43;
   update public.laundry_products set data='{"type":"Tuta nuova"}' where id='C1';
   update public.laundry_wash_batches set state='estimated',expected_end='2026-12-10T09:40:00Z',
    events='[{"action":"operator_cycle_end","at":"2026-12-10T09:40:00Z"}]' where cart_number=43;
   delete from public.laundry_wash_items where batch_id='00000000-0000-0000-0000-000000000002';
   set role authenticated;
  `);
  const trace=await rpc('2026-12-10','2026-12-10','IGNIFUGA');
  assert.equal(trace.total,1);
  assert.equal(trace.items[0].product_type,'Tuta ignifuga');
  assert.equal(trace.items[0].quantity,1);
  assert.equal(trace.items[0].reconstructed,false);
  assert.equal(trace.items[0].details.expectedEnd,'2026-12-10T10:00:00+00:00');
  assert.equal(trace.items[0].completed_at,'2026-12-10T09:40:00+00:00');
  assert.equal((await rpc('2026-12-10','2026-12-10')).total,2);
  assert.equal((await rpc('2026-12-10','2026-12-10','Tuta nuova')).total,0);
  assert.equal((await rpc('2026-12-10','2026-12-10','',1)).items.length,1);
  await assert.rejects(()=>rpc('2026-12-11','2026-12-10'),/INVALID_WASH_TRACE_FILTER/);

  await db.exec(`
   reset role;
   insert into public.laundry_wash_items values('00000000-0000-0000-0000-000000000002',12,'C1');
   update public.laundry_wash_batches set state='running',started_at='2026-12-11T09:00:00Z',expected_end='2026-12-11T10:00:00Z'
    where cart_number=43;
   update public.laundry_wash_batches set state='ready',started_at=null,expected_end=null where cart_number=43;
   delete from public.laundry_wash_batches where cart_number=43;
   set role authenticated;
  `);
  assert.equal((await rpc('2026-12-10','2026-12-11','ignifuga')).total,1,'history survives the original batch record');
  assert.equal((await rpc('2026-12-11','2026-12-11','nuova')).items[0].state,'cancelled');

  const w=dom.window,$=selector=>w.document.querySelector(selector);
  let request=Promise.resolve();
  Object.assign(w,{
   $,cloudUser:{email:'test@example.test'},lotBusy:()=>false,washBusy:false,dryBusy:false,
   PC:{dateAdd:(day,offset)=>new Date(Date.parse(day)+offset*86400000).toISOString().slice(0,10)},
   lotno:lot=>'L.'+String(lot.id).padStart(6,'0')+'-'+lot.date.slice(0,4),
   esc:value=>String(value??'').replace(/[<>&]/g,char=>({'<':'&lt;','>':'&gt;','&':'&amp;'})[char]),
   show(html){$('#modal').innerHTML=html;$('#modal').setAttribute('open','');},
   appSupabase:{rpc(name,args){assert.equal(name,'laundry_wash_trace');request=rpc(args.p_from,args.p_to,args.p_type,args.p_offset);return request.then(data=>({data}));}}
  });
  w.eval(fs.readFileSync('wash-trace.js','utf8'));
  w.WashTrace.open();
  const form=$('#washTrace form');
  form.elements.from.value='2026-12-10';
  form.elements.to.value='2026-12-10';
  form.elements.type.value='ignifuga';
  form.onsubmit({preventDefault(){}});
  await request;
  await new Promise(resolve=>setImmediate(resolve));
  assert.match($('[data-trace-results]').textContent,/Tuta ignifuga · 1 capo/);
  assert.match($('[data-trace-results]').textContent,/Carrello N° 43/);
  assert.match($('[data-trace-results]').textContent,/Acqua 60 · Lavatrice 2/);
  assert.match($('[data-trace-results]').textContent,/Fine registrata/);
  console.log('PASS wash traceability: historical provenance, Italy dates, immutable type/quantity, actual vs expected end, restart and cancellation, role access and filters');
 }finally{
  dom.window.close();
  await db.close();
 }
}

main().catch(error=>{console.error(error);process.exitCode=1;});
