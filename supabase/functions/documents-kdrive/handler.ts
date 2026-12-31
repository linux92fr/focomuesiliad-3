export const ELEVATED_ROLES = [
  "admin",
  "representant",
  "gestionnaire_documents",
] as const;

export const MAX_UPLOAD_SIZE_BYTES = 50 * 1024 * 1024; // 50 MiB (compatible Postgres integer)
export const MAX_FILENAME_LENGTH = 255;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KDRIVE_ID_REGEX = /^[1-9]\d{0,19}$/;

export const ALLOWED_EXTENSION_MIMES: Readonly<Record<string, readonly string[]>> = {
  pdf: ["application/pdf"],
  doc: ["application/msword"],
  docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  xls: ["application/vnd.ms-excel"],
  xlsx: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  ppt: ["application/vnd.ms-powerpoint"],
  pptx: ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  odt: ["application/vnd.oasis.opendocument.text"],
  ods: ["application/vnd.oasis.opendocument.spreadsheet"],
  odp: ["application/vnd.oasis.opendocument.presentation"],
  rtf: ["application/rtf", "text/rtf"],
  txt: ["text/plain"],
  csv: ["text/csv", "text/plain", "application/vnd.ms-excel"],
  jpg: ["image/jpeg"],
  jpeg: ["image/jpeg"],
  png: ["image/png"],
  gif: ["image/gif"],
  webp: ["image/webp"],
};

export const ALLOWED_DOCUMENT_MIME_TYPES = new Set<string>(
  Object.values(ALLOWED_EXTENSION_MIMES).flat(),
);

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

export type DocumentRow = {
  id: string;
  file_path: string;
  uploaded_by: string | null;
  is_archived: boolean;
  storage_provider: string;
  file_name?: string | null;
  file_type?: string | null;
};

export type KdriveCaller = {
  id: string;
};

export interface KdriveDeps {
  driveId: string;
  directoryId: string;
  allowedOrigins?: readonly string[];
  getCaller: (authHeader: string) => Promise<KdriveCaller | null>;
  getUserRoles: (userId: string) => Promise<string[]>;
  loadDocument: (documentId: string) => Promise<DocumentRow | null>;
  uploadToKdrive: (
    file: File,
    safeName: string,
  ) => Promise<{ ok: boolean; fileId?: string }>;
  getTemporaryUrl: (fileId: string) => Promise<{ ok: boolean; url?: string }>;
  downloadFromKdrive: (
    fileId: string,
  ) => Promise<{ ok: boolean; bytes?: ArrayBuffer; contentLength?: number | null }>;
  deleteFromKdrive: (fileId: string) => Promise<{ ok: boolean }>;
  uploadToSupabaseStorage: (
    targetPath: string,
    bytes: ArrayBuffer,
    contentType: string,
  ) => Promise<{ ok: boolean }>;
  removeFromSupabaseStorage: (targetPath: string) => Promise<void>;
  updateDocumentMigrated: (
    documentId: string,
    targetPath: string,
    byteLength: number,
  ) => Promise<{ ok: boolean }>;
}

export function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value.trim());
}

export function isValidKdriveFileId(value: unknown): value is string {
  return typeof value === "string" && KDRIVE_ID_REGEX.test(value.trim());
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
  if (!origin) return true; // Non-browser / server-to-server requests (still auth-gated)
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

export function sanitizeUploadFileName(rawName: unknown): string | null {
  if (typeof rawName !== "string") return null;
  let cleaned = "";
  for (const ch of rawName) {
    const code = ch.charCodeAt(0);
    if (code >= 0x20 && code !== 0x7f) cleaned += ch;
  }
  cleaned = cleaned.trim();
  if (!cleaned) return null;

  // Reject path separators or traversal sequences explicitly
  if (cleaned.includes("/") || cleaned.includes("\\") || cleaned.includes("..")) {
    return null;
  }
  if (cleaned === "." || cleaned.startsWith(".")) return null;
  if (cleaned.length > MAX_FILENAME_LENGTH) return null;

  return cleaned;
}

export function sanitizeStorageSegment(rawName: string, fallback: string): string {
  const base = rawName.split(/[\\/]/).pop() ?? "";
  const cleaned = base
    .replace(/\.\.+/g, ".")
    .replace(/[^a-zA-Z0-9._-]/g, "-")
    .replace(/^\.+/, "")
    .slice(0, 180);
  return cleaned || fallback;
}

export interface FileValidationResult {
  ok: boolean;
  safeName?: string;
  extension?: string;
  status?: number;
  error?: string;
}

export function validateUploadFile(file: {
  name: string;
  size: number;
  type: string;
}): FileValidationResult {
  const safeName = sanitizeUploadFileName(file.name);
  if (!safeName) {
    return { ok: false, status: 400, error: "Nom de fichier invalide" };
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, status: 400, error: "Fichier vide" };
  }
  if (file.size > MAX_UPLOAD_SIZE_BYTES) {
    return {
      ok: false,
      status: 413,
      error: "Le fichier dépasse la taille maximale autorisée (50 Mo)",
    };
  }

  const dotIdx = safeName.lastIndexOf(".");
  if (dotIdx <= 0 || dotIdx === safeName.length - 1) {
    return { ok: false, status: 415, error: "Extension de fichier requise" };
  }
  const ext = safeName.slice(dotIdx + 1).toLowerCase();
  const allowedMimes = ALLOWED_EXTENSION_MIMES[ext];
  if (!allowedMimes) {
    return { ok: false, status: 415, error: "Type de fichier non autorisé" };
  }

  const normalizedMime = (file.type || "").split(";")[0].trim().toLowerCase();
  if (
    normalizedMime &&
    normalizedMime !== "application/octet-stream" &&
    !allowedMimes.includes(normalizedMime)
  ) {
    return {
      ok: false,
      status: 415,
      error: "Le type MIME ne correspond pas à l'extension du fichier",
    };
  }

  return { ok: true, safeName, extension: ext };
}

