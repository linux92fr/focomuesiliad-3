-- Serialize session reads and feedback writes with credential revocation.
-- The credential row lock is held until each RPC transaction completes.
-- This migration is a candidate only; do not apply without explicit approval.

begin;

create or replace function public.read_anonymous_chat_session(
  p_session_id uuid,
  p_token_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_credential public.chat_session_credentials%rowtype;
  v_session jsonb;
  v_feedback jsonb;
begin
  if p_session_id is null
     or p_token_hash is null
     or p_token_hash !~ '^[0-9a-f]{64}$' then
    return null;
  end if;

  select * into v_credential
  from public.chat_session_credentials
  where session_id = p_session_id
    and token_hash = p_token_hash
  for update;

  if not found
     or v_credential.revoked_at is not null
     or v_credential.expires_at <= clock_timestamp() then
    return null;
  end if;

  update public.chat_session_credentials
  set last_used_at = clock_timestamp()
  where session_id = p_session_id
    and token_hash = p_token_hash;

  select to_jsonb(s) into v_session
  from public.chat_sessions s
  where s.id = p_session_id;

  if v_session is null then
    return jsonb_build_object('missing', true);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'message_index', f.message_index,
    'rating', f.rating
  ) order by f.message_index), '[]'::jsonb)
  into v_feedback
  from public.chat_feedback f
  where f.session_id = p_session_id;

  return jsonb_build_object('session', v_session, 'feedback', v_feedback);
end;
$$;

create or replace function public.write_anonymous_chat_feedback(
  p_session_id uuid,
  p_token_hash text,
  p_message_index integer,
  p_rating text
)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_credential public.chat_session_credentials%rowtype;
  v_messages jsonb;
  v_count integer;
  v_target jsonb;
  v_item jsonb;
  v_expected_role text;
  v_index integer := 0;
begin
  if p_session_id is null
     or p_token_hash is null
     or p_token_hash !~ '^[0-9a-f]{64}$'
     or p_message_index is null
     or (p_rating is not null and p_rating not in ('up', 'down')) then
    return 'invalid';
  end if;

  select * into v_credential
  from public.chat_session_credentials
  where session_id = p_session_id
    and token_hash = p_token_hash
  for update;

  if not found
     or v_credential.revoked_at is not null
     or v_credential.expires_at <= clock_timestamp() then
    return 'unauthorized';
  end if;

  update public.chat_session_credentials
  set last_used_at = clock_timestamp()
  where session_id = p_session_id
    and token_hash = p_token_hash;

  select messages into v_messages
  from public.chat_sessions
  where id = p_session_id;

  if not found then
    return 'missing';
  end if;

  if v_messages is null or jsonb_typeof(v_messages) is distinct from 'array' then
    return 'invalid_history';
  end if;

  v_count := jsonb_array_length(v_messages);
  if v_count > 38 or v_count % 2 <> 0
     or p_message_index < 0 or p_message_index >= v_count
     or p_message_index % 2 <> 1 then
    return 'invalid_history';
  end if;

  for v_item in select value from jsonb_array_elements(v_messages)
  loop
    v_expected_role := case when v_index % 2 = 0 then 'user' else 'assistant' end;
    if jsonb_typeof(v_item) is distinct from 'object'
       or v_item->>'role' is distinct from v_expected_role
       or jsonb_typeof(v_item->'content') is distinct from 'string'
       or length(btrim(v_item->>'content')) = 0
       or length(btrim(v_item->>'content')) > 4000 then
      return 'invalid_history';
    end if;
    if v_index = p_message_index then
      v_target := v_item;
    end if;
    v_index := v_index + 1;
  end loop;

  if v_target->>'role' is distinct from 'assistant' then
    return 'invalid_history';
  end if;

  if p_rating is null then
    delete from public.chat_feedback
    where session_id = p_session_id
      and message_index = p_message_index;
  else
    insert into public.chat_feedback(session_id, message_index, rating)
    values (p_session_id, p_message_index, p_rating)
    on conflict (session_id, message_index)
    do update set rating = excluded.rating;
  end if;

  return 'ok';
