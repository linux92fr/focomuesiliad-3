import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import {
  handleUploadUserDocument,
  type UploadUserDocumentDeps,
  type UserDocumentInsertPayload,
  validateBinaryContent,
} from "../../supabase/functions/upload-user-document/handler.ts";

const USER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const FOLDER_A = "11111111-1111-4111-8111-111111111111";
const FOLDER_B = "22222222-2222-4222-8222-222222222222";

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

/** Construit une archive ZIP minimale valide (store sans compression) pour tester le parseur OOXML. */
function buildMinimalZip(entries: Array<{ name: string; content: string }>): Uint8Array {
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = new TextEncoder().encode(entry.name);
    const dataBytes = new TextEncoder().encode(entry.content);

    const local = new Uint8Array(30 + nameBytes.length + dataBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local File Header signature
    lv.setUint16(4, 20, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(dataBytes, 30 + nameBytes.length);
    localParts.push(local);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central Directory signature
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    cdParts.push(cd);

    offset += local.length;
  }

  const cdOffset = offset;
  const cdSize = cdParts.reduce((sum, p) => sum + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); // EOCD signature
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdOffset, true);

  const total = cdOffset + cdSize + eocd.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of [...localParts, ...cdParts, eocd]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

/** Construit un buffer OLE2 CFBF minimal avec un nom de flux UTF-16LE. */
function buildMinimalOle2(streamName: string): Uint8Array {
  const buf = new Uint8Array(1024);
  buf.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], 0);
  buf[0x1c] = 0xfe;
  buf[0x1d] = 0xff;
  // Écrire le nom du flux en UTF-16LE dans le secteur répertoire (offset 512)
  for (let i = 0; i < streamName.length; i++) {
    buf[512 + i * 2] = streamName.charCodeAt(i);
    buf[512 + i * 2 + 1] = 0x00;
  }
  return buf;
}

function buildValidPdf(): Uint8Array {
  return new TextEncoder().encode("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n");
}

function buildValidPng(): Uint8Array {
  const buf = new Uint8Array(32);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.set([0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52], 8);
  return buf;
}

function createHarness(overrides: Partial<UploadUserDocumentDeps> = {}) {
  const uploaded: Array<{ path: string; contentType: string; size: number }> = [];
  const removed: string[] = [];
  const inserted: UserDocumentInsertPayload[] = [];
  const folders: Record<string, string> = {
    [FOLDER_A]: USER_A,
    [FOLDER_B]: USER_B,
  };

  const deps: UploadUserDocumentDeps = {
    generateId: () => "fixed-uuid-1234",
    async getCaller(authHeader: string) {
      if (!authHeader.startsWith("Bearer ")) return null;
      const token = authHeader.slice(7).trim();
      if (token === USER_A || token === USER_B) return { id: token };
      return null;
    },
    async verifyFolderOwnership(folderId: string, userId: string) {
      return { ok: true, found: folders[folderId] === userId };
    },
    async uploadToStorage(path: string, bytes: Uint8Array, contentType: string) {
      uploaded.push({ path, contentType, size: bytes.byteLength });
      return { ok: true };
    },
    async removeFromStorage(path: string) {
      removed.push(path);
      return { ok: true };
    },
    async insertUserDocument(row: UserDocumentInsertPayload) {
      inserted.push(row);
      return { ok: true, id: "99999999-9999-4999-8999-999999999999" };
    },
    ...overrides,
  };

  return { deps, uploaded, removed, inserted };
}

function makeRequest(
  payload: unknown,
  options: {
    token?: string;
    origin?: string;
    method?: string;
    contentLength?: string;
    rawBody?: string | ReadableStream<Uint8Array>;
  } = {},
): Request {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.origin !== undefined) {
    if (options.origin) headers.Origin = options.origin;
  } else {
    headers.Origin = "https://focomues-iliad.fr";
  }
  if (options.contentLength) headers["Content-Length"] = options.contentLength;

  const method = options.method ?? "POST";
  const body =
    method === "GET" || method === "OPTIONS"
      ? undefined
      : options.rawBody !== undefined
        ? options.rawBody
        : JSON.stringify(payload);

  const init: RequestInit & { duplex?: "half" } = { method, headers, body };
  if (body instanceof ReadableStream) init.duplex = "half";
  return new Request("https://example.supabase.co/functions/v1/upload-user-document", init);
}

