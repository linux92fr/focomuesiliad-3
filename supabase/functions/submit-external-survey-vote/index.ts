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
const HASH_SECRET = Deno.env.get("SURVEY_EMAIL_HASH_SECRET") ?? "";
const DEFAULT_DOMAIN = "iliad-free.fr";
function getSupabaseClient() {
  return createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
}

async function sha256(value: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function normalizeEmail(email: string) { return email.trim().toLowerCase(); }
function getDomain(email: string) { return email.split("@").pop()?.toLowerCase() ?? ""; }
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
function isJsonContentType(value: string | null): boolean {
  if (!value) return false;
  return value.split(";", 1)[0].trim().toLowerCase() === "application/json";
}

async function readJsonBody(req: Request): Promise<{ ok: true; value: unknown } | { ok: false; status: number }> {
  const contentLength = req.headers.get("content-length");
  if (contentLength && /^\d+$/.test(contentLength) && Number(contentLength) > 65536) {
    return { ok: false, status: 413 };
  }
  if (!req.body) return { ok: false, status: 400 };
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 65536) {
        await reader.cancel();
        return { ok: false, status: 413 };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { ok: false, status: 400 };
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!isJsonContentType(req.headers.get("content-type"))) {
    return json({ error: "Content-Type application/json requis" }, 415);
  }

  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    console.error("Supabase server configuration is incomplete");
    return json({ error: "Service temporairement indisponible" }, 503);
  }

  const supabase = getSupabaseClient();

  try {
    const parsedBody = await readJsonBody(req);
    if (!parsedBody.ok) {
      return json({ error: parsedBody.status === 413 ? "Requête trop volumineuse" : "Corps JSON invalide" }, parsedBody.status);
    }
    if (!parsedBody.value || typeof parsedBody.value !== "object" || Array.isArray(parsedBody.value)) {
      return json({ error: "Corps JSON invalide" }, 400);
    }
    const payload = parsedBody.value as Record<string, unknown>;
    const { survey_id, first_name, last_name, email, code, answers } = payload;
    if (typeof survey_id !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(survey_id) ||
        typeof first_name !== "string" || typeof last_name !== "string" ||
        typeof email !== "string" || (typeof code !== "string" && typeof code !== "number")) {
      return json({ error: "Nom, prénom, email professionnel et code sont requis" }, 400);
    }
    const firstName = first_name.trim();
    const lastName = last_name.trim();
    if (!firstName || firstName.length > 120 || !lastName || lastName.length > 120) {
      return json({ error: "Nom ou prénom invalide" }, 400);
    }
    const normalizedEmail = normalizeEmail(email);
    if (normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return json({ error: "Adresse email invalide" }, 400);
    }
    const normalizedCode = String(code).trim();
    if (!/^\d{6}$/.test(normalizedCode)) return json({ error: "Code invalide" }, 400);
    if (!Array.isArray(answers) || answers.length < 1 || answers.length > 100) {
      return json({ error: "Nombre de réponses invalide" }, 400);
    }
    if (!HASH_SECRET) return json({ error: "Service temporairement indisponible" }, 503);

    const { data: survey, error: surveyError } = await supabase.from("surveys")
      .select("id, is_active, starts_at, ends_at, participation_mode, allowed_email_domain")
      .eq("id", survey_id).maybeSingle();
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
      p_survey_id: survey_id, p_email_hash: emailHash, p_code_hash: codeHash,
      p_first_name: firstName, p_last_name: lastName, p_answers: answers,
    });

    if (voteError) {
      if (voteError.code === "23505") {
        return json({ error: "Une participation a déjà été enregistrée avec cette adresse professionnelle" }, 409);
      }
      if (voteError.code === "22023" || voteError.code === "P0002") {
        return json({ error: "Code invalide ou sondage indisponible" }, 400);
      }
      console.error("Vote RPC error", voteError);
      return json({ error: "Impossible d'enregistrer le vote pour le moment" }, 500);
    }
    return json({ success: true, participant_id: participantId });
  } catch (error) {
    console.error("submit-external-survey-vote error", error);
    return json({ error: "Une erreur est survenue lors de l'enregistrement du vote" }, 500);
  }
});