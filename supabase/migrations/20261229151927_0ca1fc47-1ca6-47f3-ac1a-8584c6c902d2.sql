CREATE OR REPLACE FUNCTION public.erp__prueba_tmp(_token text, _datos jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public SET statement_timeout TO '180s' AS $$
DECLARE
  v_inv uuid := '9e31f1c5-24f6-42c8-b7d1-803b2d65cc31'; v_cerr uuid := '5d59a988-cb01-4cee-8325-85a51de73f10';
  v_su uuid; o jsonb := '{}'::jsonb; x jsonb; v_res jsonb; t0 timestamptz; v_e text;
  v_costos0 text; v_costos1 text; v_loc0 text; v_loc1 text; v_erp0 text; v_erp1 text;
  v_pp text; v_mp text; v_loc uuid; v_d3 jsonb; c1 uuid; c2 uuid; c3 uuid; v_alm0 numeric; v_mpj0 jsonb;
BEGIN
  IF _token IS DISTINCT FROM 'd1a0d48d712f5b9175a72d89baca8d60' THEN RAISE EXCEPTION 'No autorizado'; END IF;
  BEGIN
    SELECT user_id INTO v_su FROM public.user_roles WHERE role = 'superadmin' LIMIT 1;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_su, 'role', 'authenticated')::text, true);

    SELECT md5(string_agg(referencia || '|' || coalesce(costo_u_mp::text, '') || '|' || coalesce(costo_u_pp::text, '') || '|' || coalesce(mp_costo::text, '') || '|' ||
           coalesce(mo_costo::text, '') || '|' || coalesce(servicio::text, '') || '|' || coalesce(costo_t::text, ''), ';' ORDER BY referencia)), count(*)::text
      INTO v_costos0, v_e FROM public.inventory_master WHERE inventory_id = v_inv;
    o := o || jsonb_build_object('antes', jsonb_build_object('maestra', v_e, 'pt', (SELECT count(*) FROM pt_master WHERE inventory_id = v_inv)));

    v_res := jsonb_build_object(
      'proveedores', (SELECT jsonb_agg(jsonb_build_object('nombre', n, 'accion', 'crear')) FROM (SELECT DISTINCT p->>'proveedor' AS n FROM jsonb_array_elements(_datos->'prov') p) q),
      'referencias', jsonb_build_array(
        jsonb_build_object('referencia', 'TIERRA03ALET', 'accion', 'emparejar', 'destino', 'TIERRA12ALET'),
        jsonb_build_object('referencia', 'TIERRA03T', 'accion', 'crear', 'familia', 'PP', 'descripcion', 'Prueba'),
        jsonb_build_object('referencia', 'TIERRA36AL', 'accion', 'excluir', 'motivo', 'Prueba')));

    -- 1) Primera carga
    t0 := clock_timestamp();
    x := public.erp_carga_aplicar('actualizar', v_inv, NULL, '2026-12-29', NULL, 'Inventario ejemplo.xlsx', _datos, v_res, '[]'::jsonb, 'CARGAR');
    c1 := (x->>'carga_id')::uuid;
    o := o || jsonb_build_object('carga_1', (x - 'sin_costo') || jsonb_build_object('sin_costo', jsonb_array_length(x->'sin_costo'),
      'ms', round(extract(epoch FROM clock_timestamp() - t0) * 1000)));
    o := o || jsonb_build_object('tras_1', jsonb_build_object(
      'pp_controladas', (SELECT count(*) FROM inventory_master WHERE inventory_id = v_inv AND material_type = 'PP' AND control IS NOT NULL),
      'pp_no_controladas', (SELECT count(*) FROM inventory_master WHERE inventory_id = v_inv AND material_type = 'PP' AND control IS NULL AND NOT erp_ausente),
      'control_igual_al_archivo', NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_datos->'pp') p JOIN inventory_master m ON m.inventory_id = v_inv AND m.referencia = p->>'referencia'
                                              WHERE (m.control IS NOT NULL) <> (p->>'control')::boolean),
      'totales', (SELECT totales FROM erp_cargas WHERE id = c1),
      'bd_mp', (SELECT jsonb_build_object('refs', count(*) FILTER (WHERE NOT erp_ausente), 'alm', sum(cant_alm_mp), 'pld', sum(cant_pld), 'plr', sum(cant_plr), 'za', sum(cant_za),
                  'provd', sum(cant_prov_d), 'provr', sum(cant_prov_r), 'total', sum(cant_t_mp), 'no_vienen', count(*) FILTER (WHERE erp_ausente))
                FROM inventory_master WHERE inventory_id = v_inv AND material_type = 'MP'),
      'bd_pp', (SELECT jsonb_build_object('refs', count(*), 'alm', sum(cant_alm_pp), 'pld', sum(cant_pld), 'plr', sum(cant_plr), 'za', sum(cant_za),
                  'prov', sum(cant_prov_pp), 'total', sum(cant_total_pp)) FROM inventory_master WHERE inventory_id = v_inv AND material_type = 'PP' AND referencia <> 'TIERRA03T'),
      'bd_pt', (SELECT jsonb_build_object('refs', count(*), 'cantidad', sum(cant_erp)) FROM pt_master WHERE inventory_id = v_inv),
      'excluidos', (SELECT jsonb_object_agg(motivo, n) FROM (SELECT motivo, count(*) AS n FROM erp_saldos_excluidos WHERE carga_id = c1 GROUP BY 1) q),
      'excluidos_ventass', (SELECT count(*) FROM erp_saldos_excluidos WHERE carga_id = c1 AND upper(proveedor) = 'VENTASS'),
      'zona', (SELECT jsonb_build_object('filas', count(*), 'total', sum(erp_total), 'proveedores', count(DISTINCT proveedor_id)) FROM prov_inventario WHERE inventory_id = v_inv),
      'ventass_en_zona', (SELECT count(*) FROM prov_inventario pi JOIN proveedores p ON p.id = pi.proveedor_id WHERE pi.inventory_id = v_inv AND upper(p.nombre) LIKE 'VENTAS%'),
      'ctubonpalet_zona', (SELECT jsonb_agg(jsonb_build_object('prov', p.nombre, 'total', pi.erp_total, 'fam', pi.material_type)) FROM prov_inventario pi JOIN proveedores p ON p.id = pi.proveedor_id
                           WHERE pi.inventory_id = v_inv AND pi.referencia = 'CTUBONPALET'),
      'alias', (SELECT jsonb_agg(jsonb_build_object('alias', alias, 'ref', referencia)) FROM referencia_alias),
      'tierra03alet_va_a', (SELECT sum(erp_total) FROM prov_inventario WHERE inventory_id = v_inv AND referencia = 'TIERRA12ALET'),
      'tierra03t_creada', (SELECT origen FROM inventory_master WHERE inventory_id = v_inv AND referencia = 'TIERRA03T'),
      'conteos_reconocen_alias', (public.prov_previsualizar_conteos(v_inv, jsonb_build_array(jsonb_build_object('fila', 1, 'proveedor', 'Proherrajes', 'referencia', 'tierra03alet')))->0->>'referencia_maestra'),
      'detalle', (SELECT count(*) FROM erp_carga_detalle WHERE carga_id = c1)));

    SELECT md5(string_agg(referencia || '|' || coalesce(costo_u_mp::text, '') || '|' || coalesce(costo_u_pp::text, '') || '|' || coalesce(mp_costo::text, '') || '|' ||
           coalesce(mo_costo::text, '') || '|' || coalesce(servicio::text, '') || '|' || coalesce(costo_t::text, ''), ';' ORDER BY referencia))
      INTO v_costos1 FROM public.inventory_master WHERE inventory_id = v_inv AND created_at < now();
    o := o || jsonb_build_object('costos_iguales_tras_1', v_costos0 = v_costos1);

    -- Ubicación y conteo de ejemplo sobre una PP controlada
    SELECT referencia, cant_alm_pp INTO v_pp, v_alm0 FROM inventory_master
    WHERE inventory_id = v_inv AND material_type = 'PP' AND control IS NOT NULL AND cant_alm_pp > 0 ORDER BY referencia LIMIT 1;
    SELECT referencia, erp__master_j(m) INTO v_mp, v_mpj0 FROM inventory_master m
    WHERE inventory_id = v_inv AND material_type = 'MP' AND cant_alm_mp > 0 AND NOT erp_ausente ORDER BY referencia LIMIT 1;
    BEGIN
      INSERT INTO locations (inventory_id, master_reference, location_name, punto_referencia, assigned_admin_id, assigned_supervisor_id)
      VALUES (v_inv, v_pp, 'ZZ PRUEBA', 'P1', '44918b72-ee07-4f50-a532-4c88fefa6108', 'f1e36b59-c5c3-4659-b192-5e3148a5c69c') RETURNING id INTO v_loc;
      o := o || jsonb_build_object('ubicacion_ejemplo', 'ok');
      BEGIN
        INSERT INTO inventory_counts (inventory_id, location_id, supervisor_id, audit_round, quantity_counted)
        VALUES (v_inv, v_loc, 'f1e36b59-c5c3-4659-b192-5e3148a5c69c', 1, 7);
        o := o || jsonb_build_object('conteo_ejemplo', 'ok');
      EXCEPTION WHEN OTHERS THEN o := o || jsonb_build_object('conteo_ejemplo', SQLERRM); END;
    EXCEPTION WHEN OTHERS THEN o := o || jsonb_build_object('ubicacion_ejemplo', SQLERRM); END;

    SELECT md5(coalesce((SELECT string_agg(l::text, ';' ORDER BY id) FROM locations l WHERE inventory_id = v_inv), '') ||
               coalesce((SELECT string_agg(c::text, ';' ORDER BY id) FROM inventory_counts c WHERE inventory_id = v_inv), '') ||
               coalesce((SELECT string_agg(c::text, ';' ORDER BY id) FROM validated_counts c WHERE inventory_id = v_inv), '')) INTO v_loc0;
    SELECT md5(string_agg(referencia || erp__master_j(m)::text || m.status_alm || m.status_pl || m.audit_round_alm || m.audit_round_pl, ';' ORDER BY referencia))
      INTO v_erp0 FROM inventory_master m WHERE inventory_id = v_inv;
    SELECT md5(string_agg(referencia || '|' || coalesce(costo_u_mp::text, '') || '|' || coalesce(costo_u_pp::text, '') || '|' || coalesce(mp_costo::text, '') || '|' ||
           coalesce(mo_costo::text, '') || '|' || coalesce(servicio::text, '') || '|' || coalesce(costo_t::text, ''), ';' ORDER BY referencia))
      INTO v_costos0 FROM public.inventory_master WHERE inventory_id = v_inv;

    -- 2) Segunda carga del mismo archivo
    t0 := clock_timestamp();
    x := public.erp_carga_aplicar('actualizar', v_inv, NULL, '2026-12-29', NULL, 'Inventario ejemplo.xlsx', _datos,
           jsonb_build_object('referencias', jsonb_build_array(jsonb_build_object('referencia', 'TIERRA36AL', 'accion', 'excluir', 'motivo', 'Prueba'))), '[]'::jsonb, 'CARGAR');
    c2 := (x->>'carga_id')::uuid;
    SELECT md5(string_agg(referencia || erp__master_j(m)::text || m.status_alm || m.status_pl || m.audit_round_alm || m.audit_round_pl, ';' ORDER BY referencia))
      INTO v_erp1 FROM inventory_master m WHERE inventory_id = v_inv;
    o := o || jsonb_build_object('carga_2', jsonb_build_object('cambios', x->'cambios', 'insertadas', x->'insertadas', 'no_vienen', x->'no_vienen',
      'ms', round(extract(epoch FROM clock_timestamp() - t0) * 1000), 'maestra_identica', v_erp0 = v_erp1,
      'zona', (SELECT jsonb_build_object('filas', count(*), 'total', sum(erp_total)) FROM prov_inventario WHERE inventory_id = v_inv)));

    -- 3) Cambia el Control de una PP con ubicación, sube su Almacén y deja de venir una MP
    v_d3 := jsonb_set(_datos, '{pp}', (SELECT jsonb_agg(CASE WHEN p->>'referencia' = v_pp
              THEN p || jsonb_build_object('control', false, 'alm', (p->>'alm')::numeric + 5, 'total', (p->>'total')::numeric + 5) ELSE p END)
              FROM jsonb_array_elements(_datos->'pp') p));
    v_d3 := jsonb_set(v_d3, '{mp}', (SELECT jsonb_agg(p) FROM jsonb_array_elements(_datos->'mp') p WHERE p->>'referencia' <> v_mp));
    v_res := jsonb_build_object('referencias', jsonb_build_array(jsonb_build_object('referencia', 'TIERRA36AL', 'accion', 'excluir', 'motivo', 'Prueba')));
    IF v_loc IS NOT NULL THEN
      BEGIN
        PERFORM public.erp_carga_aplicar('actualizar', v_inv, NULL, '2026-12-29', NULL, 'x', v_d3, v_res, '[]'::jsonb, 'CARGAR');
        o := o || jsonb_build_object('control_con_ubicacion', 'NO RECHAZÓ');
      EXCEPTION WHEN OTHERS THEN o := o || jsonb_build_object('control_con_ubicacion', SQLERRM); END;
    END IF;
    x := public.erp_carga_aplicar('actualizar', v_inv, NULL, '2026-12-29', NULL, 'x', v_d3, v_res || jsonb_build_object('mantener_control', jsonb_build_array(v_pp)), '[]'::jsonb, 'CARGAR');
    c3 := (x->>'carga_id')::uuid;
    SELECT md5(coalesce((SELECT string_agg(l::text, ';' ORDER BY id) FROM locations l WHERE inventory_id = v_inv), '') ||
               coalesce((SELECT string_agg(c::text, ';' ORDER BY id) FROM inventory_counts c WHERE inventory_id = v_inv), '') ||
               coalesce((SELECT string_agg(c::text, ';' ORDER BY id) FROM validated_counts c WHERE inventory_id = v_inv), '')) INTO v_loc1;
    SELECT md5(string_agg(referencia || '|' || coalesce(costo_u_mp::text, '') || '|' || coalesce(costo_u_pp::text, '') || '|' || coalesce(mp_costo::text, '') || '|' ||
           coalesce(mo_costo::text, '') || '|' || coalesce(servicio::text, '') || '|' || coalesce(costo_t::text, ''), ';' ORDER BY referencia))
      INTO v_costos1 FROM public.inventory_master WHERE inventory_id = v_inv;
    o := o || jsonb_build_object('carga_3', jsonb_build_object('cambios', x->'cambios', 'no_vienen', x->'no_vienen', 'pp', v_pp, 'mp', v_mp,
      'pp_control_sigue', (SELECT control IS NOT NULL FROM inventory_master WHERE inventory_id = v_inv AND referencia = v_pp),
      'pp_alm', jsonb_build_array(v_alm0, (SELECT cant_alm_pp FROM inventory_master WHERE inventory_id = v_inv AND referencia = v_pp)),
      'mp_que_no_viene', (SELECT erp__master_j(m) FROM inventory_master m WHERE inventory_id = v_inv AND referencia = v_mp),
      'ubicaciones_y_conteos_iguales', v_loc0 = v_loc1, 'costos_iguales', v_costos0 = v_costos1,
      'detalle', (SELECT jsonb_agg(jsonb_build_object('ref', referencia, 'campo', campo, 'antes', valor_anterior, 'despues', valor_nuevo) ORDER BY referencia, campo) FROM erp_carga_detalle WHERE carga_id = c3)));

    -- 4) Reversión
    BEGIN PERFORM public.erp_carga_revertir(c2, 'prueba'); o := o || jsonb_build_object('revertir_no_ultima', 'NO RECHAZÓ');
    EXCEPTION WHEN OTHERS THEN o := o || jsonb_build_object('revertir_no_ultima', SQLERRM); END;
    BEGIN PERFORM public.erp_carga_revertir(c3, ''); o := o || jsonb_build_object('revertir_sin_motivo', 'NO RECHAZÓ');
    EXCEPTION WHEN OTHERS THEN o := o || jsonb_build_object('revertir_sin_motivo', SQLERRM); END;
    x := public.erp_carga_revertir(c3, 'prueba');
    SELECT md5(string_agg(referencia || erp__master_j(m)::text || m.status_alm || m.status_pl || m.audit_round_alm || m.audit_round_pl, ';' ORDER BY referencia))
      INTO v_erp1 FROM inventory_master m WHERE inventory_id = v_inv;
    o := o || jsonb_build_object('revertir', x || jsonb_build_object('maestra_como_antes', v_erp0 = v_erp1,
      'mp_restaurada', (SELECT erp__master_j(m) = v_mpj0 FROM inventory_master m WHERE inventory_id = v_inv AND referencia = v_mp),
      'estado', (SELECT estado FROM erp_cargas WHERE id = c3)));
    BEGIN PERFORM public.erp_carga_revertir(c3, 'otra vez'); o := o || jsonb_build_object('revertir_dos_veces', 'NO RECHAZÓ');
    EXCEPTION WHEN OTHERS THEN o := o || jsonb_build_object('revertir_dos_veces', SQLERRM); END;

    -- 5) Rechazos
    BEGIN PERFORM public.erp_carga_aplicar('actualizar', v_cerr, NULL, '2026-12-29', NULL, 'x', _datos, v_res, '[]'::jsonb, 'CARGAR'); o := o || jsonb_build_object('cerrado', 'NO RECHAZÓ');
    EXCEPTION WHEN OTHERS THEN o := o || jsonb_build_object('cerrado', SQLERRM); END;
    BEGIN PERFORM public.erp_carga_aplicar('actualizar', v_inv, NULL, '2026-12-29', NULL, 'x', _datos, v_res, '[]'::jsonb, 'cargar'); o := o || jsonb_build_object('sin_CARGAR', 'NO RECHAZÓ');
    EXCEPTION WHEN OTHERS THEN o := o || jsonb_build_object('sin_CARGAR', SQLERRM); END;
    BEGIN PERFORM public.erp_carga_aplicar('actualizar', v_inv, NULL, '2026-12-29', NULL, 'x', _datos, '{}'::jsonb, '[]'::jsonb, 'CARGAR'); o := o || jsonb_build_object('sin_resolver', 'NO RECHAZÓ');
    EXCEPTION WHEN OTHERS THEN o := o || jsonb_build_object('sin_resolver', SQLERRM); END;
    o := o || jsonb_build_object('revalidar', public.erp_carga_revalidar(c2));

    RAISE EXCEPTION 'deshacer' USING ERRCODE = 'P9999';
  EXCEPTION WHEN SQLSTATE 'P9999' THEN NULL;
  END;
  RETURN o;
END $$;
REVOKE ALL ON FUNCTION public.erp__prueba_tmp(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.erp__prueba_tmp(text, jsonb) TO anon;