import { isRoleAuthorizedForAiAction } from "./handler.ts";

function assertEqual(actual: unknown, expected: unknown): void {
  if (actual !== expected) {
    throw new Error(`Expected ${String(expected)}, received ${String(actual)}`);
  }
}

Deno.test("1min-ai: harmonizes RBAC across utilisateur_ia, redacteur, tresorier and admin", () => {
  assertEqual(isRoleAuthorizedForAiAction(["utilisateur_ia"], "assistant-chat"), true);
  assertEqual(isRoleAuthorizedForAiAction(["utilisateur_ia"], "code"), false);
  assertEqual(isRoleAuthorizedForAiAction(["redacteur"], "code"), false);
  assertEqual(isRoleAuthorizedForAiAction(["admin"], "code"), true);
  assertEqual(isRoleAuthorizedForAiAction(["tresorier"], "assistant-chat"), false);
});
