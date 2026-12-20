-- Émission atomique d'un code : un seul code non utilisé par sondage/e-mail.
begin;

create or replace function public.issue_survey_email_verification(
  p_survey_id uuid,
  p_email_hash text,
  p_code_hash text,
  p_expires_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_survey public.surveys%rowtype;
begin
  if p_survey_id is null
     or p_email_hash is null
     or p_code_hash is null
     or p_email_hash !~ '^[0-9a-f]{64}$'
     or p_code_hash !~ '^[0-9a-f]{64}$'
     or p_expires_at is null
     or p_expires_at <= now()
     or p_expires_at > now() + interval '10 minutes' then
    raise exception 'Paramètres de vérification invalides' using errcode = '22023';
  end if;

  -- Même clé de verrou que submit_external_survey_vote : émission et vote sont sérialisés.
  perform pg_advisory_xact_lock(
    hashtextextended(p_survey_id::text || ':' || p_email_hash, 0)
  );

  select * into v_survey
  from public.surveys
  where id = p_survey_id
  for share;

  if not found
     or not v_survey.is_active
     or (v_survey.starts_at is not null and v_survey.starts_at > now())
     or (v_survey.ends_at is not null and v_survey.ends_at < now())
     or v_survey.participation_mode = 'adherents_only' then
    raise exception 'Sondage fermé ou non accessible' using errcode = '22023';
  end if;

  -- Réapplique la règle anti-double-participation sous le même verrou que le vote.
  -- Ce contrôle évite d'envoyer/activer un code devenu inutile après le précontrôle HTTP.
  if not v_survey.allow_multiple_votes and exists (
    select 1
    from public.survey_external_participants
    where survey_id = p_survey_id
      and email_hash = p_email_hash
  ) then
    raise exception 'Participation déjà enregistrée' using errcode = '23505';
  end if;

  update public.survey_email_verifications
  set used_at = now()
  where survey_id = p_survey_id
    and email_hash = p_email_hash
    and used_at is null;

  insert into public.survey_email_verifications
    (survey_id, email_hash, code_hash, expires_at)
  values
    (p_survey_id, p_email_hash, p_code_hash, p_expires_at)
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.issue_survey_email_verification(uuid, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.issue_survey_email_verification(uuid, text, text, timestamptz)
  to service_role;

commit;