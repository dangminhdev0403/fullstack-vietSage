import { Injectable, Logger, Optional } from "@nestjs/common";
import type { BcaSubmissionQueue, Prisma } from "@prisma/client";
import { toYmd, VIETNAM_TIME_ZONE } from "../../../common/time/vietnam-temporal";
import {
  classifyBcaSubmissionOutcome,
  computeExponentialBackoffMs,
} from "../domain/bca-backoff.util";
import { computeCccdHmac, extractCandidateVietnameseCccd } from "../domain/bca-cccd-exception.util";
import { getKbttSubmissionDateContext } from "../domain/schemas/kbtt.schema";
import {
  BcaSubmissionRepository,
  type EffectiveBcaSubmissionConfig,
} from "../infrastructure/bca-submission.repository";
import { BcaTelemetryService } from "../infrastructure/bca-telemetry.service";
import { KbttRepository } from "../infrastructure/kbtt.repository";
import { KbttService } from "./kbtt.service";

/**
 * In-process sliding-window rate limiter per tenant to avoid bursting the BCA API.
 * Multi-worker global safety is additionally protected by KbttDeliveryLease + DB quota locks.
 */
class TenantRateWindow {
  private readonly timestamps = new Map<string, number[]>();

  consumeSlot(tenantId: string, limitPerMinute: number, nowMs: number = Date.now()): boolean {
    const windowStart = nowMs - 60_000;
    const list = (this.timestamps.get(tenantId) ?? []).filter((t) => t > windowStart);
    if (list.length >= limitPerMinute) {
      this.timestamps.set(tenantId, list);
      return false;
    }
    list.push(nowMs);
    this.timestamps.set(tenantId, list);
    return true;
  }

  msUntilNextSlot(tenantId: string, limitPerMinute: number, nowMs: number = Date.now()): number {
    const windowStart = nowMs - 60_000;
    const list = (this.timestamps.get(tenantId) ?? []).filter((t) => t > windowStart);
    if (list.length < limitPerMinute || list.length === 0) return 0;
    return Math.max(1_000, list[0] + 60_000 - nowMs);
  }
}

@Injectable()
export class BcaSubmissionWorkerService {
  private readonly logger = new Logger(BcaSubmissionWorkerService.name);
  private readonly rateWindow = new TenantRateWindow();
  private running = false;

  constructor(
    private readonly bcaRepository: BcaSubmissionRepository,
    private readonly kbttRepository: KbttRepository,
    private readonly kbttService: KbttService,
    @Optional() private readonly telemetry?: BcaTelemetryService,
  ) {}

  async tick(now: Date = new Date()): Promise<{
    recovered: number;
    materialized: number;
    expiredFlagged: number;
    processed: number;
  }> {
    if (this.running) {
      return { recovered: 0, materialized: 0, expiredFlagged: 0, processed: 0 };
    }
    this.running = true;
    const traceId = this.telemetry?.newTraceId();
    try {
      const recovered = await this.bcaRepository.recoverStaleLeases(now, traceId);
      const materialized = await this.bcaRepository.materializePendingCheckInEvents(100, traceId);
      const actionable = await this.bcaRepository.findActionableTenants(now, 50);

      let expiredFlagged = 0;
      let processed = 0;
      const dateCtx = getKbttSubmissionDateContext(now);

      for (const scope of actionable) {
        try {
          const config = await this.bcaRepository.getEffectiveConfig(scope.tenantId, scope.hotelId);
          // Surface expired date-window warnings immediately even when quota is full or paused.
          if (config.dateNormalizationPolicy === "STRICT_WINDOW") {
            expiredFlagged += await this.bcaRepository.markExpiredWindowItemsForTenant({
              tenantId: scope.tenantId,
              hotelId: scope.hotelId,
              yesterdayYmd: dateCtx.yesterdayYmd,
              todayYmd: dateCtx.todayYmd,
              traceId,
            });
          }

          if (!config.backlogProcessingEnabled) {
            continue;
          }

          const connection = await this.kbttRepository.find(scope.hotelId);
          if (!connection || connection.status !== "CONNECTED" || !connection.autoSubmitEnabled) {
            continue;
          }

          const count = await this.processTenantBatch(
            scope.tenantId,
            scope.hotelId,
            config,
            now,
            traceId,
          );
          processed += count;
        } catch (error: unknown) {
          this.logger.warn(
            `BCA backlog worker skipped tenant ${scope.tenantId}: ${
              error instanceof Error ? error.message : "unknown error"
            }`,
          );
        }
      }

      if (recovered > 0 || materialized > 0 || expiredFlagged > 0 || processed > 0) {
        this.telemetry?.recordEvent("bca.worker.tick", {
          traceId,
          recovered,
          materialized,
          expiredFlagged,
          processed,
        });
      }

      return { recovered, materialized, expiredFlagged, processed };
    } finally {
      this.running = false;
    }
  }

