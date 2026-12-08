import { BadRequestException, ForbiddenException } from "@nestjs/common";
import type { RequestWithRequiredUser } from "../../../shared/security";
import type { HotelAccessService } from "../../property/property-public";
import { MobileIntakeController } from "../api/mobile-intake.controller";

function createRequest(overrides?: Partial<RequestWithRequiredUser["user"]>) {
  return {
    user: {
      userId: "user-1",
      email: "letan@vietsage.vn",
      roleId: "role-frontdesk",
      ...overrides,
    },
  } as RequestWithRequiredUser;
}

describe("MobileIntakeController", () => {
  let service: { pushScan: jest.Mock; getStatus: jest.Mock };
  let hotelAccessService: { assertHotelAccess: jest.Mock };
  let controller: MobileIntakeController;

  beforeEach(() => {
    service = {
      pushScan: jest.fn(),
      getStatus: jest.fn(),
    };
    hotelAccessService = {
      assertHotelAccess: jest.fn().mockResolvedValue(undefined),
    };
    controller = new MobileIntakeController(
      service,
      hotelAccessService as unknown as HotelAccessService,
    );
  });

  describe("push", () => {
    it("enforces hotel access, validates with Zod, defaults scope to SELF, and delegates to service", async () => {
      const expectedResponse = {
        transferId: "tx-1",
        delivered: true,
        deliveredCount: 1,
        targetLabel: "Phòng 101",
        targetContext: "stay-1",
        reason: null,
        guestCount: 1,
        guests: [
          { displayName: "Nguyễn Văn A", missingBcaFields: ["identityNumber", "dateOfBirth"] },
        ],
      };
      service.pushScan.mockReturnValue(expectedResponse);

      const result = await controller.push(createRequest(), " hotel-1 ", {
        deviceName: "  Pixel 9  ",
        guest: {
          displayName: "  Nguyễn Văn A  ",
          identityNumber: null,
          documentKind: "CCCD",
        },
      });

      expect(hotelAccessService.assertHotelAccess).toHaveBeenCalledWith(
        "user-1",
        "role-frontdesk",
        "hotel-1",
      );
      expect(service.pushScan).toHaveBeenCalledWith({
        hotelId: "hotel-1",
        userId: "user-1",
        userEmail: "letan@vietsage.vn",
        dto: {
          scope: "SELF",
          deviceName: "Pixel 9",
          guest: {
            displayName: "Nguyễn Văn A",
            documentKind: "cccd",
          },
        },
      });
      expect(result).toEqual(expectedResponse);
    });

    it("denies access and does not call service when assertHotelAccess rejects", async () => {
      hotelAccessService.assertHotelAccess.mockRejectedValueOnce(
        new ForbiddenException("Không có quyền truy cập khách sạn"),
      );

      await expect(
        controller.push(createRequest(), "hotel-other", {
          rawQr: "079095001234||NGUYEN VAN A|15081995",
        }),
      ).rejects.toThrow(ForbiddenException);

      expect(service.pushScan).not.toHaveBeenCalled();
    });

    it("rejects empty hotelId, invalid scope, or oversized items array via Zod", async () => {
      await expect(controller.push(createRequest(), "   ", { rawQr: "a|b" })).rejects.toThrow(
        BadRequestException,
      );

      await expect(
        controller.push(createRequest(), "hotel-1", { scope: "ALL_HOTELS", rawQr: "a|b" }),
      ).rejects.toThrow(BadRequestException);

      const tooManyItems = Array.from({ length: 21 }, (_, idx) => ({
        guest: { displayName: `Guest ${idx}` },
      }));
      await expect(
        controller.push(createRequest(), "hotel-1", { items: tooManyItems }),
      ).rejects.toThrow(BadRequestException);

      expect(hotelAccessService.assertHotelAccess).not.toHaveBeenCalled();
      expect(service.pushScan).not.toHaveBeenCalled();
    });
  });

  describe("status", () => {
    it("enforces hotel access and returns mobile intake status", async () => {
      const expectedStatus = {
        activeCheckInBoxes: 2,
        selfActiveCheckInBoxes: 1,
        activeTargets: [
          { targetLabel: "Check-in P.201", targetContext: "stay-201", ownSession: true },
        ],
      };
      service.getStatus.mockReturnValue(expectedStatus);

      const result = await controller.status(createRequest(), "hotel-1");

      expect(hotelAccessService.assertHotelAccess).toHaveBeenCalledWith(
        "user-1",
        "role-frontdesk",
        "hotel-1",
      );
      expect(service.getStatus).toHaveBeenCalledWith("hotel-1", "user-1");
      expect(result).toEqual(expectedStatus);
    });

    it("denies status access when assertHotelAccess rejects", async () => {
      hotelAccessService.assertHotelAccess.mockRejectedValueOnce(
        new ForbiddenException("Không có quyền truy cập khách sạn"),
      );

      await expect(controller.status(createRequest(), "hotel-other")).rejects.toThrow(
        ForbiddenException,
      );
      expect(service.getStatus).not.toHaveBeenCalled();
    });

    it("rejects blank hotelId on status endpoint", async () => {
      await expect(controller.status(createRequest(), "")).rejects.toThrow(BadRequestException);
      expect(hotelAccessService.assertHotelAccess).not.toHaveBeenCalled();
    });
  });
});
