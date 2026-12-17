import assert from "node:assert/strict";
import test from "node:test";
import type { AssignCameraRoomsPayload, ConfiguredCamera } from "./types/camera-contract";
// @ts-expect-error Node strip-types requires explicit extension.
import { getChangedCameraAssignments, getDoorwayLabel, getJournalFilterQuery, getSyncedCameras, isDoorway } from "./camera-mapping.ts";

test("door labels match persistent region IDs independently of their name or list order", () => {
  const first = "door_abc12345678901234567890123456789";
  const second = "door_fed98765432109876543210987654321";
  assert.equal(getDoorwayLabel(first), "Vùng ABC12345");
  assert.equal(getDoorwayLabel(second), "Vùng FED98765");
  assert.deepEqual([second, first].map(getDoorwayLabel), ["Vùng FED98765", "Vùng ABC12345"]);
  assert.equal(getDoorwayLabel("CAM-01"), null);
  assert.equal(getDoorwayLabel("door_abc12345"), null);
});

test("vacant alerts use the server check independently of unchecked-in history", () => {
  assert.deepEqual(getJournalFilterQuery("VACANT_ENTRY"), { vacantEntryOnly: true });
  assert.deepEqual(getJournalFilterQuery("NOT_CHECKED_IN"), { eventOccupancy: "NOT_CHECKED_IN" });
  assert.deepEqual(getJournalFilterQuery("ALL"), {});
});

test("doors on a shared camera have independent room assignments and ignore retired doors", () => {
  const doors: ConfiguredCamera[] = ["201", "202", "203"].map((number) => ({
    id: `id-${number}`,
    code: `door_${number.padStart(32, "0")}`,
    name: `Hành lang · Cửa ${number}`,
    zone: null,
    roomId: null,
    status: "ACTIVE",
    connectionStatus: number === "203" ? null : "RUNNING",
    lastSeenAt: null,
  }));
  assert.equal(isDoorway(doors[0].code), true);
  assert.equal(isDoorway("door_sanh"), false);
  const assignments = getChangedCameraAssignments(getSyncedCameras(doors), {
    "id-201": "ROOM:room-201",
    "id-202": "ROOM:room-202",
    "id-203": "ROOM:room-203",
  });
  assert.deepEqual(assignments, [
    { cameraId: "id-201", assignment: "ROOM", roomId: "room-201" },
    { cameraId: "id-202", assignment: "ROOM", roomId: "room-202" },
  ]);
});

test("getSyncedCameras hides legacy cameras where connectionStatus is null or undefined", () => {
  const mockCameras: ConfiguredCamera[] = [
    {
      id: "cam-1",
      code: "CAM-01",
      name: "Sảnh tầng 1",
      zone: null,
      roomId: null,
      status: "ACTIVE",
      connectionStatus: "RUNNING",
      lastSeenAt: "2026-11-30T00:00:00Z",
    },
    {
      id: "cam-legacy-null",
      code: "CAM-LEGACY",
      name: "Camera cũ đã ngắt kết nối",
      zone: null,
      roomId: null,
      status: "INACTIVE",
      connectionStatus: null,
      lastSeenAt: null,
    },
    {
      id: "cam-legacy-undef",
      code: "CAM-UNDEF",
      name: "Camera chưa từng đồng bộ",
      zone: null,
      roomId: null,
      status: "INACTIVE",
      connectionStatus: undefined,
      lastSeenAt: null,
    },
    {
      id: "cam-error",
      code: "CAM-ERR",
      name: "Hành lang 201",
      zone: null,
      roomId: "room-201",
      assignment: "ROOM",
      status: "ACTIVE",
      connectionStatus: "ERROR",
      lastSeenAt: "2026-11-30T01:00:00Z",
    },
    {
      id: "cam-offline",
      code: "CAM-OFF",
      name: "Cửa sau",
      zone: "Sân sau",
      roomId: null,
      assignment: "AREA",
      status: "ACTIVE",
      connectionStatus: "OFFLINE",
      lastSeenAt: "2026-11-30T01:00:00Z",
    },
  ];

  const active = getSyncedCameras(mockCameras);
  assert.equal(active.length, 3);
  assert.deepEqual(
    active.map((c) => c.id),
    ["cam-1", "cam-error", "cam-offline"],
  );
  assert.equal(active.some((c) => c.id === "cam-legacy-null"), false);
  assert.equal(active.some((c) => c.id === "cam-legacy-undef"), false);
});

test("getChangedCameraAssignments collects only modified rows and formats valid PATCH payload", () => {
  const cameras: ConfiguredCamera[] = [
    {
      id: "cam-1",
      code: "CAM-01",
      name: "Camera 101",
      zone: null,
      roomId: null,
      assignment: "UNASSIGNED",
      connectionStatus: "RUNNING",
      status: "ACTIVE",
      lastSeenAt: null,
    },
    {
      id: "cam-2",
      code: "CAM-02",
      name: "Camera 102",
      zone: null,
      roomId: "room-102",
      assignment: "ROOM",
      connectionStatus: "RUNNING",
      status: "ACTIVE",
      lastSeenAt: null,
    },
    {
      id: "cam-3",
      code: "CAM-03",
      name: "Camera Sảnh",
      zone: "Sảnh",
      roomId: null,
      assignment: "AREA",
      connectionStatus: "RUNNING",
      status: "ACTIVE",
      lastSeenAt: null,
    },
  ];

  // User edits cam-1 from UNASSIGNED -> ROOM 101, and cam-3 from AREA -> UNASSIGNED. cam-2 untouched.
  const pendingEdits = {
    "cam-1": "ROOM:room-101" as const,
    "cam-3": "UNASSIGNED" as const,
  };

  const changes = getChangedCameraAssignments(cameras, pendingEdits);
  assert.equal(changes.length, 2);

  const payload: AssignCameraRoomsPayload = { assignments: changes };
  assert.deepEqual(payload, {
    assignments: [
      { cameraId: "cam-1", assignment: "ROOM", roomId: "room-101" },
      { cameraId: "cam-3", assignment: "UNASSIGNED", roomId: null },
    ],
  });
});

test("getChangedCameraAssignments ignores pending edits that match baseline server state", () => {
  const cameras: ConfiguredCamera[] = [
    {
      id: "cam-1",
      code: "CAM-01",
      name: "Camera 101",
      zone: null,
      roomId: "room-101",
      assignment: "ROOM",
      connectionStatus: "RUNNING",
      status: "ACTIVE",
      lastSeenAt: null,
    },
  ];

  // User selected room-101 which is already the server baseline
  const pendingEdits = {
    "cam-1": "ROOM:room-101" as const,
  };

  const changes = getChangedCameraAssignments(cameras, pendingEdits);
  assert.equal(changes.length, 0);
});
