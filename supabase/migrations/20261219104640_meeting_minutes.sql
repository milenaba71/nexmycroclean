create table laundry_private.meeting_minutes (
 id uuid primary key default gen_random_uuid(),
 room_id uuid not null references laundry_private.video_rooms(id),
 organizer text not null,
 attendees text[] not null,
 title text not null,
 state text not null default 'recording' check (state in ('recording','uploading','queued','processing','ready','failed','interrupted')),
 created_at timestamptz not null default now(),
 ended_at timestamptz,
 audio_path text,
 transcript text,
 claim_id uuid,
 claimed_at timestamptz
);
alter table laundry_private.meeting_minutes enable row level security;
revoke all on laundry_private.meeting_minutes from public,anon,authenticated;
create unique index meeting_one_recording_per_room on laundry_private.meeting_minutes(room_id) where state='recording';

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('meeting-minutes','meeting-minutes',false,18874368,array['audio/webm','audio/mp4','application/pdf']);

create function laundry_private.meeting_file_allowed(path text, upload boolean) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from laundry_private.meeting_minutes m
  join auth.users u on u.id=auth.uid()
  join public.laundry_members a on a.email=lower(u.email) and a.active
  where case when upload then m.organizer=a.email and m.state='uploading' and path=m.audio_path
    else (m.organizer=a.email and m.state in ('uploading','queued','processing','ready','failed') and path=m.audio_path)
     or (m.state='ready' and a.email=any(m.attendees) and path=m.id::text||'/verbale.pdf') end
 )
$$;
revoke all on function laundry_private.meeting_file_allowed(text,boolean) from public,anon;
grant execute on function laundry_private.meeting_file_allowed(text,boolean) to authenticated;
create policy meeting_audio_upload on storage.objects for insert to authenticated
 with check(bucket_id='meeting-minutes' and laundry_private.meeting_file_allowed(name,true));
create policy meeting_read on storage.objects for select to authenticated
 using(bucket_id='meeting-minutes' and laundry_private.meeting_file_allowed(name,false));

create function public.laundry_meeting_minutes(p_action text,p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 actor text := laundry_private.laundry_authenticated('version','{}')->'user'->>'email';
 requested_room uuid;
 m laundry_private.meeting_minutes;
 roster text[];
 recording_format text;
begin
 if nullif(actor,'') is null then raise exception 'MEETING_FORBIDDEN';end if;
 if p_action='list' then
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
   select entry.id,entry.title,entry.created_at,entry.ended_at,case
    when state='recording' and (r.ended_at is not null or entry.created_at<now()-interval '61 minutes') then 'interrupted'
    when state='processing' and claimed_at<now()-interval '8 minutes' then 'failed'
    else state end as state,
    entry.organizer=actor as can_manage,
    case when entry.organizer=actor then entry.audio_path end as audio_path
   from laundry_private.meeting_minutes entry join laundry_private.video_rooms r on r.id=entry.room_id
   where entry.organizer=actor or (entry.state='ready' and actor=any(entry.attendees))
   order by entry.created_at desc
  ) x),'[]'::jsonb);
 end if;
 if p_action='start' then
  requested_room:=(p->>'room_id')::uuid;
  perform 1 from laundry_private.video_rooms r where r.id=requested_room and r.host=actor
   and r.ended_at is null and r.expires_at>now() for update;
  if not found or not exists(select 1 from laundry_private.video_participants q where q.room_id=requested_room
   and q.email=actor and q.state='joined' and q.seen_at>now()-interval '150 seconds') then raise exception 'MEETING_FORBIDDEN';end if;
  update laundry_private.meeting_minutes set state='interrupted',ended_at=now()
   where room_id=requested_room and state='recording' and created_at<now()-interval '61 minutes';
  select array_agg(distinct q.email) into roster from laundry_private.video_participants q
   where q.room_id=requested_room and q.state='joined' and q.guest_token_hash is null;
  insert into laundry_private.meeting_minutes(room_id,organizer,attendees,title)
   values(requested_room,actor,roster,'Riunione del '||to_char(now() at time zone 'Europe/Rome','DD/MM/YYYY, HH24:MI'))
   returning * into m;
  return jsonb_build_object('id',m.id);
 end if;

 select * into m from laundry_private.meeting_minutes where id=(p->>'id')::uuid and organizer=actor for update;
 if not found then raise exception 'MEETING_FORBIDDEN';end if;
 if p_action='stop' then
  recording_format:=p->>'format';
  if recording_format is null or recording_format not in ('webm','mp4') then raise exception 'MEETING_INVALID_AUDIO';end if;
  if m.state='recording' then
   select array_agg(distinct emails.email) into roster from (
    select unnest(m.attendees) as email
    union all
    select q.email from laundry_private.video_participants q where q.room_id=m.room_id
     and q.seen_at>=m.created_at and q.guest_token_hash is null
   ) emails;
   update laundry_private.meeting_minutes set state='uploading',ended_at=now(),attendees=roster,
    audio_path=m.id::text||'/audio.'||recording_format where id=m.id returning * into m;
  end if;
  if m.audio_path is null then raise exception 'MEETING_INVALID_AUDIO';end if;
  return jsonb_build_object('path',m.audio_path,'state',m.state);
 elsif p_action='interrupt' then
  update laundry_private.meeting_minutes set state='interrupted',ended_at=now()
   where id=m.id and state='recording';
  return jsonb_build_object('ok',true);
 elsif p_action='submit' then
  if m.state='uploading' and exists(select 1 from storage.objects where bucket_id='meeting-minutes' and name=m.audio_path) then
   update laundry_private.meeting_minutes set state='queued' where id=m.id returning * into m;
  end if;
  if m.state not in ('queued','processing','failed','ready') then raise exception 'MEETING_AUDIO_MISSING';end if;
  return jsonb_build_object('id',m.id,'state',m.state);
 end if;
 raise exception 'MEETING_INVALID_ACTION';
