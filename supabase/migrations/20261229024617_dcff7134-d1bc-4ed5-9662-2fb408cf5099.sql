CREATE OR REPLACE FUNCTION public.usuario_con_rol(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id)
$$;

REVOKE ALL ON FUNCTION public.usuario_con_rol(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.usuario_con_rol(uuid) TO authenticated, service_role;

ALTER POLICY "Authenticated users can read all counts" ON public.inventory_counts
  USING (public.usuario_con_rol((SELECT auth.uid())));
ALTER POLICY "Authenticated can read pt_floor_assignments" ON public.pt_floor_assignments
  USING (public.usuario_con_rol((SELECT auth.uid())));
ALTER POLICY "Authenticated can read pt_master" ON public.pt_master
  USING (public.usuario_con_rol((SELECT auth.uid())));
ALTER POLICY "Authenticated can read pt_locations" ON public.pt_locations
  USING (public.usuario_con_rol((SELECT auth.uid())));
ALTER POLICY "Authenticated can read pt_counts" ON public.pt_counts
  USING (public.usuario_con_rol((SELECT auth.uid())));
ALTER POLICY "Authenticated users can read all inventory" ON public.inventory_master
  USING (public.usuario_con_rol((SELECT auth.uid())));
ALTER POLICY "Authenticated can view inventories" ON public.inventories
  USING (public.usuario_con_rol((SELECT auth.uid())));
ALTER POLICY "Authenticated users can read validated_counts" ON public.validated_counts
  USING (public.usuario_con_rol((SELECT auth.uid())));
ALTER POLICY "Authenticated can read pt_validated_counts" ON public.pt_validated_counts
  USING (public.usuario_con_rol((SELECT auth.uid())));
ALTER POLICY "Authenticated users can read all locations" ON public.locations
  USING (public.usuario_con_rol((SELECT auth.uid())));

DROP POLICY "System can insert audit logs" ON public.audit_logs;
CREATE POLICY "Superadmins can insert own audit logs" ON public.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND public.is_superadmin((SELECT auth.uid())));