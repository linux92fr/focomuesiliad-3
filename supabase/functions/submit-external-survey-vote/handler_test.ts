import { resolveSurveyHashSecret } from "./handler.ts";

function assertEqual(actual: unknown, expected: unknown): void {
  if (actual !== expected) {
    throw new Error(`Expected ${String(expected)}, received ${String(actual)}`);
  }
}

Deno.test("submit-external-survey-vote: rejects missing dedicated hash secret by default", () => {
  assertEqual(
    resolveSurveyHashSecret({ dedicatedSecret: "", serviceRoleKey: "srv", allowLegacyFallback: false }).ok,
    false,
  );
  assertEqual(
    resolveSurveyHashSecret({ dedicatedSecret: "strong-dedicated-secret-2026", serviceRoleKey: "srv" }).ok,
    true,
  );
});
