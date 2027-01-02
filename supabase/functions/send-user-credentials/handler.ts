const EMAIL_REGEX =
  /^[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})+$/i;

export interface SendUserCredentialsDeps {
  isInternalServiceToken: (token: string) => boolean;
  getCaller: (token: string) => Promise<{ id: string } | null>;
  getUserRoles: (userId: string) => Promise<string[] | null>;
  consumeEmailRateLimit: (
    emailHash: string,
  ) => Promise<{ allowed: boolean; error?: string }>;
  generateRecoveryLink: (
    email: string,
    redirectTo: string,
  ) => Promise<{ actionLink?: string; error?: string }>;
  sendEmail: (params: {
    to: string;
    subject: string;
    html: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  logError: (msg: string, detail?: string) => void;
  allowedOrigins: string[];
  siteUrl: string;
}

export function validateRedirectBaseUrl(
  rawUrl: string,
  allowedOrigins: string[],
): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    if (!allowedOrigins.includes(parsed.origin)) {
      return null;
    }
    return `${parsed.origin}/reset-password`;
  } catch {
    return null;
  }
}

async function sha256Hex(value: string): Promise<string> {
  const buf = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function sanitizeText(value: unknown, maxLength = 80): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\r\n\0]/g, " ").replace(/\s+/g, " ").trim().slice(
    0,
    maxLength,
  );
}

function buildCorsHeaders(
  origin: string | null,
  allowedOrigins: string[],
): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers":
      "Content-Type, Authorization, apikey, x-client-info",
    Vary: "Origin",
  };
  if (origin) {
    try {
      const parsed = new URL(origin).origin;
      if (allowedOrigins.includes(parsed)) {
        headers["Access-Control-Allow-Origin"] = parsed;
      }
    } catch {
      // ignore invalid origin
    }
  }
  return headers;
}

export async function handleSendUserCredentials(
  req: Request,
  deps: SendUserCredentialsDeps,
): Promise<Response> {
  const origin = req.headers.get("Origin");
  const corsHeaders = buildCorsHeaders(origin, deps.allowedOrigins);
  const originAllowed = !origin ||
    Boolean(corsHeaders["Access-Control-Allow-Origin"]);

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  if (req.method === "OPTIONS") {
    return originAllowed
      ? new Response("ok", { status: 200, headers: corsHeaders })
      : new Response("Forbidden", { status: 403, headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json({ error: "Méthode non autorisée" }, 405);
  }
  if (!originAllowed) {
    return json({ error: "Origine non autorisée" }, 403);
  }

  const redirectTo = validateRedirectBaseUrl(deps.siteUrl, deps.allowedOrigins);
  if (!redirectTo) {
    deps.logError("[send-user-credentials] invalid redirectTo configuration");
    return json({ error: "Configuration de redirection invalide" }, 500);
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return json({ error: "Authentification requise" }, 401);
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return json({ error: "Authentification requise" }, 401);
  }

  if (!deps.isInternalServiceToken(token)) {
    const caller = await deps.getCaller(token);
    if (!caller) {
      return json({ error: "Session invalide ou expirée" }, 401);
    }
    const roles = await deps.getUserRoles(caller.id);
    if (!roles) {
      return json({ error: "Vérification des droits indisponible" }, 503);
    }
    if (!roles.includes("admin")) {
      return json({ error: "Accès réservé aux administrateurs" }, 403);
    }
  }

  let body: {
    email?: unknown;
    firstName?: unknown;
    lastName?: unknown;
    role?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Corps JSON invalide" }, 400);
  }

  const email = typeof body?.email === "string"
    ? body.email.trim().toLowerCase()
    : "";
  if (!EMAIL_REGEX.test(email) || email.length > 254) {
    return json({ error: "Adresse email invalide" }, 400);
  }

  const emailHash = await sha256Hex(email);
  const rate = await deps.consumeEmailRateLimit(emailHash);
  if (rate.error) {
    deps.logError(
      "[send-user-credentials] rate limit check failed",
      rate.error,
    );
    return json(
      { error: "Service de limitation temporairement indisponible" },
      503,
    );
  }
  if (!rate.allowed) {
    return json(
      {
        error: "Trop d'envois récents pour cette adresse. Réessayez plus tard.",
      },
      429,
    );
  }

  const firstName = sanitizeText(body?.firstName, 80);
  const lastName = sanitizeText(body?.lastName, 80);
  const role = sanitizeText(body?.role, 40) || "adherent";

  const generated = await deps.generateRecoveryLink(email, redirectTo);
  if (generated.error || !generated.actionLink) {
    deps.logError(
      "[send-user-credentials] generateLink failed",
      generated.error ?? "missing action_link",
    );
    return json(
      { error: "Impossible de générer le lien de connexion sécurisé." },
      502,
    );
  }

  const displayName = [firstName, lastName].filter(Boolean).join(" ").trim();
  const greeting = displayName
    ? `Bonjour ${escapeHtml(displayName)},`
    : "Bonjour,";
  const safeHref = escapeHtml(generated.actionLink);

  const html = [
    `<p>${greeting}</p>`,
    `<p>Un accès à votre espace FO COM UES ILIAD (rôle : <strong>${
      escapeHtml(role)
    }</strong>) a été préparé pour votre compte.</p>`,
    `<p>Pour définir ou réinitialiser votre mot de passe en toute sécurité, cliquez sur le lien ci-dessous :</p>`,
    `<p><a href="${safeHref}">Configurer mon mot de passe</a></p>`,
    `<p>Ce lien est à usage unique et expire automatiquement. Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail.</p>`,
  ].join("\n");

  const sent = await deps.sendEmail({
    to: email,
    subject: "FO COM UES ILIAD — Accès à votre espace personnel",
    html,
  });

  if (!sent.ok) {
    deps.logError(
      "[send-user-credentials] email delivery failed",
      sent.error ?? "unknown error",
    );
    return json({ error: "Impossible d'envoyer l'e-mail d'accès." }, 502);
  }

  return json({ success: true });
}
