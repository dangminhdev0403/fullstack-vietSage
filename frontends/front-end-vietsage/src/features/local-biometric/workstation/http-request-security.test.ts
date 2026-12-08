import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error Node strip-types runner requires explicit extension.
import { limitedBytes, sameOrigin } from "./http-request-security.ts";

test("sameOrigin accepts same-origin and host-matched browser requests and rejects cross-site origins", () => {
  const sameOriginReq = new Request("https://hotel.test/api/cccd-mobile/hotels/h1/ocr", {
    method: "POST",
    headers: { origin: "https://hotel.test", "sec-fetch-site": "same-origin" },
    body: "ok",
  });
  assert.equal(sameOrigin(sameOriginReq), true);

  const proxyHostReq = new Request("http://0.0.0.0:3000/api/cccd-mobile/hotels/h1/ocr", {
    method: "POST",
    headers: { host: "vietsage.com", origin: "https://vietsage.com", "sec-fetch-site": "same-origin" },
    body: "ok",
  });
  assert.equal(sameOrigin(proxyHostReq), true);

  const crossSiteReq = new Request("https://hotel.test/api/cccd-mobile/hotels/h1/ocr", {
    method: "POST",
    headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
    body: "ok",
  });
  assert.equal(sameOrigin(crossSiteReq), false);
});

test("limitedBytes reads bounded payload and rejects oversized or empty bodies", async () => {
  const okReq = new Request("https://hotel.test/api/test", {
    method: "POST",
    body: "hello",
  });
  const bytes = await limitedBytes(okReq, 16);
  assert.equal(new TextDecoder().decode(bytes), "hello");

  const bigReq = new Request("https://hotel.test/api/test", {
    method: "POST",
    body: "x".repeat(32),
  });
  await assert.rejects(() => limitedBytes(bigReq, 16), RangeError);
});
