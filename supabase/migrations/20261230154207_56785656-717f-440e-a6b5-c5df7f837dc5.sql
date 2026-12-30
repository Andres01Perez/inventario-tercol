CREATE TABLE public.simulacion_lotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_id uuid NOT NULL REFERENCES public.inventories(id),
  semilla integer NOT NULL,
  estado text NOT NULL DEFAULT 'activa',
  resumen jsonb NOT NULL DEFAULT '{}'::jsonb,
  creado_por uuid NOT NULL,
  borrado_por uuid,
  borrado_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.simulacion_items (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lote_id uuid NOT NULL REFERENCES public.simulacion_lotes(id) ON DELETE CASCADE,
  tipo text NOT NULL,
  referencia text,
  item_id uuid,
  datos jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX simulacion_lotes_inv_idx ON public.simulacion_lotes (inventory_id, estado);
CREATE UNIQUE INDEX simulacion_lotes_una_activa ON public.simulacion_lotes (inventory_id) WHERE estado = 'activa';
CREATE INDEX simulacion_items_lote_idx ON public.simulacion_items (lote_id, tipo);

GRANT SELECT ON public.simulacion_lotes, public.simulacion_items TO authenticated;
GRANT ALL ON public.simulacion_lotes, public.simulacion_items TO service_role;

ALTER TABLE public.simulacion_lotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.simulacion_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "simulacion_lotes_read" ON public.simulacion_lotes FOR SELECT TO authenticated USING (public.is_superadmin(auth.uid()));
CREATE POLICY "simulacion_items_read" ON public.simulacion_items FOR SELECT TO authenticated USING (public.is_superadmin(auth.uid()));
CREATE POLICY "Lider proveedores no entra" ON public.simulacion_lotes AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (SELECT public.es_lider_proveedores((SELECT auth.uid())))) WITH CHECK (NOT (SELECT public.es_lider_proveedores((SELECT auth.uid()))));
CREATE POLICY "Lider proveedores no entra" ON public.simulacion_items AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (SELECT public.es_lider_proveedores((SELECT auth.uid())))) WITH CHECK (NOT (SELECT public.es_lider_proveedores((SELECT auth.uid()))));

CREATE TRIGGER trg_aa_bloquear_ver_como BEFORE INSERT OR DELETE OR UPDATE ON public.simulacion_lotes FOR EACH STATEMENT EXECUTE FUNCTION public.bloquear_ver_como();
CREATE TRIGGER trg_aa_bloquear_ver_como BEFORE INSERT OR DELETE OR UPDATE ON public.simulacion_items FOR EACH STATEMENT EXECUTE FUNCTION public.bloquear_ver_como();
CREATE TRIGGER block_closed_inventory_simulacion_lotes BEFORE INSERT OR DELETE OR UPDATE ON public.simulacion_lotes FOR EACH ROW EXECUTE FUNCTION public.block_closed_inventory();
CREATE TRIGGER simulacion_lotes_updated BEFORE UPDATE ON public.simulacion_lotes FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER simulacion_items_updated BEFORE UPDATE ON public.simulacion_items FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Cantidad simulada: e * f, distinta de e cuando f <> 1
CREATE OR REPLACE FUNCTION public.simulacion__q(e numeric, f numeric)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT GREATEST(CASE WHEN f = 1 THEN e
                       WHEN round(e * f, d) = e THEN e + sign(f - 1) * power(10::numeric, -d)
                       ELSE round(e * f, d) END, 0)
  FROM (SELECT CASE WHEN e = trunc(e) AND e >= 50 THEN 0 ELSE 2 END AS d) x
