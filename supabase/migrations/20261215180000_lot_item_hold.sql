-- A hold only gates dispatch. Washing, folding and quality rechecks remain available.
do $migration$
declare
 src text := pg_get_functiondef('laundry_private.complete_fold_dispatch(bigint)'::regprocedure);
 needle text := 'and laundry_private.quality_row_ready_for_lot(lid,r)';
begin
 if position('r->>''held''' in src)=0 then
  if position(needle in src)=0 then raise exception 'Unexpected fold dispatch definition';end if;
  execute replace(src,needle,'and (r->>''held'') is distinct from ''true'' '||needle);
 end if;
end $migration$;

create or replace function laundry_private.guard_lot_hold() returns trigger
language plpgsql set search_path='' as $$
declare item record;
begin
 if not (old.data->'rows' @> '[{"held":true}]'::jsonb or new.data->'rows' @> '[{"held":true}]'::jsonb) then return new; end if;
 for item in
  select coalesce(a->>'code',b->>'code') code,a->>'held'='true' was_held,b->>'held'='true' is_held,b->>'state' state
  from jsonb_array_elements(old.data->'rows') a
  full join jsonb_array_elements(new.data->'rows') b on a->>'code'=b->>'code'
  where a->>'held'='true' or b->>'held'='true'
 loop
  if item.state='Uscito' then raise exception 'LOT_ITEM_HELD';end if;
  if coalesce(item.was_held,false)<>coalesce(item.is_held,false)
   and current_setting('laundry.hold_change',true) is distinct from jsonb_build_array(new.id,item.code,coalesce(item.is_held,false))::text
   then raise exception 'LOT_ITEM_HELD';end if;
 end loop;
 return new;
end $$;
revoke all on function laundry_private.guard_lot_hold() from public,anon,authenticated;
create trigger a02_guard_lot_hold before update of data on public.laundry_lots
 for each row when ((old.data->'rows') is distinct from (new.data->'rows')) execute function laundry_private.guard_lot_hold();

create or replace function public.laundry_set_held(p_lot bigint,p_code text,p_held boolean,p_revision bigint)
returns bigint language plpgsql security definer set search_path='' as $$
declare actor jsonb; rev bigint; l jsonb; r jsonb; idx integer; stamp timestamptz; ev jsonb;
begin
 if auth.uid() is null then raise exception 'UNAUTHORIZED';end if;
 perform laundry_private.require_permission('lots_work');
 actor:=laundry_private.laundry_authenticated('version','{}')->'user';
 select revision into strict rev from public.laundry_meta where id for update;
 if p_revision is distinct from rev then raise exception 'REVISION_CONFLICT';end if;
 select data into l from public.laundry_lots where id=p_lot for update;
 if l is null or l->>'archived'='true' or p_held is null then raise exception 'LOT_ITEM_CHANGED';end if;
 select value,ordinality-1 into r,idx from jsonb_array_elements(l->'rows') with ordinality where value->>'code'=p_code;
 if r is null or r->>'state' in ('Uscito','Dismesso') then raise exception 'LOT_ITEM_CHANGED';end if;
 if coalesce(r->>'held'='true',false)=p_held then return rev;end if;
 stamp:=clock_timestamp();
 ev:=jsonb_build_object('lot',p_lot,'code',p_code,'at',stamp,'timestamp',stamp,
   'time',to_char(stamp at time zone 'Europe/Rome','DD/MM/YYYY, HH24:MI:SS'),
   'actor',actor->>'name','actorEmail',actor->>'email','source','lot_hold',
   'action',case when p_held then 'Capo trattenuto' else 'Trattenuto rimosso' end);
 l:=jsonb_set(l,array['rows',idx::text],case when p_held then r||'{"held":true}'::jsonb else r-'held' end);
 perform set_config('laundry.hold_change',jsonb_build_array(p_lot,p_code,p_held)::text,true);
 update public.laundry_lots set data=jsonb_set(l,'{events}',coalesce(l->'events','[]')||jsonb_build_array(ev)) where id=p_lot;
 perform set_config('laundry.hold_change','',true);
 update public.laundry_meta set revision=revision+1 where id returning revision into rev;
 return rev;
end $$;
revoke all on function public.laundry_set_held(bigint,text,boolean,bigint) from public,anon;
grant execute on function public.laundry_set_held(bigint,text,boolean,bigint) to authenticated;
