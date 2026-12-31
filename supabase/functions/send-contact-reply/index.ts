import { serve } from "@std/http/server";
import { createClient } from "@supabase/supabase-js";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})+$/i;
const MAX_REPLY_LENGTH = 10_000;

const DEFAULT_ALLOWED_ORIGINS = [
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

function getAllowedOrigins(): string[] {
  const extra = Deno.env.get("ALLOWED_ORIGINS") ?? Deno.env.get("ALLOWED_ORIGIN") ?? "";
  const set = new Set<string>(DEFAULT_ALLOWED_ORIGINS);
  for (const item of extra.split(",")) {
    const trimmed = item.trim();
    if (!trimmed || trimmed === "*") continue;
    try {
      const u = new URL(trimmed);
      if (u.protocol === "https:" || u.protocol === "http:") set.add(u.origin);
    } catch {
      // ignore invalid origin
    }
  }
  return Array.from(set);
}

function buildCorsHeaders(origin: string | null, allowed: string[]): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
  if (origin) {
    try {
      const parsed = new URL(origin).origin;
      if (allowed.includes(parsed)) headers["Access-Control-Allow-Origin"] = parsed;
    } catch {
      // ignore
    }
  }
  return headers;
}

interface ReplyPayload {
  messageId: string;
  reply: string;
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;")
    .replaceAll("\n", "<br />");
}

function sanitizeHeaderLine(value: string, maxLength = 200): string {
  return value.replace(/[\r\n\0]/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

serve(async (req) => {
  const allowedOrigins = getAllowedOrigins();
  const origin = req.headers.get("Origin");
  const corsHeaders = buildCorsHeaders(origin, allowedOrigins);
  const jsonResponse = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  const originAllowed = !origin || Boolean(corsHeaders["Access-Control-Allow-Origin"]);
  if (req.method === "OPTIONS") {
    if (!originAllowed) return new Response("Forbidden", { status: 403, headers: corsHeaders });
    return new Response("ok", { status: 200, headers: corsHeaders });
  }
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);
  if (!originAllowed) return jsonResponse({ error: "Origin not allowed" }, 403);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const resendApiKey = Deno.env.get("RESEND_API_KEY");
  const fromEmail = sanitizeHeaderLine(
    Deno.env.get("CONTACT_REPLY_FROM") || "FO COM UES ILIAD <contact@focomues-iliad.fr>",
    200,
  );

  if (!supabaseUrl || !serviceRoleKey || !resendApiKey) {
    return jsonResponse({ error: "Missing server configuration" }, 503);
  }

  const authHeader = req.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }
  const token = authHeader.slice(7).trim();
  if (!token) return jsonResponse({ error: "Unauthorized" }, 401);

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userResult, error: userError } = await supabase.auth.getUser(token);
  if (userError || !userResult.user) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  const { data: allowedRole, error: roleError } = await supabase.rpc("has_any_role", {
    _user_id: userResult.user.id,
    _roles: ["admin", "secretaire", "representant"],
  });

  if (roleError || !allowedRole) {
    return jsonResponse({ error: "Forbidden" }, 403);
  }

  let payload: ReplyPayload;
  try {
    payload = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }

  const messageId = typeof payload?.messageId === "string" ? payload.messageId.trim() : "";
  const replyText = typeof payload?.reply === "string" ? payload.reply.trim() : "";
  if (!UUID_REGEX.test(messageId) || !replyText || replyText.length > MAX_REPLY_LENGTH) {
    return jsonResponse({ error: "messageId (UUID) and valid reply are required" }, 400);
  }

  const { data: message, error: messageError } = await supabase
    .from("contact_messages")
    .select("id, name, email, subject, message")
    .eq("id", messageId)
    .maybeSingle();

  if (messageError || !message) {
    return jsonResponse({ error: "Contact message not found" }, 404);
  }

  const recipientEmail = String(message.email ?? "").trim().toLowerCase();
  if (!EMAIL_REGEX.test(recipientEmail) || recipientEmail.length > 254) {
    return jsonResponse({ error: "Invalid recipient email on contact message" }, 400);
  }

  const html = `
    <div style="font-family:Arial,sans-serif;line-height:1.6;color:#0f172a;max-width:640px;margin:0 auto;padding:24px;">
      <div style="text-align:center;margin-bottom:18px;"><img src="https://focomues-iliad.fr/logo-focom.png" width="84" height="84" alt="FO COM UES ILIAD" style="width:84px;height:84px;border-radius:12px;" /></div>
      <h2 style="color:#dc2626;margin:0 0 16px;">Réponse FO COM UES ILIAD</h2>
      <p>Bonjour ${escapeHtml(message.name || "")},</p>
      <p>Nous vous répondons suite à votre message :</p>
      <div style="background:#f8fafc;border-left:4px solid #0d9488;padding:12px 16px;margin:16px 0;">
        <strong>${escapeHtml(message.subject || "Votre message")}</strong><br />
        <span style="font-size:13px;color:#64748b;">${escapeHtml(message.message || "")}</span>
      </div>
      <div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin:16px 0;">
        ${escapeHtml(replyText)}
      </div>
      <p style="font-size:13px;color:#64748b;">Solidairement,<br />L'équipe FO COM UES ILIAD</p>
    </div>
  `;

  const resendResponse = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: fromEmail,
      to: [recipientEmail],
      subject: sanitizeHeaderLine(`Réponse FO COM - ${message.subject || "votre message"}`, 200),
      html,
    }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!resendResponse.ok) {
    console.error("[send-contact-reply] Resend delivery failed:", resendResponse.status);
    return jsonResponse({ error: "Email delivery failed" }, 502);
  }

  const { error: updateError } = await supabase
    .from("contact_messages")
    .update({
      status: "repondu",
      admin_reply: replyText,
      replied_at: new Date().toISOString(),
    })
    .eq("id", messageId);

  if (updateError) {
    return jsonResponse({ error: "Email sent but database update failed" }, 500);
  }

  return jsonResponse({ success: true });
});
