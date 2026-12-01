const fs=require('fs'),assert=require('node:assert/strict'),{PGlite}=require(process.env.PGLITE_PATH||'@electric-sql/pglite');
(async()=>{
 const db=new PGlite();await db.exec(`create schema laundry_private;create role anon;create role authenticated;
 create table laundry_audit(id bigint primary key,created_at timestamptz,actor_email text,action text,details jsonb);
 create table laundry_lots(id bigint primary key,data jsonb);create table laundry_members(email text primary key,name text);create table laundry_production(id boolean,data jsonb);
 create table laundry_entry_sessions(email text,lot_id bigint,closed_at timestamptz);
 create table laundry_wash_batches(id uuid,cart_number bigint,lot_id bigint,machine_name text,program_name text,state text,capacity integer,started_at timestamptz,expected_end timestamptz,archived_at timestamptz,created_at timestamptz);
 create table laundry_wash_items(batch_id uuid,code text);
 create function laundry_private.laundry_authenticated(text,jsonb) returns jsonb language plpgsql as $$begin if current_setting('test.allowed',true) is distinct from 'true' then raise exception 'PERMISSION_DENIED';end if;return '{}';end$$;
 create function laundry_private.require_permission(text) returns void language plpgsql as $$begin if current_setting('test.allowed',true) is distinct from 'true' then raise exception 'PERMISSION_DENIED';end if;end$$;
 create function public.laundry_assistant_quota(boolean) returns jsonb language plpgsql as $$declare who jsonb;begin
  who := laundry_private.laundry_authenticated('version','{}')->'user';
 return '{}';end$$; select set_config('test.allowed','true',false);`);
 await db.exec(fs.readFileSync('supabase/migrations/20261130102603_assistant_recorded_work_report.sql','utf8'));
 await db.exec(fs.readFileSync('supabase/migrations/20261130103850_assistant_live_context.sql','utf8'));
 await db.exec(fs.readFileSync('sql/assistant-lot-opening.sql','utf8'));
 await db.exec(fs.readFileSync('sql/assistant-sewing-guide.sql','utf8'));
 await db.exec(`insert into laundry_members values ('m@example.invalid','Massimi Maurice');insert into laundry_entry_sessions values ('m@example.invalid',80,null)`);
 await db.query('insert into laundry_lots values (80,$1),(90,$2)',[JSON.stringify({client:'Technoprobe',notes:'Urgente',rows:[{code:'A',state:'Entrato'}],events:[{action:'Entrata',actorEmail:'m@example.invalid',time:'30/11/2026, 11:05:00'}]}),JSON.stringify({client:'Archived',archived:true,rows:[]})]);
 await db.query('insert into laundry_production values (true,$1)',[JSON.stringify({operators:[{email:'m@example.invalid',station:'entry'}],tasks:[{id:'t',status:'running',typeId:'entry',lotIds:[80]}],plan:{stale:true,allocations:[{taskId:'t',email:'m@example.invalid'}]}})]);
 const read=async(scope,query='',lot=null,archived=false)=>(await db.query('select public.laundry_assistant_context($1,$2,$3,$4) r',[scope,query,lot,archived])).rows[0].r;
 let r=await read('activity');assert.equal(r.data.operators[0].name,'Massimi Maurice');assert.equal(r.data.openEntrySessions[0].lot,80);assert.equal(r.data.tasks[0].assignee,'Massimi Maurice');assert.equal(r.data.planStale,true);assert(r.data.meaning.includes('NON'));
 r=await read('lots','',80);assert.equal(r.data.lots[0].notes,'Urgente');assert.equal(r.data.lots[0].garments,1);assert.equal(r.data.lots[0].states.Entrato,1);assert.equal((await read('lots','A')).data.matches,1);assert.equal((await read('lots')).data.matches,1);assert.equal((await read('lots','',null,true)).data.matches,2);
 assert.equal((await read('machines')).data.carts.length,0);
 await db.query('insert into laundry_lots values (55,$1),(70,$2)',[JSON.stringify({client:'First',due:'2026-11-27',rows:[{code:'X',state:'Entrato',relabel:true,repair:true},{code:'Y',state:'Uscito',relabel:true}]}),JSON.stringify({client:'Second',due:'2026-12-04',rows:[{code:'Z',state:'Entrato',relabel:true}]})]);
 const guide=await read('guide');assert.deepEqual(guide.data.priorityLots.map(l=>l.lot),[55,70]);assert.equal(guide.data.priorityLots[0].pendingGarments,1);assert.equal(guide.data.priorityLots[0].labelsPending,1);assert.equal(guide.data.priorityLots[0].repairsPending,1);assert.equal(guide.data.limited,false);
 const detail=(await read('lots','',55)).data.lots[0];assert.deepEqual(detail.sewingPending,{labels:1,repairs:1,garments:1});

 // No timestamp may be invented from the date or the first scan of a legacy lot.
 assert.equal((await read('lots','',80)).data.lots[0].opening,null);
 await db.exec(`insert into laundry_audit values
 (1,'2026-12-01T07:15:32Z','m@example.invalid','lot_create','{"id":80}'),
 (2,'2026-12-01T09:00:00Z','other@example.invalid','lot_create','{"id":80}'),
 (3,'2026-07-01T07:15:32Z','deleted@example.invalid','lot_create','{"id":90}'),
 (4,'2026-01-01T01:00:00Z','m@example.invalid','save','{"id":80}')`);
 let opening=(await read('lots','',80)).data.lots[0].opening;
 assert.equal(opening.timeRome,'08:15:32');assert.equal(opening.dateRome,'01/12/2026');
 assert.equal(opening.operator,'Massimi Maurice');assert.equal(opening.source,'lot_create');assert.equal(opening.timezone,'Europe/Rome');
 assert.equal((await read('lots','',90)).data.matches,0);
 opening=(await read('lots','',90,true)).data.lots[0].opening;
 assert.equal(opening.timeRome,'09:15:32');assert.equal(opening.operator,'Nome non disponibile');
 assert.equal((await read('lots','',999,true)).data.matches,0);
 assert.equal((await db.query('select count(*)::int n from laundry_audit')).rows[0].n,4);

 await assert.rejects(read('sql'),/INVALID_CONTEXT_FILTER/);
 await db.exec("select set_config('test.allowed','false',false)");await assert.rejects(read('lots'),/PERMISSION_DENIED/);
 assert.equal((await db.query("select has_function_privilege('anon','public.laundry_assistant_context(text,text,bigint,boolean)','EXECUTE') ok")).rows[0].ok,false);
 console.log('PASS live context: assignment vs activity, lots, archival filters, code search, sources, permissions, no writes');await db.close();
})().catch(e=>{console.error(e);process.exit(1)});
