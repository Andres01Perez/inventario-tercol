ALTER TABLE public.prov_inventario ADD COLUMN IF NOT EXISTS fecha_saldos_nago date;

-- ---------- Ninguna escritura en inventarios cerrados ----------
CREATE TRIGGER block_closed_inventory_prov_inventario BEFORE INSERT OR DELETE OR UPDATE ON public.prov_inventario
  FOR EACH ROW EXECUTE FUNCTION public.block_closed_inventory();
CREATE TRIGGER block_closed_inventory_prov_sesiones BEFORE INSERT OR DELETE OR UPDATE ON public.prov_sesiones
  FOR EACH ROW EXECUTE FUNCTION public.block_closed_inventory();

CREATE OR REPLACE FUNCTION public.prov__bloquear_cerrado() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; v_status text;
BEGIN
  IF TG_OP = 'DELETE' THEN v_id := OLD.prov_inventario_id; ELSE v_id := NEW.prov_inventario_id; END IF;
  SELECT i.status INTO v_status FROM public.prov_inventario pi JOIN public.inventories i ON i.id = pi.inventory_id WHERE pi.id = v_id;
  IF v_status IS DISTINCT FROM 'abierto' THEN
    RAISE EXCEPTION 'El inventario está cerrado: no se permiten cambios sobre datos históricos';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.prov__bloquear_cerrado() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER block_closed_inventory_prov_conteos BEFORE INSERT OR DELETE OR UPDATE ON public.prov_conteos
  FOR EACH ROW EXECUTE FUNCTION public.prov__bloquear_cerrado();
CREATE TRIGGER block_closed_inventory_prov_validado BEFORE INSERT OR DELETE OR UPDATE ON public.prov_validado
  FOR EACH ROW EXECUTE FUNCTION public.prov__bloquear_cerrado();

