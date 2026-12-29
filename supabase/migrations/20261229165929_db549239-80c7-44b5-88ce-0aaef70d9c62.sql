DO $do$
DECLARE
  v_def text; v_new text;
  d1 text := 'v_ubic_f text; v_ue_f numeric;';
  i1 text := $r$v_admin_pl := public.get_bodega_admin('planta');$r$;
  s1 text := 'SELECT count(*), min(referencia) INTO v_n, v_sug FROM public.inventory_master';
  s2 text := 'SELECT count(*), min(referencia) INTO v_n, v_sug FROM public.pt_master';
BEGIN
  SELECT pg_get_functiondef('public.ubicaciones_importar(uuid, jsonb, boolean, text)'::regprocedure) INTO v_def;
  IF strpos(v_def, d1) = 0 OR strpos(v_def, i1) = 0 OR strpos(v_def, s1) = 0 OR strpos(v_def, s2) = 0 THEN
    RAISE EXCEPTION 'No se encontró el punto de ajuste';
  END IF;
  v_new := replace(v_def, d1, d1 || ' v_mapa jsonb; v_mapa_pt jsonb;');
  v_new := replace(v_new, i1, i1 || $r$
  -- Referencias únicas sin distinguir mayúsculas ni espacios (se arma una vez por archivo)
  SELECT COALESCE(jsonb_object_agg(k, ref), '{}'::jsonb) INTO v_mapa FROM (
    SELECT lower(regexp_replace(referencia, '\s+', '', 'g')) k, min(referencia) ref
    FROM public.inventory_master WHERE inventory_id = _inventory_id GROUP BY 1 HAVING count(*) = 1) t;
  SELECT COALESCE(jsonb_object_agg(k, ref), '{}'::jsonb) INTO v_mapa_pt FROM (
    SELECT lower(regexp_replace(referencia, '\s+', '', 'g')) k, min(referencia) ref
    FROM public.pt_master WHERE inventory_id = _inventory_id GROUP BY 1 HAVING count(*) = 1) t;$r$);
  v_new := replace(v_new, s1, $r$SELECT count(*), min(referencia) INTO v_n, v_sug FROM (SELECT _inventory_id AS inventory_id, v_mapa->>lower(regexp_replace(v_ref, '\s+', '', 'g')) AS referencia WHERE v_mapa ? lower(regexp_replace(v_ref, '\s+', '', 'g'))) unica$r$);
  v_new := replace(v_new, s2, $r$SELECT count(*), min(referencia) INTO v_n, v_sug FROM (SELECT _inventory_id AS inventory_id, v_mapa_pt->>lower(regexp_replace(v_ref, '\s+', '', 'g')) AS referencia WHERE v_mapa_pt ? lower(regexp_replace(v_ref, '\s+', '', 'g'))) unica$r$);
  EXECUTE v_new;
END $do$;
ALTER FUNCTION public.ubicaciones_importar(uuid, jsonb, boolean, text) SET statement_timeout = '120s';
ALTER FUNCTION public.tmp_prueba_ubicaciones(text, jsonb, jsonb) SET statement_timeout = '300s';