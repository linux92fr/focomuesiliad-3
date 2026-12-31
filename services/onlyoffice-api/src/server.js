import crypto from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import cors from "cors";
import "dotenv/config";
import express from "express";
import jwt from "jsonwebtoken";

const PORT = Number(process.env.PORT || 3001);
const PUBLIC_API_URL = requiredEnv("PUBLIC_API_URL").replace(/\/+$/, "");
const ONLYOFFICE_URL = requiredEnv("ONLYOFFICE_URL").replace(/\/+$/, "");
const ONLYOFFICE_ORIGIN = new URL(ONLYOFFICE_URL).origin;
const ONLYOFFICE_PROTOCOL = new URL(ONLYOFFICE_URL).protocol;
const ONLYOFFICE_JWT_SECRET = requiredEnv("ONLYOFFICE_JWT_SECRET");
// SEC-E12 : Séparation cryptographique entre JWT invité et JWT callback/éditeur ONLYOFFICE.
const ONLYOFFICE_GUEST_JWT_SECRET =
  process.env.ONLYOFFICE_GUEST_JWT_SECRET?.trim() ||
  crypto
    .createHmac("sha256", ONLYOFFICE_JWT_SECRET)
    .update("focom-onlyoffice-guest-session-v1")
    .digest("hex");
const GUEST_JWT_ISSUER = "focom-onlyoffice-api";
const GUEST_JWT_AUDIENCE = "onlyoffice-guest-session";
const GUEST_SESSION_TTL = process.env.ONLYOFFICE_GUEST_SESSION_TTL?.trim() || "4h";
const SUPABASE_URL = requiredEnv("SUPABASE_URL").replace(/\/+$/, "");
const SUPABASE_ANON_KEY = requiredEnv("SUPABASE_ANON_KEY");
const SUPABASE_SERVICE_ROLE_KEY = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
const DOCUMENTS_BUCKET = process.env.DOCUMENTS_BUCKET || "documents";
const MAX_CALLBACK_DOCUMENT_BYTES = 50 * 1024 * 1024; // 50 MiB

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GUEST_CODE_REGEX = /^[A-Z0-9]{4,16}$/;

const ALLOWED_ORIGINS = (process.env.CORS_ORIGINS || "https://focomues-iliad.fr")
  .split(",")
  .map((origin) => origin.trim())
  .filter((origin) => origin && origin !== "*")
  .flatMap((origin) => {
    try {
      const parsed = new URL(origin);
      return parsed.protocol === "https:" || parsed.protocol === "http:" ? [parsed.origin] : [];
    } catch {
      return [];
    }
  });

const GUEST_CAN_EDIT =
  (process.env.ONLYOFFICE_GUEST_CAN_EDIT || "true").trim().toLowerCase() !== "false";

const GUEST_ALLOWED_CATEGORY_IDS = (process.env.ONLYOFFICE_GUEST_ALLOWED_CATEGORIES || "")
  .split(",")
  .map((id) => id.trim())
  .filter((id) => UUID_REGEX.test(id));

// Permissions des invités (accès par code nominatif) :
// par défaut parité d'édition sur les documents Supabase non archivés pour préserver
// les parcours FOCOM2/FOCOM3 ; lecture seule activable via ONLYOFFICE_GUEST_CAN_EDIT=false.
const GUEST_PERMISSIONS = {
  can_view: true,
  can_edit: GUEST_CAN_EDIT,
  can_download: true,
  can_print: false,
  can_comment: GUEST_CAN_EDIT,
  can_review: GUEST_CAN_EDIT,
};

const FORBIDDEN_CALLBACK_CONTENT_TYPES = new Set([
  "text/html",
  "image/svg+xml",
  "application/javascript",
  "text/javascript",
]);

function normalizeGuestName(value) {
  return String(value ?? "").toLowerCase().replace(/\s+/g, " ").trim();
}

function isValidUuid(value) {
  return typeof value === "string" && UUID_REGEX.test(value.trim());
}

