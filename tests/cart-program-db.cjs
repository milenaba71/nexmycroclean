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

await pg.exec(fs.readFileSync('tests/fixtures/cart-program-skill.sql','utf8'));
await pg.exec(fs.readFileSync('supabase/migrations/20261201074857_cart_change_program.sql','utf8'));
await pg.exec(fs.readFileSync('supabase/migrations/20261209130819_cart_change_route_machine.sql','utf8'));
await pg.exec(`insert into laundry_wash_links values('w','P1') on conflict do nothing;
 insert into laundry_processing values('P2','{"name":"Nuovo lavaggio","wash":true,"active":true}');
 insert into laundry_wash_links values('w2','P2'),('wrong','P2'),('inactive','P2'),('nostation','P2');
 update laundry_production set data=jsonb_set(data,'{types}',data->'types'||'[
 {"id":"w2","name":"Delicati","mode":"machine","machineKind":"water","station":"entry","value":45},
 {"id":"wrong","name":"Secco","mode":"machine","machineKind":"dry","station":"entry","value":45},
 {"id":"inactive","mode":"machine","machineKind":"water","station":"entry","value":45,"active":false},
 {"id":"nostation","mode":"machine","machineKind":"water","station":"missing","value":45}]');`);
const call=async(a,p={})=>(await pg.query('select public.laundry_wash_batches($1,$2) x',[a,JSON.stringify(p)])).rows[0].x;
await call('acquire',{lotId:1,code:'A',programId:'w',machineId:'m1',revision:1});
await call('acquire',{lotId:1,code:'B',programId:'w',machineId:'m1',revision:1});
const get=async()=>(await pg.query('select * from laundry_wash_batches where lot_id=1')).rows[0];
let b=await get();const original=b;
const payload=()=>({batchId:b.id,programId:'w2',expectedProgramId:b.program_id,expectedMachineId:b.machine_id,expectedQuantity:2,expectedEvents:b.events.length});
const reject=async(p,error)=>{const before=await get();await assert.rejects(()=>call('change_program',p),error);assert.deepEqual(await get(),before,'rejection must not mutate');};
await reject({...payload(),expectedQuantity:1},/CARTS_CHANGED_REFRESH/);
await reject({...payload(),expectedProgramId:'stale'},/CARTS_CHANGED_REFRESH/);
await reject({...payload(),expectedMachineId:'m2'},/CARTS_CHANGED_REFRESH/);
await reject({...payload(),expectedEvents:99},/CARTS_CHANGED_REFRESH/);
for(const programId of ['wrong','inactive','missing'])await reject({...payload(),programId},/INVALID_PROGRAM_LINK/);
await reject({...payload(),programId:'nostation'},/STATION_INACTIVE/);
await pg.exec("select set_config('test.role','viewer',false)");await reject(payload(),/FORBIDDEN/);
await pg.exec("select set_config('test.role','operator',false)");await reject(payload(),/STATION_SKILL_REQUIRED/);
await pg.exec(`update laundry_production set data=jsonb_set(data,'{operators}','[{"email":"operator@example.invalid","active":true,"skills":["entry"]}]');`);
// Machine occupancy is irrelevant to editing a queued cart.
await pg.exec(`insert into laundry_wash_batches(lot_id,program_id,processing_id,machine_id,program_name,machine_name,machine_kind,capacity,state,created_by)
 values(2,'w','P1','m1','Acqua','Macchina 1','water',2,'running','test');`);
