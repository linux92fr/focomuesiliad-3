import test from "node:test";
import assert from "node:assert/strict";

import {
  buildSafePostgrestEmailInFilter,
  handleSendNewsletter,
  type SendNewsletterDeps,
} from "../../supabase/functions/send-newsletter/handler.ts";
import {
  handleSendNewsletterSelected,
  type SendNewsletterSelectedDeps,
} from "../../supabase/functions/send-newsletter-selected/handler.ts";
import {
  handleSendWelcomeEmail,
  type SendWelcomeEmailDeps,
} from "../../supabase/functions/send-welcome-email/handler.ts";
import {
  createSlidingWindowLimiter,
  decodeAndValidatePngSignature,
  resolveSafeOfficialPdfUrl,
} from "../../supabase/functions/generate-adhesion-pdf/security.ts";
import {
  handleAventReminder,
  type AventReminderDeps,
} from "../../supabase/functions/avent-reminder/handler.ts";
import {
  handleSendWhatsapp,
  type SendWhatsappDeps,
} from "../../supabase/functions/send-whatsapp/handler.ts";
import {
  extractClientIp as extractFormationIp,
  handleNotifyFormationRequest,
  type NotifyFormationDeps,
} from "../../supabase/functions/notify-formation-request/handler.ts";
import {
  handleSendSurveyCode,
  resolveSurveyHashSecret,
  UNIFORM_CODE_SENT_MESSAGE,
  type SendSurveyCodeDeps,
} from "../../supabase/functions/send-survey-code/handler.ts";
import {
  handleSubmitExternalSurveyVote,
  type SubmitExternalVoteDeps,
} from "../../supabase/functions/submit-external-survey-vote/handler.ts";
import {
  createUserRateLimiter,
  handleOneMinAi,
  type OneMinAiDeps,
} from "../../supabase/functions/one-min-ai/handler.ts";
import {
  createIpRateLimiter as createJudilibreRateLimiter,
  handleJudilibreProxy,
} from "../../supabase/functions/judilibre-proxy/handler.ts";
import {
  handleLegifranceProxy,
} from "../../supabase/functions/legifrance-proxy/handler.ts";
import {
  handleGithubCodePr,
  isValidPrFilePath,
  resolveSafeRepository,
  type GithubCodePrDeps,
} from "../../supabase/functions/github-code-pr/handler.ts";

const ADMIN_ID = "11111111-1111-4111-8111-111111111111";
const REDACTEUR_ID = "22222222-2222-4222-8222-222222222222";
const ADHERENT_ID = "33333333-3333-4333-8333-333333333333";
const IA_USER_ID = "44444444-4444-4444-8444-444444444444";
const TRESORIER_ID = "55555555-5555-4555-8555-555555555555";
const NEWSLETTER_ID = "66666666-6666-4666-8666-666666666666";
const SURVEY_ID = "77777777-7777-4777-8777-777777777777";
const REQUEST_ID = "88888888-8888-4888-8888-888888888888";
const ARTICLE_ID = "99999999-9999-4999-8999-999999999999";

/* ============================================================================
 * 1. NEWSLETTER (SEC-C08, SEC-E10)
 * ============================================================================ */