test("Lot 4 — binary validation accepts real ExcelJS .xlsx, valid .docx, OLE2 .doc/.xls, PDF, PNG, and clean UTF-8 .txt", async () => {
  // Real ExcelJS workbook
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet("Feuille1").addRow(["FOCOM", "Test", 2026]);
  const xlsxBuffer = new Uint8Array(await workbook.xlsx.writeBuffer());
  assert.equal(
    validateBinaryContent(
      xlsxBuffer,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ).ok,
    true,
  );
  // Real .xlsx must NOT pass as .docx
  assert.equal(
    validateBinaryContent(
      xlsxBuffer,
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ).ok,
    false,
  );

  // Valid .docx
  const docxBytes = buildMinimalZip([
    { name: "[Content_Types].xml", content: "<Types/>" },
    { name: "word/document.xml", content: "<w:document/>" },
  ]);
  assert.equal(
    validateBinaryContent(
      docxBytes,
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ).ok,
    true,
  );

  // Valid OLE2 .doc and .xls
  const docBytes = buildMinimalOle2("WordDocument");
  const xlsBytes = buildMinimalOle2("Workbook");
  assert.equal(validateBinaryContent(docBytes, "application/msword").ok, true);
  assert.equal(validateBinaryContent(xlsBytes, "application/vnd.ms-excel").ok, true);
  // Cross-format OLE2 mismatch rejected (.xls disguised as .doc and vice-versa)
  assert.equal(validateBinaryContent(xlsBytes, "application/msword").ok, false);
  assert.equal(validateBinaryContent(docBytes, "application/vnd.ms-excel").ok, false);

  // Valid PDF, PNG, UTF-8 TXT
  assert.equal(validateBinaryContent(buildValidPdf(), "application/pdf").ok, true);
  assert.equal(validateBinaryContent(buildValidPng(), "image/png").ok, true);
  assert.equal(
    validateBinaryContent(new TextEncoder().encode("Compte rendu FO COM — UTF-8 éàç\n"), "text/plain").ok,
    true,
  );
});

test("Lot 4 — binary validation rejects disguised ZIP, Zip Slip, VBA macro OOXML, malformed files, and HTML/SVG/binary TXT", () => {
  // Plain ZIP disguised as .docx or .xlsx
  const plainZip = buildMinimalZip([{ name: "readme.txt", content: "not office" }]);
  assert.equal(
    validateBinaryContent(
      plainZip,
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ).ok,
    false,
  );
  assert.equal(
    validateBinaryContent(
      plainZip,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ).ok,
    false,
  );

  // Zip Slip entry inside .docx
  const zipSlipDocx = buildMinimalZip([
    { name: "[Content_Types].xml", content: "<Types/>" },
    { name: "word/document.xml", content: "<w:document/>" },
    { name: "../../evil.sh", content: "echo pwn" },
  ]);
  assert.equal(
    validateBinaryContent(
      zipSlipDocx,
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ).ok,
    false,
  );

  // VBA macro embedded inside .xlsx
  const macroXlsx = buildMinimalZip([
    { name: "[Content_Types].xml", content: "<Types/>" },
    { name: "xl/workbook.xml", content: "<workbook/>" },
    { name: "xl/vbaProject.bin", content: "macro" },
  ]);
  assert.equal(
    validateBinaryContent(
      macroXlsx,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ).ok,
    false,
  );

  // Truncated / malformed ZIP with only PK\x03\x04 header
  const truncatedZip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00, 0x00]);
  assert.equal(
    validateBinaryContent(
      truncatedZip,
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ).ok,
    false,
  );

  // Disguised HTML, SVG, PDF, binary NUL, invalid UTF-8 as text/plain
  assert.equal(validateBinaryContent(new TextEncoder().encode("<html><script>alert(1)</script></html>"), "text/plain").ok, false);
  assert.equal(validateBinaryContent(new TextEncoder().encode("<svg onload=alert(1)>"), "text/plain").ok, false);
  assert.equal(validateBinaryContent(new Uint8Array([0x41, 0x00, 0x42]), "text/plain").ok, false);
  assert.equal(validateBinaryContent(new Uint8Array([0xff, 0xfe, 0xfd]), "text/plain").ok, false);

  // Fake PDF / PNG
  assert.equal(validateBinaryContent(new TextEncoder().encode("not a pdf"), "application/pdf").ok, false);
  assert.equal(validateBinaryContent(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "image/png").ok, false);
});

