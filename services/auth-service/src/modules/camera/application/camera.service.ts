import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { CameraDirection, CameraOccupancyStatus } from "@prisma/client";
import { FRONTDESK_CAMERA_INTEGRATION } from "../../../common/config/hotel-features.registry";
import { TelegramNotificationService } from "../../notifications/notifications-public";
import { HotelFeatureEntitlementsService } from "../../property/property-public";
import { CameraRepository } from "../infrastructure/camera.repository";
import { CameraLiveSessionStore } from "./camera-live-session.store";
import { CameraPhotoTicketStore } from "./camera-photo-ticket.store";
import type {
  AssignCameraRoomsInput,
  CameraQueryInput,
  CreateCameraLiveSessionInput,
  IngestCameraEventsBatchInput,
  RegisterHotelCameraInput,
  SubmitCameraLiveAnswerInput,
  SyncCameraInventoryInput,
  UploadCameraEventPhotoInput,
  UpsertCameraTelegramRouteInput,
} from "../domain/schemas/camera.schema";

const MAX_TELEGRAM_PHOTO_BYTES = 5 * 1024 * 1024;
const SENT_PHOTO_CACHE_TTL_MS = 60 * 60 * 1000;
const SENT_PHOTO_CACHE_MAX = 5000;

@Injectable()
export class CameraService {
  private readonly sentPhotoCache = new Map<string, number>();
  private readonly inFlightPhotoKeys = new Set<string>();

  constructor(
    private readonly repository: CameraRepository,
    private readonly hotelFeatureEntitlementsService: HotelFeatureEntitlementsService,
    private readonly liveSessionStore: CameraLiveSessionStore,
    private readonly photoTicketStore: CameraPhotoTicketStore,
    @Optional()
    private readonly telegramNotificationService?: TelegramNotificationService,
  ) {}

  private async assertFeatureEnabled(hotelId: string): Promise<void> {
    const enabledFeatures =
      await this.hotelFeatureEntitlementsService.getEnabledFeaturesForHotel(hotelId);
    if (!enabledFeatures.includes(FRONTDESK_CAMERA_INTEGRATION)) {
      throw new ForbiddenException(
        "Tính năng tích hợp Camera chưa được kích hoạt cho khách sạn này",
      );
    }
  }

  private assertLiveViewingAvailable(): void {
    // The desktop station must enforce live transport teardown before production rollout.
    if (process.env.NODE_ENV === "production") {
      throw new ServiceUnavailableException("Tính năng xem camera trực tiếp đang tạm dừng");
    }
  }

  async syncInventory(token: string, input: SyncCameraInventoryInput) {
    const receivedAt = new Date();
    const workstation = await this.repository.authenticateWorkstation(token, receivedAt);
    if (!workstation) {
      throw new UnauthorizedException("Thông tin kết nối trạm camera không hợp lệ hoặc đã hết hạn");
    }
    await this.assertFeatureEnabled(workstation.hotelId);
    const syncResult = await this.repository.syncInventory(workstation, input, receivedAt);
    if (!syncResult) {
      throw new UnauthorizedException("Trạm camera đã ngắt kết nối");
    }
    let telegramPhotoEnabled: boolean | undefined;
    if (this.telegramNotificationService) {
      try {
        const route = await this.telegramNotificationService.getCameraRoute(workstation.hotelId);
        telegramPhotoEnabled = route.configured;
      } catch {
        telegramPhotoEnabled = undefined;
      }
    }
    return {
      success: true,
      ...(syncResult.photoContexts ? { photoContexts: syncResult.photoContexts } : {}),
      ...(telegramPhotoEnabled !== undefined ? { telegramPhotoEnabled } : {}),
    };
  }

  async assignRooms(hotelId: string, input: AssignCameraRoomsInput) {
    await this.assertFeatureEnabled(hotelId);
    return this.repository.assignRooms(hotelId, input);
  }

