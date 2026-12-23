-- Reconstruct the PV Storage policy baseline before server-only writes.
-- Keep the policy semantics aligned with the verified production policies:
-- only elevated document roles can read or mutate objects in pv-documents.
-- The following hardening migration removes the three write policies while
-- preserving the read policy.

drop policy if exists pv_documents_storage_insert on storage.objects;
drop policy if exists pv_documents_storage_update on storage.objects;
drop policy if exists pv_documents_storage_delete on storage.objects;
drop policy if exists pv_documents_storage_read on storage.objects;

create policy pv_documents_storage_read
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'pv-documents'
    and public.has_any_role(
      auth.uid(),
      array['admin', 'representant', 'gestionnaire_documents']::public.user_role[]
    )
  );

create policy pv_documents_storage_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'pv-documents'
    and public.has_any_role(
      auth.uid(),
      array['admin', 'representant', 'gestionnaire_documents']::public.user_role[]
    )
  );

create policy pv_documents_storage_update
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'pv-documents'
    and public.has_any_role(
      auth.uid(),
      array['admin', 'representant', 'gestionnaire_documents']::public.user_role[]
    )
  )
  with check (
    bucket_id = 'pv-documents'
    and public.has_any_role(
      auth.uid(),
      array['admin', 'representant', 'gestionnaire_documents']::public.user_role[]
    )
  );

create policy pv_documents_storage_delete
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'pv-documents'
    and public.has_any_role(
      auth.uid(),
      array['admin', 'representant', 'gestionnaire_documents']::public.user_role[]
    )
  );
