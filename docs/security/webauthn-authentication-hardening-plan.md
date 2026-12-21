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


## Architecture comparison — Supabase Auth Passkeys vs custom WebAuthn (2026-12-21)

### Current official Supabase capability

The current hosted-project guide (updated 2026-12-16) documents native Supabase Auth passkeys as an **experimental** feature. It requires `@supabase/supabase-js >= 2.105.0`, explicit client opt-in (`auth.experimental.passkey: true`), and enabling/configuring Passkeys in Authentication → Passkeys (or via Management API/CLI). The configured RP ID and exact allowed HTTPS origins are security-critical; changing RP ID invalidates all passkeys enrolled for the old RP ID.

The repository currently declares `@supabase/supabase-js: ^2.120.1`, which satisfies the documented minimum, and `@simplewebauthn/browser: ^14.2.0`. This is a package declaration, not proof of the exact installed/resolved package until lockfile/install state is checked. No application client opt-in or native passkey usage has been implemented.

Native API documented by Supabase:
- `supabase.auth.registerPasskey()` for an already signed-in, confirmed, non-anonymous user.
- `supabase.auth.signInWithPasskey()` for discoverable sign-in; the authenticator selects the account, so the app does not need to ask for email first.
- `supabase.auth.passkey.list/update/delete()` for the current user's passkey management.
- A lower-level start/verify API exists for custom ceremony UI, but verification remains in Supabase Auth.
- SSO and anonymous users cannot register passkeys. The sign-in account must have confirmed email or phone and not be banned.

References:
- https://supabase.com/docs/guides/auth/passkeys
- https://supabase.com/docs/reference/javascript/auth-passkey
- https://supabase.com/changelog/46458-passkeys-for-supabase-auth-beta
- https://github.com/supabase/supabase-js/blob/master/packages/core/supabase-js/CHANGELOG.md

### Comparative decision matrix

| Criterion | Native Supabase Auth Passkeys | Custom Edge Function WebAuthn |
|---|---|---|
| Cryptographic verification | Performed by Supabase Auth; documented signature/attestation/challenge validation | Must be implemented and maintained correctly; current deployed functions fail this requirement |
| Challenge and replay handling | Managed by Auth with opaque challenge IDs and expiry/replay errors | Must design atomic one-time ceremony storage/consumption |
| Identity/session issuance | Auth issues the Supabase session directly | Existing design creates a magic link after custom verification, adding a sensitive token handoff |
| Credential storage | Managed by Supabase Auth; native list/update/delete API | Custom `public.passkey_credentials` schema and RLS/policies |
| Frontend changes | Opt in; replace custom ceremony calls with native Auth methods; replace custom list/delete | Implement ceremony ID protocol, custom response handling, browser/server library integration |
| Compatibility | Current declared supabase-js range meets documented minimum; hosted feature is experimental and must be confirmed enabled/working on each project | Server library/runtime compatibility is still unverified; deployed Edge Function source is not in repository |
| Migration of existing credentials | No documented import path from custom table; assume re-enrolment is required | Can preserve only credentials whose stored key material is validly parsed and cryptographically verified; current registration stores attestationObject as public_key, so legacy rows must not be trusted |
| Operations and maintenance | Lowest custom security surface; dependent on Supabase beta/API stability and hosted Auth availability | Highest ongoing ownership: verifier updates, CBOR/key parsing, RP/origin policy, challenge transactions, rate limits, CORS, logs, incident response |
| UX | Discoverable sign-in can start without email; native management methods | Current email-first login and custom profile management can be preserved, but require secure custom UX and protocol |
| Rollback / recovery | Keep password and Google login during beta; passkeys can be re-enrolled | Keep password and Google login during replacement and test rollout |

### Provisional architecture recommendation

**Prefer a controlled evaluation of native Supabase Auth Passkeys before implementing custom WebAuthn.** If the feature is enabled and passes the test-project acceptance checks below, adopt native Auth and retire the custom WebAuthn endpoints only after a staged rollout. This avoids rebuilding security-critical WebAuthn verification and the current magic-link bridge.

