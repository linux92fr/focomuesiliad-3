import { createClient } from "@supabase/supabase-js";
import {
  createUserRateLimiter,
  handleOneMinAi,
  normalizeAllowedOrigins,
} from "./handler.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const ONE_MIN_API_KEY = Deno.env.get("ONEMIN_API_KEY") ?? "";
const ALLOWED_ORIGINS = normalizeAllowedOrigins(
  Deno.env.get("ALLOWED_ORIGINS") ?? Deno.env.get("ALLOWED_ORIGIN"),
);
const userRateLimiter = createUserRateLimiter(20);

Deno.serve(async (req) => {
  return await handleOneMinAi(req, {
    allowedOrigins: ALLOWED_ORIGINS,
    hasConfig: Boolean(SUPABASE_URL && SUPABASE_ANON_KEY && ONE_MIN_API_KEY),
    rateLimiter: userRateLimiter,
    async getCaller(token) {
      const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await supabase.auth.getUser(token);
      if (error || !data.user) return null;
      return { id: data.user.id };
    },
    async getUserRoles(token, userId) {
      const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", userId);
      if (error) {
        console.error("[1min-ai] role lookup failed:", error.message);
        return { ok: false, roles: [] };
      }
      return {
        ok: true,
        roles: (data ?? []).map((row) => String(row.role ?? "")).filter(Boolean),
      };
    },
    async fetchImageResult(resultId) {
      try {
        const upstream = await fetch(
          `https://api.1min.ai/api/results/${encodeURIComponent(resultId)}`,
          {
            headers: { "API-KEY": ONE_MIN_API_KEY },
            signal: AbortSignal.timeout(20_000),
          },
        );
        const data = (await upstream.json().catch(() => ({}))) as Record<string, unknown>;
        return { ok: upstream.ok, status: upstream.status, data };
      } catch (err) {
        console.error("[1min-ai] image result failed:", err);
        return { ok: false, status: 502, data: {} };
      }
    },
    async requestImageGeneration({ prompt, size, quality }) {
      try {
        const upstream = await fetch("https://api.1min.ai/api/features", {
          method: "POST",
          headers: { "Content-Type": "application/json", "API-KEY": ONE_MIN_API_KEY },
          body: JSON.stringify({
            type: "IMAGE_GENERATOR",
            model: "gpt-image-2",
            async: true,
            promptObject: {
              prompt,
              size,
              quality,
              n: 1,
              background: "auto",
              output_format: "png",
            },
          }),
          signal: AbortSignal.timeout(30_000),
        });
        const data = await upstream.json().catch(() => ({}));
        return { ok: upstream.ok, status: upstream.status, data };
      } catch (err) {
        console.error("[1min-ai] image request failed:", err);
        return { ok: false, status: 502, data: {} };
      }
    },
    async requestChatCompletion({ model, messages, maxCompletionTokens }) {
      try {
        const upstream = await fetch("https://api.1min.ai/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${ONE_MIN_API_KEY}`,
          },
          body: JSON.stringify({
            model,
            messages,
            max_completion_tokens: maxCompletionTokens,
            store: false,
          }),
          signal: AbortSignal.timeout(120_000),
        });
        const data = (await upstream.json().catch(() => ({}))) as {
          choices?: Array<{ message?: { content?: unknown } }>;
          model?: unknown;
        };
        if (!upstream.ok) {
          console.error("[1min-ai] chat error", upstream.status, model);
          return { ok: false, status: upstream.status };
        }
        const content = data?.choices?.[0]?.message?.content;
        return {
          ok: true,
          status: 200,
          content: typeof content === "string" ? content : undefined,
          model: typeof data?.model === "string" ? data.model : model,
        };
      } catch (err) {
        console.error("[1min-ai] chat request failed:", err);
        return { ok: false, status: 502 };
      }
    },
  });
});
