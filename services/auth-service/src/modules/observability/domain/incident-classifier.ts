export type IncidentClassification =
  | "EXPECTED_DENIAL"
  | "EXPECTED_BUSINESS"
  | "APP_CONFIG_DEFECT"
  | "SYSTEM_FAILURE"
  | "POST_COMMIT_ASYNC_FAILURE"
  | "INVARIANT_VIOLATION";

export type IncidentSeverity = "P0" | "P1" | "P2";

export interface IncidentClassificationInput {
  httpStatus?: number | null;
  errorCode: string;
  action: string;
  impact: "LOW" | "MEDIUM" | "HIGH";
  /**
   * Authoritative server-side authorization decision reason from AuthorizationGuard.
   * Browser surface/route headers are intentionally excluded and never used as authz proof.
   */
  authzDecisionReason?: string | null;
  isPostCommitAsyncFailure?: boolean;
  isInvariantViolation?: boolean;
  isBffSchemaDefect?: boolean;
  windowFailureCount?: number;
  affectedHotelCount?: number;
}

export interface IncidentClassificationResult {
  classification: IncidentClassification;
  severity: IncidentSeverity;
  alertable: boolean;
  statsOnly: boolean;
}

const EXPECTED_AUTHZ_REASONS = new Set([
  "insufficient_business_permission",
  "mismatched_active_role",
  "unauthenticated",
  "active_role_missing",
]);

const SERVER_CONFIG_AUTHZ_REASONS = new Set([
  "business_permission_metadata_missing",
  "active_role_not_found",
]);

const CRITICAL_DB_ERROR_CODES = new Set([
  "PRISMA_CLIENT_INITIALIZATION_ERROR",
  "PRISMA_AUTHENTICATION_FAILED",
]);

/**
 * Classifies server-side operational outcomes strictly from server conditions,
 * action, and impact.
 *
 * Key invariants:
 * - Expected 403 / 404 / 409 are stats-only (not alertable).
 * - A single isolated 5xx is NOT blindly P0; it starts at P1 unless high-impact
 *   repeated failures, multi-hotel blast radius, or DB init/auth outage occur.
 * - Browser surface/route hints are never accepted as authorization defect proof.
 */
export function classifyOperationalOutcome(
  input: IncidentClassificationInput,
): IncidentClassificationResult {
  const status = input.httpStatus ?? null;
  const code = (input.errorCode || "UNKNOWN").toUpperCase();
  const count = Math.max(1, input.windowFailureCount ?? 1);
  const hotelCount = Math.max(1, input.affectedHotelCount ?? 1);

  if (input.isPostCommitAsyncFailure) {
    return {
      classification: "POST_COMMIT_ASYNC_FAILURE",
      severity: "P0",
      alertable: true,
      statsOnly: false,
    };
  }

  if (input.isInvariantViolation) {
    const severe = count >= 3 || hotelCount >= 2;
    return {
      classification: "INVARIANT_VIOLATION",
      severity: severe ? "P0" : "P1",
      alertable: true,
      statsOnly: false,
    };
  }

  if (input.isBffSchemaDefect || code === "BFF_SCHEMA_UNRECOGNIZED_KEYS") {
    return {
      classification: "APP_CONFIG_DEFECT",
      severity: "P1",
      alertable: true,
      statsOnly: false,
    };
  }

  if (status === 403) {
    if (input.authzDecisionReason && SERVER_CONFIG_AUTHZ_REASONS.has(input.authzDecisionReason)) {
      return {
        classification: "APP_CONFIG_DEFECT",
        severity: "P1",
        alertable: true,
        statsOnly: false,
      };
    }

    if (!input.authzDecisionReason || EXPECTED_AUTHZ_REASONS.has(input.authzDecisionReason)) {
      return {
        classification: "EXPECTED_DENIAL",
        severity: "P2",
        alertable: false,
        statsOnly: true,
      };
    }
  }

  if (status === 401 || status === 404 || status === 409 || status === 429) {
    return {
      classification: "EXPECTED_BUSINESS",
      severity: "P2",
      alertable: false,
      statsOnly: true,
    };
  }

  if (status === 400) {
    if (code === "PRISMA_CLIENT_VALIDATION_ERROR" || code === "PRISMA_NULL_CONSTRAINT_VIOLATION") {
      return {
        classification: "APP_CONFIG_DEFECT",
        severity: "P1",
        alertable: true,
        statsOnly: false,
      };
    }

    return {
      classification: "EXPECTED_BUSINESS",
      severity: "P2",
      alertable: false,
      statsOnly: true,
    };
  }

  if (status !== null && status >= 500) {
    const isP0 =
      CRITICAL_DB_ERROR_CODES.has(code) ||
      (input.impact === "HIGH" && (count >= 3 || hotelCount >= 2)) ||
      count >= 5;

    return {
      classification: "SYSTEM_FAILURE",
      severity: isP0 ? "P0" : "P1",
      alertable: true,
      statsOnly: false,
    };
  }

  return {
    classification: "EXPECTED_BUSINESS",
    severity: "P2",
    alertable: false,
    statsOnly: true,
  };
}
