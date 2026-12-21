# WebAuthn authentication hardening — implementation plan

**Status:** remediation design only; no production change.
**Source reviewed:** deployed `webauthn-authenticate` version 275 (read-only inspection), frontend `src/components/AuthModal.tsx`.
**Target branch:** `security/webauthn-authentication-hardening`.

## Executive decision

Do not treat the current passkey login as secure until server-side assertion verification is implemented. The deployed function currently compares the client-supplied challenge and ceremony type, checks a permissive origin predicate, and then issues a Supabase magic link. It does not cryptographically verify the WebAuthn assertion with the stored credential public key.

## Findings confirmed in deployed version 275

1. **No assertion signature verification.** The handler decodes `clientDataJSON` and compares its challenge, origin and type, but does not validate `authenticatorData`, RP ID hash, UP/UV flags or the signature against the stored public key.
2. **Challenge selection is global.** Verification selects the newest unexpired row of type `authentication`, rather than the challenge corresponding to the assertion and account. It is not bound to the credential owner.
3. **Challenge consumption is not atomic.** The row is deleted after the basic checks, with no one-time atomic consume operation.
4. **Origin validation is substring-based.** Values containing `lovable.app` or `focomues-iliad.fr` are accepted; RP ID is derived from request origin.
5. **Counter is fabricated.** The code increments the stored counter by one without obtaining a verified counter from an authenticator assertion.
6. **OTP issuance follows incomplete checks.** `generateLink(type: 'magiclink')` is reached after those incomplete checks. This is a high-impact account-takeover path.
7. **Operational hardening:** CORS is wildcard; method/content-type/body-size validation and generic external errors should be added.

## Required target design

### Authentication options

- Accept POST only; validate JSON, normalized email and request size.
- Resolve the account and its registered credentials server-side. Do not disclose whether an email exists or has passkeys; use a uniform response and comparable processing where practical.
- Use one canonical RP ID and a fixed exact allowlist of HTTPS origins. Never derive either from an untrusted request header or body field.
- Generate options with a maintained WebAuthn server library.
- Persist the exact challenge, ceremony type, user ID, creation/expiry and a random ceremony identifier. A five-minute expiry is acceptable only if enforced at consume time.
- Return only the browser options and opaque ceremony identifier; do not return internal database identifiers or service data.

### Assertion verification

- Locate the stored passkey by credential ID and require that its `user_id` matches the account bound to the ceremony. For discoverable credentials, derive the user from the credential lookup, then enforce the same binding.
- Retrieve the exact challenge for the ceremony, not the newest global challenge.
- Call the library's `verifyAuthenticationResponse` with:
  - exact `expectedChallenge`;
  - configured `expectedOrigin` (exact allowlist);
  - configured `expectedRPID`;
  - stored credential ID, public key bytes, current counter and transports;
  - an explicit user-verification policy consistent with generated options.
- Reject unless `verification.verified === true`.
- Persist only `authenticationInfo.newCounter` returned by successful verification. Do not increment counters locally.
- Consume the ceremony exactly once, atomically, and ensure the credential counter update and challenge consumption cannot be raced. A transaction-backed database function or a single carefully designed RPC should enforce this.
- Generate the Supabase magic link only after all checks and the atomic consume succeed. Fix the redirect destination to a configured application URL, not the request Origin.
- Return only the minimum required OTP material to the browser. Never log the token, hash, assertion payload or secret.

### Data and migration work required (not performed)

- Review current schema and credential representation before migration. `passkey_credentials.public_key` is text; establish whether it stores base64url-encoded COSE public-key bytes and implement a strict decoder with malformed-data rejection.
- Add a ceremony identifier / nonce and any necessary unique constraint or state column to `webauthn_challenges`.
- Add an atomic consume/update operation with narrowly scoped execute grants. Prefer a transaction-backed function in a non-exposed schema; if SECURITY DEFINER is necessary, pin `search_path`, check inputs and revoke default PUBLIC execute grants.
- Add a unique constraint/index for challenge lookup as appropriate and clean up expired challenges with a bounded retention process.
- Confirm UPDATE RLS policy has both `USING` and `WITH CHECK`; avoid allowing users to reassign `user_id`.

## Library/runtime compatibility gate

The current SimpleWebAuthn documentation describes `generateAuthenticationOptions` and `verifyAuthenticationResponse` and requires passing a `credential` object containing ID, public key bytes and counter. The npm registry currently lists `@simplewebauthn/server@14.2.1`; its published package metadata says Deno 2.4+ is required. **Do not adopt 14.2.1 until the deployed Supabase Edge Runtime/Deno version is confirmed compatible.** Select and pin a supported version, commit the lockfile if the repository's Deno workflow supports it, and run the actual function tests before proposing deployment.

References:
- https://simplewebauthn.dev/docs/packages/server/
- https://www.npmjs.com/package/@simplewebauthn/server
- https://supabase.com/docs/guides/functions/auth-headers
- https://supabase.com/docs/guides/functions/auth

## Required regression/security tests

