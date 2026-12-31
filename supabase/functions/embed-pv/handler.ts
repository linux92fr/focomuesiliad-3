export const ELEVATED_ROLES = [
  "admin",
  "representant",
  "gestionnaire_documents",
] as const;

export const MAX_INDEX_TEXT = 1_000_000;
export const MAX_PDF_DOWNLOAD_BYTES = 25 * 1024 * 1024; // 25 MiB
export const MAX_PV_PATH_LENGTH = 500;
export const MIN_SHARED_CODE_LENGTH = 12;
export const MAX_SHARED_CODE_LENGTH = 200;
export const PBKDF2_ITERATIONS = 100_000;

// Hash SHA-256 par défaut historiquement commité dans 20261126170000_pv_access.sql
export const KNOWN_LEAKED_DEFAULT_HASH =
  "5ccb893c3fa190509fa503312affa91f8f7bde4feea2d53e76890f08f6c4c030";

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

export interface PvSearchRow {
  filename: string | null;
  original_filename: string | null;
  content: string | null;
  chunk_index: number | null;
  similarity?: number;
}

export interface PvChunkInsert {
  filename: string;
  original_filename: string;
  chunk_index: number;
  content: string;
  metadata: { chunk_count: number; extracted_at: string };
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export interface AccessCodeRateLimiter {
  check: (clientKey: string) => Promise<RateLimitResult> | RateLimitResult;
  recordFailure: (clientKey: string) => Promise<void> | void;
  recordSuccess: (clientKey: string) => Promise<void> | void;
}

export interface EmbedPvDeps {
  allowedOrigins?: readonly string[];
  hmacSecret?: string;
  rejectLegacySha256?: boolean;
  rateLimiter?: AccessCodeRateLimiter;
  getCaller: (authHeader: string) => Promise<{ id: string } | null>;
  getUserRoles: (userId: string) => Promise<string[]>;
  getStoredCodeHash: () => Promise<string | null>;
  setStoredCodeHash: (codeHash: string) => Promise<{ ok: boolean }>;
  isIndexedDocument: (filename: string) => Promise<{ ok: boolean; found: boolean }>;
  createSignedUrl: (
    filename: string,
    expiresInSeconds: number,
  ) => Promise<{ ok: boolean; signedUrl?: string }>;
  downloadPdf: (
    storagePath: string,
  ) => Promise<{ ok: boolean; bytes?: Uint8Array }>;
  rpcPvSearch: (
    query: string,
    matchCount: number,
    docType: string | null,
  ) => Promise<{ ok: boolean; results?: PvSearchRow[]; errorMessage?: string }>;
  fallbackPhraseSearch: (
    escapedPattern: string,
    docType: string | null,
    matchCount: number,
  ) => Promise<{ ok: boolean; rows?: PvSearchRow[] }>;
  fallbackFtsSearch: (
    query: string,
    docType: string | null,
    matchCount: number,
  ) => Promise<{ ok: boolean; rows?: PvSearchRow[] }>;
  replaceDocumentChunks: (
    filename: string,
    chunks: PvChunkInsert[],
  ) => Promise<{ ok: boolean }>;
}

export function createInMemoryAccessRateLimiter(options: {
  maxAttemptsPerWindow?: number;
  maxFailuresPerWindow?: number;
  windowMs?: number;
  now?: () => number;
} = {}): AccessCodeRateLimiter {
  const maxAttempts = options.maxAttemptsPerWindow ?? 30;
  const maxFailures = options.maxFailuresPerWindow ?? 10;
  const windowMs = options.windowMs ?? 15 * 60 * 1000;
  const now = options.now ?? (() => Date.now());

  const attempts = new Map<string, number[]>();
  const failures = new Map<string, number[]>();

  const prune = (map: Map<string, number[]>, key: string, current: number): number[] => {
    const cutoff = current - windowMs;
    const kept = (map.get(key) ?? []).filter((ts) => ts > cutoff);
    if (kept.length === 0) map.delete(key);
    else map.set(key, kept);
    return kept;
  };

  return {
    check(clientKey: string): RateLimitResult {
      const current = now();
      const recentAttempts = prune(attempts, clientKey, current);
      const recentFailures = prune(failures, clientKey, current);

      if (recentFailures.length >= maxFailures) {
        const oldest = recentFailures[0] ?? current;
        const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - current) / 1000));
        return { allowed: false, retryAfterSeconds };
      }
      if (recentAttempts.length >= maxAttempts) {
        const oldest = recentAttempts[0] ?? current;
        const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - current) / 1000));
        return { allowed: false, retryAfterSeconds };
      }

      recentAttempts.push(current);
      attempts.set(clientKey, recentAttempts);
      return { allowed: true, retryAfterSeconds: 0 };
    },
    recordFailure(clientKey: string) {
      const current = now();
      const recentFailures = prune(failures, clientKey, current);
      recentFailures.push(current);
      failures.set(clientKey, recentFailures);
    },
    recordSuccess(clientKey: string) {
      failures.delete(clientKey);
    },
  };
}

