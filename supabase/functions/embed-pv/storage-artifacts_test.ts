function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
  }
}
import { parseTemporaryArtifactName } from "./storage-artifacts.ts";

const uuid = "123e4567-e89b-42d3-a456-426614174000";

Deno.test("parse un staging à la racine", () => {
  assertEquals(
    parseTemporaryArtifactName(`.pv-2026.pdf.upload-${uuid}`),
    { filename: "pv-2026.pdf", kind: "staging" },
  );
});

Deno.test("parse un backup dans un dossier imbriqué", () => {
  assertEquals(
    parseTemporaryArtifactName(`.pv-2026.pdf.backup-${uuid}`, "2026/12"),
    { filename: "2026/12/pv-2026.pdf", kind: "backup" },
  );
});

Deno.test("accepte les lettres hexadécimales majuscules du UUID", () => {
  assertEquals(
    parseTemporaryArtifactName(`.pv.pdf.upload-${uuid.toUpperCase()}`)?.kind,
    "staging",
  );
});

Deno.test("rejette un UUID qui n'est pas version 4", () => {
  assertEquals(
    parseTemporaryArtifactName(".pv.pdf.upload-123e4567-e89b-12d3-a456-426614174000"),
    null,
  );
});

Deno.test("rejette les suffixes et extensions non reconnus", () => {
  assertEquals(parseTemporaryArtifactName(`.pv.pdf.tmp-${uuid}`), null);
  assertEquals(parseTemporaryArtifactName(`.pv.pdf.upload-${uuid}.bak`), null);
});

Deno.test("rejette les segments de chemin dangereux", () => {
  assertEquals(parseTemporaryArtifactName(`.../../pv.pdf.upload-${uuid}`), null);
  assertEquals(parseTemporaryArtifactName(`.pv.pdf.upload-${uuid}`, ".."), null);
});

Deno.test("rejette un nom trop long", () => {
  assertEquals(
    parseTemporaryArtifactName(`.${"a".repeat(501)}.upload-${uuid}`),
    null,
  );
});
