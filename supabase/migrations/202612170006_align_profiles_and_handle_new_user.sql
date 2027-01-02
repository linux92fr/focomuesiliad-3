-- AG-140 / AG-141 : Alignement additif de public.profiles et correction de public.handle_new_user()
-- Préserve les colonnes historiques, les clés étrangères, les policies RLS et protect_profile_admin_columns.

-- 1. Enum public.member_status + contrôle fail-closed si préexistant
DO $$
DECLARE
  v_missing text;
BEGIN
  IF to_regtype('public.member_status') IS NULL THEN
    CREATE TYPE public.member_status AS ENUM ('actif', 'inactif', 'suspendu');
  ELSE
    SELECT string_agg(req.lbl, ', ') INTO v_missing
    FROM unnest(ARRAY['actif', 'inactif', 'suspendu']) AS req(lbl)
    WHERE NOT EXISTS (
      SELECT 1 FROM pg_enum e
      JOIN pg_type t ON t.oid = e.enumtypid
      JOIN pg_namespace n ON n.oid = t.typnamespace
      WHERE n.nspname = 'public' AND t.typname = 'member_status' AND e.enumlabel = req.lbl
    );
    IF v_missing IS NOT NULL THEN
      RAISE EXCEPTION 'Type public.member_status incompatible, labels manquants: %', v_missing
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
END $$;

-- 2. Colonnes additives sur public.profiles (sans access_key, statut fail-closed 'inactif')
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS first_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS last_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS status public.member_status NOT NULL DEFAULT 'inactif'::public.member_status;

-- 3. Trigger public.handle_new_user() fail-closed
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_full_name text;
  v_parts text[];
  v_first_name text;
  v_last_name text;
  v_display_name text;
BEGIN
  -- Contrôle fail-closed d'éventuels conflits incohérents sur id ou user_id
  IF EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE (p.id = NEW.id AND p.user_id <> NEW.id)
       OR (p.user_id = NEW.id AND p.id <> NEW.id)
  ) THEN
    RAISE EXCEPTION 'Conflit incohérent sur public.profiles (id/user_id) pour l''utilisateur %', NEW.id
      USING ERRCODE = '23505';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = NEW.id AND p.user_id = NEW.id
  ) THEN
    RETURN NEW;
  END IF;

  v_full_name := NULLIF(btrim(COALESCE(
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'name',
    NEW.raw_user_meta_data->>'display_name',
    ''
  )), '');

  v_parts := CASE
    WHEN v_full_name IS NOT NULL THEN regexp_split_to_array(v_full_name, '\s+')
    ELSE ARRAY[]::text[]
  END;

  v_first_name := COALESCE(
    NULLIF(btrim(COALESCE(NEW.raw_user_meta_data->>'first_name', NEW.raw_user_meta_data->>'firstName', '')), ''),
    NULLIF(v_parts[1], ''),
    ''
  );

  v_last_name := COALESCE(
    NULLIF(btrim(COALESCE(NEW.raw_user_meta_data->>'last_name', NEW.raw_user_meta_data->>'lastName', '')), ''),
    CASE WHEN array_length(v_parts, 1) > 1
      THEN array_to_string(v_parts[2:array_length(v_parts, 1)], ' ')
      ELSE ''
    END,
    ''
  );

  v_display_name := NULLIF(left(COALESCE(v_full_name, NULLIF(btrim(v_first_name || ' ' || v_last_name), '')), 100), '');

  INSERT INTO public.profiles (
    id, user_id, display_name, email, first_name, last_name, status, avatar_url, created_at, updated_at
  )
  VALUES (
    NEW.id,
    NEW.id,
    v_display_name,
    NEW.email,
    v_first_name,
    v_last_name,
    'inactif'::public.member_status,
    NULLIF(btrim(COALESCE(NEW.raw_user_meta_data->>'avatar_url', '')), ''),
    now(),
    now()
  );

  RETURN NEW;
END;
$$;
