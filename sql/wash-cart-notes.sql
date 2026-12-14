create table laundry_private.wash_cart_notes (
 batch_id uuid primary key references public.laundry_wash_batches(id) on delete cascade,
 note text not null check (char_length(note)<=2000),
 revision bigint not null check (revision>0)
);
alter table laundry_private.wash_cart_notes enable row level security;
revoke all on laundry_private.wash_cart_notes from public, anon, authenticated;

create function laundry_private.wash_cart_note(p_batch uuid,p_note text,p_revision bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare saved laundry_private.wash_cart_notes;
begin
 perform laundry_private.laundry_authenticated('version','{}'::jsonb);
 if not exists(select 1 from public.laundry_wash_batches where id=p_batch) then raise exception 'CART_NOT_FOUND'; end if;
 if p_note is null then
  select * into saved from laundry_private.wash_cart_notes where batch_id=p_batch;
 else
  perform laundry_private.require_permission('lots_work');
  if p_revision is null or p_revision<0 or char_length(p_note)>2000 then raise exception 'INVALID_CART_NOTE'; end if;
  if p_revision=0 then
   insert into laundry_private.wash_cart_notes values(p_batch,btrim(p_note),1)
   on conflict do nothing returning * into saved;
  else
   update laundry_private.wash_cart_notes set note=btrim(p_note),revision=revision+1
   where batch_id=p_batch and revision=p_revision returning * into saved;
  end if;
  if not found then raise exception 'CART_NOTE_CONFLICT'; end if;
 end if;
 return jsonb_build_object('note',coalesce(saved.note,''),'revision',coalesce(saved.revision,0));
end $$;
create function public.laundry_wash_cart_note(p_batch uuid,p_note text default null,p_revision bigint default null)
returns jsonb language sql security invoker set search_path='' as $$
 select laundry_private.wash_cart_note(p_batch,p_note,p_revision);
$$;
revoke all on function laundry_private.wash_cart_note(uuid,text,bigint),public.laundry_wash_cart_note(uuid,text,bigint) from public,anon,authenticated;
grant execute on function laundry_private.wash_cart_note(uuid,text,bigint),public.laundry_wash_cart_note(uuid,text,bigint) to authenticated;
