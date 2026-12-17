-- Rooms and signaling are private. Audio and video travel through WebRTC.
create table laundry_private.video_rooms (
 id uuid primary key,
 host text,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now() + interval '4 hours',
 ended_at timestamptz
);

create table laundry_private.video_participants (
 room_id uuid not null references laundry_private.video_rooms(id),
 email text not null,
 peer_id uuid not null unique default gen_random_uuid(),
 state text not null check (state in ('invited', 'joined', 'declined', 'left')),
 seen_at timestamptz,
 guest_token_hash bytea unique,
 guest_session_hash bytea unique,
 guest_name text,
 primary key (room_id, email)
);

create index video_participants_email on laundry_private.video_participants(email, state);

create table laundry_private.video_signals (
 room_id uuid not null,
 sender text not null,
 recipient text not null,
 kind text not null check (kind in ('offer', 'answer')),
 sdp text check (length(sdp) between 4 and 65536),
 primary key (room_id, sender, recipient, kind),
 foreign key (room_id, sender) references laundry_private.video_participants(room_id, email) on update cascade,
 foreign key (room_id, recipient) references laundry_private.video_participants(room_id, email) on update cascade
);

alter table laundry_private.video_rooms enable row level security;
alter table laundry_private.video_participants enable row level security;
alter table laundry_private.video_signals enable row level security;
revoke all on laundry_private.video_rooms, laundry_private.video_participants, laundry_private.video_signals from public, anon, authenticated;

create function laundry_private.video_ice(p_peer uuid, p_expiry timestamptz) returns jsonb
language plpgsql set search_path = '' as $$
declare
 relay_url text;
 relay_secret text;
 relay_user text;
begin
 select max(decrypted_secret) filter (where name = 'video_turn_url'),
        max(decrypted_secret) filter (where name = 'video_turn_secret')
 into relay_url, relay_secret from vault.decrypted_secrets
 where name in ('video_turn_url', 'video_turn_secret');
 if relay_url ~ '^turns?:[^[:space:]]+$' and nullif(relay_secret, '') is not null then
  relay_user := floor(extract(epoch from p_expiry))::text || ':' || p_peer;
  return jsonb_build_array(jsonb_build_object('urls', relay_url, 'username', relay_user,
   'credential', encode(extensions.hmac(relay_user, relay_secret, 'sha1'), 'base64')));
 end if;
 return '[]'::jsonb;
end $$;

revoke all on function laundry_private.video_ice(uuid,timestamptz) from public, anon, authenticated;