end $$;
revoke all on function public.laundry_meeting_minutes(text,jsonb) from public,anon;
grant execute on function public.laundry_meeting_minutes(text,jsonb) to authenticated;

-- Only the worker can store drafts or publish the indexed PDF after an authenticated request.
create function public.laundry_meeting_worker(p_action text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare m laundry_private.meeting_minutes; new_claim uuid:=gen_random_uuid();
begin
 select * into m from laundry_private.meeting_minutes where id=(p->>'id')::uuid for update;
 if not found then return null;end if;
 if p_action='claim' then
  if m.state not in ('queued','failed') and not (m.state='processing' and m.claimed_at<now()-interval '8 minutes') then return null;end if;
  update laundry_private.meeting_minutes set state='processing',claim_id=new_claim,claimed_at=now() where id=m.id;
  return jsonb_build_object('claim',new_claim,'title',m.title,'audio_path',m.audio_path,'transcript',m.transcript);
 end if;
 if m.state<>'processing' or m.claim_id is distinct from (p->>'claim')::uuid then return null;end if;
 if p_action='transcript' then
  if length(p->>'text') not between 1 and 250000 then raise exception 'MEETING_INVALID_TRANSCRIPT';end if;
  update laundry_private.meeting_minutes set transcript=p->>'text' where id=m.id;
 elsif p_action='ready' then
  if not exists(select 1 from storage.objects where bucket_id='meeting-minutes' and name=m.id::text||'/verbale.pdf') then raise exception 'MEETING_PDF_MISSING';end if;
  update laundry_private.meeting_minutes set state='ready',claim_id=null,transcript=null where id=m.id;
 elsif p_action='failed' then
  update laundry_private.meeting_minutes set state='failed',claim_id=null where id=m.id;
 else
  raise exception 'MEETING_INVALID_ACTION';
 end if;
 return jsonb_build_object('ok',true);
end $$;
revoke all on function public.laundry_meeting_worker(text,jsonb) from public,anon,authenticated;
grant execute on function public.laundry_meeting_worker(text,jsonb) to service_role;

-- Give the current recording status to both internal participants and invited guests.
do $migration$
declare
 source text:=pg_get_functiondef('laundry_private.video_api(text,jsonb,boolean)'::regprocedure);
 anchor constant text:=$anchor$'self', own.peer_id,$anchor$;
begin
 if strpos(source,anchor)=0 then raise exception 'Unexpected video polling definition';end if;
 execute replace(source,anchor,anchor||$addition$
   'recording', exists(select 1 from laundry_private.meeting_minutes m where m.room_id=room.id
    and m.state='recording' and m.created_at>now()-interval '61 minutes'),$addition$);
end
$migration$;
