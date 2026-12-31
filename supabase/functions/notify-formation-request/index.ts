import { createClient } from "@supabase/supabase-js";
import {
  handleNotifyFormationRequest,
  normalizeAllowedOrigins,
  type FormationRequestRow,
} from "./handler.ts";

const RATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_REQUESTS_PER_HOUR = 5;

Deno.serve(async (req: Request) => {
  const supabaseUrl = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const resendKey = Deno.env.get("RESEND_API_KEY") ?? "";
  const allowedOrigins = normalizeAllowedOrigins(
    Deno.env.get("ALLOWED_ORIGINS") ?? Deno.env.get("ALLOWED_ORIGIN"),
  );

  const hasConfig = Boolean(supabaseUrl && serviceKey && resendKey);
  const supabase = hasConfig
    ? createClient(supabaseUrl, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;

  return await handleNotifyFormationRequest(req, {
    allowedOrigins,
    hasConfig,
    async consumeIpRateLimit(clientIp) {
      if (!supabase) return { ok: false, allowed: false };
      const now = new Date();
      const { data: limit, error: readError } = await supabase
        .from("rate_limits")
        .select("id,request_count,window_start")
        .eq("ip_address", clientIp)
        .eq("endpoint", "notify-formation-request")
        .maybeSingle();
      if (readError) {
        console.error("[notify-formation-request] rate_limits read failed:", readError.message);
        return { ok: false, allowed: false };
      }

      const windowExpired =
        !limit || now.getTime() - new Date(limit.window_start).getTime() > RATE_WINDOW_MS;
      if (windowExpired) {
        const { error: upsertError } = await supabase.from("rate_limits").upsert(
          {
            ip_address: clientIp,
            endpoint: "notify-formation-request",
            request_count: 1,
            window_start: now.toISOString(),
            updated_at: now.toISOString(),
          },
          { onConflict: "ip_address,endpoint" },
        );
        if (upsertError) {
          console.error("[notify-formation-request] rate_limits upsert failed:", upsertError.message);
          return { ok: false, allowed: false };
        }
        return { ok: true, allowed: true };
      }

      if (limit.request_count >= MAX_REQUESTS_PER_HOUR) {
        const elapsed = now.getTime() - new Date(limit.window_start).getTime();
        return {
          ok: true,
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((RATE_WINDOW_MS - elapsed) / 1000)),
        };
      }

      const { error: updateError } = await supabase
        .from("rate_limits")
        .update({ request_count: limit.request_count + 1, updated_at: now.toISOString() })
        .eq("id", limit.id);
      if (updateError) {
        console.error("[notify-formation-request] rate_limits update failed:", updateError.message);
        return { ok: false, allowed: false };
      }
      return { ok: true, allowed: true };
    },
    async getFormationRequest(requestId) {
      if (!supabase) return { ok: false, row: null };
      const { data, error } = await supabase
        .from("formation_requests")
        .select("id,created_at,last_name,first_name,email,formation_title,session_start,session_end,company")
        .eq("id", requestId)
        .maybeSingle();
      if (error) {
        console.error("[notify-formation-request] request fetch failed:", error.message);
        return { ok: false, row: null };
      }
      return { ok: true, row: (data as FormationRequestRow | null) ?? null };
    },
    async claimRequestNotification(requestId) {
      if (!supabase) return { ok: false, claimed: false };
      const nowIso = new Date().toISOString();
      const { error } = await supabase.from("rate_limits").insert({
        ip_address: `req:${requestId}`,
        endpoint: "notify-formation-request-sent",
        request_count: 1,
        window_start: nowIso,
        updated_at: nowIso,
      });
      if (error) {
        if (error.code === "23505") return { ok: true, claimed: false };
        console.error("[notify-formation-request] idempotency claim failed:", error.message);
        return { ok: false, claimed: false };
      }
      return { ok: true, claimed: true };
    },
    async releaseRequestNotification(requestId) {
      if (!supabase) return;
      await supabase
        .from("rate_limits")
        .delete()
        .eq("ip_address", `req:${requestId}`)
        .eq("endpoint", "notify-formation-request-sent");
    },
    async sendNotificationEmail({ subject, html }) {
      const mail = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: "FO COM UES ILIAD <contact@focomues-iliad.fr>",
          to: ["formation@focomues-iliad.fr"],
          subject,
          html,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!mail.ok) {
        console.error("[notify-formation-request] Resend error", mail.status);
        return { ok: false };
      }
      return { ok: true };
    },
  });
});
