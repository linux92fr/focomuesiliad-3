export const DEFAULT_DOMAIN = "iliad-free.fr";
export const MAX_VOTE_BODY_BYTES = 64 * 1024;
export const MAX_OTP_FAILURES_PER_EMAIL = 5;
export const MAX_OTP_FAILURES_PER_IP = 15;
export const OTP_LOCKOUT_WINDOW_MS = 15 * 60 * 1000;
export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const EMAIL_REGEX = /^[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})+$/i;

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

export interface SurveyVoteConfig {
  id: string;
  is_active: boolean;
  starts_at: string | null;
  ends_at: string | null;
  participation_mode: string;
  allowed_email_domain: string | null;
}

export interface SubmitExternalVoteDeps {
  allowedOrigins?: readonly string[];
  hashSecret: string;
  now?: () => Date;
  getSurvey: (surveyId: string) => Promise<{ ok: boolean; survey: SurveyVoteConfig | null }>;
  checkOtpLockout: (params: {
    surveyId: string;
    emailHash: string;
    clientIp: string;
  }) => Promise<{ ok: boolean; allowed: boolean; retryAfterSeconds: number }>;
  recordOtpFailure: (params: {
    surveyId: string;
    emailHash: string;
    clientIp: string;
  }) => Promise<{ ok: boolean; emailFailureCount: number }>;
  invalidateActiveOtps: (surveyId: string, emailHash: string) => Promise<void>;
  clearOtpFailures: (surveyId: string, emailHash: string) => Promise<void>;
  submitVoteRpc: (params: {
    surveyId: string;
    emailHash: string;
    codeHash: string;
    firstName: string;
    lastName: string;
    answers: unknown[];
  }) => Promise<
    | { ok: true; participantId: string }
    | { ok: false; code?: string; message?: string }
  >;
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
      "[survey-security] SECURITY WARNING: SURVEY_EMAIL_HASH_SECRET is unset; using legacy fallback.",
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

async function readBoundedJson(
  req: Request,
  maxBytes = MAX_VOTE_BODY_BYTES,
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

export async function handleSubmitExternalSurveyVote(
  req: Request,
  deps: SubmitExternalVoteDeps,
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
  if (!deps.hashSecret) {
    return json({ error: "Service de vote temporairement indisponible" }, 503);
  }

  try {
    const parsed = await readBoundedJson(req);
    if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
    const { survey_id, first_name, last_name, email, code, answers } = parsed.data;

    if (
      typeof survey_id !== "string" ||
      !UUID_REGEX.test(survey_id.trim()) ||
      typeof first_name !== "string" ||
      typeof last_name !== "string" ||
      typeof email !== "string" ||
      (typeof code !== "string" && typeof code !== "number")
    ) {
      return json({ error: "Nom, prénom, email professionnel et code sont requis" }, 400);
    }

    const trimmedSurveyId = survey_id.trim();
    const trimmedFirstName = first_name.trim();
    const trimmedLastName = last_name.trim();
    if (
      trimmedFirstName.length === 0 ||
      trimmedFirstName.length > 120 ||
      trimmedLastName.length === 0 ||
      trimmedLastName.length > 120
    ) {
      return json({ error: "Nom ou prénom invalide" }, 400);
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (normalizedEmail.length > 254 || !EMAIL_REGEX.test(normalizedEmail)) {
      return json({ error: "Adresse email invalide" }, 400);
    }

    const normalizedCode = String(code).trim();
    if (!/^\d{6}$/.test(normalizedCode)) {
      return json({ error: "Code invalide" }, 400);
    }

    if (!Array.isArray(answers) || answers.length === 0 || answers.length > 100) {
      return json({ error: "Nombre de réponses invalide" }, 400);
    }

    const surveyLookup = await deps.getSurvey(trimmedSurveyId);
    if (!surveyLookup.ok) {
      return json({ error: "Service de sondage temporairement indisponible" }, 503);
    }
    const survey = surveyLookup.survey;
    if (!survey) return json({ error: "Sondage introuvable" }, 404);
    if (survey.participation_mode === "adherents_only") {
      return json({ error: "Ce sondage est réservé aux adhérents actifs" }, 403);
    }
    if (!survey.is_active) return json({ error: "Ce sondage n’est plus actif" }, 400);

    const now = (deps.now ?? (() => new Date()))();
    if (survey.starts_at && new Date(survey.starts_at) > now) {
      return json({ error: "Ce sondage n’est pas encore ouvert" }, 400);
    }
    if (survey.ends_at && new Date(survey.ends_at) < now) {
      return json({ error: "Ce sondage est clôturé" }, 400);
    }

    const allowedDomain = (survey.allowed_email_domain || DEFAULT_DOMAIN)
      .replace(/^@/, "")
      .toLowerCase();
    const emailDomain = normalizedEmail.split("@").pop()?.toLowerCase() ?? "";
    if (emailDomain !== allowedDomain) {
      return json({ error: `Adresse professionnelle @${allowedDomain} requise` }, 400);
    }

    const emailHash = await sha256Hex(`${normalizedEmail}:${deps.hashSecret}`);
    const codeHash = await sha256Hex(`${normalizedEmail}:${normalizedCode}:${deps.hashSecret}`);
    const clientIp = extractClientIp(req);

    // SEC-C10 : Vérification persistante anti-bruteforce (fail-closed)
    const lockout = await deps.checkOtpLockout({
      surveyId: trimmedSurveyId,
      emailHash,
      clientIp,
    });
    if (!lockout.ok) {
      return json({ error: "Service de vérification temporairement indisponible" }, 503);
    }
    if (!lockout.allowed) {
      return json(
        { error: "Trop de tentatives incorrectes. Demandez un nouveau code plus tard." },
        429,
        { "Retry-After": String(Math.max(1, lockout.retryAfterSeconds)) },
      );
    }

    const rpcResult = await deps.submitVoteRpc({
      surveyId: trimmedSurveyId,
      emailHash,
      codeHash,
      firstName: trimmedFirstName,
      lastName: trimmedLastName,
      answers,
    });

    if (!rpcResult.ok) {
      const errCode = rpcResult.code ?? "";
      const errMsg = rpcResult.message ?? "";

      if (errCode === "23505" || errMsg.includes("participation a déjà été enregistrée")) {
        return json(
          { error: "Une participation a déjà été enregistrée avec cette adresse professionnelle" },
          409,
        );
      }

      if (errCode === "22023" || errCode === "P0002") {
        // SEC-C10 : Incrémente les échecs persistants et révoque les OTP actifs après 5 erreurs
        const failRes = await deps.recordOtpFailure({
          surveyId: trimmedSurveyId,
          emailHash,
          clientIp,
        });
        if (failRes.ok && failRes.emailFailureCount >= MAX_OTP_FAILURES_PER_EMAIL) {
          await deps.invalidateActiveOtps(trimmedSurveyId, emailHash).catch(() => {});
          return json(
            { error: "Trop de tentatives incorrectes. Le code a été invalidé, demandez-en un nouveau." },
            429,
            { "Retry-After": String(Math.ceil(OTP_LOCKOUT_WINDOW_MS / 1000)) },
          );
        }
        return json({ error: "Code invalide, expiré ou sondage indisponible" }, 400);
      }

      console.error("[submit-external-survey-vote] unexpected RPC failure:", errCode);
      return json({ error: "Erreur serveur lors de l'enregistrement du vote" }, 500);
    }

    await deps.clearOtpFailures(trimmedSurveyId, emailHash).catch(() => {});
    return json({ success: true, participant_id: rpcResult.participantId });
  } catch (error) {
    console.error("[submit-external-survey-vote] unexpected error", error);
    return json({ error: "Erreur serveur" }, 500);
  }
}
