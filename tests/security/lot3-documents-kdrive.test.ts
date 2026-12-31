import test from "node:test";
import assert from "node:assert/strict";
import {
  type DocumentRow,
  handleKdriveRequest,
  type KdriveDeps,
  MAX_UPLOAD_SIZE_BYTES,
  validateUploadFile,
} from "../../supabase/functions/documents-kdrive/handler.ts";

const DOC_A_ID = "11111111-1111-4111-8111-111111111111";
const DOC_B_ID = "22222222-2222-4222-8222-222222222222";
const DOC_ARCHIVED_ID = "33333333-3333-4333-8333-333333333333";
const DOC_SUPABASE_ID = "44444444-4444-4444-8444-444444444444";
const DOC_CORRUPT_ID = "55555555-5555-4555-8555-555555555555";

const OWNER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_USER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const REPRESENTANT = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const GESTIONNAIRE = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const ADMIN = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

const DOCUMENTS: Record<string, DocumentRow> = {
  [DOC_A_ID]: {
    id: DOC_A_ID,
    file_path: "100001",
    uploaded_by: OWNER_A,
    is_archived: false,
    storage_provider: "kdrive",
    file_name: "accord-a.pdf",
    file_type: "application/pdf",
  },
  [DOC_B_ID]: {
    id: DOC_B_ID,
    file_path: "200002",
    uploaded_by: OTHER_USER,
    is_archived: false,
    storage_provider: "kdrive",
    file_name: "accord-b.pdf",
    file_type: "application/pdf",
  },
  [DOC_ARCHIVED_ID]: {
    id: DOC_ARCHIVED_ID,
    file_path: "300003",
    uploaded_by: OWNER_A,
    is_archived: true,
    storage_provider: "kdrive",
    file_name: "archive.pdf",
    file_type: "application/pdf",
  },
  [DOC_SUPABASE_ID]: {
    id: DOC_SUPABASE_ID,
    file_path: "migrated/doc.pdf",
    uploaded_by: OWNER_A,
    is_archived: false,
    storage_provider: "supabase",
    file_name: "doc.pdf",
    file_type: "application/pdf",
  },
  [DOC_CORRUPT_ID]: {
    id: DOC_CORRUPT_ID,
    file_path: "../escape/999",
    uploaded_by: OWNER_A,
    is_archived: false,
    storage_provider: "kdrive",
    file_name: "bad.pdf",
    file_type: "application/pdf",
  },
};

const ROLES_BY_USER: Record<string, string[]> = {
  [OWNER_A]: ["adherent"],
  [OTHER_USER]: ["adherent", "redacteur"],
  [REPRESENTANT]: ["representant"],
  [GESTIONNAIRE]: ["gestionnaire_documents"],
  [ADMIN]: ["admin"],
};

function createHarness(overrides: Partial<KdriveDeps> = {}) {
  const deletedFileIds: string[] = [];
  const uploadedFiles: string[] = [];
  const removedStoragePaths: string[] = [];

  const deps: KdriveDeps = {
    driveId: "99999",
    directoryId: "88888",
    async getCaller(authHeader: string) {
      if (!authHeader.startsWith("Bearer ")) return null;
      const token = authHeader.slice(7).trim();
      return ROLES_BY_USER[token] ? { id: token } : null;
    },
    async getUserRoles(userId: string) {
      return ROLES_BY_USER[userId] ?? [];
    },
    async loadDocument(documentId: string) {
      return DOCUMENTS[documentId] ?? null;
    },
    async uploadToKdrive(_file: File, safeName: string) {
      uploadedFiles.push(safeName);
      return { ok: true, fileId: "777777" };
    },
    async getTemporaryUrl(fileId: string) {
      return { ok: true, url: `https://download.infomaniak.test/tmp/${fileId}` };
    },
    async downloadFromKdrive(_fileId: string) {
      return { ok: true, bytes: new TextEncoder().encode("%PDF-1.7 test").buffer, contentLength: 13 };
    },
    async deleteFromKdrive(fileId: string) {
      deletedFileIds.push(fileId);
      return { ok: true };
    },
    async uploadToSupabaseStorage() {
      return { ok: true };
    },
    async removeFromSupabaseStorage(targetPath: string) {
      removedStoragePaths.push(targetPath);
    },
    async updateDocumentMigrated() {
      return { ok: true };
    },
    ...overrides,
  };

  return { deps, deletedFileIds, uploadedFiles, removedStoragePaths };
}

