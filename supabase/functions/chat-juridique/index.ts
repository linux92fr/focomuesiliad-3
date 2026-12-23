import { serve } from "@std/http/server";
import { createClient } from "@supabase/supabase-js";
import {
  CHAT_MAX_CONTEXT_LENGTH,
  CHAT_MAX_MESSAGE_LENGTH,
  CHAT_MAX_MESSAGES,
  getAllowedCorsHeaders,
  isValidSessionToken,
  sha256Hex,
  type ChatMessage,
} from "../_shared/chatSessionSecurity.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGIN") ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const supabase = SUPABASE_URL && SERVICE_ROLE_KEY
  ? createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  : null;

function json(data: unknown, status: number, headers: Record<string, string>) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...headers, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

async function consumeRateLimit(key: string, windowSeconds: number, maxRequests: number) {
  if (!supabase) throw new Error("Supabase server configuration missing");
  const keyHash = await sha256Hex(key);
  const { data, error } = await supabase.rpc("consume_chat_rate_limit", {
    p_key_hash: keyHash,
    p_window_seconds: windowSeconds,
    p_max_requests: maxRequests,
  });
  if (error) throw error;
  return data === true;
}

async function authorizeSession(sessionId: string, token: string) {
  if (!supabase) throw new Error("Supabase server configuration missing");
  const tokenHash = await sha256Hex(token);
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("chat_session_credentials")
    .select("session_id")
    .eq("session_id", sessionId)
    .eq("token_hash", tokenHash)
    .is("revoked_at", null)
    .gt("expires_at", now)
    .maybeSingle();
  if (error) throw error;
  if (!data) return false;

  const { error: updateError } = await supabase
    .from("chat_session_credentials")
    .update({ last_used_at: now })
    .eq("session_id", sessionId)
    .eq("token_hash", tokenHash)
    .is("revoked_at", null);
  if (updateError) throw updateError;
  return true;
}

function normalize(value: string) {
  return value.toLowerCase().normalize("NFD").replace(/[\\u0300-\\u036f]/g, "");
}

function hasAny(text: string, words: string[]) {
  const normalized = normalize(text);
  return words.some((word) => normalized.includes(normalize(word)));
}

function internalReply(question: string) {
  if (hasAny(question, ["teletravail", "télétravail", "tt", "distance"])) {
    return `Télétravail

Votre question concerne le télétravail. Les points à vérifier sont généralement : l'éligibilité, le nombre de jours autorisés, les modalités de demande, les éventuels refus et le respect du droit à la déconnexion.

Pour une réponse adaptée à votre situation dans l'UES ILIAD, contactez FO COM via la page Contact ou Mes réclamations.`;
  }
  if (hasAny(question, ["maladie", "arret", "arrêt", "maintien", "absence", "ijss", "salaire"])) {
    return `Arrêt maladie / maintien de salaire

Votre question concerne un arrêt maladie ou le maintien de salaire. Les points à vérifier sont : dates d'arrêt, ancienneté, indemnités journalières, maintien employeur, prévoyance et éventuelle erreur sur bulletin de paie.

Pour contrôler précisément votre situation, transmettez les éléments à FO COM via Mes réclamations.`;
  }
  if (hasAny(question, ["harcelement", "harcèlement", "pression", "discrimination", "rps", "stress"])) {
    return `Situation sensible au travail

Votre question semble concerner une situation de pression, de discrimination, de harcèlement ou de risques psychosociaux. Il est important de garder des traces factuelles : dates, messages, témoins, mails et événements précis.

Ne restez pas seul : contactez rapidement un représentant FO COM, la médecine du travail ou utilisez Mes réclamations.`;
  }
  if (hasAny(question, ["licenciement", "rupture", "preavis", "préavis", "sanction", "avertissement", "disciplinaire"])) {
    return `Rupture / sanction

Votre question concerne probablement une rupture du contrat ou une procédure disciplinaire. Les points importants sont : documents reçus, délais, entretien éventuel, motif écrit, conséquences sur salaire, préavis et solde de tout compte.

Avant de signer ou contester un document, contactez FO COM pour un accompagnement personnalisé.`;
  }
  if (hasAny(question, ["prime", "salaire", "augmentation", "nao", "variable", "remuneration", "rémunération"])) {
    return `Rémunération / primes

Votre question concerne la rémunération. Il faut comparer : contrat de travail, bulletin de paie, règles de prime, objectifs éventuels, accords NAO et pratiques appliquées.

En cas d'écart ou d'incompréhension, FO COM peut vous aider à vérifier les éléments.`;
  }
  if (hasAny(question, ["conge", "congé", "cp", "rtt", "vacances", "absence"])) {
    return `Congés / absences

Votre question concerne les congés ou absences. Les points à vérifier sont : compteurs, demande écrite, validation ou refus, délais internes, jours spécifiques et impact paie.

En cas de refus ou d'anomalie, demandez une trace écrite et contactez FO COM.`;
  }
  if (hasAny(question, ["formation", "cpf", "vae", "gepp", "evolution", "évolution", "competence", "compétence"])) {
    return `Formation / parcours professionnel

Votre question concerne la formation ou l'évolution professionnelle. Les sujets utiles sont : CPF, entretien professionnel, bilan de compétences, VAE, GEPP et demandes de formation.

FO COM peut vous aider à préparer une demande écrite ou à vérifier vos droits.`;
  }
  return `Assistant juridique interne FO COM

Je fonctionne actuellement en mode interne, sans appel à une API IA externe. Je peux orienter sur les principaux thèmes : télétravail, arrêt maladie, rémunération, congés, sanction, rupture, formation, harcèlement, discrimination ou risques psychosociaux.

Reformulez votre question avec quelques mots-clés, ou contactez directement FO COM via la page Contact ou Mes réclamations pour une analyse personnalisée.`;
}

