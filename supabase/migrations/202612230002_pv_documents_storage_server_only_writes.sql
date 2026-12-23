-- Restrict direct client-side mutations of the private PV document bucket.
-- Keep the existing authenticated read policy unchanged. service_role bypasses
-- Storage RLS and remains able to perform the server-side mutations.
-- Fail closed unless the three expected policies are present and bucket-scoped.
-- Any other write policy without an explicit bucket_id predicate can affect
-- pv-documents too, even if its expression does not name this bucket.

do $guard$
declare
  expected_policy_count integer;
  unsafe_policy_count integer;
begin
  select count(*) into expected_policy_count
    from pg_policies p
   where p.schemaname = 'storage' and p.tablename = 'objects'
     and (
       (p.policyname = 'pv_documents_storage_insert' and p.cmd = 'INSERT'
         and p.roles @> array['authenticated']::name[]
         and lower(coalesce(p.with_check, '')) like '%bucket_id%'
         and lower(coalesce(p.with_check, '')) like '%pv-documents%'
         and lower(coalesce(p.with_check, '')) like '%has_any_role%')
       or
       (p.policyname = 'pv_documents_storage_update' and p.cmd = 'UPDATE'
         and p.roles @> array['authenticated']::name[]
         and lower(coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) like '%bucket_id%'
         and lower(coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) like '%pv-documents%'
         and lower(coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) like '%has_any_role%')
       or
       (p.policyname = 'pv_documents_storage_delete' and p.cmd = 'DELETE'
         and p.roles @> array['authenticated']::name[]
         and lower(coalesce(p.qual, '')) like '%bucket_id%'
         and lower(coalesce(p.qual, '')) like '%pv-documents%'
         and lower(coalesce(p.qual, '')) like '%has_any_role%')
     );
  if expected_policy_count <> 3 then
    raise exception 'Expected the three correctly scoped pv-documents write policies; found %', expected_policy_count;
  end if;

  select count(*) into unsafe_policy_count
    from pg_policies p
   where p.schemaname = 'storage' and p.tablename = 'objects'
     and p.cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
     and p.policyname not in ('pv_documents_storage_insert','pv_documents_storage_update','pv_documents_storage_delete')
     and (
       lower(coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) like '%pv-documents%'
       or lower(coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) not like '%bucket_id%'
     );
  if unsafe_policy_count <> 0 then
    raise exception 'Found % additional Storage write policies that may affect pv-documents or are not explicitly bucket-scoped', unsafe_policy_count;
  end if;
end
$guard$;

drop policy pv_documents_storage_insert on storage.objects;
drop policy pv_documents_storage_update on storage.objects;
drop policy pv_documents_storage_delete on storage.objects;

-- Intentionally do not create authenticated INSERT, UPDATE or DELETE policies.
-- Direct client mutations must fail after this migration. Authenticated reads
-- continue to be governed by pv_documents_storage_read.
