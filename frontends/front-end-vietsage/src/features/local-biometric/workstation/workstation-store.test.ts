import assert from "node:assert/strict";
import test from "node:test";

// @ts-expect-error Node strip-types requires explicit extension.
import { acceptsRecognitionBodyLength, recognitionRelayAvailable, workstationAuthenticationStatus } from "./workstation-auth.ts";
// @ts-expect-error Node strip-types requires explicit extension.
import { WorkstationStore } from "./workstation-store.ts";

const result = {
  schemaVersion: 1 as const,
  transferId: "33333333-3333-4333-8333-333333333333",
  capturedAt: "2026-07-31T03:00:00.000Z",
  guest: { displayName: "Nguyễn Văn A", identityNumber: "001234567890" },
  verification: { chipAuthenticated: true, sodVerified: true },
};

test("persistent workstation polls and completes one scan command", () => {
  const store = new WorkstationStore(() => 1_000);
  const scan = store.requestScan("hotel-1", "operator-1");
  assert.equal(store.pollWorkstation("hotel-1", "station-a")?.scanRequestId, scan.scanRequestId);
  assert.equal(store.pollWorkstation("hotel-1", "station-a")?.scanRequestId, scan.scanRequestId);
  assert.equal(store.completeWorkstation("hotel-1", "station-a", scan.scanRequestId, result), true);
  assert.equal(store.pollWorkstation("hotel-1", "station-a"), null);
  const readResult = store.readScan(scan.scanRequestId, "hotel-1", "operator-1");
  assert.equal(readResult?.payload?.guest.identityNumber, "001234567890");
  assert.equal(readResult?.status, "received");
});

test("mobile capability completes its operator scan once without a workstation", () => {
  const secrets = ["mobile-capability"];
  const store = new WorkstationStore(() => 1_000, () => secrets.shift()!);
  const issued = store.requestMobileScan("hotel-1", "operator-1", 120);

  assert.equal(store.completeMobile(issued.capability, result), true);
  assert.equal(store.completeMobile(issued.capability, result), false);
  assert.equal(
    store.readScan(issued.scanRequestId, "hotel-1", "operator-1")?.payload?.guest.identityNumber,
    "001234567890",
  );
});

test("mobile capability expires at the boundary", () => {
  let now = 1_000;
  const store = new WorkstationStore(() => now, () => "mobile-capability");
  const issued = store.requestMobileScan("hotel-1", "operator-1", 120);
  now = issued.expiresAt;
  assert.equal(store.completeMobile(issued.capability, result), false);
});

test("workstations cannot claim a mobile scan session", () => {
  const secrets = ["mobile-capability"];
  const store = new WorkstationStore(() => 1_000, () => secrets.shift()!);
  const issued = store.requestMobileScan("hotel-1", "operator-1");

  assert.equal(store.pollWorkstation("hotel-1", "station-a"), null);
  assert.equal(store.completeMobile(issued.capability, result), true);
});

test("wrong hotel cannot read or complete scan", () => {
  const store = new WorkstationStore(() => 1_000);
  const scan = store.requestScan("hotel-1", "operator-1");
  assert.equal(store.readScan(scan.scanRequestId, "hotel-2", "operator-1"), null);
  assert.equal(store.pollWorkstation("hotel-1", "station-a")?.scanRequestId, scan.scanRequestId);
  assert.equal(store.completeWorkstation("hotel-2", "station-b", scan.scanRequestId, result), false);
  assert.equal(store.completeWorkstation("hotel-1", "station-a", scan.scanRequestId, result), true);
});

test("persistent workstation claim stays isolated between two workstations at one hotel", () => {
  const store = new WorkstationStore(() => 1_000);
  const scan = store.requestScan("hotel-1", "operator-1");

  assert.equal(store.pollWorkstation("hotel-1", "station-a")?.scanRequestId, scan.scanRequestId);
  assert.equal(store.pollWorkstation("hotel-1", "station-b"), null);
  assert.equal(store.completeWorkstation("hotel-1", "station-b", scan.scanRequestId, result), false);
  assert.equal(store.completeWorkstation("hotel-1", "station-a", scan.scanRequestId, result), true);
});

