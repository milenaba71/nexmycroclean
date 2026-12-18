-- A physical return of a discard is a movement, not a wash or a quality pass.
-- Its narrowly scoped exception is set only by the authenticated return RPC.
create or replace function laundry_private.is_discard_return_write(lid bigint, r jsonb)
returns boolean language sql stable set search_path='' as $$
 select coalesce(r->>'state'='Uscito' and r->>'discardReturnedAt' is not null
  and current_setting('laundry.discard_return',true)=jsonb_build_array(lid,r->>'code')::text,false)
$$;
revoke all on function laundry_private.is_discard_return_write(bigint,jsonb) from public,anon,authenticated;

do $migration$
declare
 fn text;
 src text;
 anchor constant text := $anchor$if r->>'state'='Uscito' and coalesce(previous->>'state','')<>'Uscito' then$anchor$;
 wash_anchor constant text := $anchor$and r->>'state'='Uscito'
 and exists(select 1 from jsonb_array_elements(old.data->'rows') o where o->>'code'=wi.code and o->>'state'<>'Uscito')$anchor$;
 history_anchor constant text := $anchor$if length(coalesce(r->>'notes',''))>2000 then$anchor$;
 folding_anchor constant text := $anchor$and laundry_private.quality_row_ready_for_lot(lid,r)$anchor$;
begin
 foreach fn in array array['validate_lot_flow','quality_exit_guard'] loop
  src:=pg_get_functiondef(('laundry_private.'||fn||'()')::regprocedure);
  if strpos(src,anchor)=0 then raise exception 'Unexpected definition: %',fn;end if;
  src:=replace(src,anchor,replace(anchor,' then',' and not laundry_private.is_discard_return_write(new.id,r) then'));
  if fn='validate_lot_flow' then
   if strpos(src,history_anchor)=0 then raise exception 'Unexpected lot validation';end if;
   src:=replace(src,history_anchor,$guard$if r->'discardReturnedAt' is distinct from previous->'discardReturnedAt'
   and not laundry_private.is_discard_return_write(new.id,r) then raise exception 'DISCARD_RETURN_IMMUTABLE';end if;
  if previous->>'discardReturnedAt' is not null and r->>'state' is distinct from previous->>'state'
   then raise exception 'DISCARD_RETURN_IMMUTABLE';end if;
  $guard$||history_anchor);
  end if;
  execute src;
 end loop;

 -- Leave the active-wash and drying guards in force.
 src:=pg_get_functiondef('laundry_private.wash_batch_guard_lot()'::regprocedure);
 if strpos(src,wash_anchor)=0 then raise exception 'Unexpected wash exit validation';end if;
 execute replace(src,wash_anchor,wash_anchor||E'\n and not laundry_private.is_discard_return_write(new.id,r)');

 -- No automatic fold dispatch for returns which need physical confirmation.
 src:=pg_get_functiondef('laundry_private.complete_fold_dispatch(bigint)'::regprocedure);
 if strpos(src,folding_anchor)=0 then raise exception 'Unexpected folding dispatch';end if;
 execute replace(src,folding_anchor,folding_anchor||$guard$
   and not ((r @> '{"discard":true}' or r @> '{"discardForReturn":true}') and exists(
    select 1 from public.laundry_products g where g.id=r->>'code'
    and coalesce(g.data->'rental','null') in ('false'::jsonb,'null'::jsonb)))$guard$);
end
$migration$;

create or replace function public.laundry_return_discard(
 p_lot bigint, p_code text, p_confirm_customer boolean, p_revision bigint
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare
 who jsonb;
 rev bigint;
 l jsonb;
 r jsonb;
 idx integer;
 garment jsonb;
 stamp timestamptz;
 ev jsonb;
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
 if not (garment->'rental'='false'::jsonb
  or (coalesce(garment->'rental','null')='null'::jsonb and p_confirm_customer is true)) is true
  then raise exception 'DISCARD_RETURN_UNAVAILABLE';end if;
 if not (r @> '{"discard":true}' or r @> '{"discardForReturn":true}'
  or upper(coalesce(garment#>>'{raw,SCARTO}','')) in ('SI','SÌ','TRUE','1')
  or (coalesce((garment->>'max')::int,80)>0 and coalesce((garment->>'wash')::int,0)>=coalesce((garment->>'max')::int,80)))
  then raise exception 'DISCARD_RETURN_UNAVAILABLE';end if;

 stamp:=clock_timestamp();
 ev:=jsonb_build_object('action','Uscita · Restituzione al cliente come scarto','code',p_code,
  'lotId',p_lot,'at',stamp,'time',to_char(stamp at time zone 'Europe/Rome','DD/MM/YYYY, HH24:MI:SS'),
  'actor',who->>'name','actorEmail',who->>'email','source','discard_return');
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
 values(who->>'email',auth.uid()::text,'discard_return',jsonb_build_object('lotId',p_lot,'code',p_code));
 update public.laundry_meta set revision=revision+1 where id;
 select data into l from public.laundry_lots where id=p_lot;
 return jsonb_build_object('lot',l,'products',jsonb_build_array(garment),'baseRevision',rev,'revision',rev+1);
end
$function$;
revoke all on function public.laundry_return_discard(bigint,text,boolean,bigint) from public,anon;
grant execute on function public.laundry_return_discard(bigint,text,boolean,bigint) to authenticated;
