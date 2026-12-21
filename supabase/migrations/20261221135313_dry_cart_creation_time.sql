-- Carry the original wash cart creation time through the drying phase.
DO $patch$
DECLARE
 definition text;
 anchor constant text := '''cartNumber'',b2.cart_number,''lotId'',b2.lot_id';
 updated constant text := '''cartNumber'',b2.cart_number,''cartCreatedAt'',b2.created_at,''lotId'',b2.lot_id';
BEGIN
 definition := pg_get_functiondef('laundry_private.dry_cycle_control(text,jsonb)'::regprocedure);
 IF strpos(definition,updated)>0 THEN RETURN; END IF;
 IF (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 THEN
  RAISE EXCEPTION 'DRY_CART_SOURCE_CHANGED';
 END IF;
 EXECUTE replace(definition,anchor,updated);
END $patch$;