This is a provisional recommendation, not an authorization to enable the feature or change either hosted project. The feature is still explicitly experimental in the current documentation, so production adoption requires a test-project proof and a review of beta/API stability.

### FOCOM3 migration and UX implications

1. Keep password and Google sign-in available as recovery routes throughout evaluation and rollout.
2. On the profile/security page, replace reads from `passkey_credentials` and custom deletion with `supabase.auth.passkey.list()` and `supabase.auth.passkey.delete()`; add rename only if desired.
3. Registration becomes a signed-in action via `registerPasskey()`; server-side Auth binds the new credential to the current session.
4. Replace the email-first custom passkey branch in `AuthModal.tsx` with `signInWithPasskey()`. Keep email/password and Google paths unchanged.
5. Existing rows in `public.passkey_credentials` are not portable by any documented native import API. Treat them as legacy/untrusted and require re-enrolment; do not copy their `public_key` values into Auth.
6. Do not drop custom tables or deployed functions during evaluation. First verify native sign-in, registration, list, rename/delete, account confirmation behavior, browser/platform support, and recovery on the isolated test project.
7. Confirm RP ID should be `focomues-iliad.fr` and exact origins should include only the real production/approved preview origins. Do not include arbitrary Kinsta branch hostnames or broad wildcard/substring matching. RP ID must be finalized before enrollment.

### Acceptance gate before any hosted setting change

- Read the current Auth passkey configuration on the isolated test project without changing it.
- Confirm the Auth service actually reports passkeys enabled after any separately approved enablement; a saved control-plane setting alone is not sufficient proof.
- Use the test project to validate registration, discoverable sign-in without email, session persistence, passkey list/delete, expired/replayed challenge rejection, wrong-origin rejection, confirmed-account requirements, and recovery sign-in.
- Check browser support and expected UX on desktop and mobile browsers used by FOCOM3.
- Verify native API behavior against the exact resolved supabase-js version from the repository lockfile/CI install.
- Record limitations and rollback steps. Only then propose a production rollout for explicit approval.

### Scope of this review

Read-only review of official Supabase documentation/changelog and the repository branch. No Supabase Auth setting was enabled or changed; no SQL, Edge Function, migration, secret, source code, production resource, or test-project resource was changed. The native beta's actual enabled state on either linked project has not yet been queried.


## Test-project configuration read attempt — 2026-12-21

The official hosted-project guide confirms the read-only Management API endpoint:
`GET https://api.supabase.com/v1/projects/{ref}/config/auth`.
The documented response fields relevant to this decision are `passkey_enabled`, `webauthn_rp_id`, `webauthn_rp_display_name`, and `webauthn_rp_origins`. The endpoint requires a Supabase Management API access token with sufficient project permissions. Official API reference: https://supabase.com/docs/reference/api/v1-get-auth-service-config.

The linked test project `ywylksnoepsuhcagcxda` was confirmed `ACTIVE_HEALTHY` (PostgreSQL 17.12, region eu-west-1). The available Supabase connector in this session exposes project metadata and database operations but does not expose a read-only Management API config operation. Therefore the Auth Passkey settings could not be queried; their state remains **unknown**, not disabled.

No access token was requested, copied, stored, or exposed. No direct Management API request was possible through the available tools. No dashboard setting, Auth configuration, database object, function, secret, or other hosted resource was changed.

### Exact next read-only check

An authorized project administrator can run the following request from a trusted local terminal after setting their own Management API token in the environment (do not paste the token into chat):

```bash
curl --fail-with-body --silent --show-error \
  "https://api.supabase.com/v1/projects/ywylksnoepsuhcagcxda/config/auth" \
  -H "Authorization: Bearer ${SUPABASE_ACCESS_TOKEN}" \
  | jq '{passkey_enabled, webauthn_rp_id, webauthn_rp_display_name, webauthn_rp_origins}'
```

This is a GET-only request. Share only the four resulting non-secret values if a review is desired. Do not run the documented PATCH example as part of this check. Once the values are available, assess whether the RP ID and origin list match the intended FOCOM3 domains before any enablement proposal.


## Exact frontend SDK lockfile verification — 2026-12-21

