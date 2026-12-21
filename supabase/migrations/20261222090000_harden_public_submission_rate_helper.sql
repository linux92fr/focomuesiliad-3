-- FOCOM3 — CANDIDATE ONLY / NON APPLIED.
-- Requiert validation en environnement isolé restauré depuis le schéma réel.
-- Ne pas exécuter sur UES ILIAD ou un projet partagé sans autorisation explicite.
--
-- Durcit le helper commun Formation / Contact / Newsletter.
-- Préserve les paramètres métier live : formation 3600/2, contact 900/2,
-- newsletter 3600/3. Les trois fonctions trigger SECURITY DEFINER doivent
-- appartenir à postgres afin que leur appel interne continue après révocation
-- des droits d'appel direct sur le helper.

BEGIN;

DO $preflight$
DECLARE
  v_helper_owner text;
  v_bad_callers integer;
  v_id_sequence text;
  v_rls_enabled boolean;
BEGIN
  SELECT pg_catalog.pg_get_userbyid(p.proowner)
    INTO v_helper_owner
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.oid = pg_catalog.to_regprocedure('public.enforce_public_submission_rate(text,text,integer,integer)');

  IF v_helper_owner IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Précondition refusée : propriétaire helper attendu postgres, trouvé %', v_helper_owner;
  END IF;

  IF pg_catalog.to_regclass('public.public_submission_events') IS NULL
     OR pg_catalog.to_regclass('public.formation_requests') IS NULL
     OR pg_catalog.to_regclass('public.contact_messages') IS NULL
     OR pg_catalog.to_regclass('public.newsletter_subscribers') IS NULL THEN
    RAISE EXCEPTION 'Précondition refusée : une table nécessaire est absente';
  END IF;

  SELECT c.relrowsecurity INTO v_rls_enabled
  FROM pg_catalog.pg_class c
  WHERE c.oid = 'public.public_submission_events'::pg_catalog.regclass;
  IF v_rls_enabled IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Précondition refusée : RLS doit être activée sur public_submission_events';
  END IF;

  v_id_sequence := pg_catalog.pg_get_serial_sequence('public.public_submission_events', 'id');
  IF v_id_sequence IS DISTINCT FROM 'public.public_submission_events_id_seq' THEN
    RAISE EXCEPTION 'Précondition refusée : séquence id inattendue ou absente (%)', v_id_sequence;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'public_submission_events'
      AND indexname = 'public_submission_events_lookup'
      AND indexdef LIKE '%(bucket, identity_hash, created_at DESC)%'
  ) THEN
    RAISE EXCEPTION 'Précondition refusée : index public_submission_events_lookup absent ou inattendu';
  END IF;

  SELECT pg_catalog.count(*) INTO v_bad_callers
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.oid IN (
      pg_catalog.to_regprocedure('public.guard_formation_submission()'),
      pg_catalog.to_regprocedure('public.guard_contact_submission()'),
      pg_catalog.to_regprocedure('public.guard_newsletter_submission()')
    )
    AND (
      NOT p.prosecdef
      OR pg_catalog.pg_get_userbyid(p.proowner) <> 'postgres'
      OR NOT ('search_path=public' = ANY(COALESCE(p.proconfig, ARRAY[]::text[])))
    );

  IF v_bad_callers <> 0 OR (
    SELECT pg_catalog.count(*) FROM pg_catalog.pg_proc p
    WHERE p.oid IN (
      pg_catalog.to_regprocedure('public.guard_formation_submission()'),
      pg_catalog.to_regprocedure('public.guard_contact_submission()'),
      pg_catalog.to_regprocedure('public.guard_newsletter_submission()')
    )
  ) <> 3 THEN
    RAISE EXCEPTION 'Précondition refusée : fonctions trigger absentes ou propriétaire/configuration inattendus';
  END IF;

  IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_trigger t
      WHERE NOT t.tgisinternal AND t.tgfoid IN (
        pg_catalog.to_regprocedure('public.guard_formation_submission()'),
        pg_catalog.to_regprocedure('public.guard_contact_submission()'),
        pg_catalog.to_regprocedure('public.guard_newsletter_submission()')
      ) AND t.tgenabled <> 'D') <> 3 THEN
    RAISE EXCEPTION 'Précondition refusée : le nombre de triggers de garde actifs est inattendu';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger t
    JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'formation_requests'
      AND t.tgfoid = pg_catalog.to_regprocedure('public.guard_formation_submission()') AND NOT t.tgisinternal AND t.tgenabled <> 'D'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger t
    JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'contact_messages'
      AND t.tgfoid = pg_catalog.to_regprocedure('public.guard_contact_submission()') AND NOT t.tgisinternal AND t.tgenabled <> 'D'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger t
    JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'newsletter_subscribers'
      AND t.tgfoid = pg_catalog.to_regprocedure('public.guard_newsletter_submission()') AND NOT t.tgisinternal AND t.tgenabled <> 'D'
  ) THEN
    RAISE EXCEPTION 'Précondition refusée : un trigger attendu est absent ou désactivé';
  END IF;
