-- Keep the historical text[] overload while supporting policies that pass
-- public.user_role[] explicitly. PostgreSQL does not implicitly cast enum[]
-- to text[], so a fresh migration replay needs this exact overload.
CREATE OR REPLACE FUNCTION public.has_any_role(
  _user_id UUID,
  _roles public.user_role[]
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = _user_id
      AND role = ANY(_roles)
  )
$$;

-- Preserve the effective call surface of the historical overload.
REVOKE ALL ON FUNCTION public.has_any_role(UUID, public.user_role[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_any_role(UUID, public.user_role[]) TO anon, authenticated, service_role;
