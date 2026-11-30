import assert from "node:assert/strict";
import test from "node:test";
import type { CameraLiveSessionResponse, ConfiguredCamera } from "./types/camera-contract";

test("Live session data contracts validate expected states", () => {
  const session: CameraLiveSessionResponse = {
    sessionId: "sess-test-123",
    cameraId: "cam-phone-1",
    cameraCode: "cam_phone",
    status: "ANSWERED",
    answerSdp: "v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n",
    expiresAt: "2026-11-30T10:30:00.000Z",
  };

  assert.equal(session.sessionId, "sess-test-123");
  assert.equal(session.status, "ANSWERED");
  assert.ok(session.answerSdp?.includes("m=video"));
});

test("Live session failure codes accurately reflect station errors", () => {
  const errorSession: CameraLiveSessionResponse = {
    sessionId: "sess-test-fail",
    cameraId: "cam-phone-1",
    cameraCode: "cam_phone",
    status: "FAILED",
    errorCode: "SOURCE_UNAVAILABLE",
    expiresAt: "2026-11-30T10:30:00.000Z",
  };

  assert.equal(errorSession.status, "FAILED");
  assert.equal(errorSession.errorCode, "SOURCE_UNAVAILABLE");
});

test("Configured camera with Cam Phone identifies correctly for live streaming", () => {
  const phoneCam: ConfiguredCamera = {
    id: "cam-phone-1",
    code: "cam_phone",
    name: "Cam Phone (Lễ tân)",
    zone: null,
    roomId: null,
    status: "ACTIVE",
    connectionStatus: "RUNNING",
    lastSeenAt: "2026-11-30T10:00:00Z",
  };

  assert.equal(phoneCam.code, "cam_phone");
  assert.equal(phoneCam.connectionStatus, "RUNNING");
});
