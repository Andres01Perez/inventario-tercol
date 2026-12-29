-- Rol Líder Proveedores: solo el circuito de proveedores.

CREATE OR REPLACE FUNCTION public.es_lider_proveedores(_user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT _user_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = 'lider_proveedores'::public.app_role)
$$;
REVOKE EXECUTE ON FUNCTION public.es_lider_proveedores(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.es_lider_proveedores(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rechazar_lider_proveedores()
RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF public.es_lider_proveedores(auth.uid()) THEN
    RAISE EXCEPTION 'Sin permiso: el Líder Proveedores solo trabaja en la zona de proveedores';
  END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.rechazar_lider_proveedores() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.rechazar_lider_proveedores() TO authenticated, service_role;

-- Captura y ERP de sus proveedores asignados
CREATE OR REPLACE FUNCTION public.prov_puede_capturar(_proveedor_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT public.is_superadmin(auth.uid())
      OR (public.get_user_role(auth.uid()) IN ('supervisor', 'admin_mp', 'admin_pp', 'lider_proveedores')
          AND EXISTS (SELECT 1 FROM public.prov_asignaciones a
                      WHERE a.proveedor_id = _proveedor_id AND a.supervisor_id = auth.uid()))
$function$;

CREATE OR REPLACE FUNCTION public.prov_ve_erp(_proveedor_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT public.is_superadmin(auth.uid()) OR public.is_viewer(auth.uid())
      OR (public.get_user_role(auth.uid()) IN ('admin_mp', 'admin_pp', 'lider_proveedores')
          AND EXISTS (SELECT 1 FROM public.prov_asignaciones a
                      WHERE a.proveedor_id = _proveedor_id AND a.supervisor_id = auth.uid()))
$function$;

-- Ninguna otra tabla le da acceso
DO $$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT c.relname FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
      AND c.relname NOT IN ('inventories', 'profiles', 'user_roles', 'task_statuses', 'proveedores')
      AND c.relname NOT LIKE 'prov\_%'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Lider proveedores no entra" ON public.%I', t.relname);
    EXECUTE format('CREATE POLICY "Lider proveedores no entra" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (SELECT public.es_lider_proveedores((SELECT auth.uid())))) WITH CHECK (NOT (SELECT public.es_lider_proveedores((SELECT auth.uid()))))', t.relname);
  END LOOP;
END $$;

ALTER VIEW public.locations_bodega_view SET (security_invoker = on);

-- Funciones de Almacén/Planta/PT sin comprobación de rol
DO $$
DECLARE f record; v_def text; v_new text;
BEGIN
  FOR f IN
    SELECT p.oid, p.proname FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname IN ('buscar_ubicacion_existente','mover_punto_referencia','pt_upsert_validated_count','pt_validate_and_close_round',
                        'puntos_de_bodega','referencias_parecidas','registrar_conteo_en_existente','ubicaciones_movibles','validate_and_close_round')
  LOOP
    v_def := pg_get_functiondef(f.oid);
    IF v_def LIKE '%rechazar_lider_proveedores%' THEN CONTINUE; END IF;
    v_new := regexp_replace(v_def, E'\nBEGIN[ \t]*\n', E'\nBEGIN\n  PERFORM public.rechazar_lider_proveedores();\n');
    IF v_new = v_def THEN RAISE EXCEPTION 'No se pudo proteger %', f.proname; END IF;
    EXECUTE v_new;
  END LOOP;

  SELECT pg_get_functiondef(p.oid) INTO v_def FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'ver_como_registrar';
  v_new := replace(v_def, $q$'supervisor', 'visualizador')$q$, $q$'supervisor', 'visualizador', 'lider_proveedores')$q$);
  IF v_new = v_def THEN RAISE EXCEPTION 'No se pudo actualizar ver_como_registrar'; END IF;
  EXECUTE v_new;
END $$;

CREATE OR REPLACE FUNCTION public.get_bodega_admin(_bodega text)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT ur.user_id
  FROM public.user_roles ur
  WHERE ur.role = CASE WHEN lower(_bodega) IN ('almacen','almacén','mp','admin_mp') THEN 'admin_mp'::public.app_role
                       ELSE 'admin_pp'::public.app_role END
    AND NOT public.es_lider_proveedores(auth.uid())
  ORDER BY ur.created_at ASC NULLS LAST
  LIMIT 1
$function$;