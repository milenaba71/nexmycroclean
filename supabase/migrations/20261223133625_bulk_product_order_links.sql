-- Match the existing single-card assignment history without changing ownership.
create function laundry_private.bulk_product_rental_scope(g jsonb) returns jsonb
language sql immutable set search_path='' as $$
 select jsonb_build_object('client',coalesce(g->>'client',''),'rental',g->'rental',
  'type',coalesce(g->>'type',''),'dept',coalesce(g->>'dept',''),'wearer',coalesce(g->>'name',''),
  'size',coalesce(g->>'size',''),'color',coalesce(g->>'color',''));
$$;
revoke all on function laundry_private.bulk_product_rental_scope(jsonb) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION laundry_private.edit_selected_products(p_ids text[], p_patch jsonb, p_revision bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 who jsonb;
 rev bigint;
 pid text;
 g jsonb;
 next_product jsonb;
 field_key text;
 field_value text;
 raw_key text;
 effective_client text;
 reason text;
 updated text[]:='{}';
 unchanged text[]:='{}';
 skipped jsonb:='[]';
 order_id text;
 order_data jsonb;
 contract_ref jsonb;
 contract_data jsonb;
 contract_client text;
 contract_number text;
 today text:=to_char(now() at time zone 'Europe/Rome','YYYY-MM-DD');
 previous_scope jsonb;
 next_scope jsonb;
 stamp timestamptz;

begin
 who:=laundry_private.laundry_authenticated('version','{}')->'user';
 perform laundry_private.require_permission('products_manage');
 if coalesce(cardinality(p_ids),0) not between 1 and 500 or array_position(p_ids,null) is not null then raise exception 'INVALID_SELECTION';end if;
 if jsonb_typeof(p_patch) is distinct from 'object' or p_patch='{}'::jsonb or octet_length(p_patch::text)>20000 then raise exception 'INVALID_PRODUCT_PATCH';end if;
 select revision into rev from public.laundry_meta where id for update;
 if p_revision is distinct from rev then raise exception 'REVISION_CONFLICT';end if;
 if p_patch ? 'airtableOrderId' then
  perform laundry_private.require_permission('airtable_manage');
  if jsonb_typeof(p_patch->'airtableOrderId') is distinct from 'string' or length(p_patch->>'airtableOrderId')>150
  then raise exception 'INVALID_PRODUCT_PATCH';end if;
  order_id:=nullif(p_patch->>'airtableOrderId','');
  if order_id is not null then
   select data into order_data from public.laundry_airtable_orders where id=order_id for share;
   if order_data is null then raise exception 'INVALID_AIRTABLE_ORDER';end if;
  end if;
 end if;

 if p_patch ? 'rentalContract' then
  perform laundry_private.require_permission('masters_manage');
  contract_ref:=p_patch->'rentalContract';
  if contract_ref<>'null'::jsonb then
   if jsonb_typeof(contract_ref) is distinct from 'object'
    or (contract_ref-'clientId'-'contractId')<>'{}'::jsonb
    or jsonb_typeof(contract_ref->'clientId') is distinct from 'string'
    or jsonb_typeof(contract_ref->'contractId') is distinct from 'string'
    or length(contract_ref->>'clientId') not between 1 and 150
    or length(contract_ref->>'contractId') not between 1 and 150
   then raise exception 'INVALID_PRODUCT_PATCH';end if;

   select customer.data->>'name',k into contract_client,contract_data
   from public.laundry_clients customer
   cross join lateral jsonb_array_elements(case when jsonb_typeof(customer.data->'rentalContracts')='array'
    then customer.data->'rentalContracts' else '[]' end) k
   where customer.id=contract_ref->>'clientId' and customer.data->>'active' is distinct from 'false'
    and k->>'id'=contract_ref->>'contractId' and k->>'status'='active'
    and (nullif(k->>'end','') is null or k->>'end'>=greatest(today,k->>'start'))
   for share of customer;
   if contract_data is null then raise exception 'INVALID_RENTAL_CONTRACT';end if;
   contract_number:=coalesce(contract_data->>'number','');
  end if;
 end if;

 for field_key,field_value in select key,value#>>'{}' from jsonb_each(p_patch-'airtableOrderId'-'rentalContract') loop
  if field_key not in ('type','size','color','client','dept','name','ARMADIO','POSIZIONE','ESTERNA','NOTE','estimatedBirthDate','personalization') or jsonb_typeof(p_patch->field_key)<>'string' or length(field_value)>(case when field_key='NOTE' then 5000 else 150 end) then raise exception 'INVALID_PRODUCT_PATCH';end if;
  if field_key in ('type','size','color','client') and btrim(field_value)='' then raise exception 'INVALID_CATALOG_VALUE';end if;
  if field_key in ('estimatedBirthDate','personalization') and field_value<>'' then
   if field_value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception '%',case when field_key='personalization' then 'INVALID_PERSONALIZATION_DATE' else 'INVALID_BIRTH_DATE' end;end if;
   perform field_value::date;
  end if;
  if field_key='type' and not exists(select 1 from public.laundry_types where name=field_value and active) then raise exception 'INVALID_CATALOG_VALUE';end if;
  if field_key='size' and not exists(select 1 from public.laundry_sizes where name=field_value and active) then raise exception 'INVALID_CATALOG_VALUE';end if;
  if field_key='color' and not exists(select 1 from public.laundry_colors where name=field_value and active) then raise exception 'INVALID_CATALOG_VALUE';end if;
  if field_key='client' and not exists(select 1 from public.laundry_clients where data->>'name'=field_value and coalesce((data->>'active')::boolean,true)) then raise exception 'INVALID_CLIENT';end if;
 end loop;
 for pid in select distinct unnest(p_ids) loop
  select data into g from public.laundry_products where id=pid for update;
  reason:=null;
  if g is null then skipped:=skipped||jsonb_build_array(jsonb_build_object('id',pid,'reason','Prodotto non più presente'));continue;end if;
  next_product:=g;
  for field_key,field_value in select key,value#>>'{}' from jsonb_each(p_patch-'airtableOrderId'-'rentalContract') loop
   raw_key:=case field_key when 'type' then 'TIPO' when 'size' then 'TAGLIA' when 'color' then 'COLORE' when 'client' then 'AZIENDA' when 'dept' then 'REPARTO' when 'name' then 'NOME E COGNOME' when 'estimatedBirthDate' then 'DATA PRESUNTA NASCITA INDUMENTO' when 'personalization' then 'DATA DI PERSONALIZZAZIONE' else field_key end;
   if field_key in ('type','size','color','client','dept','name') then next_product:=jsonb_set(next_product,array[field_key],to_jsonb(field_value));end if;
   if field_key in ('estimatedBirthDate','personalization') and field_value<>'' then field_value:=to_char(field_value::date,'DD/MM/YYYY');end if;
   next_product:=jsonb_set(next_product,'{raw}',coalesce(next_product->'raw','{}')||jsonb_build_object(raw_key,field_value));
  end loop;
  if next_product=g and not (p_patch ?| array['airtableOrderId','rentalContract']) then
   unchanged:=array_append(unchanged,pid);continue;
  end if;
  effective_client:=next_product->>'client';
  if effective_client is distinct from g->>'client' then
   if exists(select 1 from public.laundry_lots l cross join lateral jsonb_array_elements(l.data->'rows') r where r->>'code'=pid and r->>'state' not in ('Uscito','Dismesso')) then reason:='Cambio cliente bloccato: prodotto in un lotto aperto';
   elsif nullif(g->'rentalContract','null'::jsonb) is not null or nullif(g->>'airtableOrderId','') is not null or exists(select 1 from laundry_private.assets where product_id=pid) then reason:='Cambio cliente bloccato: noleggio, cespite o ordine collegato';end if;
  end if;
  if reason is null and (p_patch ? 'client' or p_patch ? 'dept') and coalesce(next_product->>'dept','')<>'' and not exists(select 1 from public.laundry_departments d join public.laundry_clients c on c.id=d.client_id where c.data->>'name'=effective_client and d.name=next_product->>'dept' and d.active) then reason:='Reparto non disponibile per il cliente: scegli un reparto compatibile oppure svuotalo';end if;
  if reason is null and contract_data is not null then
   if next_product->'rental' is distinct from 'true'::jsonb then
    reason:='Il prodotto deve essere già a noleggio';
   elsif effective_client is distinct from contract_client then
    reason:='Il contratto di noleggio appartiene a un altro cliente';
   elsif (select count(*)
     from jsonb_array_elements(case when jsonb_typeof(contract_data->'lines')='array'
      then contract_data->'lines' else '[]' end) line
     left join public.laundry_types t on t.id=line->>'typeId'
     left join public.laundry_departments d on d.id=line->>'deptId'
     left join public.laundry_sizes s on s.id=line->>'sizeId'
     left join public.laundry_colors c on c.id=line->>'colorId'
     where not exists(
      select from (values
       (next_product->>'type',coalesce(t.name,line->>'typeName','')),
       (next_product->>'dept',case when nullif(line->>'deptId','') is not null then coalesce(d.name,line->>'deptName','') end),
       (next_product->>'name',nullif(line->>'wearer','')),
       (next_product->>'size',case when nullif(line->>'sizeId','') is not null then coalesce(s.name,line->>'sizeName','') end),
       (next_product->>'color',case when nullif(line->>'colorId','') is not null then coalesce(c.name,line->>'colorName','') end)
      ) as scope(actual,expected)
      where expected is not null and
       lower(btrim(regexp_replace(normalize(coalesce(actual,''),NFC),'[[:space:]]+',' ','g'))) <>
       lower(btrim(regexp_replace(normalize(expected,NFC),'[[:space:]]+',' ','g')))
     ))<>1 then
    reason:='Il prodotto deve corrispondere a una sola dotazione del contratto';
   end if;
  end if;
  if reason is not null then
   skipped:=skipped||jsonb_build_array(jsonb_build_object('id',pid,'reason',reason));continue;
  end if;

  stamp:=clock_timestamp();
  if p_patch ? 'airtableOrderId' then
   if nullif(g->>'airtableOrderId','') is distinct from order_id then
    next_product:=next_product||jsonb_build_object('airtableOrderId',order_id,
     'airtableOrderEvents',coalesce(nullif(g->'airtableOrderEvents','null'),'[]')||jsonb_build_array(
      jsonb_build_object('at',stamp,'actor',who->>'name','actorEmail',who->>'email',
       'before',nullif(g->>'airtableOrderId',''),'after',order_id,'code',coalesce(order_data->>'code',''),'client',effective_client)));
   end if;
   -- Clear stale imported references on explicit removal; keep ordinary records untouched.
   if order_id is not null or nullif(g->>'airtableOrderId','') is not null
    or coalesce(nullif(g#>>'{raw,ORDINE CLIENTE / CO}',''),
                nullif(g#>>'{raw,RIFERIMENTO ORDINE CLIENTE}',''),
                nullif(g#>>'{raw,CODICE TEXO}','')) is not null
   then
    next_product:=jsonb_set(next_product,'{raw}',coalesce(nullif(next_product->'raw','null'),'{}')||jsonb_build_object(
     'ORDINE CLIENTE / CO',coalesce(order_data->>'code',''),
     'RIFERIMENTO ORDINE CLIENTE',coalesce(order_data->>'customerOrder',''),
     'CODICE TEXO',coalesce(order_data->>'texoCode','')));
   end if;
  end if;

  if contract_ref is not null and (next_product->'rental'='true'::jsonb or nullif(g->'rentalContract','null') is not null
   or nullif(g#>>'{raw,CONTRATTO NOLEGGIO}','') is not null) then
   previous_scope:=laundry_private.bulk_product_rental_scope(g);
   next_scope:=laundry_private.bulk_product_rental_scope(next_product);
   if g->'rentalContract' is distinct from contract_ref or previous_scope<>next_scope then
    next_product:=next_product||jsonb_build_object('rentalContract',contract_ref,
     'rentalAssignmentEvents',coalesce(nullif(g->'rentalAssignmentEvents','null'),'[]')||jsonb_build_array(
      jsonb_build_object('at',stamp,'actor',who->>'name','actorEmail',who->>'email',
       'action',case when contract_data is null and next_product->'rental'='true'::jsonb then 'Associazione al contratto rimossa · scorta'
                when contract_data is null then 'Associazione al contratto rimossa'
                else 'Prodotto associato alla dotazione del contratto '||coalesce(nullif(contract_number,''),contract_ref->>'contractId') end,
       'before',coalesce(g->'rentalContract','"legacy"'),'after',contract_ref,
       'contractNumber',coalesce(contract_number,''),'beforeScope',previous_scope,'scope',next_scope)));
   end if;
   next_product:=jsonb_set(next_product,'{raw}',coalesce(nullif(next_product->'raw','null'),'{}')||
    jsonb_build_object('CONTRATTO NOLEGGIO',coalesce(contract_number,'')));
  end if;

  if next_product=g then unchanged:=array_append(unchanged,pid);continue;end if;
  begin
   update public.laundry_products set data=next_product where id=pid;
  exception when raise_exception then
   -- Keep the same authoritative checks as the single product card.
   if not (p_patch ? 'airtableOrderId') then raise;end if;
   reason:=case sqlerrm
    when 'INVALID_AIRTABLE_ORDER' then 'Ordine CO non più disponibile'
    when 'INVALID_AIRTABLE_CLIENT' then 'Cliente del prodotto non disponibile'
    when 'AIRTABLE_CLIENT_MAPPING_REQUIRED' then 'Cliente del CO da abbinare in Airtable'
    when 'AIRTABLE_ORDER_CLIENT_MISMATCH' then 'Il CO Airtable appartiene a un altro cliente'
    else null end;
   if reason is null then raise;end if;
   skipped:=skipped||jsonb_build_array(jsonb_build_object('id',pid,'reason',reason));continue;
  end;
  insert into public.laundry_audit(actor_email,actor_id,action,details) values(who->>'email',auth.uid()::text,'product_bulk_edit',jsonb_build_object('id',pid,'patch',p_patch,'previous',g));
  updated:=array_append(updated,pid);
 end loop;
 if cardinality(updated)>0 then update public.laundry_meta set revision=revision+1 where id;end if;
 perform set_config('laundry.compact_snapshot','on',true);
 perform set_config('laundry.product_ids','[]',true);
 perform set_config('laundry.product_scope','',true);
 return laundry_private.laundry_authenticated('snapshot','{}')||jsonb_build_object('updated_ids',to_jsonb(updated),'unchanged_ids',to_jsonb(unchanged),'skipped',skipped);
end $function$;