function hasElevatedRole(roles: readonly string[]): boolean {
  return roles.some((role) =>
    (ELEVATED_ROLES as readonly string[]).includes(role)
  );
}

async function canManageOrOwn(
  deps: KdriveDeps,
  userId: string | null,
  uploadedBy: string | null,
): Promise<boolean> {
  if (!userId) return false;
  if (uploadedBy && uploadedBy === userId) return true;
  const roles = await deps.getUserRoles(userId);
  return hasElevatedRole(roles);
}

async function parseJsonObject(
  req: Request,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false }> {
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return { ok: false };
  }
}

export async function handleKdriveRequest(
  req: Request,
  deps: KdriveDeps,
): Promise<Response> {
  const allowedOrigins = deps.allowedOrigins ?? DEFAULT_ALLOWED_ORIGINS;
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

  if (!isValidKdriveFileId(deps.driveId) || !isValidKdriveFileId(deps.directoryId)) {
    return json({ error: "Service kDrive non configuré" }, 503);
  }

  const url = new URL(req.url);
  const action = url.searchParams.get("action");
  const authHeader = req.headers.get("Authorization") ?? "";

  try {
    if (action === "upload") {
      const user = await deps.getCaller(authHeader);
      if (!user) return json({ error: "Non authentifié" }, 401);

      const roles = await deps.getUserRoles(user.id);
      if (!hasElevatedRole(roles)) {
        return json({ error: "Accès réservé aux gestionnaires de documents" }, 403);
      }

      let form: FormData;
      try {
        form = await req.formData();
      } catch {
        return json({ error: "Formulaire multipart invalide" }, 400);
      }

      const file = form.get("file");
      if (!(file instanceof File)) {
        return json({ error: "Fichier requis" }, 400);
      }

      const validation = validateUploadFile(file);
      if (!validation.ok || !validation.safeName) {
        return json(
          { error: validation.error ?? "Fichier invalide" },
          validation.status ?? 400,
        );
      }

      const uploaded = await deps.uploadToKdrive(file, validation.safeName);
      if (!uploaded.ok || !isValidKdriveFileId(uploaded.fileId)) {
        return json({ error: "Échec de l'upload vers kDrive" }, 502);
      }

      return json({ path: uploaded.fileId, size: file.size });
    }

    if (action === "download") {
      const parsed = await parseJsonObject(req);
      if (!parsed.ok) return json({ error: "Corps JSON invalide" }, 400);

      const documentId = parsed.data.documentId;
      if (!isValidUuid(documentId)) {
        return json({ error: "documentId invalide" }, 400);
      }

      const doc = await deps.loadDocument(documentId.trim());
      if (
        !doc ||
        doc.storage_provider !== "kdrive" ||
        !isValidKdriveFileId(doc.file_path)
      ) {
        return json({ error: "Document introuvable" }, 404);
      }

      if (doc.is_archived) {
        const user = await deps.getCaller(authHeader);
        if (!user) return json({ error: "Non authentifié" }, 401);
        const authorized = await canManageOrOwn(deps, user.id, doc.uploaded_by);
        if (!authorized) return json({ error: "Accès refusé" }, 403);
      }

      const temp = await deps.getTemporaryUrl(doc.file_path.trim());
      if (!temp.ok || !temp.url) {
        return json({ error: "Fichier introuvable sur kDrive" }, 502);
      }
      return json({ url: temp.url });
    }

    if (action === "weburl") {
      const parsed = await parseJsonObject(req);
      if (!parsed.ok) return json({ error: "Corps JSON invalide" }, 400);

      const documentId = parsed.data.documentId;
      if (!isValidUuid(documentId)) {
        return json({ error: "documentId invalide" }, 400);
      }

      const doc = await deps.loadDocument(documentId.trim());
      if (
        !doc ||
        doc.storage_provider !== "kdrive" ||
        !isValidKdriveFileId(doc.file_path)
      ) {
        return json({ error: "Document introuvable" }, 404);
      }

      if (doc.is_archived) {
        const user = await deps.getCaller(authHeader);
        if (!user) return json({ error: "Non authentifié" }, 401);
        const authorized = await canManageOrOwn(deps, user.id, doc.uploaded_by);
        if (!authorized) return json({ error: "Accès refusé" }, 403);
      }

      return json({
        url: `https://drive.infomaniak.com/app/drive/${deps.driveId.trim()}/files/${doc.file_path.trim()}`,
      });
    }

    if (action === "migrate") {
      const user = await deps.getCaller(authHeader);
      if (!user) return json({ error: "Non authentifié" }, 401);

      const parsed = await parseJsonObject(req);
      if (!parsed.ok) return json({ error: "Corps JSON invalide" }, 400);

      const documentId = parsed.data.documentId;
      if (!isValidUuid(documentId)) {
        return json({ error: "documentId invalide" }, 400);
      }

      const doc = await deps.loadDocument(documentId.trim());
      if (
        !doc ||
        doc.storage_provider !== "kdrive" ||
        !isValidKdriveFileId(doc.file_path)
      ) {
        return json({ error: "Document introuvable" }, 404);
      }

      const authorized = await canManageOrOwn(deps, user.id, doc.uploaded_by);
      if (!authorized) return json({ error: "Accès refusé" }, 403);

      const dl = await deps.downloadFromKdrive(doc.file_path.trim());
      if (!dl.ok || !dl.bytes) {
        return json({ error: "Échec du téléchargement kDrive" }, 502);
      }
      if (
        (typeof dl.contentLength === "number" && dl.contentLength > MAX_UPLOAD_SIZE_BYTES) ||
        dl.bytes.byteLength > MAX_UPLOAD_SIZE_BYTES
      ) {
        return json(
          { error: "Le fichier dépasse la taille maximale autorisée (50 Mo)" },
          413,
        );
      }
      if (dl.bytes.byteLength === 0) {
        return json({ error: "Fichier vide sur kDrive" }, 400);
      }

      const safeFileName = sanitizeStorageSegment(
        String(doc.file_name ?? `${doc.id}.bin`),
        `${doc.id}.bin`,
      );
      const targetPath = `migrated/${doc.id}/${safeFileName}`;
      const rawType = (doc.file_type || "").split(";")[0].trim().toLowerCase();
      const safeContentType = ALLOWED_DOCUMENT_MIME_TYPES.has(rawType)
        ? rawType
        : "application/octet-stream";

      const uploaded = await deps.uploadToSupabaseStorage(
        targetPath,
        dl.bytes,
        safeContentType,
      );
      if (!uploaded.ok) {
        return json(
          { error: "Échec de l'enregistrement dans Supabase Storage" },
          500,
        );
      }

      const updated = await deps.updateDocumentMigrated(
        doc.id,
        targetPath,
        dl.bytes.byteLength,
      );
      if (!updated.ok) {
        await deps.removeFromSupabaseStorage(targetPath);
        return json(
          { error: "Fichier enregistré mais fiche non mise à jour" },
          500,
        );
      }

      return json({
        success: true,
        path: targetPath,
        size: dl.bytes.byteLength,
      });
    }

    if (action === "delete") {
      const user = await deps.getCaller(authHeader);
      if (!user) return json({ error: "Non authentifié" }, 401);

      const parsed = await parseJsonObject(req);
      if (!parsed.ok) return json({ error: "Corps JSON invalide" }, 400);

      const documentId = parsed.data.documentId;
      if (!isValidUuid(documentId)) {
        return json({ error: "documentId invalide" }, 400);
      }

      const doc = await deps.loadDocument(documentId.trim());
      if (
        !doc ||
        doc.storage_provider !== "kdrive" ||
        !isValidKdriveFileId(doc.file_path)
      ) {
        return json({ error: "Document introuvable" }, 404);
      }

      const authorized = await canManageOrOwn(deps, user.id, doc.uploaded_by);
      if (!authorized) return json({ error: "Accès refusé" }, 403);

      // SEC-C01 : ne jamais accepter un identifiant de fichier arbitraire du client.
      // Si un client historique (ex. FOCOM2) transmet `path`, rejeter toute divergence
      // pour bloquer les attaques IDOR et éviter de supprimer le nouveau fichier lors
      // d'un remplacement.
      const canonicalFileId = doc.file_path.trim();
      if (parsed.data.path !== undefined) {
        if (
          typeof parsed.data.path !== "string" ||
          parsed.data.path.trim() !== canonicalFileId
        ) {
          return json(
            { error: "Chemin de fichier incohérent avec la fiche documentaire" },
            400,
          );
        }
      }

      const deleted = await deps.deleteFromKdrive(canonicalFileId);
      if (!deleted.ok) {
        return json({ error: "Échec de la suppression sur kDrive" }, 502);
      }

      return json({ success: true });
    }

    return json({ error: "Action inconnue" }, 400);
  } catch (err) {
    console.error("[documents-kdrive] unexpected error:", err);
    return json({ error: "Erreur interne du serveur" }, 500);
  }
}
