-- Remove the redundant permissive public INSERT policy on newsletter_subscribers.
-- The stricter newsletter_sub_insert policy must exist and retain its expected scope.
-- This migration does not change subscription rows, admin reactivation, or token-based unsubscribe.

BEGIN;

DO $$
DECLARE
  v_policy pg_catalog.pg_policies%ROWTYPE;
  v_strict_policy pg_catalog.pg_policies%ROWTYPE;
BEGIN
  -- Fail closed unless the policy that is meant to remain is present and
  -- still enforces the expected public-subscription constraints.
  SELECT *
  INTO v_strict_policy
  FROM pg_catalog.pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'newsletter_subscribers'
    AND policyname = 'newsletter_sub_insert';

  IF NOT FOUND
    OR v_strict_policy.cmd <> 'INSERT'
    OR v_strict_policy.permissive <> 'PERMISSIVE'
    OR cardinality(v_strict_policy.roles) <> 2
    OR NOT (v_strict_policy.roles @> ARRAY['anon', 'authenticated']::name[])
    OR v_strict_policy.with_check IS NULL
    OR position('is_active' IN v_strict_policy.with_check) = 0
    OR position('unsubscribed_at' IN v_strict_policy.with_check) = 0
    OR position('char_length' IN v_strict_policy.with_check) = 0
    OR position('email' IN v_strict_policy.with_check) = 0
  THEN
    RAISE EXCEPTION
      'Expected strict policy "newsletter_sub_insert" is absent or has an unexpected definition; refusing to remove the permissive policy.';
  END IF;

  SELECT *
  INTO v_policy
  FROM pg_catalog.pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'newsletter_subscribers'
    AND policyname = 'Allow public to subscribe';

  IF FOUND THEN
    -- The policy being removed must be exactly the permissive public INSERT
    -- policy: both API roles, no extra role, and an unconditional WITH CHECK.
    IF v_policy.cmd <> 'INSERT'
      OR v_policy.permissive <> 'PERMISSIVE'
      OR cardinality(v_policy.roles) <> 2
      OR NOT (v_policy.roles @> ARRAY['anon', 'authenticated']::name[])
      OR v_policy.with_check IS DISTINCT FROM 'true'
    THEN
      RAISE EXCEPTION
        'Unexpected definition or role scope for policy "Allow public to subscribe"; refusing to drop it.';
    END IF;
  ELSE
    RAISE NOTICE 'Policy "Allow public to subscribe" is already absent; nothing to remove.';
  END IF;
END
$$;

DROP POLICY IF EXISTS "Allow public to subscribe"
  ON public.newsletter_subscribers;

COMMIT;
