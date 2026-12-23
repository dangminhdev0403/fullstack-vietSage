import assert from "node:assert/strict";
import test from "node:test";

// @ts-expect-error Node's strip-types runner requires explicit .ts extensions.
import { HttpError } from "./http-error.ts";
// @ts-expect-error Node's strip-types runner requires explicit .ts extensions.
import { clearRetainedBffErrors, getRetainedBffErrors, recordBffErrorTelemetry, shouldIngestBffError } from "./bff-error-telemetry.ts";
// @ts-expect-error Node's strip-types runner requires explicit .ts extensions.
import { formatSupportLookupCode, resolveRequestId, sanitizeRouteTemplate, stripUrlQuery } from "./request-id.ts";
// @ts-expect-error Node's strip-types runner requires explicit .ts extensions.
import { resolveAlertContent } from "../../libs/swal.ts";

test("reuses valid x-request-id, rejects malformed header values, and strips URL queries", () => {
  const existing = resolveRequestId(new Headers({ "x-request-id": "req-abc12345-valid" }));
  assert.equal(existing, "req-abc12345-valid");

  const sanitized = resolveRequestId({ "x-request-id": "bad\r\ninject" });
  assert.notEqual(sanitized, "bad\r\ninject");
  assert.ok(sanitized.length >= 8);

  assert.equal(
    stripUrlQuery("https://vietsage.com/api/hotel-ops/hotels/cmq2k2lm0003f2oui3ifqp808/stays?token=secret&phone=0909"),
    "/api/hotel-ops/hotels/cmq2k2lm0003f2oui3ifqp808/stays",
  );
  assert.equal(
    sanitizeRouteTemplate("/api/hotel-ops/hotels/cmq2k2lm0003f2oui3ifqp808/stays?guest=NguyenVanA"),
    "/api/hotel-ops/hotels/:id/stays",
  );
});

test("retains sanitized BFF-originated errors without query strings or PII", () => {
  clearRetainedBffErrors();
  const record = recordBffErrorTelemetry({
    requestId: "req-bff-99887766",
    origin: "bff_validation",
    operation: "create_and_check_in_stay",
    method: "POST",
    rawUrl: "https://vietsage.com/api/hotel-ops/hotels/cmq2k2lm0003f2oui3ifqp808/stays?guestPhone=0901234567",
    status: 400,
    errorCode: "BFF_SCHEMA_UNRECOGNIZED_KEYS",
  });

  assert.equal(record.requestId, "req-bff-99887766");
  assert.equal(record.lookupCode, formatSupportLookupCode("req-bff-99887766"));
  assert.equal(record.routeTemplate, "/api/hotel-ops/hotels/:id/stays");
  assert.doesNotMatch(JSON.stringify(record), /0901234567|guestPhone/);
  assert.equal(getRetainedBffErrors().length, 1);
  assert.equal(shouldIngestBffError(record), true);
  assert.equal(shouldIngestBffError({ ...record, origin: "bff_upstream" }), false);
  assert.equal(shouldIngestBffError({ ...record, errorCode: "VALIDATION_ERROR" }), false);
  assert.equal(shouldIngestBffError({ ...record, origin: "bff_unhandled", status: 500, errorCode: "INTERNAL_SERVER_ERROR" }), true);

  const unknown = recordBffErrorTelemetry({
    origin: "bff_upstream",
    operation: "PrivateCustomer",
    method: "CustomMethod",
    rawUrl: "/api/PrivateCustomer/Name%20In%20URL?phone=0901234567",
    status: 500,
    errorCode: "PrivateCustomer backend message",
  });
  assert.equal(unknown.routeTemplate, "/api/unknown");
  assert.equal(unknown.errorCode, "HTTP_500");
  assert.equal(unknown.method, "UNKNOWN");
  assert.equal(shouldIngestBffError(unknown), false);
  assert.doesNotMatch(JSON.stringify(unknown), /PrivateCustomer|Name%20In|0901234567/);
});

test("propagates x-request-id from Nginx 413/502/504 HttpError into Swal lookup code badge", () => {
  const err413 = new HttpError({
    message: "Tệp tải lên vượt quá giới hạn dung lượng cho phép.",
    status: 413,
    requestUrl: "/api/channel-manager/media",
    data: null,
    headers: new Headers({ "x-request-id": "nginx-413-trace-abcd1234" }),
  });

  assert.equal(err413.requestId, "nginx-413-trace-abcd1234");
  const alertContent = resolveAlertContent(err413, true);
  assert.ok(alertContent.html?.includes("Mã tra cứu: VS-NGINX413"));
  assert.ok(alertContent.html?.includes("text-xs"));
});
