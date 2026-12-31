import { serve } from "@std/http/server";
import { createClient } from "@supabase/supabase-js";
import {
  handleSendSurveyCode,
  normalizeAllowedOrigins,
  resolveSurveyHashSecret,
  type SurveySummary,
} from "./handler.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const FROM_EMAIL =
  Deno.env.get("SURVEY_FROM_EMAIL") ?? "FO COM UES ILIAD <contact@focomues-iliad.fr>";
const ALLOWED_ORIGINS = normalizeAllowedOrigins(
  Deno.env.get("ALLOWED_ORIGINS") ?? Deno.env.get("ALLOWED_ORIGIN"),
);

const hashSecretResolution = resolveSurveyHashSecret({
  dedicatedSecret: Deno.env.get("SURVEY_EMAIL_HASH_SECRET"),
  serviceRoleKey: SERVICE_ROLE_KEY,
  allowLegacyFallback: Deno.env.get("SURVEY_ALLOW_LEGACY_KEY_FALLBACK") === "true",
});

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

serve(async (req) => {
  return await handleSendSurveyCode(req, {
    allowedOrigins: ALLOWED_ORIGINS,
    hashSecret: hashSecretResolution.ok ? hashSecretResolution.secret : "",
    hasResendKey: Boolean(RESEND_API_KEY && SUPABASE_URL && SERVICE_ROLE_KEY),
    fromEmail: FROM_EMAIL,
    async getSurvey(surveyId) {
      const { data, error } = await supabase
        .from("surveys")
        .select(
          "id, title, is_active, starts_at, ends_at, allow_multiple_votes, participation_mode, allowed_email_domain",
        )
        .eq("id", surveyId)
        .maybeSingle();
      if (error) {
        console.error("[send-survey-code] survey lookup failed:", error.message);
        return { ok: false, survey: null };
      }
      return { ok: true, survey: (data as SurveySummary | null) ?? null };
    },
    async consumeRateLimit({ ipAddress, emailHash, surveyId }) {
      const { data, error } = await supabase.rpc("consume_survey_code_rate_limit", {
        p_ip_address: ipAddress,
        p_email_hash: emailHash,
        p_survey_id: surveyId,
      });
      if (error) {
        console.error("[send-survey-code] rate-limit error:", error.message);
        return { ok: false, allowed: false };
      }
      return { ok: true, allowed: data === true };
    },
    async hasParticipated(surveyId, emailHash) {
      const { count, error } = await supabase
        .from("survey_external_participants")
        .select("id", { count: "exact", head: true })
        .eq("survey_id", surveyId)
        .eq("email_hash", emailHash);
      if (error) {
        console.error("[send-survey-code] participant check failed:", error.message);
        return { ok: false, participated: false };
      }
      return { ok: true, participated: (count ?? 0) > 0 };
    },
    async insertVerification(row) {
      const { error } = await supabase.from("survey_email_verifications").insert(row);
      if (error) {
        console.error("[send-survey-code] insert verification failed:", error.message);
        return { ok: false };
      }
      return { ok: true };
    },
    async sendCodeEmail({ from, to, subject, html }) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from, to: [to], subject, html }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) {
        console.error("[send-survey-code] Resend error:", res.status);
        return { ok: false };
      }
      return { ok: true };
    },
  });
});