test("Lot 4 — pre-parse body size limit rejects oversized Content-Length and chunked streams with 413 before JSON.parse", async () => {
  const { deps, uploaded } = createHarness({ maxRequestBodyBytes: 512 });

  // Case 1: Content-Length header exceeds limit
  const resHeader = await handleUploadUserDocument(
    makeRequest(
      { fileBase64: "QQ==", fileName: "a.txt", title: "A" },
      { token: USER_A, contentLength: "10000" },
    ),
    deps,
  );
  assert.equal(resHeader.status, 413);

  // Case 2: Chunked stream without Content-Length exceeding maxRequestBodyBytes stops streaming early
  let chunksProduced = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      chunksProduced++;
      if (chunksProduced > 10) {
        controller.close();
        return;
      }
      controller.enqueue(new Uint8Array(256).fill(0x41));
    },
  });
  const resStream = await handleUploadUserDocument(
    makeRequest(null, { token: USER_A, rawBody: stream }),
    deps,
  );
  assert.equal(resStream.status, 413);
  assert.ok(chunksProduced <= 4, `Stream should abort early, produced ${chunksProduced} chunks`);
  assert.equal(uploaded.length, 0);
});

test("Lot 4 — unauthenticated user, wrong HTTP method, and disallowed CORS origin are rejected", async () => {
  const { deps, uploaded } = createHarness();

  const noAuth = await handleUploadUserDocument(
    makeRequest({
      fileBase64: toBase64(buildValidPdf()),
      fileName: "doc.pdf",
      contentType: "application/pdf",
      title: "Test",
    }),
    deps,
  );
  assert.equal(noAuth.status, 401);

  const wrongMethod = await handleUploadUserDocument(
    makeRequest(null, { token: USER_A, method: "GET" }),
    deps,
  );
  assert.equal(wrongMethod.status, 405);

  const evilOrigin = await handleUploadUserDocument(
    makeRequest(
      { fileBase64: toBase64(buildValidPdf()), fileName: "doc.pdf", title: "Test" },
      { token: USER_A, origin: "https://evil.example" },
    ),
    deps,
  );
  assert.equal(evilOrigin.status, 403);
  assert.equal(evilOrigin.headers.get("Access-Control-Allow-Origin"), null);

  assert.equal(uploaded.length, 0);
});

test("Lot 4 — owner isolation, cross-user folder IDOR, forbidden payload keys, and isPublic safeguards", async () => {
  const { deps, uploaded, inserted } = createHarness();
  const pdfB64 = toBase64(buildValidPdf());

  // Cross-user folder IDOR (USER_A tries to upload into USER_B's folder)
  const crossFolder = await handleUploadUserDocument(
    makeRequest(
      { fileBase64: pdfB64, fileName: "note.pdf", contentType: "application/pdf", title: "Note", folderId: FOLDER_B },
      { token: USER_A },
    ),
    deps,
  );
  assert.equal(crossFolder.status, 403);

  // Invalid folder UUID
  const badFolderUuid = await handleUploadUserDocument(
    makeRequest(
      { fileBase64: pdfB64, fileName: "note.pdf", contentType: "application/pdf", title: "Note", folderId: "not-a-uuid" },
      { token: USER_A },
    ),
    deps,
  );
  assert.equal(badFolderUuid.status, 400);

  // Attempting to spoof user_id or file_path or snake_case is_public is rejected
  for (const extra of [{ user_id: USER_B }, { file_path: `${USER_B}/stolen.pdf` }, { is_public: true }]) {
    const spoof = await handleUploadUserDocument(
      makeRequest(
        { fileBase64: pdfB64, fileName: "note.pdf", contentType: "application/pdf", title: "Note", ...extra },
        { token: USER_A },
      ),
      deps,
    );
    assert.equal(spoof.status, 400);
  }

  // Non-boolean isPublic ("true" string) must NOT involuntarily publish — strictly rejected with 400
  const badIsPublic = await handleUploadUserDocument(
    makeRequest(
      { fileBase64: pdfB64, fileName: "note.pdf", contentType: "application/pdf", title: "Note", isPublic: "true" },
      { token: USER_A },
    ),
    deps,
  );
  assert.equal(badIsPublic.status, 400);

  // Server policy disabling public-on-upload blocks isPublic: true with 403
  const { deps: strictDeps } = createHarness({ allowPublicOnUpload: false });
  const blockedPublic = await handleUploadUserDocument(
    makeRequest(
      { fileBase64: pdfB64, fileName: "note.pdf", contentType: "application/pdf", title: "Note", isPublic: true },
      { token: USER_A },
    ),
    strictDeps,
  );
  assert.equal(blockedPublic.status, 403);

  // Default upload omits isPublic -> stored strictly private (is_public: false) under USER_A prefix
  const okPrivate = await handleUploadUserDocument(
    makeRequest(
      {
        fileBase64: `data:application/pdf;base64,${pdfB64}`,
        fileName: "Mon Bulletin.pdf",
        contentType: "application/pdf",
        title: "Mon bulletin",
        folderId: FOLDER_A,
      },
      { token: USER_A },
    ),
    deps,
  );
  assert.equal(okPrivate.status, 200);
  const okBody = await okPrivate.json();
  assert.equal(okBody.success, true);
  assert.equal(okBody.is_public, false);
  assert.equal(okBody.path, `${USER_A}/fixed-uuid-1234-Mon-Bulletin.pdf`);
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].user_id, USER_A);
  assert.equal(inserted[0].is_public, false);
  assert.equal(inserted[0].file_type, "application/pdf");
  assert.equal(inserted[0].folder_id, FOLDER_A);
  assert.equal(uploaded.length, 1);
});

