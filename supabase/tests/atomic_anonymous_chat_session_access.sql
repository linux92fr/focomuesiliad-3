-- Regression tests for atomic anonymous-chat session access.
-- Run only against an isolated local database after applying:
--   20261224090000_secure_anonymous_chat_sessions.sql
--   20261224180000_atomic_anonymous_chat_session_access.sql
-- This script uses synthetic rows and rolls back all changes.
-- Concurrency ordering is documented in atomic_anonymous_chat_session_concurrency.md.

begin;

do $$
declare
  v_session_id uuid := gen_random_uuid();
  v_token_hash text := repeat('a', 64);
  v_result text;
  v_messages jsonb;
begin
  insert into public.chat_sessions(id, theme_id, messages)
  values (v_session_id, 'atomic-access-test', '[]'::jsonb);

  insert into public.chat_session_credentials(
    session_id, token_hash, expires_at
  )
  values (v_session_id, v_token_hash, clock_timestamp() + interval '1 hour');

  -- A valid token must append exactly one user/assistant pair.
  v_result := public.append_anonymous_chat_turn(
    v_session_id, v_token_hash, 'Question de test', 'Réponse de test'
  );
  if v_result is distinct from 'ok' then
    raise exception 'valid append expected ok, got %', v_result;
  end if;

  select messages into v_messages
  from public.chat_sessions where id = v_session_id;
  if jsonb_array_length(v_messages) <> 2
     or v_messages->0->>'role' <> 'user'
     or v_messages->0->>'content' <> 'Question de test'
     or v_messages->1->>'role' <> 'assistant'
     or v_messages->1->>'content' <> 'Réponse de test' then
    raise exception 'valid append did not persist the expected turn';
  end if;

  -- A revoked credential must not append another turn.
  update public.chat_session_credentials
  set revoked_at = clock_timestamp()
  where session_id = v_session_id;

  v_result := public.append_anonymous_chat_turn(
    v_session_id, v_token_hash, 'Question après révocation', 'Réponse interdite'
  );
  if v_result is distinct from 'unauthorized' then
    raise exception 'revoked append expected unauthorized, got %', v_result;
  end if;

  select messages into v_messages
  from public.chat_sessions where id = v_session_id;
  if jsonb_array_length(v_messages) <> 2 then
    raise exception 'revoked append unexpectedly changed the conversation';
  end if;

  -- Expired credentials must also be rejected.
  update public.chat_session_credentials
  set revoked_at = null,
      created_at = clock_timestamp() - interval '2 hours',
      expires_at = clock_timestamp() - interval '1 hour'
  where session_id = v_session_id;

  v_result := public.append_anonymous_chat_turn(
    v_session_id, v_token_hash, 'Question après expiration', 'Réponse interdite'
  );
  if v_result is distinct from 'unauthorized' then
    raise exception 'expired append expected unauthorized, got %', v_result;
  end if;

  -- Restore a valid credential to test malformed history independently.
  update public.chat_session_credentials
  set revoked_at = null,
      created_at = clock_timestamp() - interval '2 hours',
      expires_at = clock_timestamp() + interval '1 hour'
  where session_id = v_session_id;

  update public.chat_sessions
  set messages = '[{"role":"assistant","content":"unexpected first message"}]'::jsonb
  where id = v_session_id;

  v_result := public.append_anonymous_chat_turn(
    v_session_id, v_token_hash, 'Question sur historique invalide', 'Réponse'
  );
  if v_result is distinct from 'invalid_history' then
    raise exception 'malformed history expected invalid_history, got %', v_result;
  end if;

  -- RPCs must be executable only by service_role, not browser-facing roles.
  if has_function_privilege('anon',
       'public.append_anonymous_chat_turn(uuid,text,text,text)', 'EXECUTE')
     or has_function_privilege('authenticated',
       'public.append_anonymous_chat_turn(uuid,text,text,text)', 'EXECUTE')
     or not has_function_privilege('service_role',
       'public.append_anonymous_chat_turn(uuid,text,text,text)', 'EXECUTE') then
    raise exception 'append RPC execute privileges are not restricted to service_role';
  end if;

  -- Invalid question/reply payloads must be rejected before any write.
  v_result := public.append_anonymous_chat_turn(
    v_session_id, v_token_hash, ' ', 'Réponse'
  );
  if v_result is distinct from 'invalid' then
    raise exception 'blank question expected invalid, got %', v_result;
  end if;
end;
$$;

rollback;