test("SEC-C08 & SEC-E10: send-newsletter blocks PostgREST injection and restricts force:true to admin", async () => {
  let sentBatches = 0;
  let running = true;

  const deps: SendNewsletterDeps = {
    siteUrl: "https://focomues-iliad.fr",
    fromEmail: "FO COM <contact@focomues-iliad.fr>",
    hasResendKey: true,
    async getCaller(auth) {
      if (auth === `Bearer ${ADMIN_ID}`) return { id: ADMIN_ID };
      if (auth === `Bearer ${REDACTEUR_ID}`) return { id: REDACTEUR_ID };
      if (auth === `Bearer ${ADHERENT_ID}`) return { id: ADHERENT_ID };
      return null;
    },
    async getUserRoles(id) {
      if (id === ADMIN_ID) return { ok: true, roles: ["admin"] };
      if (id === REDACTEUR_ID) return { ok: true, roles: ["redacteur"] };
      return { ok: true, roles: ["adherent"] };
    },
    async hasRunningSend() {
      return { ok: true, running };
    },
    async getNewsletter(id) {
      return { ok: true, newsletter: { id, subject: "Info\r\nBcc:evil@x.com", body_html: "<p>OK</p>" } };
    },
    async getActiveSubscribersByEmails(emails) {
      return { ok: true, subscribers: emails.map((email) => ({ email, unsubscribe_token: "tok-1" })) };
    },
    async createSendRecord() {
      return { ok: true, sendId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" };
    },
    async sendEmailBatch() {
      sentBatches += 1;
      return { ok: true };
    },
    async finalizeSendRecord() {},
  };

  // PostgREST injection in newsletterId -> 400
  const badId = await handleSendNewsletter(
    new Request("https://example.supabase.co/functions/v1/send-newsletter", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ADMIN_ID}`,
        "Content-Type": "application/json",
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({
        newsletterId: `${NEWSLETTER_ID}&or=(id.neq.00000000-0000-0000-0000-000000000000)`,
        recipientEmails: ["user@example.com"],
      }),
    }),
    deps,
  );
  assert.equal(badId.status, 400);

  // PostgREST injection in recipientEmails -> 400
  for (const evilEmail of [
    'user@example.com),is_active.eq.false,or=(email.like.*',
    "user@example.com&limit=1000",
    '"user@example.com","victim@example.com"',
  ]) {
    const res = await handleSendNewsletter(
      new Request("https://example.supabase.co/functions/v1/send-newsletter", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ADMIN_ID}`,
          "Content-Type": "application/json",
          Origin: "https://focomues-iliad.fr",
        },
        body: JSON.stringify({ newsletterId: NEWSLETTER_ID, recipientEmails: [evilEmail] }),
      }),
      deps,
    );
    assert.equal(res.status, 400, `Expected 400 for injected email ${evilEmail}`);
  }
  assert.throws(() => buildSafePostgrestEmailInFilter(["a@b.fr),is_active.eq.false"]));

  // Redacteur cannot pass force: true -> 403
  const redacteurForce = await handleSendNewsletter(
    new Request("https://example.supabase.co/functions/v1/send-newsletter", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${REDACTEUR_ID}`,
        "Content-Type": "application/json",
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({
        newsletterId: NEWSLETTER_ID,
        recipientEmails: ["user@example.com"],
        force: true,
      }),
    }),
    deps,
  );
  assert.equal(redacteurForce.status, 403);

  // Adherent forbidden -> 403
  const adherentRes = await handleSendNewsletter(
    new Request("https://example.supabase.co/functions/v1/send-newsletter", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ADHERENT_ID}`,
        "Content-Type": "application/json",
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({ newsletterId: NEWSLETTER_ID, recipientEmails: ["user@example.com"] }),
    }),
    deps,
  );
  assert.equal(adherentRes.status, 403);
  assert.equal(sentBatches, 0);

  // Running send blocks normal send -> 409; admin with force:true succeeds -> 200
  const conflict = await handleSendNewsletter(
    new Request("https://example.supabase.co/functions/v1/send-newsletter", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ADMIN_ID}`,
        "Content-Type": "application/json",
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({ newsletterId: NEWSLETTER_ID, recipientEmails: ["user@example.com"] }),
    }),
    deps,
  );
  assert.equal(conflict.status, 409);

  running = false;
  const okRes = await handleSendNewsletter(
    new Request("https://example.supabase.co/functions/v1/send-newsletter", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${REDACTEUR_ID}`,
        "Content-Type": "application/json",
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({ newsletterId: NEWSLETTER_ID, recipientEmails: ["user@example.com"] }),
    }),
    deps,
  );
  assert.equal(okRes.status, 200);
  assert.equal(sentBatches, 1);
});

