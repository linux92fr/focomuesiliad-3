import { serve } from "@std/http/server";
import { createClient } from "@supabase/supabase-js";
import {
  handleSubmitExternalSurveyVote,
  MAX_OTP_FAILURES_PER_EMAIL,
  MAX_OTP_FAILURES_PER_IP,
  normalizeAllowedOrigins,
  OTP_LOCKOUT_WINDOW_MS,
  resolveSurveyHashSecret,
  type SurveyVoteConfig,
} from "./handler.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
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

async function readFailureCount(
  key: string,
  endpoint: string,
): Promise<{ ok: boolean; count: number; retryAfterSeconds: number }> {
  const { data, error } = await supabase
    .from("rate_limits")
    .select("request_count,window_start")
    .eq("ip_address", key)
    .eq("endpoint", endpoint)
    .maybeSingle();
  if (error) {
    console.error("[submit-external-survey-vote] rate_limits read failed:", error.message);
    return { ok: false, count: 0, retryAfterSeconds: 0 };
  }
  if (!data) return { ok: true, count: 0, retryAfterSeconds: 0 };
  const elapsed = Date.now() - new Date(data.window_start).getTime();
  if (!Number.isFinite(elapsed) || elapsed > OTP_LOCKOUT_WINDOW_MS) {
    return { ok: true, count: 0, retryAfterSeconds: 0 };
  }
  return {
    ok: true,
    count: Number(data.request_count) || 0,
    retryAfterSeconds: Math.max(1, Math.ceil((OTP_LOCKOUT_WINDOW_MS - elapsed) / 1000)),
  };
}

async function incrementFailureCount(
  key: string,
  endpoint: string,
): Promise<{ ok: boolean; count: number }> {
  const now = new Date();
  const { data: existing, error: readErr } = await supabase
    .from("rate_limits")
    .select("id,request_count,window_start")
    .eq("ip_address", key)
    .eq("endpoint", endpoint)
    .maybeSingle();
  if (readErr) {
    console.error("[submit-external-survey-vote] rate_limits read failed:", readErr.message);
    return { ok: false, count: 0 };
  }
  const expired =
    !existing || now.getTime() - new Date(existing.window_start).getTime() > OTP_LOCKOUT_WINDOW_MS;
  if (expired) {
    const { error: upsertErr } = await supabase.from("rate_limits").upsert(
      {
        ip_address: key,
        endpoint,
        request_count: 1,
        window_start: now.toISOString(),
        updated_at: now.toISOString(),
      },
      { onConflict: "ip_address,endpoint" },
    );
    return { ok: !upsertErr, count: upsertErr ? 0 : 1 };
  }
  const nextCount = (Number(existing.request_count) || 0) + 1;
  const { error: updErr } = await supabase
    .from("rate_limits")
    .update({ request_count: nextCount, updated_at: now.toISOString() })
    .eq("id", existing.id);
  return { ok: !updErr, count: updErr ? 0 : nextCount };
}

serve(async (req) => {
  return await handleSubmitExternalSurveyVote(req, {
    allowedOrigins: ALLOWED_ORIGINS,
    hashSecret: hashSecretResolution.ok ? hashSecretResolution.secret : "",
    async getSurvey(surveyId) {
      const { data, error } = await supabase
        .from("surveys")
        .select("id, is_active, starts_at, ends_at, participation_mode, allowed_email_domain")
        .eq("id", surveyId)
        .maybeSingle();
      if (error) {
        console.error("[submit-external-survey-vote] survey lookup failed:", error.message);
        return { ok: false, survey: null };
      }
      return { ok: true, survey: (data as SurveyVoteConfig | null) ?? null };
    },
    async checkOtpLockout({ surveyId, emailHash, clientIp }) {
      const endpoint = `survey-otp-fail:${surveyId}`;
      const [emailState, ipState] = await Promise.all([
        readFailureCount(`email:${emailHash}`, endpoint),
        readFailureCount(`ip:${clientIp}`, endpoint),
      ]);
      if (!emailState.ok || !ipState.ok) {
        return { ok: false, allowed: false, retryAfterSeconds: 0 };
      }
      if (
        emailState.count >= MAX_OTP_FAILURES_PER_EMAIL ||
        ipState.count >= MAX_OTP_FAILURES_PER_IP
      ) {
        return {
          ok: true,
          allowed: false,
          retryAfterSeconds: Math.max(emailState.retryAfterSeconds, ipState.retryAfterSeconds, 60),
        };
      }
      return { ok: true, allowed: true, retryAfterSeconds: 0 };
    },
    async recordOtpFailure({ surveyId, emailHash, clientIp }) {
      const endpoint = `survey-otp-fail:${surveyId}`;
      const [emailInc, ipInc] = await Promise.all([
        incrementFailureCount(`email:${emailHash}`, endpoint),
        incrementFailureCount(`ip:${clientIp}`, endpoint),
      ]);
      return { ok: emailInc.ok && ipInc.ok, emailFailureCount: emailInc.count };
    },
    async invalidateActiveOtps(surveyId, emailHash) {
      await supabase
        .from("survey_email_verifications")
        .update({ used_at: new Date().toISOString() })
        .eq("survey_id", surveyId)
        .eq("email_hash", emailHash)
        .is("used_at", null);
    },
    async clearOtpFailures(surveyId, emailHash) {
      await supabase
        .from("rate_limits")
        .delete()
        .eq("ip_address", `email:${emailHash}`)
        .eq("endpoint", `survey-otp-fail:${surveyId}`);
    },
    async submitVoteRpc({ surveyId, emailHash, codeHash, firstName, lastName, answers }) {
      const { data, error } = await supabase.rpc("submit_external_survey_vote", {
        p_survey_id: surveyId,
        p_email_hash: emailHash,
        p_code_hash: codeHash,
        p_first_name: firstName,
        p_last_name: lastName,
        p_answers: answers,
      });
      if (error) {
        return { ok: false, code: error.code, message: error.message };
      }
      return { ok: true, participantId: String(data ?? "") };
    },
  });
});
