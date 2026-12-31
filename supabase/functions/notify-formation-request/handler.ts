export const MAX_FORMATION_BODY_BYTES = 16 * 1024;
export const MAX_REQUEST_AGE_MS = 15 * 60 * 1000;
export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const DEFAULT_ALLOWED_ORIGINS: readonly string[] = [
  "https://formation.focomues-iliad.fr",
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

export interface FormationRequestRow {
  id: string;
  created_at: string;
  last_name: string | null;
  first_name: string | null;
  email: string | null;
  formation_title: string | null;
  session_start: string | null;
  session_end: string | null;
  company: string | null;
}

export interface NotifyFormationDeps {
  allowedOrigins?: readonly string[];
  hasConfig: boolean;
  now?: () => number;
  consumeIpRateLimit: (
    clientIp: string,
  ) => Promise<{ ok: boolean; allowed: boolean; retryAfterSeconds?: number }>;
  getFormationRequest: (
    requestId: string,
  ) => Promise<{ ok: boolean; row: FormationRequestRow | null }>;
  claimRequestNotification: (
    requestId: string,
  ) => Promise<{ ok: boolean; claimed: boolean }>;
  releaseRequestNotification: (requestId: string) => Promise<void>;
  sendNotificationEmail: (params: {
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
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
  if (origin && isOriginAllowed(origin, allowedOrigins)) {
    headers["Access-Control-Allow-Origin"] = new URL(origin).origin;
  }
  return headers;
}

/**
 * SEC-E11 : Ne jamais lire l'index [0] de X-Forwarded-For (forgeable par le client).
 * Priorise cf-connecting-ip, puis x-real-ip, puis le dernier saut (ajouté par le proxy de bordure).
 */
export function extractClientIp(req: Request): string {
  const cfIp = req.headers.get("cf-connecting-ip")?.trim();
  if (cfIp && cfIp.length <= 100) return cfIp;
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp && realIp.length <= 100) return realIp;
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded.split(",").map((s) => s.trim()).filter(Boolean);
    const last = parts[parts.length - 1];
    if (last && last.length <= 100) return last;
  }
  return "unknown";
}

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (ch) =>
    ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[ch]!
  );
}

