-- Read-only proposals: never rewrite the original due date or book a shipment.
create or replace function laundry_private.next_delivery_slot(p_lot jsonb,p_rules jsonb,p_calendar jsonb,p_now timestamp)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb; due_day date; dep text:=coalesce(p_lot->>'departmentId',''); cid text:=p_lot->>'clientId';
begin
 if coalesce(p_lot->>'due','')!~'^\d{4}-\d{2}-\d{2}' then return null;end if;
 due_day:=left(p_lot->>'due',10)::date;
 if due_day>=p_now::date then return null;end if;
 with rules as (
  select s from jsonb_array_elements(coalesce(p_rules,'[]')) s
  where s->>'clientId'=cid and s->>'active'='true'
   and coalesce(s->>'departmentId','') in ('',dep)
   and (nullif(s->>'end','') is null or (s->>'end')::date+(s->>'deliveryDays')::int>=p_now::date)
   and (s->>'start')::date<=p_now::date+366
 ), appointments as (
  select e from jsonb_array_elements(coalesce(p_calendar,'[]')) e
  where e->>'clientId'=cid and coalesce(e->>'departmentId','') in ('',dep)
 ), specific as (
  select dep<>'' and (exists(select 1 from rules where s->>'departmentId'=dep)
    or exists(select 1 from appointments where e->>'departmentId'=dep and nullif(e->>'due','')::timestamp>=p_now
      and (nullif(e->>'recurrenceId','') is null or e->>'exception'='true' or nullif(e->>'lotId','') is not null
       or e->>'arrival' is distinct from e->>'generatedArrival' or e->>'due' is distinct from e->>'generatedDue'))) yes
 ), selected_rules as (
  select s from rules,specific where coalesce(s->>'departmentId','')=case when yes then dep else '' end
 ), selected_events as (
  select e from appointments,specific where coalesce(e->>'departmentId','')=case when yes then dep else '' end
 ), candidates as (
  select (day::date+(s->>'deliveryDays')::int)+coalesce(nullif(s->>'deliveryTime','')::time,time '00:00') delivery,
   case when day::date>=(s->>'start')::date then day::date+coalesce(nullif(s->>'arrivalTime','')::time,time '00:00') end arrival,s->>'id' source_id,'programma arrivi e consegne' source,
   coalesce(s->>'departmentId','') department,s->>'courier' courier,coalesce(s->>'dateOnly','false')='true' date_only
  from selected_rules cross join lateral generate_series(
    -- Existing overdue garments need the next delivery route, not a new processing cycle.
    greatest(p_now::date-(s->>'deliveryDays')::int,(s->>'start')::date-(s->>'deliveryDays')::int),
    least(p_now::date+366,coalesce(nullif(s->>'end','')::date,p_now::date+366)),interval '1 day') day
  where extract(dow from day)::int=(s->>'weekday')::int
   and day::date+(s->>'deliveryDays')::int>=(s->>'start')::date
   and not exists(select 1 from selected_events where e->>'recurrenceId'=s->>'id'
    and e->>'sourceDate'=day::date::text
    and (e->>'cancelled'='true' or e->>'exception'='true' or nullif(e->>'lotId','') is not null
      or e->>'arrival' is distinct from e->>'generatedArrival' or e->>'due' is distinct from e->>'generatedDue'))
  union all
  select nullif(e->>'due','')::timestamp,nullif(e->>'arrival','')::timestamp,e->>'id','appuntamento in calendario',coalesce(e->>'departmentId',''),e->>'courier',false
  from selected_events where coalesce(e->>'cancelled','false')<>'true'
   and (nullif(e->>'recurrenceId','') is null or e->>'exception'='true' or nullif(e->>'lotId','') is not null
    or e->>'arrival' is distinct from e->>'generatedArrival' or e->>'due' is distinct from e->>'generatedDue')
 ), upcoming as (
  select * from candidates where delivery::date>due_day and (case when date_only then delivery::date>=p_now::date else delivery>=p_now end)
    and delivery::date<=p_now::date+366 and delivery::date>=coalesce(nullif(left(p_lot->>'date',10),'')::date,due_day)
  order by delivery,source_id limit 1
 ) select jsonb_build_object('status','scheduled','date',to_char(delivery,'YYYY-MM-DD'),'time',case when date_only then null else to_char(delivery,'HH24:MI') end,'precision',case when date_only then 'day' else 'minute' end,
   'arrival',case when date_only then to_char(arrival,'YYYY-MM-DD') else to_char(arrival,'YYYY-MM-DD"T"HH24:MI') end,'source',source,'sourceId',source_id,
   'scope',case when department='' then 'programma generale del cliente' else 'programma del reparto' end,
   'courier',courier,'meaning','Lotto già entrato: prossimo passaggio utile di consegna, senza aggiungere un nuovo ciclo di lavorazione. Da confermare in base a lavorazioni residue e trasporto. La scadenza originale resta invariata.') into result from upcoming;
 return coalesce(result,jsonb_build_object('status','unavailable','reason','Nessun prossimo appuntamento o programma valido per questo cliente e reparto nei prossimi 12 mesi. Serve confermare una nuova consegna con il responsabile.'));
