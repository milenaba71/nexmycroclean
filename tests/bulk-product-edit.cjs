const {PGlite}=require(process.env.PGLITE_MODULE||'@electric-sql/pglite');const fs=require('fs'),assert=require('node:assert/strict');
(async()=>{const pg=new PGlite();await pg.exec(`create schema laundry_private;create schema auth;create role anon;create role authenticated;create table laundry_products(id text primary key,data jsonb);create table laundry_meta(id boolean,revision bigint);insert into laundry_meta values(true,1);create table laundry_audit(actor_email text,actor_id text,action text,details jsonb);create table laundry_clients(id text,data jsonb);create table laundry_types(name text,active boolean);create table laundry_sizes(name text,active boolean);create table laundry_colors(name text,active boolean);create table laundry_departments(client_id text,name text,active boolean);create table laundry_lots(data jsonb);create table laundry_private.assets(product_id text);create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;create function laundry_private.require_permission(p text) returns void language plpgsql as $$begin if current_setting('test.denied',true)='yes' then raise exception 'FORBIDDEN';end if;end$$;create function laundry_private.laundry_authenticated(a text,p jsonb) returns jsonb language sql as $$select jsonb_build_object('user',jsonb_build_object('email','test@example.com'),'revision',(select revision from public.laundry_meta))$$;insert into laundry_sizes values('U',true),('M',true);insert into laundry_types values('Camice',true);insert into laundry_colors values('Bianco',true);insert into laundry_clients values('A','{"name":"A"}'),('B','{"name":"B"}');insert into laundry_departments values('A','Reparto A',true),('B','Reparto B',true);`);
await pg.exec(fs.readFileSync('sql/bulk-product-edit.sql','utf8'));
await pg.exec(`
 create table laundry_airtable_orders(id text primary key,data jsonb);
 create table laundry_airtable_client_map(source_id text primary key,client_id text);
 alter table laundry_types add column id text;
 alter table laundry_departments add column id text;
 alter table laundry_sizes add column id text;
 alter table laundry_colors add column id text;
 update laundry_types set id='type-camice';
 update laundry_departments set id='dept-a' where client_id='A';
 update laundry_sizes set id='size-m' where name='M';
 update laundry_colors set id='color-bianco';
 create or replace function laundry_private.require_permission(p text) returns void language plpgsql as $$
 begin
  if current_setting('test.denied',true)='yes' or current_setting('test.denied_cap',true)=p then
   raise exception 'FORBIDDEN';
  end if;
 end $$;
`);
const orderMigration=fs.readFileSync('supabase/migrations/20261026204528_airtable_customer_orders.sql','utf8');
await pg.exec(orderMigration.slice(orderMigration.indexOf('create function laundry_private.check_airtable_product_order()'),orderMigration.lastIndexOf('commit;')));
await pg.exec(fs.readFileSync('supabase/migrations/20261223133625_bulk_product_order_links.sql','utf8'));
const original={id:'one',barcode:'00001',size:'M',type:'Camice',color:'Bianco',client:'A',dept:'Reparto A',wash:9,history:[{action:'test'}],raw:{TAGLIA:'M',NOTE:'Originale','DATA DI CREAZIONE':'01/01/2020'}};
for(const id of ['one','two','three'])await pg.query('insert into laundry_products values($1,$2)',[id,{...original,id}]);
const call=async(ids,patch,rev)=>(await pg.query('select public.laundry_edit_products($1,$2,$3) as result',[ids,patch,rev])).rows[0].result;
let r=await call(['one','two','one'],{size:'U',estimatedBirthDate:'2020-02-29',personalization:'2024-02-29'},1);assert.equal(r.updated_ids.length,2);
let g=(await pg.query("select data from laundry_products where id='one'")).rows[0].data;assert.equal(g.raw['DATA PRESUNTA NASCITA INDUMENTO'],'29/02/2020');assert.equal(g.raw.TAGLIA,'U');assert.equal(g.raw['DATA DI PERSONALIZZAZIONE'],'29/02/2024');assert.equal(g.barcode,'00001');assert.equal(g.wash,9);assert.deepEqual(g.history,original.history);assert.equal(g.raw.NOTE,'Originale');assert.equal(g.raw['DATA DI CREAZIONE'],'01/01/2020');
await assert.rejects(call(['one'],{barcode:'bad'},2),/INVALID_PRODUCT_PATCH/);await assert.rejects(call(['one'],{size:'invalid'},2),/INVALID_CATALOG_VALUE/);await assert.rejects(call(['one'],{estimatedBirthDate:'2025-02-30'},2),/date\/time|out of range/);await assert.rejects(call(['one'],{size:'M'},1),/REVISION_CONFLICT/);
r=await call(['one'],{NOTE:'',estimatedBirthDate:'',personalization:''},2);assert.equal(r.updated_ids.length,1);g=(await pg.query("select data from laundry_products where id='one'")).rows[0].data;assert.equal(g.raw.NOTE,'');assert.equal(g.raw['DATA DI PERSONALIZZAZIONE'],'');assert.equal(g.raw['DATA PRESUNTA NASCITA INDUMENTO'],'');
await pg.exec(`insert into laundry_lots values('{"rows":[{"code":"one","state":"Entrato"}]}');insert into laundry_private.assets values('two');`);
r=await call(['one','two','three','missing'],{client:'B',dept:'Reparto B'},3);assert.deepEqual(r.updated_ids,['three']);assert.equal(r.skipped.length,3);
r=await call(['three'],{client:'B',dept:'Reparto B'},4);assert.deepEqual(r.unchanged_ids,['three']);assert.equal(r.revision,4);
r=await call(['three'],{dept:'Reparto A'},4);assert.equal(r.skipped.length,1);
await pg.exec("select set_config('test.denied','yes',false)");await assert.rejects(call(['three'],{size:'U'},4),/FORBIDDEN/);
console.log('PASS bulk patch, date set/clear, field preservation, revision, permissions, invalid values, open-lot/rental protections, partial results, unchanged rows');

await pg.exec("select set_config('test.denied','no',false)");
const contract={id:'scheduled',number:'4 bis rev',status:'active',start:'2099-01-01',lines:[
 {typeId:'type-camice',deptId:'dept-a',sizeId:'size-m',colorId:'color-bianco',wearer:' JOSÉ   ROSSI '}
]};
const expired={...contract,id:'expired',start:'2001-01-01',end:'2002-01-01'};
const active={...contract,id:'active',number:'N-01',start:'2000-01-01'};
const ambiguous={...active,id:'ambiguous',lines:[...active.lines,...active.lines]};
await pg.query('update laundry_clients set data=$1 where id=$2',
 [{name:'A',rentalContracts:[contract,active,expired,ambiguous]},'A']);
const order={code:'OC-1',customerOrder:'Rif-1',texoCode:'T-01',quantity:50,clients:[{id:'src-A',name:'A'}]};
await pg.query('insert into laundry_airtable_orders values($1,$2)', ['recA',order]);
await pg.query('insert into laundry_airtable_orders values($1,$2)', ['wrongMap',{...order,clients:[{id:'unknown',name:'Non mappato'}]}]);
const rentalProduct={...original,rental:true,name:'Jose\u0301 Rossi'};
const examples={
 'rental-one':rentalProduct,
 'rental-two':rentalProduct,
 'other-client':{...rentalProduct,client:'B'},
 'wrong-size':{...rentalProduct,size:'U'},
 'customer-owned':{...rentalProduct,rental:false},
 'legacy-order':{...original,raw:{'ORDINE CLIENTE / CO':'','RIFERIMENTO ORDINE CLIENTE':'Storico'}},
};
for(const [id,product] of Object.entries(examples))await pg.query('insert into laundry_products values($1,$2)',[id,{...product,id}]);
const readProduct=async id=>(await pg.query('select data from laundry_products where id=$1',[id])).rows[0].data;
const ref={clientId:'A',contractId:'scheduled'};
const both={airtableOrderId:'recA',rentalContract:ref};

for(const permission of ['airtable_manage','masters_manage']){
 await pg.query("select set_config('test.denied_cap',$1,false)",[permission]);
 await assert.rejects(call(['rental-one'],both,4),/FORBIDDEN/);
}
await pg.exec("select set_config('test.denied_cap','',false)");
await assert.rejects(call(['rental-one'],{rentalContract:{clientId:'A',contractId:'expired'}},4),/INVALID_RENTAL_CONTRACT/);
await assert.rejects(call(['rental-one'],{rentalContract:{...ref,extra:true}},4),/INVALID_PRODUCT_PATCH/);
await assert.rejects(call(['rental-one'],{airtableOrderId:true},4),/INVALID_PRODUCT_PATCH/);
await assert.rejects(call(['rental-one'],{airtableOrderId:'inexistent'},4),/INVALID_AIRTABLE_ORDER/);
await assert.rejects(call(['rental-one'],both,3),/REVISION_CONFLICT/);

r=await call(['rental-one','rental-two','other-client','wrong-size','customer-owned'],both,4);
assert.deepEqual(r.updated_ids.sort(),['rental-one','rental-two']);
assert.equal(r.skipped.length,3);
assert.equal(r.revision,5);
g=await readProduct('rental-one');
assert.equal(g.airtableOrderId,'recA');
assert.deepEqual(g.rentalContract,ref);
assert.equal(g.raw['ORDINE CLIENTE / CO'],'OC-1');
assert.equal(g.raw['RIFERIMENTO ORDINE CLIENTE'],'Rif-1');
assert.equal(g.raw['CODICE TEXO'],'T-01');
assert.equal(g.raw['CONTRATTO NOLEGGIO'],'4 bis rev');
assert.equal(g.airtableOrderEvents[0].after,'recA');
assert.deepEqual(g.rentalAssignmentEvents[0].after,ref);
assert.equal(g.rentalAssignmentEvents[0].actorEmail,'test@example.com');
assert.equal(g.rental,true);
assert.equal(g.wash,9);
assert.deepEqual(g.history,original.history);
for(const id of ['other-client','wrong-size','customer-owned']){
 const product=await readProduct(id);
 assert.deepEqual(product,{...examples[id],id});
}
r=await call(['rental-one'],both,5);
assert.deepEqual(r.unchanged_ids,['rental-one']);
assert.deepEqual(await readProduct('rental-one'),g);
r=await call(['rental-one'],{rentalContract:{clientId:'A',contractId:'ambiguous'}},5);
assert.match(r.skipped[0].reason,/sola dotazione/);
r=await call(['other-client'],{airtableOrderId:'recA',NOTE:'Non applicare'},5);
assert.match(r.skipped[0].reason,/altro cliente/);
assert.deepEqual(await readProduct('other-client'),{...examples['other-client'],id:'other-client'});
r=await call(['rental-one'],{airtableOrderId:'wrongMap'},5);
assert.match(r.skipped[0].reason,/da abbinare/);
r=await call(['customer-owned'],{airtableOrderId:'recA'},5);
assert.deepEqual(r.updated_ids,['customer-owned']);
assert.equal((await readProduct('customer-owned')).rental,false);
r=await call(['rental-one'],{rentalContract:{clientId:'A',contractId:'active'}},6);
assert.equal((await readProduct('rental-one')).raw['CONTRATTO NOLEGGIO'],'N-01');
assert.equal(r.revision,7);

r=await call(['rental-one','rental-two','legacy-order'],{airtableOrderId:'',rentalContract:null},7);
assert.equal(r.updated_ids.length,3);
assert.equal(r.revision,8);
g=await readProduct('rental-one');
assert.equal(g.airtableOrderId,null);
assert.equal(g.rentalContract,null);
assert.equal(g.rental,true);
for(const key of ['ORDINE CLIENTE / CO','RIFERIMENTO ORDINE CLIENTE','CODICE TEXO','CONTRATTO NOLEGGIO'])assert.equal(g.raw[key],'');
assert.equal(g.airtableOrderEvents.length,2);
assert.equal(g.airtableOrderEvents[1].after,null);
assert.equal(g.rentalAssignmentEvents.length,3);
assert.equal(g.rentalAssignmentEvents[2].after,null);
assert.equal((await readProduct('legacy-order')).raw['RIFERIMENTO ORDINE CLIENTE'],'');
assert.deepEqual((await pg.query("select data from laundry_airtable_orders where id='recA'")).rows[0].data,order);
r=await call(['rental-one','rental-two','legacy-order'],{airtableOrderId:'',rentalContract:null},8);
assert.equal(r.unchanged_ids.length,3);
assert.equal(r.revision,8);
console.log('PASS bulk Airtable and rental links, valid scheduled/active contracts, stock removal, permissions, customer and allocation guards, atomic skips, revision and retry');
const previousDefinition=(await pg.query("select pg_get_functiondef('laundry_private.edit_selected_products(text[],jsonb,bigint)'::regprocedure) def")).rows[0].def;
await pg.exec(fs.readFileSync('supabase/migrations/20261224091211_bulk_product_lot_field.sql','utf8'));
const previousProducts=await Promise.all(['one','two','three'].map(readProduct));
const workflow=(await pg.query('select data from laundry_lots')).rows;
r=await call(['one','two'],{LOTTO:'0007-A'},8);
assert.deepEqual(r.updated_ids.sort(),['one','two']);
for(const [i,id] of ['one','two'].entries()){
 assert.deepEqual(await readProduct(id),{...previousProducts[i],raw:{...previousProducts[i].raw,LOTTO:'0007-A'}});
}
assert.deepEqual(await readProduct('three'),previousProducts[2]);
assert.deepEqual((await pg.query('select data from laundry_lots')).rows,workflow);
assert.equal((await pg.query("select count(*)::int n from laundry_audit where action='product_bulk_edit' and details->'patch'->>'LOTTO'='0007-A'")).rows[0].n,2);
assert.deepEqual((await call(['one','two'],{LOTTO:'0007-A'},9)).unchanged_ids.sort(),['one','two']);
await assert.rejects(call(['one'],{LOTTO:7},9),/INVALID_PRODUCT_PATCH/);
await assert.rejects(call(['one'],{LOTTO:'x'.repeat(151)},9),/INVALID_PRODUCT_PATCH/);
await assert.rejects(call(['one'],{LOTTO:'Altro'},8),/REVISION_CONFLICT/);
await pg.exec("select set_config('test.denied_cap','products_manage',false)");
await assert.rejects(call(['one'],{LOTTO:'Altro'},9),/FORBIDDEN/);
await pg.exec("select set_config('test.denied_cap','',false)");
r=await call(['one'],{LOTTO:''},9);
assert.equal((await readProduct('one')).raw.LOTTO,'');
assert.equal((await readProduct('two')).raw.LOTTO,'0007-A');
await pg.exec(previousDefinition);
await assert.rejects(call(['one'],{LOTTO:'Altro'},10),/INVALID_PRODUCT_PATCH/);
console.log('PASS bulk product lot set, clear, audit, permission, revision, production membership and rollback');
await pg.close();})().catch(e=>{console.error(e);process.exit(1)});
