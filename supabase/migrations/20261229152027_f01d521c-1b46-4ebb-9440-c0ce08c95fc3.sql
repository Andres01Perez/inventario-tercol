DO $patch$
DECLARE v_def text; v_new text;
BEGIN
  v_def := pg_get_functiondef('public.erp_carga_aplicar(text, uuid, jsonb, date, text, text, jsonb, jsonb, jsonb, text)'::regprocedure);
  v_new := replace(v_def, 'fecha_corte, creado_por, conciliacion)', 'fecha_corte, creado_por, conciliacion, created_at)');
  v_new := replace(v_new, 'coalesce(_conciliacion, ''[]''::jsonb))', 'coalesce(_conciliacion, ''[]''::jsonb), clock_timestamp())');
  IF v_new = v_def OR position('clock_timestamp()' in v_new) = 0 OR position('conciliacion, created_at)' in v_new) = 0 THEN
    RAISE EXCEPTION 'No se pudo actualizar erp_carga_aplicar';
  END IF;
  EXECUTE v_new;
END $patch$;