-- ---------- Saldos NAGO: guarda su propia fecha de corte ----------
CREATE OR REPLACE FUNCTION public.prov_importar_saldos(_inventory_id uuid, _fecha_corte date, _filas jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ids uuid[]; v_id uuid; v_nuevos integer; v_n integer := 0; v_omitidas integer;
BEGIN
  IF v_uid IS NULL OR NOT public.is_superadmin(v_uid) THEN RAISE EXCEPTION 'Solo superadmin'; END IF;
  PERFORM public.prov__exigir_abierto(_inventory_id);
  IF _fecha_corte IS NULL THEN RAISE EXCEPTION 'La fecha de corte es obligatoria'; END IF;
  IF _filas IS NULL OR jsonb_typeof(_filas) <> 'array' OR jsonb_array_length(_filas) = 0 THEN RAISE EXCEPTION 'No hay filas para importar'; END IF;

  CREATE TEMP TABLE _prov_saldos ON COMMIT DROP AS
  WITH f AS (
    SELECT btrim(coalesce(x->>'codigo', '')) AS codigo, btrim(coalesce(x->>'proveedor', '')) AS proveedor,
           public.prov_norm(x->>'referencia') AS ref,
           coalesce((x->>'disponible')::numeric, 0) AS disp, coalesce((x->>'reservado')::numeric, 0) AS res
    FROM jsonb_array_elements(_filas) x
  ), ex AS (SELECT public.prov_norm(nombre) AS k FROM public.prov_excluidos)
  SELECT public.prov_norm(f.codigo) AS cod_k, max(f.codigo) AS codigo, max(f.proveedor) AS proveedor, f.ref,
         sum(f.disp) AS disp, sum(f.res) AS res
  FROM f
  WHERE f.codigo <> '' AND f.ref <> ''
    AND public.prov_norm(f.codigo) NOT IN (SELECT k FROM ex) AND public.prov_norm(f.proveedor) NOT IN (SELECT k FROM ex)
  GROUP BY public.prov_norm(f.codigo), f.ref;

  WITH nv AS (
    INSERT INTO public.proveedores (codigo_erp, nombre)
    SELECT DISTINCT ON (s.cod_k) s.codigo, coalesce(nullif(s.proveedor, ''), s.codigo)
    FROM _prov_saldos s
    WHERE NOT EXISTS (SELECT 1 FROM public.proveedores p WHERE public.prov_norm(p.codigo_erp) = s.cod_k)
    ORDER BY s.cod_k
    RETURNING 1
  ) SELECT count(*) INTO v_nuevos FROM nv;

  SELECT count(*) INTO v_omitidas FROM _prov_saldos s
  WHERE NOT EXISTS (SELECT 1 FROM public.inventory_master m WHERE m.inventory_id = _inventory_id AND public.prov_norm(m.referencia) = s.ref);

  WITH up AS (
    INSERT INTO public.prov_inventario (inventory_id, proveedor_id, referencia, material_type, erp_disponible, erp_reservada, fecha_corte_erp, fecha_saldos_nago, origen)
    SELECT _inventory_id, p.id, m.referencia, m.material_type, s.disp, s.res, _fecha_corte, _fecha_corte, 'app'
    FROM _prov_saldos s
    JOIN public.proveedores p ON public.prov_norm(p.codigo_erp) = s.cod_k
    JOIN LATERAL (SELECT im.referencia, im.material_type FROM public.inventory_master im
                  WHERE im.inventory_id = _inventory_id AND public.prov_norm(im.referencia) = s.ref
                  ORDER BY im.referencia LIMIT 1) m ON true
    WHERE (s.disp + s.res) <> 0
       OR EXISTS (SELECT 1 FROM public.prov_inventario e WHERE e.inventory_id = _inventory_id AND e.proveedor_id = p.id AND e.referencia = m.referencia)
    ON CONFLICT (inventory_id, proveedor_id, referencia) DO UPDATE
      SET erp_disponible = EXCLUDED.erp_disponible, erp_reservada = EXCLUDED.erp_reservada,
          fecha_corte_erp = EXCLUDED.fecha_corte_erp, fecha_saldos_nago = EXCLUDED.fecha_saldos_nago
    RETURNING id
  ) SELECT array_agg(id) INTO v_ids FROM up;

  v_n := coalesce(array_length(v_ids, 1), 0);
  FOR v_id IN SELECT pi.id FROM public.prov_inventario pi WHERE pi.id = ANY(coalesce(v_ids, '{}')) AND pi.status IN ('pendiente', 'conflicto', 'n/a') LOOP
    PERFORM public.prov__validar(v_id, v_uid);
  END LOOP;

  PERFORM public.prov__log('PROVEEDORES', v_uid, 'prov_import_saldos', NULL, NULL,
    jsonb_build_object('inventory_id', _inventory_id, 'fecha_corte', _fecha_corte, 'aplicadas', v_n,
                       'proveedores_nuevos', v_nuevos, 'sin_maestra', v_omitidas));
  RETURN jsonb_build_object('aplicadas', v_n, 'proveedores_nuevos', v_nuevos, 'sin_maestra', v_omitidas);
END $$;

-- ---------- Vista previa de conteos: conteos actuales y saldos del proveedor ----------
CREATE OR REPLACE FUNCTION public.prov_previsualizar_conteos(_inventory_id uuid, _filas jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v jsonb;
BEGIN
  IF NOT public.is_superadmin(auth.uid()) THEN RAISE EXCEPTION 'Solo superadmin'; END IF;
  IF _filas IS NULL OR jsonb_typeof(_filas) <> 'array' THEN RAISE EXCEPTION 'No hay filas para revisar'; END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'fila', t.fila, 'hoja', t.hoja,
      'proveedor_id', t.pid, 'proveedor_nombre', p.nombre,
      'referencia_maestra', m.referencia, 'familia', m.material_type, 'descripcion', m.descripcion,
      'um_registrada', (SELECT e.um FROM public.prov_inventario e
                        WHERE e.inventory_id = _inventory_id AND e.referencia = m.referencia AND e.um IS NOT NULL
                        ORDER BY (e.proveedor_id = t.pid) DESC, e.updated_at DESC LIMIT 1),
      'erp_total', pi.erp_total, 'status_actual', pi.status, 'factor_registrado', pi.factor_um,
      'tiene_conteos', EXISTS (SELECT 1 FROM public.prov_conteos c WHERE c.prov_inventario_id = pi.id),
      'c1_actual', (SELECT c.cantidad FROM public.prov_conteos c WHERE c.prov_inventario_id = pi.id AND c.ronda = 1),
      'c2_actual', (SELECT c.cantidad FROM public.prov_conteos c WHERE c.prov_inventario_id = pi.id AND c.ronda = 2),
      'c3_actual', (SELECT c.cantidad FROM public.prov_conteos c WHERE c.prov_inventario_id = pi.id AND c.ronda = 3),
      'validado_actual', (SELECT vv.cantidad FROM public.prov_validado vv WHERE vv.prov_inventario_id = pi.id),
      'fecha_saldos', (SELECT max(e.fecha_saldos_nago) FROM public.prov_inventario e
                       WHERE e.inventory_id = _inventory_id AND e.proveedor_id = t.pid)
    ) ORDER BY t.ord), '[]'::jsonb)
  INTO v
  FROM (
    SELECT o.ord, (o.x->>'fila')::integer AS fila, o.x->>'hoja' AS hoja, public.prov_norm(o.x->>'referencia') AS ref,
           coalesce(NULLIF(o.x->>'proveedor_id', '')::uuid, public.prov__resolver_proveedor(o.x->>'codigo', o.x->>'proveedor')) AS pid
    FROM jsonb_array_elements(_filas) WITH ORDINALITY AS o(x, ord)
  ) t
  LEFT JOIN public.proveedores p ON p.id = t.pid
  LEFT JOIN LATERAL (SELECT im.referencia, im.material_type, im.descripcion FROM public.inventory_master im
                     WHERE im.inventory_id = _inventory_id AND public.prov_norm(im.referencia) = t.ref
                     ORDER BY im.referencia LIMIT 1) m ON true
  LEFT JOIN public.prov_inventario pi ON pi.inventory_id = _inventory_id AND pi.proveedor_id = t.pid AND pi.referencia = m.referencia;
  RETURN v;
