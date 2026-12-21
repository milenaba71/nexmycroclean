const fs=require('fs'),assert=require('node:assert/strict'),{PGlite}=require(process.env.PGLITE_PATH);
(async()=>{
const pg=new PGlite();await pg.exec(`create role anon;create role authenticated;create schema laundry_private;create schema auth;
create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
create table laundry_lots(id bigint primary key,data jsonb);create table laundry_products(id text primary key,data jsonb);create table laundry_meta(id boolean primary key,revision bigint);insert into laundry_meta values(true,1);
create table laundry_wash_batches(id uuid primary key,state text,requires_drying boolean,machine_kind text);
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
// All ordinary types exit on quality approval; exclusions keep their separate exit.
const kinds=['PANTALONE','CASACCA','MAGLIETTA','VESTAGLIA','PILE','TUTA','TUTE','GAMBALI','CAPPUCCIO','CAMICE CON CAPPUCCIO','CAMICE SENZA CAPPUCCIO','CAMICI','MATERASSO','Da definire',''];
let rr=await seed(1,kinds);await write(1,rr);assert.equal((await rows(1)).filter(r=>r.state==='Uscito').length,0);
let q=await quality(1,'1-0');assert.equal(q.rows.filter(r=>r.state==='Uscito').length,5,'quality response is fresh');assert.equal((await rows(1)).filter(r=>r.state==='Uscito').length,5);
let events=(await pg.query("select jsonb_array_length(data->'events') n from laundry_lots where id=1")).rows[0].n;assert.equal(events,5);
await write(1,await rows(1));assert.equal((await pg.query("select jsonb_array_length(data->'events') n from laundry_lots where id=1")).rows[0].n,events);
await assert.rejects(()=>write(1,rr),/REVISION_CONFLICT/);
assert((await pg.query("select data->>'wash' w from laundry_products")).rows.every(r=>r.w==='4'),'no extra wash counted');
// Quality can precede the final folding scan. Saved folding must pass old exit guard.
rr=await seed(2,['CASACCA','PANTALONE'],(r,i)=>i?{...r,completed:false,foldedAt:undefined}:r);
const bid='00000000-0000-0000-0000-000000000002';await pg.query("insert into laundry_wash_batches values($1,'estimated',false)",[bid]);await pg.query('insert into laundry_wash_items values(2,$1,$2)',['2-1',bid]);rr[1].washBatchId=bid;await write(2,rr);await quality(2,'2-0');rr=await rows(2);rr[1].completed=true;rr[1].foldedAt='2026-12-09T09:00:00Z';await write(2,rr);assert((await rows(2)).every(r=>r.state==='Uscito'));
// The Frettoli regression: stale drying flags for a decontamination cart.
rr=await seed(3,['PANTALONE'],r=>({...r,requiresDrying:true,dryState:'waiting_wash',washBatchId:bid}));await pg.query('insert into laundry_wash_items values(3,$1,$2)',['3-0',bid]);await write(3,rr);assert.equal((await rows(3))[0].requiresDrying,false);await quality(3,'3-0');assert.equal((await rows(3))[0].state,'Uscito');
// Real water drying, repairs, discarded items and invalidated quality never auto exit.
const water='00000000-0000-0000-0000-000000000004';await pg.query("insert into laundry_wash_batches values($1,'estimated',true)",[water]);
rr=await seed(4,['CASACCA','PANTALONE','CASACCA','PANTALONE'],(r,i)=>i===1?{...r,repair:true}:i===2?{...r,state:'Dismesso',discard:true}:i===3?{...r,requiresDrying:true,dryState:'running',washBatchId:water}:r);await pg.query('insert into laundry_wash_items values(4,$1,$2)',['4-3',water]);await quality(4,'4-0');assert.deepEqual((await rows(4)).map(r=>r.state),['Uscito','In lavorazione','Dismesso','In lavorazione']);
rr=await rows(4);rr[1].repair=false;await write(4,rr);assert.equal((await rows(4))[1].state,'Uscito');
await seed(5,['PANTALONE']);await quality(5,'5-0','fail');assert.equal((await rows(5))[0].state,'In lavorazione');
rr=await seed(6,['PANTALONE'],r=>({...r,foldedAt:undefined}));await quality(6,'6-0');await pg.exec("update laundry_products set data=jsonb_set(data,'{size}','\"XL\"') where id='6-0'");rr[0].foldedAt='2026-12-09T09:00:00Z';await write(6,rr);assert.equal((await rows(6))[0].state,'In lavorazione');
const acl=(await pg.query("select has_function_privilege('authenticated','laundry_private.complete_fold_dispatch(bigint)','execute') can_run")).rows[0];assert.equal(acl.can_run,false);
// Selected everyday types dispatch on folding without a separate quality pass.
await pg.exec(fs.readFileSync('supabase/migrations/20261211085247_folding_exit_selected_types.sql','utf8'));
await pg.exec(fs.readFileSync('supabase/migrations/20261215180000_lot_item_hold.sql','utf8'));
await seed(801,['CASACCA','CASACCA','TUTA']);
const hold=(value,code='801-0')=>pg.query('select laundry_set_held(801,$1,$2,(select revision from laundry_meta))',[code,value]);
await pg.exec("set test.denied='yes'");
await assert.rejects(hold(true),/PERMISSION_DENIED/);
await pg.exec("set test.denied='no'");
await assert.rejects(pg.query("select laundry_set_held(801,'801-0',true,-1)"),/REVISION_CONFLICT/);
await hold(true);
await hold(true);
const heldRows=await rows(801);
assert(heldRows[0].held);
await assert.rejects(write(801,heldRows.map((r,i)=>i?r:{...r,held:false})),/LOT_ITEM_HELD/);
await quality(801,'801-1');
const released=await rows(801);
assert.equal(released[1].state,'Uscito');
assert.equal(released[0].state,'In lavorazione');
await assert.rejects(write(801,released.map((r,i)=>i?r:{...r,state:'Uscito'})),/LOT_ITEM_HELD/);
await assert.rejects(hold(true,'801-1'),/LOT_ITEM_CHANGED/);
await hold(false);
assert.equal((await rows(801))[0].state,'Uscito');
assert.equal((await pg.query("select count(*)::int n from laundry_lots,jsonb_array_elements(data->'events') e where id=801 and e->>'source'='lot_hold'")).rows[0].n,2);
await hold(true,'801-2');
await hold(false,'801-2');
assert.equal((await rows(801))[2].state,'In lavorazione');
console.log('PASS hold, permissions, stale revision, independent dispatch, release and history');
await seed(802,['GILET','GILET'],r=>({...r,completed:false,foldedAt:undefined}));
const setHeld=value=>pg.query("select laundry_set_held(802,'802-0',$1,(select revision from laundry_meta))",[value]);
await setHeld(true);
await write(802,(await rows(802)).map(r=>({...r,completed:true,foldedAt:'2026-12-11T08:30:00Z'})));
assert.deepEqual((await rows(802)).map(r=>r.state),['In lavorazione','Uscito']);
await setHeld(false);
assert.equal((await rows(802))[0].state,'Uscito');
const directTypes=['CAMICIA','CAMICIE','GILET','GIUBBOTTO','GIUBBOTTI','PANTALONE','PANTALONI','PILE','VESTAGLIA','VESTAGLIE','VESTAGLIA AC'];
const separateTypes=['CAMICE','CAMICI','CAMICE SENZA CAPPUCCIO','TUTA','GAMBALE','CAPPUCCIO','MATERASSO','CASACCA','MAGLIETTA','Da definire',''];
rr=await seed(20,[...directTypes,...separateTypes],r=>({...r,completed:false,foldedAt:undefined}));rr=rr.map(r=>({...r,completed:true,foldedAt:'2026-12-11T08:30:00Z'}));await write(20,rr);
assert.equal((await rows(20)).filter(r=>r.state==='Uscito').length,directTypes.length);
assert.equal((await pg.query('select count(*)::int n from laundry_quality_checks where lot_id=20')).rows[0].n,0,'no invented quality record');
let exitEvents=(await pg.query("select jsonb_array_length(data->'events') n from laundry_lots where id=20")).rows[0].n;
await write(20,await rows(20));assert.equal((await pg.query("select jsonb_array_length(data->'events') n from laundry_lots where id=20")).rows[0].n,exitEvents);
await assert.rejects(()=>write(20,rr),/REVISION_CONFLICT/);
// Exact lot-121 pattern: nine washed pieces and one without washing.
rr=await seed(21,['CAMICIA','CAMICIA','GILET','GILET','PANTALONE','PANTALONE','PANTALONE','PILE','PILE','GIUBBOTTO'],(r,i)=>({...r,completed:false,foldedAt:undefined,...(i===9?{washed:false,washRequired:false}:{})}));
await write(21,rr);assert((await rows(21)).every(r=>r.state==='In lavorazione'));
rr=rr.map(r=>({...r,completed:true,foldedAt:'2026-12-11T08:30:00Z'}));await write(21,rr);
assert((await rows(21)).every(r=>r.state==='Uscito'));
assert((await pg.query("select data->>'wash' w from laundry_products")).rows.every(r=>r.w==='4'));
// Incomplete steps, open interventions, active drying and failures still block.
const edits=[r=>({...r,completed:false}),r=>({...r,foldedAt:undefined}),r=>({...r,washed:false}),r=>({...r,repair:true}),r=>({...r,relabel:true}),r=>({...r,verify:true}),r=>({...r,rewashPending:true}),r=>({...r,discard:true}),r=>({...r,state:'Dismesso'}),r=>({...r,requiresDrying:true,dryState:'running',washBatchId:water})];
rr=await seed(22,edits.map(()=> 'VESTAGLIA'),(r,i)=>edits[i](r));await pg.query('insert into laundry_wash_items values(22,$1,$2)',['22-9',water]);await write(22,rr);
assert((await rows(22)).every(r=>r.state!=='Uscito'));
assert((await pg.query("select laundry_private.fold_dispatch_without_separate_quality(22,r) eligible from laundry_lots l,jsonb_array_elements(l.data->'rows') r where l.id=22")).rows.every(r=>!r.eligible));
await seed(23,['PILE']);await quality(23,'23-0','fail');assert.equal((await rows(23))[0].state,'In lavorazione');
await quality(23,'23-0');assert.equal((await rows(23))[0].state,'Uscito');
// A direct exit cannot supply a missing folding record in the same write.
rr=await seed(24,['GIUBBOTTO'],r=>({...r,foldedAt:undefined}));
await assert.rejects(()=>write(24,rr.map(r=>({...r,state:'Uscito',foldedAt:'2026-12-11T08:30:00Z'}))),/QUALITY_RELEASE_REQUIRED/);
const privateAcl=(await pg.query("select has_function_privilege('authenticated','laundry_private.fold_dispatch_without_separate_quality(bigint,jsonb)','execute') can_run")).rows[0];assert.equal(privateAcl.can_run,false);
// Folded dry-cleaned jackets and flame-resistant coveralls dispatch on the ordinary route.
await pg.exec(fs.readFileSync('sql/fold-dispatch-dry-outerwear.sql','utf8'));
const dryBatch='00000000-0000-0000-0000-000000000025',cleanBatch='00000000-0000-0000-0000-000000000026';
await pg.query("insert into laundry_wash_batches values($1,'estimated',false,'dry'),($2,'estimated',false,'decon')",[dryBatch,cleanBatch]);
rr=await seed(25,['GIACCA','TUTA IGNIFUGA','TUTA IGNIFUGA','TUTA IGNIFUGA','TUTA','GIACCA','GIACCA','GIACCA'],(row,i)=>({
 ...row,washBatchId:i===3?cleanBatch:dryBatch,...(i===5?{repair:true}:i===6?{completed:false,foldedAt:undefined}:{})
}));
for(const row of rr)await pg.query('insert into laundry_wash_items values(25,$1,$2)',[row.code,row.washBatchId]);
await pg.exec(`update laundry_products set data=data||'{"raw":{"REPARTO PIEGATURA":"Light clean room"}}' where id='25-2';
 update laundry_lot_quality set samples='[{"code":"25-7","outcome":"pass"}]' where lot_id=25;`);
await write(25,rr.map((row,i)=>i===0?{...row,processingName:'LS3-05'}:row));
assert.deepEqual((await rows(25)).map(row=>row.state),['Uscito','Uscito',...Array(6).fill('In lavorazione')]);
assert.equal((await pg.query("select count(*)::int n from laundry_quality_checks where lot_id=25")).rows[0].n,0);
assert.equal((await pg.query("select count(*)::int n from laundry_lots,jsonb_array_elements(data->'events') e where id=25 and e->>'source'='fold_auto_exit'")).rows[0].n,2);
await write(25,await rows(25));
assert.equal((await pg.query("select count(*)::int n from laundry_lots,jsonb_array_elements(data->'events') e where id=25 and e->>'source'='fold_auto_exit'")).rows[0].n,2);
console.log('PASS selected types including gowns, mixed lots, no fabricated quality, folding required, safeguards, unchanged wash counters, idempotency and stale tabs');
console.log('PASS automatic exit, exclusions, quality before/after fold, stale drying, water/repair/discard guards, invalidated quality, idempotency, stale clients, counters and private ACL');await pg.close();
})().catch(e=>{console.error(e);process.exit(1)});
