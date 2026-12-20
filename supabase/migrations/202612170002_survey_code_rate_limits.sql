-- Limitation atomique des demandes de codes, sans stockage d'IP en clair.
begin;

create table if not exists public.survey_code_rate_limits (
  key_type text not null check (key_type in ('email', 'ip')),
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}

alter table public.survey_code_rate_limits enable row level security;
revoke all on public.survey_code_rate_limits from anon, authenticated;
grant all on public.survey_code_rate_limits to service_role;

create or replace function public.consume_survey_code_rate_limit(
  p_ip_hash text,
  p_email_hash text,
  p_survey_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email_count integer;
  v_ip_count integer;
  v_now timestamptz := now();
begin
  if p_survey_id is null
     or p_email_hash is null
     or p_ip_hash is null
     or p_email_hash !~ '^[0-9a-f]{64}$'
     or p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Paramètres de limitation invalides' using errcode = '22023';
  end if;

  -- E-mail limit is scoped to one survey.
  insert into public.survey_code_rate_limits
    (key_type, key_hash, scope_key, window_start, request_count, updated_at)
  values ('email', p_email_hash, p_survey_id::text, v_now, 1, v_now)
  on conflict (key_type, key_hash, scope_key) do update
  set request_count = case
        when public.survey_code_rate_limits.window_start <= v_now - interval '15 minutes' then 1
        else public.survey_code_rate_limits.request_count + 1
      end,
      window_start = case
        when public.survey_code_rate_limits.window_start <= v_now - interval '15 minutes' then v_now
        else public.survey_code_rate_limits.window_start
      end,
      updated_at = v_now
  returning request_count into v_email_count;

  -- IP limit is global across all surveys.
  insert into public.survey_code_rate_limits
    (key_type, key_hash, scope_key, window_start, request_count, updated_at)
  values ('ip', p_ip_hash, 'global', v_now, 1, v_now)
  on conflict (key_type, key_hash, scope_key) do update
  set request_count = case
        when public.survey_code_rate_limits.window_start <= v_now - interval '15 minutes' then 1
        else public.survey_code_rate_limits.request_count + 1
      end,
      window_start = case
        when public.survey_code_rate_limits.window_start <= v_now - interval '15 minutes' then v_now
        else public.survey_code_rate_limits.window_start
      end,
      updated_at = v_now
  returning request_count into v_ip_count;

  return v_email_count <= 3 and v_ip_count <= 15;
end;
$$;

-- Purge des empreintes inactives : à appeler périodiquement par un ordonnanceur.
create or replace function public.purge_survey_code_rate_limits()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted bigint;
begin
  delete from public.survey_code_rate_limits
  where updated_at < now() - interval '24 hours';
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.purge_survey_code_rate_limits() from public, anon, authenticated;
grant execute on function public.purge_survey_code_rate_limits() to service_role;

revoke all on function public.consume_survey_code_rate_limit(text, text, uuid) from public, anon, authenticated;
grant execute on function public.consume_survey_code_rate_limit(text, text, uuid) to service_role;

commit;),
  scope_key text not null,
  window_start timestamptz not null,
  request_count integer not null check (request_count >= 1),
  updated_at timestamptz not null default now(),
  primary key (key_type, key_hash, scope_key),
  constraint survey_code_rate_limits_scope_check check (
    (key_type = 'ip' and scope_key = 'global')
    or (key_type = 'email' and scope_key ~ '^[0-9a-f-]{36}

alter table public.survey_code_rate_limits enable row level security;
revoke all on public.survey_code_rate_limits from anon, authenticated;
grant all on public.survey_code_rate_limits to service_role;

create or replace function public.consume_survey_code_rate_limit(
  p_ip_hash text,
  p_email_hash text,
  p_survey_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email_count integer;
  v_ip_count integer;
  v_now timestamptz := now();
begin
  if p_survey_id is null
     or p_email_hash is null
     or p_ip_hash is null
     or p_email_hash !~ '^[0-9a-f]{64}$'
     or p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Paramètres de limitation invalides' using errcode = '22023';
  end if;

  insert into public.survey_code_rate_limits
    (survey_id, key_type, key_hash, window_start, request_count, updated_at)
  values (p_survey_id, 'email', p_email_hash, v_now, 1, v_now)
  on conflict (survey_id, key_type, key_hash) do update
  set request_count = case
        when public.survey_code_rate_limits.window_start <= v_now - interval '15 minutes' then 1
        else public.survey_code_rate_limits.request_count + 1
      end,
      window_start = case
        when public.survey_code_rate_limits.window_start <= v_now - interval '15 minutes' then v_now
        else public.survey_code_rate_limits.window_start
      end,
      updated_at = v_now
  returning request_count into v_email_count;

  insert into public.survey_code_rate_limits
    (survey_id, key_type, key_hash, window_start, request_count, updated_at)
  values (p_survey_id, 'ip', p_ip_hash, v_now, 1, v_now)
  on conflict (survey_id, key_type, key_hash) do update
  set request_count = case
        when public.survey_code_rate_limits.window_start <= v_now - interval '15 minutes' then 1
        else public.survey_code_rate_limits.request_count + 1
      end,
      window_start = case
        when public.survey_code_rate_limits.window_start <= v_now - interval '15 minutes' then v_now
        else public.survey_code_rate_limits.window_start
      end,
      updated_at = v_now
  returning request_count into v_ip_count;

  return v_email_count <= 3 and v_ip_count <= 15;
end;
$$;

-- Purge des empreintes inactives : à appeler périodiquement par un ordonnanceur.
create or replace function public.purge_survey_code_rate_limits()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted bigint;
begin
  delete from public.survey_code_rate_limits
  where updated_at < now() - interval '24 hours';
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.purge_survey_code_rate_limits() from public, anon, authenticated;
grant execute on function public.purge_survey_code_rate_limits() to service_role;

revoke all on function public.consume_survey_code_rate_limit(text, text, uuid) from public, anon, authenticated;
grant execute on function public.consume_survey_code_rate_limit(text, text, uuid) to service_role;

commit;)
  )
);