function postJson(
  action: string,
  body: unknown,
  token?: string,
  origin = "https://focomues-iliad.fr",
): Request {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (origin) headers.Origin = origin;
  return new Request(`https://example.supabase.co/functions/v1/documents-kdrive?action=${action}`, {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function postUpload(file: File, token?: string, origin = "https://focomues-iliad.fr"): Request {
  const form = new FormData();
  form.append("file", file);
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (origin) headers.Origin = origin;
  return new Request("https://example.supabase.co/functions/v1/documents-kdrive?action=upload", {
    method: "POST",
    headers,
    body: form,
  });
}

test("Lot 3 — unauthenticated user is denied on upload, delete, migrate, and archived download/weburl", async () => {
  const { deps, deletedFileIds, uploadedFiles } = createHarness();

  const upRes = await handleKdriveRequest(
    postUpload(new File(["%PDF-1.7"], "doc.pdf", { type: "application/pdf" })),
    deps,
  );
  assert.equal(upRes.status, 401);
  assert.equal(uploadedFiles.length, 0);

  const delRes = await handleKdriveRequest(postJson("delete", { documentId: DOC_A_ID }), deps);
  assert.equal(delRes.status, 401);
  assert.equal(deletedFileIds.length, 0);

  const migRes = await handleKdriveRequest(postJson("migrate", { documentId: DOC_A_ID }), deps);
  assert.equal(migRes.status, 401);

  const dlArchived = await handleKdriveRequest(postJson("download", { documentId: DOC_ARCHIVED_ID }), deps);
  assert.equal(dlArchived.status, 401);

  const webArchived = await handleKdriveRequest(postJson("weburl", { documentId: DOC_ARCHIVED_ID }), deps);
  assert.equal(webArchived.status, 401);

  // Public non-archived download still works for DocumentsUtiles
  const dlPublic = await handleKdriveRequest(postJson("download", { documentId: DOC_A_ID }), deps);
  assert.equal(dlPublic.status, 200);
});

test("Lot 3 — authenticated user without elevated role is denied upload (SEC-E01) and other users' docs", async () => {
  const { deps, deletedFileIds, uploadedFiles } = createHarness();

  // Adherent / redacteur cannot upload to kDrive
  const upAdherent = await handleKdriveRequest(
    postUpload(new File(["%PDF-1.7"], "doc.pdf", { type: "application/pdf" }), OTHER_USER),
    deps,
  );
  assert.equal(upAdherent.status, 403);
  assert.equal(uploadedFiles.length, 0);

  // Non-owner cannot delete or migrate another user's document
  const delOther = await handleKdriveRequest(postJson("delete", { documentId: DOC_A_ID }, OTHER_USER), deps);
  assert.equal(delOther.status, 403);
  assert.equal(deletedFileIds.length, 0);

  const migOther = await handleKdriveRequest(postJson("migrate", { documentId: DOC_A_ID }, OTHER_USER), deps);
  assert.equal(migOther.status, 403);

  // Non-owner without elevated role cannot download/open archived document
  const dlArchived = await handleKdriveRequest(postJson("download", { documentId: DOC_ARCHIVED_ID }, OTHER_USER), deps);
  assert.equal(dlArchived.status, 403);
});

test("Lot 3 — SEC-C01: arbitrary client path on delete is strictly rejected (cross-document IDOR & path traversal)", async () => {
  const { deps, deletedFileIds } = createHarness();

  // Owner of DOC_A tries to delete DOC_B's file_path ("200002") via forged path parameter
  const idorOwner = await handleKdriveRequest(
    postJson("delete", { documentId: DOC_A_ID, path: "200002" }, OWNER_A),
    deps,
  );
  assert.equal(idorOwner.status, 400);
  assert.equal(deletedFileIds.length, 0);

  // Even an admin cannot pass a mismatched/forged path (protects against IDOR and legacy FOCOM2 replacement bug)
  const idorAdmin = await handleKdriveRequest(
    postJson("delete", { documentId: DOC_A_ID, path: "200002" }, ADMIN),
    deps,
  );
  assert.equal(idorAdmin.status, 400);
  assert.equal(deletedFileIds.length, 0);

  // Path traversal in client path is rejected
  const traversal = await handleKdriveRequest(
    postJson("delete", { documentId: DOC_A_ID, path: "../../trash/999" }, ADMIN),
    deps,
  );
  assert.equal(traversal.status, 400);
  assert.equal(deletedFileIds.length, 0);

  // Corrupt non-numeric file_path in DB is rejected before hitting kDrive
  const corrupt = await handleKdriveRequest(
    postJson("delete", { documentId: DOC_CORRUPT_ID }, ADMIN),
    deps,
  );
  assert.equal(corrupt.status, 404);
  assert.equal(deletedFileIds.length, 0);
});

test("Lot 3 — owner, representant, and gestionnaire_documents permissions work as expected", async () => {
  const { deps, deletedFileIds, uploadedFiles } = createHarness();

  // Owner can access own archived doc and delete own doc without client path
  const dlOwnerArchived = await handleKdriveRequest(postJson("download", { documentId: DOC_ARCHIVED_ID }, OWNER_A), deps);
  assert.equal(dlOwnerArchived.status, 200);

  const delOwner = await handleKdriveRequest(postJson("delete", { documentId: DOC_A_ID }, OWNER_A), deps);
  assert.equal(delOwner.status, 200);
  assert.deepEqual(deletedFileIds, ["100001"]);

  // Legacy FOCOM2 delete sending matching path succeeds using canonical doc.file_path
  const delFocom2Compat = await handleKdriveRequest(
    postJson("delete", { documentId: DOC_A_ID, path: "100001" }, ADMIN),
    deps,
  );
  assert.equal(delFocom2Compat.status, 200);
  assert.deepEqual(deletedFileIds, ["100001", "100001"]);

  // Representant can upload and delete any kDrive doc
  const upRep = await handleKdriveRequest(
    postUpload(new File(["%PDF-1.7"], "pv-cse.pdf", { type: "application/pdf" }), REPRESENTANT),
    deps,
  );
  assert.equal(upRep.status, 200);
  const upRepBody = await upRep.json();
  assert.equal(upRepBody.path, "777777");

  const delRep = await handleKdriveRequest(postJson("delete", { documentId: DOC_B_ID }, REPRESENTANT), deps);
  assert.equal(delRep.status, 200);

  // Gestionnaire de documents can upload, view archived, and migrate
  const upGest = await handleKdriveRequest(
    postUpload(new File(["hello"], "notes.txt", { type: "text/plain" }), GESTIONNAIRE),
    deps,
  );
  assert.equal(upGest.status, 200);
  assert.deepEqual(uploadedFiles, ["pv-cse.pdf", "notes.txt"]);

  const dlGestArchived = await handleKdriveRequest(postJson("download", { documentId: DOC_ARCHIVED_ID }, GESTIONNAIRE), deps);
  assert.equal(dlGestArchived.status, 200);

  const migGest = await handleKdriveRequest(postJson("migrate", { documentId: DOC_A_ID }, GESTIONNAIRE), deps);
  assert.equal(migGest.status, 200);
});

test("Lot 3 — invalid identifiers, malformed JSON, wrong HTTP method, storage provider mismatch, and CORS are rejected", async () => {
  const { deps } = createHarness();

  // Wrong HTTP method
  const getRes = await handleKdriveRequest(
    new Request("https://example.supabase.co/functions/v1/documents-kdrive?action=download", { method: "GET" }),
    deps,
  );
  assert.equal(getRes.status, 405);

  // Disallowed CORS origin
  const evilOrigin = await handleKdriveRequest(
    postJson("download", { documentId: DOC_A_ID }, ADMIN, "https://evil.example"),
    deps,
  );
  assert.equal(evilOrigin.status, 403);
  assert.equal(evilOrigin.headers.get("Access-Control-Allow-Origin"), null);

  // Prefix-bypass attempt on localhost must fail
  const localhostBypass = await handleKdriveRequest(
    postJson("download", { documentId: DOC_A_ID }, ADMIN, "http://localhost.evil.com"),
    deps,
  );
  assert.equal(localhostBypass.status, 403);

  // Valid origin gets exact ACAO + Vary: Origin (never *)
  const validOpt = await handleKdriveRequest(
    new Request("https://example.supabase.co/functions/v1/documents-kdrive?action=download", {
      method: "OPTIONS",
      headers: { Origin: "https://focomues-iliad.fr" },
    }),
    deps,
  );
  assert.equal(validOpt.status, 200);
  assert.equal(validOpt.headers.get("Access-Control-Allow-Origin"), "https://focomues-iliad.fr");
  assert.equal(validOpt.headers.get("Vary"), "Origin");

  // Invalid UUID
  const badUuid = await handleKdriveRequest(postJson("delete", { documentId: "not-a-uuid" }, ADMIN), deps);
  assert.equal(badUuid.status, 400);

  // Malformed JSON
  const badJson = await handleKdriveRequest(postJson("delete", "{broken-json", ADMIN), deps);
  assert.equal(badJson.status, 400);

  // Non-kdrive document
  const nonKdrive = await handleKdriveRequest(postJson("delete", { documentId: DOC_SUPABASE_ID }, ADMIN), deps);
  assert.equal(nonKdrive.status, 404);
});

test("Lot 3 — oversized files, disallowed MIME types, mismatched MIME/extension, and traversal filenames are rejected", async () => {
  const { deps, uploadedFiles } = createHarness();

  // Direct unit check for > 50 MiB without allocating 51 MiB buffer
  const oversized = validateUploadFile({
    name: "big.pdf",
    size: MAX_UPLOAD_SIZE_BYTES + 1,
    type: "application/pdf",
  });
  assert.equal(oversized.ok, false);
  assert.equal(oversized.status, 413);

  // Empty file
  const emptyRes = await handleKdriveRequest(
    postUpload(new File([], "empty.pdf", { type: "application/pdf" }), ADMIN),
    deps,
  );
  assert.equal(emptyRes.status, 400);

  // SVG XSS upload blocked
  const svgRes = await handleKdriveRequest(
    postUpload(new File(["<svg onload=alert(1)>"], "xss.svg", { type: "image/svg+xml" }), ADMIN),
    deps,
  );
  assert.equal(svgRes.status, 415);

  // HTML / JS / EXE blocked
  const htmlRes = await handleKdriveRequest(
    postUpload(new File(["<script>alert(1)</script>"], "page.html", { type: "text/html" }), ADMIN),
    deps,
  );
  assert.equal(htmlRes.status, 415);

  // MIME/extension mismatch blocked (.pdf with text/html)
  const mismatchRes = await handleKdriveRequest(
    postUpload(new File(["<html>"], "fake.pdf", { type: "text/html" }), ADMIN),
    deps,
  );
  assert.equal(mismatchRes.status, 415);

  // Path traversal in filename blocked
  const traversalName = validateUploadFile({
    name: "../../etc/passwd.pdf",
    size: 100,
    type: "application/pdf",
  });
  assert.equal(traversalName.ok, false);
  assert.equal(traversalName.status, 400);

  assert.equal(uploadedFiles.length, 0);
});

test("Lot 3 — migrate rolls back Supabase Storage object on DB error and never leaks internal error messages", async () => {
  const { deps, removedStoragePaths } = createHarness({
    async updateDocumentMigrated() {
      return { ok: false };
    },
  });

  const migFail = await handleKdriveRequest(postJson("migrate", { documentId: DOC_A_ID }, ADMIN), deps);
  assert.equal(migFail.status, 500);
  assert.deepEqual(removedStoragePaths, [`migrated/${DOC_A_ID}/accord-a.pdf`]);

  // Oversized download during migrate rejected with 413
  const { deps: oversizedDeps } = createHarness({
    async downloadFromKdrive() {
      return { ok: true, bytes: new ArrayBuffer(0), contentLength: MAX_UPLOAD_SIZE_BYTES + 10 };
    },
  });
  const migTooBig = await handleKdriveRequest(postJson("migrate", { documentId: DOC_A_ID }, ADMIN), oversizedDeps);
  assert.equal(migTooBig.status, 413);

  // Unexpected exception never leaks internal secret/message
  const { deps: throwingDeps } = createHarness({
    async loadDocument() {
      throw new Error("SECRET_INTERNAL_STACK_TRACE");
    },
  });
  const errRes = await handleKdriveRequest(postJson("download", { documentId: DOC_A_ID }, ADMIN), throwingDeps);
  assert.equal(errRes.status, 500);
  const errBody = await errRes.json();
  assert.equal(errBody.error, "Erreur interne du serveur");
  assert.equal(JSON.stringify(errBody).includes("SECRET_INTERNAL"), false);
});
