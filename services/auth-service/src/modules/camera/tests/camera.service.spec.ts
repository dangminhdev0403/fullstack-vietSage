import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { CameraDirection, CameraOccupancyStatus } from "@prisma/client";
import {
  FRONTDESK_CAMERA_INTEGRATION,
  FRONTDESK_HN2N_CCCD_SCANNER,
} from "../../../common/config/hotel-features.registry";
import { CameraService } from "../application/camera.service";
import { CameraLiveSessionStore } from "../application/camera-live-session.store";
import { CameraPhotoTicketStore } from "../application/camera-photo-ticket.store";
import type { CameraRepository } from "../infrastructure/camera.repository";
import type { HotelFeatureEntitlementsService } from "../../property/property-public";

describe("CameraService", () => {
  let service: CameraService;
  let liveSessionStore: CameraLiveSessionStore;
  let photoTicketStore: CameraPhotoTicketStore;
  let mockRepository: Partial<jest.Mocked<CameraRepository>>;
  let mockEntitlementsService: Partial<jest.Mocked<HotelFeatureEntitlementsService>>;

  const HOTEL_ID = "hotel-123";
  const WORKSTATION_TOKEN = "workstation-secret-token";
  const OCCURRED_AT = "2026-11-30T09:15:00.000Z";

  beforeEach(() => {
    mockRepository = {
      authenticateWorkstation: jest.fn(),
      syncInventory: jest.fn(),
      findHotelCameraByCode: jest.fn(),
      findEventContexts: jest.fn(),
      roomBelongsToHotel: jest.fn(),
      ingestEvents: jest.fn(),
      listCameras: jest.fn(),
      registerCamera: jest.fn(),
      deleteCamera: jest.fn(),
      getEventsSummary: jest.fn(),
      findCameraForLive: jest.fn(),
      findEventForPhotoTicket: jest.fn(),
      findActiveWorkstationById: jest.fn(),
    };

    mockEntitlementsService = {
      getEnabledFeaturesForHotel: jest.fn(),
    };

    liveSessionStore = new CameraLiveSessionStore();
    photoTicketStore = new CameraPhotoTicketStore();

    service = new CameraService(
      mockRepository as unknown as CameraRepository,
      mockEntitlementsService as unknown as HotelFeatureEntitlementsService,
      liveSessionStore,
      photoTicketStore,
    );
  });

  describe("syncInventory", () => {
    it("derives the inventory scope from the workstation credential", async () => {
      const workstation = { id: "station-1", hotelId: HOTEL_ID };
      const inventory = {
        cameras: [{ cameraId: "cam-1", name: "Camera 203", status: "RUNNING" as const }],
      };
      mockRepository.authenticateWorkstation!.mockResolvedValue(workstation);
      mockEntitlementsService.getEnabledFeaturesForHotel!.mockResolvedValue([
        FRONTDESK_CAMERA_INTEGRATION,
      ]);
      mockRepository.syncInventory!.mockResolvedValue({ success: true, photoContexts: [] });

      await expect(service.syncInventory(WORKSTATION_TOKEN, inventory)).resolves.toEqual({
        success: true,
        photoContexts: [],
      });
      expect(mockRepository.syncInventory).toHaveBeenCalledWith(
        workstation,
        inventory,
        expect.any(Date),
      );
    });

    it("rejects a revoked workstation before changing inventory", async () => {
      mockRepository.authenticateWorkstation!.mockResolvedValue(null);
      await expect(
        service.syncInventory(WORKSTATION_TOKEN, { cameras: [] }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(mockRepository.syncInventory).not.toHaveBeenCalled();
    });
  });

  describe("ingestBatch", () => {
    it("rejects invalid or expired workstation token with 401 UnauthorizedException", async () => {
      mockRepository.authenticateWorkstation!.mockResolvedValue(null);

      await expect(
        service.ingestBatch(WORKSTATION_TOKEN, {
          events: [
            {
              eventId: "evt-1",
              cameraId: "cam-1",
              occurredAt: OCCURRED_AT,
              direction: "IN",
              delta: 1,
            },
          ],
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it("blocks ingestion when camera feature is disabled for hotel with 403 ForbiddenException", async () => {
      mockRepository.authenticateWorkstation!.mockResolvedValue({
        id: "ws-1",
        hotelId: HOTEL_ID,
      });
      mockEntitlementsService.getEnabledFeaturesForHotel!.mockResolvedValue([]);

      await expect(
        service.ingestBatch(WORKSTATION_TOKEN, {
          events: [
            {
              eventId: "evt-1",
              cameraId: "cam-1",
              occurredAt: OCCURRED_AT,
              direction: "IN",
              delta: 1,
            },
          ],
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it("blocks ingestion when only CCCD scanner is enabled and camera feature is disabled by Super Admin", async () => {
      mockRepository.authenticateWorkstation!.mockResolvedValue({
        id: "ws-1",
        hotelId: HOTEL_ID,
      });
      mockEntitlementsService.getEnabledFeaturesForHotel!.mockResolvedValue([
        FRONTDESK_HN2N_CCCD_SCANNER,
      ]);

      await expect(
        service.ingestBatch(WORKSTATION_TOKEN, {
          events: [
            {
              eventId: "evt-1",
              cameraId: "cam-1",
              occurredAt: OCCURRED_AT,
              direction: "IN",
              delta: 1,
            },
          ],
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(mockRepository.ingestEvents).not.toHaveBeenCalled();
    });

    it("tự đếm và đánh dấu NOT_CHECKED_IN khi phòng chưa check-in (phòng trống)", async () => {
      mockRepository.authenticateWorkstation!.mockResolvedValue({
        id: "ws-1",
        hotelId: HOTEL_ID,
      });
      mockEntitlementsService.getEnabledFeaturesForHotel!.mockResolvedValue([
        FRONTDESK_CAMERA_INTEGRATION,
      ]);

      mockRepository.findEventContexts!.mockResolvedValue([
        { hotelCameraId: "cam-db-102", roomId: "room-102", guestStayId: null },
      ]);

      mockRepository.ingestEvents!.mockResolvedValue({
        ingested: 1,
        total: 1,
      });

      const result = await service.ingestBatch(WORKSTATION_TOKEN, {
        events: [
          {
            eventId: "evt-room-empty",
            cameraId: "cam-102",
            occurredAt: OCCURRED_AT,
            direction: "IN",
            delta: 1,
          },
        ],
      });

      expect(result.success).toBe(true);
      expect(result.ingested).toBe(1);

      expect(mockRepository.ingestEvents).toHaveBeenCalledWith(
        HOTEL_ID,
        expect.arrayContaining([
          expect.objectContaining({
            eventId: "evt-room-empty",
            cameraId: "cam-102",
            hotelCameraId: "cam-db-102",
            direction: CameraDirection.IN,
            occupancyAtEvent: CameraOccupancyStatus.NOT_CHECKED_IN,
            roomId: "room-102",
            guestStayId: null,
          }),
        ]),
      );
    });

    it("đánh dấu CHECKED_IN và gắn guestStayId khi phòng đang có khách lưu trú", async () => {
      mockRepository.authenticateWorkstation!.mockResolvedValue({
        id: "ws-1",
        hotelId: HOTEL_ID,
      });
      mockEntitlementsService.getEnabledFeaturesForHotel!.mockResolvedValue([
        FRONTDESK_CAMERA_INTEGRATION,
      ]);

      mockRepository.findEventContexts!.mockResolvedValue([
        { hotelCameraId: "cam-db-102", roomId: "room-102", guestStayId: "stay-999" },
      ]);

      mockRepository.ingestEvents!.mockResolvedValue({
        ingested: 1,
        total: 1,
      });

      const result = await service.ingestBatch(WORKSTATION_TOKEN, {
        events: [
          {
            eventId: "evt-room-occupied",
            cameraId: "cam-102",
            occurredAt: OCCURRED_AT,
            direction: "OUT",
            delta: 1,
          },
        ],
      });

      expect(result.success).toBe(true);
      expect(mockRepository.ingestEvents).toHaveBeenCalledWith(
        HOTEL_ID,
        expect.arrayContaining([
          expect.objectContaining({
            eventId: "evt-room-occupied",
            cameraId: "cam-102",
            hotelCameraId: "cam-db-102",
            direction: CameraDirection.OUT,
            occupancyAtEvent: CameraOccupancyStatus.CHECKED_IN,
            roomId: "room-102",
            guestStayId: "stay-999",
          }),
        ]),
      );
    });

    it("đánh dấu AREA cho camera khu vực chung (sảnh/quầy lễ tân)", async () => {
      mockRepository.authenticateWorkstation!.mockResolvedValue({
        id: "ws-1",
        hotelId: HOTEL_ID,
      });
      mockEntitlementsService.getEnabledFeaturesForHotel!.mockResolvedValue([
        FRONTDESK_CAMERA_INTEGRATION,
      ]);

      mockRepository.findEventContexts!.mockResolvedValue([
        { hotelCameraId: "cam-lobby-id", roomId: null, guestStayId: null },
      ]);

      mockRepository.ingestEvents!.mockResolvedValue({
        ingested: 1,
        total: 1,
      });

      const result = await service.ingestBatch(WORKSTATION_TOKEN, {
        events: [
          {
            eventId: "evt-lobby",
            cameraId: "cam-front-desk",
            occurredAt: OCCURRED_AT,
            direction: "UNKNOWN",
            type: "appearance",
            delta: 2,
          },
        ],
      });

      expect(result.success).toBe(true);
      expect(mockRepository.ingestEvents).toHaveBeenCalledWith(
        HOTEL_ID,
        expect.arrayContaining([
          expect.objectContaining({
            eventId: "evt-lobby",
            cameraId: "cam-front-desk",
            direction: CameraDirection.APPEARANCE,
            occupancyAtEvent: CameraOccupancyStatus.AREA,
            roomId: null,
            delta: 2,
          }),
        ]),
      );
    });
  });

  describe("getSummary", () => {
    it("returns summary statistics and event list", async () => {
      mockEntitlementsService.getEnabledFeaturesForHotel!.mockResolvedValue([
        FRONTDESK_CAMERA_INTEGRATION,
      ]);

      const mockSummary = {
        stats: {
          inTotal: 10,
          outTotal: 8,
          appearanceTotal: 4,
          checkedInCount: 12,
          notCheckedInCount: 6,
          vacantEntryCount: 1,
          roomEstimates: [{ roomNumber: "201", estimatedPeople: 1 }],
          areaCount: 4,
          totalEvents: 22,
          camerasCount: 3,
          onlineCamerasCount: 2,
          workstationBound: true,
          workstationOnline: true,
          lastUpdatedAt: OCCURRED_AT,
        },
        events: [],
        total: 0,
        page: 1,
        limit: 20,
      };

      mockRepository.getEventsSummary!.mockResolvedValue(mockSummary);

      const result = await service.getSummary(HOTEL_ID, { limit: 20 });
      expect(result).toEqual(mockSummary);
      expect(mockRepository.getEventsSummary).toHaveBeenCalledWith(
        HOTEL_ID,
        expect.objectContaining({ limit: 20 }),
      );
    });
  });

  describe("registerCamera", () => {
    it("rejects mapping a room that does not belong to the hotel", async () => {
      mockEntitlementsService.getEnabledFeaturesForHotel!.mockResolvedValue([
        FRONTDESK_CAMERA_INTEGRATION,
      ]);
      mockRepository.roomBelongsToHotel!.mockResolvedValue(false);

      await expect(
        service.registerCamera(HOTEL_ID, {
          code: "cam-door-999",
          name: "Camera P.999",
          roomId: "other-hotel-room",
        }),
      ).rejects.toThrow(BadRequestException);
      expect(mockRepository.registerCamera).not.toHaveBeenCalled();
    });
  });

  describe("Live camera WebRTC signaling & session lifecycle", () => {
    const CAMERA_ID = "cam-phone-1";
    const CAMERA_CODE = "cam_phone";
    const WORKSTATION_ID = "station-frontdesk-1";
    const SAMPLE_OFFER_SDP =
      "v=0\r\no=- 12345 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=recvonly\r\n";
    const SAMPLE_ANSWER_SDP =
      "v=0\r\no=- 54321 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=sendonly\r\n";

    beforeEach(() => {
      mockEntitlementsService.getEnabledFeaturesForHotel!.mockResolvedValue([
        FRONTDESK_CAMERA_INTEGRATION,
      ]);
    });

    it("rejects creating live session if camera feature is disabled", async () => {
      mockEntitlementsService.getEnabledFeaturesForHotel!.mockResolvedValue([]);
      await expect(
        service.createLiveSession(HOTEL_ID, CAMERA_ID, { offerSdp: SAMPLE_OFFER_SDP }),
      ).rejects.toThrow(ForbiddenException);
    });

    it("pauses live creation and renewal in production while allowing session cleanup", async () => {
      const session = liveSessionStore.createSession({
        hotelId: HOTEL_ID,
        workstationId: WORKSTATION_ID,
        cameraId: CAMERA_ID,
        cameraCode: CAMERA_CODE,
        offerSdp: SAMPLE_OFFER_SDP,
      });
      const environment = jest.replaceProperty(process.env, "NODE_ENV", "production");
      try {
        await expect(
          service.createLiveSession(HOTEL_ID, CAMERA_ID, {
            offerSdp: SAMPLE_OFFER_SDP,
          }),
        ).rejects.toThrow(ServiceUnavailableException);
        await expect(
          service.renewLiveSession(HOTEL_ID, CAMERA_ID, session.sessionId),
        ).rejects.toThrow(ServiceUnavailableException);
        await expect(
          service.closeLiveSession(HOTEL_ID, CAMERA_ID, session.sessionId),
        ).resolves.toEqual({ success: true });
        expect(mockRepository.findCameraForLive).not.toHaveBeenCalled();
      } finally {
        environment.restore();
      }
    });

    it("rejects creating live session if camera does not exist", async () => {
      mockRepository.findCameraForLive!.mockResolvedValue(null);
      await expect(
        service.createLiveSession(HOTEL_ID, "non-existent", { offerSdp: SAMPLE_OFFER_SDP }),
      ).rejects.toThrow(NotFoundException);
    });

    it("rejects creating live session if camera has no linked workstation or workstation offline", async () => {
      mockRepository.findCameraForLive!.mockResolvedValue({
        id: CAMERA_ID,
        hotelId: HOTEL_ID,
        code: CAMERA_CODE,
        name: "Cam Phone",
        cameraWorkstationId: null,
        streamStatus: "RUNNING",
        status: "ACTIVE",
        workstationId: null,
        isOnline: false,
      });

      await expect(
        service.createLiveSession(HOTEL_ID, CAMERA_ID, { offerSdp: SAMPLE_OFFER_SDP }),
      ).rejects.toThrow(BadRequestException);
    });

    it("rejects live creation for stale inventory even when a workstation is linked", async () => {
      mockRepository.findCameraForLive!.mockResolvedValue({
        id: CAMERA_ID,
        hotelId: HOTEL_ID,
        code: CAMERA_CODE,
        name: "Cam Phone",
        cameraWorkstationId: WORKSTATION_ID,
        workstationId: WORKSTATION_ID,
        streamStatus: "RUNNING",
        status: "ACTIVE",
        isOnline: false,
      });

      await expect(
        service.createLiveSession(HOTEL_ID, CAMERA_ID, { offerSdp: SAMPLE_OFFER_SDP }),
      ).rejects.toThrow(BadRequestException);
    });

    it("rejects viewer requests for a different camera in the same hotel", async () => {
      const session = liveSessionStore.createSession({
        hotelId: HOTEL_ID,
        workstationId: WORKSTATION_ID,
        cameraId: CAMERA_ID,
        cameraCode: CAMERA_CODE,
        offerSdp: SAMPLE_OFFER_SDP,
      });

      await expect(
        service.getLiveSession(HOTEL_ID, "other-camera", session.sessionId),
      ).rejects.toThrow(NotFoundException);
      await expect(
        service.renewLiveSession(HOTEL_ID, "other-camera", session.sessionId),
      ).rejects.toThrow(NotFoundException);
      await expect(
        service.closeLiveSession(HOTEL_ID, "other-camera", session.sessionId),
      ).rejects.toThrow(NotFoundException);
      expect(liveSessionStore.getSession(session.sessionId)?.status).toBe("OFFERED");
    });

    it("stops offering sessions and rejects station answers when camera access is disabled", async () => {
      const session = liveSessionStore.createSession({
        hotelId: HOTEL_ID,
        workstationId: WORKSTATION_ID,
        cameraId: CAMERA_ID,
        cameraCode: CAMERA_CODE,
        offerSdp: SAMPLE_OFFER_SDP,
      });
      mockRepository.authenticateWorkstation!.mockResolvedValue({
        id: WORKSTATION_ID,
        hotelId: HOTEL_ID,
      });
      mockEntitlementsService.getEnabledFeaturesForHotel!.mockResolvedValue([
        FRONTDESK_HN2N_CCCD_SCANNER,
      ]);

      await expect(service.getStationLiveSessions(WORKSTATION_TOKEN)).resolves.toEqual({
        liveCameraSessions: [],
      });
      await expect(
        service.submitStationAnswer(WORKSTATION_TOKEN, session.sessionId, {
          answerSdp: SAMPLE_ANSWER_SDP,
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it("creates active live session with OFFERED status and desired expiry", async () => {
      mockRepository.findCameraForLive!.mockResolvedValue({
        id: CAMERA_ID,
        hotelId: HOTEL_ID,
        code: CAMERA_CODE,
        name: "Cam Phone",
        cameraWorkstationId: WORKSTATION_ID,
        streamStatus: "RUNNING",
        status: "ACTIVE",
        workstationId: WORKSTATION_ID,
        isOnline: true,
      });

      const session = await service.createLiveSession(HOTEL_ID, CAMERA_ID, {
        offerSdp: SAMPLE_OFFER_SDP,
      });

      expect(session.sessionId).toBeDefined();
      expect(session.cameraId).toBe(CAMERA_ID);
      expect(session.cameraCode).toBe(CAMERA_CODE);
      expect(session.status).toBe("OFFERED");
      expect(new Date(session.expiresAt).getTime()).toBeGreaterThan(Date.now());
    });

    it("supersedes older session for the same camera (pilot limit 1 active session)", async () => {
      mockRepository.findCameraForLive!.mockResolvedValue({
        id: CAMERA_ID,
        hotelId: HOTEL_ID,
        code: CAMERA_CODE,
        name: "Cam Phone",
        cameraWorkstationId: WORKSTATION_ID,
        streamStatus: "RUNNING",
        status: "ACTIVE",
        workstationId: WORKSTATION_ID,
        isOnline: true,
      });

      const session1 = await service.createLiveSession(HOTEL_ID, CAMERA_ID, {
        offerSdp: SAMPLE_OFFER_SDP,
      });
      const session2 = await service.createLiveSession(HOTEL_ID, CAMERA_ID, {
        offerSdp: SAMPLE_OFFER_SDP,
      });

      expect(session1.sessionId).not.toBe(session2.sessionId);
      const oldSession = await service.getLiveSession(HOTEL_ID, CAMERA_ID, session1.sessionId);
      expect(oldSession.status).toBe("CLOSED");

      const newSession = await service.getLiveSession(HOTEL_ID, CAMERA_ID, session2.sessionId);
      expect(newSession.status).toBe("OFFERED");
    });

    it("delivers live session to station during polling", async () => {
      mockRepository.findCameraForLive!.mockResolvedValue({
        id: CAMERA_ID,
        hotelId: HOTEL_ID,
        code: CAMERA_CODE,
        name: "Cam Phone",
        cameraWorkstationId: WORKSTATION_ID,
        streamStatus: "RUNNING",
        status: "ACTIVE",
        workstationId: WORKSTATION_ID,
        isOnline: true,
      });
      mockRepository.authenticateWorkstation!.mockResolvedValue({
        id: WORKSTATION_ID,
        hotelId: HOTEL_ID,
      });

      const session = await service.createLiveSession(HOTEL_ID, CAMERA_ID, {
        offerSdp: SAMPLE_OFFER_SDP,
      });

      const pollingResp = await service.getStationLiveSessions(WORKSTATION_TOKEN);
      expect(pollingResp.liveCameraSessions).toHaveLength(1);
      expect(pollingResp.liveCameraSessions[0].sessionId).toBe(session.sessionId);
      expect(pollingResp.liveCameraSessions[0].cameraCode).toBe(CAMERA_CODE);
      expect(pollingResp.liveCameraSessions[0].offerSdp).toBe(SAMPLE_OFFER_SDP);
    });

    it("station submits answer SDP and viewer reads ANSWERED status", async () => {
      mockRepository.findCameraForLive!.mockResolvedValue({
        id: CAMERA_ID,
        hotelId: HOTEL_ID,
        code: CAMERA_CODE,
        name: "Cam Phone",
        cameraWorkstationId: WORKSTATION_ID,
        streamStatus: "RUNNING",
        status: "ACTIVE",
        workstationId: WORKSTATION_ID,
        isOnline: true,
      });
      mockRepository.authenticateWorkstation!.mockResolvedValue({
        id: WORKSTATION_ID,
        hotelId: HOTEL_ID,
      });

      const session = await service.createLiveSession(HOTEL_ID, CAMERA_ID, {
        offerSdp: SAMPLE_OFFER_SDP,
      });

      const answerResp = await service.submitStationAnswer(WORKSTATION_TOKEN, session.sessionId, {
        answerSdp: SAMPLE_ANSWER_SDP,
      });
      expect(answerResp.success).toBe(true);

      const statusResp = await service.getLiveSession(HOTEL_ID, CAMERA_ID, session.sessionId);
      expect(statusResp.status).toBe("ANSWERED");
      expect(statusResp.answerSdp).toBe(SAMPLE_ANSWER_SDP);
      expect(statusResp.errorCode).toBeNull();
    });

    it("station submits error code when source unavailable", async () => {
      mockRepository.findCameraForLive!.mockResolvedValue({
        id: CAMERA_ID,
        hotelId: HOTEL_ID,
        code: CAMERA_CODE,
        name: "Cam Phone",
        cameraWorkstationId: WORKSTATION_ID,
        streamStatus: "RUNNING",
        status: "ACTIVE",
        workstationId: WORKSTATION_ID,
        isOnline: true,
      });
      mockRepository.authenticateWorkstation!.mockResolvedValue({
        id: WORKSTATION_ID,
        hotelId: HOTEL_ID,
      });

      const session = await service.createLiveSession(HOTEL_ID, CAMERA_ID, {
        offerSdp: SAMPLE_OFFER_SDP,
      });

      await service.submitStationAnswer(WORKSTATION_TOKEN, session.sessionId, {
        errorCode: "SOURCE_UNAVAILABLE",
      });

      const statusResp = await service.getLiveSession(HOTEL_ID, CAMERA_ID, session.sessionId);
      expect(statusResp.status).toBe("FAILED");
      expect(statusResp.errorCode).toBe("SOURCE_UNAVAILABLE");
      expect(statusResp.answerSdp).toBeNull();
    });

    it("rejects station answer from different hotel or revoked token", async () => {
      mockRepository.findCameraForLive!.mockResolvedValue({
        id: CAMERA_ID,
        hotelId: HOTEL_ID,
        code: CAMERA_CODE,
        name: "Cam Phone",
        cameraWorkstationId: WORKSTATION_ID,
        streamStatus: "RUNNING",
        status: "ACTIVE",
        workstationId: WORKSTATION_ID,
        isOnline: true,
      });

      const session = await service.createLiveSession(HOTEL_ID, CAMERA_ID, {
        offerSdp: SAMPLE_OFFER_SDP,
      });

      // Different hotel
      mockRepository.authenticateWorkstation!.mockResolvedValue({
        id: "other-station",
        hotelId: "other-hotel",
      });

      await expect(
        service.submitStationAnswer("other-token", session.sessionId, {
          answerSdp: SAMPLE_ANSWER_SDP,
        }),
      ).rejects.toThrow(ForbiddenException);

      // Revoked token
      mockRepository.authenticateWorkstation!.mockResolvedValue(null);
      await expect(
        service.submitStationAnswer("revoked-token", session.sessionId, {
          answerSdp: SAMPLE_ANSWER_SDP,
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it("renews active session lease", async () => {
      mockRepository.findCameraForLive!.mockResolvedValue({
        id: CAMERA_ID,
        hotelId: HOTEL_ID,
        code: CAMERA_CODE,
        name: "Cam Phone",
        cameraWorkstationId: WORKSTATION_ID,
        streamStatus: "RUNNING",
        status: "ACTIVE",
        workstationId: WORKSTATION_ID,
        isOnline: true,
      });

      const session = await service.createLiveSession(HOTEL_ID, CAMERA_ID, {
        offerSdp: SAMPLE_OFFER_SDP,
      });

      const renewed = await service.renewLiveSession(HOTEL_ID, CAMERA_ID, session.sessionId);
      expect(renewed.sessionId).toBe(session.sessionId);
      expect(new Date(renewed.expiresAt).getTime()).toBeGreaterThan(
        new Date(session.expiresAt).getTime() - 1000,
      );
    });

    it("closes session and frees the camera", async () => {
      mockRepository.findCameraForLive!.mockResolvedValue({
        id: CAMERA_ID,
        hotelId: HOTEL_ID,
        code: CAMERA_CODE,
        name: "Cam Phone",
        cameraWorkstationId: WORKSTATION_ID,
        streamStatus: "RUNNING",
        status: "ACTIVE",
        workstationId: WORKSTATION_ID,
        isOnline: true,
      });

      const session = await service.createLiveSession(HOTEL_ID, CAMERA_ID, {
        offerSdp: SAMPLE_OFFER_SDP,
      });

      await service.closeLiveSession(HOTEL_ID, CAMERA_ID, session.sessionId);

      const statusResp = await service.getLiveSession(HOTEL_ID, CAMERA_ID, session.sessionId);
      expect(statusResp.status).toBe("CLOSED");

      // Polling from station no longer includes closed session
      mockRepository.authenticateWorkstation!.mockResolvedValue({
        id: WORKSTATION_ID,
        hotelId: HOTEL_ID,
      });
      const pollingResp = await service.getStationLiveSessions(WORKSTATION_TOKEN);
      expect(pollingResp.liveCameraSessions).toHaveLength(0);
    });
  });

  describe("createPhotoTicket and redeemPhotoTicket", () => {
    const EVENT_ID = "evt-uuid-555";
    const CAMERA_CODE = "cam-front";
    const WORKSTATION_ID = "station-777";

    it("creates a photo ticket when event, camera, and station are authorized", async () => {
      mockEntitlementsService.getEnabledFeaturesForHotel!.mockResolvedValue([
        FRONTDESK_CAMERA_INTEGRATION,
      ]);
      mockRepository.findEventForPhotoTicket!.mockResolvedValue({
        id: "cuid-event",
        eventId: EVENT_ID,
        hotelId: HOTEL_ID,
        cameraId: CAMERA_CODE,
        hotelCameraId: "cam-id-1",
        occurredAt: new Date(OCCURRED_AT),
        hotelCamera: {
          id: "cam-id-1",
          code: CAMERA_CODE,
          name: "Front Camera",
          cameraWorkstationId: WORKSTATION_ID,
          streamStatus: "RUNNING",
        },
      });
      mockRepository.findActiveWorkstationById!.mockResolvedValue({
        id: WORKSTATION_ID,
        hotelId: HOTEL_ID,
        lastSeenAt: new Date(),
      });

      const result = await service.createPhotoTicket(HOTEL_ID, EVENT_ID);
      expect(result).toHaveProperty("ticket");
      expect(typeof result.ticket).toBe("string");
      expect(result.ticket.length).toBeGreaterThanOrEqual(32);

      // Station redeems ticket
      mockRepository.authenticateWorkstation!.mockResolvedValue({
        id: WORKSTATION_ID,
        hotelId: HOTEL_ID,
      });

      const redeemed = await service.redeemPhotoTicket(WORKSTATION_TOKEN, result.ticket);
      expect(redeemed).toEqual({
        hotelId: HOTEL_ID,
        eventId: EVENT_ID,
      });
    });

    it("rejects ticket creation if feature entitlement is not enabled", async () => {
      mockEntitlementsService.getEnabledFeaturesForHotel!.mockResolvedValue([]);
      await expect(service.createPhotoTicket(HOTEL_ID, EVENT_ID)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it("rejects ticket creation if event does not exist", async () => {
      mockEntitlementsService.getEnabledFeaturesForHotel!.mockResolvedValue([
        FRONTDESK_CAMERA_INTEGRATION,
      ]);
      mockRepository.findEventForPhotoTicket!.mockResolvedValue(null);

      await expect(service.createPhotoTicket(HOTEL_ID, "non-existent")).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it("rejects ticket creation if camera has no bound workstation", async () => {
      mockEntitlementsService.getEnabledFeaturesForHotel!.mockResolvedValue([
        FRONTDESK_CAMERA_INTEGRATION,
      ]);
      mockRepository.findEventForPhotoTicket!.mockResolvedValue({
        id: "cuid-event",
        eventId: EVENT_ID,
        hotelId: HOTEL_ID,
        cameraId: CAMERA_CODE,
        hotelCameraId: "cam-id-1",
        occurredAt: new Date(OCCURRED_AT),
        hotelCamera: {
          id: "cam-id-1",
          code: CAMERA_CODE,
          name: "Front Camera",
          cameraWorkstationId: null,
          streamStatus: "RUNNING",
        },
      });

      await expect(service.createPhotoTicket(HOTEL_ID, EVENT_ID)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it("rejects ticket creation if station is offline or expired", async () => {
      mockEntitlementsService.getEnabledFeaturesForHotel!.mockResolvedValue([
        FRONTDESK_CAMERA_INTEGRATION,
      ]);
      mockRepository.findEventForPhotoTicket!.mockResolvedValue({
        id: "cuid-event",
        eventId: EVENT_ID,
        hotelId: HOTEL_ID,
        cameraId: CAMERA_CODE,
        hotelCameraId: "cam-id-1",
        occurredAt: new Date(OCCURRED_AT),
        hotelCamera: {
          id: "cam-id-1",
          code: CAMERA_CODE,
          name: "Front Camera",
          cameraWorkstationId: WORKSTATION_ID,
          streamStatus: "RUNNING",
        },
      });
      mockRepository.findActiveWorkstationById!.mockResolvedValue(null);

      await expect(service.createPhotoTicket(HOTEL_ID, EVENT_ID)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it("rejects redemption if station token is invalid", async () => {
      mockRepository.authenticateWorkstation!.mockResolvedValue(null);
      await expect(service.redeemPhotoTicket("bad-token", "some-ticket")).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it("rejects redemption if wrong workstation attempts to redeem", async () => {
      mockEntitlementsService.getEnabledFeaturesForHotel!.mockResolvedValue([
        FRONTDESK_CAMERA_INTEGRATION,
      ]);
      mockRepository.findEventForPhotoTicket!.mockResolvedValue({
        id: "cuid-event",
        eventId: EVENT_ID,
        hotelId: HOTEL_ID,
        cameraId: CAMERA_CODE,
        hotelCameraId: "cam-id-1",
        occurredAt: new Date(OCCURRED_AT),
        hotelCamera: {
          id: "cam-id-1",
          code: CAMERA_CODE,
          name: "Front Camera",
          cameraWorkstationId: WORKSTATION_ID,
          streamStatus: "RUNNING",
        },
      });
      mockRepository.findActiveWorkstationById!.mockResolvedValue({
        id: WORKSTATION_ID,
        hotelId: HOTEL_ID,
        lastSeenAt: new Date(),
      });

      const { ticket } = await service.createPhotoTicket(HOTEL_ID, EVENT_ID);

      // Station-2 attempts redemption
      mockRepository.authenticateWorkstation!.mockResolvedValue({
        id: "station-different",
        hotelId: HOTEL_ID,
      });

      await expect(service.redeemPhotoTicket(WORKSTATION_TOKEN, ticket)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });
  });

  describe("uploadEventPhoto and Telegram route", () => {
    it("delivers valid JPEG once and deduplicates repeated uploads of the same eventId", async () => {
      const validJpegBase64 = Buffer.from([0xff, 0xd8, 0x01, 0x02, 0xff, 0xd9]).toString("base64");
      const mockTelegram = {
        getCameraRoute: jest.fn().mockResolvedValue({ configured: true }),
        sendCameraEventPhoto: jest.fn().mockResolvedValue({ delivered: true }),
      };
      const camSvc = new CameraService(
        {
          ...mockRepository,
          findPhotoDeliveryContext: jest.fn().mockResolvedValue({
            hotelName: "Khách sạn Sen",
            timeZone: "Asia/Ho_Chi_Minh",
            cameraName: "Cửa chính",
            roomNumber: "201",
            occurredAt: new Date(OCCURRED_AT),
          }),
        } as never,
        mockEntitlementsService as never,
        liveSessionStore,
        photoTicketStore,
        mockTelegram as never,
      );

      mockRepository.authenticateWorkstation!.mockResolvedValue({
        id: "ws-1",
        hotelId: HOTEL_ID,
      });
      mockEntitlementsService.getEnabledFeaturesForHotel!.mockResolvedValue([
        FRONTDESK_CAMERA_INTEGRATION,
      ]);

      const first = await camSvc.uploadEventPhoto(WORKSTATION_TOKEN, {
        eventId: "evt-tele-1",
        cameraId: "cam-1",
        occurredAt: OCCURRED_AT,
        direction: "IN",
        photoBase64: validJpegBase64,
      });
      expect(first).toEqual({ success: true, delivered: true });
      expect(mockTelegram.sendCameraEventPhoto).toHaveBeenCalledTimes(1);

      const second = await camSvc.uploadEventPhoto(WORKSTATION_TOKEN, {
        eventId: "evt-tele-1",
        cameraId: "cam-1",
        occurredAt: OCCURRED_AT,
        direction: "IN",
        photoBase64: validJpegBase64,
      });
      expect(second).toEqual({ success: true, delivered: true, duplicate: true });
      expect(mockTelegram.sendCameraEventPhoto).toHaveBeenCalledTimes(1);
    });

    it.each([
      ["IN", null],
      ["OUT", { occurredAt: new Date(OCCURRED_AT) }],
      ["IN", { occurredAt: new Date("2026-11-30T08:00:00Z") }],
    ] as const)(
      "suppresses %s without a matching confirmed vacant entry (%j)",
      async (direction, ctx) => {
        const telegram = { sendCameraEventPhoto: jest.fn() };
        const findPhotoDeliveryContext = jest.fn().mockResolvedValue(ctx);
        const camera = new CameraService(
          { ...mockRepository, findPhotoDeliveryContext } as never,
          mockEntitlementsService as never,
          liveSessionStore,
          photoTicketStore,
          telegram as never,
        );
        mockRepository.authenticateWorkstation!.mockResolvedValue({
          id: "ws-1",
          hotelId: HOTEL_ID,
        });
        mockEntitlementsService.getEnabledFeaturesForHotel!.mockResolvedValue([
          FRONTDESK_CAMERA_INTEGRATION,
        ]);
        await expect(
          camera.uploadEventPhoto(WORKSTATION_TOKEN, {
            eventId: "evt-a",
            cameraId: "door-a",
            occurredAt: OCCURRED_AT,
            direction,
            photoBase64: Buffer.from([0xff, 0xd8, 0, 0, 0xff, 0xd9]).toString("base64"),
          }),
        ).resolves.toEqual({ success: true, delivered: false, reason: "NOT_VACANT_ENTRY" });
        expect(findPhotoDeliveryContext).toHaveBeenCalledWith(HOTEL_ID, "ws-1", "door-a", "evt-a");
        expect(telegram.sendCameraEventPhoto).not.toHaveBeenCalled();
      },
    );

    it("rejects non-JPEG payloads before touching Telegram", async () => {
      const mockTelegram = { sendCameraEventPhoto: jest.fn() };
      const camSvc = new CameraService(
        mockRepository as never,
        mockEntitlementsService as never,
        liveSessionStore,
        photoTicketStore,
        mockTelegram as never,
      );
      mockRepository.authenticateWorkstation!.mockResolvedValue({
        id: "ws-1",
        hotelId: HOTEL_ID,
      });
      mockEntitlementsService.getEnabledFeaturesForHotel!.mockResolvedValue([
        FRONTDESK_CAMERA_INTEGRATION,
      ]);

      await expect(
        camSvc.uploadEventPhoto(WORKSTATION_TOKEN, {
          eventId: "evt-bad",
          cameraId: "cam-1",
          occurredAt: OCCURRED_AT,
          direction: "IN",
          photoBase64: Buffer.from("not-a-jpeg").toString("base64"),
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(mockTelegram.sendCameraEventPhoto).not.toHaveBeenCalled();
    });
  });
});