  async processTenantBatch(
    tenantId: string,
    hotelId: string,
    config: EffectiveBcaSubmissionConfig,
    now: Date = new Date(),
    traceId?: string,
  ): Promise<number> {
    const batch = await this.bcaRepository.claimNextBatchForTenant({
      tenantId,
      hotelId,
      dailyLimit: config.dailySubmissionLimit,
      batchSize: config.batchSize,
      now,
      traceId,
    });

    if (batch.claimed.length === 0) {
      if (batch.quotaReached) {
        this.telemetry?.recordEvent("bca.quota.reached", {
          traceId,
          tenantId,
          hotelId,
          dailyLimit: config.dailySubmissionLimit,
          usedToday: batch.usedToday,
        });
      }
      return 0;
    }

    const concurrency = Math.min(5, Math.max(1, config.maxConcurrency));
    let index = 0;
    let processed = 0;

    const runWorker = async () => {
      while (index < batch.claimed.length) {
        const current = batch.claimed[index++];
        if (!current) break;
        await this.processClaimedItem(current, batch.claimToken, config, traceId);
        processed += 1;
      }
    };

    const workers = Array.from({ length: Math.min(concurrency, batch.claimed.length) }, runWorker);
    await Promise.all(workers);
    return processed;
  }

  async processClaimedItem(
    item: BcaSubmissionQueue,
    claimToken: string,
    config: EffectiveBcaSubmissionConfig,
    traceId?: string,
    options?: { requireAutoSubmitEnabled?: boolean; actorUserId?: string | null },
  ): Promise<void> {
    const run = async (spanTraceId?: string) => {
      const now = new Date();

      // 1. Check approved CCCD exemption before contacting BCA (fail closed if approved rows exist without HMAC key).
      const occupant = await this.kbttRepository.findOccupant(item.hotelId, item.occupantId);
      if (!occupant) {
        await this.bcaRepository.settleClaimedItem({
          id: item.id,
          tenantId: item.tenantId,
          hotelId: item.hotelId,
          claimToken,
          nextStatus: "MANUAL_REVIEW",
          auditEvent: "FAILED_PERMANENT",
          lastErrorCode: "OCCUPANT_NOT_FOUND",
          lastError: "Không tìm thấy thông tin khách lưu trú trong hệ thống.",
          warningCode: "OCCUPANT_NOT_FOUND",
          warningMessage: "Không tìm thấy khách lưu trú tương ứng; cần kiểm tra thủ công.",
          actorUserId: options?.actorUserId ?? null,
          traceId: spanTraceId,
        });
        return;
      }

      const latestDecl = await this.kbttRepository.findLatestDeclaration(
        item.hotelId,
        item.occupantId,
      );
      if (latestDecl?.status === "SUBMITTED") {
        const submittedAt = latestDecl.submittedAt ?? now;
        await this.bcaRepository.settleClaimedItem({
          id: item.id,
          tenantId: item.tenantId,
          hotelId: item.hotelId,
          claimToken,
          nextStatus: "SUCCESS",
          auditEvent: "SUBMITTED",
          declarationId: latestDecl.id,
          submittedAt,
          submittedDayYmd: toYmd(submittedAt, VIETNAM_TIME_ZONE),
          warningCode: null,
          warningMessage: "Hồ sơ đã được xác nhận gửi thành công trước đó.",
          actorUserId: options?.actorUserId ?? null,
          traceId: spanTraceId,
        });
        return;
      }

      const hasExceptions = await this.bcaRepository.hasApprovedExceptions(item.tenantId, now);
      if (hasExceptions) {
        const candidateCccd = extractCandidateVietnameseCccd({
          declarationKind: item.declarationKind,
          draft:
            latestDecl?.draftPayloadJson &&
            typeof latestDecl.draftPayloadJson === "object" &&
            !Array.isArray(latestDecl.draftPayloadJson)
              ? latestDecl.draftPayloadJson
              : null,
          occupantIdentityNumber: occupant.identityNumber,
        });
        if (candidateCccd) {
          let hmacInfo: ReturnType<typeof computeCccdHmac>;
          try {
            hmacInfo = computeCccdHmac(candidateCccd, item.tenantId);
          } catch {
            // Fail closed: do not send when approved exemptions exist but HMAC key is unavailable.
            const delayMs = computeExponentialBackoffMs({
              attemptCount: item.attemptCount,
              baseDelaySeconds: config.retryBaseDelaySeconds,
              maxDelaySeconds: config.retryMaxDelaySeconds,
            });
            await this.bcaRepository.settleClaimedItem({
              id: item.id,
              tenantId: item.tenantId,
              hotelId: item.hotelId,
              claimToken,
              nextStatus: "RETRY_WAIT",
              auditEvent: "FAILED_TRANSIENT",
              nextRetryAt: new Date(now.getTime() + delayMs),
              lastErrorCode: "KBTT_UNAVAILABLE",
              lastError: "Không thể kiểm tra danh sách miễn trừ CCCD do thiếu khóa HMAC.",
              warningCode: "KBTT_UNAVAILABLE",
              warningMessage: "Tạm hoãn gửi để đảm bảo không gửi nhầm hồ sơ thuộc diện miễn trừ.",
              actorUserId: options?.actorUserId ?? null,
              traceId: spanTraceId,
            });
            return;
          }

          const matchedException = await this.bcaRepository.findActiveApprovedException(
            item.tenantId,
            hmacInfo.hmac,
            hmacInfo.keyVersion,
            now,
          );
          if (matchedException) {
            await this.bcaRepository.settleClaimedItem({
              id: item.id,
              tenantId: item.tenantId,
              hotelId: item.hotelId,
              claimToken,
              nextStatus: "SKIPPED_EXEMPT",
              auditEvent: "SKIPPED_CCCD_EXCEPTION",
              declarationId: latestDecl?.id ?? item.declarationId,
              exceptionId: matchedException.id,
              warningCode: "CCCD_EXEMPT_APPROVED",
              warningMessage:
                `Bỏ qua gửi theo ngoại lệ CCCD đã duyệt (${matchedException.maskedCccd} · ${matchedException.exemptionCategory}): ${matchedException.reason}`.slice(
                  0,
                  500,
                ),
              actorUserId: options?.actorUserId ?? null,
              traceId: spanTraceId,
              metadataJson: {
                exceptionId: matchedException.id,
                maskedCccd: matchedException.maskedCccd,
                exemptionCategory: matchedException.exemptionCategory,
              },
            });
            return;
          }
        }
      }

      // 2. Per-tenant rate limiting before outbound HTTP dispatch
      if (!this.rateWindow.consumeSlot(item.tenantId, config.rateLimitPerMinute, now.getTime())) {
        const waitMs = this.rateWindow.msUntilNextSlot(
          item.tenantId,
          config.rateLimitPerMinute,
          now.getTime(),
        );
        await this.bcaRepository.settleClaimedItem({
          id: item.id,
          tenantId: item.tenantId,
          hotelId: item.hotelId,
          claimToken,
          nextStatus: "RETRY_WAIT",
          auditEvent: "FAILED_TRANSIENT",
          nextRetryAt: new Date(now.getTime() + waitMs),
          lastErrorCode: "LOCAL_RATE_LIMITED",
          lastError: `Đang điều tiết tốc độ gửi (${config.rateLimitPerMinute} hồ sơ/phút).`,
          warningCode: "LOCAL_RATE_LIMITED",
          warningMessage: "Tự động gửi tiếp ở khung giây kế tiếp.",
          actorUserId: options?.actorUserId ?? null,
          traceId: spanTraceId,
        });
        return;
      }

      // 3. Dispatch through KbttService (reuses full fencing, reconciliation, lease, token recovery)
      const dispatched = await this.kbttService.dispatchQueuedInitialDeclaration({
        hotelId: item.hotelId,
        occupantId: item.occupantId,
        declarationKind: item.declarationKind,
        dateNormalizationPolicy: config.dateNormalizationPolicy,
        requireAutoSubmitEnabled: options?.requireAutoSubmitEnabled ?? true,
      });

      const classified = classifyBcaSubmissionOutcome(
        dispatched.outcome,
        item.attemptCount,
        item.maxAttempts || config.maxRetryAttempts,
      );
      const finishedAt = new Date();
      const outboundPayloadJson = dispatched.outboundPayload
        ? (dispatched.outboundPayload as Prisma.InputJsonValue)
        : undefined;

      if (classified.nextStatus === "SUCCESS") {
        await this.bcaRepository.settleClaimedItem({
          id: item.id,
          tenantId: item.tenantId,
          hotelId: item.hotelId,
          claimToken,
          nextStatus: "SUCCESS",
          auditEvent: "SUBMITTED",
          declarationId: dispatched.declarationId ?? item.declarationId,
          outboundPayloadJson,
          submittedAt: finishedAt,
          submittedDayYmd: toYmd(finishedAt, VIETNAM_TIME_ZONE),
          lastErrorCode: null,
          lastError: null,
          warningCode: null,
          warningMessage: null,
          actorUserId: options?.actorUserId ?? null,
          traceId: spanTraceId,
        });
        return;
      }

      if (classified.nextStatus === "RETRY_WAIT") {
        const delayMs = computeExponentialBackoffMs({
          attemptCount: item.attemptCount,
          baseDelaySeconds: config.retryBaseDelaySeconds,
          maxDelaySeconds: config.retryMaxDelaySeconds,
          retryAfterMs: classified.retryAfterMs,
        });
        const nextRetryAt = new Date(finishedAt.getTime() + delayMs);
        await this.bcaRepository.settleClaimedItem({
          id: item.id,
          tenantId: item.tenantId,
          hotelId: item.hotelId,
          claimToken,
          nextStatus: "RETRY_WAIT",
          auditEvent: "FAILED_TRANSIENT",
          declarationId: dispatched.declarationId ?? item.declarationId,
          outboundPayloadJson,
          nextRetryAt,
          lastErrorCode: classified.code,
          lastError: dispatched.outcome.message,
          warningCode: classified.code,
          warningMessage: dispatched.outcome.message,
          actorUserId: options?.actorUserId ?? null,
          traceId: spanTraceId,
          metadataJson: { delayMs, nextRetryAt: nextRetryAt.toISOString() },
        });
        return;
      }

      await this.bcaRepository.settleClaimedItem({
        id: item.id,
        tenantId: item.tenantId,
        hotelId: item.hotelId,
        claimToken,
        nextStatus: classified.nextStatus,
        auditEvent: classified.auditEvent,
        declarationId: dispatched.declarationId ?? item.declarationId,
        outboundPayloadJson,
        lastErrorCode: classified.code,
        lastError: dispatched.outcome.message,
        warningCode: classified.warningCode,
        warningMessage: dispatched.outcome.message,
        actorUserId: options?.actorUserId ?? null,
        traceId: spanTraceId,
      });
    };

    if (this.telemetry) {
      await this.telemetry.withSpan(
        "bca.queue.dispatch_item",
        {
          tenantId: item.tenantId,
          hotelId: item.hotelId,
          queueItemId: item.id,
          attemptCount: item.attemptCount,
        },
        (ctx) => run(ctx.traceId),
        traceId,
      );
    } else {
      await run(traceId);
    }
  }
}
