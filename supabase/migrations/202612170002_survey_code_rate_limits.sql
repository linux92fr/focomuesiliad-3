-- Atomic rate limiting for external survey verification-code requests.
-- Source-only migration: do not apply to the shared Supabase project without approval.

begin;

create or replace function public.consume_survey_code_rate_limit(
  p_ip_address text,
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
  v_endpoint text;
begin
  if p_survey_id is null
     or nullif(btrim(p_email_hash), '') is null
     or nullif(btrim(p_ip_address), '') is null
     or length(p_ip_address) > 128 then
    raise exception 'Paramètres de limitation invalides' using errcode = '22023';
  end if;

  v_endpoint := 'survey-code:' || p_survey_id::text;

  insert into public.rate_limits (ip_address, endpoint, request_count, window_start, updated_at)
  values ('email:' || p_email_hash, v_endpoint, 1, now(), now())
  on conflict (ip_address, endpoint) do update
    set request_count = case
          when public.rate_limits.window_start <= now() - interval '15 minutes' then 1
          else public.rate_limits.request_count + 1
        end,
        window_start = case
          when public.rate_limits.window_start <= now() - interval '15 minutes' then now()
          else public.rate_limits.window_start
        end,
        updated_at = now()
  returning request_count into v_email_count;

  insert into public.rate_limits (ip_address, endpoint, request_count, window_start, updated_at)
  values ('ip:' || p_ip_address, v_endpoint, 1, now(), now())
  on conflict (ip_address, endpoint) do update
    set request_count = case
          when public.rate_limits.window_start <= now() - interval '15 minutes' then 1
          else public.rate_limits.request_count + 1
        end,
        window_start = case
          when public.rate_limits.window_start <= now() - interval '15 minutes' then now()
          else public.rate_limits.window_start
        end,
        updated_at = now()
  returning request_count into v_ip_count;

  -- Maximum 3 codes per email and 15 per IP, per survey, per 15-minute window.
  return v_email_count <= 3 and v_ip_count <= 15;
end;
$$;

revoke all on function public.consume_survey_code_rate_limit(text, text, uuid) from public;
revoke all on function public.consume_survey_code_rate_limit(text, text, uuid) from anon;
revoke all on function public.consume_survey_code_rate_limit(text, text, uuid) from authenticated;
grant execute on function public.consume_survey_code_rate_limit(text, text, uuid) to service_role;

commit;
