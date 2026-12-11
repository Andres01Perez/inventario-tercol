ALTER TABLE public.inventory_master
  ADD COLUMN IF NOT EXISTS descripcion text,
  ADD COLUMN IF NOT EXISTS origen text,
  ADD COLUMN IF NOT EXISTS creada_por uuid,
  ADD COLUMN IF NOT EXISTS creada_at timestamptz;
ALTER TABLE public.pt_master
  ADD COLUMN IF NOT EXISTS origen text,
  ADD COLUMN IF NOT EXISTS creada_por uuid,
  ADD COLUMN IF NOT EXISTS creada_at timestamptz;
CREATE INDEX IF NOT EXISTS inventory_master_origen_idx ON public.inventory_master (inventory_id, origen) WHERE origen IS NOT NULL;
CREATE INDEX IF NOT EXISTS pt_master_origen_idx ON public.pt_master (inventory_id, origen) WHERE origen IS NOT NULL;

-- ---------------------------------------------------------
-- Referencias parecidas ("¿Quisiste decir…?")
-- ---------------------------------------------------------
CREATE OR REPLACE FUNCTION public.referencias_parecidas(_inventory_id uuid, _texto text, _tipo text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v text := upper(regexp_replace(btrim(COALESCE(_texto, '')), '\s+', ' ', 'g'));
  v_out jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  IF length(v) < 2 THEN RETURN '[]'::jsonb; END IF;

  IF lower(COALESCE(_tipo, '')) = 'pt' THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('referencia', s.referencia, 'descripcion', s.descripcion, 'familia', 'PT') ORDER BY s.sim DESC, s.referencia), '[]'::jsonb)
    INTO v_out
    FROM (
      SELECT m.referencia, m.descripcion, similarity(upper(m.referencia), v) AS sim
      FROM public.pt_master m
      WHERE m.inventory_id = _inventory_id
        AND (similarity(upper(m.referencia), v) > 0.3 OR upper(m.referencia) LIKE '%' || v || '%' OR v LIKE '%' || upper(m.referencia) || '%')
      ORDER BY sim DESC, m.referencia LIMIT 5
    ) s;
  ELSE
    SELECT COALESCE(jsonb_agg(jsonb_build_object('referencia', s.referencia, 'descripcion', s.descripcion, 'familia', s.material_type) ORDER BY s.sim DESC, s.referencia), '[]'::jsonb)
    INTO v_out
    FROM (
      SELECT m.referencia, m.descripcion, m.material_type, similarity(upper(m.referencia), v) AS sim
      FROM public.inventory_master m
      WHERE m.inventory_id = _inventory_id
        AND (similarity(upper(m.referencia), v) > 0.3 OR upper(m.referencia) LIKE '%' || v || '%' OR v LIKE '%' || upper(m.referencia) || '%')
      ORDER BY sim DESC, m.referencia LIMIT 5
    ) s;
  END IF;
  RETURN v_out;
END
$function$;

