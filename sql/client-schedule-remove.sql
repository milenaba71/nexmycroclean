-- Reuse authenticated calendar permissions, revision locks and recurrence refresh.
do $patch$
declare definition text; anchor text; replacement text;
begin
 definition:=pg_get_functiondef('laundry_private.client_calendar(text,jsonb)'::regprocedure);
 if position('client_schedule_remove' in definition)>0 then return;end if;
 anchor:='  select * into old_row from laundry_private.client_schedules where id=sid;';
 replacement:=anchor||E'\n  if nullif(x->>''id'','''') is not null and old_row.id is null then raise exception ''SCHEDULE_NOT_FOUND'';end if;';
 if position(anchor in definition)=0 then raise exception 'CALENDAR_SAVE_SOURCE_CHANGED';end if;
 definition:=replace(definition,anchor,replacement);
 anchor:=' elsif p_action=''appointment'' then';
 if position(anchor in definition)=0 then raise exception 'CALENDAR_REMOVE_SOURCE_CHANGED';end if;
 replacement:=$branch$
 elsif p_action='remove' then
  perform laundry_private.require_permission('production_manage');
  if p_payload->>'confirmed' is distinct from 'true' then raise exception 'SCHEDULE_CONFIRM_REQUIRED';end if;
  sid:=(p_payload->>'id')::uuid;
  select * into old_row from laundry_private.client_schedules where id=sid for update;
  if old_row.id is null then raise exception 'SCHEDULE_NOT_FOUND';end if;
  if old_row.revision is distinct from (p_payload->>'revision')::bigint then raise exception 'SCHEDULE_REVISION_CONFLICT';end if;
  insert into public.laundry_audit(actor_email,actor_id,action,details)
  values(who->>'email',auth.uid()::text,'client_schedule_remove',jsonb_build_object(
   'scheduleId',sid,'before',to_jsonb(old_row),
   'appointmentsBefore',(select coalesce(jsonb_agg(c),'[]') from jsonb_array_elements(d->'calendars') c where c->>'recurrenceId'=sid::text)));
  delete from laundry_private.client_schedules where id=sid;
  -- The refresh below retains past, linked and individually modified appointments.
  -- Bump the revision even for a suspended rule with no future generated dates.
  update public.laundry_production set revision=revision+1 where id;
 elsif p_action='appointment' then
$branch$;
 definition:=replace(definition,anchor,replacement);
 execute definition;
end $patch$;
