begin;

do $migration$
declare
  definition text := pg_get_functiondef('laundry_private.edit_selected_products(text[],jsonb,bigint)'::regprocedure);
  allowed_fields constant text := $old$field_key not in ('type','size','color','client','dept','name','ARMADIO','POSIZIONE','ESTERNA','NOTE','estimatedBirthDate','personalization')$old$;
  fields_with_lot constant text := $new$field_key not in ('type','size','color','client','dept','name','ARMADIO','POSIZIONE','ESTERNA','LOTTO','NOTE','estimatedBirthDate','personalization')$new$;
begin
  if strpos(definition, allowed_fields)=0 then
    raise exception 'Unexpected field list in edit_selected_products';
  end if;
  execute replace(definition, allowed_fields, fields_with_lot);
end
$migration$;

commit;
