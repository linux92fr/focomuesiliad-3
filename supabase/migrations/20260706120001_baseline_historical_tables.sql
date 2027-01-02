-- Migration socle historique des 14 tables FOCOM2/FOCOM3 pour initialisation STAGING vierge.
-- Position : 20260706120001 (après 20260706120000_add_gestionnaire_documents_role.sql,
-- avant 202611060002_add_popup_newsletter_toggle.sql et 20261126120000_create_chat_feedback.sql).
--
-- Option 1 validée pour public.chat_sessions :
--   - Aucun accès direct anon/authenticated en lecture/écriture/suppression sur public.chat_sessions.
--   - Lecture/écriture ciblées exclusivement via les RPC SECURITY DEFINER
--     public.get_chat_session(uuid) et public.save_chat_session(uuid, text, jsonb).
--   - Limite connue : l'UUID stocké en localStorage constitue une capacité d'accès à la session
--     correspondante ; il est difficile à deviner mais ne remplace pas une authentification forte.

-- ============================================================================
-- 0. Vérification des prérequis FOCOM3 antérieurs
-- ============================================================================
DO $$
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN
    RAISE EXCEPTION 'Dépendance manquante : table public.profiles introuvable.';
  END IF;
  IF to_regclass('public.user_roles') IS NULL THEN
    RAISE EXCEPTION 'Dépendance manquante : table public.user_roles introuvable.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'user_role'
  ) THEN
    RAISE EXCEPTION 'Dépendance manquante : type public.user_role introuvable.';
  END IF;
  IF to_regprocedure('public.has_role(uuid, public.app_role)') IS NULL THEN
    RAISE EXCEPTION 'Dépendance manquante : public.has_role(uuid, public.app_role) introuvable.';
  END IF;
  IF to_regprocedure('public.has_any_role(uuid, text[])') IS NULL THEN
    RAISE EXCEPTION 'Dépendance manquante : public.has_any_role(uuid, text[]) introuvable.';
  END IF;
  IF to_regprocedure('public.update_updated_at_column()') IS NULL THEN
    RAISE EXCEPTION 'Dépendance manquante : public.update_updated_at_column() introuvable.';
  END IF;
END $$;

-- ============================================================================
-- 1. Type ENUM public.adhesion_status (création ou contrôle exact des labels)
-- ============================================================================
DO $$
DECLARE
  v_labels name[];
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'adhesion_status'
  ) THEN
    CREATE TYPE public.adhesion_status AS ENUM ('en_attente', 'validee', 'refusee', 'expiree');
  ELSE
    SELECT array_agg(e.enumlabel::name ORDER BY e.enumsortorder)
    INTO v_labels
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    JOIN pg_enum e ON e.enumtypid = t.oid
    WHERE n.nspname = 'public' AND t.typname = 'adhesion_status';

    IF v_labels IS DISTINCT FROM ARRAY['en_attente', 'validee', 'refusee', 'expiree']::name[] THEN
      RAISE EXCEPTION 'Type public.adhesion_status existant mais labels incompatibles : %', v_labels;
    END IF;
  END IF;
END $$;

-- ============================================================================
-- 2. Surcharge public.has_role(uuid, public.user_role) et fonction trigger
-- ============================================================================
DO $$
DECLARE
  v_proc record;
BEGIN
  IF to_regprocedure('public.has_role(uuid, public.user_role)') IS NULL THEN
    CREATE FUNCTION public.has_role(_user_id uuid, _role public.user_role)
    RETURNS boolean
    LANGUAGE sql
    STABLE
    SECURITY DEFINER
    SET search_path = public
    AS $fn$
      SELECT EXISTS (
        SELECT 1
        FROM public.user_roles
        WHERE user_id = _user_id
          AND role::text = _role::text
      );
    $fn$;
  ELSE
    SELECT p.prorettype, p.proretset, p.prosecdef, p.proisstrict, p.proleakproof,
           p.provolatile, p.proparallel, p.proconfig, l.lanname,
           pg_get_userbyid(p.proowner) AS owner_name,
           btrim(regexp_replace(lower(p.prosrc), '\s+', ' ', 'g')) AS src_norm
    INTO v_proc
    FROM pg_proc p
    JOIN pg_language l ON l.oid = p.prolang
    WHERE p.oid = 'public.has_role(uuid, public.user_role)'::regprocedure;

    IF v_proc.prorettype <> 'boolean'::regtype
       OR v_proc.proretset
       OR v_proc.lanname <> 'sql'
       OR NOT v_proc.prosecdef
       OR v_proc.proisstrict
       OR v_proc.proleakproof
       OR v_proc.provolatile <> 's'
       OR v_proc.proparallel <> 'u'
       OR v_proc.owner_name NOT IN ('postgres', 'supabase_admin')
       OR NOT coalesce('search_path=public' = ANY(v_proc.proconfig), false)
       OR v_proc.src_norm <> 'select exists ( select 1 from public.user_roles where user_id = _user_id and role::text = _role::text );' THEN
      RAISE EXCEPTION 'Fonction public.has_role(uuid, public.user_role) existante mais attributs ou corps incompatibles.';
    END IF;
  END IF;
END $$;

DO $$
DECLARE
  v_proc record;
BEGIN
  IF to_regprocedure('public.update_flash_banners_updated_at()') IS NULL THEN
    CREATE FUNCTION public.update_flash_banners_updated_at()
    RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public
    AS $fn$
    BEGIN
      NEW.updated_at = NOW();
      RETURN NEW;
    END;
    $fn$;
  ELSE
    SELECT p.prorettype, p.proretset, p.prosecdef, p.proisstrict, p.proleakproof,
           p.provolatile, p.proparallel, p.proconfig, l.lanname,
           pg_get_userbyid(p.proowner) AS owner_name,
           btrim(regexp_replace(lower(p.prosrc), '\s+', ' ', 'g')) AS src_norm
    INTO v_proc
    FROM pg_proc p
    JOIN pg_language l ON l.oid = p.prolang
    WHERE p.oid = 'public.update_flash_banners_updated_at()'::regprocedure;

    IF v_proc.prorettype <> 'trigger'::regtype
       OR v_proc.proretset
       OR v_proc.lanname <> 'plpgsql'
       OR v_proc.prosecdef
       OR v_proc.proisstrict
       OR v_proc.proleakproof
       OR v_proc.provolatile <> 'v'
       OR v_proc.proparallel <> 'u'
       OR v_proc.owner_name NOT IN ('postgres', 'supabase_admin')
       OR NOT coalesce('search_path=public' = ANY(v_proc.proconfig), false)
       OR v_proc.src_norm <> 'begin new.updated_at = now(); return new; end;' THEN
      RAISE EXCEPTION 'Fonction public.update_flash_banners_updated_at() existante mais incompatible.';
    END IF;
  END IF;
END $$;

