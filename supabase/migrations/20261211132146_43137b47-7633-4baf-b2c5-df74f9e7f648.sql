CREATE TABLE public.conteos_proveedor (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_id uuid NOT NULL REFERENCES public.inventories(id) ON DELETE RESTRICT,
  referencia text NOT NULL,
  cantidad numeric NOT NULL,
  proveedor text NOT NULL,
  soporte text,
  creado_por uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX conteos_proveedor_inv_ref_idx ON public.conteos_proveedor (inventory_id, referencia);
GRANT SELECT ON public.conteos_proveedor TO authenticated;
GRANT ALL ON public.conteos_proveedor TO service_role;
ALTER TABLE public.conteos_proveedor ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Superadmin y visualizador ven conteos de proveedor" ON public.conteos_proveedor
  FOR SELECT TO authenticated
  USING (public.is_superadmin(auth.uid()) OR public.is_viewer(auth.uid()));
CREATE TRIGGER update_conteos_proveedor_updated_at BEFORE UPDATE ON public.conteos_proveedor
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.importar_conteos_proveedor(_inventory_id uuid, _filas jsonb)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $fn$
DECLARE
  _malas text;
  _n integer;
BEGIN
  IF NOT public.is_superadmin(auth.uid()) THEN RAISE EXCEPTION 'Solo superadmin'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.inventories WHERE id = _inventory_id AND status = 'abierto') THEN
    RAISE EXCEPTION 'El inventario no está abierto';
  END IF;
  IF _filas IS NULL OR jsonb_typeof(_filas) <> 'array' OR jsonb_array_length(_filas) = 0 THEN
    RAISE EXCEPTION 'No hay filas para importar';
  END IF;

  SELECT string_agg(DISTINCT upper(btrim(f->>'referencia')), ', ')
    INTO _malas
  FROM jsonb_array_elements(_filas) f
  WHERE NOT EXISTS (
    SELECT 1 FROM public.inventory_master m
    WHERE m.inventory_id = _inventory_id AND upper(btrim(m.referencia)) = upper(btrim(f->>'referencia'))
  );
  IF _malas IS NOT NULL THEN
    RAISE EXCEPTION 'Referencias que no existen en la maestra: %', left(_malas, 500);
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(_filas) f
    WHERE coalesce(btrim(f->>'proveedor'), '') = ''
       OR coalesce(f->>'cantidad', '') !~ '^-?[0-9]+(\.[0-9]+)?$'
       OR (f->>'cantidad')::numeric < 0
  ) THEN
    RAISE EXCEPTION 'Hay filas sin proveedor o con cantidad inválida';
  END IF;

  DELETE FROM public.conteos_proveedor WHERE inventory_id = _inventory_id;

  INSERT INTO public.conteos_proveedor (inventory_id, referencia, cantidad, proveedor, soporte, creado_por)
  SELECT _inventory_id,
         (SELECT m.referencia FROM public.inventory_master m
           WHERE m.inventory_id = _inventory_id AND upper(btrim(m.referencia)) = upper(btrim(f->>'referencia'))
           ORDER BY m.referencia LIMIT 1),
         (f->>'cantidad')::numeric,
         btrim(f->>'proveedor'),
         nullif(btrim(coalesce(f->>'soporte', '')), ''),
         auth.uid()
  FROM jsonb_array_elements(_filas) f;
  GET DIAGNOSTICS _n = ROW_COUNT;

  INSERT INTO public.audit_logs (master_reference, user_id, action_type, new_data)
  VALUES ('PROVEEDORES', auth.uid(), 'import_conteos_proveedor',
          jsonb_build_object('inventory_id', _inventory_id, 'filas', _n));
  RETURN _n;
END $fn$;

CREATE OR REPLACE FUNCTION public.a_montar_pendientes(_inventory_id uuid, _ambito text)
RETURNS TABLE(referencia text, familia text, bodega text, estado text, ronda integer, ubicaciones_sin_conteo integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $fn$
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
                               WHERE c.location_id = l.id AND c.audit_round = m.audit_round))
    FROM public.pt_master m
    WHERE m.inventory_id = _inventory_id
      AND m.status_slug IN ('pendiente', 'conflicto', 'critico')
      AND (coalesce(m.cant_erp, 0) <> 0
           OR EXISTS (SELECT 1 FROM public.pt_locations l
                      WHERE l.inventory_id = _inventory_id AND l.referencia = m.referencia AND l.activo))
    ORDER BY m.referencia;
  ELSIF _ambito = 'mp_pp' THEN
    RETURN QUERY
    SELECT v.referencia, v.familia::text, v.bodega, v.estado,
           CASE WHEN v.bodega = 'almacen' THEN m.audit_round_alm ELSE m.audit_round_pl END,
           (SELECT count(*)::int FROM public.locations l
             WHERE l.inventory_id = _inventory_id AND l.master_reference = v.referencia AND l.activo
               AND public.location_bodega(l.assigned_admin_id) = v.bodega
               AND NOT EXISTS (SELECT 1 FROM public.inventory_counts c
                               WHERE c.location_id = l.id
                                 AND c.audit_round = CASE WHEN v.bodega = 'almacen' THEN m.audit_round_alm ELSE m.audit_round_pl END))
    FROM public.valorizacion_bodega(_inventory_id) v
    JOIN public.inventory_master m ON m.inventory_id = _inventory_id AND m.referencia = v.referencia
    WHERE v.estado IN ('pendiente', 'conflicto', 'critico')
      AND (coalesce(v.erp_bodega, 0) <> 0 OR v.num_ubicaciones > 0)
    ORDER BY v.familia::text, v.referencia, v.bodega;
  ELSE
    RAISE EXCEPTION 'Ámbito inválido';
  END IF;
END $fn$;

