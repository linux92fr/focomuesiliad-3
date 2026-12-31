export const ELEVATED_DOCUMENT_ROLES = [
  "admin",
  "representant",
  "gestionnaire_documents",
] as const;

export const MAX_JSON_BODY_BYTES = 256 * 1024; // 256 KiB
export const MAX_WORKBOOK_BYTES = 20 * 1024 * 1024; // 20 MiB
export const MAX_EP_DATA_ROWS = 5_000;
export const MAX_EP_SHORT_FIELD_LENGTH = 160;
export const MAX_EP_LONG_FIELD_LENGTH = 2_000;
export const MAX_GUEST_NAME_LENGTH = 80;
export const MIN_LOCK_SECONDS = 15;
export const MAX_LOCK_SECONDS = 120;
export const DEFAULT_LOCK_SECONDS = 45;

export const GUEST_CODE_REGEX = /^[A-Z0-9]{4,16}$/;
export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

export const EP_LONG_FIELDS = new Set([
  "sujet",
  "commentaire",
  "conclusion",
  "lieu",
]);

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
      // Ignore invalid origin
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
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey, x-client-info",
    Vary: "Origin",
  };
  if (origin && isOriginAllowed(origin, allowedOrigins)) {
    headers["Access-Control-Allow-Origin"] = new URL(origin).origin;
  }
  return headers;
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

export function norm(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u2019\u2018']/g, "'")
    .replace(/[\u2013\u2014\u2212-]/g, "-")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .trim();
}

/**
 * SEC-C05 : Dérive l'identité exclusivement depuis `public.profiles` (jamais `user.user_metadata`,
 * modifiable librement par l'utilisateur via supabase.auth.updateUser).
 */
export function resolveProfileFullName(
  profile: { first_name?: string | null; last_name?: string | null } | null | undefined,
): string {
  if (!profile) return "";
  const first = String(profile.first_name ?? "").trim();
  const last = String(profile.last_name ?? "").trim();
  return `${first} ${last}`.replace(/\s+/g, " ").trim();
}

/**
 * SEC-C05 : Correspondance stricte d'un titulaire CSE sur le nom complet uniquement.
 * Refuse le matching sur le prénom seul (source d'usurpation) et fail-closed en cas d'ambiguïté.
 */
export function matchTitulaireStrict(
  identityName: string,
  titulaires: readonly string[],
): string | null {
  const normalizedIdentity = norm(identityName);
  const identityTokens = normalizedIdentity.split(" ").filter(Boolean);
  if (identityTokens.length < 2) return null;

  // 1. Correspondance exacte sur le nom complet normalisé
  const exactMatches = titulaires.filter((t) => norm(t) === normalizedIdentity);
  if (exactMatches.length === 1) return exactMatches[0];
  if (exactMatches.length > 1) return null;

  // 2. Correspondance stricte « Prénom Nom » <-> « Nom Prénom » (même multi-ensemble exact de tokens)
  const sortedIdentity = [...identityTokens].sort().join("|");
  const reorderedMatches = titulaires.filter((t) => {
    const tokens = norm(t).split(" ").filter(Boolean);
    if (tokens.length !== identityTokens.length || tokens.length < 2) return false;
    return [...tokens].sort().join("|") === sortedIdentity;
  });
  if (reorderedMatches.length === 1) return reorderedMatches[0];

  return null;
}

export function sanitizeGuestName(rawName: unknown): string | null {
  if (typeof rawName !== "string") return null;
  let cleaned = "";
  for (const ch of rawName) {
    const code = ch.charCodeAt(0);
    if (code >= 0x20 && code !== 0x7f) cleaned += ch;
  }
  cleaned = cleaned.replace(/\s+/g, " ").trim();
  if (cleaned.length < 2 || cleaned.length > MAX_GUEST_NAME_LENGTH) return null;
  return cleaned;
}

export function isSafeStoragePath(filePath: unknown): filePath is string {
  if (typeof filePath !== "string") return false;
  const trimmed = filePath.trim();
  if (!trimmed || trimmed.length > 500) return false;
  if (trimmed.startsWith("/") || trimmed.endsWith("/") || trimmed.includes("\\")) return false;
  return trimmed.split("/").every((seg) => seg.length > 0 && seg !== "." && seg !== ".." && !seg.includes(".."));
}

/**
 * SEC-E13 : Protection contre l'injection de formules Excel/CSV (CWE-1236)
 * et contrôle strict de la longueur de chaque champ.
 */
