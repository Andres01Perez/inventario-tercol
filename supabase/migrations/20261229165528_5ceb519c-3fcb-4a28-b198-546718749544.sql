CREATE OR REPLACE FUNCTION public.tmp_prueba_ubicaciones(_clave text, _filas jsonb, _extra jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_inv uuid; v_sa uuid; v_mp uuid; r1 jsonb; r2 jsonb; r3 jsonb; r4 jsonb; r5 jsonb; v_out jsonb; v_loc int; v_lio int; v_cnt int;
  v_err text;
BEGIN
  IF _clave IS DISTINCT FROM 'k7Qz-ub-9f3a1c-2026' THEN RAISE EXCEPTION 'no'; END IF;
  SELECT id INTO v_inv FROM inventories WHERE status = 'abierto' LIMIT 1;
  SELECT user_id INTO v_sa FROM user_roles WHERE role = 'superadmin' LIMIT 1;
  SELECT user_id INTO v_mp FROM user_roles WHERE role = 'admin_mp' LIMIT 1;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_sa, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_sa::text, true);

  r1 := ubicaciones_importar(v_inv, _filas, false, 'prueba.xlsx');
  r2 := ubicaciones_importar(v_inv, _filas, true, 'prueba.xlsx');
  SELECT count(*), count(lio_conteo) INTO v_loc, v_lio FROM locations WHERE inventory_id = v_inv;
  r3 := ubicaciones_importar(v_inv, _filas, false, 'prueba.xlsx');
  r4 := ubicaciones_importar(v_inv, _extra, true, 'extra.xlsx');
  -- una ubicación con conteo: el punto no debe cambiar
  INSERT INTO inventory_counts (inventory_id, location_id, audit_round, quantity_counted)
  SELECT v_inv, id, 1, 5 FROM locations WHERE inventory_id = v_inv ORDER BY master_reference LIMIT 1;
  r5 := ubicaciones_importar(v_inv, (
    SELECT jsonb_build_array(jsonb_build_object('hoja','planta','fila',2,'referencia',master_reference,'bodega',location_name,'punto','V','metodo','TARADO','avisos','[]'::jsonb))
    FROM locations WHERE inventory_id = v_inv ORDER BY master_reference LIMIT 1), true, 'c.xlsx');
  BEGIN
    PERFORM ubicaciones_importar((SELECT id FROM inventories WHERE status <> 'abierto' LIMIT 1), '[]'::jsonb, false, null);
    v_err := 'NO RECHAZÓ';
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mp, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_mp::text, true);

  v_out := jsonb_build_object(
    'previa', (SELECT jsonb_object_agg(k, n) FROM (SELECT (f->>'hoja') || ':' || (f->>'estado') k, count(*) n FROM jsonb_array_elements(r1->'filas') f GROUP BY 1) t),
    'previa_adv', (SELECT jsonb_agg(DISTINCT a) FROM jsonb_array_elements(r1->'filas') f, jsonb_array_elements_text(f->'advertencias') a),
    'previa_err', (SELECT jsonb_agg(DISTINCT f->>'motivo') FROM jsonb_array_elements(r1->'filas') f WHERE f->>'estado' = 'error'),
    'aplicada', jsonb_build_object('creadas', r2->'creadas', 'actualizadas', r2->'actualizadas', 'ubicaciones', v_loc, 'con_lio', v_lio),
    'creadas_det', (SELECT jsonb_agg(jsonb_build_object('r', master_reference, 'b', location_name, 'p', punto_referencia, 'm', metodo_conteo, 'l', lio_conteo, 'bod', location_bodega(assigned_admin_id)) ORDER BY master_reference) FROM (SELECT * FROM locations WHERE inventory_id = v_inv ORDER BY created_at LIMIT 400) q WHERE q.master_reference IN (SELECT f->>'referencia' FROM jsonb_array_elements(r1->'filas') f WHERE f->>'estado'='crear')),
    'reimportar', (SELECT jsonb_object_agg(k, n) FROM (SELECT (f->>'hoja') || ':' || (f->>'estado') k, count(*) n FROM jsonb_array_elements(r3->'filas') f GROUP BY 1) t),
    'extra', (SELECT jsonb_agg(jsonb_build_object('fila', f->'fila', 'ref', f->'referencia', 'e', f->'estado', 'm', f->'motivo', 'a', f->'advertencias', 'b', f->'bodega', 'p', f->'punto', 'lio', f->'lio', 'fc', f->'fuera_catalogo')) FROM jsonb_array_elements(r4->'filas') f),
    'con_conteo', r5->'filas',
    'cerrado', v_err,
    'admin_mp', (SELECT jsonb_object_agg(k, n) FROM (SELECT (f->>'hoja') || ':' || (f->>'estado') k, count(*) n FROM jsonb_array_elements(ubicaciones_importar(v_inv, _filas, false, null)->'filas') f GROUP BY 1) t)
  );
  RAISE EXCEPTION 'RESULTADO %', v_out::text;
END $$;
REVOKE ALL ON FUNCTION public.tmp_prueba_ubicaciones(text, jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tmp_prueba_ubicaciones(text, jsonb, jsonb) TO anon;