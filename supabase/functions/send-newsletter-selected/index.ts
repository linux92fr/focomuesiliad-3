import {
  buildSafePostgrestEmailInFilter,
  handleSendNewsletterSelected,
  isValidUuid,
  MAX_SEND_ALL_RECIPIENTS,
  normalizeAllowedOrigins,
  normalizeFromEmail,
  type NewsletterRecord,
  type NewsletterSubscriber,
} from "./handler.ts";

Deno.serve(async (req) => {
  const supabaseUrl = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const resendKey = Deno.env.get("RESEND_API_KEY") ?? "";
  const siteUrl = (
    Deno.env.get("PUBLIC_SITE_URL") ??
    Deno.env.get("SITE_URL") ??
    "https://focomues-iliad.fr"
  ).replace(/\/+$/, "");
  const fromEmail = normalizeFromEmail(
    Deno.env.get("NEWSLETTER_FROM") ??
      Deno.env.get("CONTACT_REPLY_FROM") ??
      Deno.env.get("FROM_EMAIL") ??
      "FO COM UES ILIAD <contact@focomues-iliad.fr>",
  );
  const allowedOrigins = normalizeAllowedOrigins(
    Deno.env.get("ALLOWED_ORIGINS") ?? Deno.env.get("ALLOWED_ORIGIN"),
  );

  const serviceHeaders = {
    Authorization: `Bearer ${serviceKey}`,
    apikey: serviceKey,
  };

  return await handleSendNewsletterSelected(req, {
    allowedOrigins,
    siteUrl,
    fromEmail,
    hasResendKey: Boolean(resendKey && supabaseUrl && serviceKey),
    async getCaller(authHeader: string) {
      const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
        headers: { Authorization: authHeader, apikey: serviceKey },
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) return null;
      const body = await res.json().catch(() => null);
      return isValidUuid(body?.id) ? { id: body.id } : null;
    },
    async getUserRoles(userId: string) {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/user_roles?user_id=eq.${encodeURIComponent(userId)}&select=role`,
        { headers: serviceHeaders, signal: AbortSignal.timeout(15_000) },
      );
      if (!res.ok) {
        console.error("[send-newsletter-selected] role lookup failed", res.status);
        return { ok: false, roles: [] };
      }
      const rows = await res.json().catch(() => null);
      if (!Array.isArray(rows)) return { ok: false, roles: [] };
      return {
        ok: true,
        roles: rows.map((r: { role?: unknown }) => String(r?.role ?? "")).filter(Boolean),
      };
    },
    async hasRunningSend(newsletterId: string) {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/newsletter_sends?newsletter_id=eq.${encodeURIComponent(newsletterId)}&status=eq.sending&select=id&limit=1`,
        { headers: serviceHeaders, signal: AbortSignal.timeout(15_000) },
      );
      if (!res.ok) return { ok: false, running: false };
      const rows = await res.json().catch(() => null);
      return { ok: Array.isArray(rows), running: Array.isArray(rows) && rows.length > 0 };
    },
    async getNewsletter(newsletterId: string) {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/newsletters?id=eq.${encodeURIComponent(newsletterId)}&select=id,subject,body_html&limit=1`,
        { headers: serviceHeaders, signal: AbortSignal.timeout(15_000) },
      );
      if (!res.ok) return { ok: false, newsletter: null };
      const rows = await res.json().catch(() => null);
      if (!Array.isArray(rows)) return { ok: false, newsletter: null };
      return { ok: true, newsletter: (rows[0] as NewsletterRecord | undefined) ?? null };
    },
    async getAllActiveSubscribers() {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/newsletter_subscribers?is_active=eq.true&select=email,unsubscribe_token&order=subscribed_at.asc&limit=${MAX_SEND_ALL_RECIPIENTS + 1}`,
        { headers: serviceHeaders, signal: AbortSignal.timeout(20_000) },
      );
      if (!res.ok) return { ok: false, subscribers: [] };
      const rows = await res.json().catch(() => null);
      if (!Array.isArray(rows)) return { ok: false, subscribers: [] };
      return { ok: true, subscribers: rows as NewsletterSubscriber[] };
    },
    async getActiveSubscribersByEmails(emails: string[]) {
      const inFilter = buildSafePostgrestEmailInFilter(emails);
      const res = await fetch(
        `${supabaseUrl}/rest/v1/newsletter_subscribers?is_active=eq.true&email=${inFilter}&select=email,unsubscribe_token`,
        { headers: serviceHeaders, signal: AbortSignal.timeout(15_000) },
      );
      if (!res.ok) return { ok: false, subscribers: [] };
      const rows = await res.json().catch(() => null);
      if (!Array.isArray(rows)) return { ok: false, subscribers: [] };
      return { ok: true, subscribers: rows as NewsletterSubscriber[] };
    },
    async createSendRecord(record) {
      const res = await fetch(`${supabaseUrl}/rest/v1/newsletter_sends`, {
        method: "POST",
        headers: {
          ...serviceHeaders,
          "Content-Type": "application/json",
          Prefer: "return=representation",
        },
        body: JSON.stringify({
          newsletter_id: record.newsletter_id,
          sent_by: record.sent_by,
          status: "sending",
          total_recipients: record.total_recipients,
          successful_sends: 0,
          failed_sends: 0,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) return { ok: false };
      const rows = await res.json().catch(() => null);
      const sendId = Array.isArray(rows) && isValidUuid(rows[0]?.id) ? rows[0].id : undefined;
      return { ok: true, sendId };
    },
    async sendEmailBatch(emails) {
      try {
        const res = await fetch("https://api.resend.com/emails/batch", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(emails),
          signal: AbortSignal.timeout(30_000),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          console.error("[send-newsletter-selected] Resend batch error:", res.status, text.slice(0, 300));
          return { ok: false, errorDetail: `HTTP ${res.status}` };
        }
        return { ok: true };
      } catch (err) {
        console.error("[send-newsletter-selected] Resend fetch failed:", err);
        return { ok: false, errorDetail: "network_error" };
      }
    },
    async finalizeSendRecord(sendId, update) {
      if (!isValidUuid(sendId)) return;
      await fetch(`${supabaseUrl}/rest/v1/newsletter_sends?id=eq.${encodeURIComponent(sendId)}`, {
        method: "PATCH",
        headers: { ...serviceHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          status: update.status,
          successful_sends: update.successful_sends,
          failed_sends: update.failed_sends,
          sent_at: new Date().toISOString(),
          error_details: update.error_details,
        }),
        signal: AbortSignal.timeout(15_000),
      });
    },
  });
});