  async ingestBatch(token: string, input: IngestCameraEventsBatchInput) {
    const now = new Date();
    const workstation = await this.repository.authenticateWorkstation(token, now);
    if (!workstation) {
      throw new UnauthorizedException(
        "Thông tin kết nối trạm camera không hợp lệ hoặc đã hết hạn",
      );
    }

    const hotelId = workstation.hotelId;
    await this.assertFeatureEnabled(hotelId);

    const cameraCache = new Map<
      string,
      ReturnType<CameraRepository["findHotelCameraByCode"]>
    >();

    const processedEvents = await Promise.all(
      input.events.map(async (item) => {
        const occurredAt = new Date(item.occurredAt);

        let direction: CameraDirection = CameraDirection.UNKNOWN;
        if (item.direction === "IN") direction = CameraDirection.IN;
        else if (item.direction === "OUT") direction = CameraDirection.OUT;
        else if (
          item.direction === "APPEARANCE" ||
          item.type?.toLowerCase() === "appearance"
        ) {
          direction = CameraDirection.APPEARANCE;
        }

        const cameraKey = JSON.stringify([item.cameraId, occurredAt.getTime()]);
        let cameraLookup = cameraCache.get(cameraKey);
        if (!cameraLookup) {
          cameraLookup = this.repository.findHotelCameraByCode(hotelId, item.cameraId, occurredAt);
          cameraCache.set(cameraKey, cameraLookup);
        }
        const camera = await cameraLookup;

        let occupancyAtEvent: CameraOccupancyStatus = CameraOccupancyStatus.AREA;
        let roomId: string | null = null;
        let guestStayId: string | null = null;

        if (camera?.roomId) {
          roomId = camera.roomId;
          const activeStay = await this.repository.findActiveGuestStay(
            hotelId,
            camera.roomId,
            occurredAt,
          );
          if (activeStay) {
            occupancyAtEvent = CameraOccupancyStatus.CHECKED_IN;
            guestStayId = activeStay.id;
          } else {
            // Tự đếm kể cả phòng trống / chưa check-in
            occupancyAtEvent = CameraOccupancyStatus.NOT_CHECKED_IN;
          }
        }

        return {
          eventId: item.eventId,
          cameraId: item.cameraId,
          hotelCameraId: camera?.id ?? null,
          occurredAt,
          direction,
          delta: item.delta ?? 1,
          occupancyAtEvent,
          roomId,
          guestStayId,
        };
      }),
    );

    const result = await this.repository.ingestEvents(hotelId, processedEvents);
    return {
      success: true,
      ingested: result.ingested,
      total: result.total,
      hotelId,
    };
  }

  async listCameras(hotelId: string) {
    await this.assertFeatureEnabled(hotelId);
    return this.repository.listCameras(hotelId);
  }

  async registerCamera(hotelId: string, input: RegisterHotelCameraInput) {
    await this.assertFeatureEnabled(hotelId);
    if (input.roomId) {
      const belongs = await this.repository.roomBelongsToHotel(hotelId, input.roomId);
      if (!belongs) {
        throw new BadRequestException("Phòng được chọn không thuộc khách sạn này");
      }
    }
    return this.repository.registerCamera(hotelId, input);
  }

  async deleteCamera(hotelId: string, cameraId: string) {
    await this.assertFeatureEnabled(hotelId);
    const result = await this.repository.deleteCamera(hotelId, cameraId);
    if (result.count === 0) {
      throw new NotFoundException("Camera không tồn tại");
    }
    return { success: true };
  }

  async getSummary(hotelId: string, query: CameraQueryInput) {
    await this.assertFeatureEnabled(hotelId);
    return this.repository.getEventsSummary(hotelId, {
      from: query.from ? new Date(query.from) : undefined,
      to: query.to ? new Date(query.to) : undefined,
      roomId: query.roomId,
      occupancyAtEvent: query.occupancyAtEvent
        ? (query.occupancyAtEvent as CameraOccupancyStatus)
        : undefined,
      limit: query.limit,
      page: query.page,
      q: query.q,
      eventOccupancy: query.eventOccupancy,
    });
  }

  async createLiveSession(
    hotelId: string,
    cameraId: string,
    input: CreateCameraLiveSessionInput,
  ) {
    await this.assertFeatureEnabled(hotelId);
    this.assertLiveViewingAvailable();
    const camera = await this.repository.findCameraForLive(hotelId, cameraId);
    if (!camera) {
      throw new NotFoundException("Camera không tồn tại trong khách sạn");
    }

    if (!camera.workstationId) {
      throw new BadRequestException("Camera chưa được liên kết với Trạm lễ tân");
    }

    if (!camera.isOnline || camera.streamStatus !== "RUNNING") {
      throw new BadRequestException("Camera hoặc Trạm lễ tân đang ngoại tuyến");
    }

    const session = this.liveSessionStore.createSession({
      hotelId,
      workstationId: camera.workstationId,
      cameraId: camera.id,
      cameraCode: camera.code,
      offerSdp: input.offerSdp,
    });

    return {
      sessionId: session.sessionId,
      cameraId: session.cameraId,
      cameraCode: session.cameraCode,
      status: session.status,
      expiresAt: session.expiresAt.toISOString(),
    };
  }

