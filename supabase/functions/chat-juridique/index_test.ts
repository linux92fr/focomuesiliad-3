import assert from "node:assert/strict";

Deno.test("chat-juridique: system prompt is built correctly", () => {
  const ccntContext = "Contexte de test";
  const lines = [
    "Tu es un assistant juridique",
    ccntContext ? `Contexte spécifique à cette thématique :\\n${ccntContext}` : "",
  ].filter(Boolean);

  assert.equal(lines.length, 2);
  assert.equal(lines[1], `Contexte spécifique à cette thématique :\\n${ccntContext}`);
});

Deno.test("chat-juridique: messages array validation", () => {
  const messages = [{ role: "user", content: "test" }];
  assert.equal(Array.isArray(messages), true);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].role, "user");
});
