-- Replace all indexed chunks for one PDF in a single transaction.
-- Only the trusted embed-pv Edge Function (service_role) may call this RPC.

create or replace function public.pv_replace_document_chunks(
  p_filename text,
  p_original_filename text,
  p_chunks jsonb,
  p_metadata jsonb default '{}'::jsonb
)
returns integer
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  inserted_count integer;
begin
  if p_filename is null or length(p_filename) = 0 or length(p_filename) > 500 then
    raise exception 'Invalid filename';
  end if;

  if p_chunks is null or jsonb_typeof(p_chunks) is distinct from 'array' then
    raise exception 'Chunks must be a JSON array';
  end if;

  if jsonb_array_length(p_chunks) < 1 or jsonb_array_length(p_chunks) > 200 then
    raise exception 'Chunk count out of range';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_chunks) as chunk(chunk_index integer, content text)
    where chunk.chunk_index is null
       or chunk.chunk_index < 0
       or chunk.content is null
       or length(trim(chunk.content)) <= 50
  ) or (
    select count(distinct chunk.chunk_index)
    from jsonb_to_recordset(p_chunks) as chunk(chunk_index integer, content text)
  ) <> jsonb_array_length(p_chunks) then
    raise exception 'Invalid chunk payload';
  end if;

  delete from public.pv_documents where filename = p_filename;

  insert into public.pv_documents (
    filename, original_filename, chunk_index, content, metadata
  )
  select
    p_filename,
    left(coalesce(p_original_filename, p_filename), 255),
    chunk.chunk_index,
    chunk.content,
    coalesce(p_metadata, '{}'::jsonb)
  from jsonb_to_recordset(p_chunks) as chunk(chunk_index integer, content text);

  get diagnostics inserted_count = row_count;
  return inserted_count;
end;
$$;

revoke all on function public.pv_replace_document_chunks(text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.pv_replace_document_chunks(text, text, jsonb, jsonb) to service_role;
