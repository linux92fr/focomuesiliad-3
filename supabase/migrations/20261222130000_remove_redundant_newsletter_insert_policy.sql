-- Remove the redundant permissive public INSERT policy on newsletter_subscribers.
-- The stricter newsletter_sub_insert policy remains in place.
-- This migration does not change subscription rows, admin reactivation, or token-based unsubscribe.

BEGIN;

DO $$
DECLARE
  v_policy pg_catalog.pg_policies%ROWTYPE;
BEGIN
  SELECT *
  INTO v_policy
  FROM pg_catalog.pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'newsletter_subscribers'
    AND policyname = 'Allow public to subscribe';

  IF NOT FOUND THEN
    RAISE NOTICE 'Policy "Allow public to subscribe" is already absent; nothing to remove.';
  ELSE
    IF v_policy.cmd <> 'INSERT'
      OR v_policy.permissive <> 'PERMISSIVE'
      OR v_policy.with_check IS DISTINCT FROM 'true'
    THEN
      RAISE EXCEPTION
        'Unexpected definition for policy "Allow public to subscribe"; refusing to drop it.';
    END IF;
  END IF;
END
$$;

DROP POLICY IF EXISTS "Allow public to subscribe"
  ON public.newsletter_subscribers;

COMMIT;
