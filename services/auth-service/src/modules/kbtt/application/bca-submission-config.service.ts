import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { toYmd, VIETNAM_TIME_ZONE } from "../../../common/time/vietnam-temporal";
import { HotelAccessService } from "../../property/property-public";
import { computeCccdHmac, maskCccd } from "../domain/bca-cccd-exception.util";
import {
  type CreateBcaCccdExceptionInput,
  type ListBcaCccdExceptionsQuery,
  type ListBcaSubmissionsQuery,
  type PatchBcaSubmissionConfigInput,
  type ReconcileBcaSubmissionInput,
  type RetryBcaSubmissionInput,
  type RevokeBcaCccdExceptionInput,
  type UpdateBcaCccdExceptionApprovalInput,
} from "../domain/schemas/bca-submission-config.schema";
import { getKbttSubmissionDateContext } from "../domain/schemas/kbtt.schema";
import { BcaSubmissionRepository } from "../infrastructure/bca-submission.repository";
import { BcaTelemetryService } from "../infrastructure/bca-telemetry.service";
import { KbttRepository } from "../infrastructure/kbtt.repository";
import { BcaSubmissionWorkerService } from "./bca-submission-worker.service";

function maskOutboundPayload(raw: unknown): Record<string, unknown> | null {
  const first = Array.isArray(raw) ? raw[0] : raw;
  if (!first || typeof first !== "object" || Array.isArray(first)) return null;
  const copy: Record<string, unknown> = { ...(first as Record<string, unknown>) };
  if (typeof copy.soGiayTo === "string" && copy.soGiayTo.trim()) {
    copy.soGiayTo = maskCccd(copy.soGiayTo);
  }
  if (typeof copy.soHoChieu === "string" && copy.soHoChieu.trim()) {
    copy.soHoChieu = maskCccd(copy.soHoChieu);
  }
  return copy;
}

@Injectable()
export class BcaSubmissionConfigService {
  constructor(
    private readonly access: HotelAccessService,
    private readonly bcaRepository: BcaSubmissionRepository,
    private readonly kbttRepository: KbttRepository,
    @Optional() private readonly worker?: BcaSubmissionWorkerService,
    @Optional() private readonly telemetry?: BcaTelemetryService,
  ) {}

  private async resolveTenantScope(userId: string, roleId: string, hotelId: string) {
    const hotel = await this.access.assertHotelAccess(userId, roleId, hotelId);
    const tenantId = (hotel as { tenantId?: string }).tenantId;
    if (!tenantId) {
      const lookup = await this.bcaRepository.findHotelScope(hotelId);
      if (!lookup) {
        throw new NotFoundException("Không tìm thấy khách sạn.");
      }
      return lookup;
    }
    return { hotelId: hotel.id ?? hotelId, tenantId };
  }

  async getConfig(userId: string, roleId: string, hotelId: string) {
    const scope = await this.resolveTenantScope(userId, roleId, hotelId);
    const [config, connection] = await Promise.all([
      this.bcaRepository.getEffectiveConfig(scope.tenantId, scope.hotelId),
      this.kbttRepository.find(scope.hotelId),
    ]);
    const usageToday = await this.bcaRepository.getDailyUsage(
      scope.tenantId,
      scope.hotelId,
      config.dailySubmissionLimit,
    );

    return {
      tenantId: scope.tenantId,
      hotelId: scope.hotelId,
      dailySubmissionLimit: config.dailySubmissionLimit,
      isUnlimited: config.dailySubmissionLimit === null,
      backlogProcessingEnabled: config.backlogProcessingEnabled,
      dateNormalizationPolicy: config.dateNormalizationPolicy,
      batchSize: config.batchSize,
      maxConcurrency: config.maxConcurrency,
      rateLimitPerMinute: config.rateLimitPerMinute,
      maxRetryAttempts: config.maxRetryAttempts,
      retryBaseDelaySeconds: config.retryBaseDelaySeconds,
      retryMaxDelaySeconds: config.retryMaxDelaySeconds,
      timezone: config.timezone,
      autoSubmitEnabled: connection?.autoSubmitEnabled ?? false,
      connectionStatus: connection?.status ?? "DISCONNECTED",
      updatedAt: config.updatedAt ? config.updatedAt.toISOString() : null,
      usageToday,
    };
  }

