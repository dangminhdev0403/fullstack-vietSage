import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  CameraPhotoTicketStore,
  DEFAULT_PHOTO_TICKET_TTL_MS,
} from "../application/camera-photo-ticket.store";

describe("CameraPhotoTicketStore", () => {
  let store: CameraPhotoTicketStore;

  beforeEach(() => {
    store = new CameraPhotoTicketStore();
  });

  it("creates a ticket bound to matching hotel, event, and workstation", () => {
    const now = new Date("2026-11-30T10:00:00.000Z");
    const ticket = store.createTicket(
      {
        hotelId: "hotel-1",
        eventId: "event-uuid-123",
        workstationId: "workstation-1",
        cameraId: "camera-1",
      },
      now,
    );

    expect(ticket.ticket).toBeDefined();
    expect(ticket.ticket.length).toBeGreaterThanOrEqual(32);
    expect(ticket.hotelId).toBe("hotel-1");
    expect(ticket.eventId).toBe("event-uuid-123");
    expect(ticket.workstationId).toBe("workstation-1");
    expect(ticket.cameraId).toBe("camera-1");
    expect(ticket.consumedAt).toBeNull();
    expect(ticket.expiresAt.getTime()).toBe(now.getTime() + DEFAULT_PHOTO_TICKET_TTL_MS);
  });

  it("redeems ticket once successfully for matching workstation and hotel", () => {
    const now = new Date("2026-11-30T10:00:00.000Z");
    const ticket = store.createTicket(
      {
        hotelId: "hotel-1",
        eventId: "event-uuid-123",
        workstationId: "workstation-1",
        cameraId: "camera-1",
      },
      now,
    );

    const redeemed = store.redeemTicket(
      ticket.ticket,
      "hotel-1",
      "workstation-1",
      new Date(now.getTime() + 5_000),
    );
    expect(redeemed).toEqual({
      hotelId: "hotel-1",
      eventId: "event-uuid-123",
    });

    // Re-redemption fails closed with ConflictException
    expect(() =>
      store.redeemTicket(
        ticket.ticket,
        "hotel-1",
        "workstation-1",
        new Date(now.getTime() + 6_000),
      ),
    ).toThrow(ConflictException);
  });

  it("fails closed when wrong workstation attempts redemption", () => {
    const now = new Date("2026-11-30T10:00:00.000Z");
    const ticket = store.createTicket(
      {
        hotelId: "hotel-1",
        eventId: "event-uuid-123",
        workstationId: "workstation-1",
        cameraId: "camera-1",
      },
      now,
    );

    expect(() =>
      store.redeemTicket(
        ticket.ticket,
        "hotel-1",
        "workstation-2",
        new Date(now.getTime() + 1_000),
      ),
    ).toThrow(ForbiddenException);
  });

  it("fails closed when wrong hotel attempts redemption", () => {
    const now = new Date("2026-11-30T10:00:00.000Z");
    const ticket = store.createTicket(
      {
        hotelId: "hotel-1",
        eventId: "event-uuid-123",
        workstationId: "workstation-1",
        cameraId: "camera-1",
      },
      now,
    );

    expect(() =>
      store.redeemTicket(
        ticket.ticket,
        "hotel-2",
        "workstation-1",
        new Date(now.getTime() + 1_000),
      ),
    ).toThrow(ForbiddenException);
  });

  it("rejects expired ticket", () => {
    const now = new Date("2026-11-30T10:00:00.000Z");
    const ticket = store.createTicket(
      {
        hotelId: "hotel-1",
        eventId: "event-uuid-123",
        workstationId: "workstation-1",
        cameraId: "camera-1",
        ttlMs: 30_000,
      },
      now,
    );

    const expiredTime = new Date(now.getTime() + 30_001);
    expect(() =>
      store.redeemTicket(ticket.ticket, "hotel-1", "workstation-1", expiredTime),
    ).toThrow(BadRequestException);
  });

  it("throws NotFoundException for non-existent ticket", () => {
    expect(() => store.redeemTicket("non-existent-ticket", "hotel-1", "workstation-1")).toThrow(
      NotFoundException,
    );
  });

  it("prunes expired and consumed entries past grace period", () => {
    const t0 = new Date("2026-11-30T10:00:00.000Z");
    const ticket1 = store.createTicket(
      { hotelId: "h1", eventId: "e1", workstationId: "w1", cameraId: "c1", ttlMs: 10_000 },
      t0,
    );
    store.redeemTicket(ticket1.ticket, "h1", "w1", new Date(t0.getTime() + 1_000));

    const ticket2 = store.createTicket(
      { hotelId: "h1", eventId: "e2", workstationId: "w1", cameraId: "c2", ttlMs: 10_000 },
      t0,
    );

    // After 3 minutes (past PRUNE_GRACE_PERIOD_MS of 2 minutes)
    const tFuture = new Date(t0.getTime() + 180_000);
    const pruned = store.cleanupExpired(tFuture);
    expect(pruned).toBe(2);
    expect(store.getTicket(ticket1.ticket)).toBeNull();
    expect(store.getTicket(ticket2.ticket)).toBeNull();
  });

  it("rejects ticket issuance when capacity is reached and all tickets are active", () => {
    const limitedStore = new CameraPhotoTicketStore(2);
    const now = new Date("2026-11-30T10:00:00.000Z");

    limitedStore.createTicket(
      { hotelId: "h1", eventId: "e1", workstationId: "w1", cameraId: "c1" },
      now,
    );
    limitedStore.createTicket(
      { hotelId: "h1", eventId: "e2", workstationId: "w1", cameraId: "c2" },
      now,
    );

    // 3rd issuance fails closed because both existing tickets are active
    expect(() =>
      limitedStore.createTicket(
        { hotelId: "h1", eventId: "e3", workstationId: "w1", cameraId: "c3" },
        now,
      ),
    ).toThrow(ServiceUnavailableException);
  });
});
