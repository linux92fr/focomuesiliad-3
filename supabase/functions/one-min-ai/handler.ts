export const MAX_TEXT = 30_000;
export const MAX_AI_BODY_BYTES = 256 * 1024; // 256 KiB

// SEC-E05 : Matrice de rôles harmonisée par action (plus d'exclusion de `utilisateur_ia`
// ni de rôles non autorisés laissés passer par une porte globale incohérente).
export const AI_ACTION_ROLES: Record<string, readonly string[]> = {
  "assistant-chat": ["admin", "redacteur", "utilisateur_ia"],
  code: ["admin"],
  image: ["admin", "redacteur"],
  "image-result": ["admin", "redacteur"],
  article: ["admin", "redacteur", "representant", "secretaire"],
  correction: ["admin", "redacteur", "representant", "secretaire"],
  summary: ["admin", "redacteur", "representant", "secretaire"],
  chat: ["admin", "redacteur", "representant", "secretaire"],
};

export const TASK_INSTRUCTIONS: Record<string, string> = {
  article:
    "Rédige un article syndical FO COM UES ILIAD en français, factuel, clair et structuré avec titre, chapô et intertitres. N'invente ni chiffre, ni citation, ni jurisprudence. Signale les éléments qui doivent être vérifiés.",
  correction:
    "Corrige l'orthographe, la grammaire et la clarté du texte en français sans changer le fond. Retourne le texte corrigé uniquement.",
  summary:
    "Résume fidèlement le document en français. Présente l'objet, les points essentiels, les obligations/délais/chiffres cités et les questions à vérifier. Distingue explicitement ce que le document dit de tes commentaires. Ne présente pas ce résumé comme un conseil juridique définitif.",
  chat:
    "Tu es l'assistant d'information FO COM UES ILIAD. Réponds en français, avec prudence et pédagogie. Pour les questions juridiques, précise les incertitudes et les sources/dates à vérifier. N'invente jamais d'article de loi, de jurisprudence, de règle interne ou de donnée. Rappelle que la réponse ne remplace pas l'analyse d'un représentant syndical.",
  code:
    "Tu es un ingénieur logiciel senior. Réponds en français. Produis du code cohérent, maintenable, sécurisé et directement copiable. Indique le langage et les fichiers concernés si utile. N’invente pas les API ou fonctions disponibles dans l’environnement. Pour une correction, explique brièvement le problème, donne une solution complète puis propose des tests. Signale les hypothèses, dépendances et risques de sécurité. Ne prétends jamais avoir exécuté ou testé le code si ce n’est pas le cas.",
};

export const ASSISTANT_ALLOWED_MODELS = new Set([
  "gpt-4.1-mini", "gpt-4.1", "gpt-4o-mini", "gpt-4o", "gpt-5-mini", "gpt-5.4", "gpt-5.5", "gpt-6-sol", "gpt-6-luna",
  "deepseek-flash", "deepseek-v4-pro", "qwen-flash", "qwen-plus", "qwen-max", "qwen3.6-flash", "qwen3.6-plus", "qwen3.7-flash", "qwen3.7-plus",
  "mistral-small-latest", "mistral-small-2603", "mistral-medium-3-5", "mistral-large-latest", "mistral-large-2512",
  "glm-5", "glm-5.1", "glm-5.2", "glm-5.3", "moonshotai/kimi-k2.6", "moonshotai/kimi-k2.7-code", "meta/muse-spark-1.3",
]);