end;
$$;


-- Append a complete user/assistant turn while holding the credential lock.
-- This serializes message writes with revocation and with other turns.
create or replace function public.append_anonymous_chat_turn(
  p_session_id uuid,
  p_token_hash text,
  p_question text,
  p_reply text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $
declare
  v_credential public.chat_session_credentials%rowtype;
  v_messages jsonb;
  v_count integer;
  v_item jsonb;
  v_expected_role text;
  v_index integer := 0;
begin
  if p_session_id is null
     or p_token_hash is null
     or p_token_hash !~ '^[0-9a-f]{64}
  from public, anon, authenticated;
revoke all on function public.write_anonymous_chat_feedback(uuid, text, integer, text)
  from public, anon, authenticated;
grant execute on function public.read_anonymous_chat_session(uuid, text)
  to service_role;
grant execute on function public.write_anonymous_chat_feedback(uuid, text, integer, text)
  to service_role;
revoke all on function public.append_anonymous_chat_turn(uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.append_anonymous_chat_turn(uuid, text, text, text)
  to service_role;

commit;

     or p_question is null
     or length(btrim(p_question)) = 0
     or length(btrim(p_question)) > 4000
     or p_reply is null
     or length(btrim(p_reply)) = 0
     or length(btrim(p_reply)) > 4000 then
    return jsonb_build_object('status', 'invalid');
  end if;

  select * into v_credential
  from public.chat_session_credentials
  where session_id = p_session_id
    and token_hash = p_token_hash
  for update;

  if not found
     or v_credential.revoked_at is not null
     or v_credential.expires_at <= clock_timestamp() then
    return jsonb_build_object('status', 'unauthorized');
  end if;

  update public.chat_session_credentials
  set last_used_at = clock_timestamp()
  where session_id = p_session_id
    and token_hash = p_token_hash;

  select messages into v_messages
  from public.chat_sessions
  where id = p_session_id
  for update;

  if not found then
    return jsonb_build_object('status', 'missing');
  end if;

  if v_messages is null or jsonb_typeof(v_messages) is distinct from 'array' then
    return jsonb_build_object('status', 'invalid_history');
  end if;

  v_count := jsonb_array_length(v_messages);
  if v_count > 38 or v_count % 2 <> 0 then
    return jsonb_build_object('status', 'invalid_history');
  end if;

  for v_item in select value from jsonb_array_elements(v_messages)
  loop
    v_expected_role := case when v_index % 2 = 0 then 'user' else 'assistant' end;
    if jsonb_typeof(v_item) is distinct from 'object'
       or v_item->>'role' is distinct from v_expected_role
       or jsonb_typeof(v_item->'content') is distinct from 'string'
       or length(btrim(v_item->>'content')) = 0
       or length(btrim(v_item->>'content')) > 4000 then
      return jsonb_build_object('status', 'invalid_history');
    end if;
    v_index := v_index + 1;
  end loop;

  update public.chat_sessions
  set messages = v_messages || jsonb_build_array(
        jsonb_build_object('role', 'user', 'content', btrim(p_question)),
        jsonb_build_object('role', 'assistant', 'content', btrim(p_reply))
      ),
      updated_at = clock_timestamp()
  where id = p_session_id;

  select jsonb_build_object('status', 'ok', 'messages', messages)
  into v_item
  from public.chat_sessions
  where id = p_session_id;
  return v_item;
end;
$;

revoke all on function public.read_anonymous_chat_session(uuid, text)
  from public, anon, authenticated;
revoke all on function public.write_anonymous_chat_feedback(uuid, text, integer, text)
  from public, anon, authenticated;
grant execute on function public.read_anonymous_chat_session(uuid, text)
  to service_role;
grant execute on function public.write_anonymous_chat_feedback(uuid, text, integer, text)
  to service_role;

commit;
