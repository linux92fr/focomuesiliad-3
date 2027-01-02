import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import {
  handleSendUserCredentials,
  type SendUserCredentialsDeps,
  validateRedirectBaseUrl,
} from "./handler.ts";

const ADMIN_ID = "11111111-1111-4111-8111-111111111111";
const ALLOWED = ["https://focomues-iliad.fr", "http://127.0.0.1:3000"];
const SECRET_LINK =
  "https://example.supabase.co/auth/v1/verify?token=super-secret-recovery-token-999";

function makeDeps(
  overrides: Partial<SendUserCredentialsDeps> = {},
): SendUserCredentialsDeps {
  return {
    allowedOrigins: ALLOWED,
    siteUrl: "https://focomues-iliad.fr",
    isInternalServiceToken: () => false,
    getCaller: () => Promise.resolve({ id: ADMIN_ID }),
    getUserRoles: () => Promise.resolve(["admin"]),
    consumeEmailRateLimit: () => Promise.resolve({ allowed: true }),
    generateRecoveryLink: () => Promise.resolve({ actionLink: SECRET_LINK }),
    sendEmail: () => Promise.resolve({ ok: true }),
    logError: () => {},
    ...overrides,
  };
}

function makeReq(body: unknown, token = "valid-jwt"): Request {
  return new Request(
    "https://example.supabase.co/functions/v1/send-user-credentials",
    {
      method: "POST",
      headers: {
        Origin: "http://127.0.0.1:3000",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
  );
}

Deno.test("send-user-credentials: validateRedirectBaseUrl accepts allowed and rejects external, subdomain, javascript, malformed", () => {
  assertEquals(
    validateRedirectBaseUrl("https://focomues-iliad.fr/foo", ALLOWED),
    "https://focomues-iliad.fr/reset-password",
  );
  assertEquals(
    validateRedirectBaseUrl("https://evil.example.com", ALLOWED),
    null,
  );
  assertEquals(
    validateRedirectBaseUrl("https://evil.focomues-iliad.fr", ALLOWED),
    null,
  );
  assertEquals(validateRedirectBaseUrl("javascript:alert(1)", ALLOWED), null);
  assertEquals(validateRedirectBaseUrl("not a url", ALLOWED), null);
});

Deno.test("send-user-credentials: rejects invalid redirectTo config at runtime", async () => {
  const res = await handleSendUserCredentials(
    makeReq({ email: "user@example.test" }),
    makeDeps({ siteUrl: "https://evil.focomues-iliad.fr" }),
  );
  assertEquals(res.status, 500);
});

Deno.test("send-user-credentials: enforces server-side rate-limit (429) without logging email", async () => {
  const logs: string[] = [];
  let calls = 0;
  const deps = makeDeps({
    consumeEmailRateLimit: () => {
      calls++;
      return Promise.resolve({ allowed: calls <= 1 });
    },
    logError: (m, d) => logs.push(`${m}:${d ?? ""}`),
  });
  const r1 = await handleSendUserCredentials(
    makeReq({ email: "user@example.test" }),
    deps,
  );
  const r2 = await handleSendUserCredentials(
    makeReq({ email: "user@example.test" }),
    deps,
  );
  assertEquals(r1.status, 200);
  assertEquals(r2.status, 429);
  assertEquals(logs.some((l) => l.includes("user@example.test")), false);
});

Deno.test("send-user-credentials: rejects non-admin and invalid email", async () => {
  const r1 = await handleSendUserCredentials(
    makeReq({ email: "user@example.test" }),
    makeDeps({ getUserRoles: () => Promise.resolve(["adherent"]) }),
  );
  const r2 = await handleSendUserCredentials(
    makeReq({ email: "bad-email" }),
    makeDeps(),
  );
  assertEquals(r1.status, 403);
  assertEquals(r2.status, 400);
});

Deno.test("send-user-credentials: handles Resend failure and never leaks recovery link", async () => {
  const logs: string[] = [];
  const res = await handleSendUserCredentials(
    makeReq({ email: "user@example.test" }),
    makeDeps({
      sendEmail: () => Promise.resolve({ ok: false, error: "Resend HTTP 500" }),
      logError: (m, d) => logs.push(`${m}:${d ?? ""}`),
    }),
  );
  const body = await res.text();
  assertEquals(res.status, 502);
  assertEquals(
    logs.some((l) => l.includes("super-secret-recovery-token")),
    false,
  );
  assertEquals(body.includes("super-secret-recovery-token"), false);
});

Deno.test("send-user-credentials: sends recovery link via Resend", async () => {
  let sentTo = "";
  let sentHtml = "";
  const res = await handleSendUserCredentials(
    makeReq({
      email: "User@Example.test",
      firstName: "Jean",
      lastName: "Dupont",
      role: "adherent",
    }),
    makeDeps({
      sendEmail: (p) => {
        sentTo = p.to;
        sentHtml = p.html;
        return Promise.resolve({ ok: true });
      },
    }),
  );
  assertEquals(res.status, 200);
  assertEquals(sentTo, "user@example.test");
  assertStringIncludes(sentHtml, SECRET_LINK);
});
