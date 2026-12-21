import { createClient } from "@supabase/supabase-js";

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

const GENERIC_MESSAGE =
  "Si cette adresse peut être réinscrite, un lien de confirmation lui sera envoyé.";

function validEmail(value: unknown): value is string {
  return typeof value === "string" &&
    value.length <= 254 &&
    /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value);
}

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);

  try {
    const payload = await req.json();
    if (!validEmail(payload?.email)) return json({ error: "Adresse e-mail invalide." }, 400);

    const email = payload.email.trim().toLowerCase();
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const resendKey = Deno.env.get("RESEND_API_KEY");
    const siteUrl = (Deno.env.get("PUBLIC_SITE_URL") ?? Deno.env.get("SITE_URL") ??
      "https://focomues-iliad.fr").replace(/\/$/, "");
    const fromEmail = Deno.env.get("NEWSLETTER_FROM") ?? Deno.env.get("FROM_EMAIL") ??
      "FOCOM UES ILIAD <newsletter@focomues-iliad.fr>";

    if (!supabaseUrl || !serviceKey || !resendKey) {
      console.error("Missing configuration for newsletter resubscription.");
      return json({ message: GENERIC_MESSAGE });
    }

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { error: rateError } = await admin.rpc("enforce_public_submission_rate", {
      p_bucket: "newsletter-resubscription",
      p_identity: email,
      p_window_seconds: 3600,
      p_max_requests: 3,
    });
    if (rateError) {
      // Keep the response indistinguishable from an accepted request.
      return json({ message: GENERIC_MESSAGE });
    }

    const { data: subscriber, error: lookupError } = await admin
      .from("newsletter_subscribers")
      .select("email, is_active")
      .eq("email", email)
      .maybeSingle();

    if (lookupError) {
      console.error("Newsletter resubscription lookup failed:", lookupError.message);
      return json({ message: GENERIC_MESSAGE });
    }

    if (!subscriber || subscriber.is_active !== false) {
      return json({ message: GENERIC_MESSAGE });
    }

    const token = randomToken();
    const tokenHash = await sha256(token);
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

    await admin.from("newsletter_resubscription_requests")
      .delete()
      .lt("expires_at", new Date().toISOString());

    const { error: saveError } = await admin
      .from("newsletter_resubscription_requests")
      .upsert({
        email,
        token_hash: tokenHash,
        expires_at: expiresAt,
        consumed_at: null,
      }, { onConflict: "email" });

    if (saveError) {
      console.error("Newsletter resubscription request save failed:", saveError.message);
      return json({ message: GENERIC_MESSAGE });
    }

    const confirmationUrl =
      `${siteUrl}/newsletter/reinscription?token=${encodeURIComponent(token)}`;

    const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><title>Confirmer votre réinscription</title></head>
<body style="font-family:Arial,Helvetica,sans-serif;color:#334155;line-height:1.6">
  <h2>Confirmez votre réinscription à la newsletter FOCOM</h2>
  <p>Vous avez demandé à recevoir de nouveau la newsletter FOCOM UES ILIAD.</p>
  <p><a href="${confirmationUrl}" style="display:inline-block;padding:12px 20px;background:#dc2626;color:#fff;text-decoration:none;border-radius:6px">Confirmer ma réinscription</a></p>
  <p>Ce lien est valable 30 minutes et ne peut être utilisé qu'une seule fois.</p>
  <p>Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.</p>
</body></html>`;

    const mailResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: fromEmail,
        to: [email],
        subject: "Confirmez votre réinscription à la newsletter FOCOM",
        html,
      }),
    });

    if (!mailResponse.ok) {
      console.error("Resend resubscription email failed:", await mailResponse.text());
      await admin.from("newsletter_resubscription_requests").delete().eq("token_hash", tokenHash);
    }

    return json({ message: GENERIC_MESSAGE });
  } catch (error) {
    console.error("Newsletter resubscription request failed:", error);
    return json({ message: GENERIC_MESSAGE });
  }
});