-- ---------------------------------------------------------
-- MP/PP: crear referencia (si no existe) + ubicación + conteo + validación
-- ---------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crear_referencia_y_ubicacion(
  _inventory_id uuid, _referencia text, _familia text, _bodega text, _ubicacion text, _punto text,
  _descripcion text, _cantidad numeric, _round integer DEFAULT NULL, _confirmar_nueva boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_role public.app_role;
  v_status text;
  v_ref text := upper(regexp_replace(btrim(COALESCE(_referencia, '')), '\s+', ' ', 'g'));
  v_bod text := lower(btrim(COALESCE(_bodega, '')));
  v_fam text := upper(btrim(COALESCE(_familia, '')));
  v_ubic text := NULLIF(btrim(COALESCE(_ubicacion, '')), '');
  m public.inventory_master%ROWTYPE;
  v_creada boolean := false;
  v_admin uuid;
  v_existente jsonb;
  v_bucket_round integer;
  v_bucket_status text;
  v_round integer;
  v_loc uuid;
  v_val jsonb;
  v_hist jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  v_role := public.get_user_role(v_uid);
  IF v_role IS NULL OR v_role NOT IN ('superadmin', 'admin', 'admin_mp', 'admin_pp', 'supervisor') THEN
    RAISE EXCEPTION 'No tiene permiso para agregar referencias';
  END IF;

  SELECT status INTO v_status FROM public.inventories WHERE id = _inventory_id;
  IF v_status IS DISTINCT FROM 'abierto' THEN RAISE EXCEPTION 'El inventario está cerrado'; END IF;

  IF v_ref = '' THEN RAISE EXCEPTION 'La referencia es obligatoria'; END IF;
  IF v_bod NOT IN ('almacen', 'planta') THEN RAISE EXCEPTION 'Bodega inválida'; END IF;
  IF v_ubic IS NULL THEN RAISE EXCEPTION 'La ubicación es obligatoria'; END IF;
  IF lower(v_ubic) = 'ajuste de cierre' THEN RAISE EXCEPTION 'Nombre de ubicación reservado'; END IF;
  IF _cantidad IS NOT NULL AND _cantidad < 0 THEN RAISE EXCEPTION 'Cantidad inválida'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('ref|' || _inventory_id::text || '|' || v_ref, 0));

  SELECT * INTO m FROM public.inventory_master
  WHERE inventory_id = _inventory_id AND upper(referencia) = v_ref
  ORDER BY (referencia = v_ref) DESC LIMIT 1;

  IF NOT FOUND THEN
    IF NOT COALESCE(_confirmar_nueva, false) THEN
      RAISE EXCEPTION 'La referencia % no existe en la maestra', v_ref;
    END IF;
    IF v_fam NOT IN ('MP', 'PP') THEN RAISE EXCEPTION 'Familia inválida: debe ser MP o PP'; END IF;
    IF v_role = 'admin_mp' AND v_bod <> 'almacen' THEN RAISE EXCEPTION 'El Admin MP solo puede crear referencias en Almacén'; END IF;
    IF v_role = 'admin_pp' AND v_bod <> 'planta' THEN RAISE EXCEPTION 'El Admin PP solo puede crear referencias en Planta'; END IF;

    INSERT INTO public.inventory_master
      (inventory_id, referencia, material_type, control, descripcion,
       cant_alm_mp, cant_alm_pp, cant_pld, cant_plr, cant_za, cant_prov_d, cant_prov_r, cant_prov_pp, cant_t_mp, cant_total_pp,
       costo_t, origen, creada_por, creada_at)
    VALUES
      (_inventory_id, v_ref, v_fam::public.material_type,
       CASE WHEN v_fam = 'MP' OR v_bod = 'almacen' THEN '🔒' ELSE NULL END,
       NULLIF(btrim(COALESCE(_descripcion, '')), ''),
       0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
       0, 'creada_en_conteo', v_uid, now())
    RETURNING * INTO m;
    v_creada := true;
  END IF;

  -- PP vive en una sola bodega según Control
  IF m.material_type = 'PP' THEN
    v_bod := CASE WHEN m.control IS NULL THEN 'planta' ELSE 'almacen' END;
  END IF;
  IF v_role = 'admin_mp' AND v_bod <> 'almacen' THEN RAISE EXCEPTION 'El Admin MP solo puede agregar ubicaciones en Almacén'; END IF;
  IF v_role = 'admin_pp' AND v_bod <> 'planta' THEN RAISE EXCEPTION 'El Admin PP solo puede agregar ubicaciones en Planta'; END IF;

  v_bucket_round := GREATEST(COALESCE(CASE WHEN v_bod = 'almacen' THEN m.audit_round_alm ELSE m.audit_round_pl END, 1), 1);
  v_bucket_status := CASE WHEN v_bod = 'almacen' THEN m.status_alm ELSE m.status_pl END;
  v_round := CASE WHEN v_bucket_round = 1 AND _round IN (1, 2) THEN _round ELSE v_bucket_round END;

  -- Una referencia, una sola vez por bodega física
  v_existente := public.buscar_ubicacion_existente(_inventory_id, m.referencia, v_bod, v_ubic, v_round);
  IF v_existente IS NOT NULL THEN
    RETURN jsonb_build_object('estado', 'ubicacion_existente', 'referencia', m.referencia, 'creada', v_creada,
      'bodega', v_bod, 'existente', v_existente);
  END IF;

  v_admin := public.get_bodega_admin(v_bod);
  IF v_admin IS NULL THEN
    RAISE EXCEPTION 'No se encontró un administrador para la bodega %', CASE WHEN v_bod = 'planta' THEN 'Planta' ELSE 'Almacén' END;
  END IF;

  INSERT INTO public.locations
    (inventory_id, master_reference, location_name, punto_referencia, assigned_admin_id, assigned_supervisor_id,
     discovered_at_round, activo, terminado)
  VALUES
    (_inventory_id, m.referencia, v_ubic, NULLIF(btrim(COALESCE(_punto, '')), ''), v_admin,
     CASE WHEN v_role = 'supervisor' THEN v_uid ELSE NULL END,
     CASE WHEN v_round > 1 THEN v_round ELSE NULL END, true, false)
  RETURNING id INTO v_loc;

  IF _cantidad IS NOT NULL THEN
    INSERT INTO public.inventory_counts (location_id, supervisor_id, audit_round, quantity_counted, inventory_id)
    VALUES (v_loc, v_uid, v_round, _cantidad, _inventory_id)
    ON CONFLICT (location_id, audit_round) DO UPDATE SET quantity_counted = EXCLUDED.quantity_counted, supervisor_id = EXCLUDED.supervisor_id;
  END IF;

  BEGIN
    v_val := public.validate_and_close_round(m.referencia, v_uid, _inventory_id);
  EXCEPTION WHEN OTHERS THEN
    v_val := jsonb_build_object('error', SQLERRM);
  END;

  v_hist := jsonb_build_object(
    'action', CASE WHEN v_creada THEN 'crear_referencia_conteo' ELSE 'agregar_ubicacion_conteo' END,
    'bodega', v_bod, 'ubicacion', v_ubic, 'punto', NULLIF(btrim(COALESCE(_punto, '')), ''),
    'location_id', v_loc, 'ronda', v_round, 'cantidad', _cantidad, 'user_id', v_uid, 'timestamp', now());
  IF v_creada THEN
    UPDATE public.inventory_master SET count_history = COALESCE(count_history, '[]'::jsonb) || v_hist
    WHERE inventory_id = _inventory_id AND referencia = m.referencia;
  END IF;
  INSERT INTO public.audit_logs (master_reference, user_id, action_type, round_number, new_data)
  VALUES (m.referencia, v_uid, v_hist->>'action', v_round,
          v_hist || jsonb_build_object('inventory_id', _inventory_id, 'familia', m.material_type, 'descripcion', m.descripcion));

  RETURN jsonb_build_object('estado', 'ok', 'referencia', m.referencia, 'creada', v_creada, 'bodega', v_bod,
    'location_id', v_loc, 'ronda', v_round,
    'bodega_cerrada', v_bucket_status IN ('auditado', 'cerrado_forzado'),
    'validacion', v_val);
