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
await pg.exec(fs.readFileSync('tests/fixtures/capacity-exception-baseline.sql','utf8'));
await pg.exec(fs.readFileSync('supabase/migrations/20261211105335_machine_capacity_exception.sql','utf8'));
await pg.exec(`update laundry_production set data=jsonb_set(data,'{operators}','[{"email":"operator@example.invalid","active":true,"skills":["entry"]}]');select set_config('test.role','operator',false);`);
const call=async(a,p={})=>(await pg.query('select laundry_private.wash_batch_control($1,$2) x',[a,JSON.stringify(p)])).rows[0].x;
let serial=0;
async function cart(qty,machine='m1'){
 const codes=Array.from({length:qty},()=>`P${++serial}`);
 const id=(await pg.query(`insert into laundry_wash_batches(lot_id,program_id,processing_id,machine_id,program_name,machine_name,machine_kind,capacity,created_by) values(1,'w','P1',$1,'Acqua','Macchina','water',2,'operator@example.invalid') returning id`,[machine])).rows[0].id;
 for(const code of codes){await pg.query('insert into laundry_products values($1,$2)',[code,JSON.stringify({type:'TUTA'})]);await pg.query('insert into laundry_wash_items values(1,$1,$2)',[code,id]);await pg.query(`update laundry_lots set data=jsonb_set(data,'{rows}',data->'rows'||jsonb_build_array(jsonb_build_object('code',$1::text,'state','Entrato'))) where id=1`,[code])}
 return id;
}
const opts=(qty,cap=2)=>({capacityOverride:true,capacityReason:'Capi leggeri, carico verificato',expectedQuantity:qty,expectedCapacity:cap});
const batch=async id=>(await pg.query('select * from laundry_wash_batches where id=$1',[id])).rows[0];
const first=await cart(3),start={batchId:first,machineId:'m1',programId:'w'};
await assert.rejects(()=>call('start',start),/CAPACITY_EXCEPTION_REQUIRED/);
await assert.rejects(()=>call('start',{...start,...opts(3),capacityReason:'  \n '}),/CAPACITY_REASON_REQUIRED/);
await assert.rejects(()=>call('start',{...start,...opts(3),capacityReason:'x'.repeat(1001)}),/CAPACITY_REASON_REQUIRED/);
await assert.rejects(()=>call('start',{...start,...opts(2)}),/CAPACITY_CHANGED_REFRESH/);
await assert.rejects(()=>call('start',{...start,...opts(3,50)}),/CAPACITY_CHANGED_REFRESH/);
await pg.exec(`select set_config('test.role','viewer',false)`);await assert.rejects(()=>call('start',{...start,...opts(3)}),/FORBIDDEN/);
await pg.exec(`select set_config('test.role','operator',false);update laundry_production set data=jsonb_set(data,'{operators,0,skills}','[]')`);await assert.rejects(()=>call('start',{...start,...opts(3)}),/STATION_SKILL_REQUIRED/);
await pg.exec(`update laundry_production set data=jsonb_set(data,'{operators,0,skills}','["entry"]');update laundry_production set data=jsonb_set(data,'{tickets}','[{"machineId":"m1","blocking":true,"status":"open"}]')`);await assert.rejects(()=>call('start',{...start,...opts(3)}),/MACHINE_UNAVAILABLE/);
await pg.exec(`update laundry_production set data=jsonb_set(data,'{tickets}','[]')`);
await call('start',{...start,...opts(3)});let b=await batch(first);assert.equal(b.state,'running');assert.equal(b.capacity,2);assert.equal(b.events.at(-1).capacityOverride.quantity,3);assert.equal(b.events.at(-1).capacityOverride.reason,opts(3).capacityReason);assert.equal(b.events.at(-1).actor,'operator@example.invalid');const count=b.events.length;
await call('start',{...start,...opts(3)});assert.equal((await batch(first)).events.length,count,'duplicate start is idempotent');
const next=await cart(3);await assert.rejects(()=>call('start',{batchId:next,machineId:'m1',programId:'w',...opts(3)}),/MACHINE_BUSY/);
await pg.query("update laundry_wash_batches set state='estimated' where id=$1",[first]);
// Aggregate load exceeds capacity although each individual source cart fits.
const g1=await cart(2),g2=await cart(2),group={batchIds:[g1,g2],machineId:'m1',programId:'w',expectedQuantities:{[g1]:2,[g2]:2}};
await assert.rejects(()=>call('merge_start',group),/CAPACITY_EXCEPTION_REQUIRED/);await assert.rejects(()=>call('merge_start',{...group,...opts(3)}),/CAPACITY_CHANGED_REFRESH/);
await call('merge_start',{...group,...opts(4)});b=await batch(g1);const b2=await batch(g2);assert.equal(b.load_group_id,b2.load_group_id);assert.equal(b.events.at(-1).capacityOverride.quantity,4);assert.equal(b2.events.at(-1).capacityOverride.standardCapacity,2);assert.equal(b.capacity,2);
await call('interrupt',{batchId:g1});await assert.rejects(()=>call('start',{batchId:g1,machineId:'m1',programId:'w'}),/CAPACITY_EXCEPTION_REQUIRED/);await call('start',{batchId:g1,machineId:'m1',programId:'w',...opts(4)});
await pg.exec(`update laundry_wash_batches set state='estimated';update laundry_wash_batches set requires_drying=true where id='${first}';
update laundry_production set data=jsonb_set(jsonb_set(data,'{types}',data->'types'||'[{"id":"dry","name":"Asciuga","mode":"machine","machineKind":"dryer","station":"entry","value":30,"active":true}]'),'{machines}',data->'machines'||'[{"id":"dryer","name":"Dryer","kind":"dryer","capacity":50,"productCapacities":[{"typeId":"tuta","capacity":1}]}]');`);
const dry=p=>pg.query('select laundry_private.dry_cycle_control($1,$2)',['start',JSON.stringify(p)]),d={batchId:first,programId:'dry',machineId:'dryer'};
await assert.rejects(()=>dry(d),/CAPACITY_EXCEPTION_REQUIRED/);await assert.rejects(()=>dry({...d,...opts(3,1),capacityReason:''}),/CAPACITY_REASON_REQUIRED/);await dry({...d,...opts(3,1)});
const cycle=(await pg.query('select * from laundry_dry_cycles where wash_batch_id=$1',[first])).rows[0];assert.equal(cycle.events[0].capacityOverride.extraQuantity,2);assert.equal(cycle.state,'running');
// Normal starts need no exception; configured capacity and product counters are untouched.
const normal=await cart(1);await call('start',{batchId:normal,machineId:'m1',programId:'w'});assert.equal((await batch(normal)).events.at(-1).capacityOverride,null);
assert.equal((await pg.query("select (data#>>'{machines,0,productCapacities,0,capacity}')::int cap from laundry_production")).rows[0].cap,2);
const audits=(await pg.query("select * from laundry_audit where details->'capacityOverride'->>'reason' is not null")).rows;assert(audits.some(a=>a.action==='wash_batch_start'));assert(audits.some(a=>a.action==='wash_load_merge_start'));assert(audits.some(a=>a.action==='dry_cycle_start'));
const acl=(await pg.query("select has_function_privilege('authenticated','laundry_private.machine_capacity_exception(integer,integer,jsonb)','execute') allowed")).rows[0];assert.equal(acl.allowed,false);
console.log('PASS reason and quantity validation, operator permission/skills, busy/fault guards, per-type limits, single/combined/restarted wash, drying, audit history, standard starts and private helper ACL');await pg.close();})().catch(e=>{console.error(e);process.exit(1)});