- Valid assertion succeeds and returns the expected user.
- Invalid signature, malformed CBOR/authenticator data and unknown credential fail.
- Wrong challenge, expired challenge, wrong ceremony, wrong user and cross-account credential fail.
- Wrong origin, wrong RP ID hash, missing UP flag and required UV failure are rejected.
- Replayed challenge and simultaneous duplicate submissions: exactly one succeeds.
- Counter rollback / invalid counter behavior follows WebAuthn library semantics; multi-device authenticators are handled without assuming counters always increase.
- No magic link is generated on any failed verification.
- Untrusted `Origin` and `redirectTo` values cannot influence RP ID, expected origin or OTP redirect.
- CORS preflight and allowed origins are tested; no wildcard production origin.

## Release sequence (approval required)

1. Implement in repository and add migration + tests on this branch.
2. Deploy to the isolated Supabase test project and test with real platform passkeys.
3. Review RLS, SQL grants, function JWT setting, CORS and logs.
4. Obtain explicit approval before any production migration, function deployment, merge or rollout.
5. Keep a rollback plan; do not disable the existing passkey route until the replacement is verified and approved.

## Scope of this commit

This file records the remediation design only. No Edge Function, database object, secret, configuration or production resource was changed. The deployed function was only read.


## Additional compatibility findings (read-only follow-up)

The repository does not currently contain either deployed Edge Function source under `supabase/functions/webauthn-authenticate` or `supabase/functions/webauthn-register`. The deployed sources were retrieved read-only from the primary Supabase project.

The browser dependency in `package.json` is `@simplewebauthn/browser: ^14.2.0`, but this does not establish a matching server package or runtime compatibility.

The deployed registration function (version 267) has additional blocking defects:
- It trusts `userId` / `email` from the request body rather than binding registration to the authenticated JWT subject.
- It checks only selected client data fields; it does not cryptographically verify attestation/registration with a WebAuthn server verifier.
- It stores `credential.response.attestationObject` as `public_key`. This is not the credential public key representation expected by the authentication verifier.
- It uses an origin substring allowlist and derives RP ID from request Origin.
- Challenge lookup is not tied to a unique ceremony identifier, and challenge insert/delete error handling is incomplete.

**Consequent implementation constraint:** patching only `webauthn-authenticate` is insufficient. A secure remediation must replace the registration and authentication flows together, and migrate/re-enrol existing passkeys whose stored `public_key` is not a verified credential public key. Do not silently interpret legacy attestation objects as public keys.

The official Supabase dependency guide confirms npm packages can be imported in Edge Functions and recommends a function-local `deno.json`; however, no deployed Deno runtime version was established in this inspection. The server library version must therefore be pinned only after the actual test/runtime compatibility check.

References:
- https://supabase.com/docs/guides/functions/dependencies
- https://simplewebauthn.dev/docs/packages/server/


## Frontend protocol integration findings

The active frontend call sites were inspected on `main` (read-only):

- `src/components/Profile.tsx` performs registration. It currently sends `email` and `userId` in both phases, and sends no ceremony identifier when returning the credential.
- `src/components/AuthModal.tsx` performs authentication. It sends `email` for option generation, but the verification request contains only `credential`; it sends no ceremony identifier.
- `src/pages/Settings.tsx` does not implement passkey registration.

The replacement protocol must therefore make a coordinated frontend change:
1. Options endpoint returns `{ options, ceremonyId }`.
2. Browser retains that opaque `ceremonyId` only for the current ceremony.
3. Verification sends `{ action, ceremonyId, credential }`; the server obtains user identity from the stored ceremony and/or verified JWT, never from client-supplied `userId` or `email`.
4. Registration endpoint requires a valid Supabase access token and binds the challenge to `auth.getUser(token).data.user.id`.
5. Authentication remains discoverable by email only at options time; the credential ID and ceremony must be bound server-side. The email is not accepted as identity proof at verification time.
6. Existing frontend must handle generic account/passkey errors and clear the ceremony identifier on success, failure and cancellation.

## Compatibility and rollout consequence

Existing passkey records cannot be assumed valid: the deployed registration function stored the full `attestationObject` in `public_key`, while the verifier needs the extracted credential public key in the exact encoding expected by the pinned SimpleWebAuthn server library. A migration must not attempt an unsafe in-place conversion without parsing and validating the attestation. Preferred rollout is a re-enrolment path after the secure registration endpoint is live; preserve password and Google sign-in as recovery methods during the transition.

No frontend or backend code has been modified in this follow-up. This section documents verified integration requirements only.


## Branch source audit (read-only verification)

The implementation branch was re-read after the initial design notes. The relevant frontend files are present and match the reviewed baseline:

- `src/components/AuthModal.tsx` blob SHA: `8e62ede9bb8ce0532474316c4b1cf99eb832cc4f`.
- `src/pages/Profile.tsx` blob SHA: `5c0c3a299e5cd4e2a4336279713671a9ed6dc34d`.
- `package.json` blob SHA: `f02e735ba22a7269b9e50d7de3ed17d1df8fd5d2`.
- `supabase/config.toml` contains no WebAuthn function-specific runtime or import-map configuration. It only has a separate `smart-users-admin` function setting.