Read-only inspection of the working branch's root manifests confirms:

- `package.json` declares `@supabase/supabase-js: ^2.120.1` and `@simplewebauthn/browser: ^14.2.0`.
- `package-lock.json` (lockfileVersion 3) pins the resolved `@supabase/supabase-js` package to **2.120.1** and `@simplewebauthn/browser` to **14.2.0**.
- The package-lock root dependency declarations match the package.json declarations for these two packages.
- No `pnpm-lock.yaml`, `yarn.lock`, `bun.lock`, or `bun.lockb` exists at the repository root on this branch (GitHub contents lookup returned 404 for each path).

The locked Supabase JS version is above the documented minimum `2.105.0` for the experimental native Passkeys API. This establishes package-version eligibility only; it does **not** establish that the feature is enabled on the hosted project, that the API behaves correctly in this app, or that browser/session flows pass. The feature remains experimental and requires explicit client opt-in.

No dependency, lockfile, application source, Supabase setting, or hosted resource was changed in this check.


## Frontend compatibility review: native Passkeys API — 2026-12-21

Read-only review of the current branch frontend found an important existing condition:

1. `src/integrations/supabase/client.ts` already initializes the shared Supabase client with `auth.experimental.passkey: true`. The client opt-in required by the documented experimental API is therefore already present on this branch. This does **not** prove hosted Auth Passkeys are enabled.
2. `src/components/AuthModal.tsx` still authenticates through the custom `webauthn-authenticate` Edge Function, `@simplewebauthn/browser`, and then `supabase.auth.verifyOtp({ type: "magiclink" })`. It does not call `supabase.auth.signInWithPasskey()`.
3. `src/pages/Profile.tsx` still registers via custom `webauthn-register` and `startRegistration()`; it lists and deletes records directly from `public.passkey_credentials`. It does not use `supabase.auth.registerPasskey()` or `supabase.auth.passkey.list/update/delete()`.
4. The frontend passes email and userId in custom registration request bodies, and its two-step custom ceremony does not pass a server-issued ceremony identifier. These are consistent with the previously documented custom-flow weaknesses.
5. The native API could replace the custom registration/authentication and management calls without requiring the browser-side `@simplewebauthn/browser` ceremony for the high-level methods. However, the current UI needs deliberate adaptation: native `signInWithPasskey()` is discoverable and does not require the email-first custom flow; native passkey metadata has a different shape from the custom table's `device_type` field; renaming uses the native `update()` method; and list/delete must target the Auth-managed credential records.

### Compatibility conclusion

The branch is already opted into the experimental SDK surface, but the application continues to use only the custom Edge Function and custom table flows. This is a partial preparation, not a native migration. The existing `experimental.passkey: true` option must not be interpreted as enabling the hosted Auth feature.

### Safe migration boundary

Before changing frontend code, confirm the test project's hosted Auth config through the documented read-only Management API request and verify its RP ID/origins. Then prepare a test-only frontend migration plan covering login, registration, list, rename, delete, account confirmation requirements, recovery, and old custom credential handling. Do not delete or disable the existing custom functions or tables during evaluation. Existing custom records must not be assumed importable into Supabase Auth; users may need to re-enroll after a successful test migration.

No frontend source, dependency, lockfile, Supabase Auth setting, Edge Function, database object, or hosted resource was changed in this review.


## Native Passkeys API contract re-validation (2026-12-21)

The current official Supabase Passkey guide and JavaScript reference were queried again. They confirm the concrete high-level methods and preconditions used for the proposed test migration:

- registerPasskey() performs the complete registration ceremony and requires an active session; the user must be confirmed and non-anonymous.
- signInWithPasskey() performs discoverable authentication; the authenticator selects the account and the UI should not request an email first. On success, Supabase Auth returns a session/user and dispatches SIGNED_IN.
- auth.passkey.list() returns the current user's Auth-managed passkeys with id, friendly_name, created_at, and optional last_used_at.
- auth.passkey.update({ passkeyId, friendlyName }) renames a passkey; friendlyName is limited to 120 characters.
- auth.passkey.delete({ passkeyId }) deletes a passkey for the current user.
- The lower-level startRegistration / verifyRegistration and startAuthentication / verifyAuthentication APIs return/use an opaque challenge_id; they are available if the app later needs a custom ceremony UI while leaving verification to Supabase Auth.
- Documented sign-in errors include passkey_disabled, webauthn_credential_not_found, webauthn_challenge_not_found, webauthn_challenge_expired, and webauthn_verification_failed; account restrictions include unconfirmed email/phone and banned users.
- The guide continues to label the feature experimental. Hosted enablement and RP settings remain a separate prerequisite from the client-side experimental opt-in already found in this branch.