alter table public.survey_code_rate_limits enable row level security;
revoke all on public.survey_code_rate_limits from anon, authenticated;
grant all on public.survey_code_rate_limits to service_role;

create or replace function public.consume_survey_code_rate_limit(
  p_ip_hash text,
  p_email_hash text,
  p_survey_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email_count integer;
  v_ip_count integer;
  v_now timestamptz := now();
begin
  if p_survey_id is null
     or p_email_hash is null
     or p_ip_hash is null
     or p_email_hash !~ '^[0-9a-f]{64}$'
     or p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Paramètres de limitation invalides' using errcode = '22023';
  end if;

  insert into public.survey_code_rate_limits
    (survey_id, key_type, key_hash, window_start, request_count, updated_at)
  values (p_survey_id, 'email', p_email_hash, v_now, 1, v_now)
  on conflict (survey_id, key_type, key_hash) do update
  set request_count = case
        when public.survey_code_rate_limits.window_start <= v_now - interval '15 minutes' then 1
        else public.survey_code_rate_limits.request_count + 1
      end,
      window_start = case
        when public.survey_code_rate_limits.window_start <= v_now - interval '15 minutes' then v_now
        else public.survey_code_rate_limits.window_start
      end,
      updated_at = v_now
  returning request_count into v_email_count;

  insert into public.survey_code_rate_limits
    (survey_id, key_type, key_hash, window_start, request_count, updated_at)
  values (p_survey_id, 'ip', p_ip_hash, v_now, 1, v_now)
  on conflict (survey_id, key_type, key_hash) do update
  set request_count = case
        when public.survey_code_rate_limits.window_start <= v_now - interval '15 minutes' then 1
        else public.survey_code_rate_limits.request_count + 1
      end,
      window_start = case
        when public.survey_code_rate_limits.window_start <= v_now - interval '15 minutes' then v_now
        else public.survey_code_rate_limits.window_start
      end,
      updated_at = v_now
  returning request_count into v_ip_count;

  return v_email_count <= 3 and v_ip_count <= 15;
end;
$$;

-- Purge des empreintes inactives : à appeler périodiquement par un ordonnanceur.
create or replace function public.purge_survey_code_rate_limits()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted bigint;
begin
  delete from public.survey_code_rate_limits
  where updated_at < now() - interval '24 hours';
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.purge_survey_code_rate_limits() from public, anon, authenticated;
grant execute on function public.purge_survey_code_rate_limits() to service_role;

revoke all on function public.consume_survey_code_rate_limit(text, text, uuid) from public, anon, authenticated;
grant execute on function public.consume_survey_code_rate_limit(text, text, uuid) to service_role;

commit;