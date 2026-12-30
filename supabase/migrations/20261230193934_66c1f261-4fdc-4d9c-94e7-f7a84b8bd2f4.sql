CREATE OR REPLACE FUNCTION public.simulacion__fila(_tipo text, _inv uuid, _ref text, _id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO 'public' AS $$
DECLARE j jsonb;
BEGIN
 CASE _tipo
 WHEN 'master_final' THEN SELECT to_jsonb(m) INTO j FROM inventory_master m WHERE inventory_id=_inv AND referencia=_ref;
 WHEN 'pt_master_final' THEN SELECT to_jsonb(m) INTO j FROM pt_master m WHERE inventory_id=_inv AND referencia=_ref;
 WHEN 'location' THEN SELECT to_jsonb(m) INTO j FROM locations m WHERE id=_id;
 WHEN 'pt_location' THEN SELECT to_jsonb(m) INTO j FROM pt_locations m WHERE id=_id;
 WHEN 'count' THEN SELECT to_jsonb(m) INTO j FROM inventory_counts m WHERE id=_id;
 WHEN 'pt_count' THEN SELECT to_jsonb(m) INTO j FROM pt_counts m WHERE id=_id;
 WHEN 'validated' THEN SELECT to_jsonb(m) INTO j FROM validated_counts m WHERE id=_id;
 WHEN 'pt_validated' THEN SELECT to_jsonb(m) INTO j FROM pt_validated_counts m WHERE id=_id;
 WHEN 'piso' THEN SELECT to_jsonb(m) INTO j FROM pt_floor_assignments m WHERE id=_id;
 WHEN 'audit_log' THEN SELECT to_jsonb(m) INTO j FROM audit_logs m WHERE id=_id;
 WHEN 'prov_conteo' THEN SELECT to_jsonb(m) INTO j FROM prov_conteos m WHERE id=_id;
 WHEN 'prov_validado' THEN SELECT to_jsonb(m) INTO j FROM prov_validado m WHERE id=_id;
 WHEN 'prov_sesion' THEN SELECT to_jsonb(m) INTO j FROM prov_sesiones m WHERE id=_id;
 WHEN 'prov_inv_final' THEN
   SELECT to_jsonb(m) || jsonb_build_object(
     '_conteos', (SELECT COALESCE(jsonb_agg(to_jsonb(c) ORDER BY c.ronda), '[]'::jsonb) FROM prov_conteos c WHERE c.prov_inventario_id = m.id),
     '_validado', (SELECT to_jsonb(v) FROM prov_validado v WHERE v.prov_inventario_id = m.id))
   INTO j FROM prov_inventario m WHERE id=_id;
 ELSE RAISE EXCEPTION 'Tipo de simulación inválido'; END CASE;
 RETURN j;
END $$;

CREATE OR REPLACE FUNCTION public.simulacion__restaurar_fecha()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE l uuid; d jsonb;
BEGIN
 IF coalesce(current_setting('app.simulacion_limpiar',true),'')='' THEN RETURN NEW; END IF;
 IF NOT public.is_superadmin(auth.uid()) OR public.en_modo_ver_como() THEN RAISE EXCEPTION 'Sin permiso para restaurar simulación'; END IF;
 l := current_setting('app.simulacion_limpiar',true)::uuid;
 IF TG_TABLE_NAME = 'prov_inventario' THEN
   SELECT i.datos INTO d FROM simulacion_items i JOIN simulacion_lotes s ON s.id=i.lote_id
   WHERE s.id=l AND s.estado='activa' AND s.inventory_id=NEW.inventory_id AND i.tipo='prov_inv' AND i.item_id=NEW.id;
 ELSE
   SELECT i.datos INTO d FROM simulacion_items i JOIN simulacion_lotes s ON s.id=i.lote_id
   WHERE s.id=l AND s.estado='activa' AND s.inventory_id=NEW.inventory_id AND i.referencia=NEW.referencia
   AND i.tipo=CASE WHEN TG_TABLE_NAME='inventory_master' THEN 'master' ELSE 'pt_master' END;
 END IF;
 IF d IS NOT NULL THEN NEW.updated_at := (d->>'updated_at')::timestamptz; END IF;
 RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS zz_simulacion_restaurar_fecha ON public.prov_inventario;
CREATE TRIGGER zz_simulacion_restaurar_fecha BEFORE UPDATE ON public.prov_inventario
FOR EACH ROW EXECUTE FUNCTION public.simulacion__restaurar_fecha();

DO $do$
DECLARE d text; n text;
BEGIN
  -- Borrar simulación: también la parte de proveedores
  d := pg_get_functiondef('public.simulacion_limpiar(uuid)'::regprocedure);
  n := replace(d, 'n_log int;', 'n_log int; n_pc int := 0; n_pi int := 0;');
  IF n = d THEN RAISE EXCEPTION 'parche limpiar 1'; END IF; d := n;
  n := replace(d, $a$  SELECT string_agg(DISTINCT coalesce(i.referencia,i.tipo||':'||i.item_id),', ') INTO v_ajenas$a$,
$b$  DELETE FROM simulacion_items i WHERE i.lote_id = v_lote AND (
       (i.tipo IN ('prov_inv', 'prov_inv_final') AND NOT EXISTS (SELECT 1 FROM prov_inventario p WHERE p.id = i.item_id))
    OR (i.tipo IN ('prov_conteo', 'prov_validado') AND NOT EXISTS (SELECT 1 FROM prov_inventario p WHERE p.id = (i.datos->>'prov_inventario_id')::uuid))
    OR (i.tipo = 'prov_sesion' AND NOT EXISTS (SELECT 1 FROM prov_sesiones s WHERE s.id = i.item_id)));
  PERFORM 1 FROM prov_inventario p WHERE p.id IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'prov_inv') FOR UPDATE;
  SELECT string_agg(DISTINCT coalesce(i.referencia,i.tipo||':'||i.item_id),', ') INTO v_ajenas$b$);
  IF n = d THEN RAISE EXCEPTION 'parche limpiar 2'; END IF; d := n;
  n := replace(d, $a$tipo NOT IN ('master','pt_master','master_creada','pt_master_creada')$a$, $b$tipo NOT IN ('master','pt_master','master_creada','pt_master_creada','prov_inv')$b$);
  IF n = d THEN RAISE EXCEPTION 'parche limpiar 3'; END IF; d := n;
  n := replace(d, $a$  PERFORM set_config('app.simulacion_limpiar',v_lote::text,true);$a$,
$b$  PERFORM set_config('app.simulacion_limpiar',v_lote::text,true);
  DELETE FROM prov_validado WHERE prov_inventario_id IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'prov_inv');
  DELETE FROM prov_conteos WHERE id IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'prov_conteo');
  GET DIAGNOSTICS n_pc = ROW_COUNT;
  DELETE FROM prov_sesiones WHERE id IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'prov_sesion');
  UPDATE prov_inventario p SET status = i.datos->>'status', audit_round = (i.datos->>'audit_round')::int
  FROM simulacion_items i WHERE i.lote_id = v_lote AND i.tipo = 'prov_inv' AND p.id = i.item_id;
  GET DIAGNOSTICS n_pi = ROW_COUNT;$b$);
  IF n = d THEN RAISE EXCEPTION 'parche limpiar 4'; END IF; d := n;
  n := replace(d, $a$'historial', n_log);$a$, $b$'historial', n_log, 'proveedores_restaurados', n_pi, 'conteos_proveedor_borrados', n_pc);$b$);
  IF n = d THEN RAISE EXCEPTION 'parche limpiar 5'; END IF; d := n;
  EXECUTE d;

  -- Completar Almacén/Planta/PT: los pendientes de proveedores tienen su propia simulación
  d := pg_get_functiondef('public.simulacion_completar(uuid, uuid)'::regprocedure);
  n := regexp_replace(d, $a$FROM public\.a_montar_pendientes\(_inventory_id, 'mp_pp'\) a(\s+)UNION ALL$a$,
                         $b$FROM public.a_montar_pendientes(_inventory_id, 'mp_pp') a WHERE a.bodega <> 'proveedores'\1UNION ALL$b$);
  IF n = d THEN RAISE EXCEPTION 'parche completar 1'; END IF; d := n;
  n := regexp_replace(d, $a$FROM public\.a_montar_pendientes\(_inventory_id, 'mp_pp'\)(\s+)UNION ALL SELECT$a$,
                         $b$FROM public.a_montar_pendientes(_inventory_id, 'mp_pp') WHERE bodega <> 'proveedores'\1UNION ALL SELECT$b$);
  IF n = d THEN RAISE EXCEPTION 'parche completar 2'; END IF; d := n;
  n := replace(d, $a$tipo NOT IN ('master', 'pt_master', 'master_creada', 'pt_master_creada')$a$, $b$tipo NOT IN ('master', 'pt_master', 'master_creada', 'pt_master_creada', 'prov_inv')$b$);
  IF n = d THEN RAISE EXCEPTION 'parche completar 3'; END IF; d := n;
  EXECUTE d;
