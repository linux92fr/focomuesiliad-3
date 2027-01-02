-- AG-109 / AG-111 / AG-113 : Machine à états persistante pour la réservation de suppression administrateur
-- États : reserved -> auth_call_started -> (completed | outcome_unknown | released)
-- Règles strictes AG-113 :
-- 1. Une réservation en auth_call_started ou outcome_unknown n'est JAMAIS purgée par TTL.
-- 2. Une sonde Auth positive (compte encore présent) après timeout ne libère JAMAIS la réservation :
--    elle maintient ou fait transiter la réservation vers outcome_unknown.
-- 3. Seule une absence confirmée dans Auth (p_auth_still_exists = false) ou un rejet synchrone
--    explicite avant/pendant GoTrue (hors timeout) permet de finaliser ou libérer.

CREATE TABLE IF NOT EXISTS public.admin_user_deletion_reservations (
  target_user_id uuid PRIMARY KEY,
  caller_id uuid NOT NULL,
  reservation_token uuid NOT NULL DEFAULT gen_random_uuid(),
  status text NOT NULL DEFAULT 'reserved'
    CHECK (status IN ('reserved', 'auth_call_started', 'outcome_unknown', 'completed', 'released')),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '2 minutes'),
  auth_started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.admin_user_deletion_reservations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.admin_user_deletion_reservations FROM PUBLIC, anon, authenticated;