  async patchConfig(
    userId: string,
    roleId: string,
    hotelId: string,
    patch: PatchBcaSubmissionConfigInput,
    traceId?: string,
  ) {
    const scope = await this.resolveTenantScope(userId, roleId, hotelId);
    const run = async (spanTraceId?: string) => {
      const saved = await this.bcaRepository.upsertConfig({
        tenantId: scope.tenantId,
        hotelId: scope.hotelId,
        actorUserId: userId,
        patch,
        traceId: spanTraceId,
      });
      const [connection, usageToday] = await Promise.all([
        this.kbttRepository.find(scope.hotelId),
        this.bcaRepository.getDailyUsage(scope.tenantId, scope.hotelId, saved.dailySubmissionLimit),
      ]);
      return {
        tenantId: scope.tenantId,
        hotelId: scope.hotelId,
        dailySubmissionLimit: saved.dailySubmissionLimit,
        isUnlimited: saved.dailySubmissionLimit === null,
        backlogProcessingEnabled: saved.backlogProcessingEnabled,
        dateNormalizationPolicy: saved.dateNormalizationPolicy,
        batchSize: saved.batchSize,
        maxConcurrency: saved.maxConcurrency,
        rateLimitPerMinute: saved.rateLimitPerMinute,
        maxRetryAttempts: saved.maxRetryAttempts,
        retryBaseDelaySeconds: saved.retryBaseDelaySeconds,
        retryMaxDelaySeconds: saved.retryMaxDelaySeconds,
        timezone: saved.timezone,
        autoSubmitEnabled: connection?.autoSubmitEnabled ?? false,
        connectionStatus: connection?.status ?? "DISCONNECTED",
        updatedAt: saved.updatedAt ? saved.updatedAt.toISOString() : null,
        usageToday,
      };
    };

    return this.telemetry
      ? this.telemetry.withSpan(
          "bca.config.patch",
          { tenantId: scope.tenantId, hotelId: scope.hotelId, actorUserId: userId },
          (ctx) => run(ctx.traceId),
          traceId,
        )
      : run(traceId);
  }

  async listSubmissions(
    userId: string,
    roleId: string,
    hotelId: string,
    query: ListBcaSubmissionsQuery,
  ) {
    const scope = await this.resolveTenantScope(userId, roleId, hotelId);
    const now = new Date();
    const dateCtx = getKbttSubmissionDateContext(now);
    const page = await this.bcaRepository.listSubmissions(scope.tenantId, query);

    return {
      ...page,
      items: page.items.map((item) => {
        const arrivalDayYmd = toYmd(item.originalCheckInAt, VIETNAM_TIME_ZONE);
        const withinBcaWindow =
          arrivalDayYmd === dateCtx.todayYmd || arrivalDayYmd === dateCtx.yesterdayYmd;
        return {
          id: item.id,
          sourceStayId: item.sourceStayId,
          occupantId: item.occupantId,
          declarationId: item.declarationId,
          declarationKind: item.declarationKind,
          guestName: item.occupant.fullName,
          nationality: item.occupant.nationality,
          roomNumber: item.sourceStay.room.roomNumber,
          reservationCode: item.sourceStay.reservationCode,
          stayStatus: item.sourceStay.status,
          originalCheckInAt: item.originalCheckInAt.toISOString(),
          originalCheckOutAt: item.originalCheckOutAt.toISOString(),
          originalCheckInDayYmd: arrivalDayYmd,
          withinBcaWindow,
          submissionStatus: item.submissionStatus,
          eligibilityWarningCode: item.eligibilityWarningCode,
          eligibilityWarningMessage: item.eligibilityWarningMessage,
          attemptCount: item.attemptCount,
          maxAttempts: item.maxAttempts,
          nextRetryAt: item.nextRetryAt ? item.nextRetryAt.toISOString() : null,
          lastAttemptAt: item.lastAttemptAt ? item.lastAttemptAt.toISOString() : null,
          lastErrorCode: item.lastErrorCode,
          lastError: item.lastError,
          submittedDayYmd: item.submittedDayYmd,
          submittedAt: item.submittedAt ? item.submittedAt.toISOString() : null,
          reconciledAt: item.reconciledAt ? item.reconciledAt.toISOString() : null,
          reconciliationNote: item.reconciliationNote,
          exception: item.exception,
          canRetry:
            item.submissionStatus === "FAILED" ||
            item.submissionStatus === "RETRY_WAIT" ||
            item.submissionStatus === "MANUAL_REVIEW",
          requiresAmbiguousConfirmation:
            item.submissionStatus === "MANUAL_REVIEW" &&
            item.eligibilityWarningCode === "RECONCILIATION_REQUIRED",
          createdAt: item.createdAt.toISOString(),
          updatedAt: item.updatedAt.toISOString(),
        };
      }),
    };
  }

