import assert from "node:assert/strict";
import test from "node:test";
import {
  buildScannerLoopbackUrl,
  validateChallenge,
  validateEphemeralPort,
  validateNonce,
} from "./loopback-uri.ts";

test("strict loopback URI validation and construction", () => {
  const url = buildScannerLoopbackUrl(15234, "CODE123", "NONCE_XYZ");
  assert.equal(
    url,
    "http://127.0.0.1:15234/vietsage-scanner/connect?code=CODE123&state=NONCE_XYZ",
  );

  // Validates ephemeral port range
  assert.equal(validateEphemeralPort(1024), 1024);
  assert.equal(validateEphemeralPort(65535), 65535);
  assert.equal(validateEphemeralPort("49152"), 49152);

  // Rejects invalid ports
  assert.throws(() => validateEphemeralPort(80), /Cổng loopback không hợp lệ/);
  assert.throws(() => validateEphemeralPort(1023), /Cổng loopback không hợp lệ/);
  assert.throws(() => validateEphemeralPort(65536), /Cổng loopback không hợp lệ/);
  assert.throws(() => validateEphemeralPort("invalid"), /Cổng loopback không hợp lệ/);
  assert.throws(() => validateEphemeralPort("49152#invalid"), /Cổng loopback không hợp lệ/);

  // Validates state nonce
  assert.equal(validateNonce("valid_nonce-123"), "valid_nonce-123");
  assert.throws(() => validateNonce("bad nonce with space"), /Tham số state không hợp lệ/);
  assert.throws(() => validateNonce(""), /Tham số state không hợp lệ/);

  // Validates challenge
  const validChallenge = "E9Melhoa2OwvFrGMTJguCH5rtx64ZWqiJ61Z35nyP8g";
  assert.equal(validateChallenge(validChallenge), validChallenge);
  assert.throws(() => validateChallenge("too-short"), /Tham số challenge không hợp lệ/);
  assert.throws(() => validateChallenge(validChallenge + "X"), /Tham số challenge không hợp lệ/);
  assert.throws(() => validateChallenge("invalid challenge with spaces!"), /Tham số challenge không hợp lệ/);
});