END;
$preflight$;

CREATE OR REPLACE FUNCTION public.enforce_public_submission_rate(
  p_bucket text,
  p_identity text,
  p_window_seconds integer DEFAULT 900,
  p_max_requests integer DEFAULT 3
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_identity text;
  v_identity_hash text;
  v_expected_window integer;
  v_expected_max integer;
  v_recent_count integer;
BEGIN
  CASE p_bucket
    WHEN 'formation' THEN
      v_expected_window := 3600;
      v_expected_max := 2;
    WHEN 'contact' THEN
      v_expected_window := 900;
      v_expected_max := 2;
    WHEN 'newsletter' THEN
      v_expected_window := 3600;
      v_expected_max := 3;
    ELSE
      RAISE EXCEPTION 'Catégorie de soumission non autorisée'
        USING ERRCODE = '22023';
  END CASE;

  IF p_window_seconds IS DISTINCT FROM v_expected_window
     OR p_max_requests IS DISTINCT FROM v_expected_max THEN
    RAISE EXCEPTION 'Paramètres de limitation non autorisés'
      USING ERRCODE = '22023';
  END IF;

  v_identity := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_identity, '')));
  IF v_identity = ''
     OR pg_catalog.char_length(v_identity) > 1024 THEN
    RAISE EXCEPTION 'Identité de soumission invalide'
      USING ERRCODE = '22023';
  END IF;

  v_identity_hash := pg_catalog.md5(v_identity);

  -- hashtext ne sert qu'à sérialiser les appels d'une même clé ; une collision
  -- provoque au pire une contention supplémentaire, pas un contournement quota.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(p_bucket || ':' || v_identity_hash)
  );

  DELETE FROM public.public_submission_events
  WHERE created_at < pg_catalog.now() - INTERVAL '2 days';

  SELECT pg_catalog.count(*) INTO v_recent_count
  FROM public.public_submission_events
  WHERE bucket = p_bucket
    AND identity_hash = v_identity_hash
    AND created_at > pg_catalog.now()
      - pg_catalog.make_interval(secs => v_expected_window);

  IF v_recent_count >= v_expected_max THEN
    RAISE EXCEPTION 'Trop de demandes. Réessayez dans quelques minutes.'
      USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.public_submission_events(bucket, identity_hash)
  VALUES (p_bucket, v_identity_hash);
END;
$function$;

-- Ne pas accorder EXECUTE à service_role : les trois triggers l'appellent
-- depuis des fonctions SECURITY DEFINER détenues par postgres.
REVOKE EXECUTE
ON FUNCTION public.enforce_public_submission_rate(text, text, integer, integer)
FROM PUBLIC, anon, authenticated, service_role;

-- RLS reste activée. On retire les privilèges SQL directs des rôles API,
-- sans toucher aux droits de service_role ni au propriétaire postgres.
REVOKE ALL PRIVILEGES
ON TABLE public.public_submission_events
FROM PUBLIC, anon, authenticated;

REVOKE ALL PRIVILEGES
ON SEQUENCE public.public_submission_events_id_seq
FROM PUBLIC, anon, authenticated;

-- Défense supplémentaire : le helper et les fonctions appelantes utilisent
-- désormais un search_path vide. Les fonctions trigger sont remplacées
-- ci-dessous afin de retirer leur search_path public et de qualifier le helper.
CREATE OR REPLACE FUNCTION public.guard_formation_submission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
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
SET search_path = ''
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
SET search_path = ''
AS $function$
BEGIN
  PERFORM public.enforce_public_submission_rate('newsletter', NEW.email, 3600, 3);
  RETURN NEW;
END;
$function$;

-- Révoquer aussi l'appel direct des fonctions trigger ; le déclenchement
-- PostgreSQL ne dépend pas du privilège EXECUTE accordé au client.
REVOKE EXECUTE ON FUNCTION public.guard_formation_submission() FROM PUBLIC, anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.guard_contact_submission() FROM PUBLIC, anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.guard_newsletter_submission() FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
