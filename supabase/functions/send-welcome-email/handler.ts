export const MAX_WELCOME_BODY_BYTES = 16 * 1024; // 16 KiB
export const MAX_SUBSCRIPTION_AGE_MS = 15 * 60 * 1000; // 15 min freshness window
export const EMAIL_REGEX = /^[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})+$/i;
export const TOKEN_REGEX = /^[A-Za-z0-9_-]{16,128}$/;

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

export interface SubscriberRow {
  id: string;
  email: string;
  is_active: boolean;
  subscribed_at?: string | null;
}

export interface SendWelcomeEmailDeps {
  allowedOrigins?: readonly string[];
  siteUrl: string;
  fromEmail: string;
  hasResendKey: boolean;
  now?: () => number;
  checkIpRateLimit: (clientIp: string) => Promise<{ ok: boolean; allowed: boolean; retryAfterSeconds?: number }>;
  findSubscriber: (
    email: string,
    unsubscribeToken: string,
  ) => Promise<{ ok: boolean; subscriber: SubscriberRow | null }>;
  claimWelcomeEmailSend: (
    subscriberId: string,
  ) => Promise<{ ok: boolean; claimed: boolean }>;
  releaseWelcomeEmailClaim: (subscriberId: string) => Promise<void>;
  sendWelcomeEmail: (params: {
    from: string;
    to: string;
    subject: string;
    html: string;
  }) => Promise<{ ok: boolean }>;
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

function buildWelcomeHtml(siteUrl: string, unsubscribeUrl: string): string {
  const displayUrl = siteUrl.replace(/^https?:\/\//i, "");
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Bienvenue dans la newsletter FOCOM UES ILIAD</title>
</head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;padding:32px 16px;">
    <tr><td>
      <table width="600" align="center" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.08);max-width:100%;">
        <tr>
          <td style="background:#dc2626;padding:32px 40px;text-align:center;">
            <div style="margin-bottom:14px;"><img src="https://focomues-iliad.fr/logo-focom.png" width="80" height="80" alt="FO COM UES ILIAD" style="display:inline-block;width:80px;height:80px;background:#ffffff;border-radius:12px;padding:6px;" /></div>
            <h1 style="color:#ffffff;margin:0;font-size:22px;font-weight:700;letter-spacing:0.5px;">FOCOM UES ILIAD</h1>
            <p style="color:rgba(255,255,255,0.85);margin:6px 0 0;font-size:13px;">Fédération des Organisations de Communication</p>
          </td>
        </tr>
        <tr>
          <td style="padding:40px;">
            <h2 style="color:#0f172a;font-size:20px;margin:0 0 16px;">Bienvenue dans notre newsletter&nbsp;!</h2>
            <p style="color:#475569;line-height:1.7;margin:0 0 16px;">
              Merci de vous être abonné à la newsletter <strong>FOCOM UES ILIAD</strong>. Vous recevrez désormais
              nos actualités, informations syndicales et communications importantes directement dans votre boîte mail.
            </p>
            <p style="color:#475569;line-height:1.7;margin:0 0 32px;">
              Votre syndicat FO COM UES ILIAD défend vos droits et vous tient informé des dernières actualités
              concernant Free, Free Mobile, Free Réseau et l'ensemble du groupe Iliad.
            </p>
            <table cellpadding="0" cellspacing="0" style="margin:0 auto;">
              <tr>
                <td style="background:#dc2626;border-radius:8px;">
                  <a href="${siteUrl}" style="display:inline-block;padding:14px 28px;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;">
                    Visiter notre site
                  </a>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td style="background:#f1f5f9;padding:24px 40px;text-align:center;border-top:1px solid #e2e8f0;">
            <p style="color:#94a3b8;font-size:12px;margin:0 0 8px;">
              Vous recevez cet email car vous vous êtes abonné sur
              <a href="${siteUrl}" style="color:#dc2626;">${displayUrl}</a>
            </p>
            <p style="margin:0;">
              <a href="${unsubscribeUrl}" style="color:#94a3b8;font-size:12px;text-decoration:underline;">
                Se désabonner
              </a>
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
  maxBytes = MAX_WELCOME_BODY_BYTES,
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
  if (!req.body) return { ok: false, status: 400, error: "Paramètres manquants" };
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

export async function handleSendWelcomeEmail(
  req: Request,
  deps: SendWelcomeEmailDeps,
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
  if (!deps.hasResendKey) return json({ error: "Service d'envoi indisponible" }, 503);

  try {
    const parsed = await readBoundedJson(req);
    if (!parsed.ok) return json({ error: parsed.error }, parsed.status);

    const rawEmail = typeof parsed.data.email === "string" ? parsed.data.email.trim().toLowerCase() : "";
    const rawToken = typeof parsed.data.unsubscribeToken === "string" ? parsed.data.unsubscribeToken.trim() : "";

    if (!EMAIL_REGEX.test(rawEmail) || rawEmail.length > 254 || !TOKEN_REGEX.test(rawToken)) {
      return json({ error: "Paramètres invalides" }, 400);
    }

    const clientIp = extractClientIp(req);
    const rateCheck = await deps.checkIpRateLimit(clientIp);
    if (!rateCheck.ok) {
      return json({ error: "Service temporairement indisponible" }, 503);
    }
    if (!rateCheck.allowed) {
      return json(
        { error: "Trop de tentatives. Réessayez plus tard." },
        429,
        { "Retry-After": String(rateCheck.retryAfterSeconds ?? 900) },
      );
    }

    const subLookup = await deps.findSubscriber(rawEmail, rawToken);
    if (!subLookup.ok) return json({ error: "Service temporairement indisponible" }, 503);
    const subscriber = subLookup.subscriber;
    if (!subscriber || !subscriber.is_active) {
      return json({ error: "Abonnement newsletter invalide" }, 403);
    }

    // SEC-C09 : Bloque le rejeu d'anciens jetons de désinscription (> 15 min)
    const nowMs = (deps.now ?? (() => Date.now()))();
    if (subscriber.subscribed_at) {
      const subscribedMs = new Date(subscriber.subscribed_at).getTime();
      if (Number.isFinite(subscribedMs) && nowMs - subscribedMs > MAX_SUBSCRIPTION_AGE_MS) {
        return json({ error: "Ce lien d'inscription a expiré pour l'email de bienvenue" }, 403);
      }
    }

    // SEC-C09 : Idempotence persistante — un seul email de bienvenue par abonnement
    const claim = await deps.claimWelcomeEmailSend(subscriber.id);
    if (!claim.ok) return json({ error: "Service temporairement indisponible" }, 503);
    if (!claim.claimed) {
      return json({ success: true, alreadySent: true });
    }

    const unsubscribeUrl = `${deps.siteUrl}/newsletter/unsubscribe?token=${encodeURIComponent(rawToken)}`;
    const html = buildWelcomeHtml(deps.siteUrl, unsubscribeUrl);
    const sent = await deps.sendWelcomeEmail({
      from: deps.fromEmail.includes("<") ? deps.fromEmail : `FOCOM UES ILIAD <${deps.fromEmail}>`,
      to: subscriber.email,
      subject: "Bienvenue dans la newsletter FOCOM UES ILIAD",
      html,
    });

    if (!sent.ok) {
      await deps.releaseWelcomeEmailClaim(subscriber.id).catch(() => {});
      return json({ error: "Erreur envoi email" }, 502);
    }

    return json({ success: true });
  } catch (err) {
    console.error("[send-welcome-email] unexpected error:", err);
    return json({ error: "Erreur serveur" }, 500);
  }
}