export function normalizeAllowedOrigins(
  extraCsv?: string | null,
  baseOrigins: readonly string[] = DEFAULT_ALLOWED_ORIGINS,
): string[] {
  const result = new Set<string>();
  const add = (candidate: string) => {
    const trimmed = candidate.trim();
    if (!trimmed || trimmed === "*") return;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        result.add(parsed.origin);
      }
    } catch {
      // Ignore malformed origin
    }
  };
  for (const origin of baseOrigins) add(origin);
  if (extraCsv) {
    for (const part of extraCsv.split(",")) add(part);
  }
  return Array.from(result);
}

export function isOriginAllowed(
  origin: string | null,
  allowedOrigins: readonly string[],
): boolean {
  if (!origin) return true;
  try {
    return allowedOrigins.includes(new URL(origin).origin);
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
    "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey, x-client-info, x-access-code",
    Vary: "Origin",
  };
  if (origin && isOriginAllowed(origin, allowedOrigins)) {
    headers["Access-Control-Allow-Origin"] = new URL(origin).origin;
  }
  return headers;
}

export function isSafePvPath(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (!value || value.length > MAX_PV_PATH_LENGTH) return false;
  if (!/^[A-Za-z0-9._/-]+$/.test(value)) return false;
  if (value.startsWith("/") || value.endsWith("/")) return false;
  const segments = value.split("/");
  return segments.every((segment) => segment.length > 0 && segment !== "." && segment !== ".." && !segment.includes(".."));
}

export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export function extractClientIp(req: Request): string {
  const cfIp = req.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return "unknown";
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  const left = a.toLowerCase();
  const right = b.toLowerCase();
  const maxLen = Math.max(left.length, right.length);
  let diff = left.length ^ right.length;
  for (let i = 0; i < maxLen; i++) {
    const ca = i < left.length ? left.charCodeAt(i) : 0;
    const cb = i < right.length ? right.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0 && left.length > 0;
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return bytesToHex(new Uint8Array(digest));
}

export async function hmacSha256Hex(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return bytesToHex(new Uint8Array(sig));
}

async function pbkdf2Sha256Hex(
  secretInput: string,
  salt: Uint8Array,
  iterations = PBKDF2_ITERATIONS,
): Promise<string> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secretInput),
    { name: "PBKDF2" },
    false,
    ["deriveBits"],
  );
  const derived = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: salt as BufferSource, iterations, hash: "SHA-256" },
    keyMaterial,
    256,
  );
  return bytesToHex(new Uint8Array(derived));
}

/**
 * Hache un code partagé PV avec PBKDF2-HMAC-SHA256 (100 000 itérations, sel CSPRNG 128 bits),
 * combiné au secret serveur HMAC (`PV_ACCESS_HMAC_SECRET`) lorsqu'il est configuré.
 */
export async function hashAccessCode(code: string, hmacSecret?: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const saltHex = bytesToHex(salt);
  const secret = (hmacSecret ?? "").trim();

  if (secret) {
    const peppered = await hmacSha256Hex(secret, code);
    const derived = await pbkdf2Sha256Hex(peppered, salt);
    return `hmac-pbkdf2-v1:${saltHex}:${derived}`;
  }

  const derived = await pbkdf2Sha256Hex(code, salt);
  return `pbkdf2-v1:${saltHex}:${derived}`;
}

