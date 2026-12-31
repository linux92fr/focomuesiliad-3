import test from "node:test";
import assert from "node:assert/strict";
import {
  createInMemoryAccessRateLimiter,
  escapeLikePattern,
  handleEmbedPvRequest,
  hashAccessCode,
  isSafePvPath,
  KNOWN_LEAKED_DEFAULT_HASH,
  MAX_PDF_DOWNLOAD_BYTES,
  sha256Hex,
  verifyAccessCodeHash,
  type EmbedPvDeps,
} from "../../supabase/functions/embed-pv/handler.ts";
import {
  clampLockSeconds,
  createGuestRateLimiter,
  firstEmptyRowSafe,
  isSafeStoragePath,
  matchTitulaireStrict,
  parseDateInputStrict,
  readBoundedJsonObject,
  resolveProfileFullName,
  sanitizeExcelCellValue,
  sanitizeGuestName,
  type SafeRowFinderSheet,
} from "../../supabase/functions/documents-xlsx-form/security.ts";

const USER_ADMIN = "11111111-1111-4111-8111-111111111111";
const USER_ADHERENT = "22222222-2222-4222-8222-222222222222";
const HMAC_SECRET = "pv-test-hmac-secret-very-strong-32chars";
const STRONG_CODE = "Focom-PV-2026-Random#9842";

function makePvDeps(overrides: Partial<EmbedPvDeps> = {}): {
  deps: EmbedPvDeps;
  signedUrlCalls: string[];
  storedHashRef: { value: string | null };
  fallbackPhrasePatterns: string[];
  indexedFiles: Set<string>;
} {
  const signedUrlCalls: string[] = [];
  const fallbackPhrasePatterns: string[] = [];
  const storedHashRef: { value: string | null } = { value: null };
  const indexedFiles = new Set<string>(["CSE/2026/PV_CSE_Janvier_2026.pdf"]);

  const deps: EmbedPvDeps = {
    hmacSecret: HMAC_SECRET,
    rateLimiter: createInMemoryAccessRateLimiter({ maxFailuresPerWindow: 3, maxAttemptsPerWindow: 20 }),
    async getCaller(authHeader: string) {
      if (authHeader === `Bearer ${USER_ADMIN}`) return { id: USER_ADMIN };
      if (authHeader === `Bearer ${USER_ADHERENT}`) return { id: USER_ADHERENT };
      return null;
    },
    async getUserRoles(userId: string) {
      if (userId === USER_ADMIN) return ["admin"];
      if (userId === USER_ADHERENT) return ["adherent"];
      return [];
    },
    async getStoredCodeHash() {
      return storedHashRef.value;
    },
    async setStoredCodeHash(codeHash: string) {
      storedHashRef.value = codeHash;
      return { ok: true };
    },
    async isIndexedDocument(filename: string) {
      return { ok: true, found: indexedFiles.has(filename) };
    },
    async createSignedUrl(filename: string) {
      signedUrlCalls.push(filename);
      return { ok: true, signedUrl: `https://storage.example/signed/${encodeURIComponent(filename)}` };
    },
    async downloadPdf() {
      return { ok: true, bytes: new Uint8Array(128) };
    },
    async rpcPvSearch() {
      return { ok: true, results: [] };
    },
    async fallbackPhraseSearch(escapedPattern: string) {
      fallbackPhrasePatterns.push(escapedPattern);
      return { ok: true, rows: [] };
    },
    async fallbackFtsSearch() {
      return { ok: true, rows: [] };
    },
    async replaceDocumentChunks() {
      return { ok: true };
    },
    ...overrides,
  };

  return { deps, signedUrlCalls, storedHashRef, fallbackPhrasePatterns, indexedFiles };
}

/* ============================================================================
 * PARTIE A — embed-pv (SEC-C07, SEC-E02)
 * ============================================================================ */

test("embed-pv: hashAccessCode uses PBKDF2-HMAC-SHA256 with unique CSPRNG salt and fails closed without secret", async () => {
  const hash1 = await hashAccessCode(STRONG_CODE, HMAC_SECRET);
  const hash2 = await hashAccessCode(STRONG_CODE, HMAC_SECRET);
  assert.equal(hash1.startsWith("hmac-pbkdf2-v1:"), true);
  assert.notEqual(hash1, hash2, "each hash must use a fresh random salt");

  assert.equal((await verifyAccessCodeHash(STRONG_CODE, hash1, HMAC_SECRET)).valid, true);
  assert.equal((await verifyAccessCodeHash("wrong-code-value", hash1, HMAC_SECRET)).valid, false);
  // Missing or wrong server pepper fails closed
  assert.equal((await verifyAccessCodeHash(STRONG_CODE, hash1, "")).valid, false);
  assert.equal((await verifyAccessCodeHash(STRONG_CODE, hash1, "other-secret")).valid, false);

  // Legacy SHA-256 can be rejected when rejectLegacySha256=true
  const legacyHash = await sha256Hex("legacy-code-1234");
  assert.equal((await verifyAccessCodeHash("legacy-code-1234", legacyHash, HMAC_SECRET, false)).valid, true);
  assert.equal((await verifyAccessCodeHash("legacy-code-1234", legacyHash, HMAC_SECRET, true)).valid, false);
  assert.equal(KNOWN_LEAKED_DEFAULT_HASH.length, 64);
});