test("persistent scanner retries confirm the same transfer without overwriting or recreating it", () => {
  let now = 1_000;
  const store = new WorkstationStore(() => now);
  const scan = store.requestScan("hotel-1", "operator-1");
  const submit = (payload: typeof result) =>
    store.completeWorkstation("hotel-1", "station-a", scan.scanRequestId, payload);

  store.pollWorkstation("hotel-1", "station-a");
  assert.equal(submit(result), true);
  const changed = { ...result, guest: { ...result.guest, displayName: "Fixture khác" } };
  assert.equal(submit(changed), true);
  assert.equal(submit({ ...result, transferId: "44444444-4444-4444-8444-444444444444" }), false);
  assert.equal(store.readScan(scan.scanRequestId, "hotel-1", "operator-1")?.payload, result);
  assert.equal(store.acknowledgeScan(scan.scanRequestId, "hotel-1", "operator-1"), true);
  assert.equal(submit(result), true);
  assert.equal(store.readScan(scan.scanRequestId, "hotel-1", "operator-1"), null);
  now = scan.expiresAt;
  assert.equal(submit(result), false);
});

test("a busy station keeps its active task while another operator can scan after completion", () => {
  const store = new WorkstationStore(() => 1_000);
  const first = store.requestAvailableWorkstationScan("hotel-1", "operator-1");
  assert.ok(first);
  assert.equal(store.requestAvailableWorkstationScan("hotel-1", "operator-2"), null);
  assert.ok(store.requestAvailableWorkstationScan("hotel-2", "operator-2"));
  assert.equal(store.pollWorkstation("hotel-1", "station-a")?.scanRequestId, first.scanRequestId);
  assert.equal(store.completeWorkstation("hotel-1", "station-a", first.scanRequestId, result), true);
  assert.ok(store.requestAvailableWorkstationScan("hotel-1", "operator-2"));
});

test("scanner transport distinguishes access denial from an upstream outage", () => {
  assert.equal(workstationAuthenticationStatus({ status: 401 }), 401);
  assert.equal(workstationAuthenticationStatus({ status: 403 }), 403);
  assert.equal(workstationAuthenticationStatus({ status: 500 }), 503);
  assert.equal(workstationAuthenticationStatus(new TypeError("fetch failed")), 503);
});

test("expired scan is rejected", () => {
  let now = 1_000;
  const store = new WorkstationStore(() => now);
  const scan = store.requestScan("hotel-1", "operator-1", 60);
  assert.equal(store.pollWorkstation("hotel-1", "station-a")?.scanRequestId, scan.scanRequestId);
  now += 60_000;
  assert.equal(store.pollWorkstation("hotel-1", "station-a"), null);
  assert.equal(store.completeWorkstation("hotel-1", "station-a", scan.scanRequestId, result), false);
});

test("ACK deletes payload from store", () => {
  const store = new WorkstationStore(() => 1_000);
  const scan = store.requestScan("hotel-1", "operator-1");
  store.pollWorkstation("hotel-1", "station-a");
  store.completeWorkstation("hotel-1", "station-a", scan.scanRequestId, result);

  assert.ok(store.readScan(scan.scanRequestId, "hotel-1", "operator-1")?.payload);
  assert.equal(store.acknowledgeScan(scan.scanRequestId, "hotel-1", "operator-1"), true);

  const readAfterAck = store.readScan(scan.scanRequestId, "hotel-1", "operator-1");
  assert.equal(readAfterAck, null);
});

test("Discard clears payload", () => {
  const store = new WorkstationStore(() => 1_000);
  const scan = store.requestScan("hotel-1", "operator-1");
  store.pollWorkstation("hotel-1", "station-a");
  store.completeWorkstation("hotel-1", "station-a", scan.scanRequestId, result);

  assert.equal(store.discardScan(scan.scanRequestId, "hotel-1", "operator-1"), true);
  const readAfterDiscard = store.readScan(scan.scanRequestId, "hotel-1", "operator-1");
  assert.equal(readAfterDiscard, null);
});

test("ACK or discard cannot be bypassed by completing the same scan again", () => {
  const store = new WorkstationStore(() => 1_000);

  const acknowledged = store.requestScan("hotel-1", "operator-1");
  store.pollWorkstation("hotel-1", "station-a");
  assert.equal(store.completeWorkstation("hotel-1", "station-a", acknowledged.scanRequestId, result), true);
  assert.equal(store.acknowledgeScan(acknowledged.scanRequestId, "hotel-1", "operator-1"), true);
  assert.equal(
    store.completeWorkstation("hotel-1", "station-a", acknowledged.scanRequestId, {
      ...result,
      transferId: "44444444-4444-4444-8444-444444444444",
    }),
    false,
  );
  assert.equal(store.readScan(acknowledged.scanRequestId, "hotel-1", "operator-1"), null);

  const discarded = store.requestScan("hotel-1", "operator-1");
  store.pollWorkstation("hotel-1", "station-a");
  assert.equal(store.discardScan(discarded.scanRequestId, "hotel-1", "operator-1"), true);
  assert.equal(store.completeWorkstation("hotel-1", "station-a", discarded.scanRequestId, result), false);
});

