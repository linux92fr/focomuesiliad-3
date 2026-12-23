-- Run after `supabase db reset` against the local Supabase stack only.
-- These assertions validate the final schema/privilege state; they do not
-- replace authenticated Edge Function integration tests.

do $test$
declare
  bucket_public boolean;
begin
  if to_regclass('public.pv_documents') is null then
    raise exception 'Missing public.pv_documents';
  end if;
  if to_regclass('public.pv_document_locks') is null then
    raise exception 'Missing public.pv_document_locks';
  end if;

  if to_regprocedure('public.pv_document_lock(text,uuid,text)') is null then
    raise exception 'Missing pv_document_lock(text, uuid, text)';
  end if;
  if to_regprocedure('public.pv_replace_document_chunks(text,text,jsonb,jsonb)') is null then
    raise exception 'Missing pv_replace_document_chunks(text, text, jsonb, jsonb)';
  end if;

  if not has_table_privilege('authenticated', 'public.pv_documents', 'SELECT') then
    raise exception 'authenticated must retain SELECT on pv_documents';
  end if;
  if has_table_privilege('authenticated', 'public.pv_documents', 'INSERT')
     or has_table_privilege('authenticated', 'public.pv_documents', 'UPDATE')
     or has_table_privilege('authenticated', 'public.pv_documents', 'DELETE') then
    raise exception 'authenticated still has direct write privileges on pv_documents';
  end if;

  if has_function_privilege('authenticated', 'public.pv_document_lock(text,uuid,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.pv_document_lock(text,uuid,text)', 'EXECUTE') then
    raise exception 'Untrusted roles can execute pv_document_lock';
  end if;
  if not has_function_privilege('service_role', 'public.pv_document_lock(text,uuid,text)', 'EXECUTE') then
    raise exception 'service_role cannot execute pv_document_lock';
  end if;

  if has_function_privilege('authenticated', 'public.pv_replace_document_chunks(text,text,jsonb,jsonb)', 'EXECUTE')
     or has_function_privilege('anon', 'public.pv_replace_document_chunks(text,text,jsonb,jsonb)', 'EXECUTE') then
    raise exception 'Untrusted roles can execute pv_replace_document_chunks';
  end if;
  if not has_function_privilege('service_role', 'public.pv_replace_document_chunks(text,text,jsonb,jsonb)', 'EXECUTE') then
    raise exception 'service_role cannot execute pv_replace_document_chunks';
  end if;

  if not exists (
    select 1 from pg_policies p
    where p.schemaname = 'storage'
      and p.tablename = 'objects'
      and p.policyname = 'pv_documents_storage_read'
      and p.cmd = 'SELECT'
      and p.roles @> array['authenticated']::name[]
      and lower(coalesce(p.qual, '')) like '%bucket_id%'
      and lower(coalesce(p.qual, '')) like '%pv-documents%'
      and lower(coalesce(p.qual, '')) like '%has_any_role%'
  ) then
    raise exception 'Missing correctly scoped authenticated PV Storage read policy';
  end if;

  -- An unscoped write policy (no bucket_id predicate) can affect every
  -- Storage bucket, including pv-documents, so it must fail this assertion.
  if exists (
    select 1
      from pg_policies p
     where p.schemaname = 'storage'
       and p.tablename = 'objects'
       and p.cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
       and (
         lower(coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) like '%pv-documents%'
         or lower(coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) not like '%bucket_id%'
       )
  ) then
    raise exception 'A Storage write policy may still affect pv-documents or is not provably scoped to another bucket';
  end if;

  select public into bucket_public
  from storage.buckets
  where id = 'pv-documents';

  if bucket_public is null then
    raise exception 'Missing pv-documents Storage bucket';
  end if;
  if bucket_public then
    raise exception 'pv-documents bucket must remain private';
  end if;
end
$test$;

select 'PV security schema assertions passed' as result;
