import { chunkText, hasWordAssociation, normalizeSearchQuery } from "./helpers.ts";

function assert(condition: boolean, message = "Assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEquals<T>(actual: T, expected: T): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

Deno.test("normalizeSearchQuery collapses whitespace and trims", () => {
  assertEquals(normalizeSearchQuery("  procès\n\t-verbal   CSE  "), "procès -verbal CSE");
});

Deno.test("normalizeSearchQuery caps queries at 200 characters", () => {
  assertEquals(normalizeSearchQuery("x".repeat(250)).length, 200);
});

Deno.test("hasWordAssociation distinguishes one word from multiple words", () => {
  assertEquals(hasWordAssociation("  document  "), false);
  assertEquals(hasWordAssociation("procès   verbal"), true);
  assertEquals(hasWordAssociation(""), false);
});

Deno.test("chunkText ignores fragments of 50 characters or fewer", () => {
  assertEquals(chunkText("x".repeat(50)), []);
  assertEquals(chunkText("x".repeat(51)), ["x".repeat(51)]);
});

Deno.test("chunkText normalizes line endings and combines short paragraphs", () => {
  const result = chunkText("A".repeat(60) + "\r\n" + "B".repeat(60));
  assertEquals(result.length, 1);
  assert(result[0].includes("\n"));
});

Deno.test("chunkText splits long paragraphs without exceeding the 200 chunk cap", () => {
  const result = chunkText(("mot ".repeat(600)).trim());
  assert(result.length > 1);
  assert(result.length <= 200);
  assert(result.every((chunk) => chunk.trim().length > 50));
});

Deno.test("chunkText returns no empty chunks for whitespace-only input", () => {
  assertEquals(chunkText("  \n\t  "), []);
});

Deno.test("chunkText rejects documents exceeding the 200 chunk limit instead of silently truncating", () => {
  let rejected = false;
  try {
    chunkText(Array.from({ length: 205 }, () => "x".repeat(1000)).join("\n"));
  } catch {
    rejected = true;
  }
  assert(rejected, "Expected oversized document to be rejected");
});
