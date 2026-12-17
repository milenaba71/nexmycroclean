create table laundry_private.lot_work_openings (
 actor_email text not null,
 work_day date not null,
 lot_id bigint not null,
 phase text not null check (phase in ('entry','fold','out','repair')),
 opened_at timestamptz not null,
 primary key (actor_email, work_day, lot_id, phase)
);
alter table laundry_private.lot_work_openings enable row level security;
revoke all on laundry_private.lot_work_openings from public, anon, authenticated;
create index lot_work_openings_at on laundry_private.lot_work_openings(opened_at);

create function laundry_private.record_lot_work_open(p_lot bigint, p_phase text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor text; opened timestamptz := statement_timestamp();
begin
 actor := lower(laundry_private.laundry_authenticated('version','{}')->'user'->>'email');
 perform laundry_private.require_permission('lots_work');
 if nullif(actor,'') is null or p_phase is null or p_phase not in ('entry','fold','out','repair') then
  raise exception 'INVALID_LOT_WORK_OPEN';
 end if;
 if not exists (select 1 from public.laundry_lots where id = p_lot and coalesce(data->>'archived','false') = 'false') then return; end if;
 insert into laundry_private.lot_work_openings(actor_email,work_day,lot_id,phase,opened_at)
 values (actor,(opened at time zone 'Europe/Rome')::date,p_lot,p_phase,opened)
 on conflict do nothing;
end $$;

create function laundry_private.assistant_work_start(p_user text, p_period text, p_phase text, p_lot bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
 today date := (statement_timestamp() at time zone 'Europe/Rome')::date;
 work_day date;
 window_start timestamptz;
 window_end timestamptz;
 result jsonb;
begin
 perform laundry_private.laundry_authenticated('version','{}');
 perform laundry_private.require_permission('assistant_edit');
 if p_user is null or length(p_user) > 120 or p_period is null or p_phase is null
  or p_phase not in ('all','entry','fold','out','repair','relabel','verify') or coalesce(p_lot,1) <= 0 then
  raise exception 'INVALID_WORK_START_FILTER';
 end if;
 case p_period
  when 'today' then work_day := today;
  when 'yesterday' then work_day := today - 1;
  when 'all' then work_day := null;
  else
   if p_period !~ '^\d{4}-\d{2}-\d{2}$' or laundry_private.assistant_event_time(p_period || 'T00:00:00Z') is null then
    raise exception 'INVALID_WORK_START_FILTER';
   end if;
   work_day := p_period::date;
 end case;
 window_start := coalesce(work_day::timestamp at time zone 'Europe/Rome','-infinity');
 window_end := least((work_day + 1)::timestamp at time zone 'Europe/Rome',statement_timestamp());

 with tokens as materialized (select token from regexp_split_to_table(lower(btrim(p_user)),'\s+') token where token <> ''),
 lots as materialized (select id,data from public.laundry_lots where p_lot is null or id=p_lot),
 audit as (
  select case a.action when 'lot_create' then a.details->>'id' when 'lot_acquire' then a.details->>'lot_id' else a.details->>'lotId' end lot_key,
   a.created_at as at, lower(a.actor_email) actor, a.action as source,
   case when a.action='product_fold_scan' then 'fold' else 'entry' end phase,
   case when a.action='lot_create' then 'creation' else 'scan' end kind
  from public.laundry_audit a
  where a.action in ('lot_acquire','product_fold_scan','lot_create') and a.created_at >= window_start and a.created_at < window_end
 ),
 history as (
  select l.id lot, coalesce(nullif(btrim(e->>'actorEmail'),''),nullif(btrim(e->>'actor'),'')) actor,
   coalesce(laundry_private.assistant_event_time(e->>'at'),laundry_private.assistant_event_time(e->>'time')) as at,
   case when e->>'action' ~* '^Entrata( ·|$)' then 'entry'
    when e->>'action' ~* '^(Piegatura completata|Piegatura|Piegato)( ·|$)' then 'fold'
    when e->>'action' ~* '^(Uscita|Smistamento in uscita)( ·|$)' then 'out'
    when e->>'action' like 'Intervento completato · Riparazione · Senza consuntivo%' then 'repair'
    when e->>'action' like 'Intervento completato · Etichettatura · Senza consuntivo%' then 'relabel'
    when e->>'action' like 'Intervento completato · Verifica · Senza consuntivo%' then 'verify' end phase
  from lots l cross join lateral jsonb_array_elements(coalesce(l.data->'events','[]')) e
  where nullif(e->>'code','') is not null
 ),
 evidence as (
  select l.id lot, a.actor, a.at, a.phase, a.kind, a.source from audit a join lots l on l.id::text = a.lot_key
  union all
  select o.lot_id, o.actor_email, o.opened_at, o.phase, 'opening', 'lot_work_opening'
   from laundry_private.lot_work_openings o join lots l on l.id = o.lot_id
   where o.opened_at >= window_start and o.opened_at < window_end
  union all
  select lot, actor, at, phase, case when phase in ('entry','fold','out') then 'scan' else 'operation' end, 'lot_history' from history
  union all
  select l.id, r->>'foldedBy', laundry_private.assistant_event_time(r->>'foldedAt'), 'fold', 'operation', 'folded_at'
   from lots l cross join lateral jsonb_array_elements(coalesce(l.data->'rows','[]')) r where p_phase in ('all','fold') and r ? 'foldedAt'
  union all
  select l.id, coalesce(nullif(w->>'completedByEmail',''),w->>'completedBy'), laundry_private.assistant_event_time(w->>'completedAt'), w->>'kind', 'operation', 'repair_work'
   from lots l cross join lateral jsonb_array_elements(coalesce(l.data->'rows','[]')) r
   cross join lateral jsonb_array_elements(coalesce(r->'repairWork','[]')) w where w->>'kind' in ('repair','relabel','verify')
 ),
 unique_names as (
  select lower(btrim(name)) normalized, min(email) email from public.laundry_members
  where nullif(btrim(name),'') is not null group by 1 having count(*) = 1
 ),
 named as (
  select e.*, coalesce(m.email,lower(btrim(e.actor))) identity,
   coalesce(nullif(btrim(m.name),''),btrim(e.actor)) name,
   case when e.source in ('lot_acquire','product_fold_scan') then 0 when e.source = 'folded_at' then 2 else 1 end priority
  from evidence e left join unique_names n on n.normalized = lower(btrim(e.actor))
  left join public.laundry_members m on m.email = coalesce(n.email,lower(btrim(e.actor)))
  where e.at >= window_start and e.at < window_end and nullif(btrim(e.actor),'') is not null
  and e.phase is not null and (p_phase='all' or e.phase=p_phase)
 ),
 earliest as (
  select distinct on (n.identity,n.kind) n.* from named n
  where not exists (select 1 from tokens where position(token in lower(n.name || ' ' || n.actor)) = 0)
  order by n.identity,n.kind,n.at,n.priority,n.lot,n.phase,n.source
 ),
 formatted as (
  select e.*, jsonb_build_object('lot',e.lot,'client',l.data->>'client','dateRome',to_char(e.at at time zone 'Europe/Rome','DD/MM/YYYY'),
   'timeRome',to_char(e.at at time zone 'Europe/Rome','HH24:MI:SS'),'phase',e.phase,'event',e.kind,'source',e.source) detail
  from earliest e join lots l on l.id = e.lot
 ),
 people as (
  select max(f.name) name, min(f.at) first_at,
   (array_agg(f.detail order by f.at,f.priority,f.lot,f.kind))[1] start,
   (array_agg(f.detail order by f.at,f.priority,f.lot,f.kind) filter (where f.kind in ('scan','operation')))[1] "firstWork",
   jsonb_object_agg(f.kind, f.detail) evidence
  from formatted f group by f.identity order by first_at,name limit 31
 )
 select jsonb_build_object('asOf',statement_timestamp(),'period',p_period,'date',work_day,'timezone','Europe/Rome',
  'limited',count(*)>30,'people',coalesce(jsonb_agg(to_jsonb(p)-'first_at'-'rn' order by first_at,name) filter (where rn<=30),'[]')) into result
 from (select *,row_number() over(order by first_at,name) rn from people) p;
 return result;
end $$;

revoke all on function laundry_private.record_lot_work_open(bigint,text), laundry_private.assistant_work_start(text,text,text,bigint) from public, anon, authenticated;
grant execute on function laundry_private.record_lot_work_open(bigint,text), laundry_private.assistant_work_start(text,text,text,bigint) to authenticated;

create function public.laundry_record_lot_work_open(p_lot bigint,p_phase text) returns void
language sql security invoker set search_path='' as $$select laundry_private.record_lot_work_open(p_lot,p_phase)$$;
create function public.laundry_assistant_work_start(p_user text,p_period text,p_phase text,p_lot bigint) returns jsonb
language sql security invoker set search_path='' as $$select laundry_private.assistant_work_start(p_user,p_period,p_phase,p_lot)$$;
revoke all on function public.laundry_record_lot_work_open(bigint,text), public.laundry_assistant_work_start(text,text,text,bigint) from public, anon, authenticated;
grant execute on function public.laundry_record_lot_work_open(bigint,text), public.laundry_assistant_work_start(text,text,text,bigint) to authenticated;
