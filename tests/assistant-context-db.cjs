const fs=require('fs'),assert=require('node:assert/strict'),{PGlite}=require(process.env.PGLITE_PATH||'@electric-sql/pglite');
(async()=>{
 const db=new PGlite();await db.exec(`create schema laundry_private;create role anon;create role authenticated;
 create table laundry_audit(id bigint primary key,created_at timestamptz,actor_email text,action text,details jsonb);
 create table laundry_lots(id bigint primary key,data jsonb);create table laundry_members(email text primary key,name text);create table laundry_production(id boolean,data jsonb);
 create table laundry_entry_sessions(email text,lot_id bigint,closed_at timestamptz);
 create table laundry_wash_batches(id uuid,cart_number bigint,lot_id bigint,machine_name text,program_name text,state text,capacity integer,started_at timestamptz,expected_end timestamptz,archived_at timestamptz,created_at timestamptz);
 create table laundry_wash_items(batch_id uuid,code text);
 alter table laundry_wash_batches add column machine_id text,add column machine_kind text,add column program_id text,add column requires_drying boolean;
 create table laundry_products(id text,data jsonb);
 create table laundry_dry_cycles(wash_batch_id uuid,state text,machine_id text,machine_name text,program_name text,expected_end timestamptz);
 create function laundry_private.laundry_authenticated(text,jsonb) returns jsonb language plpgsql as $$begin if current_setting('test.allowed',true) is distinct from 'true' then raise exception 'PERMISSION_DENIED';end if;return '{}';end$$;
 create function laundry_private.require_permission(text) returns void language plpgsql as $$begin if current_setting('test.allowed',true) is distinct from 'true' then raise exception 'PERMISSION_DENIED';end if;end$$;
 create function public.laundry_assistant_quota(boolean) returns jsonb language plpgsql as $$declare who jsonb;begin
  who := laundry_private.laundry_authenticated('version','{}')->'user';
 return '{}';end$$; select set_config('test.allowed','true',false);`);
 await db.exec(fs.readFileSync('supabase/migrations/20261130102603_assistant_recorded_work_report.sql','utf8'));
 await db.exec(fs.readFileSync('supabase/migrations/20261130103850_assistant_live_context.sql','utf8'));
 await db.exec(fs.readFileSync('sql/assistant-lot-opening.sql','utf8'));
 await db.exec(fs.readFileSync('sql/assistant-sewing-guide.sql','utf8'));
 await db.exec(fs.readFileSync('supabase/migrations/20261210132735_assistant_cart_locations.sql','utf8'));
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

 // The selected lot has a waiting cart; machine occupancy must include OTHER lots.
 await db.query('insert into laundry_lots values (117,$1),(118,$2)',[JSON.stringify({client:'TECHNOPROBE CERNUSCO',rows:[{code:'20244720V',state:'Entrato',washed:false}]}),JSON.stringify({client:'Other',rows:[]})]);
 await db.exec(`update laundry_production set data=data||'{"machines":[{"id":"water-1","name":"Lavatrice 1","kind":"water","active":true,"capacity":30},{"id":"dec4","name":"DEC 4","kind":"decon","active":false}],"types":[{"id":"water","machineKind":"water","machineId":"water-1"}],"tickets":[{"machineId":"dec4","blocking":true,"status":"open"}]}';
 insert into laundry_products values('20244720V','{"type":"VESTAGLIA"}');
 insert into laundry_wash_batches(id,cart_number,lot_id,machine_id,machine_name,machine_kind,program_id,program_name,state,capacity,created_at,expected_end) values
 ('00000000-0000-0000-0000-000000000202',202,117,'water-1','Lavatrice 1','water','water','23 Lavaggio ad acqua','ready',25,now(),null),
 ('00000000-0000-0000-0000-000000000216',216,118,'water-1','Lavatrice 1','water','water','23 Lavaggio ad acqua','running',25,now(),now()-interval '1 minute');
 insert into laundry_wash_items values('00000000-0000-0000-0000-000000000202','20244720V');`);
 const cart=(await read('machines','',117)).data;
 assert.equal(cart.matches,1);assert.equal(cart.limited,false);assert.equal(cart.carts[0].cart,202);assert.equal(cart.carts[0].quantity,1);
 assert.equal(cart.carts[0].programMachineId,'water-1');assert.equal(cart.carts[0].awaitingStart,true);assert.equal(cart.carts[0].visibleInWashQueue,true);
 assert.deepEqual(cart.carts[0].garmentTypes,[{type:'VESTAGLIA',quantity:1}]);assert.equal(cart.carts[0].items[0].code,'20244720V');
 assert.deepEqual(cart.carts[0].washPath,['Lavoro','Lavaggio','Rep Acqua','Carrello 202']);
 const busy=cart.machines.find(m=>m.id==='water-1');assert.equal(busy.occupiedBy[0].cart,216);assert.equal(busy.occupiedBy[0].estimateElapsed,true);assert.equal(busy.occupiedBy[0].state,'running');
 assert.equal(cart.machines.find(m=>m.id==='dec4').blockingFaults,1);assert.equal(cart.machines.find(m=>m.id==='dec4').active,false);
 for(const q of ['20244720V','TECHNOPROBE','202','117'])assert.equal((await read('machines',q)).data.carts[0].cart,202);
 assert.equal((await read('machines','missing')).data.matches,0);
 await db.exec(`update laundry_wash_batches set requires_drying=true,state='estimated' where cart_number=202;
 insert into laundry_dry_cycles values('00000000-0000-0000-0000-000000000202','running','dryer-1','Essiccatoio 1','Asciugatura',now()+interval '30 minutes');`);
 let carts=(await read('machines','',117)).data.carts;assert.equal(carts[0].visibleInWashQueue,false);assert.equal(carts[0].drying.state,'running');assert.equal(carts[0].drying.path[3],'Asciugatura');
 await db.exec(`update laundry_wash_batches set archived_at=now() where cart_number=202`);
 assert.equal((await read('machines','',117)).data.matches,0);assert.equal((await read('machines','',117,true)).data.carts[0].archived,true);
 await db.exec(`insert into laundry_wash_items select '00000000-0000-0000-0000-000000000202'::uuid,'CODE-'||n from generate_series(1,12) n`);
 carts=(await read('machines','',117,true)).data.carts;assert.equal(carts[0].quantity,13);assert.equal(carts[0].items.length,10);assert.equal(carts[0].itemsLimited,true);
 await db.exec(`insert into laundry_wash_batches(id,cart_number,lot_id,machine_id,machine_name,machine_kind,program_name,state,capacity,created_at)
 select ('00000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,n,118,'dec4','DEC 4','decon','DEC4','ready',50,now() from generate_series(300,324) n`);
 const bounded=(await read('machines')).data;assert.equal(bounded.matches,26);assert.equal(bounded.carts.length,20);assert.equal(bounded.limited,true);assert(JSON.stringify(bounded).length<36000);
 assert.equal((await db.query('select state from laundry_wash_batches where cart_number=216')).rows[0].state,'running','reads never tick elapsed cycles');
 assert.equal((await db.query('select count(*)::int n from laundry_audit')).rows[0].n,4,'no audit writes');
 for(const role of ['anon','authenticated'])assert.equal((await db.query("select has_function_privilege($1,'laundry_private.assistant_cart_context(text,bigint,boolean)','EXECUTE') ok",[role])).rows[0].ok,false);
 await assert.rejects(read('sql'),/INVALID_CONTEXT_FILTER/);
 await db.exec("select set_config('test.allowed','false',false)");await assert.rejects(read('lots'),/PERMISSION_DENIED/);await assert.rejects(read('machines','',117),/PERMISSION_DENIED/);
 assert.equal((await db.query("select has_function_privilege('anon','public.laundry_assistant_context(text,text,bigint,boolean)','EXECUTE') ok")).rows[0].ok,false);
 console.log('PASS live context: assignment vs activity, lots, archival filters, code search, sources, permissions, no writes');await db.close();
})().catch(e=>{console.error(e);process.exit(1)});
