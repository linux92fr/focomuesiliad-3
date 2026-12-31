export const MAX_ADHESION_BODY_BYTES = 512 * 1024; // 512 KiB
export const MAX_SIGNATURE_BYTES = 256 * 1024; // 256 KiB
export const MAX_OFFICIAL_PDF_BYTES = 10 * 1024 * 1024; // 10 MiB
export const DEFAULT_OFFICIAL_PDF_URL = "https://focomues-iliad.fr/bulletin-adhesion.pdf";

export const DEFAULT_ALLOWED_ORIGINS: readonly string[] = [
  "https://focomues-iliad.fr",
  "https://www.focomues-iliad.fr",
  "https://focomuesiliad-3-a9bf9.kinsta.page",
  "http://localhost:8080",
  "http://127.0.0.1:8080",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
];

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const PRIVATE_HOST_REGEX =
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.0\.0\.0|\[?::1\]?|\[?fe80:|\[?fc|\[?fd)/i;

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

export function isOriginAllowed(origin: string | null, allowedOrigins: readonly string[]): boolean {
  if (!origin) return false;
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
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
  if (origin && isOriginAllowed(origin, allowedOrigins)) {
    headers["Access-Control-Allow-Origin"] = new URL(origin).origin;
  }
  return headers;
}

export function extractClientIp(req: Request): string {
  const cfIp = req.headers.get("cf-connecting-ip")?.trim();
  if (cfIp && cfIp.length <= 128) return cfIp;
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp && realIp.length <= 128) return realIp;
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded.split(",").map((s) => s.trim()).filter(Boolean);
    const last = parts[parts.length - 1];
    if (last && last.length <= 128) return last;
  }
  return "unknown";
}

export function sanitizeHeaderLine(value: string, maxLength = 160): string {
  return value.replace(/[\r\n\0]/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

/**
 * SEC-C09 : Résout l'URL du bulletin PDF officiel côté serveur sans JAMAIS utiliser l'en-tête Origin
 * (empêche tout SSRF vers localhost/127.0.0.1 ou un hôte interne).
 */
export function resolveSafeOfficialPdfUrl(
  configuredUrl?: string | null,
  siteUrl?: string | null,
): string {
  const candidate =
    (configuredUrl ?? "").trim() ||
    ((siteUrl ?? "").trim()
      ? `${(siteUrl ?? "").trim().replace(/\/+$/, "")}/bulletin-adhesion.pdf`
      : DEFAULT_OFFICIAL_PDF_URL);

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error("URL de bulletin officiel invalide.");
  }

  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    throw new Error("URL de bulletin officiel non autorisée.");
  }
  if (PRIVATE_HOST_REGEX.test(parsed.hostname)) {
    throw new Error("Hôte de bulletin officiel non autorisé.");
  }
  return parsed.toString();
}

/** Valide qu'une signature base64 est bien un PNG valide et borné en taille. */
export function decodeAndValidatePngSignature(
  signatureBase64: string,
  maxBytes = MAX_SIGNATURE_BYTES,
): Uint8Array {
  const raw = signatureBase64.trim();
  const payload = raw.includes(",") ? raw.split(",").pop() ?? "" : raw;
  const cleaned = payload.replace(/\s+/g, "");
  if (!cleaned || Math.ceil((cleaned.length * 3) / 4) > maxBytes) {
    throw new Error("Signature trop volumineuse ou invalide.");
  }
  const binary = atob(cleaned);
  if (binary.length < PNG_MAGIC.length || binary.length > maxBytes) {
    throw new Error("Signature PNG invalide.");
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  for (let i = 0; i < PNG_MAGIC.length; i++) {
    if (bytes[i] !== PNG_MAGIC[i]) {
      throw new Error("Le format de signature doit être un PNG valide.");
    }
  }
  return bytes;
}

export function createSlidingWindowLimiter(options: {
  maxRequests: number;
  windowMs: number;
  now?: () => number;
}) {
  const now = options.now ?? (() => Date.now());
  const hits = new Map<string, number[]>();

  return {
    consume(key: string): { allowed: boolean; retryAfterSeconds: number } {
      const current = now();
      const cutoff = current - options.windowMs;
      const kept = (hits.get(key) ?? []).filter((ts) => ts > cutoff);
      if (kept.length >= options.maxRequests) {
        hits.set(key, kept);
        const oldest = kept[0] ?? current;
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((oldest + options.windowMs - current) / 1000)),
        };
      }
      kept.push(current);
      hits.set(key, kept);
      return { allowed: true, retryAfterSeconds: 0 };
    },
    reset() {
      hits.clear();
    },
  };
}

export async function readBoundedJsonObject(
  req: Request,
  maxBytes = MAX_ADHESION_BODY_BYTES,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; status: number; error: string }> {
  const cl = req.headers.get("content-length");
  if (cl !== null) {
    const len = Number(cl);
    if (!Number.isFinite(len) || len < 0) {
      return { ok: false, status: 400, error: "En-tête Content-Length invalide." };
    }
    if (len > maxBytes) {
      return { ok: false, status: 413, error: "Requête trop volumineuse." };
    }
  }
  if (!req.body) return { ok: false, status: 400, error: "Corps JSON requis." };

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