test("Wrong hotel/operator cannot ACK", () => {
  const store = new WorkstationStore(() => 1_000);
  const scan = store.requestScan("hotel-1", "operator-1");
  store.pollWorkstation("hotel-1", "station-a");
  store.completeWorkstation("hotel-1", "station-a", scan.scanRequestId, result);

  assert.equal(store.acknowledgeScan(scan.scanRequestId, "hotel-2", "operator-1"), false);
  assert.equal(store.acknowledgeScan(scan.scanRequestId, "hotel-1", "operator-2"), false);
});

test("TTL cleanup removes expired entries", () => {
  let now = 1_000;
  const store = new WorkstationStore(() => now);
  store.requestScan("hotel-1", "operator-1", 60);
  store.requestMobileScan("hotel-1", "operator-1", 120);

  assert.equal(store.cleanupExpired(), 0);

  now = 100_000;
  assert.equal(store.cleanupExpired(), 1);

  now = 200_000;
  assert.equal(store.cleanupExpired(), 2);
});

test("hot reload can upgrade an existing workstation store instance", () => {
  const store = new WorkstationStore();
  Object.setPrototypeOf(store, {});
  assert.equal(typeof store.completeWorkstation, "undefined");
  Object.setPrototypeOf(store, WorkstationStore.prototype);
  assert.equal(typeof store.completeWorkstation, "function");
});

test("recognition hotel duplicate is idempotent and isolated by hotel", () => {
  const store = new WorkstationStore(() => 1_000);
  const payload = {
    providerEventId: "event-1", deviceId: "senseface-1", deviceUserId: "900000001",
    occurredAt: "2026-08-01T10:00:00.000Z", sourceTable: "ATTLOG", verifyType: "255", eventCode: "1",
    deviceIndex: "7", inOutStatus: "0",
  };
  assert.deepEqual(store.ingestRecognitionHotel("hotel-a", payload), { accepted: true, duplicate: false });
  assert.deepEqual(store.ingestRecognitionHotel("hotel-a", payload), { accepted: true, duplicate: true });
  assert.deepEqual(store.ingestRecognitionHotel("hotel-b", payload), { accepted: true, duplicate: false });
  assert.equal(store.listRecognitions("hotel-a").length, 1);
  assert.equal(store.listRecognitions("hotel-b").length, 1);
  assert.equal(store.listRecognitions("hotel-a")[0]?.hotelId, "hotel-a");
  assert.equal(store.listRecognitions("hotel-a")[0]?.deviceIndex, "7");
  assert.equal(store.listRecognitions("hotel-a")[0]?.inOutStatus, "0");
});

test("recognitions expire and public listing omits device user id", () => {
  let now = 1_000;
  const store = new WorkstationStore(() => now);
  store.ingestRecognitionHotel("hotel-a", {
    providerEventId: "event-1", deviceId: "senseface-1", deviceUserId: "900000001",
    occurredAt: "2026-08-01T10:00:00.000Z", sourceTable: "ATTLOG", verifyType: "255", eventCode: "1",
  });

  assert.equal("deviceUserId" in store.listRecognitions("hotel-a")[0]!, false);
  now += 24 * 60 * 60 * 1_000 + 1;
  assert.equal(store.listRecognitions("hotel-a").length, 0);
});

test("recognition storage is bounded", () => {
  const store = new WorkstationStore(() => 1_000);
  for (let index = 0; index <= 1_000; index++) {
    store.ingestRecognitionHotel("hotel-a", {
      providerEventId: `event-${index}`, deviceId: "senseface-1", deviceUserId: `${index}`,
      occurredAt: "2026-08-01T10:00:00.000Z", sourceTable: "ATTLOG", verifyType: "255", eventCode: "1",
    });
  }

  assert.equal(store.listRecognitions("hotel-a", 2_000).length, 1_000);
});

test("recognition body length is required and capped", () => {
  assert.equal(acceptsRecognitionBodyLength(null), false);
  assert.equal(acceptsRecognitionBodyLength("0"), false);
  assert.equal(acceptsRecognitionBodyLength("1024"), true);
  assert.equal(acceptsRecognitionBodyLength("65537"), false);
});

test("process-local recognition relay is unavailable in production", () => {
  assert.equal(recognitionRelayAvailable("production"), false);
  assert.equal(recognitionRelayAvailable("development"), true);
  assert.equal(recognitionRelayAvailable("test"), true);
});