export const CODE_MODELS = new Set([
  "qwen3.8-max", "qwen3.8-flash", "qwen3.7-plus", "qwen3.7-max", "qwen3.7-flash", "qwen3.6-plus", "qwen3.6-flash", "qwen3-coder-plus", "qwen3-coder-flash",
  "us.anthropic.claude-sonnet-5-5", "us.anthropic.claude-sonnet-5", "us.anthropic.claude-sonnet-4-6", "us.anthropic.claude-sonnet-4-5-20250929-v1:0",
  "us.anthropic.claude-opus-5-5", "us.anthropic.claude-opus-5", "us.anthropic.claude-opus-4-8", "us.anthropic.claude-opus-4-7", "us.anthropic.claude-opus-4-6-v1", "us.anthropic.claude-opus-4-5-20251101-v1:0",
  "us.anthropic.claude-haiku-5-5", "us.anthropic.claude-haiku-4-5-20251001-v1:0", "us.anthropic.claude-fable-5-1", "us.anthropic.claude-fable-5",
  "command-a-plus-05-2026", "deepseek-v4-pro", "deepseek-flash",
  "gemini-4-argon", "gemini-3.8-flash", "gemini-3.7-flash", "gemini-3.6-flash", "gemini-3.5-flash", "gemini-3.1-pro-preview", "gemini-3.1-flash-lite-preview", "gemini-3-flash-preview",
  "mistral-small-2603", "mistral-medium-3-5", "mistral-large-2512",
  "gpt-5.3-codex", "gpt-6.1-sol", "gpt-6-sol", "gpt-6-luna", "gpt-6-astra", "gpt-5.6-terra", "gpt-5.6-sol", "gpt-5.6-luna", "gpt-5.5-pro", "gpt-5.5", "gpt-5.4-nano", "gpt-5.4-mini", "gpt-5.4", "gpt-5", "gpt-4o", "o3",
  "moonshotai/kimi-k3", "moonshotai/kimi-k2.7-code", "moonshotai/kimi-k2.6",
  "meta/muse-wonder", "meta/muse-spark-1.3", "meta/muse-spark-1.2", "meta/muse-spark-1.1",
  "grok-4.7", "grok-4.6", "grok-4.5", "grok-4.3",
  "glm-5.3", "glm-5.2", "glm-5.1", "glm-5",
]);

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

const RESULT_ID_REGEX = /^[A-Za-z0-9_-]{16,64}$/;

export interface OneMinAiDeps {
  allowedOrigins?: readonly string[];
  hasConfig: boolean;
  rateLimiter?: { consume: (userId: string) => { allowed: boolean; retryAfterSeconds: number } };
  getCaller: (token: string) => Promise<{ id: string } | null>;
  getUserRoles: (token: string, userId: string) => Promise<{ ok: boolean; roles: string[] }>;
  fetchImageResult: (resultId: string) => Promise<{ ok: boolean; status: number; data: Record<string, unknown> }>;
  requestImageGeneration: (params: {
    prompt: string;
    size: string;
    quality: string;
  }) => Promise<{ ok: boolean; status: number; data: unknown }>;
  requestChatCompletion: (params: {
    model: string;
    messages: Array<{ role: string; content: string }>;
    maxCompletionTokens: number;
  }) => Promise<{ ok: boolean; status: number; content?: string; model?: string }>;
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
  if (!origin) return false;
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

export function isRoleAuthorizedForAiAction(
  roles: readonly string[],
  action: string,
): boolean {
  if (!Object.hasOwn(AI_ACTION_ROLES, action)) return false;
  const allowed = AI_ACTION_ROLES[action];
  return roles.some((role) => allowed.includes(role));
}

export function createUserRateLimiter(maxPerMinute = 20) {
  const hits = new Map<string, number[]>();
  const windowMs = 60_000;
  return {
    consume(userId: string): { allowed: boolean; retryAfterSeconds: number } {
      const now = Date.now();
      const kept = (hits.get(userId) ?? []).filter((ts) => ts > now - windowMs);
      if (kept.length >= maxPerMinute) {
        hits.set(userId, kept);
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil(((kept[0] ?? now) + windowMs - now) / 1000)),
        };
      }
      kept.push(now);
      hits.set(userId, kept);
      return { allowed: true, retryAfterSeconds: 0 };
    },
  };
}

