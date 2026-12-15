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
   create table laundry_repairs(id bigint,created_at timestamptz);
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
  await pg.exec(fs.readFileSync('db/entry_product_ownership_choice.sql','utf8'));
  await pg.exec(`
   create function laundry_private.laundry_authenticated(a text,p jsonb) returns jsonb language sql as
   $$select laundry_private.laundry_core('{"id":"1","email":"test@example.invalid"}',a,p)$$;
   create function laundry_private.wash_batch_control(a text,p jsonb) returns jsonb language plpgsql as
   $$begin
    perform laundry_private.laundry_authenticated('lot_acquire',jsonb_build_object(
     'lot_id',p->'lotId','code',p->'code','revision',p->'revision','processing_id','P'));
    insert into public.test_wash_items values(p->>'code',p->>'programId',p->>'machineId');
    return laundry_private.laundry_authenticated('snapshot','{}');
   end$$;
  `);
  const migration=fs.readdirSync('supabase/migrations').find(name=>name.endsWith('_fast_new_barcode_entry.sql'));
  const sql=fs.readFileSync('supabase/migrations/'+migration,'utf8');
  await pg.exec(sql);
  await pg.exec(sql);
  const revision=async()=> (await pg.query('select revision from laundry_meta')).rows[0].revision;
  const scan=async(code,params={})=>(await pg.query('select public.laundry_scan_new_entry($1) data',[{
   lot_id:1,code,type_id:'T',processing_id:'P',rental:false,revision:await revision(),...params
  }])).rows[0].data;

  const plain=await scan('PRINTED');
  assert.equal(plain.db.lots[0].rows[0].code,'PRINTED');
  assert.equal(plain.db.garments.find(g=>g.id==='PRINTED').rental,false);
  assert.equal(plain.db.garments.find(g=>g.id==='PRINTED').type,'Pantalone');
  assert.equal((await pg.query('select last_value as count from test_snapshots')).rows[0].count,1);

  const wash={program_id:'ACQUA',machine_id:'LAV1',rental:true};
  const machine=await scan('WASH',wash);
  assert.equal(machine.db.lots[0].rows.length,2);
  assert.equal(machine.db.garments.find(g=>g.id==='WASH').rental,true);
  assert.deepEqual((await pg.query("select * from test_wash_items where code='WASH'")).rows,[{code:'WASH',program:'ACQUA',machine:'LAV1'}]);
  assert.equal((await pg.query('select last_value as count from test_snapshots')).rows[0].count,2);

  const before=await revision();
  await assert.rejects(()=>scan('ROLLBACK',{...wash,type_id:'missing'}),/INVALID_PRODUCT_TYPE/);
  assert.equal(await revision(),before);
  assert.equal((await pg.query("select count(*)::int as count from test_wash_items where code='ROLLBACK'")).rows[0].count,0);
  assert.equal((await pg.query("select count(*)::int as count from laundry_products where id='ROLLBACK'")).rows[0].count,0);
  await assert.rejects(()=>scan('WASH',wash),/DUPLICATE_SCAN/);
  await assert.rejects(()=>scan('EXISTING',wash),/ENTRY_PRODUCT_EXISTS/);
  await assert.rejects(()=>scan('STALE',{revision:1}),/REVISION_CONFLICT/);
  await assert.rejects(()=>scan('ARCHIVED',{lot_id:2}),/LOT_NOT_WRITABLE/);
  await pg.exec("select set_config('test.denied','yes',false)");
  await assert.rejects(()=>scan('DENIED'),/PERMISSION_DENIED/);
  assert.equal((await pg.query("select has_function_privilege('anon','public.laundry_scan_new_entry(jsonb)','execute') as allowed")).rows[0].allowed,false);
  const ordinary=(await pg.query("select laundry_private.laundry_authenticated('snapshot','{}') data")).rows[0].data;
  assert.equal(ordinary.db.lots[0].rows.length,2);
  console.log('PASS new barcode entry, one snapshot, wash routing, rollback, duplicate and permission checks');
 }finally{await pg.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
