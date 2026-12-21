-- Harden XLSX write locks with operation-scoped tokens.
-- Existing lock rows are retained; any legacy row naturally expires at locked_until.
-- Apply together with the documents-xlsx-form Edge Function update.

alter table public.xlsx_write_locks
  add column if not exists lock_token uuid;

create or replace function public.acquire_xlsx_lock(
  p_document_id uuid,
  p_seconds integer default 45
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_token uuid;
begin
  if p_document_id is null then
    raise exception 'document_id is required' using errcode = '22004';
  end if;

  if p_seconds is null or p_seconds < 15 or p_seconds > 120 then
    raise exception 'lock lease must be between 15 and 120 seconds' using errcode = '22023';
  end if;

  insert into public.xlsx_write_locks (document_id, locked_until, lock_token)
  values (p_document_id, pg_catalog.now() + pg_catalog.make_interval(secs => p_seconds), pg_catalog.gen_random_uuid())
  on conflict (document_id)
  do update
    set locked_until = pg_catalog.now() + pg_catalog.make_interval(secs => p_seconds),
        lock_token = pg_catalog.gen_random_uuid()
    where public.xlsx_write_locks.locked_until <= pg_catalog.now()
  returning lock_token into v_token;

  return v_token;
end;
$function$;

create or replace function public.release_xlsx_lock_v2(
  p_document_id uuid,
  p_lock_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_deleted integer;
begin
  if p_document_id is null or p_lock_token is null then
    return false;
  end if;

  delete from public.xlsx_write_locks
   where document_id = p_document_id
     and lock_token = p_lock_token;

  get diagnostics v_deleted = row_count;
  return v_deleted = 1;
end;
$function$;

-- Legacy signatures remain temporarily available to service_role only for
-- rollback compatibility. The updated Edge Function uses the token-bound API.
do $privileges$
begin
  if pg_catalog.to_regprocedure('public.try_xlsx_lock(uuid,integer)') is not null then
    execute 'revoke all on function public.try_xlsx_lock(uuid, integer) from public, anon, authenticated';
  end if;
  if pg_catalog.to_regprocedure('public.release_xlsx_lock(uuid)') is not null then
    execute 'revoke all on function public.release_xlsx_lock(uuid) from public, anon, authenticated';
  end if;
end;
$privileges$;

revoke all on function public.acquire_xlsx_lock(uuid, integer) from public, anon, authenticated;
revoke all on function public.release_xlsx_lock_v2(uuid, uuid) from public, anon, authenticated;

grant execute on function public.acquire_xlsx_lock(uuid, integer) to service_role;
grant execute on function public.release_xlsx_lock_v2(uuid, uuid) to service_role;

comment on function public.acquire_xlsx_lock(uuid, integer) is
  'Service-role-only atomic XLSX lock acquisition; returns an operation token or NULL when held.';
comment on function public.release_xlsx_lock_v2(uuid, uuid) is
  'Service-role-only XLSX lock release; deletes only when document and operation token match.';