END
$function$;

-- ---------------------------------------------------------
-- PT: crear referencia (si no existe) + ubicación + conteo + validación
-- ---------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crear_referencia_pt_y_ubicacion(
  _inventory_id uuid, _referencia text, _descripcion text, _piso text, _prodc text, _ubic text, _linea text,
  _ue numeric, _cantidad numeric, _confirmar_nueva boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_role public.app_role;
  v_status text;
  v_ref text := upper(regexp_replace(btrim(COALESCE(_referencia, '')), '\s+', ' ', 'g'));
  v_piso text := NULLIF(btrim(COALESCE(_piso, '')), '');
  v_prodc text := NULLIF(btrim(COALESCE(_prodc, '')), '');
  v_ubic text := NULLIF(btrim(COALESCE(_ubic, '')), '');
  v_linea text := NULLIF(btrim(COALESCE(_linea, '')), '');
  m public.pt_master%ROWTYPE;
  v_creada boolean := false;
  v_sup uuid;
  v_loc uuid;
  v_exist record;
  v_round integer;
  v_val jsonb;
  v_hist jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  v_role := public.get_user_role(v_uid);
  IF v_role IS NULL OR v_role NOT IN ('superadmin', 'admin', 'admin_mp', 'admin_pp', 'supervisor') THEN
    RAISE EXCEPTION 'No tiene permiso para agregar referencias';
  END IF;

  SELECT status INTO v_status FROM public.inventories WHERE id = _inventory_id;
  IF v_status IS DISTINCT FROM 'abierto' THEN RAISE EXCEPTION 'El inventario está cerrado'; END IF;

  IF v_ref = '' THEN RAISE EXCEPTION 'La referencia es obligatoria'; END IF;
  IF v_piso IS NULL THEN RAISE EXCEPTION 'El piso es obligatorio'; END IF;
  IF _cantidad IS NOT NULL AND _cantidad < 0 THEN RAISE EXCEPTION 'Cantidad inválida'; END IF;

  SELECT supervisor_id INTO v_sup FROM public.pt_floor_assignments WHERE inventory_id = _inventory_id AND piso = v_piso;
  IF v_role = 'supervisor' AND v_sup IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'Solo puede agregar referencias en los pisos que tiene asignados';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('pt|' || _inventory_id::text || '|' || v_ref, 0));

  SELECT * INTO m FROM public.pt_master
  WHERE inventory_id = _inventory_id AND upper(referencia) = v_ref
  ORDER BY (referencia = v_ref) DESC LIMIT 1;

  IF NOT FOUND THEN
    IF NOT COALESCE(_confirmar_nueva, false) THEN
      RAISE EXCEPTION 'La referencia % no existe en la maestra PT', v_ref;
    END IF;
    INSERT INTO public.pt_master (inventory_id, referencia, descripcion, cant_erp, origen, creada_por, creada_at)
    VALUES (_inventory_id, v_ref, NULLIF(btrim(COALESCE(_descripcion, '')), ''), 0, 'creada_en_conteo', v_uid, now())
    RETURNING * INTO m;
    v_creada := true;
  END IF;

  v_round := GREATEST(COALESCE(m.audit_round, 1), 1);

  SELECT l.id, l.assigned_supervisor_id INTO v_exist
  FROM public.pt_locations l
  WHERE l.inventory_id = _inventory_id AND l.referencia = m.referencia AND l.activo AND l.piso = v_piso
    AND COALESCE(NULLIF(btrim(l.prodc), ''), '') = COALESCE(v_prodc, '')
    AND COALESCE(NULLIF(btrim(l.ubic), ''), '') = COALESCE(v_ubic, '')
    AND COALESCE(NULLIF(btrim(l.linea), ''), '') = COALESCE(v_linea, '')
  ORDER BY l.created_at, l.id LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('estado', 'ubicacion_existente', 'referencia', m.referencia, 'creada', v_creada,
      'existente', jsonb_build_object('location_id', v_exist.id, 'piso', v_piso, 'prodc', v_prodc, 'ubic', v_ubic, 'linea', v_linea,
        'lider', (SELECT COALESCE(p.full_name, p.email) FROM public.profiles p WHERE p.id = v_exist.assigned_supervisor_id)));
  END IF;

  INSERT INTO public.pt_locations (inventory_id, referencia, piso, prodc, ubic, linea, ue, assigned_supervisor_id, discovered_at_round)
  VALUES (_inventory_id, m.referencia, v_piso, v_prodc, v_ubic, v_linea, _ue, v_sup, v_round)
  RETURNING id INTO v_loc;

  IF _cantidad IS NOT NULL THEN
    INSERT INTO public.pt_counts (inventory_id, location_id, audit_round, quantity_counted, supervisor_id)
    VALUES (_inventory_id, v_loc, v_round, _cantidad, v_uid)
    ON CONFLICT (location_id, audit_round) DO UPDATE SET quantity_counted = EXCLUDED.quantity_counted, supervisor_id = EXCLUDED.supervisor_id;
  END IF;

  BEGIN
    v_val := public.pt_validate_and_close_round(_inventory_id, m.referencia, v_uid);
  EXCEPTION WHEN OTHERS THEN
    v_val := jsonb_build_object('error', SQLERRM);
  END;

  v_hist := jsonb_build_object(
    'action', CASE WHEN v_creada THEN 'crear_referencia_pt_conteo' ELSE 'agregar_ubicacion_pt_conteo' END,
    'piso', v_piso, 'prodc', v_prodc, 'ubic', v_ubic, 'linea', v_linea, 'location_id', v_loc,
    'ronda', v_round, 'cantidad', _cantidad, 'user_id', v_uid, 'timestamp', now());
  IF v_creada THEN
    UPDATE public.pt_master SET count_history = COALESCE(count_history, '[]'::jsonb) || v_hist
    WHERE inventory_id = _inventory_id AND referencia = m.referencia;
  END IF;
  INSERT INTO public.audit_logs (master_reference, user_id, action_type, round_number, new_data)
  VALUES (m.referencia, v_uid, v_hist->>'action', v_round, v_hist || jsonb_build_object('inventory_id', _inventory_id, 'familia', 'PT'));

  RETURN jsonb_build_object('estado', 'ok', 'referencia', m.referencia, 'creada', v_creada, 'location_id', v_loc,
    'ronda', v_round, 'bodega_cerrada', m.status_slug IN ('auditado', 'cerrado_forzado'), 'validacion', v_val);
