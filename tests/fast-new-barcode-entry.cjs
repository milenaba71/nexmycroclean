const fs=require('node:fs');
const assert=require('node:assert/strict');
const {PGlite}=require(process.env.PGLITE_PATH||'@electric-sql/pglite');

(async()=>{
 const pg=new PGlite();
 try{
  await pg.exec(`
   create role anon;
   create role authenticated;
   create schema laundry_private;
   create schema auth;
   create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
   create table laundry_members(email text primary key,name text,role text,active boolean,site_user_id text);
   insert into laundry_members values('test@example.invalid','Operator','operator',true,null);
   create table laundry_private.laundry_super_admin(email text);
   create table laundry_meta(id boolean primary key,revision bigint);
   insert into laundry_meta values(true,1);
   create table laundry_lots(id bigint primary key,data jsonb);
   insert into laundry_lots values(1,'{"id":1,"client":"Test","rows":[],"events":[]}'),
    (2,'{"id":2,"client":"Test","rows":[],"events":[],"archived":true}');
   create table laundry_products(id text primary key,data jsonb);
   insert into laundry_products values('EXISTING','{"id":"EXISTING","type":"Tuta","rental":false}');
   create table laundry_clients(id text primary key,data jsonb);
   create table laundry_processing(id text primary key,data jsonb);
   insert into laundry_processing values('P','{"id":"P","name":"Acqua","active":true,"wash":true}');
   create table laundry_types(id text,name text,active boolean);
   insert into laundry_types values('T','Pantalone',true);
   create table laundry_sizes(id text,name text);
   create table laundry_colors(id text,name text);
   create table laundry_departments(id text,name text,client_id text);
   create table laundry_repairs(lot_id bigint,product_code text,kind text,status text,created_at timestamptz default now(),completed_at timestamptz,
    primary key(lot_id,product_code,kind));
   create table laundry_wash_batches(id uuid primary key,state text);
   create table laundry_audit(actor_email text,actor_id text,action text,details jsonb);
   create table test_wash_items(code text primary key,program text,machine text);
   create sequence test_snapshots;
   create function laundry_private.tag_lookup(code text) returns jsonb language sql as
   $$select data from public.laundry_products where lower(id)=lower(code)$$;
   create function laundry_private.require_permission(cap text) returns void language plpgsql as
   $$begin if current_setting('test.denied',true)='yes' then raise exception 'PERMISSION_DENIED';end if;end$$;
   create function laundry_private.snapshot_products() returns jsonb language plpgsql as
   $$begin perform nextval('public.test_snapshots');return (select jsonb_agg(data) from public.laundry_products);end$$;
  `);
  const fixture=fs.readFileSync('tests/fixtures/pre-lifecycle-functions.sql','utf8');
  const start=fixture.indexOf('CREATE OR REPLACE FUNCTION laundry_private.laundry_core(');
  const end=fixture.indexOf('\nCREATE OR REPLACE FUNCTION laundry_private.product_save_core(',start);
  await pg.exec(fixture.slice(start,end).replace(
   "coalesce((select jsonb_agg(data order by id) from public.laundry_products),'[]'::jsonb)",
   'laundry_private.snapshot_products()'));
  const syncStart=fixture.indexOf('CREATE OR REPLACE FUNCTION laundry_private.sync_repairs()');
  const syncEnd=fixture.indexOf('CREATE OR REPLACE FUNCTION laundry_private.validate_lot_flow()',syncStart);
  await pg.exec(fixture.slice(syncStart,syncEnd));
  await pg.exec('create trigger sync_repairs after update on laundry_lots for each row execute function laundry_private.sync_repairs()');
  await pg.exec(fs.readFileSync('db/entry_product_ownership_choice.sql','utf8'));
  await pg.exec(`
   create function laundry_private.laundry_authenticated(a text,p jsonb) returns jsonb language sql as
   $$select laundry_private.laundry_core('{"id":"1","email":"test@example.invalid"}',a,p)$$;
   create function laundry_private.wash_sync_product_phases() returns void language plpgsql as
   $$declare l record; next_rows jsonb; changed boolean:=false;
   begin
    for l in select * from public.laundry_lots where id::text=current_setting('test.wash_sync_lot',true) loop
     select jsonb_agg(value||'{"mockPhase":true}'::jsonb) into next_rows from jsonb_array_elements(l.data->'rows');
     if next_rows is distinct from l.data->'rows' then update public.laundry_lots set data=jsonb_set(data,'{rows}',next_rows) where id=l.id;changed:=true;end if;
    end loop;
    if changed then update public.laundry_meta set revision=revision+1 where id;end if;
   end$$;
   create function laundry_private.wash_batch_control(a text,p jsonb) returns jsonb language plpgsql as
   $$begin
    perform laundry_private.laundry_authenticated('lot_acquire',jsonb_build_object(
     'lot_id',p->'lotId','code',p->'code','revision',p->'revision','processing_id','P'));
    insert into public.test_wash_items values(p->>'code',p->>'programId',p->>'machineId');
    perform laundry_private.wash_sync_product_phases();
    return laundry_private.laundry_authenticated('snapshot','{}');
   end$$;
  `);
  await pg.exec(fs.readFileSync('supabase/migrations/20261127104143_sewing_atomic_interventions.sql','utf8'));
  await pg.exec(fs.readFileSync('supabase/migrations/20261201103000_sewing_late_requests.sql','utf8'));
  const migration=fs.readdirSync('supabase/migrations').find(name=>name.endsWith('_fast_new_barcode_entry.sql'));
  const sql=fs.readFileSync('supabase/migrations/'+migration,'utf8');
  await pg.exec(sql);
  await pg.exec(sql);
  const scopedSql=fs.readFileSync('supabase/migrations/20261216110000_scan_new_entry_lot_response.sql','utf8');
  await pg.exec(scopedSql);
  await pg.exec(scopedSql);
  const revision=async()=> (await pg.query('select revision from laundry_meta')).rows[0].revision;
  const scan=async(code,params={})=>(await pg.query('select public.laundry_scan_new_entry($1) data',[{
   lot_id:1,code,type_id:'T',processing_id:'P',rental:false,revision:await revision(),...params
  }])).rows[0].data;

  const plain=await scan('PRINTED',{relabel:false});
  assert.equal(plain.db.lots[0].rows[0].code,'PRINTED');
  assert.equal(plain.db.lots[0].rows[0].relabel,false);
  assert.equal(plain.db.garments.find(g=>g.id==='PRINTED').rental,false);
  assert.equal(plain.db.garments.find(g=>g.id==='PRINTED').type,'Pantalone');
  assert.equal((await pg.query('select last_value as count from test_snapshots')).rows[0].count,1);

  const wash={program_id:'ACQUA',machine_id:'LAV1',rental:true};
  const machine=await scan('WASH',{...wash,relabel:true});
  assert.equal(machine.db.lots[0].rows.length,2);
  assert.equal(machine.db.garments.find(g=>g.id==='WASH').rental,true);
  const flagged=machine.db.lots[0].rows[1];
  assert.equal(flagged.relabel,true);
  assert.equal(flagged.relabelRequested,true);
  assert.equal(flagged.state,'Entrato');
  assert.deepEqual(flagged.repairWork,[]);
  assert.deepEqual((await pg.query("select product_code,kind,status from laundry_repairs order by product_code")).rows,
   [{product_code:'WASH',kind:'relabel',status:'open'}]);
  assert.equal(machine.db.lots[0].events.filter(e=>e.action==='Segnalato: Etichettatura'&&e.code==='WASH').length,1);
  assert.deepEqual((await pg.query("select * from test_wash_items where code='WASH'")).rows,[{code:'WASH',program:'ACQUA',machine:'LAV1'}]);
  assert.equal((await pg.query('select last_value as count from test_snapshots')).rows[0].count,2);

  const before=await revision();
  await assert.rejects(()=>scan('ROLLBACK',{...wash,type_id:'missing',relabel:true}),/INVALID_PRODUCT_TYPE/);
  assert.equal(await revision(),before);
  assert.equal((await pg.query("select count(*)::int as count from test_wash_items where code='ROLLBACK'")).rows[0].count,0);
  assert.equal((await pg.query("select count(*)::int as count from laundry_products where id='ROLLBACK'")).rows[0].count,0);
  await assert.rejects(()=>scan('WASH',wash),/DUPLICATE_SCAN/);
  await assert.rejects(()=>scan('EXISTING',{...wash,relabel:true}),/ENTRY_PRODUCT_EXISTS/);
  await assert.rejects(()=>scan('INVALID-FLAG',{relabel:'true'}),/INVALID_SEWING/);
  await assert.rejects(()=>scan('STALE',{revision:1}),/REVISION_CONFLICT/);
  await assert.rejects(()=>scan('ARCHIVED',{lot_id:2}),/LOT_NOT_WRITABLE/);
  await pg.exec("select set_config('test.denied','yes',false)");
  await assert.rejects(()=>scan('DENIED'),/PERMISSION_DENIED/);
  await pg.exec("select set_config('test.denied','no',false)");
  assert.equal((await pg.query("select has_function_privilege('anon','public.laundry_scan_new_entry(jsonb)','execute') as allowed")).rows[0].allowed,false);
  const ordinary=(await pg.query("select laundry_private.laundry_authenticated('snapshot','{}') data")).rows[0].data;
  assert.equal(ordinary.db.lots[0].rows.length,2);
  const snapshotCount=async()=> (await pg.query('select last_value as count from test_snapshots')).rows[0].count;
  const priorSnapshots=await snapshotCount(),startingRevision=await revision();
  const scoped=await scan('SMALL',{response_scope:'lot'});
  assert.equal(scoped.baseRevision,startingRevision);
  assert.equal(scoped.products[0].id,'SMALL');
  assert(scoped.lot.rows.some(r=>r.code==='SMALL'));
  assert.equal(scoped.db,undefined);
  assert.equal(await snapshotCount(),priorSnapshots,'a scoped response skips the shared snapshot');
  await pg.exec("select set_config('test.wash_sync_lot','1',false)");
  const scopedWash=await scan('SMALL-WASH',{...wash,relabel:true,response_scope:'lot'});
  assert(scopedWash.lot.rows.some(r=>r.code==='SMALL-WASH'&&r.relabel&&r.mockPhase));
  assert(scopedWash.repairs.some(r=>r.product_code==='SMALL-WASH'&&r.status==='open'));
  assert.equal(await snapshotCount(),priorSnapshots);
  await pg.exec(`insert into laundry_lots values(3,'{"id":3,"rows":[{"code":"OTHER","state":"In lavorazione"}]}');select set_config('test.wash_sync_lot','3',false);`);
  const shared=await scan('OTHER-LOT',{...wash,response_scope:'lot'});
  assert(shared.db.lots.find(l=>l.id===3).rows[0].mockPhase);
  assert.equal(await snapshotCount(),priorSnapshots+1,'an additional changed lot forces the full response');
  assert(Buffer.byteLength(JSON.stringify(scopedWash))<Buffer.byteLength(JSON.stringify(shared)));
  console.log('PASS new barcode entry, optional sewing request, one snapshot, wash routing, rollback, duplicate and permission checks');
 }finally{await pg.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
