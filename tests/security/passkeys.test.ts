import test from "node:test";
import assert from "node:assert/strict";
import {
  LEGACY_PASSKEY_NOTICE,
  LEGACY_PASSKEY_UNKNOWN_NOTICE,
  MAX_PASSKEY_FRIENDLY_NAME_LENGTH,
  type PasskeyAuthClient,
  checkLegacyPasskeysWithClient,
  deleteNativePasskeyWithClient,
  formatPasskeyError,
  isPasskeyCancellation,
  isWebAuthnSupported,
  normalizeFriendlyName,
  normalizePasskeyId,
  registerNativePasskeyWithClient,
  renameNativePasskeyWithClient,
  signInWithNativePasskeyWithClient,
} from "../../src/lib/passkeys-helpers.ts";

function makeAuthMock(
  overrides: Partial<PasskeyAuthClient> = {},
): PasskeyAuthClient {
  return {
    signInWithPasskey: async () => ({ data: { user: { id: "u-1" } }, error: null }),
    registerPasskey: async () => ({ data: { id: "pk-1" }, error: null }),
    passkey: {
      list: async () => ({ data: [], error: null }),
      update: async () => ({ error: null }),
      delete: async () => ({ error: null }),
    },
    ...overrides,
  };
}

test("passkeys: isPasskeyCancellation detects NotAllowedError and AbortError", () => {
  assert.equal(isPasskeyCancellation({ name: "NotAllowedError" }), true);
  assert.equal(isPasskeyCancellation({ name: "AbortError" }), true);
  assert.equal(isPasskeyCancellation({ name: "TimeoutError" }), false);
  assert.equal(isPasskeyCancellation(null), false);
});

test("passkeys: incompatible browser is detected and blocks GoTrue calls", async () => {
  assert.equal(isWebAuthnSupported(), false);
  let calledSignIn = false;
  let calledRegister = false;
  const mock = makeAuthMock({
    signInWithPasskey: async () => {
      calledSignIn = true;
      return { data: { user: { id: "u-1" } }, error: null };
    },
    registerPasskey: async () => {
      calledRegister = true;
      return { data: { id: "pk-1" }, error: null };
    },
  });

  await assert.rejects(
    () => signInWithNativePasskeyWithClient(mock, false),
    /ne prend pas en charge/i,
  );
  await assert.rejects(
    () => registerNativePasskeyWithClient(mock, "Mon iPhone", false),
    /ne prend pas en charge/i,
  );
  assert.equal(calledSignIn, false);
  assert.equal(calledRegister, false);
});

test("passkeys: formatPasskeyError handles expired challenge, timeout, network and generic errors", () => {
  assert.match(
    formatPasskeyError({ code: "webauthn_challenge_expired" }, "fallback"),
    /expiré/i,
  );
  assert.match(
    formatPasskeyError({ name: "TimeoutError" }, "fallback"),
    /expiré/i,
  );
  assert.match(
    formatPasskeyError({ message: "Failed to fetch" }, "fallback"),
    /réseau/i,
  );
  assert.equal(
    formatPasskeyError({ message: "Erreur GoTrue" }, "fallback"),
    "Erreur GoTrue",
  );
  assert.equal(formatPasskeyError({}, "fallback"), "fallback");
});

test("passkeys: checkLegacyPasskeysWithClient distinguishes present, none, RLS error and network exception", async () => {
  const present = await checkLegacyPasskeysWithClient(
    {
      from: () => ({
        select: () => ({
          eq: async () => ({ count: 2, error: null }),
        }),
      }),
    },
    "user-1",
  );
  assert.equal(present, "present");

  const none = await checkLegacyPasskeysWithClient(
    {
      from: () => ({
        select: () => ({
          eq: async () => ({ count: 0, error: null }),
        }),
      }),
    },
    "user-1",
  );
  assert.equal(none, "none");

  const rlsError = await checkLegacyPasskeysWithClient(
    {
      from: () => ({
        select: () => ({
          eq: async () => ({ count: null, error: { message: "permission denied" } }),
        }),
      }),
    },
    "user-1",
  );
  assert.equal(rlsError, "unknown");

  const networkException = await checkLegacyPasskeysWithClient(
    {
      from: () => ({
        select: () => ({
          eq: async () => {
            throw new Error("Failed to fetch");
          },
        }),
      }),
    },
    "user-1",
  );
  assert.equal(networkException, "unknown");
});

test("passkeys: registerNativePasskeyWithClient reports partial warning if rename fails after successful registration", async () => {
  const mock = makeAuthMock({
    registerPasskey: async () => ({ data: { id: "pk-new" }, error: null }),
    passkey: {
      list: async () => ({ data: [], error: null }),
      update: async () => ({ error: { message: "update failed" } }),
      delete: async () => ({ error: null }),
    },
  });

  const res = await registerNativePasskeyWithClient(mock, "MacBook Pro", true);
  assert.deepEqual(res.credential, { id: "pk-new" });
  assert.equal(res.renamed, false);
  assert.match(res.renameWarning ?? "", /renommage a échoué/i);
});

test("passkeys: validate passkeyId and friendlyName limits (1..120 chars, non-UUID allowed)", async () => {
  assert.equal(normalizePasskeyId("  custom-id-123  "), "custom-id-123");
  assert.throws(() => normalizePasskeyId("   "), /Identifiant de clé d'accès manquant/);

  const maxName = "a".repeat(MAX_PASSKEY_FRIENDLY_NAME_LENGTH);
  assert.equal(normalizeFriendlyName(`  ${maxName}  `), maxName);
  assert.throws(() => normalizeFriendlyName("   "), /ne peut pas être vide/);
  assert.throws(
    () => normalizeFriendlyName("a".repeat(MAX_PASSKEY_FRIENDLY_NAME_LENGTH + 1)),
    /120 caractères/,
  );

  let updatedArgs: unknown = null;
  let deletedArgs: unknown = null;
  const mock = makeAuthMock({
    passkey: {
      list: async () => ({ data: [], error: null }),
      update: async (args) => {
        updatedArgs = args;
        return { error: null };
      },
      delete: async (args) => {
        deletedArgs = args;
        return { error: null };
      },
    },
  });

  await renameNativePasskeyWithClient(mock, "non-uuid-pk-1", "  Clé bureau  ");
  assert.deepEqual(updatedArgs, { passkeyId: "non-uuid-pk-1", friendlyName: "Clé bureau" });

  await deleteNativePasskeyWithClient(mock, "non-uuid-pk-1");
  assert.deepEqual(deletedArgs, { passkeyId: "non-uuid-pk-1" });

  await assert.rejects(
    () => renameNativePasskeyWithClient(mock, "", "Nom"),
    /Identifiant/,
  );
  await assert.rejects(
    () => deleteNativePasskeyWithClient(mock, "   "),
    /Identifiant/,
  );
});

test("passkeys: notices match Option C specification", () => {
  assert.equal(
    LEGACY_PASSKEY_NOTICE,
    "Votre ancienne clé d'accès doit être réenregistrée pour utiliser le nouveau système de connexion sécurisé. Vous pouvez ajouter une nouvelle clé d'accès depuis votre profil.",
  );
  assert.match(LEGACY_PASSKEY_UNKNOWN_NOTICE, /n'a pas pu être effectuée/i);
});
