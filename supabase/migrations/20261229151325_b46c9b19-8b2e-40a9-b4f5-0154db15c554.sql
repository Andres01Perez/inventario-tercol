DO $patch$
DECLARE v_def text; v_new text;
BEGIN
  v_def := pg_get_functiondef('public.erp_carga_aplicar(text, uuid, jsonb, date, text, text, jsonb, jsonb, jsonb, text)'::regprocedure);
  v_new := replace(v_def, 'SET motivo = ''PT en proveedor'' WHERE motivo IS NULL AND tipo = ''PT''', 'SET motivo = ''PT en proveedor'' WHERE tipo = ''PT''');
  IF v_new = v_def THEN RAISE EXCEPTION 'No se pudo actualizar erp_carga_aplicar'; END IF;
  EXECUTE v_new;
END $patch$;