end $$;
revoke all on function laundry_private.next_delivery_slot(jsonb,jsonb,jsonb,timestamp) from public,anon,authenticated;

create or replace function laundry_private.assistant_next_delivery(p_lot jsonb,p_calendar jsonb)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare cid text; matches int; rules jsonb;
begin
 if coalesce(p_lot->>'due','')='' or left(p_lot->>'due',10)>=to_char(now() at time zone 'Europe/Rome','YYYY-MM-DD') then return null;end if;
 select count(*),min(id) into matches,cid from public.laundry_clients where data->>'name'=p_lot->>'client' and data->>'active' is distinct from 'false';
 if matches<>1 then return jsonb_build_object('status','unavailable','reason','Cliente non identificato in modo univoco: il responsabile deve confermare il programma consegne.');end if;
 select coalesce(jsonb_agg(s.data||jsonb_build_object('id',s.id,'clientId',s.client_id)),'[]') into rules
 from laundry_private.client_schedules s where s.client_id=cid
 and (nullif(s.data->>'departmentId','') is null or exists(select 1 from public.laundry_departments d where d.id=s.data->>'departmentId' and d.client_id=cid and d.active));
 return laundry_private.next_delivery_slot(p_lot||jsonb_build_object('clientId',cid),rules,p_calendar,now() at time zone 'Europe/Rome');
