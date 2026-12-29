CREATE OR REPLACE FUNCTION public.es_lider_proveedores(_user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT _user_id IS NOT NULL
     AND _user_id = (SELECT auth.uid())
     AND EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = 'lider_proveedores'::public.app_role)
$$;
REVOKE EXECUTE ON FUNCTION public.rechazar_lider_proveedores() FROM public, anon, authenticated;