  private requireLiveSession(hotelId: string, cameraId: string, sessionId: string) {
    const session = this.liveSessionStore.getSession(sessionId);
    if (!session || session.hotelId !== hotelId ||
      (session.cameraId !== cameraId && session.cameraCode !== cameraId)) {
      throw new NotFoundException("Phiên xem trực tiếp không tồn tại");
    }
    return session;
  }

  async getLiveSession(hotelId: string, cameraId: string, sessionId: string) {
    await this.assertFeatureEnabled(hotelId);
    const session = this.requireLiveSession(hotelId, cameraId, sessionId);
    return {
      sessionId: session.sessionId,
      cameraId: session.cameraId,
      cameraCode: session.cameraCode,
      status: session.status,
      answerSdp: session.answerSdp,
      errorCode: session.errorCode,
      expiresAt: session.expiresAt.toISOString(),
    };
  }

  async renewLiveSession(hotelId: string, cameraId: string, sessionId: string) {
    await this.assertFeatureEnabled(hotelId);
    this.assertLiveViewingAvailable();
    const current = this.requireLiveSession(hotelId, cameraId, sessionId);
    const camera = await this.repository.findCameraForLive(hotelId, current.cameraId);
    if (!camera?.isOnline || camera.streamStatus !== "RUNNING" ||
      camera.workstationId !== current.workstationId) {
      this.liveSessionStore.closeSession(sessionId, hotelId);
      throw new BadRequestException("Camera hoặc Trạm lễ tân đang ngoại tuyến");
    }
    const session = this.liveSessionStore.renewSession(sessionId, hotelId);
    return {
      sessionId: session.sessionId,
      cameraId: session.cameraId,
      cameraCode: session.cameraCode,
      status: session.status,
      expiresAt: session.expiresAt.toISOString(),
    };
  }

  async closeLiveSession(hotelId: string, cameraId: string, sessionId: string) {
    await this.assertFeatureEnabled(hotelId);
    this.requireLiveSession(hotelId, cameraId, sessionId);
    this.liveSessionStore.closeSession(sessionId, hotelId);
    return { success: true };
  }

  async getStationLiveSessions(token: string) {
    const now = new Date();
    const workstation = await this.repository.authenticateWorkstation(token, now);
    if (!workstation) {
      throw new UnauthorizedException("Thông tin kết nối trạm camera không hợp lệ hoặc đã hết hạn");
    }

    const enabledFeatures =
      await this.hotelFeatureEntitlementsService.getEnabledFeaturesForHotel(workstation.hotelId);
    if (!enabledFeatures.includes(FRONTDESK_CAMERA_INTEGRATION)) {
      return { liveCameraSessions: [] };
    }

    const liveSessions = this.liveSessionStore.getSessionsForWorkstation(
      workstation.id,
      workstation.hotelId,
      now,
    );

    return { liveCameraSessions: liveSessions };
  }

  async submitStationAnswer(
    token: string,
    sessionId: string,
    input: SubmitCameraLiveAnswerInput,
  ) {
    const now = new Date();
    const workstation = await this.repository.authenticateWorkstation(token, now);
    if (!workstation) {
      throw new UnauthorizedException("Thông tin kết nối trạm camera không hợp lệ hoặc đã hết hạn");
    }
    await this.assertFeatureEnabled(workstation.hotelId);

    return this.liveSessionStore.submitAnswer(
      sessionId,
      workstation.id,
      workstation.hotelId,
      input,
      now,
    );
  }

