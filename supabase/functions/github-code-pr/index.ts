import { createClient } from "@supabase/supabase-js";
import {
  createAdminRateLimiter,
  DEFAULT_ALLOWED_REPOSITORIES,
  handleGithubCodePr,
  normalizeAllowedOrigins,
  resolveSafeRepository,
} from "./handler.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const ONE_MIN_API_KEY = Deno.env.get("ONEMIN_API_KEY") ?? "";
const GITHUB_TOKEN = Deno.env.get("GITHUB_TOKEN") ?? "";
const API_VERSION = "2022-11-28";

const ALLOWED_ORIGINS = normalizeAllowedOrigins(
  Deno.env.get("ALLOWED_ORIGINS") ?? Deno.env.get("ALLOWED_ORIGIN"),
);
const repoResolution = resolveSafeRepository(
  Deno.env.get("GITHUB_REPOSITORY"),
  Deno.env.get("GITHUB_ALLOWED_REPOSITORIES"),
);
const adminRateLimiter = createAdminRateLimiter(10, 15 * 60 * 1000);

async function githubRequest(path: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
  const response = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${GITHUB_TOKEN}`,
      "X-GitHub-Api-Version": API_VERSION,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    console.error("[github-code-pr] GitHub API error", response.status, path);
    throw new Error(`github_http_${response.status}`);
  }
  return data;
}

Deno.serve(async (req) => {
  return await handleGithubCodePr(req, {
    allowedOrigins: ALLOWED_ORIGINS,
    repository: repoResolution.ok ? repoResolution.repository : "",
    allowedRepositories: repoResolution.ok
      ? [repoResolution.repository, ...DEFAULT_ALLOWED_REPOSITORIES]
      : DEFAULT_ALLOWED_REPOSITORIES,
    hasConfig: Boolean(SUPABASE_URL && SUPABASE_ANON_KEY && ONE_MIN_API_KEY && GITHUB_TOKEN),
    rateLimiter: adminRateLimiter,
    async requireAdmin(request) {
      const authHeader = request.headers.get("Authorization") ?? "";
      const match = authHeader.match(/^Bearer\s+(.+)$/i);
      const token = match ? match[1].trim() : "";
      if (!token) return { ok: false, status: 401, error: "Authentification requise." };

      const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await supabase.auth.getUser(token);
      if (error || !data.user) {
        return { ok: false, status: 401, error: "Session invalide ou expirée." };
      }
      const { data: roles, error: rolesError } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", data.user.id);
      if (rolesError || !roles?.some((row) => row.role === "admin")) {
        return { ok: false, status: 403, error: "Cette fonction est réservée aux administrateurs." };
      }
      return { ok: true, userId: data.user.id };
    },
    githubRequest,
    async proposeWithAi({ model, promptBody }) {
      const upstream = await fetch("https://api.1min.ai/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${ONE_MIN_API_KEY}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: "system",
              content:
                "Tu modifies un dépôt de code. Réponds uniquement en JSON valide, sans bloc Markdown. Préserve les comportements non concernés. Pas d'exécution de commandes ni de promesses de tests non effectués.",
            },
            { role: "user", content: promptBody },
          ],
          max_completion_tokens: 12_000,
          store: false,
        }),
        signal: AbortSignal.timeout(120_000),
      });
      const data = (await upstream.json().catch(() => ({}))) as {
        choices?: Array<{ message?: { content?: unknown } }>;
        model?: unknown;
      };
      if (!upstream.ok) return { ok: false, status: upstream.status };
      const raw = data?.choices?.[0]?.message?.content;
      return {
        ok: true,
        status: 200,
        raw: typeof raw === "string" ? raw : undefined,
        model: typeof data?.model === "string" ? data.model : model,
      };
    },
  });
});
