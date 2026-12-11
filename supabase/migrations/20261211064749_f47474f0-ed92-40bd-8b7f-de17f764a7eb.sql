-- =========================================================
-- 1) Unicidad: referencia + bodega de auditoría + bodega física
-- =========================================================
CREATE OR REPLACE FUNCTION public.locations_unicidad()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_bod text;
  v_nom text;
  e record;
BEGIN
  IF current_setting('app.skip_unicidad', true) = '1' THEN RETURN NEW; END IF;
  IF NOT COALESCE(NEW.activo, true) THEN RETURN NEW; END IF;

  IF TG_OP = 'UPDATE' AND OLD.activo
     AND OLD.inventory_id = NEW.inventory_id
     AND OLD.master_reference = NEW.master_reference
     AND OLD.location_name IS NOT DISTINCT FROM NEW.location_name
     AND OLD.assigned_admin_id IS NOT DISTINCT FROM NEW.assigned_admin_id THEN
    RETURN NEW;
  END IF;

  v_nom := lower(public.normalize_location_name(NULLIF(btrim(NEW.location_name), '')));
  IF v_nom IS NULL OR v_nom = '' OR v_nom = 'ajuste de cierre' THEN RETURN NEW; END IF;

  v_bod := public.location_bodega(NEW.assigned_admin_id);
  IF v_bod IS NULL THEN RETURN NEW; END IF;

  IF TG_OP = 'UPDATE' AND OLD.activo
     AND OLD.inventory_id = NEW.inventory_id
     AND OLD.master_reference = NEW.master_reference
     AND lower(public.normalize_location_name(NULLIF(btrim(OLD.location_name), ''))) IS NOT DISTINCT FROM v_nom
     AND public.location_bodega(OLD.assigned_admin_id) IS NOT DISTINCT FROM v_bod THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.inventory_id::text || '|' || NEW.master_reference || '|' || v_bod || '|' || v_nom, 0));

  SELECT l.id, public.normalize_location_name(l.location_name) AS nombre, l.punto_referencia,
         COALESCE(p.full_name, p.email) AS lider
  INTO e
  FROM public.locations l
  LEFT JOIN public.profiles p ON p.id = l.assigned_supervisor_id
  WHERE l.inventory_id = NEW.inventory_id
    AND l.master_reference = NEW.master_reference
    AND l.activo
    AND l.id <> NEW.id
    AND lower(public.normalize_location_name(NULLIF(btrim(l.location_name), ''))) = v_nom
    AND public.location_bodega(l.assigned_admin_id) = v_bod
  ORDER BY l.created_at, l.id
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION '% ya está registrada en % de % (punto %, líder %). Registre el conteo en esa ubicación.',
      NEW.master_reference, e.nombre,
      CASE WHEN v_bod = 'almacen' THEN 'Almacén' ELSE 'Planta' END,
      COALESCE(NULLIF(btrim(e.punto_referencia), ''), 'sin punto'),
      COALESCE(e.lider, 'sin líder')
      USING ERRCODE = 'unique_violation';
  END IF;

  RETURN NEW;
END
$function$;

DROP TRIGGER IF EXISTS trg_locations_zz_unicidad ON public.locations;
CREATE TRIGGER trg_locations_zz_unicidad
BEFORE INSERT OR UPDATE ON public.locations
FOR EACH ROW EXECUTE FUNCTION public.locations_unicidad();

