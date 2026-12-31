export const LEGIFRANCE_ACTIONS: Record<string, string> = {
  search: "/search",
  suggest: "/suggest",
  getArticle: "/consult/getArticle",
  getArticleWithId: "/consult/getArticleWithIdEliOrAlias",
  consultCode: "/consult/code",
  consultLegi: "/consult/legiPart",
  consultJuri: "/consult/juri",
  consultKaliText: "/consult/kaliText",
  consultJorf: "/consult/jorf",
  tableMatieres: "/consult/code/tableMatieres",
  ping: "/search/ping",
};

export const MAX_PROXY_BODY_BYTES = 32 * 1024; // 32 KiB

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
];

export interface LegifranceProxyDeps {
  allowedOrigins?: readonly string[];
  hasCredentials: boolean;
  rateLimiter?: { consume: (clientIp: string) => { allowed: boolean; retryAfterSeconds: number } };
  fetchLegifrance: (
    endpoint: string,
    isGet: boolean,
    params: unknown,
  ) => Promise<{ ok: boolean; status: number; data: unknown }>;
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

export function isOriginAllowed(origin: string | null, allowedOrigins: readonly string[]): boolean {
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

export function createIpRateLimiter(maxPerMinute = 30) {
  const hits = new Map<string, number[]>();
  const windowMs = 60_000;
  return {
    consume(ip: string): { allowed: boolean; retryAfterSeconds: number } {
      const now = Date.now();
      const kept = (hits.get(ip) ?? []).filter((ts) => ts > now - windowMs);
      if (kept.length >= maxPerMinute) {
        hits.set(ip, kept);
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil(((kept[0] ?? now) + windowMs - now) / 1000)),
        };
      }
      kept.push(now);
      hits.set(ip, kept);
      return { allowed: true, retryAfterSeconds: 0 };
    },
  };
}

async function readBoundedJson(
  req: Request,
  maxBytes = MAX_PROXY_BODY_BYTES,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; status: number; error: string }> {
  const cl = req.headers.get("content-length");
  if (cl !== null) {
    const len = Number(cl);
    if (!Number.isFinite(len) || len < 0) {
      return { ok: false, status: 400, error: "En-tête Content-Length invalide" };
    }
    if (len > maxBytes) return { ok: false, status: 413, error: "Requête trop volumineuse" };
  }
  if (!req.body) return { ok: false, status: 400, error: "Corps JSON invalide" };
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
        return { ok: false, status: 413, error: "Requête trop volumineuse" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, error: "Lecture de la requête impossible" };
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
      return { ok: false, status: 400, error: "Corps JSON invalide" };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, status: 400, error: "Corps JSON invalide" };
  }
}

export async function handleLegifranceProxy(
  req: Request,
  deps: LegifranceProxyDeps,
): Promise<Response> {
  const allowedOrigins = deps.allowedOrigins ?? DEFAULT_ALLOWED_ORIGINS;
  const origin = req.headers.get("origin");
  const corsHeaders = buildCorsHeaders(origin, allowedOrigins);
  const json = (data: unknown, status = 200, extra?: Record<string, string>) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json", ...extra },
    });

  if (req.method === "OPTIONS") {
    if (origin && !isOriginAllowed(origin, allowedOrigins)) {
      return new Response("Forbidden", { status: 403, headers: corsHeaders });
    }
    return new Response("ok", { status: 200, headers: corsHeaders });
  }
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);
  if (origin && !isOriginAllowed(origin, allowedOrigins)) {
    return json({ error: "Origine non autorisée" }, 403);
  }
  if (!deps.hasCredentials) {
    return json({ error: "Service Légifrance non configuré." }, 503);
  }

  if (deps.rateLimiter) {
    const rl = deps.rateLimiter.consume(extractClientIp(req));
    if (!rl.allowed) {
      return json(
        { error: "Trop de requêtes vers Légifrance. Réessayez dans une minute." },
        429,
        { "Retry-After": String(rl.retryAfterSeconds) },
      );
    }
  }

  const parsed = await readBoundedJson(req);
  if (!parsed.ok) return json({ error: parsed.error }, parsed.status);

  const action = typeof parsed.data.action === "string" ? parsed.data.action : "";
  if (!Object.hasOwn(LEGIFRANCE_ACTIONS, action)) {
    return json({ error: "Action Légifrance non autorisée." }, 400);
  }
  const endpoint = LEGIFRANCE_ACTIONS[action];
  const isGet = action === "ping";

  try {
    const upstream = await deps.fetchLegifrance(endpoint, isGet, parsed.data.params ?? {});
    if (!upstream.ok) {
      return json(
        { error: `API Légifrance indisponible (${upstream.status})` },
        upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502,
      );
    }
    return json(upstream.data, 200);
  } catch (err) {
    console.error("[legifrance-proxy] error", err);
    return json({ error: "Erreur lors de la communication avec Légifrance." }, 502);
  }
}
