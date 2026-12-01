import { Inject, Injectable, Optional } from "@nestjs/common";
import {
  DomainEventStatus,
  GuestRequestActorType,
  GuestRequestNotificationStatus,
  GuestRequestStatus,
  NotificationProvider,
} from "@prisma/client";
import { AppLogger } from "../../../common/logging/app-logger.service";
import { PrismaService } from "../../../prisma/prisma.service";
import {
  GUEST_REQUEST_EVENT_PUBLISHER,
  NOOP_GUEST_REQUEST_EVENT_PUBLISHER,
  type GuestRequestEventPublisher,
} from "../../../shared/events";

type InlineKeyboard = { inline_keyboard: Array<Array<{ text: string; callback_data: string }>> };

type TelegramCallbackQuery = {
  id: string;
  data?: string;
  from?: { id?: number; first_name?: string; last_name?: string; username?: string };
};

const STATUS_LABELS: Record<string, string> = {
  NEW: "Mới",
  CONFIRMED: "Đã xác nhận",
  PENDING: "Chờ xử lý",
  ACCEPTED: "Đã nhận xử lý",
  ON_THE_WAY: "Đang đến",
  IN_PROGRESS: "Đang thực hiện",
  COMPLETED: "Hoàn thành",
  REJECTED: "Từ chối",
  CREATED: "Mới",
  ACKNOWLEDGED: "Đã ghi nhận",
  CANCELLED: "Đã hủy",
  FAILED: "Thất bại",
};

