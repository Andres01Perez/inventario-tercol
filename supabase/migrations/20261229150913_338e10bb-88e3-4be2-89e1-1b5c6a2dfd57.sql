ALTER TABLE public.inventory_master ADD COLUMN IF NOT EXISTS erp_ausente boolean NOT NULL DEFAULT false;
ALTER TABLE public.pt_master ADD COLUMN IF NOT EXISTS erp_ausente boolean NOT NULL DEFAULT false;
ALTER TABLE public.prov_inventario ADD COLUMN IF NOT EXISTS erp_ausente boolean NOT NULL DEFAULT false;

-- ---------- Tablas ----------
CREATE TABLE public.referencia_alias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  alias text NOT NULL UNIQUE,
  referencia text NOT NULL,
  familia text,
  creado_por uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.erp_cargas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_id uuid NOT NULL REFERENCES public.inventories(id) ON DELETE CASCADE,
  modo text NOT NULL CHECK (modo IN ('nuevo', 'actualizar')),
  archivo text,
  archivo_nombre text,
  fecha_corte date NOT NULL,
  creado_por uuid NOT NULL,
  totales jsonb NOT NULL DEFAULT '{}'::jsonb,
  conciliacion jsonb NOT NULL DEFAULT '[]'::jsonb,
  cambios integer NOT NULL DEFAULT 0,
  estado text NOT NULL DEFAULT 'aplicada' CHECK (estado IN ('aplicada', 'revertida')),
  revertido_por uuid,
  revertido_at timestamptz,
  motivo_reversion text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX erp_cargas_inventario_idx ON public.erp_cargas (inventory_id, created_at DESC);
CREATE TABLE public.erp_carga_detalle (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  carga_id uuid NOT NULL REFERENCES public.erp_cargas(id) ON DELETE CASCADE,
  tabla text NOT NULL,
  referencia text NOT NULL,
  proveedor_id uuid,
  familia text,
  campo text NOT NULL,
  valor_anterior jsonb,
  valor_nuevo jsonb,
  insertada boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX erp_carga_detalle_carga_idx ON public.erp_carga_detalle (carga_id, tabla, referencia);
CREATE TABLE public.erp_saldos_excluidos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_id uuid NOT NULL REFERENCES public.inventories(id) ON DELETE CASCADE,
  carga_id uuid NOT NULL REFERENCES public.erp_cargas(id) ON DELETE CASCADE,
  proveedor text NOT NULL,
  referencia text NOT NULL,
  tipo text,
  disponible numeric NOT NULL DEFAULT 0,
  reservada numeric NOT NULL DEFAULT 0,
  total numeric NOT NULL DEFAULT 0,
  motivo text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX erp_saldos_excluidos_inv_idx ON public.erp_saldos_excluidos (inventory_id);
CREATE INDEX erp_saldos_excluidos_carga_idx ON public.erp_saldos_excluidos (carga_id);

GRANT SELECT ON public.referencia_alias, public.erp_cargas, public.erp_carga_detalle, public.erp_saldos_excluidos TO authenticated;
GRANT ALL ON public.referencia_alias, public.erp_cargas, public.erp_carga_detalle, public.erp_saldos_excluidos TO service_role;

ALTER TABLE public.referencia_alias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.erp_cargas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.erp_carga_detalle ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.erp_saldos_excluidos ENABLE ROW LEVEL SECURITY;

CREATE POLICY "erp alias ver" ON public.referencia_alias FOR SELECT TO authenticated
  USING (public.is_superadmin((SELECT auth.uid())) OR public.is_viewer((SELECT auth.uid())));
CREATE POLICY "erp cargas ver" ON public.erp_cargas FOR SELECT TO authenticated
  USING (public.is_superadmin((SELECT auth.uid())) OR public.is_viewer((SELECT auth.uid())));
CREATE POLICY "erp detalle ver" ON public.erp_carga_detalle FOR SELECT TO authenticated
  USING (public.is_superadmin((SELECT auth.uid())) OR public.is_viewer((SELECT auth.uid())));
CREATE POLICY "erp excluidos ver" ON public.erp_saldos_excluidos FOR SELECT TO authenticated
  USING (public.is_superadmin((SELECT auth.uid())) OR public.is_viewer((SELECT auth.uid())));

CREATE TRIGGER trg_referencia_alias_updated BEFORE UPDATE ON public.referencia_alias FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_erp_cargas_updated BEFORE UPDATE ON public.erp_cargas FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ---------- Archivos originales ----------
CREATE POLICY "erp cargas archivo ver" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'erp-cargas' AND public.is_superadmin((SELECT auth.uid())));
CREATE POLICY "erp cargas archivo subir" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'erp-cargas' AND public.is_superadmin((SELECT auth.uid())));

