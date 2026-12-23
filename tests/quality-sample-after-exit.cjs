const fs=require('fs'),assert=require('node:assert/strict');const {PGlite}=require(process.env.PGLITE_PATH);
(async()=>{const pg=new PGlite();await pg.exec(`create role anon;create role authenticated;create schema laundry_private;create schema auth;
create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
create table laundry_lots(id bigint primary key,data jsonb);create table laundry_products(id text primary key,data jsonb);create table laundry_meta(id boolean primary key,revision bigint);insert into laundry_meta values(true,1);
create function laundry_private.laundry_authenticated(a text,p jsonb) returns jsonb language sql as $$select '{"user":{"name":"Test","email":"test@example.invalid"}}'::jsonb$$;
create function laundry_private.require_permission(cap text) returns void language plpgsql as $$begin if current_setting('test.denied',true)='yes' then raise exception 'PERMISSION_DENIED';end if;end $$;`);
for(const f of ['sql/lot_quality.sql','sql/quality_product_identity.sql','sql/quality_sampling_three.sql','sql/quality_lot45_customer_return.sql','sql/quality-scan-read.sql','supabase/migrations/20261127111631_wash_limit_return_flow.sql'])await pg.exec(fs.readFileSync(f,'utf8'));
const checks={clean:'ok',dry:'ok',integrity:'ok',identity:'ok',packing:'ok'};
const call=async(a,p={})=>(await pg.query('select public.laundry_quality($1,$2) q',[a,JSON.stringify({lot_id:69,...p})])).rows[0].q;
const record=async(code,outcome='pass',extra={})=>{const q=await call('read');return call('record',{revision:q.revision,rows:q.rows,sample_code:code,outcome,checks:outcome==='pass'?checks:{...checks,clean:'ko'},notes:outcome==='fail'?'Macchia da trattare':'',...extra})};
const setRows=async rows=>pg.query("update laundry_lots set data=jsonb_set(data,'{rows}',$1) where id=69",[JSON.stringify(rows)]);
const rows=Array.from({length:12},(_,i)=>({code:i<9?'old-'+i:String(115446573+i-9),state:'In lavorazione',completed:true,processingId:'water'}));
await pg.query('insert into laundry_lots values(69,$1)',[JSON.stringify({rows})]);
let q=await record('old-0');const originalCheck=JSON.stringify(q.checks[0]);assert.equal(q.released.length,12);
rows.slice(0,9).forEach(r=>r.state='Uscito');rows.slice(9).forEach(r=>r.processingId='label');await setRows(rows);
q=await call('read');assert.equal(q.eligible.length,3);assert.equal(q.released.length,0);
await assert.rejects(()=>record('115446573'),/QUALITY_SAMPLE_LIMIT/); // reported regression
await pg.exec(fs.readFileSync('supabase/migrations/20261130084706_quality_sample_after_exit.sql','utf8'));
await pg.exec(fs.readFileSync('supabase/migrations/20261211085727_quality_recheck_retired_samples.sql','utf8'));
await pg.exec(fs.readFileSync('supabase/migrations/20261223165557_quality_scan_sample_availability.sql','utf8'));
q=await call('read');assert.equal(q.additional_sample_allowed,true);assert.equal(q.sample_target,2);assert.deepEqual(q.sample_candidates,['115446573','115446574','115446575']);assert.equal(q.checks.length,1);assert.equal(q.released.length,0,'opening selector is not a quality approval');
let scan=await call('read',{scan_code:'115446573'});
assert.deepEqual(scan.released,[]);
assert.equal(scan.can_record_sample,true);
assert.equal(scan.sample_limit_reached,false);
await assert.rejects(()=>setRows(rows.map(r=>r.code==='115446573'?{...r,state:'Uscito'}:r)),/QUALITY_RELEASE_REQUIRED/);
await assert.rejects(()=>record('missing'),/QUALITY_SAMPLE_NOT_READY/);await assert.rejects(()=>record('old-0'),/QUALITY_SAMPLE_NOT_READY/);
await assert.rejects(()=>record('115446573','pass',{revision:0}),/REVISION_CONFLICT/);
await pg.exec("set test.denied='yes'");await assert.rejects(()=>record('115446573'),/PERMISSION_DENIED/);await pg.exec("set test.denied='no'");
q=await record('115446573');assert.equal(q.samples.length,2);assert.equal(q.sample_target,2);assert.equal(q.checks.length,2);assert.equal(JSON.stringify(q.checks[1]),originalCheck);assert.deepEqual(q.released,['115446573','115446574','115446575']);
assert.deepEqual(q.sample_candidates,['115446573'],'existing sample must be reused while present');await assert.rejects(()=>record('115446574'),/QUALITY_SAMPLE_LIMIT/);
// A pending repair on the current sample is not permission to bypass it.
rows[9].repair=true;rows[10].processingId='changed';await setRows(rows);q=await call('read');assert.equal(q.additional_sample_allowed,false);assert.deepEqual(q.sample_candidates,[]);await assert.rejects(()=>record('115446574'),/QUALITY_SAMPLE_LIMIT/);
scan=await call('read',{scan_code:'115446574'});
assert.equal(scan.can_record_sample,false);
assert.equal(scan.sample_limit_reached,false);
rows[9].repair=false;await setRows(rows);
q=await record('115446573','fail');assert.equal(q.expanded,true);assert.equal(q.sample_target,3);assert.equal(q.released.length,0);
q=await record('115446574');assert.equal(q.samples.length,3);assert.equal(q.released.length,0,'a failed sample must actually be rechecked');await assert.rejects(()=>record('115446575'),/QUALITY_SAMPLE_LIMIT/);
q=await record('115446573');assert.equal(q.released.length,3);assert.equal(q.checks.length,5);assert.equal(q.samples.length,3);
for(const code of ['115446573','115446574','115446575']){const compact=await call('read',{scan_code:code});assert.deepEqual(compact.released,[code]);}
rows[9].state='Uscito';rows[10].state='Uscito';await setRows(rows);rows[11].processingId='changed-again';await setRows(rows);q=await call('read');assert.equal(q.additional_sample_allowed,false);assert.deepEqual(q.sample_candidates,[]);await assert.rejects(()=>record('115446575'),/QUALITY_SAMPLE_LIMIT/);
scan=await call('read',{scan_code:'115446575'});
assert.deepEqual(scan.eligible,['115446575']);
assert.deepEqual(scan.released,[]);
assert.equal(scan.can_record_sample,false);
assert.equal(scan.sample_limit_reached,true);
await assert.rejects(()=>setRows(rows.map(r=>r.code==='115446575'?{...r,state:'Uscito'}:r)),/QUALITY_RELEASE_REQUIRED/);

// Three conforming samples have left, but another ready product was added afterward.
const originalRows=['first','second','third','covered'].map(code=>({code,state:'In lavorazione',completed:true,processingId:'water'}));
await pg.query('insert into laundry_lots values(154,$1)',[JSON.stringify({rows:originalRows})]);
const read154=async (p={})=>call('read',{lot_id:154,...p});
const write154=async ()=>pg.query("update laundry_lots set data=jsonb_set(data,'{rows}',$1) where id=154",[JSON.stringify(originalRows)]);
for(const sample of originalRows.slice(0,3)){
 const before=await read154();
 await call('record',{lot_id:154,revision:before.revision,rows:before.rows,sample_code:sample.code,outcome:'pass',checks});
 sample.state='Uscito';
 const next=originalRows[originalRows.indexOf(sample)+1];
 if(next.code!=='covered')next.processingId='changed';
 await write154();
}
originalRows.push({code:'late',state:'In lavorazione',completed:true,processingId:'water'});
await write154();
const capped=await read154();
assert.equal(capped.expanded,false);
assert.deepEqual(capped.released,['covered']);
assert.deepEqual(capped.sample_candidates,[]);
assert.equal((await read154({scan_code:'late'})).can_record_sample,false);
assert.deepEqual((await read154({scan_code:'covered'})).released,['covered']);
await pg.exec(fs.readFileSync('supabase/migrations/20261223171048_quality_individual_exit_verification.sql','utf8'));
await pg.exec("insert into laundry_products values('late','{}'),('other-late','{}')");
originalRows.push({code:'other-late',state:'In lavorazione',completed:true,processingId:'water'});
await write154();
const individual=await read154();
const verify=(p={})=>call('verify_item',{
 lot_id:154,revision:individual.revision,rows:individual.rows,item_code:'late',
 item_fingerprint:individual.individual_fingerprints.late,outcome:'pass',
 checks,notes:'Verifica dopo la lavorazione',...p
});
assert.equal((await read154({scan_code:'late'})).can_verify_item,true);
await assert.rejects(()=>call('record',{lot_id:154,revision:individual.revision,rows:individual.rows,sample_code:'late',outcome:'pass',checks}),/QUALITY_SAMPLE_LIMIT/);
await assert.rejects(()=>verify({item_fingerprint:'obsoleto'}),/REVISION_CONFLICT/);
await pg.exec("set test.denied='yes'");
await assert.rejects(()=>verify(),/PERMISSION_DENIED/);
await pg.exec("set test.denied='no'");
assert.equal((await verify({outcome:'fail',checks:{...checks,clean:'ko'},notes:'Macchia sul capo'})).released,false);
assert.equal((await verify()).released,true);
assert.equal((await verify()).released,true,'same submission can be retried');
const afterIndividual=await read154();
assert.equal(afterIndividual.samples.length,3);
assert.deepEqual(afterIndividual.checks,individual.checks);
assert.equal(afterIndividual.individual_checks.length,2);
assert.deepEqual((await read154({scan_code:'late'})).released,['late']);
assert.deepEqual((await read154({scan_code:'other-late'})).released,[]);
originalRows.find(r=>r.code==='late').repairWork=[{name:'Lavorazione successiva'}];
await write154();
assert.deepEqual((await read154({scan_code:'late'})).released,[],'further processing invalidates the individual release');

const beforeFailure=await read154();
await verify({
 revision:beforeFailure.revision,rows:beforeFailure.rows,item_code:'other-late',
 item_fingerprint:beforeFailure.individual_fingerprints['other-late'],
 outcome:'fail',checks:{...checks,clean:'ko'},notes:'Macchia sul capo'
});
originalRows.push(
 {code:'new-after',state:'In lavorazione',completed:true,processingId:'water'},
 {code:'pending-repair',state:'In lavorazione',completed:true,processingId:'water',repair:true},
 {code:'held',state:'In lavorazione',completed:true,processingId:'water',held:true},
 {code:'customer-scrap',state:'In lavorazione',completed:true,processingId:'water',discard:true,discardForReturn:true}
);
await write154();
const beforeLotRelease=await read154();
const beforeMigration=(await pg.query("select pg_get_functiondef('laundry_private.quality_released(bigint,jsonb)'::regprocedure) definition")).rows[0].definition;
const lotReleaseSql=fs.readFileSync('supabase/migrations/20261223173208_quality_release_after_three_conforming_samples.sql','utf8');
await pg.exec(lotReleaseSql);
const afterLotRelease=await read154();
assert.deepEqual(afterLotRelease.samples,beforeLotRelease.samples);
assert.deepEqual(afterLotRelease.checks,beforeLotRelease.checks);
assert.deepEqual(afterLotRelease.individual_checks,beforeLotRelease.individual_checks);
assert.deepEqual(afterLotRelease.released,['covered','late','new-after']);
const lotReleaseScan=await read154({scan_code:'new-after'});
assert.deepEqual(lotReleaseScan.released,['new-after']);
assert.equal(Boolean(lotReleaseScan.can_record_sample),false);
assert.equal(Boolean(lotReleaseScan.can_verify_item),false);
await assert.rejects(()=>write154WithExit('other-late'),/QUALITY_RELEASE_REQUIRED/);
async function write154WithExit(code){
 const product=originalRows.find(row=>row.code===code);
 const previousState=product.state;
 product.state='Uscito';
 try{await write154()}finally{product.state=previousState}
}
await pg.exec(beforeMigration);
assert.deepEqual((await read154({scan_code:'new-after'})).released,[]);
await pg.exec(lotReleaseSql);
await write154WithExit('new-after');
assert.equal((await pg.query("select row->>'state' state from laundry_lots cross join lateral jsonb_array_elements(data->'rows') row where id=154 and row->>'code'='new-after'")).rows[0].state,'Uscito');
// The helper is private; clients cannot invoke it to change sampling decisions.
for(const role of ['anon','authenticated'])assert.equal((await pg.query("select has_function_privilege($1,'laundry_private.quality_additional_sample_allowed(bigint,jsonb,jsonb,boolean)','EXECUTE') ok",[role])).rows[0].ok,false);
await pg.close();console.log('PASS regression: 9/12 exited, changed remaining codes selectable, actual control required, original history preserved, failure expansion, no fourth sample, permissions, concurrency and final exit guard');})().catch(e=>{console.error(e);process.exit(1)});
