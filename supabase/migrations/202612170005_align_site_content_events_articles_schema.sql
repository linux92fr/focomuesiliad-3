-- AG-129 / AG-130 : Migration additive, idempotente et non destructive
-- Alignement de site_content, events et articles sans modification des policies RLS.

-- 1. Enum public.article_status + contrôle fail-closed si préexistant
DO $$
DECLARE
  v_missing text;
BEGIN
  IF to_regtype('public.article_status') IS NULL THEN
    CREATE TYPE public.article_status AS ENUM (
      'brouillon',
      'en_revision',
      'approuve',
      'publie'
    );
  ELSE
    SELECT string_agg(req.lbl, ', ') INTO v_missing
    FROM unnest(ARRAY['brouillon', 'en_revision', 'approuve', 'publie']) AS req(lbl)
    WHERE NOT EXISTS (
      SELECT 1
      FROM pg_enum e
      JOIN pg_type t ON t.oid = e.enumtypid
      JOIN pg_namespace n ON n.oid = t.typnamespace
      WHERE n.nspname = 'public'
        AND t.typname = 'article_status'
        AND e.enumlabel = req.lbl
    );
    IF v_missing IS NOT NULL THEN
      RAISE EXCEPTION 'Type public.article_status incompatible, labels manquants: %', v_missing
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
END $$;

-- 2. public.site_content
ALTER TABLE public.site_content
  ADD COLUMN IF NOT EXISTS value text;

-- 3. public.events
DO $$
DECLARE
  v_had_start_date boolean;
  v_had_is_public boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'events' AND column_name = 'start_date'
  ) INTO v_had_start_date;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'events' AND column_name = 'is_public'
  ) INTO v_had_is_public;

  ALTER TABLE public.events
    ADD COLUMN IF NOT EXISTS start_date timestamptz,
    ADD COLUMN IF NOT EXISTS end_date timestamptz,
    ADD COLUMN IF NOT EXISTS all_day boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS is_public boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS color text,
    ADD COLUMN IF NOT EXISTS organizer_id uuid;

  IF NOT v_had_start_date THEN
    UPDATE public.events
    SET
      start_date = (event_date + COALESCE(start_time, '00:00:00'::time)) AT TIME ZONE 'Europe/Paris',
      end_date = CASE
        WHEN end_time IS NULL THEN NULL
        WHEN start_time IS NOT NULL AND end_time < start_time
          THEN ((event_date + 1) + end_time) AT TIME ZONE 'Europe/Paris'
        ELSE (event_date + end_time) AT TIME ZONE 'Europe/Paris'
      END,
      all_day = (start_time IS NULL AND end_time IS NULL)
    WHERE start_date IS NULL
      AND event_date IS NOT NULL;
  END IF;

  IF NOT v_had_is_public THEN
    UPDATE public.events
    SET is_public = COALESCE(published, false)
    WHERE published IS NOT NULL;
  END IF;

  UPDATE public.events
  SET organizer_id = author_id
  WHERE organizer_id IS NULL
    AND author_id IS NOT NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_events_start_date
  ON public.events (start_date);

-- 4. public.articles
DO $$
DECLARE
  v_had_is_published boolean;
  v_had_status boolean;
  v_has_categories_name boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'articles' AND column_name = 'is_published'
  ) INTO v_had_is_published;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'articles' AND column_name = 'status'
  ) INTO v_had_status;

  ALTER TABLE public.articles
    ADD COLUMN IF NOT EXISTS image_url text,
    ADD COLUMN IF NOT EXISTS category text,
    ADD COLUMN IF NOT EXISTS is_published boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS status public.article_status NOT NULL DEFAULT 'brouillon'::public.article_status;

  UPDATE public.articles
  SET image_url = cover_image
  WHERE image_url IS NULL
    AND cover_image IS NOT NULL;

  IF NOT v_had_is_published THEN
    UPDATE public.articles
    SET is_published = COALESCE(published, false)
    WHERE published IS NOT NULL;
  END IF;

  IF NOT v_had_status THEN
    UPDATE public.articles
    SET status = CASE
      WHEN published = true THEN 'publie'::public.article_status
      ELSE 'brouillon'::public.article_status
    END
    WHERE published IS NOT NULL;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'categories' AND column_name = 'name'
  ) INTO v_has_categories_name;

  IF v_has_categories_name THEN
    UPDATE public.articles a
    SET category = c.name
    FROM public.categories c
    WHERE a.category_id = c.id
      AND a.category IS NULL
      AND a.category_id IS NOT NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_articles_is_published_published_at
  ON public.articles (is_published, published_at DESC);
