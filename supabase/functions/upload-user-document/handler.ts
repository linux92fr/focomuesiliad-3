export const BUCKET = "user-documents";
export const MAX_FILE_SIZE = 20 * 1024 * 1024; // 20 MiB
export const MAX_BASE64_LENGTH = Math.ceil(MAX_FILE_SIZE / 3) * 4 + 128;
// Enveloppe JSON maximale (base64 + préfixe data URL + titre/description/métadonnées)
export const MAX_REQUEST_BODY_BYTES = MAX_BASE64_LENGTH + 64 * 1024;
export const MAX_TITLE_LENGTH = 200;
export const MAX_DESCRIPTION_LENGTH = 2000;
export const MAX_FILENAME_LENGTH = 255;
const MAX_ZIP_ENTRIES = 10_000;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const EXTENSION_TO_MIME: Readonly<Record<string, string>> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  txt: "text/plain",
};

export const ALLOWED_TYPES = new Set<string>(Object.values(EXTENSION_TO_MIME));

export const DEFAULT_ALLOWED_ORIGINS: readonly string[] = [
  "https://focomues-iliad.fr",
  "https://www.focomues-iliad.fr",
  "https://focomuesiliad-3-a9bf9.kinsta.page",
  "http://localhost:3000",
  "http://localhost:5173",
  "http://localhost:8080",
  "http://127.0.0.1:3000",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:8080",
  "http://[::1]:3000",
  "http://[::1]:5173",
  "http://[::1]:8080",
];

// Champs interdits dans le payload JSON (prévention d'usurpation ou d'ambiguïté)
const FORBIDDEN_PAYLOAD_KEYS = new Set([
  "user_id",
  "userId",
  "file_path",
  "filePath",
  "is_public",
]);

export interface UploadUserDocumentCaller {
  id: string;
}

export interface UserDocumentInsertPayload {
  user_id: string;
  title: string;
  description: string | null;
  file_name: string;
  file_path: string;
  file_size: number;
  file_type: string;
  is_public: boolean;
  folder_id: string | null;
}

export interface UploadUserDocumentDeps {
  allowedOrigins?: readonly string[];
  allowPublicOnUpload?: boolean;
  maxRequestBodyBytes?: number;
  maxFileSize?: number;
  generateId?: () => string;
  getCaller: (authHeader: string) => Promise<UploadUserDocumentCaller | null>;
  verifyFolderOwnership: (
    folderId: string,
    userId: string,
  ) => Promise<{ ok: boolean; found: boolean }>;
  uploadToStorage: (
    path: string,
    bytes: Uint8Array,
    contentType: string,
  ) => Promise<{ ok: boolean }>;
  removeFromStorage: (path: string) => Promise<{ ok: boolean }>;
  insertUserDocument: (
    row: UserDocumentInsertPayload,
  ) => Promise<{ ok: boolean; id?: string }>;
}

export function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value.trim());
}

export function normalizeAllowedOrigins(
  extraCsv?: string | null,
  baseOrigins: readonly string[] = DEFAULT_ALLOWED_ORIGINS,
): string[] {
  const result = new Set<string>();
  const addOrigin = (candidate: string) => {
    const trimmed = candidate.trim();
    if (!trimmed || trimmed === "*") return;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        result.add(parsed.origin);
      }
    } catch {
      // Ignore invalid origin entries (fail-closed)
    }
  };

  for (const origin of baseOrigins) addOrigin(origin);
  if (extraCsv) {
    for (const part of extraCsv.split(",")) addOrigin(part);
  }
  return Array.from(result);
}

export function isOriginAllowed(
  origin: string | null,
  allowedOrigins: readonly string[],
): boolean {
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    return allowedOrigins.includes(parsed.origin);
  } catch {
    return false;
  }
}

export function buildCorsHeaders(
  origin: string | null,
  allowedOrigins: readonly string[],
): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey, x-client-info",
    Vary: "Origin",
  };
  if (origin && isOriginAllowed(origin, allowedOrigins)) {
    headers["Access-Control-Allow-Origin"] = new URL(origin).origin;
  }
  return headers;
}

