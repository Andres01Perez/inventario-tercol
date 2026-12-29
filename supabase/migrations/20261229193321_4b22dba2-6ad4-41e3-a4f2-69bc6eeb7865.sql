CREATE INDEX IF NOT EXISTS inventory_master_inv_refnorm_idx
  ON public.inventory_master (inventory_id, public.prov_norm(referencia));

-- Resuelve de una sola vez un conjunto de referencias (misma prioridad que resolver_referencia:
-- coincidencia directa y, si no, equivalencia de referencia_alias).
CREATE OR REPLACE FUNCTION public.prov__resolver_referencias(_inventory_id uuid, _refs text[])
RETURNS TABLE(ref text, referencia text, material_type public.material_type, descripcion text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $fn$
  WITH r AS (SELECT DISTINCT public.prov_norm(u) AS ref FROM unnest(_refs) u),
  q AS (
    SELECT r.ref, m.referencia, m.material_type, m.descripcion, 0 AS o
    FROM r JOIN public.inventory_master m
      ON m.inventory_id = _inventory_id AND public.prov_norm(m.referencia) = r.ref
    UNION ALL
    SELECT r.ref, m.referencia, m.material_type, m.descripcion, 1
    FROM r JOIN public.referencia_alias a ON a.alias = r.ref
    JOIN public.inventory_master m
      ON m.inventory_id = _inventory_id AND public.prov_norm(m.referencia) = public.prov_norm(a.referencia)
  )
  SELECT DISTINCT ON (q.ref) q.ref, q.referencia, q.material_type, q.descripcion
  FROM q ORDER BY q.ref, q.o, q.referencia
$fn$;
REVOKE EXECUTE ON FUNCTION public.prov__resolver_referencias(uuid, text[]) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prov__resolver_referencias(uuid, text[]) TO service_role;

CREATE OR REPLACE FUNCTION public.prov_previsualizar_conteos(_inventory_id uuid, _filas jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v jsonb;
BEGIN
  IF NOT public.is_superadmin(auth.uid()) THEN RAISE EXCEPTION 'Solo superadmin'; END IF;
  IF _filas IS NULL OR jsonb_typeof(_filas) <> 'array' THEN RAISE EXCEPTION 'No hay filas para revisar'; END IF;

  WITH e AS MATERIALIZED (
    SELECT o.ord, (o.x->>'fila')::integer AS fila, o.x->>'hoja' AS hoja, public.prov_norm(o.x->>'referencia') AS ref,
           NULLIF(o.x->>'proveedor_id', '')::uuid AS pid0, o.x->>'codigo' AS codigo, o.x->>'proveedor' AS proveedor
    FROM jsonb_array_elements(_filas) WITH ORDINALITY AS o(x, ord)
  ),
  pr AS MATERIALIZED (
    SELECT d.codigo, d.proveedor, public.prov__resolver_proveedor(d.codigo, d.proveedor) AS pid
    FROM (SELECT DISTINCT codigo, proveedor FROM e WHERE pid0 IS NULL) d
  ),
  t AS MATERIALIZED (
    SELECT e.ord, e.fila, e.hoja, e.ref, coalesce(e.pid0, pr.pid) AS pid
    FROM e LEFT JOIN pr ON e.pid0 IS NULL
      AND pr.codigo IS NOT DISTINCT FROM e.codigo AND pr.proveedor IS NOT DISTINCT FROM e.proveedor
  ),
  m AS MATERIALIZED (
    SELECT * FROM public.prov__resolver_referencias(_inventory_id, (SELECT array_agg(DISTINCT e.ref) FROM e))
  ),
  b AS MATERIALIZED (
    SELECT t.ord, pi.id, pi.erp_total, pi.status, pi.factor_um
    FROM t JOIN m ON m.ref = t.ref
    JOIN public.prov_inventario pi
      ON pi.inventory_id = _inventory_id AND pi.proveedor_id = t.pid AND pi.referencia = m.referencia
  ),
  c AS (
    SELECT pc.prov_inventario_id AS id,
           max(pc.cantidad) FILTER (WHERE pc.ronda = 1) AS c1,
           max(pc.cantidad) FILTER (WHERE pc.ronda = 2) AS c2,
           max(pc.cantidad) FILTER (WHERE pc.ronda = 3) AS c3
    FROM public.prov_conteos pc WHERE pc.prov_inventario_id IN (SELECT b.id FROM b)
    GROUP BY pc.prov_inventario_id
  ),
  fs AS (
    SELECT x.proveedor_id AS pid, max(x.fecha_saldos_nago) AS fecha
    FROM public.prov_inventario x
    WHERE x.inventory_id = _inventory_id AND x.proveedor_id IN (SELECT t.pid FROM t)
    GROUP BY x.proveedor_id
  ),
  um AS (
    SELECT DISTINCT ON (t.ord) t.ord, x.um
    FROM t JOIN m ON m.ref = t.ref
    JOIN public.prov_inventario x
      ON x.inventory_id = _inventory_id AND x.referencia = m.referencia AND x.um IS NOT NULL
    ORDER BY t.ord, (x.proveedor_id = t.pid) DESC, x.updated_at DESC
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'fila', t.fila, 'hoja', t.hoja,
      'proveedor_id', t.pid, 'proveedor_nombre', p.nombre,
      'referencia_maestra', m.referencia, 'familia', m.material_type, 'descripcion', m.descripcion,
      'um_registrada', um.um,
      'erp_total', b.erp_total, 'status_actual', b.status, 'factor_registrado', b.factor_um,
      'tiene_conteos', (c.id IS NOT NULL),
      'c1_actual', c.c1, 'c2_actual', c.c2, 'c3_actual', c.c3,
      'validado_actual', vv.cantidad,
      'fecha_saldos', fs.fecha
    ) ORDER BY t.ord), '[]'::jsonb)
  INTO v
  FROM t
  LEFT JOIN public.proveedores p ON p.id = t.pid
  LEFT JOIN m ON m.ref = t.ref
  LEFT JOIN b ON b.ord = t.ord
  LEFT JOIN c ON c.id = b.id
  LEFT JOIN public.prov_validado vv ON vv.prov_inventario_id = b.id
  LEFT JOIN fs ON fs.pid = t.pid
  LEFT JOIN um ON um.ord = t.ord;
  RETURN v;
