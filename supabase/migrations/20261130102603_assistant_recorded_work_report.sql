-- Read-only evidence for questions about recorded work. No workflow states are changed.
create function laundry_private.assistant_event_time(value text) returns timestamptz
language plpgsql stable security invoker set search_path='' as $$
declare parsed timestamp;
begin
 if value ~ '^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$' then return value::timestamptz;end if;
 if value ~ '^\d{2}/\d{2}/\d{4}, \d{2}:\d{2}:\d{2}$' then
  parsed:=to_timestamp(value,'DD/MM/YYYY, HH24:MI:SS')::timestamp;
  if to_char(parsed,'DD/MM/YYYY, HH24:MI:SS')=value then return parsed at time zone 'Europe/Rome';end if;
 end if;
 return null;
exception when others then return null;
end $$;
revoke all on function laundry_private.assistant_event_time(text) from public,anon,authenticated;

create function laundry_private.assistant_work(p_user text default '',p_period text default 'today',p_phase text default 'all',p_lot bigint default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; from_time timestamptz; to_time timestamptz; today date:=(statement_timestamp() at time zone 'Europe/Rome')::date;
begin
 perform laundry_private.laundry_authenticated('version','{}');
 perform laundry_private.require_permission('assistant_edit');
 if p_user is null or length(p_user)>120 or p_period is null or p_period not in ('today','yesterday','all') or p_phase is null or p_phase not in ('all','entry','fold','out','repair','relabel','verify') or (p_lot is not null and p_lot<=0) then raise exception 'INVALID_WORK_FILTER';end if;
 from_time:=case p_period when 'today' then today::timestamp at time zone 'Europe/Rome' when 'yesterday' then (today-1)::timestamp at time zone 'Europe/Rome' else '-infinity'::timestamptz end;
 to_time:=case p_period when 'yesterday' then today::timestamp at time zone 'Europe/Rome' else statement_timestamp() end;
 with lots as materialized (select id,data from public.laundry_lots where p_lot is null or id=p_lot),
 events as materialized (
  select l.id lot,l.data->>'client' client,e->>'code' code,e->>'actor' actor,lower(nullif(e->>'actorEmail','')) email,
    coalesce(laundry_private.assistant_event_time(e->>'at'),laundry_private.assistant_event_time(e->>'time')) at,
    case when e->>'action' ~* '^Entrata( ·|$)' then 'entry'
     when e->>'action' ~* '^(Piegatura completata|Piegatura|Piegato)( ·|$)' then 'fold'
     when e->>'action' ~* '^(Uscita|Smistamento in uscita)( ·|$)' then 'out'
     when e->>'action' like 'Intervento completato · Riparazione · Senza consuntivo%' then 'repair'
     when e->>'action' like 'Intervento completato · Etichettatura · Senza consuntivo%' then 'relabel'
     when e->>'action' like 'Intervento completato · Verifica · Senza consuntivo%' then 'verify' end phase
  from lots l cross join lateral jsonb_array_elements(coalesce(l.data->'events','[]')) e where nullif(e->>'code','') is not null
 ), raw as (
  select * from events where phase is not null
  union all
  select l.id,l.data->>'client',r->>'code',r->>'foldedBy',case when r->>'foldedBy' like '%@%' then lower(r->>'foldedBy') end,
   laundry_private.assistant_event_time(r->>'foldedAt'),'fold'
   from lots l cross join lateral jsonb_array_elements(coalesce(l.data->'rows','[]')) r
   where nullif(r->>'foldedAt','') is not null and not exists(select 1 from events e where e.lot=l.id and upper(e.code)=upper(r->>'code') and e.phase='fold')
  union all
  select l.id,l.data->>'client',r->>'code',w->>'completedBy',lower(nullif(w->>'completedByEmail','')),laundry_private.assistant_event_time(w->>'completedAt'),w->>'kind'
   from lots l cross join lateral jsonb_array_elements(coalesce(l.data->'rows','[]')) r cross join lateral jsonb_array_elements(coalesce(r->'repairWork','[]')) w
   where w->>'kind' in ('repair','relabel','verify')
 ), named as materialized (
  select r.*,coalesce(r.email,case when r.actor like '%@%' then lower(r.actor) end,lower(r.actor),'unknown') identity,
   coalesce(nullif(m.name,''),nullif(r.actor,''),r.email,'Operatore non registrato') name
  from raw r left join public.laundry_members m on m.email=coalesce(r.email,case when r.actor like '%@%' then lower(r.actor) end)
  where (p_phase='all' or r.phase=p_phase)
 ), matching as materialized (
  select * from named n where not exists(select 1 from regexp_split_to_table(lower(btrim(p_user)),'\s+') token where token<>'' and position(token in lower(n.name||' '||coalesce(n.email,'')||' '||coalesce(n.actor,'')))=0)
 ), selected as materialized (select * from matching where at>=from_time and at<to_time),
 groups as (
  select identity,max(name) name,lot,max(client) client,phase,count(distinct upper(code)) garments,count(*) operations from selected group by identity,lot,phase
 ), by_lot as (
  select identity,lot,max(name) name,max(client) client,jsonb_agg(jsonb_build_object('phase',phase,'garments',garments,'operations',operations) order by phase) phases from groups group by identity,lot
 ), by_user as (
  select identity,max(name) name,jsonb_agg(jsonb_build_object('lot',lot,'client',client,'phases',phases) order by lot) lots from by_lot group by identity
 )
 select jsonb_build_object('asOf',statement_timestamp(),'date',today,'period',p_period,'phase',p_phase,'user',p_user,'lot',p_lot,
  'unknownDates',(select count(*) from matching where at is null),
  'users',coalesce((select jsonb_agg(jsonb_build_object('name',u.name,'garments',(select count(distinct (s.lot,upper(s.code))) from selected s where s.identity=u.identity),'operations',(select count(*) from selected s where s.identity=u.identity),'lots',u.lots) order by u.name) from by_user u),'[]')) into result;
 return result;
end $$;
revoke all on function laundry_private.assistant_work(text,text,text,bigint) from public,anon,authenticated;
grant execute on function laundry_private.assistant_work(text,text,text,bigint) to authenticated;
create function public.laundry_assistant_work(p_user text default '',p_period text default 'today',p_phase text default 'all',p_lot bigint default null) returns jsonb
language sql security invoker set search_path='' as $$select laundry_private.assistant_work(p_user,p_period,p_phase,p_lot)$$;
revoke all on function public.laundry_assistant_work(text,text,text,bigint) from public,anon,authenticated;
grant execute on function public.laundry_assistant_work(text,text,text,bigint) to authenticated;

-- Same explicit permission for UI, questions, memory and maintenance requests.
do $patch$
declare src text; needle text:='  who := laundry_private.laundry_authenticated(''version'',''{}'')->''user'';';
begin
 src:=pg_get_functiondef('public.laundry_assistant_quota(boolean)'::regprocedure);
 if position(needle in src)=0 then raise exception 'ASSISTANT_QUOTA_SOURCE_CHANGED';end if;
 src:=replace(src,needle,needle||E'\n  perform laundry_private.require_permission(''assistant_edit'');');
 execute src;
end $patch$;