function isSafeStoragePath(filePath) {
  if (typeof filePath !== "string") return false;
  const trimmed = filePath.trim();
  if (!trimmed || trimmed.length > 500) return false;
  if (trimmed.startsWith("/") || trimmed.endsWith("/") || trimmed.includes("\\")) return false;
  return trimmed
    .split("/")
    .every((segment) => segment.length > 0 && segment !== "." && segment !== ".." && !segment.includes(".."));
}

function extractClientIp(request) {
  const cfIp = String(request.headers["cf-connecting-ip"] || "").trim();
  if (cfIp) return cfIp;
  const realIp = String(request.headers["x-real-ip"] || "").trim();
  if (realIp) return realIp;
  return String(request.ip || request.socket?.remoteAddress || "unknown");
}

function createRateLimiter({ maxFailures = 10, windowMs = 15 * 60 * 1000 } = {}) {
  const failures = new Map();
  const prune = (key, now) => {
    const cutoff = now - windowMs;
    const kept = (failures.get(key) || []).filter((ts) => ts > cutoff);
    if (kept.length === 0) failures.delete(key);
    else failures.set(key, kept);
    return kept;
  };
  return {
    check(key) {
      const now = Date.now();
      const kept = prune(key, now);
      if (kept.length >= maxFailures) {
        const retryAfterSeconds = Math.max(1, Math.ceil(((kept[0] || now) + windowMs - now) / 1000));
        return { allowed: false, retryAfterSeconds };
      }
      return { allowed: true, retryAfterSeconds: 0 };
    },
    recordFailure(key) {
      const now = Date.now();
      const kept = prune(key, now);
      kept.push(now);
      failures.set(key, kept);
    },
    recordSuccess(key) {
      failures.delete(key);
    },
    reset() {
      failures.clear();
    },
  };
}

const guestSessionRateLimiter = createRateLimiter();

function decodeBearerPayload(token) {
  try {
    const decoded = jwt.decode(token);
    return decoded && typeof decoded === "object" ? decoded : null;
  } catch {
    return null;
  }
}

function verifyGuestToken(token) {
  let verified;
  try {
    verified = jwt.verify(token, ONLYOFFICE_GUEST_JWT_SECRET, {
      algorithms: ["HS256"],
      issuer: GUEST_JWT_ISSUER,
      audience: GUEST_JWT_AUDIENCE,
    });
  } catch {
    throw new HttpError(401, "Session invitée invalide.");
  }
  if (
    !verified ||
    typeof verified !== "object" ||
    verified.kind !== "guest" ||
    typeof verified.name !== "string" ||
    !verified.name.trim() ||
    !isValidUuid(String(verified.codeId || ""))
  ) {
    throw new HttpError(401, "Session invitée invalide.");
  }
  return verified;
}

function signGuestToken(codeId, name) {
  return jwt.sign({ kind: "guest", codeId, name }, ONLYOFFICE_GUEST_JWT_SECRET, {
    algorithm: "HS256",
    issuer: GUEST_JWT_ISSUER,
    audience: GUEST_JWT_AUDIENCE,
    expiresIn: GUEST_SESSION_TTL,
  });
}

function assertSafeCallbackUrl(rawUrl, expectedBaseUrl = ONLYOFFICE_URL) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    throw new HttpError(400, "URL du document modifié manquante.");
  }
  let parsed;
  let expected;
  try {
    parsed = new URL(rawUrl);
    expected = new URL(expectedBaseUrl);
  } catch {
    throw new HttpError(400, "URL de callback ONLYOFFICE invalide.");
  }

  if (parsed.username || parsed.password) {
    throw new HttpError(403, "URL de callback ONLYOFFICE non autorisée.");
  }
  if (parsed.protocol !== expected.protocol || parsed.origin !== expected.origin) {
    throw new HttpError(403, "Origine de l'URL de callback ONLYOFFICE non autorisée.");
  }
  return parsed.toString();
}

