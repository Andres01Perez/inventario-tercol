CREATE OR REPLACE FUNCTION public.usuario_con_rol(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT _user_id IS NOT NULL
     AND _user_id = (SELECT auth.uid())
     AND EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id)
$$;