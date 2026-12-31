export const WHATSAPP_EDITOR_ROLES = [
  "admin",
  "secretaire",
  "representant",
  "redacteur",
] as const;

export const MAX_WHATSAPP_BODY_BYTES = 16 * 1024;
export const MAX_WHATSAPP_TITLE_LENGTH = 300;
export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const API_VERSION_REGEX = /^v\d{1,3}\.\d{1,2}$/;
export const PHONE_NUMBER_ID_REGEX = /^\d{5,30}$/;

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

export interface WhatsappSubscriber {
  user_id?: string | null;
  whatsapp_number?: string | null;
}

export interface SendWhatsappDeps {
  allowedOrigins?: readonly string[];
  siteUrl: string;
  hasWhatsappConfig: boolean;
  templateByKind: Record<"article" | "event", string>;
  getCaller: (authHeader: string) => Promise<{ id: string } | null>;
  getUserRoles: (userId: string) => Promise<{ ok: boolean; roles: string[] }>;
  getPublishedArticle: (
    id: string,
  ) => Promise<{ ok: boolean; article: { title: string; slug: string } | null }>;
  getPublicEvent: (id: string) => Promise<{ ok: boolean; event: { title: string } | null }>;
  getAlreadySentPhones: (
    kind: "article" | "event",
    targetId: string,
  ) => Promise<{ ok: boolean; phones: Set<string> }>;
  getSubscribers: (
    kind: "article" | "event",
  ) => Promise<{ ok: boolean; subscribers: WhatsappSubscriber[] }>;
  sendTemplateMessage: (params: {
    phone: string;
    template: string;
    title: string;
    url: string;
  }) => Promise<{ ok: boolean; messageId: string | null; providerResponse: unknown }>;
  logNotification: (row: Record<string, unknown>) => Promise<void>;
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

export function normalizePhone(value: string): string | null {
  const cleaned = value.replace(/[\s.-]/g, "");
  return /^\+?[0-9]{8,15}$/.test(cleaned) ? cleaned.replace(/^\+/, "") : null;
}

async function readBoundedJson(
  req: Request,
  maxBytes = MAX_WHATSAPP_BODY_BYTES,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; status: number; error: string }> {
  const cl = req.headers.get("content-length");
  if (cl !== null) {
    const len = Number(cl);
    if (!Number.isFinite(len) || len < 0) {
      return { ok: false, status: 400, error: "En-tête Content-Length invalide" };
    }
    if (len > maxBytes) return { ok: false, status: 413, error: "Requête trop volumineuse" };
  }
  if (!req.body) return { ok: false, status: 400, error: "JSON invalide" };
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
      return { ok: false, status: 400, error: "JSON invalide" };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, status: 400, error: "JSON invalide" };
  }
}

export async function handleSendWhatsapp(
  req: Request,
  deps: SendWhatsappDeps,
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
  if (!deps.hasWhatsappConfig) {
    return json(
      { error: "Service WhatsApp non configuré sur le serveur." },
      503,
    );
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return json({ error: "Non autorisé" }, 401);

  const caller = await deps.getCaller(authHeader);
  if (!caller || !isValidUuid(caller.id)) return json({ error: "Token invalide" }, 401);

  const roleLookup = await deps.getUserRoles(caller.id);
  if (!roleLookup.ok) return json({ error: "Vérification des droits indisponible" }, 503);
  const allowed = roleLookup.roles.some((r) =>
    (WHATSAPP_EDITOR_ROLES as readonly string[]).includes(r)
  );
  if (!allowed) return json({ error: "Accès refusé" }, 403);

  const parsed = await readBoundedJson(req);
  if (!parsed.ok) return json({ error: parsed.error }, parsed.status);

  const kind = parsed.data.kind;
  const id = typeof parsed.data.id === "string" ? parsed.data.id.trim() : "";
  // SEC-E10 : validation stricte UUID bloquant toute injection PostgREST sur `id`
  if ((kind !== "article" && kind !== "event") || !isValidUuid(id)) {
    return json(
      { error: "Paramètres requis : kind ('article' ou 'event') et id (UUID valide)" },
      400,
    );
  }

  let title: string;
  let url: string;
  if (kind === "article") {
    const res = await deps.getPublishedArticle(id);
    if (!res.ok) return json({ error: "Lecture de l'article indisponible" }, 503);
    if (!res.article) return json({ error: "Article introuvable ou non publié" }, 404);
    title = res.article.title.trim().slice(0, MAX_WHATSAPP_TITLE_LENGTH);
    url = `${deps.siteUrl}/actualites/${encodeURIComponent(res.article.slug)}`;
  } else {
    const res = await deps.getPublicEvent(id);
    if (!res.ok) return json({ error: "Lecture de l'événement indisponible" }, 503);
    if (!res.event) return json({ error: "Événement introuvable ou non public" }, 404);
    title = res.event.title.trim().slice(0, MAX_WHATSAPP_TITLE_LENGTH);
    url = `${deps.siteUrl}/agenda`;
  }

  // SEC-E10 : déduplication & idempotence — ne jamais renvoyer un message déjà envoyé
  const [alreadyRes, subsRes] = await Promise.all([
    deps.getAlreadySentPhones(kind, id),
    deps.getSubscribers(kind),
  ]);
  if (!alreadyRes.ok || !subsRes.ok) {
    return json({ error: "Impossible de préparer la liste des destinataires WhatsApp" }, 503);
  }

  const alreadySentPhones = alreadyRes.phones;
  const seenPhones = new Set<string>();
  const targets: Array<{ user_id: string | null; phone: string }> = [];
  let skippedDuplicates = 0;

  for (const sub of subsRes.subscribers) {
    const phone = normalizePhone(String(sub?.whatsapp_number ?? ""));
    if (!phone) continue;
    if (seenPhones.has(phone)) continue;
    seenPhones.add(phone);
    if (alreadySentPhones.has(phone)) {
      skippedDuplicates += 1;
      continue;
    }
    targets.push({ user_id: sub?.user_id ?? null, phone });
  }

  if (targets.length === 0 && skippedDuplicates > 0) {
    return json(
      {
        error: "Notification WhatsApp déjà envoyée pour ce contenu.",
        alreadySent: true,
        skipped: skippedDuplicates,
        sent: 0,
        failed: 0,
        total: 0,
      },
      409,
    );
  }

  const template = deps.templateByKind[kind];
  const summary = { sent: 0, failed: 0, total: 0, skipped: skippedDuplicates };

  for (const target of targets) {
    summary.total += 1;
    const result = await deps.sendTemplateMessage({
      phone: target.phone,
      template,
      title,
      url,
    });
    if (result.ok) summary.sent += 1;
    else summary.failed += 1;

    await deps.logNotification({
      user_id: target.user_id,
      kind,
      target_id: id,
      title,
      phone: target.phone,
      status: result.ok ? "sent" : "failed",
      message_id: result.messageId,
      provider_response: result.providerResponse,
    });
  }

  return json({ kind, title, url, template, ...summary });
}
