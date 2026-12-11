const fs=require('fs'),assert=require('node:assert/strict'),{PGlite}=require(process.env.PGLITE_PATH);
(async()=>{
const pg=new PGlite();await pg.exec(`create role anon;create role authenticated;create schema laundry_private;create schema auth;
create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
create table laundry_lots(id bigint primary key,data jsonb);create table laundry_products(id text primary key,data jsonb);create table laundry_meta(id boolean primary key,revision bigint);insert into laundry_meta values(true,1);
create table laundry_wash_batches(id uuid primary key,state text,requires_drying boolean);
create table laundry_wash_items(lot_id bigint,code text,batch_id uuid);
create function laundry_private.dry_done(bid uuid) returns boolean language sql as $$select current_setting('test.dry_done',true)='yes'$$;
create function laundry_private.laundry_authenticated(a text,p jsonb) returns jsonb language sql as $$select '{"user":{"name":"Test","email":"test@example.invalid"}}'::jsonb$$;
create function laundry_private.require_permission(cap text) returns void language plpgsql as $$begin if current_setting('test.denied',true)='yes' then raise exception 'PERMISSION_DENIED';end if;end $$;
create function laundry_private.laundry_core(p_actor jsonb,p_action text,p_payload jsonb) returns jsonb language plpgsql as $$declare rev bigint=1;changes jsonb=p_payload->'changes';begin
return jsonb_build_object('revision',rev+1);
end;$$;`);
for(const f of ['sql/lot_quality.sql','sql/quality_product_identity.sql','sql/quality_sampling_three.sql','sql/quality_lot45_customer_return.sql','sql/quality-scan-read.sql','supabase/migrations/20261127111631_wash_limit_return_flow.sql','supabase/migrations/20261130084706_quality_sample_after_exit.sql','tests/fixtures/folding-exit-existing-guards.sql'])await pg.exec(fs.readFileSync(f,'utf8'));
await pg.exec(`create trigger dry_guard_lot before update of data on laundry_lots for each row execute function laundry_private.dry_guard_lot();create trigger wash_batch_guard_lot before update of data on laundry_lots for each row execute function laundry_private.wash_batch_guard_lot();`);
await pg.exec(fs.readFileSync('supabase/migrations/20261209122218_folding_auto_exit.sql','utf8'));
const call=async(id,a,p={})=>(await pg.query('select public.laundry_quality($1,$2) q',[a,JSON.stringify({lot_id:id,...p})])).rows[0].q;
const rows=async id=>(await pg.query('select data from laundry_lots where id=$1',[id])).rows[0].data.rows;
const write=async(id,r)=>pg.query("update laundry_lots set data=jsonb_set(data,'{rows}',$2) where id=$1",[id,JSON.stringify(r)]);
const quality=async(id,code,outcome='pass')=>{let q=await call(id,'read');return call(id,'record',{revision:q.revision,rows:q.rows,sample_code:code,outcome,checks:{clean:outcome==='pass'?'ok':'ko',dry:'ok',integrity:'ok',identity:'ok',packing:'ok'},notes:'Test esito'})};
const base=code=>({code,state:'In lavorazione',completed:true,washed:true,foldedAt:'2026-12-09T08:00:00Z',foldedBy:'test',processingId:'P002'});
async function seed(id,types,edit=r=>r){const rr=[];for(let i=0;i<types.length;i++){const code=id+'-'+i;await pg.query('insert into laundry_products values($1,$2)',[code,JSON.stringify({id:code,type:types[i],wash:4})]);rr.push(edit(base(code),i));}await pg.query('insert into laundry_lots values($1,$2)',[id,JSON.stringify({id,rows:rr,events:[]})]);return rr;}

await pg.exec(fs.readFileSync('supabase/migrations/20261211085247_folding_exit_selected_types.sql','utf8'));
// Lot 98: a retired failed gown keeps two actually passing gowns blocked.
let rr=await seed(98,['VESTAGLIA','VESTAGLIA','VESTAGLIA']);
await quality(98,'98-0','fail');await quality(98,'98-1');await quality(98,'98-2');
rr=await rows(98);rr[0]={...rr[0],state:'Dismesso',discard:true};await write(98,rr);
assert.equal((await call(98,'read')).released.length,0);
const beforeChecks=JSON.stringify((await call(98,'read')).checks);
await pg.exec(fs.readFileSync('supabase/migrations/20261211085727_quality_recheck_retired_samples.sql','utf8'));
let q=await call(98,'read');assert.equal(q.samples.length,2);assert.equal(q.retired_samples.length,1);assert.equal(q.retired_samples[0].outcome,'fail');assert.equal(q.sample_target,2);assert.deepEqual(q.released,['98-1','98-2']);
assert.equal(JSON.stringify(q.checks),beforeChecks,'reading must not rewrite actual recorded checks');
assert.deepEqual((await call(98,'read',{scan_code:'98-1'})).released,['98-1']);
await pg.query('select laundry_private.complete_fold_dispatch(98)');
assert.deepEqual((await rows(98)).map(r=>r.state),['Dismesso','Uscito','Uscito']);
assert.deepEqual((await rows(98))[0],rr[0],'retired item is immutable');
assert.equal(JSON.stringify((await call(98,'read')).checks),beforeChecks);
// Recheck a repaired failed sample at the three-code limit, keeping prior failures.
await seed(99,['CAMICE','CAMICE','CAMICE']);await quality(99,'99-0','fail');await quality(99,'99-1');await quality(99,'99-2');
rr=await rows(99);rr[0].repair=true;await write(99,rr);q=await call(99,'read');assert(!q.sample_candidates.includes('99-0'));await assert.rejects(()=>quality(99,'99-0'),/QUALITY_SAMPLE_NOT_READY/);
rr[0].repair=false;await write(99,rr);q=await call(99,'read');assert(q.sample_candidates.includes('99-0'));
const failure=q.checks.find(c=>c.sample_outcome==='fail');q=await quality(99,'99-0');assert.equal(q.samples.length,3);assert.equal(q.checks.length,4);assert(q.checks.some(c=>JSON.stringify(c)===JSON.stringify(failure)));assert.equal(q.released.length,3);
// Retiring a failed sample in a larger lot frees a slot, but no real check is skipped.
await seed(100,['CAMICE','CAMICE','CAMICE','CAMICE']);await quality(100,'100-0','fail');await quality(100,'100-1');await quality(100,'100-2');
rr=await rows(100);rr[0]={...rr[0],state:'Dismesso',discard:true};await write(100,rr);
q=await call(100,'read');assert.equal(q.sample_target,3);assert.equal(q.released.length,0);assert(q.sample_candidates.includes('100-3'));
await assert.rejects(()=>quality(100,'100-0'),/QUALITY_SAMPLE_NOT_READY/);
q=await quality(100,'100-3');assert.equal(q.samples.length,3);assert.equal(q.released.length,3);assert(q.checks.some(c=>c.sample_code==='100-0'&&c.sample_outcome==='fail'));
// Missing rows are never treated as safely retired. Stale identities stay blocked.
assert.equal((await pg.query("select laundry_private.quality_samples_resolved($1,$2,true) ok",[JSON.stringify([{code:'b',state:'In lavorazione'}]),JSON.stringify([{code:'missing',outcome:'fail'},{code:'b',outcome:'pass'}])])).rows[0].ok,false);
await pg.query("update laundry_products set data=data||'{\"size\":\"XL\"}' where id='99-1'");q=await call(99,'read');assert(!q.released.includes('99-1'));
await pg.exec("set test.denied='yes'");await assert.rejects(()=>quality(99,'99-0'),/PERMISSION_DENIED/);await pg.exec("set test.denied='no'");
for(const role of ['anon','authenticated'])for(const fn of ['quality_live_samples(jsonb,jsonb)','quality_sample_target(jsonb,jsonb,boolean)','quality_samples_resolved(jsonb,jsonb,boolean)'])assert.equal((await pg.query('select has_function_privilege($1,$2,\'execute\') ok',[role,'laundry_private.'+fn])).rows[0].ok,false);
assert((await pg.query("select data->>'wash' w from laundry_products")).rows.every(r=>r.w==='4'));
console.log('PASS retired failure releases actual conforming items; repaired item rechecked at limit; retired slot replacement; checks preserved; missing and stale identities blocked; no extra washes');await pg.close();
})().catch(e=>{console.error(e);process.exit(1)});
