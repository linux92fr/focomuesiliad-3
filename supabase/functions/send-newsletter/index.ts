const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });

function wrapHtml(bodyHtml: string, unsubUrl: string, siteUrl: string): string {
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;padding:32px 16px;">
    <tr><td>
      <table width="600" align="center" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.08);max-width:100%;">
        <tr>
          <td style="background:#dc2626;padding:24px 40px;text-align:center;">
            <div style="margin-bottom:12px;"><img src="https://focomues-iliad.fr/logo-focom.png" width="76" height="76" alt="FO COM UES ILIAD" style="display:inline-block;width:76px;height:76px;background:#ffffff;border-radius:12px;padding:6px;" /></div>
            <h1 style="color:#ffffff;margin:0;font-size:20px;font-weight:700;">FO COM UES ILIAD</h1>
          </td>
        </tr>
        <tr>
          <td style="padding:40px;color:#475569;line-height:1.7;">
            ${bodyHtml}
          </td>
        </tr>
        <tr>
          <td style="background:#f1f5f9;padding:20px 40px;text-align:center;border-top:1px solid #e2e8f0;">
            <p style="color:#94a3b8;font-size:12px;margin:0 0 6px;">
              Vous recevez cet email car vous êtes abonné à la newsletter FO COM UES ILIAD.
            </p>
            <p style="margin:0;">
              <a href="${unsubUrl}" style="color:#dc2626;font-size:12px;">Se désabonner</a>
              &nbsp;·&nbsp;
              <a href="${siteUrl}" style="color:#94a3b8;font-size:12px;">${siteUrl.replace("https://", "")}</a>
            </p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function normalizeFromEmail(value: string) {
  if (value.includes("<") && value.includes(">")) return value;
  if (value.includes("@")) return `FO COM UES ILIAD <${value}>`;
  return value;
}

