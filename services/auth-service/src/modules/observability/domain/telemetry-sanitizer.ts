import { createHash } from "node:crypto";

const SAFE_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const SAFE_EXPRESS_ROUTE = /^(?:\/(?:[A-Za-z0-9_-]+|:[A-Za-z_][A-Za-z0-9_]*))*\/?$/;

const HOTEL_ENTITY_GROUPS = new Map([
  ["rooms", "roomId"],
  ["stays", "stayId"],
  ["reservations", "reservationId"],
  ["folios", "folioId"],
  ["requests", "requestId"],
]);

const HOTEL_COLLECTION_ACTIONS = new Set([
  "rooms/bulk",
  "rooms/priority-alerts",
  "stays/check-in",
  "reservations/bulk",
  "reservations/group",
  "reservations/confirmation-template",
  "requests/summary",
]);

function sanitizeHotelWorkflow(path: string): string | undefined {
  const match = /^(\/api\/(?:v1|hotel-ops|owner|admin))?\/hotels\/[^/]+(?=\/|$)(\/.*)?$/.exec(path);
  if (!match) return undefined;

  const prefix = (match[1] ?? "") + "/hotels/:hotelId";
  const [, group, entity, action, detail] = (match[2] ?? "").split("/");
  if (!group) return prefix;
  if (group === "channel-manager" && entity === "direct-booking" && action === "media") {
    return prefix + "/channel-manager/direct-booking/media";
  }
  if (group === "reports" && entity === "revenue-book") {
    const report = prefix + "/reports/revenue-book";
    if (action === "debt-carryover") {
      return report + "/debt-carryover" + (detail === "bulk" ? "/bulk" : "");
    }
    return action === "defer" ? report + "/defer" : report;
  }
  if (group === "billing") {
    return prefix + (entity === "checkout" ? "/billing/checkout" : "/billing");
  }
  if (
    group === "check-in" ||
    group === "checkout" ||
    group === "channel-manager" ||
    group === "kbtt"
  ) {
    return prefix + "/" + group;
  }

  const id = HOTEL_ENTITY_GROUPS.get(group);
  if (!id) return prefix;
  if (!entity) return prefix + "/" + group;

  const collectionAction = group + "/" + entity;
  if (HOTEL_COLLECTION_ACTIONS.has(collectionAction)) return prefix + "/" + collectionAction;

  const entityRoute = prefix + "/" + group + "/:" + id;
  if (group === "stays" && (action === "check-in" || action === "check-out")) {
    return entityRoute + "/" + action;
  }
  return entityRoute;
}

/**
 * Prefer the registered Express route. Without it, build a template from fixed
 * workflow segments and discard all unrecognized request path data.
 */
