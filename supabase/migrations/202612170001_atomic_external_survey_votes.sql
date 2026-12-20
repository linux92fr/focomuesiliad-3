-- Vote externe atomique : une transaction par vote et un verrou par sondage/e-mail.
begin;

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
  v_question_id uuid;
  v_option_id uuid;
  v_option_text text;
  v_text text;
  v_seen_questions uuid[] := array[]::uuid[];
  v_seen_options uuid[];
  v_answer_count integer := 0;
  v_len integer;
begin
  if p_survey_id is null
     or p_email_hash is null
     or p_code_hash is null
     or p_email_hash !~ '^[0-9a-f]{64}$'
     or p_code_hash !~ '^[0-9a-f]{64}$'
     or nullif(btrim(p_first_name), '') is null
     or length(btrim(p_first_name)) > 120
     or nullif(btrim(p_last_name), '') is null
     or length(btrim(p_last_name)) > 120
     or p_answers is null
     or jsonb_typeof(p_answers) <> 'array' then
    raise exception 'Données de vote invalides' using errcode = '22023';
  end if;

  v_len := jsonb_array_length(p_answers);
  if v_len < 1 or v_len > 100 then
    raise exception 'Nombre de réponses invalide' using errcode = '22023';
  end if;

  -- Sérialise uniquement les soumissions du même sondage et de la même adresse.
  perform pg_advisory_xact_lock(hashtextextended(p_survey_id::text || ':' || p_email_hash, 0));

  select * into v_survey
  from public.surveys
  where id = p_survey_id
  for share;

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
    select 1 from public.survey_external_participants
    where survey_id = p_survey_id and email_hash = p_email_hash
  ) then
    raise exception 'Participation déjà enregistrée' using errcode = '23505';
  end if;

  -- Validation intégrale avant la première insertion.
  for v_answer in select value from jsonb_array_elements(p_answers)
  loop
    if jsonb_typeof(v_answer) <> 'object'
       or coalesce(v_answer->>'question_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Format de réponse ou identifiant de question invalide' using errcode = '22023';
    end if;

    v_question_id := (v_answer->>'question_id')::uuid;
    if v_question_id = any(v_seen_questions) then
      raise exception 'Question répétée' using errcode = '22023';
    end if;
    v_seen_questions := array_append(v_seen_questions, v_question_id);

    select * into v_question
    from public.survey_questions
    where id = v_question_id and survey_id = p_survey_id;
    if not found then
      raise exception 'Question étrangère au sondage' using errcode = '22023';
    end if;

    if v_question.question_type = 'text' then
      if v_answer ? 'option_id' or v_answer ? 'option_ids' then
        raise exception 'Champs incompatibles avec une réponse libre' using errcode = '22023';
      end if;
      if jsonb_typeof(v_answer->'text_response') is distinct from 'string' then
        raise exception 'Réponse libre invalide' using errcode = '22023';
      end if;
      v_text := btrim(v_answer->>'text_response');
      if v_text = '' or length(v_text) > 10000 then
        raise exception 'Réponse libre vide ou trop longue' using errcode = '22023';
      end if;

    elsif v_question.question_type = 'single_choice' then
      if v_answer ? 'text_response' or v_answer ? 'option_ids'
         or coalesce(v_answer->>'option_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'Option de réponse invalide' using errcode = '22023';
      end if;
      v_option_id := (v_answer->>'option_id')::uuid;
      if not exists (
        select 1 from public.survey_options
        where id = v_option_id and question_id = v_question_id
      ) then
        raise exception 'Option étrangère à la question' using errcode = '22023';
      end if;

    elsif v_question.question_type = 'multiple_choice' then
      if v_answer ? 'text_response' or v_answer ? 'option_id' then
        raise exception 'Choix multiples invalides' using errcode = '22023';
      end if;
      if jsonb_typeof(v_answer->'option_ids') is distinct from 'array' then
        raise exception 'Choix multiples invalides' using errcode = '22023';
      end if;
      v_len := jsonb_array_length(v_answer->'option_ids');
      if v_len < 1 or v_len > 100 then
        raise exception 'Choix multiples invalides' using errcode = '22023';
      end if;
      v_seen_options := array[]::uuid[];
      for v_option_text in
        select value from jsonb_array_elements_text(v_answer->'option_ids')
      loop
        if v_option_text is null
           or v_option_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}
          raise exception 'Identifiant d’option invalide' using errcode = '22023';
        end if;
        v_option_id := v_option_text::uuid;
        if v_option_id = any(v_seen_options) then
          raise exception 'Option répétée' using errcode = '22023';
        end if;
        v_seen_options := array_append(v_seen_options, v_option_id);
        if not exists (
          select 1 from public.survey_options
          where id = v_option_id and question_id = v_question_id
        ) then
          raise exception 'Option étrangère à la question' using errcode = '22023';
        end if;
      end loop;
    else
      raise exception 'Type de question non pris en charge' using errcode = '22023';
    end if;

    v_answer_count := v_answer_count + 1;
  end loop;

  insert into public.survey_external_participants
    (survey_id, first_name, last_name, email_hash)
  values
    (p_survey_id, btrim(p_first_name), btrim(p_last_name), p_email_hash)
  returning id into v_participant_id;

  for v_answer in select value from jsonb_array_elements(p_answers)
  loop
    v_question_id := (v_answer->>'question_id')::uuid;
    select * into v_question
    from public.survey_questions
    where id = v_question_id and survey_id = p_survey_id;

    if v_question.question_type = 'text' then
      insert into public.survey_responses
        (survey_id, question_id, text_response, external_participant_id, user_id)
      values
        (p_survey_id, v_question_id, btrim(v_answer->>'text_response'), v_participant_id, null);
    elsif v_question.question_type = 'single_choice' then
      insert into public.survey_responses
        (survey_id, question_id, option_id, external_participant_id, user_id)
      values
        (p_survey_id, v_question_id, (v_answer->>'option_id')::uuid, v_participant_id, null);
    else
      for v_option_text in
        select value from jsonb_array_elements_text(v_answer->'option_ids')
      loop
        insert into public.survey_responses
          (survey_id, question_id, option_id, external_participant_id, user_id)
        values
          (p_survey_id, v_question_id, v_option_text::uuid, v_participant_id, null);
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

revoke all on function public.submit_external_survey_vote(uuid, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.submit_external_survey_vote(uuid, text, text, text, text, jsonb) to service_role;

commit; then
          raise exception 'Identifiant d’option invalide' using errcode = '22023';
        end if;
        v_option_id := v_option_text::uuid;
        if v_option_id = any(v_seen_options) then
          raise exception 'Option répétée' using errcode = '22023';
        end if;
        v_seen_options := array_append(v_seen_options, v_option_id);
        if not exists (
          select 1 from public.survey_options
          where id = v_option_id and question_id = v_question_id
        ) then
          raise exception 'Option étrangère à la question' using errcode = '22023';
        end if;
      end loop;
    else
      raise exception 'Type de question non pris en charge' using errcode = '22023';
    end if;

    v_answer_count := v_answer_count + 1;
  end loop;

  insert into public.survey_external_participants
    (survey_id, first_name, last_name, email_hash)
  values
    (p_survey_id, btrim(p_first_name), btrim(p_last_name), p_email_hash)
  returning id into v_participant_id;

  for v_answer in select value from jsonb_array_elements(p_answers)
  loop
    v_question_id := (v_answer->>'question_id')::uuid;
    select * into v_question
    from public.survey_questions
    where id = v_question_id and survey_id = p_survey_id;

    if v_question.question_type = 'text' then
      insert into public.survey_responses
        (survey_id, question_id, text_response, external_participant_id, user_id)
      values
        (p_survey_id, v_question_id, btrim(v_answer->>'text_response'), v_participant_id, null);
    elsif v_question.question_type = 'single_choice' then
      insert into public.survey_responses
        (survey_id, question_id, option_id, external_participant_id, user_id)
      values
        (p_survey_id, v_question_id, (v_answer->>'option_id')::uuid, v_participant_id, null);
    else
      for v_option_text in
        select value from jsonb_array_elements_text(v_answer->'option_ids')
      loop
        insert into public.survey_responses
          (survey_id, question_id, option_id, external_participant_id, user_id)
        values
          (p_survey_id, v_question_id, v_option_text::uuid, v_participant_id, null);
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

revoke all on function public.submit_external_survey_vote(uuid, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.submit_external_survey_vote(uuid, text, text, text, text, jsonb) to service_role;

commit;