async function readBoundedJson(
  req: Request,
  maxBytes = MAX_AI_BODY_BYTES,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; status: number; error: string }> {
  const cl = req.headers.get("content-length");
  if (cl !== null) {
    const len = Number(cl);
    if (!Number.isFinite(len) || len < 0) {
      return { ok: false, status: 400, error: "En-tête Content-Length invalide." };
    }
    if (len > maxBytes) return { ok: false, status: 413, error: "Requête trop volumineuse." };
  }
  if (!req.body) return { ok: false, status: 400, error: "Requête JSON invalide." };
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
      return { ok: false, status: 400, error: "Requête JSON invalide." };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, status: 400, error: "Requête JSON invalide." };
  }
}

export async function handleOneMinAi(req: Request, deps: OneMinAiDeps): Promise<Response> {
  const allowedOrigins = deps.allowedOrigins ?? DEFAULT_ALLOWED_ORIGINS;
  const origin = req.headers.get("origin");
  const headers = buildCorsHeaders(origin, allowedOrigins);
  const json = (data: unknown, status = 200, extra?: Record<string, string>) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { ...headers, "Content-Type": "application/json", ...extra },
    });

  if (req.method === "OPTIONS") {
    if (!isOriginAllowed(origin, allowedOrigins)) {
      return new Response("Forbidden", { status: 403, headers });
    }
    return new Response("ok", { status: 200, headers });
  }
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  if (!isOriginAllowed(origin, allowedOrigins)) return json({ error: "Origine non autorisée." }, 403);
  if (!deps.hasConfig) {
    return json({ error: "Configuration serveur incomplète." }, 503);
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match ? match[1].trim() : "";
  if (!token) return json({ error: "Authentification requise." }, 401);

  const caller = await deps.getCaller(token);
  if (!caller) return json({ error: "Session invalide ou expirée." }, 401);

  const roleLookup = await deps.getUserRoles(token, caller.id);
  if (!roleLookup.ok) return json({ error: "Impossible de vérifier les autorisations." }, 403);
  const roles = roleLookup.roles;

  const parsed = await readBoundedJson(req);
  if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
  const payload = parsed.data;
  const action = typeof payload.action === "string" ? payload.action.trim() : "";

  if (!Object.hasOwn(AI_ACTION_ROLES, action)) {
    return json({ error: "Fonction inconnue." }, 400);
  }

  // SEC-E05 : Contrôle RBAC exact par action (utilisateur_ia autorisé sur assistant-chat,
  // code réservé à admin, tresorier/gestionnaire_documents refusés proprement).
  if (!isRoleAuthorizedForAiAction(roles, action)) {
    return json({ error: "Votre rôle ne permet pas d'utiliser cette fonctionnalité IA." }, 403);
  }

  if (deps.rateLimiter) {
    const rl = deps.rateLimiter.consume(caller.id);
    if (!rl.allowed) {
      return json(
        { error: "Trop de requêtes IA. Réessayez dans quelques instants." },
        429,
        { "Retry-After": String(rl.retryAfterSeconds) },
      );
    }
  }

  const text = typeof payload.text === "string" ? payload.text.trim() : "";
  const prompt = typeof payload.prompt === "string" ? payload.prompt.trim() : "";

  if (action === "image-result") {
    if (!RESULT_ID_REGEX.test(prompt)) {
      return json({ error: "Identifiant de génération invalide." }, 400);
    }
    const res = await deps.fetchImageResult(prompt);
    const aiRecord = res.data?.aiRecord as Record<string, unknown> | undefined;
    if (!res.ok || !aiRecord) {
      return json({ error: "Résultat introuvable ou inaccessible." }, 502);
    }
    return json({
      result: aiRecord,
      temporaryUrl: aiRecord.temporaryUrl ?? res.data?.temporaryUrl ?? null,
    });
  }

  if (action === "image") {
    if (prompt.length < 5 || prompt.length > 2000) {
      return json({ error: "Décris l'image (5 à 2 000 caractères)." }, 400);
    }
    const allowedSizes = ["1024x1024", "1536x1024", "1024x1536"];
    const size =
      typeof payload.size === "string" && allowedSizes.includes(payload.size)
        ? payload.size
        : "1024x1024";
    const allowedQualities = ["low", "medium", "high"];
    const quality =
      typeof payload.quality === "string" && allowedQualities.includes(payload.quality)
        ? payload.quality
        : "medium";
    const res = await deps.requestImageGeneration({ prompt, size, quality });
    if (!res.ok) {
      return json(
        {
          error:
            res.status === 429
              ? "Limite ou crédits 1min.ai atteints."
              : "Le service de génération d'images a refusé la demande.",
        },
        res.status === 429 ? 429 : 502,
      );
    }
    return json({ result: res.data, action: "image" });
  }

  if (action === "assistant-chat") {
    const model = typeof payload.model === "string" ? payload.model : "gpt-4.1-mini";
    if (!ASSISTANT_ALLOWED_MODELS.has(model)) {
      return json({ error: "Le modèle demandé n’est pas autorisé." }, 400);
    }
    const incoming = Array.isArray(payload.messages) ? payload.messages : [];
    if (!incoming.length || incoming.length > 30) {
      return json({ error: "La conversation doit contenir entre 1 et 30 messages." }, 400);
    }
    const safeMessages = incoming
      .filter(
        (m: unknown): m is { role: string; content: string } =>
          Boolean(m) &&
          typeof m === "object" &&
          ["user", "assistant"].includes((m as { role?: unknown }).role as string) &&
          typeof (m as { content?: unknown }).content === "string" &&
          ((m as { content: string }).content.trim().length > 0),
      )
      .map((m) => ({ role: m.role, content: m.content.trim().slice(0, 8000) }));

    if (!safeMessages.length || safeMessages[safeMessages.length - 1].role !== "user") {
      return json({ error: "Le dernier message doit être une question utilisateur." }, 400);
    }
    if (safeMessages.reduce((sum, m) => sum + m.content.length, 0) > MAX_TEXT) {
      return json(
        { error: "La conversation dépasse 30 000 caractères. Démarre une nouvelle discussion." },
        413,
      );
    }
    const res = await deps.requestChatCompletion({
      model,
      messages: [
        {
          role: "system",
          content:
            "Tu es un assistant IA généraliste destiné aux utilisateurs autorisés de FO COM UES ILIAD. Réponds en français par défaut, clairement et utilement. Distingue les faits des hypothèses. N'invente pas de sources, de chiffres ou de références juridiques ; indique ce qui doit être vérifié. Pour les questions de droit, précise que la réponse est informative et ne remplace pas une vérification des textes à jour. Ne demande pas de données personnelles inutiles.",
        },
        ...safeMessages,
      ],
      maxCompletionTokens: 1800,
    });
    if (!res.ok) {
      return json(
        {
          error:
            res.status === 429
              ? "Limite ou crédits 1min.ai atteints."
              : "Le modèle sélectionné est indisponible ou la requête a été refusée par 1min.ai.",
        },
        res.status === 429 ? 429 : 502,
      );
    }
    if (!res.content?.trim()) return json({ error: "La réponse de l’IA est vide." }, 502);
    return json({ reply: res.content.trim(), model: res.model ?? model });
  }

  if (action === "code") {
    if (!text || text.length > 20_000) {
      return json({ error: "La demande de code est obligatoire et limitée à 20 000 caractères." }, 400);
    }
    const requestedModel = typeof payload.model === "string" ? payload.model : "gpt-5.3-codex";
    if (!CODE_MODELS.has(requestedModel)) {
      return json({ error: "Le modèle demandé n’est pas autorisé." }, 400);
    }
    const reasoning =
      typeof payload.reasoning === "string" && ["low", "medium", "high"].includes(payload.reasoning)
        ? payload.reasoning
        : "medium";
    const reasoningInstructions: Record<string, string> = {
      low: "Niveau demandé : rapide. Va directement à la solution, avec une explication concise et sans complexité inutile.",
      medium: "Niveau demandé : équilibré. Vérifie les hypothèses importantes, propose une solution maintenable et explique comment la tester.",
      high: "Niveau demandé : approfondi. Analyse les cas limites, la sécurité, les erreurs possibles, les dépendances et les tests avant de proposer une solution complète.",
    };
    const res = await deps.requestChatCompletion({
      model: requestedModel,
      messages: [
        { role: "system", content: `${TASK_INSTRUCTIONS.code}\n\n${reasoningInstructions[reasoning]}` },
        { role: "user", content: text },
      ],
      maxCompletionTokens: reasoning === "high" ? 6000 : reasoning === "medium" ? 4000 : 2500,
    });
    if (!res.ok) {
      return json(
        {
          error:
            res.status === 429
              ? "Limite ou crédits 1min.ai atteints."
              : "Le modèle sélectionné est indisponible ou la requête a été refusée par 1min.ai.",
        },
        res.status === 429 ? 429 : 502,
      );
    }
    if (!res.content?.trim()) return json({ error: "La réponse du modèle est vide." }, 502);
    return json({ result: res.content.trim(), model: res.model ?? requestedModel, reasoning });
  }

  if (action === "chat") {
    const incoming = Array.isArray(payload.messages) ? payload.messages : [];
    if (!incoming.length || incoming.length > 20) {
      return json({ error: "Conversation invalide (20 messages maximum)." }, 400);
    }
    const safeMessages = incoming
      .filter(
        (m: unknown): m is { role: string; content: string } =>
          Boolean(m) &&
          typeof m === "object" &&
          ["user", "assistant"].includes((m as { role?: unknown }).role as string) &&
          typeof (m as { content?: unknown }).content === "string" &&
          ((m as { content: string }).content.trim().length > 0),
      )
      .map((m) => ({ role: m.role, content: m.content.trim().slice(0, 8000) }));
    if (!safeMessages.some((m) => m.role === "user")) {
      return json({ error: "Une question est nécessaire." }, 400);
    }
    const res = await deps.requestChatCompletion({
      model: "gpt-4.1-mini",
      messages: [{ role: "system", content: TASK_INSTRUCTIONS.chat }, ...safeMessages],
      maxCompletionTokens: 1200,
    });
    if (!res.ok) {
      return json(
        {
          error:
            res.status === 429
              ? "Limite ou crédits 1min.ai atteints."
              : "Le service IA a rencontré une erreur.",
        },
        res.status === 429 ? 429 : 502,
      );
    }
    if (!res.content?.trim()) return json({ error: "La réponse IA est vide." }, 502);
    return json({ reply: res.content.trim(), model: res.model ?? "gpt-4.1-mini" });
  }

  // article / correction / summary
  if (!text || text.length > MAX_TEXT) {
    return json({ error: "Le texte est obligatoire et limité à 30 000 caractères." }, 400);
  }
  const userPrompt =
    action === "article"
      ? `Sujet et éléments fournis par le rédacteur :\n${text}`
      : `Document ou texte à traiter :\n${text}`;
  const res = await deps.requestChatCompletion({
    model: "gpt-4.1-mini",
    messages: [
      { role: "system", content: TASK_INSTRUCTIONS[action] },
      { role: "user", content: userPrompt },
    ],
    maxCompletionTokens: action === "article" || action === "summary" ? 2500 : 1800,
  });
  if (!res.ok) {
    return json(
      {
        error:
          res.status === 429
            ? "Limite ou crédits 1min.ai atteints."
            : "Le service IA a rencontré une erreur.",
      },
      res.status === 429 ? 429 : 502,
    );
  }
  if (!res.content?.trim()) return json({ error: "La réponse IA est vide." }, 502);
  return json({ result: res.content.trim(), model: res.model ?? "gpt-4.1-mini" });
}
