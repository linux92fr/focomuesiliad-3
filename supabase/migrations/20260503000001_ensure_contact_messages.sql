-- Migration corrective idempotente et fail-closed pour public.contact_messages.
-- Remplace l'effet de " 20260503000000 create contact messages" (ignoré par Supabase CLI)
-- sans modifier ni renommer les migrations existantes, avant 20261121213000_security_hardening.sql.

DO $$
DECLARE
  v_relid regclass := to_regclass('public.contact_messages');
  v_err text;
  v_has_pk boolean;
  v_rls_enabled boolean;
  v_pol record;
  v_pol_admin record;
  v_trg record;
  v_extra_count int;
  v_insert_pol_count int;
  v_has_hardened_policy boolean := false;
  v_has_guard_trigger boolean := false;
  v_check record;
  v_norm text;
  v_norm_wc text;
BEGIN
  -- 0. Dépendances socles (20260108111046_a4aa0ca9-59ce-48b6-9f85-0593b03640bd.sql)
  IF to_regprocedure('public.has_role(uuid, public.app_role)') IS NULL
     AND to_regprocedure('public.has_role(uuid, public.user_role)') IS NULL THEN
    RAISE EXCEPTION 'Dépendance manquante : fonction public.has_role introuvable.';
  END IF;
  IF to_regprocedure('public.update_updated_at_column()') IS NULL THEN
    RAISE EXCEPTION 'Dépendance manquante : fonction public.update_updated_at_column() introuvable.';
  END IF;

  -- 1. Création ou contrôle strict du schéma de public.contact_messages
  IF v_relid IS NULL THEN
    CREATE TABLE public.contact_messages (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Général',
      status TEXT NOT NULL DEFAULT 'non-lu' CHECK (status IN ('non-lu', 'lu', 'repondu')),
      admin_reply TEXT,
      replied_at TIMESTAMP WITH TIME ZONE,
      created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT contact_messages_name_length CHECK (char_length(name) <= 100),
      CONSTRAINT contact_messages_email_length CHECK (char_length(email) <= 255),
      CONSTRAINT contact_messages_subject_length CHECK (char_length(subject) <= 200),
      CONSTRAINT contact_messages_message_length CHECK (char_length(message) <= 2000)
    );
    ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;
  ELSE
    -- 1a. Contrôle exact des colonnes : nom, type, nullabilité et valeur DEFAULT
    -- (casse exacte préservée pour 'Général' et 'non-lu' ; lower() réservé aux fonctions SQL)
    SELECT string_agg(req.col, ', ') INTO v_err
    FROM (VALUES
      ('id',          'uuid',        'NO',  'fn',  'gen_random_uuid()'),
      ('name',        'text',        'NO',  NULL,  NULL),
      ('email',       'text',        'NO',  NULL,  NULL),
      ('subject',     'text',        'NO',  NULL,  NULL),
      ('message',     'text',        'NO',  NULL,  NULL),
      ('category',    'text',        'NO',  'lit', '''Général'''),
      ('status',      'text',        'NO',  'lit', '''non-lu'''),
      ('admin_reply', 'text',        'YES', NULL,  NULL),
      ('replied_at',  'timestamptz', 'YES', NULL,  NULL),
      ('created_at',  'timestamptz', 'NO',  'fn',  'now()'),
      ('updated_at',  'timestamptz', 'NO',  'fn',  'now()')
    ) AS req(col, expected_type, expected_null, def_kind, expected_def)
    LEFT JOIN information_schema.columns c
      ON c.table_schema = 'public'
     AND c.table_name = 'contact_messages'
     AND c.column_name = req.col
    WHERE c.column_name IS NULL
       OR c.udt_name <> req.expected_type
       OR c.is_nullable <> req.expected_null
       OR (req.def_kind IS NULL AND c.column_default IS NOT NULL)
       OR (
         req.def_kind = 'fn'
         AND lower(btrim(coalesce(c.column_default, ''))) <> req.expected_def
       )
       OR (
         req.def_kind = 'lit'
         AND replace(replace(btrim(coalesce(c.column_default, '')), '::text', ''), '::character varying', '') <> req.expected_def
       );

    IF v_err IS NOT NULL THEN
      RAISE EXCEPTION 'Schéma public.contact_messages incompatible (colonnes/types/nullabilité/défauts) : %', v_err;
    END IF;

    -- 1a-bis. Colonnes supplémentaires : tolérées si nullable ou dotées d'un DEFAULT,
    -- rejetées si NOT NULL sans DEFAULT (casserait les insertions existantes).
    SELECT string_agg(c.column_name, ', ') INTO v_err
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.table_name = 'contact_messages'
      AND c.column_name NOT IN (
        'id', 'name', 'email', 'subject', 'message',
        'category', 'status', 'admin_reply', 'replied_at',
        'created_at', 'updated_at'
      )
      AND c.is_nullable = 'NO'
      AND c.column_default IS NULL
      AND coalesce(c.is_generated, 'NEVER') = 'NEVER';
    IF v_err IS NOT NULL THEN
      RAISE EXCEPTION 'Colonne(s) supplémentaire(s) incompatible(s) (NOT NULL sans DEFAULT) sur public.contact_messages : %', v_err;
    END IF;

    -- 1b. Contrôle clé primaire sur id
    SELECT EXISTS (
      SELECT 1
      FROM pg_constraint con
      JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ANY(con.conkey)
      WHERE con.conrelid = v_relid
        AND con.contype = 'p'
        AND array_length(con.conkey, 1) = 1
        AND att.attname = 'id'
    ) INTO v_has_pk;
    IF NOT v_has_pk THEN
      RAISE EXCEPTION 'Clé primaire attendue sur public.contact_messages(id) absente ou invalide.';
    END IF;

    -- 1c. Contrôle individuel et exact des 4 contraintes CHECK de longueur
    FOR v_check IN
      SELECT * FROM (VALUES
        ('contact_messages_name_length',    'char_length(name) <= 100'),
        ('contact_messages_email_length',   'char_length(email) <= 255'),
        ('contact_messages_subject_length', 'char_length(subject) <= 200'),
        ('contact_messages_message_length', 'char_length(message) <= 2000')
      ) AS exp(cname, cexpr)
    LOOP
      SELECT regexp_replace(replace(lower(btrim(pg_get_constraintdef(con.oid))), '::text', ''), '\s+', ' ', 'g')
      INTO v_norm
      FROM pg_constraint con
      WHERE con.conrelid = v_relid
        AND con.contype = 'c'
        AND con.conname = v_check.cname;

      IF NOT FOUND OR v_norm NOT IN (
        'check ((' || v_check.cexpr || '))',
        'check (' || v_check.cexpr || ')'
      ) THEN
        RAISE EXCEPTION 'Contrainte CHECK "%" absente ou non équivalente à "%".', v_check.cname, v_check.cexpr;
      END IF;
    END LOOP;

    -- 1d. Contrôle exact de la contrainte CHECK sur status
    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint con
      WHERE con.conrelid = v_relid
        AND con.contype = 'c'
        AND regexp_replace(replace(lower(btrim(pg_get_constraintdef(con.oid))), '::text', ''), '\s+', ' ', 'g') IN (
          'check ((status = any (array[''non-lu'', ''lu'', ''repondu''])))',
          'check (status = any (array[''non-lu'', ''lu'', ''repondu'']))',
          'check ((status in (''non-lu'', ''lu'', ''repondu'')))',
          'check (status in (''non-lu'', ''lu'', ''repondu''))'
        )
    ) THEN
      RAISE EXCEPTION 'Contrainte CHECK exacte sur status (''non-lu'', ''lu'', ''repondu'') absente ou modifiée.';
    END IF;

    -- 1e. Contrôle RLS activé
    SELECT relrowsecurity INTO v_rls_enabled FROM pg_class WHERE oid = v_relid;
    IF NOT coalesce(v_rls_enabled, false) THEN
      RAISE EXCEPTION 'RLS désactivé sur une table public.contact_messages préexistante.';
    END IF;
  END IF;

  -- 2. Contrôle d'absence de policies inattendues et d'unicité de la policy INSERT
  SELECT count(*) INTO v_extra_count
  FROM pg_policies p
  WHERE p.schemaname = 'public'
    AND p.tablename = 'contact_messages'
    AND p.policyname NOT IN (
      'Anyone can send a contact message',
      'Anyone can send a validated contact message',
      'Admins can read all messages',
      'Admins can update messages',
      'Admins can delete messages'
    );
  IF v_extra_count > 0 THEN
    RAISE EXCEPTION 'Policies inattendues détectées sur public.contact_messages (%).', v_extra_count;
  END IF;

  SELECT count(*) INTO v_insert_pol_count
  FROM pg_policies p
  WHERE p.schemaname = 'public'
    AND p.tablename = 'contact_messages'
    AND p.policyname IN (
      'Anyone can send a contact message',
      'Anyone can send a validated contact message'
    );
  IF v_insert_pol_count > 1 THEN
    RAISE EXCEPTION 'Conflit : les deux policies INSERT (initiale et durcie) coexistent sur public.contact_messages.';
  END IF;

  -- 2a. Policy INSERT (initiale ou durcie par 20261121213000)
  SELECT permissive, cmd, roles, qual, with_check INTO v_pol
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'contact_messages'
    AND policyname = 'Anyone can send a contact message';
  IF FOUND THEN
    IF v_pol.permissive <> 'PERMISSIVE'
       OR v_pol.cmd <> 'INSERT'
       OR NOT (v_pol.roles @> ARRAY['anon', 'authenticated']::name[] AND v_pol.roles <@ ARRAY['anon', 'authenticated']::name[])
       OR v_pol.qual IS NOT NULL
       OR btrim(coalesce(v_pol.with_check, '')) <> 'true' THEN
      RAISE EXCEPTION 'Policy "Anyone can send a contact message" existante mais incompatible.';
    END IF;
  ELSE
    SELECT permissive, cmd, roles, qual, with_check INTO v_pol
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'contact_messages'
      AND policyname = 'Anyone can send a validated contact message';
    IF FOUND THEN
      v_norm := regexp_replace(
        replace(replace(lower(btrim(coalesce(v_pol.with_check, ''))), '::text', ''), 'public.', ''),
        '\s+', ' ', 'g'
      );
      IF v_pol.permissive <> 'PERMISSIVE'
         OR v_pol.cmd <> 'INSERT'
         OR NOT (v_pol.roles @> ARRAY['anon', 'authenticated']::name[] AND v_pol.roles <@ ARRAY['anon', 'authenticated']::name[])
         OR v_pol.qual IS NOT NULL
         OR v_norm NOT IN (
           '((status = ''non-lu'') and (admin_reply is null) and (replied_at is null) and (email ~* ''^[^@\s]+@[^@\s]+\.[^@\s]+$''))',
           '((((status = ''non-lu'') and (admin_reply is null)) and (replied_at is null)) and (email ~* ''^[^@\s]+@[^@\s]+\.[^@\s]+$''))',
           '(((status = ''non-lu'') and (admin_reply is null)) and ((replied_at is null) and (email ~* ''^[^@\s]+@[^@\s]+\.[^@\s]+$'')))',
           '(status = ''non-lu'') and (admin_reply is null) and (replied_at is null) and (email ~* ''^[^@\s]+@[^@\s]+\.[^@\s]+$'')',
           'status = ''non-lu'' and admin_reply is null and replied_at is null and email ~* ''^[^@\s]+@[^@\s]+\.[^@\s]+$'''
         ) THEN
        RAISE EXCEPTION 'Policy "Anyone can send a validated contact message" existante mais incompatible (%).', v_norm;
      END IF;
      v_has_hardened_policy := true;
    ELSE
      CREATE POLICY "Anyone can send a contact message"
        ON public.contact_messages FOR INSERT
        TO anon, authenticated
        WITH CHECK (true);
    END IF;
  END IF;

  -- 2b. Policies SELECT / UPDATE / DELETE admin (égalité canonique exacte)
  FOR v_pol IN
    SELECT * FROM (VALUES
      ('Admins can read all messages',   'SELECT'),
      ('Admins can update messages',     'UPDATE'),
      ('Admins can delete messages',     'DELETE')
    ) AS exp(pname, pcmd)
  LOOP
    SELECT permissive, cmd, roles, qual, with_check INTO v_pol_admin
    FROM pg_policies p
    WHERE p.schemaname = 'public'
      AND p.tablename = 'contact_messages'
      AND p.policyname = v_pol.pname;
    IF FOUND THEN
      v_norm := regexp_replace(
        replace(replace(replace(replace(lower(btrim(coalesce(v_pol_admin.qual, ''))), 'public.', ''), '::app_role', ''), '::user_role', ''), '::text', ''),
        '\s+', ' ', 'g'
      );
      v_norm_wc := regexp_replace(
        replace(replace(replace(replace(lower(btrim(coalesce(v_pol_admin.with_check, ''))), 'public.', ''), '::app_role', ''), '::user_role', ''), '::text', ''),
        '\s+', ' ', 'g'
      );
      IF v_pol_admin.permissive <> 'PERMISSIVE'
         OR v_pol_admin.cmd <> v_pol.pcmd
         OR v_pol_admin.roles <> ARRAY['authenticated']::name[]
         OR (
           v_pol.pcmd IN ('SELECT', 'DELETE')
           AND v_pol_admin.with_check IS NOT NULL
         )
         OR (
           v_pol.pcmd = 'UPDATE'
           AND v_pol_admin.with_check IS NOT NULL
           AND v_norm_wc NOT IN (
             'has_role(auth.uid(), ''admin'')',
             '(has_role(auth.uid(), ''admin''))'
           )
         )
         OR v_norm NOT IN (
           'has_role(auth.uid(), ''admin'')',
           '(has_role(auth.uid(), ''admin''))'
         ) THEN
        RAISE EXCEPTION 'Policy "%" existante mais incompatible (qual=%, with_check=%).', v_pol.pname, v_norm, v_norm_wc;
      END IF;
    ELSE
      IF v_pol.pcmd = 'SELECT' THEN
        CREATE POLICY "Admins can read all messages"
          ON public.contact_messages FOR SELECT
          TO authenticated
          USING (public.has_role(auth.uid(), 'admin'));
      ELSIF v_pol.pcmd = 'UPDATE' THEN
        CREATE POLICY "Admins can update messages"
          ON public.contact_messages FOR UPDATE
          TO authenticated
          USING (public.has_role(auth.uid(), 'admin'));
      ELSE
        CREATE POLICY "Admins can delete messages"
          ON public.contact_messages FOR DELETE
          TO authenticated
          USING (public.has_role(auth.uid(), 'admin'));
      END IF;
    END IF;
  END LOOP;

  -- 3. Contrôle strict des triggers et création conditionnelle de update_contact_messages_updated_at
  SELECT count(*) INTO v_extra_count
  FROM pg_trigger
  WHERE tgrelid = 'public.contact_messages'::regclass
    AND NOT tgisinternal
    AND tgname NOT IN ('update_contact_messages_updated_at', 'guard_contact_submission');
  IF v_extra_count > 0 THEN
    RAISE EXCEPTION 'Trigger supplémentaire inattendu détecté sur public.contact_messages (%).', v_extra_count;
  END IF;

  SELECT tgenabled, tgtype, tgfoid INTO v_trg
  FROM pg_trigger
  WHERE tgrelid = 'public.contact_messages'::regclass
    AND tgname = 'guard_contact_submission'
    AND NOT tgisinternal;
  IF FOUND THEN
    IF v_trg.tgenabled NOT IN ('O', 'A')
       OR (v_trg.tgtype & 63) <> 7
       OR v_trg.tgfoid <> 'public.guard_contact_submission()'::regprocedure THEN
      RAISE EXCEPTION 'Trigger guard_contact_submission existant mais incompatible (enabled=%, type=%, fn=%).',
        v_trg.tgenabled, v_trg.tgtype, v_trg.tgfoid::regprocedure;
    END IF;
    v_has_guard_trigger := true;
  END IF;

  -- 4. Cohérence globale : la policy INSERT durcie et guard_contact_submission vont de pair
  IF v_has_hardened_policy <> v_has_guard_trigger THEN
    RAISE EXCEPTION 'État incohérent sur public.contact_messages : policy INSERT durcie (%) et trigger guard_contact_submission (%) doivent être présents ensemble ou absents ensemble.',
      v_has_hardened_policy, v_has_guard_trigger;
  END IF;

  SELECT tgenabled, tgtype, tgfoid INTO v_trg
  FROM pg_trigger
  WHERE tgrelid = 'public.contact_messages'::regclass
    AND tgname = 'update_contact_messages_updated_at'
    AND NOT tgisinternal;
  IF FOUND THEN
    IF v_trg.tgenabled NOT IN ('O', 'A')
       OR (v_trg.tgtype & 63) <> 19
       OR v_trg.tgfoid <> 'public.update_updated_at_column()'::regprocedure THEN
      RAISE EXCEPTION 'Trigger update_contact_messages_updated_at existant mais incompatible (enabled=%, type=%, fn=%).',
        v_trg.tgenabled, v_trg.tgtype, v_trg.tgfoid::regprocedure;
    END IF;
  ELSE
    CREATE TRIGGER update_contact_messages_updated_at
      BEFORE UPDATE ON public.contact_messages
      FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
  END IF;
END $$;
