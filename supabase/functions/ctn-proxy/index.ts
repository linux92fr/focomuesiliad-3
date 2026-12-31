import "@supabase/functions-js/edge-runtime.d.ts";

const CTN_BASE = "https://code.travail.numerique.gouv.fr";
const DEFAULT_ALLOWED_ORIGINS = [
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

function getAllowedOrigins(): string[] {
  const extra = Deno.env.get("ALLOWED_ORIGINS") ?? Deno.env.get("ALLOWED_ORIGIN") ?? "";
  const set = new Set<string>(DEFAULT_ALLOWED_ORIGINS);
  for (const part of extra.split(",")) {
    const trimmed = part.trim();
    if (!trimmed || trimmed === "*") continue;
    try {
      const u = new URL(trimmed);
      if (u.protocol === "https:" || u.protocol === "http:") set.add(u.origin);
    } catch {
      // ignore invalid origin
    }
  }
  return Array.from(set);
}

function buildCorsHeaders(origin: string | null, allowed: string[]): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    Vary: "Origin",
  };
  if (origin) {
    try {
      const parsed = new URL(origin).origin;
      if (allowed.includes(parsed)) headers["Access-Control-Allow-Origin"] = parsed;
    } catch {
      // ignore
    }
  }
  return headers;
}

const ipHits = new Map<string, number[]>();
function checkRateLimit(req: Request): { allowed: boolean; retryAfterSeconds: number } {
  const ip =
    req.headers.get("cf-connecting-ip")?.trim() ||
    req.headers.get("x-real-ip")?.trim() ||
    req.headers.get("x-forwarded-for")?.split(",").pop()?.trim() ||
    "unknown";
  const now = Date.now();
  const windowMs = 60_000;
  const kept = (ipHits.get(ip) ?? []).filter((ts) => ts > now - windowMs);
  if (kept.length >= 30) {
    ipHits.set(ip, kept);
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil(((kept[0] ?? now) + windowMs - now) / 1000)),
    };
  }
  kept.push(now);
  ipHits.set(ip, kept);
  return { allowed: true, retryAfterSeconds: 0 };
}

Deno.serve(async (req) => {
  const allowedOrigins = getAllowedOrigins();
  const origin = req.headers.get("origin");
  const corsHeaders = buildCorsHeaders(origin, allowedOrigins);
  const originAllowed = !origin || Boolean(corsHeaders["Access-Control-Allow-Origin"]);

  if (req.method === "OPTIONS") {
    if (!originAllowed) return new Response("Forbidden", { status: 403, headers: corsHeaders });
    return new Response("ok", { status: 200, headers: corsHeaders });
  }
  if (req.method !== "GET") {
    return new Response(JSON.stringify({ error: "Méthode non autorisée" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  if (!originAllowed) {
    return new Response(JSON.stringify({ error: "Origine non autorisée" }), {
      status: 403,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const rl = checkRateLimit(req);
  if (!rl.allowed) {
    return new Response(JSON.stringify({ error: "Trop de requêtes. Réessayez dans une minute." }), {
      status: 429,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
        "Retry-After": String(rl.retryAfterSeconds),
      },
    });
  }

  try {
    const url = new URL(req.url);
    const q = (url.searchParams.get("q") ?? "").trim().slice(0, 300);
    const rawSize = Number(url.searchParams.get("size") ?? "6");
    const size = Number.isFinite(rawSize) ? String(Math.min(50, Math.max(1, Math.floor(rawSize)))) : "6";
    const rawIdcc = (url.searchParams.get("idcc") ?? "").trim();

    if (!q) {
      return new Response(JSON.stringify({ hits: { hits: [] } }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (rawIdcc && !/^\d{1,5}$/.test(rawIdcc)) {
      return new Response(JSON.stringify({ error: "Paramètre idcc invalide" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const params = new URLSearchParams({ q, size });
    if (rawIdcc) params.set("idcc", rawIdcc);

    const upstream = await fetch(`${CTN_BASE}/api/search?${params}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });

    const data = await upstream.json().catch(() => ({}));
    return new Response(JSON.stringify(data), {
      status: upstream.ok ? 200 : 502,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("[ctn-proxy] error", err);
    return new Response(JSON.stringify({ error: "Service Code du travail numérique indisponible" }), {
      status: 502,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