function readDefaultApiKey(dictionaryName: "SUPABASE_PUBLISHABLE_KEYS" | "SUPABASE_SECRET_KEYS"): string | null {
  const raw = Deno.env.get(dictionaryName);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    const value = parsed?.default;
    return typeof value === "string" && value.trim() ? value.trim() : null;
  } catch {
    console.error(`Invalid ${dictionaryName} environment variable`);
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const publishableKey = readDefaultApiKey("SUPABASE_PUBLISHABLE_KEYS") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const secretKey = readDefaultApiKey("SUPABASE_SECRET_KEYS") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !publishableKey || !secretKey) return json({ error: "Configuration Supabase manquante" }, 500);
  const resendKey = Deno.env.get("RESEND_API_KEY");
  const siteUrl = Deno.env.get("PUBLIC_SITE_URL") ?? Deno.env.get("SITE_URL") ?? "https://beta.focomues-iliad.fr";
  const fromEmail = normalizeFromEmail(
    Deno.env.get("NEWSLETTER_FROM")
      ?? Deno.env.get("CONTACT_REPLY_FROM")
      ?? Deno.env.get("FROM_EMAIL")
      ?? "FO COM UES ILIAD <contact@focomues-iliad.fr>"
  );

  if (!resendKey) return json({ error: "RESEND_API_KEY manquant" }, 500);

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return json({ error: "Non autorisé" }, 401);

  const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { Authorization: authHeader, apikey: publishableKey },
  });
  if (!userRes.ok) return json({ error: "Token invalide" }, 401);
  const { id: userId } = await userRes.json();

  const roleRes = await fetch(
    `${supabaseUrl}/rest/v1/user_roles?user_id=eq.${userId}&role=in.(admin,secretaire,representant,redacteur)&select=role&limit=1`,
    { headers: { apikey: secretKey } },
  );
  const roles = await roleRes.json();
  if (!Array.isArray(roles) || roles.length === 0) return json({ error: "Accès refusé" }, 403);

  const payload = await req.json();
  const newsletterId = payload?.newsletterId;
  const recipientEmails: string[] = Array.isArray(payload?.recipientEmails)
    ? Array.from(new Set(payload.recipientEmails
        .filter((email: unknown) => typeof email === "string" && email.includes("@"))
        .map((email: string) => email.trim().toLowerCase())))
    : [];
  const force = payload?.force === true;

  if (!newsletterId) return json({ error: "newsletterId requis" }, 400);
  if (payload?.sendAll === true) {
    return json({ error: "Envoi global désactivé par sécurité. Sélectionnez explicitement les destinataires." }, 400);
  }
  if (recipientEmails.length === 0) {
    return json({ error: "Aucun destinataire sélectionné. recipientEmails est obligatoire." }, 400);
  }
  if (recipientEmails.length > 20) {
    return json({ error: "Maximum 20 destinataires par envoi. Faites plusieurs sélections." }, 400);
  }

  const runningSendRes = await fetch(
    `${supabaseUrl}/rest/v1/newsletter_sends?newsletter_id=eq.${newsletterId}&status=eq.sending&select=id&limit=1`,
    { headers: { apikey: secretKey } },
  );
  const runningSends = await runningSendRes.json();
  if (!force && Array.isArray(runningSends) && runningSends.length > 0) {
    return json({ error: "Un envoi de cette newsletter est déjà en cours." }, 409);
  }

  const nlRes = await fetch(
    `${supabaseUrl}/rest/v1/newsletters?id=eq.${newsletterId}&select=*&limit=1`,
    { headers: { apikey: secretKey } },
  );
  const newsletters = await nlRes.json();
  if (!Array.isArray(newsletters) || !newsletters.length) {
    return json({ error: "Newsletter introuvable" }, 404);
  }
  const newsletter = newsletters[0];

  const emailFilter = recipientEmails.map((email) => `"${email.replaceAll('"', '')}"`).join(",");
  const subsRes = await fetch(
    `${supabaseUrl}/rest/v1/newsletter_subscribers?is_active=eq.true&email=in.(${emailFilter})&select=email,unsubscribe_token`,
    { headers: { apikey: secretKey } },
  );
  const subscribers: Array<{ email: string; unsubscribe_token?: string | null }> = await subsRes.json();

  if (!subscribers.length) {
    return json({ success: false, error: "Aucun destinataire actif sélectionné", totalRecipients: 0, successfulSends: 0, failedSends: 0 }, 400);
  }

  const sendRes = await fetch(`${supabaseUrl}/rest/v1/newsletter_sends`, {
    method: "POST",
    headers: {
      apikey: secretKey,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: JSON.stringify({
      newsletter_id: newsletterId,
      sent_by: userId,
      status: "sending",
      total_recipients: subscribers.length,
      successful_sends: 0,
      failed_sends: 0,
    }),
  });
  const sendRecords = await sendRes.json();
  const sendId: string | undefined = Array.isArray(sendRecords) ? sendRecords[0]?.id : undefined;

  let successful = 0;
  let failed = 0;

  const emails = subscribers.map((sub) => {
    const unsubParam = sub.unsubscribe_token
      ? `token=${sub.unsubscribe_token}`
      : `email=${encodeURIComponent(sub.email)}`;

    return {
      from: fromEmail,
      to: [sub.email],
      subject: newsletter.subject,
      html: wrapHtml(
        newsletter.body_html,
        `${siteUrl}/newsletter/unsubscribe?${unsubParam}`,
        siteUrl,
      ),
    };
  });

  const batchRes = await fetch("https://api.resend.com/emails/batch", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(emails),
  });

  if (batchRes.ok) {
    successful = subscribers.length;
  } else {
    failed = subscribers.length;
    console.error("Batch send error:", await batchRes.text());
  }

  if (sendId) {
    await fetch(`${supabaseUrl}/rest/v1/newsletter_sends?id=eq.${sendId}`, {
      method: "PATCH",
      headers: {
        apikey: secretKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        status: failed === 0 ? "completed" : "failed",
        successful_sends: successful,
        failed_sends: failed,
        sent_at: new Date().toISOString(),
      }),
    });
  }

  return json({
    success: failed === 0,
    totalRecipients: subscribers.length,
    successfulSends: successful,
    failedSends: failed,
    requestedRecipients: recipientEmails.length,
  });
});