-- =========================================================
-- 2) Consulta de ubicación existente (formularios)
-- =========================================================
CREATE OR REPLACE FUNCTION public.buscar_ubicacion_existente(_inventory_id uuid, _referencia text, _bodega text, _location_name text, _round integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  m record;
  e record;
  v_bod text;
  v_nom text;
  v_bucket_round integer;
  v_round integer;
  v_qty numeric;
  v_has boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;

  SELECT material_type, control, audit_round_alm, audit_round_pl INTO m
  FROM public.inventory_master WHERE inventory_id = _inventory_id AND referencia = _referencia;
  IF NOT FOUND THEN RETURN NULL; END IF;

  v_bod := CASE WHEN m.material_type = 'PP'
                THEN CASE WHEN m.control IS NULL THEN 'planta' ELSE 'almacen' END
                ELSE lower(COALESCE(_bodega, '')) END;
  IF v_bod NOT IN ('almacen', 'planta') THEN RETURN NULL; END IF;

  v_nom := lower(public.normalize_location_name(NULLIF(btrim(_location_name), '')));

  SELECT l.id, public.normalize_location_name(l.location_name) AS nombre, l.punto_referencia,
         l.validated_at_round, COALESCE(p.full_name, p.email) AS lider
  INTO e
  FROM public.locations l
  LEFT JOIN public.profiles p ON p.id = l.assigned_supervisor_id
  WHERE l.inventory_id = _inventory_id
    AND l.master_reference = _referencia
    AND l.activo
    AND public.location_bodega(l.assigned_admin_id) = v_bod
    AND lower(public.normalize_location_name(NULLIF(btrim(l.location_name), ''))) IS NOT DISTINCT FROM v_nom
    AND lower(btrim(COALESCE(l.location_name, ''))) <> 'ajuste de cierre'
  ORDER BY l.created_at, l.id
  LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;

  v_bucket_round := GREATEST(COALESCE(CASE WHEN v_bod = 'almacen' THEN m.audit_round_alm ELSE m.audit_round_pl END, 1), 1);
  v_round := CASE WHEN v_bucket_round = 1 AND _round IN (1, 2) THEN _round ELSE v_bucket_round END;

  SELECT quantity_counted INTO v_qty FROM public.inventory_counts WHERE location_id = e.id AND audit_round = v_round;
  v_has := FOUND;

  RETURN jsonb_build_object(
    'location_id', e.id,
    'location_name', e.nombre,
    'punto_referencia', e.punto_referencia,
    'lider', e.lider,
    'bodega', v_bod,
    'ronda', v_round,
    'tiene_conteo', v_has,
    'cantidad_ronda', v_qty,
    'validada', e.validated_at_round IS NOT NULL
  );
END
$function$;

-- =========================================================
-- 3) Registrar el conteo en la ubicación existente
-- =========================================================
CREATE OR REPLACE FUNCTION public.registrar_conteo_en_existente(_location_id uuid, _cantidad numeric, _round integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  l public.locations%ROWTYPE;
  m record;
  v_bod text;
  v_status text;
  v_bucket_round integer;
  v_round integer;
  v_val jsonb;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (
       SELECT 1 FROM public.user_roles
       WHERE user_id = v_uid AND role IN ('superadmin','admin','admin_mp','admin_pp','supervisor')) THEN
    RAISE EXCEPTION 'No tiene permiso para registrar conteos';
  END IF;
  IF _cantidad IS NULL OR _cantidad < 0 THEN RAISE EXCEPTION 'Cantidad inválida'; END IF;

  SELECT * INTO l FROM public.locations WHERE id = _location_id FOR UPDATE;
  IF NOT FOUND OR NOT l.activo THEN RAISE EXCEPTION 'La ubicación no existe o está inactiva'; END IF;

  SELECT status INTO v_status FROM public.inventories WHERE id = l.inventory_id;
  IF v_status IS DISTINCT FROM 'abierto' THEN RAISE EXCEPTION 'El inventario está cerrado'; END IF;

  IF l.validated_at_round IS NOT NULL THEN
    RAISE EXCEPTION 'La ubicación ya fue validada: no se pueden guardar nuevos conteos sobre una referencia cerrada';
  END IF;

  v_bod := public.location_bodega(l.assigned_admin_id);
  SELECT audit_round_alm, audit_round_pl INTO m FROM public.inventory_master
  WHERE inventory_id = l.inventory_id AND referencia = l.master_reference;
  v_bucket_round := GREATEST(COALESCE(CASE WHEN v_bod = 'almacen' THEN m.audit_round_alm ELSE m.audit_round_pl END, 1), 1);
  v_round := CASE WHEN v_bucket_round = 1 AND _round IN (1, 2) THEN _round ELSE v_bucket_round END;

  IF EXISTS (SELECT 1 FROM public.inventory_counts WHERE location_id = l.id AND audit_round = v_round) THEN
    RAISE EXCEPTION 'Esa ubicación ya tiene conteo % registrado', v_round;
  END IF;

  INSERT INTO public.inventory_counts (location_id, supervisor_id, audit_round, quantity_counted, inventory_id)
  VALUES (l.id, v_uid, v_round, _cantidad, l.inventory_id);

  BEGIN
    v_val := public.validate_and_close_round(l.master_reference, v_uid, l.inventory_id);
  EXCEPTION WHEN OTHERS THEN
    v_val := jsonb_build_object('error', SQLERRM);
  END;

  RETURN jsonb_build_object('location_id', l.id, 'ronda', v_round, 'validacion', v_val);
END
$function$;

-- =========================================================
-- 4) Lotes de depuración
-- =========================================================
CREATE TABLE public.depuracion_ubicaciones_lotes (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  inventory_id uuid NOT NULL REFERENCES public.inventories(id) ON DELETE RESTRICT,
  total_grupos integer NOT NULL DEFAULT 0,
  ubicaciones_desactivadas integer NOT NULL DEFAULT 0,
  estado text NOT NULL DEFAULT 'aplicado',
  creado_por uuid NOT NULL,
  revertido_por uuid,
  revertido_at timestamptz,
  motivo_reversion text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX depuracion_ubicaciones_lotes_inventory_idx ON public.depuracion_ubicaciones_lotes (inventory_id, created_at DESC);
GRANT SELECT ON public.depuracion_ubicaciones_lotes TO authenticated;
GRANT ALL ON public.depuracion_ubicaciones_lotes TO service_role;
ALTER TABLE public.depuracion_ubicaciones_lotes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "depuracion_lotes_read" ON public.depuracion_ubicaciones_lotes
  FOR SELECT TO authenticated USING (public.is_superadmin(auth.uid()));
CREATE TRIGGER update_depuracion_ubicaciones_lotes_updated_at
BEFORE UPDATE ON public.depuracion_ubicaciones_lotes
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.depuracion_ubicaciones (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  lote_id uuid NOT NULL REFERENCES public.depuracion_ubicaciones_lotes(id) ON DELETE RESTRICT,
  inventory_id uuid NOT NULL REFERENCES public.inventories(id) ON DELETE RESTRICT,
  orden integer NOT NULL,
  clave text NOT NULL,
  referencia text NOT NULL,
  bodega text NOT NULL,
  location_name text,
  decision text NOT NULL,
  ganadora_id uuid NOT NULL,
  ubicaciones uuid[] NOT NULL,
  estado_anterior text,
  total_antes numeric NOT NULL DEFAULT 0,
  total_despues numeric NOT NULL DEFAULT 0,
  impacto_unidades numeric NOT NULL DEFAULT 0,
  costo_u numeric NOT NULL DEFAULT 0,
  impacto_valor numeric NOT NULL DEFAULT 0,
  snapshot_anterior jsonb NOT NULL,
  snapshot_posterior jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX depuracion_ubicaciones_lote_idx ON public.depuracion_ubicaciones (lote_id, orden);
CREATE INDEX depuracion_ubicaciones_inventory_idx ON public.depuracion_ubicaciones (inventory_id, referencia);
GRANT SELECT ON public.depuracion_ubicaciones TO authenticated;
GRANT ALL ON public.depuracion_ubicaciones TO service_role;
ALTER TABLE public.depuracion_ubicaciones ENABLE ROW LEVEL SECURITY;
CREATE POLICY "depuracion_detalle_read" ON public.depuracion_ubicaciones
  FOR SELECT TO authenticated USING (public.is_superadmin(auth.uid()));
CREATE TRIGGER update_depuracion_ubicaciones_updated_at
BEFORE UPDATE ON public.depuracion_ubicaciones
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- =========================================================
-- 5) Foto del estado de un grupo
-- =========================================================
CREATE OR REPLACE FUNCTION public.depuracion_snapshot(_inv uuid, _ref text, _bod text, _ids uuid[])
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    'estado', CASE WHEN _bod = 'almacen' THEN m.status_alm ELSE m.status_pl END,
    'ronda', CASE WHEN _bod = 'almacen' THEN m.audit_round_alm ELSE m.audit_round_pl END,
    'ubicaciones', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'location_id', l.id,
        'location', to_jsonb(l) - 'updated_at',
        'validated', (SELECT to_jsonb(v) - 'updated_at' FROM public.validated_counts v WHERE v.inventory_id = _inv AND v.location_id = l.id),
        'counts', COALESCE((SELECT jsonb_agg(to_jsonb(c) - 'updated_at' ORDER BY c.audit_round, c.id) FROM public.inventory_counts c WHERE c.location_id = l.id), '[]'::jsonb)
      ) ORDER BY l.id)
      FROM public.locations l WHERE l.id = ANY(_ids)), '[]'::jsonb))
  FROM public.inventory_master m
  WHERE m.inventory_id = _inv AND m.referencia = _ref
