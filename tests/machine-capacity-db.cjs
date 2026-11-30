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
await pg.exec(`create table laundry_types(id text primary key,name text);insert into laundry_types values('tuta','TUTA'),('camice','CAMICE');
alter table laundry_wash_batches add column requires_drying boolean default false,add column cart_number bigint generated always as identity;
create table laundry_dry_cycles(id uuid primary key default gen_random_uuid(),wash_batch_id uuid unique,program_id text,program_name text,machine_id text,machine_name text,duration_minutes numeric,state text default 'running',started_at timestamptz default now(),expected_end timestamptz,started_by text,events jsonb default '[]');
create function laundry_private.dry_cycle_tick() returns void language sql as $$select$$;
create function laundry_private.dry_sync_product_phases() returns void language sql as $$select$$;`);
await pg.exec(fs.readFileSync('tests/fixtures/machine-capacity-baseline.sql','utf8'));
await pg.exec(fs.readFileSync('supabase/migrations/20261130103233_machine_capacity_by_product_type.sql','utf8'));
await pg.exec(`update laundry_production set data=jsonb_set(data,'{machines,0}',data#>'{machines,0}'||'{"capacity":50,"productCapacities":[{"typeId":"tuta","capacity":2},{"typeId":"camice","capacity":4}]}');
update laundry_production set data=jsonb_set(data,'{machines,1}',data#>'{machines,1}'||'{"capacity":50,"productCapacities":[{"typeId":"tuta","capacity":1}]}');`);
const call=async(a,p={})=>(await pg.query('select laundry_private.wash_batch_control($1,$2) x',[a,JSON.stringify(p)])).rows[0].x;
const acquire=async(code,type='TUTA',lotId=1)=>{await pg.query('insert into laundry_products values($1,$2) on conflict do nothing',[code,JSON.stringify({type})]);return call('acquire',{lotId,code,programId:'w',machineId:'m1',revision:1})};
const batches=async()=> (await pg.query(`select b.*,(select count(*)::int from laundry_wash_items i where i.batch_id=b.id) quantity from laundry_wash_batches b order by created_at,id`)).rows;
await acquire('T1');await call('switch',{lotId:2});await acquire('T2');let bs=await batches();assert.equal(bs.length,1);assert.equal(bs[0].capacity,2);assert.equal(bs[0].state,'ready');const full=bs[0].id;
await acquire('T3');bs=await batches();assert.equal(bs.length,2);const partial=bs.find(b=>b.id!==full).id;
await acquire('C1','CAMICE');bs=await batches();assert.equal(bs.length,2);assert.equal(bs.find(b=>b.id===partial).capacity,2,'mixed limit min');
await acquire('C2','CAMICE');await acquire('C3','CAMICE');await acquire('C4','CAMICE');await acquire('C5','CAMICE');bs=await batches();assert.equal(bs.length,3);const camice=bs.find(b=>b.capacity===4);assert.equal(camice.quantity,4);
await assert.rejects(()=>call('start',{batchId:full,machineId:'m2',programId:'w'}),/MACHINE_CAPACITY_REQUIRED/);
await assert.rejects(()=>call('merge_start',{batchIds:[full,partial],machineId:'m1',programId:'w',expectedQuantities:{[full]:2,[partial]:2}}),/COMBINED_CAPACITY_EXCEEDED/);
let read=await call('read');assert(read.batches.find(b=>b.id===full).productTypes.some(t=>t.id==='tuta'&&t.quantity===2));
// Server updates only pending capacities after configuration changes.
await pg.exec(`update laundry_production set data=jsonb_set(data,'{machines,0,productCapacities,0,capacity}','3')`);await call('read');assert.equal((await batches()).find(b=>b.id===full).capacity,3);
await call('start',{batchId:full,machineId:'m1',programId:'w'});assert.equal((await batches()).find(b=>b.id===full).state,'running');
await pg.exec(`update laundry_production set data=jsonb_set(data,'{machines,0,productCapacities,0,capacity}','1')`);await call('read');assert.equal((await batches()).find(b=>b.id===full).capacity,3,'running historical limit unchanged');
// A dryer independently checks the product type profile.
await pg.exec(`update laundry_wash_batches set state='estimated',requires_drying=true where id='${full}';
update laundry_production set data=jsonb_set(jsonb_set(data,'{types}',data->'types'||'[{"id":"dry","name":"Asciuga","mode":"machine","machineKind":"dryer","station":"entry","value":30,"active":true}]'),'{machines}',data->'machines'||'[{"id":"dryer","name":"Dryer","kind":"dryer","capacity":50,"productCapacities":[{"typeId":"tuta","capacity":1}]}]');`);
await assert.rejects(()=>pg.query('select laundry_private.dry_cycle_control($1,$2)',['start',JSON.stringify({batchId:full,programId:'dry',machineId:'dryer'})]),/MACHINE_CAPACITY_REQUIRED/);
// Route changes apply the same per-type cap and allocate another cart when full.
await pg.exec(`update laundry_processing set data=data||'{"id":"P1"}';
update laundry_lots set data=jsonb_set(data,'{rows}',data->'rows'||'[{"code":"R1","state":"Entrato"},{"code":"R2","state":"Entrato"}]') where id=2;
insert into laundry_products values('R1','{"type":"TUTA"}'),('R2','{"type":"TUTA"}');`);
let revision=(await pg.query('select revision from laundry_meta')).rows[0].revision;
await pg.query('select laundry_private.lot_update_route($1)',[JSON.stringify({lotId:2,codes:['R1','R2'],programId:'w',machineId:'m1',revision})]);
const routed=(await batches()).filter(b=>b.lot_id===2);assert.equal(routed.length,2);assert(routed.every(b=>b.capacity===1&&b.quantity===1));
const validate=p=>pg.query('select laundry_private.machine_validate_capacities($1)',[JSON.stringify({productCapacities:p})]);
await validate([{typeId:'tuta',capacity:30}]);for(const p of [[{typeId:'tuta',capacity:0}],[{typeId:'missing',capacity:2}],[{typeId:'tuta',capacity:2},{typeId:'tuta',capacity:3}]])await assert.rejects(()=>validate(p),/INVALID_PRODUCT_CAPACITY/);
console.log('PASS product limits, mixed loads, resume, rollover, machine start, merge, pending recalculation, running preservation, dryer guard, validation');await pg.close();})().catch(e=>{console.error(e);process.exit(1)});
