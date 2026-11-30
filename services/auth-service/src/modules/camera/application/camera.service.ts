import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { CameraDirection, CameraOccupancyStatus } from "@prisma/client";
import { FRONTDESK_CAMERA_INTEGRATION } from "../../../common/config/hotel-features.registry";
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
} from "../domain/schemas/camera.schema";

@Injectable()
export class CameraService {
  constructor(
    private readonly repository: CameraRepository,
    private readonly hotelFeatureEntitlementsService: HotelFeatureEntitlementsService,
    private readonly liveSessionStore: CameraLiveSessionStore,
    private readonly photoTicketStore: CameraPhotoTicketStore,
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
    return {
      success: true,
      ...(syncResult.photoContexts ? { photoContexts: syncResult.photoContexts } : {}),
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
}