export function sanitizeDisplayFileName(rawName: unknown): string | null {
  if (typeof rawName !== "string") return null;
  let cleaned = "";
  for (const ch of rawName) {
    const code = ch.charCodeAt(0);
    if (code >= 0x20 && code !== 0x7f) cleaned += ch;
  }
  cleaned = cleaned.trim();
  if (!cleaned || cleaned.length > MAX_FILENAME_LENGTH) return null;
  if (cleaned.includes("/") || cleaned.includes("\\") || cleaned.includes("..")) {
    return null;
  }
  if (cleaned === "." || cleaned.startsWith(".")) return null;
  return cleaned;
}

export function sanitizeStorageFileName(displayName: string): string {
  const sanitized = displayName
    .replace(/\.\.+/g, ".")
    .replace(/[^a-zA-Z0-9._-]/g, "-")
    .replace(/^\.+/, "")
    .slice(0, 180);
  return sanitized || "document";
}

export function resolveCanonicalContentType(
  displayFileName: string,
  declaredContentType: unknown,
): { ok: true; contentType: string; extension: string } | { ok: false; error: string } {
  const dotIdx = displayFileName.lastIndexOf(".");
  if (dotIdx <= 0 || dotIdx === displayFileName.length - 1) {
    return { ok: false, error: "Extension de fichier requise" };
  }
  const ext = displayFileName.slice(dotIdx + 1).toLowerCase();
  const canonical = EXTENSION_TO_MIME[ext];
  if (!canonical) {
    return { ok: false, error: "Extension de fichier non autorisée" };
  }

  const normalizedDeclared = typeof declaredContentType === "string"
    ? declaredContentType.split(";")[0].trim().toLowerCase()
    : "";

  // Ne jamais faire confiance aveuglément au MIME navigateur :
  // s'il est fourni (hors octet-stream générique), il doit correspondre strictement à l'extension.
  if (
    normalizedDeclared &&
    normalizedDeclared !== "application/octet-stream" &&
    normalizedDeclared !== canonical
  ) {
    return {
      ok: false,
      error: "Le type MIME déclaré ne correspond pas à l'extension du fichier",
    };
  }

  return { ok: true, contentType: canonical, extension: ext };
}

export function decodeBase64Strict(
  b64: string,
  maxBase64Length = MAX_BASE64_LENGTH,
): { ok: true; bytes: Uint8Array } | { ok: false; status: number; error: string } {
  const comma = b64.indexOf(",");
  let raw = b64;
  if (b64.startsWith("data:")) {
    if (comma === -1) {
      return { ok: false, status: 400, error: "URL de données base64 invalide" };
    }
    const meta = b64.slice(5, comma).toLowerCase();
    if (!meta.endsWith(";base64")) {
      return { ok: false, status: 400, error: "Encodage base64 requis" };
    }
    raw = b64.slice(comma + 1);
  }
  raw = raw.trim();
  if (!raw) {
    return { ok: false, status: 400, error: "Fichier vide" };
  }
  if (raw.length > maxBase64Length) {
    return { ok: false, status: 413, error: "Fichier trop volumineux" };
  }
  if (raw.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(raw)) {
    return { ok: false, status: 400, error: "Base64 invalide" };
  }

  try {
    const binary = atob(raw);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { ok: true, bytes };
  } catch {
    return { ok: false, status: 400, error: "Base64 invalide" };
  }
}

function startsWithBytes(bytes: Uint8Array, signature: readonly number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false;
  for (let i = 0; i < signature.length; i++) {
    if (bytes[offset + i] !== signature[i]) return false;
  }
  return true;
}