This confirms the planned frontend mapping is technically aligned with the current documented API. It does not prove that hosted passkeys are enabled on the test project or that its configured RP ID/origins are correct. The next gating input remains the four non-secret Auth config values from the read-only Management API GET documented above. No SDK, frontend code, database, Edge Function, Auth setting, or hosted resource was changed in this re-validation.

References:
- https://supabase.com/docs/guides/auth/passkeys
- https://supabase.com/docs/reference/javascript/auth-passkey
- https://supabase.com/docs/reference/javascript/auth-registerpasskey
- https://supabase.com/docs/reference/javascript/auth-passkey-list
- https://supabase.com/docs/reference/javascript/auth-passkey-delete


## Exact SDK implementation check (v2.120.1) — 2026-12-21

The public source of the exact locked `@supabase/supabase-js` version was inspected at the corresponding `supabase-js` Git tag (`v2.120.1`), including its bundled Auth client implementation. This closes a source-level compatibility question without installing packages or changing the application:

- The exact SDK tag contains `signInWithPasskey()` and `registerPasskey()` implementations.
- `registerPasskey()` first requires an active Supabase session and sends that session's access token to the Auth registration options and verify endpoints. This confirms the app must expose registration only to a signed-in user.
- `signInWithPasskey()` obtains authentication options without an email parameter, runs the browser credential request, verifies with the returned challenge ID, saves the resulting session, and emits the `SIGNED_IN` auth event.
- The SDK implements current-user list, update, and delete operations under the Auth passkey namespace, each using the active session.
- The high-level authentication method supports optional WebAuthn mediation; conditional mediation can remain pending longer than the default five-minute challenge lifetime, in which case the documented SDK behavior is to fail with an expired-challenge error and retry with a fresh ceremony. For the initial FOCOM3 migration, use the standard modal ceremony rather than adding conditional UI unless the UI is separately designed and tested.

This is source-level confirmation that the exact locked SDK exposes the required native methods and their session behavior. It is not a hosted-project feature test: test-project `passkey_enabled` and RP configuration are still unknown, and browser behavior remains untested. No dependency installation, frontend edit, test execution, Auth configuration change, or hosted resource change was performed.

Source:
- https://github.com/supabase/supabase-js/blob/v2.120.1/packages/core/auth-js/src/GoTrueClient.ts


## Detailed frontend migration design review — 2026-12-21

A second read-only pass inspected the complete current implementations of `AuthModal.tsx`, the passkey section of `Profile.tsx`, and the shared Supabase client. This review records UI and state-management implications for a future test-only native migration; it does not change application code.

### Authentication modal

- The current login tab has a two-choice password/passkey selector. The email field is always rendered and marked required, including when passkey mode is selected.
- The current passkey handler explicitly rejects an empty email, calls the custom `webauthn-authenticate` function twice, and exchanges its returned magic-link hash through `verifyOtp`.
- Native `signInWithPasskey()` is discoverable and does not require the email-first ceremony. A migration must therefore make email required only for password mode (or otherwise preserve a clear password form validation path), remove the custom email prerequisite for passkey mode, and call the native method directly.
- Keep password and Google sign-in handlers unchanged. Keep the existing loading/disabled UX, but give native passkey errors deliberate user-facing messages (feature disabled, no matching credential, expired ceremony, unsupported browser, user cancellation) without exposing raw sensitive details.
- The existing browser-support check comes from `@simplewebauthn/browser`. Confirm whether the native SDK's browser support contract is sufficient before removing this import from AuthModal; do not assume the old helper is still needed for high-level native calls.

