-- Only per-account summaries. A new asset version starts a fresh record.
create table laundry_private.course_activity (
 member uuid not null references auth.users(id) on delete cascade,
 asset text not null,
 version text not null,
 touched timestamptz not null default now(),
 played int4multirange not null default '{}',
 primary key(member,asset,version)
);
alter table laundry_private.course_activity enable row level security;
revoke all on laundry_private.course_activity from public,anon,authenticated;

create function laundry_private.course_activity_api(action text, item text, version_id text, segments jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor jsonb;
 ranges_seen int4multirange;
 result jsonb;
begin
 actor:=laundry_private.laundry_authenticated('version','{}')->'user';
 if not coalesce(actor->>'role' in ('admin','operator','viewer'),false) then raise exception 'ACCESS_DENIED';end if;
 if action='report' then
  if not coalesce((actor->>'isSuperAdmin')::boolean,false) then raise exception 'ACCESS_DENIED' using errcode='42501';end if;
  select jsonb_agg(jsonb_build_object('name',m.name,'email',m.email,'visits',coalesce(v.items,'{}'::jsonb)) order by m.name,m.email)
  into result
  from public.laundry_members m join auth.users u on lower(u.email)=m.email
  left join lateral (
   select jsonb_object_agg(a.asset,jsonb_build_object('at',a.touched,'seconds',
     (select coalesce(sum(upper(s)-lower(s)),0)/1000.0 from unnest(a.played) s))) items
   from laundry_private.course_activity a
   where a.member=u.id and (a.asset='catalog' or exists(select from public.nex_course_files f where f.asset_id=a.asset and f.file_name=a.version))
  ) v on true
  where m.active and m.role in ('admin','operator','viewer') and u.email_confirmed_at is not null
  and not coalesce(u.is_anonymous,false) and (u.banned_until is null or u.banned_until<=now()) and u.deleted_at is null;
  return coalesce(result,'[]');
 elsif action='visit' then
  item:='catalog';version_id:='';
 elsif action in ('pdf','mp4') and right(item,3)=action and exists(select from public.nex_course_files f where f.asset_id=item and f.file_name=version_id) then
  if action='mp4' then
   if jsonb_typeof(segments) is distinct from 'array' or jsonb_array_length(segments) not between 1 and 200 then raise exception 'INVALID_SEGMENTS';end if;
   select range_agg(int4range(a,b,'[)')) into ranges_seen from
     (select (x->>0)::int a,(x->>1)::int b from jsonb_array_elements(segments) x) q
     where a>=0 and b>a and b<=14400000;
   if ranges_seen is null then raise exception 'INVALID_SEGMENTS';end if;
  end if;
 else raise exception 'INVALID_COURSE';end if;
 insert into laundry_private.course_activity as t(member,asset,version,played)
 values(auth.uid(),item,version_id,coalesce(ranges_seen,'{}'))
 on conflict(member,asset,version) do update set touched=greatest(t.touched,excluded.touched),played=t.played+excluded.played;
 return jsonb_build_object('admin',coalesce((actor->>'isSuperAdmin')::boolean,false));
end$$;
revoke all on function laundry_private.course_activity_api(text,text,text,jsonb) from public,anon,authenticated;
grant execute on function laundry_private.course_activity_api(text,text,text,jsonb) to authenticated;
create function public.nex_training(action text,item text default null,version_id text default null,segments jsonb default null)
returns jsonb language sql security invoker set search_path='' as $$
 select laundry_private.course_activity_api(action,item,version_id,segments)
$$;
revoke all on function public.nex_training(text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.nex_training(text,text,text,jsonb) to authenticated;
