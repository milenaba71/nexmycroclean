-- Private photo evidence and read-only in-app deadline counters.
alter table laundry_private.ordinary_maintenance_work add column photos jsonb not null default '[]' check(jsonb_typeof(photos)='array');
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('maintenance-photos','maintenance-photos',false,5242880,array['image/jpeg','image/png','image/webp']);
create function laundry_private.maintenance_photo_access(path text,upload boolean) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then return false;end if;
 perform laundry_private.laundry_authenticated('version','{}');
 if upload then
  perform laundry_private.require_permission('tickets_manage');
  return split_part(path,'/',1)=auth.uid()::text and path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}$'
   and not exists(select 1 from laundry_private.ordinary_maintenance_work where id::text=split_part(path,'/',2));
 end if;
 return split_part(path,'/',1)=auth.uid()::text or exists(select 1 from laundry_private.ordinary_maintenance_work where photos ? path);
exception when others then return false;
end $$;
revoke all on function laundry_private.maintenance_photo_access(text,boolean) from public,anon;
grant execute on function laundry_private.maintenance_photo_access(text,boolean) to authenticated;
create policy maintenance_photo_upload on storage.objects for insert to authenticated
 with check(bucket_id='maintenance-photos' and laundry_private.maintenance_photo_access(name,true));
create policy maintenance_photo_read on storage.objects for select to authenticated
 using(bucket_id='maintenance-photos' and laundry_private.maintenance_photo_access(name,false));
-- No update/delete permission: recorded evidence cannot be replaced from the client.
create or replace function laundry_private.ordinary_maintenance_rpc(action text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare who jsonb; r laundry_private.ordinary_maintenance%rowtype; execution date; due date; rid uuid; machines jsonb; photo jsonb; photo_path text;
begin
 if auth.uid() is null then raise exception 'FORBIDDEN';end if;
 who:=laundry_private.laundry_authenticated('version','{}')->'user';
 if action not in ('read','save','complete','alerts') or action is null then raise exception 'INVALID_ACTION';end if;
 if action='save' then perform laundry_private.require_permission('production_manage');
 elsif action='complete' then perform laundry_private.require_permission('tickets_manage');end if;
 if action='alerts' then
  return jsonb_build_object('today',(now() at time zone 'Europe/Rome')::date,
   'due',(select count(*) from laundry_private.ordinary_maintenance where active and next_date=(now() at time zone 'Europe/Rome')::date),
   'overdue',(select count(*) from laundry_private.ordinary_maintenance where active and next_date<(now() at time zone 'Europe/Rome')::date));
 end if;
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
  if jsonb_typeof(p->'photos') is distinct from 'array' then raise exception 'PHOTO_REQUIRED';end if;
  if jsonb_array_length(p->'photos') not between 1 and 3 then raise exception 'PHOTO_REQUIRED';end if;
  if (select count(distinct value) from jsonb_array_elements(p->'photos'))<>jsonb_array_length(p->'photos') then raise exception 'INVALID_PHOTO';end if;
  for photo in select value from jsonb_array_elements(p->'photos') loop
   if jsonb_typeof(photo)<>'string' then raise exception 'INVALID_PHOTO';end if;
   photo_path:=photo#>>'{}';
   if split_part(photo_path,'/',1)<>auth.uid()::text or split_part(photo_path,'/',2) is distinct from p->>'request_id'
     or not exists(select 1 from storage.objects o where o.bucket_id='maintenance-photos' and o.name=photo_path
       and o.owner_id=auth.uid()::text and o.metadata->>'mimetype' in ('image/jpeg','image/png','image/webp')
       and (o.metadata->>'size')::bigint between 1 and 5242880)
     or exists(select 1 from laundry_private.ordinary_maintenance_work w where w.photos ? photo_path)
   then raise exception 'INVALID_PHOTO';end if;
  end loop;
  due:=laundry_private.maintenance_next_date(execution,r.every_n,r.unit);
  insert into laundry_private.ordinary_maintenance_work(id,plan_id,executed_on,actor,actor_name,work,problems,notes,next_date,plan_snapshot,photos)
  values((p->>'request_id')::uuid,rid,execution,who->>'email',coalesce(who->>'name',who->>'email'),trim(p->>'work'),trim(p->>'problems'),coalesce(p->>'notes',''),due,to_jsonb(r),p->'photos');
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
