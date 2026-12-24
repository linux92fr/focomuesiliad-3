import {
  createSessionToken,
  getAllowedCorsHeaders,
  hmacSha256Hex,
  isActiveSessionCredential,
  isSessionCredentialUpdateSuccessful,
  isValidFeedbackTarget,
  isSha256Hex,
  isValidSessionToken,
  sha256Hex,
  validateChatMessages,
  validateStoredChatHistory,
} from "./chatSessionSecurity.ts";

Deno.test("chat session token is random-format and URL-safe", () => {
  const token = createSessionToken();
  if (!isValidSessionToken(token)) throw new Error("generated token is invalid");
  if (token.includes("+") || token.includes("/") || token.includes("=")) {
    throw new Error("token is not base64url");
  }
});

Deno.test("chat session token validator rejects weak or malformed values", () => {
  for (const token of ["", "abc", "a".repeat(42), "a".repeat(44), "x".repeat(42) + "+"]) {
    if (isValidSessionToken(token)) throw new Error("accepted malformed token");
  }
});

Deno.test("session credential rejects expired, revoked, and malformed credentials", () => {
  const now = new Date("2026-12-24T12:00:00.000Z");
  if (!isActiveSessionCredential("2026-12-25T12:00:00.000Z", null, now)) {
    throw new Error("active credential rejected");
  }
  if (isActiveSessionCredential("2026-12-24T11:59:59.000Z", null, now)) {
    throw new Error("expired credential accepted");
  }
  if (isActiveSessionCredential("2026-12-25T12:00:00.000Z", "2026-12-24T11:00:00.000Z", now)) {
    throw new Error("revoked credential accepted");
  }
  for (const invalidExpiry of [null, "", "not-a-date", 123]) {
    if (isActiveSessionCredential(invalidExpiry, null, now)) {
      throw new Error("malformed expiry accepted");
    }
  }
});

Deno.test("credential update authorizes only when an active row was updated", () => {
  if (!isSessionCredentialUpdateSuccessful({ session_id: "session-1" }, null)) {
    throw new Error("updated active credential was rejected");
  }
  if (isSessionCredentialUpdateSuccessful(null, null)) {
    throw new Error("missing update row was authorized");
  }
  if (isSessionCredentialUpdateSuccessful(undefined, null)) {
    throw new Error("undefined update row was authorized");
  }
});

Deno.test("credential update propagates database errors", () => {
  const databaseError = new Error("simulated database failure");
  try {
    isSessionCredentialUpdateSuccessful(null, databaseError);
    throw new Error("database error was swallowed");
  } catch (error) {
    if (error !== databaseError) throw error;
  }
});

Deno.test("SHA-256 hash is lowercase hex", async () => {
  const digest = await sha256Hex("focom3-test");
  if (!isSha256Hex(digest) || digest.length !== 64) {
    throw new Error("invalid SHA-256 digest");
  }
});

Deno.test("chat message validation enforces role, size, and final user message", () => {
  const valid = validateChatMessages([{ role: "user", content: "Bonjour" }]);
  if (!valid || valid[0].content !== "Bonjour") throw new Error("valid message rejected");

  const invalidCases: unknown[] = [
    null,
    [],
    [{ role: "system", content: "no" }],
    [{ role: "user", content: "   " }],
    [{ role: "user", content: "x".repeat(4001) }],
    [{ role: "assistant", content: "answer" }],
    Array.from({ length: 41 }, () => ({ role: "user", content: "x" })),
  ];
  for (const value of invalidCases) {
    if (validateChatMessages(value) !== null) {
      throw new Error("invalid message payload accepted");
    }
  }
});

Deno.test("CORS rejects empty allowlists and unlisted origins", () => {
  if (getAllowedCorsHeaders("https://evil.example", []) !== null) {
    throw new Error("empty allowlist must reject browser origins");
  }
  if (getAllowedCorsHeaders("https://evil.example", ["https://focomues-iliad.fr"]) !== null) {
    throw new Error("unlisted origin accepted");
  }
  if (!getAllowedCorsHeaders("https://focomues-iliad.fr", ["https://focomues-iliad.fr"])) {
    throw new Error("configured origin rejected");
  }
});

Deno.test("stored chat history accepts only complete user/assistant pairs", () => {
  const valid = validateStoredChatHistory([
    { role: "user", content: "Question" },
    { role: "assistant", content: "Réponse" },
  ]);
  if (!valid || valid.length !== 2) throw new Error("valid stored history rejected");

  const invalidCases: unknown[] = [
    null,
    [{ role: "user", content: "Question" }],
    [{ role: "assistant", content: "Réponse" }, { role: "user", content: "Question" }],
    [{ role: "user", content: " " }, { role: "assistant", content: "Réponse" }],
    [{ role: "user", content: "Question" }, { role: "assistant", content: "x".repeat(4001) }],
    Array.from({ length: 40 }, (_, index) => ({
      role: index % 2 === 0 ? "user" : "assistant",
      content: "message",
    })),
  ];
  for (const value of invalidCases) {
    if (validateStoredChatHistory(value) !== null) {
      throw new Error("invalid stored history accepted");
    }
  }
});

Deno.test("HMAC rate-limit keys are deterministic and secret-bound", async () => {
  const first = await hmacSha256Hex("test-secret-one", "create:ip:192.0.2.10");
  const repeated = await hmacSha256Hex("test-secret-one", "create:ip:192.0.2.10");
  const otherSecret = await hmacSha256Hex("test-secret-two", "create:ip:192.0.2.10");
  const otherValue = await hmacSha256Hex("test-secret-one", "create:ip:192.0.2.11");
  if (!isSha256Hex(first) || first !== repeated) {
    throw new Error("HMAC output is invalid or non-deterministic");
  }
  if (first === otherSecret || first === otherValue) {
    throw new Error("HMAC did not separate secret or input");
  }
});

Deno.test("feedback target requires a valid stored history and an assistant message", () => {
  const validHistory = [
    { role: "user", content: "Question" },
    { role: "assistant", content: "Réponse" },
  ];
  if (!isValidFeedbackTarget(validHistory, 1)) {
    throw new Error("valid assistant feedback target rejected");
  }
  for (const [history, index] of [
    [validHistory, 0],
    [validHistory, 2],
    [[{ role: "user", content: "Question" }], 0],
    [[{ role: "assistant", content: "Réponse" }, { role: "user", content: "Question" }], 0],
    [[{ role: "user", content: "Question" }, { role: "assistant", content: " " }], 1],
    [null, 1],
  ] as Array<[unknown, unknown]>) {
    if (isValidFeedbackTarget(history, index)) {
      throw new Error("invalid feedback target accepted");
    }
  }
});
