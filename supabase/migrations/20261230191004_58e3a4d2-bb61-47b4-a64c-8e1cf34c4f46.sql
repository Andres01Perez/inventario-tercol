CREATE OR REPLACE FUNCTION public.simulacion_completar(_inventory_id uuid, _actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET statement_timeout TO '300s'
AS $function$
DECLARE
  v_nombre text; v_status text; v_lote uuid; v_sem int; v_res jsonb; v_filas jsonb; v_esp int; v_err text;
  r record; v jsonb; i int; v_t0 timestamptz := clock_timestamp(); v_n int; v_tgt jsonb;
BEGIN
  SELECT nombre, status INTO v_nombre, v_status FROM inventories WHERE id = _inventory_id;
  IF v_nombre IS DISTINCT FROM 'Prueba' THEN RAISE EXCEPTION 'La simulación solo se permite en el inventario "Prueba"'; END IF;
  IF v_status IS DISTINCT FROM 'abierto' THEN RAISE EXCEPTION 'El inventario "Prueba" no está abierto'; END IF;
  SELECT id, semilla INTO v_lote, v_sem FROM simulacion_lotes WHERE inventory_id = _inventory_id AND estado = 'activa' FOR UPDATE;
  IF v_lote IS NULL THEN RAISE EXCEPTION 'No hay una simulación activa que completar'; END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', _actor, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', _actor::text, true);
  IF NOT public.is_superadmin(auth.uid()) THEN RAISE EXCEPTION 'El actor de la simulación debe ser superadmin'; END IF;

  DROP TABLE IF EXISTS _sc_pre_loc, _sc_pre_ptloc, _sc_t, _sc_bod, _sc_new, _sc_cnt;
  CREATE TEMP TABLE _sc_pre_loc ON COMMIT DROP AS SELECT id FROM locations WHERE inventory_id = _inventory_id;
  CREATE TEMP TABLE _sc_pre_ptloc ON COMMIT DROP AS SELECT id FROM pt_locations WHERE inventory_id = _inventory_id;

  -- Objetivos: exactamente lo que hoy bloquea Exportar A Montar
  CREATE TEMP TABLE _sc_t ON COMMIT DROP AS
  SELECT p.referencia AS ref, p.familia AS fam, p.bodega, p.estado, p.ronda,
    CASE WHEN p.bodega = 'pt' THEN (SELECT COALESCE(pm.cant_erp, 0) FROM pt_master pm WHERE pm.inventory_id = _inventory_id AND pm.referencia = p.referencia)
         ELSE (SELECT public.erp_bodega_ctl(m.material_type, m.control, m.cant_alm_mp, m.cant_alm_pp, m.cant_pld, m.cant_plr, p.bodega)
               FROM inventory_master m WHERE m.inventory_id = _inventory_id AND m.referencia = p.referencia) END AS erp,
    (CASE WHEN p.bodega = 'pt' THEN (SELECT count(*) FROM pt_locations l WHERE l.inventory_id = _inventory_id AND l.referencia = p.referencia AND l.activo)
          ELSE (SELECT count(*) FROM locations l WHERE l.inventory_id = _inventory_id AND l.master_reference = p.referencia
                 AND public.location_bodega(l.assigned_admin_id) = p.bodega) END)::int AS nloc,
    ('x' || substr(md5(v_sem::text || '|c|' || p.referencia || '|' || p.bodega), 1, 7))::bit(28)::int AS h
  FROM (SELECT a.referencia, a.familia, a.bodega, a.estado, a.ronda FROM public.a_montar_pendientes(_inventory_id, 'mp_pp') a
        UNION ALL
        SELECT a.referencia, a.familia, a.bodega, a.estado, a.ronda FROM public.a_montar_pendientes(_inventory_id, 'pt') a) p;

  SELECT jsonb_object_agg(k, n) INTO v_tgt FROM (
    SELECT bodega || ' ' || estado || ' r' || ronda || CASE WHEN nloc = 0 THEN ' sin ubicación' ELSE '' END AS k, count(*) AS n FROM _sc_t GROUP BY 1) x;

  -- Nada ajeno a la simulación en las referencias que se van a tocar
  SELECT string_agg(DISTINCT ref, ', ') INTO v_err FROM (
    SELECT l.master_reference AS ref FROM locations l
    WHERE l.inventory_id = _inventory_id AND l.master_reference IN (SELECT ref FROM _sc_t WHERE bodega <> 'pt')
      AND l.id NOT IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'location')
    UNION ALL
    SELECT l.referencia FROM pt_locations l
    WHERE l.inventory_id = _inventory_id AND l.referencia IN (SELECT ref FROM _sc_t WHERE bodega = 'pt')
      AND l.id NOT IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'pt_location')) x;
  IF v_err IS NOT NULL THEN RAISE EXCEPTION 'No se escribió nada: estas referencias tienen ubicaciones que no son de la simulación: %', v_err; END IF;

  -- Foto previa de las referencias que entran ahora al lote
  INSERT INTO simulacion_items (lote_id, tipo, referencia, datos)
  SELECT v_lote, 'master', m.referencia, jsonb_build_object('status_slug', m.status_slug, 'status_alm', m.status_alm, 'status_pl', m.status_pl,
         'audit_round', m.audit_round, 'audit_round_alm', m.audit_round_alm, 'audit_round_pl', m.audit_round_pl, 'count_history', m.count_history,
         'updated_at', m.updated_at, 'escenario', 0, 'variante', 0,
         'zona', (SELECT min(t.bodega) FROM _sc_t t WHERE t.ref = m.referencia AND t.bodega <> 'pt'), 'dos', false, 'completada', true)
  FROM inventory_master m
  WHERE m.inventory_id = _inventory_id AND m.referencia IN (SELECT ref FROM _sc_t WHERE bodega <> 'pt')
    AND NOT EXISTS (SELECT 1 FROM simulacion_items i WHERE i.lote_id = v_lote AND i.tipo IN ('master', 'master_creada') AND i.referencia = m.referencia);
  INSERT INTO simulacion_items (lote_id, tipo, referencia, datos)
  SELECT v_lote, 'pt_master', m.referencia, jsonb_build_object('status_slug', m.status_slug, 'audit_round', m.audit_round, 'count_history', m.count_history,
         'updated_at', m.updated_at, 'escenario', 0, 'variante', 0, 'zona', 'pt', 'completada', true)
  FROM pt_master m
  WHERE m.inventory_id = _inventory_id AND m.referencia IN (SELECT ref FROM _sc_t WHERE bodega = 'pt')
    AND NOT EXISTS (SELECT 1 FROM simulacion_items i WHERE i.lote_id = v_lote AND i.tipo IN ('pt_master', 'pt_master_creada') AND i.referencia = m.referencia);

  -- Bodegas físicas y líderes (igual que el generador)
  CREATE TEMP TABLE _sc_bod (zona text, k int, nombre text, lider uuid) ON COMMIT DROP;
  INSERT INTO _sc_bod (zona, k, nombre) VALUES
    ('almacen', 0, 'Bodega 1'), ('almacen', 1, 'Bodega 3'), ('almacen', 2, 'Almacén'),
    ('planta', 0, 'Bodega 2'), ('planta', 1, 'Bodega 4'), ('planta', 2, 'Bodega 7'),
    ('pt', 0, 'Piso 1'), ('pt', 1, 'Piso 2'), ('pt', 2, 'Piso 4');
  UPDATE _sc_bod b SET lider = COALESCE(
    (SELECT p.id FROM profiles p JOIN user_roles ur ON ur.user_id = p.id AND ur.role = 'supervisor'
      WHERE p.full_name ILIKE CASE WHEN b.zona = 'pt' THEN b.nombre || ' PT' WHEN b.nombre = 'Almacén' THEN '%Aux Almacen%' ELSE '%(' || b.nombre || ')%' END
      ORDER BY p.full_name LIMIT 1),
    (SELECT p.id FROM profiles p JOIN user_roles ur ON ur.user_id = p.id AND ur.role = 'supervisor'
      WHERE p.full_name NOT ILIKE 'Piso%' AND p.full_name NOT ILIKE '%(Bodega%' ORDER BY p.full_name DESC LIMIT 1));

  -- Ubicaciones que faltan
  CREATE TEMP TABLE _sc_new ON COMMIT DROP AS
  SELECT t.ref, t.fam, t.bodega, b.nombre AS fis, t.h, GREATEST(t.erp, 0) AS qty, NULL::uuid AS loc_id,
         CASE WHEN t.bodega = 'pt' THEN NULL ELSE (ARRAY['POR LIOS', 'UNA A UNA', 'TARADO'])[t.h % 3 + 1] END AS metodo,
         CASE WHEN t.bodega <> 'pt' AND t.h % 3 = 0 THEN 50::numeric END AS lio,
         CASE WHEN t.bodega = 'pt' THEN 'SIM-C' || lpad((t.h % 1000)::text, 3, '0') ELSE COALESCE(
           (SELECT x.punto FROM (SELECT pc.punto, row_number() OVER (ORDER BY pc.punto) AS k, count(*) OVER () AS n
                                 FROM puntos_conteo pc WHERE pc.activo AND pc.punto <> '' AND lower(pc.bodega_fisica) = lower(b.nombre)) x
            WHERE x.k = (t.h % x.n) + 1), 'GENERAL') END AS punto
  FROM _sc_t t JOIN _sc_bod b ON b.zona = t.bodega AND b.k = t.h % 3
  WHERE t.nloc = 0;

  SELECT jsonb_agg(jsonb_build_object('hoja', q.bodega, 'fila', q.f, 'referencia', q.ref, 'tipo', q.fam, 'bodega', q.fis, 'punto', q.punto,
                                      'metodo', q.metodo, 'lio', q.lio, 'piso', q.fis, 'ubic', q.punto, 'ue', 12) ORDER BY q.f), count(*)
  INTO v_filas, v_esp
  FROM (SELECT l.*, row_number() OVER (ORDER BY l.bodega, l.ref) + 1 AS f FROM _sc_new l) q;

  IF v_esp > 0 THEN
    v_res := public.ubicaciones_importar(_inventory_id, v_filas, true, 'SIMULACION');
    IF (v_res->>'creadas')::int IS DISTINCT FROM v_esp THEN
      SELECT string_agg((x->>'referencia') || ': ' || COALESCE(x->>'estado', '') || ' ' || COALESCE(x->>'motivo', ''), '; ') INTO v_err
      FROM (SELECT x FROM jsonb_array_elements(v_res->'filas') x WHERE x->>'estado' IS DISTINCT FROM 'crear' LIMIT 6) y;
      RAISE EXCEPTION 'El importador creó % de % ubicaciones. %', v_res->>'creadas', v_esp, COALESCE(v_err, '');
    END IF;
  END IF;

  UPDATE _sc_new s SET loc_id = l.id FROM locations l
  WHERE s.bodega <> 'pt' AND l.inventory_id = _inventory_id AND l.master_reference = s.ref
    AND l.id NOT IN (SELECT id FROM _sc_pre_loc) AND public.location_bodega(l.assigned_admin_id) = s.bodega;
  UPDATE _sc_new s SET loc_id = l.id FROM pt_locations l
  WHERE s.bodega = 'pt' AND l.inventory_id = _inventory_id AND l.referencia = s.ref AND l.id NOT IN (SELECT id FROM _sc_pre_ptloc);
  IF EXISTS (SELECT 1 FROM _sc_new WHERE loc_id IS NULL) THEN
    RAISE EXCEPTION 'No se encontraron % ubicaciones recién creadas', (SELECT count(*) FROM _sc_new WHERE loc_id IS NULL);
  END IF;
  IF (SELECT count(*) FROM locations WHERE inventory_id = _inventory_id AND id NOT IN (SELECT id FROM _sc_pre_loc))
       <> (SELECT count(*) FROM _sc_new WHERE bodega <> 'pt')
     OR (SELECT count(*) FROM pt_locations WHERE inventory_id = _inventory_id AND id NOT IN (SELECT id FROM _sc_pre_ptloc))
       <> (SELECT count(*) FROM _sc_new WHERE bodega = 'pt') THEN
    RAISE EXCEPTION 'Aparecieron ubicaciones que no son de la simulación mientras se completaba';
  END IF;

  UPDATE locations l SET observaciones = 'SIMULACIÓN', assigned_supervisor_id = b.lider
  FROM _sc_new s JOIN _sc_bod b ON b.nombre = s.fis AND b.zona = s.bodega
  WHERE l.id = s.loc_id AND s.bodega <> 'pt';

  -- Conteos que faltan
  CREATE TEMP TABLE _sc_cnt (loc_id uuid, pt boolean, ref text, ronda int, qty numeric) ON COMMIT DROP;
  INSERT INTO _sc_cnt SELECT s.loc_id, s.bodega = 'pt', s.ref, x.ronda, s.qty FROM _sc_new s CROSS JOIN (VALUES (1), (2)) AS x(ronda);
  INSERT INTO _sc_cnt
  SELECT l.id, false, t.ref, x.dest, (SELECT c.quantity_counted FROM inventory_counts c WHERE c.location_id = l.id AND c.audit_round = x.src)
  FROM _sc_t t
  JOIN locations l ON l.inventory_id = _inventory_id AND l.master_reference = t.ref
                  AND public.location_bodega(l.assigned_admin_id) = t.bodega AND l.validated_at_round IS NULL
  CROSS JOIN LATERAL (SELECT CASE t.ronda WHEN 1 THEN 2 ELSE t.ronda END AS dest,
                             CASE t.ronda WHEN 1 THEN 1 WHEN 3 THEN 1 WHEN 4 THEN 3 ELSE 4 END AS src) x
  WHERE t.bodega <> 'pt' AND t.nloc > 0
    AND NOT EXISTS (SELECT 1 FROM inventory_counts c WHERE c.location_id = l.id AND c.audit_round = x.dest);
  INSERT INTO _sc_cnt
  SELECT l.id, true, t.ref, x.dest, (SELECT c.quantity_counted FROM pt_counts c WHERE c.location_id = l.id AND c.audit_round = x.src)
  FROM _sc_t t
  JOIN pt_locations l ON l.inventory_id = _inventory_id AND l.referencia = t.ref AND l.activo AND l.validated_at_round IS NULL
  CROSS JOIN LATERAL (SELECT CASE t.ronda WHEN 1 THEN 2 ELSE t.ronda END AS dest,
                             CASE t.ronda WHEN 1 THEN 1 WHEN 3 THEN 1 WHEN 4 THEN 3 ELSE 4 END AS src) x
  WHERE t.bodega = 'pt' AND t.nloc > 0
    AND NOT EXISTS (SELECT 1 FROM pt_counts c WHERE c.location_id = l.id AND c.audit_round = x.dest);
  SELECT string_agg(DISTINCT ref, ', ') INTO v_err FROM _sc_cnt WHERE qty IS NULL;
  IF v_err IS NOT NULL THEN RAISE EXCEPTION 'No se escribió nada: falta el conteo anterior para completar: %', v_err; END IF;

  -- Rondas: guardar conteos como la transcripción y validar como la app
  FOR i IN 1..5 LOOP
    INSERT INTO inventory_counts (location_id, supervisor_id, audit_round, quantity_counted, inventory_id)
    SELECT loc_id, _actor, ronda, qty, _inventory_id FROM _sc_cnt WHERE NOT pt AND ronda = i;
    INSERT INTO pt_counts (inventory_id, location_id, supervisor_id, audit_round, quantity_counted)
    SELECT _inventory_id, loc_id, _actor, ronda, qty FROM _sc_cnt WHERE pt AND ronda = i;
    FOR r IN SELECT DISTINCT ref FROM _sc_cnt WHERE NOT pt AND ronda = i ORDER BY ref LOOP
      v := public.validate_and_close_round(r.ref, _actor, _inventory_id);
      IF v->>'error' IS NOT NULL THEN RAISE EXCEPTION 'Validación de % (C%): %', r.ref, i, v->>'error'; END IF;
    END LOOP;
    FOR r IN SELECT DISTINCT ref FROM _sc_cnt WHERE pt AND ronda = i ORDER BY ref LOOP
      v := public.pt_validate_and_close_round(_inventory_id, r.ref, _actor);
      IF v->>'error' IS NOT NULL THEN RAISE EXCEPTION 'Validación PT de % (C%): %', r.ref, i, v->>'error'; END IF;
    END LOOP;
  END LOOP;

  -- Todo o nada: no puede quedar nada que bloquee
  SELECT count(*), string_agg(a.referencia || ' (' || a.bodega || ' ' || a.estado || ' r' || a.ronda || ')', ', ') FILTER (WHERE a.rn <= 8)
  INTO v_n, v_err FROM (SELECT x.*, row_number() OVER () AS rn FROM (
      SELECT referencia, bodega, estado, ronda FROM public.a_montar_pendientes(_inventory_id, 'mp_pp')
      UNION ALL SELECT referencia, bodega, estado, ronda FROM public.a_montar_pendientes(_inventory_id, 'pt')) x) a;
  IF v_n > 0 THEN RAISE EXCEPTION 'No se guardó nada: quedarían % sin cerrar: %', v_n, v_err; END IF;

  -- Registro exacto de lo creado, dentro del mismo lote
  INSERT INTO simulacion_items (lote_id, tipo, referencia, item_id) SELECT v_lote, 'location', ref, loc_id FROM _sc_new WHERE bodega <> 'pt';
  INSERT INTO simulacion_items (lote_id, tipo, referencia, item_id) SELECT v_lote, 'pt_location', ref, loc_id FROM _sc_new WHERE bodega = 'pt';
  INSERT INTO simulacion_items (lote_id, tipo, item_id)
  SELECT v_lote, 'count', c.id FROM inventory_counts c
  WHERE c.location_id IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'location')
    AND c.id NOT IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'count');
  INSERT INTO simulacion_items (lote_id, tipo, item_id)
  SELECT v_lote, 'pt_count', c.id FROM pt_counts c
  WHERE c.location_id IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'pt_location')
    AND c.id NOT IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'pt_count');
  INSERT INTO simulacion_items (lote_id, tipo, item_id)
  SELECT v_lote, 'audit_log', a.id FROM audit_logs a
  WHERE a.user_id = _actor AND a.created_at = now() AND a.action_type IN ('validate_by_bodega', 'importar_ubicaciones')
    AND a.id NOT IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'audit_log');
  DELETE FROM simulacion_items WHERE lote_id = v_lote AND tipo IN ('validated', 'pt_validated', 'master_final', 'pt_master_final');
  INSERT INTO simulacion_items (lote_id, tipo, item_id)
  SELECT v_lote, 'validated', c.id FROM validated_counts c WHERE c.location_id IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'location');
  INSERT INTO simulacion_items (lote_id, tipo, item_id)
  SELECT v_lote, 'pt_validated', c.id FROM pt_validated_counts c WHERE c.location_id IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'pt_location');
  INSERT INTO simulacion_items (lote_id, tipo, referencia)
  SELECT v_lote, 'master_final', referencia FROM simulacion_items WHERE lote_id = v_lote AND tipo IN ('master', 'master_creada');
  INSERT INTO simulacion_items (lote_id, tipo, referencia)
  SELECT v_lote, 'pt_master_final', referencia FROM simulacion_items WHERE lote_id = v_lote AND tipo IN ('pt_master', 'pt_master_creada');
  UPDATE audit_logs a SET new_data = COALESCE(a.new_data, '{}'::jsonb) || jsonb_build_object('simulacion_lote_id', v_lote)
  WHERE a.id IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'audit_log') AND NOT COALESCE(a.new_data, '{}'::jsonb) ? 'simulacion_lote_id';
  UPDATE simulacion_items i SET datos = public.simulacion__fila(i.tipo, _inventory_id, i.referencia, i.item_id)
  WHERE lote_id = v_lote AND tipo NOT IN ('master', 'pt_master', 'master_creada', 'pt_master_creada');

  v_res := jsonb_build_object(
    'lote', v_lote, 'objetivos', v_tgt,
    'ubicaciones_creadas', (SELECT count(*) FROM _sc_new WHERE bodega <> 'pt'),
    'ubicaciones_pt_creadas', (SELECT count(*) FROM _sc_new WHERE bodega = 'pt'),
    'conteos', (SELECT count(*) FROM _sc_cnt WHERE NOT pt), 'conteos_pt', (SELECT count(*) FROM _sc_cnt WHERE pt),
    'erp_negativo_contado_en_cero', (SELECT count(*) FROM _sc_t WHERE erp < 0 AND nloc = 0),
    'criticos_cerrados', (SELECT COALESCE(jsonb_agg(ref ORDER BY ref), '[]'::jsonb) FROM _sc_t WHERE ronda = 5),
    'conflictos_c3', (SELECT COALESCE(jsonb_agg(ref ORDER BY ref), '[]'::jsonb) FROM _sc_t WHERE ronda = 3),
    'ms', round(extract(epoch FROM clock_timestamp() - v_t0) * 1000));
  UPDATE simulacion_lotes SET resumen = resumen || jsonb_build_object('completada', v_res) WHERE id = v_lote;
  INSERT INTO audit_logs (master_reference, user_id, action_type, new_data)
  VALUES ('SIMULACION', _actor, 'simulacion_completada', jsonb_build_object('inventory_id', _inventory_id, 'lote_id', v_lote) || (v_res - 'objetivos'));
  RETURN v_res;
END $function$;

REVOKE ALL ON FUNCTION public.simulacion_completar(uuid, uuid) FROM PUBLIC, anon, authenticated;