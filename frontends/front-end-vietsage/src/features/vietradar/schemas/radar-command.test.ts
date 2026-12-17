import assert from "node:assert/strict";
import test from "node:test";

// @ts-expect-error Node strip-types requires the explicit TypeScript extension.
import { radarCommand, radarId } from "./radar-command.ts";

test("sales cannot choose an actor, inject a path or reset a claimed lead to NEW", () => {
  for (const id of ["..", "abc/claim", "x?actor=1", ""]) {
    assert.equal(radarId.safeParse(id).success, false);
  }
  for (const body of [
    { action: "claim", assigneeId: "another" },
    { action: "update", status: "CONTACTED", actorId: "another" },
    { action: "update", status: "NEW" },
    { action: "update", status: "CLAIMED", notes: "a".repeat(2001) },
    {
      action: "update",
      status: "CONTACTED",
      nextFollowUpAt: "2026-12-20T12:00",
    },
  ]) {
    assert.equal(radarCommand.safeParse(body).success, false);
  }
});

test("sales can claim or explicitly clear notes and reminders", () => {
  for (const body of [
    { action: "claim" },
    {
      action: "update",
      status: "CONTACTED",
      notes: null,
      nextFollowUpAt: null,
    },
    {
      action: "update",
      status: "DEMO_BOOKED",
      nextFollowUpAt: "2026-12-20T12:00:00+07:00",
    },
  ]) {
    assert.deepEqual(radarCommand.parse(body), body);
  }
});
