export { OpsTelemetryService } from "./application/ops-telemetry.service";
export type {
  AlertDeliveryState,
  AlertFlushReport,
  HotelSliceComparison,
  HttpOutcomeInput,
  InvariantViolationInput,
  PostCommitAsyncFailureInput,
  RecordedIncidentSummary,
} from "./application/ops-telemetry.service";
export { OpsTelegramAlertService } from "./application/ops-telegram-alert.service";
export type {
  OpsAlertPayload,
  OpsAlertSendResult,
} from "./application/ops-telegram-alert.service";
export { OccupiedRoomIntegrityWatchdogService } from "./application/occupied-room-integrity-watchdog.service";
export type {
  OccupiedWatchdogRunReport,
  WatchdogHotelFinding,
  WatchdogScopeOptions,
} from "./application/occupied-room-integrity-watchdog.service";
export {
  classifyOperationalOutcome,
  type IncidentClassification,
  type IncidentClassificationInput,
  type IncidentClassificationResult,
  type IncidentSeverity,
} from "./domain/incident-classifier";
export {
  buildAllowlistedSnapshot,
  computeIncidentFingerprint,
  deriveFlowKey,
  deriveImpactLevel,
  formatSupportLookupCode,
  sanitizeRouteTemplate,
  type AllowlistedHotelStructuralProfile,
  type AllowlistedIncidentSnapshot,
} from "./domain/telemetry-sanitizer";
