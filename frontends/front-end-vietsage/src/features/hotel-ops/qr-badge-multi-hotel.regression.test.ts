import assert from "node:assert/strict";
import test from "node:test";

// @ts-expect-error Node's strip-types runner requires explicit .ts extensions.
import { buildWorkspaceNavigationForContext } from "../workspace/config/workspace-registry.ts";
// @ts-expect-error Node's strip-types runner requires explicit .ts extensions.
import { applyPendingRequestArrival, computePendingRequestBadgeView, createInitialPendingArrivalState } from "./utils/pending-requests-badge.ts";

test("Case #3: HOTEL_FRONTDESK keeps staff.requests badge target active when viewing another tab", () => {
  const navHotelA = buildWorkspaceNavigationForContext({
    activeRole: { code: "HOTEL_FRONTDESK" },
    permissions: ["hotel.rooms.view", "hotel.requests.view", "hotel.requests.manage"],
    hotelId: "hotel-a",
    enabledFeatures: [],
  });

  const requestsItemA = navHotelA.find((item) => item.key === "staff.requests");
  assert.ok(requestsItemA, "HOTEL_FRONTDESK must have staff.requests nav item for badge rendering");
  assert.equal(requestsItemA.href, "/hotels/hotel-a/requests");

  // Frontdesk is currently on /hotels/hotel-a/rooms (another tab), yet QR arrival updates badge immediately
  let stateA = createInitialPendingArrivalState("hotel-a");
  stateA = applyPendingRequestArrival(stateA, {
    activeHotelId: "hotel-a",
    eventHotelId: "hotel-a",
    currentUpdatedAt: 1000,
    arrival: { id: "qr-req-1", roomNumber: "201", title: "Thêm khăn tắm" },
  });

  const badgeA = computePendingRequestBadgeView({
    activeHotelId: "hotel-a",
    arrivalState: stateA,
    serverPendingCount: 0,
    queryDataUpdatedAt: 1000,
  });
  assert.equal(badgeA.pendingCount, 1);
  assert.equal(badgeA.hasFreshArrival, true);
  assert.equal(badgeA.latestArrival?.id, "qr-req-1");
});

test("Case #3: QR badge counts stay strictly isolated between two hotels", () => {
  let stateHotelA = createInitialPendingArrivalState("hotel-a");
  let stateHotelB = createInitialPendingArrivalState("hotel-b");

  // QR request arrives for Hotel A
  stateHotelA = applyPendingRequestArrival(stateHotelA, {
    activeHotelId: "hotel-a",
    eventHotelId: "hotel-a",
    currentUpdatedAt: 5000,
    arrival: { id: "qr-a-1", roomNumber: "101", title: "Nước suối" },
  });

  // Misrouted Hotel A event must be ignored by Hotel B's badge state
  stateHotelB = applyPendingRequestArrival(stateHotelB, {
    activeHotelId: "hotel-b",
    eventHotelId: "hotel-a",
    currentUpdatedAt: 5000,
    arrival: { id: "qr-a-1", roomNumber: "101", title: "Nước suối" },
  });

  const viewA = computePendingRequestBadgeView({
    activeHotelId: "hotel-a",
    arrivalState: stateHotelA,
    serverPendingCount: 1,
    queryDataUpdatedAt: 5000,
  });
  const viewB = computePendingRequestBadgeView({
    activeHotelId: "hotel-b",
    arrivalState: stateHotelB,
    serverPendingCount: 0,
    queryDataUpdatedAt: 5000,
  });

  assert.equal(viewA.pendingCount, 2);
  assert.equal(viewB.pendingCount, 0);
  assert.equal(viewB.hasFreshArrival, false);

  // Switching context to Hotel B resets Hotel A's optimistic delta
  const switchedToB = computePendingRequestBadgeView({
    activeHotelId: "hotel-b",
    arrivalState: stateHotelA,
    serverPendingCount: 0,
    queryDataUpdatedAt: 5000,
  });
  assert.equal(switchedToB.pendingCount, 0);
  assert.equal(switchedToB.hasFreshArrival, false);
});
