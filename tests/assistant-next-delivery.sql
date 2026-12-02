-- Run inside a transaction, then ROLLBACK. Synthetic inputs, no production data writes.
do $$
declare l jsonb:='{"clientId":"test-client","departmentId":"test-dept","date":"2026-11-20","due":"2026-11-27"}';
 r jsonb:='{"id":"test-rule","clientId":"test-client","departmentId":"test-dept","active":true,"weekday":5,"deliveryDays":7,"arrivalTime":"08:00","deliveryTime":"09:00","start":"2026-11-01","end":""}';
 t timestamp:='2026-12-02 18:00'; x jsonb; e jsonb; generic jsonb;
begin
 x:=laundry_private.next_delivery_slot(l,jsonb_build_array(r),'[]',t);
 if x->>'date' is distinct from '2026-12-04' or x->>'time' is distinct from '09:00' then raise exception 'weekly delivery failed: %',x;end if;
 -- A source arrival before today can still produce the next delivery.
 if x->>'arrival' is distinct from '2026-11-27T08:00' then raise exception 'arrival offset lost';end if;
 generic:=r||'{"id":"general","departmentId":null,"weekday":4,"deliveryDays":0}'::jsonb;
 x:=laundry_private.next_delivery_slot(l,jsonb_build_array(generic,r),'[]',t);
 if x->>'date' is distinct from '2026-12-04' or x->>'scope' is distinct from 'programma del reparto' then raise exception 'department precedence';end if;
 x:=laundry_private.next_delivery_slot(l,jsonb_build_array(generic),'[]',t);
 if x->>'date' is distinct from '2026-12-03' or x->>'scope' is distinct from 'programma generale del cliente' then raise exception 'general fallback';end if;
 x:=laundry_private.next_delivery_slot(l,jsonb_build_array(r||'{"departmentId":"another"}'),'[]',t);
 if x->>'status' is distinct from 'unavailable' then raise exception 'wrong department included';end if;
 x:=laundry_private.next_delivery_slot(l,jsonb_build_array(r||'{"active":false}'),'[]',t);
 if x->>'status' is distinct from 'unavailable' then raise exception 'inactive included';end if;
 x:=laundry_private.next_delivery_slot(l,jsonb_build_array(r||'{"end":"2026-11-20"}'),'[]',t);
 if x->>'status' is distinct from 'unavailable' then raise exception 'expired included';end if;
 x:=laundry_private.next_delivery_slot(l,jsonb_build_array(r||'{"end":"2026-11-27"}'),'[]',t);
 if x->>'date' is distinct from '2026-12-04' then raise exception 'final valid arrival missing';end if;
 e:='{"id":"exception","clientId":"test-client","departmentId":"test-dept","recurrenceId":"test-rule","sourceDate":"2026-11-27","arrival":"2026-11-27T08:00","due":"2026-12-04T09:00","cancelled":true}';
 x:=laundry_private.next_delivery_slot(l,jsonb_build_array(r),jsonb_build_array(e),t);
 if x->>'date' is distinct from '2026-12-11' then raise exception 'cancelled recurrence regenerated: %',x;end if;
 x:=laundry_private.next_delivery_slot(l,jsonb_build_array(r),jsonb_build_array(e||'{"cancelled":false,"exception":true,"due":"2026-12-05T10:00"}'),t);
 if x->>'date' is distinct from '2026-12-05' then raise exception 'moved appointment ignored';end if;
 x:=laundry_private.next_delivery_slot(l,jsonb_build_array(r||'{"weekday":3,"deliveryDays":0}'),'[]',t);
 if x->>'date' is distinct from '2026-12-09' then raise exception 'past time today proposed';end if;
 x:=laundry_private.next_delivery_slot(l,jsonb_build_array(r||'{"weekday":3,"deliveryDays":0,"deliveryTime":"19:00"}'),'[]',t);
 if x->>'date' is distinct from '2026-12-02' then raise exception 'future time today skipped';end if;
 x:=laundry_private.next_delivery_slot(l,jsonb_build_array(r||'{"start":"2026-12-10"}'),'[]',t);
 if x->>'date' is distinct from '2026-12-11' then raise exception 'next delivery route after validity start ignored';end if;
 x:=laundry_private.next_delivery_slot(l,'[]',jsonb_build_array(e||'{"recurrenceId":null,"cancelled":false,"due":"2026-12-03T10:00"}'),t);
 if x->>'date' is distinct from '2026-12-03' then raise exception 'manual appointment ignored';end if;
 x:=laundry_private.next_delivery_slot(l||'{"departmentId":null}',jsonb_build_array(r),'[]',t);
 if x->>'status' is distinct from 'unavailable' then raise exception 'missing department guessed';end if;
 x:=laundry_private.next_delivery_slot(l||'{"due":"2026-12-02"}',jsonb_build_array(r),'[]',t);
 if x is not null then raise exception 'non-overdue rescheduled';end if;
 x:=laundry_private.next_delivery_slot(l,jsonb_build_array(r||'{"weekday":4,"dateOnly":true,"arrivalTime":null,"deliveryTime":null}'),'[]',t);
 if x->>'date' is distinct from '2026-12-03' or x->>'time' is not null then raise exception 'day-only pattern invented an hour: %',x;end if;
 x:=laundry_private.next_delivery_slot(l,jsonb_build_array(r||'{"weekday":3,"dateOnly":true,"arrivalTime":null,"deliveryTime":null}'),'[]',t);
 if x->>'date' is distinct from '2026-12-02' then raise exception 'day-only today skipped';end if;
 -- Regression: Thursday delivery starts Dec 3; old garments do not wait until Dec 10.
 x:=laundry_private.next_delivery_slot(l,jsonb_build_array(r||'{"weekday":4,"start":"2026-12-03","arrivalTime":"15:00","deliveryTime":"15:00"}'),'[]',t);
 if x->>'date' is distinct from '2026-12-03' or x->>'time' is distinct from '15:00' or x->>'arrival' is not null then raise exception 'overdue lot incorrectly assigned a new seven-day cycle: %',x;end if;
 -- A general route serves any department; do not make a new weekly cycle per department.
 x:=laundry_private.next_delivery_slot(l||'{"departmentId":"other-dept"}',jsonb_build_array(r||'{"departmentId":null,"weekday":4,"start":"2026-12-03","deliveryTime":"15:00"}'),'[]',t);
 if x->>'date' is distinct from '2026-12-03' then raise exception 'general route not used for all departments';end if;
 if l->>'due' is distinct from '2026-11-27' then raise exception 'original due modified';end if;
end $$;
select 'PASS: 20 next delivery cases, no production writes' result;