export function sanitizeRouteTemplate(
  rawUrl: string | undefined | null,
  matchedRoute?: unknown,
): string {
  if (matchedRoute && typeof matchedRoute === "object" && "path" in matchedRoute) {
    const path = matchedRoute.path;
    if (typeof path === "string" && path.startsWith("/") && SAFE_EXPRESS_ROUTE.test(path)) {
      return path;
    }
  }

  const path = rawUrl?.split(/[?#]/, 1)[0]?.trim().replace(/\/+$/, "") || "/";
  if (path === "/" || path === "/health" || path === "/health/ready" || path === "/api/health") {
    return path;
  }
  if (/^\/(?:api\/)?guest\/requests(?:\/|$)/.test(path)) {
    return path.startsWith("/api/") ? "/api/guest/requests" : "/guest/requests";
  }
  if (/^\/api\/v1\/channel-manager\/hotels\/[^/]+\/direct-booking\/media(?:\/|$)/.test(path)) {
    return "/api/v1/channel-manager/hotels/:hotelId/direct-booking/media";
  }
  if (/^\/(?:api\/v1\/)?channel-manager(?:\/|$)/.test(path)) {
    return path.startsWith("/api/") ? "/api/v1/channel-manager" : "/channel-manager";
  }
  if (/^\/api\/v1\/public\/booking\/reservations(?:\/|$)/.test(path)) {
    return "/api/v1/public/booking/reservations";
  }
  return sanitizeHotelWorkflow(path) ?? "/unknown";
}

export function deriveFlowKey(method: string | undefined, routeTemplate: string): string {
  const m = (method ?? "GET").toUpperCase();
  const path = routeTemplate.toLowerCase();

  if (path.includes("/direct-booking/media")) return "media.direct_booking_upload";
  if (
    path.includes("/revenue-book") &&
    (path.includes("defer") || path.includes("/debt-carryover"))
  ) {
    return "revenue_book.debt_defer";
  }
  if (path.includes("/revenue-book")) return "revenue_book.manage";
  if (path.includes("/channel-manager")) return "channel_manager.ops";
  if (path.includes("/reservations")) {
    return m === "GET" ? "booking.read" : "booking.write";
  }
  if (path.includes("/stays") || path.includes("/check-in")) return "front_desk.stay_ops";
  if (path.includes("/billing") || path.includes("/checkout") || path.includes("/folios")) {
    return "billing.checkout";
  }
  if (path.includes("/requests")) return "guest_requests.ops";
  if (path.includes("/kbtt")) return "kbtt.declaration";
  if (path.includes("/rooms")) return "property.rooms";
  return `http.${m.toLowerCase()}`;
}

export function deriveImpactLevel(
  flowKey: string,
  method: string | undefined,
): "LOW" | "MEDIUM" | "HIGH" {
  const m = (method ?? "GET").toUpperCase();
  if (
    flowKey === "billing.checkout" ||
    flowKey === "booking.write" ||
    flowKey === "front_desk.stay_ops" ||
    flowKey === "revenue_book.debt_defer" ||
    flowKey === "channel.ari_sync" ||
    flowKey === "watchdog.occupied_without_stay"
  ) {
    return "HIGH";
  }
  if (m !== "GET" && m !== "HEAD" && m !== "OPTIONS") {
    return "MEDIUM";
  }
  return "LOW";
}

export function computeIncidentFingerprint(parts: {
  releaseSha: string;
  flowKey: string;
  action: string;
  errorCode: string;
  routeTemplate: string;
  roleCode: string;
}): string {
  const canonical = [
    parts.releaseSha.trim() || "unknown",
    parts.flowKey.trim() || "unknown",
    parts.action.trim() || "unknown",
    parts.errorCode.trim() || "unknown",
    parts.routeTemplate.trim() || "/",
    parts.roleCode.trim() || "UNKNOWN",
  ].join("|");
  return createHash("sha256").update(canonical).digest("hex").slice(0, 64);
}

export function formatSupportLookupCode(requestId: string | undefined | null): string {
  if (!requestId || !SAFE_ID_PATTERN.test(requestId.trim())) {
    return "VS-UNKNOWN";
  }
  const compact = requestId.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return `VS-${compact.slice(0, 8) || "UNKNOWN"}`;
}

export interface AllowlistedHotelStructuralProfile {
  hotelId: string;
  hotelStatus?: string;
  staffScopeMode?: string;
  hasDirectBookingConfig?: boolean;
  hasChannexConnection?: boolean;
  roomCountBucket?: string;
  occupiedCount?: number;
  anomalyCount?: number;
  successCount?: number;
  failureCount?: number;
  roleCode?: string;
}

export interface AllowlistedIncidentSnapshot {
  version: 1;
  releaseSha: string;
  flowKey: string;
  roleCode: string;
  affectedHotel?: AllowlistedHotelStructuralProfile;
  comparisonHotel?: AllowlistedHotelStructuralProfile;
  entityShape?: Record<string, string | number | boolean | null>;
  watchdogCost?: {
    scannedHotels: number;
    scannedRooms: number;
    excludedTransitionalCount: number;
    queryDurationMs: number;
    budgetExhausted: boolean;
  };
}

const ALLOWED_ENTITY_SHAPE_KEYS = new Set([
  "roomStatus",
  "activeStayCount",
  "recentCheckoutWithinGrace",
  "folioStatus",
  "paymentCollect",
  "billingMode",
  "hasRoomId",
  "authzDecisionReason",
  "httpStatus",
  "postCommitAsyncFailure",
]);

function bucketRoomCount(count: number | undefined): string | undefined {
  if (typeof count !== "number" || !Number.isFinite(count) || count < 0) return undefined;
  if (count === 0) return "0";
  if (count <= 10) return "1-10";
  if (count <= 30) return "11-30";
  if (count <= 80) return "31-80";
  return "81+";
}

function sanitizeProfile(
  profile?: AllowlistedHotelStructuralProfile & { roomCount?: number },
): AllowlistedHotelStructuralProfile | undefined {
  if (!profile || typeof profile.hotelId !== "string" || !profile.hotelId.trim()) {
    return undefined;
  }
  return {
    hotelId: profile.hotelId.trim().slice(0, 64),
    ...(profile.hotelStatus ? { hotelStatus: String(profile.hotelStatus).slice(0, 24) } : {}),
    ...(profile.staffScopeMode
      ? { staffScopeMode: String(profile.staffScopeMode).slice(0, 32) }
      : {}),
    ...(typeof profile.hasDirectBookingConfig === "boolean"
      ? { hasDirectBookingConfig: profile.hasDirectBookingConfig }
      : {}),
    ...(typeof profile.hasChannexConnection === "boolean"
      ? { hasChannexConnection: profile.hasChannexConnection }
      : {}),
    ...(profile.roomCountBucket
      ? { roomCountBucket: String(profile.roomCountBucket).slice(0, 16) }
      : typeof profile.roomCount === "number"
        ? { roomCountBucket: bucketRoomCount(profile.roomCount) }
        : {}),
    ...(typeof profile.occupiedCount === "number" ? { occupiedCount: profile.occupiedCount } : {}),
    ...(typeof profile.anomalyCount === "number" ? { anomalyCount: profile.anomalyCount } : {}),
    ...(typeof profile.successCount === "number" ? { successCount: profile.successCount } : {}),
    ...(typeof profile.failureCount === "number" ? { failureCount: profile.failureCount } : {}),
    ...(profile.roleCode ? { roleCode: String(profile.roleCode).slice(0, 64) } : {}),
  };
}

/**
 * Builds a strictly allowlisted A/B snapshot. Rejects arbitrary fields, PII,
 * tokens, request bodies, and URL query strings by construction.
 */
export function buildAllowlistedSnapshot(input: {
  releaseSha: string;
  flowKey: string;
  roleCode: string;
  affectedHotel?: AllowlistedHotelStructuralProfile & { roomCount?: number };
  comparisonHotel?: AllowlistedHotelStructuralProfile & { roomCount?: number };
  entityShape?: Record<string, unknown>;
  watchdogCost?: AllowlistedIncidentSnapshot["watchdogCost"];
}): AllowlistedIncidentSnapshot {
  const safeEntityShape: Record<string, string | number | boolean | null> = {};
  if (input.entityShape && typeof input.entityShape === "object") {
    for (const [key, value] of Object.entries(input.entityShape)) {
      if (!ALLOWED_ENTITY_SHAPE_KEYS.has(key)) continue;
      if (
        typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "boolean" ||
        value === null
      ) {
        safeEntityShape[key] = typeof value === "string" ? value.slice(0, 80) : value;
      }
    }
  }

  return {
    version: 1,
    releaseSha: String(input.releaseSha || "unknown").slice(0, 64),
    flowKey: String(input.flowKey || "unknown").slice(0, 80),
    roleCode: String(input.roleCode || "UNKNOWN").slice(0, 64),
    ...(input.affectedHotel ? { affectedHotel: sanitizeProfile(input.affectedHotel) } : {}),
    ...(input.comparisonHotel ? { comparisonHotel: sanitizeProfile(input.comparisonHotel) } : {}),
    ...(Object.keys(safeEntityShape).length > 0 ? { entityShape: safeEntityShape } : {}),
    ...(input.watchdogCost ? { watchdogCost: { ...input.watchdogCost } } : {}),
  };
}
