import {
  type DocumentRow,
  handleKdriveRequest,
  type KdriveDeps,
  MAX_UPLOAD_SIZE_BYTES,
  validateUploadFile,
} from "./handler.ts";

function assertEqual(actual: unknown, expected: unknown): void {
  if (actual !== expected) {
    throw new Error(`Expected ${String(expected)}, received ${String(actual)}`);
  }
}

const DOC_A_ID = "11111111-1111-4111-8111-111111111111";
const DOC_ARCHIVED_ID = "33333333-3333-4333-8333-333333333333";
const OWNER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_USER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const GESTIONNAIRE = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const DOCS: Record<string, DocumentRow> = {
  [DOC_A_ID]: {
    id: DOC_A_ID,
    file_path: "100001",
    uploaded_by: OWNER_A,
    is_archived: false,
    storage_provider: "kdrive",
    file_name: "accord.pdf",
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
};

const ROLES: Record<string, string[]> = {
  [OWNER_A]: ["adherent"],
  [OTHER_USER]: ["adherent"],
  [GESTIONNAIRE]: ["gestionnaire_documents"],
};

function makeDeps(deleted: string[]): KdriveDeps {
  return {
    driveId: "99999",
    directoryId: "88888",
    getCaller(authHeader: string) {
      if (!authHeader.startsWith("Bearer ")) return Promise.resolve(null);
      const token = authHeader.slice(7).trim();
      return Promise.resolve(ROLES[token] ? { id: token } : null);
    },
    getUserRoles(userId: string) {
      return Promise.resolve(ROLES[userId] ?? []);
    },
    loadDocument(documentId: string) {
      return Promise.resolve(DOCS[documentId] ?? null);
    },
    uploadToKdrive() {
      return Promise.resolve({ ok: true, fileId: "777777" });
    },
    getTemporaryUrl(fileId: string) {
      return Promise.resolve({ ok: true, url: `https://download.infomaniak.test/${fileId}` });
    },
    downloadFromKdrive() {
      return Promise.resolve({ ok: true, bytes: new Uint8Array([1, 2, 3]).buffer, contentLength: 3 });
    },
    deleteFromKdrive(fileId: string) {
      deleted.push(fileId);
      return Promise.resolve({ ok: true });
    },
    uploadToSupabaseStorage() {
      return Promise.resolve({ ok: true });
    },
    removeFromSupabaseStorage() {
      return Promise.resolve();
    },
    updateDocumentMigrated() {
      return Promise.resolve({ ok: true });
    },
  };
}

Deno.test("documents-kdrive: SEC-C01 rejects forged path on delete", async () => {
  const deleted: string[] = [];
  const deps = makeDeps(deleted);
  const req = new Request("https://example.supabase.co/functions/v1/documents-kdrive?action=delete", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${OWNER_A}`,
      Origin: "https://focomues-iliad.fr",
    },
    body: JSON.stringify({ documentId: DOC_A_ID, path: "999999" }),
  });

  const res = await handleKdriveRequest(req, deps);
  assertEqual(res.status, 400);
  assertEqual(deleted.length, 0);
});

Deno.test("documents-kdrive: SEC-E01 blocks upload for non-elevated user and allows gestionnaire_documents", async () => {
  const deleted: string[] = [];
  const deps = makeDeps(deleted);

  const form1 = new FormData();
  form1.append("file", new File(["%PDF-1.7"], "doc.pdf", { type: "application/pdf" }));
  const denied = await handleKdriveRequest(
    new Request("https://example.supabase.co/functions/v1/documents-kdrive?action=upload", {
      method: "POST",
      headers: { Authorization: `Bearer ${OTHER_USER}`, Origin: "https://focomues-iliad.fr" },
      body: form1,
    }),
    deps,
  );
  assertEqual(denied.status, 403);

  const form2 = new FormData();
  form2.append("file", new File(["%PDF-1.7"], "doc.pdf", { type: "application/pdf" }));
  const allowed = await handleKdriveRequest(
    new Request("https://example.supabase.co/functions/v1/documents-kdrive?action=upload", {
      method: "POST",
      headers: { Authorization: `Bearer ${GESTIONNAIRE}`, Origin: "https://focomues-iliad.fr" },
      body: form2,
    }),
    deps,
  );
  assertEqual(allowed.status, 200);
});

Deno.test("documents-kdrive: rejects oversized files and SVG MIME", () => {
  const oversized = validateUploadFile({
    name: "big.pdf",
    size: MAX_UPLOAD_SIZE_BYTES + 1,
    type: "application/pdf",
  });
  assertEqual(oversized.ok, false);
  assertEqual(oversized.status, 413);

  const svg = validateUploadFile({
    name: "xss.svg",
    size: 120,
    type: "image/svg+xml",
  });
  assertEqual(svg.ok, false);
  assertEqual(svg.status, 415);
});
