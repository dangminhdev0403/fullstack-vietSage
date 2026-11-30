import test from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node strip-types requires explicit extension.
import { DEV_CAMERA_STATION_PORT, PRODUCTION_CAMERA_STATION_PORT, fetchCameraEventPhotoFromStation, resolveCameraStationLoopbackUrl } from "./camera-photo.ts";

test("resolveCameraStationLoopbackUrl defaults to port 8765 in production", () => {
  const url = resolveCameraStationLoopbackUrl(undefined, { isDev: false });
  assert.equal(url, `http://127.0.0.1:${PRODUCTION_CAMERA_STATION_PORT}/api/camera/event-photo`);
});

test("resolveCameraStationLoopbackUrl defaults to port 18765 in dev / vietsage.localhost", () => {
  const url = resolveCameraStationLoopbackUrl(undefined, { isDev: true });
  assert.equal(url, `http://127.0.0.1:${DEV_CAMERA_STATION_PORT}/api/camera/event-photo`);
});

test("resolveCameraStationLoopbackUrl handles custom valid port", () => {
  const url = resolveCameraStationLoopbackUrl(9999);
  assert.equal(url, "http://127.0.0.1:9999/api/camera/event-photo");
});

test("resolveCameraStationLoopbackUrl ignores invalid ports and falls back to default", () => {
  const urlSmall = resolveCameraStationLoopbackUrl(80, { isDev: false });
  assert.equal(urlSmall, `http://127.0.0.1:${PRODUCTION_CAMERA_STATION_PORT}/api/camera/event-photo`);

  const urlBig = resolveCameraStationLoopbackUrl(70000, { isDev: false });
  assert.equal(urlBig, `http://127.0.0.1:${PRODUCTION_CAMERA_STATION_PORT}/api/camera/event-photo`);
});

test("fetchCameraEventPhotoFromStation returns SUCCESS and creates objectUrl on 200 JPEG response", async () => {
  const fakeBlob = new Blob(["fake-jpeg-bytes"], { type: "image/jpeg" });
  const createdBlobs: Blob[] = [];
  const originalCreateObjectURL = URL.createObjectURL;
  URL.createObjectURL = (blob: Blob) => {
    createdBlobs.push(blob);
    return "blob:http://localhost/mock-uuid";
  };

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    assert.equal(input, `http://127.0.0.1:${PRODUCTION_CAMERA_STATION_PORT}/api/camera/event-photo`);
    assert.equal(init?.method, "POST");
    assert.equal(init?.cache, "no-store");
    assert.equal((init as { targetAddressSpace?: string })?.targetAddressSpace, "loopback");
    const parsedBody = JSON.parse(String(init?.body));
    assert.equal(parsedBody.ticket, "mock-ticket-123");

    return new Response(fakeBlob, {
      status: 200,
      headers: { "Content-Type": "image/jpeg" },
    });
  };

  try {
    const result = await fetchCameraEventPhotoFromStation("mock-ticket-123", { isDev: false });
    assert.equal(result.status, "SUCCESS");
    if (result.status === "SUCCESS") {
      assert.equal(result.objectUrl, "blob:http://localhost/mock-uuid");
      assert.equal(createdBlobs.length, 1);
      assert.equal(createdBlobs[0]?.size, fakeBlob.size);
    }
  } finally {
    globalThis.fetch = originalFetch;
    URL.createObjectURL = originalCreateObjectURL;
  }
});

test("fetchCameraEventPhotoFromStation connects to port 18765 when isDev is true", async () => {
  const fakeBlob = new Blob(["dev-jpeg-bytes"], { type: "image/jpeg" });
  const originalFetch = globalThis.fetch;
  let requestedUrl = "";
  globalThis.fetch = async (input) => {
    requestedUrl = String(input);
    return new Response(fakeBlob, {
      status: 200,
      headers: { "Content-Type": "image/jpeg" },
    });
  };

  try {
    const result = await fetchCameraEventPhotoFromStation("mock-ticket-dev", { isDev: true });
    assert.equal(result.status, "SUCCESS");
    assert.equal(requestedUrl, `http://127.0.0.1:${DEV_CAMERA_STATION_PORT}/api/camera/event-photo`);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("fetchCameraEventPhotoFromStation returns NOT_FOUND on 404 response", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    return new Response(JSON.stringify({ error: "Image not found" }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  };

  try {
    const result = await fetchCameraEventPhotoFromStation("ticket-missing");
    assert.equal(result.status, "NOT_FOUND");
    assert.match(result.message, /Không tìm thấy ảnh/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("fetchCameraEventPhotoFromStation returns DENIED on 401 or 403 response", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    return new Response(JSON.stringify({ error: "Ticket expired" }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    });
  };

  try {
    const result = await fetchCameraEventPhotoFromStation("ticket-expired");
    assert.equal(result.status, "DENIED");
    assert.match(result.message, /Từ chối quyền truy cập/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("fetchCameraEventPhotoFromStation returns STATION_UNREACHABLE on network error", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new TypeError("fetch failed: ECONNREFUSED 127.0.0.1:8765");
  };

  try {
    const result = await fetchCameraEventPhotoFromStation("ticket-unreachable");
    assert.equal(result.status, "STATION_UNREACHABLE");
    assert.match(result.message, /Không thể kết nối đến Trạm lễ tân/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