async function readBoundedResponseBytes(response, maxBytes = MAX_CALLBACK_DOCUMENT_BYTES) {
  const clHeader = response.headers.get("content-length");
  if (clHeader !== null) {
    const cl = Number(clHeader);
    if (Number.isFinite(cl) && cl > maxBytes) {
      await response.body?.cancel().catch(() => {});
      throw new HttpError(413, "Le document modifié dépasse la taille maximale autorisée.");
    }
  }
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > maxBytes) {
      throw new HttpError(413, "Le document modifié dépasse la taille maximale autorisée.");
    }
    return bytes;
  }

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new HttpError(413, "Le document modifié dépasse la taille maximale autorisée.");
    }
    chunks.push(value);
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

const EDITOR_TYPES = {
  doc: "word",
  docm: "word",
  docx: "word",
  dot: "word",
  dotm: "word",
  dotx: "word",
  odt: "word",
  ott: "word",
  rtf: "word",
  txt: "word",
  csv: "cell",
  ods: "cell",
  ots: "cell",
  xls: "cell",
  xlsm: "cell",
  xlsx: "cell",
  xlt: "cell",
  xltm: "cell",
  xltx: "cell",
  odp: "slide",
  otp: "slide",
  pot: "slide",
  potm: "slide",
  potx: "slide",
  pps: "slide",
  ppsm: "slide",
  ppsx: "slide",
  ppt: "slide",
  pptm: "slide",
  pptx: "slide",
  pdf: "pdf",
};