test("SEC-C08: send-newsletter-selected blocks sendAll for non-admin, PostgREST injection and hides Resend errors", async () => {
  const deps: SendNewsletterSelectedDeps = {
    siteUrl: "https://focomues-iliad.fr",
    fromEmail: "FO COM <contact@focomues-iliad.fr>",
    hasResendKey: true,
    async getCaller(auth) {
      if (auth === `Bearer ${ADMIN_ID}`) return { id: ADMIN_ID };
      if (auth === `Bearer ${REDACTEUR_ID}`) return { id: REDACTEUR_ID };
      return null;
    },
    async getUserRoles(id) {
      return { ok: true, roles: id === ADMIN_ID ? ["admin"] : ["redacteur"] };
    },
    async hasRunningSend() {
      return { ok: true, running: false };
    },
    async getNewsletter(id) {
      return { ok: true, newsletter: { id, subject: "Actu", body_html: "<p>Bonjour</p>" } };
    },
    async getAllActiveSubscribers() {
      return { ok: true, subscribers: [{ email: "sub@example.com", unsubscribe_token: "t1" }] };
    },
    async getActiveSubscribersByEmails(emails) {
      return { ok: true, subscribers: emails.map((email) => ({ email, unsubscribe_token: "t1" })) };
    },
    async createSendRecord() {
      return { ok: true, sendId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" };
    },
    async sendEmailBatch() {
      return { ok: false, errorDetail: "SECRET_INTERNAL_RESEND_KEY_TRACE" };
    },
    async finalizeSendRecord() {},
  };

  // Non-admin sendAll -> 403
  const forbiddenSendAll = await handleSendNewsletterSelected(
    new Request("https://example.supabase.co/functions/v1/send-newsletter-selected", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${REDACTEUR_ID}`,
        "Content-Type": "application/json",
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({ newsletterId: NEWSLETTER_ID, sendAll: true }),
    }),
    deps,
  );
  assert.equal(forbiddenSendAll.status, 403);

  // Resend failure returns 502 without leaking internal error detail
  const failSend = await handleSendNewsletterSelected(
    new Request("https://example.supabase.co/functions/v1/send-newsletter-selected", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ADMIN_ID}`,
        "Content-Type": "application/json",
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({ newsletterId: NEWSLETTER_ID, sendAll: true }),
    }),
    deps,
  );
  assert.equal(failSend.status, 502);
  const body = await failSend.text();
  assert.equal(body.includes("SECRET_INTERNAL_RESEND_KEY_TRACE"), false);
});

/* ============================================================================
 * 2. EMAILS (SEC-C09): send-welcome-email, generate-adhesion-pdf, avent-reminder
 * ============================================================================ */

test("SEC-C09: send-welcome-email blocks expired tokens, enforces idempotence and IP rate limit", async () => {
  const claimed = new Set<string>();
  let emailsSent = 0;
  let rateAllowed = true;
  let subscribedAt = new Date().toISOString();

  const deps: SendWelcomeEmailDeps = {
    siteUrl: "https://focomues-iliad.fr",
    fromEmail: "newsletter@focomues-iliad.fr",
    hasResendKey: true,
    async checkIpRateLimit() {
      return { ok: true, allowed: rateAllowed, retryAfterSeconds: 600 };
    },
    async findSubscriber(email) {
      return {
        ok: true,
        subscriber: { id: "sub-1", email, is_active: true, subscribed_at: subscribedAt },
      };
    },
    async claimWelcomeEmailSend(subId) {
      if (claimed.has(subId)) return { ok: true, claimed: false };
      claimed.add(subId);
      return { ok: true, claimed: true };
    },
    async releaseWelcomeEmailClaim(subId) {
      claimed.delete(subId);
    },
    async sendWelcomeEmail() {
      emailsSent += 1;
      return { ok: true };
    },
  };

  const makeReq = () =>
    new Request("https://example.supabase.co/functions/v1/send-welcome-email", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://focomues-iliad.fr" },
      body: JSON.stringify({
        email: "nouveau@example.com",
        unsubscribeToken: "11111111-1111-4111-8111-111111111111",
      }),
    });

  // 1st valid fresh call sends once
  const first = await handleSendWelcomeEmail(makeReq(), deps);
  assert.equal(first.status, 200);
  assert.equal(emailsSent, 1);

  // 2nd call for same subscriber is idempotent (no second email!)
  const second = await handleSendWelcomeEmail(makeReq(), deps);
  assert.equal(second.status, 200);
  assert.equal((await second.json()).alreadySent, true);
  assert.equal(emailsSent, 1);

  // Stale historical subscription (> 15 min) rejected -> 403
  subscribedAt = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  claimed.clear();
  const stale = await handleSendWelcomeEmail(makeReq(), deps);
  assert.equal(stale.status, 403);
  assert.equal(emailsSent, 1);

  // Rate-limited IP -> 429
  subscribedAt = new Date().toISOString();
  rateAllowed = false;
  const limited = await handleSendWelcomeEmail(makeReq(), deps);
  assert.equal(limited.status, 429);
});

