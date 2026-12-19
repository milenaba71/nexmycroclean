alter table laundry_private.meeting_minutes add column interested text[] not null default '{}';
alter table laundry_private.chat_messages
 add column meeting_id uuid references laundry_private.meeting_minutes(id);
create index chat_messages_meeting_delivery on laundry_private.chat_messages(meeting_id) where meeting_id is not null;

create function laundry_private.deliver_meeting_pdf(meeting uuid) returns integer
language plpgsql set search_path='' as $$
declare
 entry laundry_private.meeting_minutes;
 recipients text[];
 message uuid:=gen_random_uuid();
 sender text;
begin
 -- Serialize automatic and manual deliveries, including repeated requests.
 select * into entry from laundry_private.meeting_minutes where id=meeting and state='ready' for update;
 if not found then return 0;end if;
 select array_agg(member.email) into recipients
 from public.laundry_members member
 where member.active and member.email<>entry.organizer
  and member.email=any(entry.attendees||entry.interested)
  and not exists(
   select 1 from laundry_private.chat_messages c
   join laundry_private.chat_recipients r on r.message_id=c.id
   where c.meeting_id=entry.id and r.email=member.email
  );
 if coalesce(cardinality(recipients),0)=0 then return 0;end if;
 select coalesce(nullif(btrim(name),''),email) into sender
 from public.laundry_members where email=entry.organizer;
 insert into laundry_private.chat_messages(id,sender_email,sender_name,body,meeting_id)
 values(message,entry.organizer,coalesce(sender,'Verbali e riunioni'),
        entry.title||' · Verbale disponibile. Apri il PDF e conferma la lettura.',entry.id);
 insert into laundry_private.chat_recipients(message_id,email,recipient_name)
 select message,email,coalesce(nullif(btrim(name),''),email)
 from public.laundry_members where email=any(recipients);
 return cardinality(recipients);
end $$;
revoke all on function laundry_private.deliver_meeting_pdf(uuid) from public,anon,authenticated;

create function laundry_private.meeting_deliver_on_ready() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform laundry_private.deliver_meeting_pdf(new.id);
 return new;
end $$;
revoke all on function laundry_private.meeting_deliver_on_ready() from public,anon,authenticated;
create trigger meeting_deliver_on_ready after update of state on laundry_private.meeting_minutes
 for each row when (new.state='ready' and old.state is distinct from new.state)
 execute function laundry_private.meeting_deliver_on_ready();

create function public.laundry_meeting_delivery(p_action text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 actor text:=laundry_private.laundry_authenticated('version','{}')->'user'->>'email';
 entry laundry_private.meeting_minutes;
 additions text[];
 sent integer:=0;
begin
 select * into entry from laundry_private.meeting_minutes where id=(p->>'id')::uuid and organizer=actor for update;
 if not found then raise exception 'MEETING_FORBIDDEN';end if;
 if p_action='send' then
  if entry.state='interrupted' then raise exception 'MEETING_INTERRUPTED';end if;
  if jsonb_typeof(p->'recipients') is distinct from 'array' or jsonb_array_length(p->'recipients')>20
   then raise exception 'MEETING_INVALID_RECIPIENTS';end if;
  select coalesce(array_agg(distinct lower(btrim(email))),'{}') into additions
  from jsonb_array_elements_text(p->'recipients') as r(email);
  if exists(select 1 from unnest(additions) e where e is null or e=actor
   or not exists(select 1 from public.laundry_members where email=e and active))
   then raise exception 'MEETING_INVALID_RECIPIENTS';end if;
  if cardinality(additions)>0 then
   update laundry_private.meeting_minutes
   set interested=array(select distinct e from unnest(entry.interested||additions) e where not e=any(entry.attendees))
   where id=entry.id returning * into entry;
  end if;
  sent:=laundry_private.deliver_meeting_pdf(entry.id);
 elsif p_action<>'details' then raise exception 'MEETING_INVALID_ACTION';
 end if;
 return jsonb_build_object('state',entry.state,'sent',sent,'recipients',
  coalesce((select jsonb_agg(to_jsonb(row_data) order by row_data.name,row_data.email) from (
   select member.email,coalesce(nullif(btrim(member.name),''),member.email) as name,
    member.email=any(entry.attendees) as attended,member.active,
    min(message.created_at) as sent_at,max(receipt.read_at) as read_at
   from public.laundry_members member
   left join laundry_private.chat_recipients receipt on receipt.email=member.email and exists(
    select 1 from laundry_private.chat_messages c where c.id=receipt.message_id and c.meeting_id=entry.id)
   left join laundry_private.chat_messages message on message.id=receipt.message_id
   where member.email<>actor and member.email=any(entry.attendees||entry.interested)
   group by member.email,member.name,member.active
  ) row_data),'[]'::jsonb));
end $$;
revoke all on function public.laundry_meeting_delivery(text,jsonb) from public,anon;
grant execute on function public.laundry_meeting_delivery(text,jsonb) to authenticated;

-- PDF access follows the authorized distribution. Audio stays restricted to the organizer.
create or replace function laundry_private.meeting_file_allowed(path text, upload boolean) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from laundry_private.meeting_minutes m
  join auth.users u on u.id=auth.uid()
  join public.laundry_members a on a.email=lower(u.email) and a.active
  where case when upload then m.organizer=a.email and m.state='uploading' and path=m.audio_path
    else (m.organizer=a.email and m.state in ('uploading','queued','processing','ready','failed') and path=m.audio_path)
     or (m.state='ready' and (m.organizer=a.email or a.email=any(m.attendees||m.interested))
      and path=m.id::text||'/verbale.pdf') end
 )
$$;

do $migration$
declare
 source text:=pg_get_functiondef('public.laundry_meeting_minutes(text,jsonb)'::regprocedure);
 anchor constant text:=$anchor$actor=any(entry.attendees)$anchor$;
begin
 if strpos(source,anchor)=0 then raise exception 'Unexpected meeting archive definition';end if;
 execute replace(source,anchor,$change$actor=any(entry.attendees||entry.interested)$change$);
end
$migration$;
