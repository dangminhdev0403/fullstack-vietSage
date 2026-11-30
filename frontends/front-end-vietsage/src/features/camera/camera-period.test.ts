import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error Node strip-types requires an explicit extension.
import { getCameraPeriodWindow, normalizeCameraTimeZone } from "./camera-period.ts";

test("camera day rolls over at the property's midnight", () => {
  const timeZone = "Asia/Ho_Chi_Minh";
  const rollover = Date.parse("2026-11-30T17:00:00Z");
  const previousDay = getCameraPeriodWindow("today", timeZone, rollover - 1);
  const currentDay = getCameraPeriodWindow("today", timeZone, rollover);

  assert.equal(previousDay.nextDayStart, rollover);
  assert.equal(previousDay.query.to, "2026-11-30T16:59:59.999Z");
  assert.equal(currentDay.query.from, "2026-11-30T17:00:00Z");
});

test("camera yesterday includes all 25 hours across a property's DST change", () => {
  const now = Date.parse("2026-11-02T08:30:00Z");
  const { query } = getCameraPeriodWindow("yesterday", "America/Los_Angeles", now);
  assert.equal(query.from, "2026-11-01T07:00:00Z");
  assert.equal(query.to, "2026-11-02T07:59:59.999Z");
});

test("camera week spans seven local calendar days", () => {
  const now = Date.parse("2026-11-02T08:30:00Z");
  const { query } = getCameraPeriodWindow("week", "America/Los_Angeles", now);
  assert.equal(query.from, "2026-10-27T07:00:00Z");
  assert.equal(query.to, "2026-11-03T07:59:59.999Z");
});

test("legacy and invalid property zones fall back to the VietSage default", () => {
  assert.equal(normalizeCameraTimeZone("Asia/Saigon"), "Asia/Ho_Chi_Minh");
  assert.equal(normalizeCameraTimeZone("missing-zone"), "Asia/Ho_Chi_Minh");
  assert.equal(normalizeCameraTimeZone(" America/Los_Angeles "), "America/Los_Angeles");
});
