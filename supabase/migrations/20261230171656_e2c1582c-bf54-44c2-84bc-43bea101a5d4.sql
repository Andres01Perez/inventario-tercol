DO $do$
DECLARE d text; n text;
BEGIN
 SELECT pg_get_functiondef('public.simulacion_generar(uuid,integer,uuid)'::regprocedure) INTO d;
 n := regexp_replace(d, $r$INSERT INTO _sim_ref \(ref, fam, zona, weak, ambas\)\s+SELECT ref, fam, 'almacen', false, false FROM.*?LIMIT 20\) d;$r$, $r$CREATE TEMP TABLE _sim_ppc ON COMMIT DROP AS
  SELECT c.ref, c.fam, c.e_alm, c.e_pl, row_number() OVER (PARTITION BY (c.e_alm > 0) ORDER BY c.h) AS k
  FROM _sim_cand c WHERE c.fam = 'PP' AND c.control IS NOT NULL AND c.e_pl >= 10 AND (c.e_alm = 0 OR c.e_alm >= 10);

  INSERT INTO _sim_ref (ref, fam, zona, weak, ambas)
  SELECT ref, fam, 'almacen', false, false FROM (SELECT * FROM _sim_cand WHERE fam = 'MP' AND e_alm >= 10 AND e_pl = 0 ORDER BY h LIMIT 60) a
  UNION ALL
  SELECT ref, fam, 'almacen', false, false FROM (SELECT * FROM _sim_cand WHERE fam = 'PP' AND control IS NOT NULL AND e_alm >= 10 AND e_pl = 0 ORDER BY h
                                                 LIMIT 60 - (SELECT count(*) FROM _sim_ppc WHERE e_alm > 0 AND k BETWEEN 10 AND 11)) b
  UNION ALL
  -- PP con Control con saldo en Planta a la que solo se le crea la ubicación de Almacén
  SELECT ref, fam, 'almacen', true, false FROM _sim_ppc WHERE e_alm > 0 AND k BETWEEN 10 AND 11
  UNION ALL
  SELECT ref, fam, 'planta', false, false FROM (SELECT * FROM _sim_cand WHERE fam = 'PP' AND control IS NULL AND e_pl >= 10 ORDER BY h
                                                LIMIT 100 - (SELECT count(*) FROM _sim_ppc WHERE (e_alm > 0 AND k <= 9) OR (e_alm = 0 AND k <= 5))) c
  UNION ALL
  -- PP con Control: saldo en ambos lados (también se ubica en Almacén) y saldo solo en Planta
  SELECT ref, fam, 'planta', false, e_alm > 0 FROM _sim_ppc WHERE (e_alm > 0 AND k <= 9) OR (e_alm = 0 AND k <= 5)
  UNION ALL
  SELECT ref, fam, 'planta', NOT (e_alm = 0 AND e_pl >= 10), e_alm > 0
  FROM (SELECT * FROM _sim_cand WHERE fam = 'MP' AND e_pl > 0 ORDER BY (e_alm = 0 AND e_pl >= 10) DESC, (e_alm = 0) DESC, h LIMIT 20) d;$r$);
 IF n = d THEN RAISE EXCEPTION 'No se encontró la muestra a cambiar'; END IF;
 d := n;
 n := replace(d, $r$'dos_ubicaciones', (SELECT count(*) FROM _sim_ref WHERE dos),$r$, $r$'dos_ubicaciones', (SELECT count(*) FROM _sim_ref WHERE dos),
    'pp_control_ambos_lados', (SELECT COALESCE(jsonb_agg(ref ORDER BY ref), '[]'::jsonb) FROM _sim_ppc WHERE e_alm > 0 AND k <= 9),
    'pp_control_solo_planta', (SELECT COALESCE(jsonb_agg(ref ORDER BY ref), '[]'::jsonb) FROM _sim_ppc WHERE e_alm = 0 AND k <= 5),
    'pp_control_solo_ubicacion_almacen', (SELECT COALESCE(jsonb_agg(ref ORDER BY ref), '[]'::jsonb) FROM _sim_ppc WHERE e_alm > 0 AND k BETWEEN 10 AND 11),$r$);
 IF n = d THEN RAISE EXCEPTION 'No se encontró el resumen a cambiar'; END IF;
 n := replace(n, 'DROP TABLE IF EXISTS _sim_pre_audit,', 'DROP TABLE IF EXISTS _sim_ppc, _sim_pre_audit,');
 EXECUTE n;
END $do$;