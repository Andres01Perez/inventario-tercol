
-- =========================================================
-- ZONA PROVEEDORES
-- =========================================================
CREATE OR REPLACE FUNCTION public.prov_norm(_t text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT upper(regexp_replace(btrim(coalesce(_t, '')), '\s+', ' ', 'g'))
$$;

-- ---------- Tablas ----------
CREATE TABLE public.proveedores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo_erp text NOT NULL UNIQUE,
  nombre text NOT NULL,
  tipo text NOT NULL DEFAULT 'externo' CHECK (tipo IN ('externo', 'interno')),
  activo boolean NOT NULL DEFAULT true,
  alias text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.prov_excluidos (
  nombre text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.prov_asignaciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proveedor_id uuid NOT NULL REFERENCES public.proveedores(id) ON DELETE CASCADE,
  supervisor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (proveedor_id, supervisor_id)
);
CREATE INDEX prov_asignaciones_supervisor_idx ON public.prov_asignaciones (supervisor_id);

CREATE TABLE public.prov_inventario (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_id uuid NOT NULL REFERENCES public.inventories(id) ON DELETE RESTRICT,
  proveedor_id uuid NOT NULL REFERENCES public.proveedores(id) ON DELETE RESTRICT,
  referencia text NOT NULL,
  material_type public.material_type NOT NULL,
  um text,
  erp_disponible numeric NOT NULL DEFAULT 0,
  erp_reservada numeric NOT NULL DEFAULT 0,
  erp_total numeric GENERATED ALWAYS AS (erp_disponible + erp_reservada) STORED,
  fecha_corte_erp date,
  factor_um numeric NOT NULL DEFAULT 1 CHECK (factor_um > 0),
  status text NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'conflicto', 'auditado', 'cerrado_forzado', 'n/a')),
  audit_round integer NOT NULL DEFAULT 1 CHECK (audit_round BETWEEN 1 AND 3),
  origen text NOT NULL DEFAULT 'app' CHECK (origen IN ('importado', 'app')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (inventory_id, proveedor_id, referencia)
);
CREATE INDEX prov_inventario_proveedor_idx ON public.prov_inventario (proveedor_id);
CREATE INDEX prov_inventario_ref_idx ON public.prov_inventario (inventory_id, referencia);

CREATE TABLE public.prov_sesiones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_id uuid NOT NULL REFERENCES public.inventories(id) ON DELETE RESTRICT,
  proveedor_id uuid NOT NULL REFERENCES public.proveedores(id) ON DELETE RESTRICT,
  fecha_corte date NOT NULL,
  fecha_inventario date,
  hora_inicio time,
  hora_fin time,
  tipo_inventario text,
  delegado_tercol text,
  delegado_proveedor text,
  archivo_soporte text,
  creado_por uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (inventory_id, proveedor_id, fecha_corte)
);
CREATE INDEX prov_sesiones_proveedor_idx ON public.prov_sesiones (proveedor_id);

CREATE TABLE public.prov_conteos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prov_inventario_id uuid NOT NULL REFERENCES public.prov_inventario(id) ON DELETE RESTRICT,
  ronda integer NOT NULL CHECK (ronda BETWEEN 1 AND 3),
  cantidad numeric NOT NULL CHECK (cantidad >= 0),
  registrado_por uuid,
  observacion text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (prov_inventario_id, ronda)
);