test("embed-pv: /set-code requires elevated role and enforces strong code entropy (>=12 chars)", async () => {
  const { deps, storedHashRef } = makePvDeps();

  // Unauthenticated -> 401
  const unauthRes = await handleEmbedPvRequest(
    new Request("https://example.supabase.co/functions/v1/embed-pv/set-code", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://focomues-iliad.fr" },
      body: JSON.stringify({ code: STRONG_CODE }),
    }),
    deps,
  );
  assert.equal(unauthRes.status, 401);

  // Adherent -> 403
  const adherentRes = await handleEmbedPvRequest(
    new Request("https://example.supabase.co/functions/v1/embed-pv/set-code", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${USER_ADHERENT}`,
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({ code: STRONG_CODE }),
    }),
    deps,
  );
  assert.equal(adherentRes.status, 403);

  // Weak short code -> 400
  const weakRes = await handleEmbedPvRequest(
    new Request("https://example.supabase.co/functions/v1/embed-pv/set-code", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${USER_ADMIN}`,
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({ code: "123456" }),
    }),
    deps,
  );
  assert.equal(weakRes.status, 400);

  // Low-entropy repeated code -> 400
  const repeatedRes = await handleEmbedPvRequest(
    new Request("https://example.supabase.co/functions/v1/embed-pv/set-code", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${USER_ADMIN}`,
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({ code: "aaaaaaaaaaaa" }),
    }),
    deps,
  );
  assert.equal(repeatedRes.status, 400);

  // Admin with strong code -> 200 and stores PBKDF2-HMAC hash
  const okRes = await handleEmbedPvRequest(
    new Request("https://example.supabase.co/functions/v1/embed-pv/set-code", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${USER_ADMIN}`,
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({ code: STRONG_CODE }),
    }),
    deps,
  );
  assert.equal(okRes.status, 200);
  assert.equal(storedHashRef.value?.startsWith("hmac-pbkdf2-v1:"), true);
});

test("embed-pv: /check-code rate-limits repeated brute-force failures with 429 and Retry-After", async () => {
  const { deps, storedHashRef } = makePvDeps();
  storedHashRef.value = await hashAccessCode(STRONG_CODE, HMAC_SECRET);

  const makeReq = (code: string) =>
    new Request("https://example.supabase.co/functions/v1/embed-pv/check-code", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://focomues-iliad.fr",
        "x-access-code": code,
        "cf-connecting-ip": "198.51.100.42",
      },
      body: JSON.stringify({}),
    });

  for (let i = 0; i < 3; i++) {
    const res = await handleEmbedPvRequest(makeReq(`wrong-guess-${i}`), deps);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.valid, false);
  }

  // 4th attempt is blocked with 429 even if code were correct
  const blocked = await handleEmbedPvRequest(makeReq(STRONG_CODE), deps);
  assert.equal(blocked.status, 429);
  assert.equal(Number(blocked.headers.get("Retry-After")) >= 1, true);
});