-- ---------- Auxiliares ----------
CREATE OR REPLACE FUNCTION public.resolver_referencia(_inventory_id uuid, _texto text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT q.referencia FROM (
    SELECT m.referencia, 0 AS o FROM public.inventory_master m
    WHERE m.inventory_id = _inventory_id AND public.prov_norm(m.referencia) = public.prov_norm(_texto)
    UNION ALL
    SELECT m.referencia, 1 FROM public.referencia_alias a
    JOIN public.inventory_master m ON m.inventory_id = _inventory_id AND public.prov_norm(m.referencia) = public.prov_norm(a.referencia)
    WHERE a.alias = public.prov_norm(_texto)
  ) q ORDER BY q.o, q.referencia LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.erp__master_j(m public.inventory_master) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT jsonb_build_object(
    'control', m.control IS NOT NULL,
    'cant_alm', coalesce(CASE WHEN m.material_type::text = 'MP' THEN m.cant_alm_mp ELSE m.cant_alm_pp END, 0),
    'cant_pld', coalesce(m.cant_pld, 0), 'cant_plr', coalesce(m.cant_plr, 0), 'cant_za', coalesce(m.cant_za, 0),
    'cant_prov_d', coalesce(m.cant_prov_d, 0), 'cant_prov_r', coalesce(m.cant_prov_r, 0), 'cant_prov_pp', coalesce(m.cant_prov_pp, 0),
    'cant_total', coalesce(CASE WHEN m.material_type::text = 'MP' THEN m.cant_t_mp ELSE m.cant_total_pp END, 0),
    'erp_ausente', m.erp_ausente)
$$;

-- Escribe en la maestra solo los campos de ERP de un jsonb completo.
CREATE OR REPLACE FUNCTION public.erp__master_set(_inv uuid, _ref text, _j jsonb) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.inventory_master m SET
    control = CASE WHEN (_j->>'control')::boolean THEN coalesce(m.control, '🔒') ELSE NULL END,
    cant_alm_mp = CASE WHEN m.material_type::text = 'MP' THEN (_j->>'cant_alm')::numeric ELSE m.cant_alm_mp END,
    cant_alm_pp = CASE WHEN m.material_type::text = 'PP' THEN (_j->>'cant_alm')::numeric ELSE m.cant_alm_pp END,
    cant_pld = (_j->>'cant_pld')::numeric, cant_plr = (_j->>'cant_plr')::numeric, cant_za = (_j->>'cant_za')::numeric,
    cant_prov_d = CASE WHEN m.material_type::text = 'MP' THEN (_j->>'cant_prov_d')::numeric ELSE m.cant_prov_d END,
    cant_prov_r = CASE WHEN m.material_type::text = 'MP' THEN (_j->>'cant_prov_r')::numeric ELSE m.cant_prov_r END,
    cant_prov_pp = CASE WHEN m.material_type::text = 'PP' THEN (_j->>'cant_prov_pp')::numeric ELSE m.cant_prov_pp END,
    cant_t_mp = CASE WHEN m.material_type::text = 'MP' THEN (_j->>'cant_total')::numeric ELSE m.cant_t_mp END,
    cant_total_pp = CASE WHEN m.material_type::text = 'PP' THEN (_j->>'cant_total')::numeric ELSE m.cant_total_pp END,
    erp_ausente = (_j->>'erp_ausente')::boolean
  WHERE m.inventory_id = _inv AND m.referencia = _ref
$$;

-- ---------- Datos del inventario para la vista previa ----------
CREATE OR REPLACE FUNCTION public.erp_carga_previsualizar(_inventory_id uuid, _proveedores jsonb, _referencias jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v jsonb;
BEGIN
  IF NOT public.is_superadmin(auth.uid()) THEN RAISE EXCEPTION 'Solo superadmin'; END IF;
  SELECT jsonb_build_object(
    'inventario', (SELECT jsonb_build_object('id', i.id, 'nombre', i.nombre, 'status', i.status) FROM public.inventories i WHERE i.id = _inventory_id),
    'maestra', (SELECT coalesce(jsonb_agg(public.erp__master_j(m) || jsonb_build_object(
                    'referencia', m.referencia, 'familia', m.material_type, 'origen', m.origen,
                    'ubicaciones', coalesce(l.n, 0), 'status_alm', m.status_alm, 'status_pl', m.status_pl)), '[]'::jsonb)
                FROM public.inventory_master m
                LEFT JOIN (SELECT master_reference, count(*) AS n FROM public.locations WHERE inventory_id = _inventory_id GROUP BY 1) l
                  ON l.master_reference = m.referencia
                WHERE m.inventory_id = _inventory_id AND m.material_type::text IN ('MP', 'PP')),
    'pt', (SELECT coalesce(jsonb_agg(jsonb_build_object('referencia', p.referencia, 'cant_erp', p.cant_erp, 'status', p.status_slug,
                    'origen', p.origen, 'erp_ausente', p.erp_ausente)), '[]'::jsonb)
           FROM public.pt_master p WHERE p.inventory_id = _inventory_id),
    'prov', (SELECT coalesce(jsonb_agg(jsonb_build_object('proveedor_id', pi.proveedor_id, 'proveedor', p.nombre, 'referencia', pi.referencia,
                    'erp_disponible', pi.erp_disponible, 'erp_reservada', pi.erp_reservada, 'erp_ausente', pi.erp_ausente, 'status', pi.status)), '[]'::jsonb)
             FROM public.prov_inventario pi JOIN public.proveedores p ON p.id = pi.proveedor_id WHERE pi.inventory_id = _inventory_id),
    'proveedores', (SELECT coalesce(jsonb_agg(jsonb_build_object('nombre', q.n, 'proveedor_id', q.pid,
                        'proveedor_nombre', (SELECT p.nombre FROM public.proveedores p WHERE p.id = q.pid),
                        'excluido', public.prov_norm(q.n) IN (SELECT public.prov_norm(e.nombre) FROM public.prov_excluidos e))), '[]'::jsonb)
                    FROM (SELECT n, public.prov__resolver_proveedor(NULL, n) AS pid
                          FROM jsonb_array_elements_text(coalesce(_proveedores, '[]'::jsonb)) n) q),
    'alias', (SELECT coalesce(jsonb_agg(jsonb_build_object('alias', a.alias, 'referencia', a.referencia, 'familia', a.familia)), '[]'::jsonb)
              FROM public.referencia_alias a
              WHERE a.alias IN (SELECT public.prov_norm(x) FROM jsonb_array_elements_text(coalesce(_referencias, '[]'::jsonb)) x))
  ) INTO v;
  RETURN v;
END $$;

-- ---------- Aplicar ----------
CREATE OR REPLACE FUNCTION public.erp_carga_aplicar(_modo text, _inventory_id uuid, _nuevo jsonb, _fecha_corte date, _archivo text,
  _archivo_nombre text, _datos jsonb, _resoluciones jsonb, _conciliacion jsonb, _confirmacion text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_inv uuid; v_carga uuid; v_txt text; v_pid uuid; v_x jsonb; v_ref text; v_fam text; r record;
  h_mp boolean := coalesce((_datos->'hojas'->>'mp')::boolean, false);
  h_pp boolean := coalesce((_datos->'hojas'->>'pp')::boolean, false);
  h_pt boolean := coalesce((_datos->'hojas'->>'pt')::boolean, false);
  h_pv boolean := coalesce((_datos->'hojas'->>'prov')::boolean, false);
  v_def jsonb := '{"control":false,"cant_alm":0,"cant_pld":0,"cant_plr":0,"cant_za":0,"cant_prov_d":0,"cant_prov_r":0,"cant_prov_pp":0,"cant_total":0,"erp_ausente":false}'::jsonb;
  v_cero jsonb := '{"cant_alm":0,"cant_pld":0,"cant_plr":0,"cant_za":0,"cant_prov_d":0,"cant_prov_r":0,"cant_prov_pp":0,"cant_total":0,"erp_ausente":true}'::jsonb;
  v_def_pt jsonb := '{"cant_erp":0,"erp_ausente":false}'::jsonb;
  v_def_pv jsonb := '{"erp_disponible":0,"erp_reservada":0,"erp_ausente":false}'::jsonb;
  n_prov_nuevos integer := 0; n_cambios integer; n_ins integer; n_aus integer; v_sin_costo jsonb := '[]'::jsonb; v_tot jsonb := '{}'::jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_superadmin(v_uid) THEN RAISE EXCEPTION 'Solo superadmin'; END IF;
  IF coalesce(_confirmacion, '') <> 'CARGAR' THEN RAISE EXCEPTION 'Escribe CARGAR para confirmar'; END IF;
  IF _modo NOT IN ('nuevo', 'actualizar') THEN RAISE EXCEPTION 'Modo inválido'; END IF;
  IF _fecha_corte IS NULL THEN RAISE EXCEPTION 'La fecha de corte del ERP es obligatoria'; END IF;
  IF NOT (h_mp OR h_pp OR h_pt OR h_pv) THEN RAISE EXCEPTION 'El archivo no trae ninguna hoja reconocida (MP, PP, PT, PROVEEDORES)'; END IF;

  DROP TABLE IF EXISTS _erp_m; DROP TABLE IF EXISTS _erp_old; DROP TABLE IF EXISTS _erp_new; DROP TABLE IF EXISTS _erp_costos;
  DROP TABLE IF EXISTS _erp_pt; DROP TABLE IF EXISTS _erp_ptn; DROP TABLE IF EXISTS _erp_pv; DROP TABLE IF EXISTS _erp_pn;

  CREATE TEMP TABLE _erp_m ON COMMIT DROP AS
  SELECT 'MP'::text AS fam, (x->>'fila')::integer AS fila, public.prov_norm(x->>'referencia') AS k, coalesce((x->>'control')::boolean, false) AS ctl,
         coalesce((x->>'alm')::numeric, 0) AS alm, coalesce((x->>'pld')::numeric, 0) AS pld, coalesce((x->>'plr')::numeric, 0) AS plr,
         coalesce((x->>'za')::numeric, 0) AS za, coalesce((x->>'provd')::numeric, 0) AS provd, coalesce((x->>'provr')::numeric, 0) AS provr,
         0::numeric AS provpp, coalesce((x->>'total')::numeric, 0) AS total
  FROM jsonb_array_elements(CASE WHEN h_mp THEN coalesce(_datos->'mp', '[]'::jsonb) ELSE '[]'::jsonb END) x
  UNION ALL
  SELECT 'PP', (x->>'fila')::integer, public.prov_norm(x->>'referencia'), coalesce((x->>'control')::boolean, false),
         coalesce((x->>'alm')::numeric, 0), coalesce((x->>'pld')::numeric, 0), coalesce((x->>'plr')::numeric, 0),
         coalesce((x->>'za')::numeric, 0), 0, 0, coalesce((x->>'prov')::numeric, 0), coalesce((x->>'total')::numeric, 0)
  FROM jsonb_array_elements(CASE WHEN h_pp THEN coalesce(_datos->'pp', '[]'::jsonb) ELSE '[]'::jsonb END) x;

  CREATE TEMP TABLE _erp_pt ON COMMIT DROP AS
  SELECT (x->>'fila')::integer AS fila, public.prov_norm(x->>'referencia') AS k, NULLIF(btrim(coalesce(x->>'descripcion', '')), '') AS descripcion,
         coalesce((x->>'cantidad')::numeric, 0) AS cant
  FROM jsonb_array_elements(CASE WHEN h_pt THEN coalesce(_datos->'pt', '[]'::jsonb) ELSE '[]'::jsonb END) x;

  CREATE TEMP TABLE _erp_pv ON COMMIT DROP AS
  SELECT (x->>'fila')::integer AS fila, btrim(coalesce(x->>'proveedor', '')) AS prov, public.prov_norm(x->>'proveedor') AS pk,
         public.prov_norm(x->>'referencia') AS k, upper(btrim(coalesce(x->>'tipo', ''))) AS tipo,
         coalesce((x->>'disponible')::numeric, 0) AS disp, coalesce((x->>'reservada')::numeric, 0) AS res,
         NULL::uuid AS pid, NULL::text AS destino, NULL::text AS motivo
  FROM jsonb_array_elements(CASE WHEN h_pv THEN coalesce(_datos->'prov', '[]'::jsonb) ELSE '[]'::jsonb END) x
  WHERE public.prov_norm(x->>'referencia') <> '';

  -- Errores que bloquean
  SELECT string_agg(fam || ' fila ' || fila, ', ') INTO v_txt FROM (SELECT fam, fila FROM _erp_m WHERE k = '' LIMIT 10) q;
  IF v_txt IS NOT NULL THEN RAISE EXCEPTION 'Hay filas sin referencia: %', v_txt; END IF;
  SELECT string_agg('fila ' || fila, ', ') INTO v_txt FROM (SELECT fila FROM _erp_pt WHERE k = '' LIMIT 10) q;
  IF v_txt IS NOT NULL THEN RAISE EXCEPTION 'Hay filas de PT sin código: %', v_txt; END IF;
  SELECT string_agg(fam || ' ' || k, ', ') INTO v_txt FROM (SELECT fam, k FROM _erp_m GROUP BY fam, k HAVING count(*) > 1 LIMIT 10) q;
  IF v_txt IS NOT NULL THEN RAISE EXCEPTION 'Referencias repetidas en una hoja: %', v_txt; END IF;
  SELECT string_agg(k, ', ') INTO v_txt FROM (SELECT k FROM _erp_pt GROUP BY k HAVING count(*) > 1 LIMIT 10) q;
  IF v_txt IS NOT NULL THEN RAISE EXCEPTION 'Códigos repetidos en la hoja PT: %', v_txt; END IF;
  SELECT string_agg(k, ', ') INTO v_txt FROM (SELECT k FROM _erp_m GROUP BY k HAVING count(DISTINCT fam) > 1 LIMIT 10) q;
  IF v_txt IS NOT NULL THEN RAISE EXCEPTION 'La misma referencia está en MP y en PP: %', v_txt; END IF;
  SELECT string_agg(fam || ' ' || k, ', ') INTO v_txt FROM (SELECT fam, k FROM _erp_m
    WHERE alm < 0 OR pld < 0 OR plr < 0 OR za < 0 OR provd < 0 OR provr < 0 OR provpp < 0 OR total < 0 LIMIT 10) q;
  IF v_txt IS NOT NULL THEN RAISE EXCEPTION 'Hay cantidades negativas: %', v_txt; END IF;
  IF EXISTS (SELECT 1 FROM _erp_pt WHERE cant < 0) OR EXISTS (SELECT 1 FROM _erp_pv WHERE disp < 0 OR res < 0) THEN
    RAISE EXCEPTION 'Hay cantidades negativas en PT o en PROVEEDORES';
  END IF;
  IF EXISTS (SELECT 1 FROM _erp_pv WHERE pk = '') THEN RAISE EXCEPTION 'Hay filas de PROVEEDORES sin nombre de proveedor'; END IF;

  -- Inventario destino
  IF _modo = 'nuevo' THEN
    IF NULLIF(btrim(coalesce(_nuevo->>'nombre', '')), '') IS NULL THEN RAISE EXCEPTION 'El nombre del inventario nuevo es obligatorio'; END IF;
    UPDATE public.inventories SET status = 'cerrado', fecha_cierre = now() WHERE status = 'abierto';
    INSERT INTO public.inventories (nombre, fecha_inicio, status, created_by)
    VALUES (btrim(_nuevo->>'nombre'), coalesce(NULLIF(_nuevo->>'fecha_inicio', '')::date, CURRENT_DATE), 'abierto', v_uid)
    RETURNING id INTO v_inv;
  ELSE
    v_inv := _inventory_id;
    PERFORM public.prov__exigir_abierto(v_inv);
  END IF;

  INSERT INTO public.erp_cargas (inventory_id, modo, archivo, archivo_nombre, fecha_corte, creado_por, conciliacion)
  VALUES (v_inv, _modo, NULLIF(_archivo, ''), NULLIF(_archivo_nombre, ''), _fecha_corte, v_uid, coalesce(_conciliacion, '[]'::jsonb))
  RETURNING id INTO v_carga;

  -- ===== Maestra MP / PP =====
  IF h_mp OR h_pp THEN
    CREATE TEMP TABLE _erp_old ON COMMIT DROP AS
    SELECT m.referencia, public.prov_norm(m.referencia) AS k, m.material_type::text AS fam, m.origen, (m.control IS NOT NULL) AS ctl,
           EXISTS (SELECT 1 FROM public.locations l WHERE l.inventory_id = v_inv AND l.master_reference = m.referencia) AS tiene,
           public.erp__master_j(m) AS j
    FROM public.inventory_master m WHERE m.inventory_id = v_inv AND m.material_type::text IN ('MP', 'PP');

    SELECT string_agg(k, ', ') INTO v_txt FROM (SELECT n.k FROM _erp_m n JOIN _erp_old o ON o.k = n.k AND o.fam <> n.fam LIMIT 10) q;
    IF v_txt IS NOT NULL THEN RAISE EXCEPTION 'Referencias que en el inventario son de otra familia: %', v_txt; END IF;

    UPDATE _erp_m n SET ctl = o.ctl FROM _erp_old o
    WHERE o.k = n.k AND n.fam = 'PP' AND o.tiene AND o.ctl <> n.ctl
      AND n.k IN (SELECT public.prov_norm(x) FROM jsonb_array_elements_text(coalesce(_resoluciones->'mantener_control', '[]'::jsonb)) x);
    SELECT string_agg(k, ', ') INTO v_txt FROM (SELECT n.k FROM _erp_m n JOIN _erp_old o ON o.k = n.k
      WHERE n.fam = 'PP' AND o.tiene AND o.ctl <> n.ctl LIMIT 10) q;
    IF v_txt IS NOT NULL THEN
      RAISE EXCEPTION 'Cambia el Control de PP que ya tienen ubicaciones o conteos (%): elige "mantener el Control actual" o corrige el archivo', v_txt;
    END IF;

    CREATE TEMP TABLE _erp_new ON COMMIT DROP AS
    SELECT coalesce(o.referencia, n.k) AS ref, n.k, n.fam, (o.k IS NULL) AS nueva, o.j AS oj,
           jsonb_build_object('control', n.ctl, 'cant_alm', n.alm, 'cant_pld', n.pld, 'cant_plr', n.plr, 'cant_za', n.za,
             'cant_prov_d', n.provd, 'cant_prov_r', n.provr, 'cant_prov_pp', n.provpp, 'cant_total', n.total, 'erp_ausente', false) AS j
    FROM _erp_m n LEFT JOIN _erp_old o ON o.k = n.k
    UNION ALL
    SELECT o.referencia, o.k, o.fam, false, o.j, o.j || v_cero
    FROM _erp_old o
    WHERE ((o.fam = 'MP' AND h_mp) OR (o.fam = 'PP' AND h_pp)) AND o.origen IS DISTINCT FROM 'creada_en_conteo'
      AND NOT EXISTS (SELECT 1 FROM _erp_m n WHERE n.k = o.k);

    INSERT INTO public.erp_carga_detalle (carga_id, tabla, referencia, familia, campo, valor_anterior, valor_nuevo, insertada)
    SELECT v_carga, 'inventory_master', n.ref, n.fam, e.key, CASE WHEN n.nueva THEN NULL ELSE n.oj->e.key END, e.value, n.nueva
    FROM _erp_new n CROSS JOIN LATERAL jsonb_each(n.j) e
    WHERE (coalesce(n.oj, v_def)->e.key) IS DISTINCT FROM e.value;

    PERFORM public.erp__master_set(v_inv, n.ref, n.j) FROM _erp_new n
    WHERE NOT n.nueva AND EXISTS (SELECT 1 FROM public.erp_carga_detalle d
                                  WHERE d.carga_id = v_carga AND d.tabla = 'inventory_master' AND d.referencia = n.ref);

    IF EXISTS (SELECT 1 FROM _erp_new WHERE nueva) THEN
      CREATE TEMP TABLE _erp_costos ON COMMIT DROP AS
      SELECT DISTINCT ON (public.prov_norm(c.referencia)) public.prov_norm(c.referencia) AS k,
             c.costo_u_mp, c.costo_u_pp, c.mp_costo, c.mo_costo, c.servicio
      FROM public.inventory_master c JOIN public.inventories i ON i.id = c.inventory_id
      WHERE c.inventory_id <> v_inv AND (coalesce(c.costo_u_mp, 0) <> 0 OR coalesce(c.costo_u_pp, 0) <> 0)
      ORDER BY public.prov_norm(c.referencia), i.created_at DESC;

      INSERT INTO public.inventory_master (inventory_id, referencia, material_type, control, cant_alm_mp, cant_alm_pp, cant_pld, cant_plr, cant_za,
        cant_prov_d, cant_prov_r, cant_prov_pp, cant_t_mp, cant_total_pp, costo_u_mp, costo_u_pp, mp_costo, mo_costo, servicio, costo_t)
      SELECT v_inv, n.ref, n.fam::public.material_type, CASE WHEN (n.j->>'control')::boolean THEN '🔒' END,
             CASE WHEN n.fam = 'MP' THEN (n.j->>'cant_alm')::numeric END, CASE WHEN n.fam = 'PP' THEN (n.j->>'cant_alm')::numeric END,
             (n.j->>'cant_pld')::numeric, (n.j->>'cant_plr')::numeric, (n.j->>'cant_za')::numeric,
             CASE WHEN n.fam = 'MP' THEN (n.j->>'cant_prov_d')::numeric END, CASE WHEN n.fam = 'MP' THEN (n.j->>'cant_prov_r')::numeric END,
             CASE WHEN n.fam = 'PP' THEN (n.j->>'cant_prov_pp')::numeric END,
             CASE WHEN n.fam = 'MP' THEN (n.j->>'cant_total')::numeric END, CASE WHEN n.fam = 'PP' THEN (n.j->>'cant_total')::numeric END,
             CASE WHEN n.fam = 'MP' THEN c.costo_u_mp END, CASE WHEN n.fam = 'PP' THEN c.costo_u_pp END, c.mp_costo, c.mo_costo, c.servicio,
             coalesce(CASE WHEN n.fam = 'MP' THEN c.costo_u_mp ELSE c.costo_u_pp END, 0) * (n.j->>'cant_total')::numeric
      FROM _erp_new n LEFT JOIN _erp_costos c ON c.k = n.k WHERE n.nueva;

      SELECT coalesce(jsonb_agg(jsonb_build_object('referencia', n.ref, 'familia', n.fam) ORDER BY n.fam, n.ref), '[]'::jsonb) INTO v_sin_costo
      FROM _erp_new n LEFT JOIN _erp_costos c ON c.k = n.k
      WHERE n.nueva AND coalesce(CASE WHEN n.fam = 'MP' THEN c.costo_u_mp ELSE c.costo_u_pp END, 0) = 0;
    END IF;

    v_tot := v_tot || (SELECT coalesce(jsonb_object_agg(lower(fam), t), '{}'::jsonb) FROM (
      SELECT fam, jsonb_build_object('referencias', count(*), 'controladas', count(*) FILTER (WHERE ctl), 'alm', sum(alm), 'pld', sum(pld), 'plr', sum(plr),
        'za', sum(za), 'provd', sum(provd), 'provr', sum(provr), 'prov', sum(provpp), 'total', sum(total)) AS t
      FROM _erp_m GROUP BY fam) q);
  END IF;

  -- ===== PT =====
  IF h_pt THEN
    CREATE TEMP TABLE _erp_ptn ON COMMIT DROP AS
    SELECT coalesce(o.referencia, n.k) AS ref, (o.id IS NULL) AS nueva, n.descripcion,
           CASE WHEN o.id IS NULL THEN NULL ELSE jsonb_build_object('cant_erp', o.cant_erp, 'erp_ausente', o.erp_ausente) END AS oj,
           jsonb_build_object('cant_erp', n.cant, 'erp_ausente', false) AS j
    FROM _erp_pt n LEFT JOIN public.pt_master o ON o.inventory_id = v_inv AND public.prov_norm(o.referencia) = n.k
    UNION ALL
    SELECT o.referencia, false, NULL, jsonb_build_object('cant_erp', o.cant_erp, 'erp_ausente', o.erp_ausente),
           jsonb_build_object('cant_erp', 0, 'erp_ausente', true)
    FROM public.pt_master o
    WHERE o.inventory_id = v_inv AND o.origen IS DISTINCT FROM 'creada_en_conteo'
      AND NOT EXISTS (SELECT 1 FROM _erp_pt n WHERE n.k = public.prov_norm(o.referencia));

    INSERT INTO public.erp_carga_detalle (carga_id, tabla, referencia, familia, campo, valor_anterior, valor_nuevo, insertada)
    SELECT v_carga, 'pt_master', n.ref, 'PT', e.key, CASE WHEN n.nueva THEN NULL ELSE n.oj->e.key END, e.value, n.nueva
    FROM _erp_ptn n CROSS JOIN LATERAL jsonb_each(n.j) e
    WHERE (coalesce(n.oj, v_def_pt)->e.key) IS DISTINCT FROM e.value;

    UPDATE public.pt_master p SET cant_erp = (n.j->>'cant_erp')::numeric, erp_ausente = (n.j->>'erp_ausente')::boolean
    FROM _erp_ptn n
    WHERE p.inventory_id = v_inv AND p.referencia = n.ref AND NOT n.nueva
      AND EXISTS (SELECT 1 FROM public.erp_carga_detalle d WHERE d.carga_id = v_carga AND d.tabla = 'pt_master' AND d.referencia = n.ref);

    INSERT INTO public.pt_master (inventory_id, referencia, descripcion, cant_erp)
    SELECT v_inv, n.ref, n.descripcion, (n.j->>'cant_erp')::numeric FROM _erp_ptn n WHERE n.nueva;

    v_tot := v_tot || jsonb_build_object('pt', (SELECT jsonb_build_object('referencias', count(*), 'cantidad', coalesce(sum(cant), 0)) FROM _erp_pt));
  END IF;

  -- ===== Hoja PROVEEDORES =====
  IF h_pv THEN
    UPDATE _erp_pv SET motivo = 'Proveedor excluido' WHERE pk IN (SELECT public.prov_norm(e.nombre) FROM public.prov_excluidos e);
    UPDATE _erp_pv SET motivo = 'PT en proveedor' WHERE motivo IS NULL AND tipo = 'PT';

    FOR r IN SELECT pk, min(prov) AS prov FROM _erp_pv WHERE motivo IS NULL GROUP BY pk LOOP
      v_pid := public.prov__resolver_proveedor(NULL, r.prov);
      IF v_pid IS NULL THEN
        v_x := NULL;
        SELECT x INTO v_x FROM jsonb_array_elements(coalesce(_resoluciones->'proveedores', '[]'::jsonb)) x
        WHERE public.prov_norm(x->>'nombre') = r.pk LIMIT 1;
        IF v_x->>'accion' = 'emparejar' THEN
          v_pid := NULLIF(v_x->>'proveedor_id', '')::uuid;
          IF v_pid IS NULL OR NOT EXISTS (SELECT 1 FROM public.proveedores WHERE id = v_pid) THEN
            RAISE EXCEPTION 'Proveedor %: el proveedor elegido no existe', r.prov;
          END IF;
          UPDATE public.proveedores p SET alias = array_append(p.alias, r.prov)
          WHERE p.id = v_pid AND NOT EXISTS (SELECT 1 FROM unnest(p.alias) a WHERE public.prov_norm(a) = r.pk);
        ELSIF v_x->>'accion' = 'crear' THEN
          INSERT INTO public.proveedores (codigo_erp, nombre) VALUES (r.prov, r.prov) RETURNING id INTO v_pid;
          n_prov_nuevos := n_prov_nuevos + 1;
        ELSE
          RAISE EXCEPTION 'Proveedor sin resolver: %', r.prov;
        END IF;
      END IF;
      UPDATE _erp_pv SET pid = v_pid WHERE pk = r.pk;
    END LOOP;

    UPDATE _erp_pv p SET destino = m.referencia
    FROM (SELECT DISTINCT ON (public.prov_norm(referencia)) referencia, public.prov_norm(referencia) AS k
          FROM public.inventory_master WHERE inventory_id = v_inv AND material_type::text IN ('MP', 'PP')
          ORDER BY public.prov_norm(referencia), referencia) m
    WHERE p.motivo IS NULL AND m.k = p.k;

    FOR r IN SELECT DISTINCT k FROM _erp_pv WHERE motivo IS NULL AND destino IS NULL LOOP
      v_ref := NULL;
      SELECT m.referencia INTO v_ref FROM public.referencia_alias a
      JOIN public.inventory_master m ON m.inventory_id = v_inv AND public.prov_norm(m.referencia) = public.prov_norm(a.referencia)
      WHERE a.alias = r.k LIMIT 1;
      IF v_ref IS NULL THEN
        v_x := NULL;
        SELECT x INTO v_x FROM jsonb_array_elements(coalesce(_resoluciones->'referencias', '[]'::jsonb)) x
        WHERE public.prov_norm(x->>'referencia') = r.k LIMIT 1;
        IF v_x->>'accion' = 'emparejar' THEN
          SELECT m.referencia, m.material_type::text INTO v_ref, v_fam FROM public.inventory_master m
          WHERE m.inventory_id = v_inv AND m.material_type::text IN ('MP', 'PP') AND public.prov_norm(m.referencia) = public.prov_norm(v_x->>'destino')
          ORDER BY m.referencia LIMIT 1;
          IF v_ref IS NULL THEN RAISE EXCEPTION 'Referencia %: la referencia elegida (%) no está en la maestra', r.k, v_x->>'destino'; END IF;
          INSERT INTO public.referencia_alias (alias, referencia, familia, creado_por) VALUES (r.k, v_ref, v_fam, v_uid)
          ON CONFLICT (alias) DO UPDATE SET referencia = EXCLUDED.referencia, familia = EXCLUDED.familia, creado_por = EXCLUDED.creado_por;
        ELSIF v_x->>'accion' = 'crear' THEN
          v_ref := public.prov__crear_referencia(v_inv, r.k, v_x->>'familia', v_x->>'descripcion', v_uid);
        ELSIF v_x->>'accion' = 'excluir' THEN
          IF NULLIF(btrim(coalesce(v_x->>'motivo', '')), '') IS NULL THEN RAISE EXCEPTION 'Referencia %: el motivo para excluir es obligatorio', r.k; END IF;
          UPDATE _erp_pv SET motivo = 'Excluida: ' || btrim(v_x->>'motivo') WHERE k = r.k AND motivo IS NULL;
          CONTINUE;
        ELSE
          RAISE EXCEPTION 'Referencia de PROVEEDORES sin resolver: %', r.k;
        END IF;
      END IF;
      UPDATE _erp_pv SET destino = v_ref WHERE k = r.k AND motivo IS NULL;
    END LOOP;

    INSERT INTO public.erp_saldos_excluidos (inventory_id, carga_id, proveedor, referencia, tipo, disponible, reservada, total, motivo)
    SELECT v_inv, v_carga, prov, k, NULLIF(tipo, ''), disp, res, disp + res, motivo FROM _erp_pv WHERE motivo IS NOT NULL;

    CREATE TEMP TABLE _erp_pn ON COMMIT DROP AS
    WITH z AS (SELECT pid, destino AS ref, sum(disp) AS disp, sum(res) AS res FROM _erp_pv WHERE motivo IS NULL GROUP BY pid, destino)
    SELECT z.pid, z.ref, o.id AS oid, false AS aus,
           CASE WHEN o.id IS NULL THEN NULL ELSE jsonb_build_object('erp_disponible', o.erp_disponible, 'erp_reservada', o.erp_reservada, 'erp_ausente', o.erp_ausente) END AS oj,
           jsonb_build_object('erp_disponible', z.disp, 'erp_reservada', z.res, 'erp_ausente', false) AS j
    FROM z LEFT JOIN public.prov_inventario o ON o.inventory_id = v_inv AND o.proveedor_id = z.pid AND o.referencia = z.ref
    WHERE o.id IS NOT NULL OR z.disp + z.res <> 0
    UNION ALL
    SELECT o.proveedor_id, o.referencia, o.id, true,
           jsonb_build_object('erp_disponible', o.erp_disponible, 'erp_reservada', o.erp_reservada, 'erp_ausente', o.erp_ausente),
           jsonb_build_object('erp_disponible', 0, 'erp_reservada', 0, 'erp_ausente', true)
    FROM public.prov_inventario o
    WHERE o.inventory_id = v_inv AND NOT EXISTS (SELECT 1 FROM z WHERE z.pid = o.proveedor_id AND z.ref = o.referencia);

    INSERT INTO public.erp_carga_detalle (carga_id, tabla, referencia, proveedor_id, familia, campo, valor_anterior, valor_nuevo, insertada)
    SELECT v_carga, 'prov_inventario', n.ref, n.pid,
           (SELECT m.material_type::text FROM public.inventory_master m WHERE m.inventory_id = v_inv AND m.referencia = n.ref),
           e.key, CASE WHEN n.oid IS NULL THEN NULL ELSE n.oj->e.key END, e.value, n.oid IS NULL
    FROM _erp_pn n CROSS JOIN LATERAL jsonb_each(n.j) e
    WHERE (coalesce(n.oj, v_def_pv)->e.key) IS DISTINCT FROM e.value;

    UPDATE public.prov_inventario o SET erp_disponible = (n.j->>'erp_disponible')::numeric, erp_reservada = (n.j->>'erp_reservada')::numeric,
           erp_ausente = n.aus,
           fecha_corte_erp = CASE WHEN n.aus THEN o.fecha_corte_erp ELSE _fecha_corte END,
           fecha_saldos_nago = CASE WHEN n.aus THEN o.fecha_saldos_nago ELSE _fecha_corte END
    FROM _erp_pn n
    WHERE o.id = n.oid AND (
      EXISTS (SELECT 1 FROM public.erp_carga_detalle d WHERE d.carga_id = v_carga AND d.tabla = 'prov_inventario' AND d.referencia = n.ref AND d.proveedor_id = n.pid)
      OR (NOT n.aus AND o.fecha_saldos_nago IS DISTINCT FROM _fecha_corte));

    INSERT INTO public.prov_inventario (inventory_id, proveedor_id, referencia, material_type, erp_disponible, erp_reservada, fecha_corte_erp, fecha_saldos_nago, origen)
    SELECT v_inv, n.pid, n.ref, m.material_type, (n.j->>'erp_disponible')::numeric, (n.j->>'erp_reservada')::numeric, _fecha_corte, _fecha_corte, 'app'
    FROM _erp_pn n JOIN public.inventory_master m ON m.inventory_id = v_inv AND m.referencia = n.ref
    WHERE n.oid IS NULL;

    v_tot := v_tot || jsonb_build_object('prov', (SELECT jsonb_build_object('filas', count(*), 'disponible', coalesce(sum(disp), 0), 'reservada', coalesce(sum(res), 0),
        'en_zona', count(*) FILTER (WHERE motivo IS NULL), 'fuera_de_auditoria', count(*) FILTER (WHERE motivo IS NOT NULL),
        'proveedores_nuevos', n_prov_nuevos) FROM _erp_pv));
  END IF;

  SELECT count(*), count(DISTINCT (tabla, referencia, proveedor_id)) FILTER (WHERE insertada),
         count(*) FILTER (WHERE campo = 'erp_ausente' AND valor_nuevo = 'true'::jsonb)
    INTO n_cambios, n_ins, n_aus
  FROM public.erp_carga_detalle WHERE carga_id = v_carga;

  UPDATE public.erp_cargas SET totales = v_tot, cambios = n_cambios WHERE id = v_carga;
  PERFORM public.prov__log('CARGA ERP', v_uid, 'erp_carga', NULL, NULL, jsonb_build_object('carga_id', v_carga, 'inventory_id', v_inv, 'modo', _modo,
    'fecha_corte', _fecha_corte, 'archivo', _archivo_nombre, 'totales', v_tot, 'cambios', n_cambios, 'insertadas', n_ins, 'no_vienen', n_aus));

  RETURN jsonb_build_object('carga_id', v_carga, 'inventory_id', v_inv, 'cambios', n_cambios, 'insertadas', n_ins, 'no_vienen', n_aus,
                            'proveedores_nuevos', n_prov_nuevos, 'sin_costo', v_sin_costo);
END $$;

-- ---------- Revertir la última carga ----------
CREATE OR REPLACE FUNCTION public.erp_carga_revertir(_carga_id uuid, _motivo text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid(); c public.erp_cargas%ROWTYPE; v_txt text; n integer;
  v_def jsonb := '{"control":false,"cant_alm":0,"cant_pld":0,"cant_plr":0,"cant_za":0,"cant_prov_d":0,"cant_prov_r":0,"cant_prov_pp":0,"cant_total":0,"erp_ausente":true,"cant_erp":0,"erp_disponible":0,"erp_reservada":0}'::jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_superadmin(v_uid) THEN RAISE EXCEPTION 'Solo superadmin'; END IF;
  IF NULLIF(btrim(coalesce(_motivo, '')), '') IS NULL THEN RAISE EXCEPTION 'El motivo es obligatorio'; END IF;
  SELECT * INTO c FROM public.erp_cargas WHERE id = _carga_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Carga no encontrada'; END IF;
  IF c.estado <> 'aplicada' THEN RAISE EXCEPTION 'Esta carga ya fue revertida'; END IF;
  IF c.modo <> 'actualizar' THEN RAISE EXCEPTION 'La carga que creó el inventario no se puede revertir: no hay valores anteriores que restaurar'; END IF;
  PERFORM public.prov__exigir_abierto(c.inventory_id);
  IF EXISTS (SELECT 1 FROM public.erp_cargas x WHERE x.inventory_id = c.inventory_id AND x.estado = 'aplicada' AND x.created_at > c.created_at) THEN
    RAISE EXCEPTION 'Solo se puede revertir la última carga: hay cargas posteriores';
  END IF;

  -- Nada debe haber cambiado después de la carga
  SELECT string_agg(ref, ', ') INTO v_txt FROM (
    SELECT DISTINCT d.referencia AS ref FROM public.erp_carga_detalle d
    JOIN public.inventory_master m ON m.inventory_id = c.inventory_id AND m.referencia = d.referencia
    WHERE d.carga_id = _carga_id AND d.tabla = 'inventory_master' AND (public.erp__master_j(m)->d.campo) IS DISTINCT FROM d.valor_nuevo
    UNION
    SELECT DISTINCT d.referencia FROM public.erp_carga_detalle d
    JOIN public.pt_master p ON p.inventory_id = c.inventory_id AND p.referencia = d.referencia
    WHERE d.carga_id = _carga_id AND d.tabla = 'pt_master'
      AND (jsonb_build_object('cant_erp', p.cant_erp, 'erp_ausente', p.erp_ausente)->d.campo) IS DISTINCT FROM d.valor_nuevo
    UNION
    SELECT DISTINCT d.referencia FROM public.erp_carga_detalle d
    JOIN public.prov_inventario o ON o.inventory_id = c.inventory_id AND o.referencia = d.referencia AND o.proveedor_id = d.proveedor_id
    WHERE d.carga_id = _carga_id AND d.tabla = 'prov_inventario'
      AND (jsonb_build_object('erp_disponible', o.erp_disponible, 'erp_reservada', o.erp_reservada, 'erp_ausente', o.erp_ausente)->d.campo) IS DISTINCT FROM d.valor_nuevo
    LIMIT 10) q;
  IF v_txt IS NOT NULL THEN RAISE EXCEPTION 'No se puede revertir: estas referencias cambiaron después de la carga: %', v_txt; END IF;

  SELECT string_agg(ref, ', ') INTO v_txt FROM (
    SELECT d.referencia AS ref FROM public.erp_carga_detalle d
    WHERE d.carga_id = _carga_id AND d.tabla = 'inventory_master' AND d.campo = 'control' AND d.familia = 'PP' AND NOT d.insertada
      AND EXISTS (SELECT 1 FROM public.locations l WHERE l.inventory_id = c.inventory_id AND l.master_reference = d.referencia)
    LIMIT 10) q;
  IF v_txt IS NOT NULL THEN RAISE EXCEPTION 'No se puede revertir: cambiaría el Control de PP que ya tienen ubicaciones o conteos: %', v_txt; END IF;

  PERFORM public.erp__master_set(c.inventory_id, r.referencia, public.erp__master_j(m) || r.j)
  FROM (SELECT d.referencia,
               coalesce(jsonb_object_agg(d.campo, coalesce(d.valor_anterior, v_def->d.campo)) FILTER (WHERE NOT (d.insertada AND d.campo = 'control')), '{}'::jsonb)
               || CASE WHEN bool_or(d.insertada) THEN '{"erp_ausente":true}'::jsonb ELSE '{}'::jsonb END AS j
        FROM public.erp_carga_detalle d WHERE d.carga_id = _carga_id AND d.tabla = 'inventory_master' GROUP BY d.referencia) r
  JOIN public.inventory_master m ON m.inventory_id = c.inventory_id AND m.referencia = r.referencia;

  UPDATE public.pt_master p SET
    cant_erp = CASE WHEN r.j ? 'cant_erp' THEN (r.j->>'cant_erp')::numeric ELSE p.cant_erp END,
    erp_ausente = CASE WHEN r.ins THEN true WHEN r.j ? 'erp_ausente' THEN (r.j->>'erp_ausente')::boolean ELSE p.erp_ausente END
  FROM (SELECT d.referencia, bool_or(d.insertada) AS ins, jsonb_object_agg(d.campo, coalesce(d.valor_anterior, v_def->d.campo)) AS j
        FROM public.erp_carga_detalle d WHERE d.carga_id = _carga_id AND d.tabla = 'pt_master' GROUP BY d.referencia) r
  WHERE p.inventory_id = c.inventory_id AND p.referencia = r.referencia;

  UPDATE public.prov_inventario o SET
    erp_disponible = CASE WHEN r.j ? 'erp_disponible' THEN (r.j->>'erp_disponible')::numeric ELSE o.erp_disponible END,
    erp_reservada = CASE WHEN r.j ? 'erp_reservada' THEN (r.j->>'erp_reservada')::numeric ELSE o.erp_reservada END,
    erp_ausente = CASE WHEN r.ins THEN true WHEN r.j ? 'erp_ausente' THEN (r.j->>'erp_ausente')::boolean ELSE o.erp_ausente END
  FROM (SELECT d.referencia, d.proveedor_id, bool_or(d.insertada) AS ins, jsonb_object_agg(d.campo, coalesce(d.valor_anterior, v_def->d.campo)) AS j
        FROM public.erp_carga_detalle d WHERE d.carga_id = _carga_id AND d.tabla = 'prov_inventario' GROUP BY d.referencia, d.proveedor_id) r
  WHERE o.inventory_id = c.inventory_id AND o.referencia = r.referencia AND o.proveedor_id = r.proveedor_id;

  SELECT count(*) INTO n FROM public.erp_carga_detalle WHERE carga_id = _carga_id;
  UPDATE public.erp_cargas SET estado = 'revertida', revertido_por = v_uid, revertido_at = now(), motivo_reversion = btrim(_motivo) WHERE id = _carga_id;
  PERFORM public.prov__log('CARGA ERP', v_uid, 'erp_carga_revertir', NULL, NULL,
    jsonb_build_object('carga_id', _carga_id, 'inventory_id', c.inventory_id, 'motivo', btrim(_motivo), 'campos_restaurados', n));
  RETURN jsonb_build_object('carga_id', _carga_id, 'campos_restaurados', n);
END $$;

-- ---------- Revalidar pendientes y en conflicto cuyo ERP cambió ----------
CREATE OR REPLACE FUNCTION public.erp_carga_revalidar(_carga_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); c public.erp_cargas%ROWTYPE; r record; n_ok integer := 0; n_err integer := 0; v jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_superadmin(v_uid) THEN RAISE EXCEPTION 'Solo superadmin'; END IF;
  SELECT * INTO c FROM public.erp_cargas WHERE id = _carga_id;
  IF NOT FOUND OR c.estado <> 'aplicada' THEN RAISE EXCEPTION 'Carga no encontrada o revertida'; END IF;
  PERFORM public.prov__exigir_abierto(c.inventory_id);

  FOR r IN
    SELECT m.referencia, b.bodega FROM public.inventory_master m
    CROSS JOIN LATERAL (VALUES ('almacen', m.status_alm), ('planta', m.status_pl)) b(bodega, st)
    WHERE m.inventory_id = c.inventory_id AND b.st IN ('pendiente', 'conflicto')
      AND EXISTS (SELECT 1 FROM public.erp_carga_detalle d WHERE d.carga_id = _carga_id AND d.tabla = 'inventory_master' AND d.referencia = m.referencia)
      AND EXISTS (SELECT 1 FROM public.inventory_counts ic JOIN public.locations l ON l.id = ic.location_id
                  WHERE l.inventory_id = c.inventory_id AND l.master_reference = m.referencia)
  LOOP
    BEGIN
      v := public.revalidate_reference(c.inventory_id, r.referencia, r.bodega, v_uid);
      IF coalesce((v->>'success')::boolean, true) THEN n_ok := n_ok + 1; ELSE n_err := n_err + 1; END IF;
    EXCEPTION WHEN OTHERS THEN n_err := n_err + 1; END;
  END LOOP;

  FOR r IN
    SELECT p.referencia FROM public.pt_master p
    WHERE p.inventory_id = c.inventory_id AND p.status_slug IN ('pendiente', 'conflicto')
      AND EXISTS (SELECT 1 FROM public.erp_carga_detalle d WHERE d.carga_id = _carga_id AND d.tabla = 'pt_master' AND d.referencia = p.referencia)
      AND EXISTS (SELECT 1 FROM public.pt_counts pc JOIN public.pt_locations l ON l.id = pc.location_id
                  WHERE l.inventory_id = c.inventory_id AND l.referencia = p.referencia)
  LOOP
    BEGIN
      v := public.pt_revalidate_reference(c.inventory_id, r.referencia, v_uid);
      IF coalesce((v->>'success')::boolean, true) THEN n_ok := n_ok + 1; ELSE n_err := n_err + 1; END IF;
    EXCEPTION WHEN OTHERS THEN n_err := n_err + 1; END;
  END LOOP;

  FOR r IN
    SELECT o.id FROM public.prov_inventario o
    WHERE o.inventory_id = c.inventory_id AND o.status IN ('pendiente', 'conflicto', 'n/a')
      AND EXISTS (SELECT 1 FROM public.erp_carga_detalle d WHERE d.carga_id = _carga_id AND d.tabla = 'prov_inventario'
                  AND d.referencia = o.referencia AND d.proveedor_id = o.proveedor_id)
  LOOP
    BEGIN
      PERFORM public.prov__validar(r.id, v_uid); n_ok := n_ok + 1;
    EXCEPTION WHEN OTHERS THEN n_err := n_err + 1; END;
  END LOOP;

  PERFORM public.prov__log('CARGA ERP', v_uid, 'erp_carga_revalidar', NULL, NULL,
    jsonb_build_object('carga_id', _carga_id, 'inventory_id', c.inventory_id, 'revalidadas', n_ok, 'con_error', n_err));
  RETURN jsonb_build_object('revalidadas', n_ok, 'con_error', n_err);
END $$;

-- ---------- Importar conteos de proveedores reconoce las equivalencias ----------
DO $patch$
DECLARE v_def text; v_new text;
BEGIN
  v_def := pg_get_functiondef('public.prov_previsualizar_conteos(uuid, jsonb)'::regprocedure);
  v_new := replace(v_def, 'public.prov_norm(im.referencia) = t.ref', 'im.referencia = public.resolver_referencia(_inventory_id, t.ref)');
  IF v_new = v_def THEN RAISE EXCEPTION 'No se pudo actualizar prov_previsualizar_conteos'; END IF;
  EXECUTE v_new;
  v_def := pg_get_functiondef('public.prov_importar_conteos(uuid, jsonb, jsonb, boolean, jsonb, boolean)'::regprocedure);
  v_new := replace(v_def, 'public.prov_norm(im.referencia) = public.prov_norm(f->>''referencia'')', 'im.referencia = public.resolver_referencia(_inventory_id, f->>''referencia'')');
  IF v_new = v_def THEN RAISE EXCEPTION 'No se pudo actualizar prov_importar_conteos'; END IF;
  EXECUTE v_new;
END $patch$;

-- ---------- Permisos de ejecución ----------
REVOKE ALL ON FUNCTION public.resolver_referencia(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.erp__master_j(public.inventory_master) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.erp__master_set(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.erp_carga_previsualizar(uuid, jsonb, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.erp_carga_aplicar(text, uuid, jsonb, date, text, text, jsonb, jsonb, jsonb, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.erp_carga_revertir(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.erp_carga_revalidar(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.erp_carga_previsualizar(uuid, jsonb, jsonb), public.erp_carga_aplicar(text, uuid, jsonb, date, text, text, jsonb, jsonb, jsonb, text),
  public.erp_carga_revertir(uuid, text), public.erp_carga_revalidar(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.resolver_referencia(uuid, text), public.erp__master_set(uuid, text, jsonb) TO service_role;