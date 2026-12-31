export const MAX_AVENT_BODY_BYTES = 16 * 1024;
export const EMAIL_REGEX = /^[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})+$/i;
export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const AVENT_ADMIN_ROLES = ["admin", "secretaire", "representant"] as const;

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

export interface AventSubscriberRow {
  id: string;
  email: string;
  unsubscribe_token?: string | null;
}

export interface AventReminderDeps {
  allowedOrigins?: readonly string[];
  siteUrl: string;
  parisDate?: () => { y: number; m: number; d: number };
  checkPublicRateLimit: (
    clientIp: string,
    action: "subscribe" | "unsubscribe",
  ) => Promise<{ ok: boolean; allowed: boolean; retryAfterSeconds?: number }>;
  findReminderByEmail: (
    email: string,
  ) => Promise<{ ok: boolean; row: { id: string; is_active: boolean } | null }>;
  reactivateReminder: (id: string, token: string) => Promise<{ ok: boolean }>;
  createReminder: (email: string, token: string) => Promise<{ ok: boolean }>;
  unsubscribeByToken: (token: string) => Promise<{ ok: boolean }>;
  getCronSecret: () => Promise<{ ok: boolean; secret: string | null }>;
  getCallerRoles: (authHeader: string) => Promise<{ ok: boolean; roles: string[] }>;
  listPendingSubscribers: (
    dayStartIso: string,
  ) => Promise<{ ok: boolean; subscribers: AventSubscriberRow[] }>;
  markSent: (ids: string[]) => Promise<void>;
  sendBatch: (
    items: Array<{ email: string; subject: string; html: string }>,
  ) => Promise<boolean>;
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
      // Ignore invalid origin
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
    "Access-Control-Allow-Headers": "content-type, authorization, x-cron-secret, apikey, x-client-info",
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

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0 && a.length > 0;
}

export function defaultParisParts(): { y: number; m: number; d: number } {
  const raw = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const [y, m, d] = raw.split("-").map(Number);
  return { y, m, d };
}