export function sanitizeExcelCellValue(
  raw: unknown,
  maxLength: number,
): { ok: true; value: string } | { ok: false; error: string } {
  const rawStr = String(raw ?? "");
  let cleaned = "";
  for (const ch of rawStr) {
    const code = ch.charCodeAt(0);
    if (code === 0x0a || (code >= 0x20 && code !== 0x7f)) {
      cleaned += ch;
    }
  }
  const trimmed = cleaned.trim();
  if (trimmed.length > maxLength) {
    return {
      ok: false,
      error: `Valeur trop longue (maximum ${maxLength} caractères).`,
    };
  }
  if (!trimmed) return { ok: true, value: "" };

  // Neutralise tout préfixe interprétable comme formule Excel (=, +, -, @, tab, CR)
  const firstChar = trimmed[0];
  if (
    firstChar === "=" ||
    firstChar === "+" ||
    firstChar === "-" ||
    firstChar === "@" ||
    firstChar === "\t" ||
    firstChar === "\r"
  ) {
    return { ok: true, value: `'${trimmed}` };
  }
  return { ok: true, value: trimmed };
}

/**
 * Validation stricte de date calendaire AAAA-MM-JJ (rejette 2026-02-31, 2026-13-01, etc.).
 */
export function parseDateInputStrict(raw: unknown): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(raw ?? "").trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

export function clampLockSeconds(seconds: number): number {
  if (!Number.isFinite(seconds)) return DEFAULT_LOCK_SECONDS;
  return Math.min(MAX_LOCK_SECONDS, Math.max(MIN_LOCK_SECONDS, Math.floor(seconds)));
}

export function createGuestRateLimiter(options: {
  maxFailures?: number;
  windowMs?: number;
  now?: () => number;
} = {}) {
  const maxFailures = options.maxFailures ?? 10;
  const windowMs = options.windowMs ?? 15 * 60 * 1000;
  const now = options.now ?? (() => Date.now());
  const failures = new Map<string, number[]>();

  const prune = (key: string, current: number): number[] => {
    const cutoff = current - windowMs;
    const kept = (failures.get(key) ?? []).filter((ts) => ts > cutoff);
    if (kept.length === 0) failures.delete(key);
    else failures.set(key, kept);
    return kept;
  };

  return {
    check(clientKey: string): { allowed: boolean; retryAfterSeconds: number } {
      const current = now();
      const kept = prune(clientKey, current);
      if (kept.length >= maxFailures) {
        const oldest = kept[0] ?? current;
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - current) / 1000)),
        };
      }
      return { allowed: true, retryAfterSeconds: 0 };
    },
    recordFailure(clientKey: string) {
      const current = now();
      const kept = prune(clientKey, current);
      kept.push(current);
      failures.set(clientKey, kept);
    },
    recordSuccess(clientKey: string) {
      failures.delete(clientKey);
    },
  };
}

export async function readBoundedJsonObject(
  req: Request,
  maxBytes = MAX_JSON_BODY_BYTES,
): Promise<
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; status: number; error: string }
> {
  const clHeader = req.headers.get("content-length");
  if (clHeader !== null) {
    const len = Number(clHeader);
    if (!Number.isFinite(len) || len < 0) {
      return { ok: false, status: 400, error: "En-tête Content-Length invalide." };
    }
    if (len > maxBytes) {
      return { ok: false, status: 413, error: "Requête trop volumineuse." };
    }
  }

  if (!req.body) return { ok: true, data: {} };

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return { ok: false, status: 413, error: "Requête trop volumineuse." };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, error: "Impossible de lire la requête." };
  }

  if (total === 0) return { ok: true, data: {} };

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(merged));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, status: 400, error: "Objet JSON attendu." };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, status: 400, error: "Corps JSON invalide." };
  }
}

export interface SafeRowFinderSheet {
  rowCount?: number;
  getCell: (row: number, col: number) => { value: unknown };
}

/**
 * SEC-E13 : Recherche sûre de la première ligne vide jusqu'à `maxRows` lignes.
 * Ne retombe JAMAIS silencieusement sur `fromRow` (empêche l'écrasement de la 1re ligne).
 */
export function firstEmptyRowSafe(
  sheet: SafeRowFinderSheet,
  col: number,
  fromRow: number,
  cellTextFn: (v: unknown) => string,
  maxRows = MAX_EP_DATA_ROWS,
): number | null {
  const limit = fromRow + maxRows;
  for (let r = fromRow; r < limit; r++) {
    if (!cellTextFn(sheet.getCell(r, col).value).trim()) {
      return r;
    }
  }
  return null;
}
