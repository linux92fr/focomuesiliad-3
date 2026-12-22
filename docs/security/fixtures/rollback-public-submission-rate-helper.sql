-- FOCOM3 — ROLLBACK CANDIDATE ONLY / NON APPLIED.
-- À exécuter uniquement dans le projet Supabase de test après la migration candidate.
-- Ne pas exécuter en production sans revue et autorisation explicites.
-- Restaure les corps et search_path live relevés le 21/12/2026, ainsi que
-- les grants historiques observés. Les événements déjà inscrits sont conservés.

BEGIN;

-- Vérifier l'état durci AVANT toute modification. La transaction garantit
-- qu'une erreur ultérieure annule l'ensemble du rollback.
DO $rollback_preflight$
BEGIN
  IF pg_catalog.to_regprocedure('public.enforce_public_submission_rate(text,text,integer,integer)') IS NULL
     OR pg_catalog.to_regprocedure('public.guard_formation_submission()') IS NULL
     OR pg_catalog.to_regprocedure('public.guard_contact_submission()') IS NULL
     OR pg_catalog.to_regprocedure('public.guard_newsletter_submission()') IS NULL
     OR pg_catalog.to_regclass('public.public_submission_events') IS NULL
     OR pg_catalog.to_regclass('public.public_submission_events_id_seq') IS NULL THEN
    RAISE EXCEPTION 'Rollback refusé : objets attendus absents';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc p
    WHERE p.oid = 'public.enforce_public_submission_rate(text,text,integer,integer)'::pg_catalog.regprocedure
      AND p.prosecdef
      AND pg_catalog.pg_get_userbyid(p.proowner) = 'postgres'
      AND p.proconfig = ARRAY['search_path=""']::text[]
  ) THEN
    RAISE EXCEPTION 'Rollback refusé : helper pas dans l’état durci attendu';
  END IF;

  IF (
    SELECT count(*)
    FROM pg_catalog.pg_proc p
    WHERE p.oid IN (
      'public.guard_formation_submission()'::pg_catalog.regprocedure,
      'public.guard_contact_submission()'::pg_catalog.regprocedure,
      'public.guard_newsletter_submission()'::pg_catalog.regprocedure
    )
      AND p.prosecdef
      AND pg_catalog.pg_get_userbyid(p.proowner) = 'postgres'
      AND p.proconfig = ARRAY['search_path=""']::text[]
  ) <> 3 THEN
    RAISE EXCEPTION 'Rollback refusé : les trois fonctions trigger ne sont pas dans l’état durci attendu';
  END IF;
END;
$rollback_preflight$;

CREATE OR REPLACE FUNCTION public.enforce_public_submission_rate(
  p_bucket text,
  p_identity text,
  p_window_seconds integer DEFAULT 900,
  p_max_requests integer DEFAULT 3
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_identity_hash text := md5(lower(trim(coalesce(p_identity, ''))));
  v_recent_count integer;
BEGIN
  IF v_identity_hash = md5('') THEN
    RAISE EXCEPTION 'Identité de soumission requise' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_bucket || ':' || v_identity_hash));
  DELETE FROM public.public_submission_events
  WHERE created_at < now() - interval '2 days';

  SELECT count(*) INTO v_recent_count
  FROM public.public_submission_events
  WHERE bucket = p_bucket
    AND identity_hash = v_identity_hash
    AND created_at > now() - make_interval(secs => p_window_seconds);

  IF v_recent_count >= p_max_requests THEN
    RAISE EXCEPTION 'Trop de demandes. Réessayez dans quelques minutes.'
      USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.public_submission_events(bucket, identity_hash)
  VALUES (p_bucket, v_identity_hash);
END;
$function$;

CREATE OR REPLACE FUNCTION public.guard_formation_submission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.enforce_public_submission_rate(
    'formation',
    NEW.email || ':' || NEW.formation_title || ':' || NEW.session_start::text,
    3600,
    2
  );
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.guard_contact_submission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.enforce_public_submission_rate('contact', NEW.email, 900, 2);
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.guard_newsletter_submission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.enforce_public_submission_rate('newsletter', NEW.email, 3600, 3);
  RETURN NEW;
END;
$function$;

-- Baseline des grants catalogués au 21/12/2026.
-- Ces GRANT réintroduisent volontairement des privilèges directs larges.
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
ON TABLE public.public_submission_events TO anon, authenticated, service_role;

GRANT USAGE, SELECT ON SEQUENCE public.public_submission_events_id_seq
TO anon, authenticated, service_role;

GRANT EXECUTE
ON FUNCTION public.enforce_public_submission_rate(text, text, integer, integer)
TO PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.guard_formation_submission()
TO PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_contact_submission()
TO PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_newsletter_submission()
TO PUBLIC, anon, authenticated, service_role;

COMMIT;