$$;
REVOKE ALL ON FUNCTION public.simulacion__q(numeric, numeric) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.simulacion_generar(_inventory_id uuid, _semilla integer, _actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' SET statement_timeout TO '300s'
AS $fn$
DECLARE
  v_nombre text; v_status text; v_lote uuid; v_res jsonb; v_filas jsonb; v_n int; v_esp int;
  r record; v jsonb; v_loc uuid; i int; v_err text; v_id uuid; v_punto text; v_lider uuid;
BEGIN
  SELECT nombre, status INTO v_nombre, v_status FROM inventories WHERE id = _inventory_id;
  IF v_nombre IS DISTINCT FROM 'Prueba' THEN RAISE EXCEPTION 'La simulación solo se permite en el inventario "Prueba"'; END IF;
  IF v_status IS DISTINCT FROM 'abierto' THEN RAISE EXCEPTION 'El inventario "Prueba" no está abierto'; END IF;
  IF EXISTS (SELECT 1 FROM simulacion_lotes WHERE inventory_id = _inventory_id AND estado = 'activa') THEN
    RAISE EXCEPTION 'Ya hay una simulación activa en este inventario';
  END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', _actor, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', _actor::text, true);
  IF NOT public.is_superadmin(auth.uid()) THEN RAISE EXCEPTION 'El actor de la simulación debe ser superadmin'; END IF;

  DROP TABLE IF EXISTS _sim_pre_audit, _sim_pre_loc, _sim_pre_ptloc, _sim_cand, _sim_ref, _sim_bod, _sim_loc, _sim_unit, _sim_cnt, _sim_creadas;
  CREATE TEMP TABLE _sim_pre_audit ON COMMIT DROP AS SELECT id FROM audit_logs;
  CREATE TEMP TABLE _sim_pre_loc ON COMMIT DROP AS SELECT id FROM locations WHERE inventory_id = _inventory_id;
  CREATE TEMP TABLE _sim_pre_ptloc ON COMMIT DROP AS SELECT id FROM pt_locations WHERE inventory_id = _inventory_id;
  CREATE TEMP TABLE _sim_creadas (ref text, pt boolean) ON COMMIT DROP;

  INSERT INTO simulacion_lotes (inventory_id, semilla, creado_por) VALUES (_inventory_id, _semilla, _actor) RETURNING id INTO v_lote;

  -- Candidatas MP / PP: pendientes, en ronda 1, con costo y sin ubicaciones
  CREATE TEMP TABLE _sim_cand ON COMMIT DROP AS
  SELECT m.referencia AS ref, m.material_type::text AS fam, m.control,
         public.erp_bodega_ctl(m.material_type, m.control, m.cant_alm_mp, m.cant_alm_pp, m.cant_pld, m.cant_plr, 'almacen') AS e_alm,
         public.erp_bodega_ctl(m.material_type, m.control, m.cant_alm_mp, m.cant_alm_pp, m.cant_pld, m.cant_plr, 'planta') AS e_pl,
         md5(_semilla::text || '|' || m.referencia) AS h
  FROM inventory_master m
  WHERE m.inventory_id = _inventory_id AND m.material_type IN ('MP', 'PP')
    AND COALESCE(m.origen, '') <> 'creada_en_conteo'
    AND m.status_alm = 'pendiente' AND m.status_pl = 'pendiente' AND m.audit_round_alm = 1 AND m.audit_round_pl = 1
    AND COALESCE(CASE WHEN m.material_type = 'MP' THEN m.costo_u_mp ELSE m.costo_u_pp END, 0) > 0
    AND NOT EXISTS (SELECT 1 FROM locations l WHERE l.inventory_id = _inventory_id AND l.master_reference = m.referencia);

  CREATE TEMP TABLE _sim_ref (ref text, fam text, zona text, weak boolean, ambas boolean, rn int, scen int, sub int, dos boolean DEFAULT false) ON COMMIT DROP;
  INSERT INTO _sim_ref (ref, fam, zona, weak, ambas)
  SELECT ref, fam, 'almacen', false, false FROM (SELECT * FROM _sim_cand WHERE fam = 'MP' AND e_alm >= 10 AND e_pl = 0 ORDER BY h LIMIT 60) a
  UNION ALL
  SELECT ref, fam, 'almacen', false, false FROM (SELECT * FROM _sim_cand WHERE fam = 'PP' AND control IS NOT NULL AND e_alm >= 10 ORDER BY h LIMIT 60) b
  UNION ALL
  SELECT ref, fam, 'planta', false, false FROM (SELECT * FROM _sim_cand WHERE fam = 'PP' AND control IS NULL AND e_pl >= 10 ORDER BY h LIMIT 100) c
  UNION ALL
  SELECT ref, fam, 'planta', NOT (e_alm = 0 AND e_pl >= 10), e_alm > 0
  FROM (SELECT * FROM _sim_cand WHERE fam = 'MP' AND e_pl > 0 ORDER BY (e_alm = 0 AND e_pl >= 10) DESC, (e_alm = 0) DESC, h LIMIT 20) d;

  INSERT INTO _sim_ref (ref, fam, zona, weak, ambas)
  SELECT referencia, 'PT', 'pt', false, false FROM (
    SELECT m.referencia FROM pt_master m
    WHERE m.inventory_id = _inventory_id AND COALESCE(m.origen, '') <> 'creada_en_conteo'
      AND m.status_slug = 'pendiente' AND m.audit_round = 1 AND COALESCE(m.cant_erp, 0) >= 10
      AND NOT EXISTS (SELECT 1 FROM pt_locations l WHERE l.inventory_id = _inventory_id AND l.referencia = m.referencia)
    ORDER BY md5(_semilla::text || '|' || m.referencia) LIMIT 60) p;

  IF (SELECT count(*) FROM _sim_ref WHERE zona = 'almacen') <> 120 OR (SELECT count(*) FROM _sim_ref WHERE zona = 'planta') <> 120
     OR (SELECT count(*) FROM _sim_ref WHERE zona = 'pt') <> 60 THEN
    RAISE EXCEPTION 'No hay suficientes referencias para la muestra (almacén %, planta %, PT %)',
      (SELECT count(*) FROM _sim_ref WHERE zona = 'almacen'), (SELECT count(*) FROM _sim_ref WHERE zona = 'planta'), (SELECT count(*) FROM _sim_ref WHERE zona = 'pt');
  END IF;

  UPDATE _sim_ref s SET rn = q.rn
  FROM (SELECT ref, zona, row_number() OVER (PARTITION BY zona ORDER BY weak, md5(_semilla::text || '#' || ref))::int AS rn FROM _sim_ref) q
  WHERE q.ref = s.ref AND q.zona = s.zona;

  UPDATE _sim_ref s SET scen = c.scen, sub = c.sub
  FROM (
    SELECT ref, zona,
      CASE WHEN rn <= a2 THEN 2 WHEN rn <= a3 THEN 3 WHEN rn <= a4 THEN 4 WHEN rn <= a5 THEN 5 WHEN rn <= a6 THEN 6 WHEN rn <= a8 THEN 8 ELSE 1 END AS scen,
      CASE WHEN rn <= a2 THEN (CASE WHEN rn <= ceil(n2 / 2.0) THEN 0 ELSE 1 END)
           WHEN rn <= a3 THEN 0
           WHEN rn <= a4 THEN (rn - a3 - 1) % 3
           WHEN rn <= a5 THEN (CASE WHEN zona <> 'pt' AND rn - a4 > ceil(n5 / 2.0) THEN 1 ELSE 0 END)
           WHEN rn <= a6 THEN (CASE WHEN rn - a5 <= ceil(n6 / 2.0) THEN 0 ELSE 1 END)
           ELSE 0 END AS sub
    FROM (SELECT x.*, n2 AS a2, n2 + n3 AS a3, n2 + n3 + n4 AS a4, n2 + n3 + n4 + n5 AS a5, n2 + n3 + n4 + n5 + n6 AS a6, n2 + n3 + n4 + n5 + n6 + 3 AS a8
          FROM (SELECT s0.ref, s0.zona, s0.rn, round(n * 0.15)::int AS n2, round(n * 0.10)::int AS n3, round(n * 0.10)::int AS n4,
                       round(n * 0.05)::int AS n5, round(n * 0.05)::int AS n6
                FROM (SELECT t.*, count(*) OVER (PARTITION BY zona) AS n FROM _sim_ref t) s0) x) y
  ) c WHERE c.ref = s.ref AND c.zona = s.zona;

  IF EXISTS (SELECT 1 FROM _sim_ref WHERE weak AND scen <> 1) THEN
    RAISE EXCEPTION 'La muestra de MP en planta no alcanza para los escenarios';
  END IF;

  UPDATE _sim_ref s SET dos = true
  FROM (SELECT ref, zona, scen, row_number() OVER (PARTITION BY zona, scen ORDER BY rn) AS k FROM _sim_ref WHERE zona <> 'pt' AND NOT weak) q
  WHERE q.ref = s.ref AND q.zona = s.zona AND ((q.scen IN (1, 2, 3, 4) AND q.k = 1) OR (q.scen = 1 AND q.k = 2));

  -- Foto previa de cada referencia
  INSERT INTO simulacion_items (lote_id, tipo, referencia, datos)
  SELECT v_lote, 'master', m.referencia, jsonb_build_object('status_slug', m.status_slug, 'status_alm', m.status_alm, 'status_pl', m.status_pl,
         'audit_round', m.audit_round, 'audit_round_alm', m.audit_round_alm, 'audit_round_pl', m.audit_round_pl, 'count_history', m.count_history,
         'escenario', s.scen, 'variante', s.sub, 'zona', s.zona, 'dos', s.dos)
  FROM _sim_ref s JOIN inventory_master m ON m.inventory_id = _inventory_id AND m.referencia = s.ref WHERE s.zona <> 'pt';
  INSERT INTO simulacion_items (lote_id, tipo, referencia, datos)
  SELECT v_lote, 'pt_master', m.referencia, jsonb_build_object('status_slug', m.status_slug, 'audit_round', m.audit_round, 'count_history', m.count_history,
         'escenario', s.scen, 'variante', s.sub, 'zona', s.zona)
  FROM _sim_ref s JOIN pt_master m ON m.inventory_id = _inventory_id AND m.referencia = s.ref WHERE s.zona = 'pt';

  -- Bodegas físicas y líderes
  CREATE TEMP TABLE _sim_bod (zona text, k int, nombre text, lider uuid) ON COMMIT DROP;
  INSERT INTO _sim_bod (zona, k, nombre) VALUES
    ('almacen', 0, 'Bodega 1'), ('almacen', 1, 'Bodega 3'), ('almacen', 2, 'Almacén'),
    ('planta', 0, 'Bodega 2'), ('planta', 1, 'Bodega 4'), ('planta', 2, 'Bodega 7'),
    ('pt', 0, 'Piso 1'), ('pt', 1, 'Piso 2'), ('pt', 2, 'Piso 4');
  UPDATE _sim_bod b SET lider = COALESCE(
    (SELECT p.id FROM profiles p JOIN user_roles ur ON ur.user_id = p.id AND ur.role = 'supervisor'
      WHERE p.full_name ILIKE CASE WHEN b.zona = 'pt' THEN b.nombre || ' PT' WHEN b.nombre = 'Almacén' THEN '%Aux Almacen%' ELSE '%(' || b.nombre || ')%' END
      ORDER BY p.full_name LIMIT 1),
    (SELECT p.id FROM profiles p JOIN user_roles ur ON ur.user_id = p.id AND ur.role = 'supervisor'
      WHERE p.full_name NOT ILIKE 'Piso%' AND p.full_name NOT ILIKE '%(Bodega%' ORDER BY p.full_name DESC LIMIT 1));

  CREATE TEMP TABLE _sim_loc (ref text, fam text, bodega text, idx int, fis text, punto text, metodo text, lio numeric, frac numeric, rn int, loc_id uuid) ON COMMIT DROP;
  INSERT INTO _sim_loc (ref, fam, bodega, idx, fis, frac, rn)
  SELECT s.ref, s.fam, s.zona, 1, b.nombre, CASE WHEN s.dos THEN 0.6 ELSE 1 END, s.rn
  FROM _sim_ref s JOIN _sim_bod b ON b.zona = s.zona AND b.k = s.rn % 3
  UNION ALL
  SELECT s.ref, s.fam, s.zona, 2, b.nombre, 0.4, s.rn
  FROM _sim_ref s JOIN _sim_bod b ON b.zona = s.zona AND b.k = (s.rn + 1) % 3 WHERE s.dos
  UNION ALL
  SELECT s.ref, s.fam, 'almacen', 1, b.nombre, 1, s.rn
  FROM _sim_ref s JOIN _sim_bod b ON b.zona = 'almacen' AND b.k = s.rn % 3 WHERE s.ambas;

  UPDATE _sim_loc l SET
    metodo = CASE WHEN l.bodega = 'pt' THEN NULL ELSE (ARRAY['POR LIOS', 'UNA A UNA', 'TARADO'])[(l.rn + l.idx) % 3 + 1] END,
    lio = CASE WHEN l.bodega <> 'pt' AND (l.rn + l.idx) % 3 = 0 THEN 50 ELSE NULL END,
    punto = CASE WHEN l.bodega = 'pt' THEN 'SIM-' || lpad(l.rn::text, 3, '0') ELSE COALESCE(
      (SELECT x.punto FROM (SELECT pc.punto, row_number() OVER (ORDER BY pc.punto) AS k, count(*) OVER () AS n
                            FROM puntos_conteo pc WHERE pc.activo AND pc.punto <> '' AND lower(pc.bodega_fisica) = lower(l.fis)) x
       WHERE x.k = (l.rn % x.n) + 1), 'GENERAL') END;

  -- Pisos de PT asignados a sus líderes
  FOR r IN SELECT nombre, lider FROM _sim_bod WHERE zona = 'pt' LOOP
    IF NOT EXISTS (SELECT 1 FROM pt_floor_assignments WHERE inventory_id = _inventory_id AND piso = r.nombre) THEN
      INSERT INTO pt_floor_assignments (inventory_id, piso, supervisor_id) VALUES (_inventory_id, r.nombre, r.lider) RETURNING id INTO v_id;
      INSERT INTO simulacion_items (lote_id, tipo, referencia, item_id) VALUES (v_lote, 'piso', r.nombre, v_id);
    END IF;
  END LOOP;

  -- Ubicaciones con el importador real
  SELECT jsonb_agg(jsonb_build_object('hoja', q.bodega, 'fila', q.f, 'referencia', q.ref, 'tipo', q.fam, 'bodega', q.fis, 'punto', q.punto,
                                      'metodo', q.metodo, 'lio', q.lio, 'piso', q.fis, 'ubic', q.punto, 'ue', 12) ORDER BY q.f), count(*)
  INTO v_filas, v_esp
  FROM (SELECT l.*, row_number() OVER (ORDER BY l.bodega, l.ref, l.idx) + 1 AS f FROM _sim_loc l) q;

  v_res := public.ubicaciones_importar(_inventory_id, v_filas, true, 'SIMULACION');
  IF (v_res->>'creadas')::int IS DISTINCT FROM v_esp THEN
    SELECT string_agg((x->>'referencia') || ': ' || COALESCE(x->>'estado', '') || ' ' || COALESCE(x->>'motivo', ''), '; ') INTO v_err
    FROM (SELECT x FROM jsonb_array_elements(v_res->'filas') x WHERE x->>'estado' IS DISTINCT FROM 'crear' LIMIT 6) y;
    RAISE EXCEPTION 'El importador creó % de % ubicaciones. %', v_res->>'creadas', v_esp, COALESCE(v_err, '');
  END IF;

  UPDATE _sim_loc s SET loc_id = l.id FROM locations l
  WHERE s.bodega <> 'pt' AND l.inventory_id = _inventory_id AND l.master_reference = s.ref
    AND l.id NOT IN (SELECT id FROM _sim_pre_loc)
    AND public.location_bodega(l.assigned_admin_id) = s.bodega
    AND lower(public.normalize_location_name(l.location_name)) = lower(public.normalize_location_name(s.fis));
  UPDATE _sim_loc s SET loc_id = l.id FROM pt_locations l
  WHERE s.bodega = 'pt' AND l.inventory_id = _inventory_id AND l.referencia = s.ref AND l.piso = s.fis
    AND l.id NOT IN (SELECT id FROM _sim_pre_ptloc);
  IF EXISTS (SELECT 1 FROM _sim_loc WHERE loc_id IS NULL) THEN
    RAISE EXCEPTION 'No se encontraron % ubicaciones recién creadas', (SELECT count(*) FROM _sim_loc WHERE loc_id IS NULL);
  END IF;

  UPDATE locations l SET observaciones = 'SIMULACIÓN', assigned_supervisor_id = b.lider
  FROM _sim_loc s JOIN _sim_bod b ON b.nombre = s.fis AND b.zona = s.bodega
  WHERE l.id = s.loc_id AND s.bodega <> 'pt';

  -- Totales por referencia y bodega según el escenario
  CREATE TEMP TABLE _sim_unit ON COMMIT DROP AS
  SELECT u.ref, u.bodega, u.scen, u.sub, u.rn, u.e,
    CASE u.scen WHEN 1 THEN u.e WHEN 2 THEN public.simulacion__q(u.e, CASE WHEN u.sub = 0 THEN 1 - (1 + u.rn % 5) / 100.0 ELSE 1 - (20 + (u.rn * 7) % 41) / 100.0 END)
                WHEN 3 THEN public.simulacion__q(u.e, 1 + (5 + (u.rn * 5) % 36) / 100.0)
                WHEN 4 THEN public.simulacion__q(u.e, 0.9) WHEN 5 THEN public.simulacion__q(u.e, 0.8)
                WHEN 6 THEN CASE WHEN u.sub = 0 THEN u.e ELSE public.simulacion__q(u.e, 0.9) END
                WHEN 8 THEN 0 END AS t1,
    CASE u.scen WHEN 1 THEN u.e WHEN 2 THEN public.simulacion__q(u.e, CASE WHEN u.sub = 0 THEN 1 - (1 + u.rn % 5) / 100.0 ELSE 1 - (20 + (u.rn * 7) % 41) / 100.0 END)
                WHEN 3 THEN public.simulacion__q(u.e, 1 + (5 + (u.rn * 5) % 36) / 100.0)
                WHEN 4 THEN public.simulacion__q(u.e, 1.1) WHEN 5 THEN public.simulacion__q(u.e, 1.15)
                WHEN 6 THEN CASE WHEN u.sub = 0 THEN NULL ELSE public.simulacion__q(u.e, 1.1) END
                WHEN 8 THEN 0 END AS t2,
    CASE u.scen WHEN 4 THEN CASE u.sub WHEN 0 THEN public.simulacion__q(u.e, 0.9) WHEN 1 THEN public.simulacion__q(u.e, 1.1) ELSE u.e END
                WHEN 5 THEN public.simulacion__q(u.e, 0.9) END AS t3,
    CASE WHEN u.scen = 5 THEN public.simulacion__q(u.e, 1.05) END AS t4,
    CASE WHEN u.scen = 5 AND u.sub = 1 THEN public.simulacion__q(u.e, 0.95) END AS t5
  FROM (
    SELECT DISTINCT l.ref, l.bodega,
           CASE WHEN s.zona = l.bodega THEN s.scen ELSE 1 END AS scen,
           CASE WHEN s.zona = l.bodega THEN s.sub ELSE 0 END AS sub, s.rn,
           CASE WHEN l.bodega = 'pt' THEN (SELECT pm.cant_erp FROM pt_master pm WHERE pm.inventory_id = _inventory_id AND pm.referencia = l.ref)
                ELSE (SELECT public.erp_bodega_ctl(m.material_type, m.control, m.cant_alm_mp, m.cant_alm_pp, m.cant_pld, m.cant_plr, l.bodega)
                      FROM inventory_master m WHERE m.inventory_id = _inventory_id AND m.referencia = l.ref) END AS e
    FROM _sim_loc l JOIN _sim_ref s ON s.ref = l.ref AND ((l.bodega = 'pt') = (s.zona = 'pt'))
  ) u;

  CREATE TEMP TABLE _sim_cnt ON COMMIT DROP AS
  SELECT l.loc_id, (l.bodega = 'pt') AS pt, l.ref, u.scen, u.sub, x.ronda,
         CASE WHEN l.frac = 1 THEN x.t WHEN l.idx = 1 THEN round(x.t * 0.6, 2) ELSE x.t - round(x.t * 0.6, 2) END AS qty
  FROM _sim_loc l JOIN _sim_unit u ON u.ref = l.ref AND u.bodega = l.bodega
  CROSS JOIN LATERAL (VALUES (1, u.t1), (2, u.t2), (3, u.t3), (4, u.t4), (5, u.t5)) AS x(ronda, t)
  WHERE x.t IS NOT NULL;

  -- Rondas: guardar conteos como la transcripción y validar como la app
  FOR i IN 1..5 LOOP
    INSERT INTO inventory_counts (location_id, supervisor_id, audit_round, quantity_counted, inventory_id)
    SELECT loc_id, _actor, ronda, qty, _inventory_id FROM _sim_cnt WHERE NOT pt AND ronda = i;
    INSERT INTO pt_counts (inventory_id, location_id, supervisor_id, audit_round, quantity_counted)
    SELECT _inventory_id, loc_id, _actor, ronda, qty FROM _sim_cnt WHERE pt AND ronda = i;

    IF i = 4 THEN
      -- Única excepción hecha a mano: pasar a C5 (Críticos) lo que la app hoy cerraría sola en C4
      UPDATE inventory_master m SET
        audit_round_alm = CASE WHEN u.bodega = 'almacen' THEN 5 ELSE m.audit_round_alm END,
        status_alm = CASE WHEN u.bodega = 'almacen' THEN 'critico' ELSE m.status_alm END,
        audit_round_pl = CASE WHEN u.bodega = 'planta' THEN 5 ELSE m.audit_round_pl END,
        status_pl = CASE WHEN u.bodega = 'planta' THEN 'critico' ELSE m.status_pl END,
        status_slug = 'critico', audit_round = 5
      FROM _sim_unit u WHERE u.scen = 5 AND u.sub = 1 AND u.bodega <> 'pt' AND m.inventory_id = _inventory_id AND m.referencia = u.ref;
    END IF;

    FOR r IN SELECT DISTINCT ref FROM _sim_cnt WHERE NOT pt AND ronda = i AND NOT (i = 4 AND scen = 5 AND sub = 1) ORDER BY ref LOOP
      v := public.validate_and_close_round(r.ref, _actor, _inventory_id);
      IF v->>'error' IS NOT NULL THEN RAISE EXCEPTION 'Validación de % (C%): %', r.ref, i, v->>'error'; END IF;
    END LOOP;
    FOR r IN SELECT DISTINCT ref FROM _sim_cnt WHERE pt AND ronda = i ORDER BY ref LOOP
      v := public.pt_validate_and_close_round(_inventory_id, r.ref, _actor);
      IF v->>'error' IS NOT NULL THEN RAISE EXCEPTION 'Validación PT de % (C%): %', r.ref, i, v->>'error'; END IF;
    END LOOP;
  END LOOP;

  -- Referencias creadas en conteo (sin saldo ERP)
  FOR r IN SELECT * FROM (VALUES
      ('SIM-ALM-MP-01', 'MP', 'almacen', 'Bodega 1', 120::numeric), ('SIM-ALM-MP-02', 'MP', 'almacen', 'Bodega 3', 45::numeric),
      ('SIM-ALM-PP-01', 'PP', 'almacen', 'Almacén', 300::numeric),
      ('SIM-PL-PP-01', 'PP', 'planta', 'Bodega 2', 80::numeric), ('SIM-PL-PP-02', 'PP', 'planta', 'Bodega 4', 250::numeric),
      ('SIM-PL-PP-03', 'PP', 'planta', 'Bodega 7', 36::numeric)) AS t(ref, fam, bod, fis, qty) LOOP
    v_punto := COALESCE((SELECT min(pc.punto) FROM puntos_conteo pc WHERE pc.activo AND pc.punto <> '' AND lower(pc.bodega_fisica) = lower(r.fis)), 'GENERAL');
    v := public.crear_referencia_y_ubicacion(_inventory_id, r.ref, r.fam, r.bod, r.fis, v_punto, 'Referencia de SIMULACIÓN', r.qty, 1, true);
    IF v->>'estado' IS DISTINCT FROM 'ok' OR NOT COALESCE((v->>'creada')::boolean, false) THEN RAISE EXCEPTION 'No se pudo crear %: %', r.ref, v::text; END IF;
    v_loc := (v->>'location_id')::uuid;
    INSERT INTO _sim_creadas VALUES (v->>'referencia', false);
    INSERT INTO inventory_counts (location_id, supervisor_id, audit_round, quantity_counted, inventory_id) VALUES (v_loc, _actor, 2, r.qty, _inventory_id);
    v := public.validate_and_close_round(v->>'referencia', _actor, _inventory_id);
    IF v->>'error' IS NOT NULL THEN RAISE EXCEPTION 'Validación de %: %', r.ref, v->>'error'; END IF;
    SELECT lider INTO v_lider FROM _sim_bod WHERE nombre = r.fis;
    UPDATE locations SET observaciones = 'SIMULACIÓN', assigned_supervisor_id = v_lider, metodo_conteo = 'UNA A UNA' WHERE id = v_loc;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES ('SIM-PT-01', 'Piso 1', 60::numeric), ('SIM-PT-02', 'Piso 2', 144::numeric), ('SIM-PT-03', 'Piso 4', 24::numeric)) AS t(ref, piso, qty) LOOP
    v := public.crear_referencia_pt_y_ubicacion(_inventory_id, r.ref, 'Referencia de SIMULACIÓN', r.piso, NULL, 'SIM-NUEVA', NULL, 12, r.qty, true);
    IF v->>'estado' IS DISTINCT FROM 'ok' OR NOT COALESCE((v->>'creada')::boolean, false) THEN RAISE EXCEPTION 'No se pudo crear %: %', r.ref, v::text; END IF;
    v_loc := (v->>'location_id')::uuid;
    INSERT INTO _sim_creadas VALUES (v->>'referencia', true);
    INSERT INTO pt_counts (inventory_id, location_id, supervisor_id, audit_round, quantity_counted) VALUES (_inventory_id, v_loc, _actor, 2, r.qty);
    v := public.pt_validate_and_close_round(_inventory_id, v->>'referencia', _actor);
    IF v->>'error' IS NOT NULL THEN RAISE EXCEPTION 'Validación PT de %: %', r.ref, v->>'error'; END IF;
  END LOOP;

  -- Registro exacto de lo creado
  INSERT INTO simulacion_items (lote_id, tipo, referencia) SELECT v_lote, CASE WHEN pt THEN 'pt_master_creada' ELSE 'master_creada' END, ref FROM _sim_creadas;
  INSERT INTO simulacion_items (lote_id, tipo, referencia, item_id)
  SELECT v_lote, 'location', l.master_reference, l.id FROM locations l
  WHERE l.inventory_id = _inventory_id AND l.id NOT IN (SELECT id FROM _sim_pre_loc)
    AND (l.master_reference IN (SELECT ref FROM _sim_ref WHERE zona <> 'pt') OR l.master_reference IN (SELECT ref FROM _sim_creadas WHERE NOT pt));
  INSERT INTO simulacion_items (lote_id, tipo, referencia, item_id)
  SELECT v_lote, 'pt_location', l.referencia, l.id FROM pt_locations l
  WHERE l.inventory_id = _inventory_id AND l.id NOT IN (SELECT id FROM _sim_pre_ptloc)
    AND (l.referencia IN (SELECT ref FROM _sim_ref WHERE zona = 'pt') OR l.referencia IN (SELECT ref FROM _sim_creadas WHERE pt));
  INSERT INTO simulacion_items (lote_id, tipo, item_id)
  SELECT v_lote, 'count', c.id FROM inventory_counts c WHERE c.location_id IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'location');
  INSERT INTO simulacion_items (lote_id, tipo, item_id)
  SELECT v_lote, 'pt_count', c.id FROM pt_counts c WHERE c.location_id IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'pt_location');
  INSERT INTO simulacion_items (lote_id, tipo, item_id)
  SELECT v_lote, 'audit_log', a.id FROM audit_logs a WHERE a.user_id = _actor AND a.id NOT IN (SELECT id FROM _sim_pre_audit);

  v_res := jsonb_build_object(
    'lote', v_lote, 'semilla', _semilla,
    'referencias', (SELECT jsonb_object_agg(zona, n) FROM (SELECT zona, count(*) n FROM _sim_ref GROUP BY zona) x),
    'creadas_en_conteo', (SELECT count(*) FROM _sim_creadas),
    'ubicaciones', (SELECT count(*) FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'location'),
    'ubicaciones_pt', (SELECT count(*) FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'pt_location'),
    'conteos', (SELECT count(*) FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'count'),
    'conteos_pt', (SELECT count(*) FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'pt_count'),
    'dos_ubicaciones', (SELECT count(*) FROM _sim_ref WHERE dos),
    'excepcion_c5', (SELECT COALESCE(jsonb_agg(ref ORDER BY ref), '[]'::jsonb) FROM _sim_unit WHERE scen = 5 AND sub = 1 AND bodega <> 'pt'),
    'estados', (SELECT jsonb_object_agg(k, n) FROM (
        SELECT u.bodega || ' e' || u.scen || '.' || u.sub || ' ' ||
               CASE WHEN u.bodega = 'pt' THEN (SELECT pm.status_slug || ' r' || pm.audit_round FROM pt_master pm WHERE pm.inventory_id = _inventory_id AND pm.referencia = u.ref)
                    ELSE (SELECT CASE WHEN u.bodega = 'almacen' THEN m.status_alm || ' r' || m.audit_round_alm ELSE m.status_pl || ' r' || m.audit_round_pl END
                          FROM inventory_master m WHERE m.inventory_id = _inventory_id AND m.referencia = u.ref) END AS k, count(*) AS n
        FROM _sim_unit u GROUP BY 1) x));

  UPDATE simulacion_lotes SET resumen = v_res WHERE id = v_lote;
  INSERT INTO audit_logs (master_reference, user_id, action_type, new_data)
  VALUES ('SIMULACION', _actor, 'simulacion_inicio', jsonb_build_object('inventory_id', _inventory_id, 'lote_id', v_lote, 'semilla', _semilla));
  RETURN v_res;