END
$function$;

-- ---------------------------------------------------------
-- Fusionar una referencia creada en conteo con una existente (MP/PP)
-- ---------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fusionar_referencia_creada(_inventory_id uuid, _referencia_nueva text, _referencia_destino text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_status text;
  n public.inventory_master%ROWTYPE;
  d public.inventory_master%ROWTYPE;
  v_col record;
  v_snap jsonb;
  v_movidas integer;
  v_bods text[];
  b text;
  v_est text;
  v_res jsonb;
  v_reval jsonb := '[]'::jsonb;
  v_aud jsonb := '[]'::jsonb;
  v_sum numeric;
  v_ids uuid[];
  v_hist jsonb;
BEGIN
  IF NOT public.is_superadmin(v_uid) THEN RAISE EXCEPTION 'Solo superadmin'; END IF;
  SELECT status INTO v_status FROM public.inventories WHERE id = _inventory_id FOR UPDATE;
  IF v_status IS DISTINCT FROM 'abierto' THEN RAISE EXCEPTION 'El inventario está cerrado'; END IF;

  SELECT * INTO n FROM public.inventory_master WHERE inventory_id = _inventory_id AND referencia = _referencia_nueva FOR UPDATE;
  IF NOT FOUND OR n.origen IS DISTINCT FROM 'creada_en_conteo' THEN
    RAISE EXCEPTION 'Solo se pueden fusionar referencias creadas en conteo';
  END IF;
  SELECT * INTO d FROM public.inventory_master WHERE inventory_id = _inventory_id AND referencia = _referencia_destino FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La referencia destino % no existe', _referencia_destino; END IF;
  IF d.referencia = n.referencia THEN RAISE EXCEPTION 'La referencia destino debe ser distinta'; END IF;
  IF d.material_type <> n.material_type THEN
    RAISE EXCEPTION 'Solo se puede fusionar con una referencia de la misma familia (%)', n.material_type;
  END IF;
  IF EXISTS (SELECT 1 FROM public.ajustes_cierre a JOIN public.ajustes_cierre_lotes lo ON lo.id = a.lote_id
             WHERE a.inventory_id = _inventory_id AND a.referencia = n.referencia AND lo.estado = 'aplicado') THEN
    RAISE EXCEPTION '% tiene un ajuste de cierre vigente: reviértalo antes de fusionar', n.referencia;
  END IF;

  -- Choque con la regla de una ubicación por bodega física
  SELECT public.normalize_location_name(l.location_name) AS nombre,
         CASE WHEN d.material_type = 'PP' THEN CASE WHEN d.control IS NULL THEN 'planta' ELSE 'almacen' END
              ELSE public.location_bodega(l.assigned_admin_id) END AS bod
  INTO v_col
  FROM public.locations l
  WHERE l.inventory_id = _inventory_id AND l.master_reference = n.referencia AND l.activo
    AND NULLIF(btrim(l.location_name), '') IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.locations x
      WHERE x.inventory_id = _inventory_id AND x.master_reference = d.referencia AND x.activo
        AND lower(public.normalize_location_name(NULLIF(btrim(x.location_name), ''))) = lower(public.normalize_location_name(l.location_name))
        AND public.location_bodega(x.assigned_admin_id) =
            CASE WHEN d.material_type = 'PP' THEN CASE WHEN d.control IS NULL THEN 'planta' ELSE 'almacen' END
                 ELSE public.location_bodega(l.assigned_admin_id) END)
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION '% ya tiene una ubicación en % de %: no se fusiona para no sobrescribir sus conteos. Resuelva esa ubicación a mano.',
      d.referencia, v_col.nombre, CASE WHEN v_col.bod = 'almacen' THEN 'Almacén' ELSE 'Planta' END;
  END IF;

  v_ids := ARRAY(SELECT l.id FROM public.locations l WHERE l.inventory_id = _inventory_id AND l.master_reference = n.referencia ORDER BY l.id);
  v_snap := jsonb_build_object('referencia', to_jsonb(n) - 'updated_at',
    'almacen', public.depuracion_snapshot(_inventory_id, n.referencia, 'almacen', v_ids)->'ubicaciones');

  UPDATE public.locations SET master_reference = d.referencia
  WHERE inventory_id = _inventory_id AND master_reference = n.referencia;
  GET DIAGNOSTICS v_movidas = ROW_COUNT;

  UPDATE public.validated_counts SET master_reference = d.referencia
  WHERE inventory_id = _inventory_id AND master_reference = n.referencia;

  DELETE FROM public.inventory_master WHERE inventory_id = _inventory_id AND referencia = n.referencia;

  v_bods := ARRAY(SELECT DISTINCT public.location_bodega(l.assigned_admin_id) FROM public.locations l
                  WHERE l.id = ANY(v_ids) AND public.location_bodega(l.assigned_admin_id) IS NOT NULL);
  FOREACH b IN ARRAY v_bods LOOP
    v_est := CASE WHEN b = 'almacen' THEN d.status_alm ELSE d.status_pl END;
    IF v_est IN ('auditado', 'cerrado_forzado') THEN
      SELECT COALESCE(sum(vc.validated_quantity), 0) INTO v_sum
      FROM public.validated_counts vc JOIN public.locations l ON l.id = vc.location_id
      WHERE vc.inventory_id = _inventory_id AND l.id = ANY(v_ids) AND l.activo AND public.location_bodega(l.assigned_admin_id) = b;
      v_aud := v_aud || jsonb_build_object('bodega', b, 'estado', v_est, 'aumento', v_sum);
    ELSE
      v_res := public.revalidate_reference(_inventory_id, d.referencia, b, v_uid);
      v_reval := v_reval || jsonb_build_object('bodega', b,
        'estado', (SELECT CASE WHEN b = 'almacen' THEN x.status_alm ELSE x.status_pl END
                   FROM public.inventory_master x WHERE x.inventory_id = _inventory_id AND x.referencia = d.referencia));
    END IF;
  END LOOP;

  v_hist := jsonb_build_object('action', 'fusion_referencia_creada', 'desde', n.referencia, 'ubicaciones_movidas', v_movidas,
    'creada_por', n.creada_por, 'creada_at', n.creada_at, 'user_id', v_uid, 'timestamp', now());
  UPDATE public.inventory_master SET count_history = COALESCE(count_history, '[]'::jsonb) || v_hist
  WHERE inventory_id = _inventory_id AND referencia = d.referencia;
  INSERT INTO public.audit_logs (master_reference, user_id, action_type, new_data, old_data)
  VALUES (d.referencia, v_uid, 'fusion_referencia_creada', v_hist || jsonb_build_object('inventory_id', _inventory_id), v_snap);

  RETURN jsonb_build_object('destino', d.referencia, 'eliminada', n.referencia, 'ubicaciones_movidas', v_movidas,
    'revalidadas', v_reval, 'auditadas', v_aud);
