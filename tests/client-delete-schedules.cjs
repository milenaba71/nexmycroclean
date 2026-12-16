const fs=require('node:fs'),assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');

(async()=>{
 const pg=new PGlite();
 try{
  await pg.exec(`
   create role anon;create role authenticated;create schema laundry_private;
   create table laundry_meta(id boolean primary key,revision bigint);
   insert into laundry_meta values(true,7);
   create table laundry_clients(id text primary key,data jsonb);
   create table laundry_departments(id text primary key,client_id text references laundry_clients(id));
   create table laundry_products(id text primary key,data jsonb);
   create table laundry_lots(id bigint primary key,data jsonb);
   create table laundry_production(id boolean primary key,data jsonb,revision bigint);
   create table laundry_airtable_client_map(client_id text);
   create table laundry_airtable_orders(data jsonb);
   create table laundry_audit(actor_email text,actor_id text,action text,details jsonb);
   create table laundry_private.client_schedules(id uuid primary key,client_id text references laundry_clients(id),data jsonb);
   create table laundry_private.calendar_warehouse_arrivals(appointment_id text,arrival text);
   create function laundry_private.laundry_core(p_actor jsonb,p_action text,p_payload jsonb) returns jsonb language plpgsql as $$
   declare catalog_kind text:=p_payload->>'kind';catalog_id text:=p_payload->>'id';before_data jsonb;catalog_name text;rev bigint;
   begin
    select revision into rev from public.laundry_meta where id for update;
    if rev is distinct from (p_payload->>'revision')::bigint then raise exception 'REVISION_CONFLICT';end if;
    select data into before_data from public.laundry_clients where id=catalog_id;
    catalog_name:=before_data->>'name';
    if catalog_kind='client' and (exists(select 1 from public.laundry_products where data->>'client'=catalog_name) or exists(select 1 from public.laundry_lots where data->>'client'=catalog_name) or exists(select 1 from public.laundry_departments where client_id=catalog_id)) then raise exception 'DELETE_IN_USE';end if;
    delete from public.laundry_clients where id=catalog_id;
    update public.laundry_meta set revision=revision+1 where id;
    return '{}'::jsonb;
   end $$;
  `);
  await pg.exec(fs.readFileSync('sql/client-delete-cleanup.sql','utf8'));
  await pg.exec(fs.readFileSync('supabase/migrations/20261216185217_delete_clients_with_unused_schedules.sql','utf8'));
  const future=(await pg.query("select ((now() at time zone 'Europe/Rome')::date+7)::text as day")).rows[0].day;
  const past=(await pg.query("select ((now() at time zone 'Europe/Rome')::date-7)::text as day")).rows[0].day;
  const rules={A:'00000000-0000-0000-0000-000000000001',B:'00000000-0000-0000-0000-000000000002'};
  const event=(client,date,extra={})=>({
   id:`rec:${rules[client]}:${date}`,clientId:client,recurrenceId:rules[client],sourceDate:date,
   arrival:date+'T08:00',due:date+'T16:00',generatedArrival:date+'T08:00',generatedDue:date+'T16:00',lotId:null,exception:false,...extra,
  });
  const a=event('A',future),b=event('B',future);
  for(const name of ['A','B','EMPTY']){
   await pg.query('insert into laundry_clients values($1,$2)',[name,{name}]);
   if(rules[name])await pg.query("insert into laundry_private.client_schedules values($1,$2,'{}')",[rules[name],name]);
  }
  const calendar=async events=>pg.query('insert into laundry_production values(true,$1,4) on conflict(id) do update set data=excluded.data',[{calendars:events,plan:{stale:false},tasks:[]}]);
  await calendar([a,b]);
  const scalar=async sql=>(await pg.query(sql)).rows[0].value;
  const remove=(id,include=true,revision=7)=>pg.query("select laundry_private.laundry_core($1,'catalog_delete',$2)",
   [{id:'operator',email:'operator@example.test'},{kind:'client',id,revision,include_unused_schedules:include}]);
  await assert.rejects(remove('A',true,6),/REVISION_CONFLICT/);
  await assert.rejects(remove('A',false),/DELETE_CLIENT_SCHEDULES_CONFIRMATION/);
  await pg.exec(`insert into laundry_products values('P1','{"client":"A"}')`);
  await assert.rejects(remove('A'),/DELETE_CLIENT_PRODUCTS/);
  assert.equal(await scalar("select count(*)::int as value from laundry_private.client_schedules where client_id='A'"),1);
  assert.deepEqual(await scalar("select data->'calendars' as value from laundry_production"),[a,b]);
  await pg.exec("delete from laundry_products where id='P1'");
  await pg.query('insert into laundry_private.calendar_warehouse_arrivals values($1,$2)',[a.id,a.arrival]);
  await assert.rejects(remove('A'),/DELETE_CLIENT_PLANNING/);
  await pg.exec('delete from laundry_private.calendar_warehouse_arrivals');
  for(const record of [event('A',past),{...a,exception:true},{...a,due:future+'T14:00'},
   {...a,lotId:23},{id:'manual',clientId:'A',arrival:future+'T08:00',due:future+'T16:00'}]){
   await calendar([record,b]);
   await assert.rejects(remove('A'),/DELETE_CLIENT_PLANNING/);
   assert.deepEqual(await scalar("select data->'calendars' as value from laundry_production"),[record,b]);
  }
  await calendar([a,b]);
  await remove('A');
  assert.equal(await scalar("select count(*)::int as value from laundry_clients where id='A'"),0);
  assert.deepEqual(await scalar("select data->'calendars' as value from laundry_production"),[b]);
  assert.equal(await scalar("select bool_and(revision=5) as value from laundry_production"),true);
  assert.equal(await scalar("select count(*)::int as value from laundry_audit where action='client_schedules_deleted'"),1);
  await remove('EMPTY',false,8);
  assert.equal(await scalar("select count(*)::int as value from laundry_clients"),1);
  console.log('PASS client deletion, revision, explicit schedule cleanup, linked products, historic or changed appointments, check-ins, audit and isolation');
 }finally{await pg.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
