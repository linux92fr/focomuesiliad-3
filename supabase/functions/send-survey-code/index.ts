import { serve } from "@std/http/server";
import { createClient } from "@supabase/supabase-js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Max-Age": "86400",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const FROM_EMAIL = Deno.env.get("SURVEY_FROM_EMAIL") ?? "FO COM UES ILIAD <contact@focomues-iliad.fr>";
const HASH_SECRET = Deno.env.get("SURVEY_EMAIL_HASH_SECRET") ?? SERVICE_ROLE_KEY;
const DEFAULT_DOMAIN = "iliad-free.fr";
const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

async function sha256(value: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmacSha256(value: string, secret: string) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(signature)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function normalizeEmail(email: string) { return email.trim().toLowerCase(); }
function getDomain(email: string) { return email.split("@").pop()?.toLowerCase() ?? ""; }
function getClientIp(req: Request): string | null {
  // Trust only the client-IP header supplied by the Cloudflare edge.
  // Never fall back to caller-controlled forwarding headers.
  const ip = req.headers.get("cf-connecting-ip")?.trim() ?? "";
  if (!ip || ip.length > 45 || /[,\s]/.test(ip)) return null;

  const ipv4 = /^(?:(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\.){3}(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)$/.test(ip);
  let ipv6 = false;
  if (ip.includes(":")) {
    try {
      // The URL parser validates the IPv6 literal, including compression and embedded IPv4.
      ipv6 = new URL(`http://[${ip}]/`).hostname.startsWith("[");
    } catch {
      ipv6 = false;
    }
  }
  return ipv4 || ipv6 ? ip : null;
}
function generateCode() {
  const values = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / 900000) * 900000;
  do { crypto.getRandomValues(values); } while (values[0] >= limit);
  return String(100000 + (values[0] % 900000));
}
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

async function invalidateCode(id: string) {
  const { error } = await supabase.from("survey_email_verifications")
    .update({ used_at: new Date().toISOString() }).eq("id", id).is("used_at", null);
  if (error) console.error("Could not invalidate failed survey verification code", error);
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const payload = await req.json();
    const { survey_id, email } = payload ?? {};
    if (typeof survey_id !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(survey_id) ||
        typeof email !== "string") {
      return json({ error: "Identifiant du sondage ou adresse email invalide" }, 400);
    }
    if (!RESEND_API_KEY || !HASH_SECRET) return json({ error: "Service d'envoi temporairement indisponible" }, 503);

    const normalizedEmail = normalizeEmail(email);
    if (normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return json({ error: "Adresse email invalide" }, 400);
    }

    const { data: survey, error: surveyError } = await supabase.from("surveys")
      .select("id, title, is_active, starts_at, ends_at, allow_multiple_votes, participation_mode, allowed_email_domain")
      .eq("id", survey_id).maybeSingle();
    if (surveyError) throw surveyError;
    if (!survey) return json({ error: "Sondage introuvable" }, 404);
    if (!survey.is_active) return json({ error: "Ce sondage n’est plus actif" }, 400);
    const now = new Date();
    if (survey.starts_at && new Date(survey.starts_at) > now) return json({ error: "Ce sondage n’est pas encore ouvert" }, 400);
    if (survey.ends_at && new Date(survey.ends_at) < now) return json({ error: "Ce sondage est clôturé" }, 400);
    if (survey.participation_mode === "adherents_only") return json({ error: "Ce sondage est réservé aux adhérents actifs" }, 403);

    const allowedDomain = (survey.allowed_email_domain || DEFAULT_DOMAIN).replace(/^@/, "").toLowerCase();
    if (getDomain(normalizedEmail) !== allowedDomain) {
      return json({ error: `Adresse professionnelle @${allowedDomain} requise` }, 400);
    }

    const emailHash = await sha256(`${normalizedEmail}:${HASH_SECRET}`);
    if (!survey.allow_multiple_votes) {
      const { count, error } = await supabase.from("survey_external_participants")
        .select("id", { count: "exact", head: true })
        .eq("survey_id", survey_id).eq("email_hash", emailHash);
      if (error) throw error;
      if ((count ?? 0) > 0) return json({ error: "Une participation a déjà été enregistrée avec cette adresse professionnelle" }, 409);
    }

    const clientIp = getClientIp(req);
    if (!clientIp) {
      console.error("Trusted client IP header missing or invalid");
      return json({ error: "Service de vérification temporairement indisponible" }, 503);
    }
    const ipHash = await hmacSha256(clientIp, HASH_SECRET);
    const { data: rateAllowed, error: rateError } = await supabase.rpc("consume_survey_code_rate_limit", {
      p_ip_hash: ipHash, p_email_hash: emailHash, p_survey_id: survey_id,
    });
    if (rateError) {
      console.error("Survey code rate-limit error", rateError);
      return json({ error: "Service de vérification temporairement indisponible" }, 503);
    }
    if (rateAllowed !== true) return json({ error: "Trop de demandes de codes. Réessayez dans 15 minutes." }, 429);

    // Invalidate any earlier unused code for this survey/email before issuing a new one.
    const { error: invalidatePreviousError } = await supabase
      .from("survey_email_verifications")
      .update({ used_at: new Date().toISOString() })
      .eq("survey_id", survey_id)
      .eq("email_hash", emailHash)
      .is("used_at", null);
    if (invalidatePreviousError) {
      console.error("Could not invalidate previous survey verification codes", invalidatePreviousError);
      return json({ error: "Service de vérification temporairement indisponible" }, 503);
    }

    const code = generateCode();
    const codeHash = await sha256(`${normalizedEmail}:${code}:${HASH_SECRET}`);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const { data: verification, error: insertError } = await supabase
      .from("survey_email_verifications")
      .insert({ survey_id, email_hash: emailHash, code_hash: codeHash, expires_at: expiresAt })
      .select("id").single();
    if (insertError) throw insertError;

    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: FROM_EMAIL, to: [normalizedEmail],
          subject: `Code de vérification sondage FO COM - ${survey.title}`,
          html: `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#0f172a;max-width:640px;margin:0 auto;padding:24px;">
            <h2 style="color:#dc2626;">Code de vérification FO COM UES ILIAD</h2>
            <p>Bonjour, voici votre code de sécurité pour participer au sondage :</p>
            <div style="font-size:28px;font-weight:bold;letter-spacing:6px;padding:18px;text-align:center;">${code}</div>
            <p>Ce code est valable 10 minutes.</p>
            <p style="font-size:13px;color:#64748b;">Votre adresse email professionnelle est utilisée pour vérifier votre participation et vous envoyer ce code.</p>
            <p>Solidairement,<br />L'équipe FO COM UES ILIAD</p></div>`,
        }),
      });
      if (!response.ok) {
        const body = await response.text().catch(() => "");
        console.error("Resend error", response.status, body);
        await invalidateCode(verification.id);
        return json({ error: "Erreur lors de l’envoi du code" }, 502);
      }
    } catch (sendError) {
      await invalidateCode(verification.id);
      throw sendError;
    }

    return json({ success: true, message: "Code envoyé" });
  } catch (error) {
    console.error("send-survey-code error", error);
    return json({ error: "Une erreur est survenue lors de la demande du code" }, 500);
  }
});