export async function verifyAccessCodeHash(
  code: string,
  storedHash: string,
  hmacSecret?: string,
  rejectLegacySha256 = false,
): Promise<{ valid: boolean; legacy: boolean }> {
  const stored = storedHash.trim();
  if (!stored) return { valid: false, legacy: false };

  if (stored.startsWith("hmac-pbkdf2-v1:")) {
    const secret = (hmacSecret ?? "").trim();
    if (!secret) return { valid: false, legacy: false };
    const [, saltHex, expectedHex] = stored.split(":");
    const salt = saltHex ? hexToBytes(saltHex) : null;
    if (!salt || !expectedHex) return { valid: false, legacy: false };
    const peppered = await hmacSha256Hex(secret, code);
    const derived = await pbkdf2Sha256Hex(peppered, salt);
    return { valid: timingSafeEqualHex(derived, expectedHex), legacy: false };
  }

  if (stored.startsWith("pbkdf2-v1:")) {
    const [, saltHex, expectedHex] = stored.split(":");
    const salt = saltHex ? hexToBytes(saltHex) : null;
    if (!salt || !expectedHex) return { valid: false, legacy: false };
    const derived = await pbkdf2Sha256Hex(code, salt);
    return { valid: timingSafeEqualHex(derived, expectedHex), legacy: false };
  }

  if (stored.startsWith("hmac-v1:")) {
    const secret = (hmacSecret ?? "").trim();
    if (!secret) return { valid: false, legacy: false };
    const expectedHex = stored.slice("hmac-v1:".length);
    const computed = await hmacSha256Hex(secret, code);
    return { valid: timingSafeEqualHex(computed, expectedHex), legacy: false };
  }

  // Transition contrôlée pour les hashes SHA-256 historiques (64 hex)
  if (/^[0-9a-f]{64}$/i.test(stored)) {
    if (rejectLegacySha256) return { valid: false, legacy: true };
    const hashed = await sha256Hex(code);
    const valid = timingSafeEqualHex(hashed, stored);
    if (valid && stored.toLowerCase() === KNOWN_LEAKED_DEFAULT_HASH) {
      console.warn("[embed-pv] SECURITY WARNING: default Git pv_access hash is still active — rotate code via /set-code immediately.");
    }
    return { valid, legacy: true };
  }

  return { valid: false, legacy: false };
}

export function validateNewSharedCode(code: string): { ok: boolean; error?: string } {
  const trimmed = code.trim();
  if (trimmed.length < MIN_SHARED_CODE_LENGTH || trimmed.length > MAX_SHARED_CODE_LENGTH) {
    return {
      ok: false,
      error: `Le code doit contenir entre ${MIN_SHARED_CODE_LENGTH} et ${MAX_SHARED_CODE_LENGTH} caractères`,
    };
  }
  const uniqueChars = new Set(trimmed.toLowerCase().split(""));
  if (uniqueChars.size < 4) {
    return {
      ok: false,
      error: "Le code choisi est trop prévisible (utilisez un code aléatoire plus varié)",
    };
  }
  return { ok: true };
}