function formatDateFr(value: string | null): string {
  if (!value) return "";
  const parsed = new Date(`${value}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return escapeHtml(value);
  return parsed.toLocaleDateString("fr-FR");
}

async function readBoundedJson(
  req: Request,
  maxBytes = MAX_FORMATION_BODY_BYTES,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; status: number; error: string }> {
  const cl = req.headers.get("content-length");
  if (cl !== null) {
    const len = Number(cl);
    if (!Number.isFinite(len) || len < 0) {
      return { ok: false, status: 400, error: "En-tête Content-Length invalide" };
    }
    if (len > maxBytes) return { ok: false, status: 413, error: "Requête trop volumineuse" };
  }
  if (!req.body) return { ok: false, status: 400, error: "Référence de demande invalide" };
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

export async function handleNotifyFormationRequest(
  req: Request,
  deps: NotifyFormationDeps,
): Promise<Response> {
  const allowedOrigins = deps.allowedOrigins ?? DEFAULT_ALLOWED_ORIGINS;
  const origin = req.headers.get("Origin");
  const corsHeaders = buildCorsHeaders(origin, allowedOrigins);
  const json = (
    body: Record<string, unknown>,
    status = 200,
    extraHeaders?: Record<string, string>,
  ) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json", ...corsHeaders, ...extraHeaders },
    });

  if (req.method === "OPTIONS") {
    if (origin && !isOriginAllowed(origin, allowedOrigins)) {
      return new Response("Forbidden", { status: 403, headers: corsHeaders });
    }
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json({ success: false, error: "Méthode non autorisée" }, 405);
  }
  if (origin && !isOriginAllowed(origin, allowedOrigins)) {
    return json({ success: false, error: "Origine non autorisée" }, 403);
  }
  if (!deps.hasConfig) {
    return json({ success: false, error: "Service de notification indisponible" }, 503);
  }

  try {
    const parsed = await readBoundedJson(req);
    if (!parsed.ok) return json({ success: false, error: parsed.error }, parsed.status);

    const requestId = typeof parsed.data.requestId === "string" ? parsed.data.requestId.trim() : "";
    if (!UUID_REGEX.test(requestId)) {
      return json({ success: false, error: "Référence de demande invalide" }, 400);
    }

    // SEC-E11 : Rate-limit IP fail-closed (503 en cas d'erreur BDD, jamais fail-open)
    const clientIp = extractClientIp(req);
    const rate = await deps.consumeIpRateLimit(clientIp);
    if (!rate.ok) {
      return json({ success: false, error: "Service de notification temporairement indisponible" }, 503);
    }
    if (!rate.allowed) {
      return json(
        { success: false, error: "Trop de notifications. Réessayez plus tard." },
        429,
        { "Retry-After": String(rate.retryAfterSeconds ?? 3600) },
      );
    }

    const rowLookup = await deps.getFormationRequest(requestId);
    if (!rowLookup.ok) {
      return json({ success: false, error: "Lecture de la demande indisponible" }, 503);
    }
    const row = rowLookup.row;
    if (!row) {
      return json({ success: false, error: "Demande introuvable" }, 404);
    }

    const nowMs = (deps.now ?? (() => Date.now()))();
    const createdMs = new Date(row.created_at).getTime();
    if (!Number.isFinite(createdMs) || nowMs - createdMs > MAX_REQUEST_AGE_MS) {
      return json(
        { success: false, error: "Cette demande ne peut plus déclencher de notification" },
        400,
      );
    }

    // SEC-E11 : Idempotence persistante par requestId (un seul email par demande)
    const claim = await deps.claimRequestNotification(requestId);
    if (!claim.ok) {
      return json({ success: false, error: "Service de notification temporairement indisponible" }, 503);
    }
    if (!claim.claimed) {
      return json({ success: true, already_notified: true });
    }

    const subject = "[FO COM UES ILIAD] Nouvelle demande de formation";
    const html = `<!doctype html><html lang="fr"><meta charset="utf-8"><body style="font-family:Arial,sans-serif;color:#1e293b;line-height:1.6">
      <div style="max-width:620px;margin:24px auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
      <div style="background:#dc2626;color:white;padding:22px"><div style="margin-bottom:10px;"><img src="https://focomues-iliad.fr/logo-focom.png" width="64" height="64" alt="FO COM UES ILIAD" style="display:inline-block;width:64px;height:64px;background:#ffffff;border-radius:12px;padding:5px;" /></div><h2 style="margin:0">Nouvelle préinscription formation</h2><p style="margin:6px 0 0">FO COM UES ILIAD · Portail Formation 2027</p></div>
      <div style="padding:24px"><p>Une nouvelle demande vient d'être enregistrée.</p>
      <p><b>Participant :</b> ${escapeHtml(row.first_name)} ${escapeHtml(row.last_name)}<br>
      <b>E-mail :</b> ${escapeHtml(row.email)}<br><b>Entreprise :</b> ${escapeHtml(row.company)}<br>
      <b>Formation :</b> ${escapeHtml(row.formation_title)}<br>
      <b>Session :</b> ${formatDateFr(row.session_start)} au ${formatDateFr(row.session_end)}</p>
      <p>Connectez-vous à l'espace gestionnaire pour consulter le dossier complet et assurer son suivi.</p>
      <p><a href="https://formation.focomues-iliad.fr/gestion" style="display:inline-block;background:#dc2626;color:white;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:bold">Ouvrir le portail de gestion</a></p>
      <p style="font-size:12px;color:#64748b">Référence : ${escapeHtml(row.id)}</p></div></div></body></html>`;

    const mail = await deps.sendNotificationEmail({ subject, html });
    if (!mail.ok) {
      await deps.releaseRequestNotification(requestId).catch(() => {});
      return json(
        { success: false, error: "La demande est enregistrée, mais la notification e-mail a échoué" },
        502,
      );
    }

    return json({ success: true });
  } catch (error) {
    console.error("[notify-formation-request] Unexpected error", error);
    return json({ success: false, error: "Erreur lors de la notification" }, 500);
  }
}
