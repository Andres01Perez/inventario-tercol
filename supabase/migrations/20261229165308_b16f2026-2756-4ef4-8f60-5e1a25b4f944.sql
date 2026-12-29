ALTER TABLE public.locations ADD COLUMN lio_conteo numeric NULL;
ALTER TABLE public.locations ADD CONSTRAINT locations_lio_conteo_positivo CHECK (lio_conteo IS NULL OR lio_conteo > 0);

CREATE TABLE public.puntos_conteo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bodega_fisica text NOT NULL,
  punto text NOT NULL DEFAULT '',
  activo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX puntos_conteo_unico ON public.puntos_conteo (lower(bodega_fisica), upper(punto));
CREATE INDEX puntos_conteo_punto_idx ON public.puntos_conteo (upper(punto));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.puntos_conteo TO authenticated;
GRANT ALL ON public.puntos_conteo TO service_role;
ALTER TABLE public.puntos_conteo ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Usuarios con rol consultan puntos_conteo" ON public.puntos_conteo FOR SELECT TO authenticated
  USING (public.usuario_con_rol((SELECT auth.uid())));
CREATE POLICY "Superadmin agrega puntos_conteo" ON public.puntos_conteo FOR INSERT TO authenticated
  WITH CHECK (public.is_superadmin((SELECT auth.uid())));
CREATE POLICY "Superadmin cambia puntos_conteo" ON public.puntos_conteo FOR UPDATE TO authenticated
  USING (public.is_superadmin((SELECT auth.uid()))) WITH CHECK (public.is_superadmin((SELECT auth.uid())));
CREATE POLICY "Superadmin quita puntos_conteo" ON public.puntos_conteo FOR DELETE TO authenticated
  USING (public.is_superadmin((SELECT auth.uid())));

CREATE OR REPLACE FUNCTION public.puntos_conteo_normalize() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.bodega_fisica := public.normalize_location_name(NEW.bodega_fisica);
  IF NEW.bodega_fisica IS NULL OR NEW.bodega_fisica = '' THEN RAISE EXCEPTION 'La bodega física es obligatoria'; END IF;
  NEW.punto := upper(btrim(COALESCE(NEW.punto, '')));
  IF length(NEW.punto) > 60 THEN RAISE EXCEPTION 'El punto es demasiado largo'; END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER trg_puntos_conteo_normalize BEFORE INSERT OR UPDATE ON public.puntos_conteo
  FOR EACH ROW EXECUTE FUNCTION public.puntos_conteo_normalize();

INSERT INTO public.puntos_conteo (bodega_fisica, punto) VALUES
  ('Bodega 1',''),('Bodega 1','S'),('Bodega 1','T'),('Bodega 1','U'),('Bodega 1','V'),
  ('Bodega 2',''),('Bodega 2','W'),('Bodega 2','X'),('Bodega 2','Y'),
  ('Bodega 3',''),('Bodega 3','AA'),('Bodega 3','AB'),('Bodega 3','AD'),('Bodega 3','AE'),('Bodega 3','AF'),('Bodega 3','AG'),('Bodega 3','AH'),('Bodega 3','N'),
  ('Bodega 4',''),('Bodega 4','AJ'),('Bodega 4','AK'),('Bodega 4','AL'),('Bodega 4','AM'),('Bodega 4','AN'),('Bodega 4','AQ'),('Bodega 4','O'),
  ('Bodega 5',''),('Bodega 5','AW'),
  ('Bodega 7',''),('Bodega 7','AR'),('Bodega 7','AS'),('Bodega 7','AU'),('Bodega 7','AV'),
  ('Almacén','');

