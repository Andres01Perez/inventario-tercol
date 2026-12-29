CREATE OR REPLACE FUNCTION public.en_modo_ver_como()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  _h text := current_setting('request.headers', true);
BEGIN
  IF _h IS NULL OR _h = '' THEN RETURN false; END IF;
  RETURN coalesce(_h::json ->> 'x-ver-como', '') = '1';
EXCEPTION WHEN others THEN
  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION public.bloquear_ver_como()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF public.en_modo_ver_como() THEN
    RAISE EXCEPTION 'Modo Ver como: solo lectura' USING ERRCODE = 'P0001', HINT = 'Sal del modo Ver como para modificar datos.';
  END IF;
  RETURN NULL;
END;
$$;

DO $$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> 'audit_logs'
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_aa_bloquear_ver_como ON public.%I', t.relname);
    EXECUTE format('CREATE TRIGGER trg_aa_bloquear_ver_como BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.bloquear_ver_como()', t.relname);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.ver_como_registrar(_evento text, _rol text, _usuario uuid DEFAULT NULL, _nota text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _nombre text;
BEGIN
  IF _uid IS NULL OR NOT public.is_superadmin(_uid) THEN
    RAISE EXCEPTION 'Solo el superadmin puede usar Ver como';
  END IF;
  IF _evento NOT IN ('inicio', 'fin') THEN
    RAISE EXCEPTION 'Evento no válido';
  END IF;
  IF _rol NOT IN ('admin_mp', 'admin_pp', 'supervisor', 'visualizador') THEN
    RAISE EXCEPTION 'Rol no válido';
  END IF;
  IF _usuario IS NOT NULL THEN
    SELECT full_name INTO _nombre FROM public.profiles WHERE id = _usuario;
  END IF;
  INSERT INTO public.audit_logs (master_reference, user_id, action_type, new_data)
  VALUES ('VER_COMO', _uid, 'ver_como_' || _evento,
          jsonb_build_object('rol', _rol, 'usuario_id', _usuario, 'usuario', _nombre, 'nota', _nota, 'momento', now()));
END;
$$;

REVOKE ALL ON FUNCTION public.ver_como_registrar(text, text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ver_como_registrar(text, text, uuid, text) TO authenticated;