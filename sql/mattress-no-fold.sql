-- Mattresses skip folding. Washing, drying, interventions and quality release remain mandatory.
-- Derive the exception from the canonical product; a client-supplied flag cannot grant it.
create function laundry_private.product_requires_folding(code text) returns boolean
language sql stable security definer set search_path='' as $$
 select not coalesce((select (case when lower(btrim(coalesce(data->>'type',''))) not in ('','da definire') then btrim(data->>'type') else id end)
 ~* '^([0-9]+[[:space:]]+)?materass[oi]($|[[:space:]-])' from public.laundry_products where id=code),false)
$$;
revoke all on function laundry_private.product_requires_folding(text) from public,anon,authenticated;

create function laundry_private.mattress_route_row(r jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare ready boolean; b public.laundry_wash_batches;
begin
 if coalesce(r->>'state','') in ('Uscito','Dismesso') then return r;end if;
 if laundry_private.product_requires_folding(r->>'code') then
  if r->>'foldingSkipReason'='mattress' then
   return (r-'foldingSkipReason')||jsonb_build_object('requiresFolding',true,'completed',nullif(r->>'foldedAt','') is not null);
  end if;
  return r;
 end if;
 ready:=coalesce(r->>'rewashPending','false')<>'true' and (
   r->>'washed'='true' or (r->>'washRequired'='false' and nullif(r->>'processingId','') is not null and nullif(r->>'washBatchId','') is null));
 if nullif(r->>'washBatchId','') is not null then
  select * into b from public.laundry_wash_batches where id::text=r->>'washBatchId';
  ready:=ready and b.id is not null and b.state='estimated' and r->>'washed'='true'
    and (not b.requires_drying or laundry_private.dry_done(b.id));
 end if;
 ready:=coalesce(ready,false) and (coalesce(r->>'requiresDrying','false')<>'true' or r->>'dryState'='done');
 -- No foldedAt/foldedBy, wash counter or quality event is manufactured.
 return r||jsonb_build_object('requiresFolding',false,'foldingSkipReason','mattress','completed',coalesce(ready,false));
end $$;
revoke all on function laundry_private.mattress_route_row(jsonb) from public,anon,authenticated;

create function laundry_private.mattress_route_lot() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 new.data:=jsonb_set(new.data,'{rows}',coalesce((select jsonb_agg(laundry_private.mattress_route_row(r) order by n)
 from jsonb_array_elements(new.data->'rows') with ordinality x(r,n)),'[]'));
 return new;
end $$;
revoke all on function laundry_private.mattress_route_lot() from public,anon,authenticated;
create trigger a00_mattress_route before insert or update of data on public.laundry_lots
 for each row execute function laundry_private.mattress_route_lot();

-- Keep existing guard logic, changing only the folding prerequisite.
do $migration$
declare d text; needle text;
begin
 d:=pg_get_functiondef('laundry_private.wash_batch_guard_lot()'::regprocedure);
 needle:='o->>''completed''=''true'' and nullif(o->>''foldedAt'','''') is not null';
 if position(needle in d)=0 then raise exception 'MATTRESS_GUARD_SOURCE_CHANGED';end if;
 execute replace(d,needle,'o->>''completed''=''true'' and (nullif(o->>''foldedAt'','''') is not null or not laundry_private.product_requires_folding(o->>''code''))');
 -- Compare normalized rows before writing, so polling does not churn revisions.
 d:=pg_get_functiondef('laundry_private.wash_sync_product_phases()'::regprocedure);
 needle:='  if next_rows is distinct from l.data->''rows'' then';
 if position(needle in d)=0 then raise exception 'MATTRESS_SYNC_SOURCE_CHANGED';end if;
 execute replace(d,needle,'  select jsonb_agg(laundry_private.mattress_route_row(r) order by n) into next_rows from jsonb_array_elements(next_rows) with ordinality x(r,n);'||E'\n'||needle);
 d:=pg_get_functiondef('laundry_private.wash_batch_control_single(text,jsonb)'::regprocedure);
 needle:='if fold_row is null then raise exception ''PRODUCT_NOT_IN_LOT'';end if;';
 if position(needle in d)=0 then raise exception 'MATTRESS_FOLD_SOURCE_CHANGED';end if;
 execute replace(d,needle,needle||E'\n  if not laundry_private.product_requires_folding(code_value) then raise exception ''FOLDING_NOT_REQUIRED'';end if;');
end $migration$;

create or replace function laundry_private.quality_row_ready(r jsonb) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(r->>'state','') in ('Entrato','In lavorazione')
 and r->>'completed'='true'
 and not exists(select 1 from unnest(array['repair','relabel','verify','rewashPending','discard','discardReview']) k where r->>k='true')
 and (coalesce(r->>'washBatchId','')='' or (r->>'completed'='true' and (coalesce(r->>'foldedAt','')<>'' or not laundry_private.product_requires_folding(r->>'code'))))
 and (coalesce(r->>'requiresDrying','false')<>'true' or r->>'dryState'='done');
$$;
revoke all on function laundry_private.quality_row_ready(jsonb) from public,anon,authenticated;

-- Align only active mattress rows, preserving all historical completed lots and other garments.
do $$
declare l record; next_rows jsonb; changed boolean:=false;
begin
 perform 1 from public.laundry_meta where id for update;
 for l in select * from public.laundry_lots ll where coalesce(data->>'archived','false')<>'true'
 and exists(select 1 from jsonb_array_elements(data->'rows') r where coalesce(r->>'state','') not in ('Uscito','Dismesso')
 and not laundry_private.product_requires_folding(r->>'code')) for update loop
  select jsonb_agg(laundry_private.mattress_route_row(r) order by n) into next_rows
  from jsonb_array_elements(l.data->'rows') with ordinality x(r,n);
  if next_rows is distinct from l.data->'rows' then
   insert into public.laundry_audit(actor_email,actor_id,action,details) values('system','authorized-migration','mattress_skip_folding',
    jsonb_build_object('lotId',l.id,'previousRows',l.data->'rows','reason','Materassi senza piegatura · richiesta Milena Baroni'));
   update public.laundry_lots set data=jsonb_set(data,'{rows}',next_rows) where id=l.id;
   changed:=true;
  end if;
 end loop;
 if changed then update public.laundry_meta set revision=revision+1 where id;end if;
end $$;
