import { isValidPrFilePath, resolveSafeRepository } from "./handler.ts";

function assertEqual(actual: unknown, expected: unknown): void {
  if (actual !== expected) {
    throw new Error(`Expected ${String(expected)}, received ${String(actual)}`);
  }
}

Deno.test("github-code-pr: blocks FOCOM2 repo and sensitive paths", () => {
  assertEqual(resolveSafeRepository("linux92fr/focom-ues-iliad2", "linux92fr/focom-ues-iliad2").ok, false);
  assertEqual(resolveSafeRepository(undefined, undefined).ok, true);
  assertEqual(isValidPrFilePath("src/pages/admin/AdminAI.tsx"), true);
  assertEqual(isValidPrFilePath("supabase/functions/1min-ai/index.ts"), false);
  assertEqual(isValidPrFilePath("package.json"), false);
  assertEqual(isValidPrFilePath("src/lib/security/roles.ts"), false);
});
