import assert from "node:assert/strict";
import test from "node:test";
import type { AssignCameraRoomsPayload, ConfiguredCamera } from "./types/camera-contract";
// @ts-expect-error Node strip-types requires explicit extension.
import { getChangedCameraAssignments, getSyncedCameras } from "./camera-mapping.ts";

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
