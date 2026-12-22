begin;

-- Keep the same set of product IDs and the same ordering for every caller.
-- Common scopes use simple indexed predicates instead of calling product_matches
-- for every product. Complex scopes continue through the existing matcher.
create or replace function laundry_private.snapshot_products()
returns jsonb
language plpgsql stable set search_path='' as $fn$
declare
 ids text[];
 scope jsonb;
 result jsonb;
begin
 if current_setting('laundry.compact_snapshot',true)='on' then
  scope:=nullif(current_setting('laundry.product_scope',true),'')::jsonb;
 end if;

 if current_setting('laundry.compact_snapshot',true) is distinct from 'on'
    or scope='{}'::jsonb then
  select coalesce(jsonb_agg(g.data order by g.id),'[]'::jsonb)
  into result from public.laundry_products g;
  return result;
 end if;

 ids:=array(
  select jsonb_array_elements_text(coalesce(nullif(current_setting('laundry.product_ids',true),''),'[]')::jsonb)
  union
  select r->>'code' from public.laundry_lots l cross join lateral jsonb_array_elements(l.data->'rows') r
 );

 if scope is null then
  select coalesce(jsonb_agg(g.data order by g.id),'[]'::jsonb)
  into result from public.laundry_products g where g.id=any(ids);
 elsif scope=jsonb_build_object('client',scope->'client') then
  select coalesce(jsonb_agg(g.data order by g.id),'[]'::jsonb)
  into result
  from (
   select unnest(ids) id
   union
   select p.id from public.laundry_products p
   where p.data->>'client'=scope->>'client'
     or (scope->>'client' is null and p.data->>'client' is null)
  ) selected join public.laundry_products g using(id);
 elsif scope='{"prop":"rent"}'::jsonb then
  select coalesce(jsonb_agg(g.data order by g.id),'[]'::jsonb)
  into result
  from (
   select unnest(ids) id
   union
   select p.id from public.laundry_products p where p.data->>'rental'='true'
  ) selected join public.laundry_products g using(id);
 else
  select coalesce(jsonb_agg(g.data order by g.id),'[]'::jsonb)
  into result from public.laundry_products g
  where g.id=any(ids) or laundry_private.product_matches(g.data,scope);
 end if;
 return result;
end $fn$;

commit;
