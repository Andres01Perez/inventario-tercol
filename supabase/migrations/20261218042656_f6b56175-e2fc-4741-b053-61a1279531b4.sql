CREATE OR REPLACE FUNCTION public.actualizar_ubicacion_desde_importacion(_location_id uuid, _datos jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_role public.app_role;
  l public.locations%ROWTYPE;
  v_status text;
  v_bod text;
  v_nom text;
  v_punto text := NULLIF(btrim(COALESCE(_datos->>'punto_referencia', '')), '');
  v_old jsonb;
  v_new jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  IF _datos IS NULL OR jsonb_typeof(_datos) <> 'object' THEN RAISE EXCEPTION 'Datos de la ubicación inválidos'; END IF;
  IF length(COALESCE(v_punto, '')) > 60 THEN RAISE EXCEPTION 'El punto de referencia es demasiado largo'; END IF;

  SELECT * INTO l FROM public.locations WHERE id = _location_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La ubicación no existe'; END IF;

  SELECT status INTO v_status FROM public.inventories WHERE id = l.inventory_id;
  IF v_status IS DISTINCT FROM 'abierto' THEN RAISE EXCEPTION 'El inventario está cerrado'; END IF;

  IF NOT l.activo THEN RAISE EXCEPTION 'La ubicación está inactiva'; END IF;
  v_nom := public.normalize_location_name(NULLIF(btrim(l.location_name), ''));
  IF v_nom IS NULL THEN RAISE EXCEPTION 'La ubicación no tiene bodega física'; END IF;
  IF lower(v_nom) = 'ajuste de cierre' THEN RAISE EXCEPTION 'Los ajustes de cierre no se pueden reemplazar'; END IF;

  v_bod := public.location_bodega(l.assigned_admin_id);
  v_role := public.get_user_role(v_uid);
  IF NOT (v_role IN ('superadmin', 'admin')
          OR (v_role = 'admin_mp' AND v_bod = 'almacen')
          OR (v_role = 'admin_pp' AND v_bod = 'planta')) THEN
    RAISE EXCEPTION 'No tiene permiso para modificar ubicaciones de esta bodega';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.locations g
    WHERE g.inventory_id = l.inventory_id AND g.master_reference = l.master_reference
      AND g.activo
      AND public.location_bodega(g.assigned_admin_id) IS NOT DISTINCT FROM v_bod
      AND lower(public.normalize_location_name(g.location_name)) = lower(v_nom)
      AND (g.validated_at_round IS NOT NULL
           OR EXISTS (SELECT 1 FROM public.inventory_counts c WHERE c.location_id = g.id))
  ) THEN
    RAISE EXCEPTION '% ya tiene conteos en %; la ubicación existente no se puede reemplazar', l.master_reference, v_nom;
  END IF;

  v_old := jsonb_build_object(
    'location_id', l.id, 'inventory_id', l.inventory_id, 'bodega', v_bod, 'ubicacion', v_nom,
    'punto_referencia', l.punto_referencia, 'location_detail', l.location_detail,
    'subcategoria', l.subcategoria, 'metodo_conteo', l.metodo_conteo,
    'observaciones', l.observaciones, 'terminado', l.terminado);

  PERFORM set_config('app.mover_punto', '1', true);
  UPDATE public.locations g
  SET location_detail = NULLIF(btrim(COALESCE(_datos->>'location_detail', '')), ''),
      subcategoria    = NULLIF(btrim(COALESCE(_datos->>'subcategoria', '')), ''),
      metodo_conteo   = NULLIF(btrim(COALESCE(_datos->>'metodo_conteo', '')), ''),
      observaciones   = NULLIF(btrim(COALESCE(_datos->>'observaciones', '')), ''),
      terminado       = COALESCE((_datos->>'terminado')::boolean, g.terminado)
  WHERE g.id = l.id;
  -- El punto queda igual en todos los registros de la referencia en esa bodega física
  -- (también los inactivos), para que la regla del primer registro siga coherente.
  UPDATE public.locations g
  SET punto_referencia = v_punto
  WHERE g.inventory_id = l.inventory_id AND g.master_reference = l.master_reference
    AND public.location_bodega(g.assigned_admin_id) IS NOT DISTINCT FROM v_bod
    AND lower(public.normalize_location_name(g.location_name)) = lower(v_nom);
  PERFORM set_config('app.mover_punto', '', true);

  SELECT jsonb_build_object(
    'location_id', g.id, 'inventory_id', g.inventory_id, 'bodega', v_bod, 'ubicacion', v_nom,
    'punto_referencia', g.punto_referencia, 'location_detail', g.location_detail,
    'subcategoria', g.subcategoria, 'metodo_conteo', g.metodo_conteo,
    'observaciones', g.observaciones, 'terminado', g.terminado,
    'archivo', _datos->>'archivo', 'fila', _datos->>'fila')
  INTO v_new FROM public.locations g WHERE g.id = l.id;

  INSERT INTO public.audit_logs (master_reference, user_id, action_type, old_data, new_data)
  VALUES (l.master_reference, v_uid, 'importar_reemplazo_ubicacion', v_old, v_new);

  RETURN v_new;
END $function$;

REVOKE ALL ON FUNCTION public.actualizar_ubicacion_desde_importacion(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.actualizar_ubicacion_desde_importacion(uuid, jsonb) TO authenticated;