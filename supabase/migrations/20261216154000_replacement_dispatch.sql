-- A replacement has its own product ID. The tag is only its current scan key.
create function laundry_private.replacement_entry(lid bigint, original text, successor text, client_name text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare tag text; processing text;
begin
 select p.data->>'barcode' into strict tag from public.laundry_products p
 join laundry_private.assets a on a.product_id=p.id and a.state='in_service'
 join laundry_private.tag_assignments t on t.product_id=p.id and t.released_at is null
 where p.id=successor and p.data->>'client'=client_name and p.data->>'replaces'=original
 and lower(p.data->>'barcode')=t.tag_code
 and exists(select from laundry_private.tag_assignments oldtag where oldtag.product_id=original
   and oldtag.released_at is not null and oldtag.tag_code=t.tag_code);
 if exists(select from public.laundry_lots l,jsonb_array_elements(l.data->'rows') i where
  i->>'code'=successor and (l.id=lid or i->>'state' not in ('Uscito','Dismesso')))
 then raise exception 'REPLACEMENT_ALREADY_IN_LOT';end if;
 select data->>'name' into strict processing from public.laundry_processing
 where id='P008' and data->>'wash'='false' and data->>'active' is distinct from 'false';
 return jsonb_build_object('code',successor,'state','Entrato','substituteFor',original,'substituteTag',tag,
  'substituteLot',lid,'processingId','P008','processingName',processing,'washRequired',false,
  'washed',false,'completed',false,'repair',false,'rewash',false,'relabel',false,'discard',false,
  'verify',false,'replacement',false,'notes','');
end $$;
revoke all on function laundry_private.replacement_entry(bigint,text,text,text) from public,anon,authenticated;

create function laundry_private.track_replacement_lot() returns trigger
language plpgsql security definer set search_path='' as $$
declare item jsonb; prior jsonb; successor text; added jsonb; stamp timestamptz=clock_timestamp(); actor text;
begin
 for item in select value from jsonb_array_elements(new.data->'rows')
  where value ? 'substituteFor' or value ? 'deliveryReceipt' or value->>'disposition'='replace'
 loop
  select value into prior from jsonb_array_elements(old.data->'rows') where value->>'code'=item->>'code';
  if item->'deliveryReceipt' is distinct from prior->'deliveryReceipt' and
   (prior ? 'deliveryReceipt' or current_setting('laundry.delivery_key',true) is distinct from
      jsonb_build_array(new.id,item->>'code',item->'deliveryReceipt')::text)
   then raise exception 'USE_REPLACEMENT_DELIVERY';end if;
  if item ? 'substituteFor' and item->>'state'='Uscito' and prior->>'state' is distinct from 'Uscito' then
   if prior->>'held'='true' or item->>'held'='true' or prior->>'completed' is distinct from 'true'
    or nullif(prior->>'foldedAt','') is null or item->>'completed' is distinct from 'true'
    or nullif(item->>'foldedAt','') is null then raise exception 'REPLACEMENT_NOT_FOLDED';end if;
  end if;
  if prior is null or prior->>'state' in ('Uscito','Dismesso') or item->>'state' is distinct from 'Dismesso'
    or item->>'disposition' is distinct from 'replace' or new.data->>'archived'='true' then continue;end if;
  successor:=item->>'replacedBy';
  select t.actor into actor from laundry_private.tag_assignments t
   where t.product_id=successor and t.released_at is null
   and exists(select from laundry_private.tag_assignments h where h.tag_code=t.tag_code
    and h.product_id=item->>'code' and h.released_at is not null);
  if not found then continue;end if;
  added:=laundry_private.replacement_entry(new.id,item->>'code',successor,new.data->>'client');
  new.data:=new.data||jsonb_build_object('rows',(new.data->'rows')||jsonb_build_array(added),
   'events',coalesce(new.data->'events','[]')||jsonb_build_array(jsonb_build_object(
   'lot',new.id,'code',successor,'previousCode',item->>'code','at',stamp,'actor',actor,
   'time',to_char(stamp at time zone 'Europe/Rome','DD/MM/YYYY, HH24:MI:SS'),
   'action','Sostitutivo da piegare · tag riutilizzato '||(added->>'substituteTag'),'source','replacement_entry')));
 end loop;
 if exists(select from jsonb_array_elements(old.data->'rows') r where (r ? 'substituteFor' or r ? 'deliveryReceipt')
  and not exists(select from jsonb_array_elements(new.data->'rows') n where n->>'code'=r->>'code'
   and n->'substituteFor'=r->'substituteFor' and n->'substituteTag'=r->'substituteTag'
   and n->'substituteLot'=r->'substituteLot' and (not (r ? 'deliveryReceipt') or n->'deliveryReceipt'=r->'deliveryReceipt')))
 then raise exception 'REPLACEMENT_TRACE_REQUIRED';end if;
 return new;
end $$;
revoke all on function laundry_private.track_replacement_lot() from public,anon,authenticated;
create trigger a00_insert_replacement before update of data on public.laundry_lots
 for each row when ((old.data->'rows') is distinct from (new.data->'rows'))
 execute function laundry_private.track_replacement_lot();

-- Keep the site's existing quality, hold, and machine checks. Reused tags require a separate exit.
do $migration$
declare src text=pg_get_functiondef('laundry_private.complete_fold_dispatch(bigint)'::regprocedure);
 needle text='and laundry_private.product_auto_exit_after_fold(r->>''code'')';
begin
 if position(needle in src)=0 then raise exception 'Unexpected dispatch definition';end if;
 execute replace(src,needle,'and not (r ? ''substituteFor'') '||needle);
end $migration$;

create function public.laundry_confirm_replacement_delivery(p_lot bigint,p_product text,p_reference text,p_revision bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor jsonb; rev bigint; l jsonb; r jsonb; idx integer; receipt jsonb; stamp timestamptz; ev jsonb;
begin
 if auth.uid() is null then raise exception 'UNAUTHORIZED';end if;
 perform laundry_private.require_permission('lots_work');
 actor:=laundry_private.laundry_authenticated('version','{}')->'user';
 select revision into strict rev from public.laundry_meta where id for update;
 select data into strict l from public.laundry_lots where id=p_lot for update;
 select value,ordinality-1 into strict r,idx from jsonb_array_elements(l->'rows') with ordinality where value->>'code'=p_product;
 if r->>'state' is distinct from 'Uscito' or not (r ? 'substituteFor') or nullif(r->>'foldedAt','') is null
  or l->>'archived'='true' or not exists(select from public.laundry_lots origin,jsonb_array_elements(origin.data->'rows') o
    where origin.id=(r->>'substituteLot')::bigint and o->>'code'=r->>'substituteFor'
    and o->>'state'='Dismesso' and o->>'replacedBy'=p_product)
 then raise exception 'REPLACEMENT_NOT_DISPATCHED';end if;
 if r ? 'deliveryReceipt' then return r->'deliveryReceipt';end if;
 if p_revision is distinct from rev then raise exception 'REVISION_CONFLICT';end if;
 if length(trim(coalesce(p_reference,''))) not between 2 and 160 then raise exception 'DELIVERY_REFERENCE_REQUIRED';end if;
 stamp:=clock_timestamp();
 receipt:=jsonb_build_object('at',stamp,'actor',coalesce(nullif(actor->>'name',''),actor->>'email'),
  'reference',trim(p_reference),'tag',r->>'substituteTag','client',l->>'client');
 ev:=receipt||jsonb_build_object('lot',p_lot,'code',p_product,'actorEmail',actor->>'email',
  'time',to_char(stamp at time zone 'Europe/Rome','DD/MM/YYYY, HH24:MI:SS'),
  'action','Consegna sostitutivo confermata · '||(r->>'substituteTag')||' · '||trim(p_reference),'source','replacement_delivery');
 perform set_config('laundry.delivery_key',jsonb_build_array(p_lot,p_product,receipt)::text,true);
 update public.laundry_lots set data=jsonb_set(l,array['rows',idx::text,'deliveryReceipt'],receipt)
  ||jsonb_build_object('events',coalesce(l->'events','[]')||jsonb_build_array(ev)) where id=p_lot;
 perform set_config('laundry.delivery_key','',true);
 insert into public.laundry_audit(actor_id,actor_email,action,details) values(auth.uid()::text,actor->>'email','replacement_delivery',ev);
 update public.laundry_meta set revision=revision+1 where id;
 return receipt;
end $$;
revoke all on function public.laundry_confirm_replacement_delivery(bigint,text,text,bigint) from public,anon;
grant execute on function public.laundry_confirm_replacement_delivery(bigint,text,text,bigint) to authenticated;
