import { ServiceUnavailableException } from "@nestjs/common";
import type { JwtService } from "@nestjs/jwt";
import type { HotelAccessService } from "../../property/property-public";
import { REQUIRED_PERMISSION_KEY } from "../../../shared/decorators/require-permission.decorator";
import { RequestRealtimeTicketService } from "../application/request-realtime-ticket.service";
import { RequestRealtimeController } from "../api/request-realtime.controller";

describe("RequestRealtimeTicketService", () => {
  const hotelAccessService = {
    assertHotelAccess: jest.fn(),
    resolveRoomScope: jest
      .fn()
      .mockResolvedValue({ hotel: { id: "hotel-1" }, allowedRoomId: null, mode: "HOTEL_WIDE" }),
  } as unknown as HotelAccessService;
  const jwtService = { signAsync: jest.fn() } as unknown as JwtService;
  const prismaMock = { tenantUser: { findMany: jest.fn() } } as any;

  beforeEach(() => {
    jest.clearAllMocks();
    (hotelAccessService.assertHotelAccess as jest.Mock).mockResolvedValue(undefined);
    (hotelAccessService.resolveRoomScope as jest.Mock).mockResolvedValue({
      hotel: { id: "hotel-1" },
      allowedRoomId: null,
      mode: "HOTEL_WIDE",
    });
  });

  it("asserts hotel access and signs only scoped owner claims", async () => {
    (jwtService.signAsync as jest.Mock).mockResolvedValue("signed-ticket");
    const service = new RequestRealtimeTicketService(hotelAccessService, jwtService, prismaMock, {
      enabled: true,
      ticketSecret: "x".repeat(32),
      ticketTtlSeconds: 60,
      audience: "request-realtime",
    });

    const result = await service.issueOwnerTicket("user-1", "active-role", "hotel-1");

    expect(hotelAccessService.assertHotelAccess).toHaveBeenCalledWith(
      "user-1",
      "active-role",
      "hotel-1",
    );
    expect(hotelAccessService.resolveRoomScope).toHaveBeenCalledWith(
      "user-1",
      "active-role",
      "hotel-1",
    );
    const [claims, options] = (jwtService.signAsync as jest.Mock).mock.calls[0];
    expect(claims).toEqual(
      expect.objectContaining({
        sub: "user-1",
        hotelId: "hotel-1",
        type: "request_realtime_owner",
        jti: expect.any(String),
      }),
    );
    expect(claims).not.toHaveProperty("roomId");
    expect(claims).not.toHaveProperty("email");
    expect(claims).not.toHaveProperty("role");
    expect(claims).not.toHaveProperty("accessToken");
    expect(options).toEqual(
      expect.objectContaining({
        secret: "x".repeat(32),
        audience: "request-realtime",
        expiresIn: 60,
      }),
    );
    expect(result.ticket).toBe("signed-ticket");
    expect(new Date(result.expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it("signs room-exclusive ticket with roomId when user has room assignment", async () => {
    (jwtService.signAsync as jest.Mock).mockResolvedValue("signed-room-ticket");
    (hotelAccessService.resolveRoomScope as jest.Mock).mockResolvedValue({
      hotel: { id: "hotel-1", staffScopeMode: "ROOM_EXCLUSIVE" },
      allowedRoomId: "room-assigned-1",
      mode: "ROOM_EXCLUSIVE",
    });
    const service = new RequestRealtimeTicketService(hotelAccessService, jwtService, prismaMock, {
      enabled: true,
      ticketSecret: "x".repeat(32),
      ticketTtlSeconds: 60,
      audience: "request-realtime",
    });

    const result = await service.issueOwnerTicket("user-1", "active-role", "hotel-1");

    const [claims] = (jwtService.signAsync as jest.Mock).mock.calls[0];
    expect(claims).toEqual(
      expect.objectContaining({
        sub: "user-1",
        hotelId: "hotel-1",
        roomId: "room-assigned-1",
        type: "request_realtime_owner",
      }),
    );
    expect(result.ticket).toBe("signed-room-ticket");
  });

  it("does not sign when hotel access is denied", async () => {
    (hotelAccessService.assertHotelAccess as jest.Mock).mockRejectedValue(new Error("denied"));
    const service = new RequestRealtimeTicketService(hotelAccessService, jwtService, prismaMock, {
      enabled: true,
      ticketSecret: "x".repeat(32),
      ticketTtlSeconds: 60,
      audience: "request-realtime",
    });
    await expect(service.issueOwnerTicket("user-1", "active-role", "hotel-2")).rejects.toThrow(
      "denied",
    );
    expect(jwtService.signAsync).not.toHaveBeenCalled();
  });

  it.each([{ roomIds: ["room-101", "room-102"] }, { roomIds: [] }])(
    "signs exact responsibility room set, including an empty set",
    async ({ roomIds }) => {
      (hotelAccessService.resolveRoomScope as jest.Mock).mockResolvedValue({
        hotel: { id: "hotel-1" },
        allowedRoomId: null,
        allowedRoomIds: roomIds,
        mode: "HOTEL_WIDE",
      });
      const service = new RequestRealtimeTicketService(hotelAccessService, jwtService, prismaMock, {
        enabled: true,
        ticketSecret: "x".repeat(32),
        ticketTtlSeconds: 60,
        audience: "request-realtime",
      });
      await service.issueOwnerTicket("user-1", "active-role", "hotel-1");
      const [claims] = (jwtService.signAsync as jest.Mock).mock.calls[0];
      expect(claims.roomIds).toEqual(roomIds);
      expect(claims).not.toHaveProperty("roomId");
    },
  );

  it("does not sign a ticket when resolving responsibility fails closed", async () => {
    (hotelAccessService.resolveRoomScope as jest.Mock).mockRejectedValueOnce(
      new Error("invalid responsibility"),
    );
    const service = new RequestRealtimeTicketService(hotelAccessService, jwtService, prismaMock, {
      enabled: true,
      ticketSecret: "x".repeat(32),
      ticketTtlSeconds: 60,
      audience: "request-realtime",
    });
    await expect(service.issueOwnerTicket("user-1", "active-role", "hotel-1")).rejects.toThrow(
      "invalid responsibility",
    );
    expect(jwtService.signAsync).not.toHaveBeenCalled();
  });

  it("returns deliberate unavailable behavior while disabled", async () => {
    const service = new RequestRealtimeTicketService(hotelAccessService, jwtService, prismaMock, {
      enabled: false,
      ticketSecret: null,
      ticketTtlSeconds: 60,
      audience: "request-realtime",
    });
    await expect(
      service.issueOwnerTicket("user-1", "active-role", "hotel-1"),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});

describe("RequestRealtimeController authorization boundary", () => {
  it("keeps JWT authentication and delegates hotel authorization to the ticket service", () => {
    const issue: unknown = Object.getOwnPropertyDescriptor(
      RequestRealtimeController.prototype,
      "issue",
    )?.value;
    expect(issue).toBeDefined();
    expect(Reflect.getMetadata(REQUIRED_PERMISSION_KEY, issue as object)).toEqual([
      "hotel.requests.view",
      "hotel.rooms.view",
      "hotel.dashboard.view",
      "hotel.stays.view",
    ]);
  });
});