@Injectable()
export class TelegramNotificationService {
  private readonly timeoutMs = 8000;
  private readonly guestRequestEventPublisher: GuestRequestEventPublisher;

  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: AppLogger,
    @Optional()
    @Inject(GUEST_REQUEST_EVENT_PUBLISHER)
    guestRequestEventPublisher?: GuestRequestEventPublisher,
  ) {
    this.guestRequestEventPublisher =
      guestRequestEventPublisher ?? NOOP_GUEST_REQUEST_EVENT_PUBLISHER;
  }

  async sendServiceRequestNotification(guestRequestId: string): Promise<void> {
    this.logger.info("Telegram notification started", {
      module: "telegram",
      service: TelegramNotificationService.name,
      event: "TELEGRAM_NOTIFY_START",
      guestRequestId,
    });
    const request = await this.loadRequest(guestRequestId);
    if (!request?.serviceItem?.category) return;

    const route = await this.findRoute(request.hotelId, request.serviceItem.categoryId);
    if (!route) {
      this.logger.warn("Telegram route not found", {
        module: "telegram",
        service: TelegramNotificationService.name,
        event: "TELEGRAM_ROUTE_NOT_FOUND",
        guestRequestId,
        hotelId: request.hotelId,
      });
      return;
    }

    const notification = await this.prisma.guestRequestNotification.upsert({
      where: {
        guestRequestId_provider: { guestRequestId, provider: NotificationProvider.TELEGRAM },
      },
      create: {
        guestRequestId,
        provider: NotificationProvider.TELEGRAM,
        routeId: route.id,
        telegramChatId: route.telegramChatId,
        status: GuestRequestNotificationStatus.PENDING,
      },
      update: { routeId: route.id, telegramChatId: route.telegramChatId },
    });

    if (
      notification.status === GuestRequestNotificationStatus.SENT &&
      notification.telegramMessageId
    )
      return;

    try {
      const response = await this.callTelegram<{ result?: { message_id?: number } }>(
        "sendMessage",
        {
          chat_id: route.telegramChatId,
          text: this.buildMessage(request),
          reply_markup: this.buildInlineKeyboard(request),
        },
      );
      const messageId = response.result?.message_id ? String(response.result.message_id) : null;
      await this.prisma.guestRequestNotification.update({
        where: { id: notification.id },
        data: {
          status: GuestRequestNotificationStatus.SENT,
          telegramMessageId: messageId,
          errorMessage: null,
          sentAt: new Date(),
        },
      });
      this.logger.info("Telegram notification sent", {
        module: "telegram",
        service: TelegramNotificationService.name,
        event: "TELEGRAM_NOTIFY_SUCCESS",
        guestRequestId,
        hotelId: request.hotelId,
        routeId: route.id,
        telegramMessageId: messageId,
      });
    } catch (error) {
      await this.prisma.guestRequestNotification.update({
        where: { id: notification.id },
        data: {
          status: GuestRequestNotificationStatus.FAILED,
          errorMessage: this.errorMessage(error),
        },
      });
      this.logger.error(error, {
        module: "telegram",
        service: TelegramNotificationService.name,
        event: "TELEGRAM_NOTIFY_FAILED",
        guestRequestId,
        hotelId: request.hotelId,
        routeId: route.id,
      });
    }
  }

  buildMessage(
    request: NonNullable<Awaited<ReturnType<TelegramNotificationService["loadRequest"]>>>,
  ): string {
    return [
      "🔔 Yêu cầu dịch vụ mới",
      "",
      `🏨 Khách sạn: ${request.hotel.name}`,
      `🚪 Phòng: ${request.room.roomNumber || request.room.code}`,
      `🧾 Nhóm dịch vụ: ${request.serviceItem?.category?.name ?? "-"}`,
      `🛎 Dịch vụ: ${request.serviceItem?.name ?? request.title ?? "-"}`,
      `🔢 Số lượng: ${request.quantity}`,
      `📝 Ghi chú: ${request.description ?? "-"}`,
      "",
      `Mã yêu cầu: ${request.id}`,
      `Trạng thái: ${STATUS_LABELS[request.status] ?? request.status}`,
      `Thời gian: ${request.createdAt.toISOString()}`,
    ].join("\n");
  }

  buildInlineKeyboard(request: {
    id: string;
    status: GuestRequestStatus;
  }): InlineKeyboard | undefined {
    if (request.status !== GuestRequestStatus.PENDING) {
      return undefined;
    }
    return {
      inline_keyboard: [
        [{ text: "✅ Confirm", callback_data: `guest_request:confirm:${request.id}` }],
      ],
    };
  }

  async editServiceRequestMessage(
    notification: { telegramChatId: string; telegramMessageId: string | null },
    request: NonNullable<Awaited<ReturnType<TelegramNotificationService["loadRequest"]>>>,
  ): Promise<void> {
    if (!notification.telegramMessageId) return;
    await this.callTelegram("editMessageText", {
      chat_id: notification.telegramChatId,
      message_id: notification.telegramMessageId,
      text: this.buildConfirmedMessage(request),
      reply_markup: { inline_keyboard: [] },
    });
  }

  async answerCallbackQuery(callbackQueryId: string, text: string): Promise<void> {
    await this.callTelegram("answerCallbackQuery", { callback_query_id: callbackQueryId, text });
  }

  async handleCallback(callbackQuery: TelegramCallbackQuery): Promise<void> {
    this.logger.info("Telegram callback received", {
      module: "telegram",
      service: TelegramNotificationService.name,
      event: "TELEGRAM_CALLBACK_RECEIVED",
    });
    const parts = String(callbackQuery.data ?? "").split(":");
    if (parts[0] !== "guest_request" || parts[1] !== "confirm" || !parts[2]) {
      await this.answerCallbackQuery(callbackQuery.id, "Invalid button.");
      return;
    }

    const requestId = parts[2];
    const staffName = this.telegramStaffName(callbackQuery);
    const confirmedAt = new Date();
    const acknowledged = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.guestRequest.findUnique({
        where: { id: requestId },
        select: {
          status: true,
          hotelId: true,
          hotel: { select: { tenantId: true } },
        },
      });
      if (!existing) return false;

      const result = await tx.guestRequest.updateMany({
        where: {
          id: requestId,
          status: { in: [GuestRequestStatus.PENDING] },
        },
        data: { status: GuestRequestStatus.ACKNOWLEDGED, confirmedBy: staffName, confirmedAt },
      });
      if (result.count === 0) return false;

      await tx.guestRequestEvent.create({
        data: {
          requestId,
          hotelId: existing.hotelId,
          actorType: GuestRequestActorType.SYSTEM,
          eventType: "REQUEST_UPDATED",
          fromStatus: existing.status,
          toStatus: GuestRequestStatus.ACKNOWLEDGED,
          note: `Acknowledged via Telegram by ${staffName}`,
        },
      });
      await tx.domainEvent.create({
        data: {
          eventType: "REQUEST_UPDATED",
          aggregateType: "GuestRequest",
          aggregateId: requestId,
          hotelId: existing.hotelId,
          tenantId: existing.hotel.tenantId,
          payload: {
            requestId,
            fromStatus: existing.status,
            toStatus: GuestRequestStatus.ACKNOWLEDGED,
            source: "TELEGRAM",
          },
          status: DomainEventStatus.PENDING,
        },
      });
      return true;
    });
    if (!acknowledged) {
      await this.answerCallbackQuery(callbackQuery.id, "This request has already been confirmed.");
      this.logger.warn("Telegram callback ignored", {
        module: "telegram",
        service: TelegramNotificationService.name,
        event: "TELEGRAM_CALLBACK_IGNORED",
        guestRequestId: requestId,
      });
      return;
    }

    await this.answerCallbackQuery(callbackQuery.id, "Request confirmed.");
    const [updated, notification] = await Promise.all([
      this.loadRequest(requestId),
      this.prisma.guestRequestNotification.findUnique({
        where: {
          guestRequestId_provider: {
            guestRequestId: requestId,
            provider: NotificationProvider.TELEGRAM,
          },
        },
      }),
    ]);

    if (updated) {
      this.guestRequestEventPublisher.publishGuestRequestUpdated({
        hotelId: updated.hotelId,
        sessionId: updated.sessionId,
        requestId,
        roomId: updated.roomId,
        ownerRequest: this.toRealtimeOwnerRequest(updated),
        guestRequest: this.toRealtimeGuestRequest(updated),
      });
    }

    if (updated && notification) {
      this.editServiceRequestMessage(notification, updated).catch((error) =>
        this.logger.error(error, {
          module: "telegram",
          event: "TELEGRAM_NOTIFY_FAILED",
          guestRequestId: requestId,
          telegramMessageId: notification.telegramMessageId,
        }),
      );
    }
    this.logger.info("Telegram status updated", {
      module: "telegram",
      service: TelegramNotificationService.name,
      event: "TELEGRAM_CALLBACK_STATUS_UPDATED",
      guestRequestId: requestId,
    });
  }

  private buildConfirmedMessage(
    request: NonNullable<Awaited<ReturnType<TelegramNotificationService["loadRequest"]>>>,
  ): string {
    return [
      this.buildMessage(request),
      "",
      "🟢 Confirmed",
      `Staff: ${request.confirmedBy ?? "-"}`,
      `Confirmed at: ${request.confirmedAt?.toISOString() ?? "-"}`,
    ].join("\n");
  }

  private telegramStaffName(callbackQuery: TelegramCallbackQuery): string {
    const from = callbackQuery.from;
    if (!from) return "Telegram staff";
    const fullName = [from.first_name, from.last_name].filter(Boolean).join(" ").trim();
    return fullName || (from.username ? `@${from.username}` : `Telegram ${from.id ?? "staff"}`);
  }

  private async loadRequest(guestRequestId: string) {
    return this.prisma.guestRequest.findUnique({
      where: { id: guestRequestId },
      include: { hotel: true, room: true, serviceItem: { include: { category: true } } },
    });
  }

  private async findRoute(hotelId: string, serviceCategoryId: string | null) {
    return (
      (serviceCategoryId
        ? await this.prisma.notificationRoute.findFirst({
            where: {
              hotelId,
              purpose: "SERVICE_REQUEST",
              serviceCategoryId,
              isActive: true,
            },
          })
        : null) ??
      (await this.prisma.notificationRoute.findFirst({
        where: {
          hotelId,
          purpose: "SERVICE_REQUEST",
          serviceCategoryId: null,
          isActive: true,
        },
      }))
    );
  }

  private toRealtimeOwnerRequest(
    request: NonNullable<Awaited<ReturnType<TelegramNotificationService["loadRequest"]>>>,
  ) {
    return {
      id: request.id,
      displayName: request.serviceItem?.name ?? request.title ?? "Request",
      status: request.status,
      quantity: request.quantity,
      description: request.description,
      createdAt: request.createdAt.toISOString(),
      roomNumber: request.room.roomNumber,
      categoryName: request.serviceItem?.category?.name ?? null,
    };
  }

  private toRealtimeGuestRequest(
    request: NonNullable<Awaited<ReturnType<TelegramNotificationService["loadRequest"]>>>,
  ) {
    return {
      id: request.id,
      service: { id: request.serviceItem?.id ?? null, name: request.serviceItem?.name ?? null },
      status: request.status,
      quantity: request.quantity,
      note: request.description,
      answer: null,
      createdAt: request.createdAt,
    };
  }

  private scrubBotToken(text: string): string {
    return text.replace(/bot[^/\s]+/gi, "bot[REDACTED]");
  }

  async callTelegram<T>(method: string, body: unknown): Promise<T> {
    const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
    if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not configured");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const payload = (await response.json().catch(() => ({}))) as T & {
        ok?: boolean;
        description?: string;
      };
      if (!response.ok || payload.ok === false) {
        throw new Error(this.scrubBotToken(payload.description ?? `Telegram ${method} failed`));
      }
      return payload;
    } catch (error) {
      if (error instanceof Error) {
        throw new Error(this.scrubBotToken(error.message));
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  async callTelegramMultipart<T>(method: string, formData: FormData): Promise<T> {
    const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
    if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not configured");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), Math.max(this.timeoutMs, 15_000));
    try {
      const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });
      const payload = (await response.json().catch(() => ({}))) as T & {
        ok?: boolean;
        description?: string;
      };
      if (!response.ok || payload.ok === false) {
        throw new Error(this.scrubBotToken(payload.description ?? `Telegram ${method} failed`));
      }
      return payload;
    } catch (error) {
      if (error instanceof Error) {
        throw new Error(this.scrubBotToken(error.message));
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error
      ? this.scrubBotToken(error.message).slice(0, 1000)
      : "Unknown Telegram error";
  }

  escapeHtml(text: string): string {
    return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  formatKbttSummaryMessage(summary: {
    hotelName: string;
    scheduledTime: string;
    totalEligible: number;
    successCount: number;
    failureCount: number;
    unknownCount: number;
    isDryRun: boolean;
    directSuccessCount?: number;
    reconciledSuccessCount?: number;
    validationFailureCount?: number;
    bcaRejectionCount?: number;
    transientExhaustedCount?: number;
  }): string {
    const badge = summary.isDryRun ? "🧪 [DRY RUN - THỬ NGHIỆM]" : "🚀 [TỰ ĐỘNG NỘP C06 BCA]";
    const hasDetailedBreakdown =
      summary.directSuccessCount !== undefined ||
      summary.reconciledSuccessCount !== undefined ||
      summary.validationFailureCount !== undefined ||
      summary.bcaRejectionCount !== undefined ||
      summary.transientExhaustedCount !== undefined;

    const lines = [
      `<b>${badge} - BÁO CÁO KHAI BÁO TẠM TRÚ</b>`,
      `🏢 <b>Khách sạn:</b> ${this.escapeHtml(summary.hotelName)}`,
      `⏰ <b>Thời điểm nộp:</b> ${this.escapeHtml(summary.scheduledTime)}`,
      ``,
      `📊 <b>Kết quả tổng hợp:</b>`,
      `• Tổng số hồ sơ đủ điều kiện: <b>${summary.totalEligible}</b>`,
      `• Thành công: <b>${summary.successCount}</b> ✅`,
    ];

    if (hasDetailedBreakdown) {
      if ((summary.directSuccessCount ?? 0) > 0) {
        lines.push(`  ├ Trực tiếp: <b>${summary.directSuccessCount ?? 0}</b>`);
      }
      if ((summary.reconciledSuccessCount ?? 0) > 0) {
        lines.push(`  └ Đối soát tự động: <b>${summary.reconciledSuccessCount ?? 0}</b> ⚡`);
      }
      lines.push(`• Thất bại / Lỗi nghiệp vụ: <b>${summary.failureCount}</b> ❌`);
      if ((summary.validationFailureCount ?? 0) > 0) {
        lines.push(`  ├ Lỗi dữ liệu/form: <b>${summary.validationFailureCount ?? 0}</b>`);
      }
      if ((summary.bcaRejectionCount ?? 0) > 0) {
        lines.push(`  └ BCA từ chối: <b>${summary.bcaRejectionCount ?? 0}</b>`);
      }
      lines.push(`• Chưa rõ trạng thái (Timeout): <b>${summary.unknownCount}</b> ⚠️`);
      if ((summary.transientExhaustedCount ?? 0) > 0) {
        lines.push(`  └ Cần kiểm tra: <b>${summary.transientExhaustedCount ?? 0}</b>`);
      }
    } else {
      lines.push(`• Thất bại / Lỗi nghiệp vụ: <b>${summary.failureCount}</b> ❌`);
      lines.push(`• Chưa rõ trạng thái (Timeout): <b>${summary.unknownCount}</b> ⚠️`);
    }

    if (summary.isDryRun) {
      lines.push(``);
      lines.push(`<i>(Đây là phiên chạy thử nghiệm, chưa gửi dữ liệu thật tới hệ thống BCA)</i>`);
    } else {
      lines.push(``);
      lines.push(`<i>(Hồ sơ timeout cần nhân viên lễ tân kiểm tra lại trước khi gửi thủ công)</i>`);
    }

    return lines.join("\n");
  }

  async sendKbttAutoSubmitSummary(
    hotelId: string,
    summary: {
      hotelName: string;
      scheduledTime: string;
      totalEligible: number;
      successCount: number;
      failureCount: number;
      unknownCount: number;
      isDryRun: boolean;
      directSuccessCount?: number;
      reconciledSuccessCount?: number;
      validationFailureCount?: number;
      bcaRejectionCount?: number;
      transientExhaustedCount?: number;
    },
  ): Promise<boolean> {
    try {
      const route = await this.prisma.notificationRoute.findFirst({
        where: { hotelId, isActive: true, purpose: "KBTT_AUTO_SUBMIT" },
      });
      const targetChatId = route?.telegramChatId?.trim();
      if (!targetChatId) {
        this.logger.warn("Telegram KBTT hotel route is not configured", {
          module: "telegram",
          service: TelegramNotificationService.name,
          event: "KBTT_TELEGRAM_HOTEL_ROUTE_NOT_CONFIGURED",
          hotelId,
        });
        return false;
      }

      let hotelName = summary.hotelName;
      if (!hotelName || hotelName === hotelId) {
        try {
          const hotel = await (this.prisma as any)?.hotel?.findUnique?.({
            where: { id: hotelId },
            select: { name: true },
          });
          if (hotel?.name) {
            hotelName = hotel.name;
          }
        } catch {
          // non-blocking fallback lookup
        }
      }

      const text = this.formatKbttSummaryMessage({ ...summary, hotelName });
      await this.callTelegram("sendMessage", {
        chat_id: targetChatId,
        text,
        parse_mode: "HTML",
      });
      this.logger.info("Telegram KBTT summary sent successfully", {
        module: "telegram",
        service: TelegramNotificationService.name,
        event: "KBTT_TELEGRAM_SUMMARY_SENT",
        hotelId,
      });
      return true;
    } catch (error: any) {
      this.logger.error(
        `Failed to send Telegram KBTT summary for hotel ${hotelId}: ${this.errorMessage(error)}`,
        error?.stack,
      );
      return false;
    }
  }

  async sendKbttTestMessage(hotelId: string): Promise<boolean> {
    const route = await this.prisma.notificationRoute.findFirst({
      where: { hotelId, isActive: true, purpose: "KBTT_AUTO_SUBMIT" },
    });
    if (!route) return false;
    await this.callTelegram("sendMessage", {
      chat_id: route.telegramChatId,
      text: [
        "<b>🧪 KIỂM TRA KẾT NỐI TELEGRAM KBTT</b>",
        "Kết nối bot và nhóm nhận báo cáo đang hoạt động.",
        "<i>Thông báo thử — không gửi dữ liệu tới C06.</i>",
      ].join("\n"),
      parse_mode: "HTML",
    });
    return true;
  }

  async getCameraRoute(hotelId: string): Promise<{
    configured: boolean;
    routeId: string | null;
    telegramChatId: string | null;
    isActive: boolean;
  }> {
    const route = await this.prisma.notificationRoute.findFirst({
      where: { hotelId, purpose: "CAMERA_EVENT" },
      orderBy: [{ isActive: "desc" }, { updatedAt: "desc" }],
      select: { id: true, telegramChatId: true, isActive: true },
    });
    return {
      configured: Boolean(route?.isActive && route.telegramChatId.trim()),
      routeId: route?.id ?? null,
      telegramChatId: route?.telegramChatId ?? null,
      isActive: Boolean(route?.isActive),
    };
  }

  async upsertCameraRoute(hotelId: string, input: { telegramChatId: string; isActive: boolean }) {
    const chatId = input.telegramChatId.trim();
    const existing = await this.prisma.notificationRoute.findFirst({
      where: { hotelId, purpose: "CAMERA_EVENT" },
      orderBy: [{ isActive: "desc" }, { updatedAt: "desc" }],
      select: { id: true },
    });

    if (existing) {
      const updated = await this.prisma.notificationRoute.update({
        where: { id: existing.id },
        data: {
          telegramChatId: chatId,
          isActive: input.isActive,
          serviceCategoryId: null,
        },
        select: { id: true, telegramChatId: true, isActive: true },
      });
      if (typeof this.prisma.notificationRoute.updateMany === "function") {
        await this.prisma.notificationRoute.updateMany({
          where: {
            hotelId,
            purpose: "CAMERA_EVENT",
            id: { not: existing.id },
            isActive: true,
          },
          data: { isActive: false },
        });
      }
      return updated;
    }

    return this.prisma.notificationRoute.create({
      data: {
        hotelId,
        purpose: "CAMERA_EVENT",
        serviceCategoryId: null,
        telegramChatId: chatId,
        isActive: input.isActive,
      },
      select: { id: true, telegramChatId: true, isActive: true },
    });
  }

  async sendCameraTestMessage(hotelId: string): Promise<boolean> {
    const route = await this.prisma.notificationRoute.findFirst({
      where: { hotelId, isActive: true, purpose: "CAMERA_EVENT" },
      orderBy: [{ updatedAt: "desc" }],
    });
    if (!route) return false;
    await this.callTelegram("sendMessage", {
      chat_id: route.telegramChatId,
      text: [
        "<b>📸 KIỂM TRA KẾT NỐI TELEGRAM CAMERA</b>",
        "Kết nối bot và nhóm nhận ảnh sự kiện camera đang hoạt động.",
        "<i>Thông báo thử — không phải sự kiện thực tế.</i>",
      ].join("\n"),
      parse_mode: "HTML",
    });
    return true;
  }

  private clampCaptionField(value: string, maxLength: number): string {
    const trimmed = String(value ?? "").trim();
    if (trimmed.length <= maxLength) return trimmed;
    return `${trimmed.slice(0, Math.max(1, maxLength - 1))}…`;
  }

  formatCameraPhotoCaption(input: {
    hotelName: string;
    cameraName: string;
    locationLabel: string;
    directionLabel: string;
    occupancyLabel?: string | null;
    occurredAtText: string;
    eventId: string;
  }): string {
    const statusText = input.occupancyLabel
      ? `${input.directionLabel} · ${input.occupancyLabel}`
      : input.directionLabel;
    return [
      "📸 <b>SỰ KIỆN CAMERA</b>",
      `🏨 <b>Khách sạn:</b> ${this.escapeHtml(this.clampCaptionField(input.hotelName, 120))}`,
      `📷 <b>Camera:</b> ${this.escapeHtml(this.clampCaptionField(input.cameraName, 120))}`,
      `🚪 <b>Vị trí:</b> ${this.escapeHtml(this.clampCaptionField(input.locationLabel, 80))}`,
      `🚶 <b>Trạng thái:</b> ${this.escapeHtml(this.clampCaptionField(statusText, 120))}`,
      `⏰ <b>Thời gian:</b> ${this.escapeHtml(this.clampCaptionField(input.occurredAtText, 64))}`,
      `🆔 <b>Mã sự kiện:</b> <code>${this.escapeHtml(this.clampCaptionField(input.eventId, 128))}</code>`,
    ].join("\n");
  }

  async sendCameraEventPhoto(input: {
    hotelId: string;
    hotelName: string;
    cameraName: string;
    locationLabel: string;
    directionLabel: string;
    occupancyLabel?: string | null;
    occurredAtText: string;
    eventId: string;
    jpegBytes: Buffer;
  }): Promise<{ delivered: boolean; reason?: "ROUTE_NOT_CONFIGURED" }> {
    const route = await this.prisma.notificationRoute.findFirst({
      where: { hotelId: input.hotelId, isActive: true, purpose: "CAMERA_EVENT" },
      orderBy: [{ updatedAt: "desc" }],
    });
    const targetChatId = route?.telegramChatId?.trim();
    if (!targetChatId) {
      return { delivered: false, reason: "ROUTE_NOT_CONFIGURED" };
    }

    const caption = this.formatCameraPhotoCaption(input);
    const form = new FormData();
    form.append("chat_id", targetChatId);
    form.append("caption", caption);
    form.append("parse_mode", "HTML");
    form.append(
      "photo",
      new Blob([new Uint8Array(input.jpegBytes)], { type: "image/jpeg" }),
      `${input.eventId}.jpg`,
    );

    await this.callTelegramMultipart("sendPhoto", form);
    this.logger.info("Telegram camera photo sent successfully", {
      module: "telegram",
      service: TelegramNotificationService.name,
      event: "CAMERA_TELEGRAM_PHOTO_SENT",
      hotelId: input.hotelId,
      eventId: input.eventId,
    });
    return { delivered: true };
  }
}
