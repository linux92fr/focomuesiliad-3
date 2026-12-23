-- Restrict direct client-side mutations of the private PV document bucket.
--
-- The current v3 and historical frontends must both use the authenticated
-- embed-pv Edge Function for upload, move and delete operations before this
-- migration is applied. The Edge Function uses the service_role client.
--
-- Keep the existing authenticated read policy unchanged. service_role bypasses
-- Storage RLS and remains able to perform the server-side mutations.
--
-- Scope every change to the three policies observed on storage.objects for
-- bucket_id = 'pv-documents'. Do not alter policies for other buckets.

drop policy if exists pv_documents_storage_insert on storage.objects;
drop policy if exists pv_documents_storage_update on storage.objects;
drop policy if exists pv_documents_storage_delete on storage.objects;

-- Intentionally do not create authenticated INSERT, UPDATE or DELETE policies.
-- Direct client mutations must fail after this migration. Authenticated reads
-- continue to be governed by pv_documents_storage_read.