END $$;

-- ---------- Importar conteos: solo inventario abierto, idempotente y con confirmación de cambios ----------
DROP FUNCTION IF EXISTS public.prov_importar_conteos(uuid, jsonb, jsonb, boolean, jsonb);

CREATE FUNCTION public.prov_importar_conteos(_inventory_id uuid, _filas jsonb, _sesiones jsonb DEFAULT '[]'::jsonb,
  _historica boolean DEFAULT false, _alias jsonb DEFAULT '[]'::jsonb, _confirmar_cambios boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  f jsonb; s jsonb;
  v_pid uuid; v_ref text; v_tipo public.material_type; v_id uuid;
  c1 numeric; c2 numeric; c3 numeric; v_factor numeric; v_disp numeric; v_res numeric; v_obs text; v_um text; v_fecha date;
  v_ult integer; v_final numeric; v_val jsonb;
  n_total integer := 0; n_aud integer := 0; n_conf integer := 0; n_pend integer := 0; n_na integer := 0;
  n_cambian integer := 0; n_iguales integer := 0; v_lista text := '';
  v_dup text; v_estado text;
  v_prev_id uuid; v_prev_status text; p1 numeric; p2 numeric; p3 numeric; v_cambia boolean; v_antes jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_superadmin(v_uid) THEN RAISE EXCEPTION 'Solo superadmin'; END IF;
  PERFORM public.prov__exigir_abierto(_inventory_id);
  IF _filas IS NULL OR jsonb_typeof(_filas) <> 'array' OR jsonb_array_length(_filas) = 0 THEN RAISE EXCEPTION 'No hay filas para importar'; END IF;

  SELECT string_agg(k, ', ') INTO v_dup FROM (
    SELECT (x->>'proveedor_id') || ' / ' || public.prov_norm(x->>'referencia') AS k
    FROM jsonb_array_elements(_filas) x
    GROUP BY x->>'proveedor_id', public.prov_norm(x->>'referencia') HAVING count(*) > 1 LIMIT 10) d;
  IF v_dup IS NOT NULL THEN RAISE EXCEPTION 'Hay proveedor + referencia repetidos en el archivo: %', v_dup; END IF;

  FOR f IN SELECT x FROM jsonb_array_elements(_filas) x LOOP
    v_pid := NULLIF(f->>'proveedor_id', '')::uuid;
    IF v_pid IS NULL OR NOT EXISTS (SELECT 1 FROM public.proveedores WHERE id = v_pid) THEN
      RAISE EXCEPTION 'Fila %: proveedor desconocido', f->>'fila';
    END IF;
    v_ref := NULL;
    SELECT im.referencia, im.material_type INTO v_ref, v_tipo FROM public.inventory_master im
    WHERE im.inventory_id = _inventory_id AND public.prov_norm(im.referencia) = public.prov_norm(f->>'referencia')
    ORDER BY im.referencia LIMIT 1;
    IF v_ref IS NULL THEN RAISE EXCEPTION 'Fila %: la referencia % no existe en la maestra', f->>'fila', f->>'referencia'; END IF;

    c1 := (f->>'c1')::numeric; c2 := (f->>'c2')::numeric; c3 := (f->>'c3')::numeric;
    IF coalesce(c1, 0) < 0 OR coalesce(c2, 0) < 0 OR coalesce(c3, 0) < 0 THEN
      RAISE EXCEPTION 'Fila %: hay una cantidad negativa', f->>'fila';
    END IF;
    v_factor := coalesce((f->>'factor_um')::numeric, 1);
    IF v_factor <= 0 THEN RAISE EXCEPTION 'Fila %: el factor de U.M. debe ser mayor que cero', f->>'fila'; END IF;
    v_disp := (f->>'erp_disponible')::numeric; v_res := (f->>'erp_reservada')::numeric;
    v_um := NULLIF(btrim(coalesce(f->>'um', '')), '');
    v_obs := NULLIF(btrim(coalesce(f->>'observacion', '')), '');
    v_fecha := NULLIF(f->>'fecha_corte', '')::date;

    -- Ya validada: con los mismos conteos no se toca; con otros, exige confirmación.
    v_prev_id := NULL; v_prev_status := NULL; v_antes := NULL;
    SELECT pi.id, pi.status INTO v_prev_id, v_prev_status FROM public.prov_inventario pi
    WHERE pi.inventory_id = _inventory_id AND pi.proveedor_id = v_pid AND pi.referencia = v_ref;
    IF v_prev_status IN ('auditado', 'cerrado_forzado') THEN
      SELECT max(cantidad) FILTER (WHERE ronda = 1), max(cantidad) FILTER (WHERE ronda = 2), max(cantidad) FILTER (WHERE ronda = 3)
        INTO p1, p2, p3 FROM public.prov_conteos WHERE prov_inventario_id = v_prev_id;
      v_cambia := (c1 IS NOT NULL AND c1 IS DISTINCT FROM p1) OR (c2 IS NOT NULL AND c2 IS DISTINCT FROM p2) OR (c3 IS NOT NULL AND c3 IS DISTINCT FROM p3);
      IF NOT v_cambia THEN
        n_total := n_total + 1; n_aud := n_aud + 1; n_iguales := n_iguales + 1;
        CONTINUE;
      END IF;
      n_cambian := n_cambian + 1;
      IF n_cambian <= 10 THEN v_lista := v_lista || CASE WHEN v_lista = '' THEN '' ELSE ', ' END || v_ref; END IF;
      v_antes := public.prov__estado(v_prev_id);
    END IF;

    INSERT INTO public.prov_inventario (inventory_id, proveedor_id, referencia, material_type, um, erp_disponible, erp_reservada,
                                        fecha_corte_erp, factor_um, origen)
    VALUES (_inventory_id, v_pid, v_ref, v_tipo, v_um, coalesce(v_disp, 0), coalesce(v_res, 0),
            CASE WHEN v_disp IS NULL AND v_res IS NULL THEN NULL ELSE v_fecha END, v_factor, 'importado')
    ON CONFLICT (inventory_id, proveedor_id, referencia) DO UPDATE
      SET um = COALESCE(EXCLUDED.um, public.prov_inventario.um),
          factor_um = EXCLUDED.factor_um,
          origen = 'importado',
          erp_disponible = CASE WHEN v_disp IS NULL AND v_res IS NULL THEN public.prov_inventario.erp_disponible ELSE EXCLUDED.erp_disponible END,
          erp_reservada = CASE WHEN v_disp IS NULL AND v_res IS NULL THEN public.prov_inventario.erp_reservada ELSE EXCLUDED.erp_reservada END,
          fecha_corte_erp = COALESCE(EXCLUDED.fecha_corte_erp, public.prov_inventario.fecha_corte_erp)
    RETURNING id INTO v_id;

    v_ult := CASE WHEN c3 IS NOT NULL THEN 3 WHEN c2 IS NOT NULL THEN 2 WHEN c1 IS NOT NULL THEN 1 ELSE NULL END;
    IF c1 IS NOT NULL THEN
      INSERT INTO public.prov_conteos (prov_inventario_id, ronda, cantidad, registrado_por, observacion)
      VALUES (v_id, 1, c1, v_uid, CASE WHEN v_ult = 1 THEN v_obs END)
      ON CONFLICT (prov_inventario_id, ronda) DO UPDATE SET cantidad = EXCLUDED.cantidad, registrado_por = EXCLUDED.registrado_por, observacion = EXCLUDED.observacion;
    END IF;
    IF c2 IS NOT NULL THEN
      INSERT INTO public.prov_conteos (prov_inventario_id, ronda, cantidad, registrado_por, observacion)
      VALUES (v_id, 2, c2, v_uid, CASE WHEN v_ult = 2 THEN v_obs END)
      ON CONFLICT (prov_inventario_id, ronda) DO UPDATE SET cantidad = EXCLUDED.cantidad, registrado_por = EXCLUDED.registrado_por, observacion = EXCLUDED.observacion;
    END IF;
    IF c3 IS NOT NULL THEN
      INSERT INTO public.prov_conteos (prov_inventario_id, ronda, cantidad, registrado_por, observacion)
      VALUES (v_id, 3, c3, v_uid, v_obs)
      ON CONFLICT (prov_inventario_id, ronda) DO UPDATE SET cantidad = EXCLUDED.cantidad, registrado_por = EXCLUDED.registrado_por, observacion = EXCLUDED.observacion;
    END IF;

    IF coalesce(_historica, false) THEN
      v_ult := NULL;
      SELECT cantidad, ronda INTO v_final, v_ult FROM public.prov_conteos WHERE prov_inventario_id = v_id ORDER BY ronda DESC LIMIT 1;
      IF v_ult IS NOT NULL THEN
        INSERT INTO public.prov_validado (prov_inventario_id, cantidad, ronda, motivo, validado_por)
        VALUES (v_id, v_final * v_factor, v_ult, 'IMPORTADO: último conteo de la plantilla', v_uid)
        ON CONFLICT (prov_inventario_id) DO UPDATE
          SET cantidad = EXCLUDED.cantidad, ronda = EXCLUDED.ronda, motivo = EXCLUDED.motivo, soporte = NULL,
              soporte_archivo = NULL, validado_por = EXCLUDED.validado_por;
        UPDATE public.prov_inventario SET status = 'auditado', audit_round = v_ult WHERE id = v_id;
        v_estado := 'auditado';
      ELSE
        v_val := public.prov__validar(v_id, v_uid); v_estado := v_val->>'status';
      END IF;
    ELSE
      v_val := public.prov__validar(v_id, v_uid); v_estado := v_val->>'status';
    END IF;

    IF v_antes IS NOT NULL THEN
      PERFORM public.prov__log(v_ref, v_uid, 'prov_import_cambia_conteo', NULL, v_antes, public.prov__estado(v_id));
    END IF;

    n_total := n_total + 1;
    IF v_estado = 'auditado' THEN n_aud := n_aud + 1;
    ELSIF v_estado = 'conflicto' THEN n_conf := n_conf + 1;
    ELSIF v_estado = 'n/a' THEN n_na := n_na + 1;
    ELSE n_pend := n_pend + 1; END IF;
  END LOOP;

  IF n_cambian > 0 AND NOT coalesce(_confirmar_cambios, false) THEN
    RAISE EXCEPTION 'Cambia conteo en % referencias ya validadas (%): confirma el cambio en la vista previa para aplicarlo',
      n_cambian, v_lista || CASE WHEN n_cambian > 10 THEN '…' ELSE '' END;
  END IF;

  FOR s IN SELECT x FROM jsonb_array_elements(coalesce(_sesiones, '[]'::jsonb)) x LOOP
    CONTINUE WHEN NULLIF(s->>'fecha_corte', '') IS NULL OR NULLIF(s->>'proveedor_id', '') IS NULL;
    INSERT INTO public.prov_sesiones (inventory_id, proveedor_id, fecha_corte, fecha_inventario, hora_inicio, hora_fin,
                                      tipo_inventario, delegado_tercol, delegado_proveedor, archivo_soporte, creado_por)
    VALUES (_inventory_id, (s->>'proveedor_id')::uuid, (s->>'fecha_corte')::date,
            NULLIF(s->>'fecha_inventario', '')::date, NULLIF(s->>'hora_inicio', '')::time, NULLIF(s->>'hora_fin', '')::time,
            NULLIF(btrim(coalesce(s->>'tipo_inventario', '')), ''), NULLIF(btrim(coalesce(s->>'delegado_tercol', '')), ''),
            NULLIF(btrim(coalesce(s->>'delegado_proveedor', '')), ''), NULLIF(s->>'archivo_soporte', ''), v_uid)
    ON CONFLICT (inventory_id, proveedor_id, fecha_corte) DO UPDATE
      SET fecha_inventario = COALESCE(EXCLUDED.fecha_inventario, public.prov_sesiones.fecha_inventario),
          hora_inicio = COALESCE(EXCLUDED.hora_inicio, public.prov_sesiones.hora_inicio),
          hora_fin = COALESCE(EXCLUDED.hora_fin, public.prov_sesiones.hora_fin),
          tipo_inventario = COALESCE(EXCLUDED.tipo_inventario, public.prov_sesiones.tipo_inventario),
          delegado_tercol = COALESCE(EXCLUDED.delegado_tercol, public.prov_sesiones.delegado_tercol),
          delegado_proveedor = COALESCE(EXCLUDED.delegado_proveedor, public.prov_sesiones.delegado_proveedor),
          archivo_soporte = COALESCE(EXCLUDED.archivo_soporte, public.prov_sesiones.archivo_soporte);
  END LOOP;

  FOR s IN SELECT x FROM jsonb_array_elements(coalesce(_alias, '[]'::jsonb)) x LOOP
    CONTINUE WHEN NULLIF(btrim(coalesce(s->>'alias', '')), '') IS NULL OR NULLIF(s->>'proveedor_id', '') IS NULL;
    UPDATE public.proveedores p SET alias = array_append(p.alias, btrim(s->>'alias'))
    WHERE p.id = (s->>'proveedor_id')::uuid
      AND NOT EXISTS (SELECT 1 FROM unnest(p.alias) a WHERE public.prov_norm(a) = public.prov_norm(s->>'alias'))
      AND public.prov_norm(p.nombre) <> public.prov_norm(s->>'alias');
  END LOOP;

  PERFORM public.prov__log('PROVEEDORES', v_uid, 'prov_import_conteos', NULL, NULL,
    jsonb_build_object('inventory_id', _inventory_id, 'filas', n_total, 'historica', coalesce(_historica, false),
                       'auditadas', n_aud, 'conflictos', n_conf, 'pendientes', n_pend, 'na', n_na,
                       'cambian_conteo', n_cambian, 'sin_cambios', n_iguales));
  RETURN jsonb_build_object('filas', n_total, 'auditadas', n_aud, 'conflictos', n_conf, 'pendientes', n_pend, 'na', n_na,
                            'cambian_conteo', n_cambian, 'sin_cambios', n_iguales);
END $$;

REVOKE ALL ON FUNCTION public.prov_importar_conteos(uuid, jsonb, jsonb, boolean, jsonb, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prov_importar_conteos(uuid, jsonb, jsonb, boolean, jsonb, boolean) TO authenticated, service_role;

-- ---------- Vaciar la zona de proveedores de un inventario ----------
CREATE OR REPLACE FUNCTION public.prov_vaciar_zona(_inventory_id uuid, _confirmacion text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_nombre text; n_val integer; n_con integer; n_ses integer; n_inv integer; v_res jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_superadmin(v_uid) THEN RAISE EXCEPTION 'Solo superadmin'; END IF;
  PERFORM public.prov__exigir_abierto(_inventory_id);
  IF coalesce(_confirmacion, '') <> 'BORRAR' THEN RAISE EXCEPTION 'Escribe BORRAR para confirmar'; END IF;
  SELECT nombre INTO v_nombre FROM public.inventories WHERE id = _inventory_id;

  WITH d AS (DELETE FROM public.prov_validado v USING public.prov_inventario pi
             WHERE v.prov_inventario_id = pi.id AND pi.inventory_id = _inventory_id RETURNING 1)
  SELECT count(*) INTO n_val FROM d;
  WITH d AS (DELETE FROM public.prov_conteos c USING public.prov_inventario pi
             WHERE c.prov_inventario_id = pi.id AND pi.inventory_id = _inventory_id RETURNING 1)
  SELECT count(*) INTO n_con FROM d;
  WITH d AS (DELETE FROM public.prov_sesiones WHERE inventory_id = _inventory_id RETURNING 1)
  SELECT count(*) INTO n_ses FROM d;
  WITH d AS (DELETE FROM public.prov_inventario WHERE inventory_id = _inventory_id RETURNING 1)
  SELECT count(*) INTO n_inv FROM d;

  v_res := jsonb_build_object('inventory_id', _inventory_id, 'inventario', v_nombre, 'referencias', n_inv,
                              'conteos', n_con, 'validaciones', n_val, 'sesiones', n_ses);
  PERFORM public.prov__log('PROVEEDORES', v_uid, 'prov_vaciar_zona', NULL, NULL, v_res);
  RETURN v_res;
END $$;

REVOKE ALL ON FUNCTION public.prov_vaciar_zona(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prov_vaciar_zona(uuid, text) TO authenticated, service_role;