import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import {
  Prisma,
  type BcaAuditEventType,
  type BcaCccdException,
  type BcaDateNormalizationPolicy,
  type BcaExceptionApprovalStatus,
  type BcaExemptionCategory,
  type BcaSubmissionAuditLog,
  type BcaSubmissionConfig,
  type BcaSubmissionQueue,
  type BcaSubmissionQueueStatus,
  type CitizenshipKind,
} from "@prisma/client";
import { randomUUID } from "node:crypto";
import { getDayBounds, toYmd, VIETNAM_TIME_ZONE } from "../../../common/time/vietnam-temporal";
import { PrismaService } from "../../../prisma/prisma.service";
import {
  DEFAULT_BCA_SUBMISSION_CONFIG,
  type ListBcaCccdExceptionsQuery,
  type ListBcaSubmissionsQuery,
  type PatchBcaSubmissionConfigInput,
} from "../domain/schemas/bca-submission-config.schema";
import { kbttUnavailable } from "./kbtt.config";

export interface EffectiveBcaSubmissionConfig {
  id: string | null;
  tenantId: string;
  hotelId: string;
  dailySubmissionLimit: number | null;
  backlogProcessingEnabled: boolean;
  dateNormalizationPolicy: BcaDateNormalizationPolicy;
  batchSize: number;
  maxConcurrency: number;
  rateLimitPerMinute: number;
  maxRetryAttempts: number;
  retryBaseDelaySeconds: number;
  retryMaxDelaySeconds: number;
  timezone: string;
  updatedByUserId: string | null;
  updatedAt: Date | null;
}

export interface BcaDailyUsageSnapshot {
  dayYmd: string;
  submittedCount: number;
  inFlightCount: number;
  dailyLimit: number | null;
  remainingCount: number | null;
}

export function toEffectiveBcaConfig(
  tenantId: string,
  hotelId: string,
  row: BcaSubmissionConfig | null,
): EffectiveBcaSubmissionConfig {
  if (!row) {
    return {
      id: null,
      tenantId,
      hotelId,
      dailySubmissionLimit: DEFAULT_BCA_SUBMISSION_CONFIG.dailySubmissionLimit,
      backlogProcessingEnabled: DEFAULT_BCA_SUBMISSION_CONFIG.backlogProcessingEnabled,
      dateNormalizationPolicy: DEFAULT_BCA_SUBMISSION_CONFIG.dateNormalizationPolicy,
      batchSize: DEFAULT_BCA_SUBMISSION_CONFIG.batchSize,
      maxConcurrency: DEFAULT_BCA_SUBMISSION_CONFIG.maxConcurrency,
      rateLimitPerMinute: DEFAULT_BCA_SUBMISSION_CONFIG.rateLimitPerMinute,
      maxRetryAttempts: DEFAULT_BCA_SUBMISSION_CONFIG.maxRetryAttempts,
      retryBaseDelaySeconds: DEFAULT_BCA_SUBMISSION_CONFIG.retryBaseDelaySeconds,
      retryMaxDelaySeconds: DEFAULT_BCA_SUBMISSION_CONFIG.retryMaxDelaySeconds,
      timezone: DEFAULT_BCA_SUBMISSION_CONFIG.timezone,
      updatedByUserId: null,
      updatedAt: null,
    };
  }
  return {
    id: row.id,
    tenantId: row.tenantId,
    hotelId: row.hotelId,
    dailySubmissionLimit: row.dailySubmissionLimit,
    backlogProcessingEnabled: row.backlogProcessingEnabled,
    dateNormalizationPolicy: row.dateNormalizationPolicy,
    batchSize: row.batchSize,
    maxConcurrency: row.maxConcurrency,
    rateLimitPerMinute: row.rateLimitPerMinute,
    maxRetryAttempts: row.maxRetryAttempts,
    retryBaseDelaySeconds: row.retryBaseDelaySeconds,
    retryMaxDelaySeconds: row.retryMaxDelaySeconds,
    timezone: row.timezone,
    updatedByUserId: row.updatedByUserId,
    updatedAt: row.updatedAt,
  };
}

export function buildInitialQueueIdempotencyKey(
  tenantId: string,
  sourceStayId: string,
  occupantId: string,
  revision = 1,
): string {
  return `${tenantId}:${sourceStayId}:${occupantId}:INITIAL:v${revision}`.slice(0, 180);
}

type TxClient = Prisma.TransactionClient | PrismaService;

const LEASE_DURATION_MS = 5 * 60_000;