END $do$;

CREATE OR REPLACE FUNCTION public.simulacion_proveedores(_inventory_id uuid, _actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' SET statement_timeout TO '300s' AS $$
DECLARE
  v_nombre text; v_status text; v_lote uuid; v_sem int; r record; v jsonb; v_res jsonb; v_n int; v_err text;
  v_t0 timestamptz := clock_timestamp();
BEGIN
  SELECT nombre, status INTO v_nombre, v_status FROM inventories WHERE id = _inventory_id;
  IF v_nombre IS DISTINCT FROM 'Prueba' THEN RAISE EXCEPTION 'La simulación solo se permite en el inventario "Prueba"'; END IF;
  IF v_status IS DISTINCT FROM 'abierto' THEN RAISE EXCEPTION 'El inventario "Prueba" no está abierto'; END IF;
  SELECT id, semilla INTO v_lote, v_sem FROM simulacion_lotes WHERE inventory_id = _inventory_id AND estado = 'activa' FOR UPDATE;
  IF v_lote IS NULL THEN RAISE EXCEPTION 'No hay una simulación activa que completar'; END IF;
  IF EXISTS (SELECT 1 FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'prov_inv') THEN
    RAISE EXCEPTION 'Este lote ya tiene la simulación de proveedores';
  END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', _actor, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', _actor::text, true);
  IF NOT public.is_superadmin(auth.uid()) THEN RAISE EXCEPTION 'El actor de la simulación debe ser superadmin'; END IF;

  DROP TABLE IF EXISTS _sp_pre_c, _sp_pre_s, _sp_t;
  CREATE TEMP TABLE _sp_pre_c ON COMMIT DROP AS
    SELECT c.id FROM prov_conteos c JOIN prov_inventario pi ON pi.id = c.prov_inventario_id WHERE pi.inventory_id = _inventory_id;
  CREATE TEMP TABLE _sp_pre_s ON COMMIT DROP AS SELECT id FROM prov_sesiones WHERE inventory_id = _inventory_id;

  -- Objetivos: filas pendientes con saldo o con un conteo real a medias. Las que están en conflicto por conteos reales no se tocan.
  CREATE TEMP TABLE _sp_t ON COMMIT DROP AS
  SELECT x.*, 0 AS esc, NULL::numeric AS q1, NULL::numeric AS q2, NULL::numeric AS q3
  FROM (
    SELECT pi.id, pi.referencia AS ref, pi.proveedor_id, p.nombre AS proveedor, pi.status, pi.audit_round, pi.updated_at,
           COALESCE(pi.erp_total, 0) AS erp, pi.factor_um AS fac, pi.fecha_corte_erp,
           (SELECT c.cantidad FROM prov_conteos c WHERE c.prov_inventario_id = pi.id AND c.ronda = 1) AS c1,
           (SELECT c.cantidad FROM prov_conteos c WHERE c.prov_inventario_id = pi.id AND c.ronda = 2) AS c2,
           (SELECT count(*)::int FROM prov_conteos c WHERE c.prov_inventario_id = pi.id) AS nc,
           ('x' || substr(md5(v_sem::text || '|p|' || p.nombre || '|' || pi.referencia), 1, 7))::bit(28)::int AS h
    FROM prov_inventario pi JOIN proveedores p ON p.id = pi.proveedor_id
    WHERE pi.inventory_id = _inventory_id AND pi.status = 'pendiente') x
  WHERE (x.erp <> 0 OR x.nc > 0) AND NOT (x.c1 IS NOT NULL AND x.c2 IS NOT NULL);

  IF EXISTS (SELECT 1 FROM _sp_t t JOIN prov_validado v ON v.prov_inventario_id = t.id) THEN
    RAISE EXCEPTION 'No se escribió nada: hay filas pendientes con validación guardada';
  END IF;

  -- Escenarios (semilla fija): 60 % correcto, 15 % faltante, 10 % sobrante, 10 % C3 define, 5 % en cero
  UPDATE _sp_t t SET esc = CASE WHEN k.rn <= round(k.n * 0.60) THEN 1 WHEN k.rn <= round(k.n * 0.75) THEN 2
                                WHEN k.rn <= round(k.n * 0.85) THEN 3 WHEN k.rn <= round(k.n * 0.95) THEN 4 ELSE 5 END
  FROM (SELECT id, row_number() OVER (ORDER BY h, ref, id) AS rn, count(*) OVER () AS n FROM _sp_t WHERE nc = 0) k
  WHERE k.id = t.id;
  UPDATE _sp_t SET esc = 6 WHERE nc > 0;

  UPDATE _sp_t t SET q1 = CASE t.esc WHEN 1 THEN b.q WHEN 2 THEN public.simulacion__q(b.q, b.f2) WHEN 3 THEN public.simulacion__q(b.q, b.f3)
                                     WHEN 4 THEN b.q WHEN 5 THEN 0 ELSE COALESCE(t.c1, t.c2) END,
                         q2 = CASE t.esc WHEN 1 THEN b.q WHEN 2 THEN public.simulacion__q(b.q, b.f2) WHEN 3 THEN public.simulacion__q(b.q, b.f3)
                                     WHEN 4 THEN public.simulacion__q(b.q, b.f4) WHEN 5 THEN 0 ELSE COALESCE(t.c2, t.c1) END,
                         q3 = CASE WHEN t.esc = 4 THEN CASE WHEN t.h % 3 = 0 THEN b.q ELSE public.simulacion__q(b.q, b.f4) END END
  FROM (SELECT s.id, round(GREATEST(s.erp, 0) / s.fac, 4) AS q,
               CASE WHEN s.h % 2 = 0 THEN 0.95 + (s.h % 5) * 0.01 ELSE 0.40 + (s.h % 41) * 0.01 END AS f2,
               1.05 + (s.h % 36) * 0.01 AS f3,
               CASE WHEN s.h % 3 = 2 THEN 1.15 ELSE 0.85 END AS f4
        FROM _sp_t s) b
  WHERE b.id = t.id;

  -- Foto previa de cada fila que entra al lote
  INSERT INTO simulacion_items (lote_id, tipo, referencia, item_id, datos)
  SELECT v_lote, 'prov_inv', t.ref, t.id, jsonb_build_object('status', t.status, 'audit_round', t.audit_round, 'updated_at', t.updated_at,
         'proveedor', t.proveedor, 'escenario', t.esc, 'erp', t.erp, 'c1_real', t.c1, 'c2_real', t.c2)
  FROM _sp_t t;

  -- Sesión de conteo para los proveedores que no tenían ninguna
  FOR r IN SELECT t.proveedor_id, COALESCE(max(t.fecha_corte_erp), current_date) AS fecha
           FROM _sp_t t WHERE NOT EXISTS (SELECT 1 FROM prov_sesiones s WHERE s.inventory_id = _inventory_id AND s.proveedor_id = t.proveedor_id)
           GROUP BY t.proveedor_id LOOP
    PERFORM public.prov_guardar_sesion(_inventory_id, r.proveedor_id, jsonb_build_object('fecha_corte', r.fecha, 'fecha_inventario', r.fecha,
      'tipo_inventario', 'SIMULACIÓN', 'delegado_tercol', 'SIMULACIÓN', 'delegado_proveedor', 'SIMULACIÓN'));
  END LOOP;

  -- Conteos con el guardado real (que valida con la regla real)
  FOR r IN SELECT * FROM _sp_t ORDER BY proveedor, ref, id LOOP
    IF r.c1 IS NULL THEN v := public.prov_guardar_conteo(r.id, 1, r.q1, 'SIMULACIÓN'); END IF;
    IF r.c2 IS NULL THEN v := public.prov_guardar_conteo(r.id, 2, r.q2, 'SIMULACIÓN'); END IF;
    IF r.esc = 4 THEN
      IF v->>'status' IS DISTINCT FROM 'conflicto' THEN RAISE EXCEPTION '% (%): se esperaba conflicto y quedó %', r.ref, r.proveedor, v->>'status'; END IF;
      v := public.prov_guardar_conteo(r.id, 3, r.q3, 'SIMULACIÓN');
    END IF;
    IF v->>'status' IS DISTINCT FROM 'auditado' THEN RAISE EXCEPTION '% (%): no quedó auditada (%)', r.ref, r.proveedor, v->>'status'; END IF;
  END LOOP;

  -- Solo lo esperado: ningún conteo ni sesión nuevos fuera de los objetivos
  IF EXISTS (SELECT 1 FROM prov_conteos c JOIN prov_inventario pi ON pi.id = c.prov_inventario_id
             WHERE pi.inventory_id = _inventory_id AND c.id NOT IN (SELECT id FROM _sp_pre_c) AND pi.id NOT IN (SELECT id FROM _sp_t)) THEN
    RAISE EXCEPTION 'Aparecieron conteos que no son de la simulación mientras se completaba';
  END IF;

  INSERT INTO simulacion_items (lote_id, tipo, referencia, item_id)
  SELECT v_lote, 'prov_conteo', t.ref, c.id FROM prov_conteos c JOIN _sp_t t ON t.id = c.prov_inventario_id WHERE c.id NOT IN (SELECT id FROM _sp_pre_c);
  INSERT INTO simulacion_items (lote_id, tipo, referencia, item_id)
  SELECT v_lote, 'prov_validado', t.ref, x.id FROM prov_validado x JOIN _sp_t t ON t.id = x.prov_inventario_id;
  INSERT INTO simulacion_items (lote_id, tipo, item_id)
  SELECT v_lote, 'prov_sesion', s.id FROM prov_sesiones s WHERE s.inventory_id = _inventory_id AND s.id NOT IN (SELECT id FROM _sp_pre_s);
  INSERT INTO simulacion_items (lote_id, tipo, referencia, item_id) SELECT v_lote, 'prov_inv_final', t.ref, t.id FROM _sp_t t;
  INSERT INTO simulacion_items (lote_id, tipo, item_id)
  SELECT v_lote, 'audit_log', a.id FROM audit_logs a
  WHERE a.user_id = _actor AND a.created_at = now() AND a.action_type = 'prov_conteo'
    AND a.id NOT IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'audit_log');
  UPDATE audit_logs a SET new_data = COALESCE(a.new_data, '{}'::jsonb) || jsonb_build_object('simulacion_lote_id', v_lote)
  WHERE a.id IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'audit_log') AND NOT COALESCE(a.new_data, '{}'::jsonb) ? 'simulacion_lote_id';
  UPDATE simulacion_items i SET datos = public.simulacion__fila(i.tipo, _inventory_id, i.referencia, i.item_id)
  WHERE i.lote_id = v_lote AND i.datos IS NULL AND i.tipo IN ('prov_conteo', 'prov_validado', 'prov_sesion', 'prov_inv_final', 'audit_log');

  v_res := jsonb_build_object(
    'lote', v_lote,
    'filas', (SELECT count(*) FROM _sp_t),
    'escenarios', (SELECT jsonb_object_agg(k, n) FROM (SELECT CASE esc WHEN 1 THEN 'correcto' WHEN 2 THEN 'faltante' WHEN 3 THEN 'sobrante'
                     WHEN 4 THEN 'c3_define' WHEN 5 THEN 'en_cero' ELSE 'completa_conteo_real' END AS k, count(*) AS n FROM _sp_t GROUP BY 1) x),
    'conteos', (SELECT count(*) FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'prov_conteo'),
    'sesiones', (SELECT count(*) FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'prov_sesion'),
    'reales_en_conflicto', (SELECT count(*) FROM prov_inventario WHERE inventory_id = _inventory_id AND status = 'conflicto'),
    'ms', round(extract(epoch FROM clock_timestamp() - v_t0) * 1000));
  UPDATE simulacion_lotes SET resumen = resumen || jsonb_build_object('proveedores', v_res) WHERE id = v_lote;
  INSERT INTO audit_logs (master_reference, user_id, action_type, new_data)
  VALUES ('SIMULACION', _actor, 'simulacion_proveedores', jsonb_build_object('inventory_id', _inventory_id, 'lote_id', v_lote) || v_res);
  RETURN v_res;
END $$;

REVOKE ALL ON FUNCTION public.simulacion_proveedores(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.simulacion__fila(text, uuid, text, uuid), public.simulacion__restaurar_fecha() FROM PUBLIC, anon, authenticated;