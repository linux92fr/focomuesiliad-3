# SQL RPC access hardening — audit and remediation plan

Date: 2026-12-21
Scope: read-only audit of the production Supabase project's catalog metadata and function definitions. This document is a plan only. It does not authorize or perform any production change.

## Executive summary

The catalog review found several `SECURITY DEFINER` RPCs whose EXECUTE ACL includes `anon` and/or `PUBLIC`. A number of those functions accept a caller-supplied player or document identifier and do not bind it to an authenticated identity inside the function. This is a material authorization risk.

The findings are source/catalog-level. No live exploitation, data modification, or permission-change test was performed.

## Findings

### Critical — Advent game RPCs

The following functions were observed with EXECUTE granted to `anon` and `authenticated` (and in several cases `PUBLIC`):

- `public.avent_play(p_player_id uuid, p_day integer, p_correct boolean)`
- `public.avent_reset(p_player_id uuid)`
- `public.avent_set_contact(p_player_id uuid, p_email text)`
- `public.avent_set_pseudo(p_player_id uuid, p_pseudo text)`
- `public.avent_state(p_player_id uuid)`
- `public.avent_my_rank(p_player_id uuid)`
- `public.avent_login(p_pseudo text, p_code text)`
- `public.avent_leaderboard(p_limit integer)`
- `public.avent_current_day()`

Specific issues visible in the definitions:
- `avent_play`, `avent_reset`, `avent_set_contact`, `avent_set_pseudo`, `avent_state` and `avent_my_rank` trust a caller-provided `p_player_id` and do not establish caller ownership.
- `avent_reset` deletes a player's progress with no authorization check.
- `avent_set_contact` can update a contact email for the supplied player identifier.
- `avent_set_pseudo` can replace the pseudo and recovery-code hash for the supplied player identifier.
- `avent_state` returns the player's contact email and progress state.
- `avent_play` accepts `p_correct` from the caller, so the server-side RPC itself does not establish correctness of an answer.
- `avent_login` validates a pseudo/recovery-code pair and returns a player UUID. The recovery-code flow needs rate limiting and secure session/token binding; do not remove this public login entry point without designing a compatible replacement.
- `avent_my_rank` returns rank, score, pseudo and completion details for a supplied player UUID.

The public game may intentionally support anonymous participants. Therefore, simply revoking all `anon` execution would break the game and is not an approved remediation by itself. A dedicated, unforgeable player-session mechanism is required before keeping anonymous write operations available.

### High — XLSX lock RPCs

- `public.try_xlsx_lock(p_document_id uuid, p_seconds integer)`
- `public.release_xlsx_lock(p_document_id uuid)`

Both are SECURITY DEFINER and the catalog ACL includes PUBLIC/anon/authenticated execution. The definitions operate on `xlsx_write_locks` using a caller-supplied document ID and do not check document ownership or role. This can allow unauthorized lock contention or release of another user's lock.

Required design: derive identity from a verified JWT; check access to the target document; bind lock ownership to the user/session; only allow release by the lock owner or an explicitly authorized administrator; clamp the lease duration to a safe server-side range.

### High — survey aggregate RPC

- `public.get_survey_results(p_survey_id uuid)`

The function is SECURITY DEFINER and executable by anon/authenticated. It returns counts grouped by question and option, plus participant count, without an authorization check in its body. Confirm the intended publication policy. If results are private, require an authorized survey manager/admin and revoke public execution. If public aggregate results are intentional, verify that the survey is published and that aggregates cannot expose sensitive small cohorts.

### Medium — function hardening / search_path

Some SECURITY DEFINER functions have no explicit fixed search_path, including:
- `avent_reset`
- `release_xlsx_lock`
- `try_xlsx_lock`
- `update_app_config`

Set a safe, fixed search_path (and schema-qualify referenced relations/functions) after checking dependencies. This is defense-in-depth and should be handled alongside privilege/authorization fixes.

### Positive controls observed

- `assign_role` checks `has_role(auth.uid(), 'admin')` before assigning roles and writes an audit entry.
- `update_app_config` checks that `auth.uid()` has the admin role before changing configuration. Its EXECUTE ACL includes authenticated, but the body has an admin check.
- `document_access_codes` has an authenticated-only RLS policy requiring the admin role, although catalog-level table grants should still be narrowed where practical.

## Remediation sequence