### Profile passkey management

- Current profile query reads `public.passkey_credentials` directly and expects `device_type`, `friendly_name`, `created_at`, and `last_used_at`.
- Native `auth.passkey.list()` returns a different metadata contract: `id`, `friendly_name`, `created_at`, and optional `last_used_at`. UI must stop displaying or depending on custom `device_type` unless a separately supported native field is confirmed.
- Registration currently starts a custom Edge Function ceremony, sends client-provided email/userId, then submits the credential and a friendly name. Native registration instead uses the current authenticated session and `registerPasskey()`. The existing friendly-name input can be applied through the native API only if the supported method/flow permits it; otherwise registration should use the supported default and offer rename as a subsequent operation.
- Deletion must move from a direct table DELETE to `auth.passkey.delete({ passkeyId })`. Add rename only through `auth.passkey.update({ passkeyId, friendlyName })`, enforcing the documented 120-character limit.
- Invalidate the same React Query key after successful native register/update/delete. Handle list errors explicitly; do not silently present an empty list when the native feature is disabled or unavailable.
- Registration must remain unavailable until a confirmed, non-anonymous signed-in user session exists. The existing profile route is authenticated, but the handler should still surface native precondition errors safely.

### Client and legacy boundary

- The shared client already has `auth.experimental.passkey: true`; no additional opt-in edit is currently identified.
- The existing custom table and deployed functions must remain untouched throughout test evaluation. Do not mix native and custom credentials into one list as if they were interchangeable.
- Treat legacy custom rows as a separate legacy state. Do not attempt to import `public_key` or `attestationObject` into native Auth. If native adoption is approved after test evidence, communicate that existing custom passkeys will need re-enrolment and preserve password/Google recovery until users have successfully enrolled a native credential.
- The client is configured with the production Supabase project URL in source fallback; before any test-only frontend validation, confirm the preview environment actually points to the isolated test project. Never run registration/sign-in tests against production by accident.

### Test-only implementation sequence (not yet authorized/executed)

1. Verify the four hosted test Auth configuration values using the documented read-only Management API GET; state is currently unknown.
2. Confirm the test preview's runtime Supabase URL/project ref is the isolated test project, not the production fallback.
3. On a dedicated non-production branch/environment only, replace the AuthModal passkey handler with `signInWithPasskey()` and adapt the email field's required behavior by login mode; leave password and Google flows intact.
4. Replace Profile's custom passkey query/registration/deletion with native list/register/delete; add rename only if the UI requirement is retained and validated.
5. Add focused tests for disabled feature, unsupported browser, cancellation, no credential, expired challenge, confirmed-account precondition, registration, list/update/delete, session persistence, and password/Google recovery.
6. Verify the browser and hosted Auth behavior against the test project before considering any production proposal. Do not disable/delete custom endpoints or tables during this phase.

### Source identities reviewed

- `src/components/AuthModal.tsx`: blob `8e62ede9bb8ce0532474316c4b1cf99eb832cc4f`.
- `src/pages/Profile.tsx`: blob `5c0c3a299e5cd4e2a4336279713671a9ed6dc34d`.
- `src/integrations/supabase/client.ts`: blob `83c52189887627f6e2011b5cd472e6ba4cf83ad8`.

No source code, dependency, lockfile, database, Edge Function, Auth setting, secret, or hosted resource was changed. This commit only extends the security plan on the existing WebAuthn work branch.


## Test-environment isolation review — 2026-12-21

A read-only repository review checked `.env.example`, `src/integrations/supabase/client.ts`, `README.md`, `package.json`, and `vite.config.ts` on this branch.

### Evidence and conclusion

- `src/integrations/supabase/client.ts` has a hard-coded fallback Supabase URL for the **production** project ref `qinekdmyycyujsrcsfbe`. If `VITE_SUPABASE_URL` is absent, the client silently selects that production URL (provided a public key is configured).
- `README.md` explicitly says the app is intended to use the same Supabase project as the existing site and names that same production project ref.
- `.env.example` documents environment variable names but does not establish the values configured in Kinsta for any preview or branch deployment.
- No repository file or connector evidence inspected here establishes that the Kinsta preview is configured to use isolated test project `ywylksnoepsuhcagcxda`. The preview's actual environment variables are not visible through this repository review.

