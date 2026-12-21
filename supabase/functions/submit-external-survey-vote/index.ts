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
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const payload = await req.json();
    const { survey_id, first_name, last_name, email, code, answers } = payload ?? {};

    if (typeof survey_id !== "string" || typeof first_name !== "string" ||
        typeof last_name !== "string" || typeof email !== "string" ||
        (typeof code !== "string" && typeof code !== "number")) {
      return json({ error: "Nom, prénom, email professionnel et code sont requis" }, 400);
    }
    if (first_name.trim().length === 0 || first_name.length > 120 ||
        last_name.trim().length === 0 || last_name.length > 120) {
      return json({ error: "Nom ou prénom invalide" }, 400);
    }
    const normalizedEmail = normalizeEmail(email);
    if (normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return json({ error: "Adresse email invalide" }, 400);
    }
    const normalizedCode = String(code).trim();
    if (!/^\d{6}$/.test(normalizedCode)) return json({ error: "Code invalide" }, 400);
    if (!Array.isArray(answers) || answers.length === 0 || answers.length > 100) {
      return json({ error: "Nombre de réponses invalide" }, 400);
    }

    const { data: survey, error: surveyError } = await supabase
      .from("surveys")
      .select("id, is_active, starts_at, ends_at, participation_mode, allowed_email_domain")
      .eq("id", survey_id)
      .maybeSingle();

    if (surveyError) throw surveyError;
    if (!survey) return json({ error: "Sondage introuvable" }, 404);
    if (survey.participation_mode === "adherents_only") return json({ error: "Ce sondage est réservé aux adhérents actifs" }, 403);
    if (!survey.is_active) return json({ error: "Ce sondage n’est plus actif" }, 400);

    const now = new Date();
    if (survey.starts_at && new Date(survey.starts_at) > now) return json({ error: "Ce sondage n’est pas encore ouvert" }, 400);
    if (survey.ends_at && new Date(survey.ends_at) < now) return json({ error: "Ce sondage est clôturé" }, 400);

    const allowedDomain = (survey.allowed_email_domain || DEFAULT_DOMAIN).replace(/^@/, "").toLowerCase();
    if (getDomain(normalizedEmail) !== allowedDomain) {
      return json({ error: `Adresse professionnelle @${allowedDomain} requise` }, 400);
    }

    const emailHash = await sha256(`${normalizedEmail}:${HASH_SECRET}`);
    const codeHash = await sha256(`${normalizedEmail}:${normalizedCode}:${HASH_SECRET}`);

    const { data: participantId, error: voteError } = await supabase.rpc("submit_external_survey_vote", {
      p_survey_id: survey_id,
      p_email_hash: emailHash,
      p_code_hash: codeHash,
      p_first_name: first_name.trim(),
      p_last_name: last_name.trim(),
      p_answers: answers,
    });

    if (voteError) {
      const message = voteError.message ?? "";
      if (voteError.code === "23505" || message.includes("participation a déjà été enregistrée")) {
        return json({ error: "Une participation a déjà été enregistrée avec cette adresse professionnelle" }, 409);
      }
      if (voteError.code === "22023" || voteError.code === "P0002") {
        return json({ error: message || "Code invalide ou sondage indisponible" }, 400);
      }
      throw voteError;
    }

    return json({ success: true, participant_id: participantId });
  } catch (error) {
    console.error("submit-external-survey-vote error", error);
    return json({ error: error instanceof Error ? error.message : "Erreur serveur" }, 500);
  }
});
