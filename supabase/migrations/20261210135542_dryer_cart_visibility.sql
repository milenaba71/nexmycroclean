-- Return the stable cart number with drying cards, including completed cycles.
DO $patch$
DECLARE definition text; anchor text:='''batchId'',b2.id,''lotId'',b2.lot_id';
BEGIN
 definition:=pg_get_functiondef('laundry_private.dry_cycle_control(text,jsonb)'::regprocedure);
 IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'DRY_CART_SOURCE_CHANGED';END IF;
 definition:=replace(definition,anchor,'''batchId'',b2.id,''cartNumber'',b2.cart_number,''lotId'',b2.lot_id');
 EXECUTE definition;
END $patch$;