  async getStatistics(userId: string, roleId: string, hotelId: string) {
    const scope = await this.resolveTenantScope(userId, roleId, hotelId);
    const [config, connection] = await Promise.all([
      this.bcaRepository.getEffectiveConfig(scope.tenantId, scope.hotelId),
      this.kbttRepository.find(scope.hotelId),
    ]);
    return this.bcaRepository.getStatistics({
      tenantId: scope.tenantId,
      hotelId: scope.hotelId,
      config,
      autoSubmitEnabled: connection?.autoSubmitEnabled ?? false,
      connectionStatus: connection?.status ?? "DISCONNECTED",
    });
  }

  async getSubmissionDetail(userId: string, roleId: string, hotelId: string, id: string) {
    const scope = await this.resolveTenantScope(userId, roleId, hotelId);
    const item = await this.bcaRepository.findSubmissionDetail(scope.tenantId, id);
    if (!item) {
      throw new NotFoundException("Không tìm thấy hồ sơ trong hàng đợi BCA.");
    }
    const dateCtx = getKbttSubmissionDateContext(new Date());
    const arrivalDayYmd = toYmd(item.originalCheckInAt, VIETNAM_TIME_ZONE);
    return {
      id: item.id,
      tenantId: item.tenantId,
      hotelId: item.hotelId,
      sourceStayId: item.sourceStayId,
      occupantId: item.occupantId,
      declarationId: item.declarationId,
      declarationKind: item.declarationKind,
      idempotencyKey: item.idempotencyKey,
      guestName: item.occupant.fullName,
      nationality: item.occupant.nationality,
      roomNumber: item.sourceStay.room.roomNumber,
      reservationCode: item.sourceStay.reservationCode,
      stayStatus: item.sourceStay.status,
      originalCheckInAt: item.originalCheckInAt.toISOString(),
      originalCheckOutAt: item.originalCheckOutAt.toISOString(),
      stayCheckedInAt: item.sourceStay.checkedInAt?.toISOString() ?? null,
      stayCheckedOutAt: item.sourceStay.checkedOutAt?.toISOString() ?? null,
      originalCheckInDayYmd: arrivalDayYmd,
      withinBcaWindow: arrivalDayYmd === dateCtx.todayYmd || arrivalDayYmd === dateCtx.yesterdayYmd,
      acceptedWindow: [dateCtx.yesterdayYmd, dateCtx.todayYmd],
      submissionStatus: item.submissionStatus,
      eligibilityWarningCode: item.eligibilityWarningCode,
      eligibilityWarningMessage: item.eligibilityWarningMessage,
      attemptCount: item.attemptCount,
      maxAttempts: item.maxAttempts,
      nextRetryAt: item.nextRetryAt ? item.nextRetryAt.toISOString() : null,
      lastAttemptAt: item.lastAttemptAt ? item.lastAttemptAt.toISOString() : null,
      lastErrorCode: item.lastErrorCode,
      lastError: item.lastError,
      outboundPayloadPreview: maskOutboundPayload(item.outboundPayloadJson),
      submittedDayYmd: item.submittedDayYmd,
      submittedAt: item.submittedAt ? item.submittedAt.toISOString() : null,
      reconciledAt: item.reconciledAt ? item.reconciledAt.toISOString() : null,
      reconciledByName: item.reconciledBy?.fullName ?? null,
      reconciliationNote: item.reconciliationNote,
      exception: item.exception
        ? {
            id: item.exception.id,
            maskedCccd: item.exception.maskedCccd,
            exemptionCategory: item.exception.exemptionCategory,
            reason: item.exception.reason,
            approvalStatus: item.exception.approvalStatus,
            approvedAt: item.exception.approvedAt?.toISOString() ?? null,
          }
        : null,
      auditLogs: item.auditLogs.map((log) => ({
        id: log.id,
        eventType: log.eventType,
        actorName: log.actor?.fullName ?? null,
        previousStatus: log.previousStatus,
        nextStatus: log.nextStatus,
        reasonCode: log.reasonCode,
        message: log.message,
        traceId: log.traceId,
        createdAt: log.createdAt.toISOString(),
      })),
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
    };
  }

