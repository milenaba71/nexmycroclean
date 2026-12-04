-- Shared recurring plans and immutable execution history. No machine state changes.
create table laundry_private.ordinary_maintenance (
 id uuid primary key, machine_id text not null, title text not null check(length(title) between 1 and 200),
 every_n integer not null check(every_n between 1 and 3650), unit text not null check(unit in ('days','weeks','months','years')),
 next_date date not null, last_date date, notes text not null default '', active boolean not null default true,
 revision bigint not null default 1
);
create table laundry_private.ordinary_maintenance_work (
 id uuid primary key, plan_id uuid not null references laundry_private.ordinary_maintenance(id),
 executed_on date not null, actor text not null, actor_name text not null, work text not null,
 problems text not null, notes text not null, next_date date not null, plan_snapshot jsonb not null,
 recorded_at timestamptz not null default now()
);
alter table laundry_private.ordinary_maintenance enable row level security;
alter table laundry_private.ordinary_maintenance_work enable row level security;
revoke all on laundry_private.ordinary_maintenance,laundry_private.ordinary_maintenance_work from public,anon,authenticated;
create function laundry_private.maintenance_next_date(d date,n integer,u text) returns date
language plpgsql immutable set search_path='' as $$
begin
 if d is null or n is null or n<1 or n>3650 or u is null or u not in ('days','weeks','months','years') then raise exception 'INVALID_FREQUENCY';end if;
 return (d+case u when 'days' then make_interval(days=>n) when 'weeks' then make_interval(days=>n*7) when 'months' then make_interval(months=>n) else make_interval(years=>n) end)::date;
end $$;
revoke all on function laundry_private.maintenance_next_date(date,integer,text) from public,anon,authenticated;
create function laundry_private.ordinary_maintenance_rpc(action text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare who jsonb; r laundry_private.ordinary_maintenance%rowtype; execution date; due date; rid uuid; machines jsonb;
begin
 if auth.uid() is null then raise exception 'FORBIDDEN';end if;
 who:=laundry_private.laundry_authenticated('version','{}')->'user';
 if action not in ('read','save','complete') or action is null then raise exception 'INVALID_ACTION';end if;
 if action='save' then perform laundry_private.require_permission('production_manage');
 elsif action='complete' then perform laundry_private.require_permission('tickets_manage');end if;
 select data->'machines' into machines from public.laundry_production where id;
 if action='save' then
  rid:=(p->>'id')::uuid;
  select * into r from laundry_private.ordinary_maintenance where id=rid for update;
  if found and r.revision is distinct from (p->>'revision')::bigint then raise exception 'REVISION_CONFLICT';end if;
  if not exists(select 1 from jsonb_array_elements(machines) m where m->>'id'=p->>'machine_id') then raise exception 'INVALID_MACHINE';end if;
  if length(trim(coalesce(p->>'title','')))=0 or length(p->>'title')>200 or length(coalesce(p->>'notes',''))>4000 then raise exception 'INVALID_FIELDS';end if;
  due:=case when r.last_date is not null then laundry_private.maintenance_next_date(r.last_date,(p->>'every_n')::integer,p->>'unit') else (p->>'next_date')::date end;
  perform laundry_private.maintenance_next_date(due,(p->>'every_n')::integer,p->>'unit');
  insert into laundry_private.ordinary_maintenance(id,machine_id,title,every_n,unit,next_date,notes,active)
  values(rid,p->>'machine_id',trim(p->>'title'),(p->>'every_n')::integer,p->>'unit',due,coalesce(p->>'notes',''),coalesce((p->>'active')::boolean,true))
  on conflict(id) do update set machine_id=excluded.machine_id,title=excluded.title,every_n=excluded.every_n,unit=excluded.unit,next_date=excluded.next_date,notes=excluded.notes,active=excluded.active,revision=ordinary_maintenance.revision+1;
 elsif action='complete' then
  rid:=(p->>'id')::uuid;
  select * into r from laundry_private.ordinary_maintenance where id=rid for update;
  if not found or not r.active then raise exception 'PLAN_NOT_ACTIVE';end if;
  if exists(select 1 from laundry_private.ordinary_maintenance_work where id=(p->>'request_id')::uuid and plan_id=rid and actor=who->>'email') then return jsonb_build_object('saved',true);end if;
  if r.revision is distinct from (p->>'revision')::bigint then raise exception 'REVISION_CONFLICT';end if;
  execution:=(p->>'executed_on')::date;
  if execution is null or execution>(now() at time zone 'Europe/Rome')::date or (r.last_date is not null and execution<r.last_date) then raise exception 'INVALID_EXECUTION_DATE';end if;
  if length(trim(coalesce(p->>'work','')))=0 or length(trim(coalesce(p->>'problems','')))=0 or greatest(length(p->>'work'),length(p->>'problems'),length(p->>'notes'))>4000 then raise exception 'INVALID_FIELDS';end if;
  due:=laundry_private.maintenance_next_date(execution,r.every_n,r.unit);
  insert into laundry_private.ordinary_maintenance_work(id,plan_id,executed_on,actor,actor_name,work,problems,notes,next_date,plan_snapshot)
  values((p->>'request_id')::uuid,rid,execution,who->>'email',coalesce(who->>'name',who->>'email'),trim(p->>'work'),trim(p->>'problems'),coalesce(p->>'notes',''),due,to_jsonb(r));
  update laundry_private.ordinary_maintenance set last_date=execution,next_date=due,revision=revision+1 where id=rid;
 end if;
 if action<>'read' then
  insert into public.laundry_audit(actor_email,actor_id,action,details) values(who->>'email',auth.uid()::text,'ordinary_maintenance_'||action,jsonb_build_object('plan_id',rid,'before',to_jsonb(r),'input',p,'next_date',due));
  return jsonb_build_object('saved',true,'next_date',due);
 end if;
 return jsonb_build_object('today',(now() at time zone 'Europe/Rome')::date,'machines',machines,
 'plans',(select coalesce(jsonb_agg(to_jsonb(x) order by x.active desc,x.next_date),'[]') from laundry_private.ordinary_maintenance x),
 'history',(select coalesce(jsonb_agg(to_jsonb(x) order by x.recorded_at desc),'[]') from laundry_private.ordinary_maintenance_work x));
end $$;
revoke all on function laundry_private.ordinary_maintenance_rpc(text,jsonb) from public,anon;
grant execute on function laundry_private.ordinary_maintenance_rpc(text,jsonb) to authenticated;
create function public.laundry_ordinary_maintenance(p_action text,p jsonb default '{}') returns jsonb
language sql security invoker set search_path='' as $$select laundry_private.ordinary_maintenance_rpc(p_action,p)$$;
revoke all on function public.laundry_ordinary_maintenance(text,jsonb) from public,anon;
grant execute on function public.laundry_ordinary_maintenance(text,jsonb) to authenticated;
