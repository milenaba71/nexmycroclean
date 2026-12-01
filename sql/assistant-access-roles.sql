-- Reading/conversation is available to every active authenticated member.
-- Training is opt-in for administrators; data edits keep their separate existing permissions.
do $patch$
declare d text;
begin
 d:=pg_get_functiondef('laundry_private.permission_set(text)'::regprocedure);
 if position('''assistant_train''' in d)=0 then
  d:=replace(d,'''assistant_edit'']','''assistant_edit'',''assistant_train'']');
  d:=replace(d,'''planning_delete'',''production_type_delete'',''products_delete''','''planning_delete'',''production_type_delete'',''products_delete'',''assistant_train''');
  d:=replace(d,'key_name=''assistant_edit''','key_name in (''assistant_edit'',''assistant_train'')');
  if position('''assistant_train'']' in d)=0 then raise exception 'PERMISSION_SET_SOURCE_CHANGED';end if;
  execute d;
 end if;
 d:=pg_get_functiondef('laundry_private.permissions_control(text,jsonb)'::regprocedure);
 if position('''assistant_train''' in d)=0 then
  d:=replace(d,'''assistant_edit'') or jsonb_typeof','''assistant_edit'',''assistant_train'') or jsonb_typeof');
  d:=replace(d,'''planning_delete'',''production_type_delete'',''products_delete''','''planning_delete'',''production_type_delete'',''products_delete'',''assistant_train''');
  d:=replace(d,'caps-''production_type_delete''-''products_delete''-''assistant_edit''','caps-''production_type_delete''-''products_delete''-''assistant_edit''-''assistant_train''');
  d:=replace(d,'update public.laundry_members set role=role_value','if not (caps ? ''assistant_train'') then caps:=caps||jsonb_build_object(''assistant_train'',role_value=''admin'' and coalesce((old_row.permissions->>''assistant_train'')::boolean,false));end if; update public.laundry_members set role=role_value');
  if position('''assistant_train'') or jsonb_typeof' in d)=0 then raise exception 'PERMISSIONS_CONTROL_SOURCE_CHANGED';end if;
  execute d;
 end if;
 d:=pg_get_functiondef('laundry_private.assistant_work(text,text,text,bigint)'::regprocedure);
 d:=replace(d,'perform laundry_private.require_permission(''assistant_edit'');','');execute d;
 d:=pg_get_functiondef('public.laundry_assistant_quota(boolean)'::regprocedure);
 d:=replace(d,'perform laundry_private.require_permission(''assistant_edit'');','');
 d:=regexp_replace(d,'if caller is null or \(coalesce\(who->>''role''.*?then','if caller is null then','n');
 if position('if caller is null then' in d)=0 then raise exception 'QUOTA_SOURCE_CHANGED';end if;execute d;
 d:=pg_get_functiondef('laundry_private.assistant_knowledge(text,jsonb)'::regprocedure);
 d:=replace(d,'can_train:=coalesce((who->>''isSuperAdmin'')::boolean,false);','can_train:=coalesce((who->>''isSuperAdmin'')::boolean,false) or (who->>''role''=''admin'' and coalesce((who#>>''{permissions,assistant_train}'')::boolean,false));');
 d:=replace(d,'perform laundry_private.require_permission(''super'');','if can_train is not true then raise exception ''TRAINING_PERMISSION_REQUIRED'';end if;');
 if position('TRAINING_PERMISSION_REQUIRED' in d)=0 then raise exception 'KNOWLEDGE_SOURCE_CHANGED';end if;execute d;
end $patch$;