1. **Do not apply blanket revokes yet.** Confirm the intended anonymous Advent gameplay and survey publication behavior.
2. Design a player session/token that cannot be chosen or forged by the caller. Bind every write/read RPC to that verified player identity; never accept `p_player_id` as proof of ownership.
3. For Advent, add server-side answer validation. Do not accept `p_correct` from the client as authoritative. Add rate limiting to recovery-code login and sensitive mutations.
4. For XLSX locks, add lock owner identity and document permission checks. Clamp `p_seconds`; make release owner/admin-only.
5. For survey results, choose and document public-vs-admin access, then enforce it inside the SECURITY DEFINER function and via EXECUTE ACL.
6. Revoke EXECUTE from PUBLIC/anon on sensitive RPCs only after replacement flows are implemented and tested. Grant only the minimum required role.
7. Add explicit safe search_path to all SECURITY DEFINER functions and schema-qualify object references.
8. Add automated SQL/RPC tests for anonymous, ordinary authenticated, other-user, authorized role and admin cases.
9. Validate on the isolated Supabase test project before any production change.

## Candidate SQL patterns — illustrative only, not a migration

For a sensitive RPC after its replacement flow is ready:

```sql
REVOKE ALL ON FUNCTION public.avent_reset(uuid) FROM PUBLIC, anon, authenticated;
-- Grant only after the replacement caller identity model is implemented:
-- GRANT EXECUTE ON FUNCTION public.avent_reset(uuid) TO authenticated;
```

For a function intended for authenticated administrators only:

```sql
REVOKE ALL ON FUNCTION public.get_survey_results(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_survey_results(uuid) TO authenticated;
-- The function body must still verify auth.uid() and the admin/survey-manager role.
```

These examples are not ready to run. The second example is unsafe until the function body itself performs the authorization check. Existing signatures and dependencies must be verified before writing any migration.

## Validation checklist

- [ ] Confirm intended anonymous Advent user journey and recovery model.
- [ ] Confirm whether survey aggregate results are public.
- [ ] Inventory all callers of each affected RPC in the repository.
- [ ] Design authenticated player identity/session and server-side answer validation.
- [ ] Add XLSX lock ownership and document permission checks.
- [ ] Implement fixed search_path for SECURITY DEFINER functions.
- [ ] Create migrations only after the behavior contract is agreed.
- [ ] Run tests against the isolated Supabase test project.
- [ ] Review grants, policies and RPC behavior after migration.
- [ ] Obtain explicit production authorization before any production change.

## Safety boundary

No SQL was executed that changes schema, policies, grants, data, or functions. No production function was redeployed. This branch contains documentation only at this stage.


## Production catalog verification — 2026-12-21

A read-only catalog query was run against the linked production project. It confirmed the live definitions, owners, SECURITY DEFINER flags, function configuration and effective EXECUTE privileges for the three RPCs below. No function was invoked.

| Function | Owner | SECURITY DEFINER | anon EXECUTE | authenticated EXECUTE | search_path |
|---|---|---:|---:|---:|---|
| get_survey_results(uuid) | postgres | yes | yes | yes | public |
| try_xlsx_lock(uuid, integer) | postgres | yes | yes | yes | not explicitly set |
| release_xlsx_lock(uuid) | postgres | yes | yes | yes | not explicitly set |

### Exact live definition: get_survey_results

The live function selects all responses for the supplied survey ID, groups by question and option, and returns total response counts plus a distinct participant count. Its body has no check of auth.uid(), survey visibility, publication status, or manager/admin role. Because anon and authenticated both have EXECUTE, the aggregate is currently callable by unauthenticated clients. Whether this is a policy defect depends on the intended publication contract, but the access is confirmed rather than hypothetical.

### Exact live definitions: XLSX locks

The live try_xlsx_lock inserts or updates a lock by document ID and lease end time. It does not record an owner, validate the caller, verify document access, or clamp the supplied duration. The live release_xlsx_lock deletes by document ID alone. Both remain executable by anon and authenticated. This confirms the direct-RPC lock contention/release risk at catalog level; no live RPC call or lock manipulation was attempted.

### Required next design decisions

- Decide whether survey aggregates are public, authenticated-member-only, or admin/manager-only. If public, define a publication gate and minimum cohort threshold to reduce small-group disclosure.
- Replace direct client-facing lock RPC access with a narrowly scoped server-mediated contract. Prefer making the lock functions service-role-only and ensuring the Edge Function remains the sole caller; additionally bind release to a unique lock token/owner so an unrelated operation cannot release another operation's lock.
- Set an explicit safe search_path on both lock functions and schema-qualify all references.
- For get_survey_results, add an authorization/publication check inside the SECURITY DEFINER body; EXECUTE ACL narrowing must match the chosen product contract.

This verification is catalog/definition inspection only. It does not demonstrate a successful external exploit, and no production privileges, definitions, data, or configuration were changed.