create function laundry_private.video_api(p_action text, p jsonb, p_guest boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
 actor text;
 room_id_value uuid;
 room laundry_private.video_rooms;
 own laundry_private.video_participants;
 invitees text[];
 peer text;
 signal_kind text;
 signal_sdp text;
 guest_link bytea;
 guest_session bytea;
 guest_label text;
begin
 if p_guest then
  if p_action in ('preview', 'join') then
   if coalesce(p->>'token', '') !~ '^[a-f0-9]{32}$' then return jsonb_build_object('ended', true); end if;
   select * into own from laundry_private.video_participants
   where guest_token_hash = sha256(convert_to(p->>'token', 'UTF8'));
  elsif p_action in ('poll', 'signal', 'leave', 'ice') then
   if coalesce(p->>'session', '') !~ '^[a-f0-9]{32}$' then return jsonb_build_object('ended', true); end if;
   select * into own from laundry_private.video_participants
   where guest_session_hash = sha256(convert_to(p->>'session', 'UTF8'));
  else
   raise exception 'VIDEO_FORBIDDEN';
  end if;
  if own.room_id is null or own.guest_token_hash is null then return jsonb_build_object('ended', true); end if;
  actor := own.email;
  room_id_value := own.room_id;
 else
  select m.email into actor from auth.users u join public.laundry_members m on m.email = lower(u.email)
  where u.id = auth.uid() and m.active;
  if actor is null then raise exception 'VIDEO_FORBIDDEN'; end if;
  room_id_value := (p->>'id')::uuid;
  if p_action = 'ice' then return laundry_private.video_ice(auth.uid(), now() + interval '4 hours'); end if;
 end if;

 if p_action = 'invites' then
  return coalesce((select jsonb_agg(to_jsonb(invitation) order by invitation.created_at desc) from (
   select r.id, coalesce(m.name, m.email) as host_name, r.created_at
   from laundry_private.video_participants q join laundry_private.video_rooms r on r.id = q.room_id
   join laundry_private.video_participants h on h.room_id = r.id and h.email = r.host
   join public.laundry_members m on m.email = h.email and m.active
   where q.email = actor and q.state = 'invited' and r.ended_at is null
   and r.created_at > now() - interval '90 seconds' and r.expires_at > now()
   and h.state = 'joined' and h.seen_at > now() - interval '150 seconds'
   order by r.created_at desc limit 5
  ) invitation), '[]'::jsonb);
 end if;

 if room_id_value is null then raise exception 'VIDEO_ROOM_NOT_FOUND'; end if;

 if not p_guest and p_action in ('start', 'join') then
  -- One live room per user. Lock before checking, including across requests on different devices.
  perform pg_advisory_xact_lock(hashtextextended('mycroclean-video:' || actor, 0));
  if exists (
   select 1 from laundry_private.video_participants q join laundry_private.video_rooms r on r.id = q.room_id
   join laundry_private.video_participants h on h.room_id = r.id and h.email = r.host
   join public.laundry_members m on m.email = h.email and m.active
   where q.email = actor and q.state = 'joined' and q.seen_at > now() - interval '150 seconds'
   and r.id <> room_id_value and r.ended_at is null and r.expires_at > now()
   and h.state = 'joined' and h.seen_at > now() - interval '150 seconds'
  ) then raise exception 'VIDEO_BUSY'; end if;
 end if;

 if p_action = 'start' then
  if p->>'guest_token' is not null then
   if p->>'guest_token' !~ '^[a-f0-9]{32}$' then raise exception 'VIDEO_INVALID_RECIPIENTS'; end if;
   guest_link := sha256(convert_to(p->>'guest_token', 'UTF8'));
  end if;
  if jsonb_typeof(p->'recipients') is distinct from 'array' then raise exception 'VIDEO_INVALID_RECIPIENTS'; end if;
  if jsonb_array_length(p->'recipients') + (guest_link is not null)::integer not between 1 and 5 then
   raise exception 'VIDEO_INVALID_RECIPIENTS';
  end if;
  select array_agg(distinct lower(btrim(value)) order by lower(btrim(value))) into invitees
  from jsonb_array_elements_text(p->'recipients');
  if exists (select 1 from unnest(invitees) as invitee(email) where email is null or email = actor or not exists (
   select 1 from public.laundry_members m where m.email = invitee.email and m.active
  )) then raise exception 'VIDEO_INVALID_RECIPIENTS'; end if;

  insert into laundry_private.video_rooms(id, host) values (room_id_value, actor) on conflict (id) do nothing;
  if found then
   insert into laundry_private.video_participants(room_id, email, state, seen_at)
   values (room_id_value, actor, 'joined', now());
   insert into laundry_private.video_participants(room_id, email, state)
   select room_id_value, email, 'invited' from unnest(invitees) as invitee(email);
   if guest_link is not null then
    insert into laundry_private.video_participants(room_id, email, state, guest_token_hash)
    values (room_id_value, 'guest:' || gen_random_uuid(), 'invited', guest_link);
   end if;
  elsif not exists (select 1 from laundry_private.video_rooms where id = room_id_value and host = actor)
   or invitees is distinct from (select array_agg(email order by email) from laundry_private.video_participants
   where room_id = room_id_value and email <> actor and guest_token_hash is null)
   or guest_link is distinct from (select guest_token_hash from laundry_private.video_participants
   where room_id = room_id_value and guest_token_hash is not null) then
   raise exception 'VIDEO_ROOM_NOT_FOUND';
  end if;
  return jsonb_build_object('ok', true);
 end if;

 select q.* into own from laundry_private.video_participants q where q.room_id = room_id_value and q.email = actor;
 if not found then raise exception 'VIDEO_ROOM_NOT_FOUND'; end if;
 select * into room from laundry_private.video_rooms where id = room_id_value for update;
 if not found then return jsonb_build_object('ended', true); end if;
 -- Read state again after locking, so a concurrent join, leave, or decline is visible.
 select * into own from laundry_private.video_participants where room_id = room.id and email = actor;

 if p_action = 'leave' then
  if actor = room.host then
   update laundry_private.video_rooms set ended_at = now() where id = room.id and ended_at is null;
  end if;
  update laundry_private.video_participants set state = 'left' where room_id = room.id and email = actor and state = 'joined';
  update laundry_private.video_signals set sdp = null
  where room_id = room.id and sdp is not null and (room.host = actor or actor in (sender, recipient));
  return jsonb_build_object('ok', true);
 end if;

 if room.ended_at is not null or room.expires_at <= now() or not exists (
  select 1 from laundry_private.video_participants q join public.laundry_members m on m.email = q.email and m.active
  where q.room_id = room.id and q.email = room.host and q.state = 'joined' and q.seen_at > now() - interval '150 seconds'
 ) then return jsonb_build_object('ended', true); end if;

 if p_action = 'decline' then
  update laundry_private.video_participants set state = 'declined' where room_id = room.id and email = actor and state = 'invited';
  return jsonb_build_object('ok', true);
 end if;

 if p_guest and p_action = 'preview' then
  if own.state <> 'invited' or room.created_at <= now() - interval '10 minutes' then
   return jsonb_build_object('ended', true);
  end if;
  select coalesce(nullif(btrim(name), ''), 'Un collega Mycroclean') into guest_label
  from public.laundry_members where email = room.host and active;
  return jsonb_build_object('host_name', guest_label);
 end if;

 if p_guest and p_action = 'join' then
  if coalesce(p->>'session', '') !~ '^[a-f0-9]{32}$' then raise exception 'VIDEO_FORBIDDEN'; end if;
  guest_session := sha256(convert_to(p->>'session', 'UTF8'));
  if own.state = 'invited' and room.created_at > now() - interval '10 minutes' then
   guest_label := btrim(p->>'name');
   if guest_label is null or char_length(guest_label) not between 1 and 60 or guest_label ~ '[[:cntrl:]]' then
    raise exception 'VIDEO_INVALID_NAME';
   end if;
   update laundry_private.video_participants set state = 'joined', seen_at = now(),
   guest_session_hash = guest_session, guest_name = guest_label where room_id = room.id and email = actor;
   return jsonb_build_object('ok', true);
  end if;
  if own.guest_session_hash is distinct from guest_session then return jsonb_build_object('ended', true); end if;
 elsif p_action = 'join' and own.state = 'invited' and room.created_at > now() - interval '90 seconds' then
  update laundry_private.video_participants set state = 'joined', seen_at = now() where room_id = room.id and email = actor;
  return jsonb_build_object('ok', true);
 end if;
 if own.state <> 'joined' or coalesce(own.seen_at <= now() - interval '150 seconds', true) then
  return jsonb_build_object('ended', true);
 end if;
 if p_action = 'join' then return jsonb_build_object('ok', true); end if;
 if p_action = 'ice' then return laundry_private.video_ice(own.peer_id, room.expires_at); end if;

 if p_action = 'signal' then
  signal_kind := p->>'kind'; signal_sdp := p->>'sdp';
  if p->>'peer' is null or signal_kind is null or signal_kind not in ('offer', 'answer')
   or signal_sdp is null or left(signal_sdp, 3) <> 'v=0' or length(signal_sdp) > 65536 then
   raise exception 'VIDEO_INVALID_SIGNAL';
  end if;
  select q.email into peer from laundry_private.video_participants q
  left join public.laundry_members m on m.email = q.email and m.active
  where q.room_id = room.id and q.peer_id = (p->>'peer')::uuid and q.email <> actor
  and q.state = 'joined' and q.seen_at > now() - interval '150 seconds'
  and (q.guest_session_hash is not null or m.email is not null);
  if peer is null then return jsonb_build_object('peer_left', true); end if;
  insert into laundry_private.video_signals(room_id, sender, recipient, kind, sdp)
  values (room.id, actor, peer, signal_kind, signal_sdp) on conflict do nothing;
  return jsonb_build_object('ok', true);
 end if;

 if p_action = 'poll' then
  if own.seen_at < now() - interval '15 seconds' then
   update laundry_private.video_participants set seen_at = now() where room_id = room.id and email = actor;
  end if;
  return jsonb_build_object(
   'self', own.peer_id,
   'people', coalesce((select jsonb_agg(jsonb_build_object('id', q.peer_id,
    'name', coalesce(q.guest_name, nullif(btrim(m.name), ''), case when q.guest_token_hash is not null then 'Ospite' else 'Collega Mycroclean' end),
    'guest', q.guest_token_hash is not null,
    'state', case when q.state = 'invited' and room.created_at <= now() -
                       case when q.guest_token_hash is null then interval '90 seconds' else interval '10 minutes' end then 'missed'
                  when q.state = 'joined' and q.seen_at <= now() - interval '150 seconds' then 'left'
                  else q.state end) order by coalesce(q.guest_name,m.name), q.peer_id)
    from laundry_private.video_participants q left join public.laundry_members m on m.email = q.email and m.active
    where q.room_id = room.id and q.email <> actor and (actor = room.host or q.state = 'joined')
    and (q.guest_token_hash is not null or m.email is not null)), '[]'::jsonb),
   'signals', coalesce((select jsonb_agg(jsonb_build_object('peer', q.peer_id, 'type', s.kind, 'sdp', s.sdp))
    from laundry_private.video_signals s join laundry_private.video_participants q on q.room_id=s.room_id and q.email=s.sender
    left join public.laundry_members m on m.email = q.email and m.active
    where s.room_id = room.id and s.recipient = actor and s.sdp is not null and q.state = 'joined'
    and (q.guest_session_hash is not null or m.email is not null)
    and q.seen_at > now() - interval '150 seconds'), '[]'::jsonb));
 end if;
 raise exception 'VIDEO_INVALID_ACTION';
end $$;

revoke all on function laundry_private.video_api(text,jsonb,boolean) from public, anon, authenticated;
grant usage on schema laundry_private to authenticated;
grant execute on function laundry_private.video_api(text,jsonb,boolean) to authenticated;

create function public.laundry_video_call(p_action text, p jsonb default '{}') returns jsonb
language sql security invoker set search_path = '' as $$ select laundry_private.video_api(p_action,p,false) $$;
revoke all on function public.laundry_video_call(text,jsonb) from public, anon;
grant execute on function public.laundry_video_call(text,jsonb) to authenticated;

-- This entry point has access only to guest actions scoped by a link or session capability.
create function public.laundry_video_guest(p_action text, p jsonb default '{}') returns jsonb
language sql security definer set search_path = '' as $$ select laundry_private.video_api(p_action,p,true) $$;
revoke all on function public.laundry_video_guest(text,jsonb) from public, anon, authenticated;
grant execute on function public.laundry_video_guest(text,jsonb) to anon, authenticated;

-- Clear identities, invitation credentials and connection metadata after a room ends.
create function laundry_private.video_redact_expired() returns void
language plpgsql set search_path = '' as $$
declare expired_ids uuid[];
begin
 with expired as (
  update laundry_private.video_rooms r set host = null, ended_at = coalesce(r.ended_at, now())
  where r.host is not null and (r.ended_at is not null or r.expires_at <= now()
   or not exists (select 1 from laundry_private.video_participants h
    where h.room_id = r.id and h.email = r.host and h.state = 'joined'
    and h.seen_at > now() - interval '150 seconds'))
  returning id
 ) select array_agg(id) into expired_ids from expired;

 if expired_ids is null then return; end if;
 update laundry_private.video_signals set sdp = null where room_id = any(expired_ids) and sdp is not null;
 update laundry_private.video_participants set email = peer_id::text, state = 'left', seen_at = null,
 guest_token_hash = null, guest_session_hash = null, guest_name = null where room_id = any(expired_ids);
end $$;

revoke all on function laundry_private.video_redact_expired() from public, anon, authenticated;
select cron.schedule('mycroclean-expire-video-calls', '*/10 * * * *', 'select laundry_private.video_redact_expired();');
