do $migration$
declare definition text;
begin
 select pg_get_functiondef('laundry_private.mask_stock(text,jsonb)'::regprocedure) into definition;
 if position($old$rows as(select l.*,coalesce(a.packed,0) packed from laundry_private.ddt_lines l left join amounts a on a.line_id=l.id where$old$ in definition)=0 then raise exception 'Unexpected mask stock definition';end if;
 definition:=replace(definition,$old$rows as(select l.*,coalesce(a.packed,0) packed from laundry_private.ddt_lines l left join amounts a on a.line_id=l.id where$old$,$new$rows as(select l.*,coalesce(a.packed,0) packed,last_pack.created_at as last_loaded_at,last_pack.actor_name as last_loaded_by from laundry_private.ddt_lines l left join amounts a on a.line_id=l.id left join lateral (select m.created_at,m.actor_name from laundry_private.mask_movements m where m.line_id=l.id and m.kind='pack' and m.quantity>0 and m.reverses_id is null order by m.created_at desc,m.id desc limit 1) last_pack on true where$new$);
 if position($old$paged as(select * from rows order by data->>'date' desc nulls last,id limit 50 offset offst)$old$ in definition)=0 then raise exception 'Unexpected mask stock definition';end if;
 definition:=replace(definition,$old$paged as(select * from rows order by data->>'date' desc nulls last,id limit 50 offset offst)$old$,$new$paged as(select * from rows order by last_loaded_at desc nulls last,data->>'date' desc nulls last,id limit 50 offset offst)$new$);
 execute definition;
end $migration$;
