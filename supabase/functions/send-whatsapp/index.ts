import {
  API_VERSION_REGEX,
  handleSendWhatsapp,
  isValidUuid,
  normalizeAllowedOrigins,
  normalizePhone,
  PHONE_NUMBER_ID_REGEX,
  type WhatsappSubscriber,
} from "./handler.ts";

Deno.serve(async (req) => {
  const supabaseUrl = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const accessToken = (Deno.env.get("WHATSAPP_ACCESS_TOKEN") ?? "").trim();
  const phoneNumberId = (Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") ?? "").trim();
  const rawApiVersion = (Deno.env.get("WHATSAPP_API_VERSION") ?? "v22.0").trim();
  const apiVersion = API_VERSION_REGEX.test(rawApiVersion) ? rawApiVersion : "v22.0";
  const siteUrl = (
    Deno.env.get("PUBLIC_SITE_URL") ??
    Deno.env.get("SITE_URL") ??
    "https://focomues-iliad.fr"
  ).replace(/\/+$/, "");
  const allowedOrigins = normalizeAllowedOrigins(
    Deno.env.get("ALLOWED_ORIGINS") ?? Deno.env.get("ALLOWED_ORIGIN"),
  );

  const hasWhatsappConfig = Boolean(
    supabaseUrl &&
      serviceKey &&
      accessToken &&
      PHONE_NUMBER_ID_REGEX.test(phoneNumberId),
  );

  const serviceHeaders = {
    Authorization: `Bearer ${serviceKey}`,
    apikey: serviceKey,
    Accept: "application/json",
  };

  return await handleSendWhatsapp(req, {
    allowedOrigins,
    siteUrl,
    hasWhatsappConfig,
    templateByKind: {
      article: Deno.env.get("WHATSAPP_TEMPLATE_ARTICLE") ?? "nouvelle_actualite",
      event: Deno.env.get("WHATSAPP_TEMPLATE_EVENT") ?? "nouvel_evenement",
    },
    async getCaller(authHeader) {
      const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
        headers: { Authorization: authHeader, apikey: serviceKey },
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) return null;
      const body = await res.json().catch(() => null);
      return isValidUuid(body?.id) ? { id: body.id } : null;
    },
    async getUserRoles(userId) {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/user_roles?user_id=eq.${encodeURIComponent(userId)}&select=role`,
        { headers: serviceHeaders, signal: AbortSignal.timeout(15_000) },
      );
      if (!res.ok) return { ok: false, roles: [] };
      const rows = await res.json().catch(() => null);
      if (!Array.isArray(rows)) return { ok: false, roles: [] };
      return {
        ok: true,
        roles: rows.map((r: { role?: unknown }) => String(r?.role ?? "")).filter(Boolean),
      };
    },
    async getPublishedArticle(id) {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/articles?id=eq.${encodeURIComponent(id)}&is_published=eq.true&select=title,slug&limit=1`,
        { headers: serviceHeaders, signal: AbortSignal.timeout(15_000) },
      );
      if (!res.ok) return { ok: false, article: null };
      const rows = await res.json().catch(() => null);
      if (!Array.isArray(rows)) return { ok: false, article: null };
      const row = rows[0] as { title?: unknown; slug?: unknown } | undefined;
      if (!row) return { ok: true, article: null };
      return {
        ok: true,
        article: { title: String(row.title ?? ""), slug: String(row.slug ?? "") },
      };
    },
    async getPublicEvent(id) {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/events?id=eq.${encodeURIComponent(id)}&is_public=eq.true&select=title&limit=1`,
        { headers: serviceHeaders, signal: AbortSignal.timeout(15_000) },
      );
      if (!res.ok) return { ok: false, event: null };
      const rows = await res.json().catch(() => null);
      if (!Array.isArray(rows)) return { ok: false, event: null };
      const row = rows[0] as { title?: unknown } | undefined;
      if (!row) return { ok: true, event: null };
      return { ok: true, event: { title: String(row.title ?? "") } };
    },
    async getAlreadySentPhones(kind, targetId) {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/whatsapp_notifications?kind=eq.${encodeURIComponent(kind)}&target_id=eq.${encodeURIComponent(targetId)}&status=eq.sent&select=phone`,
        { headers: serviceHeaders, signal: AbortSignal.timeout(15_000) },
      );
      if (!res.ok) return { ok: false, phones: new Set() };
      const rows = await res.json().catch(() => null);
      if (!Array.isArray(rows)) return { ok: false, phones: new Set() };
      const phones = new Set<string>();
      for (const row of rows as Array<{ phone?: unknown }>) {
        const normalized = normalizePhone(String(row?.phone ?? ""));
        if (normalized) phones.add(normalized);
      }
      return { ok: true, phones };
    },
    async getSubscribers(kind) {
      const prefColumn = kind === "article" ? "notify_articles" : "notify_actions";
      const res = await fetch(
        `${supabaseUrl}/rest/v1/notification_preferences?select=user_id,whatsapp_number&notify_whatsapp=eq.true&whatsapp_number=not.is.null&${prefColumn}=eq.true`,
        { headers: serviceHeaders, signal: AbortSignal.timeout(15_000) },
      );
      if (!res.ok) return { ok: false, subscribers: [] };
      const rows = await res.json().catch(() => null);
      if (!Array.isArray(rows)) return { ok: false, subscribers: [] };
      return { ok: true, subscribers: rows as WhatsappSubscriber[] };
    },
    async sendTemplateMessage({ phone, template, title, url }) {
      const message = {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: phone,
        type: "template",
        template: {
          name: template,
          language: { code: "fr" },
          components: [
            {
              type: "body",
              parameters: [
                { type: "text", parameter_name: "title", text: title },
                { type: "text", parameter_name: "url", text: url },
              ],
            },
          ],
        },
      };
      try {
        const res = await fetch(
          `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(message),
            signal: AbortSignal.timeout(15_000),
          },
        );
        const body = await res.json().catch(() => null);
        if (res.ok) {
          const messages = (body as { messages?: { id?: string }[] } | null)?.messages;
          return {
            ok: true,
            messageId: messages && messages[0]?.id ? String(messages[0].id) : null,
            providerResponse: { ok: true, status: res.status },
          };
        }
        return {
          ok: false,
          messageId: null,
          providerResponse: { ok: false, status: res.status },
        };
      } catch {
        return {
          ok: false,
          messageId: null,
          providerResponse: { ok: false, error: "network_error" },
        };
      }
    },
    async logNotification(row) {
      await fetch(`${supabaseUrl}/rest/v1/whatsapp_notifications`, {
        method: "POST",
        headers: {
          ...serviceHeaders,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify(row),
        signal: AbortSignal.timeout(10_000),
      });
    },
  });
});