@Injectable()
export class BcaSubmissionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findHotelScope(hotelId: string): Promise<{ hotelId: string; tenantId: string } | null> {
    const hotel = await this.prisma.hotel.findUnique({
      where: { id: hotelId },
      select: { id: true, tenantId: true },
    });
    return hotel ? { hotelId: hotel.id, tenantId: hotel.tenantId } : null;
  }

  async findConfigByTenant(tenantId: string): Promise<BcaSubmissionConfig | null> {
    try {
      return await this.prisma.bcaSubmissionConfig.findUnique({
        where: { tenantId },
      });
    } catch {
      throw kbttUnavailable();
    }
  }

  async getEffectiveConfig(
    tenantId: string,
    hotelId: string,
  ): Promise<EffectiveBcaSubmissionConfig> {
    const row = await this.findConfigByTenant(tenantId);
    return toEffectiveBcaConfig(tenantId, hotelId, row);
  }

  async upsertConfig(params: {
    tenantId: string;
    hotelId: string;
    actorUserId: string;
    patch: PatchBcaSubmissionConfigInput;
    traceId?: string;
  }): Promise<EffectiveBcaSubmissionConfig> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.bcaSubmissionConfig.findUnique({
          where: { tenantId: params.tenantId },
        });
        const mergedBase =
          params.patch.retryBaseDelaySeconds ??
          existing?.retryBaseDelaySeconds ??
          DEFAULT_BCA_SUBMISSION_CONFIG.retryBaseDelaySeconds;
        const mergedMax =
          params.patch.retryMaxDelaySeconds ??
          existing?.retryMaxDelaySeconds ??
          DEFAULT_BCA_SUBMISSION_CONFIG.retryMaxDelaySeconds;
        if (mergedMax < mergedBase) {
          throw new ConflictException({
            code: "INVALID_RETRY_WINDOW",
            message: "Thời gian chờ tối đa phải lớn hơn hoặc bằng thời gian chờ cơ bản.",
          });
        }

        const nextValues = {
          dailySubmissionLimit:
            params.patch.dailySubmissionLimit !== undefined
              ? params.patch.dailySubmissionLimit
              : (existing?.dailySubmissionLimit ??
                DEFAULT_BCA_SUBMISSION_CONFIG.dailySubmissionLimit),
          backlogProcessingEnabled:
            params.patch.backlogProcessingEnabled ??
            existing?.backlogProcessingEnabled ??
            DEFAULT_BCA_SUBMISSION_CONFIG.backlogProcessingEnabled,
          dateNormalizationPolicy:
            params.patch.dateNormalizationPolicy ??
            existing?.dateNormalizationPolicy ??
            DEFAULT_BCA_SUBMISSION_CONFIG.dateNormalizationPolicy,
          batchSize:
            params.patch.batchSize ??
            existing?.batchSize ??
            DEFAULT_BCA_SUBMISSION_CONFIG.batchSize,
          maxConcurrency:
            params.patch.maxConcurrency ??
            existing?.maxConcurrency ??
            DEFAULT_BCA_SUBMISSION_CONFIG.maxConcurrency,
          rateLimitPerMinute:
            params.patch.rateLimitPerMinute ??
            existing?.rateLimitPerMinute ??
            DEFAULT_BCA_SUBMISSION_CONFIG.rateLimitPerMinute,
          maxRetryAttempts:
            params.patch.maxRetryAttempts ??
            existing?.maxRetryAttempts ??
            DEFAULT_BCA_SUBMISSION_CONFIG.maxRetryAttempts,
          retryBaseDelaySeconds: mergedBase,
          retryMaxDelaySeconds: mergedMax,
          timezone: VIETNAM_TIME_ZONE,
          updatedByUserId: params.actorUserId,
        };

        const saved = await tx.bcaSubmissionConfig.upsert({
          where: { tenantId: params.tenantId },
          create: {
            tenantId: params.tenantId,
            hotelId: params.hotelId,
            ...nextValues,
          },
          update: nextValues,
        });

        await tx.bcaSubmissionAuditLog.create({
          data: {
            tenantId: params.tenantId,
            hotelId: params.hotelId,
            eventType: "CONFIG_UPDATED",
            actorUserId: params.actorUserId,
            message: "Cập nhật cấu hình gửi BCA của cơ sở.",
            traceId: params.traceId ?? null,
            metadataJson: {
              previous: existing
                ? {
                    dailySubmissionLimit: existing.dailySubmissionLimit,
                    backlogProcessingEnabled: existing.backlogProcessingEnabled,
                    dateNormalizationPolicy: existing.dateNormalizationPolicy,
                    batchSize: existing.batchSize,
                    maxConcurrency: existing.maxConcurrency,
                    rateLimitPerMinute: existing.rateLimitPerMinute,
                    maxRetryAttempts: existing.maxRetryAttempts,
                    retryBaseDelaySeconds: existing.retryBaseDelaySeconds,
                    retryMaxDelaySeconds: existing.retryMaxDelaySeconds,
                  }
                : null,
              next: {
                dailySubmissionLimit: saved.dailySubmissionLimit,
                backlogProcessingEnabled: saved.backlogProcessingEnabled,
                dateNormalizationPolicy: saved.dateNormalizationPolicy,
                batchSize: saved.batchSize,
                maxConcurrency: saved.maxConcurrency,
                rateLimitPerMinute: saved.rateLimitPerMinute,
                maxRetryAttempts: saved.maxRetryAttempts,
                retryBaseDelaySeconds: saved.retryBaseDelaySeconds,
                retryMaxDelaySeconds: saved.retryMaxDelaySeconds,
              },
            },
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: params.actorUserId,
            tenantId: params.tenantId,
            action: "BCA_SUBMISSION_CONFIG_UPDATED",
            entityType: "BcaSubmissionConfig",
            entityId: saved.id,
            metadata: {
              hotelId: params.hotelId,
              dailySubmissionLimit: saved.dailySubmissionLimit,
              backlogProcessingEnabled: saved.backlogProcessingEnabled,
              dateNormalizationPolicy: saved.dateNormalizationPolicy,
            },
          },
        });

        return toEffectiveBcaConfig(params.tenantId, params.hotelId, saved);
      });
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      throw kbttUnavailable();
    }
  }

  private async countDailyUsageTx(
    tx: TxClient,
    tenantId: string,
    hotelId: string,
    dayYmd: string,
    now: Date,
  ): Promise<{ submittedCount: number; inFlightCount: number }> {
    const { start, end } = getDayBounds(dayYmd, VIETNAM_TIME_ZONE);
    const [queueSuccess, inFlight, unlinkedDeclarations] = await Promise.all([
      tx.bcaSubmissionQueue.count({
        where: {
          tenantId,
          submittedDayYmd: dayYmd,
          submissionStatus: "SUCCESS",
        },
      }),
      tx.bcaSubmissionQueue.count({
        where: {
          tenantId,
          submissionStatus: "PROCESSING",
          leaseExpiresAt: { gt: now },
        },
      }),
      tx.kbttGuestDeclaration.count({
        where: {
          hotelId,
          status: "SUBMITTED",
          submittedAt: { gte: start, lte: end },
          queueItems: { none: { submissionStatus: "SUCCESS", submittedDayYmd: dayYmd } },
        },
      }),
    ]);

    return {
      submittedCount: queueSuccess + unlinkedDeclarations,
      inFlightCount: inFlight,
    };
  }

  async getDailyUsage(
    tenantId: string,
    hotelId: string,
    dailyLimit: number | null,
    now: Date = new Date(),
  ): Promise<BcaDailyUsageSnapshot> {
    const dayYmd = toYmd(now, VIETNAM_TIME_ZONE);
    const { submittedCount, inFlightCount } = await this.countDailyUsageTx(
      this.prisma,
      tenantId,
      hotelId,
      dayYmd,
      now,
    );
    const consumed = submittedCount + inFlightCount;
    return {
      dayYmd,
      submittedCount,
      inFlightCount,
      dailyLimit,
      remainingCount: dailyLimit === null ? null : Math.max(0, dailyLimit - consumed),
    };
  }

  async enqueueStayOccupant(params: {
    tenantId: string;
    hotelId: string;
    sourceStayId: string;
    occupantId: string;
    declarationId?: string | null;
    declarationKind: CitizenshipKind;
    originalCheckInAt: Date;
    originalCheckOutAt: Date;
    revision?: number;
    maxAttempts?: number;
    actorUserId?: string | null;
    traceId?: string;
    initialStatus?: BcaSubmissionQueueStatus;
    warningCode?: string | null;
    warningMessage?: string | null;
    exceptionId?: string | null;
  }): Promise<{ item: BcaSubmissionQueue; created: boolean }> {
    const idempotencyKey = buildInitialQueueIdempotencyKey(
      params.tenantId,
      params.sourceStayId,
      params.occupantId,
      params.revision ?? 1,
    );

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.bcaSubmissionQueue.findUnique({
        where: { idempotencyKey },
      });
      if (existing) {
        if (params.declarationId && !existing.declarationId) {
          const linked = await tx.bcaSubmissionQueue.update({
            where: { id: existing.id },
            data: { declarationId: params.declarationId },
          });
          return { item: linked, created: false };
        }
        return { item: existing, created: false };
      }

      const status = params.initialStatus ?? "PENDING";
      try {
        const created = await tx.bcaSubmissionQueue.create({
          data: {
            tenantId: params.tenantId,
            hotelId: params.hotelId,
            sourceStayId: params.sourceStayId,
            occupantId: params.occupantId,
            declarationId: params.declarationId ?? null,
            declarationKind: params.declarationKind,
            idempotencyKey,
            originalCheckInAt: params.originalCheckInAt,
            originalCheckOutAt: params.originalCheckOutAt,
            submissionStatus: status,
            eligibilityWarningCode: params.warningCode ?? null,
            eligibilityWarningMessage: params.warningMessage?.slice(0, 500) ?? null,
            exceptionId: params.exceptionId ?? null,
            maxAttempts: params.maxAttempts ?? DEFAULT_BCA_SUBMISSION_CONFIG.maxRetryAttempts,
          },
        });

        await tx.bcaSubmissionAuditLog.create({
          data: {
            tenantId: params.tenantId,
            hotelId: params.hotelId,
            queueItemId: created.id,
            exceptionId: params.exceptionId ?? null,
            sourceStayId: params.sourceStayId,
            occupantId: params.occupantId,
            eventType:
              status === "SKIPPED_EXEMPT"
                ? "SKIPPED_CCCD_EXCEPTION"
                : params.warningCode === "DAILY_LIMIT_DEFERRED"
                  ? "QUOTA_DEFERRED"
                  : params.warningCode === "OUT_OF_DATE_WINDOW"
                    ? "EXPIRED_WINDOW"
                    : "ENQUEUED",
            actorUserId: params.actorUserId ?? null,
            previousStatus: null,
            nextStatus: status,
            reasonCode: params.warningCode ?? null,
            message:
              params.warningMessage?.slice(0, 500) ?? "Đã đưa hồ sơ lưu trú vào hàng đợi gửi BCA.",
            traceId: params.traceId ?? null,
          },
        });

        return { item: created, created: true };
      } catch (error: unknown) {
        if ((error as { code?: string })?.code === "P2002") {
          const raced = await tx.bcaSubmissionQueue.findUnique({ where: { idempotencyKey } });
          if (raced) return { item: raced, created: false };
        }
        throw error;
      }
    });
  }

  /**
   * Consume durable GUEST_CHECKED_IN domain events into BcaSubmissionQueue
   * using consumer-specific KbttStayEventReceipt so other consumers are unaffected.
   */
  async materializePendingCheckInEvents(take = 100, traceId?: string): Promise<number> {
    const events = await this.prisma.domainEvent.findMany({
      where: {
        eventType: "GUEST_CHECKED_IN",
        aggregateType: "GuestStay",
        hotelId: { not: null },
        kbttStayReceipt: null,
        hotel: { kbttConnection: { isNot: null } },
      },
      orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
      take,
    });

    let enqueuedTotal = 0;
    for (const event of events) {
      if (!event.hotelId) continue;
      const hotelId = event.hotelId;
      await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`kbtt-event:${event.id}`}, 0))::text`;
        const already = await tx.kbttStayEventReceipt.findUnique({ where: { eventId: event.id } });
        if (already) return;

        const stay = await tx.guestStay.findFirst({
          where: { id: event.aggregateId, hotelId },
          include: {
            hotel: { select: { tenantId: true } },
            occupants: {
              include: {
                kbttGuestDeclarations: {
                  orderBy: [{ revision: "desc" }, { createdAt: "desc" }],
                  take: 1,
                },
              },
            },
          },
        });

        if (!stay) {
          await tx.kbttStayEventReceipt.create({
            data: { eventId: event.id, summaryJson: { reason: "STAY_NOT_FOUND" } },
          });
          return;
        }

        const tenantId = stay.hotel.tenantId;
        const config = await tx.bcaSubmissionConfig.findUnique({ where: { tenantId } });
        const maxAttempts =
          config?.maxRetryAttempts ?? DEFAULT_BCA_SUBMISSION_CONFIG.maxRetryAttempts;
        const originalCheckInAt = stay.checkedInAt ?? stay.plannedCheckInAt;
        const originalCheckOutAt = stay.plannedCheckOutAt;
        let createdCount = 0;

        for (const occupant of stay.occupants) {
          const latestDecl = occupant.kbttGuestDeclarations[0] ?? null;
          if (latestDecl?.status === "SUBMITTED" || latestDecl?.status === "CANCELLED") {
            continue;
          }
          const normalizedNat = (occupant.nationality ?? "")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/đ/gi, "D")
            .trim()
            .toUpperCase();
          const isVietnameseNat =
            !normalizedNat ||
            [
              "VN",
              "VNM",
              "VIET NAM",
              "VIETNAM",
              "VIETNAMESE",
              "CHXHCN VIET NAM",
              "CONG HOA XA HOI CHU NGHIA VIET NAM",
            ].includes(normalizedNat);
          const isForeign = occupant.citizenshipKind === "FOREIGN" || !isVietnameseNat;
          const kind: CitizenshipKind =
            latestDecl?.declarationKind ??
            occupant.citizenshipKind ??
            (isForeign ? "FOREIGN" : "VIETNAMESE");
          const idempotencyKey = buildInitialQueueIdempotencyKey(
            tenantId,
            stay.id,
            occupant.id,
            latestDecl?.revision ?? 1,
          );
          const exists = await tx.bcaSubmissionQueue.findUnique({
            where: { idempotencyKey },
            select: { id: true },
          });
          if (exists) continue;

          const item = await tx.bcaSubmissionQueue.create({
            data: {
              tenantId,
              hotelId,
              sourceStayId: stay.id,
              occupantId: occupant.id,
              declarationId: latestDecl?.id ?? null,
              declarationKind: kind,
              idempotencyKey,
              originalCheckInAt,
              originalCheckOutAt,
              submissionStatus: "PENDING",
              maxAttempts,
            },
          });
          await tx.bcaSubmissionAuditLog.create({
            data: {
              tenantId,
              hotelId,
              queueItemId: item.id,
              sourceStayId: stay.id,
              occupantId: occupant.id,
              eventType: "ENQUEUED",
              nextStatus: "PENDING",
              reasonCode: "GUEST_CHECKED_IN_EVENT",
              message: "Tự động đưa hồ sơ vào hàng đợi BCA từ sự kiện nhận phòng.",
              traceId: traceId ?? null,
              metadataJson: { sourceEventId: event.id },
            },
          });
          createdCount += 1;
          enqueuedTotal += 1;
        }

        await tx.kbttStayEventReceipt.create({
          data: {
            eventId: event.id,
            summaryJson: { kind: "CHECK_IN_ENQUEUE", enqueuedCount: createdCount },
          },
        });
      });
    }

    return enqueuedTotal;
  }

  /**
   * Atomically claim up to min(batchSize, remainingDailyQuota) oldest eligible rows
   * strictly in FIFO order (originalCheckInAt ASC, createdAt ASC, id ASC) using
   * pg_advisory_xact_lock + FOR UPDATE SKIP LOCKED.
   */
  async claimNextBatchForTenant(params: {
    tenantId: string;
    hotelId: string;
    dailyLimit: number | null;
    batchSize: number;
    now?: Date;
    traceId?: string;
  }): Promise<{
    claimed: BcaSubmissionQueue[];
    claimToken: string;
    quotaReached: boolean;
    usedToday: number;
    remainingToday: number | null;
  }> {
    const now = params.now ?? new Date();
    const dayYmd = toYmd(now, VIETNAM_TIME_ZONE);
    const claimToken = randomUUID();
    const leaseExpiresAt = new Date(now.getTime() + LEASE_DURATION_MS);
    const lockKey = `bca-quota:${params.tenantId}:${dayYmd}`;
    const safeBatch = Math.min(200, Math.max(1, Math.trunc(params.batchSize)));

    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text`;
      const { submittedCount, inFlightCount } = await this.countDailyUsageTx(
        tx,
        params.tenantId,
        params.hotelId,
        dayYmd,
        now,
      );
      const consumed = submittedCount + inFlightCount;
      const available =
        params.dailyLimit === null
          ? safeBatch
          : Math.max(0, Math.min(safeBatch, params.dailyLimit - consumed));

      if (available <= 0) {
        await tx.bcaSubmissionQueue.updateMany({
          where: {
            tenantId: params.tenantId,
            submissionStatus: "PENDING",
            eligibilityWarningCode: null,
          },
          data: {
            eligibilityWarningCode: "DAILY_LIMIT_DEFERRED",
            eligibilityWarningMessage: `Đã đạt giới hạn ${params.dailyLimit} hồ sơ/ngày (${dayYmd}); hồ sơ được giữ trong hàng đợi FIFO cho ngày tiếp theo.`,
          },
        });
        return {
          claimed: [],
          claimToken,
          quotaReached: true,
          usedToday: consumed,
          remainingToday: 0,
        };
      }

      const candidateRows = await tx.$queryRaw<Array<{ id: string; submissionStatus: string }>>`
        SELECT "id", "submissionStatus"::text AS "submissionStatus"
        FROM "bca_submission_queues"
        WHERE "tenantId" = ${params.tenantId}
          AND (
            "submissionStatus" = 'PENDING'::"BcaSubmissionQueueStatus"
            OR (
              "submissionStatus" = 'RETRY_WAIT'::"BcaSubmissionQueueStatus"
              AND ("nextRetryAt" IS NULL OR "nextRetryAt" <= ${now})
            )
          )
        ORDER BY "originalCheckInAt" ASC, "createdAt" ASC, "id" ASC
        LIMIT ${available}
        FOR UPDATE SKIP LOCKED
      `;

      if (candidateRows.length === 0) {
        return {
          claimed: [],
          claimToken,
          quotaReached: false,
          usedToday: consumed,
          remainingToday:
            params.dailyLimit === null ? null : Math.max(0, params.dailyLimit - consumed),
        };
      }

      const ids = candidateRows.map((row) => row.id);
      const prevStatusById = new Map(candidateRows.map((row) => [row.id, row.submissionStatus]));

      await tx.bcaSubmissionQueue.updateMany({
        where: { id: { in: ids }, tenantId: params.tenantId },
        data: {
          submissionStatus: "PROCESSING",
          attemptCount: { increment: 1 },
          lastAttemptAt: now,
          claimToken,
          leaseExpiresAt,
          nextRetryAt: null,
          eligibilityWarningCode: null,
          eligibilityWarningMessage: null,
        },
      });

      const claimed = await tx.bcaSubmissionQueue.findMany({
        where: { id: { in: ids }, tenantId: params.tenantId, claimToken },
        orderBy: [{ originalCheckInAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      });

      if (claimed.length > 0) {
        await tx.bcaSubmissionAuditLog.createMany({
          data: claimed.map((row) => ({
            tenantId: row.tenantId,
            hotelId: row.hotelId,
            queueItemId: row.id,
            sourceStayId: row.sourceStayId,
            occupantId: row.occupantId,
            eventType: "ATTEMPT_STARTED" as const,
            previousStatus: prevStatusById.get(row.id) ?? "PENDING",
            nextStatus: "PROCESSING",
            message: `Bắt đầu lần gửi thứ ${row.attemptCount}.`,
            traceId: params.traceId ?? null,
            metadataJson: { attemptCount: row.attemptCount, dayYmd },
          })),
        });
      }

      const nextUsed = consumed + claimed.length;
      return {
        claimed,
        claimToken,
        quotaReached: params.dailyLimit !== null && nextUsed >= params.dailyLimit,
        usedToday: nextUsed,
        remainingToday:
          params.dailyLimit === null ? null : Math.max(0, params.dailyLimit - nextUsed),
      };
    });
  }

  /**
   * Check and atomically mark a single queue item as PROCESSING for direct/manual submit.
   */
  async tryReserveQuotaForDirectSubmit(params: {
    tenantId: string;
    hotelId: string;
    dailyLimit: number | null;
    bypassDailyLimit?: boolean;
    queueItemId: string;
    actorUserId?: string | null;
    now?: Date;
    traceId?: string;
  }): Promise<{
    allowed: boolean;
    claimToken: string | null;
    usedToday: number;
    dailyLimit: number | null;
  }> {
    const now = params.now ?? new Date();
    const dayYmd = toYmd(now, VIETNAM_TIME_ZONE);
    const lockKey = `bca-quota:${params.tenantId}:${dayYmd}`;
    const claimToken = randomUUID();
    const leaseExpiresAt = new Date(now.getTime() + LEASE_DURATION_MS);

    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text`;
      const { submittedCount, inFlightCount } = await this.countDailyUsageTx(
        tx,
        params.tenantId,
        params.hotelId,
        dayYmd,
        now,
      );
      const consumed = submittedCount + inFlightCount;

      if (params.dailyLimit !== null && !params.bypassDailyLimit && consumed >= params.dailyLimit) {
        await tx.bcaSubmissionQueue.updateMany({
          where: {
            id: params.queueItemId,
            tenantId: params.tenantId,
            submissionStatus: { in: ["PENDING", "FAILED", "RETRY_WAIT"] },
          },
          data: {
            submissionStatus: "PENDING",
            eligibilityWarningCode: "DAILY_LIMIT_DEFERRED",
            eligibilityWarningMessage: `Đã đạt giới hạn ${params.dailyLimit} hồ sơ/ngày (${dayYmd}); hồ sơ được giữ trong hàng đợi FIFO.`,
          },
        });
        await tx.bcaSubmissionAuditLog.create({
          data: {
            tenantId: params.tenantId,
            hotelId: params.hotelId,
            queueItemId: params.queueItemId,
            actorUserId: params.actorUserId ?? null,
            eventType: "QUOTA_DEFERRED",
            nextStatus: "PENDING",
            reasonCode: "DAILY_LIMIT_REACHED",
            message: `Tạm hoãn gửi do đã đạt giới hạn ${params.dailyLimit} hồ sơ trong ngày ${dayYmd}.`,
            traceId: params.traceId ?? null,
            metadataJson: {
              dayYmd,
              usedToday: consumed,
              dailyLimit: params.dailyLimit,
            },
          },
        });
        return {
          allowed: false,
          claimToken: null,
          usedToday: consumed,
          dailyLimit: params.dailyLimit,
        };
      }

      const updated = await tx.bcaSubmissionQueue.updateMany({
        where: {
          id: params.queueItemId,
          tenantId: params.tenantId,
          submissionStatus: { notIn: ["SUCCESS", "PROCESSING"] },
        },
        data: {
          submissionStatus: "PROCESSING",
          attemptCount: { increment: 1 },
          lastAttemptAt: now,
          claimToken,
          leaseExpiresAt,
          nextRetryAt: null,
          eligibilityWarningCode: null,
          eligibilityWarningMessage: null,
        },
      });

      if (updated.count === 1) {
        await tx.bcaSubmissionAuditLog.create({
          data: {
            tenantId: params.tenantId,
            hotelId: params.hotelId,
            queueItemId: params.queueItemId,
            actorUserId: params.actorUserId ?? null,
            eventType: "ATTEMPT_STARTED",
            nextStatus: "PROCESSING",
            reasonCode: params.bypassDailyLimit ? "BYPASS_DAILY_LIMIT" : "DIRECT_SUBMIT",
            message: params.bypassDailyLimit
              ? "Bắt đầu gửi thủ công (vượt giới hạn ngày theo xác nhận quản lý)."
              : "Bắt đầu gửi hồ sơ lên BCA.",
            traceId: params.traceId ?? null,
            metadataJson: {
              dayYmd,
              bypassDailyLimit: Boolean(params.bypassDailyLimit),
            },
          },
        });
      }

      return {
        allowed: true,
        claimToken: updated.count === 1 ? claimToken : null,
        usedToday: consumed + (updated.count === 1 ? 1 : 0),
        dailyLimit: params.dailyLimit,
      };
    });
  }

  async settleClaimedItem(params: {
    id: string;
    tenantId: string;
    hotelId: string;
    claimToken: string;
    nextStatus: BcaSubmissionQueueStatus;
    auditEvent: BcaAuditEventType;
    declarationId?: string | null;
    exceptionId?: string | null;
    outboundPayloadJson?: Prisma.InputJsonValue | null;
    submittedAt?: Date | null;
    submittedDayYmd?: string | null;
    nextRetryAt?: Date | null;
    lastErrorCode?: string | null;
    lastError?: string | null;
    warningCode?: string | null;
    warningMessage?: string | null;
    actorUserId?: string | null;
    traceId?: string;
    metadataJson?: Record<string, unknown>;
  }): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.bcaSubmissionQueue.updateMany({
        where: {
          id: params.id,
          tenantId: params.tenantId,
          submissionStatus: "PROCESSING",
          claimToken: params.claimToken,
        },
        data: {
          submissionStatus: params.nextStatus,
          claimToken: null,
          leaseExpiresAt: null,
          ...(params.declarationId !== undefined ? { declarationId: params.declarationId } : {}),
          ...(params.exceptionId !== undefined ? { exceptionId: params.exceptionId } : {}),
          ...(params.outboundPayloadJson !== undefined
            ? {
                outboundPayloadJson:
                  params.outboundPayloadJson === null ? Prisma.DbNull : params.outboundPayloadJson,
              }
            : {}),
          ...(params.submittedAt !== undefined ? { submittedAt: params.submittedAt } : {}),
          ...(params.submittedDayYmd !== undefined
            ? { submittedDayYmd: params.submittedDayYmd }
            : {}),
          nextRetryAt: params.nextRetryAt ?? null,
          lastErrorCode: params.lastErrorCode?.slice(0, 64) ?? null,
          lastError: params.lastError?.slice(0, 500) ?? null,
          eligibilityWarningCode: params.warningCode?.slice(0, 64) ?? null,
          eligibilityWarningMessage: params.warningMessage?.slice(0, 500) ?? null,
        },
      });
      if (result.count !== 1) return false;

      const row = await tx.bcaSubmissionQueue.findUnique({
        where: { id: params.id },
        select: { sourceStayId: true, occupantId: true },
      });

      await tx.bcaSubmissionAuditLog.create({
        data: {
          tenantId: params.tenantId,
          hotelId: params.hotelId,
          queueItemId: params.id,
          exceptionId: params.exceptionId ?? null,
          sourceStayId: row?.sourceStayId ?? null,
          occupantId: row?.occupantId ?? null,
          actorUserId: params.actorUserId ?? null,
          eventType: params.auditEvent,
          previousStatus: "PROCESSING",
          nextStatus: params.nextStatus,
          reasonCode: (params.warningCode ?? params.lastErrorCode)?.slice(0, 64) ?? null,
          message:
            (params.warningMessage ?? params.lastError)?.slice(0, 500) ??
            `Chuyển trạng thái sang ${params.nextStatus}.`,
          traceId: params.traceId ?? null,
          ...(params.metadataJson
            ? { metadataJson: params.metadataJson as Prisma.InputJsonValue }
            : {}),
        },
      });
      return true;
    });
  }

  /**
   * Under STRICT_WINDOW policy, retain expired PENDING/RETRY_WAIT records as MANUAL_REVIEW
   * with a clear warning instead of shifting dates or silently discarding them.
   */
  async markExpiredWindowItemsForTenant(params: {
    tenantId: string;
    hotelId: string;
    yesterdayYmd: string;
    todayYmd: string;
    traceId?: string;
  }): Promise<number> {
    const yesterdayStart = getDayBounds(params.yesterdayYmd, VIETNAM_TIME_ZONE).start;
    return this.prisma.$transaction(async (tx) => {
      const expired = await tx.bcaSubmissionQueue.findMany({
        where: {
          tenantId: params.tenantId,
          submissionStatus: { in: ["PENDING", "RETRY_WAIT"] },
          originalCheckInAt: { lt: yesterdayStart },
        },
        select: {
          id: true,
          submissionStatus: true,
          sourceStayId: true,
          occupantId: true,
          originalCheckInAt: true,
        },
        take: 200,
      });
      if (expired.length === 0) return 0;

      const warningMessage = `Ngày nhận phòng gốc đã vượt ngoài khung chấp nhận của BCA (${params.yesterdayYmd} – ${params.todayYmd}). Hồ sơ được giữ lại để đối soát thủ công, không tự ý đổi ngày.`;
      const ids = expired.map((row) => row.id);
      await tx.bcaSubmissionQueue.updateMany({
        where: { id: { in: ids }, tenantId: params.tenantId },
        data: {
          submissionStatus: "MANUAL_REVIEW",
          nextRetryAt: null,
          eligibilityWarningCode: "OUT_OF_DATE_WINDOW",
          eligibilityWarningMessage: warningMessage,
          lastErrorCode: "OUT_OF_DATE_WINDOW",
          lastError: warningMessage,
        },
      });

      await tx.bcaSubmissionAuditLog.createMany({
        data: expired.map((row) => ({
          tenantId: params.tenantId,
          hotelId: params.hotelId,
          queueItemId: row.id,
          sourceStayId: row.sourceStayId,
          occupantId: row.occupantId,
          eventType: "EXPIRED_WINDOW" as const,
          previousStatus: row.submissionStatus,
          nextStatus: "MANUAL_REVIEW",
          reasonCode: "OUT_OF_DATE_WINDOW",
          message: warningMessage,
          traceId: params.traceId ?? null,
          metadataJson: {
            originalCheckInDayYmd: toYmd(row.originalCheckInAt, VIETNAM_TIME_ZONE),
            acceptedWindow: [params.yesterdayYmd, params.todayYmd],
          },
        })),
      });

      return expired.length;
    });
  }

  /**
   * Recover stale PROCESSING items whose lease expired.
   * Never auto-resend an interrupted attempt: move to MANUAL_REVIEW unless linked declaration is SUBMITTED.
   */
  async recoverStaleLeases(now: Date = new Date(), traceId?: string): Promise<number> {
    const stale = await this.prisma.bcaSubmissionQueue.findMany({
      where: {
        submissionStatus: "PROCESSING",
        leaseExpiresAt: { lte: now },
      },
      include: {
        declaration: { select: { status: true, submittedAt: true } },
      },
      take: 100,
    });

    let recovered = 0;
    for (const item of stale) {
      const alreadySubmitted = item.declaration?.status === "SUBMITTED";
      const submittedAt = alreadySubmitted ? (item.declaration?.submittedAt ?? now) : null;
      const submittedDayYmd = submittedAt ? toYmd(submittedAt, VIETNAM_TIME_ZONE) : null;
      const nextStatus: BcaSubmissionQueueStatus = alreadySubmitted ? "SUCCESS" : "MANUAL_REVIEW";
      const message = alreadySubmitted
        ? "Khôi phục trạng thái thành công từ bản ghi khai báo đã được BCA xác nhận."
        : "Phiên gửi bị gián đoạn trước khi nhận kết quả; tạm giữ để đối soát nhằm tránh gửi trùng.";

      await this.prisma.$transaction(async (tx) => {
        const res = await tx.bcaSubmissionQueue.updateMany({
          where: {
            id: item.id,
            submissionStatus: "PROCESSING",
            claimToken: item.claimToken,
          },
          data: {
            submissionStatus: nextStatus,
            claimToken: null,
            leaseExpiresAt: null,
            ...(alreadySubmitted
              ? {
                  submittedAt,
                  submittedDayYmd,
                  eligibilityWarningCode: null,
                  eligibilityWarningMessage: null,
                }
              : {
                  eligibilityWarningCode: "RECONCILIATION_REQUIRED",
                  eligibilityWarningMessage: message,
                  lastErrorCode: "INTERRUPTED_DELIVERY",
                  lastError: message,
                }),
          },
        });
        if (res.count !== 1) return;
        await tx.bcaSubmissionAuditLog.create({
          data: {
            tenantId: item.tenantId,
            hotelId: item.hotelId,
            queueItemId: item.id,
            sourceStayId: item.sourceStayId,
            occupantId: item.occupantId,
            eventType: alreadySubmitted ? "SUBMITTED" : "AMBIGUOUS_HELD",
            previousStatus: "PROCESSING",
            nextStatus,
            reasonCode: alreadySubmitted ? "LEASE_RECOVERY_CONFIRMED" : "INTERRUPTED_DELIVERY",
            message,
            traceId: traceId ?? null,
          },
        });
        recovered += 1;
      });
    }
    return recovered;
  }

  async findActionableTenants(
    now: Date = new Date(),
    take = 50,
  ): Promise<Array<{ tenantId: string; hotelId: string }>> {
    const rows = await this.prisma.bcaSubmissionQueue.findMany({
      where: {
        OR: [
          { submissionStatus: "PENDING" },
          {
            submissionStatus: "RETRY_WAIT",
            OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
          },
        ],
      },
      distinct: ["tenantId"],
      select: { tenantId: true, hotelId: true },
      orderBy: [{ tenantId: "asc" }],
      take,
    });
    return rows;
  }

  async listSubmissions(tenantId: string, query: ListBcaSubmissionsQuery) {
    const where: Prisma.BcaSubmissionQueueWhereInput = { tenantId };
    if (query.status) {
      where.submissionStatus = query.status;
    }
    if (query.warningCode) {
      where.eligibilityWarningCode = query.warningCode;
    }
    if (query.expiredOnly) {
      where.eligibilityWarningCode = "OUT_OF_DATE_WINDOW";
    }
    if (query.fromDate || query.toDate) {
      const checkInFilter: Prisma.DateTimeFilter = {};
      if (query.fromDate) {
        checkInFilter.gte = getDayBounds(query.fromDate, VIETNAM_TIME_ZONE).start;
      }
      if (query.toDate) {
        checkInFilter.lte = getDayBounds(query.toDate, VIETNAM_TIME_ZONE).end;
      }
      where.originalCheckInAt = checkInFilter;
    }
    if (query.q) {
      where.OR = [
        { occupant: { fullName: { contains: query.q, mode: "insensitive" } } },
        { sourceStay: { room: { roomNumber: { contains: query.q, mode: "insensitive" } } } },
        { sourceStay: { reservationCode: { contains: query.q, mode: "insensitive" } } },
      ];
    }

    const skip = (query.page - 1) * query.limit;
    const [total, items] = await Promise.all([
      this.prisma.bcaSubmissionQueue.count({ where }),
      this.prisma.bcaSubmissionQueue.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: [{ originalCheckInAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
        select: {
          id: true,
          tenantId: true,
          hotelId: true,
          sourceStayId: true,
          occupantId: true,
          declarationId: true,
          declarationKind: true,
          originalCheckInAt: true,
          originalCheckOutAt: true,
          submissionStatus: true,
          eligibilityWarningCode: true,
          eligibilityWarningMessage: true,
          attemptCount: true,
          maxAttempts: true,
          nextRetryAt: true,
          lastAttemptAt: true,
          lastErrorCode: true,
          lastError: true,
          submittedDayYmd: true,
          submittedAt: true,
          reconciledAt: true,
          reconciliationNote: true,
          createdAt: true,
          updatedAt: true,
          occupant: {
            select: {
              fullName: true,
              nationality: true,
            },
          },
          sourceStay: {
            select: {
              reservationCode: true,
              status: true,
              room: { select: { roomNumber: true } },
            },
          },
          exception: {
            select: {
              id: true,
              maskedCccd: true,
              exemptionCategory: true,
              approvalStatus: true,
            },
          },
        },
      }),
    ]);

    return {
      items,
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    };
  }

  async findSubmissionDetail(tenantId: string, id: string) {
    return this.prisma.bcaSubmissionQueue.findFirst({
      where: { id, tenantId },
      include: {
        occupant: {
          select: {
            id: true,
            fullName: true,
            nationality: true,
            citizenshipKind: true,
          },
        },
        sourceStay: {
          select: {
            id: true,
            reservationCode: true,
            status: true,
            checkedInAt: true,
            checkedOutAt: true,
            plannedCheckInAt: true,
            plannedCheckOutAt: true,
            room: { select: { roomNumber: true } },
          },
        },
        exception: {
          select: {
            id: true,
            maskedCccd: true,
            exemptionCategory: true,
            reason: true,
            approvalStatus: true,
            approvedAt: true,
          },
        },
        reconciledBy: {
          select: { id: true, fullName: true, email: true },
        },
        auditLogs: {
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 50,
          include: {
            actor: { select: { id: true, fullName: true } },
          },
        },
      },
    });
  }

  async requeueForManualRetry(params: {
    id: string;
    tenantId: string;
    hotelId: string;
    actorUserId: string;
    previousStatus: BcaSubmissionQueueStatus;
    maxAttempts: number;
    reason?: string;
    bypassDailyLimit: boolean;
    confirmReconciledNotOnBca: boolean;
    traceId?: string;
  }): Promise<BcaSubmissionQueue> {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.bcaSubmissionQueue.updateMany({
        where: {
          id: params.id,
          tenantId: params.tenantId,
          submissionStatus: params.previousStatus,
        },
        data: {
          submissionStatus: "PENDING",
          nextRetryAt: null,
          claimToken: null,
          leaseExpiresAt: null,
          lastErrorCode: null,
          lastError: null,
          eligibilityWarningCode: null,
          eligibilityWarningMessage: null,
          maxAttempts: params.maxAttempts,
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException({
          code: "SUBMISSION_STATE_CHANGED",
          message: "Trạng thái hồ sơ vừa thay đổi. Vui lòng làm mới danh sách.",
        });
      }
      const row = await tx.bcaSubmissionQueue.findUniqueOrThrow({ where: { id: params.id } });
      await tx.bcaSubmissionAuditLog.create({
        data: {
          tenantId: params.tenantId,
          hotelId: params.hotelId,
          queueItemId: row.id,
          sourceStayId: row.sourceStayId,
          occupantId: row.occupantId,
          actorUserId: params.actorUserId,
          eventType: "RETRY_REQUESTED",
          previousStatus: params.previousStatus,
          nextStatus: "PENDING",
          reasonCode: params.bypassDailyLimit ? "MANUAL_RETRY_BYPASS" : "MANUAL_RETRY",
          message: params.reason?.trim() || "Quản lý yêu cầu xếp hàng gửi lại hồ sơ BCA.",
          traceId: params.traceId ?? null,
          metadataJson: {
            bypassDailyLimit: params.bypassDailyLimit,
            confirmReconciledNotOnBca: params.confirmReconciledNotOnBca,
          },
        },
      });
      return row;
    });
  }

  async manuallyReconcile(params: {
    id: string;
    tenantId: string;
    hotelId: string;
    actorUserId: string;
    action: "MARK_SUBMITTED" | "DISMISS";
    note: string;
    now?: Date;
    traceId?: string;
  }): Promise<BcaSubmissionQueue> {
    const now = params.now ?? new Date();
    const dayYmd = toYmd(now, VIETNAM_TIME_ZONE);

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.bcaSubmissionQueue.findFirst({
        where: { id: params.id, tenantId: params.tenantId },
      });
      if (!existing) {
        throw new NotFoundException("Không tìm thấy hồ sơ trong hàng đợi BCA.");
      }
      if (existing.submissionStatus === "PROCESSING") {
        throw new ConflictException({
          code: "SUBMISSION_IN_PROGRESS",
          message: "Hồ sơ đang được gửi, không thể đối soát thủ công lúc này.",
        });
      }

      const nextStatus: BcaSubmissionQueueStatus =
        params.action === "MARK_SUBMITTED" ? "SUCCESS" : "SKIPPED_EXEMPT";
      const updated = await tx.bcaSubmissionQueue.update({
        where: { id: existing.id },
        data: {
          submissionStatus: nextStatus,
          reconciledAt: now,
          reconciledByUserId: params.actorUserId,
          reconciliationNote: params.note,
          nextRetryAt: null,
          claimToken: null,
          leaseExpiresAt: null,
          eligibilityWarningCode: params.action === "MARK_SUBMITTED" ? null : "MANUALLY_DISMISSED",
          eligibilityWarningMessage: params.action === "MARK_SUBMITTED" ? null : params.note,
          ...(params.action === "MARK_SUBMITTED"
            ? {
                submittedAt: existing.submittedAt ?? now,
                submittedDayYmd: existing.submittedDayYmd ?? dayYmd,
                lastErrorCode: null,
                lastError: null,
              }
            : {}),
        },
      });

      if (existing.declarationId) {
        await tx.kbttGuestDeclaration.updateMany({
          where: { id: existing.declarationId, hotelId: params.hotelId },
          data:
            params.action === "MARK_SUBMITTED"
              ? {
                  status: "SUBMITTED",
                  claimToken: null,
                  providerCode: "200",
                  providerMessage: `Đối soát thủ công: ${params.note}`.slice(0, 500),
                  submittedAt: existing.submittedAt ?? now,
                  version: { increment: 1 },
                }
              : {
                  status: "CANCELLED",
                  claimToken: null,
                  providerCode: "MANUALLY_DISMISSED",
                  providerMessage: `Bỏ qua thủ công: ${params.note}`.slice(0, 500),
                  version: { increment: 1 },
                },
        });
      }

      await tx.bcaSubmissionAuditLog.create({
        data: {
          tenantId: params.tenantId,
          hotelId: params.hotelId,
          queueItemId: existing.id,
          sourceStayId: existing.sourceStayId,
          occupantId: existing.occupantId,
          actorUserId: params.actorUserId,
          eventType: "MANUAL_RECONCILED",
          previousStatus: existing.submissionStatus,
          nextStatus,
          reasonCode: params.action,
          message: params.note,
          traceId: params.traceId ?? null,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: params.actorUserId,
          tenantId: params.tenantId,
          action: "BCA_SUBMISSION_MANUAL_RECONCILED",
          entityType: "BcaSubmissionQueue",
          entityId: existing.id,
          metadata: {
            hotelId: params.hotelId,
            action: params.action,
            previousStatus: existing.submissionStatus,
            nextStatus,
          },
        },
      });

      return updated;
    });
  }

  async getStatistics(params: {
    tenantId: string;
    hotelId: string;
    config: EffectiveBcaSubmissionConfig;
    autoSubmitEnabled: boolean;
    connectionStatus: string;
    now?: Date;
  }) {
    const now = params.now ?? new Date();
    const dayYmd = toYmd(now, VIETNAM_TIME_ZONE);

    const [
      usage,
      grouped,
      expiredWindowCount,
      activeApprovedExceptionsCount,
      pendingExceptionsCount,
      nextRetryRow,
      lastSubmittedRow,
    ] = await Promise.all([
      this.getDailyUsage(params.tenantId, params.hotelId, params.config.dailySubmissionLimit, now),
      this.prisma.bcaSubmissionQueue.groupBy({
        by: ["submissionStatus"],
        where: { tenantId: params.tenantId },
        _count: { _all: true },
      }),
      this.prisma.bcaSubmissionQueue.count({
        where: {
          tenantId: params.tenantId,
          eligibilityWarningCode: "OUT_OF_DATE_WINDOW",
          submissionStatus: { in: ["MANUAL_REVIEW", "FAILED", "PENDING", "RETRY_WAIT"] },
        },
      }),
      this.prisma.bcaCccdException.count({
        where: {
          tenantId: params.tenantId,
          approvalStatus: "APPROVED",
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
      }),
      this.prisma.bcaCccdException.count({
        where: {
          tenantId: params.tenantId,
          approvalStatus: "PENDING_APPROVAL",
        },
      }),
      this.prisma.bcaSubmissionQueue.findFirst({
        where: {
          tenantId: params.tenantId,
          submissionStatus: "RETRY_WAIT",
          nextRetryAt: { not: null },
        },
        orderBy: { nextRetryAt: "asc" },
        select: { nextRetryAt: true },
      }),
      this.prisma.bcaSubmissionQueue.findFirst({
        where: {
          tenantId: params.tenantId,
          submissionStatus: "SUCCESS",
          submittedAt: { not: null },
        },
        orderBy: { submittedAt: "desc" },
        select: { submittedAt: true },
      }),
    ]);

    const countByStatus = new Map<BcaSubmissionQueueStatus, number>();
    for (const row of grouped) {
      countByStatus.set(row.submissionStatus, row._count._all);
    }
    const pendingCount = countByStatus.get("PENDING") ?? 0;
    const retryWaitCount = countByStatus.get("RETRY_WAIT") ?? 0;

    return {
      tenantId: params.tenantId,
      hotelId: params.hotelId,
      dayYmd,
      timezone: params.config.timezone,
      dailyLimit: params.config.dailySubmissionLimit,
      isUnlimited: params.config.dailySubmissionLimit === null,
      usedToday: usage.submittedCount,
      inFlightToday: usage.inFlightCount,
      remainingToday: usage.remainingCount,
      quotaReached:
        params.config.dailySubmissionLimit !== null &&
        usage.submittedCount + usage.inFlightCount >= params.config.dailySubmissionLimit,
      pendingCount,
      retryWaitCount,
      backlogCount: pendingCount + retryWaitCount,
      processingCount: countByStatus.get("PROCESSING") ?? 0,
      successCount: countByStatus.get("SUCCESS") ?? 0,
      failedCount: countByStatus.get("FAILED") ?? 0,
      manualReviewCount: countByStatus.get("MANUAL_REVIEW") ?? 0,
      skippedExemptCount: countByStatus.get("SKIPPED_EXEMPT") ?? 0,
      expiredWindowCount,
      activeApprovedExceptionsCount,
      pendingExceptionsCount,
      autoSubmitEnabled: params.autoSubmitEnabled,
      backlogProcessingEnabled: params.config.backlogProcessingEnabled,
      connectionStatus: params.connectionStatus,
      nextRetryAt: nextRetryRow?.nextRetryAt ? nextRetryRow.nextRetryAt.toISOString() : null,
      lastSubmittedAt: lastSubmittedRow?.submittedAt
        ? lastSubmittedRow.submittedAt.toISOString()
        : null,
    };
  }

  // --- CCCD Exceptions (never stores plaintext CCCD) ---

  async hasApprovedExceptions(tenantId: string, now: Date = new Date()): Promise<boolean> {
    const found = await this.prisma.bcaCccdException.findFirst({
      where: {
        tenantId,
        approvalStatus: "APPROVED",
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      select: { id: true },
    });
    return Boolean(found);
  }

  async findActiveApprovedException(
    tenantId: string,
    cccdHmac: string,
    keyVersion: number,
    now: Date = new Date(),
  ): Promise<BcaCccdException | null> {
    return this.prisma.bcaCccdException.findFirst({
      where: {
        tenantId,
        cccdHmac,
        keyVersion,
        approvalStatus: "APPROVED",
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async listExceptions(tenantId: string, query: ListBcaCccdExceptionsQuery) {
    const where: Prisma.BcaCccdExceptionWhereInput = {
      tenantId,
      ...(query.approvalStatus ? { approvalStatus: query.approvalStatus } : {}),
    };
    const skip = (query.page - 1) * query.limit;
    const [total, items] = await Promise.all([
      this.prisma.bcaCccdException.count({ where }),
      this.prisma.bcaCccdException.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: {
          id: true,
          tenantId: true,
          hotelId: true,
          maskedCccd: true,
          keyVersion: true,
          exemptionCategory: true,
          reason: true,
          approvalStatus: true,
          approvedAt: true,
          revokedAt: true,
          revokeReason: true,
          expiresAt: true,
          createdAt: true,
          updatedAt: true,
          createdBy: { select: { id: true, fullName: true } },
          approvedBy: { select: { id: true, fullName: true } },
          revokedBy: { select: { id: true, fullName: true } },
          _count: { select: { queueItems: true } },
        },
      }),
    ]);

    return {
      items,
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    };
  }

  async createException(params: {
    tenantId: string;
    hotelId: string;
    cccdHmac: string;
    keyVersion: number;
    maskedCccd: string;
    exemptionCategory: BcaExemptionCategory;
    reason: string;
    expiresAt: Date | null;
    actorUserId: string;
    autoApprove: boolean;
    traceId?: string;
  }) {
    const now = new Date();
    const initialStatus: BcaExceptionApprovalStatus = params.autoApprove
      ? "APPROVED"
      : "PENDING_APPROVAL";

    try {
      return await this.prisma.$transaction(async (tx) => {
        const duplicate = await tx.bcaCccdException.findFirst({
          where: {
            tenantId: params.tenantId,
            cccdHmac: params.cccdHmac,
            keyVersion: params.keyVersion,
            approvalStatus: { in: ["PENDING_APPROVAL", "APPROVED"] },
          },
          select: { id: true, approvalStatus: true },
        });
        if (duplicate) {
          throw new ConflictException({
            code: "BCA_CCCD_EXCEPTION_EXISTS",
            message:
              duplicate.approvalStatus === "APPROVED"
                ? "Số CCCD này đã có trong danh sách ngoại lệ đang hiệu lực."
                : "Số CCCD này đang có yêu cầu ngoại lệ chờ phê duyệt.",
          });
        }

        const created = await tx.bcaCccdException.create({
          data: {
            tenantId: params.tenantId,
            hotelId: params.hotelId,
            cccdHmac: params.cccdHmac,
            keyVersion: params.keyVersion,
            maskedCccd: params.maskedCccd,
            exemptionCategory: params.exemptionCategory,
            reason: params.reason,
            approvalStatus: initialStatus,
            createdByUserId: params.actorUserId,
            approvedByUserId: params.autoApprove ? params.actorUserId : null,
            approvedAt: params.autoApprove ? now : null,
            expiresAt: params.expiresAt,
          },
          select: {
            id: true,
            tenantId: true,
            hotelId: true,
            maskedCccd: true,
            keyVersion: true,
            exemptionCategory: true,
            reason: true,
            approvalStatus: true,
            approvedAt: true,
            revokedAt: true,
            revokeReason: true,
            expiresAt: true,
            createdAt: true,
            updatedAt: true,
            createdBy: { select: { id: true, fullName: true } },
            approvedBy: { select: { id: true, fullName: true } },
            revokedBy: { select: { id: true, fullName: true } },
            _count: { select: { queueItems: true } },
          },
        });

        await tx.bcaSubmissionAuditLog.create({
          data: {
            tenantId: params.tenantId,
            hotelId: params.hotelId,
            exceptionId: created.id,
            actorUserId: params.actorUserId,
            eventType: params.autoApprove ? "EXCEPTION_APPROVED" : "EXCEPTION_CREATED",
            nextStatus: initialStatus,
            reasonCode: params.exemptionCategory,
            message: params.autoApprove
              ? `Tạo và phê duyệt ngoại lệ CCCD ${params.maskedCccd}: ${params.reason}`.slice(
                  0,
                  500,
                )
              : `Tạo yêu cầu ngoại lệ CCCD ${params.maskedCccd} (chờ duyệt): ${params.reason}`.slice(
                  0,
                  500,
                ),
            traceId: params.traceId ?? null,
            metadataJson: {
              maskedCccd: params.maskedCccd,
              exemptionCategory: params.exemptionCategory,
              autoApproved: params.autoApprove,
              expiresAt: params.expiresAt?.toISOString() ?? null,
            },
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: params.actorUserId,
            tenantId: params.tenantId,
            action: params.autoApprove
              ? "BCA_CCCD_EXCEPTION_CREATED_AND_APPROVED"
              : "BCA_CCCD_EXCEPTION_CREATED",
            entityType: "BcaCccdException",
            entityId: created.id,
            metadata: {
              hotelId: params.hotelId,
              maskedCccd: params.maskedCccd,
              exemptionCategory: params.exemptionCategory,
            },
          },
        });

        return created;
      });
    } catch (error: unknown) {
      if (error instanceof ConflictException) throw error;
      if ((error as { code?: string })?.code === "P2002") {
        throw new ConflictException({
          code: "BCA_CCCD_EXCEPTION_EXISTS",
          message: "Số CCCD này đã có ngoại lệ đang hoạt động hoặc chờ phê duyệt.",
        });
      }
      throw kbttUnavailable();
    }
  }

  async updateExceptionApproval(params: {
    id: string;
    tenantId: string;
    hotelId: string;
    actorUserId: string;
    approvalStatus: "APPROVED" | "REJECTED";
    note?: string;
    traceId?: string;
  }) {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.bcaCccdException.findFirst({
        where: { id: params.id, tenantId: params.tenantId },
      });
      if (!existing) {
        throw new NotFoundException("Không tìm thấy bản ghi ngoại lệ CCCD.");
      }
      if (existing.approvalStatus !== "PENDING_APPROVAL") {
        throw new ConflictException({
          code: "BCA_EXCEPTION_ALREADY_DECIDED",
          message: "Chỉ có thể phê duyệt hoặc từ chối ngoại lệ đang ở trạng thái chờ duyệt.",
        });
      }

      const updated = await tx.bcaCccdException.update({
        where: { id: existing.id },
        data: {
          approvalStatus: params.approvalStatus,
          approvedByUserId: params.actorUserId,
          approvedAt: now,
          ...(params.approvalStatus === "REJECTED" && params.note
            ? { revokeReason: params.note }
            : {}),
        },
        select: {
          id: true,
          tenantId: true,
          hotelId: true,
          maskedCccd: true,
          keyVersion: true,
          exemptionCategory: true,
          reason: true,
          approvalStatus: true,
          approvedAt: true,
          revokedAt: true,
          revokeReason: true,
          expiresAt: true,
          createdAt: true,
          updatedAt: true,
          createdBy: { select: { id: true, fullName: true } },
          approvedBy: { select: { id: true, fullName: true } },
          revokedBy: { select: { id: true, fullName: true } },
          _count: { select: { queueItems: true } },
        },
      });

      await tx.bcaSubmissionAuditLog.create({
        data: {
          tenantId: params.tenantId,
          hotelId: params.hotelId,
          exceptionId: existing.id,
          actorUserId: params.actorUserId,
          eventType:
            params.approvalStatus === "APPROVED" ? "EXCEPTION_APPROVED" : "EXCEPTION_REJECTED",
          previousStatus: existing.approvalStatus,
          nextStatus: params.approvalStatus,
          message:
            params.note?.trim() ||
            (params.approvalStatus === "APPROVED"
              ? `Đã phê duyệt ngoại lệ CCCD ${existing.maskedCccd}.`
              : `Đã từ chối ngoại lệ CCCD ${existing.maskedCccd}.`),
          traceId: params.traceId ?? null,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: params.actorUserId,
          tenantId: params.tenantId,
          action:
            params.approvalStatus === "APPROVED"
              ? "BCA_CCCD_EXCEPTION_APPROVED"
              : "BCA_CCCD_EXCEPTION_REJECTED",
          entityType: "BcaCccdException",
          entityId: existing.id,
          metadata: {
            hotelId: params.hotelId,
            maskedCccd: existing.maskedCccd,
          },
        },
      });

      return updated;
    });
  }

  /** Soft-revoke an exception so historical queue & audit linkage stays intact. */
  async revokeException(params: {
    id: string;
    tenantId: string;
    hotelId: string;
    actorUserId: string;
    reason?: string;
    traceId?: string;
  }) {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.bcaCccdException.findFirst({
        where: { id: params.id, tenantId: params.tenantId },
      });
      if (!existing) {
        throw new NotFoundException("Không tìm thấy bản ghi ngoại lệ CCCD.");
      }
      if (existing.approvalStatus === "REVOKED") {
        return { revoked: true, id: existing.id, maskedCccd: existing.maskedCccd };
      }

      await tx.bcaCccdException.update({
        where: { id: existing.id },
        data: {
          approvalStatus: "REVOKED",
          revokedByUserId: params.actorUserId,
          revokedAt: now,
          revokeReason: params.reason?.trim() || "Quản lý thu hồi ngoại lệ.",
        },
      });

      await tx.bcaSubmissionAuditLog.create({
        data: {
          tenantId: params.tenantId,
          hotelId: params.hotelId,
          exceptionId: existing.id,
          actorUserId: params.actorUserId,
          eventType: "EXCEPTION_REVOKED",
          previousStatus: existing.approvalStatus,
          nextStatus: "REVOKED",
          message: params.reason?.trim() || `Đã thu hồi ngoại lệ CCCD ${existing.maskedCccd}.`,
          traceId: params.traceId ?? null,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: params.actorUserId,
          tenantId: params.tenantId,
          action: "BCA_CCCD_EXCEPTION_REVOKED",
          entityType: "BcaCccdException",
          entityId: existing.id,
          metadata: {
            hotelId: params.hotelId,
            maskedCccd: existing.maskedCccd,
          },
        },
      });

      return { revoked: true, id: existing.id, maskedCccd: existing.maskedCccd };
    });
  }

  async recordAuditLog(data: {
    tenantId: string;
    hotelId: string;
    queueItemId?: string | null;
    exceptionId?: string | null;
    sourceStayId?: string | null;
    occupantId?: string | null;
    eventType: BcaAuditEventType;
    actorUserId?: string | null;
    previousStatus?: string | null;
    nextStatus?: string | null;
    reasonCode?: string | null;
    message?: string | null;
    metadataJson?: Record<string, unknown>;
    traceId?: string | null;
  }): Promise<BcaSubmissionAuditLog> {
    return this.prisma.bcaSubmissionAuditLog.create({
      data: {
        tenantId: data.tenantId,
        hotelId: data.hotelId,
        queueItemId: data.queueItemId ?? null,
        exceptionId: data.exceptionId ?? null,
        sourceStayId: data.sourceStayId ?? null,
        occupantId: data.occupantId ?? null,
        eventType: data.eventType,
        actorUserId: data.actorUserId ?? null,
        previousStatus: data.previousStatus?.slice(0, 32) ?? null,
        nextStatus: data.nextStatus?.slice(0, 32) ?? null,
        reasonCode: data.reasonCode?.slice(0, 64) ?? null,
        message: data.message?.slice(0, 500) ?? null,
        traceId: data.traceId?.slice(0, 64) ?? null,
        ...(data.metadataJson ? { metadataJson: data.metadataJson as Prisma.InputJsonValue } : {}),
      },
    });
  }
}