DO $$
BEGIN
  IF to_regrole('service_role') IS NOT NULL THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.admin_user_deletion_reservations TO service_role;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.reserve_admin_user_deletion(
  p_caller_id uuid,
  p_target_user_id uuid,
  p_ttl_seconds integer DEFAULT 120
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := now();
  v_ttl integer := greatest(coalesce(p_ttl_seconds, 120), 10);
  v_is_caller_admin boolean;
  v_is_caller_reserved boolean;
  v_existing public.admin_user_deletion_reservations%ROWTYPE;
  v_is_target_admin boolean;
  v_other_unreserved_admins integer;
  v_has_sends boolean;
  v_has_popups boolean;
  v_has_banners boolean;
  v_token uuid := gen_random_uuid();
BEGIN
  IF p_caller_id IS NULL OR p_target_user_id IS NULL THEN
    RAISE EXCEPTION 'Identifiants appelant et cible requis.' USING ERRCODE = '22023';
  END IF;

  IF p_caller_id = p_target_user_id THEN
    RAISE EXCEPTION 'Vous ne pouvez pas supprimer votre propre compte.' USING ERRCODE = 'P0001';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('focom_user_roles_admin_guard'));

  -- Purger UNIQUEMENT les réservations non démarrées ('reserved') et expirées
  DELETE FROM public.admin_user_deletion_reservations
  WHERE status = 'reserved'
    AND expires_at <= v_now;

  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = p_caller_id AND role::text = 'admin'
  ) INTO v_is_caller_admin;

  IF NOT v_is_caller_admin THEN
    RAISE EXCEPTION 'Accès réservé aux administrateurs.' USING ERRCODE = '42501';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.admin_user_deletion_reservations
    WHERE target_user_id = p_caller_id
      AND status IN ('reserved', 'auth_call_started', 'outcome_unknown')
  ) INTO v_is_caller_reserved;

  IF v_is_caller_reserved THEN
    RAISE EXCEPTION 'Suppression refusée : le compte appelant est en cours de suppression.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_existing
  FROM public.admin_user_deletion_reservations
  WHERE target_user_id = p_target_user_id;

  IF FOUND THEN
    IF v_existing.status = 'outcome_unknown' THEN
      RAISE EXCEPTION 'RECONCILE_REQUIRED:outcome_unknown' USING ERRCODE = 'P0001';
    ELSIF v_existing.status = 'auth_call_started' THEN
      IF coalesce(v_existing.auth_started_at, v_existing.updated_at) <= v_now - interval '150 seconds' THEN
        RAISE EXCEPTION 'RECONCILE_REQUIRED:auth_call_started_stale' USING ERRCODE = 'P0001';
      END IF;
      RAISE EXCEPTION 'Une suppression est déjà en cours pour cet utilisateur.' USING ERRCODE = 'P0001';
    ELSIF v_existing.status = 'reserved' THEN
      RAISE EXCEPTION 'Une suppression est déjà en cours pour cet utilisateur.' USING ERRCODE = 'P0001';
    END IF;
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
    SELECT count(*) INTO v_other_unreserved_admins
    FROM public.user_roles ur
    WHERE ur.role::text = 'admin'
      AND ur.user_id <> p_target_user_id
      AND NOT EXISTS (
        SELECT 1 FROM public.admin_user_deletion_reservations r
        WHERE r.target_user_id = ur.user_id
          AND r.status IN ('reserved', 'auth_call_started', 'outcome_unknown')
      );

    IF v_other_unreserved_admins < 1 THEN
      RAISE EXCEPTION 'Impossible de supprimer le dernier administrateur.' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  INSERT INTO public.admin_user_deletion_reservations (
    target_user_id,
    caller_id,
    reservation_token,
    status,
    expires_at,
    auth_started_at,
    completed_at,
    created_at,
    updated_at
  )
  VALUES (
    p_target_user_id,
    p_caller_id,
    v_token,
    'reserved',
    v_now + make_interval(secs => v_ttl),
    NULL,
    NULL,
    v_now,
    v_now
  )
  ON CONFLICT (target_user_id) DO UPDATE
  SET
    caller_id = EXCLUDED.caller_id,
    reservation_token = EXCLUDED.reservation_token,
    status = 'reserved',
    expires_at = EXCLUDED.expires_at,
    auth_started_at = NULL,
    completed_at = NULL,
    updated_at = v_now
  WHERE public.admin_user_deletion_reservations.status IN ('released', 'completed')
     OR (
       public.admin_user_deletion_reservations.status = 'reserved'
       AND public.admin_user_deletion_reservations.expires_at <= v_now
     );

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conflit lors de la réservation de suppression.' USING ERRCODE = 'P0001';
  END IF;

  RETURN v_token;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_admin_deletion_auth_started(
  p_target_user_id uuid,
  p_reservation_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := now();
BEGIN
  IF p_target_user_id IS NULL OR p_reservation_token IS NULL THEN
    RAISE EXCEPTION 'Paramètres requis.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('focom_user_roles_admin_guard'));

  UPDATE public.admin_user_deletion_reservations
  SET
    status = 'auth_call_started',
    auth_started_at = v_now,
    updated_at = v_now
  WHERE target_user_id = p_target_user_id
    AND reservation_token = p_reservation_token
    AND status = 'reserved'
    AND expires_at > v_now;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Réservation de suppression invalide ou expirée.' USING ERRCODE = '42501';
  END IF;

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_admin_deletion_outcome_unknown(
  p_target_user_id uuid,
  p_reservation_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := now();
BEGIN
  IF p_target_user_id IS NULL OR p_reservation_token IS NULL THEN
    RAISE EXCEPTION 'Paramètres requis.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('focom_user_roles_admin_guard'));

  UPDATE public.admin_user_deletion_reservations
  SET
    status = 'outcome_unknown',
    updated_at = v_now
  WHERE target_user_id = p_target_user_id
    AND reservation_token = p_reservation_token
    AND status IN ('reserved', 'auth_call_started', 'outcome_unknown');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Réservation de suppression invalide ou expirée.' USING ERRCODE = '42501';
  END IF;

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.finalize_admin_user_deletion(
  p_target_user_id uuid,
  p_reservation_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := now();
BEGIN
  IF p_target_user_id IS NULL OR p_reservation_token IS NULL THEN
    RAISE EXCEPTION 'Paramètres de finalisation requis.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('focom_user_roles_admin_guard'));

  UPDATE public.admin_user_deletion_reservations
  SET
    status = 'completed',
    completed_at = v_now,
    updated_at = v_now
  WHERE target_user_id = p_target_user_id
    AND reservation_token = p_reservation_token
    AND status IN ('reserved', 'auth_call_started', 'outcome_unknown');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Réservation de suppression invalide ou expirée.' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.user_roles WHERE user_id = p_target_user_id;

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_admin_user_deletion(
  p_target_user_id uuid,
  p_reservation_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := now();
BEGIN
  IF p_target_user_id IS NULL OR p_reservation_token IS NULL THEN
    RAISE EXCEPTION 'Paramètres de libération requis.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('focom_user_roles_admin_guard'));

  -- Une réservation en outcome_unknown ne peut jamais être libérée par release_admin_user_deletion
  UPDATE public.admin_user_deletion_reservations
  SET
    status = 'released',
    updated_at = v_now
  WHERE target_user_id = p_target_user_id
    AND reservation_token = p_reservation_token
    AND status IN ('reserved', 'auth_call_started');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Réservation de suppression invalide ou expirée.' USING ERRCODE = '42501';
  END IF;

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.reconcile_admin_user_deletion(
  p_caller_id uuid,
  p_target_user_id uuid,
  p_auth_still_exists boolean
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := now();
  v_is_caller_admin boolean;
  v_existing public.admin_user_deletion_reservations%ROWTYPE;
BEGIN
  IF p_caller_id IS NULL OR p_target_user_id IS NULL OR p_auth_still_exists IS NULL THEN
    RAISE EXCEPTION 'Paramètres de réconciliation requis.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('focom_user_roles_admin_guard'));

  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = p_caller_id AND role::text = 'admin'
  ) INTO v_is_caller_admin;

  IF NOT v_is_caller_admin THEN
    RAISE EXCEPTION 'Accès réservé aux administrateurs.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_existing
  FROM public.admin_user_deletion_reservations
  WHERE target_user_id = p_target_user_id;

  IF NOT FOUND THEN
    RETURN 'none';
  END IF;

  IF v_existing.status NOT IN ('outcome_unknown', 'auth_call_started') THEN
    RAISE EXCEPTION 'État de réservation non réconciliable.' USING ERRCODE = 'P0001';
  END IF;

  IF v_existing.status = 'auth_call_started'
     AND coalesce(v_existing.auth_started_at, v_existing.updated_at) > v_now - interval '150 seconds' THEN
    RAISE EXCEPTION 'Une suppression est toujours active.' USING ERRCODE = 'P0001';
  END IF;

  IF p_auth_still_exists THEN
    -- AG-113 : ne JAMAIS libérer vers 'released' sur sonde positive ; conserver en 'outcome_unknown'
    UPDATE public.admin_user_deletion_reservations
    SET status = 'outcome_unknown', updated_at = v_now
    WHERE target_user_id = p_target_user_id;
    RETURN 'outcome_unknown';
  ELSE
    UPDATE public.admin_user_deletion_reservations
    SET status = 'completed', completed_at = v_now, updated_at = v_now
    WHERE target_user_id = p_target_user_id;
    DELETE FROM public.user_roles WHERE user_id = p_target_user_id;
    RETURN 'completed';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_admin_user_deletion(uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mark_admin_deletion_auth_started(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mark_admin_deletion_outcome_unknown(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finalize_admin_user_deletion(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_admin_user_deletion(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reconcile_admin_user_deletion(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF to_regrole('service_role') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.reserve_admin_user_deletion(uuid, uuid, integer) TO service_role;
    GRANT EXECUTE ON FUNCTION public.mark_admin_deletion_auth_started(uuid, uuid) TO service_role;
    GRANT EXECUTE ON FUNCTION public.mark_admin_deletion_outcome_unknown(uuid, uuid) TO service_role;
    GRANT EXECUTE ON FUNCTION public.finalize_admin_user_deletion(uuid, uuid) TO service_role;
    GRANT EXECUTE ON FUNCTION public.release_admin_user_deletion(uuid, uuid) TO service_role;
    GRANT EXECUTE ON FUNCTION public.reconcile_admin_user_deletion(uuid, uuid, boolean) TO service_role;
  END IF;
END $$;
