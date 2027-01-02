import { createClient } from "@supabase/supabase-js";
import { handleSendUserCredentials } from "./handler.ts";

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
  const extra = Deno.env.get("ALLOWED_ORIGINS") ??
    Deno.env.get("ALLOWED_ORIGIN") ?? "";
  const set = new Set<string>(DEFAULT_ALLOWED_ORIGINS);
  for (const part of extra.split(",")) {
    const trimmed = part.trim();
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

function timingSafeEqualString(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

Deno.serve(async (req) => {
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const resendApiKey = Deno.env.get("RESEND_API_KEY") ?? "";
  const fromEmail = Deno.env.get("FROM_EMAIL") ??
    Deno.env.get("CONTACT_REPLY_FROM") ??
    "FO COM UES ILIAD <ne-pas-repondre@focomues-iliad.fr>";
  const siteUrl = Deno.env.get("PUBLIC_SITE_URL") ??
    Deno.env.get("SITE_URL") ??
    "https://focomues-iliad.fr";

  const hasSupabaseConfig = Boolean(supabaseUrl && anonKey && serviceRoleKey);
  const callerClient = hasSupabaseConfig
    ? createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    : null;
  const adminClient = hasSupabaseConfig
    ? createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    : null;

  return await handleSendUserCredentials(req, {
    allowedOrigins: getAllowedOrigins(),
    siteUrl,
    isInternalServiceToken: (token) =>
      hasSupabaseConfig && timingSafeEqualString(token, serviceRoleKey),
    getCaller: async (token) => {
      if (!callerClient) return null;
      const { data, error } = await callerClient.auth.getUser(token);
      if (error || !data.user) return null;
      return { id: data.user.id };
    },
    getUserRoles: async (userId) => {
      if (!adminClient) return null;
      const { data, error } = await adminClient
        .from("user_roles")
        .select("role")
        .eq("user_id", userId);
      if (error) return null;
      return (data ?? []).map((r) => String(r.role));
    },
    consumeEmailRateLimit: async (emailHash) => {
      if (!adminClient || !resendApiKey) {
        return { allowed: false, error: "Configuration serveur incomplète" };
      }
      const { data, error } = await adminClient.rpc(
        "consume_credentials_email_rate_limit",
        { p_email_hash: emailHash, p_window_seconds: 300, p_max_requests: 3 },
      );
      if (error) return { allowed: false, error: error.message };
      return { allowed: Boolean(data) };
    },
    generateRecoveryLink: async (email, redirectTo) => {
      if (!adminClient) {
        return { error: "Configuration serveur incomplète" };
      }
      const { data, error } = await adminClient.auth.admin.generateLink({
        type: "recovery",
        email,
        options: { redirectTo },
      });
      if (error || !data?.properties?.action_link) {
        return { error: error?.message ?? "action_link absent" };
      }
      return { actionLink: data.properties.action_link };
    },
    sendEmail: async ({ to, subject, html }) => {
      if (!resendApiKey) {
        return { ok: false, error: "RESEND_API_KEY absente" };
      }
      const resp = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${resendApiKey}`,
        },
        body: JSON.stringify({ from: fromEmail, to: [to], subject, html }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!resp.ok) {
        return { ok: false, error: `Resend HTTP ${resp.status}` };
      }
      return { ok: true };
    },
    logError: (msg, detail) => {
      console.error(msg, detail ?? "");
    },
  });
});
