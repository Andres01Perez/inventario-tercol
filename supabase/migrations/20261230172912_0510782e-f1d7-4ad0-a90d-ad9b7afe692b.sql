DO $do$
DECLARE d text; n text;
BEGIN
 SELECT pg_get_functiondef('public.simulacion_generar(uuid,integer,uuid)'::regprocedure) INTO d;
 n := replace(d, 'OR (q.scen = 1 AND q.k = 2));', 'OR (q.scen = 1 AND q.k = 2) OR (q.scen = 6 AND q.k = 1));');
 IF n = d THEN RAISE EXCEPTION 'No se encontró la regla de dos ubicaciones'; END IF;
 d := n;
 n := replace(d, '  -- Rondas: guardar conteos como la transcripción y validar como la app', $r$  -- Referencia pendiente compartida: una ubicación con C1 y C2 y la otra solo con C1 ("esperando otra ubicación")
  INSERT INTO _sim_cnt (loc_id, pt, ref, scen, sub, ronda, qty)
  SELECT c.loc_id, c.pt, c.ref, c.scen, c.sub, 2, c.qty
  FROM _sim_cnt c JOIN _sim_loc l ON l.loc_id = c.loc_id
  WHERE c.scen = 6 AND c.sub = 0 AND c.ronda = 1 AND NOT c.pt AND l.idx = 1 AND l.frac < 1;

  -- Rondas: guardar conteos como la transcripción y validar como la app$r$);
 IF n = d THEN RAISE EXCEPTION 'No se encontró el punto de los conteos'; END IF;
 EXECUTE n;
END $do$;