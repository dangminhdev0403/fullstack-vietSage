import "server-only";

import { getBackendApiBaseUrl } from "@/core/http/backend-api-config";
import {
  recordBffErrorTelemetry as retainBffError,
  shouldIngestBffError,
  type BffErrorOrigin,
  type BffErrorTelemetryRecord,
  type BffRequestTrace,
} from "@/core/http/bff-error-telemetry";
import { REQUEST_ID_HEADER } from "@/core/http/request-id";

export { createBffTrace } from "@/core/http/bff-error-telemetry";

const MAX_INFLIGHT_BFF_REPORTS = 4;
const BFF_INGEST_TIMEOUT_MS = 1500;
let inFlightReports = 0;

async function sendBffError(record: BffErrorTelemetryRecord, token: string) {
  try {
    const { requestId, origin, operation, method, routeTemplate, status, errorCode } = record;
    const response = await fetch(`${getBackendApiBaseUrl()}/internal/ops/telemetry/bff`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Ops-Telemetry-Token": token,
      },
      body: JSON.stringify({ requestId, origin, operation, method, routeTemplate, status, errorCode }),
      signal: AbortSignal.timeout(BFF_INGEST_TIMEOUT_MS),
      redirect: "error",
    });
    await response.body?.cancel();
  } catch {
    // The sanitized local record remains available if intake is unavailable.
  } finally {
    inFlightReports -= 1;
  }
}

export function recordBffErrorTelemetry(input: Parameters<typeof retainBffError>[0]) {
  const record = retainBffError(input);
  const token = process.env.OPS_TELEMETRY_INGEST_TOKEN?.trim();
  if (token && inFlightReports < MAX_INFLIGHT_BFF_REPORTS && shouldIngestBffError(record)) {
    inFlightReports += 1;
    void sendBffError(record, token);
  }
  return record;
}

export function traceBffResponse<T extends Response>(
  response: T,
  trace: BffRequestTrace,
  origin?: BffErrorOrigin,
): T {
  response.headers.set(REQUEST_ID_HEADER, trace.requestId);
  if (!response.ok && origin) {
    recordBffErrorTelemetry({
      ...trace,
      status: response.status,
      origin,
      errorCode: origin === "bff_unhandled" ? "INTERNAL_SERVER_ERROR" : undefined,
    });
  }
  return response;
}
