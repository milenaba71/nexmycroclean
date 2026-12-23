CREATE OR REPLACE FUNCTION public.laundry_return_discard(p_lot bigint, p_code text, p_confirm_customer boolean, p_revision bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 who jsonb;
 rev bigint;
 l jsonb;
 r jsonb;
 idx integer;
 garment jsonb;
 stamp timestamptz;
 ev jsonb;
 cart public.laundry_wash_batches;
 remaining_codes text[];
 cart_state text;
begin
 who:=laundry_private.laundry_authenticated('version','{}')->'user';
 perform laundry_private.require_permission('lots_work');

 select revision into strict rev from public.laundry_meta where id for update;
 if p_revision is distinct from rev then raise exception 'REVISION_CONFLICT';end if;
 select data into l from public.laundry_lots where id=p_lot for update;
 if l is null or l->>'archived'='true' or l->>'status' in ('closed','Chiuso')
  then raise exception 'DISCARD_RETURN_UNAVAILABLE';end if;

 select value,ordinality-1 into r,idx from jsonb_array_elements(l->'rows') with ordinality
 where value->>'code'=p_code;
 if r->>'state'='Uscito' then
  return jsonb_build_object('lot',l,'products','[]'::jsonb,'baseRevision',rev,'revision',rev,'alreadyReturned',true);
 end if;
 if r is null or r->>'state' not in ('Entrato','In lavorazione')
  then raise exception 'DISCARD_RETURN_UNAVAILABLE';end if;
 if r->>'held'='true' then raise exception 'LOT_ITEM_HELD';end if;

 select data into garment from public.laundry_products where id=p_code for update;
 if garment is null or laundry_private.tag_lookup(p_code)->>'id' is distinct from p_code
  or exists(select 1 from laundry_private.assets where product_id=p_code and state in ('retired','bought_out','reconditioning','stock'))
  or garment#>>'{custody,status}' in ('returned','missing')
  or upper(coalesce(garment#>>'{raw,RESO}','')) in ('SI','SÌ','TRUE','1')
  or upper(coalesce(garment#>>'{raw,SMARRITO}','')) in ('SI','SÌ','TRUE','1')
  then raise exception 'DISCARD_RETURN_UNAVAILABLE';end if;
 if garment->>'client' is distinct from l->>'client' then raise exception 'LOT_PRODUCT_CLIENT_MISMATCH';end if;
 if coalesce(garment->'rental','null'::jsonb) not in ('false'::jsonb,'null'::jsonb)
  then raise exception 'DISCARD_RETURN_UNAVAILABLE';end if;
 if not (r @> '{"discard":true}' or r @> '{"discardForReturn":true}'
  or upper(coalesce(garment#>>'{raw,SCARTO}','')) in ('SI','SÌ','TRUE','1')
  or (coalesce((garment->>'max')::int,80)>0 and coalesce((garment->>'wash')::int,0)>=coalesce((garment->>'max')::int,80)))
  then raise exception 'DISCARD_RETURN_UNAVAILABLE';end if;

 stamp:=clock_timestamp();

 -- A discard can be taken out of an unstarted cart for physical return.
 -- Leave the active wash and drying guards in force for all other carts.
 select b.* into cart
 from public.laundry_wash_items item
 join public.laundry_wash_batches b on b.id=item.batch_id
 where item.lot_id=p_lot and item.code=p_code and b.state in ('gathering','ready')
 for update of b;

 if found then
  if cart.lot_id is distinct from p_lot or cart.archived_at is not null
   or cart.started_at is not null or cart.load_group_id is not null
   or r->>'state'<>'Entrato' or r->>'washed'='true' or r->>'completed'='true'
   or nullif(r->>'foldedAt','') is not null
   or exists(select from public.laundry_dry_cycles c where c.wash_batch_id=cart.id)
   or exists(select from public.laundry_wash_items other where other.batch_id=cart.id and other.lot_id<>p_lot)
  then raise exception 'WASH_BATCH_IN_PROGRESS';end if;

  if exists(
   select from public.laundry_production pr
   cross join lateral jsonb_array_elements(pr.data->'tasks') t
   cross join lateral jsonb_array_elements(t->'items') i
   where i->>'lotId'=p_lot::text and i->>'code'=p_code and coalesce(t->>'status','') not in ('cancelled','completed')
  ) then raise exception 'PRODUCT_IN_PRODUCTION_PLAN';end if;

  delete from public.laundry_wash_items where lot_id=p_lot and code=p_code and batch_id=cart.id;
  select coalesce(array_agg(code),array[]::text[]) into remaining_codes
  from public.laundry_wash_items where batch_id=cart.id;
  cart_state:=case when cardinality(remaining_codes)>=cart.capacity then 'ready' else 'gathering' end;

  update public.laundry_wash_batches
  set state=cart_state,
   archived_at=case when cardinality(remaining_codes)=0 then stamp else archived_at end,
   events=coalesce(events,'[]')||jsonb_build_array(jsonb_build_object(
    'action','discard_return_detached','at',stamp,'actor',who->>'email','code',p_code))
  where id=cart.id;

  if cart_state<>cart.state and cardinality(remaining_codes)>0 then
   l:=jsonb_set(l,'{rows}',(
    select jsonb_agg(case when item->>'code'=any(remaining_codes)
     then item||jsonb_build_object('washBatchState',cart_state) else item end order by position)
    from jsonb_array_elements(l->'rows') with ordinality as rows(item,position)
   ));
  end if;
  r:=r-array['washBatchId','washBatchState','washProgramId','washProgramName','requiresDrying','dryState','dryCycleId'];
 end if;

 ev:=jsonb_build_object('action','Uscita · Scarto uscito','code',p_code,
  'lotId',p_lot,'at',stamp,'time',to_char(stamp at time zone 'Europe/Rome','DD/MM/YYYY, HH24:MI:SS'),
  'actor',who->>'name','actorEmail',who->>'email','source','discard_return');
 if remaining_codes is not null then ev:=ev||jsonb_build_object('previousWashBatchId',cart.id);end if;
 l:=jsonb_set(l,array['rows',idx::text],r||jsonb_build_object(
  'state','Uscito','discard',true,'discardForReturn',true,'discardReturnedAt',stamp));
 l:=jsonb_set(l,'{events}',coalesce(l->'events','[]')||jsonb_build_array(ev));

 perform set_config('laundry.discard_return',jsonb_build_array(p_lot,p_code)::text,true);
 update public.laundry_lots set data=l where id=p_lot;
 perform set_config('laundry.discard_return','',true);
 update public.laundry_products
 set data=jsonb_set(data,'{history}',coalesce(data->'history','[]')||jsonb_build_array(ev||
  jsonb_build_object('lot','L.'||lpad(p_lot::text,greatest(6,length(p_lot::text)),'0')||'-2026')))
 where id=p_code returning data into garment;
 insert into public.laundry_audit(actor_email,actor_id,action,details)
 values(who->>'email',auth.uid()::text,'discard_return',jsonb_build_object(
  'lotId',p_lot,'code',p_code,
  'ownershipConfirmed',p_confirm_customer is true and coalesce(garment->'rental','null')='null'::jsonb,
  'removedFromCart',case when remaining_codes is not null then cart.id end));
 update public.laundry_meta set revision=revision+1 where id;
 select data into l from public.laundry_lots where id=p_lot;
 return jsonb_build_object('lot',l,'products',jsonb_build_array(garment),'baseRevision',rev,'revision',rev+1);
end
$function$;