CREATE OR REPLACE FUNCTION public.ubicaciones_importar(
  _inventory_id uuid, _filas jsonb, _aplicar boolean DEFAULT false, _archivo text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role public.app_role;
  v_status text;
  v_adm_alm uuid[]; v_adm_pl uuid[]; v_adms uuid[];
  v_admin_alm uuid; v_admin_pl uuid;
  r jsonb;
  v_res jsonb[] := '{}';
  v_vistas jsonb := '{}'::jsonb;
  v_hoja text; v_fila int; v_ref text; v_tipo text; v_bod text; v_punto text; v_met text; v_lio numeric; v_sub text;
  v_piso text; v_ubic text; v_ue numeric;
  v_adv text[]; v_estado text; v_motivo text; v_fc text;
  m record; e record; pe record;
  v_sug text; v_n int; v_b text; v_otras text; v_en_bod boolean; v_p_aqui boolean;
  v_clave text; v_existe boolean; v_fijo boolean; v_p_prev text; v_punto_final text;
  v_met_f text; v_lio_f numeric; v_sub_f text; v_cambia_punto boolean; v_lider uuid;
  v_creadas int := 0; v_actualizadas int := 0;
  v_ubic_f text; v_ue_f numeric;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  v_role := public.get_user_role(v_uid);
  IF v_role IS NULL OR v_role::text NOT IN ('superadmin', 'admin', 'admin_mp', 'admin_pp') THEN
    RAISE EXCEPTION 'No tiene permiso para importar ubicaciones';
  END IF;
  SELECT status INTO v_status FROM public.inventories WHERE id = _inventory_id;
  IF v_status IS NULL THEN RAISE EXCEPTION 'El inventario no existe'; END IF;
  IF v_status <> 'abierto' THEN RAISE EXCEPTION 'El inventario está cerrado: no se pueden importar ubicaciones'; END IF;
  IF _filas IS NULL OR jsonb_typeof(_filas) <> 'array' THEN RAISE EXCEPTION 'Filas inválidas'; END IF;
  IF jsonb_array_length(_filas) > 20000 THEN RAISE EXCEPTION 'El archivo tiene demasiadas filas'; END IF;

  SELECT COALESCE(array_agg(user_id), '{}') INTO v_adm_alm FROM public.user_roles WHERE role = 'admin_mp';
  SELECT COALESCE(array_agg(user_id), '{}') INTO v_adm_pl FROM public.user_roles WHERE role = 'admin_pp';
  v_admin_alm := public.get_bodega_admin('almacen');
  v_admin_pl := public.get_bodega_admin('planta');

  FOR r IN SELECT value FROM jsonb_array_elements(_filas) WITH ORDINALITY AS t(value, ord) ORDER BY ord LOOP
    v_hoja := lower(COALESCE(r->>'hoja', ''));
    v_fila := NULLIF(r->>'fila', '')::int;
    v_ref := NULLIF(btrim(COALESCE(r->>'referencia', '')), '');
    v_adv := ARRAY(SELECT jsonb_array_elements_text(COALESCE(r->'avisos', '[]'::jsonb)));
    v_estado := NULL; v_motivo := NULL; v_fc := NULL;
    v_bod := NULL; v_punto := NULL; v_met := NULL; v_lio := NULL; v_punto_final := NULL;

    IF v_hoja NOT IN ('almacen', 'planta', 'pt') THEN
      v_estado := 'error'; v_motivo := 'Hoja no reconocida';
    ELSIF NOT (v_role::text IN ('superadmin', 'admin')
               OR (v_role = 'admin_mp' AND v_hoja = 'almacen')
               OR (v_role = 'admin_pp' AND v_hoja = 'planta')) THEN
      v_estado := 'no_procesada'; v_motivo := 'No procesada por tu rol';
    ELSIF v_ref IS NULL THEN
      v_estado := 'error'; v_motivo := 'La referencia está vacía';
    ELSIF COALESCE(r->>'error', '') <> '' THEN
      v_estado := 'error'; v_motivo := r->>'error';
    ELSIF v_hoja = 'pt' THEN
      -- ===== Producto terminado =====
      v_piso := NULLIF(btrim(COALESCE(r->>'piso', '')), '');
      v_ubic := NULLIF(btrim(COALESCE(r->>'ubic', '')), '');
      v_ue := NULLIF(r->>'ue', '')::numeric;
      v_bod := v_piso; v_punto := v_ubic;
      IF NOT EXISTS (SELECT 1 FROM public.pt_master WHERE inventory_id = _inventory_id AND referencia = v_ref) THEN
        SELECT referencia INTO v_sug FROM public.pt_master
        WHERE inventory_id = _inventory_id
          AND lower(regexp_replace(referencia, '\s+', '', 'g')) = lower(regexp_replace(v_ref, '\s+', '', 'g')) LIMIT 1;
        v_estado := 'error';
        v_motivo := 'La referencia no está en la maestra de PT' || COALESCE('. ¿Quisiste decir "' || v_sug || '"?', '');
      ELSIF v_piso IS NULL THEN
        v_estado := 'pendiente'; v_motivo := 'Sin piso';
      ELSE
        v_clave := 'pt|' || v_ref || '|' || lower(v_piso);
        IF v_vistas ? v_clave THEN
          v_estado := 'repetida'; v_motivo := 'Repetida en el archivo: se tomó la fila ' || (v_vistas->>v_clave);
        ELSE
          v_vistas := v_vistas || jsonb_build_object(v_clave, v_fila);
          SELECT * INTO pe FROM public.pt_locations
          WHERE inventory_id = _inventory_id AND referencia = v_ref AND lower(btrim(piso)) = lower(v_piso)
          ORDER BY created_at, id LIMIT 1;
          IF NOT FOUND THEN
            v_estado := 'crear';
            IF _aplicar THEN
              INSERT INTO public.pt_locations (inventory_id, referencia, piso, ubic, ue, assigned_supervisor_id)
              VALUES (_inventory_id, v_ref, v_piso, v_ubic, v_ue,
                      (SELECT supervisor_id FROM public.pt_floor_assignments WHERE inventory_id = _inventory_id AND piso = v_piso));
              v_creadas := v_creadas + 1;
            END IF;
          ELSE
            v_ubic_f := COALESCE(v_ubic, pe.ubic); v_ue_f := COALESCE(v_ue, pe.ue);
            IF v_ubic_f IS DISTINCT FROM pe.ubic OR v_ue_f IS DISTINCT FROM pe.ue THEN
              v_estado := 'actualizar';
              IF _aplicar THEN
                UPDATE public.pt_locations SET ubic = v_ubic_f, ue = v_ue_f WHERE id = pe.id;
                INSERT INTO public.audit_logs (master_reference, user_id, action_type, old_data, new_data)
                VALUES (v_ref, v_uid, 'importar_ubicacion_actualizada',
                        jsonb_build_object('location_id', pe.id, 'familia', 'PT', 'piso', pe.piso, 'ubic', pe.ubic, 'ue', pe.ue),
                        jsonb_build_object('location_id', pe.id, 'familia', 'PT', 'piso', pe.piso, 'ubic', v_ubic_f, 'ue', v_ue_f, 'archivo', _archivo, 'fila', v_fila));
                v_actualizadas := v_actualizadas + 1;
              END IF;
            ELSE
              v_estado := 'sin_cambios';
            END IF;
          END IF;
        END IF;
      END IF;
    ELSE
      -- ===== MP / PP (Almacén o Planta) =====
      v_tipo := upper(NULLIF(btrim(COALESCE(r->>'tipo', '')), ''));
      IF v_tipo = 'INSUMO' THEN v_tipo := 'MP'; END IF;
      v_bod := public.normalize_location_name(NULLIF(btrim(COALESCE(r->>'bodega', '')), ''));
      v_punto := upper(NULLIF(btrim(COALESCE(r->>'punto', '')), ''));
      v_met := NULLIF(btrim(COALESCE(r->>'metodo', '')), '');
      v_lio := NULLIF(r->>'lio', '')::numeric;
      v_sub := NULLIF(btrim(COALESCE(r->>'subcategoria', '')), '');
      v_adms := CASE WHEN v_hoja = 'almacen' THEN v_adm_alm ELSE v_adm_pl END;

      SELECT material_type, control INTO m FROM public.inventory_master
      WHERE inventory_id = _inventory_id AND referencia = v_ref;
      IF NOT FOUND THEN
        SELECT referencia INTO v_sug FROM public.inventory_master
        WHERE inventory_id = _inventory_id
          AND lower(regexp_replace(referencia, '\s+', '', 'g')) = lower(regexp_replace(v_ref, '\s+', '', 'g')) LIMIT 1;
        v_estado := 'error';
        v_motivo := 'La referencia no está en la maestra del inventario' || COALESCE('. ¿Quisiste decir "' || v_sug || '"?', '');
      ELSIF m.material_type = 'PP' AND m.control IS NOT NULL AND v_hoja = 'planta' THEN
        v_estado := 'error';
        v_motivo := 'PP con Control: se audita en Almacén. Pásala a la hoja Almacen (el Control del ERP manda).';
      ELSIF m.material_type = 'PP' AND m.control IS NULL AND v_hoja = 'almacen' THEN
        v_estado := 'error';
        v_motivo := 'PP sin Control: se audita en Planta. Pásala a la hoja Produccion (el Control del ERP manda).';
      ELSIF v_met IS NOT NULL AND v_met NOT IN ('UNA A UNA', 'POR LIOS', 'TARADO', 'MEDIDO') THEN
        v_estado := 'error'; v_motivo := 'Método de conteo no válido: ' || v_met;
      ELSIF v_lio IS NOT NULL AND v_lio <= 0 THEN
        v_estado := 'error'; v_motivo := 'El lío de conteo debe ser mayor que 0';
      ELSIF (v_hoja = 'almacen' AND v_admin_alm IS NULL) OR (v_hoja = 'planta' AND v_admin_pl IS NULL) THEN
        v_estado := 'error';
        v_motivo := 'No hay administrador de ' || CASE WHEN v_hoja = 'almacen' THEN 'Almacén' ELSE 'Planta' END || ' configurado';
      ELSE
        IF v_tipo IS NOT NULL AND v_tipo <> m.material_type::text THEN
          v_adv := v_adv || ('Tipo ' || v_tipo || ' en el archivo, ' || m.material_type::text || ' en la maestra: manda la maestra');
        END IF;
        IF v_met = 'POR LIOS' AND v_lio IS NULL THEN
          v_adv := v_adv || 'POR LIOS sin lío de conteo'::text;
        ELSIF v_lio IS NOT NULL AND v_met IS DISTINCT FROM 'POR LIOS' THEN
          v_adv := v_adv || 'Lío de conteo ignorado: el método no es POR LIOS'::text;
          v_lio := NULL;
        END IF;

        IF v_bod IS NULL AND v_punto IS NOT NULL THEN
          SELECT count(DISTINCT lower(bodega_fisica)), min(bodega_fisica) INTO v_n, v_b
          FROM public.puntos_conteo WHERE activo AND punto <> '' AND upper(punto) = v_punto;
          IF v_n = 1 THEN
            v_bod := v_b;
            v_adv := v_adv || ('Bodega inferida por el punto: ' || v_b);
          END IF;
        END IF;

        IF v_bod IS NULL OR v_punto IS NULL THEN
          v_estado := 'pendiente';
          v_motivo := CASE WHEN v_bod IS NULL AND v_punto IS NULL THEN 'Sin bodega ni ubicación'
                           WHEN v_bod IS NULL THEN 'Sin bodega' ELSE 'Sin ubicación' END;
        ELSIF lower(v_bod) = 'ajuste de cierre' THEN
          v_estado := 'error'; v_motivo := 'AJUSTE DE CIERRE no es una bodega física';
        ELSE
          v_en_bod := EXISTS (SELECT 1 FROM public.puntos_conteo WHERE activo AND lower(bodega_fisica) = lower(v_bod));
          v_p_aqui := EXISTS (SELECT 1 FROM public.puntos_conteo WHERE activo AND lower(bodega_fisica) = lower(v_bod) AND upper(punto) = v_punto);
          v_otras := NULL;
          IF NOT v_p_aqui THEN
            SELECT string_agg(DISTINCT bodega_fisica, ', ') INTO v_otras
            FROM public.puntos_conteo WHERE activo AND punto <> '' AND upper(punto) = v_punto;
          END IF;

          IF v_otras IS NOT NULL THEN
            v_estado := 'error';
            v_motivo := 'El punto ' || v_punto || ' pertenece a ' || v_otras || ', no a ' || v_bod;
          ELSE
            IF NOT v_p_aqui THEN
              IF NOT v_en_bod THEN
                v_fc := 'bodega'; v_adv := v_adv || ('La bodega ' || v_bod || ' no está en el catálogo');
              ELSE
                v_fc := 'punto'; v_adv := v_adv || ('El punto ' || v_punto || ' no está en el catálogo de ' || v_bod);
              END IF;
            END IF;

            v_clave := v_hoja || '|' || v_ref || '|' || lower(v_bod);
            IF v_vistas ? v_clave THEN
              v_estado := 'repetida'; v_motivo := 'Repetida en el archivo: se tomó la fila ' || (v_vistas->>v_clave);
            ELSE
              v_vistas := v_vistas || jsonb_build_object(v_clave, v_fila);

              SELECT l.id, l.punto_referencia, l.metodo_conteo, l.lio_conteo, l.subcategoria INTO e
              FROM public.locations l
              WHERE l.inventory_id = _inventory_id AND l.master_reference = v_ref AND l.activo
                AND l.assigned_admin_id = ANY (v_adms)
                AND lower(public.normalize_location_name(NULLIF(btrim(l.location_name), ''))) = lower(v_bod)
              ORDER BY l.created_at, l.id LIMIT 1;
              v_existe := FOUND;

              -- El punto queda fijo si la referencia ya tiene conteos o validación en esa bodega física
              v_fijo := EXISTS (
                SELECT 1 FROM public.locations g
                WHERE g.inventory_id = _inventory_id AND g.master_reference = v_ref
                  AND lower(public.normalize_location_name(NULLIF(btrim(g.location_name), ''))) = lower(v_bod)
                  AND (g.validated_at_round IS NOT NULL
                       OR EXISTS (SELECT 1 FROM public.inventory_counts c WHERE c.location_id = g.id)));
              v_p_prev := NULL;
              SELECT upper(btrim(g.punto_referencia)) INTO v_p_prev FROM public.locations g
              WHERE g.inventory_id = _inventory_id AND g.master_reference = v_ref
                AND lower(public.normalize_location_name(NULLIF(btrim(g.location_name), ''))) = lower(v_bod)
                AND g.punto_referencia IS NOT NULL AND btrim(g.punto_referencia) <> ''
              ORDER BY g.created_at, g.id LIMIT 1;

              IF v_fijo THEN
                v_punto_final := COALESCE(CASE WHEN v_existe THEN upper(NULLIF(btrim(e.punto_referencia), '')) END, v_p_prev, v_punto);
                IF v_punto_final <> v_punto THEN
                  v_adv := v_adv || ('Ya tiene conteos: el punto sigue en ' || v_punto_final || '. Para cambiarlo use "Mover de punto".');
                END IF;
              ELSE
                v_punto_final := v_punto;
              END IF;

              IF NOT v_existe THEN
                v_estado := 'crear';
                IF _aplicar THEN
                  SELECT count(DISTINCT g.assigned_supervisor_id), (array_agg(DISTINCT g.assigned_supervisor_id))[1]
                  INTO v_n, v_lider
                  FROM public.locations g
                  WHERE g.inventory_id = _inventory_id AND g.activo AND g.assigned_supervisor_id IS NOT NULL
                    AND g.assigned_admin_id = ANY (v_adms)
                    AND upper(btrim(COALESCE(g.punto_referencia, ''))) = v_punto_final
                    AND lower(public.normalize_location_name(NULLIF(btrim(g.location_name), ''))) = lower(v_bod);
                  IF v_n IS DISTINCT FROM 1 THEN v_lider := NULL; END IF;

                  IF NOT v_fijo THEN PERFORM set_config('app.mover_punto', '1', true); END IF;
                  INSERT INTO public.locations (inventory_id, master_reference, location_name, punto_referencia,
                                                metodo_conteo, lio_conteo, subcategoria, assigned_admin_id, assigned_supervisor_id, activo, terminado)
                  VALUES (_inventory_id, v_ref, v_bod, v_punto_final, v_met, v_lio, v_sub,
                          CASE WHEN v_hoja = 'almacen' THEN v_admin_alm ELSE v_admin_pl END, v_lider, true, false);
                  IF NOT v_fijo AND v_p_prev IS DISTINCT FROM v_punto_final AND v_p_prev IS NOT NULL THEN
                    UPDATE public.locations g SET punto_referencia = v_punto_final
                    WHERE g.inventory_id = _inventory_id AND g.master_reference = v_ref
                      AND lower(public.normalize_location_name(NULLIF(btrim(g.location_name), ''))) = lower(v_bod);
                  END IF;
                  PERFORM set_config('app.mover_punto', '', true);
                  v_creadas := v_creadas + 1;
                END IF;
              ELSE
                v_met_f := COALESCE(v_met, e.metodo_conteo);
                v_lio_f := CASE WHEN v_met IS NULL THEN e.lio_conteo ELSE v_lio END;
                v_sub_f := COALESCE(v_sub, e.subcategoria);
                v_cambia_punto := upper(btrim(COALESCE(e.punto_referencia, ''))) <> v_punto_final;
                IF v_cambia_punto OR v_met_f IS DISTINCT FROM e.metodo_conteo
                   OR v_lio_f IS DISTINCT FROM e.lio_conteo OR v_sub_f IS DISTINCT FROM e.subcategoria THEN
                  v_estado := 'actualizar';
                  IF _aplicar THEN
                    PERFORM set_config('app.mover_punto', '1', true);
                    UPDATE public.locations SET metodo_conteo = v_met_f, lio_conteo = v_lio_f, subcategoria = v_sub_f
                    WHERE id = e.id;
                    IF v_cambia_punto THEN
                      UPDATE public.locations g SET punto_referencia = v_punto_final
                      WHERE g.inventory_id = _inventory_id AND g.master_reference = v_ref
                        AND lower(public.normalize_location_name(NULLIF(btrim(g.location_name), ''))) = lower(v_bod);
                    END IF;
                    PERFORM set_config('app.mover_punto', '', true);
                    INSERT INTO public.audit_logs (master_reference, user_id, action_type, old_data, new_data)
                    VALUES (v_ref, v_uid, 'importar_ubicacion_actualizada',
                            jsonb_build_object('location_id', e.id, 'bodega', v_hoja, 'ubicacion', v_bod, 'punto_referencia', e.punto_referencia,
                                               'metodo_conteo', e.metodo_conteo, 'lio_conteo', e.lio_conteo, 'subcategoria', e.subcategoria),
                            jsonb_build_object('location_id', e.id, 'bodega', v_hoja, 'ubicacion', v_bod, 'punto_referencia', v_punto_final,
                                               'metodo_conteo', v_met_f, 'lio_conteo', v_lio_f, 'subcategoria', v_sub_f,
                                               'archivo', _archivo, 'fila', v_fila));
                    v_actualizadas := v_actualizadas + 1;
                  END IF;
                ELSE
                  v_estado := 'sin_cambios';
                END IF;
              END IF;
            END IF;
          END IF;
        END IF;
      END IF;
    END IF;

    v_res := v_res || jsonb_build_object(
      'hoja', v_hoja, 'fila', v_fila, 'referencia', v_ref, 'estado', v_estado, 'motivo', v_motivo,
      'advertencias', to_jsonb(v_adv), 'bodega', v_bod, 'punto', COALESCE(v_punto_final, v_punto),
      'metodo', v_met, 'lio', v_lio, 'fuera_catalogo', v_fc);
  END LOOP;

  IF _aplicar AND (v_creadas > 0 OR v_actualizadas > 0) THEN
    INSERT INTO public.audit_logs (master_reference, user_id, action_type, new_data)
    VALUES ('IMPORTACION UBICACIONES', v_uid, 'importar_ubicaciones',
            jsonb_build_object('inventory_id', _inventory_id, 'archivo', _archivo,
                               'creadas', v_creadas, 'actualizadas', v_actualizadas, 'filas', jsonb_array_length(_filas)));
  END IF;

  RETURN jsonb_build_object('aplicado', _aplicar, 'creadas', v_creadas, 'actualizadas', v_actualizadas, 'filas', to_jsonb(v_res));
END $$;

REVOKE ALL ON FUNCTION public.ubicaciones_importar(uuid, jsonb, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ubicaciones_importar(uuid, jsonb, boolean, text) TO authenticated;