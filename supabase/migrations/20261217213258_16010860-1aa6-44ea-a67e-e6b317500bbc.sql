CREATE OR REPLACE FUNCTION public.locations_normalize()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE v_p text;
BEGIN
  NEW.location_name := public.normalize_location_name(NEW.location_name);
  -- Un movimiento hecho con mover_punto_referencia fija el punto a propósito.
  IF COALESCE(current_setting('app.mover_punto', true), '') = '1' THEN
    RETURN NEW;
  END IF;
  IF NEW.location_name IS NOT NULL THEN
    SELECT punto_referencia INTO v_p FROM public.locations
    WHERE inventory_id = NEW.inventory_id AND master_reference = NEW.master_reference
      AND location_name = NEW.location_name AND id <> NEW.id
      AND punto_referencia IS NOT NULL AND btrim(punto_referencia) <> ''
    ORDER BY created_at, id LIMIT 1;
    IF v_p IS NOT NULL THEN NEW.punto_referencia := v_p; END IF;
  END IF;
  RETURN NEW;
END $function$;

-- ¿Puede este usuario mover de punto las ubicaciones de esta bodega (auditoría + bodega física)?
CREATE OR REPLACE FUNCTION public.puede_mover_punto_en(_uid uuid, _inventory_id uuid, _bodega text, _nombre text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_role public.app_role := public.get_user_role(_uid);
BEGIN
  IF v_role IS NULL OR _bodega IS NULL OR _nombre IS NULL THEN RETURN false; END IF;
  IF v_role IN ('superadmin', 'admin') THEN RETURN true; END IF;
  IF v_role = 'admin_mp' THEN RETURN _bodega = 'almacen'; END IF;
  IF v_role = 'admin_pp' THEN RETURN _bodega = 'planta'; END IF;
  IF v_role = 'supervisor' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.locations s
      WHERE s.inventory_id = _inventory_id
        AND s.activo
        AND s.assigned_supervisor_id = _uid
        AND public.location_bodega(s.assigned_admin_id) = _bodega
        AND lower(public.normalize_location_name(s.location_name)) = lower(_nombre)
    );
  END IF;
  RETURN false;
END $function$;

CREATE OR REPLACE FUNCTION public.ubicaciones_movibles(_inventory_id uuid, _busqueda text DEFAULT NULL)
 RETURNS TABLE(location_id uuid, referencia text, descripcion text, bodega text, location_name text, punto_referencia text, lider text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_q text := NULLIF(btrim(COALESCE(_busqueda, '')), '');
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.inventories i WHERE i.id = _inventory_id AND i.status = 'abierto') THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT l.id, l.master_reference, m.descripcion,
         public.location_bodega(l.assigned_admin_id),
         public.normalize_location_name(l.location_name),
         l.punto_referencia,
         COALESCE(p.full_name, p.email)
  FROM public.locations l
  JOIN public.inventory_master m ON m.inventory_id = l.inventory_id AND m.referencia = l.master_reference
  LEFT JOIN public.profiles p ON p.id = l.assigned_supervisor_id
  WHERE l.inventory_id = _inventory_id
    AND l.activo
    AND l.validated_at_round IS NULL
    AND l.location_name IS NOT NULL
    AND lower(btrim(l.location_name)) <> 'ajuste de cierre'
    AND (v_q IS NULL OR l.master_reference ILIKE '%' || replace(replace(v_q, '%', '\%'), '_', '\_') || '%')
    AND public.puede_mover_punto_en(v_uid, l.inventory_id, public.location_bodega(l.assigned_admin_id), public.normalize_location_name(l.location_name))
    AND NOT EXISTS (
      SELECT 1 FROM public.locations g
      JOIN public.inventory_counts c ON c.location_id = g.id
      WHERE g.inventory_id = l.inventory_id AND g.master_reference = l.master_reference
        AND g.activo
        AND lower(public.normalize_location_name(g.location_name)) = lower(public.normalize_location_name(l.location_name))
    )
  ORDER BY l.master_reference, l.created_at
  LIMIT 50;
END $function$;

CREATE OR REPLACE FUNCTION public.puntos_de_bodega(_location_id uuid)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  l public.locations%ROWTYPE;
  v_res text[];
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  SELECT * INTO l FROM public.locations WHERE id = _location_id;
  IF NOT FOUND THEN RETURN ARRAY[]::text[]; END IF;
  SELECT COALESCE(array_agg(DISTINCT upper(btrim(o.punto_referencia)) ORDER BY upper(btrim(o.punto_referencia))), ARRAY[]::text[])
  INTO v_res
  FROM public.locations o
  WHERE o.inventory_id = l.inventory_id
    AND o.activo
    AND o.punto_referencia IS NOT NULL AND btrim(o.punto_referencia) <> ''
    AND public.location_bodega(o.assigned_admin_id) IS NOT DISTINCT FROM public.location_bodega(l.assigned_admin_id)
    AND lower(public.normalize_location_name(o.location_name)) = lower(public.normalize_location_name(l.location_name));
  RETURN v_res;