function validStoredHistory(value: unknown): ChatMessage[] | null {
  if (!Array.isArray(value) || value.length > CHAT_MAX_MESSAGES - 2) return null;
  const messages: ChatMessage[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" ||
        (item.role !== "user" && item.role !== "assistant") ||
        typeof item.content !== "string") return null;
    const content = item.content.trim();
    if (!content || content.length > CHAT_MAX_MESSAGE_LENGTH) return null;
    messages.push({ role: item.role, content });
  }
  // Conversations are persisted only as complete user/assistant pairs.
  if (messages.length % 2 !== 0 ||
      messages.some((message, index) => message.role !== (index % 2 === 0 ? "user" : "assistant"))) {
    return null;
  }
  return messages;
}

async function readLimitedJson(req: Request): Promise<unknown> {
  const declaredLength = Number(req.headers.get("content-length") ?? "0");
  if (declaredLength > 16_384) throw new Error("PAYLOAD_TOO_LARGE");
  if (!req.body) throw new Error("INVALID_BODY");
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > 16_384) {
      await reader.cancel();
      throw new Error("PAYLOAD_TOO_LARGE");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

serve(async (req) => {
  const corsHeaders = getAllowedCorsHeaders(req.headers.get("origin"), ALLOWED_ORIGINS);
  if (req.method === "OPTIONS") {
    return corsHeaders ? new Response(null, { status: 204, headers: corsHeaders }) : new Response(null, { status: 403 });
  }
  if (!corsHeaders) return new Response("Origin non autorisée", { status: 403 });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405, corsHeaders);
  if (!supabase) return json({ error: "Service temporairement indisponible" }, 503, corsHeaders);

  try {
    let payload: unknown;
    try {
      payload = await readLimitedJson(req);
    } catch (error) {
      if (error instanceof Error && error.message === "PAYLOAD_TOO_LARGE") {
        return json({ error: "Requête trop volumineuse" }, 413, corsHeaders);
      }
      return json({ error: "Corps de requête invalide" }, 400, corsHeaders);
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return json({ error: "Requête invalide" }, 400, corsHeaders);
    }
    const body = payload as Record<string, unknown>;
    const sessionId = body.sessionId;
    const token = req.headers.get("x-chat-session-token") ?? "";
    const question = typeof body.question === "string" ? body.question.trim() : "";
    const context = body.ccntContext;

    if (!isUuid(sessionId) || !isValidSessionToken(token)) {
      return json({ error: "Session invalide ou jeton manquant" }, 401, corsHeaders);
    }
    if (!question || question.length > CHAT_MAX_MESSAGE_LENGTH) {
      return json({ error: "Question invalide ou trop longue" }, 400, corsHeaders);
    }
    if (context !== undefined && context !== null &&
        (typeof context !== "string" || context.length > CHAT_MAX_CONTEXT_LENGTH)) {
      return json({ error: "Contexte invalide ou trop volumineux" }, 400, corsHeaders);
    }
    if (!await authorizeSession(sessionId, token)) {
      return json({ error: "Accès à cette session refusé" }, 403, corsHeaders);
    }
    if (!await consumeRateLimit(`reply:session:${sessionId}`, 60, 10) ||
        !await consumeRateLimit(`reply-hour:session:${sessionId}`, 3600, 30)) {
      return json({ error: "Trop de questions. Réessayez plus tard." }, 429, corsHeaders);
    }

    const { data: session, error: readError } = await supabase
      .from("chat_sessions")
      .select("messages, updated_at")
      .eq("id", sessionId)
      .maybeSingle();
    if (readError) throw readError;
    if (!session) return json({ error: "Session introuvable" }, 404, corsHeaders);

    const history = validStoredHistory(session.messages);
    if (!history) return json({ error: "Historique de session invalide" }, 409, corsHeaders);
    if (history.length + 2 > CHAT_MAX_MESSAGES) {
      return json({ error: "Cette conversation a atteint sa limite. Démarrez une nouvelle conversation." }, 409, corsHeaders);
    }

    const reply = internalReply(question);
    const finalMessages: ChatMessage[] = [
      ...history,
      { role: "user", content: question },
      { role: "assistant", content: reply },
    ];

    // Optimistic concurrency: update only if the stored version has not changed
    // since it was read, preventing parallel tabs from silently overwriting turns.
    let updateQuery = supabase.from("chat_sessions").update({
      messages: finalMessages,
      updated_at: new Date().toISOString(),
    }).eq("id", sessionId);
    if (session.updated_at) updateQuery = updateQuery.eq("updated_at", session.updated_at);
    const { data: updated, error: updateError } = await updateQuery.select("id").maybeSingle();
    if (updateError) throw updateError;
    if (!updated) return json({ error: "La conversation a changé. Rechargez-la puis réessayez." }, 409, corsHeaders);

    return json({ reply, messages: finalMessages, provider: "internal" }, 200, corsHeaders);
  } catch (error) {
    console.error("chat-juridique error", error instanceof Error ? error.message : "unknown");
    return json({ error: "Erreur serveur chat-juridique" }, 500, corsHeaders);
  }
});