-- ============================================================================
-- 3. Création des 14 tables (ou contrôle structurel strict si préexistantes)
-- ============================================================================
DO $$
BEGIN
  IF to_regclass('public.chat_sessions') IS NULL THEN
    CREATE TABLE public.chat_sessions (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      theme_id text,
      messages jsonb DEFAULT '[]'::jsonb NOT NULL,
      updated_at timestamp with time zone DEFAULT now() NOT NULL,
      created_at timestamp with time zone DEFAULT now() NOT NULL,
      CONSTRAINT chat_sessions_pkey PRIMARY KEY (id)
    );
  END IF;

  IF to_regclass('public.rate_limits') IS NULL THEN
    CREATE TABLE public.rate_limits (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      ip_address text NOT NULL,
      endpoint text NOT NULL,
      request_count integer DEFAULT 1 NOT NULL,
      window_start timestamp with time zone DEFAULT now() NOT NULL,
      created_at timestamp with time zone DEFAULT now() NOT NULL,
      updated_at timestamp with time zone DEFAULT now() NOT NULL,
      CONSTRAINT rate_limits_pkey PRIMARY KEY (id),
      CONSTRAINT rate_limits_ip_address_endpoint_key UNIQUE (ip_address, endpoint)
    );
  END IF;

  IF to_regclass('public.election_candidates') IS NULL THEN
    CREATE TABLE public.election_candidates (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      full_name text NOT NULL,
      role_title text NOT NULL,
      bio text,
      photo_url text,
      list_name text,
      display_order integer DEFAULT 0,
      created_at timestamp with time zone DEFAULT now() NOT NULL,
      updated_at timestamp with time zone DEFAULT now() NOT NULL,
      CONSTRAINT election_candidates_pkey PRIMARY KEY (id)
    );
  END IF;

  IF to_regclass('public.election_documents') IS NULL THEN
    CREATE TABLE public.election_documents (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      title text NOT NULL,
      description text,
      file_url text NOT NULL,
      document_type text DEFAULT 'tract'::text,
      list_name text,
      published_at timestamp with time zone DEFAULT now(),
      CONSTRAINT election_documents_pkey PRIMARY KEY (id),
      CONSTRAINT election_documents_document_type_check CHECK (
        document_type = ANY (ARRAY['profession_de_foi'::text, 'tract'::text, 'autre'::text])
      )
    );
  END IF;

  IF to_regclass('public.election_events') IS NULL THEN
    CREATE TABLE public.election_events (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      title text NOT NULL,
      description text,
      event_date date NOT NULL,
      event_type text DEFAULT 'etape'::text NOT NULL,
      created_at timestamp with time zone DEFAULT now() NOT NULL,
      updated_at timestamp with time zone DEFAULT now() NOT NULL,
      CONSTRAINT election_events_pkey PRIMARY KEY (id)
    );
  END IF;

  IF to_regclass('public.nao_2026_responses') IS NULL THEN
    CREATE TABLE public.nao_2026_responses (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      created_at timestamp with time zone DEFAULT now(),
      categorie text,
      anciennete text,
      site text,
      salaires_priorite text,
      salaires_commentaire text,
      temps_priorite text,
      temps_commentaire text,
      social_priorite text,
      social_commentaire text,
      egalite_priorite text,
      egalite_commentaire text,
      top5 text[],
      situation_personnelle text,
      message_deleguees text,
      satisfaction_globale integer,
      salaires_type_augmentation text,
      CONSTRAINT nao_2026_responses_pkey PRIMARY KEY (id)
    );
  END IF;

  IF to_regclass('public.participation_snapshots') IS NULL THEN
    CREATE TABLE public.participation_snapshots (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      date text NOT NULL,
      heure text NOT NULL,
      taux_etablissement numeric NOT NULL,
      created_at timestamp with time zone DEFAULT now(),
      CONSTRAINT participation_snapshots_pkey PRIMARY KEY (id)
    );
  END IF;

  IF to_regclass('public.participation_colleges') IS NULL THEN
    CREATE TABLE public.participation_colleges (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      snapshot_id uuid,
      nom text NOT NULL,
      tit_inscrits integer NOT NULL,
      tit_votants integer NOT NULL,
      tit_taux numeric NOT NULL,
      sup_inscrits integer NOT NULL,
      sup_votants integer NOT NULL,
      sup_taux numeric NOT NULL,
      taux_college numeric NOT NULL,
      display_order integer DEFAULT 0,
      CONSTRAINT participation_colleges_pkey PRIMARY KEY (id),
      CONSTRAINT participation_colleges_snapshot_id_fkey FOREIGN KEY (snapshot_id)
        REFERENCES public.participation_snapshots(id) ON DELETE CASCADE
    );
  END IF;

  IF to_regclass('public.popups') IS NULL THEN
    CREATE TABLE public.popups (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      title text NOT NULL,
      content text NOT NULL,
      button_text text DEFAULT 'Fermer'::text,
      button_url text,
      is_active boolean DEFAULT true NOT NULL,
      show_to_authenticated boolean DEFAULT true NOT NULL,
      show_to_anonymous boolean DEFAULT true NOT NULL,
      start_date timestamp with time zone,
      end_date timestamp with time zone,
      display_frequency text DEFAULT 'once'::text,
      "position" text DEFAULT 'center'::text,
      created_at timestamp with time zone DEFAULT now() NOT NULL,
      updated_at timestamp with time zone DEFAULT now() NOT NULL,
      created_by uuid,
      image_url text,
      newsletter_enabled boolean DEFAULT true NOT NULL,
      CONSTRAINT popups_pkey PRIMARY KEY (id),
      CONSTRAINT popups_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id),
      CONSTRAINT popups_display_frequency_check CHECK (
        display_frequency = ANY (ARRAY['once'::text, 'always'::text, 'session'::text])
      ),
      CONSTRAINT popups_position_check CHECK (
        "position" = ANY (ARRAY['center'::text, 'bottom-right'::text, 'bottom-left'::text, 'top-right'::text, 'top-left'::text])
      )
    );
  END IF;

  IF to_regclass('public.flash_banners') IS NULL THEN
    CREATE TABLE public.flash_banners (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      message text NOT NULL,
      type text NOT NULL,
      link text,
      start_date timestamp with time zone DEFAULT now() NOT NULL,
      end_date timestamp with time zone NOT NULL,
      is_active boolean DEFAULT true,
      created_by uuid,
      created_at timestamp with time zone DEFAULT now(),
      updated_at timestamp with time zone DEFAULT now(),
      CONSTRAINT flash_banners_pkey PRIMARY KEY (id),
      CONSTRAINT flash_banners_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id),
      CONSTRAINT flash_banners_type_check CHECK (
        type = ANY (ARRAY['urgent'::text, 'info'::text, 'event'::text, 'announcement'::text])
      )
    );
  END IF;

  IF to_regclass('public.adhesions') IS NULL THEN
    CREATE TABLE public.adhesions (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      user_id uuid NOT NULL,
      type_adhesion text DEFAULT 'standard'::text NOT NULL,
      date_debut date DEFAULT CURRENT_DATE NOT NULL,
      date_fin date DEFAULT (CURRENT_DATE + '1 year'::interval) NOT NULL,
      montant numeric(10,2) DEFAULT 0,
      status public.adhesion_status DEFAULT 'en_attente'::public.adhesion_status NOT NULL,
      commentaires text,
      created_at timestamp with time zone DEFAULT now() NOT NULL,
      updated_at timestamp with time zone DEFAULT now() NOT NULL,
      CONSTRAINT adhesions_pkey PRIMARY KEY (id),
      CONSTRAINT adhesions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE
    );
  END IF;

  IF to_regclass('public.notifications') IS NULL THEN
    CREATE TABLE public.notifications (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      user_id uuid NOT NULL,
      title text NOT NULL,
      message text NOT NULL,
      type text DEFAULT 'info'::text NOT NULL,
      link text,
      is_read boolean DEFAULT false NOT NULL,
      created_at timestamp with time zone DEFAULT now() NOT NULL,
      archived boolean DEFAULT false NOT NULL,
      CONSTRAINT notifications_pkey PRIMARY KEY (id),
      CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE
    );
  END IF;

  IF to_regclass('public.passkey_credentials') IS NULL THEN
    CREATE TABLE public.passkey_credentials (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      user_id uuid NOT NULL,
      credential_id text NOT NULL,
      public_key text NOT NULL,
      counter bigint DEFAULT 0 NOT NULL,
      device_type text,
      backed_up boolean DEFAULT false,
      transports text[],
      created_at timestamp with time zone DEFAULT now(),
      last_used_at timestamp with time zone,
      friendly_name text,
      CONSTRAINT passkey_credentials_pkey PRIMARY KEY (id),
      CONSTRAINT passkey_credentials_credential_id_key UNIQUE (credential_id),
      CONSTRAINT passkey_credentials_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
    );
  END IF;

  IF to_regclass('public.access_keys') IS NULL THEN
    CREATE TABLE public.access_keys (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      key character varying(50) NOT NULL,
      user_id uuid,
      profile_id uuid,
      is_active boolean DEFAULT true,
      created_at timestamp with time zone DEFAULT now(),
      last_used_at timestamp with time zone,
      expires_at timestamp with time zone,
      max_uses integer,
      current_uses integer DEFAULT 0,
      CONSTRAINT access_keys_pkey PRIMARY KEY (id),
      CONSTRAINT access_keys_key_key UNIQUE (key),
      CONSTRAINT access_keys_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE,
      CONSTRAINT access_keys_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
    );
  END IF;
END $$;

-- Activation RLS sur les 14 tables
ALTER TABLE public.access_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.adhesions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.election_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.election_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.election_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flash_banners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nao_2026_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.participation_colleges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.participation_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.passkey_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.popups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 4. Contrôle structurel strict des 14 tables (colonnes, PK, UNIQUE, CHECK, FK)
-- ============================================================================
DO $$
DECLARE
  v_err text;
  v_tbl text;
  v_relid regclass;
  v_has_pk boolean;
  v_rls boolean;
  v_fk record;
  v_uq record;
  v_chk record;