  async retrySubmission(
    userId: string,
    roleId: string,
    hotelId: string,
    id: string,
    input: RetryBcaSubmissionInput,
    traceId?: string,
  ) {
    const scope = await this.resolveTenantScope(userId, roleId, hotelId);
    const existing = await this.bcaRepository.findSubmissionDetail(scope.tenantId, id);
    if (!existing) {
      throw new NotFoundException("Không tìm thấy hồ sơ trong hàng đợi BCA.");
    }
    if (existing.submissionStatus === "SUCCESS") {
      throw new ConflictException({
        code: "SUBMISSION_ALREADY_SUCCEEDED",
        message: "Hồ sơ này đã được gửi thành công lên BCA.",
      });
    }
    if (existing.submissionStatus === "PROCESSING") {
      throw new ConflictException({
        code: "SUBMISSION_IN_PROGRESS",
        message: "Hồ sơ đang trong quá trình gửi lên BCA.",
      });
    }
    if (
      existing.submissionStatus === "MANUAL_REVIEW" &&
      existing.eligibilityWarningCode === "RECONCILIATION_REQUIRED" &&
      !input.confirmReconciledNotOnBca
    ) {
      throw new ConflictException({
        code: "RECONCILIATION_CONFIRMATION_REQUIRED",
        message:
          "Lần gửi trước chưa rõ kết quả từ BCA. Vui lòng đối soát trên cổng BCA và xác nhận chưa có hồ sơ trước khi gửi lại.",
      });
    }

    const config = await this.bcaRepository.getEffectiveConfig(scope.tenantId, scope.hotelId);
    const dateCtx = getKbttSubmissionDateContext(new Date());
    const arrivalDayYmd = toYmd(existing.originalCheckInAt, VIETNAM_TIME_ZONE);
    if (
      config.dateNormalizationPolicy === "STRICT_WINDOW" &&
      arrivalDayYmd !== dateCtx.todayYmd &&
      arrivalDayYmd !== dateCtx.yesterdayYmd
    ) {
      throw new BadRequestException({
        code: "OUT_OF_DATE_WINDOW",
        message: `Ngày nhận phòng gốc (${arrivalDayYmd}) đã ngoài khung chấp nhận của BCA (${dateCtx.yesterdayYmd} – ${dateCtx.todayYmd}). Hãy dùng chức năng đối soát thủ công thay vì gửi tự động.`,
      });
    }

    const nextMaxAttempts = Math.max(config.maxRetryAttempts, existing.attemptCount + 1);
    const requeued = await this.bcaRepository.requeueForManualRetry({
      id: existing.id,
      tenantId: scope.tenantId,
      hotelId: scope.hotelId,
      actorUserId: userId,
      previousStatus: existing.submissionStatus,
      maxAttempts: nextMaxAttempts,
      reason: input.reason,
      bypassDailyLimit: input.bypassDailyLimit,
      confirmReconciledNotOnBca: input.confirmReconciledNotOnBca,
      traceId,
    });

    if (input.bypassDailyLimit && this.worker) {
      const reservation = await this.bcaRepository.tryReserveQuotaForDirectSubmit({
        tenantId: scope.tenantId,
        hotelId: scope.hotelId,
        dailyLimit: config.dailySubmissionLimit,
        bypassDailyLimit: true,
        queueItemId: requeued.id,
        actorUserId: userId,
        traceId,
      });
      if (reservation.allowed && reservation.claimToken) {
        const refreshed = await this.bcaRepository.findSubmissionDetail(
          scope.tenantId,
          requeued.id,
        );
        if (refreshed) {
          void this.worker
            .processClaimedItem(refreshed, reservation.claimToken, config, traceId, {
              requireAutoSubmitEnabled: false,
              actorUserId: userId,
            })
            .catch(() => null);
        }
        return {
          id: requeued.id,
          submissionStatus: "PROCESSING" as const,
          dispatchedImmediately: true,
          message: "Đã kích hoạt gửi lại hồ sơ (vượt giới hạn ngày theo xác nhận quản lý).",
        };
      }
    }

    const usage = await this.bcaRepository.getDailyUsage(
      scope.tenantId,
      scope.hotelId,
      config.dailySubmissionLimit,
    );
    const quotaReached =
      config.dailySubmissionLimit !== null &&
      usage.submittedCount + usage.inFlightCount >= config.dailySubmissionLimit;

    return {
      id: requeued.id,
      submissionStatus: requeued.submissionStatus,
      dispatchedImmediately: false,
      quotaReached,
      message: quotaReached
        ? `Đã xếp hàng gửi lại. Cơ sở đã đạt giới hạn ${config.dailySubmissionLimit} hồ sơ hôm nay nên hồ sơ sẽ được xử lý ở ngày tiếp theo.`
        : "Đã đưa hồ sơ trở lại hàng đợi FIFO để gửi lại tự động.",
    };
  }

