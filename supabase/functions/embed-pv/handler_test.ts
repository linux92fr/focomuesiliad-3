import {
  createInMemoryAccessRateLimiter,
  handleEmbedPvRequest,
  hashAccessCode,
  isSafePvPath,
  verifyAccessCodeHash,
  type EmbedPvDeps,
} from "./handler.ts";

function assertEqual(actual: unknown, expected: unknown): void {
  if (actual !== expected) {
    throw new Error(`Expected ${String(expected)}, received ${String(actual)}`);
  }
}

const USER_ADMIN = "11111111-1111-4111-8111-111111111111";
const USER_ADHERENT = "22222222-2222-4222-8222-222222222222";
const HMAC_SECRET = "deno-pv-hmac-secret-32-chars-min";
const STRONG_CODE = "Deno-PV-2026-Strong#7412";

function makeDeps(storedHashRef: { value: string | null }): EmbedPvDeps {
  return {
    hmacSecret: HMAC_SECRET,
    rateLimiter: createInMemoryAccessRateLimiter({ maxFailuresPerWindow: 2 }),
    getCaller(authHeader: string) {
      if (authHeader === `Bearer ${USER_ADMIN}`) return Promise.resolve({ id: USER_ADMIN });
      if (authHeader === `Bearer ${USER_ADHERENT}`) return Promise.resolve({ id: USER_ADHERENT });
      return Promise.resolve(null);
    },
    getUserRoles(userId: string) {
      if (userId === USER_ADMIN) return Promise.resolve(["admin"]);
      return Promise.resolve(["adherent"]);
    },
    getStoredCodeHash: () => Promise.resolve(storedHashRef.value),
    setStoredCodeHash(codeHash: string) {
      storedHashRef.value = codeHash;
      return Promise.resolve({ ok: true });
    },
    isIndexedDocument: (filename: string) =>
      Promise.resolve({ ok: true, found: filename === "CSE/pv-2026.pdf" }),
    createSignedUrl: (filename: string) =>
      Promise.resolve({ ok: true, signedUrl: `https://storage.example/${filename}` }),
    downloadPdf: () => Promise.resolve({ ok: true, bytes: new Uint8Array(64) }),
    rpcPvSearch: () => Promise.resolve({ ok: true, results: [] }),
    fallbackPhraseSearch: () => Promise.resolve({ ok: true, rows: [] }),
    fallbackFtsSearch: () => Promise.resolve({ ok: true, rows: [] }),
    replaceDocumentChunks: () => Promise.resolve({ ok: true }),
  };
}

Deno.test("embed-pv: PBKDF2-HMAC code verification and anti-traversal checks", async () => {
  const hash = await hashAccessCode(STRONG_CODE, HMAC_SECRET);
  assertEqual(hash.startsWith("hmac-pbkdf2-v1:"), true);
  assertEqual((await verifyAccessCodeHash(STRONG_CODE, hash, HMAC_SECRET)).valid, true);
  assertEqual((await verifyAccessCodeHash(STRONG_CODE, hash, "wrong")).valid, false);
  assertEqual(isSafePvPath("CSE/pv-2026.pdf"), true);
  assertEqual(isSafePvPath("../secret.pdf"), false);
});

Deno.test("embed-pv: /download rejects traversal and unindexed paths", async () => {
  const storedHashRef = { value: await hashAccessCode(STRONG_CODE, HMAC_SECRET) };
  const deps = makeDeps(storedHashRef);

  const traversalRes = await handleEmbedPvRequest(
    new Request("https://example.supabase.co/functions/v1/embed-pv/download", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${USER_ADHERENT}`,
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({ filename: "../secret.pdf" }),
    }),
    deps,
  );
  assertEqual(traversalRes.status, 400);

  const unindexedRes = await handleEmbedPvRequest(
    new Request("https://example.supabase.co/functions/v1/embed-pv/download", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${USER_ADHERENT}`,
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({ filename: "CSE/non-indexe.pdf" }),
    }),
    deps,
  );
  assertEqual(unindexedRes.status, 404);

  const validRes = await handleEmbedPvRequest(
    new Request("https://example.supabase.co/functions/v1/embed-pv/download", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-access-code": STRONG_CODE,
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({ filename: "CSE/pv-2026.pdf" }),
    }),
    deps,
  );
  assertEqual(validRes.status, 200);
});