CREATE OR REPLACE FUNCTION public.a_montar_mp_pp(_inventory_id uuid)
RETURNS TABLE(referencia text, familia text, cant_almacen numeric, cant_planta numeric, forzado boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $fn$
BEGIN
  IF NOT (public.is_superadmin(auth.uid()) OR public.is_viewer(auth.uid())) THEN
    RAISE EXCEPTION 'Solo superadmin o visualizador';
  END IF;
  RETURN QUERY
  SELECT m.referencia, m.material_type::text,
         coalesce(sum(v.cant_a_montar) FILTER (WHERE v.bodega = 'almacen'), 0),
         coalesce(sum(v.cant_a_montar) FILTER (WHERE v.bodega = 'planta'), 0),
         coalesce(bool_or(v.estado = 'cerrado_forzado'), false)
  FROM public.inventory_master m
  LEFT JOIN public.valorizacion_bodega(_inventory_id) v ON v.referencia = m.referencia
  WHERE m.inventory_id = _inventory_id AND m.material_type IN ('MP', 'PP')
  GROUP BY m.referencia, m.material_type
  ORDER BY m.material_type::text, m.referencia;
END $fn$;

CREATE OR REPLACE FUNCTION public.a_montar_pt(_inventory_id uuid)
RETURNS TABLE(referencia text, cantidad numeric, forzado boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $fn$
BEGIN
  IF NOT (public.is_superadmin(auth.uid()) OR public.is_viewer(auth.uid())) THEN
    RAISE EXCEPTION 'Solo superadmin o visualizador';
  END IF;
  RETURN QUERY
  SELECT m.referencia,
         coalesce((SELECT sum(vc.validated_quantity)
                   FROM public.pt_validated_counts vc
                   JOIN public.pt_locations l ON l.id = vc.location_id
                   WHERE vc.inventory_id = _inventory_id AND vc.referencia = m.referencia AND l.activo), 0),
         m.status_slug = 'cerrado_forzado'
  FROM public.pt_master m
  WHERE m.inventory_id = _inventory_id
  ORDER BY m.referencia;
END $fn$;

CREATE OR REPLACE FUNCTION public.a_montar_control(_inventory_id uuid, _ambito text)
RETURNS TABLE(filas_maestra bigint, filas_mp bigint, filas_pp bigint, total_unidades numeric, total_almacen numeric, total_planta numeric, cerrados_forzados bigint, bloqueantes bigint, filas_proveedores bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $fn$
BEGIN
  IF NOT (public.is_superadmin(auth.uid()) OR public.is_viewer(auth.uid())) THEN
    RAISE EXCEPTION 'Solo superadmin o visualizador';
  END IF;
  IF _ambito = 'pt' THEN
    RETURN QUERY
    SELECT (SELECT count(*) FROM public.pt_master m WHERE m.inventory_id = _inventory_id),
           0::bigint, 0::bigint,
           coalesce((SELECT sum(vc.validated_quantity) FROM public.pt_validated_counts vc WHERE vc.inventory_id = _inventory_id), 0),
           0::numeric, 0::numeric,
           (SELECT count(*) FROM public.pt_master m WHERE m.inventory_id = _inventory_id AND m.status_slug = 'cerrado_forzado'),
           (SELECT count(*) FROM public.a_montar_pendientes(_inventory_id, 'pt')),
           0::bigint;
  ELSIF _ambito = 'mp_pp' THEN
    RETURN QUERY
    WITH v AS MATERIALIZED (SELECT * FROM public.valorizacion_bodega(_inventory_id))
    SELECT (SELECT count(*) FROM public.inventory_master m WHERE m.inventory_id = _inventory_id AND m.material_type IN ('MP','PP')),
           (SELECT count(*) FROM public.inventory_master m WHERE m.inventory_id = _inventory_id AND m.material_type = 'MP'),
           (SELECT count(*) FROM public.inventory_master m WHERE m.inventory_id = _inventory_id AND m.material_type = 'PP'),
           coalesce((SELECT sum(v.cant_a_montar) FROM v), 0),
           coalesce((SELECT sum(v.cant_a_montar) FROM v WHERE v.bodega = 'almacen'), 0),
           coalesce((SELECT sum(v.cant_a_montar) FROM v WHERE v.bodega = 'planta'), 0),
           (SELECT count(DISTINCT v.referencia) FROM v WHERE v.estado = 'cerrado_forzado'),
           (SELECT count(*) FROM v WHERE v.estado IN ('pendiente','conflicto','critico') AND (coalesce(v.erp_bodega,0) <> 0 OR v.num_ubicaciones > 0)),
           (SELECT count(*) FROM public.conteos_proveedor p WHERE p.inventory_id = _inventory_id);
  ELSE
    RAISE EXCEPTION 'Ámbito inválido';
  END IF;
END $fn$;

CREATE OR REPLACE FUNCTION public.registrar_exportacion_a_montar(_inventory_id uuid, _ambito text, _archivo text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $fn$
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
            'filas_proveedores', _c.filas_proveedores,
            'total_unidades', _c.total_unidades, 'total_almacen', _c.total_almacen, 'total_planta', _c.total_planta,
            'cerrados_forzados', _c.cerrados_forzados))
  RETURNING id INTO _id;
  RETURN _id;
END $fn$;

REVOKE EXECUTE ON FUNCTION public.importar_conteos_proveedor(uuid, jsonb) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.a_montar_pendientes(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.a_montar_mp_pp(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.a_montar_pt(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.a_montar_control(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.registrar_exportacion_a_montar(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.importar_conteos_proveedor(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.a_montar_pendientes(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.a_montar_mp_pp(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.a_montar_pt(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.a_montar_control(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_exportacion_a_montar(uuid, text, text) TO authenticated;