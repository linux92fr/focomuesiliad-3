-- TEST-ONLY fixture for anonymous legal-chat security migration.
-- Apply only to the isolated FOCOM3 TEST project.
-- Contains schema and synthetic access configuration only; no production rows.
-- Then apply 20261224090000_secure_anonymous_chat_sessions.sql.
-- This fixture intentionally reproduces the observed pre-hardening structure.

begin;

create table if not exists public.chat_sessions (
  id uuid primary key default gen_random_uuid(),
  theme_id text,
  messages jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.chat_feedback (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null
    references public.chat_sessions(id) on delete cascade,
  message_index integer not null check (message_index >= 0),
  rating text not null check (rating in ('up', 'down')),
  created_at timestamptz not null default now(),
  constraint chat_feedback_session_id_message_index_key
    unique (session_id, message_index)
);

alter table public.chat_sessions enable row level security;
alter table public.chat_feedback enable row level security;

-- Reproduce the observed pre-hardening public policies for migration testing.
drop policy if exists chat_sessions_public on public.chat_sessions;
create policy chat_sessions_public
  on public.chat_sessions
  for all to public
  using (true)
  with check (true);

drop policy if exists chat_feedback_anon_read on public.chat_feedback;
create policy chat_feedback_anon_read
  on public.chat_feedback
  for select to anon, authenticated
  using (true);

drop policy if exists chat_feedback_anon_insert on public.chat_feedback;
create policy chat_feedback_anon_insert
  on public.chat_feedback
  for insert to anon, authenticated
  with check (true);

drop policy if exists chat_feedback_anon_update on public.chat_feedback;
create policy chat_feedback_anon_update
  on public.chat_feedback
  for update to anon, authenticated
  using (true)
  with check (true);

drop policy if exists chat_feedback_anon_delete on public.chat_feedback;
create policy chat_feedback_anon_delete
  on public.chat_feedback
  for delete to anon, authenticated
  using (true);

grant all on table public.chat_sessions, public.chat_feedback
  to anon, authenticated, service_role;

commit;