test("Lot 4 — browser MIME spoofing, filename traversal, and disallowed extensions are rejected", async () => {
  const { deps, uploaded } = createHarness();
  const pdfB64 = toBase64(buildValidPdf());

  // Browser declares application/pdf on an .html filename -> rejected 415
  const htmlExt = await handleUploadUserDocument(
    makeRequest(
      { fileBase64: pdfB64, fileName: "evil.html", contentType: "application/pdf", title: "Evil" },
      { token: USER_A },
    ),
    deps,
  );
  assert.equal(htmlExt.status, 415);

  // Browser declares image/png on a .pdf filename -> rejected 415
  const mimeMismatch = await handleUploadUserDocument(
    makeRequest(
      { fileBase64: pdfB64, fileName: "doc.pdf", contentType: "image/png", title: "Mismatch" },
      { token: USER_A },
    ),
    deps,
  );
  assert.equal(mimeMismatch.status, 415);

  // Filename path traversal -> rejected 400
  const traversal = await handleUploadUserDocument(
    makeRequest(
      { fileBase64: pdfB64, fileName: "../other-user/doc.pdf", contentType: "application/pdf", title: "Traversal" },
      { token: USER_A },
    ),
    deps,
  );
  assert.equal(traversal.status, 400);

  // Invalid base64 returns 400 (never 500)
  const badB64 = await handleUploadUserDocument(
    makeRequest(
      { fileBase64: "!!!not-base64!!!", fileName: "doc.pdf", contentType: "application/pdf", title: "BadB64" },
      { token: USER_A },
    ),
    deps,
  );
  assert.equal(badB64.status, 400);

  assert.equal(uploaded.length, 0);
});

test("Lot 4 — SQL insert failure cleans up uploaded Storage file and never leaks internal error details", async () => {
  const { deps, uploaded, removed } = createHarness({
    async insertUserDocument() {
      return { ok: false };
    },
  });

  const res = await handleUploadUserDocument(
    makeRequest(
      {
        fileBase64: toBase64(buildValidPdf()),
        fileName: "rapport.pdf",
        contentType: "application/pdf",
        title: "Rapport",
      },
      { token: USER_A },
    ),
    deps,
  );
  assert.equal(res.status, 500);
  assert.equal(uploaded.length, 1);
  assert.deepEqual(removed, [`${USER_A}/fixed-uuid-1234-rapport.pdf`]);

  // Unexpected throw returns generic 500 message (zero leak)
  const { deps: throwingDeps } = createHarness({
    async getCaller() {
      throw new Error("INTERNAL_DB_SECRET_LEAK");
    },
  });
  const errRes = await handleUploadUserDocument(
    makeRequest({ fileBase64: "QQ==", fileName: "a.txt", title: "A" }, { token: USER_A }),
    throwingDeps,
  );
  assert.equal(errRes.status, 500);
  const errJson = await errRes.json();
  assert.equal(errJson.error, "Erreur interne du serveur");
  assert.equal(JSON.stringify(errJson).includes("INTERNAL_DB_SECRET"), false);
});
