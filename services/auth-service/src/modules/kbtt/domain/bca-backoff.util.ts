import type { KbttSubmitOutcome } from "../infrastructure/kbtt-provider.client";

export const BCA_TRANSIENT_RETRY_CODES = new Set<string>([
  "429",
  "HTTP_429",
  "TOO_MANY_REQUESTS",
  "KBTT_RATE_LIMITED",
  "DELIVERY_BUSY",
  "KBTT_TEMP_DISCONNECTED",
  "KBTT_RETRY_PENDING",
  "KBTT_PROVIDER_UNAVAILABLE",
  "KBTT_UNAVAILABLE",
  "AUTHENTICATION_REQUIRED",
  "KBTT_AUTH_FAILED",
  "401",
  "403",
  "HTTP_401",
  "HTTP_403",
  "KBTT_SESSION_ENDED",
  "CONNECTION_SCOPE_CHANGED",
  "DELIVERY_PAUSED",
  "KBTT_NOT_CONFIGURED",
  "LOCAL_STATE_CHANGED",
]);

export const BCA_MANUAL_REVIEW_CODES = new Set<string>([
  "OUT_OF_DATE_WINDOW",
  "RECONCILIATION_REQUIRED",
  "KBTT_FACILITY_CONFLICT",
  "KBTT_ACTIVE_IDENTITY_CONFLICT",
  "INTERRUPTED_DELIVERY",
  "PROVIDER_TIMEOUT",
  "STAY_ALREADY_CHECKED_OUT",
  "OCCUPANT_NOT_FOUND",
]);

export interface ExponentialBackoffParams {
  attemptCount: number;
  baseDelaySeconds: number;
  maxDelaySeconds: number;
  retryAfterMs?: number;
  random?: () => number;
}

/**
 * Equal-jitter exponential backoff bounded by maxDelaySeconds while honoring
 * provider Retry-After floors when returned on HTTP 429.
 */
export function computeExponentialBackoffMs(params: ExponentialBackoffParams): number {
  const attempt = Math.max(1, Math.trunc(params.attemptCount));
  const baseMs = Math.max(5_000, Math.trunc(params.baseDelaySeconds) * 1_000);
  const maxMs = Math.max(baseMs, Math.trunc(params.maxDelaySeconds) * 1_000);
  const exponent = Math.min(20, attempt - 1);
  const exponentialCap = Math.min(maxMs, baseMs * Math.pow(2, exponent));
  const randFn = params.random ?? Math.random;
  const r = Math.min(1, Math.max(0, Number(randFn())));
  const half = exponentialCap / 2;
  const jittered = Math.round(half + r * half);
  const retryAfterFloor =
    typeof params.retryAfterMs === "number" &&
    Number.isFinite(params.retryAfterMs) &&
    params.retryAfterMs > 0
      ? Math.trunc(params.retryAfterMs)
      : 0;
  return Math.max(jittered, retryAfterFloor);
}

export type BcaClassifiedOutcome =
  | { nextStatus: "SUCCESS"; auditEvent: "SUBMITTED"; code: string }
  | {
      nextStatus: "RETRY_WAIT";
      auditEvent: "FAILED_TRANSIENT";
      code: string;
      retryAfterMs?: number;
    }
  | {
      nextStatus: "MANUAL_REVIEW";
      auditEvent: "AMBIGUOUS_HELD" | "EXPIRED_WINDOW" | "FAILED_PERMANENT";
      code: string;
      warningCode: string;
    }
  | { nextStatus: "FAILED"; auditEvent: "FAILED_PERMANENT"; code: string; warningCode: string };

export function classifyBcaSubmissionOutcome(
  outcome: KbttSubmitOutcome,
  attemptCount: number,
  maxAttempts: number,
): BcaClassifiedOutcome {
  const code = (outcome.code || "UNKNOWN").trim().slice(0, 64);

  if (outcome.outcome === "SUCCESS") {
    return { nextStatus: "SUCCESS", auditEvent: "SUBMITTED", code };
  }

  // Never automatically retry ambiguous calls (HTTP 5xx, timeout, network drop).
  if (outcome.outcome === "AMBIGUOUS") {
    return {
      nextStatus: "MANUAL_REVIEW",
      auditEvent: "AMBIGUOUS_HELD",
      code,
      warningCode: "RECONCILIATION_REQUIRED",
    };
  }

  if (code === "OUT_OF_DATE_WINDOW") {
    return {
      nextStatus: "MANUAL_REVIEW",
      auditEvent: "EXPIRED_WINDOW",
      code,
      warningCode: "OUT_OF_DATE_WINDOW",
    };
  }

  if (BCA_MANUAL_REVIEW_CODES.has(code)) {
    return {
      nextStatus: "MANUAL_REVIEW",
      auditEvent: "AMBIGUOUS_HELD",
      code,
      warningCode: code,
    };
  }

  if (BCA_TRANSIENT_RETRY_CODES.has(code)) {
    if (attemptCount >= maxAttempts) {
      return {
        nextStatus: "MANUAL_REVIEW",
        auditEvent: "FAILED_PERMANENT",
        code,
        warningCode: "MAX_RETRIES_EXCEEDED",
      };
    }
    return {
      nextStatus: "RETRY_WAIT",
      auditEvent: "FAILED_TRANSIENT",
      code,
      retryAfterMs: outcome.retryAfterMs,
    };
  }

  return {
    nextStatus: "FAILED",
    auditEvent: "FAILED_PERMANENT",
    code,
    warningCode: code === "LOCAL_VALIDATION" ? "NEEDS_CORRECTION" : "PROVIDER_REJECTED",
  };
}
