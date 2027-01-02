-- Migration corrective défensive et idempotente : alignement de public.user_roles.role sur public.user_role.
-- Position : 20260706120002 (après 20260706120001_baseline_historical_tables.sql).
-- Couvre État A (base vierge avec app_role), État B1 (rejouée au point #18 avec user_role)
-- et État B2 (base avancée post-#36 avec user_role).

DO $$
DECLARE
  v_col_udt text;
  v_is_nullable text;
  v_col_default text;
  v_rls_enabled boolean;
  v_state text; -- 'A', 'B1', 'B2'
  v_app_labels text[];
  v_user_labels text[];
  v_missing_labels text[];
  v_bad_rows bigint;
  v_unexpected_deps text;
  v_extra_pols text;
  v_bad_con int;
  v_bad_idx int;
  v_idx_def record;
  v_idx_got record;
  v_fn record;
  v_fn_oid oid;
  v_fn_owner oid;
  v_fn_acl aclitem[];
  v_bad_acl int;
  v_pol record;
  v_got_qual text;
  v_got_wc text;
  v_acl_before_has_role aclitem[];
  v_acl_before_editor aclitem[];
  v_acl_after aclitem[];
  v_pol_total int;
BEGIN
  -- =========================================================================
  -- 1. Contrôle préalable des enums et de la table public.user_roles
  -- =========================================================================
  IF to_regclass('public.user_roles') IS NULL THEN
    RAISE EXCEPTION 'Dépendance manquante : table public.user_roles introuvable.';
  END IF;

  SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
  INTO v_app_labels
  FROM pg_enum e
  JOIN pg_type t ON t.oid = e.enumtypid
  JOIN pg_namespace n ON n.oid = t.typnamespace
  WHERE n.nspname = 'public' AND t.typname = 'app_role';

  IF v_app_labels IS DISTINCT FROM ARRAY['admin', 'moderator', 'user']::text[] THEN
    RAISE EXCEPTION 'Type public.app_role absent ou labels incompatibles : %', v_app_labels;
  END IF;

  SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
  INTO v_user_labels
  FROM pg_enum e
  JOIN pg_type t ON t.oid = e.enumtypid
  JOIN pg_namespace n ON n.oid = t.typnamespace
  WHERE n.nspname = 'public' AND t.typname = 'user_role';

  SELECT array_agg(req.lbl ORDER BY req.lbl)
  INTO v_missing_labels
  FROM unnest(ARRAY[
    'admin', 'representant', 'adherent', 'public', 'redacteur',
    'tresorier', 'secretaire', 'visio', 'gestionnaire_documents'
  ]::text[]) AS req(lbl)
  WHERE NOT (req.lbl = ANY(coalesce(v_user_labels, ARRAY[]::text[])));

  IF v_missing_labels IS NOT NULL THEN
    RAISE EXCEPTION 'Type public.user_role absent ou labels manquants : %', v_missing_labels;
  END IF;

  -- =========================================================================
  -- 2. Contrôle colonne et détermination stricte de l'état (A, B1, B2)
  -- =========================================================================
  SELECT c.udt_name, c.is_nullable, c.column_default
  INTO v_col_udt, v_is_nullable, v_col_default
  FROM information_schema.columns c
  WHERE c.table_schema = 'public' AND c.table_name = 'user_roles' AND c.column_name = 'role';

  IF v_col_udt IS NULL OR v_is_nullable <> 'NO' THEN
    RAISE EXCEPTION 'Colonne public.user_roles.role absente ou nullable (udt=%, nullable=%).', v_col_udt, v_is_nullable;
  END IF;

  IF v_col_udt = 'app_role' THEN
    v_state := 'A';
    IF v_user_labels IS DISTINCT FROM ARRAY[
      'admin', 'representant', 'adherent', 'public', 'redacteur',
      'tresorier', 'secretaire', 'visio', 'gestionnaire_documents'
    ]::text[] THEN
      RAISE EXCEPTION 'Labels ou ordre inattendu dans public.user_role (État A) : %', v_user_labels;
    END IF;
  ELSIF v_col_udt = 'user_role' THEN
    IF to_regclass('public.public_submission_events') IS NULL
       AND EXISTS (
         SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relname = 'newsletter_subscribers' AND p.polname = 'newsletter_sub_update'
       )
       AND EXISTS (
         SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relname = 'survey_responses' AND p.polname = 'survey_responses_select_own'
           AND p.polroles = ARRAY[0::oid]
       ) THEN
      v_state := 'B1';
    ELSIF to_regclass('public.public_submission_events') IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relname = 'newsletter_subscribers' AND p.polname = 'newsletter_sub_update'
       )
       AND EXISTS (
         SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relname = 'survey_responses' AND p.polname = 'survey_responses_select_own'
           AND p.polroles = ARRAY['authenticated'::regrole::oid]::oid[]
       ) THEN
      v_state := 'B2';
    ELSE
      RAISE EXCEPTION 'État hybride ou non reconnu pour public.user_roles.role déjà en user_role.';
    END IF;
  ELSE
    RAISE EXCEPTION 'Type inattendu pour public.user_roles.role : %', v_col_udt;
  END IF;

  -- =========================================================================
  -- 3. Contrôle structurel complet de public.user_roles (RLS, contraintes, index)
  -- =========================================================================
  SELECT relrowsecurity INTO v_rls_enabled
  FROM pg_class WHERE oid = 'public.user_roles'::regclass;
  IF NOT coalesce(v_rls_enabled, false) THEN
    RAISE EXCEPTION 'RLS désactivée sur public.user_roles.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint con
    WHERE con.conrelid = 'public.user_roles'::regclass AND con.contype = 'p'
      AND con.conname = 'user_roles_pkey' AND NOT con.condeferrable AND con.convalidated
      AND (SELECT array_agg(att.attname::text ORDER BY k.ord)
           FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
           JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = k.attnum) = ARRAY['id']
  ) THEN
    RAISE EXCEPTION 'Clé primaire user_roles_pkey absente ou incompatible.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint con
    WHERE con.conrelid = 'public.user_roles'::regclass AND con.contype = 'u'
      AND con.conname = 'user_roles_user_id_role_key' AND NOT con.condeferrable AND con.convalidated
      AND (SELECT array_agg(att.attname::text ORDER BY k.ord)
           FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
           JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = k.attnum) = ARRAY['user_id', 'role']
  ) THEN
    RAISE EXCEPTION 'Contrainte UNIQUE user_roles_user_id_role_key absente ou incompatible.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint con
    WHERE con.conrelid = 'public.user_roles'::regclass AND con.contype = 'f'
      AND con.conname = 'user_roles_user_id_fkey' AND con.confrelid = 'auth.users'::regclass
      AND con.confdeltype = 'c' AND con.confupdtype = 'a'
      AND NOT con.condeferrable AND con.convalidated
      AND (SELECT array_agg(att.attname::text ORDER BY k.ord)
           FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
           JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = k.attnum) = ARRAY['user_id']
      AND (SELECT array_agg(att.attname::text ORDER BY k.ord)
           FROM unnest(con.confkey) WITH ORDINALITY AS k(attnum, ord)
           JOIN pg_attribute att ON att.attrelid = con.confrelid AND att.attnum = k.attnum) = ARRAY['id']
  ) THEN
    RAISE EXCEPTION 'Clé étrangère user_roles_user_id_fkey absente ou incompatible.';
  END IF;

  SELECT count(*) INTO v_bad_con
  FROM pg_constraint
  WHERE conrelid = 'public.user_roles'::regclass
    AND contype IN ('p', 'u', 'c', 'f', 'x')
    AND conname NOT IN ('user_roles_pkey', 'user_roles_user_id_role_key', 'user_roles_user_id_fkey');
  IF v_bad_con > 0 THEN
    RAISE EXCEPTION 'Contrainte(s) supplémentaire(s) inattendue(s) sur public.user_roles (%).', v_bad_con;
  END IF;

  SELECT count(*) INTO v_bad_idx
  FROM pg_index ix
  JOIN pg_class ic ON ic.oid = ix.indexrelid
  WHERE ix.indrelid = 'public.user_roles'::regclass
    AND ic.relname NOT IN ('user_roles_pkey', 'user_roles_user_id_role_key');
  IF v_bad_idx > 0 THEN
    RAISE EXCEPTION 'Index supplémentaire(s) inattendu(s) sur public.user_roles (%).', v_bad_idx;
  END IF;

  FOR v_idx_def IN SELECT * FROM (VALUES
    ('user_roles_pkey',             ARRAY['id']::name[]),
    ('user_roles_user_id_role_key', ARRAY['user_id', 'role']::name[])
  ) AS x(iname, cols)
  LOOP
    SELECT ix.indisunique, ix.indnullsnotdistinct, ix.indisvalid, ix.indisready, ix.indislive,
           ix.indnkeyatts, ix.indnatts, ix.indexprs, ix.indpred, am.amname,
           (SELECT array_agg(att.attname ORDER BY k.ord)
            FROM unnest(ix.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
            JOIN pg_attribute att ON att.attrelid = ix.indrelid AND att.attnum = k.attnum) AS col_names,
           (SELECT bool_and(o IS NOT NULL AND o = 0) FROM unnest(ix.indoption::int2[]) AS o) AS opt_ok,
           (SELECT bool_and(ix.indcollation[k.ord - 1] = att.attcollation)
            FROM unnest(ix.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
            JOIN pg_attribute att ON att.attrelid = ix.indrelid AND att.attnum = k.attnum) AS coll_ok,
           (SELECT bool_and(opc.opcdefault AND opc.opcmethod = ic.relam)
            FROM unnest(ix.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
            JOIN pg_opclass opc ON opc.oid = ix.indclass[k.ord - 1]) AS opc_ok
    INTO v_idx_got
    FROM pg_index ix
    JOIN pg_class ic ON ic.oid = ix.indexrelid
    JOIN pg_namespace n ON n.oid = ic.relnamespace
    JOIN pg_am am ON am.oid = ic.relam
    WHERE n.nspname = 'public' AND ic.relname = v_idx_def.iname AND ix.indrelid = 'public.user_roles'::regclass;

    IF NOT FOUND OR NOT v_idx_got.indisunique OR v_idx_got.indnullsnotdistinct
       OR NOT v_idx_got.indisvalid OR NOT v_idx_got.indisready OR NOT v_idx_got.indislive
       OR v_idx_got.amname <> 'btree'
       OR v_idx_got.indnkeyatts <> array_length(v_idx_def.cols, 1)
       OR v_idx_got.indnatts <> array_length(v_idx_def.cols, 1)
       OR v_idx_got.indexprs IS NOT NULL OR v_idx_got.indpred IS NOT NULL
       OR v_idx_got.col_names <> v_idx_def.cols
       OR NOT coalesce(v_idx_got.opt_ok, false)
       OR NOT coalesce(v_idx_got.coll_ok, false)
       OR NOT coalesce(v_idx_got.opc_ok, false) THEN
      RAISE EXCEPTION 'Index "%" sur public.user_roles absent ou incompatible.', v_idx_def.iname;
    END IF;
  END LOOP;

  -- =========================================================================
  -- 4. Rejet de toute policy supplémentaire sur les 11 tables
  -- =========================================================================
  SELECT string_agg(c.relname || '.' || p.polname, ', ')
  INTO v_extra_pols
  FROM pg_policy p
  JOIN pg_class c ON c.oid = p.polrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname IN (
      'permanences', 'permanence_rdv', 'surveys', 'survey_questions', 'survey_options',
      'survey_responses', 'newsletter_subscribers', 'newsletters', 'newsletter_sends',
      'survey_external_participants', 'survey_email_verifications'
    )
    AND NOT (
      (c.relname, p.polname) IN (
        ('permanences',                  'permanences_select_public'),
        ('permanences',                  'permanences_all_admin'),
        ('permanence_rdv',               'permanence_rdv_select_owner'),
        ('permanence_rdv',               'permanence_rdv_insert_auth'),
        ('permanence_rdv',               'permanence_rdv_update_owner'),
        ('surveys',                      'surveys_select_active'),
        ('surveys',                      'surveys_all_admin'),
        ('survey_questions',             'survey_questions_select'),
        ('survey_questions',             'survey_questions_all_admin'),
        ('survey_options',               'survey_options_select'),
        ('survey_options',               'survey_options_all_admin'),
        ('survey_responses',             'survey_responses_select_own'),
        ('survey_responses',             'survey_responses_insert_auth'),
        ('survey_responses',             'survey_responses_all_admin'),
        ('newsletter_subscribers',       'newsletter_sub_insert'),
        ('newsletter_subscribers',       'newsletter_sub_admin'),
        ('newsletters',                  'newsletters_admin'),
        ('newsletter_sends',             'newsletter_sends_admin'),
        ('survey_external_participants', 'survey_external_participants_admin_select'),
        ('survey_email_verifications',   'survey_email_verifications_admin_select')
      )
      OR (v_state IN ('A', 'B1') AND (c.relname, p.polname) = ('newsletter_subscribers', 'newsletter_sub_update'))
    );

  IF v_extra_pols IS NOT NULL THEN
    RAISE EXCEPTION 'Policy/policies supplémentaire(s) inattendue(s) sur les 11 tables : %', v_extra_pols;
  END IF;

  -- =========================================================================
  -- 5. Contrôle pg_depend strict sur public.user_roles.role
  -- =========================================================================
  SELECT string_agg(dep_desc, ', ')
  INTO v_unexpected_deps
  FROM (
    SELECT DISTINCT
      d.classid::regclass::text || ':' ||
      coalesce(p.polname || '@' || c.relname, con.conname, idx.relname, d.objid::text) AS dep_desc
    FROM pg_depend d
    JOIN pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
    LEFT JOIN pg_policy p ON d.classid = 'pg_policy'::regclass AND p.oid = d.objid
    LEFT JOIN pg_class c ON c.oid = p.polrelid
    LEFT JOIN pg_namespace cn ON cn.oid = c.relnamespace
    LEFT JOIN pg_constraint con ON d.classid = 'pg_constraint'::regclass AND con.oid = d.objid
    LEFT JOIN pg_class idx ON d.classid = 'pg_class'::regclass AND idx.oid = d.objid
    LEFT JOIN pg_index ix ON ix.indexrelid = idx.oid
    LEFT JOIN pg_attrdef ad ON d.classid = 'pg_attrdef'::regclass AND ad.oid = d.objid
    WHERE d.refobjid = 'public.user_roles'::regclass
      AND a.attname = 'role'
      AND d.deptype IN ('n', 'a', 'i')
      AND NOT (
        (d.classid = 'pg_constraint'::regclass AND con.conrelid = 'public.user_roles'::regclass AND con.conname = 'user_roles_user_id_role_key' AND con.contype = 'u')
        OR (d.classid = 'pg_class'::regclass AND ix.indrelid = 'public.user_roles'::regclass AND idx.relname = 'user_roles_user_id_role_key' AND ix.indisunique)
        OR (d.classid = 'pg_attrdef'::regclass AND ad.adrelid = 'public.user_roles'::regclass)
        OR (d.classid = 'pg_policy'::regclass AND cn.nspname = 'public' AND (
          (c.relname, p.polname) IN (
            ('permanences',                  'permanences_all_admin'),
            ('permanence_rdv',               'permanence_rdv_select_owner'),
            ('permanence_rdv',               'permanence_rdv_update_owner'),
            ('surveys',                      'surveys_all_admin'),
            ('survey_questions',             'survey_questions_all_admin'),
            ('survey_options',               'survey_options_all_admin'),
            ('survey_responses',             'survey_responses_select_own'),
            ('survey_responses',             'survey_responses_all_admin'),
            ('newsletter_subscribers',       'newsletter_sub_admin'),
            ('newsletters',                  'newsletters_admin'),
            ('newsletter_sends',             'newsletter_sends_admin'),
            ('survey_external_participants', 'survey_external_participants_admin_select'),
            ('survey_email_verifications',   'survey_email_verifications_admin_select')
          )
          OR (v_state = 'B2' AND (c.relname, p.polname) IN (
            ('admin_role_permissions',       'Admins manage role permissions'),
            ('admin_user_permissions',       'Admins manage individual permissions'),
            ('formation_requests',           'Admins and formation managers can view formation requests'),
            ('formation_requests',           'Admins and formation managers can update formation requests'),
            ('formation_requests',           'Admins can delete formation requests'),
            ('formation_requests',           'Formation manager reads requests'),
            ('formation_requests',           'Formation manager updates requests'),
            ('permanence_demandes',          'Admins read permanence demandes'),
            ('permanence_demandes',          'Admins manage permanence demandes'),
            ('permanence_demandes',          'permanence_demandes_select_admin'),
            ('permanence_demandes',          'permanence_demandes_update_admin'),
            ('onlyoffice_role_permissions',  'Admins manage ONLYOFFICE role permissions'),
            ('onlyoffice_user_permissions',  'Admins manage ONLYOFFICE user permissions'),
            ('onlyoffice_permission_audit',  'Admins read ONLYOFFICE permission audit'),
            ('avent_players',                'avent_players_admin_select'),
            ('avent_progress',               'avent_progress_admin_select')
          ))
        ))
      )
  ) sub;

  IF v_unexpected_deps IS NOT NULL THEN
    RAISE EXCEPTION 'Dépendance(s) inattendue(s) sur public.user_roles.role : %', v_unexpected_deps;
  END IF;

  -- =========================================================================
  -- 6. Pré-contrôle des 4 fonctions (casse exacte prosrc, proconfig, ACL)
  -- =========================================================================
  FOR v_fn IN SELECT * FROM (VALUES
    ('public.has_role(uuid, public.user_role)',
     'SELECT EXISTS (' || E'\n' || '        SELECT 1' || E'\n' || '        FROM public.user_roles' || E'\n' || '        WHERE user_id = _user_id' || E'\n' || '          AND role::text = _role::text' || E'\n' || '      );',
     'SELECT EXISTS (' || E'\n' || '        SELECT 1' || E'\n' || '        FROM public.user_roles' || E'\n' || '        WHERE user_id = _user_id' || E'\n' || '          AND role::text = _role::text' || E'\n' || '      );'),
    ('public.has_any_role(uuid, text[])',
     'SELECT EXISTS (' || E'\n' || '    SELECT 1' || E'\n' || '    FROM public.user_roles' || E'\n' || '    WHERE user_id = _user_id' || E'\n' || '      AND role::text = ANY(_roles)' || E'\n' || '  )',
     'SELECT EXISTS (' || E'\n' || '    SELECT 1' || E'\n' || '    FROM public.user_roles' || E'\n' || '    WHERE user_id = _user_id' || E'\n' || '      AND role::text = ANY(_roles)' || E'\n' || '  )'),
    ('public.has_role(uuid, public.app_role)',
     'SELECT EXISTS (' || E'\n' || '    SELECT 1' || E'\n' || '    FROM public.user_roles' || E'\n' || '    WHERE user_id = _user_id' || E'\n' || '      AND role = _role' || E'\n' || '  )',
     'SELECT EXISTS (' || E'\n' || '        SELECT 1' || E'\n' || '        FROM public.user_roles' || E'\n' || '        WHERE user_id = _user_id' || E'\n' || '          AND role::text = _role::text' || E'\n' || '      )'),
    ('public.is_content_editor(uuid)',
     'SELECT EXISTS (' || E'\n' || '    SELECT 1' || E'\n' || '    FROM public.user_roles' || E'\n' || '    WHERE user_id = _user_id' || E'\n' || '      AND role IN (''admin'', ''moderator'')' || E'\n' || '  )',
     'SELECT EXISTS (' || E'\n' || '        SELECT 1' || E'\n' || '        FROM public.user_roles' || E'\n' || '        WHERE user_id = _user_id' || E'\n' || '          AND role::text IN (''admin'', ''moderator'')' || E'\n' || '      )')
  ) AS x(sig, src_a, src_b)
  LOOP
    IF to_regprocedure(v_fn.sig) IS NULL THEN
      RAISE EXCEPTION 'Fonction requise "%" introuvable.', v_fn.sig;
    END IF;

    SELECT p.oid, p.proowner, p.proacl
    INTO v_fn_oid, v_fn_owner, v_fn_acl
    FROM pg_proc p
    JOIN pg_language l ON l.oid = p.prolang
    WHERE p.oid = v_fn.sig::regprocedure
      AND p.prorettype = 'boolean'::regtype AND NOT p.proretset AND p.proargmodes IS NULL
      AND l.lanname = 'sql' AND p.prosecdef AND NOT p.proisstrict AND NOT p.proleakproof
      AND p.provolatile = 's' AND p.proparallel = 'u'
      AND pg_get_userbyid(p.proowner) IN ('postgres', 'supabase_admin')
      AND p.proconfig = ARRAY['search_path=public']::text[]
      AND btrim(replace(p.prosrc, E'\r\n', E'\n'), E' \t\n') =
          CASE WHEN v_state = 'A' THEN v_fn.src_a ELSE v_fn.src_b END;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Pré-contrôle fonction "%" échoué (attributs ou corps incompatibles).', v_fn.sig;
    END IF;

    IF NOT has_function_privilege('anon', v_fn_oid, 'EXECUTE')
       OR NOT has_function_privilege('authenticated', v_fn_oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'Privilège EXECUTE effectif manquant pour anon ou authenticated sur "%".', v_fn.sig;
    END IF;

    IF v_fn_acl IS NOT NULL THEN
      SELECT count(*) INTO v_bad_acl
      FROM aclexplode(v_fn_acl) AS a
      WHERE a.privilege_type <> 'EXECUTE'
         OR a.grantee NOT IN (v_fn_owner, 0, 'anon'::regrole, 'authenticated'::regrole, COALESCE(to_regrole('service_role'), 0::regrole))
         OR (a.grantee <> v_fn_owner AND (a.grantor <> v_fn_owner OR a.is_grantable));
      IF v_bad_acl > 0 THEN
        RAISE EXCEPTION 'ACL explicite non conforme sur "%" (%).', v_fn.sig, v_bad_acl;
      END IF;
    END IF;
  END LOOP;

  -- Pré-contrôle de la policy profiles liée à public.has_role(uuid, public.app_role)
  SELECT btrim(regexp_replace(coalesce(pg_get_expr(p.polqual, p.polrelid), ''), '\s+', ' ', 'g'))
  INTO v_got_qual
  FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'profiles' AND p.polname = 'Admins can view all profiles'
    AND p.polcmd = 'r' AND p.polpermissive
    AND p.polroles = ARRAY['authenticated'::regrole::oid]::oid[]
    AND p.polwithcheck IS NULL;

  IF NOT FOUND OR v_got_qual <> 'has_role(auth.uid(), ''admin''::app_role)' THEN
    RAISE EXCEPTION 'Pré-contrôle policy "profiles.Admins can view all profiles" échoué (got=%).', v_got_qual;
  END IF;

  -- =========================================================================
  -- 7. ÉTAT A : conversion depuis public.app_role vers public.user_role
  -- =========================================================================
  IF v_state = 'A' THEN
    SELECT count(*) INTO v_bad_rows
    FROM public.user_roles ur
    WHERE NOT EXISTS (
      SELECT 1 FROM pg_enum e
      JOIN pg_type t ON t.oid = e.enumtypid
      JOIN pg_namespace n ON n.oid = t.typnamespace
      WHERE n.nspname = 'public' AND t.typname = 'user_role' AND e.enumlabel = ur.role::text
    );
    IF v_bad_rows > 0 THEN
      RAISE EXCEPTION 'Conversion interrompue : % ligne(s) dans public.user_roles incompatibles avec public.user_role.', v_bad_rows;
    END IF;

    -- Pré-contrôle individuel des 13 policies liées à user_roles.role avant suppression
    FOR v_pol IN SELECT * FROM (VALUES
      ('permanences',                  'permanences_all_admin',                    '*', '(EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND (user_roles.role = ANY (ARRAY[''admin''::app_role, ''moderator''::app_role])))))'),
      ('permanence_rdv',               'permanence_rdv_select_owner',              'r', '((user_id = auth.uid()) OR (EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND (user_roles.role = ANY (ARRAY[''admin''::app_role, ''moderator''::app_role]))))))'),
      ('permanence_rdv',               'permanence_rdv_update_owner',              'w', '((user_id = auth.uid()) OR (EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND (user_roles.role = ANY (ARRAY[''admin''::app_role, ''moderator''::app_role]))))))'),
      ('surveys',                      'surveys_all_admin',                        '*', '(EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND (user_roles.role = ANY (ARRAY[''admin''::app_role, ''moderator''::app_role])))))'),
      ('survey_questions',             'survey_questions_all_admin',               '*', '(EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND (user_roles.role = ANY (ARRAY[''admin''::app_role, ''moderator''::app_role])))))'),
      ('survey_options',               'survey_options_all_admin',                 '*', '(EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND (user_roles.role = ANY (ARRAY[''admin''::app_role, ''moderator''::app_role])))))'),
      ('survey_responses',             'survey_responses_select_own',              'r', '((user_id = auth.uid()) OR is_anonymous_survey(survey_id) OR (EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND (user_roles.role = ANY (ARRAY[''admin''::app_role, ''moderator''::app_role]))))))'),
      ('survey_responses',             'survey_responses_all_admin',               '*', '(EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND (user_roles.role = ANY (ARRAY[''admin''::app_role, ''moderator''::app_role])))))'),
      ('newsletter_subscribers',       'newsletter_sub_admin',                     '*', '(EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND (user_roles.role = ANY (ARRAY[''admin''::app_role, ''moderator''::app_role])))))'),
      ('newsletters',                  'newsletters_admin',                        '*', '(EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND (user_roles.role = ANY (ARRAY[''admin''::app_role, ''moderator''::app_role])))))'),
      ('newsletter_sends',             'newsletter_sends_admin',                   '*', '(EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND (user_roles.role = ANY (ARRAY[''admin''::app_role, ''moderator''::app_role])))))'),
      ('survey_external_participants', 'survey_external_participants_admin_select', 'r', '(EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND ((user_roles.role)::text = ANY (ARRAY[''admin''::text, ''secretaire''::text])))))'),
      ('survey_email_verifications',   'survey_email_verifications_admin_select',  'r', '(EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND (user_roles.role = ''admin''::app_role))))')
    ) AS x(tbl, polname, cmd, expected_qual)
    LOOP
      SELECT btrim(regexp_replace(coalesce(pg_get_expr(p.polqual, p.polrelid), ''), '\s+', ' ', 'g'))
      INTO v_got_qual
      FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = v_pol.tbl AND p.polname = v_pol.polname
        AND p.polcmd::text = v_pol.cmd AND p.polpermissive AND p.polroles = ARRAY[0::oid] AND p.polwithcheck IS NULL;

      IF NOT FOUND OR v_got_qual <> v_pol.expected_qual THEN
        RAISE EXCEPTION 'Pré-contrôle policy "%.%" échoué (got=%).', v_pol.tbl, v_pol.polname, v_got_qual;
      END IF;
    END LOOP;

    SELECT proacl INTO v_acl_before_has_role FROM pg_proc WHERE oid = 'public.has_role(uuid, public.app_role)'::regprocedure;
    SELECT proacl INTO v_acl_before_editor   FROM pg_proc WHERE oid = 'public.is_content_editor(uuid)'::regprocedure;

    CREATE OR REPLACE FUNCTION public.has_role(_user_id UUID, _role public.app_role)
    RETURNS BOOLEAN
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
      )
    $fn$;

    CREATE OR REPLACE FUNCTION public.is_content_editor(_user_id UUID)
    RETURNS BOOLEAN
    LANGUAGE sql
    STABLE
    SECURITY DEFINER
    SET search_path = public
    AS $fn$
      SELECT EXISTS (
        SELECT 1
        FROM public.user_roles
        WHERE user_id = _user_id
          AND role::text IN ('admin', 'moderator')
      )
    $fn$;

    SELECT proacl INTO v_acl_after FROM pg_proc WHERE oid = 'public.has_role(uuid, public.app_role)'::regprocedure;
    IF v_acl_after IS DISTINCT FROM v_acl_before_has_role THEN
      RAISE EXCEPTION 'ACL modifiée sur has_role(uuid, app_role).';
    END IF;
    SELECT proacl INTO v_acl_after FROM pg_proc WHERE oid = 'public.is_content_editor(uuid)'::regprocedure;
    IF v_acl_after IS DISTINCT FROM v_acl_before_editor THEN
      RAISE EXCEPTION 'ACL modifiée sur is_content_editor(uuid).';
    END IF;

    DROP POLICY "permanences_all_admin"                    ON public.permanences;
    DROP POLICY "permanence_rdv_select_owner"              ON public.permanence_rdv;
    DROP POLICY "permanence_rdv_update_owner"              ON public.permanence_rdv;
    DROP POLICY "surveys_all_admin"                        ON public.surveys;
    DROP POLICY "survey_questions_all_admin"               ON public.survey_questions;
    DROP POLICY "survey_options_all_admin"                 ON public.survey_options;
    DROP POLICY "survey_responses_select_own"              ON public.survey_responses;
    DROP POLICY "survey_responses_all_admin"               ON public.survey_responses;
    DROP POLICY "newsletter_sub_admin"                     ON public.newsletter_subscribers;
    DROP POLICY "newsletters_admin"                        ON public.newsletters;
    DROP POLICY "newsletter_sends_admin"                   ON public.newsletter_sends;
    DROP POLICY "survey_external_participants_admin_select" ON public.survey_external_participants;
    DROP POLICY "survey_email_verifications_admin_select"   ON public.survey_email_verifications;

    ALTER TABLE public.user_roles ALTER COLUMN role DROP DEFAULT;
    ALTER TABLE public.user_roles
      ALTER COLUMN role TYPE public.user_role
      USING role::text::public.user_role;

    CREATE POLICY "permanences_all_admin" ON public.permanences FOR ALL
      USING (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role::text IN ('admin', 'moderator')));
    CREATE POLICY "permanence_rdv_select_owner" ON public.permanence_rdv FOR SELECT
      USING (user_id = auth.uid() OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role::text IN ('admin', 'moderator')));
    CREATE POLICY "permanence_rdv_update_owner" ON public.permanence_rdv FOR UPDATE
      USING (user_id = auth.uid() OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role::text IN ('admin', 'moderator')));
    CREATE POLICY "surveys_all_admin" ON public.surveys FOR ALL
      USING (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role::text IN ('admin', 'moderator')));
    CREATE POLICY "survey_questions_all_admin" ON public.survey_questions FOR ALL
      USING (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role::text IN ('admin', 'moderator')));
    CREATE POLICY "survey_options_all_admin" ON public.survey_options FOR ALL
      USING (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role::text IN ('admin', 'moderator')));
    CREATE POLICY "survey_responses_select_own" ON public.survey_responses FOR SELECT
      USING (user_id = auth.uid() OR is_anonymous_survey(survey_id) OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role::text IN ('admin', 'moderator')));
    CREATE POLICY "survey_responses_all_admin" ON public.survey_responses FOR ALL
      USING (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role::text IN ('admin', 'moderator')));
    CREATE POLICY "newsletter_sub_admin" ON public.newsletter_subscribers FOR ALL
      USING (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role::text IN ('admin', 'moderator')));
    CREATE POLICY "newsletters_admin" ON public.newsletters FOR ALL
      USING (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role::text IN ('admin', 'moderator')));
    CREATE POLICY "newsletter_sends_admin" ON public.newsletter_sends FOR ALL
      USING (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role::text IN ('admin', 'moderator')));
    CREATE POLICY "survey_external_participants_admin_select" ON public.survey_external_participants FOR SELECT
      USING (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role::text IN ('admin', 'secretaire')));
    CREATE POLICY "survey_email_verifications_admin_select" ON public.survey_email_verifications FOR SELECT
      USING (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = 'admin'::public.user_role));
  END IF;

  -- =========================================================================
  -- 8. Post-contrôle commun strict (A, B1, B2)
  -- =========================================================================
  SELECT c.udt_name, c.is_nullable, c.column_default
  INTO v_col_udt, v_is_nullable, v_col_default
  FROM information_schema.columns c
  WHERE c.table_schema = 'public' AND c.table_name = 'user_roles' AND c.column_name = 'role';

  IF v_col_udt <> 'user_role' OR v_is_nullable <> 'NO' OR v_col_default IS NOT NULL THEN
    RAISE EXCEPTION 'Contrat final public.user_roles.role non conforme (udt=%, nullable=%, default=%).',
      v_col_udt, v_is_nullable, v_col_default;
  END IF;

  -- Post-contrôle des 4 fonctions (casse exacte prosrc + ACL)
  FOR v_fn IN SELECT * FROM (VALUES
    ('public.has_role(uuid, public.user_role)',
     'SELECT EXISTS (' || E'\n' || '        SELECT 1' || E'\n' || '        FROM public.user_roles' || E'\n' || '        WHERE user_id = _user_id' || E'\n' || '          AND role::text = _role::text' || E'\n' || '      );',
     'SELECT EXISTS (' || E'\n' || '        SELECT 1' || E'\n' || '        FROM public.user_roles' || E'\n' || '        WHERE user_id = _user_id' || E'\n' || '          AND role::text = _role::text' || E'\n' || '      );'),
    ('public.has_any_role(uuid, text[])',
     'SELECT EXISTS (' || E'\n' || '    SELECT 1' || E'\n' || '    FROM public.user_roles' || E'\n' || '    WHERE user_id = _user_id' || E'\n' || '      AND role::text = ANY(_roles)' || E'\n' || '  )',
     'SELECT EXISTS (' || E'\n' || '    SELECT 1' || E'\n' || '    FROM public.user_roles' || E'\n' || '    WHERE user_id = _user_id' || E'\n' || '      AND role::text = ANY(_roles)' || E'\n' || '  )'),
    ('public.has_role(uuid, public.app_role)',
     'SELECT EXISTS (' || E'\n' || '        SELECT 1' || E'\n' || '        FROM public.user_roles' || E'\n' || '        WHERE user_id = _user_id' || E'\n' || '          AND role::text = _role::text' || E'\n' || '      )',
     'SELECT EXISTS (' || E'\n' || '        SELECT 1' || E'\n' || '        FROM public.user_roles' || E'\n' || '        WHERE user_id = _user_id' || E'\n' || '          AND role::text = _role::text' || E'\n' || '      )'),
    ('public.is_content_editor(uuid)',
     'SELECT EXISTS (' || E'\n' || '        SELECT 1' || E'\n' || '        FROM public.user_roles' || E'\n' || '        WHERE user_id = _user_id' || E'\n' || '          AND role::text IN (''admin'', ''moderator'')' || E'\n' || '      )',
     'SELECT EXISTS (' || E'\n' || '        SELECT 1' || E'\n' || '        FROM public.user_roles' || E'\n' || '        WHERE user_id = _user_id' || E'\n' || '          AND role::text IN (''admin'', ''moderator'')' || E'\n' || '      )')
  ) AS x(sig, src_after_a, src_b)
  LOOP
    SELECT p.oid, p.proowner, p.proacl
    INTO v_fn_oid, v_fn_owner, v_fn_acl
    FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
    WHERE p.oid = v_fn.sig::regprocedure
      AND p.prorettype = 'boolean'::regtype AND NOT p.proretset AND p.proargmodes IS NULL
      AND l.lanname = 'sql' AND p.prosecdef AND NOT p.proisstrict AND NOT p.proleakproof
      AND p.provolatile = 's' AND p.proparallel = 'u'
      AND pg_get_userbyid(p.proowner) IN ('postgres', 'supabase_admin')
      AND p.proconfig = ARRAY['search_path=public']::text[]
      AND btrim(replace(p.prosrc, E'\r\n', E'\n'), E' \t\n') =
          CASE WHEN v_state = 'A' THEN v_fn.src_after_a ELSE v_fn.src_b END;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Post-contrôle fonction "%" échoué.', v_fn.sig;
    END IF;

    IF NOT has_function_privilege('anon', v_fn_oid, 'EXECUTE')
       OR NOT has_function_privilege('authenticated', v_fn_oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'Post-contrôle ACL effectif échoué sur "%".', v_fn.sig;
    END IF;

    IF v_fn_acl IS NOT NULL THEN
      SELECT count(*) INTO v_bad_acl
      FROM aclexplode(v_fn_acl) AS a
      WHERE a.privilege_type <> 'EXECUTE'
         OR a.grantee NOT IN (v_fn_owner, 0, 'anon'::regrole, 'authenticated'::regrole, COALESCE(to_regrole('service_role'), 0::regrole))
         OR (a.grantee <> v_fn_owner AND (a.grantor <> v_fn_owner OR a.is_grantable));
      IF v_bad_acl > 0 THEN
        RAISE EXCEPTION 'Post-contrôle ACL explicite échoué sur "%" (%).', v_fn.sig, v_bad_acl;
      END IF;
    END IF;
  END LOOP;

  -- Post-contrôle des 12 policies permanentes liées à user_roles.role
  FOR v_pol IN SELECT * FROM (VALUES
    ('permanences',                  'permanences_all_admin',                    '*', '(EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND ((user_roles.role)::text = ANY (ARRAY[''admin''::text, ''moderator''::text])))))'),
    ('permanence_rdv',               'permanence_rdv_select_owner',              'r', '((user_id = auth.uid()) OR (EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND ((user_roles.role)::text = ANY (ARRAY[''admin''::text, ''moderator''::text]))))))'),
    ('permanence_rdv',               'permanence_rdv_update_owner',              'w', '((user_id = auth.uid()) OR (EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND ((user_roles.role)::text = ANY (ARRAY[''admin''::text, ''moderator''::text]))))))'),
    ('surveys',                      'surveys_all_admin',                        '*', '(EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND ((user_roles.role)::text = ANY (ARRAY[''admin''::text, ''moderator''::text])))))'),
    ('survey_questions',             'survey_questions_all_admin',               '*', '(EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND ((user_roles.role)::text = ANY (ARRAY[''admin''::text, ''moderator''::text])))))'),
    ('survey_options',               'survey_options_all_admin',                 '*', '(EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND ((user_roles.role)::text = ANY (ARRAY[''admin''::text, ''moderator''::text])))))'),
    ('survey_responses',             'survey_responses_all_admin',               '*', '(EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND ((user_roles.role)::text = ANY (ARRAY[''admin''::text, ''moderator''::text])))))'),
    ('newsletter_subscribers',       'newsletter_sub_admin',                     '*', '(EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND ((user_roles.role)::text = ANY (ARRAY[''admin''::text, ''moderator''::text])))))'),
    ('newsletters',                  'newsletters_admin',                        '*', '(EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND ((user_roles.role)::text = ANY (ARRAY[''admin''::text, ''moderator''::text])))))'),
    ('newsletter_sends',             'newsletter_sends_admin',                   '*', '(EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND ((user_roles.role)::text = ANY (ARRAY[''admin''::text, ''moderator''::text])))))'),
    ('survey_external_participants', 'survey_external_participants_admin_select', 'r', '(EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND ((user_roles.role)::text = ANY (ARRAY[''admin''::text, ''secretaire''::text])))))'),
    ('survey_email_verifications',   'survey_email_verifications_admin_select',  'r', '(EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND (user_roles.role = ''admin''::user_role))))')
  ) AS x(tbl, polname, cmd, expected_qual)
  LOOP
    SELECT btrim(regexp_replace(coalesce(pg_get_expr(p.polqual, p.polrelid), ''), '\s+', ' ', 'g'))
    INTO v_got_qual
    FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = v_pol.tbl AND p.polname = v_pol.polname
      AND p.polcmd::text = v_pol.cmd AND p.polpermissive AND p.polroles = ARRAY[0::oid] AND p.polwithcheck IS NULL;

    IF NOT FOUND OR v_got_qual <> v_pol.expected_qual THEN
      RAISE EXCEPTION 'Post-contrôle policy "%.%" échoué (got=%).', v_pol.tbl, v_pol.polname, v_got_qual;
    END IF;
  END LOOP;

  -- Post-contrôle de la policy profiles liée à public.has_role(uuid, public.app_role)
  SELECT btrim(regexp_replace(coalesce(pg_get_expr(p.polqual, p.polrelid), ''), '\s+', ' ', 'g'))
  INTO v_got_qual
  FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'profiles' AND p.polname = 'Admins can view all profiles'
    AND p.polcmd = 'r' AND p.polpermissive
    AND p.polroles = ARRAY['authenticated'::regrole::oid]::oid[]
    AND p.polwithcheck IS NULL;

  IF NOT FOUND OR v_got_qual <> 'has_role(auth.uid(), ''admin''::app_role)' THEN
    RAISE EXCEPTION 'Post-contrôle policy "profiles.Admins can view all profiles" échoué (got=%).', v_got_qual;
  END IF;

  -- Post-contrôle des 5 policies permanentes indépendantes de user_roles.role
  FOR v_pol IN SELECT * FROM (VALUES
    ('permanences',      'permanences_select_public',  'r', '(published = true)', NULL),
    ('permanence_rdv',   'permanence_rdv_insert_auth', 'a', NULL,                 '(user_id = auth.uid())'),
    ('surveys',          'surveys_select_active',      'r', '(is_active = true)', NULL),
    ('survey_questions', 'survey_questions_select',    'r', 'true',               NULL),
    ('survey_options',   'survey_options_select',      'r', 'true',               NULL)
  ) AS x(tbl, polname, cmd, expected_qual, expected_wc)
  LOOP
    SELECT nullif(btrim(regexp_replace(coalesce(pg_get_expr(p.polqual, p.polrelid), ''), '\s+', ' ', 'g')), ''),
           nullif(btrim(regexp_replace(coalesce(pg_get_expr(p.polwithcheck, p.polrelid), ''), '\s+', ' ', 'g')), '')
    INTO v_got_qual, v_got_wc
    FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = v_pol.tbl AND p.polname = v_pol.polname
      AND p.polcmd::text = v_pol.cmd AND p.polpermissive AND p.polroles = ARRAY[0::oid];

    IF NOT FOUND OR v_got_qual IS DISTINCT FROM v_pol.expected_qual OR v_got_wc IS DISTINCT FROM v_pol.expected_wc THEN
      RAISE EXCEPTION 'Post-contrôle policy non-role "%.%" échoué.', v_pol.tbl, v_pol.polname;
    END IF;
  END LOOP;

  -- Post-contrôle des 4 policies dépendantes de l'état (A/B1 = 21 total, B2 = 20 total)
  IF v_state IN ('A', 'B1') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname='survey_responses' AND p.polname='survey_responses_select_own'
        AND p.polcmd='r' AND p.polpermissive AND p.polroles=ARRAY[0::oid] AND p.polwithcheck IS NULL
        AND btrim(regexp_replace(pg_get_expr(p.polqual, p.polrelid), '\s+', ' ', 'g')) =
            '((user_id = auth.uid()) OR is_anonymous_survey(survey_id) OR (EXISTS ( SELECT 1 FROM user_roles WHERE ((user_roles.user_id = auth.uid()) AND ((user_roles.role)::text = ANY (ARRAY[''admin''::text, ''moderator''::text]))))))'
    ) OR NOT EXISTS (
      SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname='survey_responses' AND p.polname='survey_responses_insert_auth'
        AND p.polcmd='a' AND p.polpermissive AND p.polroles=ARRAY[0::oid] AND p.polqual IS NULL
        AND btrim(regexp_replace(pg_get_expr(p.polwithcheck, p.polrelid), '\s+', ' ', 'g')) = '(auth.uid() IS NOT NULL)'
    ) OR NOT EXISTS (
      SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname='newsletter_subscribers' AND p.polname='newsletter_sub_insert'
        AND p.polcmd='a' AND p.polpermissive AND p.polroles=ARRAY[0::oid] AND p.polqual IS NULL
        AND btrim(regexp_replace(pg_get_expr(p.polwithcheck, p.polrelid), '\s+', ' ', 'g')) = 'true'
    ) OR NOT EXISTS (
      SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname='newsletter_subscribers' AND p.polname='newsletter_sub_update'
        AND p.polcmd='w' AND p.polpermissive AND p.polroles=ARRAY[0::oid] AND p.polwithcheck IS NULL
        AND btrim(regexp_replace(pg_get_expr(p.polqual, p.polrelid), '\s+', ' ', 'g')) = 'true'
    ) THEN
      RAISE EXCEPTION 'Post-contrôle des policies A/B1 échoué.';
    END IF;
  ELSE -- État B2 (post-#36)
    IF EXISTS (
      SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname='newsletter_subscribers' AND p.polname='newsletter_sub_update'
    ) THEN
      RAISE EXCEPTION 'Policy newsletter_sub_update encore présente en État B2.';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname='survey_responses' AND p.polname='survey_responses_select_own'
        AND p.polcmd='r' AND p.polpermissive AND p.polroles=ARRAY['authenticated'::regrole::oid]::oid[] AND p.polwithcheck IS NULL
        AND btrim(regexp_replace(pg_get_expr(p.polqual, p.polrelid), '\s+', ' ', 'g')) =
            '((user_id = auth.uid()) OR has_any_role(auth.uid(), ARRAY[''admin''::text, ''secretaire''::text, ''representant''::text]))'
    ) OR NOT EXISTS (
      SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname='survey_responses' AND p.polname='survey_responses_insert_auth'
        AND p.polcmd='a' AND p.polpermissive AND p.polroles=ARRAY['authenticated'::regrole::oid]::oid[] AND p.polqual IS NULL
        AND btrim(regexp_replace(pg_get_expr(p.polwithcheck, p.polrelid), '\s+', ' ', 'g')) =
            '((user_id = auth.uid()) AND (EXISTS ( SELECT 1 FROM surveys s WHERE ((s.id = survey_responses.survey_id) AND (s.is_active = true) AND ((s.starts_at IS NULL) OR (s.starts_at <= now())) AND ((s.ends_at IS NULL) OR (s.ends_at >= now()))))) AND (EXISTS ( SELECT 1 FROM survey_questions q WHERE ((q.id = survey_responses.question_id) AND (q.survey_id = survey_responses.survey_id)))) AND ((option_id IS NULL) OR (EXISTS ( SELECT 1 FROM survey_options o WHERE ((o.id = survey_responses.option_id) AND (o.question_id = survey_responses.question_id))))))'
    ) OR NOT EXISTS (
      SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname='newsletter_subscribers' AND p.polname='newsletter_sub_insert'
        AND p.polcmd='a' AND p.polpermissive AND p.polroles=ARRAY['anon'::regrole::oid, 'authenticated'::regrole::oid]::oid[] AND p.polqual IS NULL
        AND btrim(regexp_replace(pg_get_expr(p.polwithcheck, p.polrelid), '\s+', ' ', 'g')) =
            '((is_active = true) AND (unsubscribed_at IS NULL) AND (char_length(email) <= 255) AND (email ~* ''^[^@\s]+@[^@\s]+\.[^@\s]+$''::text))'
    ) THEN
      RAISE EXCEPTION 'Post-contrôle des policies B2 échoué.';
    END IF;
  END IF;

  SELECT count(*) INTO v_pol_total
  FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public'
    AND c.relname IN (
      'permanences', 'permanence_rdv', 'surveys', 'survey_questions', 'survey_options',
      'survey_responses', 'newsletter_subscribers', 'newsletters', 'newsletter_sends',
      'survey_external_participants', 'survey_email_verifications'
    );

  IF (v_state IN ('A', 'B1') AND v_pol_total <> 21) OR (v_state = 'B2' AND v_pol_total <> 20) THEN
    RAISE EXCEPTION 'Nombre total de policies incohérent sur les 11 tables (state=%, total=%).', v_state, v_pol_total;
  END IF;
END $$;