END
$function$;

-- ---------------------------------------------------------
-- Fusionar una referencia PT creada en conteo con una existente
-- ---------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fusionar_referencia_pt_creada(_inventory_id uuid, _referencia_nueva text, _referencia_destino text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_status text;
  n public.pt_master%ROWTYPE;
  d public.pt_master%ROWTYPE;
  v_col record;
  v_snap jsonb;
  v_movidas integer;
  v_sum numeric;
  v_res jsonb;
  v_hist jsonb;
  v_estado text;
BEGIN
  IF NOT public.is_superadmin(v_uid) THEN RAISE EXCEPTION 'Solo superadmin'; END IF;
  SELECT status INTO v_status FROM public.inventories WHERE id = _inventory_id FOR UPDATE;
  IF v_status IS DISTINCT FROM 'abierto' THEN RAISE EXCEPTION 'El inventario está cerrado'; END IF;

  SELECT * INTO n FROM public.pt_master WHERE inventory_id = _inventory_id AND referencia = _referencia_nueva FOR UPDATE;
  IF NOT FOUND OR n.origen IS DISTINCT FROM 'creada_en_conteo' THEN
    RAISE EXCEPTION 'Solo se pueden fusionar referencias creadas en conteo';
  END IF;
  SELECT * INTO d FROM public.pt_master WHERE inventory_id = _inventory_id AND referencia = _referencia_destino FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La referencia destino % no existe', _referencia_destino; END IF;
  IF d.referencia = n.referencia THEN RAISE EXCEPTION 'La referencia destino debe ser distinta'; END IF;

  SELECT l.piso, l.ubic INTO v_col
  FROM public.pt_locations l
  WHERE l.inventory_id = _inventory_id AND l.referencia = n.referencia AND l.activo
    AND EXISTS (
      SELECT 1 FROM public.pt_locations x
      WHERE x.inventory_id = _inventory_id AND x.referencia = d.referencia AND x.activo AND x.piso = l.piso
        AND COALESCE(NULLIF(btrim(x.prodc), ''), '') = COALESCE(NULLIF(btrim(l.prodc), ''), '')
        AND COALESCE(NULLIF(btrim(x.ubic), ''), '') = COALESCE(NULLIF(btrim(l.ubic), ''), '')
        AND COALESCE(NULLIF(btrim(x.linea), ''), '') = COALESCE(NULLIF(btrim(l.linea), ''), ''))
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION '% ya tiene esa misma ubicación en el piso % (UBIC %): no se fusiona para no sobrescribir sus conteos. Resuélvala a mano.',
      d.referencia, v_col.piso, COALESCE(v_col.ubic, '—');
  END IF;

  v_snap := jsonb_build_object('referencia', to_jsonb(n) - 'updated_at',
    'ubicaciones', COALESCE((SELECT jsonb_agg(jsonb_build_object('location', to_jsonb(l) - 'updated_at',
        'counts', COALESCE((SELECT jsonb_agg(to_jsonb(c) - 'updated_at' ORDER BY c.audit_round) FROM public.pt_counts c WHERE c.location_id = l.id), '[]'::jsonb)))
      FROM public.pt_locations l WHERE l.inventory_id = _inventory_id AND l.referencia = n.referencia), '[]'::jsonb));

  SELECT COALESCE(sum(v.validated_quantity), 0) INTO v_sum FROM public.pt_validated_counts v
  WHERE v.inventory_id = _inventory_id AND v.referencia = n.referencia;

  UPDATE public.pt_locations SET referencia = d.referencia WHERE inventory_id = _inventory_id AND referencia = n.referencia;
  GET DIAGNOSTICS v_movidas = ROW_COUNT;
  UPDATE public.pt_validated_counts SET referencia = d.referencia WHERE inventory_id = _inventory_id AND referencia = n.referencia;
  DELETE FROM public.pt_master WHERE inventory_id = _inventory_id AND referencia = n.referencia;

  IF d.status_slug NOT IN ('auditado', 'cerrado_forzado') THEN
    v_res := public.pt_revalidate_reference(_inventory_id, d.referencia, v_uid);
  END IF;
  SELECT status_slug INTO v_estado FROM public.pt_master WHERE inventory_id = _inventory_id AND referencia = d.referencia;

  v_hist := jsonb_build_object('action', 'fusion_referencia_creada', 'desde', n.referencia, 'ubicaciones_movidas', v_movidas,
    'creada_por', n.creada_por, 'creada_at', n.creada_at, 'user_id', v_uid, 'timestamp', now());
  UPDATE public.pt_master SET count_history = COALESCE(count_history, '[]'::jsonb) || v_hist
  WHERE inventory_id = _inventory_id AND referencia = d.referencia;
  INSERT INTO public.audit_logs (master_reference, user_id, action_type, new_data, old_data)
  VALUES (d.referencia, v_uid, 'fusion_referencia_pt_creada', v_hist || jsonb_build_object('inventory_id', _inventory_id, 'familia', 'PT'), v_snap);

  RETURN jsonb_build_object('destino', d.referencia, 'eliminada', n.referencia, 'ubicaciones_movidas', v_movidas,
    'revalidadas', CASE WHEN d.status_slug NOT IN ('auditado', 'cerrado_forzado') THEN jsonb_build_array(jsonb_build_object('bodega', 'pt', 'estado', v_estado)) ELSE '[]'::jsonb END,
    'auditadas', CASE WHEN d.status_slug IN ('auditado', 'cerrado_forzado') THEN jsonb_build_array(jsonb_build_object('bodega', 'pt', 'estado', d.status_slug, 'aumento', v_sum)) ELSE '[]'::jsonb END);
END
$function$;

REVOKE ALL ON FUNCTION public.referencias_parecidas(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crear_referencia_y_ubicacion(uuid, text, text, text, text, text, text, numeric, integer, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crear_referencia_pt_y_ubicacion(uuid, text, text, text, text, text, text, numeric, numeric, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fusionar_referencia_creada(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fusionar_referencia_pt_creada(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.referencias_parecidas(uuid, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crear_referencia_y_ubicacion(uuid, text, text, text, text, text, text, numeric, integer, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crear_referencia_pt_y_ubicacion(uuid, text, text, text, text, text, text, numeric, numeric, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fusionar_referencia_creada(uuid, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fusionar_referencia_pt_creada(uuid, text, text) TO authenticated, service_role;