class HttpError extends Error {
  constructor(status, message, retryAfterSeconds) {
    super(message);
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function requiredEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Variable d'environnement manquante : ${name}`);
  return value;
}

function bearerToken(request) {
  const match = String(request.headers.authorization || "").match(/^Bearer\s+(.+)$/i);
  if (!match) throw new HttpError(401, "Session Supabase requise.");
  return match[1];
}

function supabaseHeaders(token, extra = {}) {
  return {
    apikey: SUPABASE_ANON_KEY,
    authorization: `Bearer ${token}`,
    ...extra,
  };
}

async function serviceRoleRows(table, query) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, {
    headers: {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new HttpError(503, "Impossible de charger les autorisations ONLYOFFICE.");
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new HttpError(503, "Réponse d'autorisations ONLYOFFICE invalide.");
  return rows;
}

async function resolveOnlyOfficePermissions(userId) {
  const [roleRows, userRows, assignedRoles] = await Promise.all([
    serviceRoleRows("onlyoffice_role_permissions", "select=role,can_view,can_edit,can_download,can_print,can_comment,can_review"),
    serviceRoleRows("onlyoffice_user_permissions", `select=can_view,can_edit,can_download,can_print,can_comment,can_review&user_id=eq.${encodeURIComponent(userId)}`),
    serviceRoleRows("user_roles", `select=role&user_id=eq.${encodeURIComponent(userId)}`),
  ]);

  const roles = assignedRoles.map((row) => row.role);
  if (roles.includes("admin")) {
    return { can_view: true, can_edit: true, can_download: true, can_print: true, can_comment: true, can_review: true };
  }

  const rolePermissions = roleRows.filter((row) => roles.includes(row.role));
  const fields = ["can_view", "can_edit", "can_download", "can_print", "can_comment", "can_review"];
  const resolved = Object.fromEntries(fields.map((field) => [
    field,
    rolePermissions.some((row) => row[field] === true),
  ]));
  const override = userRows[0];
  if (override) {
    for (const field of fields) {
      if (typeof override[field] === "boolean") resolved[field] = override[field];
    }
  }
  if (resolved.can_edit) resolved.can_view = true;
  if (!resolved.can_view) resolved.can_edit = false;
  return resolved;
}

async function requireEditorUser(request) {
  const token = bearerToken(request);
  const bearerPayload = decodeBearerPayload(token);
  if (bearerPayload && bearerPayload.kind === "guest") {
    const guest = verifyGuestToken(token);
    return {
      token: null,
      guest,
      user: { id: `guest-${guest.codeId}`, user_metadata: { display_name: guest.name } },
      permissions: GUEST_PERMISSIONS,
    };
  }
  const userResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      authorization: `Bearer ${token}`,
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!userResponse.ok) throw new HttpError(401, "Session Supabase invalide.");

  const user = await userResponse.json();
  if (!isValidUuid(user?.id)) throw new HttpError(401, "Session Supabase invalide.");
  const permissions = await resolveOnlyOfficePermissions(user.id);
  if (!permissions.can_view) throw new HttpError(403, "Vous n'êtes pas autorisé à consulter ce document.");
  return { token, user, permissions };
}

async function loadDocument(documentId, token) {
  const response = await fetch(
    `${SUPABASE_URL}/rest/v1/documents?id=eq.${encodeURIComponent(documentId)}&select=id,file_name,file_path,file_type,file_size,storage_provider,is_archived,category_id,updated_at`,
    { headers: supabaseHeaders(token), signal: AbortSignal.timeout(15_000) },
  );
  if (!response.ok) throw new HttpError(500, "Impossible de charger les informations du document.");
  const rows = await response.json();
  if (!Array.isArray(rows) || rows.length !== 1) throw new HttpError(404, "Document introuvable.");
  if (rows[0].storage_provider !== "supabase") {
    throw new HttpError(400, "Ce document doit être modifié dans son stockage d'origine.");
  }
  if (!isSafeStoragePath(rows[0].file_path)) {
    throw new HttpError(500, "Chemin de document invalide.");
  }
  return rows[0];
}

async function validateGuestCode(guest) {
  const rows = await serviceRoleRows(
    "document_access_codes",
    `select=id,full_name,revoked_at&id=eq.${encodeURIComponent(guest.codeId)}`,
  );
  const invite = rows[0];
  if (!invite || invite.revoked_at || normalizeGuestName(invite.full_name) !== normalizeGuestName(guest.name)) {
    throw new HttpError(403, "Le code d'accès a été révoqué ou n'est plus valide.");
  }
}

async function loadGuestDocument(documentId) {
  const response = await fetch(
    `${SUPABASE_URL}/rest/v1/documents?id=eq.${encodeURIComponent(documentId)}&is_archived=eq.false&storage_provider=eq.supabase&select=id,file_name,file_path,file_type,file_size,storage_provider,is_archived,category_id,updated_at`,
    {
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      },
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!response.ok) throw new HttpError(503, "Impossible de vérifier l'accès au document.");
  const rows = await response.json();
  if (!Array.isArray(rows) || rows.length !== 1) {
    throw new HttpError(404, "Document introuvable ou non accessible avec un code invité.");
  }
  const doc = rows[0];
  if (doc.is_archived === true || doc.storage_provider !== "supabase" || !isSafeStoragePath(doc.file_path)) {
    throw new HttpError(404, "Document introuvable ou non accessible avec un code invité.");
  }
  if (
    GUEST_ALLOWED_CATEGORY_IDS.length > 0 &&
    !GUEST_ALLOWED_CATEGORY_IDS.includes(String(doc.category_id || ""))
  ) {
    throw new HttpError(403, "Ce document n'est pas accessible avec un code invité.");
  }
  return doc;
}

function fileExtension(fileName) {
  return path.extname(fileName || "").slice(1).toLowerCase();
}

function documentVersionKey(document) {
  const version = crypto
    .createHash("sha256")
    .update(`${document.file_path}:${document.updated_at || ""}:${document.file_size || 0}`)
    .digest("hex")
    .slice(0, 24);
  return `doc-${document.id}-${version}`;
}

function encodeStoragePath(filePath) {
  return filePath.split("/").map(encodeURIComponent).join("/");
}

async function createSignedSourceUrl(filePath) {
  const response = await fetch(
    `${SUPABASE_URL}/storage/v1/object/sign/${encodeURIComponent(DOCUMENTS_BUCKET)}/${encodeStoragePath(filePath)}`,
    {
      method: "POST",
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ expiresIn: 3600 }),
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!response.ok) throw new HttpError(500, "Impossible de générer le lien temporaire du document.");
  const data = await response.json();
  return `${SUPABASE_URL}/storage/v1${data.signedURL}`;
}

