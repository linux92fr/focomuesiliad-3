-- Secure re-subscription flow for previously unsubscribed newsletter addresses.
-- The table is inaccessible to browser roles; Edge Functions use the service role.
CREATE TABLE IF NOT EXISTS public.newsletter_resubscription_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT newsletter_resubscription_token_hash_length
    CHECK (char_length(token_hash) = 64),
  CONSTRAINT newsletter_resubscription_email_length
    CHECK (char_length(email) BETWEEN 6 AND 254)
);

ALTER TABLE public.newsletter_resubscription_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.newsletter_resubscription_requests FROM anon, authenticated;
GRANT ALL ON public.newsletter_resubscription_requests TO service_role;

CREATE INDEX IF NOT EXISTS newsletter_resubscription_expiry_idx
  ON public.newsletter_resubscription_requests (expires_at);

-- The rate limiter is an internal primitive; only trusted server-side code may call it.
-- Trigger functions invoke it as their owner, while Edge Functions use service_role.
REVOKE ALL ON FUNCTION public.enforce_public_submission_rate(text, text, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_public_submission_rate(text, text, integer, integer)
  TO service_role;

CREATE OR REPLACE FUNCTION public.confirm_newsletter_resubscription(p_token_hash text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
  v_updated integer;
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' THEN
    RETURN false;
  END IF;

  UPDATE public.newsletter_resubscription_requests
  SET consumed_at = now()
  WHERE token_hash = p_token_hash
    AND consumed_at IS NULL
    AND expires_at > now()
  RETURNING email INTO v_email;

  IF v_email IS NULL THEN
    RETURN false;
  END IF;

  UPDATE public.newsletter_subscribers
  SET is_active = true,
      unsubscribed_at = NULL,
      subscribed_at = now(),
      unsubscribe_token = gen_random_uuid()
  WHERE email = v_email
    AND is_active = false;

  GET DIAGNOSTICS v_updated = ROW_COUNT;

  IF v_updated <> 1 THEN
    -- Roll back token consumption when the target is no longer eligible.
    UPDATE public.newsletter_resubscription_requests
    SET consumed_at = NULL
    WHERE token_hash = p_token_hash;
    RETURN false;
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_newsletter_resubscription(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_newsletter_resubscription(text) TO service_role;

-- Remove stale requests during subsequent request creation; no scheduled job required.
COMMENT ON TABLE public.newsletter_resubscription_requests IS
  'Private, short-lived, single-use confirmation requests for newsletter re-subscription.';
