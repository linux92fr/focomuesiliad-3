-- AG-107 : Garde atomique contre la suppression concurrente du dernier administrateur
-- et rate-limit serveur pour l'envoi de liens d'accès (send-user-credentials).

CREATE OR REPLACE FUNCTION public.prepare_admin_user_deletion(
  p_caller_id uuid,
  p_target_user_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_caller_admin boolean;
  v_is_target_admin boolean;
  v_other_admins integer;
  v_has_sends boolean;
  v_has_popups boolean;
  v_has_banners boolean;
BEGIN
  IF p_caller_id IS NULL OR p_target_user_id IS NULL THEN
    RAISE EXCEPTION 'Identifiants appelant et cible requis.' USING ERRCODE = '22023';
  END IF;

  IF p_caller_id = p_target_user_id THEN
    RAISE EXCEPTION 'Vous ne pouvez pas supprimer votre propre compte.' USING ERRCODE = 'P0001';
  END IF;

  -- Sérialisation transactionnelle de toute suppression d'administrateur (anti-TOCTOU)
  PERFORM pg_advisory_xact_lock(hashtext('focom_user_roles_admin_guard'));

  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = p_caller_id AND role::text = 'admin'
  ) INTO v_is_caller_admin;

  IF NOT v_is_caller_admin THEN
    RAISE EXCEPTION 'Accès réservé aux administrateurs.' USING ERRCODE = '42501';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.newsletter_sends WHERE sent_by = p_target_user_id
  ) INTO v_has_sends;
  IF v_has_sends THEN
    RAISE EXCEPTION 'Ce compte est référencé par l''historique des newsletters et ne peut pas être supprimé.' USING ERRCODE = 'P0001';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.popups WHERE created_by = p_target_user_id
  ) INTO v_has_popups;
  IF v_has_popups THEN
    RAISE EXCEPTION 'Ce compte est référencé par des popups et ne peut pas être supprimé.' USING ERRCODE = 'P0001';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.flash_banners WHERE created_by = p_target_user_id
  ) INTO v_has_banners;
  IF v_has_banners THEN
    RAISE EXCEPTION 'Ce compte est référencé par des bannières flash et ne peut pas être supprimé.' USING ERRCODE = 'P0001';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = p_target_user_id AND role::text = 'admin'
  ) INTO v_is_target_admin;

  IF v_is_target_admin THEN
    SELECT count(*) INTO v_other_admins
    FROM public.user_roles
    WHERE role::text = 'admin' AND user_id <> p_target_user_id;

    IF v_other_admins < 1 THEN
      RAISE EXCEPTION 'Impossible de supprimer le dernier administrateur.' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  DELETE FROM public.user_roles WHERE user_id = p_target_user_id;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.prepare_admin_user_deletion(uuid, uuid) FROM PUBLIC, anon, authenticated;
DO $$
BEGIN
  IF to_regrole('service_role') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.prepare_admin_user_deletion(uuid, uuid) TO service_role;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.consume_credentials_email_rate_limit(
  p_email_hash text,
  p_window_seconds integer DEFAULT 300,
  p_max_requests integer DEFAULT 3
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := now();
  v_row public.rate_limits%ROWTYPE;
BEGIN
  IF p_email_hash IS NULL OR length(btrim(p_email_hash)) < 16 THEN
    RAISE EXCEPTION 'p_email_hash invalide.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('credentials_rate:' || p_email_hash));

  SELECT * INTO v_row
  FROM public.rate_limits
  WHERE ip_address = p_email_hash
    AND endpoint = 'send-user-credentials'
  ORDER BY updated_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    INSERT INTO public.rate_limits (ip_address, endpoint, request_count, window_start, created_at, updated_at)
    VALUES (p_email_hash, 'send-user-credentials', 1, v_now, v_now, v_now);
    RETURN true;
  END IF;

  IF v_row.window_start + make_interval(secs => greatest(p_window_seconds, 1)) <= v_now THEN
    UPDATE public.rate_limits
    SET request_count = 1, window_start = v_now, updated_at = v_now
    WHERE id = v_row.id;
    RETURN true;
  END IF;

  IF v_row.request_count >= greatest(p_max_requests, 1) THEN
    RETURN false;
  END IF;

  UPDATE public.rate_limits
  SET request_count = v_row.request_count + 1, updated_at = v_now
  WHERE id = v_row.id;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_credentials_email_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
DO $$
BEGIN
  IF to_regrole('service_role') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.consume_credentials_email_rate_limit(text, integer, integer) TO service_role;
  END IF;
END $$;