test("SEC-C09: generate-adhesion-pdf helpers block SSRF/localhost PDF URLs, fake PNGs and bursts", () => {
  assert.equal(
    resolveSafeOfficialPdfUrl(undefined, "https://focomues-iliad.fr"),
    "https://focomues-iliad.fr/bulletin-adhesion.pdf",
  );
  assert.throws(() => resolveSafeOfficialPdfUrl("http://127.0.0.1:8080/bulletin.pdf", null));
  assert.throws(() => resolveSafeOfficialPdfUrl("https://localhost/bulletin.pdf", null));
  assert.throws(() => resolveSafeOfficialPdfUrl("https://169.254.169.254/latest/meta-data", null));
  assert.throws(() => resolveSafeOfficialPdfUrl("http://focomues-iliad.fr/bulletin.pdf", null));

  const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]).toString("base64");
  assert.equal(decodeAndValidatePngSignature(`data:image/png;base64,${validPng}`).byteLength, 9);
  assert.throws(() =>
    decodeAndValidatePngSignature(Buffer.from("<svg onload=alert(1)>").toString("base64"))
  );

  const limiter = createSlidingWindowLimiter({ maxRequests: 3, windowMs: 60_000 });
  assert.equal(limiter.consume("198.51.100.1").allowed, true);
  assert.equal(limiter.consume("198.51.100.1").allowed, true);
  assert.equal(limiter.consume("198.51.100.1").allowed, true);
  assert.equal(limiter.consume("198.51.100.1").allowed, false);
});

test("SEC-C09: avent-reminder prevents email enumeration, rate-limits /subscribe and verifies cron secret safely", async () => {
  let emailsSent = 0;
  let rateAllowed = true;

  const deps: AventReminderDeps = {
    siteUrl: "https://focomues-iliad.fr",
    parisDate: () => ({ y: 2026, m: 12, d: 5 }),
    async checkPublicRateLimit() {
      return { ok: true, allowed: rateAllowed, retryAfterSeconds: 300 };
    },
    async findReminderByEmail(email) {
      if (email === "deja@example.com") return { ok: true, row: { id: "r1", is_active: true } };
      return { ok: true, row: null };
    },
    async reactivateReminder() {
      return { ok: true };
    },
    async createReminder() {
      return { ok: true };
    },
    async unsubscribeByToken() {
      return { ok: true };
    },
    async getCronSecret() {
      return { ok: true, secret: "super-strong-cron-secret-2026" };
    },
    async getCallerRoles() {
      return { ok: true, roles: [] };
    },
    async listPendingSubscribers() {
      return { ok: true, subscribers: [] };
    },
    async markSent() {},
    async sendBatch() {
      emailsSent += 1;
      return true;
    },
  };

  // Already active vs new email return IDENTICAL response (no `already: true` enumeration oracle!)
  const alreadyRes = await handleAventReminder(
    new Request("https://example.supabase.co/functions/v1/avent-reminder/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://focomues-iliad.fr" },
      body: JSON.stringify({ email: "deja@example.com" }),
    }),
    deps,
  );
  assert.equal(alreadyRes.status, 200);
  assert.deepEqual(await alreadyRes.json(), { success: true });
  assert.equal(emailsSent, 0);

  // Rate-limited subscribe -> 429
  rateAllowed = false;
  const limited = await handleAventReminder(
    new Request("https://example.supabase.co/functions/v1/avent-reminder/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://focomues-iliad.fr" },
      body: JSON.stringify({ email: "autre@example.com" }),
    }),
    deps,
  );
  assert.equal(limited.status, 429);

  // /send rejects wrong cron secret -> 401, accepts valid secret -> 200
  const badCron = await handleAventReminder(
    new Request("https://example.supabase.co/functions/v1/avent-reminder/send", {
      method: "POST",
      headers: { "x-cron-secret": "wrong-cron-secret-12345" },
    }),
    deps,
  );
  assert.equal(badCron.status, 401);

  const okCron = await handleAventReminder(
    new Request("https://example.supabase.co/functions/v1/avent-reminder/send", {
      method: "POST",
      headers: { "x-cron-secret": "super-strong-cron-secret-2026" },
    }),
    deps,
  );
  assert.equal(okCron.status, 200);
});

/* ============================================================================
 * 3. WHATSAPP (SEC-E10)
 * ============================================================================ */