end $$;
revoke all on function laundry_private.assistant_next_delivery(jsonb,jsonb) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.laundry_assistant_briefing()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare who jsonb; d jsonb; own_work jsonb; unassigned jsonb; deliveries jsonb; today text:=to_char(now() at time zone 'Europe/Rome','YYYY-MM-DD');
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
 with lots as (
 select l.id,l.data,counts.total,counts.pending from public.laundry_lots l
 cross join lateral (select count(*) total,count(*) filter(where coalesce(r->>'state','') not in ('Uscito','Dismesso') and coalesce(r->>'lifecycleClosed','false')<>'true' and nullif(r->>'replacedBy','') is null) pending from jsonb_array_elements(coalesce(l.data->'rows','[]')) r) counts
 where coalesce(l.data->>'archived','false')<>'true' and (counts.pending>0 or counts.total=0)
 and (coalesce((who->>'isSuperAdmin')::boolean,false) or coalesce((who#>>'{permissions,production_manage}')::boolean,false)
 or exists(select 1 from jsonb_array_elements(own_work) w cross join lateral jsonb_array_elements(coalesce(nullif(w->'lots','null'::jsonb),'[]')) x where x->>'id'=l.id::text))
 ) select coalesce(jsonb_agg(jsonb_build_object('id',id,'client',data->>'client','due',nullif(data->>'due',''),'nextDelivery',laundry_private.assistant_next_delivery(data,d->'calendars'),'total',total,'remaining',pending) order by nullif(data->>'due','') nulls last,id),'[]') into deliveries from lots;
 return jsonb_build_object('deliveries',deliveries,'name',who->>'name','today',today,'planStale',coalesce(d#>'{plan,stale}','false'),'planFirst',d#>'{plan,first}','planDays',d#>'{plan,days}','assigned',own_work,'unassigned',unassigned,'asOf',now());
end $function$
;
CREATE OR REPLACE FUNCTION laundry_private.assistant_context(p_scope text, p_query text DEFAULT ''::text, p_lot bigint DEFAULT NULL::bigint, p_archived boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d jsonb; result jsonb; total integer; today text:=to_char(now() at time zone 'Europe/Rome','YYYY-MM-DD');
begin
 perform laundry_private.laundry_authenticated('version','{}');

 if p_scope is null or p_scope not in ('activity','lots','machines','guide') or length(coalesce(p_query,''))>120 then raise exception 'INVALID_CONTEXT_FILTER';end if;
 select data into d from public.laundry_production where id=true;
 if p_scope='activity' then
  select jsonb_build_object('planStale',d#>'{plan,stale}',
   'meaning','Assegnazioni e sessioni aperte NON provano presenza attuale. Per capi effettivamente lavorati consultare recorded_work. Orari e turni sono configurazione, non timbrature.',
   'operators',coalesce((select jsonb_agg(x) from (select jsonb_build_object('name',coalesce(m.name,'Operatore non indicato'),'station',o->>'station','skills',o->'skills','active',o->'active','days',o->'days','start',o->'start','end',o->'end','dayHours',o->'dayHours','overrideToday',(select jsonb_agg(v-'email') from jsonb_array_elements(coalesce(d->'overrides','[]')) v where v->>'email'=o->>'email' and v->>'date'=today)) x from jsonb_array_elements(coalesce(d->'operators','[]')) o left join public.laundry_members m on m.email=o->>'email' limit 100) q),'[]'),
   'stations',d->'stations','types',d->'types',
   'openEntrySessions',coalesce((select jsonb_agg(x) from (select jsonb_build_object('operator',coalesce(m.name,'Operatore non indicato'),'lot',s.lot_id,'client',l.data->>'client','lastEntryAt',(select max(laundry_private.assistant_event_time(e->>'time')) from jsonb_array_elements(coalesce(l.data->'events','[]')) e where lower(e->>'actorEmail')=lower(s.email) and e->>'action' ilike 'Entrata%')) x from public.laundry_entry_sessions s join public.laundry_lots l on l.id=s.lot_id left join public.laundry_members m on m.email=s.email where s.closed_at is null and coalesce(l.data->>'archived','false')='false' limit 100) q),'[]'),
   'tasks',coalesce((select jsonb_agg(x) from (select jsonb_build_object('id',t->>'id','title',t->>'title','status',t->>'status','typeId',t->>'typeId','lotIds',t->'lotIds','quantity',t->'quantity','assignee',coalesce(m.name,'Non assegnato'),'allocation',a-'email','sessionsRecorded',jsonb_array_length(coalesce(t->'sessions','[]'))) x from jsonb_array_elements(coalesce(d->'tasks','[]')) t left join lateral (select z from jsonb_array_elements(coalesce(d#>'{plan,allocations}','[]')) z where z->>'taskId'=t->>'id' limit 1) az on true left join lateral(select az.z as a) aa on true left join public.laundry_members m on m.email=case when t->>'status'='pending' and coalesce(t->>'assignee','')<>'' then t->>'assignee' else coalesce(a->>'email',t->>'assignee') end where t->>'status' in ('pending','running','paused') and (p_lot is null or exists(select 1 from jsonb_array_elements_text(coalesce(t->'lotIds','[]')) lid(value) where lid.value=p_lot::text) or exists(select 1 from jsonb_array_elements(coalesce(t->'items','[]')) z where z->>'lotId'=p_lot::text)) order by case t->>'status' when 'running' then 0 when 'paused' then 1 else 2 end,t->>'id' limit 100) q),'[]'),
   'limitPerSection',100,'limited',true) into result;
 elsif p_scope='guide' then
  with ranked as (
   select l.id,l.data,counts.* from public.laundry_lots l
   cross join lateral (select count(*) filter(where r->>'relabel'='true') as labels,
    count(*) filter(where r->>'repair'='true') as repairs,
    count(*) as pending from jsonb_array_elements(coalesce(l.data->'rows','[]')) r
    where coalesce(r->>'state','') not in ('Uscito','Dismesso')
     and coalesce(r->>'lifecycleClosed','false')<>'true' and nullif(r->>'replacedBy','') is null
     and (r->>'relabel'='true' or r->>'repair'='true')) counts
   where coalesce(l.data->>'archived','false')='false' and counts.pending>0
  ), selected as (select * from ranked order by nullif(data->>'due','') nulls last,id limit 20)
  select jsonb_build_object('meaning','Priorità proposte per il reparto cucito, ordinate per consegna. Non sono assegnazioni né prova della presenza di un operatore. Verificare attività assegnate e blocchi prima di cambiare lavoro. La data senza orario non definisce una scadenza oraria.',
   'matches',(select count(*) from ranked),'limit',20,'limited',(select count(*)>20 from ranked),
   'priorityLots',coalesce(jsonb_agg(jsonb_build_object('lot',id,'client',data->>'client','due',data->>'due','nextDelivery',laundry_private.assistant_next_delivery(data,d->'calendars'),'pendingGarments',pending,'labelsPending',labels,'repairsPending',repairs,'notes',left(data->>'notes',1000)) order by nullif(data->>'due','') nulls last,id),'[]')) into result from selected;
 elsif p_scope='lots' then
  with candidates as (select l.* from public.laundry_lots l where (p_lot is null or l.id=p_lot) and (p_archived or coalesce(l.data->>'archived','false')='false') and (coalesce(p_query,'')='' or l.data->>'client' ilike '%'||p_query||'%' or l.data->>'departmentName' ilike '%'||p_query||'%' or l.id::text=p_query or exists(select 1 from jsonb_array_elements(coalesce(l.data->'rows','[]')) r where r->>'code' ilike '%'||p_query||'%'))), selected as (select * from candidates order by id desc limit 30)
  select jsonb_build_object('matches',(select count(*) from candidates),'limit',30,'openingMeaning','opening indica la prima creazione registrata del lotto. date è la data gestionale e non prova un orario. opening null significa orario di apertura non disponibile; non usare prima scansione o inizio lavaggio come apertura.','lots',coalesce(jsonb_agg(jsonb_build_object('lot',id,'client',data->>'client','department',data->>'departmentName','archived',data->'archived','state',data->>'state','date',data->>'date','opening',(select jsonb_build_object('recordedAt',a.created_at,'dateRome',to_char(a.created_at at time zone 'Europe/Rome','DD/MM/YYYY'),'timeRome',to_char(a.created_at at time zone 'Europe/Rome','HH24:MI:SS'),'timezone','Europe/Rome','operator',coalesce(m.name,'Nome non disponibile'),'source','lot_create') from public.laundry_audit a left join public.laundry_members m on m.email=a.actor_email where a.action='lot_create' and a.details->>'id'=selected.id::text order by a.id limit 1),'due',data->>'due','nextDelivery',laundry_private.assistant_next_delivery(data,d->'calendars'),'notes',left(data->>'notes',2000),'sewingPending',(select jsonb_build_object('labels',count(*) filter(where r->>'relabel'='true'),'repairs',count(*) filter(where r->>'repair'='true'),'garments',count(*) filter(where r->>'repair'='true' or r->>'relabel'='true')) from jsonb_array_elements(coalesce(data->'rows','[]')) r where coalesce(r->>'state','') not in ('Uscito','Dismesso') and coalesce(r->>'lifecycleClosed','false')<>'true' and nullif(r->>'replacedBy','') is null),'garments',jsonb_array_length(coalesce(data->'rows','[]')),'states',(select coalesce(jsonb_object_agg(state,n),'{}') from (select coalesce(r->>'state','Non indicato') state,count(*) n from jsonb_array_elements(coalesce(data->'rows','[]')) r group by 1) s),'rows',case when p_lot is not null then (select coalesce(jsonb_agg(x),'[]') from (select jsonb_build_object('code',r->>'code','state',r->>'state','washed',r->'washed','foldedAt',r->>'foldedAt','requiresDrying',r->'requiresDrying','dryState',r->>'dryState','repair',r->'repair','relabel',r->'relabel','verify',r->'verify') x from jsonb_array_elements(coalesce(data->'rows','[]')) r limit 100) rr) else null end,'rowLimit',100)),'[]')) into result from selected;
 else
  select jsonb_build_object('meaning','Stato registrato al momento della lettura. expectedEnd è una stima, non la conferma fisica di fine ciclo.',
   'machines',d->'machines',
   'carts',coalesce((select jsonb_agg(x) from (select jsonb_build_object('cart',b.cart_number,'lot',b.lot_id,'client',l.data->>'client','machine',b.machine_name,'program',b.program_name,'state',b.state,'capacity',b.capacity,'quantity',(select count(*) from public.laundry_wash_items i where i.batch_id=b.id),'startedAt',b.started_at,'expectedEnd',b.expected_end,'archived',b.archived_at is not null) x from public.laundry_wash_batches b join public.laundry_lots l on l.id=b.lot_id where (p_archived or b.archived_at is null) and (p_lot is null or b.lot_id=p_lot) and (coalesce(p_query,'')='' or b.machine_name ilike '%'||p_query||'%' or b.program_name ilike '%'||p_query||'%' or b.cart_number::text=p_query) order by b.created_at desc limit 100) q),'[]'),'limit',100,'limited',true) into result;
 end if;
 return jsonb_build_object('asOf',statement_timestamp(),'dateRome',today,'scope',p_scope,'data',result);
end$function$
;

