CREATE OR REPLACE FUNCTION laundry_private.require_water_batch_skill(bid uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d jsonb;b public.laundry_wash_batches;t jsonb;who jsonb;
begin
 who:=laundry_private.laundry_authenticated('version','{}')->'user';
 perform laundry_private.require_permission('production_execute');
 select * into b from public.laundry_wash_batches where id=bid;
 if b.id is null then raise exception 'BATCH_NOT_FOUND';end if;
 if b.machine_kind<>'water' then return;end if;
 select data into d from public.laundry_production where id;
 select x into t from jsonb_array_elements(d->'types') x where x->>'id'=b.program_id;
 if not exists(select 1 from jsonb_array_elements(d->'stations') s where s->>'id'=t->>'station' and coalesce(s->>'active','true')='true') then raise exception 'STATION_INACTIVE';end if;
 if who->>'role'<>'admin' and not exists(select 1 from jsonb_array_elements(d->'operators') o where lower(o->>'email')=lower(who->>'email') and coalesce(o->>'active','true')='true' and coalesce(o->'skills','[]') ? (t->>'station')) then raise exception 'STATION_SKILL_REQUIRED';end if;
end $function$
