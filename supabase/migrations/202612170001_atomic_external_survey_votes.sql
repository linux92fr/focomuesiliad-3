-- Atomic external survey vote submission.
-- Invoked only by the submit-external-survey-vote Edge Function using service_role.
-- This migration is source-only until explicitly applied to Supabase.

begin;

-- The existing unique constraint prevents the configured allow_multiple_votes=true
-- mode from ever accepting a second vote. Serialize submissions on the survey row
-- and enforce the single-vote rule inside the transaction instead.
alter table public.survey_external_participants
  drop constraint if exists survey_external_participants_unique;

create index if not exists idx_survey_external_participants_survey_hash
  on public.survey_external_participants (survey_id, email_hash);

create or replace function public.submit_external_survey_vote(
  p_survey_id uuid,
  p_email_hash text,
  p_code_hash text,
  p_first_name text,
  p_last_name text,
  p_answers jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_survey public.surveys%rowtype;
  v_verification public.survey_email_verifications%rowtype;
  v_participant_id uuid;
  v_answer jsonb;
  v_question public.survey_questions%rowtype;
  v_option_id uuid;
  v_option_count integer;
  v_text text;
  v_type text;
  v_answer_count integer := 0;
begin
  if p_survey_id is null
     or nullif(btrim(p_email_hash), '') is null
     or nullif(btrim(p_code_hash), '') is null
     or nullif(btrim(p_first_name), '') is null
     or nullif(btrim(p_last_name), '') is null
     or jsonb_typeof(p_answers) <> 'array'
     or jsonb_array_length(p_answers) = 0 then
    raise exception 'Données de vote invalides' using errcode = '22023';
  end if;

  -- A single row lock serializes votes for this survey, including the
  -- allow_multiple_votes=false duplicate check.
  select * into v_survey
  from public.surveys
  where id = p_survey_id
  for update;

  if not found then
    raise exception 'Sondage introuvable' using errcode = 'P0002';
  end if;
  if not v_survey.is_active
     or (v_survey.starts_at is not null and v_survey.starts_at > now())
     or (v_survey.ends_at is not null and v_survey.ends_at < now())
     or v_survey.participation_mode = 'adherents_only' then
    raise exception 'Sondage fermé ou non accessible' using errcode = '22023';
  end if;

  select * into v_verification
  from public.survey_email_verifications
  where survey_id = p_survey_id
    and email_hash = p_email_hash
    and code_hash = p_code_hash
    and used_at is null
    and expires_at > now()
  order by created_at desc
  limit 1
  for update;

  if not found then
    raise exception 'Code invalide, expiré ou déjà utilisé' using errcode = '22023';
  end if;

  if not v_survey.allow_multiple_votes and exists (
    select 1
    from public.survey_external_participants
    where survey_id = p_survey_id and email_hash = p_email_hash
  ) then
    raise exception 'Une participation a déjà été enregistrée avec cette adresse professionnelle'
      using errcode = '23505';
  end if;

  -- Validate the complete payload before inserting any participant or response.
  for v_answer in select value from jsonb_array_elements(p_answers)
  loop
    if jsonb_typeof(v_answer) <> 'object' then
      raise exception 'Format de réponse invalide' using errcode = '22023';
    end if;

    if coalesce(v_answer->>'question_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Question invalide' using errcode = '22023';
    end if;

    select * into v_question
    from public.survey_questions
    where id = (v_answer->>'question_id')::uuid
      and survey_id = p_survey_id;

    if not found then
      raise exception 'Question étrangère au sondage' using errcode = '22023';
    end if;

    v_type := v_question.question_type;

    if v_type = 'text' then
      v_text := nullif(btrim(coalesce(v_answer->>'text_response', '')), '');
      if v_text is null then
        raise exception 'Une réponse libre est vide' using errcode = '22023';
      end if;
      if length(v_text) > 10000 then
        raise exception 'Réponse libre trop longue' using errcode = '22023';
      end if;
      v_answer_count := v_answer_count + 1;

    elsif v_type = 'single_choice' then
      if coalesce(v_answer->>'option_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'Option de réponse invalide' using errcode = '22023';
      end if;
      select count(*) into v_option_count
      from public.survey_options
      where id = (v_answer->>'option_id')::uuid and question_id = v_question.id;
      if v_option_count <> 1 then
        raise exception 'Option étrangère à la question' using errcode = '22023';
      end if;
      v_answer_count := v_answer_count + 1;

    elsif v_type = 'multiple_choice' then
      if jsonb_typeof(v_answer->'option_ids') <> 'array'
         or jsonb_array_length(v_answer->'option_ids') = 0 then
        raise exception 'Choix multiples manquants' using errcode = '22023';
      end if;
      for v_option_id in
        select value::text::uuid from jsonb_array_elements_text(v_answer->'option_ids')
      loop
        select count(*) into v_option_count
        from public.survey_options
        where id = v_option_id and question_id = v_question.id;
        if v_option_count <> 1 then
          raise exception 'Option étrangère à la question' using errcode = '22023';
        end if;
        v_answer_count := v_answer_count + 1;
      end loop;
    else
      raise exception 'Type de question non pris en charge' using errcode = '22023';
    end if;
  end loop;

  if v_answer_count = 0 then
    raise exception 'Aucune réponse valide' using errcode = '22023';
  end if;

  insert into public.survey_external_participants
    (survey_id, first_name, last_name, email_hash)
  values
    (p_survey_id, btrim(p_first_name), btrim(p_last_name), p_email_hash)
  returning id into v_participant_id;

  for v_answer in select value from jsonb_array_elements(p_answers)
  loop
    select * into v_question
    from public.survey_questions
    where id = (v_answer->>'question_id')::uuid
      and survey_id = p_survey_id;

    if v_question.question_type = 'text' then
      insert into public.survey_responses
        (survey_id, question_id, text_response, external_participant_id, user_id)
      values
        (p_survey_id, v_question.id, btrim(v_answer->>'text_response'), v_participant_id, null);

    elsif v_question.question_type = 'single_choice' then
      insert into public.survey_responses
        (survey_id, question_id, option_id, external_participant_id, user_id)
      values
        (p_survey_id, v_question.id, (v_answer->>'option_id')::uuid, v_participant_id, null);

    else
      for v_option_id in
        select value::text::uuid from jsonb_array_elements_text(v_answer->'option_ids')
      loop
        insert into public.survey_responses
          (survey_id, question_id, option_id, external_participant_id, user_id)
        values
          (p_survey_id, v_question.id, v_option_id, v_participant_id, null);
      end loop;
    end if;
  end loop;

  update public.survey_email_verifications
  set used_at = now()
  where id = v_verification.id and used_at is null;

  if not found then
    raise exception 'Code déjà consommé' using errcode = '40001';
  end if;

  return v_participant_id;
end;
$$;

revoke all on function public.submit_external_survey_vote(uuid, text, text, text, text, jsonb) from public;
revoke all on function public.submit_external_survey_vote(uuid, text, text, text, text, jsonb) from anon;
revoke all on function public.submit_external_survey_vote(uuid, text, text, text, text, jsonb) from authenticated;
grant execute on function public.submit_external_survey_vote(uuid, text, text, text, text, jsonb) to service_role;

commit;
