// Rappels quotidiens du calendrier de l'Avent FO COM UES Iliad (1er au 24 décembre).
// RGPD : finalité unique (rappel de l'événement), consentement explicite,
// désinscription en un clic, purge automatique des adresses après l'événement.
import {
  handleAventReminder,
  normalizeAllowedOrigins,
  UUID_REGEX,
  type AventSubscriberRow,
} from "./handler.ts";

const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_SUBSCRIBE_PER_IP = 5;
const MAX_UNSUBSCRIBE_PER_IP = 20;

Deno.serve(async (req) => {
  const supabaseUrl = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const resendKey = Deno.env.get("RESEND_API_KEY") ?? "";
  const siteUrl = (
    Deno.env.get("PUBLIC_SITE_URL") ??
    Deno.env.get("SITE_URL") ??
    "https://focomues-iliad.fr"
  ).replace(/\/+$/, "");
  const fromEmail =
    Deno.env.get("NEWSLETTER_FROM") ??
    Deno.env.get("CONTACT_REPLY_FROM") ??
    "FO COM UES ILIAD <contact@focomues-iliad.fr>";
  const allowedOrigins = normalizeAllowedOrigins(
    Deno.env.get("ALLOWED_ORIGINS") ?? Deno.env.get("ALLOWED_ORIGIN"),
  );

  const restHeaders: Record<string, string> = {
    Authorization: `Bearer ${serviceKey}`,
    apikey: serviceKey,
    "Content-Type": "application/json",
  };

  return await handleAventReminder(req, {
    allowedOrigins,
    siteUrl,
    async checkPublicRateLimit(clientIp, action) {
      const endpoint = `avent-${action}`;
      const maxReq = action === "subscribe" ? MAX_SUBSCRIBE_PER_IP : MAX_UNSUBSCRIBE_PER_IP;
      const key = `ip:${clientIp}`;
      const now = new Date();

      const readRes = await fetch(
        `${supabaseUrl}/rest/v1/rate_limits?ip_address=eq.${encodeURIComponent(key)}&endpoint=eq.${encodeURIComponent(endpoint)}&select=id,request_count,window_start&limit=1`,
        { headers: restHeaders, signal: AbortSignal.timeout(10_000) },
      );
      if (!readRes.ok) return { ok: false, allowed: false };
      const rows = await readRes.json().catch(() => null);
      if (!Array.isArray(rows)) return { ok: false, allowed: false };
      const limit = rows[0] as { id: string; request_count: number; window_start: string } | undefined;

      const expired = !limit || now.getTime() - new Date(limit.window_start).getTime() > RATE_WINDOW_MS;
      if (expired) {
        const upsertRes = await fetch(
          `${supabaseUrl}/rest/v1/rate_limits?on_conflict=ip_address,endpoint`,
          {
            method: "POST",
            headers: { ...restHeaders, Prefer: "resolution=merge-duplicates,return=minimal" },
            body: JSON.stringify({
              ip_address: key,
              endpoint,
              request_count: 1,
              window_start: now.toISOString(),
              updated_at: now.toISOString(),
            }),
            signal: AbortSignal.timeout(10_000),
          },
        );
        return { ok: upsertRes.ok, allowed: upsertRes.ok };
      }

      if (limit.request_count >= maxReq) {
        const elapsed = now.getTime() - new Date(limit.window_start).getTime();
        const retryAfterSeconds = Math.max(1, Math.ceil((RATE_WINDOW_MS - elapsed) / 1000));
        return { ok: true, allowed: false, retryAfterSeconds };
      }

      const updRes = await fetch(
        `${supabaseUrl}/rest/v1/rate_limits?id=eq.${encodeURIComponent(limit.id)}`,
        {
          method: "PATCH",
          headers: { ...restHeaders, Prefer: "return=minimal" },
          body: JSON.stringify({
            request_count: limit.request_count + 1,
            updated_at: now.toISOString(),
          }),
          signal: AbortSignal.timeout(10_000),
        },
      );
      return { ok: updRes.ok, allowed: updRes.ok };
    },
    async findReminderByEmail(email) {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/avent_reminders?email=eq.${encodeURIComponent(email)}&select=id,is_active&limit=1`,
        { headers: restHeaders, signal: AbortSignal.timeout(10_000) },
      );
      if (!res.ok) return { ok: false, row: null };
      const rows = await res.json().catch(() => null);
      if (!Array.isArray(rows)) return { ok: false, row: null };
      return { ok: true, row: (rows[0] as { id: string; is_active: boolean } | undefined) ?? null };
    },
    async reactivateReminder(id, token) {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/avent_reminders?id=eq.${encodeURIComponent(id)}`,
        {
          method: "PATCH",
          headers: restHeaders,
          body: JSON.stringify({
            is_active: true,
            unsubscribe_token: token,
            consented_at: new Date().toISOString(),
            unsubscribed_at: null,
            sent_at: null,
          }),
          signal: AbortSignal.timeout(10_000),
        },
      );
      return { ok: res.ok };
    },
    async createReminder(email, token) {
      const res = await fetch(`${supabaseUrl}/rest/v1/avent_reminders`, {
        method: "POST",
        headers: restHeaders,
        body: JSON.stringify({ email, unsubscribe_token: token, is_active: true }),
        signal: AbortSignal.timeout(10_000),
      });
      return { ok: res.ok };
    },
    async unsubscribeByToken(token) {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/avent_reminders?unsubscribe_token=eq.${encodeURIComponent(token)}`,
        {
          method: "PATCH",
          headers: restHeaders,
          body: JSON.stringify({ is_active: false, unsubscribed_at: new Date().toISOString() }),
          signal: AbortSignal.timeout(10_000),
        },
      );
      return { ok: res.ok };
    },
    async getCronSecret() {
      const res = await fetch(`${supabaseUrl}/rest/v1/avent_cron?id=eq.1&select=secret&limit=1`, {
        headers: restHeaders,
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) return { ok: false, secret: null };
      const rows = await res.json().catch(() => null);
      if (!Array.isArray(rows) || rows.length === 0) return { ok: true, secret: null };
      return { ok: true, secret: typeof rows[0]?.secret === "string" ? rows[0].secret : null };
    },
    async getCallerRoles(authHeader) {
      const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
        headers: { Authorization: authHeader, apikey: serviceKey },
        signal: AbortSignal.timeout(10_000),
      });
      if (!userRes.ok) return { ok: false, roles: [] };
      const user = await userRes.json().catch(() => null);
      if (!user?.id || !UUID_REGEX.test(String(user.id))) return { ok: false, roles: [] };
      const roleRes = await fetch(
        `${supabaseUrl}/rest/v1/user_roles?user_id=eq.${encodeURIComponent(user.id)}&select=role`,
        { headers: restHeaders, signal: AbortSignal.timeout(10_000) },
      );
      if (!roleRes.ok) return { ok: false, roles: [] };
      const roles = await roleRes.json().catch(() => null);
      if (!Array.isArray(roles)) return { ok: false, roles: [] };
      return {
        ok: true,
        roles: roles.map((r: { role?: unknown }) => String(r?.role ?? "")).filter(Boolean),
      };
    },
    async listPendingSubscribers(dayStartIso) {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/avent_reminders?is_active=eq.true&or=(sent_at.is.null,sent_at.lt.${encodeURIComponent(dayStartIso)})&select=id,email,unsubscribe_token&order=created_at.asc&limit=1000`,
        { headers: restHeaders, signal: AbortSignal.timeout(15_000) },
      );
      if (!res.ok) return { ok: false, subscribers: [] };
      const rows = await res.json().catch(() => null);
      if (!Array.isArray(rows)) return { ok: false, subscribers: [] };
      return { ok: true, subscribers: rows as AventSubscriberRow[] };
    },
    async markSent(ids) {
      const safeIds = ids.filter((id) => UUID_REGEX.test(id));
      if (safeIds.length === 0) return;
      const idFilter = safeIds.map((id) => encodeURIComponent(`"${id}"`)).join(",");
      await fetch(`${supabaseUrl}/rest/v1/avent_reminders?id=in.(${idFilter})`, {
        method: "PATCH",
        headers: restHeaders,
        body: JSON.stringify({ sent_at: new Date().toISOString() }),
        signal: AbortSignal.timeout(15_000),
      });
    },
    async sendBatch(items) {
      if (!resendKey || items.length === 0) return items.length === 0;
      const res = await fetch("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(
          items.map((item) => ({
            from: fromEmail,
            to: [item.email],
            subject: item.subject,
            html: item.html,
          })),
        ),
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) {
        console.error("[avent-reminder] Resend batch failed", res.status);
        return false;
      }
      return true;
    },
  });
});
