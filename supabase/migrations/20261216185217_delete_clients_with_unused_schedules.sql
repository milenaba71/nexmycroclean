-- Remove only untouched, future occurrences of this client's own rules.
-- The existing client guards run in the same transaction, so any real
-- dependency still prevents both the archive deletion and calendar cleanup.
create function laundry_private.prepare_client_schedule_deletion(
  p_client text, p_actor jsonb, p_confirmed boolean
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  production jsonb;
  schedules jsonb;
  appointments jsonb;
  appointment_ids text[];
  now_rome text := to_char(now() at time zone 'Europe/Rome', 'YYYY-MM-DD"T"HH24:MI');
begin
  if p_confirmed is not true then
    if exists(select 1 from laundry_private.client_schedules where client_id=p_client) then
      raise exception 'DELETE_CLIENT_SCHEDULES_CONFIRMATION';
    end if;
    return;
  end if;

  -- The catalog action owns the global revision lock. Calendar saves and
  -- warehouse check-ins also take the production lock before changing data.
  select data into production from public.laundry_production where id for update;
  select coalesce(jsonb_agg(to_jsonb(s) order by s.id),'[]'::jsonb) into schedules
    from laundry_private.client_schedules s where s.client_id=p_client;
  if schedules='[]'::jsonb then return; end if;

  select coalesce(jsonb_agg(c order by c->>'id'),'[]'::jsonb),
    coalesce(array_agg(c->>'id'),'{}'::text[])
  into appointments,appointment_ids
  from jsonb_array_elements(coalesce(production->'calendars','[]'::jsonb)) c
  join laundry_private.client_schedules s on s.id::text=c->>'recurrenceId' and s.client_id=p_client
  where c->>'clientId'=p_client
    and c->>'id'='rec:'||s.id::text||':'||(c->>'sourceDate')
    and c->>'arrival'>now_rome
    and c->>'arrival'=c->>'generatedArrival'
    and c->>'due'=c->>'generatedDue'
    and coalesce(nullif(c->>'lotId',''),'')=''
    and c->>'exception' is distinct from 'true'
    and c->>'cancelled' is distinct from 'true'
    and not exists(select 1 from public.laundry_lots l where l.data->>'calendarId'=c->>'id')
    and not jsonb_path_exists(production-'calendars','$.** ? (@ == $ref)',jsonb_build_object('ref',c->>'id'))
    and not exists(select 1 from laundry_private.calendar_warehouse_arrivals a
      where a.appointment_id=c->>'id');

  if cardinality(appointment_ids)>0 then
    production:=jsonb_set(production,'{calendars}',(
      select coalesce(jsonb_agg(c order by ordinal),'[]'::jsonb)
      from jsonb_array_elements(production->'calendars') with ordinality as original(c,ordinal)
      where (c->>'id'=any(appointment_ids)) is not true
    ));
    if jsonb_typeof(production->'plan')='object' then
      production:=jsonb_set(production,'{plan,stale}','true'::jsonb);
    end if;
  end if;
  delete from laundry_private.client_schedules where client_id=p_client;
  update public.laundry_production set data=production,revision=revision+1 where id;
  insert into public.laundry_audit(actor_email,actor_id,action,details)
  values(p_actor->>'email',p_actor->>'id','client_schedules_deleted',
    jsonb_build_object('client_id',p_client,'schedules',schedules,'appointments',appointments));
end;
$$;
revoke all on function laundry_private.prepare_client_schedule_deletion(text,jsonb,boolean)
from public,anon,authenticated;

do $migration$
declare
  definition text:=pg_get_functiondef('laundry_private.laundry_core(jsonb,text,jsonb)'::regprocedure);
  guard text:=$old$if catalog_kind='client' then perform laundry_private.prepare_client_deletion(catalog_id,before_data,p_actor);end if;$old$;
begin
  if length(definition)-length(replace(definition,guard,''))<>length(guard) then
    raise exception 'CLIENT_DELETE_GUARD_CHANGED';
  end if;
  execute replace(definition,guard,$new$
  if catalog_kind='client' then
   perform laundry_private.prepare_client_schedule_deletion(catalog_id,p_actor,
     coalesce(p_payload->'include_unused_schedules'='true'::jsonb,false));
   perform laundry_private.prepare_client_deletion(catalog_id,before_data,p_actor);
  end if;$new$);
end;
$migration$;