BEGIN
  -- 4a. Colonnes attendues (nom, udt_name, nullabilité, présence DEFAULT)
  SELECT string_agg(req.tbl || '.' || req.col, ', ') INTO v_err
  FROM (VALUES
    -- chat_sessions
    ('chat_sessions','id','uuid','NO',true), ('chat_sessions','theme_id','text','YES',false),
    ('chat_sessions','messages','jsonb','NO',true), ('chat_sessions','updated_at','timestamptz','NO',true),
    ('chat_sessions','created_at','timestamptz','NO',true),
    -- rate_limits
    ('rate_limits','id','uuid','NO',true), ('rate_limits','ip_address','text','NO',false),
    ('rate_limits','endpoint','text','NO',false), ('rate_limits','request_count','int4','NO',true),
    ('rate_limits','window_start','timestamptz','NO',true), ('rate_limits','created_at','timestamptz','NO',true),
    ('rate_limits','updated_at','timestamptz','NO',true),
    -- election_candidates
    ('election_candidates','id','uuid','NO',true), ('election_candidates','full_name','text','NO',false),
    ('election_candidates','role_title','text','NO',false), ('election_candidates','bio','text','YES',false),
    ('election_candidates','photo_url','text','YES',false), ('election_candidates','list_name','text','YES',false),
    ('election_candidates','display_order','int4','YES',true), ('election_candidates','created_at','timestamptz','NO',true),
    ('election_candidates','updated_at','timestamptz','NO',true),
    -- election_documents
    ('election_documents','id','uuid','NO',true), ('election_documents','title','text','NO',false),
    ('election_documents','description','text','YES',false), ('election_documents','file_url','text','NO',false),
    ('election_documents','document_type','text','YES',true), ('election_documents','list_name','text','YES',false),
    ('election_documents','published_at','timestamptz','YES',true),
    -- election_events
    ('election_events','id','uuid','NO',true), ('election_events','title','text','NO',false),
    ('election_events','description','text','YES',false), ('election_events','event_date','date','NO',false),
    ('election_events','event_type','text','NO',true), ('election_events','created_at','timestamptz','NO',true),
    ('election_events','updated_at','timestamptz','NO',true),
    -- nao_2026_responses
    ('nao_2026_responses','id','uuid','NO',true), ('nao_2026_responses','created_at','timestamptz','YES',true),
    ('nao_2026_responses','categorie','text','YES',false), ('nao_2026_responses','anciennete','text','YES',false),
    ('nao_2026_responses','site','text','YES',false), ('nao_2026_responses','salaires_priorite','text','YES',false),
    ('nao_2026_responses','salaires_commentaire','text','YES',false), ('nao_2026_responses','temps_priorite','text','YES',false),
    ('nao_2026_responses','temps_commentaire','text','YES',false), ('nao_2026_responses','social_priorite','text','YES',false),
    ('nao_2026_responses','social_commentaire','text','YES',false), ('nao_2026_responses','egalite_priorite','text','YES',false),
    ('nao_2026_responses','egalite_commentaire','text','YES',false), ('nao_2026_responses','top5','_text','YES',false),
    ('nao_2026_responses','situation_personnelle','text','YES',false), ('nao_2026_responses','message_deleguees','text','YES',false),
    ('nao_2026_responses','satisfaction_globale','int4','YES',false), ('nao_2026_responses','salaires_type_augmentation','text','YES',false),
    -- participation_snapshots
    ('participation_snapshots','id','uuid','NO',true), ('participation_snapshots','date','text','NO',false),
    ('participation_snapshots','heure','text','NO',false), ('participation_snapshots','taux_etablissement','numeric','NO',false),
    ('participation_snapshots','created_at','timestamptz','YES',true),
    -- participation_colleges
    ('participation_colleges','id','uuid','NO',true), ('participation_colleges','snapshot_id','uuid','YES',false),
    ('participation_colleges','nom','text','NO',false), ('participation_colleges','tit_inscrits','int4','NO',false),
    ('participation_colleges','tit_votants','int4','NO',false), ('participation_colleges','tit_taux','numeric','NO',false),
    ('participation_colleges','sup_inscrits','int4','NO',false), ('participation_colleges','sup_votants','int4','NO',false),
    ('participation_colleges','sup_taux','numeric','NO',false), ('participation_colleges','taux_college','numeric','NO',false),
    ('participation_colleges','display_order','int4','YES',true),
    -- popups
    ('popups','id','uuid','NO',true), ('popups','title','text','NO',false),
    ('popups','content','text','NO',false), ('popups','button_text','text','YES',true),
    ('popups','button_url','text','YES',false), ('popups','is_active','bool','NO',true),
    ('popups','show_to_authenticated','bool','NO',true), ('popups','show_to_anonymous','bool','NO',true),
    ('popups','start_date','timestamptz','YES',false), ('popups','end_date','timestamptz','YES',false),
    ('popups','display_frequency','text','YES',true), ('popups','position','text','YES',true),
    ('popups','created_at','timestamptz','NO',true), ('popups','updated_at','timestamptz','NO',true),
    ('popups','created_by','uuid','YES',false), ('popups','image_url','text','YES',false),
    ('popups','newsletter_enabled','bool','NO',true),
    -- flash_banners
    ('flash_banners','id','uuid','NO',true), ('flash_banners','message','text','NO',false),
    ('flash_banners','type','text','NO',false), ('flash_banners','link','text','YES',false),
    ('flash_banners','start_date','timestamptz','NO',true), ('flash_banners','end_date','timestamptz','NO',false),
    ('flash_banners','is_active','bool','YES',true), ('flash_banners','created_by','uuid','YES',false),
    ('flash_banners','created_at','timestamptz','YES',true), ('flash_banners','updated_at','timestamptz','YES',true),
    -- adhesions
    ('adhesions','id','uuid','NO',true), ('adhesions','user_id','uuid','NO',false),
    ('adhesions','type_adhesion','text','NO',true), ('adhesions','date_debut','date','NO',true),
    ('adhesions','date_fin','date','NO',true), ('adhesions','montant','numeric','YES',true),
    ('adhesions','status','adhesion_status','NO',true), ('adhesions','commentaires','text','YES',false),
    ('adhesions','created_at','timestamptz','NO',true), ('adhesions','updated_at','timestamptz','NO',true),
    -- notifications
    ('notifications','id','uuid','NO',true), ('notifications','user_id','uuid','NO',false),
    ('notifications','title','text','NO',false), ('notifications','message','text','NO',false),
    ('notifications','type','text','NO',true), ('notifications','link','text','YES',false),
    ('notifications','is_read','bool','NO',true), ('notifications','created_at','timestamptz','NO',true),
    ('notifications','archived','bool','NO',true),
    -- passkey_credentials
    ('passkey_credentials','id','uuid','NO',true), ('passkey_credentials','user_id','uuid','NO',false),
    ('passkey_credentials','credential_id','text','NO',false), ('passkey_credentials','public_key','text','NO',false),
    ('passkey_credentials','counter','int8','NO',true), ('passkey_credentials','device_type','text','YES',false),
    ('passkey_credentials','backed_up','bool','YES',true), ('passkey_credentials','transports','_text','YES',false),
    ('passkey_credentials','created_at','timestamptz','YES',true), ('passkey_credentials','last_used_at','timestamptz','YES',false),
    ('passkey_credentials','friendly_name','text','YES',false),
    -- access_keys
    ('access_keys','id','uuid','NO',true), ('access_keys','key','varchar','NO',false),
    ('access_keys','user_id','uuid','YES',false), ('access_keys','profile_id','uuid','YES',false),
    ('access_keys','is_active','bool','YES',true), ('access_keys','created_at','timestamptz','YES',true),
    ('access_keys','last_used_at','timestamptz','YES',false), ('access_keys','expires_at','timestamptz','YES',false),
    ('access_keys','max_uses','int4','YES',false), ('access_keys','current_uses','int4','YES',true)
  ) AS req(tbl, col, expected_type, expected_null, expect_def)
  LEFT JOIN information_schema.columns c
    ON c.table_schema = 'public' AND c.table_name = req.tbl AND c.column_name = req.col
  WHERE c.column_name IS NULL
     OR c.udt_name <> req.expected_type
     OR c.is_nullable <> req.expected_null
     OR coalesce(c.is_identity, 'NO') <> 'NO'
     OR coalesce(c.is_generated, 'NEVER') <> 'NEVER'
     OR (req.expect_def AND c.column_default IS NULL)
     OR (NOT req.expect_def AND c.column_default IS NOT NULL);

  IF v_err IS NOT NULL THEN
    RAISE EXCEPTION 'Structure incompatible sur les colonnes du socle : %', v_err;
  END IF;

  -- 4a-bis. Précision numeric(10,2), longueur varchar(50) et expressions DEFAULT exactes
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'adhesions' AND column_name = 'montant'
      AND (numeric_precision <> 10 OR numeric_scale <> 2)
  ) THEN
    RAISE EXCEPTION 'Précision attendue numeric(10,2) non respectée sur public.adhesions.montant.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'access_keys' AND column_name = 'key'
      AND character_maximum_length <> 50
  ) THEN
    RAISE EXCEPTION 'Longueur attendue varchar(50) non respectée sur public.access_keys.key.';
  END IF;

  SELECT string_agg(d.tbl || '.' || d.col, ', ') INTO v_err
  FROM (VALUES
    ('chat_sessions','id','fn','gen_random_uuid()'),
    ('chat_sessions','messages','lit','''[]'''),
    ('chat_sessions','updated_at','fn','now()'),
    ('chat_sessions','created_at','fn','now()'),
    ('rate_limits','id','fn','gen_random_uuid()'),
    ('rate_limits','request_count','lit','1'),
    ('rate_limits','window_start','fn','now()'),
    ('rate_limits','created_at','fn','now()'),
    ('rate_limits','updated_at','fn','now()'),
    ('election_candidates','id','fn','gen_random_uuid()'),
    ('election_candidates','display_order','lit','0'),
    ('election_candidates','created_at','fn','now()'),
    ('election_candidates','updated_at','fn','now()'),
    ('election_documents','id','fn','gen_random_uuid()'),
    ('election_documents','document_type','lit','''tract'''),
    ('election_documents','published_at','fn','now()'),
    ('election_events','id','fn','gen_random_uuid()'),
    ('election_events','event_type','lit','''etape'''),
    ('election_events','created_at','fn','now()'),
    ('election_events','updated_at','fn','now()'),
    ('nao_2026_responses','id','fn','gen_random_uuid()'),
    ('nao_2026_responses','created_at','fn','now()'),
    ('participation_snapshots','id','fn','gen_random_uuid()'),
    ('participation_snapshots','created_at','fn','now()'),
    ('participation_colleges','id','fn','gen_random_uuid()'),
    ('participation_colleges','display_order','lit','0'),
    ('popups','id','fn','gen_random_uuid()'),
    ('popups','button_text','lit','''Fermer'''),
    ('popups','is_active','lit','true'),
    ('popups','show_to_authenticated','lit','true'),
    ('popups','show_to_anonymous','lit','true'),
    ('popups','display_frequency','lit','''once'''),
    ('popups','position','lit','''center'''),
    ('popups','created_at','fn','now()'),
    ('popups','updated_at','fn','now()'),
    ('popups','newsletter_enabled','lit','true'),
    ('flash_banners','id','fn','gen_random_uuid()'),
    ('flash_banners','start_date','fn','now()'),
    ('flash_banners','is_active','lit','true'),
    ('flash_banners','created_at','fn','now()'),
    ('flash_banners','updated_at','fn','now()'),
    ('adhesions','id','fn','gen_random_uuid()'),
    ('adhesions','type_adhesion','lit','''standard'''),
    ('adhesions','date_debut','fn','current_date'),
    ('adhesions','montant','lit','0'),
    ('adhesions','status','lit','''en_attente'''),
    ('adhesions','created_at','fn','now()'),
    ('adhesions','updated_at','fn','now()'),
    ('notifications','id','fn','gen_random_uuid()'),
    ('notifications','type','lit','''info'''),
    ('notifications','is_read','lit','false'),
    ('notifications','created_at','fn','now()'),
    ('notifications','archived','lit','false'),
    ('passkey_credentials','id','fn','gen_random_uuid()'),
    ('passkey_credentials','counter','lit','0'),
    ('passkey_credentials','backed_up','lit','false'),
    ('passkey_credentials','created_at','fn','now()'),
    ('access_keys','id','fn','gen_random_uuid()'),
    ('access_keys','is_active','lit','true'),
    ('access_keys','created_at','fn','now()'),
    ('access_keys','current_uses','lit','0')
  ) AS d(tbl, col, kind, val)
  JOIN information_schema.columns c
    ON c.table_schema = 'public' AND c.table_name = d.tbl AND c.column_name = d.col
  WHERE (
    d.kind = 'fn' AND lower(btrim(coalesce(c.column_default, ''))) <> d.val
  ) OR (
    d.kind = 'lit' AND replace(replace(replace(replace(btrim(coalesce(c.column_default, '')), '::text', ''), '::jsonb', ''), '::public.adhesion_status', ''), '::adhesion_status', '') <> d.val
  );
  IF v_err IS NOT NULL THEN
    RAISE EXCEPTION 'Expression DEFAULT incompatible sur : %', v_err;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'adhesions' AND column_name = 'date_fin'
      AND regexp_replace(lower(btrim(coalesce(column_default, ''))), '\s+', ' ', 'g') NOT IN (
        '(current_date + ''1 year''::interval)',
        '((current_date + ''1 year''::interval))::date',
        '(current_date + ''1 year''::interval)::date'
      )
  ) THEN
    RAISE EXCEPTION 'Expression DEFAULT incompatible sur public.adhesions.date_fin.';
  END IF;

  -- 4b. Rejet des colonnes supplémentaires NOT NULL sans DEFAULT
  SELECT string_agg(c.table_name || '.' || c.column_name, ', ') INTO v_err
  FROM information_schema.columns c
  WHERE c.table_schema = 'public'
    AND c.table_name IN (
      'access_keys','adhesions','chat_sessions','election_candidates','election_documents',
      'election_events','flash_banners','nao_2026_responses','notifications',
      'participation_colleges','participation_snapshots','passkey_credentials','popups','rate_limits'
    )
    AND (
      (c.is_nullable = 'NO' AND c.column_default IS NULL AND coalesce(c.is_generated, 'NEVER') = 'NEVER')
      OR coalesce(c.is_identity, 'NO') = 'YES'
      OR coalesce(c.is_generated, 'NEVER') <> 'NEVER'
    )
    AND (c.table_name, c.column_name) NOT IN (
      ('rate_limits','ip_address'),('rate_limits','endpoint'),
      ('election_candidates','full_name'),('election_candidates','role_title'),
      ('election_documents','title'),('election_documents','file_url'),
      ('election_events','title'),('election_events','event_date'),
      ('participation_snapshots','date'),('participation_snapshots','heure'),('participation_snapshots','taux_etablissement'),
      ('participation_colleges','nom'),('participation_colleges','tit_inscrits'),('participation_colleges','tit_votants'),
      ('participation_colleges','tit_taux'),('participation_colleges','sup_inscrits'),('participation_colleges','sup_votants'),
      ('participation_colleges','sup_taux'),('participation_colleges','taux_college'),
      ('popups','title'),('popups','content'),
      ('flash_banners','message'),('flash_banners','type'),('flash_banners','end_date'),
      ('adhesions','user_id'),
      ('notifications','user_id'),('notifications','title'),('notifications','message'),
      ('passkey_credentials','user_id'),('passkey_credentials','credential_id'),('passkey_credentials','public_key'),
      ('access_keys','key')
    );
  IF v_err IS NOT NULL THEN
    RAISE EXCEPTION 'Colonne(s) supplémentaire(s) NOT NULL sans DEFAULT incompatibles : %', v_err;
  END IF;

  -- 4c. PK(id) et RLS activée sur chacune des 14 tables
  FOREACH v_tbl IN ARRAY ARRAY[
    'access_keys','adhesions','chat_sessions','election_candidates','election_documents',
    'election_events','flash_banners','nao_2026_responses','notifications',
    'participation_colleges','participation_snapshots','passkey_credentials','popups','rate_limits'
  ]
  LOOP
    v_relid := ('public.' || v_tbl)::regclass;
    SELECT EXISTS (
      SELECT 1 FROM pg_constraint con
      JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ANY(con.conkey)
      WHERE con.conrelid = v_relid AND con.contype = 'p' AND array_length(con.conkey, 1) = 1 AND att.attname = 'id'
        AND NOT con.condeferrable AND con.convalidated
    ) INTO v_has_pk;
    IF NOT v_has_pk THEN
      RAISE EXCEPTION 'Clé primaire attendue sur public.%(id) absente.', v_tbl;
    END IF;

    SELECT relrowsecurity INTO v_rls FROM pg_class WHERE oid = v_relid;
    IF NOT coalesce(v_rls, false) THEN
      RAISE EXCEPTION 'RLS non activée sur public.%.', v_tbl;
    END IF;
  END LOOP;

  -- 4d. Contraintes UNIQUE attendues
  FOR v_uq IN SELECT * FROM (VALUES
    ('rate_limits',         ARRAY['ip_address','endpoint']::name[]),
    ('passkey_credentials', ARRAY['credential_id']::name[]),
    ('access_keys',         ARRAY['key']::name[])
  ) AS x(tbl, cols)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint con
      WHERE con.conrelid = ('public.' || v_uq.tbl)::regclass
        AND con.contype = 'u'
        AND NOT con.condeferrable
        AND con.convalidated
        AND (
          SELECT array_agg(att.attname ORDER BY u.ord)
          FROM unnest(con.conkey) WITH ORDINALITY AS u(attnum, ord)
          JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = u.attnum
        ) = v_uq.cols
    ) THEN
      RAISE EXCEPTION 'Contrainte UNIQUE attendue sur public.%(%) absente.', v_uq.tbl, v_uq.cols;
    END IF;
  END LOOP;

  -- 4e. Contraintes CHECK attendues (égalité canonique exacte)
  FOR v_chk IN SELECT * FROM (VALUES
    ('election_documents', 'election_documents_document_type_check', 'check (document_type = any (array[''profession_de_foi'', ''tract'', ''autre'']))'),
    ('flash_banners',      'flash_banners_type_check',               'check (type = any (array[''urgent'', ''info'', ''event'', ''announcement'']))'),
    ('popups',             'popups_display_frequency_check',         'check (display_frequency = any (array[''once'', ''always'', ''session'']))'),
    ('popups',             'popups_position_check',                  'check (position = any (array[''center'', ''bottom-right'', ''bottom-left'', ''top-right'', ''top-left'']))')
  ) AS x(tbl, cname, expected_norm)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint con
      WHERE con.conrelid = ('public.' || v_chk.tbl)::regclass
        AND con.contype = 'c'
        AND con.conname = v_chk.cname
        AND NOT con.condeferrable
        AND con.convalidated
        AND replace(replace(regexp_replace(replace(replace(lower(btrim(pg_get_constraintdef(con.oid))), '::text', ''), '"', ''), '\s+', ' ', 'g'), '((', '('), '))', ')') = v_chk.expected_norm
    ) THEN
      RAISE EXCEPTION 'Contrainte CHECK "%" attendue sur public.% absente ou altérée.', v_chk.cname, v_chk.tbl;
    END IF;
  END LOOP;

  -- 4f. Clés étrangères attendues (avec vérification ON DELETE, ON UPDATE et NOT DEFERRABLE)
  FOR v_fk IN SELECT * FROM (VALUES
    ('participation_colleges', 'snapshot_id', 'public.participation_snapshots', 'id', 'c', 'a'),
    ('popups',                 'created_by',  'auth.users',                     'id', 'a', 'a'),
    ('flash_banners',          'created_by',  'auth.users',                     'id', 'a', 'a'),
    ('adhesions',              'user_id',     'public.profiles',                'id', 'c', 'a'),
    ('notifications',          'user_id',     'public.profiles',                'id', 'c', 'a'),
    ('passkey_credentials',    'user_id',     'auth.users',                     'id', 'c', 'a'),
    ('access_keys',            'user_id',     'auth.users',                     'id', 'c', 'a'),
    ('access_keys',            'profile_id',  'public.profiles',                'id', 'c', 'a')
  ) AS x(tbl, col, ref_tbl, ref_col, del_type, upd_type)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint con
      JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ANY(con.conkey)
      JOIN pg_attribute ref_att ON ref_att.attrelid = con.confrelid AND ref_att.attnum = ANY(con.confkey)
      WHERE con.conrelid = ('public.' || v_fk.tbl)::regclass
        AND con.contype = 'f'
        AND array_length(con.conkey, 1) = 1
        AND array_length(con.confkey, 1) = 1
        AND att.attname = v_fk.col
        AND con.confrelid = v_fk.ref_tbl::regclass
        AND ref_att.attname = v_fk.ref_col
        AND con.confdeltype = v_fk.del_type
        AND con.confupdtype = v_fk.upd_type
        AND NOT con.condeferrable
        AND con.convalidated
    ) THEN
      RAISE EXCEPTION 'Clé étrangère attendue public.%(%) -> %(%) [del=%, upd=%] absente ou altérée.',
        v_fk.tbl, v_fk.col, v_fk.ref_tbl, v_fk.ref_col, v_fk.del_type, v_fk.upd_type;
    END IF;
  END LOOP;

  -- 4g. Rejet des contraintes supplémentaires inattendues (p/u/c/f/x)
  SELECT string_agg(c.relname || '.' || con.conname || ' (' || con.contype::text || ')', ', ') INTO v_err
  FROM pg_constraint con
  JOIN pg_class c ON c.oid = con.conrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname IN (
      'access_keys','adhesions','chat_sessions','election_candidates','election_documents',
      'election_events','flash_banners','nao_2026_responses','notifications',
      'participation_colleges','participation_snapshots','passkey_credentials','popups','rate_limits'
    )
    AND con.contype IN ('p','u','c','f','x')
    AND (c.relname, con.conname) NOT IN (
      ('access_keys','access_keys_pkey'), ('access_keys','access_keys_key_key'),
      ('access_keys','access_keys_user_id_fkey'), ('access_keys','access_keys_profile_id_fkey'),
      ('adhesions','adhesions_pkey'), ('adhesions','adhesions_user_id_fkey'),
      ('chat_sessions','chat_sessions_pkey'),
      ('election_candidates','election_candidates_pkey'),
      ('election_documents','election_documents_pkey'), ('election_documents','election_documents_document_type_check'),
      ('election_events','election_events_pkey'),
      ('flash_banners','flash_banners_pkey'), ('flash_banners','flash_banners_created_by_fkey'), ('flash_banners','flash_banners_type_check'),
      ('nao_2026_responses','nao_2026_responses_pkey'),
      ('notifications','notifications_pkey'), ('notifications','notifications_user_id_fkey'),
      ('participation_colleges','participation_colleges_pkey'), ('participation_colleges','participation_colleges_snapshot_id_fkey'),
      ('participation_snapshots','participation_snapshots_pkey'),
      ('passkey_credentials','passkey_credentials_pkey'), ('passkey_credentials','passkey_credentials_credential_id_key'), ('passkey_credentials','passkey_credentials_user_id_fkey'),
      ('popups','popups_pkey'), ('popups','popups_created_by_fkey'), ('popups','popups_display_frequency_check'), ('popups','popups_position_check'),
      ('rate_limits','rate_limits_pkey'), ('rate_limits','rate_limits_ip_address_endpoint_key')
    );
  IF v_err IS NOT NULL THEN
    RAISE EXCEPTION 'Contrainte(s) supplémentaire(s) inattendue(s) sur les 14 tables : %', v_err;
  END IF;
