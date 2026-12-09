import { BadRequestException, UnprocessableEntityException } from "@nestjs/common";
import { RequestRealtimeEmitter } from "../../../request-realtime.emitter";
import { MobileIntakeService } from "../application/mobile-intake.service";

describe("MobileIntakeService", () => {
  let service: MobileIntakeService;
  let emitSpy: jest.Mock;
  let toSpy: jest.Mock;

  beforeEach(() => {
    service = new MobileIntakeService();
    emitSpy = jest.fn();
    toSpy = jest.fn(() => ({ emit: emitSpy }));
    RequestRealtimeEmitter.bind({ to: toSpy } as never);
  });

  afterEach(() => {
    RequestRealtimeEmitter.clearMobileIntakeTargets();
    RequestRealtimeEmitter.bind(null as never);
  });

  it("parses full 7-segment Vietnamese CCCD QR and pushes to active self check-in box", () => {
    RequestRealtimeEmitter.registerMobileIntakeTarget({
      socketId: "sock-self-1",
      hotelId: "hotel-1",
      userId: "user-1",
      targetLabel: "Phòng 301 - Check-in",
      targetContext: "stay-301",
    });

    const result = service.pushScan({
      hotelId: "hotel-1",
      userId: "user-1",
      userEmail: "letan@hotel.vn",
      dto: {
        transferId: "tx-cccd-1",
        scope: "SELF",
        deviceName: "iPhone Lễ Tân",
        capturedAt: "2026-12-08T10:00:00.000Z",
        rawQr: "079095001234|025123456|NGUYỄN VĂN A|15081995|Nam|123 Lê Lợi, Q1, TP.HCM|10052021",
      },
    });

    expect(result).toEqual({
      transferId: "tx-cccd-1",
      delivered: true,
      deliveredCount: 1,
      targetLabel: "Phòng 301 - Check-in",
      targetContext: "stay-301",
      reason: null,
      guestCount: 1,
      guests: [
        {
          displayName: "NGUYỄN VĂN A",
          identityNumber: "079095001234",
          dateOfBirth: "1995-08-15",
          gender: "Nam",
          residencePlace: "123 Lê Lợi, Q1, TP.HCM",
          identityIssueDate: "2021-05-10",
          documentKind: "cccd",
          missingBcaFields: [],
        },
      ],
    });

    expect(toSpy).toHaveBeenCalledTimes(1);
    expect(toSpy).toHaveBeenCalledWith("sock-self-1");
    expect(emitSpy).toHaveBeenCalledWith(
      "mobile_intake.received",
      expect.objectContaining({
        eventId: expect.any(String),
        transferId: "tx-cccd-1",
        hotelId: "hotel-1",
        senderUserId: "user-1",
        senderEmail: "letan@hotel.vn",
        deviceName: "iPhone Lễ Tân",
        scope: "SELF",
        capturedAt: "2026-12-08T10:00:00.000Z",
        guests: result.guests,
      }),
    );
  });

  it("supports partial pipe-separated CCCD QR (2-3 segments) and populates missingBcaFields without rejecting", () => {
    RequestRealtimeEmitter.registerMobileIntakeTarget({
      socketId: "sock-self-1",
      hotelId: "hotel-1",
      userId: "user-1",
    });

    const result = service.pushScan({
      hotelId: "hotel-1",
      userId: "user-1",
      dto: {
        scope: "SELF",
        rawQr: "079095001234|TRẦN THỊ B",
      },
    });

    expect(result.delivered).toBe(true);
    expect(result.guestCount).toBe(1);
    expect(result.guests[0]).toEqual({
      identityNumber: "079095001234",
      displayName: "TRẦN THỊ B",
      documentKind: "cccd",
      missingBcaFields: ["dateOfBirth"],
    });
  });

  it("accepts partial/incomplete guest payload with non-standard ID length and unparseable/year-only dates", () => {
    RequestRealtimeEmitter.registerMobileIntakeTarget({
      socketId: "sock-self-1",
      hotelId: "hotel-1",
      userId: "user-1",
    });

    const result = service.pushScan({
      hotelId: "hotel-1",
      userId: "user-1",
      dto: {
        scope: "SELF",
        items: [
          {
            guest: {
              identityNumber: "  ab 12 ",
              dateOfBirth: "32/13/1995",
            },
          },
          {
            guest: {
              displayName: "Lê Văn C",
              dateOfBirth: "1988",
              identityIssueDate: "05/11/2022",
            },
          },
        ],
      },
    });

    expect(result.guestCount).toBe(2);
    expect(result.guests[0]).toEqual({
      identityNumber: "AB12",
      dateOfBirth: "32/13/1995",
      missingBcaFields: ["displayName"],
    });
    expect(result.guests[1]).toEqual({
      displayName: "Lê Văn C",
      dateOfBirth: "1988",
      identityIssueDate: "2022-11-05",
      missingBcaFields: ["identityNumber"],
    });
  });

  it("parses TD3 passport MRZ and TD1 CCCD MRZ lines and lets explicit guest fields override parsed values", () => {
    RequestRealtimeEmitter.registerMobileIntakeTarget({
      socketId: "sock-self-1",
      hotelId: "hotel-1",
      userId: "user-1",
    });

    const td3 = [
      "P<VNMPHAM<<MINH<ANH<<<<<<<<<<<<<<<<<<<<<<<<<",
      "C123456789VNM9005121F3005128<<<<<<<<<<<<<<04",
    ].join("\n");

    const td1 = [
      "IDVNM095001234<079095001234<<<",
      "9508151M3508152VNM<<<<<<<<<<<8",
      "NGUYEN<<VAN<NAM<<<<<<<<<<<<<<<",
    ].join("\n");

    const result = service.pushScan({
      hotelId: "hotel-1",
      userId: "user-1",
      dto: {
        scope: "SELF",
        items: [{ rawQr: td3, guest: { displayName: "PHẠM MINH ANH" } }, { rawQr: td1 }],
      },
    });

    expect(result.guestCount).toBe(2);
    expect(result.guests[0]).toEqual({
      displayName: "PHẠM MINH ANH",
      identityNumber: "C12345678",
      dateOfBirth: "1990-05-12",
      gender: "Nữ",
      nationality: "VNM",
      identityExpiryDate: "2030-05-12",
      documentKind: "passport",
      missingBcaFields: [],
    });
    expect(result.guests[1]).toEqual({
      displayName: "NGUYEN VAN NAM",
      identityNumber: "079095001234",
      dateOfBirth: "1995-08-15",
      gender: "Nam",
      nationality: "VNM",
      identityExpiryDate: "2035-08-15",
      documentKind: "cccd",
      missingBcaFields: [],
    });
  });

  it.each([
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ2bmVpZC0xIiwiZXhwIjoxOTAwMDAwMDAwfQ.signature",
    "https://vneid.gov.vn/qr?token=dynamic123",
    '{"type":"VNEID_DYNAMIC","token":"abc123"}',
  ])(
    "rejects dynamic VNeID QR (%s) with 422 MOBILE_INTAKE_VNEID_DYNAMIC_QR when no guest fields are provided",
    (rawQr) => {
      try {
        service.pushScan({
          hotelId: "hotel-1",
          userId: "user-1",
          dto: { scope: "SELF", rawQr },
        });
        fail("Expected UnprocessableEntityException");
      } catch (error) {
        expect(error).toBeInstanceOf(UnprocessableEntityException);
        expect((error as UnprocessableEntityException).getResponse()).toEqual({
          code: "MOBILE_INTAKE_VNEID_DYNAMIC_QR",
          message:
            "Mã QR động VNeID không chứa thông tin CCCD. Vui lòng quét mã QR góc phải trên thẻ CCCD gắn chip hoặc nhập tay.",
        });
      }
      expect(toSpy).not.toHaveBeenCalled();
    },
  );

  it("still merges explicit guest fields even when rawQr is a dynamic VNeID QR", () => {
    RequestRealtimeEmitter.registerMobileIntakeTarget({
      socketId: "sock-self-1",
      hotelId: "hotel-1",
      userId: "user-1",
    });

    const result = service.pushScan({
      hotelId: "hotel-1",
      userId: "user-1",
      dto: {
        scope: "SELF",
        rawQr: "https://vneid.gov.vn/qr?token=dynamic123",
        guest: {
          displayName: "Nguyễn Thủ Công",
          identityNumber: "079099000111",
          dateOfBirth: "20001231",
        },
      },
    });

    expect(result.delivered).toBe(true);
    expect(result.guests[0]).toEqual({
      displayName: "Nguyễn Thủ Công",
      identityNumber: "079099000111",
      dateOfBirth: "2000-12-31",
      missingBcaFields: [],
    });
  });

  it("rejects empty payload with 400 MOBILE_INTAKE_EMPTY_PAYLOAD", () => {
    try {
      service.pushScan({
        hotelId: "hotel-1",
        userId: "user-1",
        dto: { scope: "SELF" },
      });
      fail("Expected BadRequestException");
    } catch (error) {
      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).getResponse()).toEqual({
        code: "MOBILE_INTAKE_EMPTY_PAYLOAD",
        message: "Cần ít nhất một thông tin giấy tờ khách hoặc chuỗi rawQr.",
      });
    }
    expect(toSpy).not.toHaveBeenCalled();
  });

  it("returns delivered=false with NO_ACTIVE_CHECKIN_BOX and emits 0 events when no check-in box is open", () => {
    const result = service.pushScan({
      hotelId: "hotel-1",
      userId: "user-1",
      dto: {
        scope: "SELF",
        guest: { displayName: "Khách Test" },
      },
    });

    expect(result).toEqual({
      transferId: expect.any(String),
      delivered: false,
      deliveredCount: 0,
      targetLabel: null,
      targetContext: null,
      reason: "NO_ACTIVE_CHECKIN_BOX",
      guestCount: 1,
      guests: [
        {
          displayName: "Khách Test",
          missingBcaFields: ["identityNumber", "dateOfBirth"],
        },
      ],
    });
    expect(toSpy).not.toHaveBeenCalled();
    expect(emitSpy).not.toHaveBeenCalled();
  });

  it("routes SELF only to own user, HOTEL_DESK prefers self then falls back to desk, and most-recently-focused tab wins", () => {
    RequestRealtimeEmitter.registerMobileIntakeTarget({
      socketId: "sock-colleague-1",
      hotelId: "hotel-1",
      userId: "user-2",
      targetLabel: "Quầy Lễ Tân 2",
      targetContext: "desk-2",
    });

    // SELF scope should NOT deliver to colleague
    const selfMiss = service.pushScan({
      hotelId: "hotel-1",
      userId: "user-1",
      dto: { scope: "SELF", guest: { displayName: "Khách 1" } },
    });
    expect(selfMiss.delivered).toBe(false);
    expect(selfMiss.reason).toBe("NO_ACTIVE_CHECKIN_BOX");
    expect(toSpy).not.toHaveBeenCalled();

    // HOTEL_DESK scope falls back to colleague's active check-in box in the same hotel
    const deskHit = service.pushScan({
      hotelId: "hotel-1",
      userId: "user-1",
      dto: { scope: "HOTEL_DESK", guest: { displayName: "Khách 2" } },
    });
    expect(deskHit.delivered).toBe(true);
    expect(deskHit.targetLabel).toBe("Quầy Lễ Tân 2");
    expect(toSpy).toHaveBeenCalledWith("sock-colleague-1");

    toSpy.mockClear();
    emitSpy.mockClear();

    // Now user-1 opens two check-in tabs; the second (more recently focused) wins even for HOTEL_DESK
    RequestRealtimeEmitter.registerMobileIntakeTarget({
      socketId: "sock-user1-old",
      hotelId: "hotel-1",
      userId: "user-1",
      targetLabel: "Tab Cũ",
      targetContext: "room-101",
    });
    RequestRealtimeEmitter.registerMobileIntakeTarget({
      socketId: "sock-user1-latest",
      hotelId: "hotel-1",
      userId: "user-1",
      targetLabel: "Tab Mới Nhất",
      targetContext: "room-202",
    });

    const latestHit = service.pushScan({
      hotelId: "hotel-1",
      userId: "user-1",
      dto: { scope: "HOTEL_DESK", guest: { displayName: "Khách 3" } },
    });
    expect(latestHit.delivered).toBe(true);
    expect(latestHit.deliveredCount).toBe(1);
    expect(latestHit.targetLabel).toBe("Tab Mới Nhất");
    expect(latestHit.targetContext).toBe("room-202");
    expect(toSpy).toHaveBeenCalledTimes(1);
    expect(toSpy).toHaveBeenCalledWith("sock-user1-latest");

    // Status reflects active counts accurately
    expect(service.getStatus("hotel-1", "user-1")).toEqual({
      activeCheckInBoxes: 3,
      selfActiveCheckInBoxes: 2,
      activeTargets: [
        { targetLabel: "Tab Mới Nhất", targetContext: "room-202", ownSession: true },
        { targetLabel: "Tab Cũ", targetContext: "room-101", ownSession: true },
        { targetLabel: "Quầy Lễ Tân 2", targetContext: "desk-2", ownSession: false },
      ],
    });
  });
});