function containsUtf16LeAscii(haystack: Uint8Array, asciiText: string): boolean {
  const needleLen = asciiText.length * 2;
  if (haystack.length < needleLen) return false;
  const firstByte = asciiText.charCodeAt(0);
  const limit = haystack.length - needleLen;
  for (let i = 0; i <= limit; i++) {
    if (haystack[i] !== firstByte || haystack[i + 1] !== 0x00) continue;
    let matched = true;
    for (let j = 1; j < asciiText.length; j++) {
      if (haystack[i + j * 2] !== asciiText.charCodeAt(j) || haystack[i + j * 2 + 1] !== 0x00) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
}

function validateOle2Document(
  bytes: Uint8Array,
  expectedKind: "doc" | "xls",
): { ok: boolean; error?: string } {
  // En-tête OLE2 Compound File Binary Format (CFBF)
  const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  if (bytes.length < 512 || !startsWithBytes(bytes, OLE2_MAGIC, 0)) {
    return { ok: false, error: "Signature OLE2 invalide pour un document Office historique" };
  }
  // Byte order little-endian standard CFBF à l'offset 0x1C..0x1D
  if (bytes[0x1c] !== 0xfe || bytes[0x1d] !== 0xff) {
    return { ok: false, error: "En-tête OLE2 corrompu ou non conforme" };
  }

  if (expectedKind === "doc") {
    if (!containsUtf16LeAscii(bytes, "WordDocument")) {
      return { ok: false, error: "Flux WordDocument absent du fichier .doc" };
    }
    return { ok: true };
  }

  if (
    !containsUtf16LeAscii(bytes, "Workbook") &&
    !containsUtf16LeAscii(bytes, "Book")
  ) {
    return { ok: false, error: "Flux Workbook absent du fichier .xls" };
  }
  return { ok: true };
}

function validateOoxmlArchive(
  bytes: Uint8Array,
  expectedKind: "docx" | "xlsx",
): { ok: boolean; error?: string } {
  // Local File Header ZIP : PK\x03\x04
  if (bytes.length < 22 || !startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04], 0)) {
    return { ok: false, error: "Signature ZIP/OOXML invalide" };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minEocdOffset = Math.max(0, bytes.length - 65_557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minEocdOffset; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      const commentLen = view.getUint16(i + 20, true);
      if (i + 22 + commentLen === bytes.length) {
        eocdOffset = i;
        break;
      }
    }
  }
  if (eocdOffset === -1) {
    return { ok: false, error: "Archive OOXML corrompue ou tronquée" };
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  if (
    totalEntries === 0 ||
    totalEntries > MAX_ZIP_ENTRIES ||
    cdOffset + cdSize > eocdOffset
  ) {
    return { ok: false, error: "Structure interne de l'archive OOXML invalide" };
  }

  const decoder = new TextDecoder("utf-8", { fatal: false });
  const entryNames = new Set<string>();
  let cursor = cdOffset;
  const cdEnd = cdOffset + cdSize;

  for (let entry = 0; entry < totalEntries; entry++) {
    if (cursor + 46 > cdEnd) {
      return { ok: false, error: "Répertoire central OOXML tronqué" };
    }
    if (!startsWithBytes(bytes, [0x50, 0x4b, 0x01, 0x02], cursor)) {
      return { ok: false, error: "Entrée du répertoire central OOXML invalide" };
    }
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const nextCursor = cursor + 46 + nameLen + extraLen + commentLen;
    if (nextCursor > cdEnd) {
      return { ok: false, error: "Entrée OOXML hors limites" };
    }

    const nameBytes = bytes.subarray(cursor + 46, cursor + 46 + nameLen);
    const entryName = decoder.decode(nameBytes);
    // Protection Zip Slip et noms anormaux
    if (
      !entryName ||
      entryName.startsWith("/") ||
      entryName.startsWith("\\") ||
      entryName.includes("\\") ||
      entryName.includes("\0") ||
      entryName.split("/").some((segment) => segment === "..")
    ) {
      return { ok: false, error: "Chemin interne non sécurisé dans l'archive OOXML" };
    }

    const lowered = entryName.toLowerCase();
    // Les formats avec macros (.docm/.xlsm) ne sont pas autorisés dans ce bucket.
    if (lowered.endsWith("/vbaproject.bin") || lowered === "vbaproject.bin") {
      return { ok: false, error: "Les documents contenant des macros VBA ne sont pas autorisés" };
    }
    entryNames.add(lowered);
    cursor = nextCursor;
  }

  if (!entryNames.has("[content_types].xml")) {
    return { ok: false, error: "Archive ZIP générique refusée : [Content_Types].xml absent" };
  }

  if (expectedKind === "docx") {
    if (!entryNames.has("word/document.xml")) {
      return { ok: false, error: "Le fichier n'est pas un document Word (.docx) valide" };
    }
    return { ok: true };
  }

  if (!entryNames.has("xl/workbook.xml")) {
    return { ok: false, error: "Le fichier n'est pas un classeur Excel (.xlsx) valide" };
  }
  return { ok: true };
}

function validatePlainText(bytes: Uint8Array): { ok: boolean; error?: string } {
  // Retirer un éventuel BOM UTF-8
  const payload = startsWithBytes(bytes, [0xef, 0xbb, 0xbf], 0)
    ? bytes.subarray(3)
    : bytes;

  if (payload.length === 0) {
    return { ok: false, error: "Fichier texte vide" };
  }

  for (let i = 0; i < payload.length; i++) {
    const b = payload[i];
    if (b === 0x00 || b === 0x7f) {
      return { ok: false, error: "Contenu binaire détecté dans un fichier texte" };
    }
    if (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0c && b !== 0x0d) {
      return { ok: false, error: "Caractères de contrôle binaires interdits dans un fichier texte" };
    }
  }

  let decoded: string;
  try {
    decoded = new TextDecoder("utf-8", { fatal: true }).decode(payload);
  } catch {
    return { ok: false, error: "Encodage UTF-8 invalide pour un fichier texte" };
  }

  const head = decoded.slice(0, 256).trimStart().toLowerCase();
  const forbiddenPrefixes = [
    "<!doctype",
    "<html",
    "<script",
    "<svg",
    "<?xml",
    "%pdf-",
  ];
  if (forbiddenPrefixes.some((prefix) => head.startsWith(prefix))) {
    return {
      ok: false,
      error: "Contenu actif ou balisé interdit dans un fichier texte brut",
    };
  }

  return { ok: true };
}

export function validateBinaryContent(
  bytes: Uint8Array,
  canonicalMime: string,
): { ok: boolean; error?: string } {
  if (bytes.length === 0) {
    return { ok: false, error: "Fichier vide" };
  }

  switch (canonicalMime) {
    case "application/pdf": {
      if (
        bytes.length >= 8 &&
        startsWithBytes(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d], 0) &&
        (bytes[5] === 0x31 || bytes[5] === 0x32) &&
        bytes[6] === 0x2e
      ) {
        return { ok: true };
      }
      return { ok: false, error: "Signature PDF invalide" };
    }
    case "image/jpeg": {
      if (
        bytes.length >= 16 &&
        startsWithBytes(bytes, [0xff, 0xd8, 0xff], 0) &&
        bytes[3] >= 0xc0
      ) {
        return { ok: true };
      }
      return { ok: false, error: "Signature JPEG invalide" };
    }
    case "image/png": {
      if (
        bytes.length >= 24 &&
        startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0) &&
        startsWithBytes(bytes, [0x49, 0x48, 0x44, 0x52], 12)
      ) {
        return { ok: true };
      }
      return { ok: false, error: "Signature PNG invalide" };
    }
    case "image/gif": {
      if (
        bytes.length >= 13 &&
        (startsWithBytes(bytes, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61], 0) ||
          startsWithBytes(bytes, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0))
      ) {
        return { ok: true };
      }
      return { ok: false, error: "Signature GIF invalide" };
    }
    case "image/webp": {
      const hasVp8 =
        startsWithBytes(bytes, [0x56, 0x50, 0x38, 0x20], 12) ||
        startsWithBytes(bytes, [0x56, 0x50, 0x38, 0x4c], 12) ||
        startsWithBytes(bytes, [0x56, 0x50, 0x38, 0x58], 12);
      if (
        bytes.length >= 20 &&
        startsWithBytes(bytes, [0x52, 0x49, 0x46, 0x46], 0) &&
        startsWithBytes(bytes, [0x57, 0x45, 0x42, 0x50], 8) &&
        hasVp8
      ) {
        return { ok: true };
      }
      return { ok: false, error: "Signature WebP invalide" };
    }
    case "application/msword":
      return validateOle2Document(bytes, "doc");
    case "application/vnd.ms-excel":
      return validateOle2Document(bytes, "xls");
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
      return validateOoxmlArchive(bytes, "docx");
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
      return validateOoxmlArchive(bytes, "xlsx");
    case "text/plain":
      return validatePlainText(bytes);
    default:
      return { ok: false, error: "Type de fichier non autorisé" };
  }
}

