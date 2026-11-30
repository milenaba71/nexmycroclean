const fs=require('fs'),assert=require('node:assert/strict'),{PGlite}=require(process.env.PGLITE_PATH||'@electric-sql/pglite');
(async()=>{
 const db=new PGlite();await db.exec(`create schema laundry_private;create role anon;create role authenticated;
 create table laundry_lots(id bigint primary key,data jsonb);create table laundry_members(email text primary key,name text);
 create function laundry_private.laundry_authenticated(text,jsonb) returns jsonb language sql as $$select '{}'::jsonb$$;
 create function laundry_private.require_permission(text) returns void language plpgsql as $$begin if current_setting('test.allowed',true) is distinct from 'true' then raise exception 'PERMISSION_DENIED';end if;end$$;
 create function public.laundry_assistant_quota(boolean) returns jsonb language plpgsql as $$declare who jsonb;begin
  who := laundry_private.laundry_authenticated('version','{}')->'user';
 return '{}';end$$;
 select set_config('test.allowed','true',false);`);
 await db.exec(fs.readFileSync('supabase/migrations/20261130102603_assistant_recorded_work_report.sql','utf8'));
 const date=(await db.query("select to_char(now() at time zone 'Europe/Rome','DD/MM/YYYY') today,to_char(now() at time zone 'Europe/Rome'-interval '1 day','DD/MM/YYYY') yesterday")).rows[0];
 const event=(code,action,time=date.today+', 00:00:00',actor='Massimi Maurice')=>({code,action,time,actor,actorEmail:actor==='Massimi Maurice'?'maurice@example.invalid':'other@example.invalid'});
 const lot={client:'Test',archived:true,events:[event('A','Entrata · Programma'),event('A','Entrata · Programma'),event('B','Entrata · Programma'),event('A','Piegatura completata'),event('C','Entrata · Programma',date.yesterday+', 12:00:00'),event('B','Note del lotto aggiornate'),event('D','Entrata','bad date'),event('X','Entrata',date.today+', 00:00:00','Altro Utente')],rows:[{code:'A',repairWork:[{kind:'repair',completedAt:new Date().toISOString(),completedByEmail:'maurice@example.invalid',completedBy:'Massimi Maurice'}]}]};
 await db.query('insert into laundry_lots values(80,$1)',[JSON.stringify(lot)]);await db.exec("insert into laundry_members values('maurice@example.invalid','Massimi Maurice'),('other@example.invalid','Altro Utente')");
 const report=async(user='maurice massimi',period='today',phase='all',lot=null)=>(await db.query('select public.laundry_assistant_work($1,$2,$3,$4) result',[user,period,phase,lot])).rows[0].result;
 let r=await report();assert.equal(r.users.length,1);assert.equal(r.users[0].garments,2);assert.equal(r.users[0].operations,5);assert.equal(r.unknownDates,1);assert.equal(r.users[0].lots[0].lot,80);
 assert.equal(r.users[0].lots[0].phases.find(p=>p.phase==='entry').garments,2);assert.equal((await report('massimi','yesterday')).users[0].garments,1);
 assert.equal((await report('massimi','all','repair')).users[0].garments,1);assert.equal((await report('massimi','today','all',999)).users.length,0);assert.equal((await report('not a user')).users.length,0);
 assert.equal((await report('')).users.length,2);
 await assert.rejects(report('massimi','last_week'),/INVALID_WORK_FILTER/);
 const scalar=async(sql)=>(await db.query(sql)).rows[0].v;
 assert.equal(await scalar("select laundry_private.assistant_event_time('2026-11-29T23:30:00Z')=laundry_private.assistant_event_time('30/11/2026, 00:30:00') v"),true);
 assert.equal(await scalar("select laundry_private.assistant_event_time('31/02/2026, 12:00:00') is null v"),true);
 assert.equal(await scalar("select has_function_privilege('anon','public.laundry_assistant_work(text,text,text,bigint)','EXECUTE') v"),false);
 await db.exec("select set_config('test.allowed','false',false)");await assert.rejects(report(),/PERMISSION_DENIED/);
 console.log('PASS: actual work, deduplicated garment counts, repeated operations, archived lots, Rome dates, yesterday, phases, invalid filters, permissions');await db.close();
})().catch(e=>{console.error(e);process.exit(1)});
