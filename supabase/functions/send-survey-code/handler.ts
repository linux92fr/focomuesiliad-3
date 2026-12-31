export const DEFAULT_DOMAIN = "iliad-free.fr";
export const MAX_SURVEY_CODE_BODY_BYTES = 16 * 1024;
export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const EMAIL_REGEX = /^[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})+$/i;
export const UNIFORM_CODE_SENT_MESSAGE =
  "Si cette adresse est éligible, un code de vérification vient d'être envoyé.";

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

export interface SurveySummary {
  id: string;
  title: string;
  is_active: boolean;
  starts_at: string | null;
  ends_at: string | null;
  allow_multiple_votes: boolean;
  participation_mode: string;
  allowed_email_domain: string | null;
}

export interface SendSurveyCodeDeps {
  allowedOrigins?: readonly string[];
  hashSecret: string;
  hasResendKey: boolean;
  fromEmail: string;
  now?: () => Date;
  generateCode?: () => string;
  getSurvey: (surveyId: string) => Promise<{ ok: boolean; survey: SurveySummary | null }>;
  consumeRateLimit: (params: {
    ipAddress: string;
    emailHash: string;
    surveyId: string;
  }) => Promise<{ ok: boolean; allowed: boolean }>;
  hasParticipated: (
    surveyId: string,
    emailHash: string,
  ) => Promise<{ ok: boolean; participated: boolean }>;
  insertVerification: (row: {
    survey_id: string;
    email_hash: string;
    code_hash: string;
    expires_at: string;
  }) => Promise<{ ok: boolean }>;
  sendCodeEmail: (params: {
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
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
  if (origin && isOriginAllowed(origin, allowedOrigins)) {
    headers["Access-Control-Allow-Origin"] = new URL(origin).origin;
  }
  return headers;
}

/**
 * SEC-E08 : N'utilise jamais SERVICE_ROLE_KEY par défaut pour le hachage d'emails/codes.
 * Exige SURVEY_EMAIL_HASH_SECRET (sauf opt-in explicite SURVEY_ALLOW_LEGACY_KEY_FALLBACK=true).
 */
export function resolveSurveyHashSecret(options: {
  dedicatedSecret?: string | null;
  serviceRoleKey?: string | null;
  allowLegacyFallback?: boolean;
}): { ok: true; secret: string; legacy: boolean } | { ok: false } {
  const dedicated = (options.dedicatedSecret ?? "").trim();
  if (dedicated.length >= 16) {
    return { ok: true, secret: dedicated, legacy: false };
  }
  const legacyKey = (options.serviceRoleKey ?? "").trim();
  if (options.allowLegacyFallback && legacyKey) {
    console.warn(
      "[survey-security] SECURITY WARNING: SURVEY_EMAIL_HASH_SECRET is unset; using legacy fallback. Configure SURVEY_EMAIL_HASH_SECRET immediately.",
    );
    return { ok: true, secret: legacyKey, legacy: true };
  }
  return { ok: false };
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

export async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function generateSixDigitCode(): string {
  const values = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / 900000) * 900000;
  do {
    crypto.getRandomValues(values);
  } while (values[0] >= limit);
  return String(100000 + (values[0] % 900000));
}

function sanitizeSubject(value: string): string {
  return value.replace(/[\r\n\0]/g, " ").replace(/\s+/g, " ").trim().slice(0, 140);
}

async function readBoundedJson(
  req: Request,
  maxBytes = MAX_SURVEY_CODE_BODY_BYTES,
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

export async function handleSendSurveyCode(
  req: Request,
  deps: SendSurveyCodeDeps,
): Promise<Response> {
  const allowedOrigins = deps.allowedOrigins ?? DEFAULT_ALLOWED_ORIGINS;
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
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (origin && !isOriginAllowed(origin, allowedOrigins)) {
    return json({ error: "Origine non autorisée" }, 403);
  }
  if (!deps.hasResendKey || !deps.hashSecret) {
    return json({ error: "Service d'envoi temporairement indisponible" }, 503);
  }

  try {
    const parsed = await readBoundedJson(req);
    if (!parsed.ok) return json({ error: parsed.error }, parsed.status);

    const surveyId = typeof parsed.data.survey_id === "string" ? parsed.data.survey_id.trim() : "";
    const rawEmail = typeof parsed.data.email === "string" ? parsed.data.email.trim().toLowerCase() : "";
    if (!UUID_REGEX.test(surveyId) || !rawEmail) {
      return json({ error: "Identifiant du sondage ou adresse email invalide" }, 400);
    }
    if (rawEmail.length > 254 || !EMAIL_REGEX.test(rawEmail)) {
      return json({ error: "Adresse email invalide" }, 400);
    }

    const surveyLookup = await deps.getSurvey(surveyId);
    if (!surveyLookup.ok) {
      return json({ error: "Service de sondage temporairement indisponible" }, 503);
    }
    const survey = surveyLookup.survey;
    if (!survey) return json({ error: "Sondage introuvable" }, 404);
    if (!survey.is_active) return json({ error: "Ce sondage n’est plus actif" }, 400);

    const now = (deps.now ?? (() => new Date()))();
    if (survey.starts_at && new Date(survey.starts_at) > now) {
      return json({ error: "Ce sondage n’est pas encore ouvert" }, 400);
    }
    if (survey.ends_at && new Date(survey.ends_at) < now) {
      return json({ error: "Ce sondage est clôturé" }, 400);
    }
    if (survey.participation_mode === "adherents_only") {
      return json({ error: "Ce sondage est réservé aux adhérents actifs" }, 403);
    }

    const allowedDomain = (survey.allowed_email_domain || DEFAULT_DOMAIN)
      .replace(/^@/, "")
      .toLowerCase();
    const emailDomain = rawEmail.split("@").pop()?.toLowerCase() ?? "";
    if (emailDomain !== allowedDomain) {
      return json({ error: `Adresse professionnelle @${allowedDomain} requise` }, 400);
    }

    const emailHash = await sha256Hex(`${rawEmail}:${deps.hashSecret}`);
    const clientIp = extractClientIp(req);

    // SEC-E08 : Rate-limit AVANT toute consultation des participants (bloque l'énumération illimitée)
    const rate = await deps.consumeRateLimit({
      ipAddress: clientIp,
      emailHash,
      surveyId,
    });
    if (!rate.ok) {
      return json({ error: "Service de vérification temporairement indisponible" }, 503);
    }
    if (!rate.allowed) {
      return json(
        { error: "Trop de demandes de codes. Réessayez dans 15 minutes." },
        429,
        { "Retry-After": "900" },
      );
    }

    // SEC-E08 : Anti-énumération des votants — si déjà voté sur un sondage à vote unique,
    // retourner la même réponse 200 neutre sans envoyer d'email ni révéler la participation.
    if (!survey.allow_multiple_votes) {
      const partCheck = await deps.hasParticipated(surveyId, emailHash);
      if (!partCheck.ok) {
        return json({ error: "Service de vérification temporairement indisponible" }, 503);
      }
      if (partCheck.participated) {
        return json({ success: true, message: UNIFORM_CODE_SENT_MESSAGE });
      }
    }

    const code = (deps.generateCode ?? generateSixDigitCode)();
    const codeHash = await sha256Hex(`${rawEmail}:${code}:${deps.hashSecret}`);
    const expiresAt = new Date(now.getTime() + 10 * 60 * 1000).toISOString();

    const inserted = await deps.insertVerification({
      survey_id: surveyId,
      email_hash: emailHash,
      code_hash: codeHash,
      expires_at: expiresAt,
    });
    if (!inserted.ok) {
      return json({ error: "Une erreur est survenue lors de la demande du code" }, 500);
    }

    const sent = await deps.sendCodeEmail({
      from: deps.fromEmail,
      to: rawEmail,
      subject: `Code de vérification sondage FO COM - ${sanitizeSubject(survey.title)}`,
      html: `
        <div style="font-family:Arial,sans-serif;line-height:1.6;color:#0f172a;max-width:640px;margin:0 auto;padding:24px;">
          <div style="text-align:center;margin-bottom:18px;"><img src="https://focomues-iliad.fr/logo-focom.png" width="84" height="84" alt="FO COM UES ILIAD" style="width:84px;height:84px;border-radius:12px;" /></div>
          <h2 style="color:#dc2626;margin:0 0 16px;">Code de vérification FO COM UES ILIAD</h2>
          <p>Bonjour,</p>
          <p>Voici votre code de sécurité pour participer au sondage :</p>
          <div style="font-size:28px;font-weight:bold;letter-spacing:6px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:18px;text-align:center;margin:20px 0;">${code}</div>
          <p>Ce code est valable 10 minutes.</p>
          <p style="font-size:13px;color:#64748b;">Votre adresse email professionnelle est utilisée uniquement pour vérifier la pertinence du vote et vous envoyer ce code de sécurité. Elle n’est pas conservée en clair dans notre base de données.</p>
          <p style="font-size:13px;color:#64748b;">Solidairement,<br />L'équipe FO COM UES ILIAD</p>
        </div>
      `,
    });
    if (!sent.ok) {
      return json({ error: "Erreur lors de l’envoi du code" }, 502);
    }

    return json({ success: true, message: UNIFORM_CODE_SENT_MESSAGE });
  } catch (error) {
    console.error("[send-survey-code] unexpected error", error);
    return json({ error: "Une erreur est survenue lors de la demande du code" }, 500);
  }
}
