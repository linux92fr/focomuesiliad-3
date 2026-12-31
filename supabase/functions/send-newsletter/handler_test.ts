import { buildSafePostgrestEmailInFilter, validateRecipientEmails } from "./handler.ts";

function assertEqual(actual: unknown, expected: unknown): void {
  if (actual !== expected) {
    throw new Error(`Expected ${String(expected)}, received ${String(actual)}`);
  }
}

Deno.test("send-newsletter: blocks PostgREST injection payloads in recipientEmails", () => {
  assertEqual(validateRecipientEmails(["user@example.com"]).ok, true);
  assertEqual(validateRecipientEmails(["user@example.com),is_active.eq.false"]).ok, false);
  assertEqual(validateRecipientEmails(["user@example.com&limit=1000"]).ok, false);
  assertEqual(buildSafePostgrestEmailInFilter(["user@example.com"]).startsWith("in.("), true);
});
