import assert from "node:assert/strict";
import test from "node:test";

import { toLogSafePayload, toLogSafeResponsePayload } from "./http-log-redactor.ts";

test("omits scanner authorization codes and browser restore links from HTTP payload logs", () => {
  for (const pathname of [
    "/auth/scanner/account/authorize",
    "/auth/scanner/account/web-ticket",
    "/auth/scanner/account/restore/consent",
  ]) {
    assert.equal(toLogSafeResponsePayload(pathname, { data: { code: "fixture" } }), "[redacted]");
  }

  assert.deepEqual(toLogSafeResponsePayload("/auth/me", { code: "INVALID_ROLE" }), {
    code: "INVALID_ROLE",
  });
});

test("redacts nested credential fields without hiding safe expiry metadata", () => {
  const sanitized = toLogSafePayload({
    data: {
      sessionToken: "guest-session-secret",
      RefreshToken: "refresh-secret",
      accessToken: "access-secret",
      accessTokenExpiresAt: 1_800_000_000_000,
      nested: [{ password: "password-secret", communicationKey: "bridge-secret" }],
    },
  });

  assert.deepEqual(sanitized, {
    data: {
      sessionToken: "[redacted]",
      RefreshToken: "[redacted]",
      accessToken: "[redacted]",
      accessTokenExpiresAt: 1_800_000_000_000,
      nested: [{ password: "[redacted]", communicationKey: "[redacted]" }],
    },
  });
});

test("redacts generic bearer-style token fields and cookies", () => {
  assert.deepEqual(
    toLogSafePayload({ token: "opaque", csrfToken: "csrf", cookie: "sid=secret" }),
    { token: "[redacted]", csrfToken: "[redacted]", cookie: "[redacted]" },
  );
});
