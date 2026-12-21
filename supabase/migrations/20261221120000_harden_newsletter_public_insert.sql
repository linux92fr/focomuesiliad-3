-- Harden public Newsletter subscriptions.
-- Keep the admin policy unchanged; restrict the dedicated public INSERT policy.
-- This migration is intentionally separate from removal of the legacy permissive
-- policy so it can be reviewed and tested independently.

BEGIN;

DO $$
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
    RAISE EXCEPTION 'Expected admin policy newsletter_sub_admin is missing; refusing to change Newsletter INSERT policy';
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
