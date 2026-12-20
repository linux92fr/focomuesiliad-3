-- Les résultats agrégés sont réservés aux rôles de gestion du sondage.
begin;

create or replace function public.get_survey_results(p_survey_id uuid)
returns table (
  question_id uuid,
  option_id uuid,
  total_count bigint,
  participant_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_jwt_role text;
begin
  -- Le rôle est issu des claims JWT vérifiés par Supabase/PostgREST.
  -- On évite auth.role(), qui est déprécié.
  v_jwt_role := coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
    ''
  );

  if v_jwt_role <> 'service_role' then
    if auth.uid() is null
       or not public.has_any_role(
         auth.uid(),
         array['admin', 'representant', 'secretaire']::public.user_role[]
       ) then
      raise exception 'Accès interdit' using errcode = '42501';
    end if;
  end if;

  return query
  with responses as (
    select sr.question_id, sr.option_id
    from public.survey_responses sr
    where sr.survey_id = p_survey_id
  ),
  participants as (
    select count(distinct coalesce(sr.user_id::text, sr.external_participant_id::text)) as total
    from public.survey_responses sr
    where sr.survey_id = p_survey_id
  )
  select r.question_id, r.option_id, count(*)::bigint,
         (select total from participants)::bigint
  from responses r
  group by r.question_id, r.option_id;
end;
$$;

revoke all on function public.get_survey_results(uuid) from public, anon, authenticated;
grant execute on function public.get_survey_results(uuid) to authenticated, service_role;

commit;