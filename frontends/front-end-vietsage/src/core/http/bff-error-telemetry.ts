// @ts-expect-error Node's strip-types runner requires the explicit TypeScript extension.
import { REQUEST_ID_HEADER, formatSupportLookupCode, resolveRequestId, sanitizeRouteTemplate } from "./request-id.ts";

export type BffErrorOrigin = "bff_validation" | "bff_unhandled" | "bff_upstream";

export interface BffErrorTelemetryRecord {
  requestId: string;
  lookupCode: string | null;
  origin: BffErrorOrigin;
  operation: string;
  method: string;
  routeTemplate: string;
  status: number;
  errorCode: string;
  recordedAt: string;
}

const MAX_RETAINED_BFF_ERRORS = 100;
const retainedErrors: BffErrorTelemetryRecord[] = [];

const BFF_OPERATIONS = [
  "bff_validation",
  "create_and_check_in_stay",
  "guest_service_request",
  "hotel_ops_proxy",
  "hotel_ops_unhandled",
  "hotel_request_summary",
  "revenue_book",
  "upload_booking_media",
] as const;
const BFF_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);
const BFF_ERROR_CODES = new Set([
  "BFF_SCHEMA_UNRECOGNIZED_KEYS",
  "FORBIDDEN",
  "INTERNAL_SERVER_ERROR",
  "NOT_FOUND",
  "UNAUTHORIZED",
  "VALIDATION_ERROR",
]);

type BffOperation = (typeof BFF_OPERATIONS)[number];

export type BffRequestTrace = {
  requestId: string;
  operation: BffOperation;
  method: string;
  rawUrl: string;
};

export function createBffTrace(request: Request, operation: BffOperation): BffRequestTrace {
  return {
    requestId: resolveRequestId(request.headers),
    operation,
    method: request.method,
    rawUrl: request.url,
  };
}

export function shouldIngestBffError(record: BffErrorTelemetryRecord): boolean {
  if (record.routeTemplate === "/api/unknown" || record.method === "UNKNOWN") return false;
  return (
    (record.origin === "bff_validation" && record.status === 400 && record.errorCode === "BFF_SCHEMA_UNRECOGNIZED_KEYS") ||
    (record.origin === "bff_unhandled" && record.status === 500 && record.errorCode === "INTERNAL_SERVER_ERROR")
  );
}

/**
 * Retains sanitized BFF-originated error metadata (strictly no PII, no request body,
 * no URL query string, no tokens) and emits a non-blocking structured log entry.
 */
export function recordBffErrorTelemetry(params: {
  requestId?: string | null;
  headers?: Headers | Record<string, string | undefined> | null;
  origin: BffErrorOrigin;
  operation: string;
  method?: string;
  rawUrl?: string;
  status: number;
  errorCode?: string;
}): BffErrorTelemetryRecord {
  const requestId = params.requestId
    ? resolveRequestId({ [REQUEST_ID_HEADER]: params.requestId })
    : resolveRequestId(params.headers);

  const status = Number.isInteger(params.status) && params.status >= 400 && params.status <= 599
    ? params.status
    : 500;
  const record: BffErrorTelemetryRecord = {
    requestId,
    lookupCode: formatSupportLookupCode(requestId),
    origin: params.origin,
    operation: BFF_OPERATIONS.find((operation) => operation === params.operation) ?? "hotel_ops_proxy",
    method: params.method && BFF_METHODS.has(params.method) ? params.method : "UNKNOWN",
    routeTemplate: sanitizeRouteTemplate(params.rawUrl ?? "/api/unknown"),
    status,
    errorCode: params.errorCode && BFF_ERROR_CODES.has(params.errorCode) ? params.errorCode : `HTTP_${status}`,
    recordedAt: new Date().toISOString(),
  };

  try {
    retainedErrors.push(record);
    if (retainedErrors.length > MAX_RETAINED_BFF_ERRORS) {
      retainedErrors.splice(0, retainedErrors.length - MAX_RETAINED_BFF_ERRORS);
    }

    const logFn = record.status >= 500 ? console.error : console.warn;
    logFn("[BFF_TELEMETRY]", record);
  } catch {
    // Non-blocking guarantee: telemetry errors must never fail the primary request.
  }

  return record;
}

export function getRetainedBffErrors(): readonly BffErrorTelemetryRecord[] {
  return [...retainedErrors];
}

export function clearRetainedBffErrors(): void {
  retainedErrors.length = 0;
}
