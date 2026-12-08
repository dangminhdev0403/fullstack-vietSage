import { BadRequestException, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { TransformationInterceptor } from "../../../common/interceptors/transformation.interceptor";
import { hashOpaqueToken } from "../../../common/security/token-hash.util";
import { PrismaService } from "../../../prisma/prisma.service";
import { BiometricWorkstationsService } from "../../biometric-workstations/biometric-workstations-public";
import { BiometricWorkstationsRepository } from "../../biometric-workstations/infrastructure/biometric-workstations.repository";
import { HotelFeatureEntitlementsService } from "../../property/property-public";
import { StationServiceAlertsController } from "../api/station-service-alerts.controller";
import { GuestOsRepository } from "../infrastructure/repositories/guest-os.repository";

const after = "2026-12-08T01:02:03.000Z";
const afterId = "request-1";
const createdAt = new Date(after);

describe("StationServiceAlertsController", () => {
  const requireActiveStationHotel = jest.fn();
  const findMany = jest.fn();
  const stationAuth = { requireActiveStationHotel } as unknown as BiometricWorkstationsService;
  const prisma = { guestRequest: { findMany } } as unknown as PrismaService;
  const controller = new StationServiceAlertsController(stationAuth, new GuestOsRepository(prisma));

  beforeEach(() => {
    jest.resetAllMocks();
    requireActiveStationHotel.mockResolvedValue("connected-hotel");
    findMany.mockResolvedValue([]);
  });

  it("does not read requests before the station has an initialized cursor", async () => {
    await expect(controller.list("Bearer token", {})).resolves.toEqual({
      alerts: [],
      nextCursor: { id: "", createdAt: expect.any(String) },
    });
    expect(requireActiveStationHotel).toHaveBeenCalledWith("token");
    expect(findMany).not.toHaveBeenCalled();
  });

  it("pages only pending guest requests from the enrolled hotel and projects a minimal alert", async () => {
    findMany.mockResolvedValue([
      {
        id: "request-2",
        createdAt,
        priority: "URGENT",
        room: { roomNumber: "302" },
      },
    ]);

    await expect(controller.list("Bearer token", { after, afterId })).resolves.toEqual({
      alerts: [{ id: "request-2", createdAt: after, roomNumber: "302", urgent: true }],
      nextCursor: { id: "request-2", createdAt: after },
    });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 50,
        where: {
          hotelId: "connected-hotel",
          status: "PENDING",
          sessionId: { not: null },
          createdAt: { gte: createdAt },
          OR: [{ createdAt: { gt: createdAt } }, { createdAt, id: { gt: afterId } }],
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),
    );
  });

  it("preserves the cursor during idle polls and accepts the initial empty ID", async () => {
    await expect(controller.list("Bearer token", { after, afterId: "" })).resolves.toEqual({
      alerts: [],
      nextCursor: { id: "", createdAt: after },
    });
  });

  it("rejects missing or revoked workstation credentials before reading requests", async () => {
    requireActiveStationHotel.mockRejectedValue(new UnauthorizedException());
    await expect(controller.list(undefined, {})).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(controller.list("Bearer revoked", { after, afterId })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(findMany).not.toHaveBeenCalled();
  });

  it.each([{ after }, { afterId }, { after, afterId, hotelId: "another-hotel" }])(
    "rejects invalid or cross-hotel query fields",
    async (query) => {
      await expect(controller.list("Bearer token", query)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(findMany).not.toHaveBeenCalled();
    },
  );
});

it("serves minimal alerts over HTTP with the device credential and a private response", async () => {
  const findStation = jest
    .fn()
    .mockImplementation(({ where }) =>
      where.tokenHash === hashOpaqueToken("enrolled-station")
        ? { hotelId: "connected-hotel" }
        : null,
    );
  const findMany = jest.fn().mockResolvedValue([
    {
      id: "request-2",
      createdAt,
      priority: "NORMAL",
      room: { roomNumber: "302" },
    },
  ]);
  const module = await Test.createTestingModule({
    controllers: [StationServiceAlertsController],
    providers: [
      BiometricWorkstationsService,
      BiometricWorkstationsRepository,
      GuestOsRepository,
      { provide: HotelFeatureEntitlementsService, useValue: {} },
      {
        provide: PrismaService,
        useValue: { biometricWorkstation: { findFirst: findStation }, guestRequest: { findMany } },
      },
    ],
  }).compile();
  const app = module.createNestApplication();
  try {
    app.useGlobalInterceptors(new TransformationInterceptor(app.get(Reflector)));
    await app.init();
    const path = "/biometric-workstations/service-alerts";
    await request(app.getHttpServer())
      .get(path)
      .set("Authorization", "Bearer revoked-station")
      .timeout({ deadline: 5_000 })
      .expect(401);
    expect(findMany).not.toHaveBeenCalled();

    const response = await request(app.getHttpServer())
      .get(path)
      .query({ after, afterId: "" })
      .set("Authorization", "Bearer enrolled-station")
      .timeout({ deadline: 5_000 })
      .expect("Cache-Control", "no-store, private")
      .expect(200);
    expect(response.body.data).toEqual({
      alerts: [{ id: "request-2", createdAt: after, urgent: false, roomNumber: "302" }],
      nextCursor: { id: "request-2", createdAt: after },
    });
    expect(findStation).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          revokedAt: null,
          hotel: { featureEntitlements: expect.any(Object) },
        }),
        select: { hotelId: true },
      }),
    );
  } finally {
    await app.close();
  }
}, 30_000);
