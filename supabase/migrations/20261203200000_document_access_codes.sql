-- Codes d'acces individuels pour l'espace documents (invites sans compte)
create table if not exists document_access_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  full_name text,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz,
  constraint document_access_codes_code_format check (code ~ '^[A-Z0-9]{4,16}$')
);

alter table document_access_codes enable row level security;

-- Seuls les admins gerent les codes ; les invites passent par l'API (service role).
drop policy if exists "Admins manage access codes" on document_access_codes;
create policy "Admins manage access codes"
  on document_access_codes
  for all
  to authenticated
  using (has_role(auth.uid(), 'admin'::user_role))
  with check (has_role(auth.uid(), 'admin'::user_role));
