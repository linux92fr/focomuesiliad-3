import { assertEquals } from "jsr:@std/assert@1";
import { MEETING_SHEET_RE, norm, parseDateInput } from "./validation.ts";

Deno.test("norm removes accents and normalizes apostrophes and dashes", () => {
  assertEquals(norm("  RÉUNION – L’ÉTÉ  "), "reunion - l'été");
});

Deno.test("norm safely handles nullish and numeric values", () => {
  assertEquals(norm(null), "");
  assertEquals(norm(42), "42");
});

Deno.test("parseDateInput accepts the documented ISO date format", () => {
  const value = parseDateInput("2026-12-21");
  assertEquals(value?.toISOString(), "2026-12-21T12:00:00.000Z");
});

Deno.test("parseDateInput rejects missing or malformed dates", () => {
  assertEquals(parseDateInput("21/12/2026"), null);
  assertEquals(parseDateInput(""), null);
  assertEquals(parseDateInput(null), null);
  assertEquals(parseDateInput("2026-02-30"), null);
  assertEquals(parseDateInput("2026-13-01"), null);
  assertEquals(parseDateInput("2024-02-29")?.toISOString(), "2024-02-29T12:00:00.000Z");
  assertEquals(parseDateInput("2025-02-29"), null);
  assertEquals(parseDateInput("0099-01-02")?.toISOString(), "0099-01-02T12:00:00.000Z");
  assertEquals(parseDateInput("0001-01-02")?.toISOString(), "0001-01-02T12:00:00.000Z");
  assertEquals(parseDateInput("0099-02-29"), null);
});

Deno.test("meeting sheet names require DD-MM-YYYY", () => {
  assertEquals(MEETING_SHEET_RE.test("21-12-2026"), true);
  assertEquals(MEETING_SHEET_RE.test("2026-12-21"), false);
  assertEquals(MEETING_SHEET_RE.test("1-12-2026"), false);
});
