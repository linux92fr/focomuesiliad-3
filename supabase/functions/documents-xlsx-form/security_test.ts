import {
  clampLockSeconds,
  firstEmptyRowSafe,
  matchTitulaireStrict,
  parseDateInputStrict,
  resolveProfileFullName,
  sanitizeExcelCellValue,
} from "./security.ts";

function assertEqual(actual: unknown, expected: unknown): void {
  if (actual !== expected) {
    throw new Error(`Expected ${String(expected)}, received ${String(actual)}`);
  }
}

Deno.test("documents-xlsx-form: strict titulaire matching prevents first-name spoofing", () => {
  assertEqual(resolveProfileFullName({ first_name: "Alice", last_name: "Martin" }), "Alice Martin");
  const titulaires = ["Alice Martin", "Bob Durand"];
  assertEqual(matchTitulaireStrict("Alice", titulaires), null);
  assertEqual(matchTitulaireStrict("Alice Autre", titulaires), null);
  assertEqual(matchTitulaireStrict("Martin Alice", titulaires), "Alice Martin");
});

Deno.test("documents-xlsx-form: neutralizes Excel formulas and rejects rollover dates / full sheet overwrite", () => {
  const formula = sanitizeExcelCellValue("=HYPERLINK(\"http://evil.example\")", 200);
  assertEqual(formula.ok, true);
  if (formula.ok) assertEqual(formula.value.startsWith("'"), true);

  assertEqual(parseDateInputStrict("2026-02-31"), null);
  assertEqual(clampLockSeconds(500), 120);
  assertEqual(
    firstEmptyRowSafe({ getCell: () => ({ value: "FULL" }) }, 1, 2, (v) => String(v ?? ""), 10),
    null,
  );
});