END $function$;

CREATE OR REPLACE FUNCTION public.mover_punto_referencia(_location_id uuid, _punto text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_punto text := upper(regexp_replace(btrim(COALESCE(_punto, '')), '\s+', ' ', 'g'));
  l public.locations%ROWTYPE;
  v_status text;
  v_bod text;
  v_nom text;
  v_anterior text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  IF v_punto = '' THEN RAISE EXCEPTION 'El punto de referencia es obligatorio'; END IF;
  IF length(v_punto) > 60 THEN RAISE EXCEPTION 'El punto de referencia es demasiado largo'; END IF;

  SELECT * INTO l FROM public.locations WHERE id = _location_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La ubicación no existe'; END IF;

  SELECT status INTO v_status FROM public.inventories WHERE id = l.inventory_id;
  IF v_status IS DISTINCT FROM 'abierto' THEN RAISE EXCEPTION 'El inventario está cerrado'; END IF;

  IF NOT l.activo THEN RAISE EXCEPTION 'La ubicación está inactiva'; END IF;
  v_nom := public.normalize_location_name(NULLIF(btrim(l.location_name), ''));
  IF v_nom IS NULL THEN RAISE EXCEPTION 'La ubicación no tiene bodega física'; END IF;
  IF lower(v_nom) = 'ajuste de cierre' THEN RAISE EXCEPTION 'Los ajustes de cierre no se pueden mover'; END IF;

  v_bod := public.location_bodega(l.assigned_admin_id);
  IF NOT public.puede_mover_punto_en(v_uid, l.inventory_id, v_bod, v_nom) THEN
    RAISE EXCEPTION 'Solo puede mover referencias dentro de sus bodegas';
  END IF;

  IF l.validated_at_round IS NOT NULL THEN
    RAISE EXCEPTION '% ya está validada en %; no se puede mover de punto', l.master_reference, v_nom;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.locations g
    JOIN public.inventory_counts c ON c.location_id = g.id
    WHERE g.inventory_id = l.inventory_id AND g.master_reference = l.master_reference
      AND g.activo
      AND lower(public.normalize_location_name(g.location_name)) = lower(v_nom)
  ) THEN
    RAISE EXCEPTION '% ya tiene conteos en %; solo se puede mover de punto antes del primer conteo', l.master_reference, v_nom;
  END IF;

  v_anterior := NULLIF(btrim(COALESCE(l.punto_referencia, '')), '');
  IF upper(COALESCE(v_anterior, '')) = v_punto THEN
    RAISE EXCEPTION '% ya está en el punto %', l.master_reference, v_punto;
  END IF;

  PERFORM set_config('app.mover_punto', '1', true);
  -- Todos los registros de la referencia en esa bodega física (también los inactivos)
  -- quedan con el mismo punto, para que la regla del primer registro siga coherente.
  UPDATE public.locations g
  SET punto_referencia = v_punto
  WHERE g.inventory_id = l.inventory_id AND g.master_reference = l.master_reference
    AND lower(public.normalize_location_name(g.location_name)) = lower(v_nom)
    AND lower(btrim(COALESCE(g.location_name, ''))) <> 'ajuste de cierre';
  PERFORM set_config('app.mover_punto', '', true);

  INSERT INTO public.audit_logs (master_reference, user_id, action_type, old_data, new_data)
  VALUES (l.master_reference, v_uid, 'mover_punto',
          jsonb_build_object('location_id', l.id, 'inventory_id', l.inventory_id, 'bodega', v_bod,
                             'ubicacion', v_nom, 'punto', v_anterior),
          jsonb_build_object('location_id', l.id, 'inventory_id', l.inventory_id, 'bodega', v_bod,
                             'ubicacion', v_nom, 'punto', v_punto));

  RETURN jsonb_build_object('referencia', l.master_reference, 'bodega', v_bod, 'ubicacion', v_nom,
                            'punto_anterior', v_anterior, 'punto_nuevo', v_punto);
END $function$;

REVOKE ALL ON FUNCTION public.puede_mover_punto_en(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ubicaciones_movibles(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.puntos_de_bodega(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mover_punto_referencia(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ubicaciones_movibles(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.puntos_de_bodega(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mover_punto_referencia(uuid, text) TO authenticated;