DO $do$
DECLARE d text; n text;
BEGIN
  SELECT pg_get_functiondef('public.simulacion_generar(uuid, integer, uuid)'::regprocedure) INTO d;
  n := replace(d, $a$WHEN rn <= a5 THEN (CASE WHEN zona <> 'pt' AND rn - a4 > ceil(n5 / 2.0) THEN 1 ELSE 0 END)$a$,
                  $a$WHEN rn <= a5 THEN (CASE WHEN zona <> 'pt' AND rn = a5 THEN 2 WHEN zona <> 'pt' AND rn - a4 > ceil(n5 / 2.0) THEN 1 ELSE 0 END)$a$);
  IF n = d THEN RAISE EXCEPTION 'cambio 1 no aplicado'; END IF; d := n;
  n := replace(d, $a$FROM _sim_unit u WHERE u.scen = 5 AND u.sub = 1 AND u.bodega <> 'pt'$a$, $a$FROM _sim_unit u WHERE u.scen = 5 AND u.sub IN (1, 2) AND u.bodega <> 'pt'$a$);
  IF n = d THEN RAISE EXCEPTION 'cambio 2 no aplicado'; END IF; d := n;
  n := replace(d, $a$AND NOT (i = 4 AND scen = 5 AND sub = 1)$a$, $a$AND NOT (i = 4 AND scen = 5 AND sub IN (1, 2))$a$);
  IF n = d THEN RAISE EXCEPTION 'cambio 3 no aplicado'; END IF; d := n;
  n := replace(d, $a$FROM _sim_unit WHERE scen = 5 AND sub = 1 AND bodega <> 'pt'$a$, $a$FROM _sim_unit WHERE scen = 5 AND sub IN (1, 2) AND bodega <> 'pt'$a$);
  IF n = d THEN RAISE EXCEPTION 'cambio 4 no aplicado'; END IF;
  EXECUTE n;
END $do$;
REVOKE ALL ON FUNCTION public.simulacion_generar(uuid, integer, uuid) FROM PUBLIC, anon, authenticated;