  async createPhotoTicket(hotelId: string, eventId: string) {
    await this.assertFeatureEnabled(hotelId);
    const now = new Date();

    const event = await this.repository.findEventForPhotoTicket(hotelId, eventId);
    if (!event) {
      throw new NotFoundException("Sự kiện camera không tồn tại");
    }

    let camera = event.hotelCamera;
    if (!camera) {
      const foundCamera = await this.repository.findHotelCameraByCode(
        hotelId,
        event.cameraId,
        event.occurredAt,
      );
      if (foundCamera) {
        camera = {
          id: foundCamera.id,
          code: foundCamera.code,
          name: foundCamera.code,
          cameraWorkstationId: null,
          streamStatus: null,
        };
      }
    }

    if (!camera) {
      throw new NotFoundException("Camera không tồn tại trong khách sạn");
    }

    if (!camera.cameraWorkstationId) {
      throw new BadRequestException("Camera chưa được liên kết với Trạm lễ tân");
    }

    const workstation = await this.repository.findActiveWorkstationById(
      hotelId,
      camera.cameraWorkstationId,
      now,
    );
    if (!workstation) {
      throw new BadRequestException("Trạm lễ tân ngoại tuyến hoặc đã hết hạn kết nối");
    }

    const record = this.photoTicketStore.createTicket(
      {
        hotelId,
        eventId: event.eventId,
        workstationId: workstation.id,
        cameraId: camera.id,
      },
      now,
    );

    return { ticket: record.ticket };
  }

  async redeemPhotoTicket(token: string, ticket: string) {
    const now = new Date();
    const workstation = await this.repository.authenticateWorkstation(token, now);
    if (!workstation) {
      throw new UnauthorizedException("Thông tin kết nối trạm camera không hợp lệ hoặc đã hết hạn");
    }
    await this.assertFeatureEnabled(workstation.hotelId);

    return this.photoTicketStore.redeemTicket(ticket, workstation.hotelId, workstation.id, now);
  }

  async getTelegramRoute(hotelId: string) {
    await this.assertFeatureEnabled(hotelId);
    if (!this.telegramNotificationService) {
      return { configured: false, routeId: null, telegramChatId: null, isActive: false };
    }
    return this.telegramNotificationService.getCameraRoute(hotelId);
  }

  async upsertTelegramRoute(hotelId: string, input: UpsertCameraTelegramRouteInput) {
    await this.assertFeatureEnabled(hotelId);
    if (!this.telegramNotificationService) {
      throw new ServiceUnavailableException("Dịch vụ Telegram chưa được khởi tạo");
    }
    const route = await this.telegramNotificationService.upsertCameraRoute(hotelId, {
      telegramChatId: input.telegramChatId,
      isActive: input.isActive,
    });
    return {
      configured: Boolean(route.isActive && route.telegramChatId.trim()),
      routeId: route.id,
      telegramChatId: route.telegramChatId,
      isActive: route.isActive,
    };
  }

  private toUserFacingTelegramError(error: unknown, fallback: string): string {
    const raw = error instanceof Error ? error.message : "";
    const scrubbed = raw.replace(/bot[^/\s]+/gi, "bot[REDACTED]").trim();
    if (!scrubbed || /TELEGRAM_BOT_TOKEN/i.test(scrubbed)) {
      return "Hệ thống chưa cấu hình bot Telegram.";
    }
    if (/chat not found/i.test(scrubbed)) {
      return "Không tìm thấy nhóm/kênh Telegram. Hãy kiểm tra Chat ID và đảm bảo đã thêm bot vào nhóm.";
    }
    if (/bot was kicked|forbidden|not enough rights|have no rights/i.test(scrubbed)) {
      return "Bot không có quyền gửi tin vào nhóm Telegram này.";
    }
    if (/aborted|timeout/i.test(scrubbed)) {
      return "Kết nối Telegram quá thời gian chờ. Vui lòng thử lại.";
    }
    return fallback;
  }

  async testTelegramRoute(hotelId: string) {
    await this.assertFeatureEnabled(hotelId);
    if (!this.telegramNotificationService) {
      throw new ServiceUnavailableException("Dịch vụ Telegram chưa được khởi tạo");
    }
    let sent = false;
    try {
      sent = await this.telegramNotificationService.sendCameraTestMessage(hotelId);
    } catch (error) {
      throw new BadRequestException(
        this.toUserFacingTelegramError(
          error,
          "Không thể gửi tin nhắn thử tới Telegram. Vui lòng kiểm tra Chat ID và quyền bot.",
        ),
      );
    }
    if (!sent) {
      throw new BadRequestException("Chưa bật hoặc chưa cấu hình Chat ID Telegram cho Camera");
    }
    return { success: true };
  }

