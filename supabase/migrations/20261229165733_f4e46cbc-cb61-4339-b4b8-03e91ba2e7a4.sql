DO $do$
DECLARE
  v_def text; v_new text;
  a1 text := 'SELECT material_type, control INTO m FROM public.inventory_master';
  a2 text := 'IF NOT EXISTS (SELECT 1 FROM public.pt_master WHERE inventory_id = _inventory_id AND referencia = v_ref) THEN';
BEGIN
  SELECT pg_get_functiondef('public.ubicaciones_importar(uuid, jsonb, boolean, text)'::regprocedure) INTO v_def;
  IF strpos(v_def, a1) = 0 OR strpos(v_def, a2) = 0 THEN RAISE EXCEPTION 'No se encontró el punto de ajuste'; END IF;
  v_new := replace(v_def, a1, $r$IF NOT EXISTS (SELECT 1 FROM public.inventory_master WHERE inventory_id = _inventory_id AND referencia = v_ref) THEN
        SELECT count(*), min(referencia) INTO v_n, v_sug FROM public.inventory_master
        WHERE inventory_id = _inventory_id
          AND lower(regexp_replace(referencia, '\s+', '', 'g')) = lower(regexp_replace(v_ref, '\s+', '', 'g'));
        IF v_n = 1 THEN
          v_adv := v_adv || ('Escrita como "' || v_ref || '" en el archivo: se usó "' || v_sug || '" de la maestra');
          v_ref := v_sug;
        END IF;
      END IF;
      $r$ || a1);
  v_new := replace(v_new, a2, $r$IF NOT EXISTS (SELECT 1 FROM public.pt_master WHERE inventory_id = _inventory_id AND referencia = v_ref) THEN
        SELECT count(*), min(referencia) INTO v_n, v_sug FROM public.pt_master
        WHERE inventory_id = _inventory_id
          AND lower(regexp_replace(referencia, '\s+', '', 'g')) = lower(regexp_replace(v_ref, '\s+', '', 'g'));
        IF v_n = 1 THEN
          v_adv := v_adv || ('Escrita como "' || v_ref || '" en el archivo: se usó "' || v_sug || '" de la maestra');
          v_ref := v_sug;
        END IF;
      END IF;
      $r$ || a2);
  EXECUTE v_new;

  SELECT pg_get_functiondef('public.tmp_prueba_ubicaciones(text, jsonb, jsonb)'::regprocedure) INTO v_def;
  v_new := replace(v_def, 'WHERE inventory_id = v_inv ORDER BY master_reference LIMIT 1', $r$WHERE inventory_id = v_inv AND location_name = 'Bodega 1' ORDER BY master_reference LIMIT 1$r$);
  v_new := replace(v_new, $r$'punto','V'$r$, $r$'punto','S'$r$);
  IF v_new = v_def THEN RAISE EXCEPTION 'No se ajustó la función temporal'; END IF;
  EXECUTE v_new;
END $do$;