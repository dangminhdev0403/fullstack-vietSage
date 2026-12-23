import { randomUUID } from "node:crypto";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { Prisma } from "@prisma/client";
import { loadAppConfig } from "../../../common/config/env.config";
import { AppLogger } from "../../../common/logging/app-logger.service";
import { RequestContext } from "../../../common/logging/request-context";
import { PrismaService } from "../../../prisma/prisma.service";
import {
  classifyOperationalOutcome,
  type IncidentClassification,
  type IncidentSeverity,
} from "../domain/incident-classifier";
import {
  buildAllowlistedSnapshot,
  computeIncidentFingerprint,
  deriveFlowKey,
  deriveImpactLevel,
  sanitizeRouteTemplate,
  type AllowlistedHotelStructuralProfile,
  type AllowlistedIncidentSnapshot,
} from "../domain/telemetry-sanitizer";
import type { NginxIngressEvent } from "../domain/schemas/nginx-ingress.schema";
import { OpsTelegramAlertService } from "./ops-telegram-alert.service";

const ROLLUP_BUCKET_MS = 15 * 60_000;
const CLUSTER_WINDOW_MS = 15 * 60_000;
const ROLLUP_TTL_MS = 7 * 24 * 60 * 60_000;
const INCIDENT_TTL_MS = 30 * 24 * 60 * 60_000;
const INGRESS_RECEIPT_TTL_MS = 24 * 60 * 60_000;
const MAX_AFFECTED_HOTELS = 50;
const ALERT_UPDATE_THRESHOLDS = new Set([3, 5, 10, 25, 50, 100]);
const DEFAULT_MAX_DELIVERY_ATTEMPTS = 5;
const DEFAULT_RETRY_BASE_MS = 15_000;
const DEFAULT_RETRY_MAX_MS = 5 * 60_000;
const DEFAULT_CLAIM_LEASE_MS = 60_000;
const DEFAULT_FLUSH_BATCH_SIZE = 10;

export type AlertDeliveryState = "PENDING" | "SENDING" | "SENT" | "DEAD_LETTER";

export interface HttpOutcomeInput {
  requestId?: string;
  method?: string;
  url?: string;
  statusCode: number;
  errorCode?: string;
  action?: string;
  hotelId?: string;
  roleCode?: string;
  releaseSha?: string;
  authzDecisionReason?: string;
  isBffSchemaDefect?: boolean;
  now?: Date;
}

export interface PostCommitAsyncFailureInput {
  requestId: string;
  hotelId: string;
  flowKey: string;
  action: string;
  errorCode: string;
  releaseSha?: string;
  roleCode?: string;
  now?: Date;
}

export interface InvariantViolationInput {
  flowKey: string;
  action: string;
  errorCode: string;
  hotelId: string;
  anomalyCount: number;
  requestId: string;
  releaseSha?: string;
  affectedProfile?: AllowlistedHotelStructuralProfile & { roomCount?: number };
  comparisonProfile?: AllowlistedHotelStructuralProfile & { roomCount?: number };
  entityShape?: Record<string, unknown>;
  watchdogCost?: AllowlistedIncidentSnapshot["watchdogCost"];
  now?: Date;
}

export interface HotelSliceComparison {
  releaseSha: string;
  flowKey: string;
  roleCode: string;
  affectedHotel: { hotelId: string; successCount: number; failureCount: number };
  comparisonHotel: { hotelId: string; successCount: number; failureCount: number } | null;
}

export interface RecordedIncidentSummary {
  id: string;
  fingerprint: string;
  severity: IncidentSeverity;
  classification: IncidentClassification;
  occurrenceCount: number;
  alertDelivered: boolean;
  alertDeliveryState: AlertDeliveryState;
  telegramMessageId?: string | null;
}

export interface AlertFlushReport {
  scanned: number;
  delivered: number;
  rescheduled: number;
  deadLettered: number;
  skippedOverlap: boolean;
}

interface OpsIncidentClusterRow {
  id: string;
  fingerprint: string;
  status: string;
  severity: string;
  classification: string;
  flowKey: string;
  action: string;
  routeTemplate: string;
  errorCode: string;
  httpStatus: number | null;
  releaseSha: string;
  roleCode: string;
  primaryHotelId: string | null;
  affectedHotelIds: unknown;
  sampleRequestId: string;
  occurrenceCount: number;
  windowStartedAt: Date;
  firstSeenAt: Date;
  lastSeenAt: Date;
  snapshotJson: unknown;
  telegramChatId: string | null;
  telegramMessageId: string | null;
  lastAlertedAt: Date | null;
  alertedCount: number;
  alertDeliveryState: string;
  alertRevision: number;
  alertDeliveredRevision: number;
  alertAttemptCount: number;
  alertNextRetryAt: Date | null;
  alertClaimedAt: Date | null;
  alertClaimToken: string | null;
  alertLastError: string | null;
  mutedUntil: Date | null;
  expiresAt: Date;
}

function floorToBucket(date: Date): Date {
  const floored = Math.floor(date.getTime() / ROLLUP_BUCKET_MS) * ROLLUP_BUCKET_MS;
  return new Date(floored);
}

function parseHotelIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.length > 0);
}

function shouldNotifyThreshold(occurrenceCount: number): boolean {
  if (ALERT_UPDATE_THRESHOLDS.has(occurrenceCount)) return true;
  return occurrenceCount > 100 && occurrenceCount % 100 === 0;
}

function parseSnapshot(value: unknown): AllowlistedIncidentSnapshot | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as AllowlistedIncidentSnapshot;
}

function toAlertDeliveryState(value: string): AlertDeliveryState {
  if (value === "SENDING" || value === "SENT" || value === "DEAD_LETTER") {
    return value;
  }
  return "PENDING";
}

function sanitizeAlertError(reason: string | undefined): string {
  const raw = String(reason || "delivery_failed")
    .replace(/https?:\/\/\S+/gi, "[url]")
    .replace(/bot\d+:[A-Za-z0-9_-]+/gi, "[bot]")
    .trim();
  return (raw || "delivery_failed").slice(0, 160);
}

export const OPS_TELEMETRY_OPTIONS = Symbol("OPS_TELEMETRY_OPTIONS");

export interface OpsTelemetryOptions {
  enabled?: boolean;
  releaseSha?: string;
  maxDeliveryAttempts?: number;
  retryBaseMs?: number;
  retryMaxMs?: number;
  claimLeaseMs?: number;
  flushBatchSize?: number;
}

@Injectable()
export class OpsTelemetryService {
  private readonly enabled: boolean;
  private readonly defaultReleaseSha: string;
  private readonly maxDeliveryAttempts: number;
  private readonly retryBaseMs: number;
  private readonly retryMaxMs: number;
  private readonly claimLeaseMs: number;
  private readonly flushBatchSize: number;
  private flushingAlerts = false;

  constructor(
    @Optional() private readonly prisma?: PrismaService,
    @Optional() private readonly alertService?: OpsTelegramAlertService,
    @Optional() private readonly logger: AppLogger = new AppLogger(),
    @Optional() @Inject(OPS_TELEMETRY_OPTIONS) options?: OpsTelemetryOptions,
  ) {
    const config = options ? null : loadAppConfig();
    this.enabled = options?.enabled ?? config?.opsAlert.telemetryEnabled ?? false;
    this.defaultReleaseSha = options?.releaseSha ?? config?.opsAlert.releaseSha ?? "local-dev";
    this.maxDeliveryAttempts = Math.max(
      1,
      options?.maxDeliveryAttempts ?? DEFAULT_MAX_DELIVERY_ATTEMPTS,
    );
    this.retryBaseMs = Math.max(0, options?.retryBaseMs ?? DEFAULT_RETRY_BASE_MS);
    this.retryMaxMs = Math.max(this.retryBaseMs, options?.retryMaxMs ?? DEFAULT_RETRY_MAX_MS);
    this.claimLeaseMs = Math.max(1_000, options?.claimLeaseMs ?? DEFAULT_CLAIM_LEASE_MS);
    this.flushBatchSize = Math.max(1, options?.flushBatchSize ?? DEFAULT_FLUSH_BATCH_SIZE);
  }

  /**
   * Independent periodic scanner that retries due PENDING alerts and reclaims
   * stale SENDING leases after runner crashes/restarts without waiting for new requests.
   */
  @Cron("0 15 * * * *", { waitForCompletion: true })
  async pruneExpiredTelemetry(now: Date = new Date()): Promise<void> {
    if (!this.enabled || !this.prisma) return;
    try {
      await this.prisma.$executeRaw(Prisma.sql`
        DELETE FROM "OpsTelemetryRollup" WHERE "id" IN (
          SELECT "id" FROM "OpsTelemetryRollup"
          WHERE "expiresAt" <= ${now}
          ORDER BY "expiresAt" LIMIT 500 FOR UPDATE SKIP LOCKED
        )
      `);
      await this.prisma.$executeRaw(Prisma.sql`
        DELETE FROM "OpsNginxIngressReceipt" WHERE "id" IN (
          SELECT "id" FROM "OpsNginxIngressReceipt"
          WHERE "expiresAt" <= ${now}
          ORDER BY "expiresAt" LIMIT 500 FOR UPDATE SKIP LOCKED
        )
      `);
      await this.prisma.$executeRaw(Prisma.sql`
        DELETE FROM "OpsIncidentCluster" WHERE "id" IN (
          SELECT "id" FROM "OpsIncidentCluster"
          WHERE "expiresAt" <= ${now} AND "alertDeliveryState" <> 'SENDING'
          ORDER BY "expiresAt" LIMIT 500 FOR UPDATE SKIP LOCKED
        )
      `);
    } catch (error: unknown) {
      this.logger.warn("Ops telemetry retention cleanup failed", {
        module: "observability",
        operation: "pruneExpiredTelemetry",
        event: "OPS_TELEMETRY_RETENTION_FAILED",
        reason: error instanceof Error ? error.name : "unknown",
      });
    }
  }