export function extractTextFromPdfBytes(bytes: Uint8Array): string {
  const decoder = new TextDecoder("latin1");
  const content = decoder.decode(bytes);
  const parts: string[] = [];
  const btEt = /BT([\s\S]*?)ET/g;
  let m: RegExpExecArray | null;
  while ((m = btEt.exec(content)) !== null) {
    const block = m[1];
    const tj = /\(((?:[^\\()]|\\.)*?)\)\s*(?:Tj|')/g;
    let t: RegExpExecArray | null;
    while ((t = tj.exec(block)) !== null) {
      parts.push(t[1].replace(/\\n/g, " ").replace(/\\\(/g, "(").replace(/\\\)/g, ")"));
    }
    const tjArr = /\[[\s\S]*?\]\s*TJ/g;
    let a: RegExpExecArray | null;
    while ((a = tjArr.exec(block)) !== null) {
      const str = /\(((?:[^\\()]|\\.)*?)\)/g;
      let s: RegExpExecArray | null;
      while ((s = str.exec(a[1])) !== null) parts.push(s[1]);
    }
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

export function chunkText(text: string): string[] {
  const MAX_LEN = 1000;
  const OVERLAP = 120;
  const chunks: string[] = [];
  const pushChunk = (chunk: string) => {
    const trimmed = chunk.trim();
    if (trimmed.length > 50 && chunks.length < 200) chunks.push(trimmed);
  };

  const blocks = text
    .replace(/\r\n?/g, "\n")
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  let current = "";
  for (const block of blocks) {
    const pieces: string[] = [];
    if (block.length <= MAX_LEN) {
      pieces.push(block);
    } else {
      let rest = block;
      while (rest.length > MAX_LEN) {
        const cut = rest.lastIndexOf(" ", MAX_LEN);
        const at = cut > 200 ? cut : MAX_LEN;
        pieces.push(rest.slice(0, at).trim());
        rest = rest.slice(at).trim();
      }
      if (rest) pieces.push(rest);
    }
    for (const piece of pieces) {
      if (!current) {
        current = piece;
      } else if (current.length + piece.length + 1 <= MAX_LEN) {
        current += "\n" + piece;
      } else {
        pushChunk(current);
        current = current.slice(-OVERLAP) + "\n" + piece;
      }
    }
  }
  pushChunk(current);
  return chunks;
}

function normalizeSearchQuery(query: string): string {
  return query.replace(/\s+/g, " ").trim().slice(0, 200);
}

function hasWordAssociation(query: string): boolean {
  return normalizeSearchQuery(query).split(/\s+/).length > 1;
}

function toSearchResult(row: PvSearchRow, similarity: number) {
  return {
    filename: row.filename,
    original_filename: row.original_filename,
    content: row.content,
    chunk_index: row.chunk_index,
    similarity,
  };
}

function hasElevatedRole(roles: readonly string[]): boolean {
  return roles.some((role) =>
    (ELEVATED_ROLES as readonly string[]).includes(role)
  );
}

async function parseJsonBody(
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

export async function handleEmbedPvRequest(
  req: Request,
  deps: EmbedPvDeps,
): Promise<Response> {
  const allowedOrigins = deps.allowedOrigins ?? DEFAULT_ALLOWED_ORIGINS;
  const rateLimiter = deps.rateLimiter ?? createInMemoryAccessRateLimiter();
  const origin = req.headers.get("Origin");
  const corsHeaders = buildCorsHeaders(origin, allowedOrigins);

  const json = (body: unknown, status = 200, extraHeaders?: Record<string, string>) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json", ...extraHeaders },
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

  const url = new URL(req.url);
  const authHeader = req.headers.get("Authorization") ?? "";
  const accessCodeHeader = req.headers.get("x-access-code");
  const clientIp = extractClientIp(req);

  const validateRateLimitedAccessCode = async (): Promise<
    | { status: "ok" }
    | { status: "missing" }
    | { status: "invalid" }
    | { status: "rate_limited"; retryAfterSeconds: number }
  > => {
    const code = (accessCodeHeader ?? "").trim();
    if (!code) return { status: "missing" };
    if (code.length > MAX_SHARED_CODE_LENGTH) return { status: "invalid" };

    const limit = await rateLimiter.check(clientIp);
    if (!limit.allowed) {
      return { status: "rate_limited", retryAfterSeconds: limit.retryAfterSeconds };
    }

    const stored = await deps.getStoredCodeHash();
    if (!stored) {
      await rateLimiter.recordFailure(clientIp);
      return { status: "invalid" };
    }

    const check = await verifyAccessCodeHash(
      code,
      stored,
      deps.hmacSecret,
      deps.rejectLegacySha256 ?? false,
    );
    if (check.valid) {
      await rateLimiter.recordSuccess(clientIp);
      return { status: "ok" };
    }

    await rateLimiter.recordFailure(clientIp);
    const ipTag = (await sha256Hex(clientIp)).slice(0, 12);
    console.warn(`[embed-pv] invalid access code attempt (endpoint=${url.pathname}, client=${ipTag})`);
    return { status: "invalid" };
  };

  try {
    // 1. /check-code (protégé par rate-limit anti-bruteforce, sans jamais exposer le code/hash)
    if (url.pathname.endsWith("/check-code")) {
      const codeStatus = await validateRateLimitedAccessCode();
      if (codeStatus.status === "rate_limited") {
        return json(
          { valid: false, error: "Trop de tentatives. Réessayez plus tard." },
          429,
          { "Retry-After": String(codeStatus.retryAfterSeconds) },
        );
      }
      return json({ valid: codeStatus.status === "ok" });
    }

    // 2. /set-code (réservé aux rôles élevés, entropie minimale + PBKDF2/HMAC)
    if (url.pathname.endsWith("/set-code")) {
      const setUser = await deps.getCaller(authHeader);
      if (!setUser) return json({ error: "Non authentifié" }, 401);
      const roles = await deps.getUserRoles(setUser.id);
      if (!hasElevatedRole(roles)) {
        return json({ error: "Accès réservé aux gestionnaires" }, 403);
      }
      const parsed = await parseJsonBody(req);
      if (!parsed.ok) return json({ error: "Corps JSON invalide" }, 400);
      const rawCode = typeof parsed.data.code === "string" ? parsed.data.code.trim() : "";
      const codeCheck = validateNewSharedCode(rawCode);
      if (!codeCheck.ok) {
        return json({ error: codeCheck.error ?? "Code invalide" }, 400);
      }

      const codeHash = await hashAccessCode(rawCode, deps.hmacSecret);
      const saved = await deps.setStoredCodeHash(codeHash);
      if (!saved.ok) {
        return json({ error: "Impossible de mettre à jour le code d'accès" }, 500);
      }
      return json({ success: true });
    }

    // 3. /search (JWT valide OU code partagé rate-limité)
    if (url.pathname.endsWith("/search")) {
      const searchUser = await deps.getCaller(authHeader);
      if (!searchUser) {
        const codeStatus = await validateRateLimitedAccessCode();
        if (codeStatus.status === "rate_limited") {
          return json(
            { error: "Trop de tentatives. Réessayez plus tard." },
            429,
            { "Retry-After": String(codeStatus.retryAfterSeconds) },
          );
        }
        if (codeStatus.status !== "ok") {
          return json(
            { error: "Connexion ou code d'accès requis pour rechercher dans les PV" },
            401,
          );
        }
      }

      const parsed = await parseJsonBody(req);
      if (!parsed.ok) return json({ error: "Corps JSON invalide" }, 400);
      const normalizedQuery = normalizeSearchQuery(
        typeof parsed.data.query === "string" ? parsed.data.query : "",
      );
      if (!normalizedQuery) return json({ error: "Paramètre 'query' manquant" }, 400);

      const rawCount = Number(parsed.data.match_count);
      const matchCount = Number.isFinite(rawCount)
        ? Math.min(20, Math.max(1, Math.floor(rawCount)))
        : 10;
      const docType =
        typeof parsed.data.type === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(parsed.data.type)
          ? parsed.data.type
          : null;

      const rpc = await deps.rpcPvSearch(normalizedQuery, matchCount, docType);
      if (rpc.ok) return json({ results: rpc.results ?? [] });

      console.warn("[embed-pv] pv_search unavailable, using fallback:", rpc.errorMessage ?? "unknown");

      const resultsByChunk = new Map<string, ReturnType<typeof toSearchResult>>();
      if (hasWordAssociation(normalizedQuery)) {
        const escapedPattern = `%${escapeLikePattern(normalizedQuery)}%`;
        const phraseRes = await deps.fallbackPhraseSearch(escapedPattern, docType, matchCount);
        if (!phraseRes.ok) return json({ error: "Recherche indisponible" }, 500);
        for (const row of phraseRes.rows ?? []) {
          const key = `${row.filename ?? ""}:${row.chunk_index ?? ""}`;
          resultsByChunk.set(key, toSearchResult(row, 1.2));
        }
      }

      const ftsRes = await deps.fallbackFtsSearch(normalizedQuery, docType, matchCount);
      if (!ftsRes.ok) return json({ error: "Recherche indisponible" }, 500);
      for (const row of ftsRes.rows ?? []) {
        const key = `${row.filename ?? ""}:${row.chunk_index ?? ""}`;
        if (!resultsByChunk.has(key)) {
          resultsByChunk.set(key, toSearchResult(row, 1));
        }
      }

      return json({ results: Array.from(resultsByChunk.values()).slice(0, matchCount) });
    }

    // 4. /download (SEC-E02 : auth/code + anti-traversal + vérif présence dans pv_documents)
    if (url.pathname.endsWith("/download")) {
      const dlUser = await deps.getCaller(authHeader);
      if (!dlUser) {
        const codeStatus = await validateRateLimitedAccessCode();
        if (codeStatus.status === "rate_limited") {
          return json(
            { error: "Trop de tentatives. Réessayez plus tard." },
            429,
            { "Retry-After": String(codeStatus.retryAfterSeconds) },
          );
        }
        if (codeStatus.status !== "ok") {
          return json({ error: "Connexion ou code d'accès requis" }, 401);
        }
      }

      const parsed = await parseJsonBody(req);
      if (!parsed.ok) return json({ error: "Corps JSON invalide" }, 400);
      const filename = typeof parsed.data.filename === "string" ? parsed.data.filename.trim() : "";
      if (!isSafePvPath(filename)) {
        return json({ error: "Chemin de fichier invalide" }, 400);
      }

      // Ne générer une URL signée QUE pour un document effectivement indexé dans pv_documents.
      const indexCheck = await deps.isIndexedDocument(filename);
      if (!indexCheck.ok) {
        return json({ error: "Vérification documentaire indisponible" }, 500);
      }
      if (!indexCheck.found) {
        return json({ error: "Document introuvable" }, 404);
      }

      const signed = await deps.createSignedUrl(filename, 120);
      if (!signed.ok || !signed.signedUrl) {
        return json({ error: "Lien de téléchargement indisponible" }, 500);
      }
      return json({ url: signed.signedUrl });
    }

    // 5. Indexation (rôles élevés uniquement, anti-traversal, plafond taille PDF)
    const authUser = await deps.getCaller(authHeader);
    if (!authUser) return json({ error: "Non authentifié" }, 401);
    const roles = await deps.getUserRoles(authUser.id);
    if (!hasElevatedRole(roles)) {
      return json({ error: "Accès réservé aux gestionnaires" }, 403);
    }

    const parsed = await parseJsonBody(req);
    if (!parsed.ok) return json({ error: "Corps JSON invalide" }, 400);
    const filename = typeof parsed.data.filename === "string" ? parsed.data.filename.trim() : "";
    if (!isSafePvPath(filename)) {
      return json({ error: "Chemin de fichier invalide" }, 400);
    }

    let text = typeof parsed.data.text === "string" ? parsed.data.text : "";
    if (text.length > MAX_INDEX_TEXT) {
      return json({ error: "Texte trop volumineux" }, 413);
    }

    if (!text.trim() && typeof parsed.data.storagePath === "string") {
      const storagePath = parsed.data.storagePath.trim();
      if (!isSafePvPath(storagePath)) {
        return json({ error: "Chemin de stockage invalide" }, 400);
      }
      const pdfRes = await deps.downloadPdf(storagePath);
      if (!pdfRes.ok || !pdfRes.bytes) {
        return json({ error: "Impossible de télécharger le PDF" }, 502);
      }
      if (pdfRes.bytes.byteLength > MAX_PDF_DOWNLOAD_BYTES) {
        return json({ error: "Le PDF dépasse la taille maximale autorisée (25 Mo)" }, 413);
      }
      text = extractTextFromPdfBytes(pdfRes.bytes);
      if (text.trim().length < 100) {
        return json({ error: "PDF vide ou scanné — extraction impossible côté serveur" }, 400);
      }
    }

    if (!text.trim()) {
      return json({ error: "Paramètre 'text' manquant ou vide" }, 400);
    }

    const rawOriginalName = typeof parsed.data.original_filename === "string"
      ? parsed.data.original_filename.slice(0, 255)
      : filename.split("/").pop() ?? filename;

    const chunks = chunkText(text);
    const nowIso = new Date().toISOString();
    const rows: PvChunkInsert[] = chunks.map((chunk, index) => ({
      filename,
      original_filename: rawOriginalName,
      chunk_index: index,
      content: chunk,
      metadata: { chunk_count: chunks.length, extracted_at: nowIso },
    }));

    const replaced = await deps.replaceDocumentChunks(filename, rows);
    if (!replaced.ok) {
      return json({ error: "Échec de l'indexation du document" }, 500);
    }

    return json({ success: true, filename, chunks_indexed: chunks.length });
  } catch (err) {
    console.error("[embed-pv] unexpected error:", err);
    return json({ error: "Erreur interne du serveur" }, 500);
  }
}
