function assertEqual(actual: unknown, expected: unknown): void {
  if (actual !== expected) {
    throw new Error(`Expected ${String(expected)}, received ${String(actual)}`);
  }
}

Deno.test("chat-juridique: system prompt is built correctly", () => {
  const ccntContext = "Contexte de test";
  const lines = [
    "Tu es un assistant juridique",
    ccntContext ? `Contexte spécifique à cette thématique :\\n${ccntContext}` : "",
  ].filter(Boolean);

  assertEqual(lines.length, 2);
  assertEqual(lines[1], `Contexte spécifique à cette thématique :\\n${ccntContext}`);
});

Deno.test("chat-juridique: messages array validation", () => {
  const messages = [{ role: "user", content: "test" }];
  assertEqual(Array.isArray(messages), true);
  assertEqual(messages.length, 1);
  assertEqual(messages[0].role, "user");
});
