import { serve } from "@std/http/server";
import { createClient } from "@supabase/supabase-js";
import {
  CHAT_SESSION_TOKEN_TTL_DAYS,
  createSessionToken,
  getAllowedCorsHeaders,
  isActiveSessionCredential,
  hmacSha256Hex,
  isSessionCredentialUpdateSuccessful,
  isValidSessionToken,
  isValidThemeId,
  sha256Hex,
  validateStoredChatHistory,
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

function getClientIp(req: Request): string | null {
  // Trust only the Cloudflare-provided client IP header. Do not trust
  // arbitrary X-Forwarded-For values supplied by the browser.
  const value = req.headers.get("cf-connecting-ip")?.trim() ?? "";
  return value.length > 0 && value.length <= 128 ? value : null;
}

async function consumeRateLimit(key: string, windowSeconds: number, maxRequests: number) {
  if (!supabase) throw new Error("Supabase server configuration missing");
  const keyHash = await hmacSha256Hex(SERVICE_ROLE_KEY, key);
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
    .select("session_id, expires_at, revoked_at")
    .eq("session_id", sessionId)
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (error) throw error;
  if (!data || !isActiveSessionCredential(data.expires_at, data.revoked_at, new Date(now))) {
    return false;
  }

  const { data: updated, error: updateError } = await supabase
    .from("chat_session_credentials")
    .update({ last_used_at: now })
    .eq("session_id", sessionId)
    .eq("token_hash", tokenHash)
    .is("revoked_at", null)
    .gt("expires_at", now)
    .select("session_id")
    .maybeSingle();
  return isSessionCredentialUpdateSuccessful(updated, updateError);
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

async function handleCreate(payload: Record<string, unknown>, req: Request) {
  if (!supabase) return { status: 503, body: { error: "Service temporairement indisponible" } };
  if (!isValidThemeId(payload.themeId ?? null)) {
    return { status: 400, body: { error: "Thématique invalide" } };
  }

  const ip = getClientIp(req);
  if (!ip) return { status: 429, body: { error: "Création de session temporairement indisponible" } };
  const allowed = await consumeRateLimit(`create:ip:${ip}`, 3600, 60);
  if (!allowed) return { status: 429, body: { error: "Trop de créations de sessions. Réessayez plus tard." } };

  const token = createSessionToken();
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(Date.now() + CHAT_SESSION_TOKEN_TTL_DAYS * 86400_000).toISOString();

  const sessionId = crypto.randomUUID();
  const { data: session, error: sessionError } = await supabase
    .from("chat_sessions")
    .insert({
      id: sessionId,
      theme_id: payload.themeId ?? null,
      messages: [],
      updated_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (sessionError) throw sessionError;

  const { error: credentialError } = await supabase
    .from("chat_session_credentials")
    .insert({
      session_id: session.id,
      token_hash: tokenHash,
      expires_at: expiresAt,
    });
  if (credentialError) {
    // Best-effort cleanup of the newly created empty session if credential
    // creation fails; no existing session or conversation is touched.
    await supabase.from("chat_sessions").delete().eq("id", session.id);
    throw credentialError;
  }

  return {
    status: 201,
    body: { sessionId: session.id, sessionToken: token, expiresAt },
  };
}

async function handleRead(payload: Record<string, unknown>, token: string) {
  if (!supabase) return { status: 503, body: { error: "Service temporairement indisponible" } };
  if (typeof payload.sessionId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.sessionId) ||
      !isValidSessionToken(token)) {
    return { status: 400, body: { error: "Session invalide" } };
  }
  if (!await authorizeSession(payload.sessionId, token)) {
    return { status: 403, body: { error: "Accès à cette session refusé" } };
  }
  if (!await consumeRateLimit(`read:session:${payload.sessionId}`, 60, 30)) {
    return { status: 429, body: { error: "Trop de consultations. Réessayez dans une minute." } };
  }

  const { data, error } = await supabase
    .from("chat_sessions")
    .select("id, theme_id, messages, updated_at, created_at")
    .eq("id", payload.sessionId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return { status: 404, body: { error: "Session introuvable" } };
  const messages = validateStoredChatHistory(data.messages);
  if (!messages) {
    return { status: 409, body: { error: "Historique de session invalide" } };
  }

  const { data: feedback, error: feedbackError } = await supabase
    .from("chat_feedback")
    .select("message_index, rating")
    .eq("session_id", payload.sessionId);
  if (feedbackError) throw feedbackError;

  return { status: 200, body: { session: { ...data, messages }, feedback: feedback ?? [] } };
}

async function handleFeedback(payload: Record<string, unknown>, token: string) {
  if (!supabase) return { status: 503, body: { error: "Service temporairement indisponible" } };
  if (typeof payload.sessionId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.sessionId) ||
      !isValidSessionToken(token) ||
      !Number.isInteger(payload.messageIndex) ||
      (payload.rating !== null && payload.rating !== "up" && payload.rating !== "down")) {
    return { status: 400, body: { error: "Évaluation invalide" } };
  }
  if (!await authorizeSession(payload.sessionId, token)) {
    return { status: 403, body: { error: "Accès à cette session refusé" } };
  }
  if (!await consumeRateLimit(`feedback:session:${payload.sessionId}`, 60, 30)) {
    return { status: 429, body: { error: "Trop de modifications d'évaluation. Réessayez plus tard." } };
  }

  const { data: session, error: sessionError } = await supabase
    .from("chat_sessions")
    .select("messages")
    .eq("id", payload.sessionId)
    .maybeSingle();
  if (sessionError) throw sessionError;
  if (!session) return { status: 404, body: { error: "Session introuvable" } };

  const messages = Array.isArray(session.messages) ? session.messages : [];
  const index = payload.messageIndex as number;
  if (index < 0 || index >= messages.length ||
      messages[index]?.role !== "assistant") {
    return { status: 400, body: { error: "Message évalué invalide" } };
  }

  if (payload.rating === null) {
    const { error } = await supabase
      .from("chat_feedback")
      .delete()
      .eq("session_id", payload.sessionId)
      .eq("message_index", index);
    if (error) throw error;
  } else {
    const { error } = await supabase
      .from("chat_feedback")
      .upsert({
        session_id: payload.sessionId,
        message_index: index,
        rating: payload.rating,
      }, { onConflict: "session_id,message_index" });
    if (error) throw error;
  }
  return { status: 200, body: { success: true } };
}

serve(async (req) => {
  const origin = req.headers.get("origin");
  const corsHeaders = getAllowedCorsHeaders(origin, ALLOWED_ORIGINS);
  if (req.method === "OPTIONS") {
    return corsHeaders
      ? new Response(null, { status: 204, headers: corsHeaders })
      : new Response(null, { status: 403 });
  }
  if (!corsHeaders) return new Response("Origin non autorisée", { status: 403 });
  if (req.method !== "POST") {
    return json({ error: "Méthode non autorisée" }, 405, corsHeaders);
  }
  if (!supabase) {
    return json({ error: "Service temporairement indisponible" }, 503, corsHeaders);
  }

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

    const action = (payload as Record<string, unknown>).action;
    const token = req.headers.get("x-chat-session-token") ?? "";
    let result;
    if (action === "create") {
      result = await handleCreate(payload as Record<string, unknown>, req);
    } else if (action === "read") {
      result = await handleRead(payload as Record<string, unknown>, token);
    } else if (action === "feedback") {
      result = await handleFeedback(payload as Record<string, unknown>, token);
    } else {
      return json({ error: "Action inconnue" }, 400, corsHeaders);
    }
    return json(result.body, result.status, corsHeaders);
  } catch (error) {
    console.error("chat-session error", error instanceof Error ? error.message : "unknown");
    return json({ error: "Erreur serveur de session" }, 500, corsHeaders);
  }
});