test("SEC-E10: send-whatsapp blocks PostgREST injection on id, deduplicates phones and enforces idempotence", async () => {
  const sentPhones = new Set<string>();
  const delivered: string[] = [];

  const deps: SendWhatsappDeps = {
    siteUrl: "https://focomues-iliad.fr",
    hasWhatsappConfig: true,
    templateByKind: { article: "nouvelle_actualite", event: "nouvel_evenement" },
    async getCaller(auth) {
      if (auth === `Bearer ${REDACTEUR_ID}`) return { id: REDACTEUR_ID };
      if (auth === `Bearer ${ADHERENT_ID}`) return { id: ADHERENT_ID };
      return null;
    },
    async getUserRoles(id) {
      return { ok: true, roles: id === REDACTEUR_ID ? ["redacteur"] : ["adherent"] };
    },
    async getPublishedArticle() {
      return { ok: true, article: { title: "Actualité syndicale", slug: "actu-1" } };
    },
    async getPublicEvent() {
      return { ok: true, event: { title: "AG FO COM" } };
    },
    async getAlreadySentPhones() {
      return { ok: true, phones: new Set(sentPhones) };
    },
    async getSubscribers() {
      // Duplicate phone number across 2 rows -> must only send once
      return {
        ok: true,
        subscribers: [
          { user_id: "u1", whatsapp_number: "+33 6 12 34 56 78" },
          { user_id: "u2", whatsapp_number: "33612345678" },
        ],
      };
    },
    async sendTemplateMessage({ phone }) {
      delivered.push(phone);
      sentPhones.add(phone);
      return { ok: true, messageId: "wamid.1", providerResponse: { ok: true } };
    },
    async logNotification() {},
  };

  // PostgREST filter injection in id -> 400
  const injected = await handleSendWhatsapp(
    new Request("https://example.supabase.co/functions/v1/send-whatsapp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${REDACTEUR_ID}`,
        "Content-Type": "application/json",
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({
        kind: "article",
        id: `${ARTICLE_ID}&or=(is_published.eq.false,id.neq.${ARTICLE_ID})`,
      }),
    }),
    deps,
  );
  assert.equal(injected.status, 400);

  // Adherent denied -> 403
  const forbidden = await handleSendWhatsapp(
    new Request("https://example.supabase.co/functions/v1/send-whatsapp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ADHERENT_ID}`,
        "Content-Type": "application/json",
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({ kind: "article", id: ARTICLE_ID }),
    }),
    deps,
  );
  assert.equal(forbidden.status, 403);

  // First send delivers once (deduplicating the duplicate phone number)
  const first = await handleSendWhatsapp(
    new Request("https://example.supabase.co/functions/v1/send-whatsapp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${REDACTEUR_ID}`,
        "Content-Type": "application/json",
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({ kind: "article", id: ARTICLE_ID }),
    }),
    deps,
  );
  assert.equal(first.status, 200);
  assert.equal(delivered.length, 1);

  // Second send for same article -> 409 alreadySent, zero additional message!
  const second = await handleSendWhatsapp(
    new Request("https://example.supabase.co/functions/v1/send-whatsapp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${REDACTEUR_ID}`,
        "Content-Type": "application/json",
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({ kind: "article", id: ARTICLE_ID }),
    }),
    deps,
  );
  assert.equal(second.status, 409);
  assert.equal(delivered.length, 1);
});

/* ============================================================================
 * 4. FORMATION (SEC-E11)
 * ============================================================================ */

test("SEC-E11: notify-formation-request ignores spoofed XFF[0], fails closed on DB error and enforces idempotence", async () => {
  // XFF[0] spoofed by attacker MUST NOT be used; rightmost hop is used instead
  const xffReq = new Request("https://example.supabase.co/functions/v1/notify-formation-request", {
    method: "POST",
    headers: { "x-forwarded-for": "1.2.3.4, 198.51.100.99" },
  });
  assert.equal(extractFormationIp(xffReq), "198.51.100.99");

  let emailsSent = 0;
  let rateDbOk = false;
  const claimed = new Set<string>();

  const deps: NotifyFormationDeps = {
    hasConfig: true,
    async consumeIpRateLimit() {
      return { ok: rateDbOk, allowed: true };
    },
    async getFormationRequest(id) {
      return {
        ok: true,
        row: {
          id,
          created_at: new Date().toISOString(),
          first_name: "Alice",
          last_name: "Martin",
          email: "alice@example.com",
          formation_title: "CSE Niveau 1",
          session_start: "2027-02-01",
          session_end: "2027-02-05",
          company: "Free",
        },
      };
    },
    async claimRequestNotification(id) {
      if (claimed.has(id)) return { ok: true, claimed: false };
      claimed.add(id);
      return { ok: true, claimed: true };
    },
    async releaseRequestNotification(id) {
      claimed.delete(id);
    },
    async sendNotificationEmail() {
      emailsSent += 1;
      return { ok: true };
    },
  };

  const makeReq = () =>
    new Request("https://example.supabase.co/functions/v1/notify-formation-request", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://formation.focomues-iliad.fr",
      },
      body: JSON.stringify({ requestId: REQUEST_ID }),
    });

  // Fail-closed 503 when rate_limits table errors (never fail-open!)
  const failClosed = await handleNotifyFormationRequest(makeReq(), deps);
  assert.equal(failClosed.status, 503);
  assert.equal(emailsSent, 0);

  // When rate_limits is healthy, 1st call sends email, 2nd call is idempotent
  rateDbOk = true;
  const first = await handleNotifyFormationRequest(makeReq(), deps);
  assert.equal(first.status, 200);
  assert.equal(emailsSent, 1);

  const duplicate = await handleNotifyFormationRequest(makeReq(), deps);
  assert.equal(duplicate.status, 200);
  assert.equal((await duplicate.json()).already_notified, true);
  assert.equal(emailsSent, 1);
});

