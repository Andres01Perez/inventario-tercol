ALTER POLICY simulacion_lotes_read ON public.simulacion_lotes USING (public.is_superadmin((SELECT auth.uid())));
ALTER POLICY simulacion_items_read ON public.simulacion_items USING (public.is_superadmin((SELECT auth.uid())));
ALTER FUNCTION public.simulacion_activa(uuid) SECURITY INVOKER;
CREATE OR REPLACE FUNCTION public.simulacion__fila(_tipo text, _inv uuid, _ref text, _id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO 'public' AS $$
DECLARE j jsonb;
BEGIN
 CASE _tipo
 WHEN 'master_final' THEN SELECT to_jsonb(m) INTO j FROM inventory_master m WHERE inventory_id=_inv AND referencia=_ref;
 WHEN 'pt_master_final' THEN SELECT to_jsonb(m) INTO j FROM pt_master m WHERE inventory_id=_inv AND referencia=_ref;
 WHEN 'location' THEN SELECT to_jsonb(m) INTO j FROM locations m WHERE id=_id;
 WHEN 'pt_location' THEN SELECT to_jsonb(m) INTO j FROM pt_locations m WHERE id=_id;
 WHEN 'count' THEN SELECT to_jsonb(m) INTO j FROM inventory_counts m WHERE id=_id;
 WHEN 'pt_count' THEN SELECT to_jsonb(m) INTO j FROM pt_counts m WHERE id=_id;
 WHEN 'validated' THEN SELECT to_jsonb(m) INTO j FROM validated_counts m WHERE id=_id;
 WHEN 'pt_validated' THEN SELECT to_jsonb(m) INTO j FROM pt_validated_counts m WHERE id=_id;
 WHEN 'piso' THEN SELECT to_jsonb(m) INTO j FROM pt_floor_assignments m WHERE id=_id;
 WHEN 'audit_log' THEN SELECT to_jsonb(m) INTO j FROM audit_logs m WHERE id=_id;
 ELSE RAISE EXCEPTION 'Tipo de simulación inválido'; END CASE;
 RETURN j;
END $$;
REVOKE ALL ON FUNCTION public.simulacion__fila(text,uuid,text,uuid) FROM PUBLIC,anon,authenticated;

-- Solo restaura una fecha de una foto previa protegida durante la limpieza autorizada.
CREATE OR REPLACE FUNCTION public.simulacion__restaurar_fecha()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE l uuid; d jsonb;
BEGIN
 IF coalesce(current_setting('app.simulacion_limpiar',true),'')='' THEN RETURN NEW; END IF;
 IF NOT public.is_superadmin(auth.uid()) OR public.en_modo_ver_como() THEN RAISE EXCEPTION 'Sin permiso para restaurar simulación'; END IF;
 l := current_setting('app.simulacion_limpiar',true)::uuid;
 SELECT i.datos INTO d FROM simulacion_items i JOIN simulacion_lotes s ON s.id=i.lote_id
 WHERE s.id=l AND s.estado='activa' AND s.inventory_id=NEW.inventory_id AND i.referencia=NEW.referencia
 AND i.tipo=CASE WHEN TG_TABLE_NAME='inventory_master' THEN 'master' ELSE 'pt_master' END;
 IF d IS NOT NULL THEN NEW.updated_at := (d->>'updated_at')::timestamptz; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.simulacion__restaurar_fecha() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER zz_simulacion_restaurar_fecha BEFORE UPDATE ON public.inventory_master FOR EACH ROW EXECUTE FUNCTION public.simulacion__restaurar_fecha();
CREATE TRIGGER zz_simulacion_restaurar_fecha BEFORE UPDATE ON public.pt_master FOR EACH ROW EXECUTE FUNCTION public.simulacion__restaurar_fecha();

DO $do$
DECLARE d text; n text;
BEGIN
 SELECT pg_get_functiondef('public.simulacion_generar(uuid,integer,uuid)'::regprocedure) INTO d;
 n:=replace(d, $a$'escenario', s.scen, 'variante', s.sub, 'zona', s.zona$a$, $a$'updated_at', m.updated_at, 'escenario', s.scen, 'variante', s.sub, 'zona', s.zona$a$);
 IF n=d THEN RAISE EXCEPTION 'Foto previa no aplicada'; END IF; d:=n;
 n:=replace(d, $a$  v_res := jsonb_build_object(
    'lote', v_lote$a$, $b$  INSERT INTO simulacion_items (lote_id,tipo,item_id)
  SELECT v_lote,'validated',c.id FROM validated_counts c WHERE c.location_id IN (SELECT item_id FROM simulacion_items WHERE lote_id=v_lote AND tipo='location');
  INSERT INTO simulacion_items (lote_id,tipo,item_id)
  SELECT v_lote,'pt_validated',c.id FROM pt_validated_counts c WHERE c.location_id IN (SELECT item_id FROM simulacion_items WHERE lote_id=v_lote AND tipo='pt_location');
  INSERT INTO simulacion_items (lote_id,tipo,referencia)
  SELECT v_lote,'master_final',referencia FROM simulacion_items WHERE lote_id=v_lote AND tipo IN ('master','master_creada');
  INSERT INTO simulacion_items (lote_id,tipo,referencia)
  SELECT v_lote,'pt_master_final',referencia FROM simulacion_items WHERE lote_id=v_lote AND tipo IN ('pt_master','pt_master_creada');
  UPDATE audit_logs a SET new_data=coalesce(a.new_data,'{}'::jsonb)||jsonb_build_object('simulacion_lote_id',v_lote)
  WHERE a.id IN (SELECT item_id FROM simulacion_items WHERE lote_id=v_lote AND tipo='audit_log');
  UPDATE simulacion_items i SET datos=public.simulacion__fila(i.tipo,_inventory_id,i.referencia,i.item_id)
  WHERE lote_id=v_lote AND tipo NOT IN ('master','pt_master','master_creada','pt_master_creada');
  v_res := jsonb_build_object(
    'lote', v_lote$b$);
 IF n=d THEN RAISE EXCEPTION 'Foto posterior no aplicada'; END IF;
 EXECUTE n;
 SELECT pg_get_functiondef('public.simulacion_limpiar(uuid)'::regprocedure) INTO d;
 n:=replace(d,$a$  -- Nada ajeno a la simulación en las referencias tocadas$a$,$b$  -- Bloquea modificaciones de las mismas filas, no solo inserciones ajenas.
  PERFORM 1 FROM inventory_master m WHERE m.inventory_id=_inventory_id AND m.referencia IN
    (SELECT referencia FROM simulacion_items WHERE lote_id=v_lote AND tipo='master_final') FOR UPDATE;
  PERFORM 1 FROM pt_master m WHERE m.inventory_id=_inventory_id AND m.referencia IN
    (SELECT referencia FROM simulacion_items WHERE lote_id=v_lote AND tipo='pt_master_final') FOR UPDATE;
  PERFORM 1 FROM locations l WHERE id IN (SELECT item_id FROM simulacion_items WHERE lote_id=v_lote AND tipo='location') FOR UPDATE;
  PERFORM 1 FROM pt_locations l WHERE id IN (SELECT item_id FROM simulacion_items WHERE lote_id=v_lote AND tipo='pt_location') FOR UPDATE;
  PERFORM 1 FROM inventory_counts l WHERE id IN (SELECT item_id FROM simulacion_items WHERE lote_id=v_lote AND tipo='count') FOR UPDATE;
  PERFORM 1 FROM pt_counts l WHERE id IN (SELECT item_id FROM simulacion_items WHERE lote_id=v_lote AND tipo='pt_count') FOR UPDATE;
  PERFORM 1 FROM validated_counts l WHERE id IN (SELECT item_id FROM simulacion_items WHERE lote_id=v_lote AND tipo='validated') FOR UPDATE;
  PERFORM 1 FROM pt_validated_counts l WHERE id IN (SELECT item_id FROM simulacion_items WHERE lote_id=v_lote AND tipo='pt_validated') FOR UPDATE;
  SELECT string_agg(DISTINCT coalesce(i.referencia,i.tipo||':'||i.item_id),', ') INTO v_ajenas
  FROM simulacion_items i WHERE lote_id=v_lote AND tipo NOT IN ('master','pt_master','master_creada','pt_master_creada')
    AND datos IS DISTINCT FROM public.simulacion__fila(i.tipo,_inventory_id,i.referencia,i.item_id);
  IF v_ajenas IS NOT NULL THEN RAISE EXCEPTION 'No se borró nada: cambios posteriores a la simulación: %',v_ajenas; END IF;
  IF EXISTS (SELECT 1 FROM validated_counts c WHERE location_id IN (SELECT item_id FROM simulacion_items WHERE lote_id=v_lote AND tipo='location')
     AND id NOT IN (SELECT item_id FROM simulacion_items WHERE lote_id=v_lote AND tipo='validated'))
   OR EXISTS (SELECT 1 FROM pt_validated_counts c WHERE location_id IN (SELECT item_id FROM simulacion_items WHERE lote_id=v_lote AND tipo='pt_location')
     AND id NOT IN (SELECT item_id FROM simulacion_items WHERE lote_id=v_lote AND tipo='pt_validated')) THEN
    RAISE EXCEPTION 'No se borró nada: validaciones posteriores a la simulación'; END IF;
  -- Nada ajeno a la simulación en las referencias tocadas$b$);
 IF n=d THEN RAISE EXCEPTION 'Control posterior no aplicado'; END IF; d:=n;
 n:=replace(d,$a$  UPDATE inventory_master m SET
    status_slug$a$,$b$  PERFORM set_config('app.simulacion_limpiar',v_lote::text,true);
  UPDATE inventory_master m SET
    status_slug$b$);
 IF n=d THEN RAISE EXCEPTION 'Restauración no aplicada'; END IF; d:=n;
 n:=replace(d,$a$  GET DIAGNOSTICS n_ptref = ROW_COUNT;$a$,$b$  GET DIAGNOSTICS n_ptref = ROW_COUNT;
  PERFORM set_config('app.simulacion_limpiar','',true);$b$);
 IF n=d THEN RAISE EXCEPTION 'Fin restauración no aplicado'; END IF;
 EXECUTE n;
END $do$;
REVOKE ALL ON FUNCTION public.simulacion_generar(uuid,integer,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.simulacion_limpiar(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.simulacion_limpiar(uuid) TO authenticated;