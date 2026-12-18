import test from "node:test";
import assert from "node:assert/strict";
import { createRadarRoute } from "./telegram-radar-route.mjs";

const env = { RADAR_TELEGRAM_GROUP_ID: "-100123", RADAR_BRIDGE_SECRET: "test" };
const message = { chat: { id: -100123, type: "supergroup" }, from: { id: 123 }, text: "/menu" };
const update = { update_id: 44, message };

test("only forwards Radar user text to authenticated local endpoint", async () => {
  const calls = [];
  const settings = { ...env };
  const route = createRadarRoute(settings, () => {}, async (...args) => {
    calls.push(args);
    return new Response(null, { status: 204 });
  });
  assert.equal(settings.RADAR_BRIDGE_SECRET, undefined);
  assert.equal(await route({ message: { chat: { id: -100999 } } }), false);
  assert.equal(await route({ callback_query: { message: { chat: { id: -100999 } } } }), false);
  assert.equal(await route({ callback_query: { message } }), true);
  assert.equal(await route({ message: { ...message, from: { is_bot: true } } }), true);
  assert.equal(await route(update), true);
  assert.equal(calls.length, 1);
  const [[url, options]] = calls;
  assert.equal(url, "http://127.0.0.1:8097/telegram");
  assert.equal(options.method, "POST");
  assert.equal(options.redirect, "error");
  assert.equal(options.headers.Authorization, "Bearer test");
  assert.deepEqual(JSON.parse(options.body), update);
});

test("disabled route leaves Ops unchanged and failed Radar forwarding never falls through", async () => {
  assert.equal(createRadarRoute({})(update), false);
  assert.throws(() => createRadarRoute({ ...env, RADAR_TELEGRAM_GROUP_ID: "123" }));
  const logs = [];
  const log = (...args) => logs.push(args);
  for (const secret of ["", "test"]) {
    const route = createRadarRoute({ ...env, RADAR_BRIDGE_SECRET: secret }, log, () => {
      throw new Error("test");
    });
    assert.equal(await route(update), true);
  }
  assert.deepEqual(logs, [["ERROR", "Missing Radar bridge secret"], ["ERROR", "Radar unavailable"]]);
});