export async function readBoundedJsonBody(
  req: Request,
  maxBytes: number,
): Promise<
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; status: number; error: string }
> {
  // 1. Contrôle immédiat sur Content-Length AVANT lecture du flux
  const contentLengthHeader = req.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const parsedLength = Number(contentLengthHeader);
    if (!Number.isFinite(parsedLength) || parsedLength < 0) {
      return { ok: false, status: 400, error: "En-tête Content-Length invalide" };
    }
    if (parsedLength > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: "Corps de requête trop volumineux",
      };
    }
  }

  // 2. Lecture bornée par chunks (protège même en transfert chunked sans Content-Length)
  if (!req.body) {
    return { ok: false, status: 400, error: "Corps de requête manquant" };
  }

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        return {
          ok: false,
          status: 413,
          error: "Corps de requête trop volumineux",
        };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, error: "Impossible de lire le corps de requête" };
  }

  if (totalBytes === 0) {
    return { ok: false, status: 400, error: "Corps JSON vide" };
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let parsed: unknown;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(merged);
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, status: 400, error: "Corps JSON invalide" };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, status: 400, error: "Objet JSON attendu" };
  }

  return { ok: true, data: parsed as Record<string, unknown> };
}

export async function handleUploadUserDocument(
  req: Request,
  deps: UploadUserDocumentDeps,
): Promise<Response> {
  const allowedOrigins = deps.allowedOrigins ?? DEFAULT_ALLOWED_ORIGINS;
  const maxBodyBytes = deps.maxRequestBodyBytes ?? MAX_REQUEST_BODY_BYTES;
  const maxFileSize = deps.maxFileSize ?? MAX_FILE_SIZE;
  const allowPublicOnUpload = deps.allowPublicOnUpload ?? true;
  const generateId = deps.generateId ?? (() => crypto.randomUUID());

  const origin = req.headers.get("Origin");
  const corsHeaders = buildCorsHeaders(origin, allowedOrigins);

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  if (req.method === "OPTIONS") {
    if (origin && !isOriginAllowed(origin, allowedOrigins)) {
      return new Response("Forbidden", { status: 403, headers: corsHeaders });
    }
    return new Response("ok", { status: 200, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return json({ error: "Méthode non autorisée" }, 405);
  }

  if (origin && !isOriginAllowed(origin, allowedOrigins)) {
    return json({ error: "Origine non autorisée" }, 403);
  }

  try {
    // 1. Authentification stricte (fail-closed)
    const authHeader = req.headers.get("Authorization") ?? "";
    const user = await deps.getCaller(authHeader);
    if (!user || !isValidUuid(user.id)) {
      return json({ error: "Non authentifié" }, 401);
    }

    // 2. Contrôle de taille AVANT parsing JSON intégral
    const bodyResult = await readBoundedJsonBody(req, maxBodyBytes);
    if (!bodyResult.ok) {
      return json({ error: bodyResult.error }, bodyResult.status);
    }
    const body = bodyResult.data;

    // 3. Rejeter toute tentative d'injection de champs réservés serveur ou ambigus
    for (const key of Object.keys(body)) {
      if (FORBIDDEN_PAYLOAD_KEYS.has(key)) {
        return json({ error: `Paramètre non autorisé : ${key}` }, 400);
      }
    }

    const {
      fileBase64,
      fileName,
      contentType,
      title,
      description,
      isPublic,
      folderId,
    } = body;

    // 4. Validation stricte des métadonnées et de isPublic (jamais de publication involontaire)
    if (typeof fileBase64 !== "string" || typeof fileName !== "string") {
      return json({ error: "Fichier requis" }, 400);
    }

    const safeDisplayName = sanitizeDisplayFileName(fileName);
    if (!safeDisplayName) {
      return json({ error: "Nom de fichier invalide" }, 400);
    }

    if (typeof title !== "string" || !title.trim() || title.trim().length > MAX_TITLE_LENGTH) {
      return json({ error: "Titre requis ou trop long" }, 400);
    }

    if (description !== undefined && description !== null && typeof description !== "string") {
      return json({ error: "Description invalide" }, 400);
    }
    const safeDescription =
      typeof description === "string"
        ? description.trim().slice(0, MAX_DESCRIPTION_LENGTH) || null
        : null;

    if (isPublic !== undefined && typeof isPublic !== "boolean") {
      return json({ error: "Le paramètre isPublic doit être un booléen explicite" }, 400);
    }
    if (isPublic === true && !allowPublicOnUpload) {
      return json(
        { error: "La publication directe lors du dépôt est désactivée ; publiez explicitement après dépôt" },
        403,
      );
    }
    const safeIsPublic = isPublic === true;

    // 5. Validation de l'extension et cohérence avec le MIME déclaré
    const mimeResolution = resolveCanonicalContentType(safeDisplayName, contentType);
    if (!mimeResolution.ok) {
      return json({ error: mimeResolution.error }, 415);
    }
    const canonicalContentType = mimeResolution.contentType;

    // 6. Décodage Base64 borné et validation binaire réelle (signatures + structure)
    const maxB64ForLimit = Math.ceil(maxFileSize / 3) * 4 + 128;
    const decoded = decodeBase64Strict(fileBase64, maxB64ForLimit);
    if (!decoded.ok) {
      return json({ error: decoded.error }, decoded.status);
    }
    const bytes = decoded.bytes;
    if (bytes.byteLength === 0) {
      return json({ error: "Fichier vide" }, 400);
    }
    if (bytes.byteLength > maxFileSize) {
      return json({ error: "Le fichier dépasse la taille maximale autorisée (20 Mo)" }, 413);
    }

    const binaryCheck = validateBinaryContent(bytes, canonicalContentType);
    if (!binaryCheck.ok) {
      return json(
        { error: binaryCheck.error ?? "Le contenu du fichier ne correspond pas à son type déclaré" },
        415,
      );
    }

    // 7. Vérification stricte du dossier (UUID + appartenance exclusive au propriétaire)
    let safeFolderId: string | null = null;
    if (folderId !== undefined && folderId !== null && folderId !== "") {
      if (!isValidUuid(folderId)) {
        return json({ error: "Identifiant de dossier invalide" }, 400);
      }
      const folderCheck = await deps.verifyFolderOwnership(folderId.trim(), user.id);
      if (!folderCheck.ok) {
        return json({ error: "Impossible de vérifier le dossier" }, 500);
      }
      if (!folderCheck.found) {
        return json({ error: "Dossier introuvable ou non autorisé" }, 403);
      }
      safeFolderId = folderId.trim();
    }

    // 8. Génération d'un chemin Storage strictement préfixé par user.id (anti-IDOR)
    const safeStorageName = sanitizeStorageFileName(safeDisplayName);
    const path = `${user.id}/${generateId()}-${safeStorageName}`;
    if (!path.startsWith(`${user.id}/`) || path.includes("..")) {
      return json({ error: "Chemin de stockage invalide" }, 500);
    }

    // 9. Enregistrement Storage puis insertion SQL avec nettoyage garanti en cas d'échec
    const uploadRes = await deps.uploadToStorage(path, bytes, canonicalContentType);
    if (!uploadRes.ok) {
      return json({ error: "Échec de l'enregistrement du fichier" }, 502);
    }

    const insertRes = await deps.insertUserDocument({
      user_id: user.id,
      title: title.trim(),
      description: safeDescription,
      file_name: safeDisplayName,
      file_path: path,
      file_size: bytes.byteLength,
      file_type: canonicalContentType,
      is_public: safeIsPublic,
      folder_id: safeFolderId,
    });

    if (!insertRes.ok || !insertRes.id) {
      try {
        const cleanupRes = await deps.removeFromStorage(path);
        if (!cleanupRes.ok) {
          console.error("[upload-user-document] rollback storage remove failed for path:", path);
        }
      } catch (cleanupErr) {
        console.error("[upload-user-document] rollback storage remove threw:", cleanupErr);
      }
      return json({ error: "Erreur lors de l'enregistrement des métadonnées" }, 500);
    }

    return json({
      success: true,
      id: insertRes.id,
      path,
      file_type: canonicalContentType,
      is_public: safeIsPublic,
    });
  } catch (err) {
    console.error("[upload-user-document] unexpected error:", err);
    return json({ error: "Erreur interne du serveur" }, 500);
  }
}
