import {
  handleUploadUserDocument,
  type UploadUserDocumentDeps,
  validateBinaryContent,
} from "./handler.ts";

function assertEqual(actual: unknown, expected: unknown): void {
  if (actual !== expected) {
    throw new Error(`Expected ${String(expected)}, received ${String(actual)}`);
  }
}

const USER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const FOLDER_B = "22222222-2222-4222-8222-222222222222";

function makeOle2(streamName: string): Uint8Array {
  const buf = new Uint8Array(1024);
  buf.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], 0);
  buf[0x1c] = 0xfe;
  buf[0x1d] = 0xff;
  for (let i = 0; i < streamName.length; i++) {
    buf[512 + i * 2] = streamName.charCodeAt(i);
    buf[512 + i * 2 + 1] = 0x00;
  }
  return buf;
}

function makeDeps(
  removed: string[],
  overrides: Partial<UploadUserDocumentDeps> = {},
): UploadUserDocumentDeps {
  return {
    generateId: () => "deno-test-id",
    getCaller(authHeader: string) {
      if (authHeader === `Bearer ${USER_A}`) return Promise.resolve({ id: USER_A });
      return Promise.resolve(null);
    },
    verifyFolderOwnership() {
      return Promise.resolve({ ok: true, found: false });
    },
    uploadToStorage() {
      return Promise.resolve({ ok: true });
    },
    removeFromStorage(path: string) {
      removed.push(path);
      return Promise.resolve({ ok: true });
    },
    insertUserDocument() {
      return Promise.resolve({ ok: true, id: "99999999-9999-4999-8999-999999999999" });
    },
    ...overrides,
  };
}

Deno.test("upload-user-document: validates OLE2 .doc/.xls and rejects HTML in .txt", () => {
  assertEqual(validateBinaryContent(makeOle2("WordDocument"), "application/msword").ok, true);
  assertEqual(validateBinaryContent(makeOle2("Workbook"), "application/vnd.ms-excel").ok, true);
  assertEqual(validateBinaryContent(makeOle2("Workbook"), "application/msword").ok, false);
  assertEqual(
    validateBinaryContent(new TextEncoder().encode("<svg onload=alert(1)>"), "text/plain").ok,
    false,
  );
});

Deno.test("upload-user-document: rejects oversized Content-Length before JSON parsing", async () => {
  const removed: string[] = [];
  const deps = makeDeps(removed, { maxRequestBodyBytes: 256 });
  const req = new Request("https://example.supabase.co/functions/v1/upload-user-document", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${USER_A}`,
      Origin: "https://focomues-iliad.fr",
      "Content-Length": "4096",
    },
    body: JSON.stringify({ fileBase64: "QQ==", fileName: "a.txt", title: "A" }),
  });

  const res = await handleUploadUserDocument(req, deps);
  assertEqual(res.status, 413);
});

Deno.test("upload-user-document: blocks cross-user folder and cleans up Storage on SQL error", async () => {
  const removed: string[] = [];
  const pdfBytes = new TextEncoder().encode("%PDF-1.7\n1 0 obj\nendobj\n");
  const b64 = btoa(String.fromCharCode(...pdfBytes));

  const crossFolderReq = new Request("https://example.supabase.co/functions/v1/upload-user-document", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${USER_A}`,
      Origin: "https://focomues-iliad.fr",
    },
    body: JSON.stringify({
      fileBase64: b64,
      fileName: "doc.pdf",
      contentType: "application/pdf",
      title: "Doc",
      folderId: FOLDER_B,
    }),
  });
  const crossRes = await handleUploadUserDocument(crossFolderReq, makeDeps(removed));
  assertEqual(crossRes.status, 403);

  const sqlFailDeps = makeDeps(removed, {
    insertUserDocument: () => Promise.resolve({ ok: false }),
  });
  const rollbackReq = new Request("https://example.supabase.co/functions/v1/upload-user-document", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${USER_A}`,
      Origin: "https://focomues-iliad.fr",
    },
    body: JSON.stringify({
      fileBase64: b64,
      fileName: "doc.pdf",
      contentType: "application/pdf",
      title: "Doc",
    }),
  });
  const rollbackRes = await handleUploadUserDocument(rollbackReq, sqlFailDeps);
  assertEqual(rollbackRes.status, 500);
  assertEqual(removed.length, 1);
  assertEqual(removed[0], `${USER_A}/deno-test-id-doc.pdf`);
});
