begin;

-- Individual confirmations are separate from the lot's sample and its history.
create table laundry_private.quality_item_verifications (
 id bigint generated always as identity primary key,
 lot_id bigint not null references public.laundry_lots(id) on delete cascade,
 code text not null,
 sample_revision bigint not null,
 fingerprint text not null,
 checked_at timestamptz not null default clock_timestamp(),
 actor_id uuid not null,
 actor_name text not null,
 outcome text not null check (outcome in ('pass','fail')),
 checks jsonb not null check (jsonb_typeof(checks)='object'),
 notes text not null,
 evidence text not null
);
create index quality_item_verifications_latest
 on laundry_private.quality_item_verifications(lot_id,code,id desc);
alter table laundry_private.quality_item_verifications enable row level security;
revoke all on laundry_private.quality_item_verifications from public,anon,authenticated;
revoke all on sequence laundry_private.quality_item_verifications_id_seq from public,anon,authenticated;

create function laundry_private.quality_individual_item_ready(lid bigint, r jsonb)
returns boolean language sql stable set search_path='' as $$
 select coalesce(laundry_private.quality_row_ready_for_lot(lid,r),false)
  and not exists(select 1 from unnest(array['held','discard','discardForReturn','discardReview','rewash','rewashPending']) f(key)
   where r->>f.key='true');
$$;

create function laundry_private.quality_individual_fingerprint(r jsonb)
returns text language sql stable set search_path='' as $$
 select md5(jsonb_build_object(
  'sample_fingerprint',laundry_private.quality_sample_fingerprint(r),
  'washed',r->'washed','wash_batch',r->'washBatchId','dry_state',r->'dryState','dry_cycle',r->'dryCycleId',
  'folded_at',r->'foldedAt','work',coalesce(r->'repairWork','[]')
 )::text);
$$;

create function laundry_private.quality_individual_candidates(
 lid bigint, lot_rows jsonb, samples_value jsonb, sample_candidates jsonb, only_code text default null
) returns jsonb language plpgsql stable set search_path='' as $$
begin
 if sample_candidates<>'[]' or coalesce(jsonb_array_length(samples_value),0)<>3
  or exists(select 1 from jsonb_array_elements(samples_value) s
    where s->>'outcome' is distinct from 'pass' or not exists(
     select 1 from jsonb_array_elements(lot_rows) r where r->>'code'=s->>'code' and r->>'state'='Uscito'))
  or (select (outcome='pass' and sample_code is not null) from public.laundry_quality_checks
    where lot_id=lid order by lot_revision desc limit 1) is distinct from true
 then return '[]'; end if;

 return (select coalesce(jsonb_agg(r->>'code' order by position),'[]')
  from jsonb_array_elements(lot_rows) with ordinality as x(r,position)
  where (only_code is null or r->>'code'=only_code)
    and laundry_private.quality_individual_item_ready(lid,r)
    and not laundry_private.quality_released(lid,r));
end;
$$;
revoke all on function laundry_private.quality_individual_item_ready(bigint,jsonb) from public,anon,authenticated;
revoke all on function laundry_private.quality_individual_fingerprint(jsonb) from public,anon,authenticated;
revoke all on function laundry_private.quality_individual_candidates(bigint,jsonb,jsonb,jsonb,text) from public,anon,authenticated;

do $migration$
declare
 definition text;
 release_lookup text := $old$  return coalesce(latest.scope->>(r->>'code')=laundry_private.quality_sample_fingerprint(r),false);$old$;
 scan_payload text := $old$   result:=result||jsonb_build_object(
    'can_record_sample',laundry_private.quality_sample_candidates(
      lid,l->'rows',config.samples,config.expanded,additional_allowed)<>'[]',
    'sample_limit_reached',jsonb_array_length(config.samples)>=3);$old$;
 full_options text := $old$  'sample_candidates',laundry_private.quality_sample_candidates(lid,l->'rows',config.samples,config.expanded,additional_allowed),$old$;
 record_anchor text := $old$  code:=p->>'sample_code';
  if not exists(select 1 from jsonb_array_elements(l->'rows') r where r->>'code'=code and laundry_private.quality_row_ready_for_lot(lid,r)) then raise exception 'QUALITY_SAMPLE_NOT_READY';end if;
  samples_value:=config.samples; expanded_value:=config.expanded;$old$;
