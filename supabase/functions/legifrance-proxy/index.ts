import "@supabase/functions-js/edge-runtime.d.ts";
import {
  createIpRateLimiter,
  handleLegifranceProxy,
  normalizeAllowedOrigins,
} from "./handler.ts";

const ENV = (Deno.env.get("LEGIFRANCE_ENV") ?? "production").toLowerCase();
const IS_SANDBOX = ENV === "sandbox";

const OAUTH_URL = IS_SANDBOX
  ? "https://sandbox-oauth.piste.gouv.fr/api/oauth/token"
  : "https://oauth.piste.gouv.fr/api/oauth/token";

const API_BASE = IS_SANDBOX
  ? "https://sandbox-api.piste.gouv.fr/dila/legifrance/lf-engine-app"
  : "https://api.piste.gouv.fr/dila/legifrance/lf-engine-app";

const CLIENT_ID = Deno.env.get("LEGIFRANCE_CLIENT_ID") ?? "";
const CLIENT_SECRET = Deno.env.get("LEGIFRANCE_CLIENT_SECRET") ?? "";
const ALLOWED_ORIGINS = normalizeAllowedOrigins(
  Deno.env.get("ALLOWED_ORIGINS") ?? Deno.env.get("ALLOWED_ORIGIN"),
);
const ipRateLimiter = createIpRateLimiter(30);

let cachedToken: { value: string; expiresAt: number } | null = null;

async function getAccessToken(): Promise<string> {
  const now = Date.now();
  if (cachedToken && cachedToken.expiresAt - 60_000 > now) {
    return cachedToken.value;
  }

  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
    scope: "openid",
  });

  const res = await fetch(OAUTH_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    console.error("[legifrance-proxy] OAuth PISTE failed:", res.status);
    throw new Error("oauth_failed");
  }

  const data = await res.json();
  const expiresInMs = (Number(data.expires_in) || 3600) * 1000;
  cachedToken = { value: data.access_token, expiresAt: now + expiresInMs };
  return cachedToken.value;
}

Deno.serve(async (req) => {
  return await handleLegifranceProxy(req, {
    allowedOrigins: ALLOWED_ORIGINS,
    hasCredentials: Boolean(CLIENT_ID && CLIENT_SECRET),
    rateLimiter: ipRateLimiter,
    async fetchLegifrance(endpoint, isGet, params) {
      const token = await getAccessToken();
      const upstream = await fetch(`${API_BASE}${endpoint}`, {
        method: isGet ? "GET" : "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          ...(isGet ? {} : { "Content-Type": "application/json" }),
        },
        body: isGet ? undefined : JSON.stringify(params ?? {}),
        signal: AbortSignal.timeout(15_000),
      });

      const text = await upstream.text();
      let data: unknown;
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = {};
      }
      if (!upstream.ok) {
        console.error(`[legifrance-proxy] upstream ${upstream.status} on ${endpoint} (env=${ENV})`);
      }
      return { ok: upstream.ok, status: upstream.status, data };
    },
  });
});