test("embed-pv: /download blocks unauthenticated callers, path traversal, and unindexed files (SEC-E02)", async () => {
  const { deps, signedUrlCalls, storedHashRef } = makePvDeps();
  storedHashRef.value = await hashAccessCode(STRONG_CODE, HMAC_SECRET);

  assert.equal(isSafePvPath("CSE/2026/PV_CSE_Janvier_2026.pdf"), true);
  assert.equal(isSafePvPath("../secret.pdf"), false);
  assert.equal(isSafePvPath("CSE/../../secret.pdf"), false);
  assert.equal(isSafePvPath("/etc/passwd"), false);
  assert.equal(isSafePvPath("CSE/./PV.pdf"), false);
  assert.equal(isSafePvPath("CSE//PV.pdf"), false);

  // 1. Unauthenticated without access code -> 401
  const noAuth = await handleEmbedPvRequest(
    new Request("https://example.supabase.co/functions/v1/embed-pv/download", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://focomues-iliad.fr" },
      body: JSON.stringify({ filename: "CSE/2026/PV_CSE_Janvier_2026.pdf" }),
    }),
    deps,
  );
  assert.equal(noAuth.status, 401);
  assert.equal(signedUrlCalls.length, 0);

  // 2. Path traversal with valid JWT -> 400 and never signs URL
  for (const badPath of ["../private/key.pdf", "CSE/../../other.pdf", "/root.pdf", "CSE/./a.pdf"]) {
    const res = await handleEmbedPvRequest(
      new Request("https://example.supabase.co/functions/v1/embed-pv/download", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${USER_ADHERENT}`,
          Origin: "https://focomues-iliad.fr",
        },
        body: JSON.stringify({ filename: badPath }),
      }),
      deps,
    );
    assert.equal(res.status, 400, `Expected 400 for path ${badPath}`);
  }
  assert.equal(signedUrlCalls.length, 0);

  // 3. Arbitrary unindexed file in pv-documents bucket -> 404 (prevents guessing/enumerating unindexed files)
  const unindexedRes = await handleEmbedPvRequest(
    new Request("https://example.supabase.co/functions/v1/embed-pv/download", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${USER_ADHERENT}`,
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({ filename: "CSE/2026/Brouillon_Confidentiel.pdf" }),
    }),
    deps,
  );
  assert.equal(unindexedRes.status, 404);
  assert.equal(signedUrlCalls.length, 0);

  // 4. Valid indexed file with authenticated adherent -> 200 signed URL
  const okJwt = await handleEmbedPvRequest(
    new Request("https://example.supabase.co/functions/v1/embed-pv/download", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${USER_ADHERENT}`,
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({ filename: "CSE/2026/PV_CSE_Janvier_2026.pdf" }),
    }),
    deps,
  );
  assert.equal(okJwt.status, 200);
  const okJwtBody = await okJwt.json();
  assert.equal(typeof okJwtBody.url, "string");
  assert.equal(signedUrlCalls.length, 1);

  // 5. Valid indexed file with valid shared code -> 200 signed URL
  const okCode = await handleEmbedPvRequest(
    new Request("https://example.supabase.co/functions/v1/embed-pv/download", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-access-code": STRONG_CODE,
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({ filename: "CSE/2026/PV_CSE_Janvier_2026.pdf" }),
    }),
    deps,
  );
  assert.equal(okCode.status, 200);
  assert.equal(signedUrlCalls.length, 2);
});

test("embed-pv: indexing enforces elevated role, blocks oversized PDF (>25 MiB) and escapes LIKE wildcards", async () => {
  const { deps, fallbackPhrasePatterns } = makePvDeps({
    async rpcPvSearch() {
      return { ok: false, errorMessage: "rpc missing" };
    },
    async downloadPdf() {
      return { ok: true, bytes: new Uint8Array(MAX_PDF_DOWNLOAD_BYTES + 1) };
    },
  });

  // Adherent cannot index -> 403
  const forbiddenIndex = await handleEmbedPvRequest(
    new Request("https://example.supabase.co/functions/v1/embed-pv", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${USER_ADHERENT}`,
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({ filename: "CSE/pv.pdf", text: "a".repeat(200) }),
    }),
    deps,
  );
  assert.equal(forbiddenIndex.status, 403);

  // Admin indexing oversized PDF -> 413
  const bigPdfRes = await handleEmbedPvRequest(
    new Request("https://example.supabase.co/functions/v1/embed-pv", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${USER_ADMIN}`,
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({ filename: "CSE/big.pdf", storagePath: "CSE/big.pdf" }),
    }),
    deps,
  );
  assert.equal(bigPdfRes.status, 413);

  // Search fallback escapes % and _ wildcards
  assert.equal(escapeLikePattern("100% _test_ \\path"), "100\\% \\_test\\_ \\\\path");
  const searchRes = await handleEmbedPvRequest(
    new Request("https://example.supabase.co/functions/v1/embed-pv/search", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${USER_ADHERENT}`,
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({ query: "prime 100%_bonus" }),
    }),
    deps,
  );
  assert.equal(searchRes.status, 200);
  assert.equal(fallbackPhrasePatterns[0], "%prime 100\\%\\_bonus%");

  // Disallowed CORS origin -> 403
  const evilOrigin = await handleEmbedPvRequest(
    new Request("https://example.supabase.co/functions/v1/embed-pv/search", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${USER_ADHERENT}`,
        Origin: "https://focomues-iliad.fr.attacker.example",
      },
      body: JSON.stringify({ query: "prime" }),
    }),
    deps,
  );
  assert.equal(evilOrigin.status, 403);
});

/* ============================================================================
 * PARTIE B — documents-xlsx-form (SEC-C05, SEC-E13)
 * ============================================================================ */

test("documents-xlsx-form: identity comes strictly from profiles and matchTitulaireStrict blocks first-name spoofing (SEC-C05)", () => {
  assert.equal(resolveProfileFullName({ first_name: "Jean", last_name: "Dupont" }), "Jean Dupont");
  assert.equal(resolveProfileFullName({ first_name: "  ", last_name: null }), "");
  assert.equal(resolveProfileFullName(null), "");

  const titulaires = ["Jean-Luc Martin", "Sophie Bernard", "Marc Leroy", "Marc Leroy"];
  // Single first name MUST NOT match (prevents spoofing)
  assert.equal(matchTitulaireStrict("Sophie", titulaires), null);
  // Same first name, different last name MUST NOT match
  assert.equal(matchTitulaireStrict("Sophie Usurpatrice", titulaires), null);
  // Exact full name matches (accent/case/hyphen insensitive)
  assert.equal(matchTitulaireStrict("  jean-luc   martin ", titulaires), "Jean-Luc Martin");
  // Reordered "Nom Prénom" matches uniquely
  assert.equal(matchTitulaireStrict("Bernard Sophie", titulaires), "Sophie Bernard");
  // Ambiguous duplicate titulaire fails closed
  assert.equal(matchTitulaireStrict("Marc Leroy", titulaires), null);
});

test("documents-xlsx-form: sanitizeExcelCellValue neutralizes formula injection (CWE-1236) and enforces max length (SEC-E13)", () => {
  for (const dangerous of [
    "=HYPERLINK(\"http://evil.example\",\"Cliquez\")",
    "+cmd|' /C calc'!A0",
    "-2+3+cmd|' /C calc'!A0",
    "@SUM(1+1)*cmd|' /C calc'!A0",
  ]) {
    const res = sanitizeExcelCellValue(dangerous, 200);
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.value.startsWith("'"), true, `Formula prefix must be neutralized for ${dangerous}`);
    }
  }

  // Control characters stripped; normal French text preserved
  const normal = sanitizeExcelCellValue("  Réclamation\x00 congés\nLigne 2  ", 200);
  assert.equal(normal.ok, true);
  if (normal.ok) assert.equal(normal.value, "Réclamation congés\nLigne 2");

  // Exceeding maxLength rejected
  const tooLong = sanitizeExcelCellValue("a".repeat(161), 160);
  assert.equal(tooLong.ok, false);
});

test("documents-xlsx-form: parseDateInputStrict, firstEmptyRowSafe, lock clamp, guest rate limit and body cap (SEC-E13)", async () => {
  // Invalid calendar rollover dates rejected
  assert.equal(parseDateInputStrict("2026-02-31"), null);
  assert.equal(parseDateInputStrict("2026-13-01"), null);
  assert.equal(parseDateInputStrict("1800-01-01"), null);
  const validDate = parseDateInputStrict("2026-02-28");
  assert.notEqual(validDate, null);
  assert.equal(validDate?.getUTCMonth(), 1);
  assert.equal(validDate?.getUTCDate(), 28);

  // firstEmptyRowSafe returns null when sheet is full instead of silently overwriting row 1
  const fullSheet: SafeRowFinderSheet = {
    getCell: () => ({ value: "OCCUPIED" }),
  };
  assert.equal(firstEmptyRowSafe(fullSheet, 1, 2, (v) => String(v ?? ""), 50), null);

  const partialSheet: SafeRowFinderSheet = {
    getCell: (row) => ({ value: row < 5 ? "OCCUPIED" : "" }),
  };
  assert.equal(firstEmptyRowSafe(partialSheet, 1, 2, (v) => String(v ?? ""), 50), 5);

  // Lock duration clamped to [15, 120]
  assert.equal(clampLockSeconds(999999), 120);
  assert.equal(clampLockSeconds(1), 15);
  assert.equal(clampLockSeconds(Number.NaN), 45);

  // Guest name & storage path validation
  assert.equal(sanitizeGuestName("  Alice\x07   Dupont "), "Alice Dupont");
  assert.equal(sanitizeGuestName("A"), null);
  assert.equal(isSafeStoragePath("ep/suivi.xlsx"), true);
  assert.equal(isSafeStoragePath("../secret.xlsx"), false);

  // Guest rate limiter blocks after 10 failures
  const limiter = createGuestRateLimiter({ maxFailures: 10 });
  for (let i = 0; i < 10; i++) {
    assert.equal(limiter.check("198.51.100.1").allowed, true);
    limiter.recordFailure("198.51.100.1");
  }
  const blocked = limiter.check("198.51.100.1");
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSeconds >= 1, true);

  // Oversized JSON body rejected with 413 before parsing
  const bigBody = JSON.stringify({ data: "x".repeat(2048) });
  const bigReq = new Request("https://example.supabase.co/functions/v1/documents-xlsx-form", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Content-Length": String(bigBody.length) },
    body: bigBody,
  });
  const parsedBig = await readBoundedJsonObject(bigReq, 512);
  assert.equal(parsedBig.ok, false);
  if (!parsedBig.ok) assert.equal(parsedBig.status, 413);
});
