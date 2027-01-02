import test from "node:test";
import assert from "node:assert/strict";
import { buildLegacyEventSchedule } from "../../src/lib/event-dates.ts";

test("event-dates: converts summer DST (CEST UTC+2) to Europe/Paris event_date and times", () => {
  const res = buildLegacyEventSchedule(
    "2026-07-14T18:30:00.000Z",
    "2026-07-14T20:45:00.000Z",
    false,
  );
  assert.equal(res.event_date, "2026-07-14");
  assert.equal(res.start_time, "20:30:00");
  assert.equal(res.end_time, "22:45:00");
});

test("event-dates: converts winter standard time (CET UTC+1) to Europe/Paris", () => {
  const res = buildLegacyEventSchedule(
    "2026-01-15T23:30:00.000Z",
    "2026-01-16T01:15:00.000Z",
    false,
  );
  // 23:30Z in winter CET (+1) is 2026-01-16 00:30:00 in Europe/Paris
  assert.equal(res.event_date, "2026-01-16");
  assert.equal(res.start_time, "00:30:00");
  assert.equal(res.end_time, "02:15:00");
});

test("event-dates: preserves midnight-crossing event", () => {
  const res = buildLegacyEventSchedule(
    "2026-12-31T21:00:00.000Z",
    "2027-01-01T00:30:00.000Z",
    false,
  );
  assert.equal(res.event_date, "2026-12-31");
  assert.equal(res.start_time, "22:00:00");
  assert.equal(res.end_time, "01:30:00");
  assert.ok(new Date(res.end_date!) > new Date(res.start_date));
});

test("event-dates: preserves multi-day event", () => {
  const res = buildLegacyEventSchedule(
    "2026-05-10T07:00:00.000Z",
    "2026-05-12T16:00:00.000Z",
    false,
  );
  assert.equal(res.event_date, "2026-05-10");
  assert.equal(res.start_time, "09:00:00");
  assert.equal(res.end_time, "18:00:00");
});

test("event-dates: sets start_time and end_time to null when all_day is true", () => {
  const res = buildLegacyEventSchedule(
    "2026-06-01T08:00:00.000Z",
    "2026-06-01T18:00:00.000Z",
    true,
  );
  assert.equal(res.event_date, "2026-06-01");
  assert.equal(res.start_time, null);
  assert.equal(res.end_time, null);
});

test("event-dates: handles missing end_date cleanly", () => {
  const res = buildLegacyEventSchedule("2026-09-20T12:00:00.000Z", "", false);
  assert.equal(res.event_date, "2026-09-20");
  assert.equal(res.start_time, "14:00:00");
  assert.equal(res.end_date, null);
  assert.equal(res.end_time, null);
});
