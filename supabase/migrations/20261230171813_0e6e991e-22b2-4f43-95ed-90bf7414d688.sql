DO $do$
DECLARE d text; n text; p record;
BEGIN
 SELECT pg_get_functiondef('public.simulacion_generar(uuid,integer,uuid)'::regprocedure) INTO d;
 FOR p IN SELECT * FROM (VALUES
   (1, $r$SELECT c.ref, c.fam, c.e_alm, c.e_pl, row_number() OVER (PARTITION BY (c.e_alm > 0) ORDER BY c.h) AS k
  FROM _sim_cand c WHERE c.fam = 'PP' AND c.control IS NOT NULL AND c.e_pl >= 10 AND (c.e_alm = 0 OR c.e_alm >= 10);$r$,
       $r$SELECT q.*, CASE WHEN q.e_alm = 0 THEN CASE WHEN q.k <= 5 THEN 'solo_planta' END
                       WHEN q.n >= 3 AND q.k > LEAST(q.n, 11) - 2 AND q.k <= 11 THEN 'solo_ubic_alm'
                       WHEN q.k <= 9 THEN 'ambos' END AS grupo
  FROM (SELECT c.ref, c.fam, c.e_alm, c.e_pl, row_number() OVER (PARTITION BY (c.e_alm > 0) ORDER BY c.h) AS k,
               count(*) OVER (PARTITION BY (c.e_alm > 0)) AS n
        FROM _sim_cand c WHERE c.fam = 'PP' AND c.control IS NOT NULL AND c.e_pl >= 10 AND (c.e_alm = 0 OR c.e_alm >= 10)) q;$r$),
   (2, '(e_alm > 0 AND k <= 9) OR (e_alm = 0 AND k <= 5)', $r$grupo IN ('ambos', 'solo_planta')$r$),
   (3, 'e_alm > 0 AND k BETWEEN 10 AND 11', $r$grupo = 'solo_ubic_alm'$r$),
   (4, 'e_alm > 0 AND k <= 9', $r$grupo = 'ambos'$r$),
   (5, 'e_alm = 0 AND k <= 5', $r$grupo = 'solo_planta'$r$)) t(o, a, b) ORDER BY o LOOP
   n := replace(d, p.a, p.b);
   IF n = d THEN RAISE EXCEPTION 'No se encontró el punto %', p.o; END IF;
   d := n;
 END LOOP;
 EXECUTE d;
END $do$;