CREATE TABLE public.prov_validado (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prov_inventario_id uuid NOT NULL UNIQUE REFERENCES public.prov_inventario(id) ON DELETE RESTRICT,
  cantidad numeric NOT NULL CHECK (cantidad >= 0),
  ronda integer,
  motivo text NOT NULL,
  soporte text,
  soporte_archivo text,
  validado_por uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.prov_excluidos (nombre) VALUES ('VENTASS'), ('VENTASMP');

-- ---------- updated_at ----------
CREATE TRIGGER trg_proveedores_updated BEFORE UPDATE ON public.proveedores FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_prov_excluidos_updated BEFORE UPDATE ON public.prov_excluidos FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_prov_asignaciones_updated BEFORE UPDATE ON public.prov_asignaciones FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_prov_inventario_updated BEFORE UPDATE ON public.prov_inventario FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_prov_sesiones_updated BEFORE UPDATE ON public.prov_sesiones FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_prov_conteos_updated BEFORE UPDATE ON public.prov_conteos FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_prov_validado_updated BEFORE UPDATE ON public.prov_validado FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ---------- Permisos (helpers) ----------
CREATE OR REPLACE FUNCTION public.prov_puede_capturar(_proveedor_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_superadmin(auth.uid())
      OR (public.get_user_role(auth.uid()) IN ('supervisor', 'admin_mp', 'admin_pp')
          AND EXISTS (SELECT 1 FROM public.prov_asignaciones a
                      WHERE a.proveedor_id = _proveedor_id AND a.supervisor_id = auth.uid()))
$$;

CREATE OR REPLACE FUNCTION public.prov_puede_ver(_proveedor_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_superadmin(auth.uid()) OR public.is_viewer(auth.uid())
      OR EXISTS (SELECT 1 FROM public.prov_asignaciones a
                 WHERE a.proveedor_id = _proveedor_id AND a.supervisor_id = auth.uid())
$$;

CREATE OR REPLACE FUNCTION public.prov_ve_erp(_proveedor_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_superadmin(auth.uid()) OR public.is_viewer(auth.uid())
      OR (public.get_user_role(auth.uid()) IN ('admin_mp', 'admin_pp')
          AND EXISTS (SELECT 1 FROM public.prov_asignaciones a
                      WHERE a.proveedor_id = _proveedor_id AND a.supervisor_id = auth.uid()))
$$;

CREATE OR REPLACE FUNCTION public.prov_puede_ver_item(_prov_inventario_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.prov_inventario pi
                 WHERE pi.id = _prov_inventario_id AND public.prov_puede_ver(pi.proveedor_id))
$$;

CREATE OR REPLACE FUNCTION public.prov_puede_capturar_ruta(_name text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v text := split_part(coalesce(_name, ''), '/', 1);
BEGIN
  IF v !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN RETURN false; END IF;
  RETURN public.prov_puede_capturar(v::uuid);
END $$;

-- ---------- GRANT + RLS ----------
GRANT SELECT, INSERT, UPDATE, DELETE ON public.proveedores, public.prov_excluidos, public.prov_asignaciones TO authenticated;
GRANT SELECT ON public.prov_inventario, public.prov_sesiones, public.prov_conteos, public.prov_validado TO authenticated;
GRANT ALL ON public.proveedores, public.prov_excluidos, public.prov_asignaciones, public.prov_inventario,
             public.prov_sesiones, public.prov_conteos, public.prov_validado TO service_role;

ALTER TABLE public.proveedores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prov_excluidos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prov_asignaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prov_inventario ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prov_sesiones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prov_conteos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prov_validado ENABLE ROW LEVEL SECURITY;

CREATE POLICY "prov ver proveedores" ON public.proveedores FOR SELECT TO authenticated USING (public.prov_puede_ver(id));
CREATE POLICY "prov superadmin crea proveedores" ON public.proveedores FOR INSERT TO authenticated WITH CHECK (public.is_superadmin(auth.uid()));
CREATE POLICY "prov superadmin edita proveedores" ON public.proveedores FOR UPDATE TO authenticated USING (public.is_superadmin(auth.uid())) WITH CHECK (public.is_superadmin(auth.uid()));
CREATE POLICY "prov superadmin borra proveedores" ON public.proveedores FOR DELETE TO authenticated USING (public.is_superadmin(auth.uid()));

CREATE POLICY "prov ver excluidos" ON public.prov_excluidos FOR SELECT TO authenticated USING (public.is_superadmin(auth.uid()) OR public.is_viewer(auth.uid()));
CREATE POLICY "prov superadmin crea excluidos" ON public.prov_excluidos FOR INSERT TO authenticated WITH CHECK (public.is_superadmin(auth.uid()));
CREATE POLICY "prov superadmin borra excluidos" ON public.prov_excluidos FOR DELETE TO authenticated USING (public.is_superadmin(auth.uid()));

CREATE POLICY "prov ver asignaciones" ON public.prov_asignaciones FOR SELECT TO authenticated
  USING (public.is_superadmin(auth.uid()) OR public.is_viewer(auth.uid()) OR supervisor_id = auth.uid());
CREATE POLICY "prov superadmin crea asignaciones" ON public.prov_asignaciones FOR INSERT TO authenticated WITH CHECK (public.is_superadmin(auth.uid()));
CREATE POLICY "prov superadmin borra asignaciones" ON public.prov_asignaciones FOR DELETE TO authenticated USING (public.is_superadmin(auth.uid()));

CREATE POLICY "prov ver inventario" ON public.prov_inventario FOR SELECT TO authenticated USING (public.prov_ve_erp(proveedor_id));
CREATE POLICY "prov ver sesiones" ON public.prov_sesiones FOR SELECT TO authenticated USING (public.prov_puede_ver(proveedor_id));
CREATE POLICY "prov ver conteos" ON public.prov_conteos FOR SELECT TO authenticated USING (public.prov_puede_ver_item(prov_inventario_id));
CREATE POLICY "prov ver validado" ON public.prov_validado FOR SELECT TO authenticated USING (public.prov_puede_ver_item(prov_inventario_id));

-- ---------- Internos ----------
CREATE OR REPLACE FUNCTION public.prov__exigir_abierto(_inventory_id uuid) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.inventories WHERE id = _inventory_id AND status = 'abierto') THEN
    RAISE EXCEPTION 'El inventario está cerrado: no se permiten cambios';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.prov__log(_ref text, _uid uuid, _accion text, _ronda integer, _old jsonb, _new jsonb) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.audit_logs (master_reference, user_id, action_type, round_number, old_data, new_data)
  VALUES (_ref, _uid, _accion, _ronda, _old, _new)
$$;

CREATE OR REPLACE FUNCTION public.prov__estado(_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'prov_inventario_id', pi.id, 'inventory_id', pi.inventory_id, 'proveedor_id', pi.proveedor_id,
    'proveedor', p.nombre, 'referencia', pi.referencia, 'status', pi.status, 'audit_round', pi.audit_round,
    'erp_total', pi.erp_total, 'factor_um', pi.factor_um,
    'c1', (SELECT cantidad FROM public.prov_conteos c WHERE c.prov_inventario_id = pi.id AND c.ronda = 1),
    'c2', (SELECT cantidad FROM public.prov_conteos c WHERE c.prov_inventario_id = pi.id AND c.ronda = 2),
    'c3', (SELECT cantidad FROM public.prov_conteos c WHERE c.prov_inventario_id = pi.id AND c.ronda = 3),
    'validado', v.cantidad, 'motivo', v.motivo, 'soporte', v.soporte)
  FROM public.prov_inventario pi
  JOIN public.proveedores p ON p.id = pi.proveedor_id
  LEFT JOIN public.prov_validado v ON v.prov_inventario_id = pi.id
  WHERE pi.id = _id
$$;

-- Regla de la plantilla de la empresa
CREATE OR REPLACE FUNCTION public.prov__validar(_id uuid, _uid uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.prov_inventario%ROWTYPE;
  c1 numeric; c2 numeric; c3 numeric;
  v_status text; v_round integer; v_cant numeric; v_ronda integer; v_motivo text;
BEGIN
  SELECT * INTO r FROM public.prov_inventario WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Registro de proveedor no encontrado'; END IF;

  SELECT max(cantidad) FILTER (WHERE ronda = 1), max(cantidad) FILTER (WHERE ronda = 2), max(cantidad) FILTER (WHERE ronda = 3)
    INTO c1, c2, c3
  FROM public.prov_conteos WHERE prov_inventario_id = _id;

  IF c3 IS NOT NULL THEN
    v_status := 'auditado'; v_round := 3; v_ronda := 3; v_cant := c3 * r.factor_um; v_motivo := 'C3 definitivo';
  ELSIF c1 IS NOT NULL AND c2 IS NOT NULL THEN
    IF c1 = c2 THEN
      v_status := 'auditado'; v_round := 2; v_ronda := 2; v_cant := c2 * r.factor_um; v_motivo := 'C1=C2';
    ELSIF round(c2 * r.factor_um, 4) = round(r.erp_total, 4) THEN
      v_status := 'auditado'; v_round := 2; v_ronda := 2; v_cant := c2 * r.factor_um; v_motivo := 'C2=ERP';
    ELSE
      v_status := 'conflicto'; v_round := 3;
    END IF;
  ELSIF c1 IS NOT NULL THEN
    v_status := 'pendiente'; v_round := 2;
  ELSIF c2 IS NOT NULL THEN
    v_status := 'pendiente'; v_round := 1;
  ELSIF r.erp_total = 0 THEN
    v_status := 'n/a'; v_round := 1;
  ELSE
    v_status := 'pendiente'; v_round := 1;
  END IF;

  IF v_status = 'auditado' THEN
    INSERT INTO public.prov_validado (prov_inventario_id, cantidad, ronda, motivo, soporte, soporte_archivo, validado_por)
    VALUES (_id, v_cant, v_ronda, v_motivo, NULL, NULL, _uid)
    ON CONFLICT (prov_inventario_id) DO UPDATE
      SET cantidad = EXCLUDED.cantidad, ronda = EXCLUDED.ronda, motivo = EXCLUDED.motivo,
          soporte = NULL, soporte_archivo = NULL, validado_por = EXCLUDED.validado_por;
  ELSE
    DELETE FROM public.prov_validado WHERE prov_inventario_id = _id;
  END IF;

  UPDATE public.prov_inventario SET status = v_status, audit_round = v_round WHERE id = _id;

  RETURN jsonb_build_object('status', v_status, 'audit_round', v_round, 'cantidad', v_cant, 'ronda', v_ronda, 'motivo', v_motivo);
END $$;

CREATE OR REPLACE FUNCTION public.prov__crear_referencia(_inventory_id uuid, _referencia text, _familia text, _descripcion text, _uid uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_ref text := public.prov_norm(_referencia);
  v_fam text := upper(btrim(coalesce(_familia, '')));
  v_hist jsonb;
BEGIN
  IF v_ref = '' THEN RAISE EXCEPTION 'La referencia es obligatoria'; END IF;
  IF v_fam NOT IN ('MP', 'PP') THEN RAISE EXCEPTION 'Familia inválida: debe ser MP o PP'; END IF;
  PERFORM public.prov__exigir_abierto(_inventory_id);
  PERFORM pg_advisory_xact_lock(hashtextextended('ref|' || _inventory_id::text || '|' || v_ref, 0));
  IF EXISTS (SELECT 1 FROM public.inventory_master WHERE inventory_id = _inventory_id AND upper(referencia) = v_ref) THEN
    RAISE EXCEPTION 'La referencia % ya existe en la maestra', v_ref;
  END IF;

  v_hist := jsonb_build_object('action', 'crear_referencia_proveedor', 'user_id', _uid, 'timestamp', now());

  INSERT INTO public.inventory_master
    (inventory_id, referencia, material_type, control, descripcion,
     cant_alm_mp, cant_alm_pp, cant_pld, cant_plr, cant_za, cant_prov_d, cant_prov_r, cant_prov_pp, cant_t_mp, cant_total_pp,
     costo_t, origen, creada_por, creada_at, count_history)
  VALUES
    (_inventory_id, v_ref, v_fam::public.material_type,
     CASE WHEN v_fam = 'MP' THEN '🔒' ELSE NULL END,
     NULLIF(btrim(coalesce(_descripcion, '')), ''),
     0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
     0, 'creada_en_conteo', _uid, now(), jsonb_build_array(v_hist));

  PERFORM public.prov__log(v_ref, _uid, 'prov_crear_referencia', NULL, NULL,
    v_hist || jsonb_build_object('inventory_id', _inventory_id, 'familia', v_fam, 'descripcion', NULLIF(btrim(coalesce(_descripcion, '')), '')));
  RETURN v_ref;
END $$;

CREATE OR REPLACE FUNCTION public.prov__resolver_proveedor(_codigo text, _nombre text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.id FROM public.proveedores p
  WHERE (public.prov_norm(_codigo) <> '' AND public.prov_norm(p.codigo_erp) = public.prov_norm(_codigo))
     OR (public.prov_norm(_nombre) <> '' AND (
           public.prov_norm(p.nombre) = public.prov_norm(_nombre)
        OR public.prov_norm(p.codigo_erp) = public.prov_norm(_nombre)
        OR EXISTS (SELECT 1 FROM unnest(p.alias) a WHERE public.prov_norm(a) = public.prov_norm(_nombre))))
  ORDER BY (public.prov_norm(p.codigo_erp) = public.prov_norm(_codigo)) DESC,
           (public.prov_norm(p.nombre) = public.prov_norm(_nombre)) DESC, p.nombre
  LIMIT 1
$$;

-- ---------- Captura ----------
CREATE OR REPLACE FUNCTION public.prov_guardar_conteo(_id uuid, _ronda integer, _cantidad numeric, _observacion text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  r public.prov_inventario%ROWTYPE;
  v_super boolean;
  v_antes jsonb; v_res jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  SELECT * INTO r FROM public.prov_inventario WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Registro de proveedor no encontrado'; END IF;
  IF NOT public.prov_puede_capturar(r.proveedor_id) THEN RAISE EXCEPTION 'No tiene este proveedor asignado'; END IF;
  PERFORM public.prov__exigir_abierto(r.inventory_id);
  IF _ronda IS NULL OR _ronda NOT IN (1, 2, 3) THEN RAISE EXCEPTION 'Ronda inválida'; END IF;
  IF _cantidad IS NOT NULL AND _cantidad < 0 THEN RAISE EXCEPTION 'La cantidad no puede ser negativa'; END IF;

  v_super := public.is_superadmin(v_uid);
  IF NOT v_super THEN
    IF _cantidad IS NULL THEN RAISE EXCEPTION 'La cantidad es obligatoria'; END IF;
    IF r.status IN ('auditado', 'cerrado_forzado') THEN
      RAISE EXCEPTION 'La referencia ya está validada; solo el superadmin puede editar sus conteos';
    END IF;
    IF _ronda = 3 AND r.status <> 'conflicto' THEN
      RAISE EXCEPTION 'El conteo 3 solo se registra cuando el conteo 1 y el conteo 2 no coinciden';
    END IF;
  END IF;

  v_antes := public.prov__estado(_id);

  IF _cantidad IS NULL THEN
    DELETE FROM public.prov_conteos WHERE prov_inventario_id = _id AND ronda = _ronda;
  ELSE
    INSERT INTO public.prov_conteos (prov_inventario_id, ronda, cantidad, registrado_por, observacion)
    VALUES (_id, _ronda, _cantidad, v_uid, NULLIF(btrim(coalesce(_observacion, '')), ''))
    ON CONFLICT (prov_inventario_id, ronda) DO UPDATE
      SET cantidad = EXCLUDED.cantidad, registrado_por = EXCLUDED.registrado_por,
          observacion = COALESCE(EXCLUDED.observacion, public.prov_conteos.observacion);
  END IF;

  v_res := public.prov__validar(_id, v_uid);
  PERFORM public.prov__log(r.referencia, v_uid, 'prov_conteo', _ronda, v_antes, public.prov__estado(_id));
  RETURN v_res;
END $$;

CREATE OR REPLACE FUNCTION public.prov_guardar_sesion(_inventory_id uuid, _proveedor_id uuid, _datos jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); v_id uuid; v_fecha date;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  IF NOT public.prov_puede_capturar(_proveedor_id) THEN RAISE EXCEPTION 'No tiene este proveedor asignado'; END IF;
  PERFORM public.prov__exigir_abierto(_inventory_id);
  v_fecha := NULLIF(_datos->>'fecha_corte', '')::date;
  IF v_fecha IS NULL THEN RAISE EXCEPTION 'La fecha de corte es obligatoria'; END IF;

  INSERT INTO public.prov_sesiones (inventory_id, proveedor_id, fecha_corte, fecha_inventario, hora_inicio, hora_fin,
                                    tipo_inventario, delegado_tercol, delegado_proveedor, archivo_soporte, creado_por)
  VALUES (_inventory_id, _proveedor_id, v_fecha,
          NULLIF(_datos->>'fecha_inventario', '')::date, NULLIF(_datos->>'hora_inicio', '')::time, NULLIF(_datos->>'hora_fin', '')::time,
          NULLIF(btrim(coalesce(_datos->>'tipo_inventario', '')), ''), NULLIF(btrim(coalesce(_datos->>'delegado_tercol', '')), ''),
          NULLIF(btrim(coalesce(_datos->>'delegado_proveedor', '')), ''), NULLIF(_datos->>'archivo_soporte', ''), v_uid)
  ON CONFLICT (inventory_id, proveedor_id, fecha_corte) DO UPDATE
    SET fecha_inventario = COALESCE(EXCLUDED.fecha_inventario, public.prov_sesiones.fecha_inventario),
        hora_inicio = COALESCE(EXCLUDED.hora_inicio, public.prov_sesiones.hora_inicio),
        hora_fin = COALESCE(EXCLUDED.hora_fin, public.prov_sesiones.hora_fin),
        tipo_inventario = COALESCE(EXCLUDED.tipo_inventario, public.prov_sesiones.tipo_inventario),
        delegado_tercol = COALESCE(EXCLUDED.delegado_tercol, public.prov_sesiones.delegado_tercol),
        delegado_proveedor = COALESCE(EXCLUDED.delegado_proveedor, public.prov_sesiones.delegado_proveedor),
        archivo_soporte = COALESCE(EXCLUDED.archivo_soporte, public.prov_sesiones.archivo_soporte)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.prov_agregar_referencia(_inventory_id uuid, _proveedor_id uuid, _referencia text, _um text DEFAULT NULL,
  _familia text DEFAULT NULL, _descripcion text DEFAULT NULL, _confirmar_nueva boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ref text := public.prov_norm(_referencia);
  v_can text; v_tipo public.material_type; v_creada boolean := false; v_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  IF NOT public.prov_puede_capturar(_proveedor_id) THEN RAISE EXCEPTION 'No tiene este proveedor asignado'; END IF;
  PERFORM public.prov__exigir_abierto(_inventory_id);
  IF v_ref = '' THEN RAISE EXCEPTION 'La referencia es obligatoria'; END IF;

  SELECT referencia, material_type INTO v_can, v_tipo FROM public.inventory_master
  WHERE inventory_id = _inventory_id AND upper(referencia) = v_ref ORDER BY (referencia = v_ref) DESC LIMIT 1;

  IF v_can IS NULL THEN
    IF NOT coalesce(_confirmar_nueva, false) THEN
      RETURN jsonb_build_object('estado', 'no_existe', 'referencia', v_ref);
    END IF;
    v_can := public.prov__crear_referencia(_inventory_id, v_ref, _familia, _descripcion, v_uid);
    v_tipo := upper(btrim(_familia))::public.material_type;
    v_creada := true;
  END IF;

  SELECT id INTO v_id FROM public.prov_inventario
  WHERE inventory_id = _inventory_id AND proveedor_id = _proveedor_id AND referencia = v_can;
  IF v_id IS NOT NULL THEN
    RETURN jsonb_build_object('estado', 'ya_existe', 'id', v_id, 'referencia', v_can);
  END IF;

  INSERT INTO public.prov_inventario (inventory_id, proveedor_id, referencia, material_type, um, origen)
  VALUES (_inventory_id, _proveedor_id, v_can, v_tipo, NULLIF(btrim(coalesce(_um, '')), ''), 'app')
  RETURNING id INTO v_id;

  PERFORM public.prov__log(v_can, v_uid, 'prov_agregar_referencia', NULL, NULL,
    public.prov__estado(v_id) || jsonb_build_object('creada', v_creada));
  RETURN jsonb_build_object('estado', 'ok', 'id', v_id, 'referencia', v_can, 'creada', v_creada);
END $$;

CREATE OR REPLACE FUNCTION public.prov_crear_referencia(_inventory_id uuid, _referencia text, _familia text, _descripcion text DEFAULT NULL,
  _confirmar_nueva boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); v_ref text;
BEGIN
  IF v_uid IS NULL OR NOT public.is_superadmin(v_uid) THEN RAISE EXCEPTION 'Solo superadmin'; END IF;
  IF NOT coalesce(_confirmar_nueva, false) THEN RAISE EXCEPTION 'Debe confirmar que es una referencia nueva'; END IF;
  v_ref := public.prov__crear_referencia(_inventory_id, _referencia, _familia, _descripcion, v_uid);
  RETURN jsonb_build_object('estado', 'ok', 'referencia', v_ref, 'creada', true);
END $$;

CREATE OR REPLACE FUNCTION public.prov_captura(_inventory_id uuid, _proveedor_id uuid)
RETURNS TABLE (id uuid, referencia text, descripcion text, material_type text, um text, factor_um numeric,
               status text, audit_round integer, c1 numeric, c2 numeric, c3 numeric, observacion text,
               validado numeric, motivo text, erp_total numeric, origen_ref text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_erp boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  IF NOT public.prov_puede_ver(_proveedor_id) THEN RETURN; END IF;
  v_erp := public.prov_ve_erp(_proveedor_id);
  RETURN QUERY
  SELECT pi.id, pi.referencia, m.descripcion, pi.material_type::text, pi.um, pi.factor_um,
         pi.status, pi.audit_round,
         (SELECT c.cantidad FROM public.prov_conteos c WHERE c.prov_inventario_id = pi.id AND c.ronda = 1),
         (SELECT c.cantidad FROM public.prov_conteos c WHERE c.prov_inventario_id = pi.id AND c.ronda = 2),
         (SELECT c.cantidad FROM public.prov_conteos c WHERE c.prov_inventario_id = pi.id AND c.ronda = 3),
         (SELECT c.observacion FROM public.prov_conteos c WHERE c.prov_inventario_id = pi.id AND c.observacion IS NOT NULL ORDER BY c.ronda DESC LIMIT 1),
         v.cantidad, v.motivo,
         CASE WHEN v_erp THEN pi.erp_total ELSE NULL END,
         m.origen
  FROM public.prov_inventario pi
  LEFT JOIN public.inventory_master m ON m.inventory_id = pi.inventory_id AND m.referencia = pi.referencia
  LEFT JOIN public.prov_validado v ON v.prov_inventario_id = pi.id
  WHERE pi.inventory_id = _inventory_id AND pi.proveedor_id = _proveedor_id
  ORDER BY pi.referencia;
END $$;

-- ---------- Auditoría ----------
CREATE OR REPLACE FUNCTION public.prov_auditoria(_inventory_id uuid)
RETURNS TABLE (id uuid, proveedor_id uuid, proveedor text, codigo_erp text, tipo_proveedor text,
               referencia text, descripcion text, material_type text, um text, factor_um numeric,
               erp_disponible numeric, erp_reservada numeric, erp_total numeric, fecha_corte_erp date,
               costo_u numeric, status text, audit_round integer, origen text, origen_ref text,
               c1 numeric, c2 numeric, c3 numeric, observacion text,
               validado numeric, validado_ronda integer, motivo text, soporte text, soporte_archivo text,
               dif_und numeric, dif_valor numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT pi.id, pi.proveedor_id, p.nombre, p.codigo_erp, p.tipo,
         pi.referencia, m.descripcion, pi.material_type::text, pi.um, pi.factor_um,
         pi.erp_disponible, pi.erp_reservada, pi.erp_total, pi.fecha_corte_erp,
         COALESCE(CASE WHEN pi.material_type = 'MP' THEN m.costo_u_mp ELSE m.costo_u_pp END, 0),
         pi.status, pi.audit_round, pi.origen, m.origen,
         c.c1, c.c2, c.c3, c.obs,
         v.cantidad, v.ronda, v.motivo, v.soporte, v.soporte_archivo,
         CASE WHEN v.cantidad IS NULL THEN NULL ELSE v.cantidad - pi.erp_total END,
         CASE WHEN v.cantidad IS NULL THEN NULL
              ELSE (v.cantidad - pi.erp_total) * COALESCE(CASE WHEN pi.material_type = 'MP' THEN m.costo_u_mp ELSE m.costo_u_pp END, 0) END
  FROM public.prov_inventario pi
  JOIN public.proveedores p ON p.id = pi.proveedor_id
  LEFT JOIN public.inventory_master m ON m.inventory_id = pi.inventory_id AND m.referencia = pi.referencia
  LEFT JOIN public.prov_validado v ON v.prov_inventario_id = pi.id
  LEFT JOIN LATERAL (
    SELECT max(x.cantidad) FILTER (WHERE x.ronda = 1) AS c1, max(x.cantidad) FILTER (WHERE x.ronda = 2) AS c2,
           max(x.cantidad) FILTER (WHERE x.ronda = 3) AS c3,
           (array_agg(x.observacion ORDER BY x.ronda DESC) FILTER (WHERE x.observacion IS NOT NULL))[1] AS obs
    FROM public.prov_conteos x WHERE x.prov_inventario_id = pi.id
  ) c ON true
  WHERE pi.inventory_id = _inventory_id
    AND (public.is_superadmin(auth.uid()) OR public.is_viewer(auth.uid()))
  ORDER BY p.nombre, pi.referencia, pi.id
$$;

CREATE OR REPLACE FUNCTION public.prov_historial(_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v jsonb;
BEGIN
  IF NOT (public.is_superadmin(auth.uid()) OR public.is_viewer(auth.uid())) THEN RAISE EXCEPTION 'Sin permiso'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'fecha', a.created_at, 'accion', a.action_type, 'ronda', a.round_number,
           'usuario', coalesce(pr.full_name, pr.email), 'antes', a.old_data, 'despues', a.new_data)
           ORDER BY a.created_at DESC), '[]'::jsonb)
    INTO v
  FROM public.audit_logs a
  LEFT JOIN public.profiles pr ON pr.id = a.user_id
  WHERE a.action_type LIKE 'prov\_%' AND a.new_data->>'prov_inventario_id' = _id::text;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.prov_revalidar(_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); r public.prov_inventario%ROWTYPE; v_antes jsonb; v_res jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_superadmin(v_uid) THEN RAISE EXCEPTION 'Solo superadmin'; END IF;
  SELECT * INTO r FROM public.prov_inventario WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Registro de proveedor no encontrado'; END IF;
  PERFORM public.prov__exigir_abierto(r.inventory_id);
  v_antes := public.prov__estado(_id);
  v_res := public.prov__validar(_id, v_uid);
  PERFORM public.prov__log(r.referencia, v_uid, 'prov_revalidar', NULL, v_antes, public.prov__estado(_id));
  RETURN v_res;
END $$;

CREATE OR REPLACE FUNCTION public.prov_reabrir(_id uuid, _motivo text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); r public.prov_inventario%ROWTYPE; v_antes jsonb; n1 integer; n2 integer; v_status text; v_round integer;
BEGIN
  IF v_uid IS NULL OR NOT public.is_superadmin(v_uid) THEN RAISE EXCEPTION 'Solo superadmin'; END IF;
  IF coalesce(btrim(_motivo), '') = '' THEN RAISE EXCEPTION 'El motivo es obligatorio'; END IF;
  SELECT * INTO r FROM public.prov_inventario WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Registro de proveedor no encontrado'; END IF;
  PERFORM public.prov__exigir_abierto(r.inventory_id);
  v_antes := public.prov__estado(_id);
  SELECT count(*) FILTER (WHERE ronda = 1), count(*) FILTER (WHERE ronda = 2) INTO n1, n2
  FROM public.prov_conteos WHERE prov_inventario_id = _id;
  IF n1 > 0 AND n2 > 0 THEN v_status := 'conflicto'; v_round := 3;
  ELSIF n1 > 0 THEN v_status := 'pendiente'; v_round := 2;
  ELSE v_status := 'pendiente'; v_round := 1; END IF;
  DELETE FROM public.prov_validado WHERE prov_inventario_id = _id;
  UPDATE public.prov_inventario SET status = v_status, audit_round = v_round WHERE id = _id;
  PERFORM public.prov__log(r.referencia, v_uid, 'prov_reabrir', NULL, v_antes,
    public.prov__estado(_id) || jsonb_build_object('motivo_accion', btrim(_motivo)));
  RETURN jsonb_build_object('status', v_status, 'audit_round', v_round);
END $$;

CREATE OR REPLACE FUNCTION public.prov_validar_manual(_id uuid, _cantidad numeric, _motivo text, _soporte text, _soporte_archivo text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); r public.prov_inventario%ROWTYPE; v_antes jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_superadmin(v_uid) THEN RAISE EXCEPTION 'Solo superadmin'; END IF;
  IF _cantidad IS NULL OR _cantidad < 0 THEN RAISE EXCEPTION 'Cantidad inválida'; END IF;
  IF coalesce(btrim(_motivo), '') = '' THEN RAISE EXCEPTION 'El motivo es obligatorio'; END IF;
  IF coalesce(btrim(_soporte), '') = '' THEN RAISE EXCEPTION 'El soporte es obligatorio'; END IF;
  SELECT * INTO r FROM public.prov_inventario WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Registro de proveedor no encontrado'; END IF;
  PERFORM public.prov__exigir_abierto(r.inventory_id);
  v_antes := public.prov__estado(_id);
  INSERT INTO public.prov_validado (prov_inventario_id, cantidad, ronda, motivo, soporte, soporte_archivo, validado_por)
  VALUES (_id, _cantidad, NULL, 'MANUAL: ' || btrim(_motivo), btrim(_soporte), NULLIF(_soporte_archivo, ''), v_uid)
  ON CONFLICT (prov_inventario_id) DO UPDATE
    SET cantidad = EXCLUDED.cantidad, ronda = NULL, motivo = EXCLUDED.motivo, soporte = EXCLUDED.soporte,
        soporte_archivo = EXCLUDED.soporte_archivo, validado_por = EXCLUDED.validado_por;
  UPDATE public.prov_inventario SET status = 'auditado' WHERE id = _id;
  PERFORM public.prov__log(r.referencia, v_uid, 'prov_validar_manual', NULL, v_antes, public.prov__estado(_id));
  RETURN jsonb_build_object('status', 'auditado', 'cantidad', _cantidad);
END $$;

CREATE OR REPLACE FUNCTION public.prov_cerrar_forzado(_id uuid, _motivo text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); r public.prov_inventario%ROWTYPE; v_antes jsonb; v_c numeric; v_r integer;
BEGIN
  IF v_uid IS NULL OR NOT public.is_superadmin(v_uid) THEN RAISE EXCEPTION 'Solo superadmin'; END IF;
  IF coalesce(btrim(_motivo), '') = '' THEN RAISE EXCEPTION 'El motivo es obligatorio'; END IF;
  SELECT * INTO r FROM public.prov_inventario WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Registro de proveedor no encontrado'; END IF;
  PERFORM public.prov__exigir_abierto(r.inventory_id);
  SELECT cantidad, ronda INTO v_c, v_r FROM public.prov_conteos WHERE prov_inventario_id = _id ORDER BY ronda DESC LIMIT 1;
  IF v_r IS NULL THEN RAISE EXCEPTION 'No hay conteos para cerrar; use Validar manualmente'; END IF;
  v_antes := public.prov__estado(_id);
  INSERT INTO public.prov_validado (prov_inventario_id, cantidad, ronda, motivo, validado_por)
  VALUES (_id, v_c * r.factor_um, v_r, 'CIERRE FORZADO: ' || btrim(_motivo), v_uid)
  ON CONFLICT (prov_inventario_id) DO UPDATE
    SET cantidad = EXCLUDED.cantidad, ronda = EXCLUDED.ronda, motivo = EXCLUDED.motivo, soporte = NULL,
        soporte_archivo = NULL, validado_por = EXCLUDED.validado_por;
  UPDATE public.prov_inventario SET status = 'cerrado_forzado' WHERE id = _id;
  PERFORM public.prov__log(r.referencia, v_uid, 'prov_cerrar_forzado', v_r, v_antes, public.prov__estado(_id));
  RETURN jsonb_build_object('status', 'cerrado_forzado', 'cantidad', v_c * r.factor_um, 'ronda', v_r);
END $$;

-- ---------- Saldos NAGO ----------
CREATE OR REPLACE FUNCTION public.prov_previsualizar_saldos(_inventory_id uuid, _filas jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v jsonb;
BEGIN
  IF NOT public.is_superadmin(auth.uid()) THEN RAISE EXCEPTION 'Solo superadmin'; END IF;
  IF _filas IS NULL OR jsonb_typeof(_filas) <> 'array' THEN RAISE EXCEPTION 'No hay filas para revisar'; END IF;

  WITH f AS (
    SELECT (x->>'fila')::integer AS fila, btrim(coalesce(x->>'codigo', '')) AS codigo, btrim(coalesce(x->>'proveedor', '')) AS proveedor,
           public.prov_norm(x->>'referencia') AS ref,
           coalesce((x->>'disponible')::numeric, 0) AS disp, coalesce((x->>'reservado')::numeric, 0) AS res
    FROM jsonb_array_elements(_filas) x
  ), ex AS (SELECT public.prov_norm(nombre) AS k FROM public.prov_excluidos),
  mm AS (SELECT DISTINCT public.prov_norm(referencia) AS k FROM public.inventory_master WHERE inventory_id = _inventory_id),
  g AS (
    SELECT f.*, (public.prov_norm(f.codigo) IN (SELECT k FROM ex) OR public.prov_norm(f.proveedor) IN (SELECT k FROM ex)) AS excluida,
           (f.codigo = '' OR f.ref = '') AS invalida,
           EXISTS (SELECT 1 FROM mm WHERE mm.k = f.ref) AS en_maestra
    FROM f
  ), ok AS (SELECT * FROM g WHERE NOT excluida AND NOT invalida)
  SELECT jsonb_build_object(
    'total_filas', (SELECT count(*) FROM g),
    'excluidas', (SELECT count(*) FROM g WHERE excluida),
    'excluidos_detalle', (SELECT coalesce(jsonb_agg(jsonb_build_object('proveedor', proveedor, 'filas', n) ORDER BY proveedor), '[]'::jsonb)
                          FROM (SELECT coalesce(nullif(proveedor, ''), codigo) AS proveedor, count(*) AS n FROM g WHERE excluida GROUP BY 1) e),
    'invalidas', (SELECT coalesce(jsonb_agg(fila ORDER BY fila), '[]'::jsonb) FROM g WHERE invalida AND NOT excluida),
    'en_cero', (SELECT count(*) FROM ok WHERE disp + res = 0),
    'sin_maestra_total', (SELECT count(*) FROM ok WHERE NOT en_maestra),
    'sin_maestra', (SELECT coalesce(jsonb_agg(jsonb_build_object('fila', fila, 'referencia', ref, 'proveedor', proveedor, 'total', disp + res) ORDER BY fila), '[]'::jsonb)
                    FROM (SELECT * FROM ok WHERE NOT en_maestra ORDER BY fila LIMIT 500) s),
    'aplicables', (SELECT count(*) FROM (SELECT DISTINCT public.prov_norm(codigo), ref FROM ok WHERE en_maestra) a),
    'repetidas', (SELECT count(*) FROM (SELECT 1 FROM ok GROUP BY public.prov_norm(codigo), ref HAVING count(*) > 1) d),
    'proveedores', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                        'codigo', codigo, 'nombre', nombre, 'nuevo', nuevo, 'referencias', refs, 'sin_maestra', sin_m,
                        'disponible', disp, 'reservado', res, 'total', disp + res) ORDER BY nombre), '[]'::jsonb)
                    FROM (SELECT max(o.codigo) AS codigo, max(o.proveedor) AS nombre,
                                 NOT EXISTS (SELECT 1 FROM public.proveedores p WHERE public.prov_norm(p.codigo_erp) = public.prov_norm(max(o.codigo))) AS nuevo,
                                 count(DISTINCT o.ref) FILTER (WHERE o.en_maestra) AS refs,
                                 count(*) FILTER (WHERE NOT o.en_maestra) AS sin_m,
                                 coalesce(sum(o.disp) FILTER (WHERE o.en_maestra), 0) AS disp,
                                 coalesce(sum(o.res) FILTER (WHERE o.en_maestra), 0) AS res
                          FROM ok o GROUP BY public.prov_norm(o.codigo)) pv)
  ) INTO v;
  RETURN v;
END $$;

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
    INSERT INTO public.prov_inventario (inventory_id, proveedor_id, referencia, material_type, erp_disponible, erp_reservada, fecha_corte_erp, origen)
    SELECT _inventory_id, p.id, m.referencia, m.material_type, s.disp, s.res, _fecha_corte, 'app'
    FROM _prov_saldos s
    JOIN public.proveedores p ON public.prov_norm(p.codigo_erp) = s.cod_k
    JOIN LATERAL (SELECT im.referencia, im.material_type FROM public.inventory_master im
                  WHERE im.inventory_id = _inventory_id AND public.prov_norm(im.referencia) = s.ref
                  ORDER BY im.referencia LIMIT 1) m ON true
    WHERE (s.disp + s.res) <> 0
       OR EXISTS (SELECT 1 FROM public.prov_inventario e WHERE e.inventory_id = _inventory_id AND e.proveedor_id = p.id AND e.referencia = m.referencia)
    ON CONFLICT (inventory_id, proveedor_id, referencia) DO UPDATE
      SET erp_disponible = EXCLUDED.erp_disponible, erp_reservada = EXCLUDED.erp_reservada, fecha_corte_erp = EXCLUDED.fecha_corte_erp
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

CREATE OR REPLACE FUNCTION public.prov_control_maestra(_inventory_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v jsonb;
BEGIN
  IF NOT (public.is_superadmin(auth.uid()) OR public.is_viewer(auth.uid())) THEN RAISE EXCEPTION 'Sin permiso'; END IF;
  WITH ma AS (
    SELECT m.referencia, m.material_type::text AS familia,
           CASE WHEN m.material_type = 'MP' THEN coalesce(m.cant_prov_d, 0) + coalesce(m.cant_prov_r, 0)
                WHEN m.material_type = 'PP' THEN coalesce(m.cant_prov_pp, 0) ELSE 0 END AS maestra
    FROM public.inventory_master m WHERE m.inventory_id = _inventory_id
  ), zo AS (
    SELECT referencia, sum(erp_total) AS zona FROM public.prov_inventario WHERE inventory_id = _inventory_id GROUP BY referencia
  ), j AS (
    SELECT coalesce(ma.referencia, zo.referencia) AS referencia, ma.familia,
           coalesce(ma.maestra, 0) AS maestra, coalesce(zo.zona, 0) AS zona
    FROM ma FULL JOIN zo ON zo.referencia = ma.referencia
  )
  SELECT jsonb_build_object(
    'referencias_maestra', (SELECT count(*) FROM j WHERE maestra <> 0),
    'referencias_zona', (SELECT count(*) FROM j WHERE zona <> 0),
    'total_maestra', (SELECT coalesce(sum(maestra), 0) FROM j),
    'total_zona', (SELECT coalesce(sum(zona), 0) FROM j),
    'diferencias_total', (SELECT count(*) FROM j WHERE round(maestra, 4) <> round(zona, 4)),
    'diferencias', (SELECT coalesce(jsonb_agg(jsonb_build_object('referencia', referencia, 'familia', familia,
                        'maestra', maestra, 'zona', zona, 'diferencia', zona - maestra) ORDER BY referencia), '[]'::jsonb)
                    FROM (SELECT * FROM j WHERE round(maestra, 4) <> round(zona, 4) ORDER BY referencia LIMIT 2000) d)
  ) INTO v;
  RETURN v;
END $$;

-- ---------- Conteos ----------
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
      'tiene_conteos', EXISTS (SELECT 1 FROM public.prov_conteos c WHERE c.prov_inventario_id = pi.id)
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

CREATE OR REPLACE FUNCTION public.prov_importar_conteos(_inventory_id uuid, _filas jsonb, _sesiones jsonb DEFAULT '[]'::jsonb,
  _historica boolean DEFAULT false, _alias jsonb DEFAULT '[]'::jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_status text;
  f jsonb; s jsonb;
  v_pid uuid; v_ref text; v_tipo public.material_type; v_id uuid;
  c1 numeric; c2 numeric; c3 numeric; v_factor numeric; v_disp numeric; v_res numeric; v_obs text; v_um text; v_fecha date;
  v_ult integer; v_final numeric; v_val jsonb;
  n_total integer := 0; n_aud integer := 0; n_conf integer := 0; n_pend integer := 0; n_na integer := 0;
  v_dup text; v_estado text;
BEGIN
  IF v_uid IS NULL OR NOT public.is_superadmin(v_uid) THEN RAISE EXCEPTION 'Solo superadmin'; END IF;
  SELECT status INTO v_status FROM public.inventories WHERE id = _inventory_id;
  IF v_status IS NULL THEN RAISE EXCEPTION 'Inventario no encontrado'; END IF;
  IF v_status <> 'abierto' AND NOT coalesce(_historica, false) THEN
    RAISE EXCEPTION 'El inventario está cerrado: solo se permite la carga histórica';
  END IF;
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

    INSERT INTO public.prov_inventario (inventory_id, proveedor_id, referencia, material_type, um, erp_disponible, erp_reservada,
                                        fecha_corte_erp, factor_um, origen)
    VALUES (_inventory_id, v_pid, v_ref, v_tipo, v_um, coalesce(v_disp, 0), coalesce(v_res, 0), v_fecha, v_factor, 'importado')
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

    n_total := n_total + 1;
    IF v_estado = 'auditado' THEN n_aud := n_aud + 1;
    ELSIF v_estado = 'conflicto' THEN n_conf := n_conf + 1;
    ELSIF v_estado = 'n/a' THEN n_na := n_na + 1;
    ELSE n_pend := n_pend + 1; END IF;
  END LOOP;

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
                       'auditadas', n_aud, 'conflictos', n_conf, 'pendientes', n_pend, 'na', n_na));
  RETURN jsonb_build_object('filas', n_total, 'auditadas', n_aud, 'conflictos', n_conf, 'pendientes', n_pend, 'na', n_na);
END $$;

-- ---------- Permisos de ejecución ----------
DO $$
DECLARE fn record;
BEGIN
  FOR fn IN SELECT p.oid::regprocedure AS sig, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname LIKE 'prov\_%' LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', fn.sig);
    IF fn.proname LIKE 'prov\_\_%' THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated', fn.sig);
    ELSE
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', fn.sig);
    END IF;
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn.sig);
  END LOOP;
END $$;

-- ---------- Archivos de soporte ----------
CREATE POLICY "prov soportes ver" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'prov-soportes' AND (public.is_superadmin(auth.uid()) OR public.is_viewer(auth.uid()) OR public.prov_puede_capturar_ruta(name)));
CREATE POLICY "prov soportes subir" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'prov-soportes' AND (public.is_superadmin(auth.uid()) OR public.prov_puede_capturar_ruta(name)));