  @Cron("*/30 * * * * *")
  async runScheduledAlertFlush(): Promise<void> {
    if (!this.enabled || !this.alertService?.isConfigured()) return;
    try {
      await this.flushPendingAlerts();
    } catch (error) {
      this.logger.warn("Scheduled ops alert flush failed non-blocking", {
        module: "observability",
        service: "OpsTelemetryService",
        operation: "runScheduledAlertFlush",
        event: "OPS_ALERT_FLUSH_FAILED",
        reason: error instanceof Error ? error.name : "unknown",
      });
    }
  }

  async flushPendingAlerts(now: Date = new Date()): Promise<AlertFlushReport> {
    if (!this.enabled || !this.prisma || !this.alertService?.isConfigured()) {
      return {
        scanned: 0,
        delivered: 0,
        rescheduled: 0,
        deadLettered: 0,
        skippedOverlap: false,
      };
    }

    if (this.flushingAlerts) {
      return {
        scanned: 0,
        delivered: 0,
        rescheduled: 0,
        deadLettered: 0,
        skippedOverlap: true,
      };
    }

    this.flushingAlerts = true;
    try {
      const leaseExpiredBefore = new Date(now.getTime() - this.claimLeaseMs);
      const candidates = await this.prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id"
        FROM "OpsIncidentCluster"
        WHERE NOT (
          "status" = 'MUTED'
          AND "mutedUntil" IS NOT NULL
          AND "mutedUntil" > ${now}
        )
        AND (
          (
            "alertDeliveryState" = 'PENDING'
            AND ("alertNextRetryAt" IS NULL OR "alertNextRetryAt" <= ${now})
          )
          OR (
            "alertDeliveryState" = 'SENDING'
            AND ("alertClaimedAt" IS NULL OR "alertClaimedAt" <= ${leaseExpiredBefore})
          )
        )
        ORDER BY "lastSeenAt" ASC
        LIMIT ${this.flushBatchSize}
      `);

      let delivered = 0;
      let rescheduled = 0;
      let deadLettered = 0;

      for (const candidate of candidates) {
        const result = await this.claimAndDeliverIncident(candidate.id, now);
        if (!result.claimed) continue;
        if (result.delivered) delivered += 1;
        else if (result.finalState === "DEAD_LETTER") deadLettered += 1;
        else rescheduled += 1;
      }

      return {
        scanned: candidates.length,
        delivered,
        rescheduled,
        deadLettered,
        skippedOverlap: false,
      };
    } finally {
      this.flushingAlerts = false;
    }
  }

  /**
   * Fire-and-forget wrapper so primary request handling is never blocked or broken
   * by telemetry database or Telegram failures.
   */
  recordHttpOutcomeNonBlocking(input: HttpOutcomeInput): void {
    if (!this.enabled) return;
    void this.recordHttpOutcome(input).catch((error: unknown) => {
      this.logger.warn("Non-blocking ops HTTP telemetry failed", {
        module: "observability",
        service: "OpsTelemetryService",
        operation: "recordHttpOutcome",
        event: "OPS_TELEMETRY_WRITE_FAILED",
        reason: error instanceof Error ? error.name : "unknown",
      });
    });
  }

  async recordHttpOutcome(input: HttpOutcomeInput): Promise<RecordedIncidentSummary | null> {
    if (!this.enabled || !this.prisma) return null;

    const ctx = RequestContext.get();
    const now = input.now ?? new Date();
    const routeTemplate = sanitizeRouteTemplate(input.url ?? ctx?.url ?? "/");
    const flowKey = ctx?.flowKey ?? deriveFlowKey(input.method ?? ctx?.method, routeTemplate);
    const action = (input.action ?? ctx?.action ?? `${input.method ?? "HTTP"}:${routeTemplate}`)
      .trim()
      .slice(0, 80);
    const hotelId = (input.hotelId ?? ctx?.hotelId ?? "global").slice(0, 64);
    const roleCode = (input.roleCode ?? ctx?.roleCode ?? "UNKNOWN").slice(0, 64);
    const releaseSha = (input.releaseSha ?? ctx?.releaseSha ?? this.defaultReleaseSha).slice(0, 64);
    const requestId = (input.requestId ?? ctx?.requestId ?? "n/a").slice(0, 128);
    const impact = ctx?.impact ?? deriveImpactLevel(flowKey, input.method ?? ctx?.method);

    const isSuccess = input.statusCode >= 200 && input.statusCode < 400;
    const isServer5xx = input.statusCode >= 500;
    const errorCode = (input.errorCode ?? `HTTP_${input.statusCode}`).slice(0, 80);
    const authzDecisionReason = input.authzDecisionReason ?? ctx?.authzDecisionReason ?? null;

    const initialClass = classifyOperationalOutcome({
      httpStatus: input.statusCode,
      errorCode,
      action,
      impact,
      authzDecisionReason,
      isBffSchemaDefect: input.isBffSchemaDefect,
      windowFailureCount: 1,
      affectedHotelCount: 1,
    });

    const isExpected4xx =
      input.statusCode >= 400 && input.statusCode < 500 && initialClass.statsOnly;
    await this.incrementRollup({
      now,
      releaseSha,
      flowKey,
      roleCode,
      hotelId,
      successDelta: isSuccess ? 1 : 0,
      failureDelta: isSuccess ? 0 : 1,
      expected4xxDelta: isExpected4xx ? 1 : 0,
      server5xxDelta: isServer5xx ? 1 : 0,
    });

    if (isSuccess || !initialClass.alertable) {
      return null;
    }

    return this.upsertAndMaybeAlert({
      now,
      releaseSha,
      flowKey,
      action,
      routeTemplate,
      errorCode,
      httpStatus: input.statusCode,
      roleCode,
      hotelId: hotelId === "global" ? null : hotelId,
      requestId,
      impact,
      authzDecisionReason,
      isBffSchemaDefect: input.isBffSchemaDefect,
      entityShape: {
        httpStatus: input.statusCode,
        ...(authzDecisionReason ? { authzDecisionReason } : {}),
      },
    });
  }

  async recordNginxIngress(event: NginxIngressEvent): Promise<void> {
    if (!this.enabled || !this.prisma) throw new Error("Ops telemetry unavailable");
    await this.upsertAndMaybeAlert({
      now: new Date(),
      releaseSha: this.defaultReleaseSha,
      flowKey: "nginx.ingress",
      action: "nginx.proxy",
      routeTemplate: event.routeTemplate,
      errorCode: event.status === 504 ? "NGINX_UPSTREAM_TIMEOUT" : "NGINX_BAD_GATEWAY",
      httpStatus: event.status,
      roleCode: "SYSTEM_INGRESS",
      hotelId: null,
      requestId: event.requestId,
      impact: "HIGH",
      ingressEventId: event.eventId,
    });
  }

  async recordPostCommitAsyncFailure(
    input: PostCommitAsyncFailureInput,
  ): Promise<RecordedIncidentSummary | null> {
    if (!this.enabled || !this.prisma) return null;
    const now = input.now ?? new Date();
    const releaseSha = (input.releaseSha ?? this.defaultReleaseSha).slice(0, 64);
    const roleCode = (input.roleCode ?? "SYSTEM_ASYNC").slice(0, 64);

    await this.incrementRollup({
      now,
      releaseSha,
      flowKey: input.flowKey,
      roleCode,
      hotelId: input.hotelId,
      successDelta: 0,
      failureDelta: 1,
      expected4xxDelta: 0,
      server5xxDelta: 1,
    });

    return this.upsertAndMaybeAlert({
      now,
      releaseSha,
      flowKey: input.flowKey,
      action: input.action,
      routeTemplate: `/async/${input.flowKey}`,
      errorCode: input.errorCode,
      httpStatus: null,
      roleCode,
      hotelId: input.hotelId,
      requestId: input.requestId,
      impact: "HIGH",
      isPostCommitAsyncFailure: true,
      entityShape: { postCommitAsyncFailure: true },
    });
  }

  async recordInvariantViolation(
    input: InvariantViolationInput,
  ): Promise<RecordedIncidentSummary | null> {
    if (!this.enabled || !this.prisma) return null;
    const now = input.now ?? new Date();
    const releaseSha = (input.releaseSha ?? this.defaultReleaseSha).slice(0, 64);
    const roleCode = "WATCHDOG_READONLY";

    const snapshot = buildAllowlistedSnapshot({
      releaseSha,
      flowKey: input.flowKey,
      roleCode,
      affectedHotel: input.affectedProfile ?? {
        hotelId: input.hotelId,
        anomalyCount: input.anomalyCount,
      },
      comparisonHotel: input.comparisonProfile,
      entityShape: input.entityShape,
      watchdogCost: input.watchdogCost,
    });

    return this.upsertAndMaybeAlert({
      now,
      releaseSha,
      flowKey: input.flowKey,
      action: input.action,
      routeTemplate: `/watchdog/${input.flowKey}`,
      errorCode: input.errorCode,
      httpStatus: null,
      roleCode,
      hotelId: input.hotelId,
      requestId: input.requestId,
      impact: "HIGH",
      isInvariantViolation: true,
      explicitOccurrenceDelta: Math.max(1, input.anomalyCount),
      prebuiltSnapshot: snapshot,
    });
  }

  /**
   * Compares the failing hotel against the healthiest peer hotel strictly on the
   * exact same (releaseSha, flowKey, roleCode) slice within recent buckets.
   */
  async compareHotelsOnSameSlice(params: {
    releaseSha: string;
    flowKey: string;
    roleCode: string;
    failedHotelId: string;
    since?: Date;
  }): Promise<HotelSliceComparison | null> {
    if (!this.prisma) return null;
    const since = params.since ?? new Date(Date.now() - 24 * 60 * 60_000);

    const rows = await this.prisma.opsTelemetryRollup.findMany({
      where: {
        releaseSha: params.releaseSha,
        flowKey: params.flowKey,
        roleCode: params.roleCode,
        bucketStart: { gte: since },
      },
      select: {
        hotelId: true,
        successCount: true,
        failureCount: true,
        expected4xxCount: true,
      },
      take: 200,
    });

    const totals = new Map<string, { successCount: number; failureCount: number }>();
    for (const row of rows) {
      const prev = totals.get(row.hotelId) ?? { successCount: 0, failureCount: 0 };
      prev.successCount += row.successCount;
      prev.failureCount += Math.max(0, row.failureCount - row.expected4xxCount);
      totals.set(row.hotelId, prev);
    }

    const affected = totals.get(params.failedHotelId) ?? { successCount: 0, failureCount: 0 };
    let bestPeer: { hotelId: string; successCount: number; failureCount: number } | null = null;

    for (const [candidateHotelId, stats] of totals.entries()) {
      if (candidateHotelId === params.failedHotelId || candidateHotelId === "global") continue;
      if (stats.successCount <= 0) continue;
      const isBetter =
        !bestPeer ||
        stats.failureCount < bestPeer.failureCount ||
        (stats.failureCount === bestPeer.failureCount &&
          stats.successCount > bestPeer.successCount);
      if (isBetter) {
        bestPeer = { hotelId: candidateHotelId, ...stats };
      }
    }

    return {
      releaseSha: params.releaseSha,
      flowKey: params.flowKey,
      roleCode: params.roleCode,
      affectedHotel: { hotelId: params.failedHotelId, ...affected },
      comparisonHotel: bestPeer,
    };
  }

  private async incrementRollup(params: {
    now: Date;
    releaseSha: string;
    flowKey: string;
    roleCode: string;
    hotelId: string;
    successDelta: number;
    failureDelta: number;
    expected4xxDelta: number;
    server5xxDelta: number;
  }): Promise<void> {
    if (!this.prisma) return;
    const bucketStart = floorToBucket(params.now);
    const expiresAt = new Date(params.now.getTime() + ROLLUP_TTL_MS);
    const rowId = `rol_${randomUUID().replaceAll("-", "")}`;

    await this.prisma.$executeRaw(Prisma.sql`
      INSERT INTO "OpsTelemetryRollup" (
        "id", "bucketStart", "releaseSha", "flowKey", "roleCode", "hotelId",
        "successCount", "failureCount", "expected4xxCount", "server5xxCount",
        "expiresAt", "createdAt", "updatedAt"
      ) VALUES (
        ${rowId}, ${bucketStart}, ${params.releaseSha}, ${params.flowKey},
        ${params.roleCode}, ${params.hotelId},
        ${params.successDelta}, ${params.failureDelta},
        ${params.expected4xxDelta}, ${params.server5xxDelta},
        ${expiresAt}, ${params.now}, ${params.now}
      )
      ON CONFLICT ("bucketStart", "releaseSha", "flowKey", "roleCode", "hotelId")
      DO UPDATE SET
        "successCount" = "OpsTelemetryRollup"."successCount" + EXCLUDED."successCount",
        "failureCount" = "OpsTelemetryRollup"."failureCount" + EXCLUDED."failureCount",
        "expected4xxCount" = "OpsTelemetryRollup"."expected4xxCount" + EXCLUDED."expected4xxCount",
        "server5xxCount" = "OpsTelemetryRollup"."server5xxCount" + EXCLUDED."server5xxCount",
        "expiresAt" = GREATEST("OpsTelemetryRollup"."expiresAt", EXCLUDED."expiresAt"),
        "updatedAt" = EXCLUDED."updatedAt"
    `);
  }

  private async upsertAndMaybeAlert(params: {
    now: Date;
    releaseSha: string;
    flowKey: string;
    action: string;
    routeTemplate: string;
    errorCode: string;
    httpStatus: number | null;
    roleCode: string;
    hotelId: string | null;
    requestId: string;
    impact: "LOW" | "MEDIUM" | "HIGH";
    authzDecisionReason?: string | null;
    isBffSchemaDefect?: boolean;
    isPostCommitAsyncFailure?: boolean;
    isInvariantViolation?: boolean;
    explicitOccurrenceDelta?: number;
    ingressEventId?: string;
    entityShape?: Record<string, unknown>;
    prebuiltSnapshot?: AllowlistedIncidentSnapshot;
  }): Promise<RecordedIncidentSummary | null> {
    if (!this.prisma) return null;

    const fingerprint = computeIncidentFingerprint({
      releaseSha: params.releaseSha,
      flowKey: params.flowKey,
      action: params.action,
      errorCode: params.errorCode,
      routeTemplate: params.routeTemplate,
      roleCode: params.roleCode,
    });

    const delta = Math.max(1, params.explicitOccurrenceDelta ?? 1);
    const initialClass = classifyOperationalOutcome({
      httpStatus: params.httpStatus,
      errorCode: params.errorCode,
      action: params.action,
      impact: params.impact,
      authzDecisionReason: params.authzDecisionReason,
      isBffSchemaDefect: params.isBffSchemaDefect,
      isPostCommitAsyncFailure: params.isPostCommitAsyncFailure,
      isInvariantViolation: params.isInvariantViolation,
      windowFailureCount: delta,
      affectedHotelCount: 1,
    });

    let snapshot = params.prebuiltSnapshot ?? null;
    if (!snapshot && params.hotelId) {
      const comparison = await this.compareHotelsOnSameSlice({
        releaseSha: params.releaseSha,
        flowKey: params.flowKey,
        roleCode: params.roleCode,
        failedHotelId: params.hotelId,
      }).catch(() => null);

      snapshot = buildAllowlistedSnapshot({
        releaseSha: params.releaseSha,
        flowKey: params.flowKey,
        roleCode: params.roleCode,
        affectedHotel: comparison
          ? {
              hotelId: comparison.affectedHotel.hotelId,
              successCount: comparison.affectedHotel.successCount,
              failureCount: comparison.affectedHotel.failureCount,
              roleCode: params.roleCode,
            }
          : { hotelId: params.hotelId, failureCount: delta, roleCode: params.roleCode },
        comparisonHotel: comparison?.comparisonHotel
          ? {
              hotelId: comparison.comparisonHotel.hotelId,
              successCount: comparison.comparisonHotel.successCount,
              failureCount: comparison.comparisonHotel.failureCount,
              roleCode: params.roleCode,
            }
          : undefined,
        entityShape: params.entityShape,
      });
    }

    const initialHotels = params.hotelId ? [params.hotelId] : [];
    const expiresAt = new Date(params.now.getTime() + INCIDENT_TTL_MS);
    const newId = `inc_${randomUUID().replaceAll("-", "")}`;
    const snapshotJsonParam = snapshot ? JSON.stringify(snapshot) : null;

    // Ingress receipts and grouped counts commit together so replay after a lost ACK is safe.
    const receipt = params.ingressEventId
      ? Prisma.sql`WITH accepted AS (
          INSERT INTO "OpsNginxIngressReceipt" ("id", "expiresAt")
          VALUES (
            ${params.ingressEventId},
            ${new Date(params.now.getTime() + INGRESS_RECEIPT_TTL_MS)}
          )
          ON CONFLICT ("id") DO NOTHING
          RETURNING "id"
        )`
      : Prisma.empty;
    const accepted = params.ingressEventId
      ? Prisma.sql`WHERE EXISTS (SELECT 1 FROM accepted)`
      : Prisma.empty;

    // Atomic PostgreSQL upsert eliminates findUnique -> create/update lost-count races.
    const upsertedRows = await this.prisma.$queryRaw<OpsIncidentClusterRow[]>(Prisma.sql`
      ${receipt}
      INSERT INTO "OpsIncidentCluster" (
        "id", "fingerprint", "status", "severity", "classification",
        "flowKey", "action", "routeTemplate", "errorCode", "httpStatus",
        "releaseSha", "roleCode", "primaryHotelId", "affectedHotelIds",
        "sampleRequestId", "occurrenceCount", "windowStartedAt",
        "firstSeenAt", "lastSeenAt", "snapshotJson",
        "alertDeliveryState", "alertRevision", "alertDeliveredRevision",
        "alertAttemptCount", "alertNextRetryAt",
        "expiresAt", "createdAt", "updatedAt"
      ) SELECT
        ${newId}, ${fingerprint}, 'OPEN', ${initialClass.severity}, ${initialClass.classification},
        ${params.flowKey}, ${params.action}, ${params.routeTemplate}, ${params.errorCode},
        ${params.httpStatus}::integer, ${params.releaseSha}, ${params.roleCode},
        ${params.hotelId}::varchar, ${JSON.stringify(initialHotels)}::jsonb,
        ${params.requestId}, ${delta}, ${params.now},
        ${params.now}, ${params.now}, ${snapshotJsonParam}::jsonb,
        'PENDING', 1, 0,
        0, ${params.now},
        ${expiresAt}, ${params.now}, ${params.now}
      ${accepted}
      ON CONFLICT ("fingerprint") DO UPDATE SET
        "status" = CASE
          WHEN "OpsIncidentCluster"."status" = 'MUTED'
            AND "OpsIncidentCluster"."mutedUntil" IS NOT NULL
            AND "OpsIncidentCluster"."mutedUntil" > EXCLUDED."lastSeenAt"
            THEN 'MUTED'
          ELSE 'OPEN'
        END,
        "occurrenceCount" = CASE
          WHEN EXCLUDED."lastSeenAt" <= "OpsIncidentCluster"."windowStartedAt"
            + (${CLUSTER_WINDOW_MS} * INTERVAL '1 millisecond')
            THEN "OpsIncidentCluster"."occurrenceCount" + EXCLUDED."occurrenceCount"
          ELSE EXCLUDED."occurrenceCount"
        END,
        "windowStartedAt" = CASE
          WHEN EXCLUDED."lastSeenAt" <= "OpsIncidentCluster"."windowStartedAt"
            + (${CLUSTER_WINDOW_MS} * INTERVAL '1 millisecond')
            THEN "OpsIncidentCluster"."windowStartedAt"
          ELSE EXCLUDED."windowStartedAt"
        END,
        "lastSeenAt" = EXCLUDED."lastSeenAt",
        "sampleRequestId" = EXCLUDED."sampleRequestId",
        "primaryHotelId" = COALESCE("OpsIncidentCluster"."primaryHotelId", EXCLUDED."primaryHotelId"),
        "affectedHotelIds" = CASE
          WHEN ${params.hotelId}::text IS NULL THEN "OpsIncidentCluster"."affectedHotelIds"
          WHEN "OpsIncidentCluster"."affectedHotelIds" @> jsonb_build_array(${params.hotelId}::text)
            THEN "OpsIncidentCluster"."affectedHotelIds"
          WHEN jsonb_array_length("OpsIncidentCluster"."affectedHotelIds") >= ${MAX_AFFECTED_HOTELS}
            THEN "OpsIncidentCluster"."affectedHotelIds"
          ELSE "OpsIncidentCluster"."affectedHotelIds" || jsonb_build_array(${params.hotelId}::text)
        END,
        "snapshotJson" = COALESCE(EXCLUDED."snapshotJson", "OpsIncidentCluster"."snapshotJson"),
        "expiresAt" = GREATEST("OpsIncidentCluster"."expiresAt", EXCLUDED."expiresAt"),
        "updatedAt" = EXCLUDED."updatedAt"
      RETURNING *
    `);

    let cluster = upsertedRows[0];
    if (!cluster) return null;

    const affectedHotelIds = parseHotelIds(cluster.affectedHotelIds);
    const classified = classifyOperationalOutcome({
      httpStatus: params.httpStatus,
      errorCode: params.errorCode,
      action: params.action,
      impact: params.impact,
      authzDecisionReason: params.authzDecisionReason,
      isBffSchemaDefect: params.isBffSchemaDefect,
      isPostCommitAsyncFailure: params.isPostCommitAsyncFailure,
      isInvariantViolation: params.isInvariantViolation,
      windowFailureCount: cluster.occurrenceCount,
      affectedHotelCount: Math.max(1, affectedHotelIds.length),
    });

    const isMuted =
      cluster.status === "MUTED" &&
      cluster.mutedUntil !== null &&
      new Date(cluster.mutedUntil).getTime() > params.now.getTime();

    const severityEscalated = cluster.severity !== "P0" && classified.severity === "P0";
    const freshWindowReset =
      cluster.occurrenceCount === delta && cluster.alertDeliveredRevision >= cluster.alertRevision;
    const hitUpdateThreshold = shouldNotifyThreshold(cluster.occurrenceCount);

    if (!isMuted && (severityEscalated || freshWindowReset || hitUpdateThreshold)) {
      const updated = await this.scheduleAlertRevisionAtomically({
        incidentId: cluster.id,
        severity: classified.severity,
        classification: classified.classification,
        snapshotJsonParam,
        now: params.now,
      });
      if (updated) {
        cluster = updated;
      }
    }

    let alertDelivered = false;
    let finalState = toAlertDeliveryState(cluster.alertDeliveryState);
    let telegramMessageId = cluster.telegramMessageId;

    if (!params.ingressEventId && !isMuted && this.alertService?.isConfigured()) {
      const delivery = await this.claimAndDeliverIncident(cluster.id, params.now);
      alertDelivered = delivery.delivered;
      if (delivery.finalState) finalState = delivery.finalState;
      if (delivery.telegramMessageId !== undefined) {
        telegramMessageId = delivery.telegramMessageId;
      }
    }

    return {
      id: cluster.id,
      fingerprint: cluster.fingerprint,
      severity: cluster.severity === "P0" ? "P0" : classified.severity,
      classification: classified.classification,
      occurrenceCount: cluster.occurrenceCount,
      alertDelivered,
      alertDeliveryState: finalState,
      telegramMessageId,
    };
  }

  private async scheduleAlertRevisionAtomically(params: {
    incidentId: string;
    severity: IncidentSeverity;
    classification: IncidentClassification;
    snapshotJsonParam: string | null;
    now: Date;
  }): Promise<OpsIncidentClusterRow | null> {
    if (!this.prisma) return null;
    const rows = await this.prisma.$queryRaw<OpsIncidentClusterRow[]>(Prisma.sql`
      UPDATE "OpsIncidentCluster"
      SET
        "severity" = CASE
          WHEN "severity" = 'P0' OR ${params.severity}::varchar = 'P0' THEN 'P0'
          ELSE ${params.severity}::varchar
        END,
        "classification" = ${params.classification}::varchar,
        "snapshotJson" = COALESCE(${params.snapshotJsonParam}::jsonb, "snapshotJson"),
        "alertRevision" = "alertRevision" + 1,
        "alertAttemptCount" = 0,
        "alertNextRetryAt" = ${params.now},
        "alertDeliveryState" = CASE
          WHEN "alertDeliveryState" = 'SENDING' THEN 'SENDING'
          ELSE 'PENDING'
        END,
        "updatedAt" = ${params.now}
      WHERE "id" = ${params.incidentId}
        AND NOT (
          "status" = 'MUTED'
          AND "mutedUntil" IS NOT NULL
          AND "mutedUntil" > ${params.now}
        )
      RETURNING *
    `);
    return rows[0] ?? null;
  }

  async claimAndDeliverIncident(
    incidentId: string,
    now: Date = new Date(),
  ): Promise<{
    claimed: boolean;
    delivered: boolean;
    finalState?: AlertDeliveryState;
    telegramMessageId?: string | null;
  }> {
    if (!this.prisma || !this.alertService?.isConfigured()) {
      return { claimed: false, delivered: false };
    }

    const leaseExpiredBefore = new Date(now.getTime() - this.claimLeaseMs);
    const claimToken = `clm_${randomUUID().replaceAll("-", "")}`;

    const claimedRows = await this.prisma.$queryRaw<OpsIncidentClusterRow[]>(Prisma.sql`
      UPDATE "OpsIncidentCluster"
      SET
        "alertDeliveryState" = 'SENDING',
        "alertClaimedAt" = ${now},
        "alertClaimToken" = ${claimToken},
        "updatedAt" = ${now}
      WHERE "id" = ${incidentId}
        AND NOT (
          "status" = 'MUTED'
          AND "mutedUntil" IS NOT NULL
          AND "mutedUntil" > ${now}
        )
        AND (
          (
            "alertDeliveryState" = 'PENDING'
            AND ("alertNextRetryAt" IS NULL OR "alertNextRetryAt" <= ${now})
          )
          OR (
            "alertDeliveryState" = 'SENDING'
            AND ("alertClaimedAt" IS NULL OR "alertClaimedAt" <= ${leaseExpiredBefore})
          )
        )
      RETURNING *
    `);

    const claimed = claimedRows[0];
    if (!claimed) {
      return { claimed: false, delivered: false };
    }

    const sendResult = await this.alertService
      .sendOrUpdateAlert({
        incidentId: claimed.id,
        severity: claimed.severity === "P0" ? "P0" : "P1",
        classification: claimed.classification as IncidentClassification,
        flowKey: claimed.flowKey,
        action: claimed.action,
        routeTemplate: claimed.routeTemplate,
        errorCode: claimed.errorCode,
        httpStatus: claimed.httpStatus,
        releaseSha: claimed.releaseSha,
        roleCode: claimed.roleCode,
        sampleRequestId: claimed.sampleRequestId,
        occurrenceCount: claimed.occurrenceCount,
        affectedHotelIds: parseHotelIds(claimed.affectedHotelIds),
        existingTelegramChatId: claimed.telegramChatId,
        existingTelegramMessageId: claimed.telegramMessageId,
        snapshot: parseSnapshot(claimed.snapshotJson),
      })
      .catch((error: unknown) => ({
        delivered: false,
        skippedReason: error instanceof Error ? error.name : "send_exception",
        attempts: 1,
        chatId: undefined,
        messageId: undefined,
      }));

    if (sendResult.delivered) {
      const finalizedRows = await this.prisma.$queryRaw<OpsIncidentClusterRow[]>(Prisma.sql`
        UPDATE "OpsIncidentCluster"
        SET
          "telegramChatId" = COALESCE(${sendResult.chatId ?? null}::varchar, "telegramChatId"),
          "telegramMessageId" = COALESCE(
            ${sendResult.messageId ?? null}::varchar,
            "telegramMessageId"
          ),
          "lastAlertedAt" = ${now},
          "alertedCount" = "alertedCount" + 1,
          "alertDeliveredRevision" = GREATEST("alertDeliveredRevision", ${claimed.alertRevision}),
          "alertDeliveryState" = CASE
            WHEN "alertRevision" > ${claimed.alertRevision} THEN 'PENDING'
            ELSE 'SENT'
          END,
          "alertNextRetryAt" = CASE
            WHEN "alertRevision" > ${claimed.alertRevision} THEN ${now}::timestamp(3)
            ELSE NULL
          END,
          "alertClaimedAt" = NULL,
          "alertClaimToken" = NULL,
          "alertLastError" = NULL,
          "updatedAt" = ${now}
        WHERE "id" = ${claimed.id}
          AND "alertClaimToken" = ${claimToken}
        RETURNING *
      `);
      const finalized = finalizedRows[0];
      return {
        claimed: true,
        delivered: true,
        finalState: finalized ? toAlertDeliveryState(finalized.alertDeliveryState) : "SENT",
        telegramMessageId: finalized?.telegramMessageId ?? sendResult.messageId ?? null,
      };
    }

    const nextAttemptCount = claimed.alertAttemptCount + 1;
    const exhausted = nextAttemptCount >= this.maxDeliveryAttempts;
    const rawBackoffMs = this.retryBaseMs * 2 ** (nextAttemptCount - 1);
    const backoffDelayMs = Math.min(this.retryMaxMs, rawBackoffMs);
    const nextRetryAt = exhausted ? null : new Date(now.getTime() + backoffDelayMs);
    const nextState: AlertDeliveryState = exhausted ? "DEAD_LETTER" : "PENDING";
    const lastError = sanitizeAlertError(sendResult.skippedReason);

    await this.prisma.$queryRaw<OpsIncidentClusterRow[]>(Prisma.sql`
      UPDATE "OpsIncidentCluster"
      SET
        "alertDeliveryState" = ${nextState}::varchar,
        "alertAttemptCount" = ${nextAttemptCount},
        "alertNextRetryAt" = ${nextRetryAt}::timestamp(3),
        "alertClaimedAt" = NULL,
        "alertClaimToken" = NULL,
        "alertLastError" = ${lastError}::varchar,
        "updatedAt" = ${now}
      WHERE "id" = ${claimed.id}
        AND "alertClaimToken" = ${claimToken}
      RETURNING *
    `);

    return {
      claimed: true,
      delivered: false,
      finalState: nextState,
      telegramMessageId: claimed.telegramMessageId,
    };
  }
}
