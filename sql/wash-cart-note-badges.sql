create function laundry_private.wash_cart_note_badges(p_batches uuid[])
returns table(batch_id uuid, has_note boolean, revision bigint)
language plpgsql security definer set search_path='' as $$
begin
 perform laundry_private.laundry_authenticated('version','{}'::jsonb);
 if coalesce(cardinality(p_batches),0)>200 then raise exception 'INVALID_CART_SELECTION'; end if;
 return query select requested.id,coalesce(n.note<>'',false),coalesce(n.revision,0)
 from (select distinct unnest(p_batches) id) requested
 left join laundry_private.wash_cart_notes n on n.batch_id=requested.id;
end $$;

create function public.laundry_wash_cart_note_badges(p_batches uuid[])
returns table(batch_id uuid, has_note boolean, revision bigint)
language sql security invoker set search_path='' as $$
 select * from laundry_private.wash_cart_note_badges(p_batches);
$$;

revoke all on function laundry_private.wash_cart_note_badges(uuid[]), public.laundry_wash_cart_note_badges(uuid[]) from public,anon,authenticated;
grant execute on function laundry_private.wash_cart_note_badges(uuid[]), public.laundry_wash_cart_note_badges(uuid[]) to authenticated;
