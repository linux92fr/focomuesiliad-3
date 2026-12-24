# Manual concurrency regression procedure

Run only on an isolated local Supabase database after both anonymous-chat
security migrations have been applied. Use a disposable synthetic session and
the same 64-character token hash in both SQL editor sessions. Never run this
procedure against production data.

The credential row lock is the serialization point. PostgreSQL holds the
\`FOR UPDATE\` lock until the surrounding transaction commits, including after
the RPC returns.

## Case A — an append gets the lock first

In SQL session A, substitute the synthetic UUID and token hash:

\`\`\`sql
begin;
select session_id
from public.chat_session_credentials
where session_id = '<synthetic-session-uuid>'
  and token_hash = '<64-character-test-hash>'
for update;

select public.append_anonymous_chat_turn(
  '<synthetic-session-uuid>',
  '<64-character-test-hash>',
  'Question concurrente A',
  'Réponse concurrente A'
);
select pg_sleep(10);
commit;
\`\`\`

While session A is sleeping, run this in SQL session B:

\`\`\`sql
begin;
update public.chat_session_credentials
set revoked_at = clock_timestamp()
where session_id = '<synthetic-session-uuid>'
  and token_hash = '<64-character-test-hash>';
commit;
\`\`\`

Expected: session B's UPDATE waits for A to commit. The append is committed
before revocation. After B commits, any further append with that token must
return \`unauthorized\`.

## Case B — revocation gets the lock first

Reset the synthetic credential to active in the isolated test database.
In SQL session B:

\`\`\`sql
begin;
select session_id
from public.chat_session_credentials
where session_id = '<synthetic-session-uuid>'
  and token_hash = '<64-character-test-hash>'
for update;

update public.chat_session_credentials
set revoked_at = clock_timestamp()
where session_id = '<synthetic-session-uuid>'
  and token_hash = '<64-character-test-hash>';
select pg_sleep(10);
commit;
\`\`\`

While session B is sleeping, run in SQL session A:

\`\`\`sql
select public.append_anonymous_chat_turn(
  '<synthetic-session-uuid>',
  '<64-character-test-hash>',
  'Question concurrente B',
  'Réponse qui ne doit pas être ajoutée'
);
\`\`\`

Expected: A waits for B to commit, then returns \`unauthorized\`. The session's
messages remain unchanged.

## Concurrent appends

Start two transactions in separate sessions and call
\`append_anonymous_chat_turn\` for the same active synthetic credential.
Expected: both calls serialize on the credential row and then on the session
row; each complete user/assistant pair is retained, with no lost update and
valid alternating roles.

Record the returned values and inspect the final \`chat_sessions.messages\`
array. Clean up the synthetic session after the test. Do not treat static CI
or the single-transaction regression script as proof of these concurrency
properties; the two-session procedure is required.
