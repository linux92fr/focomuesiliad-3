export const NEWSLETTER_ALLOWED_ROLES = [
  "admin",
  "secretaire",
  "representant",
  "redacteur",
] as const;

export const NEWSLETTER_BATCH_SIZE = 20;
export const MAX_SEND_ALL_RECIPIENTS = 5_000;
export const MAX_NEWSLETTER_JSON_BYTES = 256 * 1024; // 256 KiB
export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const POSTGREST_SAFE_EMAIL_REGEX =
  /^[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})+$/i;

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

export interface NewsletterRecord {
  id: string;
  subject: string;
  body_html: string;
}

export interface NewsletterSubscriber {
  email: string;
  unsubscribe_token?: string | null;
}

export interface SendNewsletterSelectedDeps {
  allowedOrigins?: readonly string[];
  siteUrl: string;
  fromEmail: string;
  hasResendKey: boolean;
  getCaller: (authHeader: string) => Promise<{ id: string } | null>;
  getUserRoles: (userId: string) => Promise<{ ok: boolean; roles: string[] }>;
  hasRunningSend: (newsletterId: string) => Promise<{ ok: boolean; running: boolean }>;
  getNewsletter: (newsletterId: string) => Promise<{ ok: boolean; newsletter: NewsletterRecord | null }>;
  getAllActiveSubscribers: () => Promise<{ ok: boolean; subscribers: NewsletterSubscriber[] }>;
  getActiveSubscribersByEmails: (
    emails: string[],
  ) => Promise<{ ok: boolean; subscribers: NewsletterSubscriber[] }>;
  createSendRecord: (record: {
    newsletter_id: string;
    sent_by: string;
    total_recipients: number;
  }) => Promise<{ ok: boolean; sendId?: string }>;
  sendEmailBatch: (
    emails: Array<{ from: string; to: string[]; subject: string; html: string }>,
  ) => Promise<{ ok: boolean; errorDetail?: string }>;
  finalizeSendRecord: (
    sendId: string,
    update: {
      status: "completed" | "partial" | "failed";
      successful_sends: number;
      failed_sends: number;
      error_details: string | null;
    },
  ) => Promise<void>;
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

export function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value.trim());
}

export function validateRecipientEmails(
  raw: unknown,
  maxRecipients = NEWSLETTER_BATCH_SIZE,
): { ok: true; emails: string[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) {
    return { ok: false, error: "Aucun destinataire sélectionné." };
  }
  const seen = new Set<string>();
  for (const entry of raw) {
    if (typeof entry !== "string") {
      return { ok: false, error: "Adresse email de destinataire invalide." };
    }
    const normalized = entry.trim().toLowerCase();
    if (
      normalized.length === 0 ||
      normalized.length > 254 ||
      !POSTGREST_SAFE_EMAIL_REGEX.test(normalized)
    ) {
      return { ok: false, error: "Adresse email de destinataire invalide." };
    }
    seen.add(normalized);
  }
  const emails = Array.from(seen);
  if (emails.length === 0) {
    return { ok: false, error: "Aucun destinataire sélectionné." };
  }
  if (emails.length > maxRecipients) {
    return {
      ok: false,
      error: `Maximum ${maxRecipients} destinataires par envoi sélectionné.`,
    };
  }
  return { ok: true, emails };
}

export function buildSafePostgrestEmailInFilter(validatedEmails: readonly string[]): string {
  for (const email of validatedEmails) {
    if (!POSTGREST_SAFE_EMAIL_REGEX.test(email) || email.length > 254) {
      throw new Error("Unsafe email in PostgREST filter");
    }
  }
  return `in.(${validatedEmails.map((email) => encodeURIComponent(`"${email}"`)).join(",")})`;
}

