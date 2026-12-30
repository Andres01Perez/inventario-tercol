ALTER TABLE public.inventories ADD COLUMN regla_erp smallint NOT NULL DEFAULT 1;
ALTER TABLE public.inventories ALTER COLUMN regla_erp SET DEFAULT 2;
UPDATE public.inventories SET regla_erp = 2 WHERE status IS DISTINCT FROM 'cerrado';
COMMENT ON COLUMN public.inventories.regla_erp IS '1 = PP con Control todo en Almacén (regla hasta dic 2026); 2 = PP con Control reparte C.Alm / C.PLd+C.PLr como MP';

CREATE OR REPLACE FUNCTION public.erp_bodega_ctl(_material_type material_type, _control text, _cant_alm_mp numeric, _cant_alm_pp numeric, _cant_pld numeric, _cant_plr numeric, _bodega text, _regla integer)
 RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN _material_type = 'PP'::material_type AND (_control IS NULL OR COALESCE(_regla, 2) = 1) THEN
      CASE WHEN _bodega = (CASE WHEN _control IS NULL THEN 'planta' ELSE 'almacen' END)
        THEN COALESCE(_cant_alm_pp,0) + COALESCE(_cant_pld,0) + COALESCE(_cant_plr,0) ELSE 0 END
    ELSE public.erp_bodega(_material_type, _cant_alm_mp, _cant_alm_pp, _cant_pld, _cant_plr, _bodega)
  END
$function$;
GRANT EXECUTE ON FUNCTION public.erp_bodega_ctl(material_type, text, numeric, numeric, numeric, numeric, text, integer) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.erp_bodega_ctl(_material_type material_type, _control text, _cant_alm_mp numeric, _cant_alm_pp numeric, _cant_pld numeric, _cant_plr numeric, _bodega text)
 RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path TO 'public'
AS $function$
  SELECT public.erp_bodega_ctl(_material_type, _control, _cant_alm_mp, _cant_alm_pp, _cant_pld, _cant_plr, _bodega, 2)
$function$;

CREATE OR REPLACE VIEW public.locations_bodega_view WITH (security_invoker = on) AS
 SELECT l.id, l.inventory_id, l.master_reference, l.location_name, l.location_detail, l.punto_referencia, l.metodo_conteo, l.subcategoria,
    l.observaciones, l.assigned_supervisor_id, l.assigned_admin_id, l.status_c1, l.status_c2, l.status_c3, l.status_c4,
    l.validated_at_round, l.validated_quantity, l.discovered_at_round, l.created_at, l.updated_at,
    im.material_type, im.control, im.cant_total_erp,
    location_bodega(l.assigned_admin_id) AS bodega,
    CASE WHEN (location_bodega(l.assigned_admin_id) = 'planta'::text) THEN im.audit_round_pl ELSE im.audit_round_alm END AS bodega_round,
    CASE WHEN (location_bodega(l.assigned_admin_id) = 'planta'::text) THEN im.status_pl ELSE im.status_alm END AS bodega_status,
    erp_bodega_ctl(im.material_type, im.control, im.cant_alm_mp, im.cant_alm_pp, im.cant_pld, im.cant_plr,
                   COALESCE(location_bodega(l.assigned_admin_id), 'almacen'::text),
                   COALESCE((SELECT i.regla_erp FROM public.inventories i WHERE i.id = l.inventory_id), 2)::integer) AS bodega_erp,
    l.activo, l.terminado, l.lio_conteo
   FROM (locations l JOIN inventory_master im ON (((im.referencia = l.master_reference) AND (im.inventory_id = l.inventory_id))));

CREATE OR REPLACE FUNCTION public.locations_pp_bodega()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_type material_type; v_ctl text; v_found boolean;
BEGIN
  SELECT material_type, control, true INTO v_type, v_ctl, v_found FROM inventory_master
  WHERE referencia = NEW.master_reference AND inventory_id = NEW.inventory_id;
  -- Solo la PP sin Control vive en una sola bodega (Planta); la PP con Control se ubica como la MP.
  IF v_found AND v_type = 'PP' AND v_ctl IS NULL THEN
    NEW.assigned_admin_id := public.get_bodega_admin('planta');
  END IF;
  RETURN NEW;
END $function$;

DO $do$
DECLARE
  p record; d text; n text;
