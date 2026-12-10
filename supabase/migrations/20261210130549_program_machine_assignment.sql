-- Optional per-program machine assignment; legacy programs retain type-wide compatibility.
-- Guards complement existing RPC permission, kind, capacity and state checks.
CREATE OR REPLACE FUNCTION laundry_private.assert_program_machine(program text, machine text)
RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE assigned text;
BEGIN
 SELECT nullif(t->>'machineId','') INTO assigned
 FROM public.laundry_production p CROSS JOIN LATERAL jsonb_array_elements(p.data->'types') t
 WHERE p.id AND t->>'id'=program AND t->>'mode'='machine';
 IF assigned IS NOT NULL AND assigned IS DISTINCT FROM machine THEN
  RAISE EXCEPTION 'PROGRAM_MACHINE_MISMATCH';
 END IF;
END $$;
REVOKE ALL ON FUNCTION laundry_private.assert_program_machine(text,text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION laundry_private.guard_cycle_program_machine()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 -- Interruptions, resets and completion retain their original recorded machine.
 IF TG_OP='UPDATE' THEN
  IF NEW.program_id IS NOT DISTINCT FROM OLD.program_id
    AND NEW.machine_id IS NOT DISTINCT FROM OLD.machine_id
    AND NOT (NEW.state='running' AND OLD.state IS DISTINCT FROM 'running') THEN RETURN NEW; END IF;
 END IF;
 PERFORM laundry_private.assert_program_machine(NEW.program_id,NEW.machine_id);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION laundry_private.guard_cycle_program_machine() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_wash_program_machine BEFORE INSERT OR UPDATE ON public.laundry_wash_batches
 FOR EACH ROW EXECUTE FUNCTION laundry_private.guard_cycle_program_machine();
CREATE TRIGGER guard_dry_program_machine BEFORE INSERT OR UPDATE ON public.laundry_dry_cycles
 FOR EACH ROW EXECUTE FUNCTION laundry_private.guard_cycle_program_machine();

CREATE OR REPLACE FUNCTION laundry_private.guard_item_program_machine()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE b record;
BEGIN
 -- Also cover scanning into an existing cart from a stale browser session.
 SELECT program_id,machine_id INTO b FROM public.laundry_wash_batches WHERE id=NEW.batch_id;
 IF FOUND THEN PERFORM laundry_private.assert_program_machine(b.program_id,b.machine_id); END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION laundry_private.guard_item_program_machine() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_item_program_machine BEFORE INSERT OR UPDATE OF batch_id ON public.laundry_wash_items
 FOR EACH ROW EXECUTE FUNCTION laundry_private.guard_item_program_machine();

CREATE OR REPLACE FUNCTION laundry_private.guard_program_machine_config()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE t jsonb; task jsonb; old_task jsonb; allocation jsonb;
BEGIN
 FOR t IN SELECT value FROM jsonb_array_elements(NEW.data->'types')
   WHERE value->>'mode'='machine' AND nullif(value->>'machineId','') IS NOT NULL LOOP
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.data->'machines') m
    WHERE m->>'id'=t->>'machineId' AND m->>'kind'=t->>'machineKind') THEN
   RAISE EXCEPTION 'PROGRAM_MACHINE_MISMATCH';
  END IF;
 END LOOP;
 -- A stale saved plan must not start a task on another machine after reassignment.
 FOR task IN SELECT value FROM jsonb_array_elements(NEW.data->'tasks') WHERE value->>'status'='running' LOOP
  old_task:=NULL;
  IF TG_OP='UPDATE' THEN
   SELECT value INTO old_task FROM jsonb_array_elements(OLD.data->'tasks') WHERE value->>'id'=task->>'id';
  END IF;
  IF old_task->>'status'='running' THEN CONTINUE; END IF;
  SELECT value INTO t FROM jsonb_array_elements(NEW.data->'types') WHERE value->>'id'=task->>'typeId';
  IF t->>'mode'='machine' AND nullif(t->>'machineId','') IS NOT NULL THEN
   SELECT value INTO allocation FROM jsonb_array_elements(NEW.data#>'{plan,allocations}') WHERE value->>'taskId'=task->>'id';
   IF t->>'machineId' IS DISTINCT FROM allocation->>'machineId' THEN RAISE EXCEPTION 'PROGRAM_MACHINE_MISMATCH'; END IF;
  END IF;
 END LOOP;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION laundry_private.guard_program_machine_config() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_program_machine_config BEFORE INSERT OR UPDATE OF data ON public.laundry_production
 FOR EACH ROW EXECUTE FUNCTION laundry_private.guard_program_machine_config();
