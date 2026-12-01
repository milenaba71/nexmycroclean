-- A read-only briefing for the authenticated active member; no AI quota consumed.
create or replace function public.laundry_assistant_briefing()
returns jsonb language plpgsql security definer set search_path='' as $$
declare who jsonb; d jsonb; own_work jsonb; unassigned jsonb; today text:=to_char(now() at time zone 'Europe/Rome','YYYY-MM-DD');
begin
 who:=laundry_private.laundry_authenticated('version','{}')->'user';
 if auth.uid() is null or nullif(who->>'email','') is null then raise exception 'FORBIDDEN' using errcode='42501';end if;
 select data into d from public.laundry_production where id=true;
 with tasks as (
 select t from jsonb_array_elements(coalesce(d->'tasks','[]')) t
 union all select t from jsonb_array_elements(coalesce(d#>'{plan,lotTasks}','[]')) t where not exists(select 1 from jsonb_array_elements(coalesce(d->'tasks','[]')) x where x->>'id'=t->>'id')
 ), items as (
 select t,a,coalesce(nullif(t->>'assignee',''),a->>'email') assignee
 from tasks left join lateral(select a from jsonb_array_elements(coalesce(d#>'{plan,allocations}','[]')) a where a->>'taskId'=t->>'id' limit 1) z on true
 where coalesce(t->>'status','pending') not in ('completed','cancelled')
 ), selected as (
 select jsonb_build_object('id',t->>'id','title',t->>'title','due',t->>'due','quantity',t->'quantity','status',t->>'status','segments',coalesce(a->'segments',a->'machineSpans','[]'),'lots',(select jsonb_agg(jsonb_build_object('id',l.id,'client',l.data->>'client')) from public.laundry_lots l where exists(select 1 from jsonb_array_elements(coalesce(t->'items','[]')) i where i->>'lotId'=l.id::text))) item,assignee,t->>'due' due,t->>'id' id
 from items where assignee=who->>'email' or assignee is null
 )
 select coalesce((select jsonb_agg(item order by due nulls last,id) from (select * from selected where assignee=who->>'email' order by due nulls last,id limit 20) s),'[]'),coalesce((select jsonb_agg(item order by due nulls last,id) from (select * from selected where assignee is null order by due nulls last,id limit 5) s),'[]') into own_work,unassigned;
 return jsonb_build_object('name',who->>'name','today',today,'planStale',coalesce(d#>'{plan,stale}','false'),'planFirst',d#>'{plan,first}','planDays',d#>'{plan,days}','assigned',own_work,'unassigned',unassigned,'asOf',now());
end $$;
revoke all on function public.laundry_assistant_briefing() from public,anon;
grant execute on function public.laundry_assistant_briefing() to authenticated;