END $function$;

-- prov_importar_conteos: misma función, solo cambia cómo busca la referencia (una vez para todo el archivo).
DO $do$
DECLARE v_def text; v_new text;
  d1 text := 'v_cambia boolean; v_antes jsonb;';
  i1 text := 'FOR f IN SELECT x FROM jsonb_array_elements(_filas) x LOOP';
BEGIN
  SELECT pg_get_functiondef('public.prov_importar_conteos(uuid, jsonb, jsonb, boolean, jsonb, boolean)'::regprocedure) INTO v_def;
  IF strpos(v_def, d1) = 0 OR strpos(v_def, i1) = 0 THEN RAISE EXCEPTION 'No se encontró el punto a cambiar'; END IF;
  v_new := replace(v_def, d1, d1 || E'\n  v_map jsonb; v_m jsonb;');
  v_new := replace(v_new, i1,
    $r$SELECT coalesce(jsonb_object_agg(z.ref, jsonb_build_object('r', z.referencia, 't', z.material_type)), '{}'::jsonb) INTO v_map
  FROM public.prov__resolver_referencias(_inventory_id,
    (SELECT array_agg(DISTINCT public.prov_norm(x->>'referencia')) FROM jsonb_array_elements(_filas) x)) z;

  $r$ || i1);
  v_def := v_new;
  v_new := regexp_replace(v_def,
    'SELECT im\.referencia, im\.material_type INTO v_ref, v_tipo FROM public\.inventory_master im\s+WHERE im\.inventory_id = _inventory_id AND im\.referencia = public\.resolver_referencia\(_inventory_id, f->>''referencia''\)\s+ORDER BY im\.referencia LIMIT 1;',
    $r$v_m := v_map -> public.prov_norm(f->>'referencia');
    v_ref := v_m->>'r'; v_tipo := (v_m->>'t')::public.material_type;$r$);
  IF v_new = v_def THEN RAISE EXCEPTION 'No se encontró la búsqueda de referencia'; END IF;
  EXECUTE v_new;
END $do$;