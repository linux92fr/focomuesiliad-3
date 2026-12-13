-- Tables et fonctions pour les formulaires de saisie Excel (documents-xlsx-form).
-- Traçabilité nominative des saisies (jamais écrite dans les fichiers Excel)
-- et verrous d'écriture courte durée pour éviter deux écritures simultanées.
-- NB : déjà appliqué en production (migration "create_xlsx_form_tables", 2026-12-03) ;
-- ce fichier fait foi pour les environnements neufs.

create table if not exists public.xlsx_form_submissions (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  document_id uuid,
  payload jsonb not null default '{}'::jsonb,
  submitted_by uuid references auth.users(id) on delete set null,
  submitter_name text,
  created_at timestamptz not null default now()
);

create table if not exists public.xlsx_write_locks (
  document_id uuid primary key,
  locked_until timestamptz not null
);

alter table public.xlsx_form_submissions enable row level security;
alter table public.xlsx_write_locks enable row level security;

-- Seuls les admins peuvent consulter la traçabilité des saisies.
drop policy if exists "Admins read xlsx form submissions" on public.xlsx_form_submissions;
create policy "Admins read xlsx form submissions"
  on public.xlsx_form_submissions
  for select
  using (has_role(auth.uid(), 'admin'::user_role));

-- Tente de prendre un verrou d'écriture sur un document Excel (45 s par défaut).
-- Renvoie true si le verrou est acquis, false s'il est déjà détenu et non expiré.
create or replace function public.try_xlsx_lock(p_document_id uuid, p_seconds int default 45)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ok boolean;
begin
  insert into public.xlsx_write_locks (document_id, locked_until)
  values (p_document_id, now() + make_interval(secs => p_seconds))
  on conflict (document_id)
  do update set locked_until = now() + make_interval(secs => p_seconds)
  where public.xlsx_write_locks.locked_until <= now()
  returning true into v_ok;
  return coalesce(v_ok, false);
end;
$$;

-- Libère le verrou d'écriture (appelé en fin de traitement, même en cas d'erreur).
create or replace function public.release_xlsx_lock(p_document_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.xlsx_write_locks where document_id = p_document_id;
$$;