  async reconcileSubmission(
    userId: string,
    roleId: string,
    hotelId: string,
    id: string,
    input: ReconcileBcaSubmissionInput,
    traceId?: string,
  ) {
    const scope = await this.resolveTenantScope(userId, roleId, hotelId);
    const updated = await this.bcaRepository.manuallyReconcile({
      id,
      tenantId: scope.tenantId,
      hotelId: scope.hotelId,
      actorUserId: userId,
      action: input.action,
      note: input.note,
      traceId,
    });
    return {
      id: updated.id,
      submissionStatus: updated.submissionStatus,
      reconciledAt: updated.reconciledAt?.toISOString() ?? null,
      reconciliationNote: updated.reconciliationNote,
    };
  }

  async listCccdExceptions(
    userId: string,
    roleId: string,
    hotelId: string,
    query: ListBcaCccdExceptionsQuery,
  ) {
    const scope = await this.resolveTenantScope(userId, roleId, hotelId);
    const page = await this.bcaRepository.listExceptions(scope.tenantId, query);
    return {
      ...page,
      items: page.items.map((row) => ({
        id: row.id,
        maskedCccd: row.maskedCccd,
        keyVersion: row.keyVersion,
        exemptionCategory: row.exemptionCategory,
        reason: row.reason,
        approvalStatus: row.approvalStatus,
        createdByName: row.createdBy?.fullName ?? null,
        approvedByName: row.approvedBy?.fullName ?? null,
        approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
        revokedByName: row.revokedBy?.fullName ?? null,
        revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
        revokeReason: row.revokeReason,
        expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
        skippedCount: row._count.queueItems,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
    };
  }

  async createCccdException(
    userId: string,
    roleId: string,
    hotelId: string,
    input: CreateBcaCccdExceptionInput,
    traceId?: string,
  ) {
    const scope = await this.resolveTenantScope(userId, roleId, hotelId);
    const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
    if (expiresAt && expiresAt.getTime() <= Date.now()) {
      throw new BadRequestException("Thời điểm hết hạn ngoại lệ phải nằm trong tương lai.");
    }

    const { hmac, keyVersion, maskedCccd } = computeCccdHmac(input.cccd, scope.tenantId);
    const created = await this.bcaRepository.createException({
      tenantId: scope.tenantId,
      hotelId: scope.hotelId,
      cccdHmac: hmac,
      keyVersion,
      maskedCccd,
      exemptionCategory: input.exemptionCategory,
      reason: input.reason,
      expiresAt,
      actorUserId: userId,
      autoApprove: input.autoApprove,
      traceId,
    });

    return {
      id: created.id,
      maskedCccd: created.maskedCccd,
      keyVersion: created.keyVersion,
      exemptionCategory: created.exemptionCategory,
      reason: created.reason,
      approvalStatus: created.approvalStatus,
      createdByName: created.createdBy?.fullName ?? null,
      approvedByName: created.approvedBy?.fullName ?? null,
      approvedAt: created.approvedAt ? created.approvedAt.toISOString() : null,
      revokedByName: created.revokedBy?.fullName ?? null,
      revokedAt: created.revokedAt ? created.revokedAt.toISOString() : null,
      revokeReason: created.revokeReason,
      expiresAt: created.expiresAt ? created.expiresAt.toISOString() : null,
      skippedCount: created._count.queueItems,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    };
  }

  async updateCccdExceptionApproval(
    userId: string,
    roleId: string,
    hotelId: string,
    id: string,
    input: UpdateBcaCccdExceptionApprovalInput,
    traceId?: string,
  ) {
    const scope = await this.resolveTenantScope(userId, roleId, hotelId);
    const updated = await this.bcaRepository.updateExceptionApproval({
      id,
      tenantId: scope.tenantId,
      hotelId: scope.hotelId,
      actorUserId: userId,
      approvalStatus: input.approvalStatus,
      note: input.note,
      traceId,
    });
    return {
      id: updated.id,
      maskedCccd: updated.maskedCccd,
      keyVersion: updated.keyVersion,
      exemptionCategory: updated.exemptionCategory,
      reason: updated.reason,
      approvalStatus: updated.approvalStatus,
      createdByName: updated.createdBy?.fullName ?? null,
      approvedByName: updated.approvedBy?.fullName ?? null,
      approvedAt: updated.approvedAt ? updated.approvedAt.toISOString() : null,
      revokedByName: updated.revokedBy?.fullName ?? null,
      revokedAt: updated.revokedAt ? updated.revokedAt.toISOString() : null,
      revokeReason: updated.revokeReason,
      expiresAt: updated.expiresAt ? updated.expiresAt.toISOString() : null,
      skippedCount: updated._count.queueItems,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async revokeCccdException(
    userId: string,
    roleId: string,
    hotelId: string,
    id: string,
    input: RevokeBcaCccdExceptionInput,
    traceId?: string,
  ) {
    const scope = await this.resolveTenantScope(userId, roleId, hotelId);
    return this.bcaRepository.revokeException({
      id,
      tenantId: scope.tenantId,
      hotelId: scope.hotelId,
      actorUserId: userId,
      reason: input.reason,
      traceId,
    });
  }
}
