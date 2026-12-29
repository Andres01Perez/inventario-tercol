CREATE OR REPLACE FUNCTION public.prov_ve_erp(_proveedor_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT public.is_superadmin(auth.uid()) OR public.is_viewer(auth.uid())
      OR (public.get_user_role(auth.uid()) IN ('admin_mp', 'admin_pp')
          AND EXISTS (SELECT 1 FROM public.prov_asignaciones a
                      WHERE a.proveedor_id = _proveedor_id AND a.supervisor_id = auth.uid()))
$function$;