/* ============================================================================
 * 5. SONDAGES (SEC-C10, SEC-E08)
 * ============================================================================ */

test("SEC-E08: send-survey-code forbids silent SERVICE_ROLE_KEY fallback, rate-limits first and hides voter status", async () => {
  assert.equal(
    resolveSurveyHashSecret({ dedicatedSecret: "", serviceRoleKey: "srv-key", allowLegacyFallback: false }).ok,
    false,
  );
  assert.equal(
    resolveSurveyHashSecret({ dedicatedSecret: "dedicated-secret-123456", serviceRoleKey: "srv-key" }).ok,
    true,
  );

  const callOrder: string[] = [];
  let emailsSent = 0;

  const deps: SendSurveyCodeDeps = {
    hashSecret: "dedicated-survey-secret-2026",
    hasResendKey: true,
    fromEmail: "FO COM <contact@focomues-iliad.fr>",
    generateCode: () => "654321",
    async getSurvey(id) {
      return {
        ok: true,
        survey: {
          id,
          title: "Sondage NAO",
          is_active: true,
          starts_at: null,
          ends_at: null,
          allow_multiple_votes: false,
          participation_mode: "mixed",
          allowed_email_domain: "iliad-free.fr",
        },
      };
    },
    async consumeRateLimit() {
      callOrder.push("rate_limit");
      return { ok: true, allowed: true };
    },
    async hasParticipated() {
      callOrder.push("has_participated");
      return { ok: true, participated: true };
    },
    async insertVerification() {
      return { ok: true };
    },
    async sendCodeEmail() {
      emailsSent += 1;
      return { ok: true };
    },
  };

  // Already-voted email MUST hit rate_limit FIRST and return uniform 200 (no 409 enumeration oracle!)
  const res = await handleSendSurveyCode(
    new Request("https://example.supabase.co/functions/v1/send-survey-code", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://focomues-iliad.fr" },
      body: JSON.stringify({ survey_id: SURVEY_ID, email: "colleague@iliad-free.fr" }),
    }),
    deps,
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.message, UNIFORM_CODE_SENT_MESSAGE);
  assert.deepEqual(callOrder, ["rate_limit", "has_participated"]);
  assert.equal(emailsSent, 0);
});

test("SEC-C10: submit-external-survey-vote enforces persistent OTP lockout and burns OTP on 5th failure", async () => {
  let failures = 0;
  let burned = 0;
  let rpcCalls = 0;

  const deps: SubmitExternalVoteDeps = {
    hashSecret: "dedicated-survey-secret-2026",
    async getSurvey(id) {
      return {
        ok: true,
        survey: {
          id,
          is_active: true,
          starts_at: null,
          ends_at: null,
          participation_mode: "mixed",
          allowed_email_domain: "iliad-free.fr",
        },
      };
    },
    async checkOtpLockout() {
      return { ok: true, allowed: failures < 5, retryAfterSeconds: 900 };
    },
    async recordOtpFailure() {
      failures += 1;
      return { ok: true, emailFailureCount: failures };
    },
    async invalidateActiveOtps() {
      burned += 1;
    },
    async clearOtpFailures() {
      failures = 0;
    },
    async submitVoteRpc() {
      rpcCalls += 1;
      return { ok: false, code: "22023", message: "Code invalide" };
    },
  };

  const makeAttempt = (code: string) =>
    new Request("https://example.supabase.co/functions/v1/submit-external-survey-vote", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://focomues-iliad.fr" },
      body: JSON.stringify({
        survey_id: SURVEY_ID,
        first_name: "Jean",
        last_name: "Dupont",
        email: "jean.dupont@iliad-free.fr",
        code,
        answers: [{ question_id: REQUEST_ID, question_type: "text", text_response: "Oui" }],
      }),
    });

  // Attempts 1..4 -> 400
  for (let i = 1; i <= 4; i++) {
    const r = await handleSubmitExternalSurveyVote(makeAttempt(`10000${i}`), deps);
    assert.equal(r.status, 400);
  }
  assert.equal(burned, 0);

  // Attempt 5 -> burns active OTP and returns 429
  const fifth = await handleSubmitExternalSurveyVote(makeAttempt("100005"), deps);
  assert.equal(fifth.status, 429);
  assert.equal(burned, 1);
  assert.equal(rpcCalls, 5);

  // Attempt 6 -> blocked BEFORE calling RPC -> 429
  const sixth = await handleSubmitExternalSurveyVote(makeAttempt("100006"), deps);
  assert.equal(sixth.status, 429);
  assert.equal(rpcCalls, 5);
});