**Result: test-environment isolation is unverified and must be treated as a hard stop.** Do not run any passkey registration, authentication, deletion, or other state-changing test through the preview until an administrator confirms, from the Kinsta environment configuration, that its `VITE_SUPABASE_URL` points to `https://ywylksnoepsuhcagcxda.supabase.co` and that the matching test project's public key is configured. Do not share the key in chat. Also verify the deployed preview build actually received those variables; a configured dashboard value alone does not prove which project the running bundle targets.

The repository currently has no dedicated non-production Supabase environment selection guard. A future defensive change could fail closed in a designated test build when the configured project ref is not the expected test ref, rather than silently falling back to production; this is a proposal only and must be designed separately so it does not break legitimate production configuration.

### Related Vite observation (separate from Passkeys)

The current `vite.config.ts` sets `server.host: "0.0.0.0"` and `server.allowedHosts: true`, and `package.json` starts Vite with `--host 0.0.0.0`. This is a broad development-server network/Host-header exposure posture. It should remain tracked under the existing Vite dev-server hardening workstream; this passkey review did not modify it.

### Source identities reviewed

- `src/integrations/supabase/client.ts`: blob `83c52189887627f6e2011b5cd472e6ba4cf83ad8`.
- `README.md`: blob `93b3e9fbd3eac5347cc06316f6815fb016112acc`.
- `.env.example`: blob `42da7f7a6c7816c15c3ee57d7f26b9023c6b44d4`.
- `vite.config.ts`: blob `01fccf4a4811008446f8c7eb5615cd0f2bb42c38`.

No environment variable, secret, application source, deployment configuration, database, Auth setting, Edge Function, or hosted resource was changed. This commit only documents the isolation gate on the existing security work branch.


## Decision gate and operator evidence checklist — 2026-12-21

This section clarifies the next required evidence and prevents accidental test traffic to production.

### Evidence required from the deployment administrator

1. In Kinsta, inspect the environment variables for the exact preview/branch deployment currently being used. Confirm the value of `VITE_SUPABASE_URL` is exactly `https://ywylksnoepsuhcagcxda.supabase.co` (test project), not the production ref.
2. Confirm `VITE_SUPABASE_PUBLISHABLE_KEY` is set to the publishable key issued by that same test project. Do not copy the key into chat, screenshots, tickets, or this plan.
3. Confirm the preview was rebuilt/redeployed after those build-time variables were set, then verify the running browser bundle is targeting the test project. Vite `VITE_*` values are embedded at build time; changing the dashboard variable alone does not update an already-built bundle.
4. From the test project's Supabase Auth configuration, obtain only these non-secret values using the previously documented read-only Management API GET: `passkey_enabled`, `webauthn_rp_id`, `webauthn_rp_display_name`, `webauthn_rp_origins`. Do not share the Management API token.
5. Share only the four values and a confirmation that the preview bundle points to the test project. If the values cannot be read, keep the gate blocked; do not infer them from SDK opt-in or dashboard appearance.

### Acceptance criteria before any browser ceremony

- Test project ref verified in deployed preview runtime.
- Auth native Passkeys enabled in test configuration, or an explicit approved test-only enablement plan exists.
- RP ID matches the intended test relying-party domain and origins are exact HTTPS origins actually used by the preview; no wildcard or substring allowlist.
- The preview domain is stable and suitable for WebAuthn RP ID constraints. If its Kinsta hostname is not an appropriate stable RP, use an approved dedicated test domain before registration.
- Test users and recovery path are available; no production user is used.
- All test cases remain isolated to the test project.

### Stop conditions

Stop if the environment's project ref is missing, ambiguous, or production; if the public key's project cannot be confirmed; if RP ID/origins are unknown or mismatched; or if the deployed preview bundle cannot be proven to use the intended test settings. Do not attempt a registration as a diagnostic shortcut.

No configuration, application code, database, Auth setting, secret, or hosted resource was changed by adding this checklist.