BEGIN
  FOR p IN SELECT * FROM (VALUES
    ('valorizacion_bodega_base', 'b\.bodega\s*\)\s*AS erp', 'b.bodega, (SELECT i.regla_erp FROM public.inventories i WHERE i.id = _inventory_id)::integer) AS erp'),
    ('crear_referencia_y_ubicacion', $r$IF m\.material_type = 'PP' THEN\s+v_bod := CASE WHEN m\.control IS NULL THEN 'planta' ELSE 'almacen' END;$r$, $r$IF m.material_type = 'PP' AND m.control IS NULL THEN
    v_bod := 'planta';$r$),
    ('buscar_ubicacion_existente', $r$CASE WHEN m\.material_type = 'PP'\s+THEN CASE WHEN m\.control IS NULL THEN 'planta' ELSE 'almacen' END$r$, $r$CASE WHEN m.material_type = 'PP' AND m.control IS NULL THEN 'planta'$r$),
    ('fusionar_referencia_creada', $r$CASE WHEN d\.material_type = 'PP' THEN CASE WHEN d\.control IS NULL THEN 'planta' ELSE 'almacen' END$r$, $r$CASE WHEN d.material_type = 'PP' AND d.control IS NULL THEN 'planta'$r$),
    ('previsualizar_ajustes_cierre', $r$IF m\.material_type='PP' AND bod IS DISTINCT FROM \(CASE WHEN m\.control IS NULL THEN 'planta' ELSE 'almacen' END\) THEN errs:=errs\|\|jsonb_build_array\('PP asignada por Control a '\|\|CASE WHEN m\.control IS NULL THEN 'planta' ELSE 'almacen' END\|\|'; corrija el Control o la bodega'\); END IF;$r$, $r$IF m.material_type='PP' AND m.control IS NULL AND bod IS DISTINCT FROM 'planta' THEN errs:=errs||jsonb_build_array('PP sin Control: se audita en Planta; corrija el Control o la bodega'); END IF;$r$),
    ('ubicaciones_importar', $r$ELSIF m\.material_type = 'PP' AND m\.control IS NOT NULL AND v_hoja = 'planta' THEN\s+v_estado := 'error';\s+v_motivo := '[^']*';\s+ELSIF m\.material_type = 'PP' AND m\.control IS NULL AND v_hoja = 'almacen' THEN$r$, $r$ELSIF m.material_type = 'PP' AND m.control IS NULL AND v_hoja = 'almacen' THEN$r$),
    ('validate_bucket', $r$IF v_open_locs = 0 THEN\s+RETURN jsonb_build_object\('success', true, 'action', 'skipped', 'reason', 'bloque_cerrado', 'status', v_status\);$r$, $r$IF v_open_locs = 0 AND NOT (v_status = 'n/a' AND public.erp_bodega_ctl(v_master.material_type, v_master.control, v_master.cant_alm_mp, v_master.cant_alm_pp, v_master.cant_pld, v_master.cant_plr, _bodega) <> 0) THEN
      RETURN jsonb_build_object('success', true, 'action', 'skipped', 'reason', 'bloque_cerrado', 'status', v_status);$r$),
    ('validate_bucket', $r$ELSE\s+IF _bodega = 'planta' THEN\s+UPDATE inventory_master SET status_pl = 'auditado' WHERE referencia = _reference AND inventory_id = _inv;\s+ELSE\s+UPDATE inventory_master SET status_alm = 'auditado' WHERE referencia = _reference AND inventory_id = _inv;\s+END IF;\s+RETURN jsonb_build_object\('success', true, 'action', 'descuadre_sin_ubicaciones', 'erp', v_erp\);$r$, $r$ELSE
      -- Saldo ERP sin ubicaciones: la bodega queda pendiente (bloquea A Montar), no se cierra sola en cero.
      IF _bodega = 'planta' THEN
        UPDATE inventory_master SET status_pl = 'pendiente' WHERE referencia = _reference AND inventory_id = _inv AND status_pl = 'n/a';
      ELSE
        UPDATE inventory_master SET status_alm = 'pendiente' WHERE referencia = _reference AND inventory_id = _inv AND status_alm = 'n/a';
      END IF;
      RETURN jsonb_build_object('success', true, 'action', 'saldo_sin_ubicacion', 'erp', v_erp);$r$)
  ) AS t(fn, pat, rep) LOOP
    SELECT pg_get_functiondef(pr.oid) INTO d FROM pg_proc pr JOIN pg_namespace ns ON ns.oid = pr.pronamespace
    WHERE ns.nspname = 'public' AND pr.proname = p.fn;
    n := regexp_replace(d, p.pat, replace(p.rep, '\', '\\'), 'g');
    IF n = d THEN RAISE EXCEPTION 'No se encontró el punto a cambiar en %', p.fn; END IF;
    EXECUTE n;
  END LOOP;
END $do$;

CREATE OR REPLACE FUNCTION public.referencias_sin_ubicacion(_inventory_id uuid, _bodega text DEFAULT NULL)
 RETURNS TABLE(referencia text, familia text, control boolean, bodega text, erp_bodega numeric, erp_total numeric)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.rechazar_lider_proveedores();
  IF NOT (public.is_superadmin(auth.uid()) OR public.is_any_admin(auth.uid()) OR public.is_viewer(auth.uid())) THEN
    RAISE EXCEPTION 'Sin permiso';
  END IF;
  RETURN QUERY
  WITH loc AS (
    SELECT DISTINCT l.master_reference AS ref, public.location_bodega(l.assigned_admin_id) AS bod
    FROM public.locations l WHERE l.inventory_id = _inventory_id AND l.activo
  )
  SELECT m.referencia, m.material_type::text, m.control IS NOT NULL, b.bodega, e.erp, m.cant_total_erp
  FROM public.inventory_master m
  JOIN public.inventories i ON i.id = m.inventory_id
  CROSS JOIN (VALUES ('almacen'::text), ('planta'::text)) b(bodega)
  CROSS JOIN LATERAL (SELECT public.erp_bodega_ctl(m.material_type, m.control, m.cant_alm_mp, m.cant_alm_pp, m.cant_pld, m.cant_plr, b.bodega, i.regla_erp::integer) AS erp) e
  WHERE m.inventory_id = _inventory_id AND m.material_type IN ('MP', 'PP')
    AND e.erp > 0
    AND (_bodega IS NULL OR b.bodega = _bodega)
    AND NOT EXISTS (SELECT 1 FROM loc WHERE loc.ref = m.referencia AND (loc.bod = b.bodega OR loc.bod IS NULL))
  ORDER BY m.referencia, b.bodega;
END $function$;
REVOKE ALL ON FUNCTION public.referencias_sin_ubicacion(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.referencias_sin_ubicacion(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.ubicaciones_compartidas(_inventory_id uuid)
 RETURNS TABLE(location_id uuid, referencia text, bodega text, ronda integer, n_ubicaciones integer, falta boolean, esperando boolean, otras jsonb)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_uid uuid := auth.uid(); v_todas boolean;
BEGIN
  PERFORM public.rechazar_lider_proveedores();
  IF v_uid IS NULL OR NOT public.usuario_con_rol(v_uid) THEN RAISE EXCEPTION 'Sin permiso'; END IF;
  v_todas := public.is_superadmin(v_uid) OR public.is_any_admin(v_uid) OR public.is_viewer(v_uid);
  RETURN QUERY
  WITH base AS (
    SELECT l.id, l.master_reference AS ref, public.location_bodega(l.assigned_admin_id) AS bod,
           public.normalize_location_name(l.location_name) AS fis, l.punto_referencia AS punto,
           l.assigned_supervisor_id AS sup, l.validated_at_round AS val, COALESCE(l.discovered_at_round, 1) AS disc
    FROM public.locations l
    WHERE l.inventory_id = _inventory_id AND l.activo
      AND lower(btrim(COALESCE(l.location_name, ''))) <> 'ajuste de cierre'
  ),
  grupos AS (
    SELECT b.ref, b.bod FROM base b WHERE b.bod IS NOT NULL
    GROUP BY b.ref, b.bod
    HAVING count(*) > 1 AND (v_todas OR bool_or(b.sup = v_uid))
  ),
  det AS (
    SELECT b.*, GREATEST(COALESCE(CASE WHEN b.bod = 'planta' THEN m.audit_round_pl ELSE m.audit_round_alm END, 1), 1) AS rnd,
           CASE WHEN b.bod = 'planta' THEN m.status_pl ELSE m.status_alm END AS est,
           COALESCE(p.full_name, p.email) AS lider,
           EXISTS (SELECT 1 FROM public.inventory_counts c WHERE c.location_id = b.id AND c.audit_round = 1) AS c1,
           EXISTS (SELECT 1 FROM public.inventory_counts c WHERE c.location_id = b.id AND c.audit_round = 2) AS c2,
           EXISTS (SELECT 1 FROM public.inventory_counts c WHERE c.location_id = b.id AND c.audit_round = 3) AS c3,
           EXISTS (SELECT 1 FROM public.inventory_counts c WHERE c.location_id = b.id AND c.audit_round = 4) AS c4
    FROM base b
    JOIN grupos g ON g.ref = b.ref AND g.bod = b.bod
    JOIN public.inventory_master m ON m.inventory_id = _inventory_id AND m.referencia = b.ref
    LEFT JOIN public.profiles p ON p.id = b.sup
  ),
  f AS (
    -- Misma condición con la que validate_bucket decide esperar conteos
    SELECT d.*, (d.val IS NULL AND d.est IN ('pendiente', 'conflicto') AND CASE
             WHEN d.rnd = 1 AND d.disc = 2 THEN NOT d.c2
             WHEN d.rnd = 1 THEN NOT d.c1 OR NOT d.c2
             WHEN d.rnd = 3 THEN NOT d.c3
             WHEN d.rnd = 4 THEN NOT d.c4
             ELSE false END) AS falta
    FROM det d
  )
  SELECT x.id, x.ref, x.bod, x.rnd::integer,
         (count(*) OVER w)::integer,
         x.falta,
         (bool_or(x.falta) OVER w AND bool_or(NOT x.falta) OVER w),
         (SELECT jsonb_agg(jsonb_build_object('bodega_fisica', o.fis, 'punto', o.punto, 'lider', o.lider,
                   'c1', o.c1, 'c2', o.c2, 'c3', o.c3, 'c4', o.c4, 'validada', o.val IS NOT NULL, 'falta', o.falta) ORDER BY o.fis, o.id)
          FROM f o WHERE o.ref = x.ref AND o.bod = x.bod AND o.id <> x.id)
  FROM f x
  WINDOW w AS (PARTITION BY x.ref, x.bod);
END $function$;
REVOKE ALL ON FUNCTION public.ubicaciones_compartidas(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ubicaciones_compartidas(uuid) TO authenticated, service_role;