  private decodeJpegBase64(raw: string): Buffer {
    const clean = raw.replace(/^data:image\/jpe?g;base64,/i, "").replace(/\s+/g, "");
    if (!clean) {
      throw new BadRequestException("Dữ liệu ảnh JPEG không hợp lệ");
    }
    const buf = Buffer.from(clean, "base64");
    const hasSoi = buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8;
    const hasEoi = hasSoi && buf.lastIndexOf(Buffer.from([0xff, 0xd9])) >= 2;
    if (!hasSoi || !hasEoi || buf.length > MAX_TELEGRAM_PHOTO_BYTES) {
      throw new BadRequestException("Tệp ảnh phải là JPEG hợp lệ (tối đa 5 MB)");
    }
    return buf;
  }

  private isRecentlySentPhoto(key: string, nowMs: number): boolean {
    const expiresAt = this.sentPhotoCache.get(key);
    if (!expiresAt) return false;
    if (expiresAt <= nowMs) {
      this.sentPhotoCache.delete(key);
      return false;
    }
    return true;
  }

  private markPhotoSent(key: string, nowMs: number) {
    if (this.sentPhotoCache.size >= SENT_PHOTO_CACHE_MAX) {
      for (const [entryKey, exp] of this.sentPhotoCache) {
        if (exp <= nowMs) this.sentPhotoCache.delete(entryKey);
      }
      if (this.sentPhotoCache.size >= SENT_PHOTO_CACHE_MAX) {
        const firstKey = this.sentPhotoCache.keys().next().value;
        if (firstKey) this.sentPhotoCache.delete(firstKey);
      }
    }
    this.sentPhotoCache.set(key, nowMs + SENT_PHOTO_CACHE_TTL_MS);
  }

  async uploadEventPhoto(token: string, input: UploadCameraEventPhotoInput) {
    const now = new Date();
    const workstation = await this.repository.authenticateWorkstation(token, now);
    if (!workstation) {
      throw new UnauthorizedException("Thông tin kết nối trạm camera không hợp lệ hoặc đã hết hạn");
    }
    const hotelId = workstation.hotelId;
    await this.assertFeatureEnabled(hotelId);

    const jpegBytes = this.decodeJpegBase64(input.photoBase64);
    if (!this.telegramNotificationService) {
      return { success: true, delivered: false, reason: "TELEGRAM_UNAVAILABLE" as const };
    }

    const dedupKey = `${hotelId}:${input.eventId}`;
    const nowMs = now.getTime();
    if (this.isRecentlySentPhoto(dedupKey, nowMs) || this.inFlightPhotoKeys.has(dedupKey)) {
      return { success: true, delivered: true, duplicate: true };
    }

    this.inFlightPhotoKeys.add(dedupKey);
    try {
      const ctx = await this.repository.findPhotoDeliveryContext(hotelId, input.cameraId, input.eventId);
      const directionLabel =
        input.direction === "IN"
          ? "Đi vào"
          : input.direction === "OUT"
            ? "Đi ra"
            : input.direction === "APPEARANCE"
              ? "Phát hiện người"
              : "Sự kiện camera";
      const occupancyLabel =
        ctx.occupancyAtEvent === CameraOccupancyStatus.CHECKED_IN
          ? "Phòng đang có khách"
          : ctx.occupancyAtEvent === CameraOccupancyStatus.NOT_CHECKED_IN
            ? "Phòng chưa check-in"
            : ctx.occupancyAtEvent === CameraOccupancyStatus.AREA
              ? "Khu vực chung"
              : null;
      const locationLabel = ctx.roomNumber
        ? (/^phòng\s+/i.test(ctx.roomNumber.trim()) ? ctx.roomNumber.trim() : `Phòng ${ctx.roomNumber.trim()}`)
        : "Khu vực chung";
      const occurredAtText = new Date(input.occurredAt).toLocaleString("vi-VN", {
        timeZone: ctx.timeZone,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour12: false,
      });

      const result = await this.telegramNotificationService.sendCameraEventPhoto({
        hotelId,
        hotelName: ctx.hotelName,
        cameraName: ctx.cameraName,
        locationLabel,
        directionLabel,
        occupancyLabel,
        occurredAtText,
        eventId: input.eventId,
        jpegBytes,
      });
      if (result.delivered) {
        this.markPhotoSent(dedupKey, nowMs);
      }
      return {
        success: true,
        delivered: result.delivered,
        ...(result.reason ? { reason: result.reason } : {}),
      };
    } catch (error) {
      throw new ServiceUnavailableException(
        this.toUserFacingTelegramError(error, "Chưa gửi được ảnh lên Telegram."),
      );
    } finally {
      this.inFlightPhotoKeys.delete(dedupKey);
    }
  }
}