async function saveDocumentToSupabase(document, bytes, contentType) {
  const uploadResponse = await fetch(
    `${SUPABASE_URL}/storage/v1/object/${encodeURIComponent(DOCUMENTS_BUCKET)}/${encodeStoragePath(document.file_path)}`,
    {
      method: "POST",
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        "content-type": contentType,
        "x-upsert": "true",
      },
      body: bytes,
      signal: AbortSignal.timeout(30_000),
    },
  );
  if (!uploadResponse.ok) throw new Error("Impossible d'enregistrer le document dans Supabase Storage.");

  const updateResponse = await fetch(
    `${SUPABASE_URL}/rest/v1/documents?id=eq.${encodeURIComponent(document.id)}`,
    {
      method: "PATCH",
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        "content-type": "application/json",
        prefer: "return=minimal",
      },
      body: JSON.stringify({
        file_size: bytes.byteLength,
        updated_at: new Date().toISOString(),
      }),
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!updateResponse.ok) throw new Error("Le fichier est enregistré, mais sa fiche n'a pas pu être mise à jour.");
}

function verifyCallbackToken(token) {
  if (!token || typeof token !== "string") {
    throw new HttpError(401, "Jeton de callback ONLYOFFICE manquant.");
  }
  let verified;
  try {
    verified = jwt.verify(token, ONLYOFFICE_JWT_SECRET, {
      algorithms: ["HS256"],
    });
  } catch {
    throw new HttpError(401, "Jeton de callback ONLYOFFICE invalide.");
  }
  if (!verified || typeof verified !== "object") {
    throw new HttpError(401, "Jeton de callback ONLYOFFICE invalide.");
  }
  // Refuse explicitement tout jeton de session invité rejoué en callback
  if (verified.kind === "guest" || verified.aud === GUEST_JWT_AUDIENCE) {
    throw new HttpError(401, "Jeton de callback ONLYOFFICE invalide.");
  }
  const payload = verified.payload && typeof verified.payload === "object"
    ? verified.payload
    : verified;
  if (payload.kind === "guest") {
    throw new HttpError(401, "Jeton de callback ONLYOFFICE invalide.");
  }
  return payload;
}

const app = express();
app.disable("x-powered-by");
app.use((_request, response, next) => {
  response.setHeader("Vary", "Origin");
  next();
});
app.use(cors({
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    try {
      const normalized = new URL(origin).origin;
      if (ALLOWED_ORIGINS.includes(normalized)) return callback(null, true);
    } catch {
      // Origin invalide
    }
    callback(new HttpError(403, "Origine non autorisée."));
  },
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: ["authorization", "content-type"],
  maxAge: 86400,
}));
app.use(express.json({ limit: "256kb" }));

app.get("/api/onlyoffice/health", async (_request, response) => {
  try {
    const upstream = await fetch(`${ONLYOFFICE_URL}/healthcheck`, {
      signal: AbortSignal.timeout(5000),
    });
    response.status(upstream.ok ? 200 : 502).json({
      ok: upstream.ok,
      onlyoffice: upstream.ok,
    });
  } catch {
    response.status(502).json({ ok: false, onlyoffice: false });
  }
});

