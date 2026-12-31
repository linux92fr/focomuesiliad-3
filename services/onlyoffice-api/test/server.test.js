import assert from "node:assert/strict";
import test from "node:test";
import jwt from "jsonwebtoken";

process.env.PORT = "0";
process.env.PUBLIC_API_URL = "https://api.test";
process.env.ONLYOFFICE_URL = "https://docs.test";
process.env.ONLYOFFICE_JWT_SECRET = "onlyoffice-test-secret";
process.env.SUPABASE_URL = "https://project.supabase.co";
process.env.SUPABASE_ANON_KEY = "anon-test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "service-test";
process.env.CORS_ORIGINS = "https://focomues-iliad.fr";

const realFetch = globalThis.fetch;
const uploads = [];
const updates = [];
const externalCalls = [];
let guestCodeRevoked = false;
let unboundInviteFullName = null;
const guestDocumentQueries = [];

const documentRow = {
  id: "11111111-1111-4111-8111-111111111111",
  file_name: "document.docx",
  file_path: "public/document.docx",
  file_type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  file_size: 1024,
  storage_provider: "supabase",
  is_archived: false,
  updated_at: "2026-11-23T12:00:00.000Z",
};

const pdfDocumentRow = {
  id: "44444444-4444-4444-8444-444444444444",
  file_name: "notice.pdf",
  file_path: "public/notice.pdf",
  file_type: "application/pdf",
  file_size: 2048,
  storage_provider: "supabase",
  is_archived: false,
  updated_at: "2026-11-23T12:00:00.000Z",
};

const archivedDocumentRow = {
  id: "55555555-5555-4555-8555-555555555555",
  file_name: "archive.docx",
  file_path: "public/archive.docx",
  file_type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  file_size: 512,
  storage_provider: "supabase",
  is_archived: true,
  updated_at: "2026-11-23T12:00:00.000Z",
};

const kdriveDocumentRow = {
  id: "66666666-6666-4666-8666-666666666666",
  file_name: "kdrive.docx",
  file_path: "123456",
  file_type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  file_size: 512,
  storage_provider: "kdrive",
  is_archived: false,
  updated_at: "2026-11-23T12:00:00.000Z",
};

const DOCUMENTS_BY_ID = new Map([
  [documentRow.id, documentRow],
  [pdfDocumentRow.id, pdfDocumentRow],
  [archivedDocumentRow.id, archivedDocumentRow],
  [kdriveDocumentRow.id, kdriveDocumentRow],
]);

globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  const method = String(init.method || "GET").toUpperCase();

  if (url === "https://project.supabase.co/auth/v1/user") {
    return jsonResponse({
      id: "22222222-2222-4222-8222-222222222222",
      email: "admin@example.com",
      user_metadata: { display_name: "Admin FO COM" },
    });
  }
  if (url.includes("/rest/v1/onlyoffice_role_permissions?")) {
    return jsonResponse([
      {
        role: "admin",
        can_view: true,
        can_edit: true,
        can_download: true,
        can_print: true,
        can_comment: true,
        can_review: true,
      },
    ]);
  }
  if (url.includes("/rest/v1/onlyoffice_user_permissions?")) return jsonResponse([]);
  if (url.includes("/rest/v1/user_roles?")) return jsonResponse([{ role: "admin" }]);

  if (url.includes("/rest/v1/document_access_codes?")) {
    if (method === "PATCH") {
      const parsedBody = JSON.parse(String(init.body || "{}"));
      if (url.includes("&full_name=is.null")) {
        if (unboundInviteFullName !== null) {
          return jsonResponse([]);
        }
        unboundInviteFullName = parsedBody.full_name;
        return jsonResponse([{ id: "77777777-7777-4777-8777-777777777777", full_name: unboundInviteFullName }]);
      }
      return new Response(null, { status: 204 });
    }
    if (url.includes("code=eq.VALID123")) {
      return jsonResponse([{
        id: "33333333-3333-4333-8333-333333333333",
        code: "VALID123",
        full_name: "Invité Test",
        revoked_at: guestCodeRevoked ? "2026-12-17T00:00:00.000Z" : null,
      }]);
    }
    if (url.includes("code=eq.NEWCODE1")) {
      return jsonResponse([{
        id: "77777777-7777-4777-8777-777777777777",
        code: "NEWCODE1",
        full_name: unboundInviteFullName,
        revoked_at: null,
      }]);
    }
    if (url.includes("code=eq.")) {
      return jsonResponse([]);
    }
    if (url.includes("id=eq.33333333-3333-4333-8333-333333333333")) {
      return jsonResponse([{
        id: "33333333-3333-4333-8333-333333333333",
        full_name: "Invité Test",
        revoked_at: guestCodeRevoked ? "2026-12-17T00:00:00.000Z" : null,
      }]);
    }
    if (url.includes("id=eq.77777777-7777-4777-8777-777777777777")) {
      return jsonResponse([{
        id: "77777777-7777-4777-8777-777777777777",
        full_name: unboundInviteFullName,
        revoked_at: null,
      }]);
    }
    return jsonResponse([]);
  }

  if (url.startsWith("https://project.supabase.co/rest/v1/documents?id=eq.")) {
    if (method === "PATCH") {
      updates.push(JSON.parse(String(init.body || "{}")));
      return new Response(null, { status: 204 });
    }
    const idMatch = url.match(/id=eq\.([^&]+)/);
    const id = idMatch ? decodeURIComponent(idMatch[1]) : "";
    const row = DOCUMENTS_BY_ID.get(id);
    if (url.includes("&is_archived=eq.false&storage_provider=eq.supabase")) {
      guestDocumentQueries.push(url);
      if (!row || row.is_archived || row.storage_provider !== "supabase") {
        return jsonResponse([]);
      }
      return jsonResponse([row]);
    }
    return jsonResponse(row ? [row] : []);
  }

  if (url.startsWith("https://project.supabase.co/storage/v1/object/sign/documents/")) {
    const objectPath = url.slice("https://project.supabase.co/storage/v1/object/sign/documents/".length);
    return jsonResponse({
      signedURL: `/object/sign/documents/${objectPath}?token=source-token`,
    });
  }

  if (url === "https://docs.test/cache/document.docx") {
    return new Response(new TextEncoder().encode("%PDF-1.7 edited"), {
      status: 200,
      headers: { "content-type": "application/pdf" },
    });
  }

  if (url === "https://docs.test/cache/spoofed.html") {
    return new Response(new TextEncoder().encode("<html><body>xss</body></html>"), {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  if (url.startsWith("https://project.supabase.co/storage/v1/object/documents/")) {
    uploads.push({
      url,
      body: new TextDecoder().decode(init.body),
      contentType: init.headers["content-type"],
    });
    return jsonResponse({});
  }

  if (!url.startsWith("http://127.0.0.1:")) {
    externalCalls.push(url);
    return new Response("Blocked in test", { status: 500 });
  }

  return realFetch(input, init);
};

const {
  app,
  assertSafeCallbackUrl,
  guestSessionRateLimiter,
  normalizeGuestName,
  signGuestToken,
} = await import(`../src/server.js?test=${Date.now()}`);

const server = app.listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
const address = server.address();
const baseUrl = `http://127.0.0.1:${address.port}`;

test("config endpoint returns a signed ONLYOFFICE configuration", async () => {
  const response = await realFetch(`${baseUrl}/api/onlyoffice/config`, {
    method: "POST",
    headers: {
      authorization: "Bearer supabase-user-token",
      "content-type": "application/json",
      origin: "https://focomues-iliad.fr",
    },
    body: JSON.stringify({ documentId: documentRow.id, mode: "edit" }),
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("vary")?.toLowerCase().includes("origin"), true);

  const { config } = await response.json();
  const signed = jwt.verify(
    config.token,
    process.env.ONLYOFFICE_JWT_SECRET,
    { algorithms: ["HS256"] },
  );
  assert.equal(signed.document.fileType, "docx");
  assert.equal(signed.documentType, "word");
  assert.equal(signed.document.permissions.edit, true);
  assert.equal(signed.document.permissions.download, true);
  assert.equal(signed.document.url.includes("source-token"), true);
  assert.equal(
    signed.editorConfig.callbackUrl,
    "https://api.test/api/onlyoffice/callback",
  );
  assert.equal(signed.editorConfig.user.name, "Admin FO COM");
});

test("PDF documents are forced to view-only mode even when edit is requested", async () => {
  const response = await realFetch(`${baseUrl}/api/onlyoffice/config`, {
    method: "POST",
    headers: {
      authorization: "Bearer supabase-user-token",
      "content-type": "application/json",
      origin: "https://focomues-iliad.fr",
    },
    body: JSON.stringify({ documentId: pdfDocumentRow.id, mode: "edit" }),
  });
  assert.equal(response.status, 200);
  const { config } = await response.json();
  assert.equal(config.editorConfig.mode, "view");
  assert.equal(config.document.permissions.edit, false);
});

test("guest sessions normalize whitespace properly, bind atomically, and access only non-archived Supabase docs", async () => {
  guestSessionRateLimiter.reset();
  assert.equal(normalizeGuestName("  Invité   Test  "), "invité test");

  // 1. Atomic first-use binding on NEWCODE1 with multiple spaces
  unboundInviteFullName = null;
  const firstSession = await realFetch(`${baseUrl}/api/onlyoffice/guest-session`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://focomues-iliad.fr",
    },
    body: JSON.stringify({ code: "newcode1", name: "  Alice   Dupont  " }),
  });
  assert.equal(firstSession.status, 200);
  const firstBody = await firstSession.json();
  assert.equal(firstBody.name, "Alice Dupont");
  assert.equal(unboundInviteFullName, "Alice Dupont");

  // 2. Existing guest code with multiple spaces passes and gets cryptographically separated JWT
  const sessionResp = await realFetch(`${baseUrl}/api/onlyoffice/guest-session`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://focomues-iliad.fr",
    },
    body: JSON.stringify({ code: "valid123", name: "Invité   Test" }),
  });
  assert.equal(sessionResp.status, 200);
  const { token: guestToken } = await sessionResp.json();

  const response = await realFetch(`${baseUrl}/api/onlyoffice/config`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${guestToken}`,
      "content-type": "application/json",
      origin: "https://focomues-iliad.fr",
    },
    body: JSON.stringify({ documentId: documentRow.id, mode: "view" }),
  });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.config.document.permissions.edit, false);
  assert.equal(guestDocumentQueries.length >= 1, true);
  assert.match(guestDocumentQueries[0], /is_archived=eq\.false/);
  assert.match(guestDocumentQueries[0], /storage_provider=eq\.supabase/);

  // 3. Guest cannot access archived or kDrive documents
  const archivedResp = await realFetch(`${baseUrl}/api/onlyoffice/config`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${guestToken}`,
      "content-type": "application/json",
      origin: "https://focomues-iliad.fr",
    },
    body: JSON.stringify({ documentId: archivedDocumentRow.id, mode: "view" }),
  });
  assert.equal(archivedResp.status, 404);

  const kdriveResp = await realFetch(`${baseUrl}/api/onlyoffice/config`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${guestToken}`,
      "content-type": "application/json",
      origin: "https://focomues-iliad.fr",
    },
    body: JSON.stringify({ documentId: kdriveDocumentRow.id, mode: "view" }),
  });
  assert.equal(kdriveResp.status, 404);
});

test("forged guest JWT signed with ONLYOFFICE_JWT_SECRET (missing separation/claims) is rejected with 401", async () => {
  const forgedGuestToken = jwt.sign(
    {
      kind: "guest",
      codeId: "33333333-3333-4333-8333-333333333333",
      name: "Invité Test",
    },
    process.env.ONLYOFFICE_JWT_SECRET,
    { algorithm: "HS256", expiresIn: "12h" },
  );

  const response = await realFetch(`${baseUrl}/api/onlyoffice/config`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${forgedGuestToken}`,
      "content-type": "application/json",
      origin: "https://focomues-iliad.fr",
    },
    body: JSON.stringify({ documentId: documentRow.id, mode: "view" }),
  });
  assert.equal(response.status, 401);
});

