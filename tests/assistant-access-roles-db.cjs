const fs=require('fs'),assert=require('node:assert/strict');
const {PGlite}=require(process.env.PGLITE_PATH||'@electric-sql/pglite');
(async()=>{
 const db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create schema auth;create schema laundry_private;
 create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
 create table auth.users(id uuid,email text);
 insert into auth.users values(auth.uid(),'test@example.test');
 create table public.laundry_members(email text primary key,name text,role text,active boolean);
 insert into public.laundry_members values('test@example.test','Test','operator',true);
 create table laundry_private.user_permissions(email text,profile text,permissions jsonb,revision bigint default 1,updated_at timestamptz,primary key(email));
 insert into laundry_private.user_permissions values('test@example.test','operator','{"products_manage":true,"lots_work":true}',1,now());
 create table laundry_private.laundry_super_admin(email text);
 create table public.laundry_meta(id boolean,revision bigint);insert into laundry_meta values(true,1);
 create table public.laundry_products(id text,data jsonb);create table public.laundry_lots(id bigint,data jsonb);
 create table public.laundry_audit(actor_email text,actor_id text,action text,details jsonb);
 create table laundry_private.assistant_daily_usage(user_id uuid,usage_day date,used integer,primary key(user_id,usage_day));
 create function laundry_private.laundry_authenticated(a text,p jsonb) returns jsonb language plpgsql as $$
 begin
 if a='save' then update public.laundry_lots set data=p#>'{changes,lots,0}' where id=(p#>>'{changes,lots,0,id}')::bigint;update public.laundry_meta set revision=revision+1;end if;
 return jsonb_build_object('user',jsonb_build_object('email','test@example.test','name','Test','role',(select role from public.laundry_members where email='test@example.test'))||laundry_private.permission_set('test@example.test'));
 end $$;
 create function laundry_private.product_save_authenticated(p jsonb) returns jsonb language plpgsql as $$begin
 update public.laundry_products set data=(p->'product')||jsonb_build_object('id',p->>'original_id') where id=p->>'original_id';update public.laundry_meta set revision=revision+1;return '{}';end $$;`);
 await db.exec(fs.readFileSync(process.env.ASSISTANT_ORIGINAL_SQL||'tests/fixtures/assistant-permission-baseline.sql','utf8'));
 await db.exec(fs.readFileSync('supabase/migrations/20261120164102_assistant_edit_permission.sql','utf8'));
 await db.exec(`create function laundry_private.assistant_work(text,text,text,bigint) returns jsonb language plpgsql as $$begin perform laundry_private.laundry_authenticated('version','{}');perform laundry_private.require_permission('assistant_edit');return '{}';end$$;`);
 await db.exec(fs.readFileSync('supabase/migrations/20261126164725_assistant_knowledge_memory.sql','utf8'));
 await db.exec(fs.readFileSync('sql/assistant-access-roles.sql','utf8'));
 await db.exec(fs.readFileSync('sql/assistant-unlimited-questions.sql','utf8'));
 await db.exec("insert into laundry_private.assistant_daily_usage values(auth.uid(),current_date,10)");
 const scalar=async sql=>(await db.query(sql)).rows[0].v;
 const knowledge=async(a,p={})=>(await db.query('select public.laundry_assistant_knowledge($1,$2) v',[a,JSON.stringify(p)])).rows[0].v;
 const rule={id:'00000000-0000-0000-0000-000000000022',revision:0,title:'Istruzione approvata',body:'Verificare il codice del capo prima di registrare il lavoro.',approved:true};
 for(const role of ['operator','viewer','admin']){
  await db.query('update laundry_members set role=$1',[role]);
  await db.query('update laundry_private.user_permissions set profile=$1,permissions=$2',[role,JSON.stringify({assistant_train:false,assistant_edit:false})]);
  assert.equal((await knowledge('status')).canTrain,false);
  assert.equal((await scalar('select public.laundry_assistant_quota(false) v')).allowed,true);
  for(let question=0;question<25;question++){
   const quota=await scalar('select public.laundry_assistant_quota(true) v');
   assert.equal(quota.allowed,true,'questions beyond ten remain available for '+role);
   assert.equal(quota.remaining,null);assert.equal(quota.unlimited,true);assert.equal(quota.canEdit,false);
  }
  assert.equal(await scalar('select used v from laundry_private.assistant_daily_usage'),10,'historical usage is preserved');
  assert.deepEqual(await scalar("select laundry_private.assistant_work('','today','all',null) v"),{});
  await assert.rejects(knowledge('save',rule),/TRAINING_PERMISSION_REQUIRED/);
 }
 await db.exec(`update laundry_private.user_permissions set permissions='{"assistant_train":true,"assistant_edit":false}'`);
 assert.equal((await knowledge('status')).canTrain,true);await knowledge('save',rule);
 await assert.rejects(db.query("select laundry_private.require_permission('assistant_edit')"),/PERMISSION_DENIED/);
 await db.exec("update laundry_members set role='operator'");assert.equal((await knowledge('status')).canTrain,false);
 await assert.rejects(knowledge('archive',{id:rule.id,revision:1}),/TRAINING_PERMISSION_REQUIRED/);
 await db.exec("update laundry_members set role='admin';insert into laundry_private.laundry_super_admin values ('test@example.test');insert into laundry_members values('other@example.test','Other','admin',true)");
 const caps=await scalar("select laundry_private.permission_set('test@example.test')->'permissions' v");
 await db.query("select laundry_private.permissions_control('save',$1)",[JSON.stringify({email:'other@example.test',profile:'admin',permissions:caps,revision:0})]);
 assert.equal(await scalar("select laundry_private.permission_set('other@example.test')#>'{permissions,assistant_train}' v"),true);
 await assert.rejects(db.query("select laundry_private.permissions_control('save',$1)",[JSON.stringify({email:'other@example.test',profile:'operator',permissions:{...caps,planning_delete:false,production_type_delete:false,products_delete:false},revision:1})]),/ROLE_PERMISSION_LIMIT/);
 const def=await scalar("select pg_get_functiondef('laundry_private.assistant_edit(text,jsonb)'::regprocedure) v");assert(def.includes("require_permission('assistant_edit')"));
 assert.equal(await scalar("select has_function_privilege('anon','public.laundry_assistant_knowledge(text,jsonb)','execute') v"),false);
 assert.equal(await scalar("select has_function_privilege('anon','public.laundry_assistant_quota(boolean)','execute') v"),false);
 await db.exec('create or replace function auth.uid() returns uuid language sql as $$select null::uuid$$');
 await assert.rejects(db.query('select public.laundry_assistant_quota(true)'),/FORBIDDEN/);
 console.log('PASS unlimited questions beyond ten for all roles; missing session denied; historical usage retained; all roles read/chat; admin opt-in training; operator cannot train; super controls grants; edit permission preserved; anonymous denied');await db.close();
})().catch(e=>{console.error(e);process.exit(1)});
