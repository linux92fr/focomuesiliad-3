import { serve } from "@std/http/server";
import { createClient } from "@supabase/supabase-js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Max-Age": "86400",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const LEGACY_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

function readDefaultApiKey(dictionaryName: "SUPABASE_SECRET_KEYS"): string | null {
  const raw = Deno.env.get(dictionaryName);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || !("default" in parsed)) return null;
    const value = (parsed as Record<string, unknown>).default;
    return typeof value === "string" && value.trim() ? value.trim() : null;
  } catch {
    console.error(`Invalid ${dictionaryName} environment variable`);
    return null;
  }
}

const SECRET_KEY = readDefaultApiKey("SUPABASE_SECRET_KEYS") ?? LEGACY_SERVICE_ROLE_KEY;
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const FROM_EMAIL = Deno.env.get("SURVEY_FROM_EMAIL") ?? "FO COM UES ILIAD <contact@focomues-iliad.fr>";
// Keep the legacy fallback unchanged: this secret participates in hashes already stored in the database.
const HASH_SECRET = Deno.env.get("SURVEY_EMAIL_HASH_SECRET") ?? LEGACY_SERVICE_ROLE_KEY;
const DEFAULT_DOMAIN = "iliad-free.fr";

if (!SUPABASE_URL || !SECRET_KEY) {
  throw new Error("Missing Supabase URL or secret API key");
}

const supabase = createClient(SUPABASE_URL, SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function sha256(value: string) {
  const data = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function normalizeEmail(email: string) { return email.trim().toLowerCase(); }
function getDomain(email: string) { return email.split("@").pop()?.toLowerCase() ?? ""; }
function generateCode() {
  const values = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / 900000) * 900000;
  do { crypto.getRandomValues(values); } while (values[0] >= limit);
  return String(100000 + (values[0] % 900000));
}
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

function getClientIp(req: Request) {
  // Cloudflare's connecting-IP header is preferred; use gateway forwarding headers as fallbacks.
  const raw = req.headers.get("cf-connecting-ip") ??
    req.headers.get("x-real-ip") ??
    req.headers.get("x-forwarded-for")?.split(",")[0] ??
    "";
  const ip = raw.trim();
  return ip.length > 0 && ip.length <= 128 ? ip : "unknown";
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const payload = await req.json();
    const { survey_id, email } = payload ?? {};
    if (typeof survey_id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(survey_id) ||
        typeof email !== "string") {
      return json({ error: "Identifiant du sondage ou adresse email invalide" }, 400);
    }
    if (!RESEND_API_KEY) return json({ error: "Service d'envoi temporairement indisponible" }, 503);

    const normalizedEmail = normalizeEmail(email);
    if (normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return json({ error: "Adresse email invalide" }, 400);
    }

    const { data: survey, error: surveyError } = await supabase
      .from("surveys")
      .select("id, title, is_active, starts_at, ends_at, allow_multiple_votes, participation_mode, allowed_email_domain")
      .eq("id", survey_id)
      .maybeSingle();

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

    // Multiple-vote surveys must permit requesting a fresh verification code
    // even when this address has already submitted a previous participation.
    if (!survey.allow_multiple_votes) {
      const { count, error: participantError } = await supabase
        .from("survey_external_participants")
        .select("id", { count: "exact", head: true })
        .eq("survey_id", survey_id)
        .eq("email_hash", emailHash);
      if (participantError) throw participantError;
      if ((count ?? 0) > 0) {
        return json({ error: "Une participation a déjà été enregistrée avec cette adresse professionnelle" }, 409);
      }
    }

    const { data: rateAllowed, error: rateError } = await supabase.rpc("consume_survey_code_rate_limit", {
      p_ip_address: getClientIp(req),
      p_email_hash: emailHash,
      p_survey_id: survey_id,
    });
    if (rateError) {
      console.error("Survey code rate-limit error", rateError);
      return json({ error: "Service de vérification temporairement indisponible" }, 503);
    }
    if (rateAllowed !== true) {
      return json({ error: "Trop de demandes de codes. Réessayez dans 15 minutes." }, 429);
    }

    const code = generateCode();
    const codeHash = await sha256(`${normalizedEmail}:${code}:${HASH_SECRET}`);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    const { error: insertError } = await supabase.from("survey_email_verifications").insert({
      survey_id, email_hash: emailHash, code_hash: codeHash, expires_at: expiresAt,
    });
    if (insertError) throw insertError;

    const resendResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Authorization": `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: FROM_EMAIL,
        to: [normalizedEmail],
        subject: `Code de vérification sondage FO COM - ${survey.title}`,
        html: `
          <div style="font-family:Arial,sans-serif;line-height:1.6;color:#0f172a;max-width:640px;margin:0 auto;padding:24px;">
            <div style="text-align:center;margin-bottom:18px;"><img src="https://focomues-iliad.fr/logo-focom.png" width="84" height="84" alt="FO COM UES ILIAD" style="width:84px;height:84px;border-radius:12px;" /></div>
            <h2 style="color:#dc2626;margin:0 0 16px;">Code de vérification FO COM UES ILIAD</h2>
            <p>Bonjour,</p>
            <p>Voici votre code de sécurité pour participer au sondage :</p>
            <div style="font-size:28px;font-weight:bold;letter-spacing:6px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:18px;text-align:center;margin:20px 0;">${code}</div>
            <p>Ce code est valable 10 minutes.</p>
            <p style="font-size:13px;color:#64748b;">Votre adresse email professionnelle est utilisée uniquement pour vérifier la pertinence du vote et vous envoyer ce code de sécurité. Elle n’est pas conservée en clair dans notre base de données.</p>
            <p style="font-size:13px;color:#64748b;">Solidairement,<br />L'équipe FO COM UES ILIAD</p>
          </div>
        `,
      }),
    });

    const resendBody = await resendResponse.text();
    if (!resendResponse.ok) {
      console.error("Resend error", resendResponse.status, resendBody);
      return json({ error: "Erreur lors de l’envoi du code" }, 502);
    }
    return json({ success: true, message: "Code envoyé" });
  } catch (error) {
    console.error("send-survey-code error", error);
    return json({ error: "Une erreur est survenue lors de la demande du code" }, 500);
  }
});
