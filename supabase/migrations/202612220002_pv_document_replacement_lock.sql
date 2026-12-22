-- Serialize PDF replacement operations across browser sessions.
-- Only the trusted embed-pv Edge Function (service_role) can acquire/release locks.

create table if not exists public.pv_document_locks (
  filename text primary key,
  token uuid not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

revoke all on table public.pv_document_locks from public, anon, authenticated;
grant select, insert, update, delete on table public.pv_document_locks to service_role;

create or replace function public.pv_document_lock(
  p_filename text,
  p_token uuid,
  p_action text
)
returns boolean
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  affected integer;
begin
  if p_filename is null or length(p_filename) = 0 or length(p_filename) > 500 then
    raise exception 'Invalid filename';
  end if;
  if p_token is null then
    raise exception 'Invalid lock token';
  end if;

  if p_action = 'acquire' then
    insert into public.pv_document_locks (filename, token, expires_at)
    values (p_filename, p_token, now() + interval '2 hours')
    on conflict (filename) do update
      set token = excluded.token,
          expires_at = excluded.expires_at,
          created_at = now()
      where public.pv_document_locks.expires_at <= now()
         or public.pv_document_locks.token = excluded.token;
    get diagnostics affected = row_count;
    return affected = 1;
  elsif p_action = 'release' then
    delete from public.pv_document_locks
    where filename = p_filename and token = p_token;
    get diagnostics affected = row_count;
    return affected = 1;
  else
    raise exception 'Invalid lock action';
  end if;
end;
$$;

revoke all on function public.pv_document_lock(text, uuid, text) from public, anon, authenticated;
grant execute on function public.pv_document_lock(text, uuid, text) to service_role;

comment on table public.pv_document_locks is
  'Temporary per-PDF leases used to serialize administrator replacement operations.';