export function sanitizeHeaderText(value: unknown, maxLength = 200): string {
  return String(value ?? "")
    .replace(/[\r\n\0]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

export function normalizeFromEmail(value: string): string {
  const safe = sanitizeHeaderText(value, 200);
  if (safe.includes("<") && safe.includes(">")) return safe;
  if (safe.includes("@")) return `FO COM UES ILIAD <${safe}>`;
  return safe;
}

export function wrapSelectedHtml(bodyHtml: string, unsubUrl: string, siteUrl: string): string {
  const displayUrl = siteUrl.replace(/^https?:\/\//i, "");
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>FO COM UES ILIAD</title>
</head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif;color:#1f2937;">
  <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#f3f4f6;padding:28px 12px;">
    <tr>
      <td align="center">
        <table width="640" cellpadding="0" cellspacing="0" role="presentation" style="width:640px;max-width:100%;background:#ffffff;border-radius:22px;overflow:hidden;border:1px solid #e5e7eb;box-shadow:0 18px 45px rgba(15,23,42,0.12);">
          <tr>
            <td style="background:linear-gradient(135deg,#8e0000 0%,#c62828 45%,#ff5f52 100%);padding:30px 34px 26px;">
              <table width="100%" cellpadding="0" cellspacing="0" role="presentation">
                <tr>
                  <td style="vertical-align:middle;">
                    <img src="https://focomues-iliad.fr/logo-focom.png" width="64" height="64" alt="FO COM UES ILIAD" style="display:inline-block;vertical-align:middle;width:64px;height:64px;background:#ffffff;border-radius:16px;padding:4px;" />
                    <div style="display:inline-block;vertical-align:middle;margin-left:12px;">
                      <p style="margin:0;color:#ffffff;font-size:20px;font-weight:900;letter-spacing:-0.3px;">FO COM UES ILIAD</p>
                      <p style="margin:5px 0 0;color:rgba(255,255,255,0.86);font-size:13px;font-weight:600;">Informer · Défendre · Agir</p>
                    </div>
                  </td>
                </tr>
              </table>
              <div style="margin-top:26px;padding-top:18px;border-top:1px solid rgba(255,255,255,0.28);">
                <p style="margin:0;color:#ffffff;font-size:28px;line-height:1.2;font-weight:900;letter-spacing:-0.7px;">Newsletter FO COM</p>
                <p style="margin:8px 0 0;color:rgba(255,255,255,0.88);font-size:14px;line-height:1.5;">L’essentiel de l’actualité sociale et syndicale du groupe ILIAD.</p>
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:32px 34px 18px;background:#ffffff;">
              <div style="border-left:5px solid #c62828;background:#fff7f7;border-radius:0 16px 16px 0;padding:14px 18px;margin-bottom:24px;">
                <p style="margin:0;color:#8e0000;font-size:13px;line-height:1.5;font-weight:700;">Message envoyé aux abonnés de la newsletter FO COM UES ILIAD.</p>
              </div>
              <div style="font-size:16px;line-height:1.75;color:#334155;">
                ${bodyHtml}
              </div>
              <div style="text-align:center;margin:30px 0 10px;">
                <a href="${siteUrl}" style="display:inline-block;background:#c62828;color:#ffffff;text-decoration:none;font-weight:800;font-size:14px;border-radius:999px;padding:13px 22px;box-shadow:0 8px 18px rgba(198,40,40,0.25);">Accéder au site FO COM</a>
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:22px 34px;background:#111827;color:#d1d5db;">
              <table width="100%" cellpadding="0" cellspacing="0" role="presentation">
                <tr>
                  <td style="font-size:12px;line-height:1.6;color:#d1d5db;">
                    <p style="margin:0 0 8px;font-weight:800;color:#ffffff;">FO COM UES ILIAD</p>
                    <p style="margin:0;color:#9ca3af;">Vous recevez cet email car vous êtes abonné à notre newsletter.</p>
                    <p style="margin:10px 0 0;">
                      <a href="${siteUrl}" style="color:#ffffff;text-decoration:none;font-weight:700;">${displayUrl}</a>
                      <span style="color:#6b7280;"> · </span>
                      <a href="${unsubUrl}" style="color:#ffb4b4;text-decoration:underline;">Se désabonner</a>
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function readBoundedJson(
  req: Request,
  maxBytes = MAX_NEWSLETTER_JSON_BYTES,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; status: number; error: string }> {
  const cl = req.headers.get("content-length");
  if (cl !== null) {
    const parsedLen = Number(cl);
    if (!Number.isFinite(parsedLen) || parsedLen < 0) {
      return { ok: false, status: 400, error: "En-tête Content-Length invalide." };
    }
    if (parsedLen > maxBytes) {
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
    return { ok: false, status: 400, error: "Lecture de la requête impossible." };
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

export async function handleSendNewsletterSelected(
  req: Request,
  deps: SendNewsletterSelectedDeps,
): Promise<Response> {
  const allowedOrigins = deps.allowedOrigins ?? DEFAULT_ALLOWED_ORIGINS;
  const origin = req.headers.get("Origin");
  const corsHeaders = buildCorsHeaders(origin, allowedOrigins);
  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  if (req.method === "OPTIONS") {
    if (origin && !isOriginAllowed(origin, allowedOrigins)) {
      return new Response("Forbidden", { status: 403, headers: corsHeaders });
    }
    return new Response("ok", { status: 200, headers: corsHeaders });
  }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (origin && !isOriginAllowed(origin, allowedOrigins)) {
    return json({ error: "Origine non autorisée" }, 403);
  }
  if (!deps.hasResendKey) return json({ error: "Service d'envoi non configuré" }, 503);

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return json({ error: "Non autorisé" }, 401);

  const caller = await deps.getCaller(authHeader);
  if (!caller || !isValidUuid(caller.id)) return json({ error: "Token invalide" }, 401);

  const roleLookup = await deps.getUserRoles(caller.id);
  if (!roleLookup.ok) return json({ error: "Vérification des droits indisponible" }, 503);

  const hasPermission = roleLookup.roles.some((r) =>
    (NEWSLETTER_ALLOWED_ROLES as readonly string[]).includes(r)
  );
  if (!hasPermission) return json({ error: "Accès refusé" }, 403);
  const isAdmin = roleLookup.roles.includes("admin");

  const parsed = await readBoundedJson(req);
  if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
  const payload = parsed.data;

  const newsletterId = typeof payload.newsletterId === "string" ? payload.newsletterId.trim() : "";
  if (!isValidUuid(newsletterId)) {
    return json({ error: "newsletterId invalide (UUID requis)" }, 400);
  }

  const sendAll = payload.sendAll === true;
  if (sendAll && !isAdmin) {
    return json(
      { error: "Seuls les administrateurs peuvent envoyer une newsletter à tous les abonnés." },
      403,
    );
  }

  let recipientEmails: string[] = [];
  if (!sendAll) {
    const validated = validateRecipientEmails(payload.recipientEmails, NEWSLETTER_BATCH_SIZE);
    if (!validated.ok) return json({ error: validated.error }, 400);
    recipientEmails = validated.emails;
  }

  const runningCheck = await deps.hasRunningSend(newsletterId);
  if (!runningCheck.ok) {
    return json({ error: "Vérification d'envoi en cours indisponible" }, 503);
  }
  if (runningCheck.running) {
    return json({ error: "Un envoi de cette newsletter est déjà en cours." }, 409);
  }

  const nlLookup = await deps.getNewsletter(newsletterId);
  if (!nlLookup.ok) return json({ error: "Impossible de charger la newsletter" }, 503);
  if (!nlLookup.newsletter) return json({ error: "Newsletter introuvable" }, 404);
  const newsletter = nlLookup.newsletter;

  const subsLookup = sendAll
    ? await deps.getAllActiveSubscribers()
    : await deps.getActiveSubscribersByEmails(recipientEmails);
  if (!subsLookup.ok) return json({ error: "Impossible de charger les abonnés" }, 503);

  const subscribers = subsLookup.subscribers;
  if (!sendAll && subscribers.length !== recipientEmails.length) {
    return json(
      {
        error: "Certains destinataires sélectionnés ne sont pas actifs ou n'existent plus.",
        requestedRecipients: recipientEmails.length,
        activeRecipients: subscribers.length,
      },
      400,
    );
  }
  if (subscribers.length === 0) {
    return json({ error: "Aucun abonné actif disponible." }, 400);
  }
  if (subscribers.length > MAX_SEND_ALL_RECIPIENTS) {
    return json(
      { error: `Plafond de sécurité atteint (${MAX_SEND_ALL_RECIPIENTS} destinataires maximum).` },
      400,
    );
  }

  const createdSend = await deps.createSendRecord({
    newsletter_id: newsletterId,
    sent_by: caller.id,
    total_recipients: subscribers.length,
  });
  if (!createdSend.ok) {
    return json({ error: "Impossible d'enregistrer le journal d'envoi" }, 503);
  }

  const safeSubject = sanitizeHeaderText(newsletter.subject, 200) || "Newsletter FO COM UES ILIAD";
  let successful = 0;
  let failed = 0;
  const failureDetails: string[] = [];

  for (let offset = 0; offset < subscribers.length; offset += NEWSLETTER_BATCH_SIZE) {
    const chunk = subscribers.slice(offset, offset + NEWSLETTER_BATCH_SIZE);
    const emails = chunk.map((sub) => {
      const unsubParam = sub.unsubscribe_token
        ? `token=${encodeURIComponent(sub.unsubscribe_token)}`
        : `email=${encodeURIComponent(sub.email)}`;
      return {
        from: deps.fromEmail,
        to: [sub.email],
        subject: safeSubject,
        html: wrapSelectedHtml(
          newsletter.body_html,
          `${deps.siteUrl}/newsletter/unsubscribe?${unsubParam}`,
          deps.siteUrl,
        ),
      };
    });

    const batchRes = await deps.sendEmailBatch(emails);
    if (batchRes.ok) {
      successful += chunk.length;
    } else {
      failed += chunk.length;
      if (batchRes.errorDetail) failureDetails.push(batchRes.errorDetail.slice(0, 500));
    }
  }

  const success = failed === 0;
  const partial = successful > 0 && failed > 0;
  const details = failureDetails.length > 0 ? failureDetails.join("\n").slice(0, 2000) : null;

  if (createdSend.sendId) {
    await deps.finalizeSendRecord(createdSend.sendId, {
      status: success ? "completed" : partial ? "partial" : "failed",
      successful_sends: successful,
      failed_sends: failed,
      error_details: details,
    });
  }

  if (!success) {
    return json({ error: "Erreur lors de l'envoi de la newsletter" }, 502);
  }

  return json({
    success,
    partial,
    totalRecipients: subscribers.length,
    successfulSends: successful,
    failedSends: failed,
    requestedRecipients: sendAll ? subscribers.length : recipientEmails.length,
    sendAll,
    functionName: "send-newsletter-selected",
  });
}