export function wrapAventHtml(bodyHtml: string, unsubUrl: string): string {
  return `<!DOCTYPE html>
<html lang="fr">
<head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /></head>
<body style="margin:0;padding:0;background:#241812;font-family:Arial,Helvetica,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#241812;padding:32px 16px;">
    <tr><td>
      <table width="600" align="center" cellpadding="0" cellspacing="0" style="background:#f6ead3;border-radius:12px;overflow:hidden;max-width:600px;width:100%;">
        <tr>
          <td style="background:#b3402f;padding:24px 40px;text-align:center;">
            <div style="margin-bottom:12px;"><img src="https://focomues-iliad.fr/logo-focom.png" width="76" height="76" alt="FO COM UES ILIAD" style="display:inline-block;width:76px;height:76px;background:#ffffff;border-radius:12px;padding:6px;" /></div>
            <h1 style="color:#f6ead3;margin:0;font-size:20px;font-weight:700;">Calendrier de l'Avent FO COM</h1>
          </td>
        </tr>
        <tr><td style="padding:36px 40px;color:#3a2a1e;line-height:1.7;font-size:15px;">
          ${bodyHtml}
        </td></tr>
        <tr>
          <td style="background:#efe0c2;padding:18px 40px;text-align:center;border-top:1px solid #d9c19a;">
            <p style="color:#8a6a3a;font-size:11px;margin:0 0 6px;">
              Vous recevez cet email car vous avez demandé à être rappelé chaque jour du calendrier de l'Avent de la FO COM UES Iliad (consentement explicite). Désinscription possible à tout moment.
            </p>
            <p style="margin:0;">
              <a href="${unsubUrl}" style="color:#b3402f;font-size:12px;font-weight:bold;">Se désinscrire</a>
            </p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

async function readBoundedJson(
  req: Request,
  maxBytes = MAX_AVENT_BODY_BYTES,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; status: number; error: string }> {
  const cl = req.headers.get("content-length");
  if (cl !== null) {
    const parsedLen = Number(cl);
    if (!Number.isFinite(parsedLen) || parsedLen < 0) {
      return { ok: false, status: 400, error: "En-tête Content-Length invalide" };
    }
    if (parsedLen > maxBytes) {
      return { ok: false, status: 413, error: "Requête trop volumineuse" };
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
        return { ok: false, status: 413, error: "Requête trop volumineuse" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, error: "Requête illisible" };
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
      return { ok: false, status: 400, error: "Corps JSON invalide" };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, status: 400, error: "Corps JSON invalide" };
  }
}

export async function handleAventReminder(
  req: Request,
  deps: AventReminderDeps,
): Promise<Response> {
  const allowedOrigins = deps.allowedOrigins ?? DEFAULT_ALLOWED_ORIGINS;
  const origin = req.headers.get("Origin");
  const corsHeaders = buildCorsHeaders(origin, allowedOrigins);
  const json = (data: unknown, status = 200, extraHeaders?: Record<string, string>) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json", ...extraHeaders },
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

  const url = new URL(req.url);
  const clientIp = extractClientIp(req);

  try {
    // 1. /subscribe — rate-limité + anti-énumération (ne révèle plus `already: true`)
    if (url.pathname.endsWith("/subscribe")) {
      const rate = await deps.checkPublicRateLimit(clientIp, "subscribe");
      if (!rate.ok) return json({ error: "Service temporairement indisponible" }, 503);
      if (!rate.allowed) {
        return json(
          { error: "Trop de tentatives. Réessayez plus tard." },
          429,
          { "Retry-After": String(rate.retryAfterSeconds ?? 900) },
        );
      }

      const parsed = await readBoundedJson(req);
      if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
      const email = typeof parsed.data.email === "string" ? parsed.data.email.trim().toLowerCase() : "";
      if (!EMAIL_REGEX.test(email) || email.length > 254) {
        return json({ error: "Adresse email invalide" }, 400);
      }

      const existing = await deps.findReminderByEmail(email);
      if (!existing.ok) return json({ error: "Service temporairement indisponible" }, 503);

      // Anti-énumération : retourne exactement `{ success: true }` si déjà actif
      if (existing.row?.is_active) {
        return json({ success: true });
      }

      const token = crypto.randomUUID();
      if (existing.row) {
        const reactivated = await deps.reactivateReminder(existing.row.id, token);
        if (!reactivated.ok) return json({ error: "Inscription impossible" }, 500);
      } else {
        const created = await deps.createReminder(email, token);
        if (!created.ok) return json({ error: "Inscription impossible" }, 500);
      }

      await deps.sendBatch([
        {
          email,
          subject: "Calendrier de l'Avent : rappel activé",
          html: wrapAventHtml(
            `<h2 style="margin:0 0 12px;font-size:18px;">C'est noté !</h2>
             <p style="margin:0 0 16px;">Vous recevrez chaque matin du <strong>1er au 24 décembre</strong> un email pour vous rappeler d'ouvrir la case du jour du calendrier de l'Avent. À très vite !</p>
             <p style="text-align:center;margin:28px 0;">
               <a href="${deps.siteUrl}/avent" style="background:#b3402f;color:#f6ead3;text-decoration:none;padding:13px 32px;border-radius:10px;font-weight:bold;font-size:15px;">Voir le calendrier</a>
             </p>`,
            `${deps.siteUrl}/avent?desinscription=${encodeURIComponent(token)}`,
          ),
        },
      ]);

      return json({ success: true });
    }

    // 2. /unsubscribe — rate-limité, idempotent, anti-énumération
    if (url.pathname.endsWith("/unsubscribe")) {
      const rate = await deps.checkPublicRateLimit(clientIp, "unsubscribe");
      if (!rate.ok) return json({ error: "Service temporairement indisponible" }, 503);
      if (!rate.allowed) {
        return json(
          { error: "Trop de tentatives. Réessayez plus tard." },
          429,
          { "Retry-After": String(rate.retryAfterSeconds ?? 900) },
        );
      }

      const parsed = await readBoundedJson(req);
      if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
      const token = typeof parsed.data.token === "string" ? parsed.data.token.trim() : "";
      if (!token || token.length > 200 || !/^[A-Za-z0-9_-]+$/.test(token)) {
        return json({ error: "Jeton manquant ou invalide" }, 400);
      }

      await deps.unsubscribeByToken(token);
      return json({ success: true });
    }

    // 3. /send — x-cron-secret en temps constant OU gestionnaire connecté (admin/secretaire/representant)
    if (url.pathname.endsWith("/send")) {
      const cronSecret = (req.headers.get("x-cron-secret") ?? "").trim();
      const authHeader = req.headers.get("Authorization") ?? "";
      let authorized = false;

      if (cronSecret.length >= 16) {
        const stored = await deps.getCronSecret();
        if (stored.ok && stored.secret && stored.secret.length >= 16) {
          authorized = timingSafeEqualStrings(stored.secret, cronSecret);
        }
      } else if (authHeader.startsWith("Bearer ")) {
        const roleLookup = await deps.getCallerRoles(authHeader);
        authorized =
          roleLookup.ok &&
          roleLookup.roles.some((r) => (AVENT_ADMIN_ROLES as readonly string[]).includes(r));
      }

      if (!authorized) return json({ error: "Non autorisé" }, 401);

      const { y, m, d } = (deps.parisDate ?? defaultParisParts)();
      if (y !== 2026 || m !== 12 || d < 1 || d > 24) {
        return json({ skipped: true, reason: "hors période de l'événement" });
      }

      const dayStartIso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}T00:00:00+01:00`;
      const pending = await deps.listPendingSubscribers(dayStartIso);
      if (!pending.ok) return json({ error: "Lecture des abonnés indisponible" }, 503);
      if (pending.subscribers.length === 0) {
        return json({ success: true, sent: 0, day: d });
      }

      const subject = `Calendrier de l'Avent : Jour ${d}, la case est ouverte !`;
      const sentIds: string[] = [];
      let okAll = true;
      for (let i = 0; i < pending.subscribers.length; i += 50) {
        const chunk = pending.subscribers.slice(i, i + 50);
        const items = chunk.map((sub) => ({
          email: sub.email,
          subject,
          html: wrapAventHtml(
            `<h2 style="margin:0 0 12px;font-size:18px;">Jour ${d} : la case est ouverte !</h2>
             <p style="margin:0 0 16px;">Une nouvelle case vient de se déverrouiller : le quiz du jour vous attend, avec sa surprise (fait marquant, citation ou anecdote du monde du travail).</p>
             <p style="text-align:center;margin:28px 0;">
               <a href="${deps.siteUrl}/avent" style="background:#b3402f;color:#f6ead3;text-decoration:none;padding:13px 32px;border-radius:10px;font-weight:bold;font-size:15px;">Ouvrir la case du jour</a>
             </p>
             <p style="margin:0;font-size:13px;">Les cases des jours précédents restent ouvertes : rattrapez-les quand vous voulez.</p>`,
            `${deps.siteUrl}/avent?desinscription=${encodeURIComponent(sub.unsubscribe_token ?? "")}`,
          ),
        }));
        const ok = await deps.sendBatch(items);
        if (ok) sentIds.push(...chunk.map((s) => s.id).filter((id) => UUID_REGEX.test(id)));
        else okAll = false;
      }

      if (sentIds.length > 0) {
        await deps.markSent(sentIds);
      }
      return json({ success: okAll, sent: sentIds.length, day: d });
    }

    return json({ error: "Route inconnue" }, 404);
  } catch (err) {
    console.error("[avent-reminder] unexpected error:", err);
    return json({ error: "Erreur interne" }, 500);
  }
}
