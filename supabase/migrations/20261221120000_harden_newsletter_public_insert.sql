-- Harden public Newsletter subscriptions.
-- Replace the dedicated public INSERT policy and remove the known legacy
-- unconditional policy in the same transaction. PostgreSQL combines permissive
-- policies with OR, so leaving the legacy policy would bypass these checks.

BEGIN;

DO $$
DECLARE
  v_policy pg_catalog.pg_policies%ROWTYPE;
BEGIN
  IF to_regclass('public.newsletter_subscribers') IS NULL THEN
    RAISE EXCEPTION 'public.newsletter_subscribers does not exist';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'newsletter_subscribers'
      AND policyname = 'newsletter_sub_admin'
      AND cmd = 'ALL'
  ) THEN
    RAISE EXCEPTION 'Expected admin policy newsletter_sub_admin is missing; refusing to change Newsletter INSERT policies';
  END IF;

  -- If the separately named legacy policy exists, only remove it when it is
  -- exactly an unconditional permissive INSERT policy. Refuse unexpected drift.
  SELECT *
  INTO v_policy
  FROM pg_catalog.pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'newsletter_subscribers'
    AND policyname = 'Allow public to subscribe';

  IF FOUND THEN
    IF v_policy.cmd <> 'INSERT'
      OR v_policy.permissive <> 'PERMISSIVE'
      OR v_policy.with_check IS DISTINCT FROM 'true'
    THEN
      RAISE EXCEPTION 'Unexpected definition for policy "Allow public to subscribe"; refusing to drop it';
    END IF;

    DROP POLICY "Allow public to subscribe"
      ON public.newsletter_subscribers;
  END IF;
END
$$;

DROP POLICY IF EXISTS "newsletter_sub_insert"
  ON public.newsletter_subscribers;

CREATE POLICY "newsletter_sub_insert"
  ON public.newsletter_subscribers
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    is_active IS TRUE
    AND unsubscribed_at IS NULL
    AND char_length(btrim(email)) BETWEEN 6 AND 254
    AND email = lower(btrim(email))
    AND email !~ '[[:space:]]'
    AND email ~ '^[^@]+@[^@]+[.][^@]+$'
  );

COMMIT;
