# Local PV preproduction environment

## Objective

Validate the PV database migrations and Edge Function behavior without creating a
paid Supabase branch and without connecting to the production Supabase project.

## Safety boundary

- Use only the local Supabase stack started by Docker and the Supabase CLI.
- Do not run `supabase link`, `supabase db push`, `supabase migration up`,
  `supabase functions deploy`, or any command that targets a remote project.
- Do not put production URL, anon key, service-role key, database password,
  Storage credentials, or real PV files in local environment files.
- Keep local environment files untracked. Use only synthetic PDF fixtures and
  test users.
- The repository's Supabase project reference is the production project. Treat
  any command that might use a linked project as prohibited for this exercise.

## Prerequisites

- Docker Desktop or Docker Engine running.
- Supabase CLI compatible with the repository's Supabase configuration.
- Node.js 22 (see `package.json`).

## Start the isolated local stack

From the repository root, on branch
`security/pv-storage-server-mutations`:

```bash
supabase start
supabase status
```

Confirm that the reported API, database, Studio, and local keys point to
localhost before proceeding. If the CLI reports a linked remote project or
cannot clearly identify the local stack, stop.

## Apply the repository migrations locally

```bash
supabase db reset
supabase migration list
```

This resets only the local database and reapplies the repository migrations.
It must not be run against a linked or remote project. Record any migration
failure with the exact migration filename and error; do not work around it by
editing the database manually.

## Local Edge Function validation

Serve the function against the local stack only, using a local-only environment
file that is excluded from Git:

```bash
supabase functions serve embed-pv --env-file supabase/.env.local
```

Populate that file only with local Supabase URL and local keys from
`supabase status`, plus any non-production test service credentials required
by the function. Never copy secrets from the production project.

## Required migration assertions

After local migration reset, verify:

1. `public.pv_documents` exists and authenticated users retain SELECT.
2. `public.pv_document_locks` and `public.pv_document_lock(text, uuid, text)`
   exist; anon/authenticated cannot execute the RPC and service_role can.
3. `public.pv_replace_document_chunks(text, text, jsonb, jsonb)` exists;
   anon/authenticated cannot execute it and service_role can.
4. Authenticated has no INSERT, UPDATE, or DELETE table privilege on
   `public.pv_documents`.
5. The Storage bucket `pv-documents` is private and its authenticated read
   policy remains intact.
6. No authenticated INSERT, UPDATE, or DELETE policy remains for
   `storage.objects` on bucket `pv-documents`.
7. The Edge Function can acquire/release a lock, upload a valid synthetic PDF
   to staging, move it to final, index it, and clean up its own test artifacts.
8. Requests without a valid authenticated session and required access code are
   rejected. Users outside the three authorized roles cannot mutate PV files.

Use SQL catalog queries for schema/privilege assertions and function requests
against the local API for runtime assertions. Do not treat successful migration
application alone as proof that the Edge Function works.

## Current limitation

This runbook defines a safe local test procedure; it does not claim that Docker,
the Supabase CLI, the local database, or the Edge Function tests have already
been run. Production remains unchanged.