END $$;

-- ============================================================================
-- 5. Index non redondants (création puis contrôle structurel strict via catalogues)
-- ============================================================================
DO $$
DECLARE
  v_idx record;
  v_got record;
  v_existing_relkind "char";
  v_idx_oid oid;
BEGIN
  FOR v_idx IN SELECT * FROM (VALUES
    ('access_keys',         'idx_access_keys_user_id',         ARRAY['user_id']::name[],                         NULL,                'CREATE INDEX idx_access_keys_user_id ON public.access_keys USING btree (user_id)'),
    ('flash_banners',       'idx_flash_banners_active',        ARRAY['is_active','start_date','end_date']::name[],NULL,                'CREATE INDEX idx_flash_banners_active ON public.flash_banners USING btree (is_active, start_date, end_date)'),
    ('notifications',       'idx_notifications_user_unread',   ARRAY['user_id','is_read']::name[],               '(is_read = false)', 'CREATE INDEX idx_notifications_user_unread ON public.notifications USING btree (user_id, is_read) WHERE (is_read = false)'),
    ('passkey_credentials', 'idx_passkey_credentials_user_id', ARRAY['user_id']::name[],                         NULL,                'CREATE INDEX idx_passkey_credentials_user_id ON public.passkey_credentials USING btree (user_id)'),
    ('rate_limits',         'idx_rate_limits_window_start',    ARRAY['window_start']::name[],                    NULL,                'CREATE INDEX idx_rate_limits_window_start ON public.rate_limits USING btree (window_start)')
  ) AS x(tbl, iname, cols, pred, ddl)
  LOOP
    SELECT ic.oid, ic.relkind
    INTO v_idx_oid, v_existing_relkind
    FROM pg_class ic
    JOIN pg_namespace n ON n.oid = ic.relnamespace
    WHERE n.nspname = 'public'
      AND ic.relname = v_idx.iname;

    IF v_idx_oid IS NULL THEN
      EXECUTE v_idx.ddl;
      SELECT ic.oid, ic.relkind
      INTO v_idx_oid, v_existing_relkind
      FROM pg_class ic
      JOIN pg_namespace n ON n.oid = ic.relnamespace
      WHERE n.nspname = 'public'
        AND ic.relname = v_idx.iname;
    END IF;

    IF v_idx_oid IS NULL OR v_existing_relkind <> 'i' THEN
      RAISE EXCEPTION 'Index "%" absent ou objet non-index dans le schéma public.', v_idx.iname;
    END IF;

    SELECT ix.indrelid, ix.indisunique, ix.indnullsnotdistinct,
           ix.indisvalid, ix.indisready, ix.indislive,
           ix.indnkeyatts, ix.indnatts, ix.indexprs,
           array_length(ix.indkey::int2[], 1) AS key_len,
           array_length(ix.indcollation::oid[], 1) AS coll_len,
           array_length(ix.indclass::oid[], 1) AS class_len,
           array_length(ix.indoption::int2[], 1) AS opt_len,
           ix.indoption::int2[] AS opt_arr,
           am.amname,
           (
             SELECT bool_and(attnum > 0)
             FROM unnest(ix.indkey::int2[]) AS attnum
           ) AS all_positive_attnums,
           (
             SELECT array_agg(att.attname ORDER BY k.ord)
             FROM unnest(ix.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
             JOIN pg_attribute att ON att.attrelid = ix.indrelid AND att.attnum = k.attnum
           ) AS col_names,
           (
             SELECT bool_and(
               ix.indcollation[k.ord - 1] = att.attcollation
               AND (
                 att.attcollation = 0
                 OR EXISTS (SELECT 1 FROM pg_collation c WHERE c.oid = ix.indcollation[k.ord - 1])
               )
             )
             FROM unnest(ix.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
             JOIN pg_attribute att ON att.attrelid = ix.indrelid AND att.attnum = k.attnum
           ) AS default_collations_ok,
           (
             SELECT bool_and(opc.opcdefault AND opc.opcmethod = ic.relam)
             FROM unnest(ix.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
             JOIN pg_opclass opc ON opc.oid = ix.indclass[k.ord - 1]
           ) AS default_opclasses_ok,
           regexp_replace(lower(btrim(coalesce(pg_get_expr(ix.indpred, ix.indrelid), ''))), '\s+', ' ', 'g') AS pred_norm
    INTO v_got
    FROM pg_index ix
    JOIN pg_class ic ON ic.oid = ix.indexrelid
    JOIN pg_am am ON am.oid = ic.relam
    WHERE ix.indexrelid = v_idx_oid;

    IF NOT FOUND
       OR v_got.indrelid <> (
         SELECT t.oid
         FROM pg_class t
         JOIN pg_namespace tn ON tn.oid = t.relnamespace
         WHERE tn.nspname = 'public' AND t.relname = v_idx.tbl AND t.relkind = 'r'
       )
       OR v_got.indisunique
       OR v_got.indnullsnotdistinct
       OR NOT v_got.indisvalid
       OR NOT v_got.indisready
       OR NOT v_got.indislive
       OR v_got.amname <> 'btree'
       OR v_got.indnkeyatts <> array_length(v_idx.cols, 1)
       OR v_got.indnatts <> array_length(v_idx.cols, 1)
       OR v_got.key_len <> array_length(v_idx.cols, 1)
       OR v_got.coll_len <> array_length(v_idx.cols, 1)
       OR v_got.class_len <> array_length(v_idx.cols, 1)
       OR v_got.opt_len <> array_length(v_idx.cols, 1)
       OR v_got.indexprs IS NOT NULL
       OR NOT coalesce(v_got.all_positive_attnums, false)
       OR v_got.col_names <> v_idx.cols
       OR NOT coalesce((SELECT bool_and(o IS NOT NULL AND o = 0) FROM unnest(v_got.opt_arr) AS o), false)
       OR NOT coalesce(v_got.default_collations_ok, false)
       OR NOT coalesce(v_got.default_opclasses_ok, false)
       OR (v_idx.pred IS NULL AND v_got.pred_norm <> '')
       OR (v_idx.pred IS NOT NULL AND v_got.pred_norm <> v_idx.pred) THEN
      RAISE EXCEPTION 'Index "%" existant ou nouvellement créé avec définition ou état incompatible.', v_idx.iname;
    END IF;
  END LOOP;
END $$;

-- ============================================================================
-- 6. Triggers (rejet triggers inattendus + contrôle strict des 6 triggers)
-- ============================================================================
DO $$
DECLARE
  v_t record;
  v_trg record;
  v_extra_trg int;
BEGIN
  SELECT count(*) INTO v_extra_trg
  FROM pg_trigger t
  JOIN pg_class c ON c.oid = t.tgrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname IN (
      'access_keys','adhesions','chat_sessions','election_candidates','election_documents',
      'election_events','flash_banners','nao_2026_responses','notifications',
      'participation_colleges','participation_snapshots','passkey_credentials','popups','rate_limits'
    )
    AND NOT t.tgisinternal
    AND (c.relname, t.tgname) NOT IN (
      ('flash_banners',       'flash_banners_updated_at'),
      ('adhesions',           'update_adhesions_updated_at'),
      ('election_candidates', 'update_election_candidates_updated_at'),
      ('election_events',     'update_election_events_updated_at'),
      ('popups',              'update_popups_updated_at'),
      ('rate_limits',         'update_rate_limits_updated_at')
    );
  IF v_extra_trg > 0 THEN
    RAISE EXCEPTION 'Triggers inattendus détectés sur les 14 tables du socle (%).', v_extra_trg;
  END IF;

  FOR v_t IN SELECT * FROM (VALUES
    ('flash_banners',       'flash_banners_updated_at',            'public.update_flash_banners_updated_at()'),
    ('adhesions',           'update_adhesions_updated_at',           'public.update_updated_at_column()'),
    ('election_candidates', 'update_election_candidates_updated_at', 'public.update_updated_at_column()'),
    ('election_events',     'update_election_events_updated_at',     'public.update_updated_at_column()'),
    ('popups',              'update_popups_updated_at',              'public.update_updated_at_column()'),
    ('rate_limits',         'update_rate_limits_updated_at',         'public.update_updated_at_column()')
  ) AS x(tbl, tname, fn)
  LOOP
    SELECT tgenabled, tgtype, tgfoid, tgconstraint, tgqual INTO v_trg
    FROM pg_trigger
    WHERE tgrelid = ('public.' || v_t.tbl)::regclass
      AND tgname = v_t.tname
      AND NOT tgisinternal;

    IF FOUND THEN
      IF v_trg.tgenabled NOT IN ('O', 'A')
         OR (v_trg.tgtype & 63) <> 19
         OR v_trg.tgfoid <> v_t.fn::regprocedure
         OR v_trg.tgconstraint <> 0
         OR v_trg.tgqual IS NOT NULL THEN
        RAISE EXCEPTION 'Trigger "%" sur public.% existant mais incompatible.', v_t.tname, v_t.tbl;
      END IF;
    ELSE
      EXECUTE format(
        'CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION %s',
        v_t.tname, v_t.tbl, v_t.fn
      );
    END IF;
  END LOOP;
END $$;

-- ============================================================================
-- 7. Policies RLS (création ou vérification stricte si déjà présentes)
-- ============================================================================
DO $$
DECLARE
  v_bad_chat_pols int;
  v_exp record;
  v_pol record;
  v_norm_q text;
  v_norm_w text;
BEGIN
  -- 7a. chat_sessions : aucune policy directe anon/authenticated tolérée (Option 1 RPC)
  SELECT count(*) INTO v_bad_chat_pols
  FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'chat_sessions';
  IF v_bad_chat_pols > 0 THEN
    RAISE EXCEPTION 'Policies directes interdites sur public.chat_sessions (Option 1 RPC active) : % trouvée(s).', v_bad_chat_pols;
  END IF;

  -- 7a-bis. Rejet de toute policy supplémentaire inattendue sur les 13 tables
  SELECT count(*) INTO v_bad_chat_pols
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename IN (
      'rate_limits','passkey_credentials','nao_2026_responses','popups','flash_banners',
      'notifications','election_candidates','election_documents','election_events',
      'participation_snapshots','participation_colleges','adhesions','access_keys'
    )
    AND (tablename, policyname) NOT IN (
      ('rate_limits',             'Service role can manage rate limits'),
      ('passkey_credentials',     'Users can view their own passkeys'),
      ('passkey_credentials',     'Users can update their own passkeys'),
      ('passkey_credentials',     'Users can delete their own passkeys'),
      ('passkey_credentials',     'Service role can insert passkeys'),
      ('nao_2026_responses',      'Autoriser insertions anonymes'),
      ('nao_2026_responses',      'Admins can read nao responses'),
      ('popups',                  'Everyone can view active popups'),
      ('popups',                  'Admins can manage popups'),
      ('flash_banners',           'Anyone can view active flash banners'),
      ('flash_banners',           'Admins can manage flash banners'),
      ('notifications',           'Users can view their own notifications'),
      ('notifications',           'Users can update their own notifications'),
      ('notifications',           'Users can delete their own notifications'),
      ('notifications',           'Admins and representants can create notifications'),
      ('election_candidates',     'Public can view election candidates'),
      ('election_candidates',     'Admins can manage election candidates'),
      ('election_documents',      'Public can view election documents'),
      ('election_documents',      'Admins can manage election documents'),
      ('election_events',         'Public can view election events'),
      ('election_events',         'Admins can manage election events'),
      ('participation_snapshots', 'Lecture publique snapshots'),
      ('participation_snapshots', 'Admins can insert snapshots'),
      ('participation_snapshots', 'Admins can delete snapshots'),
      ('participation_colleges',  'Lecture publique colleges'),
      ('participation_colleges',  'Admins can insert colleges'),
      ('participation_colleges',  'Admins can delete colleges'),
      ('adhesions',               'Users can view their own adhesions'),
      ('adhesions',               'Users can create their own adhesions'),
      ('adhesions',               'Admins can manage all adhesions'),
      ('access_keys',             'Users can view their own access keys'),
      ('access_keys',             'Admins can manage all access keys')
    );
  IF v_bad_chat_pols > 0 THEN
    RAISE EXCEPTION 'Policies supplémentaires inattendues détectées sur les 13 tables du socle (%).', v_bad_chat_pols;
  END IF;

  -- 7b. Policies des 13 autres tables (création si absente, vérification exacte si présente)
  FOR v_exp IN SELECT * FROM (VALUES
    ('rate_limits',             'Service role can manage rate limits',             'ALL',    ARRAY['service_role']::name[],             'true',                                                                                                 'true',                                                                                                 'CREATE POLICY "Service role can manage rate limits" ON public.rate_limits FOR ALL TO service_role USING (true) WITH CHECK (true)'),
    ('passkey_credentials',     'Users can view their own passkeys',               'SELECT', ARRAY['authenticated']::name[],            '(auth.uid() = user_id)',                                                                               NULL,                                                                                                   'CREATE POLICY "Users can view their own passkeys" ON public.passkey_credentials FOR SELECT TO authenticated USING (auth.uid() = user_id)'),
    ('passkey_credentials',     'Users can update their own passkeys',             'UPDATE', ARRAY['authenticated']::name[],            '(auth.uid() = user_id)',                                                                               '(auth.uid() = user_id)',                                                                               'CREATE POLICY "Users can update their own passkeys" ON public.passkey_credentials FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)'),
    ('passkey_credentials',     'Users can delete their own passkeys',             'DELETE', ARRAY['authenticated']::name[],            '(auth.uid() = user_id)',                                                                               NULL,                                                                                                   'CREATE POLICY "Users can delete their own passkeys" ON public.passkey_credentials FOR DELETE TO authenticated USING (auth.uid() = user_id)'),
    ('passkey_credentials',     'Service role can insert passkeys',                'INSERT', ARRAY['service_role']::name[],             NULL,                                                                                                   'true',                                                                                                 'CREATE POLICY "Service role can insert passkeys" ON public.passkey_credentials FOR INSERT TO service_role WITH CHECK (true)'),
    ('nao_2026_responses',      'Autoriser insertions anonymes',                   'INSERT', ARRAY['anon','authenticated']::name[],     NULL,                                                                                                   'true',                                                                                                 'CREATE POLICY "Autoriser insertions anonymes" ON public.nao_2026_responses FOR INSERT TO anon, authenticated WITH CHECK (true)'),
    ('nao_2026_responses',      'Admins can read nao responses',                   'SELECT', ARRAY['authenticated']::name[],            'has_any_role(auth.uid(), array[''admin''])',                                                          NULL,                                                                                                   'CREATE POLICY "Admins can read nao responses" ON public.nao_2026_responses FOR SELECT TO authenticated USING (public.has_any_role(auth.uid(), ARRAY[''admin'']::text[]))'),
    ('popups',                  'Everyone can view active popups',                 'SELECT', ARRAY['anon','authenticated']::name[],     '((is_active = true) and ((start_date is null) or (start_date <= now())) and ((end_date is null) or (end_date >= now())))', NULL,                                               'CREATE POLICY "Everyone can view active popups" ON public.popups FOR SELECT TO anon, authenticated USING (is_active = true AND (start_date IS NULL OR start_date <= now()) AND (end_date IS NULL OR end_date >= now()))'),
    ('popups',                  'Admins can manage popups',                        'ALL',    ARRAY['authenticated']::name[],            'has_any_role(auth.uid(), array[''admin''])',                                                          'has_any_role(auth.uid(), array[''admin''])',                                                          'CREATE POLICY "Admins can manage popups" ON public.popups FOR ALL TO authenticated USING (public.has_any_role(auth.uid(), ARRAY[''admin'']::text[])) WITH CHECK (public.has_any_role(auth.uid(), ARRAY[''admin'']::text[]))'),
    ('flash_banners',           'Anyone can view active flash banners',            'SELECT', ARRAY['anon','authenticated']::name[],     '((is_active = true) and (start_date <= now()) and (end_date >= now()))',                               NULL,                                                                                                   'CREATE POLICY "Anyone can view active flash banners" ON public.flash_banners FOR SELECT TO anon, authenticated USING (is_active = true AND start_date <= now() AND end_date >= now())'),
    ('flash_banners',           'Admins can manage flash banners',                 'ALL',    ARRAY['authenticated']::name[],            'has_any_role(auth.uid(), array[''admin''])',                                                          'has_any_role(auth.uid(), array[''admin''])',                                                          'CREATE POLICY "Admins can manage flash banners" ON public.flash_banners FOR ALL TO authenticated USING (public.has_any_role(auth.uid(), ARRAY[''admin'']::text[])) WITH CHECK (public.has_any_role(auth.uid(), ARRAY[''admin'']::text[]))'),
    ('notifications',           'Users can view their own notifications',          'SELECT', ARRAY['authenticated']::name[],            '(auth.uid() = user_id)',                                                                               NULL,                                                                                                   'CREATE POLICY "Users can view their own notifications" ON public.notifications FOR SELECT TO authenticated USING (auth.uid() = user_id)'),
    ('notifications',           'Users can update their own notifications',        'UPDATE', ARRAY['authenticated']::name[],            '(auth.uid() = user_id)',                                                                               '(auth.uid() = user_id)',                                                                               'CREATE POLICY "Users can update their own notifications" ON public.notifications FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)'),
    ('notifications',           'Users can delete their own notifications',        'DELETE', ARRAY['authenticated']::name[],            '(auth.uid() = user_id)',                                                                               NULL,                                                                                                   'CREATE POLICY "Users can delete their own notifications" ON public.notifications FOR DELETE TO authenticated USING (auth.uid() = user_id)'),
    ('notifications',           'Admins and representants can create notifications','INSERT', ARRAY['authenticated']::name[],           NULL,                                                                                                   'has_any_role(auth.uid(), array[''admin'', ''representant''])',                                        'CREATE POLICY "Admins and representants can create notifications" ON public.notifications FOR INSERT TO authenticated WITH CHECK (public.has_any_role(auth.uid(), ARRAY[''admin'',''representant'']::text[]))'),
    ('election_candidates',     'Public can view election candidates',             'SELECT', ARRAY['anon','authenticated']::name[],     'true',                                                                                                 NULL,                                                                                                   'CREATE POLICY "Public can view election candidates" ON public.election_candidates FOR SELECT TO anon, authenticated USING (true)'),
    ('election_candidates',     'Admins can manage election candidates',           'ALL',    ARRAY['authenticated']::name[],            'has_any_role(auth.uid(), array[''admin''])',                                                          'has_any_role(auth.uid(), array[''admin''])',                                                          'CREATE POLICY "Admins can manage election candidates" ON public.election_candidates FOR ALL TO authenticated USING (public.has_any_role(auth.uid(), ARRAY[''admin'']::text[])) WITH CHECK (public.has_any_role(auth.uid(), ARRAY[''admin'']::text[]))'),
    ('election_documents',      'Public can view election documents',              'SELECT', ARRAY['anon','authenticated']::name[],     'true',                                                                                                 NULL,                                                                                                   'CREATE POLICY "Public can view election documents" ON public.election_documents FOR SELECT TO anon, authenticated USING (true)'),
    ('election_documents',      'Admins can manage election documents',            'ALL',    ARRAY['authenticated']::name[],            'has_any_role(auth.uid(), array[''admin''])',                                                          'has_any_role(auth.uid(), array[''admin''])',                                                          'CREATE POLICY "Admins can manage election documents" ON public.election_documents FOR ALL TO authenticated USING (public.has_any_role(auth.uid(), ARRAY[''admin'']::text[])) WITH CHECK (public.has_any_role(auth.uid(), ARRAY[''admin'']::text[]))'),
    ('election_events',         'Public can view election events',                 'SELECT', ARRAY['anon','authenticated']::name[],     'true',                                                                                                 NULL,                                                                                                   'CREATE POLICY "Public can view election events" ON public.election_events FOR SELECT TO anon, authenticated USING (true)'),
    ('election_events',         'Admins can manage election events',               'ALL',    ARRAY['authenticated']::name[],            'has_any_role(auth.uid(), array[''admin''])',                                                          'has_any_role(auth.uid(), array[''admin''])',                                                          'CREATE POLICY "Admins can manage election events" ON public.election_events FOR ALL TO authenticated USING (public.has_any_role(auth.uid(), ARRAY[''admin'']::text[])) WITH CHECK (public.has_any_role(auth.uid(), ARRAY[''admin'']::text[]))'),
    ('participation_snapshots', 'Lecture publique snapshots',                      'SELECT', ARRAY['anon','authenticated']::name[],     'true',                                                                                                 NULL,                                                                                                   'CREATE POLICY "Lecture publique snapshots" ON public.participation_snapshots FOR SELECT TO anon, authenticated USING (true)'),
    ('participation_snapshots', 'Admins can insert snapshots',                     'INSERT', ARRAY['authenticated']::name[],            NULL,                                                                                                   'has_any_role(auth.uid(), array[''admin''])',                                                          'CREATE POLICY "Admins can insert snapshots" ON public.participation_snapshots FOR INSERT TO authenticated WITH CHECK (public.has_any_role(auth.uid(), ARRAY[''admin'']::text[]))'),
    ('participation_snapshots', 'Admins can delete snapshots',                     'DELETE', ARRAY['authenticated']::name[],            'has_any_role(auth.uid(), array[''admin''])',                                                          NULL,                                                                                                   'CREATE POLICY "Admins can delete snapshots" ON public.participation_snapshots FOR DELETE TO authenticated USING (public.has_any_role(auth.uid(), ARRAY[''admin'']::text[]))'),
    ('participation_colleges',  'Lecture publique colleges',                       'SELECT', ARRAY['anon','authenticated']::name[],     'true',                                                                                                 NULL,                                                                                                   'CREATE POLICY "Lecture publique colleges" ON public.participation_colleges FOR SELECT TO anon, authenticated USING (true)'),
    ('participation_colleges',  'Admins can insert colleges',                      'INSERT', ARRAY['authenticated']::name[],            NULL,                                                                                                   'has_any_role(auth.uid(), array[''admin''])',                                                          'CREATE POLICY "Admins can insert colleges" ON public.participation_colleges FOR INSERT TO authenticated WITH CHECK (public.has_any_role(auth.uid(), ARRAY[''admin'']::text[]))'),
    ('participation_colleges',  'Admins can delete colleges',                      'DELETE', ARRAY['authenticated']::name[],            'has_any_role(auth.uid(), array[''admin''])',                                                          NULL,                                                                                                   'CREATE POLICY "Admins can delete colleges" ON public.participation_colleges FOR DELETE TO authenticated USING (public.has_any_role(auth.uid(), ARRAY[''admin'']::text[]))'),
    ('adhesions',               'Users can view their own adhesions',              'SELECT', ARRAY['authenticated']::name[],            '(auth.uid() = user_id)',                                                                               NULL,                                                                                                   'CREATE POLICY "Users can view their own adhesions" ON public.adhesions FOR SELECT TO authenticated USING (auth.uid() = user_id)'),
    ('adhesions',               'Users can create their own adhesions',            'INSERT', ARRAY['authenticated']::name[],            NULL,                                                                                                   '(auth.uid() = user_id)',                                                                               'CREATE POLICY "Users can create their own adhesions" ON public.adhesions FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id)'),
    ('adhesions',               'Admins can manage all adhesions',                 'ALL',    ARRAY['authenticated']::name[],            'has_any_role(auth.uid(), array[''admin''])',                                                          'has_any_role(auth.uid(), array[''admin''])',                                                          'CREATE POLICY "Admins can manage all adhesions" ON public.adhesions FOR ALL TO authenticated USING (public.has_any_role(auth.uid(), ARRAY[''admin'']::text[])) WITH CHECK (public.has_any_role(auth.uid(), ARRAY[''admin'']::text[]))'),
    ('access_keys',             'Users can view their own access keys',            'SELECT', ARRAY['authenticated']::name[],            '(auth.uid() = user_id)',                                                                               NULL,                                                                                                   'CREATE POLICY "Users can view their own access keys" ON public.access_keys FOR SELECT TO authenticated USING (auth.uid() = user_id)'),
    ('access_keys',             'Admins can manage all access keys',               'ALL',    ARRAY['authenticated']::name[],            'has_any_role(auth.uid(), array[''admin''])',                                                          'has_any_role(auth.uid(), array[''admin''])',                                                          'CREATE POLICY "Admins can manage all access keys" ON public.access_keys FOR ALL TO authenticated USING (public.has_any_role(auth.uid(), ARRAY[''admin'']::text[])) WITH CHECK (public.has_any_role(auth.uid(), ARRAY[''admin'']::text[]))')
  ) AS x(tbl, pname, pcmd, proles, pqual, pwc, ddl)
  LOOP
    SELECT permissive, cmd, roles, qual, with_check INTO v_pol
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = v_exp.tbl AND policyname = v_exp.pname;

    IF FOUND THEN
      v_norm_q := regexp_replace(replace(replace(lower(btrim(coalesce(v_pol.qual, ''))), '::text', ''), 'public.', ''), '\s+', ' ', 'g');
      v_norm_w := regexp_replace(replace(replace(lower(btrim(coalesce(v_pol.with_check, ''))), '::text', ''), 'public.', ''), '\s+', ' ', 'g');
      IF v_pol.permissive <> 'PERMISSIVE'
         OR v_pol.cmd <> v_exp.pcmd
         OR NOT (v_pol.roles @> v_exp.proles AND v_pol.roles <@ v_exp.proles)
         OR (v_exp.pqual IS NULL AND v_pol.qual IS NOT NULL)
         OR (v_exp.pqual IS NOT NULL AND v_norm_q <> v_exp.pqual)
         OR (v_exp.pwc IS NULL AND v_pol.with_check IS NOT NULL)
         OR (v_exp.pwc IS NOT NULL AND v_norm_w <> v_exp.pwc) THEN
        RAISE EXCEPTION 'Policy "%" sur public.% existante mais incompatible (qual=%, wc=%).', v_exp.pname, v_exp.tbl, v_norm_q, v_norm_w;
      END IF;
    ELSE
      EXECUTE v_exp.ddl;
    END IF;
  END LOOP;
END $$;

-- ============================================================================
-- 8. RPC sécurisées pour public.chat_sessions (Option 1 validée, fail-closed)
-- ============================================================================
DO $$
DECLARE
  v_proc record;
BEGIN
  IF to_regprocedure('public.get_chat_session(uuid)') IS NULL THEN
    CREATE FUNCTION public.get_chat_session(p_session_id uuid)
    RETURNS TABLE (
      id uuid,
      theme_id text,
      messages jsonb,
      updated_at timestamp with time zone
    )
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = ''
    AS $fn$
    BEGIN
      IF p_session_id IS NULL THEN
        RAISE EXCEPTION 'p_session_id requis' USING ERRCODE = '22023';
      END IF;

      RETURN QUERY
      SELECT cs.id, cs.theme_id, cs.messages, cs.updated_at
      FROM public.chat_sessions AS cs
      WHERE cs.id = p_session_id
      LIMIT 1;
    END;
    $fn$;
  ELSE
    SELECT p.prorettype, p.proretset, p.prosecdef, p.proisstrict, p.proleakproof,
           p.provolatile, p.proparallel, p.proconfig, p.proallargtypes, p.proargmodes,
           l.lanname, pg_get_userbyid(p.proowner) AS owner_name,
           btrim(regexp_replace(lower(p.prosrc), '\s+', ' ', 'g')) AS src_norm
    INTO v_proc
    FROM pg_proc p
    JOIN pg_language l ON l.oid = p.prolang
    WHERE p.oid = 'public.get_chat_session(uuid)'::regprocedure;

    IF v_proc.prorettype <> 'record'::regtype
       OR NOT v_proc.proretset
       OR v_proc.lanname <> 'plpgsql'
       OR NOT v_proc.prosecdef
       OR v_proc.proisstrict
       OR v_proc.proleakproof
       OR v_proc.provolatile <> 'v'
       OR v_proc.proparallel <> 'u'
       OR v_proc.owner_name NOT IN ('postgres', 'supabase_admin')
       OR v_proc.proargmodes <> ARRAY['i','t','t','t','t']::"char"[]
       OR v_proc.proallargtypes <> ARRAY['uuid'::regtype,'uuid'::regtype,'text'::regtype,'jsonb'::regtype,'timestamptz'::regtype]::oid[]
       OR NOT coalesce(('search_path=' = ANY(v_proc.proconfig)) OR ('search_path=""' = ANY(v_proc.proconfig)), false)
       OR v_proc.src_norm <> 'begin if p_session_id is null then raise exception ''p_session_id requis'' using errcode = ''22023''; end if; return query select cs.id, cs.theme_id, cs.messages, cs.updated_at from public.chat_sessions as cs where cs.id = p_session_id limit 1; end;' THEN
      RAISE EXCEPTION 'Fonction public.get_chat_session(uuid) existante mais incompatible.';
    END IF;
  END IF;

  IF to_regprocedure('public.save_chat_session(uuid, text, jsonb)') IS NULL THEN
    CREATE FUNCTION public.save_chat_session(
      p_session_id uuid,
      p_theme_id text,
      p_messages jsonb
    )
    RETURNS timestamp with time zone
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = ''
    AS $fn$
    DECLARE
      v_updated_at timestamp with time zone;
    BEGIN
      IF p_session_id IS NULL THEN
        RAISE EXCEPTION 'p_session_id requis' USING ERRCODE = '22023';
      END IF;
      IF p_theme_id IS NOT NULL AND char_length(p_theme_id) > 100 THEN
        RAISE EXCEPTION 'p_theme_id invalide' USING ERRCODE = '22023';
      END IF;
      IF p_messages IS NULL OR jsonb_typeof(p_messages) <> 'array' THEN
        RAISE EXCEPTION 'p_messages doit être un tableau JSON' USING ERRCODE = '22023';
      END IF;
      IF octet_length(p_messages::text) > 524288 THEN
        RAISE EXCEPTION 'p_messages dépasse la taille maximale autorisée (512 Ko)' USING ERRCODE = '22023';
      END IF;

      INSERT INTO public.chat_sessions (id, theme_id, messages, updated_at)
      VALUES (p_session_id, p_theme_id, p_messages, now())
      ON CONFLICT (id) DO UPDATE
        SET theme_id = EXCLUDED.theme_id,
            messages = EXCLUDED.messages,
            updated_at = now()
      RETURNING public.chat_sessions.updated_at INTO v_updated_at;

      RETURN v_updated_at;
    END;
    $fn$;
  ELSE
    SELECT p.prorettype, p.proretset, p.prosecdef, p.proisstrict, p.proleakproof,
           p.provolatile, p.proparallel, p.proconfig, l.lanname,
           pg_get_userbyid(p.proowner) AS owner_name,
           btrim(regexp_replace(lower(p.prosrc), '\s+', ' ', 'g')) AS src_norm
    INTO v_proc
    FROM pg_proc p
    JOIN pg_language l ON l.oid = p.prolang
    WHERE p.oid = 'public.save_chat_session(uuid, text, jsonb)'::regprocedure;

    IF v_proc.prorettype <> 'timestamptz'::regtype
       OR v_proc.proretset
       OR v_proc.lanname <> 'plpgsql'
       OR NOT v_proc.prosecdef
       OR v_proc.proisstrict
       OR v_proc.proleakproof
       OR v_proc.provolatile <> 'v'
       OR v_proc.proparallel <> 'u'
       OR v_proc.owner_name NOT IN ('postgres', 'supabase_admin')
       OR NOT coalesce(('search_path=' = ANY(v_proc.proconfig)) OR ('search_path=""' = ANY(v_proc.proconfig)), false)
       OR v_proc.src_norm <> 'declare v_updated_at timestamp with time zone; begin if p_session_id is null then raise exception ''p_session_id requis'' using errcode = ''22023''; end if; if p_theme_id is not null and char_length(p_theme_id) > 100 then raise exception ''p_theme_id invalide'' using errcode = ''22023''; end if; if p_messages is null or jsonb_typeof(p_messages) <> ''array'' then raise exception ''p_messages doit être un tableau json'' using errcode = ''22023''; end if; if octet_length(p_messages::text) > 524288 then raise exception ''p_messages dépasse la taille maximale autorisée (512 ko)'' using errcode = ''22023''; end if; insert into public.chat_sessions (id, theme_id, messages, updated_at) values (p_session_id, p_theme_id, p_messages, now()) on conflict (id) do update set theme_id = excluded.theme_id, messages = excluded.messages, updated_at = now() returning public.chat_sessions.updated_at into v_updated_at; return v_updated_at; end;' THEN
      RAISE EXCEPTION 'Fonction public.save_chat_session(uuid, text, jsonb) existante mais incompatible.';
    END IF;
  END IF;
END $$;

REVOKE ALL ON TABLE public.chat_sessions FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.get_chat_session(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_chat_session(uuid) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.save_chat_session(uuid, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_chat_session(uuid, text, jsonb) TO anon, authenticated;

DO $$
BEGIN
  IF to_regrole('service_role') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.get_chat_session(uuid) FROM service_role;
    REVOKE ALL ON FUNCTION public.save_chat_session(uuid, text, jsonb) FROM service_role;
  END IF;
END $$;

DO $$
DECLARE
  v_tbl_owner oid;
  v_tbl_acl aclitem[];
  v_bad_tbl_acl int;
  v_fn_oid oid;
  v_owner oid;
  v_proacl aclitem[];
  v_bad_acl int;
  v_has_anon boolean;
  v_has_auth boolean;
  v_fn_sig text;
BEGIN
  SELECT c.relowner, c.relacl
  INTO v_tbl_owner, v_tbl_acl
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname = 'chat_sessions'
    AND c.relkind = 'r';

  IF v_tbl_owner IS NULL THEN
    RAISE EXCEPTION 'Table public.chat_sessions introuvable lors du contrôle ACL.';
  END IF;

  IF v_tbl_acl IS NOT NULL THEN
    SELECT count(*) INTO v_bad_tbl_acl
    FROM aclexplode(v_tbl_acl) AS a
    WHERE a.grantee IN (0, 'anon'::regrole, 'authenticated'::regrole);

    IF v_bad_tbl_acl > 0 THEN
      RAISE EXCEPTION 'Entrée ACL explicite inattendue sur public.chat_sessions pour PUBLIC (grantee 0), anon ou authenticated (%).', v_bad_tbl_acl;
    END IF;
  END IF;

  IF has_table_privilege('anon', 'public.chat_sessions', 'SELECT,INSERT,UPDATE,DELETE')
     OR has_table_privilege('authenticated', 'public.chat_sessions', 'SELECT,INSERT,UPDATE,DELETE') THEN
    RAISE EXCEPTION 'Privilèges effectifs inattendus sur public.chat_sessions pour anon ou authenticated.';
  END IF;

  FOREACH v_fn_sig IN ARRAY ARRAY[
    'public.get_chat_session(uuid)',
    'public.save_chat_session(uuid, text, jsonb)'
  ]
  LOOP
    SELECT p.oid, p.proowner, p.proacl
    INTO v_fn_oid, v_owner, v_proacl
    FROM pg_proc p
    WHERE p.oid = v_fn_sig::regprocedure;

    IF v_fn_oid IS NULL THEN
      RAISE EXCEPTION 'Fonction RPC "%" introuvable lors du contrôle ACL.', v_fn_sig;
    END IF;

    IF v_proacl IS NULL THEN
      RAISE EXCEPTION 'ACL NULL (permissive par défaut pour PUBLIC) détectée sur %.', v_fn_sig;
    END IF;

    IF NOT has_function_privilege('anon', v_fn_oid, 'EXECUTE')
       OR NOT has_function_privilege('authenticated', v_fn_oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'Privilège EXECUTE effectif manquant pour anon ou authenticated sur %.', v_fn_sig;
    END IF;

    IF to_regrole('service_role') IS NOT NULL
       AND has_function_privilege('service_role', v_fn_oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'Privilège EXECUTE effectif inattendu pour service_role sur %.', v_fn_sig;
    END IF;

    SELECT
      bool_or(a.grantee = 'anon'::regrole AND a.privilege_type = 'EXECUTE' AND NOT a.is_grantable),
      bool_or(a.grantee = 'authenticated'::regrole AND a.privilege_type = 'EXECUTE' AND NOT a.is_grantable),
      count(*) FILTER (
        WHERE a.privilege_type <> 'EXECUTE'
           OR a.grantee NOT IN (v_owner, 'anon'::regrole, 'authenticated'::regrole)
           OR (a.grantee IN ('anon'::regrole, 'authenticated'::regrole) AND a.is_grantable)
      )
    INTO v_has_anon, v_has_auth, v_bad_acl
    FROM aclexplode(v_proacl) AS a;

    IF NOT coalesce(v_has_anon, false)
       OR NOT coalesce(v_has_auth, false)
       OR coalesce(v_bad_acl, 0) > 0 THEN
      RAISE EXCEPTION 'ACL EXECUTE non conforme sur % (anon=%, authenticated=%, entrées non autorisées=%).',
        v_fn_sig, coalesce(v_has_anon, false), coalesce(v_has_auth, false), coalesce(v_bad_acl, 0);
    END IF;
  END LOOP;
END $$;