let result=await call('change_program',payload());b=await get();
assert.equal(result.programChanged,true);assert.equal(b.program_id,'w2');assert.equal(b.processing_id,'P2');assert.equal(b.program_name,'Delicati');
for(const key of ['id','cart_number','machine_id','started_at','expected_end','started_by','duration_minutes','capacity'])assert.deepEqual(b[key],original[key],key+' preserved');
assert.equal(b.state,'ready');assert.equal(b.events.length,original.events.length+1);
const rows=(await pg.query('select data from laundry_lots where id=1')).rows[0].data.rows;
assert.equal(rows.length,2);assert(rows.every(r=>r.processingId==='P2'&&r.processingName==='Nuovo lavaggio'&&r.washProgramId==='w2'&&r.state==='Entrato'));
assert.equal((await pg.query("select count(*)::int n from laundry_audit where action='wash_cart_change_program'")).rows[0].n,1);
await reject({...payload(),expectedProgramId:'w',expectedEvents:original.events.length},/CARTS_CHANGED_REFRESH/);
// Cross-kind routes preserve cart identity and item membership, and never start timers.
await pg.exec(`insert into laundry_wash_links values('decon','P2');
update laundry_production set data=jsonb_set(jsonb_set(data,'{types}',data->'types'||'[{"id":"decon","name":"DEC","mode":"machine","machineKind":"decon","station":"entry","value":50}]'),'{machines}',data->'machines'||'[{"id":"dry1","name":"Secco 1","kind":"dry","capacity":3},{"id":"dec1","name":"LS 1","kind":"decon","capacity":4},{"id":"tiny","name":"Piccola","kind":"dry","capacity":1},{"id":"off","name":"Spenta","kind":"dry","capacity":4,"active":false}]');`);
await reject({...payload(),programId:'wrong',machineId:'m2'},/INVALID_PROGRAM_LINK/);
await reject({...payload(),programId:'wrong',machineId:'off'},/INVALID_PROGRAM_LINK/);
await reject({...payload(),programId:'wrong',machineId:'tiny'},/MACHINE_CAPACITY_REQUIRED/);
for(const [programId,machineId,kind,capacity] of [['wrong','dry1','dry',3],['decon','dec1','decon',4]]){
 await call('change_program',{...payload(),programId,machineId});b=await get();
 assert.equal(b.id,original.id);assert.equal(b.cart_number,original.cart_number);assert.equal(b.machine_id,machineId);assert.equal(b.machine_kind,kind);assert.equal(b.capacity,capacity);assert.equal(b.state,'gathering');assert.equal(b.started_at,null);assert.equal(b.expected_end,null);
 assert.equal(b.events.at(-1).machineId,machineId);
 assert.equal((await pg.query('select count(*)::int n from laundry_wash_items where batch_id=$1',[b.id])).rows[0].n,2);
 const lot=(await pg.query('select data from laundry_lots where id=1')).rows[0].data;
 assert(lot.rows.every(r=>r.washProgramId===programId&&r.state==='Entrato'),JSON.stringify(lot.rows));
}
await pg.exec("update laundry_production set data=jsonb_set(data,'{operators}','[]')");
await reject({...payload(),programId:'w2',machineId:'m2'},/STATION_SKILL_REQUIRED/);
await pg.exec(`update laundry_production set data=jsonb_set(data,'{operators}','[{"email":"operator@example.invalid","active":true,"skills":["entry"]}]');`);
await call('change_program',{...payload(),programId:'w2',machineId:'m2'});b=await get();assert.equal(b.machine_id,'m2');assert.equal(b.machine_kind,'water');
// Same program, different machine is a valid edit.
await call('change_program',{...payload(),machineId:'m1'});b=await get();assert.equal(b.machine_id,'m1');
assert((await pg.query('select data from laundry_products')).rows.every(x=>Number(x.data.wash)===0));
for(const change of ["state='running'","state='estimated'","state='blocked'","started_at=now()","archived_at=now()","load_group_id=gen_random_uuid()"]){
 await pg.exec(`update laundry_wash_batches set ${change} where id='${b.id}'`);
 await reject({...payload(),programId:'w'},/CART_PROGRAM_ALREADY_STARTED/);await pg.exec(`update laundry_wash_batches set state='ready',started_at=null,archived_at=null,load_group_id=null where id='${b.id}'`);
}
await pg.exec(`update laundry_lots set data=jsonb_set(data,'{archived}','true') where id=1`);await reject({...payload(),programId:'w'},/CARTS_CHANGED_REFRESH/);
await pg.exec(`alter table laundry_lots disable trigger wash_batch_guard_lot; update laundry_lots set data=data-'archived' where id=1;
update laundry_lots set data=jsonb_set(data,'{rows,0,washed}','true') where id=1`);await reject({...payload(),programId:'w'},/BATCH_PRODUCTS_ALREADY_PROCESSED/);
await pg.exec(`update laundry_lots set data=jsonb_set(data,'{rows,0,washed}','false') where id=1;
update laundry_production set data=jsonb_set(data,'{machines,0,capacity}','1')`);await reject({...payload(),programId:'w'},/MACHINE_CAPACITY_REQUIRED/);
assert.equal((await pg.query("select has_function_privilege('anon','laundry_private.cart_change_program(jsonb)','EXECUTE') allowed")).rows[0].allowed,false);
assert.equal((await pg.query("select prosecdef from pg_proc where oid='public.laundry_wash_batches(text,jsonb)'::regprocedure")).rows[0].prosecdef,false);
console.log('PASS cart identity, all garments, queue editing, no timer start, permissions, compatibility, capacity, stale edits, lifecycle guards, audit');
await pg.close();})().catch(e=>{console.error(e);process.exit(1)});