END $fn$;
REVOKE ALL ON FUNCTION public.simulacion_generar(uuid, integer, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.simulacion_activa(_inventory_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object('lote_id', l.id, 'creada', l.created_at, 'semilla', l.semilla, 'resumen', l.resumen)
  FROM public.simulacion_lotes l
  WHERE l.inventory_id = _inventory_id AND l.estado = 'activa' AND public.is_superadmin(auth.uid())
$$;
REVOKE ALL ON FUNCTION public.simulacion_activa(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.simulacion_activa(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.simulacion_limpiar(_inventory_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' SET statement_timeout TO '300s'
AS $fn$
DECLARE
  v_uid uuid := auth.uid(); v_status text; v_lote uuid; v_ajenas text;
  n_val int; n_cnt int; n_loc int; n_ptval int; n_ptcnt int; n_ptloc int; n_piso int; n_m int; n_ptm int; n_ref int; n_ptref int; n_log int;
BEGIN
  PERFORM public.rechazar_lider_proveedores();
  IF v_uid IS NULL OR NOT public.is_superadmin(v_uid) THEN RAISE EXCEPTION 'Solo el superadministrador puede borrar la simulación'; END IF;
  IF public.en_modo_ver_como() THEN RAISE EXCEPTION 'Modo Ver como: solo lectura'; END IF;
  SELECT status INTO v_status FROM inventories WHERE id = _inventory_id;
  IF v_status IS DISTINCT FROM 'abierto' THEN RAISE EXCEPTION 'El inventario está cerrado: no se puede borrar la simulación'; END IF;
  SELECT id INTO v_lote FROM simulacion_lotes WHERE inventory_id = _inventory_id AND estado = 'activa' FOR UPDATE;
  IF v_lote IS NULL THEN RAISE EXCEPTION 'No hay una simulación activa en este inventario'; END IF;

  -- Nada ajeno a la simulación en las referencias tocadas
  SELECT string_agg(DISTINCT ref, ', ') INTO v_ajenas FROM (
    SELECT l.master_reference AS ref FROM locations l
    WHERE l.inventory_id = _inventory_id
      AND l.master_reference IN (SELECT referencia FROM simulacion_items WHERE lote_id = v_lote AND tipo IN ('master', 'master_creada'))
      AND l.id NOT IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'location')
    UNION ALL
    SELECT l.master_reference FROM inventory_counts c JOIN locations l ON l.id = c.location_id
    WHERE c.location_id IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'location')
      AND c.id NOT IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'count')
    UNION ALL
    SELECT l.referencia FROM pt_locations l
    WHERE l.inventory_id = _inventory_id
      AND l.referencia IN (SELECT referencia FROM simulacion_items WHERE lote_id = v_lote AND tipo IN ('pt_master', 'pt_master_creada'))
      AND l.id NOT IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'pt_location')
    UNION ALL
    SELECT l.referencia FROM pt_counts c JOIN pt_locations l ON l.id = c.location_id
    WHERE c.location_id IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'pt_location')
      AND c.id NOT IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'pt_count')) x;
  IF v_ajenas IS NOT NULL THEN
    RAISE EXCEPTION 'No se borró nada: estas referencias tienen ubicaciones o conteos que no son de la simulación: %', v_ajenas;
  END IF;

  DELETE FROM validated_counts WHERE location_id IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'location');
  GET DIAGNOSTICS n_val = ROW_COUNT;
  DELETE FROM inventory_counts WHERE location_id IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'location');
  GET DIAGNOSTICS n_cnt = ROW_COUNT;
  DELETE FROM locations WHERE id IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'location');
  GET DIAGNOSTICS n_loc = ROW_COUNT;
  DELETE FROM pt_validated_counts WHERE location_id IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'pt_location');
  GET DIAGNOSTICS n_ptval = ROW_COUNT;
  DELETE FROM pt_counts WHERE location_id IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'pt_location');
  GET DIAGNOSTICS n_ptcnt = ROW_COUNT;
  DELETE FROM pt_locations WHERE id IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'pt_location');
  GET DIAGNOSTICS n_ptloc = ROW_COUNT;
  DELETE FROM pt_floor_assignments a
  WHERE a.id IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'piso')
    AND NOT EXISTS (SELECT 1 FROM pt_locations l WHERE l.inventory_id = a.inventory_id AND l.piso = a.piso);
  GET DIAGNOSTICS n_piso = ROW_COUNT;

  DELETE FROM inventory_master m
  WHERE m.inventory_id = _inventory_id AND m.origen = 'creada_en_conteo'
    AND m.referencia IN (SELECT referencia FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'master_creada');
  GET DIAGNOSTICS n_m = ROW_COUNT;
  DELETE FROM pt_master m
  WHERE m.inventory_id = _inventory_id AND m.origen = 'creada_en_conteo'
    AND m.referencia IN (SELECT referencia FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'pt_master_creada');
  GET DIAGNOSTICS n_ptm = ROW_COUNT;

  UPDATE inventory_master m SET
    status_slug = i.datos->>'status_slug', status_alm = i.datos->>'status_alm', status_pl = i.datos->>'status_pl',
    audit_round = (i.datos->>'audit_round')::int, audit_round_alm = (i.datos->>'audit_round_alm')::int, audit_round_pl = (i.datos->>'audit_round_pl')::int,
    count_history = CASE WHEN jsonb_typeof(i.datos->'count_history') = 'null' THEN NULL ELSE i.datos->'count_history' END
  FROM simulacion_items i
  WHERE i.lote_id = v_lote AND i.tipo = 'master' AND m.inventory_id = _inventory_id AND m.referencia = i.referencia;
  GET DIAGNOSTICS n_ref = ROW_COUNT;
  UPDATE pt_master m SET
    status_slug = i.datos->>'status_slug', audit_round = (i.datos->>'audit_round')::int,
    count_history = COALESCE(i.datos->'count_history', '[]'::jsonb)
  FROM simulacion_items i
  WHERE i.lote_id = v_lote AND i.tipo = 'pt_master' AND m.inventory_id = _inventory_id AND m.referencia = i.referencia;
  GET DIAGNOSTICS n_ptref = ROW_COUNT;

  DELETE FROM audit_logs WHERE id IN (SELECT item_id FROM simulacion_items WHERE lote_id = v_lote AND tipo = 'audit_log');
  GET DIAGNOSTICS n_log = ROW_COUNT;

  DELETE FROM simulacion_items WHERE lote_id = v_lote;
  UPDATE simulacion_lotes SET estado = 'borrada', borrado_por = v_uid, borrado_at = now() WHERE id = v_lote;
  INSERT INTO audit_logs (master_reference, user_id, action_type, new_data)
  VALUES ('SIMULACION', v_uid, 'simulacion_borrada', jsonb_build_object('inventory_id', _inventory_id, 'lote_id', v_lote,
    'ubicaciones', n_loc, 'conteos', n_cnt, 'validaciones', n_val, 'ubicaciones_pt', n_ptloc, 'conteos_pt', n_ptcnt, 'validaciones_pt', n_ptval,
    'referencias_restauradas', n_ref + n_ptref, 'referencias_creadas_borradas', n_m + n_ptm, 'historial', n_log));

  RETURN jsonb_build_object('lote_id', v_lote, 'ubicaciones', n_loc, 'conteos', n_cnt, 'validaciones', n_val,
    'ubicaciones_pt', n_ptloc, 'conteos_pt', n_ptcnt, 'validaciones_pt', n_ptval, 'pisos', n_piso,
    'referencias_restauradas', n_ref + n_ptref, 'referencias_creadas_borradas', n_m + n_ptm, 'historial', n_log);
END $fn$;
REVOKE ALL ON FUNCTION public.simulacion_limpiar(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.simulacion_limpiar(uuid) TO authenticated;