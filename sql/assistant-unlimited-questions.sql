-- Unlimited questions for active authenticated members. Retain historical usage.
create or replace function public.laundry_assistant_quota(p_consume boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare who jsonb;
begin
 who:=laundry_private.laundry_authenticated('version','{}')->'user';
 if auth.uid() is null or nullif(who->>'email','') is null then raise exception 'FORBIDDEN' using errcode='42501';end if;
 return jsonb_build_object('allowed',true,'remaining',null,'unlimited',true,'canEdit',coalesce((who#>>'{permissions,assistant_edit}')::boolean,false));
end $$;
revoke all on function public.laundry_assistant_quota(boolean) from public,anon;
grant execute on function public.laundry_assistant_quota(boolean) to authenticated;
