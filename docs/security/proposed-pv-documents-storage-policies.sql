-- PROPOSITION UNIQUEMENT — NE PAS EXECUTER AUTOMATIQUEMENT.
-- Projet Supabase partage avec focom-ues-iliad2.
-- Ce fichier est une annexe de revue, PAS une migration Supabase.
-- Application uniquement apres validation explicite, fenetre de maintenance et tests des roles.
--
-- Contrat retenu pour pv-documents :
--   SELECT : tout utilisateur authentifie (aligne sur public.pv_documents.authenticated_read).
--   INSERT/UPDATE/DELETE : admin, representant, gestionnaire_documents
--   (alignement strict sur les politiques de public.pv_documents dans la base distante).
--
-- Avant execution : confirmer que les clients historiques et v3 ont le meme besoin
-- de lecture et que les ecritures Storage sont bien effectuees par ces roles.

BEGIN;

DROP POLICY IF EXISTS pv_documents_storage_read ON storage.objects;
DROP POLICY IF EXISTS pv_documents_storage_insert ON storage.objects;
DROP POLICY IF EXISTS pv_documents_storage_update ON storage.objects;
DROP POLICY IF EXISTS pv_documents_storage_delete ON storage.objects;

CREATE POLICY pv_documents_storage_read
ON storage.objects
FOR SELECT
TO authenticated
USING (bucket_id = 'pv-documents');

CREATE POLICY pv_documents_storage_insert
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'pv-documents'
  AND public.has_any_role(
    auth.uid(),
    ARRAY['admin', 'representant', 'gestionnaire_documents']::public.user_role[]
  )
);

CREATE POLICY pv_documents_storage_update
ON storage.objects
FOR UPDATE
TO authenticated
USING (
  bucket_id = 'pv-documents'
  AND public.has_any_role(
    auth.uid(),
    ARRAY['admin', 'representant', 'gestionnaire_documents']::public.user_role[]
  )
)
WITH CHECK (
  bucket_id = 'pv-documents'
  AND public.has_any_role(
    auth.uid(),
    ARRAY['admin', 'representant', 'gestionnaire_documents']::public.user_role[]
  )
);

CREATE POLICY pv_documents_storage_delete
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'pv-documents'
  AND public.has_any_role(
    auth.uid(),
    ARRAY['admin', 'representant', 'gestionnaire_documents']::public.user_role[]
  )
);

COMMIT;

-- Verification post-application (lecture seule) :
-- SELECT policyname, cmd, roles, qual, with_check
-- FROM pg_policies
-- WHERE schemaname = 'storage' AND tablename = 'objects'
--   AND policyname LIKE 'pv_documents_storage_%'
-- ORDER BY policyname;
--
-- Tests obligatoires :
-- 1) anon : SELECT/INSERT/UPDATE/DELETE refuses.
-- 2) authenticated sans role privilegie : SELECT autorise (selon contrat existant),
--    INSERT/UPDATE/DELETE refuses.
-- 3) admin, representant, gestionnaire_documents : CRUD attendu autorise.
-- 4) autre role metier (redacteur, secretaire, tresorier) : ecriture refusee.
-- 5) UPDATE avec changement de bucket : refuse par WITH CHECK.
-- 6) verifier le flux upload, remplacement/upsert, suppression, lecture/téléchargement
--    dans les deux applications (v3 et site historique).
