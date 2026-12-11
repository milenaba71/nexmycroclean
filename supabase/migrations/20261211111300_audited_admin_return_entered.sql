-- A stale tab cannot reverse dispatch. An administrator may do so only with an
-- exact before/after audit authorization created in the same transaction.
do $patch$
declare src text; old text; replacement text;
begin
 select pg_get_functiondef('laundry_private.normalize_fold_dispatch()'::regprocedure) into src;
 old:=$old$   and exists(select 1 from jsonb_array_elements(old.data->'events') e where e->>'code'=r->>'code' and e->>'source'='fold_auto_exit') then$old$;
 replacement:=$new$   and exists(select 1 from jsonb_array_elements(old.data->'events') e where e->>'code'=r->>'code' and e->>'source'='fold_auto_exit')
   and not (r->>'state'='Entrato' and r->>'completed'='false' and not (r ? 'foldedAt') and exists(
    select 1 from public.laundry_audit a
    join public.laundry_members m on lower(m.email)=lower(a.actor_email) and m.active and m.role='admin'
    join auth.users u on u.id=auth.uid() and lower(u.email)=lower(m.email)
    where a.action='admin_lot_return_entered' and a.actor_id=auth.uid()::text
     and a.details->>'transaction_id'=txid_current()::text and a.details->>'lotId'=new.id::text
     and a.details->'previousLot'=old.data and a.details->'restoredRows'=new.data->'rows'
   )) then$new$;
 if (length(src)-length(replace(src,old,'')))/length(old)<>1 then raise exception 'NORMALIZE_DISPATCH_SOURCE_CHANGED';end if;
 execute replace(src,old,replacement);
end $patch$;