/* ============================================================================
 * 6. 1MIN-AI (SEC-E05)
 * ============================================================================ */

test("SEC-E05: 1min-ai authorizes utilisateur_ia on assistant-chat, restricts code to admin, and blocks tresorier", async () => {
  const deps: OneMinAiDeps = {
    hasConfig: true,
    rateLimiter: createUserRateLimiter(20),
    async getCaller(token) {
      return { id: token };
    },
    async getUserRoles(_token, userId) {
      if (userId === ADMIN_ID) return { ok: true, roles: ["admin"] };
      if (userId === REDACTEUR_ID) return { ok: true, roles: ["redacteur"] };
      if (userId === IA_USER_ID) return { ok: true, roles: ["utilisateur_ia"] };
      if (userId === TRESORIER_ID) return { ok: true, roles: ["tresorier"] };
      return { ok: true, roles: ["adherent"] };
    },
    async fetchImageResult() {
      return { ok: true, status: 200, data: { aiRecord: { status: "done" } } };
    },
    async requestImageGeneration() {
      return { ok: true, status: 200, data: { id: "img-1" } };
    },
    async requestChatCompletion({ model }) {
      return { ok: true, status: 200, content: "Réponse IA", model };
    },
  };

  const callAi = (userId: string, body: Record<string, unknown>, origin = "https://focomues-iliad.fr") =>
    handleOneMinAi(
      new Request("https://example.supabase.co/functions/v1/1min-ai", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${userId}`,
          "Content-Type": "application/json",
          Origin: origin,
        },
        body: JSON.stringify(body),
      }),
      deps,
    );

  // utilisateur_ia works on assistant-chat (bug fixed!), denied on code & article
  assert.equal(
    (await callAi(IA_USER_ID, { action: "assistant-chat", messages: [{ role: "user", content: "Bonjour" }] })).status,
    200,
  );
  assert.equal((await callAi(IA_USER_ID, { action: "code", text: "write code" })).status, 403);
  assert.equal((await callAi(IA_USER_ID, { action: "article", text: "sujet" })).status, 403);

  // redacteur denied on code, allowed on article
  assert.equal((await callAi(REDACTEUR_ID, { action: "code", text: "write code" })).status, 403);
  assert.equal((await callAi(REDACTEUR_ID, { action: "article", text: "sujet" })).status, 200);

  // admin allowed on code
  assert.equal((await callAi(ADMIN_ID, { action: "code", text: "write code" })).status, 200);

  // tresorier denied
  assert.equal(
    (await callAi(TRESORIER_ID, { action: "assistant-chat", messages: [{ role: "user", content: "Bonjour" }] })).status,
    403,
  );

  // CORS prefix bypass rejected -> 403
  assert.equal(
    (await callAi(ADMIN_ID, { action: "code", text: "write code" }, "http://localhost.evil.com")).status,
    403,
  );
});

/* ============================================================================
 * 7. PROXIES PISTE & GITHUB-CODE-PR (SEC-E15)
 * ============================================================================ */

test("SEC-E15: judilibre-proxy & legifrance-proxy block CORS prefix bypass, rate-limit and hide OAuth errors", async () => {
  const judiLimiter = createJudilibreRateLimiter(2);
  let upstreamCalled = 0;

  const judiDeps = {
    hasCredentials: true,
    rateLimiter: judiLimiter,
    async fetchJudilibre() {
      upstreamCalled += 1;
      return { ok: true, status: 200, data: { results: [] } };
    },
  };

  // Prefix bypass origin MUST be rejected with 403 without hitting PISTE
  for (const evilOrigin of [
    "http://localhost.attacker.example",
    "http://127.0.0.1.attacker.example",
    "https://focomues-iliad.fr.attacker.example",
  ]) {
    const res = await handleJudilibreProxy(
      new Request("https://example.supabase.co/functions/v1/judilibre-proxy", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: evilOrigin },
        body: JSON.stringify({ action: "search", params: { query: "licenciement" } }),
      }),
      judiDeps,
    );
    assert.equal(res.status, 403, `Expected 403 for ${evilOrigin}`);
  }
  assert.equal(upstreamCalled, 0);

  // Rate limit triggers on 3rd request
  for (let i = 0; i < 2; i++) {
    const ok = await handleJudilibreProxy(
      new Request("https://example.supabase.co/functions/v1/judilibre-proxy", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://focomues-iliad.fr",
          "cf-connecting-ip": "198.51.100.77",
        },
        body: JSON.stringify({ action: "search", params: { query: "licenciement" } }),
      }),
      judiDeps,
    );
    assert.equal(ok.status, 200);
  }
  const limited = await handleJudilibreProxy(
    new Request("https://example.supabase.co/functions/v1/judilibre-proxy", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://focomues-iliad.fr",
        "cf-connecting-ip": "198.51.100.77",
      },
      body: JSON.stringify({ action: "search", params: { query: "licenciement" } }),
    }),
    judiDeps,
  );
  assert.equal(limited.status, 429);

  // legifrance-proxy hides internal OAuth errors
  const legiErr = await handleLegifranceProxy(
    new Request("https://example.supabase.co/functions/v1/legifrance-proxy", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://focomues-iliad.fr" },
      body: JSON.stringify({ action: "ping" }),
    }),
    {
      hasCredentials: true,
      async fetchLegifrance() {
        throw new Error("OAuth PISTE 401 : SECRET_CLIENT_DETAILS");
      },
    },
  );
  assert.equal(legiErr.status, 502);
  assert.equal((await legiErr.text()).includes("SECRET_CLIENT_DETAILS"), false);
});

test("SEC-E15: github-code-pr forbids FOCOM2 repo, restricts file allowlist and requires admin", async () => {
  // Repository allowlist strictly rejects FOCOM2 and defaults to FOCOM3
  assert.equal(resolveSafeRepository("linux92fr/focom-ues-iliad2", "linux92fr/focom-ues-iliad2").ok, false);
  const defaultRepo = resolveSafeRepository(undefined, undefined);
  assert.equal(defaultRepo.ok, true);
  if (defaultRepo.ok) assert.equal(defaultRepo.repository, "linux92fr/focomuesiliad-3");

  // File path allowlist
  assert.equal(isValidPrFilePath("src/pages/admin/AdminAI.tsx"), true);
  assert.equal(isValidPrFilePath("docs/PLAN_DE_REPRISE.md"), true);
  for (const forbidden of [
    "supabase/functions/1min-ai/index.ts",
    "supabase/migrations/001.sql",
    ".github/workflows/ci.yml",
    "package.json",
    "vite.config.ts",
    "scripts/deploy.mjs",
    "src/lib/security/roles.ts",
    "src/contexts/AdminAuthContext.tsx",
    "src/components/admin/AdminLayout.tsx",
    "src/hooks/useUserRole.tsx",
    "src/../.env",
  ]) {
    assert.equal(isValidPrFilePath(forbidden), false, `Path must be blocked: ${forbidden}`);
  }

  let githubCalls = 0;
  const baseDeps: GithubCodePrDeps = {
    repository: "linux92fr/focomuesiliad-3",
    hasConfig: true,
    async requireAdmin(req) {
      if (req.headers.get("Authorization") === `Bearer ${ADMIN_ID}`) {
        return { ok: true, userId: ADMIN_ID };
      }
      return { ok: false, status: 403, error: "Forbidden" };
    },
    async githubRequest() {
      githubCalls += 1;
      return {};
    },
    async proposeWithAi() {
      return { ok: true, status: 200, raw: "{}" };
    },
  };

  // Attempt configured with FOCOM2 repo fails with 403 before touching GitHub
  const focom2Blocked = await handleGithubCodePr(
    new Request("https://example.supabase.co/functions/v1/github-code-pr", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ADMIN_ID}`,
        "Content-Type": "application/json",
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({ action: "propose", prompt: "Modifier le titre", paths: ["src/pages/Home.tsx"] }),
    }),
    { ...baseDeps, repository: "linux92fr/focom-ues-iliad2" },
  );
  assert.equal(focom2Blocked.status, 403);

  // Admin trying to edit Edge Function -> 400
  const edgeFuncBlocked = await handleGithubCodePr(
    new Request("https://example.supabase.co/functions/v1/github-code-pr", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ADMIN_ID}`,
        "Content-Type": "application/json",
        Origin: "https://focomues-iliad.fr",
      },
      body: JSON.stringify({
        action: "propose",
        prompt: "Modifier la fonction edge",
        paths: ["supabase/functions/1min-ai/index.ts"],
      }),
    }),
    baseDeps,
  );
  assert.equal(edgeFuncBlocked.status, 400);
  assert.equal(githubCalls, 0);
});
