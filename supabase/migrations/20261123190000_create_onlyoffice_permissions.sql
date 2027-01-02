-- Permissions ONLYOFFICE dédiées, séparées de la matrice générique d'administration.
-- Les valeurs individuelles NULL héritent du rôle ; une valeur booléenne explicite prévaut.
CREATE TABLE IF NOT EXISTS public.onlyoffice_role_permissions (
  role text PRIMARY KEY,
  can_view boolean NOT NULL DEFAULT false,
  can_edit boolean NOT NULL DEFAULT false,
  can_download boolean NOT NULL DEFAULT false,
  can_print boolean NOT NULL DEFAULT false,
  can_comment boolean NOT NULL DEFAULT false,
  can_review boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT onlyoffice_role_edit_requires_view CHECK (NOT can_edit OR can_view)
);

CREATE TABLE IF NOT EXISTS public.onlyoffice_user_permissions (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  can_view boolean,
  can_edit boolean,
  can_download boolean,
  can_print boolean,
  can_comment boolean,
  can_review boolean,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT onlyoffice_user_edit_requires_view CHECK (can_edit IS DISTINCT FROM true OR can_view IS DISTINCT FROM false)
);

CREATE TABLE IF NOT EXISTS public.onlyoffice_permission_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  target_type text NOT NULL CHECK (target_type IN ('role', 'user')),
  target_id text NOT NULL,
  action text NOT NULL CHECK (action IN ('insert', 'update', 'delete')),
  old_values jsonb,
  new_values jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.onlyoffice_role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.onlyoffice_user_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.onlyoffice_permission_audit ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage ONLYOFFICE role permissions" ON public.onlyoffice_role_permissions;
CREATE POLICY "Admins manage ONLYOFFICE role permissions"
ON public.onlyoffice_role_permissions FOR ALL TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = auth.uid() AND ur.role::text = 'admin'))
WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = auth.uid() AND ur.role::text = 'admin'));

DROP POLICY IF EXISTS "Admins manage ONLYOFFICE user permissions" ON public.onlyoffice_user_permissions;
CREATE POLICY "Admins manage ONLYOFFICE user permissions"
ON public.onlyoffice_user_permissions FOR ALL TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = auth.uid() AND ur.role::text = 'admin'))
WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = auth.uid() AND ur.role::text = 'admin'));

DROP POLICY IF EXISTS "Admins read ONLYOFFICE permission audit" ON public.onlyoffice_permission_audit;
CREATE POLICY "Admins read ONLYOFFICE permission audit"
ON public.onlyoffice_permission_audit FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = auth.uid() AND ur.role::text = 'admin'));

CREATE OR REPLACE FUNCTION public.audit_onlyoffice_permission_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target_type text;
  v_target_id text;
  v_old_values jsonb := NULL;
  v_new_values jsonb := NULL;
BEGIN
  IF TG_TABLE_NAME = 'onlyoffice_role_permissions' THEN
    v_target_type := 'role';
    IF TG_OP = 'INSERT' THEN
      v_target_id := NEW.role;
      v_new_values := to_jsonb(NEW);
    ELSIF TG_OP = 'UPDATE' THEN
      v_target_id := NEW.role;
      v_old_values := to_jsonb(OLD);
      v_new_values := to_jsonb(NEW);
    ELSIF TG_OP = 'DELETE' THEN
      v_target_id := OLD.role;
      v_old_values := to_jsonb(OLD);
    ELSE
      RAISE EXCEPTION 'Opération inattendue pour audit_onlyoffice_permission_change(): %', TG_OP;
    END IF;
  ELSIF TG_TABLE_NAME = 'onlyoffice_user_permissions' THEN
    v_target_type := 'user';
    IF TG_OP = 'INSERT' THEN
      v_target_id := NEW.user_id::text;
      v_new_values := to_jsonb(NEW);
    ELSIF TG_OP = 'UPDATE' THEN
      v_target_id := NEW.user_id::text;
      v_old_values := to_jsonb(OLD);
      v_new_values := to_jsonb(NEW);
    ELSIF TG_OP = 'DELETE' THEN
      v_target_id := OLD.user_id::text;
      v_old_values := to_jsonb(OLD);
    ELSE
      RAISE EXCEPTION 'Opération inattendue pour audit_onlyoffice_permission_change(): %', TG_OP;
    END IF;
  ELSE
    RAISE EXCEPTION 'Table inattendue pour audit_onlyoffice_permission_change(): %', TG_TABLE_NAME;
  END IF;

  INSERT INTO public.onlyoffice_permission_audit(
    actor_id,
    target_type,
    target_id,
    action,
    old_values,
    new_values
  )
  VALUES (
    auth.uid(),
    v_target_type,
    v_target_id,
    lower(TG_OP),
    v_old_values,
    v_new_values
  );

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS audit_onlyoffice_role_permissions ON public.onlyoffice_role_permissions;
CREATE TRIGGER audit_onlyoffice_role_permissions
AFTER INSERT OR UPDATE OR DELETE ON public.onlyoffice_role_permissions
FOR EACH ROW EXECUTE FUNCTION public.audit_onlyoffice_permission_change();

DROP TRIGGER IF EXISTS audit_onlyoffice_user_permissions ON public.onlyoffice_user_permissions;
CREATE TRIGGER audit_onlyoffice_user_permissions
AFTER INSERT OR UPDATE OR DELETE ON public.onlyoffice_user_permissions
FOR EACH ROW EXECUTE FUNCTION public.audit_onlyoffice_permission_change();

-- Préserve les droits actuellement autorisés par ONLYOFFICE_ALLOWED_ROLES.
INSERT INTO public.onlyoffice_role_permissions
  (role, can_view, can_edit, can_download, can_print, can_comment, can_review)
VALUES
  ('admin', true, true, true, true, true, true),
  ('representant', true, true, true, true, true, true),
  ('gestionnaire_documents', true, true, true, true, true, true)
ON CONFLICT (role) DO NOTHING;
