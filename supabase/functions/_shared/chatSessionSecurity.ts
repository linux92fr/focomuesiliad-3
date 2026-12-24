export const CHAT_SESSION_TOKEN_BYTES = 32;
export const CHAT_SESSION_TOKEN_TTL_DAYS = 30;
export const CHAT_MAX_MESSAGES = 40;
export const CHAT_MAX_MESSAGE_LENGTH = 4000;
export const CHAT_MAX_CONTEXT_LENGTH = 12000;

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const HEX_SHA256_PATTERN = /^[0-9a-f]{64}$/;

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function createSessionToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CHAT_SESSION_TOKEN_BYTES));
  return bytesToBase64Url(bytes);
}

export function isValidSessionToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN_PATTERN.test(value);
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function hmacSha256Hex(secret: string, value: string): Promise<string> {
  if (!secret) throw new Error("HMAC secret is not configured");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(signature))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function isActiveSessionCredential(
  expiresAt: unknown,
  revokedAt: unknown,
  now: Date = new Date(),
): boolean {
  if (revokedAt !== null || typeof expiresAt !== "string") return false;
  const expiry = Date.parse(expiresAt);
  return Number.isFinite(expiry) && expiry > now.getTime();
}

export function isSessionCredentialUpdateSuccessful(
  updated: unknown,
  error: unknown,
): boolean {
  if (error) throw error;
  return Boolean(updated);
}

export function isSha256Hex(value: unknown): value is string {
  return typeof value === "string" && HEX_SHA256_PATTERN.test(value);
}

export type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export function validateChatMessages(value: unknown): ChatMessage[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > CHAT_MAX_MESSAGES) {
    return null;
  }

  const messages: ChatMessage[] = [];
  for (const item of value) {
    if (
      item === null ||
      typeof item !== "object" ||
      (item.role !== "user" && item.role !== "assistant") ||
      typeof item.content !== "string"
    ) {
      return null;
    }

    const content = item.content.trim();
    if (!content || content.length > CHAT_MAX_MESSAGE_LENGTH) return null;
    messages.push({ role: item.role, content });
  }

  if (messages[messages.length - 1]?.role !== "user") return null;
  return messages;
}


export function validateStoredChatHistory(value: unknown): ChatMessage[] | null {
  if (!Array.isArray(value) || value.length > CHAT_MAX_MESSAGES - 2 || value.length % 2 !== 0) {
    return null;
  }

  const messages: ChatMessage[] = [];
  for (const item of value) {
    if (
      item === null ||
      typeof item !== "object" ||
      (item.role !== "user" && item.role !== "assistant") ||
      typeof item.content !== "string"
    ) {
      return null;
    }
    const content = item.content.trim();
    if (!content || content.length > CHAT_MAX_MESSAGE_LENGTH) return null;
    messages.push({ role: item.role, content });
  }

  if (messages.some((message, index) =>
    message.role !== (index % 2 === 0 ? "user" : "assistant")
  )) return null;

  return messages;
}

export function isValidFeedbackTarget(value: unknown, messageIndex: unknown): boolean {
  const messages = validateStoredChatHistory(value);
  return messages !== null &&
    Number.isInteger(messageIndex) &&
    (messageIndex as number) >= 0 &&
    (messageIndex as number) < messages.length &&
    messages[messageIndex as number]?.role === "assistant";
}

export function isValidThemeId(value: unknown): value is string | null {
  return value === null ||
    (typeof value === "string" && value.length > 0 && value.length <= 120);
}

export function getAllowedCorsHeaders(
  origin: string | null,
  configuredOrigins: string[],
): Record<string, string> | null {
  if (!origin || configuredOrigins.length === 0 || !configuredOrigins.includes(origin)) {
    return null;
  }

  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, x-chat-session-token",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