app.post("/api/onlyoffice/guest-session", async (request, response, next) => {
  try {
    const clientIp = extractClientIp(request);
    const limit = guestSessionRateLimiter.check(clientIp);
    if (!limit.allowed) {
      response.setHeader("Retry-After", String(limit.retryAfterSeconds));
      throw new HttpError(
        429,
        "Trop de tentatives de code d'accès. Réessayez plus tard.",
        limit.retryAfterSeconds,
      );
    }

    const code = String(request.body?.code ?? "").trim().toUpperCase();
    const name = String(request.body?.name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (!GUEST_CODE_REGEX.test(code)) {
      guestSessionRateLimiter.recordFailure(clientIp);
      throw new HttpError(400, "Code d'accès invalide.");
    }
    if (name.length < 2) {
      guestSessionRateLimiter.recordFailure(clientIp);
      throw new HttpError(400, "Merci d'indiquer votre nom complet.");
    }

    const rows = await serviceRoleRows(
      "document_access_codes",
      `select=id,code,full_name,revoked_at&code=eq.${encodeURIComponent(code)}`,
    );
    const invite = rows[0];
    const genericDenied = "Code d'accès invalide, révoqué ou nom non correspondant.";
    if (!invite || invite.revoked_at) {
      guestSessionRateLimiter.recordFailure(clientIp);
      throw new HttpError(403, genericDenied);
    }

    let boundName = invite.full_name;
    if (boundName) {
      if (normalizeGuestName(boundName) !== normalizeGuestName(name)) {
        guestSessionRateLimiter.recordFailure(clientIp);
        throw new HttpError(403, genericDenied);
      }
    } else {
      // Fixation atomique conditionnelle (`full_name=is.null`) contre la course TOCTOU
      const bindResponse = await fetch(
        `${SUPABASE_URL}/rest/v1/document_access_codes?id=eq.${encodeURIComponent(invite.id)}&full_name=is.null`,
        {
          method: "PATCH",
          headers: {
            apikey: SUPABASE_SERVICE_ROLE_KEY,
            authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
            "content-type": "application/json",
            prefer: "return=representation",
          },
          body: JSON.stringify({ full_name: name }),
          signal: AbortSignal.timeout(15_000),
        },
      );
      if (!bindResponse.ok) throw new HttpError(500, "Impossible d'enregistrer votre nom.");
      const updatedRows = await bindResponse.json().catch(() => []);
      if (Array.isArray(updatedRows) && updatedRows.length === 1) {
        boundName = updatedRows[0].full_name || name;
      } else {
        const refreshed = await serviceRoleRows(
          "document_access_codes",
          `select=full_name,revoked_at&id=eq.${encodeURIComponent(invite.id)}`,
        );
        if (
          !refreshed[0] ||
          refreshed[0].revoked_at ||
          normalizeGuestName(refreshed[0].full_name) !== normalizeGuestName(name)
        ) {
          guestSessionRateLimiter.recordFailure(clientIp);
          throw new HttpError(403, genericDenied);
        }
        boundName = refreshed[0].full_name;
      }
    }

    void fetch(`${SUPABASE_URL}/rest/v1/document_access_codes?id=eq.${encodeURIComponent(invite.id)}`, {
      method: "PATCH",
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        "content-type": "application/json",
        prefer: "return=minimal",
      },
      body: JSON.stringify({ last_used_at: new Date().toISOString() }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {});

    guestSessionRateLimiter.recordSuccess(clientIp);
    response.json({ token: signGuestToken(invite.id, boundName), name: boundName });
  } catch (error) {
    next(error);
  }
});

app.post("/api/onlyoffice/config", async (request, response, next) => {
  try {
    const { token, user, permissions, guest } = await requireEditorUser(request);
    const documentId = String(request.body?.documentId || "").trim();
    const requestedMode = request.body?.mode === "view" ? "view" : "edit";
    const isMobileRequest = /Mobi|Android|iPhone|iPad|iPod/i.test(
      String(request.headers["user-agent"] || ""),
    );
    if (!isValidUuid(documentId)) {
      throw new HttpError(400, "Identifiant de document invalide.");
    }

    const document = token
      ? await loadDocument(documentId, token)
      : await (async () => {
          await validateGuestCode(guest);
          return loadGuestDocument(documentId);
        })();
    const extension = fileExtension(document.file_name);
    const documentType = EDITOR_TYPES[extension];
    if (!documentType) throw new HttpError(415, "Ce format n'est pas pris en charge par ONLYOFFICE.");

    const mode = isMobileRequest || documentType === "pdf" ? "view" : requestedMode;
    if (mode === "edit" && !permissions.can_edit) {
      throw new HttpError(403, "Vous disposez uniquement d'un accès en lecture.");
    }

    const config = {
      document: {
        fileType: extension,
        key: documentVersionKey(document),
        title: document.file_name,
        url: await createSignedSourceUrl(document.file_path),
        permissions: {
          edit: mode === "edit" && permissions.can_edit,
          download: permissions.can_download,
          print: permissions.can_print,
          comment: mode === "edit" && permissions.can_comment,
          review: mode === "edit" && permissions.can_review,
        },
      },
      documentType,
      editorConfig: {
        callbackUrl: `${PUBLIC_API_URL}/api/onlyoffice/callback`,
        lang: "fr",
        mode,
        user: {
          id: String(user.id),
          name:
            user.user_metadata?.display_name ||
            user.email ||
            "Utilisateur FO COM",
        },
        customization: {
          compactHeader: false,
          forcesave: true,
          help: false,
          hideRightMenu: true,
          ...(isMobileRequest ? { mobile: { disableForceDesktop: true } } : {}),
        },
      },
      type: isMobileRequest ? "mobile" : "desktop",
      width: "100%",
      height: "100%",
    };
    config.token = jwt.sign(config, ONLYOFFICE_JWT_SECRET, {
      algorithm: "HS256",
      expiresIn: "12h",
    });

    response.json({ config });
  } catch (error) {
    next(error);
  }
});

app.post("/api/onlyoffice/callback", async (request, response) => {
  try {
    const callback = verifyCallbackToken(request.body?.token);
    const status = Number(callback.status);
    const externalDocumentKey = String(callback.key || "");
    const match = externalDocumentKey.match(
      /^doc-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-/i,
    );
    if (!match) throw new HttpError(400, "Clé de document invalide.");

    if (status === 2 || status === 6) {
      // SEC-E12 : Bloque tout SSRF et toute fuite du jeton Bearer vers une origine tierce
      const safeDocumentUrl = assertSafeCallbackUrl(callback.url, ONLYOFFICE_URL);

      const document = await loadDocumentWithServiceRole(match[1]);
      if (
        document.storage_provider !== "supabase" ||
        document.is_archived === true ||
        !isSafeStoragePath(document.file_path)
      ) {
        throw new HttpError(403, "Document non modifiable via ONLYOFFICE.");
      }

      const downloadResponse = await fetch(safeDocumentUrl, {
        headers: { authorization: `Bearer ${request.body.token}` },
        redirect: "error",
        signal: AbortSignal.timeout(30_000),
      });
      if (!downloadResponse.ok) throw new Error("Impossible de télécharger le document modifié.");
      const bytes = await readBoundedResponseBytes(downloadResponse, MAX_CALLBACK_DOCUMENT_BYTES);
      const rawCt = String(downloadResponse.headers.get("content-type") || "")
        .split(";")[0]
        .trim()
        .toLowerCase();
      const safeContentType =
        rawCt && !FORBIDDEN_CALLBACK_CONTENT_TYPES.has(rawCt)
          ? rawCt
          : document.file_type || "application/octet-stream";

      await saveDocumentToSupabase(document, bytes, safeContentType);
    }

    response.json({ error: 0 });
  } catch (error) {
    console.error("ONLYOFFICE callback error", error instanceof Error ? error.message : error);
    const statusCode = error instanceof HttpError ? error.status : 500;
    response.status(statusCode).json({ error: 1 });
  }
});

async function loadDocumentWithServiceRole(documentId) {
  const response = await fetch(
    `${SUPABASE_URL}/rest/v1/documents?id=eq.${encodeURIComponent(documentId)}&select=id,file_name,file_path,file_type,file_size,storage_provider,is_archived,updated_at`,
    {
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      },
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!response.ok) throw new Error("Impossible de retrouver le document à enregistrer.");
  const rows = await response.json();
  if (!Array.isArray(rows) || rows.length !== 1) throw new Error("Document à enregistrer introuvable.");
  return rows[0];
}

app.use((error, _request, response, _next) => {
  const isHttp = error instanceof HttpError;
  const status = isHttp ? error.status : 500;
  if (status >= 500) {
    console.error("ONLYOFFICE API error", error instanceof Error ? error.message : error);
  }
  response.status(status).json({
    error: isHttp && status < 500 ? error.message : "Erreur interne du serveur.",
  });
});

const isMainModule =
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainModule) {
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`ONLYOFFICE API listening on port ${PORT}`);
  });
}

export {
  ONLYOFFICE_ORIGIN,
  ONLYOFFICE_PROTOCOL,
  app,
  assertSafeCallbackUrl,
  documentVersionKey,
  fileExtension,
  guestSessionRateLimiter,
  normalizeGuestName,
  signGuestToken,
  verifyCallbackToken,
  verifyGuestToken,
};
