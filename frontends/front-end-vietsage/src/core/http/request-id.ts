export const REQUEST_ID_HEADER = "x-request-id";

const VALID_REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

export function isValidRequestId(value: unknown): value is string {
  return typeof value === "string" && VALID_REQUEST_ID_PATTERN.test(value.trim());
}

export function createRequestId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 12);
  return `req-${ts}-${rand}`;
}

export function readRequestIdFromHeaders(
  headers?: Headers | Record<string, string | undefined> | null,
): string | null {
  if (!headers) return null;

  if (typeof Headers !== "undefined" && headers instanceof Headers) {
    const raw = headers.get(REQUEST_ID_HEADER);
    return isValidRequestId(raw) ? raw.trim() : null;
  }

  const record = headers as Record<string, string | undefined>;
  for (const [key, value] of Object.entries(record)) {
    if (key.toLowerCase() === REQUEST_ID_HEADER && isValidRequestId(value)) {
      return value.trim();
    }
  }

  return null;
}

export function resolveRequestId(
  headers?: Headers | Record<string, string | undefined> | null,
): string {
  return readRequestIdFromHeaders(headers) ?? createRequestId();
}

export function formatSupportLookupCode(requestId?: string | null): string | null {
  if (!isValidRequestId(requestId)) return null;
  const compact = requestId.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  if (compact.length < 6) return null;
  return `VS-${compact.slice(0, 8)}`;
}

export function stripUrlQuery(rawUrl: string): string {
  if (!rawUrl) return "/";
  try {
    const parsed = new URL(rawUrl, "http://vietsage.local");
    return parsed.pathname || "/";
  } catch {
    const queryIdx = rawUrl.indexOf("?");
    const hashIdx = rawUrl.indexOf("#");
    const end =
      queryIdx >= 0 && hashIdx >= 0
        ? Math.min(queryIdx, hashIdx)
        : queryIdx >= 0
          ? queryIdx
          : hashIdx >= 0
            ? hashIdx
            : rawUrl.length;
    return rawUrl.slice(0, end) || "/";
  }
}

const ROUTE_TEMPLATES: ReadonlyArray<readonly [RegExp, string]> = [
  [/^\/api\/hotel-ops\/hotels\/[^/]+\/stays(?:\/check-in)?$/, "/api/hotel-ops/hotels/:id/stays"],
  [/^(?:\/api\/v1)?\/hotels\/[^/]+\/stays(?:\/check-in)?$/, "/hotels/:id/stays"],
  [/^(?:\/api(?:\/v1)?)?\/guest\/requests$/, "/api/guest/requests"],
  [/^\/api\/hotel-ops\/hotels\/[^/]+\/requests(?:\/summary)?$/, "/api/hotel-ops/hotels/:id/requests"],
  [/^(?:\/api\/v1)?\/hotels\/[^/]+\/requests(?:\/summary)?$/, "/hotels/:id/requests"],
  [/^\/api\/hotel-ops\/hotels\/[^/]+\/reports\/revenue-book(?:\/debt-carryover(?:\/bulk)?)?$/, "/api/hotel-ops/hotels/:id/reports/revenue-book"],
  [/^(?:\/api\/v1)?\/hotels\/[^/]+\/reports\/revenue-book(?:\/debt-carryover(?:\/bulk)?)?$/, "/hotels/:id/reports/revenue-book"],
  [/^\/api\/owner\/hotels\/[^/]+\/channel-manager\/direct-booking\/media$/, "/api/owner/hotels/:id/channel-manager/direct-booking/media"],
  [/^\/api\/admin\/hotels\/[^/]+\/channel-manager\/direct-booking\/media$/, "/api/admin/hotels/:id/channel-manager/direct-booking/media"],
  [/^(?:\/api\/v1)?\/hotels\/[^/]+\/channel-manager\/direct-booking\/media$/, "/hotels/:id/channel-manager/direct-booking/media"],
];

export function sanitizeRouteTemplate(rawUrl: string): string {
  const pathname = stripUrlQuery(rawUrl);
  return ROUTE_TEMPLATES.find(([pattern]) => pattern.test(pathname))?.[1] ?? "/api/unknown";
}