Confirmed call-site details on this branch:

- Profile registration calls `webauthn-register` twice, passing `email` and `userId` in both requests. It does not retain or return a ceremony identifier.
- AuthModal authentication requests options with an email, then verifies with only the credential. It does not return a ceremony identifier.
- The frontend uses `@simplewebauthn/browser ^14.2.0`; no `@simplewebauthn/server` dependency is declared in the root `package.json`.
- Passkey deletion is performed through the Supabase client, constrained by both passkey row ID and the current user ID; this remains dependent on correctly configured database RLS.

The earlier reference to `src/components/Profile.tsx` was a path typo; the actual registration component is `src/pages/Profile.tsx`.

## Implementation gate — current decision

Do not start a production-compatible server implementation by guessing the deployed Edge Runtime version. The retrieved Supabase documentation describes the managed Edge Runtime as Deno-compatible but did not expose the exact runtime version of this project's deployed functions. The current repository also has no function-local `deno.json`, lockfile, or committed source for either deployed WebAuthn function.

Next safe implementation sequence:
1. Establish runtime compatibility in an isolated test function or from authoritative project runtime metadata.
2. Select and pin a compatible server verifier and its dependency graph.
3. Add both function sources, ceremony storage/atomic-consume SQL migration, and coordinated frontend ceremony-ID changes on this branch.
4. Add unit/integration tests before any test-project deployment.

No source code, database schema, Edge Function, secret, or production resource was changed in this audit.


## Supabase test-project runtime gate (read-only check)

The linked Supabase test project was inspected without deploying or changing resources:

- Project status: `ACTIVE_HEALTHY`.
- PostgreSQL engine: 17.
- Region: `eu-west-1`.
- No Edge Functions are currently deployed in the test project.
- The Supabase documentation confirms Edge Functions run on a Deno-compatible Edge Runtime and that local runtime parity is best approximated with the Supabase CLI. It does **not** establish the exact managed runtime/Deno version currently assigned to this test project.
- A documentation example shows `deno_version = 2` in a local `config.toml`, but this is an example configuration, not evidence of the managed project's actual runtime version.

**Decision:** runtime compatibility remains unverified. The test project has no deployed function from which to observe runtime metadata, and creating/deploying a probe function would be a resource change. No probe was deployed. Before implementation chooses `@simplewebauthn/server@14.x`, create a local/test-only compatibility check with a pinned CLI/runtime and validate the package's Deno 2.4+ requirement there. A test-project deployment should be separately approved and performed only after review.

References:
- https://supabase.com/docs/guides/functions
- https://supabase.com/docs/guides/functions/examples/mcp-server-mcp-lite
- https://supabase.com/docs/guides/local-development/cli/testing-and-linting

No Supabase resource was changed by this check.


## Documentation re-check and implementation constraints (2026-12-21)

The current Supabase documentation and changelog were rechecked before choosing an implementation path.

- Supabase documents npm package imports in Edge Functions using `npm:` specifiers and recommends a separate, function-local `deno.json` for dependency isolation.
- Supabase documents the local CLI Edge Runtime as the parity-oriented development environment; installing the standalone Deno CLI is primarily useful for editor tooling and Deno commands. The local Edge Runtime version still needs to be recorded during the compatibility check.
- The generic Edge Functions documentation does not expose the exact managed Deno runtime version for this test project. The project metadata endpoint exposes database version/region/status, not the Edge Runtime's Deno version.
- Changelog review found no relevant Edge Runtime breaking change in the current entries that changes this WebAuthn plan. The recent Edge Functions deploy optimization concerns skipping unchanged deploys and does not alter runtime compatibility.
- The changelog also announces **Supabase Auth Passkeys (Beta)** (2026-05-28). This is a material alternative to maintaining custom WebAuthn ceremonies. Before building a bespoke implementation, assess the current beta's availability, limitations, migration path, and compatibility with the existing sign-in experience. Do not assume it can replace the existing flow until tested and product requirements are checked.

### Dependency decision

Do not add `@simplewebauthn/server@14.x` yet. The earlier noted Deno 2.4+ requirement is not proven against the managed runtime of this project. For a local-only compatibility gate:

1. Record the pinned Supabase CLI version and the Edge Runtime version reported by `supabase start` / `supabase functions serve`.
2. Create an isolated fixture outside production and pin the candidate package to an exact version in a function-local `deno.json`.
3. Run Deno type-check, bundle/import resolution, and a minimal WebAuthn verification test with known-good and tampered fixtures.
4. Record the exact runtime/package versions and results. Do not infer managed runtime compatibility solely from Postgres 17 metadata.
5. If managed test deployment is needed to close the final parity gap, obtain explicit approval before deploying anything.

### Scope reminder

No runtime probe, Edge Function, migration, SQL, secret, or hosted resource was created or changed during this documentation review.