test("revoked guest codes cannot obtain a new ONLYOFFICE configuration", async () => {
  guestCodeRevoked = true;
  const guestToken = signGuestToken("33333333-3333-4333-8333-333333333333", "Invité Test");
  const response = await realFetch(`${baseUrl}/api/onlyoffice/config`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${guestToken}`,
      "content-type": "application/json",
      origin: "https://focomues-iliad.fr",
    },
    body: JSON.stringify({ documentId: documentRow.id, mode: "view" }),
  });
  assert.equal(response.status, 403);
  guestCodeRevoked = false;
});

test("guest-session returns uniform 403 anti-enumeration and rate-limits after 10 failures", async () => {
  guestSessionRateLimiter.reset();
  const headers = {
    "content-type": "application/json",
    origin: "https://focomues-iliad.fr",
    "cf-connecting-ip": "203.0.113.55",
  };

  // Unknown code vs wrong name on valid code return identical 403 message
  const unknownResp = await realFetch(`${baseUrl}/api/onlyoffice/guest-session`, {
    method: "POST",
    headers,
    body: JSON.stringify({ code: "NOPE9999", name: "Alice Test" }),
  });
  assert.equal(unknownResp.status, 403);
  const unknownBody = await unknownResp.json();

  const wrongNameResp = await realFetch(`${baseUrl}/api/onlyoffice/guest-session`, {
    method: "POST",
    headers,
    body: JSON.stringify({ code: "VALID123", name: "Usurpateur Test" }),
  });
  assert.equal(wrongNameResp.status, 403);
  const wrongNameBody = await wrongNameResp.json();
  assert.equal(unknownBody.error, wrongNameBody.error);

  // 8 more failures reach the 10-failure threshold
  for (let i = 0; i < 8; i++) {
    const r = await realFetch(`${baseUrl}/api/onlyoffice/guest-session`, {
      method: "POST",
      headers,
      body: JSON.stringify({ code: `BAD${1000 + i}`, name: "Brute Force" }),
    });
    assert.equal(r.status, 403);
  }

  // 11th attempt is rate-limited with 429 and Retry-After
  const limited = await realFetch(`${baseUrl}/api/onlyoffice/guest-session`, {
    method: "POST",
    headers,
    body: JSON.stringify({ code: "VALID123", name: "Invité Test" }),
  });
  assert.equal(limited.status, 429);
  assert.equal(Number(limited.headers.get("retry-after")) >= 1, true);
  guestSessionRateLimiter.reset();
});

test("invalid UUID documentId and disallowed CORS origins are rejected", async () => {
  const badUuidResp = await realFetch(`${baseUrl}/api/onlyoffice/config`, {
    method: "POST",
    headers: {
      authorization: "Bearer supabase-user-token",
      "content-type": "application/json",
      origin: "https://focomues-iliad.fr",
    },
    body: JSON.stringify({ documentId: "------------------------------------", mode: "view" }),
  });
  assert.equal(badUuidResp.status, 400);

  const evilOriginResp = await realFetch(`${baseUrl}/api/onlyoffice/config`, {
    method: "POST",
    headers: {
      authorization: "Bearer supabase-user-token",
      "content-type": "application/json",
      origin: "https://focomues-iliad.fr.evil.example",
    },
    body: JSON.stringify({ documentId: documentRow.id, mode: "view" }),
  });
  assert.equal(evilOriginResp.status, 403);
});

test("callback token is verified, edited file is saved, and dangerous content-types are neutralized", async () => {
  uploads.length = 0;
  updates.length = 0;

  const callbackPayload = {
    key: `doc-${documentRow.id}-version`,
    status: 2,
    url: "https://docs.test/cache/document.docx",
  };
  const token = jwt.sign(
    callbackPayload,
    process.env.ONLYOFFICE_JWT_SECRET,
    { algorithm: "HS256" },
  );
  const response = await realFetch(`${baseUrl}/api/onlyoffice/callback`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...callbackPayload, token }),
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { error: 0 });
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].body, "%PDF-1.7 edited");
  assert.equal(uploads[0].contentType, "application/pdf");
  assert.equal(updates.length, 1);
  assert.equal(updates[0].file_size, 15);

  // Forbidden text/html content-type falls back to document.file_type
  const htmlPayload = {
    key: `doc-${documentRow.id}-version2`,
    status: 2,
    url: "https://docs.test/cache/spoofed.html",
  };
  const htmlToken = jwt.sign(htmlPayload, process.env.ONLYOFFICE_JWT_SECRET, { algorithm: "HS256" });
  const htmlResp = await realFetch(`${baseUrl}/api/onlyoffice/callback`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...htmlPayload, token: htmlToken }),
  });
  assert.equal(htmlResp.status, 200);
  assert.equal(uploads[1].contentType, documentRow.file_type);
});

test("callback blocks SSRF URLs, replayed guest JWTs, and archived/kDrive overwrites", async () => {
  uploads.length = 0;
  externalCalls.length = 0;

  // 1. Unit checks on assertSafeCallbackUrl
  assert.throws(() => assertSafeCallbackUrl("http://169.254.169.254/latest/meta-data", "https://docs.test"));
  assert.throws(() => assertSafeCallbackUrl("https://evil.example/cache/doc.docx", "https://docs.test"));
  assert.throws(() => assertSafeCallbackUrl("http://docs.test/cache/doc.docx", "https://docs.test"));
  assert.throws(() => assertSafeCallbackUrl("https://user:pass@docs.test/cache/doc.docx", "https://docs.test"));
  assert.equal(
    assertSafeCallbackUrl("https://docs.test/cache/doc.docx?k=1", "https://docs.test"),
    "https://docs.test/cache/doc.docx?k=1",
  );

  // 2. End-to-end SSRF attempt on /api/onlyoffice/callback -> 403, zero outbound fetch
  const ssrfPayload = {
    key: `doc-${documentRow.id}-ssrf`,
    status: 2,
    url: "http://169.254.169.254/latest/meta-data/iam/security-credentials/",
  };
  const ssrfToken = jwt.sign(ssrfPayload, process.env.ONLYOFFICE_JWT_SECRET, { algorithm: "HS256" });
  const ssrfResp = await realFetch(`${baseUrl}/api/onlyoffice/callback`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...ssrfPayload, token: ssrfToken }),
  });
  assert.equal(ssrfResp.status, 403);
  assert.equal(externalCalls.length, 0);
  assert.equal(uploads.length, 0);

  // 3. Guest JWT replayed on /api/onlyoffice/callback -> 401
  const guestToken = signGuestToken("33333333-3333-4333-8333-333333333333", "Invité Test");
  const replayResp = await realFetch(`${baseUrl}/api/onlyoffice/callback`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      key: `doc-${documentRow.id}-replay`,
      status: 2,
      url: "https://docs.test/cache/document.docx",
      token: guestToken,
    }),
  });
  assert.equal(replayResp.status, 401);

  // 4. Guest-kind JWT signed with ONLYOFFICE_JWT_SECRET is still rejected -> 401
  const forgedKindGuest = jwt.sign(
    { kind: "guest", key: `doc-${documentRow.id}-replay`, status: 2, url: "https://docs.test/cache/document.docx" },
    process.env.ONLYOFFICE_JWT_SECRET,
    { algorithm: "HS256" },
  );
  const forgedResp = await realFetch(`${baseUrl}/api/onlyoffice/callback`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: forgedKindGuest }),
  });
  assert.equal(forgedResp.status, 401);

  // 5. Callback targeting an archived document -> 403
  const archivedPayload = {
    key: `doc-${archivedDocumentRow.id}-arch`,
    status: 2,
    url: "https://docs.test/cache/document.docx",
  };
  const archivedToken = jwt.sign(archivedPayload, process.env.ONLYOFFICE_JWT_SECRET, { algorithm: "HS256" });
  const archivedResp = await realFetch(`${baseUrl}/api/onlyoffice/callback`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...archivedPayload, token: archivedToken }),
  });
  assert.equal(archivedResp.status, 403);
  assert.equal(uploads.length, 0);

  // 6. Callback targeting a kDrive document -> 403
  const kdrivePayload = {
    key: `doc-${kdriveDocumentRow.id}-kd`,
    status: 2,
    url: "https://docs.test/cache/document.docx",
  };
  const kdriveToken = jwt.sign(kdrivePayload, process.env.ONLYOFFICE_JWT_SECRET, { algorithm: "HS256" });
  const kdriveResp = await realFetch(`${baseUrl}/api/onlyoffice/callback`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...kdrivePayload, token: kdriveToken }),
  });
  assert.equal(kdriveResp.status, 403);
  assert.equal(uploads.length, 0);
});

test.after(() => {
  server.close();
  globalThis.fetch = realFetch;
});

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}
