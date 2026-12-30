CREATE OR REPLACE FUNCTION public.a_montar_fuente_proveedores(_inventory_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE WHEN NOT (public.is_superadmin(auth.uid()) OR public.is_viewer(auth.uid())) THEN NULL
              WHEN EXISTS (SELECT 1 FROM public.prov_inventario pi WHERE pi.inventory_id = _inventory_id) THEN 'zona'
              ELSE 'listado' END
$$;

CREATE OR REPLACE FUNCTION public.a_montar_proveedores(_inventory_id uuid)
RETURNS TABLE(referencia text, cantidad numeric, proveedor text, familia text, estado text, fuente text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT (public.is_superadmin(auth.uid()) OR public.is_viewer(auth.uid())) THEN
    RAISE EXCEPTION 'Solo superadmin o visualizador';
  END IF;
  IF public.a_montar_fuente_proveedores(_inventory_id) = 'zona' THEN
    RETURN QUERY
    SELECT pi.referencia, v.cantidad, COALESCE(NULLIF(btrim(p.codigo_erp), ''), p.nombre), pi.material_type::text, pi.status, 'zona'::text
    FROM public.prov_inventario pi
    JOIN public.proveedores p ON p.id = pi.proveedor_id
    JOIN public.prov_validado v ON v.prov_inventario_id = pi.id
    WHERE pi.inventory_id = _inventory_id AND pi.status IN ('auditado', 'cerrado_forzado')
    ORDER BY pi.referencia, 3, pi.id;
  ELSE
    RETURN QUERY
    SELECT c.referencia, c.cantidad, c.proveedor, NULL::text, 'auditado'::text, 'listado'::text
    FROM public.conteos_proveedor c
    WHERE c.inventory_id = _inventory_id
    ORDER BY c.referencia, c.proveedor, c.id;
  END IF;
END $$;

DROP FUNCTION IF EXISTS public.a_montar_pendientes(uuid, text);
CREATE FUNCTION public.a_montar_pendientes(_inventory_id uuid, _ambito text)
RETURNS TABLE(referencia text, familia text, bodega text, estado text, ronda integer, ubicaciones_sin_conteo integer, proveedor text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT (public.is_superadmin(auth.uid()) OR public.is_viewer(auth.uid())) THEN
    RAISE EXCEPTION 'Solo superadmin o visualizador';
  END IF;
  IF _ambito = 'pt' THEN
    RETURN QUERY
    SELECT m.referencia, 'PT'::text, 'pt'::text, m.status_slug, m.audit_round,
           (SELECT count(*)::int FROM public.pt_locations l
             WHERE l.inventory_id = _inventory_id AND l.referencia = m.referencia AND l.activo
               AND NOT EXISTS (SELECT 1 FROM public.pt_counts c
                               WHERE c.location_id = l.id AND c.audit_round = m.audit_round)),
           NULL::text
    FROM public.pt_master m
    WHERE m.inventory_id = _inventory_id
      AND m.status_slug IN ('pendiente', 'conflicto', 'critico')
      AND (coalesce(m.cant_erp, 0) <> 0
           OR EXISTS (SELECT 1 FROM public.pt_locations l
                      WHERE l.inventory_id = _inventory_id AND l.referencia = m.referencia AND l.activo))
    ORDER BY m.referencia;
  ELSIF _ambito = 'mp_pp' THEN
    RETURN QUERY
    SELECT x.referencia, x.familia, x.bodega, x.estado, x.ronda, x.sin_conteo, x.proveedor
    FROM (
      SELECT v.referencia, v.familia::text AS familia, v.bodega, v.estado,
             CASE WHEN v.bodega = 'almacen' THEN m.audit_round_alm ELSE m.audit_round_pl END AS ronda,
             (SELECT count(*)::int FROM public.locations l
               WHERE l.inventory_id = _inventory_id AND l.master_reference = v.referencia AND l.activo
                 AND public.location_bodega(l.assigned_admin_id) = v.bodega
                 AND NOT EXISTS (SELECT 1 FROM public.inventory_counts c
                                 WHERE c.location_id = l.id
                                   AND c.audit_round = CASE WHEN v.bodega = 'almacen' THEN m.audit_round_alm ELSE m.audit_round_pl END)) AS sin_conteo,
             NULL::text AS proveedor, 0 AS grupo
      FROM public.valorizacion_bodega(_inventory_id) v
      JOIN public.inventory_master m ON m.inventory_id = _inventory_id AND m.referencia = v.referencia
      WHERE v.estado IN ('pendiente', 'conflicto', 'critico')
        AND (coalesce(v.erp_bodega, 0) <> 0 OR v.num_ubicaciones > 0)
      UNION ALL
      SELECT pi.referencia, pi.material_type::text, 'proveedores'::text, pi.status, pi.audit_round,
             (NOT EXISTS (SELECT 1 FROM public.prov_conteos c WHERE c.prov_inventario_id = pi.id AND c.ronda = pi.audit_round))::int,
             p.nombre, 1
      FROM public.prov_inventario pi
      JOIN public.proveedores p ON p.id = pi.proveedor_id
      WHERE pi.inventory_id = _inventory_id
        AND pi.status IN ('pendiente', 'conflicto')
        AND (coalesce(pi.erp_total, 0) <> 0
             OR EXISTS (SELECT 1 FROM public.prov_conteos c WHERE c.prov_inventario_id = pi.id))
    ) x
    ORDER BY x.grupo, x.familia, x.referencia, x.bodega, x.proveedor;
  ELSE
    RAISE EXCEPTION 'Ámbito inválido';
  END IF;
END $$;

DROP FUNCTION IF EXISTS public.a_montar_control(uuid, text);
CREATE FUNCTION public.a_montar_control(_inventory_id uuid, _ambito text)
RETURNS TABLE(filas_maestra bigint, filas_mp bigint, filas_pp bigint, total_unidades numeric, total_almacen numeric, total_planta numeric, cerrados_forzados bigint, bloqueantes bigint, filas_proveedores bigint, total_proveedores numeric, fuente_proveedores text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT (public.is_superadmin(auth.uid()) OR public.is_viewer(auth.uid())) THEN
    RAISE EXCEPTION 'Solo superadmin o visualizador';
  END IF;
  IF _ambito = 'pt' THEN
    RETURN QUERY
    SELECT (SELECT count(*) FROM public.pt_master m WHERE m.inventory_id = _inventory_id),
           0::bigint, 0::bigint,
           coalesce((SELECT sum(t.cantidad) FROM public.a_montar_pt(_inventory_id) t), 0),
           0::numeric, 0::numeric,
           (SELECT count(*) FROM public.pt_master m WHERE m.inventory_id = _inventory_id AND m.status_slug = 'cerrado_forzado'),
           (SELECT count(*) FROM public.a_montar_pendientes(_inventory_id, 'pt')),
           0::bigint, 0::numeric, NULL::text;
  ELSIF _ambito = 'mp_pp' THEN
    RETURN QUERY
    WITH v AS MATERIALIZED (SELECT * FROM public.valorizacion_bodega(_inventory_id)),
         pr AS MATERIALIZED (SELECT * FROM public.a_montar_proveedores(_inventory_id))
    SELECT (SELECT count(*) FROM public.inventory_master m WHERE m.inventory_id = _inventory_id AND m.material_type IN ('MP','PP')),
           (SELECT count(*) FROM public.inventory_master m WHERE m.inventory_id = _inventory_id AND m.material_type = 'MP'),
           (SELECT count(*) FROM public.inventory_master m WHERE m.inventory_id = _inventory_id AND m.material_type = 'PP'),
           coalesce((SELECT sum(v.cant_a_montar) FROM v), 0),
           coalesce((SELECT sum(v.cant_a_montar) FROM v WHERE v.bodega = 'almacen'), 0),
           coalesce((SELECT sum(v.cant_a_montar) FROM v WHERE v.bodega = 'planta'), 0),
           (SELECT count(DISTINCT v.referencia) FROM v WHERE v.estado = 'cerrado_forzado'),
           (SELECT count(*) FROM v WHERE v.estado IN ('pendiente','conflicto','critico') AND (coalesce(v.erp_bodega,0) <> 0 OR v.num_ubicaciones > 0))
             + (SELECT count(*) FROM public.prov_inventario pi
                 WHERE pi.inventory_id = _inventory_id AND pi.status IN ('pendiente', 'conflicto')
                   AND (coalesce(pi.erp_total, 0) <> 0
                        OR EXISTS (SELECT 1 FROM public.prov_conteos c WHERE c.prov_inventario_id = pi.id))),
           (SELECT count(*) FROM pr),
           coalesce((SELECT sum(pr.cantidad) FROM pr), 0),
           public.a_montar_fuente_proveedores(_inventory_id);
  ELSE
    RAISE EXCEPTION 'Ámbito inválido';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.registrar_exportacion_a_montar(_inventory_id uuid, _ambito text, _archivo text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  _c record;
  _id uuid;
BEGIN
  IF NOT (public.is_superadmin(auth.uid()) OR public.is_viewer(auth.uid())) THEN
    RAISE EXCEPTION 'Solo superadmin o visualizador';
  END IF;
  SELECT * INTO _c FROM public.a_montar_control(_inventory_id, _ambito);
  IF _c.bloqueantes > 0 THEN
    RAISE EXCEPTION 'No se puede exportar: % referencias sin cerrar', _c.bloqueantes;
  END IF;
  INSERT INTO public.audit_logs (master_reference, user_id, action_type, new_data)
  VALUES ('A_MONTAR', auth.uid(), 'export_a_montar',
          jsonb_build_object(
            'inventory_id', _inventory_id, 'ambito', _ambito, 'archivo', _archivo,
            'filas', _c.filas_maestra, 'filas_mp', _c.filas_mp, 'filas_pp', _c.filas_pp,
            'filas_proveedores', _c.filas_proveedores, 'total_proveedores', _c.total_proveedores,
            'fuente_proveedores', _c.fuente_proveedores,
            'total_unidades', _c.total_unidades, 'total_almacen', _c.total_almacen, 'total_planta', _c.total_planta,
            'cerrados_forzados', _c.cerrados_forzados))
  RETURNING id INTO _id;
  RETURN _id;
END $$;

CREATE OR REPLACE FUNCTION public.valorizacion_proveedores(_inventory_id uuid)
RETURNS TABLE(id uuid, proveedor text, codigo text, referencia text, familia text, erp numeric, costo_u numeric, sin_costo boolean, cant_a_montar numeric, estado text, valor_inicial numeric, valor_a_montar numeric, dif_valor numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT a.id, a.proveedor, COALESCE(NULLIF(btrim(a.codigo_erp), ''), a.proveedor), a.referencia, a.material_type,
         COALESCE(a.erp_total, 0), a.costo_u, a.costo_u = 0, COALESCE(a.validado, 0), a.status,
         COALESCE(a.erp_total, 0) * a.costo_u, COALESCE(a.validado, 0) * a.costo_u,
         (COALESCE(a.validado, 0) - COALESCE(a.erp_total, 0)) * a.costo_u
  FROM public.prov_auditoria(_inventory_id) a
  WHERE a.status <> 'n/a'
    AND NOT (COALESCE(a.erp_total, 0) = 0 AND a.c1 IS NULL AND a.c2 IS NULL AND a.c3 IS NULL AND a.validado IS NULL)
  ORDER BY a.proveedor, a.referencia, a.id
$$;

CREATE OR REPLACE FUNCTION public.valorizacion_matriz(_inventory_id uuid)
RETURNS TABLE(bodega text, familia text, referencias bigint, total_inv_inicial numeric, total_inv_a_montar numeric, costo_dif_negativa numeric, costo_dif_positiva numeric, valor_ajustes_cierre numeric, auditadas bigint, forzadas bigint, abiertas bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT (public.is_superadmin(auth.uid()) OR public.is_viewer(auth.uid())) THEN
    RAISE EXCEPTION 'Solo superadmin o visualizador';
  END IF;
  RETURN QUERY
  SELECT v.bodega, v.familia::text, count(*)::bigint,
         COALESCE(sum(v.valor_inicial), 0), COALESCE(sum(v.valor_a_montar), 0),
         COALESCE(sum(v.dif_valor) FILTER (WHERE v.dif_valor < 0), 0), COALESCE(sum(v.dif_valor) FILTER (WHERE v.dif_valor > 0), 0),
         COALESCE(sum(v.valor_a_montar) FILTER (WHERE v.origen = 'ajuste_cierre'), 0),
         count(*) FILTER (WHERE v.estado = 'auditado')::bigint,
         count(*) FILTER (WHERE v.estado = 'cerrado_forzado')::bigint,
         count(*) FILTER (WHERE v.estado IN ('pendiente', 'conflicto', 'critico'))::bigint
  FROM public.valorizacion_bodega(_inventory_id) v
  GROUP BY v.bodega, v.familia
  UNION ALL
  SELECT 'proveedores'::text, p.familia, count(*)::bigint,
         COALESCE(sum(p.valor_inicial), 0), COALESCE(sum(p.valor_a_montar), 0),
         COALESCE(sum(p.dif_valor) FILTER (WHERE p.dif_valor < 0), 0), COALESCE(sum(p.dif_valor) FILTER (WHERE p.dif_valor > 0), 0),
         0::numeric,
         count(*) FILTER (WHERE p.estado = 'auditado')::bigint,
         count(*) FILTER (WHERE p.estado = 'cerrado_forzado')::bigint,
         count(*) FILTER (WHERE p.estado IN ('pendiente', 'conflicto'))::bigint
  FROM public.valorizacion_proveedores(_inventory_id) p
  GROUP BY p.familia
  ORDER BY 1, 2;
END $$;

REVOKE ALL ON FUNCTION public.a_montar_fuente_proveedores(uuid), public.a_montar_proveedores(uuid), public.a_montar_pendientes(uuid, text),
  public.a_montar_control(uuid, text), public.valorizacion_proveedores(uuid), public.valorizacion_matriz(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.a_montar_fuente_proveedores(uuid), public.a_montar_proveedores(uuid), public.a_montar_pendientes(uuid, text),
  public.a_montar_control(uuid, text), public.valorizacion_proveedores(uuid), public.valorizacion_matriz(uuid) TO authenticated, service_role;