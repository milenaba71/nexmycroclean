-- Folding completes dispatch for ordinary garments. Quality and real machine
-- completion remain mandatory; no wash counters or quality checks are invented.
create or replace function laundry_private.product_auto_exit_after_fold(code text) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce((select nullif(btrim(data->>'type'),'') is not null
  and lower(btrim(data->>'type')) not in ('da definire','non indicato')
  and not (data->>'type' ~* '(^|[^[:alpha:]])(tut[ae]|gambal[ei]|cappucc[io]+|camic[ei]|materass[oi])([^[:alpha:]]|$)')
  from public.laundry_products where id=code),false)
$$;
revoke all on function laundry_private.product_auto_exit_after_fold(text) from public,anon,authenticated;

create or replace function laundry_private.normalize_fold_dispatch() returns trigger
language plpgsql security definer set search_path='' as $$
declare r jsonb; prior jsonb; b public.laundry_wash_batches; rows_value jsonb='[]'; ev jsonb; history_event jsonb;
begin
 ev=coalesce(new.data->'events','[]');
 for history_event in select value from jsonb_array_elements(old.data->'events') where value->>'source'='fold_auto_exit' loop
  if not ev @> jsonb_build_array(history_event) then ev=ev||jsonb_build_array(history_event);end if;
 end loop;
 for r in select value from jsonb_array_elements(new.data->'rows') loop
  select value into prior from jsonb_array_elements(old.data->'rows') where value->>'code'=r->>'code';
  -- Old open browser tabs must not undo an automatic exit or erase its event.
  if prior->>'state'='Uscito' and r->>'state' not in ('Uscito','Dismesso')
   and exists(select 1 from jsonb_array_elements(old.data->'events') e where e->>'code'=r->>'code' and e->>'source'='fold_auto_exit') then
   raise exception 'REVISION_CONFLICT';
  end if;
  if r->>'state' not in ('Uscito','Dismesso') then
   select wb.* into b from public.laundry_wash_items wi join public.laundry_wash_batches wb on wb.id=wi.batch_id
    where wi.lot_id=new.id and wi.code=r->>'code' and wb.id::text=r->>'washBatchId';
   -- Decontamination can retain obsolete water-cycle flags after changing program.
   if found and not b.requires_drying and r->>'requiresDrying'='true' then
    r=(r-'dryCycleId')||jsonb_build_object('requiresDrying',false,'dryState','not_required');
   end if;
  end if;
  rows_value=rows_value||jsonb_build_array(r);
 end loop;
 new.data=new.data||jsonb_build_object('rows',rows_value,'events',ev);
 return new;
end $$;
revoke all on function laundry_private.normalize_fold_dispatch() from public,anon,authenticated;
create trigger a01_normalize_fold_dispatch before update of data on public.laundry_lots
 for each row execute function laundry_private.normalize_fold_dispatch();

create or replace function laundry_private.complete_fold_dispatch(lid bigint) returns integer
language plpgsql security definer set search_path='' as $$
declare l jsonb; r jsonb; rows_value jsonb='[]'; events_value jsonb; n integer=0; stamp timestamptz=clock_timestamp();
begin
 select data into l from public.laundry_lots where id=lid for update;
 if l is null or l->>'archived'='true' then return 0;end if;
 events_value=coalesce(l->'events','[]');
 for r in select value from jsonb_array_elements(l->'rows') loop
  if r->>'state'='In lavorazione' and r->>'completed'='true' and nullif(r->>'foldedAt','') is not null
   and laundry_private.product_auto_exit_after_fold(r->>'code')
   and (r->>'washed'='true' or r->>'washRequired'='false')
   and laundry_private.quality_row_ready_for_lot(lid,r)
   and not exists(select 1 from public.laundry_wash_items wi join public.laundry_wash_batches b on b.id=wi.batch_id
    where wi.lot_id=lid and wi.code=r->>'code' and (b.state<>'estimated' or (b.requires_drying and not laundry_private.dry_done(b.id))))
   and (not exists(select 1 from public.laundry_lot_quality where lot_id=lid and required)
    or laundry_private.quality_released(lid,r)) then
   r=r||jsonb_build_object('state','Uscito');n=n+1;
   events_value=events_value||jsonb_build_array(jsonb_build_object('lot',lid,'code',r->>'code','at',stamp,'timestamp',stamp,
    'time',to_char(stamp at time zone 'Europe/Rome','DD/MM/YYYY, HH24:MI:SS'),
    'action','Uscita automatica dopo piegatura','actor','Sistema · uscita automatica',
    'foldedBy',r->>'foldedBy','source','fold_auto_exit'));
  end if;
  rows_value=rows_value||jsonb_build_array(r);
 end loop;
 if n>0 then
  -- A second write preserves the existing guard requiring a saved folding step.
  update public.laundry_lots set data=l||jsonb_build_object('rows',rows_value,'events',events_value) where id=lid;
 end if;
 return n;
end $$;
revoke all on function laundry_private.complete_fold_dispatch(bigint) from public,anon,authenticated;
create or replace function laundry_private.fold_dispatch_lot_changed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform laundry_private.complete_fold_dispatch(new.id);return new;
end $$;
revoke all on function laundry_private.fold_dispatch_lot_changed() from public,anon,authenticated;
create trigger zzzz_fold_dispatch after update of data on public.laundry_lots
 for each row when (new.data->'rows' is distinct from old.data->'rows') execute function laundry_private.fold_dispatch_lot_changed();
create or replace function laundry_private.fold_dispatch_quality_changed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform laundry_private.complete_fold_dispatch(new.lot_id);return new;
end $$;
revoke all on function laundry_private.fold_dispatch_quality_changed() from public,anon,authenticated;
create trigger fold_dispatch_quality after update of revision on public.laundry_lot_quality
 for each row when (new.revision is distinct from old.revision) execute function laundry_private.fold_dispatch_quality_changed();

-- Return authoritative lots after triggers, so the local queue retains auto exits.
do $$
declare d text; needle text:=E'return jsonb_build_object(''revision'',rev+1);\nend;';
begin
 select pg_get_functiondef('laundry_private.laundry_core(jsonb,text,jsonb)'::regprocedure) into d;
 if position(needle in d)=0 then raise exception 'Unexpected save response';end if;
 execute replace(d,needle,E'return jsonb_build_object(''revision'',rev+1,''savedLots'',coalesce((select jsonb_agg(data) from public.laundry_lots where id in (select (x->>''id'')::bigint from jsonb_array_elements(coalesce(changes->''lots'',''[]'')) x)),''[]''::jsonb));\nend;');
 -- Quality callbacks must return the rows after automatic dispatch.
 select pg_get_functiondef('laundry_private.quality_control(text,jsonb)'::regprocedure) into d;
 needle:='select * into latest from public.laundry_quality_checks where lot_id=lid order by lot_revision desc limit 1;';
 if position(needle in d)=0 then raise exception 'Unexpected quality response';end if;
 execute replace(d,needle,'select data into l from public.laundry_lots where id=lid; '||needle);
end $$;