begin
 select pg_get_functiondef('laundry_private.quality_released(bigint,jsonb)'::regprocedure) into definition;
 if strpos(definition,release_lookup)=0 then raise exception 'Unexpected quality_released definition';end if;
 definition:=replace(definition,release_lookup,$new$  if coalesce(latest.scope->>(r->>'code')=laundry_private.quality_sample_fingerprint(r),false) then return true;end if;
  return laundry_private.quality_individual_item_ready(lid,r) and coalesce((
   select item.outcome='pass' and item.sample_revision=latest.lot_revision
    and item.fingerprint=laundry_private.quality_individual_fingerprint(r)
   from laundry_private.quality_item_verifications item where item.lot_id=lid and item.code=r->>'code'
   order by item.id desc limit 1
  ),false);$new$);
 execute definition;

 select pg_get_functiondef('laundry_private.quality_control(text,jsonb)'::regprocedure) into definition;
 if strpos(definition,scan_payload)=0 or strpos(definition,full_options)=0 or strpos(definition,record_anchor)=0
  or strpos(definition,'if p_action in (''enable'',''record'') then')=0
 then raise exception 'Unexpected quality_control definition';end if;

 definition:=replace(definition,
  'additional_allowed boolean;',
  'additional_allowed boolean; candidate_samples jsonb; individual_options jsonb; individual_row jsonb; individual_fingerprint text; individual_last laundry_private.quality_item_verifications;');
 definition:=replace(definition,'''read'',''enable'',''record'',''report''','''read'',''enable'',''record'',''report'',''verify_item''');
 definition:=replace(definition,'if p_action in (''enable'',''record'') then','if p_action in (''enable'',''record'',''verify_item'') then');
 definition:=replace(definition,'if p_action=''record'' then','if p_action in (''record'',''verify_item'') then');
 definition:=replace(definition,scan_payload,$new$   candidate_samples:=laundry_private.quality_sample_candidates(
    lid,l->'rows',config.samples,config.expanded,additional_allowed);
   result:=result||jsonb_build_object(
    'can_record_sample',candidate_samples<>'[]',
    'sample_limit_reached',jsonb_array_length(config.samples)>=3,
    'can_verify_item',laundry_private.quality_individual_candidates(
      lid,l->'rows',config.samples,candidate_samples,code)<>'[]');$new$);
 definition:=replace(definition,record_anchor,$new$  code:=case when p_action='verify_item' then p->>'item_code' else p->>'sample_code' end;
  select value into individual_row from jsonb_array_elements(l->'rows') where value->>'code'=code;
  if individual_row is null or not laundry_private.quality_row_ready_for_lot(lid,individual_row)
   then raise exception 'QUALITY_SAMPLE_NOT_READY';end if;
  samples_value:=config.samples; expanded_value:=config.expanded;
  if p_action='verify_item' then
   if length(notes_value)<3 then raise exception 'QUALITY_REASON_REQUIRED';end if;
   select * into latest from public.laundry_quality_checks where lot_id=lid order by lot_revision desc limit 1;
   -- Lock the garment while recording its identity and work. A retry uses the same evidence.
   perform 1 from public.laundry_products where id=code for update;
   if not found then raise exception 'QUALITY_SAMPLE_NOT_READY';end if;
   individual_fingerprint:=laundry_private.quality_individual_fingerprint(individual_row);
   if p->>'item_fingerprint' is distinct from individual_fingerprint then raise exception 'REVISION_CONFLICT';end if;
   select * into individual_last from laundry_private.quality_item_verifications v
    where v.lot_id=lid and v.code=p->>'item_code' order by v.id desc limit 1;
   if individual_last.id is not null and individual_last.sample_revision=latest.lot_revision
    and individual_last.fingerprint=individual_fingerprint and individual_last.actor_id=auth.uid()
    and individual_last.outcome=status_value and individual_last.checks=checks_value
    and individual_last.notes=notes_value and individual_last.evidence=evidence_value
   then return jsonb_build_object('released',laundry_private.quality_released(lid,individual_row));end if;
   additional_allowed:=laundry_private.quality_additional_sample_allowed(lid,l->'rows',samples_value,expanded_value);
   candidate_samples:=laundry_private.quality_sample_candidates(lid,l->'rows',samples_value,expanded_value,additional_allowed);
   if not (laundry_private.quality_individual_candidates(lid,l->'rows',samples_value,candidate_samples,code) ? code)
    then raise exception 'QUALITY_INDIVIDUAL_UNAVAILABLE';end if;
   insert into laundry_private.quality_item_verifications
    (lot_id,code,sample_revision,fingerprint,actor_id,actor_name,outcome,checks,notes,evidence)
    values(lid,code,latest.lot_revision,individual_fingerprint,auth.uid(),coalesce(actor->>'name',''),
     status_value,checks_value,notes_value,evidence_value);
   update public.laundry_meta set revision=revision+1 where id;
   return jsonb_build_object('released',laundry_private.quality_released(lid,individual_row));
  end if;$new$);
 definition:=replace(definition,
  'coalesce(config.expanded,false));' || E'\n' || ' select jsonb_build_object',
  'coalesce(config.expanded,false));' || E'\n'
   || ' candidate_samples:=laundry_private.quality_sample_candidates(lid,l->''rows'',config.samples,config.expanded,additional_allowed);' || E'\n'
   || ' individual_options:=laundry_private.quality_individual_candidates(lid,l->''rows'',config.samples,candidate_samples);' || E'\n'
   || ' select jsonb_build_object');
 definition:=replace(definition,full_options,$new$  'sample_candidates',candidate_samples,
  'individual_candidates',individual_options,
  'individual_fingerprints',coalesce((select jsonb_object_agg(r->>'code',laundry_private.quality_individual_fingerprint(r))
    from jsonb_array_elements(l->'rows') r where individual_options ? (r->>'code')),'{}'),
  'individual_checks',coalesce((select jsonb_agg(to_jsonb(v)-'fingerprint'-'actor_id' order by v.id desc)
    from laundry_private.quality_item_verifications v where v.lot_id=lid),'[]'),$new$);
 execute definition;
end $migration$;

commit;
