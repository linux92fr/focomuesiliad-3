export const NEWSLETTER_ALLOWED_ROLES = [
  "admin",
  "secretaire",
  "representant",
  "redacteur",
] as const;

export const MAX_NEWSLETTER_JSON_BYTES = 256 * 1024; // 256 KiB
export const MAX_SELECTED_RECIPIENTS = 20;
export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Rejette virgules, parenthèses, guillemets, &, =, *, espaces et caractères de contrôle (anti-injection PostgREST SEC-C08)
export const STRICT_EMAIL_REGEX =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})+$/i;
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

export interface SendNewsletterDeps {
  allowedOrigins?: readonly string[];
  siteUrl: string;
  fromEmail: string;
  hasResendKey: boolean;
  getCaller: (authHeader: string) => Promise<{ id: string } | null>;
  getUserRoles: (userId: string) => Promise<{ ok: boolean; roles: string[] }>;
  hasRunningSend: (newsletterId: string) => Promise<{ ok: boolean; running: boolean }>;
  getNewsletter: (newsletterId: string) => Promise<{ ok: boolean; newsletter: NewsletterRecord | null }>;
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
  ) => Promise<{ ok: boolean }>;
  finalizeSendRecord: (
    sendId: string,
    update: { status: "completed" | "failed"; successful_sends: number; failed_sends: number },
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

export function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value.trim());
}

/**
 * SEC-C08 : Valide et normalise une liste d'adresses email en bloquant tout caractère
 * susceptible d'altérer un filtre PostgREST (virgules, parenthèses, guillemets, &, =, *).
 */
export function validateRecipientEmails(
  raw: unknown,
  maxRecipients = MAX_SELECTED_RECIPIENTS,
): { ok: true; emails: string[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) {
    return { ok: false, error: "Aucun destinataire sélectionné. recipientEmails est obligatoire." };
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
    return { ok: false, error: "Aucun destinataire sélectionné. recipientEmails est obligatoire." };
  }
  if (emails.length > maxRecipients) {
    return {
      ok: false,
      error: `Maximum ${maxRecipients} destinataires par envoi. Faites plusieurs sélections.`,
    };
  }
  return { ok: true, emails };
}

/** Construit un filtre PostgREST `in.(...)` encodé après validation stricte des emails. */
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

export function wrapNewsletterHtml(bodyHtml: string, unsubUrl: string, siteUrl: string): string {
  const displayUrl = siteUrl.replace(/^https?:\/\//i, "");
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;padding:32px 16px;">
    <tr><td>
      <table width="600" align="center" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.08);max-width:100%;">
        <tr>
          <td style="background:#dc2626;padding:24px 40px;text-align:center;">
            <div style="margin-bottom:12px;"><img src="https://focomues-iliad.fr/logo-focom.png" width="76" height="76" alt="FO COM UES ILIAD" style="display:inline-block;width:76px;height:76px;background:#ffffff;border-radius:12px;padding:6px;" /></div>
            <h1 style="color:#ffffff;margin:0;font-size:20px;font-weight:700;">FO COM UES ILIAD</h1>
          </td>
        </tr>
        <tr>
          <td style="padding:40px;color:#475569;line-height:1.7;">
            ${bodyHtml}
          </td>
        </tr>
        <tr>
          <td style="background:#f1f5f9;padding:20px 40px;text-align:center;border-top:1px solid #e2e8f0;">
            <p style="color:#94a3b8;font-size:12px;margin:0 0 6px;">
              Vous recevez cet email car vous êtes abonné à la newsletter FO COM UES ILIAD.
            </p>
            <p style="margin:0;">
              <a href="${unsubUrl}" style="color:#dc2626;font-size:12px;">Se désabonner</a>
              &nbsp;·&nbsp;
              <a href="${siteUrl}" style="color:#94a3b8;font-size:12px;">${displayUrl}</a>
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

export async function handleSendNewsletter(
  req: Request,
  deps: SendNewsletterDeps,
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
  if (payload.sendAll === true) {
    return json(
      { error: "Envoi global désactivé par sécurité. Sélectionnez explicitement les destinataires." },
      400,
    );
  }

  const force = payload.force === true;
  if (force && !isAdmin) {
    return json(
      { error: "Seuls les administrateurs peuvent forcer l'envoi d'une newsletter déjà en cours." },
      403,
    );
  }

  const validatedEmails = validateRecipientEmails(payload.recipientEmails, MAX_SELECTED_RECIPIENTS);
  if (!validatedEmails.ok) return json({ error: validatedEmails.error }, 400);
  const recipientEmails = validatedEmails.emails;

  const runningCheck = await deps.hasRunningSend(newsletterId);
  if (!runningCheck.ok) {
    return json({ error: "Vérification d'envoi en cours indisponible" }, 503);
  }
  if (!force && runningCheck.running) {
    return json({ error: "Un envoi de cette newsletter est déjà en cours." }, 409);
  }

  const nlLookup = await deps.getNewsletter(newsletterId);
  if (!nlLookup.ok) return json({ error: "Impossible de charger la newsletter" }, 503);
  if (!nlLookup.newsletter) return json({ error: "Newsletter introuvable" }, 404);
  const newsletter = nlLookup.newsletter;

  const subsLookup = await deps.getActiveSubscribersByEmails(recipientEmails);
  if (!subsLookup.ok) return json({ error: "Impossible de charger les abonnés" }, 503);
  const subscribers = subsLookup.subscribers;
  if (subscribers.length === 0) {
    return json(
      {
        success: false,
        error: "Aucun destinataire actif sélectionné",
        totalRecipients: 0,
        successfulSends: 0,
        failedSends: 0,
      },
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
  const emails = subscribers.map((sub) => {
    const unsubParam = sub.unsubscribe_token
      ? `token=${encodeURIComponent(sub.unsubscribe_token)}`
      : `email=${encodeURIComponent(sub.email)}`;
    return {
      from: deps.fromEmail,
      to: [sub.email],
      subject: safeSubject,
      html: wrapNewsletterHtml(
        newsletter.body_html,
        `${deps.siteUrl}/newsletter/unsubscribe?${unsubParam}`,
        deps.siteUrl,
      ),
    };
  });

  const batchResult = await deps.sendEmailBatch(emails);
  const successful = batchResult.ok ? subscribers.length : 0;
  const failed = batchResult.ok ? 0 : subscribers.length;

  if (createdSend.sendId) {
    await deps.finalizeSendRecord(createdSend.sendId, {
      status: failed === 0 ? "completed" : "failed",
      successful_sends: successful,
      failed_sends: failed,
    });
  }

  if (!batchResult.ok) {
    return json({ error: "Erreur lors de l'envoi des emails" }, 502);
  }

  return json({
    success: true,
    totalRecipients: subscribers.length,
    successfulSends: successful,
    failedSends: failed,
    requestedRecipients: recipientEmails.length,
  });
}
