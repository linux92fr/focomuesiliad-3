import { createClient } from "@supabase/supabase-js";
import {
  handleSendWelcomeEmail,
  normalizeAllowedOrigins,
  type SubscriberRow,
} from "./handler.ts";

const IP_WINDOW_MS = 15 * 60 * 1000;
const IP_MAX_REQUESTS = 5;

Deno.serve(async (req) => {
  const supabaseUrl = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const resendKey = Deno.env.get("RESEND_API_KEY") ?? "";
  const siteUrl = (
    Deno.env.get("PUBLIC_SITE_URL") ??
    Deno.env.get("SITE_URL") ??
    "https://focomues-iliad.fr"
  ).replace(/\/+$/, "");
  const fromEmail = Deno.env.get("FROM_EMAIL") ?? "newsletter@focomues-iliad.fr";
  const allowedOrigins = normalizeAllowedOrigins(
    Deno.env.get("ALLOWED_ORIGINS") ?? Deno.env.get("ALLOWED_ORIGIN"),
  );

  const serviceClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  return await handleSendWelcomeEmail(req, {
    allowedOrigins,
    siteUrl,
    fromEmail,
    hasResendKey: Boolean(resendKey && supabaseUrl && serviceKey),
    async checkIpRateLimit(clientIp: string) {
      const now = new Date();
      const { data: limit, error: readErr } = await serviceClient
        .from("rate_limits")
        .select("id,request_count,window_start")
        .eq("ip_address", `ip:${clientIp}`)
        .eq("endpoint", "send-welcome-email")
        .maybeSingle();
      if (readErr) {
        console.error("[send-welcome-email] rate_limits read failed:", readErr.message);
        return { ok: false, allowed: false };
      }

      const expired = !limit || now.getTime() - new Date(limit.window_start).getTime() > IP_WINDOW_MS;
      if (expired) {
        const { error: upsertErr } = await serviceClient.from("rate_limits").upsert(
          {
            ip_address: `ip:${clientIp}`,
            endpoint: "send-welcome-email",
            request_count: 1,
            window_start: now.toISOString(),
            updated_at: now.toISOString(),
          },
          { onConflict: "ip_address,endpoint" },
        );
        if (upsertErr) {
          console.error("[send-welcome-email] rate_limits upsert failed:", upsertErr.message);
          return { ok: false, allowed: false };
        }
        return { ok: true, allowed: true };
      }

      if (limit.request_count >= IP_MAX_REQUESTS) {
        const elapsed = now.getTime() - new Date(limit.window_start).getTime();
        const retryAfterSeconds = Math.max(1, Math.ceil((IP_WINDOW_MS - elapsed) / 1000));
        return { ok: true, allowed: false, retryAfterSeconds };
      }

      const { error: updErr } = await serviceClient
        .from("rate_limits")
        .update({ request_count: limit.request_count + 1, updated_at: now.toISOString() })
        .eq("id", limit.id);
      if (updErr) {
        console.error("[send-welcome-email] rate_limits update failed:", updErr.message);
        return { ok: false, allowed: false };
      }
      return { ok: true, allowed: true };
    },
    async findSubscriber(email: string, unsubscribeToken: string) {
      const { data, error } = await serviceClient
        .from("newsletter_subscribers")
        .select("id, email, is_active, subscribed_at")
        .eq("email", email)
        .eq("unsubscribe_token", unsubscribeToken)
        .eq("is_active", true)
        .maybeSingle();
      if (error) {
        console.error("[send-welcome-email] subscriber lookup failed:", error.message);
        return { ok: false, subscriber: null };
      }
      return { ok: true, subscriber: (data as SubscriberRow | null) ?? null };
    },
    async claimWelcomeEmailSend(subscriberId: string) {
      const nowIso = new Date().toISOString();
      const { error } = await serviceClient.from("rate_limits").insert({
        ip_address: `sub:${subscriberId}`,
        endpoint: "send-welcome-email-sent",
        request_count: 1,
        window_start: nowIso,
        updated_at: nowIso,
      });
      if (error) {
        if (error.code === "23505") return { ok: true, claimed: false };
        console.error("[send-welcome-email] idempotency claim failed:", error.message);
        return { ok: false, claimed: false };
      }
      return { ok: true, claimed: true };
    },
    async releaseWelcomeEmailClaim(subscriberId: string) {
      await serviceClient
        .from("rate_limits")
        .delete()
        .eq("ip_address", `sub:${subscriberId}`)
        .eq("endpoint", "send-welcome-email-sent");
    },
    async sendWelcomeEmail({ from, to, subject, html }) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from, to: [to], subject, html }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) {
        console.error("[send-welcome-email] Resend error:", res.status);
        return { ok: false };
      }
      return { ok: true };
    },
  });
});
