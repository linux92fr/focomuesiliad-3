-- PV index mutations are performed only by the trusted embed-pv Edge Function.
-- Keep authenticated reads for search/fallback display, but remove direct table writes.
drop policy if exists "pv_documents_auth_write" on public.pv_documents;
drop policy if exists "pv_documents_auth_update" on public.pv_documents;
drop policy if exists "pv_documents_auth_delete" on public.pv_documents;

revoke insert, update, delete, truncate, references, trigger
  on table public.pv_documents from public, anon, authenticated;
grant select on table public.pv_documents to authenticated;
grant all on table public.pv_documents to service_role;
