const fs=require('fs'),assert=require('assert'),{PGlite}=require(process.env.PGLITE_PATH||'@electric-sql/pglite');
(async()=>{const pg=new PGlite();await pg.exec(`create role anon;create role authenticated;create schema laundry_private;create schema auth;
create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
create table laundry_meta(id boolean primary key,revision bigint);insert into laundry_meta values(true,1);
create table laundry_production(id boolean primary key,data jsonb,revision bigint);
create table laundry_lots(id bigint primary key,data jsonb);
create table laundry_products(id text primary key,data jsonb);
create table laundry_processing(id text primary key,data jsonb);
create table laundry_audit(actor_email text,actor_id text,action text,details jsonb);
create function laundry_private.laundry_authenticated(a text,p jsonb) returns jsonb language plpgsql set search_path=public as $$begin
if a='version' then return jsonb_build_object('user',jsonb_build_object('role',current_setting('test.role',true),'email','operator@example.invalid'));end if;
if a='lot_acquire' then
if exists(select 1 from laundry_lots l cross join lateral jsonb_array_elements(l.data->'rows') r where l.id=(p->>'lot_id')::bigint and r->>'code'=p->>'code') then raise exception 'DUPLICATE_SCAN';end if;
update laundry_lots set data=jsonb_set(data,'{rows}',data->'rows'||jsonb_build_array(jsonb_build_object('code',p->>'code','state','Entrato','processingId',p->>'processing_id'))) where id=(p->>'lot_id')::bigint;
insert into laundry_products values(p->>'code','{"wash":0}') on conflict do nothing;
return '{}';end if;if a='snapshot' then return '{}';end if;raise exception 'INVALID_ACTION';end $$;
select set_config('test.role','admin',false);
insert into laundry_processing values('P1','{"name":"Acqua","wash":true,"active":true}');
insert into laundry_lots values(1,'{"rows":[],"events":[]}'),(2,'{"rows":[],"events":[]}');
insert into laundry_production values(true,'{"types":[{"id":"w","name":"Acqua","mode":"machine","machineKind":"water","station":"entry","value":30,"active":true}],"stations":[{"id":"entry","active":true}],"machines":[{"id":"m1","name":"Macchina 1","kind":"water","capacity":2},{"id":"m2","name":"Macchina 2","kind":"water","capacity":2}],"tickets":[],"tasks":[],"plan":null}',1);`);
await pg.exec(fs.readFileSync(require('path').join(__dirname,'../sql/wash_batches.sql'),'utf8'));

await pg.exec(`alter table laundry_wash_batches add column archived_at timestamptz,add column load_group_id uuid;
create function laundry_private.require_permission(text) returns void language plpgsql as $$begin if current_setting('test.role')='viewer' then raise exception 'FORBIDDEN';end if;end$$;
create function laundry_private.require_water_batch_skill(uuid) returns void language sql as $$select$$;
create function laundry_private.wash_sync_product_phases() returns void language sql as $$select$$;`);
await pg.exec(fs.readFileSync('tests/fixtures/cart-fill-baseline.sql','utf8'));
await pg.exec(fs.readFileSync('supabase/migrations/20261130095138_reuse_unstarted_partial_carts.sql','utf8'));
await pg.exec(`update laundry_production set data=jsonb_set(data,'{machines,0,capacity}','50');`);
const call=async(a,p={})=>(await pg.query('select laundry_private.wash_batch_control_single($1,$2) x',[a,JSON.stringify(p)])).rows[0].x;
const acquire=(code,lotId=1,machineId='m1',programId='w')=>call('acquire',{lotId,code,programId,machineId,revision:1});
const batches=async()=> (await pg.query(`select b.*,(select count(*)::int from laundry_wash_items i where i.batch_id=b.id) as quantity from laundry_wash_batches b order by created_at,id`)).rows;
for(let i=0;i<39;i++)await acquire('A'+i);
const first=(await batches())[0].id;
await call('switch',{lotId:2});assert.equal((await batches())[0].state,'ready');
for(let i=39;i<45;i++)await acquire('A'+i);
let bs=await batches();assert.equal(bs.length,1);assert.equal(bs[0].quantity,45);assert.equal(bs[0].id,first);assert.equal(bs[0].state,'gathering');
await call('finish',{lotId:1});for(let i=45;i<50;i++)await acquire('A'+i);
bs=await batches();assert.equal(bs.length,1);assert.equal(bs[0].quantity,50);assert.equal(bs[0].state,'ready');
await assert.rejects(()=>acquire('A0'),/DUPLICATE_SCAN/);assert.equal((await batches())[0].quantity,50);
await acquire('A50');bs=await batches();assert.equal(bs.length,2);const second=bs.find(b=>b.id!==first);assert.equal(second.quantity,1);
// A manually grouped or started cart must not absorb further scans.
await pg.query("update laundry_wash_batches set state='ready',load_group_id=gen_random_uuid() where id=$1",[second.id]);await acquire('A51');let third=(await batches()).find(b=>b.id!==first&&b.id!==second.id);assert(third);
await pg.query("update laundry_wash_batches set state='ready',started_at=now() where id=$1",[third.id]);await acquire('A52');let fourth=(await batches()).find(b=>![first,second.id,third.id].includes(b.id));assert(fourth);
await pg.query("update laundry_wash_batches set archived_at=now() where id=$1",[fourth.id]);await acquire('A53');let fifth=(await batches()).find(b=>![first,second.id,third.id,fourth.id].includes(b.id));assert(fifth);
await acquire('OTHERLOT',2);await acquire('OTHERMACHINE',1,'m2');assert.equal((await batches()).find(b=>b.id===fifth.id).quantity,1);

// Route edits use the same rule and avoid grouped, archived and started carts.
await pg.exec(`update laundry_wash_batches set state='ready' where id='${fifth.id}';
update laundry_lots set data=jsonb_set(data,'{rows}',data->'rows'||'[{"code":"ROUTE","state":"Entrato"}]') where id=1;
insert into laundry_products values('ROUTE','{}');`);
let revision=(await pg.query('select revision from laundry_meta')).rows[0].revision;
await pg.query('select laundry_private.lot_update_route($1)',[JSON.stringify({lotId:1,codes:['ROUTE'],programId:'w',machineId:'m1',revision})]);
assert.equal((await pg.query("select batch_id from laundry_wash_items where code='ROUTE'")).rows[0].batch_id,fifth.id);
assert.equal((await batches()).find(b=>b.id===fifth.id).quantity,2);
await pg.exec("select set_config('test.role','viewer',false)");await assert.rejects(()=>acquire('DENIED'),/FORBIDDEN/);
assert.equal((await pg.query("select count(*)::int n from laundry_wash_items where code='DENIED'")).rows[0].n,0);
console.log('PASS 39+6 stays in one cart, finish/switch resume, 50 limit and rollover, duplicates, started/grouped/archived/lot/machine isolation, route editing, permission guard');await pg.close();})().catch(e=>{console.error(e);process.exit(1)});