$function$;

-- =========================================================
-- 6) Base del reporte: una fila por ubicación duplicada
-- =========================================================
CREATE OR REPLACE FUNCTION public.ubicaciones_duplicadas_base(_inventory_id uuid)
RETURNS TABLE(
  clave text, referencia text, bodega text, familia public.material_type, location_name text,
  estado text, ronda integer, ajuste_vigente boolean, costo_u numeric,
  location_id uuid, created_at timestamptz, punto_referencia text, lider text,
  c1 numeric, c2 numeric, c3 numeric, c4 numeric, c5 numeric,
  validado numeric, validado_ronda integer, n_conteos integer, total_conteos numeric,
  cantidad_vigente numeric, es_ganadora boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH adm AS (
    SELECT a.id, public.location_bodega(a.id) AS bod
    FROM (SELECT DISTINCT lo.assigned_admin_id AS id FROM public.locations lo
          WHERE lo.inventory_id = _inventory_id AND lo.assigned_admin_id IS NOT NULL) a
  ),
  act AS (
    SELECT lo.id, lo.master_reference, lo.created_at, lo.punto_referencia, lo.assigned_supervisor_id,
           adm.bod, public.normalize_location_name(lo.location_name) AS nombre,
           lower(public.normalize_location_name(lo.location_name)) AS nn
    FROM public.locations lo
    JOIN adm ON adm.id = lo.assigned_admin_id
    WHERE lo.inventory_id = _inventory_id AND lo.activo AND adm.bod IS NOT NULL
      AND lo.location_name IS NOT NULL AND btrim(lo.location_name) <> ''
      AND lower(btrim(lo.location_name)) <> 'ajuste de cierre'
  ),
  k AS (
    SELECT act.master_reference, act.bod, act.nn FROM act GROUP BY 1, 2, 3 HAVING count(*) > 1
  ),
  d AS (
    SELECT act.*, cn.c1, cn.c2, cn.c3, cn.c4, cn.c5, cn.n, cn.tot, cn.ultimo
    FROM act
    JOIN k ON k.master_reference = act.master_reference AND k.bod = act.bod AND k.nn = act.nn
    LEFT JOIN LATERAL (
      SELECT max(ic.quantity_counted) FILTER (WHERE ic.audit_round = 1) AS c1,
             max(ic.quantity_counted) FILTER (WHERE ic.audit_round = 2) AS c2,
             max(ic.quantity_counted) FILTER (WHERE ic.audit_round = 3) AS c3,
             max(ic.quantity_counted) FILTER (WHERE ic.audit_round = 4) AS c4,
             max(ic.quantity_counted) FILTER (WHERE ic.audit_round = 5) AS c5,
             count(*)::integer AS n,
             COALESCE(sum(ic.quantity_counted), 0) AS tot,
             (array_agg(ic.quantity_counted ORDER BY ic.audit_round DESC))[1] AS ultimo
      FROM public.inventory_counts ic WHERE ic.location_id = act.id
    ) cn ON true
  ),
  w AS (
    SELECT d.*,
           first_value(d.n) OVER (PARTITION BY d.master_reference, d.bod, d.nn ORDER BY d.created_at, d.id) AS n_first,
           max(d.n) OVER (PARTITION BY d.master_reference, d.bod, d.nn) AS n_max
    FROM d
  ),
  r AS (
    SELECT w.*,
           row_number() OVER (
             PARTITION BY w.master_reference, w.bod, w.nn
             ORDER BY CASE WHEN w.n_first = 0 AND w.n_max > 0 THEN -w.n ELSE 0 END,
                      CASE WHEN w.n_first = 0 AND w.n_max > 0 THEN -w.tot ELSE 0 END,
                      w.created_at, w.id) AS rk
    FROM w
  )
  SELECT r.master_reference || '|' || r.bod || '|' || r.nn,
         r.master_reference, r.bod, m.material_type, r.nombre,
         CASE WHEN r.bod = 'almacen' THEN m.status_alm ELSE m.status_pl END,
         CASE WHEN r.bod = 'almacen' THEN m.audit_round_alm ELSE m.audit_round_pl END,
         EXISTS (SELECT 1 FROM public.ajustes_cierre a
                 JOIN public.ajustes_cierre_lotes lo ON lo.id = a.lote_id
                 WHERE a.inventory_id = _inventory_id AND a.referencia = r.master_reference AND lo.estado = 'aplicado'),
         COALESCE(CASE WHEN m.material_type = 'MP' THEN m.costo_u_mp ELSE m.costo_u_pp END, 0),
         r.id, r.created_at, r.punto_referencia, COALESCE(p.full_name, p.email),
         r.c1, r.c2, r.c3, r.c4, r.c5,
         vc.validated_quantity, vc.audit_round, r.n, r.tot,
         COALESCE(vc.validated_quantity, r.ultimo, 0),
         r.rk = 1
  FROM r
  JOIN public.inventory_master m ON m.inventory_id = _inventory_id AND m.referencia = r.master_reference
  LEFT JOIN public.validated_counts vc ON vc.inventory_id = _inventory_id AND vc.location_id = r.id
  LEFT JOIN public.profiles p ON p.id = r.assigned_supervisor_id
$function$;

-- =========================================================
-- 7) Reporte (solo lectura, superadmin)
-- =========================================================
CREATE OR REPLACE FUNCTION public.reporte_ubicaciones_duplicadas(_inventory_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_grupos jsonb;
  v_pt jsonb;
BEGIN
  IF NOT public.is_superadmin(auth.uid()) THEN RAISE EXCEPTION 'Solo superadmin'; END IF;

  SELECT COALESCE(jsonb_agg(s.g ORDER BY s.bodega, s.referencia, s.clave), '[]'::jsonb) INTO v_grupos
  FROM (
    SELECT b.clave, b.referencia, b.bodega,
           jsonb_build_object(
             'clave', b.clave, 'referencia', b.referencia, 'bodega', b.bodega, 'familia', b.familia,
             'location_name', min(b.location_name), 'estado', b.estado, 'ronda', b.ronda,
             'ajuste_vigente', b.ajuste_vigente, 'costo_u', b.costo_u,
             'ganadora_id', (array_agg(b.location_id) FILTER (WHERE b.es_ganadora))[1],
             'ubicaciones', jsonb_agg(jsonb_build_object(
               'id', b.location_id, 'created_at', b.created_at, 'punto_referencia', b.punto_referencia,
               'lider', b.lider, 'c1', b.c1, 'c2', b.c2, 'c3', b.c3, 'c4', b.c4, 'c5', b.c5,
               'validado', b.validado, 'validado_ronda', b.validado_ronda, 'activo', true,
               'n_conteos', b.n_conteos, 'total_conteos', b.total_conteos,
               'cantidad_vigente', b.cantidad_vigente, 'es_ganadora', b.es_ganadora
             ) ORDER BY b.created_at, b.location_id)
           ) AS g
    FROM public.ubicaciones_duplicadas_base(_inventory_id) b
    GROUP BY b.clave, b.referencia, b.bodega, b.familia, b.estado, b.ronda, b.ajuste_vigente, b.costo_u
  ) s;

  SELECT COALESCE(jsonb_agg(s.g ORDER BY s.referencia, s.piso, s.ubic), '[]'::jsonb) INTO v_pt
  FROM (
    SELECT pl.referencia, pl.piso, COALESCE(pl.ubic, '') AS ubic,
           jsonb_build_object(
             'referencia', pl.referencia, 'piso', pl.piso, 'ubic', COALESCE(pl.ubic, ''),
             'ubicaciones', jsonb_agg(jsonb_build_object(
               'id', pl.id, 'created_at', pl.created_at, 'prodc', pl.prodc, 'linea', pl.linea,
               'lider', COALESCE(pr.full_name, pr.email),
               'c1', (SELECT c.quantity_counted FROM public.pt_counts c WHERE c.location_id = pl.id AND c.audit_round = 1),
               'c2', (SELECT c.quantity_counted FROM public.pt_counts c WHERE c.location_id = pl.id AND c.audit_round = 2),
               'c3', (SELECT c.quantity_counted FROM public.pt_counts c WHERE c.location_id = pl.id AND c.audit_round = 3),
               'c4', (SELECT c.quantity_counted FROM public.pt_counts c WHERE c.location_id = pl.id AND c.audit_round = 4),
               'validado', pl.validated_quantity
             ) ORDER BY pl.created_at, pl.id)
           ) AS g
    FROM public.pt_locations pl
    LEFT JOIN public.profiles pr ON pr.id = pl.assigned_supervisor_id
    WHERE pl.inventory_id = _inventory_id AND pl.activo
    GROUP BY pl.referencia, pl.piso, COALESCE(pl.ubic, '')
    HAVING count(*) > 1
  ) s;

  RETURN jsonb_build_object('grupos', v_grupos, 'pt', v_pt);
END
$function$;

-- =========================================================
-- 8) Depurar (transaccional, reversible)
-- =========================================================
CREATE OR REPLACE FUNCTION public.depurar_ubicaciones_duplicadas(_inventory_id uuid, _decisiones jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_status text;
  v_user text;
  v_all jsonb;
  d jsonb;
  g jsonb;
  v_clave text;
  v_dec text;
  v_win uuid;
  v_ids uuid[];
  v_cur uuid[];
  v_losers uuid[];
  v_done text[] := ARRAY[]::text[];
  v_ref text;
  v_bod text;
  v_estado text;
  v_audited boolean;
  v_costo numeric;
  v_sum_losers numeric;
  v_lote uuid;
  v_ant jsonb;
  v_tot_antes numeric;
  v_imp numeric;
  v_orden integer := 0;
  v_des integer := 0;
  r integer;
  v_c integer;
  v_q numeric;
  v_vq numeric;
  v_vr integer;
  v_hist jsonb;
  v_res jsonb;
  v_reval jsonb := '[]'::jsonb;
  v_cambios jsonb;
  x record;
BEGIN
  IF NOT public.is_superadmin(v_uid) THEN RAISE EXCEPTION 'Solo superadmin'; END IF;
  IF _decisiones IS NULL OR jsonb_typeof(_decisiones) <> 'array' OR jsonb_array_length(_decisiones) = 0 THEN
    RAISE EXCEPTION 'No hay grupos seleccionados';
  END IF;

  SELECT status INTO v_status FROM public.inventories WHERE id = _inventory_id FOR UPDATE;
  IF v_status IS DISTINCT FROM 'abierto' THEN RAISE EXCEPTION 'El inventario está cerrado'; END IF;

  SELECT COALESCE(full_name, email, v_uid::text) INTO v_user FROM public.profiles WHERE id = v_uid;
  v_user := COALESCE(v_user, v_uid::text);

  SELECT COALESCE(jsonb_agg(to_jsonb(b)), '[]'::jsonb) INTO v_all FROM public.ubicaciones_duplicadas_base(_inventory_id) b;

  INSERT INTO public.depuracion_ubicaciones_lotes (inventory_id, creado_por) VALUES (_inventory_id, v_uid) RETURNING id INTO v_lote;

  FOR d IN SELECT value FROM jsonb_array_elements(_decisiones) ORDER BY value->>'clave' LOOP
    v_clave := d->>'clave';
    v_dec := d->>'decision';
    v_win := (d->>'ganadora_id')::uuid;

    IF v_clave = ANY(v_done) THEN RAISE EXCEPTION 'El grupo % está repetido en la selección', v_clave; END IF;
    v_done := v_done || v_clave;

    IF v_dec IS NULL OR v_dec NOT IN ('desactivar', 'fusionar') THEN
      RAISE EXCEPTION 'Decisión inválida para %', v_clave;
    END IF;

    SELECT jsonb_agg(e.value) INTO g FROM jsonb_array_elements(v_all) e WHERE e.value->>'clave' = v_clave;
    IF g IS NULL THEN RAISE EXCEPTION '% ya no está duplicada; actualice el reporte', v_clave; END IF;

    v_ids := ARRAY(SELECT t::uuid FROM jsonb_array_elements_text(d->'ubicaciones') t ORDER BY 1);
    v_cur := ARRAY(SELECT (e.value->>'location_id')::uuid FROM jsonb_array_elements(g) e ORDER BY 1);
    IF v_cur <> v_ids
       OR v_win IS DISTINCT FROM (SELECT (e.value->>'location_id')::uuid FROM jsonb_array_elements(g) e WHERE (e.value->>'es_ganadora')::boolean LIMIT 1) THEN
      RAISE EXCEPTION '% cambió desde que se cargó el reporte; actualícelo y vuelva a intentar', v_clave;
    END IF;

    v_ref := g->0->>'referencia';
    v_bod := g->0->>'bodega';
    v_estado := g->0->>'estado';
    v_costo := COALESCE((g->0->>'costo_u')::numeric, 0);
    v_audited := v_estado IN ('auditado', 'cerrado_forzado');

    IF (g->0->>'ajuste_vigente')::boolean THEN
      RAISE EXCEPTION '% tiene un ajuste de cierre vigente: requiere revisión manual', v_ref;
    END IF;

    v_losers := array_remove(v_cur, v_win);
    SELECT COALESCE(sum((e.value->>'cantidad_vigente')::numeric), 0) INTO v_sum_losers
    FROM jsonb_array_elements(g) e WHERE (e.value->>'location_id')::uuid <> v_win;

    IF v_audited AND v_dec = 'desactivar' AND v_sum_losers <> 0 THEN
      RAISE EXCEPTION '% (%) está auditada y desactivar cambiaría su cantidad a montar: requiere revisión manual', v_ref, v_bod;
    END IF;
    IF NOT v_audited AND v_dec = 'fusionar' THEN
      RAISE EXCEPTION '% (%) aún no está auditada: fusionar requiere revisión manual', v_ref, v_bod;
    END IF;

    PERFORM 1 FROM public.locations WHERE id = ANY(v_cur) ORDER BY id FOR UPDATE;

    v_ant := public.depuracion_snapshot(_inventory_id, v_ref, v_bod, v_cur);

    SELECT COALESCE(sum(vc.validated_quantity), 0) INTO v_tot_antes
    FROM public.locations l
    JOIN public.validated_counts vc ON vc.inventory_id = l.inventory_id AND vc.location_id = l.id
    WHERE l.inventory_id = _inventory_id AND l.master_reference = v_ref AND l.activo
      AND public.location_bodega(l.assigned_admin_id) = v_bod;

    IF v_dec = 'fusionar' THEN
      FOR r IN 1..5 LOOP
        SELECT count(*), COALESCE(sum(quantity_counted), 0) INTO v_c, v_q
        FROM public.inventory_counts WHERE location_id = ANY(v_cur) AND audit_round = r;
        IF v_c > 0 THEN
          INSERT INTO public.inventory_counts (location_id, supervisor_id, audit_round, quantity_counted, inventory_id)
          VALUES (v_win, v_uid, r, v_q, _inventory_id)
          ON CONFLICT (location_id, audit_round) DO UPDATE SET quantity_counted = EXCLUDED.quantity_counted;
        END IF;
      END LOOP;

      SELECT count(*), COALESCE(sum(validated_quantity), 0), max(audit_round) INTO v_c, v_vq, v_vr
      FROM public.validated_counts WHERE inventory_id = _inventory_id AND location_id = ANY(v_cur);
      IF v_c > 0 THEN
        INSERT INTO public.validated_counts (inventory_id, master_reference, location_id, validated_quantity, audit_round, reason, validated_by)
        VALUES (_inventory_id, v_ref, v_win, v_vq, v_vr,
                CASE WHEN v_bod = 'almacen' THEN 'ALM:' ELSE 'PL:' END || 'fusion_duplicadas', v_uid)
        ON CONFLICT (inventory_id, location_id) DO UPDATE SET validated_quantity = EXCLUDED.validated_quantity;
        UPDATE public.locations
        SET validated_quantity = v_vq, validated_at_round = COALESCE(validated_at_round, v_vr)
        WHERE id = v_win;
      END IF;
      v_imp := 0;
    ELSE
      v_imp := -v_sum_losers;
    END IF;

    UPDATE public.locations
    SET activo = false,
        observaciones = concat_ws(' | ', NULLIF(btrim(observaciones), ''),
          format('DUPLICADA de %s · %s · %s', v_win, to_char(now() AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD HH24:MI'), v_user))
    WHERE id = ANY(v_losers);

    v_orden := v_orden + 1;
    v_des := v_des + COALESCE(array_length(v_losers, 1), 0);

    INSERT INTO public.depuracion_ubicaciones
      (lote_id, inventory_id, orden, clave, referencia, bodega, location_name, decision, ganadora_id, ubicaciones,
       estado_anterior, total_antes, impacto_unidades, costo_u, impacto_valor, snapshot_anterior)
    VALUES (v_lote, _inventory_id, v_orden, v_clave, v_ref, v_bod, g->0->>'location_name', v_dec, v_win, v_cur,
            v_estado, v_tot_antes, v_imp, v_costo, v_imp * v_costo, v_ant);

    v_hist := jsonb_build_object('action', 'depuracion_duplicadas', 'bodega', v_bod, 'lote_id', v_lote,
      'decision', v_dec, 'ganadora_id', v_win, 'desactivadas', to_jsonb(v_losers),
      'ubicacion', g->0->>'location_name', 'user_id', v_uid, 'timestamp', now());
    UPDATE public.inventory_master SET count_history = COALESCE(count_history, '[]'::jsonb) || v_hist
    WHERE inventory_id = _inventory_id AND referencia = v_ref;
    INSERT INTO public.audit_logs (master_reference, user_id, action_type, new_data, old_data)
    VALUES (v_ref, v_uid, 'depuracion_duplicadas', v_hist || jsonb_build_object('inventory_id', _inventory_id), v_ant);
  END LOOP;

  FOR x IN SELECT DISTINCT du.referencia, du.bodega FROM public.depuracion_ubicaciones du
           WHERE du.lote_id = v_lote AND du.estado_anterior IN ('pendiente', 'conflicto') ORDER BY 1, 2 LOOP
    v_res := public.revalidate_reference(_inventory_id, x.referencia, x.bodega, v_uid);
    v_reval := v_reval || jsonb_build_object('referencia', x.referencia, 'bodega', x.bodega,
      'estado', (SELECT CASE WHEN x.bodega = 'almacen' THEN m.status_alm ELSE m.status_pl END
                 FROM public.inventory_master m WHERE m.inventory_id = _inventory_id AND m.referencia = x.referencia));
  END LOOP;

  FOR x IN SELECT du.id, du.referencia, du.bodega, du.ubicaciones FROM public.depuracion_ubicaciones du WHERE du.lote_id = v_lote LOOP
    UPDATE public.depuracion_ubicaciones du
    SET snapshot_posterior = public.depuracion_snapshot(_inventory_id, x.referencia, x.bodega, x.ubicaciones),
        total_despues = (SELECT COALESCE(sum(vc.validated_quantity), 0)
                         FROM public.locations l
                         JOIN public.validated_counts vc ON vc.inventory_id = l.inventory_id AND vc.location_id = l.id
                         WHERE l.inventory_id = _inventory_id AND l.master_reference = x.referencia AND l.activo
                           AND public.location_bodega(l.assigned_admin_id) = x.bodega)
    WHERE du.id = x.id;
  END LOOP;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('referencia', s.referencia, 'bodega', s.bodega,
           'total_antes', s.total_antes, 'total_despues', s.total_despues) ORDER BY s.referencia, s.bodega), '[]'::jsonb)
  INTO v_cambios
  FROM (
    SELECT DISTINCT ON (du.referencia, du.bodega) du.referencia, du.bodega, du.total_antes, du.total_despues, du.estado_anterior
    FROM public.depuracion_ubicaciones du WHERE du.lote_id = v_lote
    ORDER BY du.referencia, du.bodega, du.orden
  ) s
  WHERE s.estado_anterior IN ('auditado', 'cerrado_forzado') AND s.total_antes <> s.total_despues;

  UPDATE public.depuracion_ubicaciones_lotes SET total_grupos = v_orden, ubicaciones_desactivadas = v_des WHERE id = v_lote;

  RETURN jsonb_build_object('lote_id', v_lote, 'grupos', v_orden, 'desactivadas', v_des,
    'revalidadas', v_reval, 'auditadas_con_cambio', v_cambios);
END
$function$;

-- =========================================================
-- 9) Revertir un lote de depuración
-- =========================================================
CREATE OR REPLACE FUNCTION public.revertir_depuracion_ubicaciones(_lote_id uuid, _motivo text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  b public.depuracion_ubicaciones_lotes%ROWTYPE;
  a public.depuracion_ubicaciones%ROWTYPE;
  u jsonb;
  lid uuid;
  vc public.validated_counts%ROWTYPE;
  v_status text;
  v_hist jsonb;
  x record;
BEGIN
  IF NOT public.is_superadmin(v_uid) THEN RAISE EXCEPTION 'Solo superadmin'; END IF;
  IF btrim(COALESCE(_motivo, '')) = '' THEN RAISE EXCEPTION 'Motivo obligatorio'; END IF;

  SELECT * INTO b FROM public.depuracion_ubicaciones_lotes WHERE id = _lote_id FOR UPDATE;
  IF b.id IS NULL THEN RAISE EXCEPTION 'Lote inexistente'; END IF;
  SELECT status INTO v_status FROM public.inventories WHERE id = b.inventory_id FOR UPDATE;
  IF v_status IS DISTINCT FROM 'abierto' OR b.estado <> 'aplicado' THEN
    RAISE EXCEPTION 'Inventario cerrado o lote ya revertido';
  END IF;

  FOR a IN SELECT * FROM public.depuracion_ubicaciones WHERE lote_id = _lote_id ORDER BY orden LOOP
    PERFORM 1 FROM public.locations WHERE id = ANY(a.ubicaciones) ORDER BY id FOR UPDATE;
    IF a.snapshot_posterior IS DISTINCT FROM public.depuracion_snapshot(a.inventory_id, a.referencia, a.bodega, a.ubicaciones) THEN
      RAISE EXCEPTION '% (%): existen cambios posteriores; reversión bloqueada para no sobrescribirlos', a.referencia, a.bodega;
    END IF;
  END LOOP;

  PERFORM set_config('app.skip_unicidad', '1', true);

  FOR a IN SELECT * FROM public.depuracion_ubicaciones WHERE lote_id = _lote_id ORDER BY orden DESC LOOP
    FOR u IN SELECT value FROM jsonb_array_elements(a.snapshot_anterior->'ubicaciones') LOOP
      lid := (u->>'location_id')::uuid;

      DELETE FROM public.inventory_counts ic
      WHERE ic.location_id = lid
        AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(u->'counts') c WHERE (c.value->>'audit_round')::integer = ic.audit_round);

      UPDATE public.inventory_counts ic
      SET quantity_counted = (c.value->>'quantity_counted')::numeric
      FROM jsonb_array_elements(u->'counts') c
      WHERE ic.location_id = lid
        AND ic.audit_round = (c.value->>'audit_round')::integer
        AND ic.quantity_counted IS DISTINCT FROM (c.value->>'quantity_counted')::numeric;

      IF u->'validated' IS NULL OR u->'validated' = 'null'::jsonb THEN
        DELETE FROM public.validated_counts WHERE inventory_id = a.inventory_id AND location_id = lid;
      ELSE
        vc := jsonb_populate_record(NULL::public.validated_counts, u->'validated');
        INSERT INTO public.validated_counts (id, inventory_id, master_reference, location_id, validated_quantity, audit_round, reason, validated_by, created_at)
        VALUES (vc.id, vc.inventory_id, vc.master_reference, vc.location_id, vc.validated_quantity, vc.audit_round, vc.reason, vc.validated_by, vc.created_at)
        ON CONFLICT (inventory_id, location_id) DO UPDATE
          SET id = EXCLUDED.id, master_reference = EXCLUDED.master_reference, validated_quantity = EXCLUDED.validated_quantity,
              audit_round = EXCLUDED.audit_round, reason = EXCLUDED.reason, validated_by = EXCLUDED.validated_by, created_at = EXCLUDED.created_at;
      END IF;

      UPDATE public.locations
      SET activo = (u->'location'->>'activo')::boolean,
          observaciones = u->'location'->>'observaciones',
          validated_quantity = (u->'location'->>'validated_quantity')::numeric,
          validated_at_round = (u->'location'->>'validated_at_round')::integer,
          terminado = (u->'location'->>'terminado')::boolean,
          status_c1 = u->'location'->>'status_c1',
          status_c2 = u->'location'->>'status_c2',
          status_c3 = u->'location'->>'status_c3',
          status_c4 = u->'location'->>'status_c4'
      WHERE id = lid;
    END LOOP;

    v_hist := jsonb_build_object('action', 'revertir_depuracion_duplicadas', 'bodega', a.bodega, 'lote_id', _lote_id,
      'motivo', btrim(_motivo), 'user_id', v_uid, 'timestamp', now());
    UPDATE public.inventory_master SET count_history = COALESCE(count_history, '[]'::jsonb) || v_hist
    WHERE inventory_id = a.inventory_id AND referencia = a.referencia;
    INSERT INTO public.audit_logs (master_reference, user_id, action_type, new_data, old_data)
    VALUES (a.referencia, v_uid, 'revertir_depuracion_duplicadas', v_hist || jsonb_build_object('inventory_id', a.inventory_id), a.snapshot_posterior);
  END LOOP;

  PERFORM set_config('app.skip_unicidad', '0', true);

  FOR x IN SELECT DISTINCT du.referencia, du.bodega FROM public.depuracion_ubicaciones du
           WHERE du.lote_id = _lote_id AND du.estado_anterior IN ('pendiente', 'conflicto') ORDER BY 1, 2 LOOP
    PERFORM public.revalidate_reference(b.inventory_id, x.referencia, x.bodega, v_uid);
  END LOOP;

  UPDATE public.depuracion_ubicaciones_lotes
  SET estado = 'revertido', revertido_por = v_uid, revertido_at = now(), motivo_reversion = btrim(_motivo)
  WHERE id = _lote_id;

  RETURN jsonb_build_object('lote_id', _lote_id, 'revertidos', b.total_grupos);
END
$function$;

-- =========================================================
-- 10) Permisos de ejecución
-- =========================================================
REVOKE ALL ON FUNCTION public.locations_unicidad() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ubicaciones_duplicadas_base(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.depuracion_snapshot(uuid, text, text, uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.buscar_ubicacion_existente(uuid, text, text, text, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.registrar_conteo_en_existente(uuid, numeric, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reporte_ubicaciones_duplicadas(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.depurar_ubicaciones_duplicadas(uuid, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revertir_depuracion_ubicaciones(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buscar_ubicacion_existente(uuid, text, text, text, integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.registrar_conteo_en_existente(uuid, numeric, integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reporte_ubicaciones_duplicadas(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.depurar_ubicaciones_duplicadas(uuid, jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.revertir_depuracion_ubicaciones(uuid, text) TO authenticated, service_role;