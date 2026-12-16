const assert=require('node:assert/strict');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');

(async()=>{
 const pg=new PGlite();
 try{
  await pg.exec(`
   create schema auth;
   create schema laundry_private;
   create table public.laundry_meta (id boolean primary key, revision bigint not null);
   insert into public.laundry_meta values (true, 0);
   create table public.test_garments (id text primary key, state text);
   create table laundry_private.asset_requests (id uuid primary key, response jsonb not null, actor text not null);
   create function auth.uid() returns uuid language sql as
     $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;
   create function laundry_private.require_permission(text) returns void language plpgsql as $$
   begin
     if current_setting('test.can_manage', true) = 'no' then raise exception 'PERMISSION_DENIED'; end if;
   end $$;
   create function laundry_private.laundry_authenticated(text,jsonb) returns jsonb language sql as
     $$ select '{"user":{"email":"operator@example.invalid"}}'::jsonb $$;
   create function laundry_private.product_save_core(jsonb,jsonb) returns jsonb language plpgsql as $$
   declare r bigint; code text;
   begin
     select revision into r from public.laundry_meta where id for update;
     if ($2->>'revision')::bigint is distinct from r then raise exception 'REVISION_CONFLICT'; end if;
     code := coalesce(nullif($2#>>'{product,id}', ''), 'AUTO' || (r+1));
     insert into public.test_garments values (code, null);
     update public.laundry_meta set revision = revision + 1 where id returning revision into r;
     return jsonb_build_object('saved_id', code, 'saved_code', code, 'revision', r);
   end $$;
   create function laundry_private.asset_control(text,jsonb) returns jsonb language plpgsql as $$
   declare r bigint;
   begin
     if $1 <> 'configure' or $2->>'state' <> 'stock' then raise exception 'INVALID_ACTION'; end if;
     if current_setting('test.fail_stock', true) = 'yes' then raise exception 'STOCK_FAILED'; end if;
     select revision into r from public.laundry_meta where id for update;
     if ($2->>'revision')::bigint is distinct from r then raise exception 'REVISION_CONFLICT'; end if;
     update public.test_garments set state = 'stock' where id = $2->>'productId';
     if not found then raise exception 'PRODUCT_NOT_CREATED'; end if;
     update public.laundry_meta set revision = revision + 1 where id returning revision into r;
     insert into laundry_private.asset_requests values
       (($2->>'requestId')::uuid, jsonb_build_object('revision', r), 'operator@example.invalid');
     return jsonb_build_object('revision', r);
   end $$;
   create function laundry_private.laundry_core(jsonb,text,jsonb) returns jsonb language sql as
     $$ select jsonb_build_object('revision', revision) from public.laundry_meta where id $$;
  `);
  await pg.exec(fs.readFileSync('supabase/migrations/20261216120859_create_product_in_replacement_stock.sql','utf8'));
  const save=async payload=>(await pg.query('select laundry_private.product_save_authenticated($1) as result',[payload])).rows[0].result;
  const list=async()=>(await pg.query('select * from public.test_garments order by id')).rows;
  const automatic={revision:0,product:{id:''},stock_request_id:'00000000-0000-0000-0000-000000000010'};

  await pg.exec("set test.fail_stock = 'yes'");
  await assert.rejects(save(automatic),/STOCK_FAILED/);
  assert.deepEqual(await list(),[],'Stock failure rolls back product creation');
  await pg.exec("set test.fail_stock = 'no'");

  const created=await save(automatic);
  assert.deepEqual(created,{revision:2,saved_id:'AUTO1',saved_code:'AUTO1'});
  assert.deepEqual(await save(automatic),created,'A retry cannot create a second automatic barcode');
  assert.deepEqual(await list(),[{id:'AUTO1',state:'stock'}]);

  const normal=await save({revision:2,product:{id:'ORDINARY'}});
  assert.equal(normal.saved_id,'ORDINARY');
  assert.deepEqual(await list(),[{id:'AUTO1',state:'stock'},{id:'ORDINARY',state:null}]);
  await assert.rejects(save({...automatic,original_id:'ORDINARY'}),/STOCK_REQUIRES_NEW_PRODUCT/);
  await pg.exec("set test.can_manage = 'no'");
  await assert.rejects(save(automatic),/PERMISSION_DENIED/);
  console.log('PASS atomic stock creation, rollback, automatic barcode retry, unchanged normal save and permission guard');
 } finally{await pg.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
