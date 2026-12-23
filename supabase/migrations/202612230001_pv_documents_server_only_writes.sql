-- PV index mutations are performed only by the trusted embed-pv Edge Function.
-- Keep authenticated reads for search/fallback display, but remove direct table writes.
-- Fail closed if the live elevated write policies are not all present.
do $guard$
declare
  expected_policy_count integer;
begin
  select count(*)
    into expected_policy_count
    from pg_policies
   where schemaname = 'public'
     and tablename = 'pv_documents'
     and policyname in (
       'pv_documents_elevated_write',
       'pv_documents_elevated_update',
       'pv_documents_elevated_delete'
     );

  if expected_policy_count <> 3 then
    raise exception
      'Expected all 3 elevated pv_documents write policies; found %',
      expected_policy_count;
  end if;
end
$guard$;

drop policy pv_documents_elevated_write on public.pv_documents;
drop policy pv_documents_elevated_update on public.pv_documents;
drop policy pv_documents_elevated_delete on public.pv_documents;
drop policy if exists "pv_documents_auth_write" on public.pv_documents;
drop policy if exists "pv_documents_auth_update" on public.pv_documents;
drop policy if exists "pv_documents_auth_delete" on public.pv_documents;

revoke insert, update, delete, truncate, references, trigger
  on table public.pv_documents from public, anon, authenticated;
grant select on table public.pv_documents to authenticated;
grant all on table public.pv_documents to service_role;
