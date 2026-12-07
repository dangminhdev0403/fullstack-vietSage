import { BadRequestException, UnauthorizedException } from "@nestjs/common";
import { BiometricWorkstationsController } from "../api/biometric-workstations.controller";
import type { BiometricWorkstationsService } from "../application/biometric-workstations.service";
import type { HotelAccessService } from "../../property/application/hotel-access.service";

describe("BiometricWorkstationsController", () => {
  let controller: BiometricWorkstationsController;
  let service: jest.Mocked<Partial<BiometricWorkstationsService>>;
  let hotelAccessService: jest.Mocked<Partial<HotelAccessService>>;

  beforeEach(() => {
    service = {
      enroll: jest.fn().mockResolvedValue({
        token: "enrolled-token",
        hotelId: "hotel-1",
        workstationId: "ws-123",
      }),
      revokeCurrentWorkstation: jest.fn().mockResolvedValue({
        revoked: true,
        workstationId: "ws-123",
        hotelId: "hotel-1",
      }),
      issuePairing: jest.fn().mockResolvedValue({
        code: "PAIR-123456",
        expiresAt: 1234567890,
      }),
      bindForAccount: jest.fn().mockResolvedValue({
        token: "bound-token",
        hotelId: "hotel-1",
        hotelName: "Hotel One",
        workstationId: "ws-bound-1",
        enabledFeatures: ["frontdesk.hn2n_cccd_scanner"],
      }),
    };
    hotelAccessService = {
      assertHotelAccess: jest.fn().mockResolvedValue(undefined),
    };
    controller = new BiometricWorkstationsController(
      service as unknown as BiometricWorkstationsService,
      hotelAccessService as unknown as HotelAccessService,
    );
  });

  describe("enroll", () => {
    const validVerifier = "abcdef1234567890abcdef1234567890abcdef1234567890";

    it("parses valid enrollment payload and calls service", async () => {
      const result = await controller.enroll({
        code: "ENROLL-123",
        verifier: validVerifier,
      });
      expect(service.enroll).toHaveBeenCalledWith("ENROLL-123", validVerifier);
      expect(result).toEqual({
        token: "enrolled-token",
        hotelId: "hotel-1",
        workstationId: "ws-123",
      });
    });

    it("rejects verifier shorter than 43 characters", () => {
      expect(() =>
        controller.enroll({
          code: "ENROLL-123",
          verifier: "too-short",
        }),
      ).toThrow(BadRequestException);
    });

    it("rejects missing code or verifier", () => {
      expect(() => controller.enroll({})).toThrow(BadRequestException);
      expect(() => controller.enroll({ code: "ENROLL-123" })).toThrow(BadRequestException);
      expect(() => controller.enroll({ verifier: validVerifier })).toThrow(BadRequestException);
    });
  });

  describe("revokeCurrent", () => {
    it("extracts bearer token and calls service", async () => {
      const result = await controller.revokeCurrent("Bearer token-abc-123");
      expect(service.revokeCurrentWorkstation).toHaveBeenCalledWith("token-abc-123");
      expect(result).toEqual({
        revoked: true,
        workstationId: "ws-123",
        hotelId: "hotel-1",
      });
    });

    it("throws UnauthorizedException on missing or malformed header", () => {
      expect(() => controller.revokeCurrent(undefined)).toThrow(UnauthorizedException);
      expect(() => controller.revokeCurrent("Basic abc")).toThrow(UnauthorizedException);
      expect(() => controller.revokeCurrent("Bearer ")).toThrow(UnauthorizedException);
    });
  });

  describe("issuePairing", () => {
    const mockRequest = {
      user: { userId: "user-1", roleId: "role-1" },
    } as any;

    it("passes challenge when provided in request body", async () => {
      const challenge = "E9Melhoa2OwvFrGMTJguCH5rtx64ZWqiJ61Z35nyP8g";
      await controller.issuePairing(mockRequest, "hotel-1", { challenge });

      expect(hotelAccessService.assertHotelAccess).toHaveBeenCalledWith(
        "user-1",
        "role-1",
        "hotel-1",
      );
      expect(service.issuePairing).toHaveBeenCalledWith("hotel-1", "user-1", { challenge });
    });

    it("rejects missing body, missing challenge, or malformed challenge with BadRequestException", async () => {
      await expect(controller.issuePairing(mockRequest, "hotel-1")).rejects.toBeInstanceOf(
        BadRequestException,
      );

      for (const body of [
        undefined,
        {},
        null,
        [],
        { challenge: "" },
        { challenge: "   " },
        { challenge: "!".repeat(43) },
        { challenge: 123 },
      ]) {
        await expect(controller.issuePairing(mockRequest, "hotel-1", body)).rejects.toBeInstanceOf(
          BadRequestException,
        );
      }

      expect(hotelAccessService.assertHotelAccess).not.toHaveBeenCalled();
      expect(service.issuePairing).not.toHaveBeenCalled();
    });
  });

  describe("bindForAccount", () => {
    it("asserts hotel access and binds workstation for desktop account session", async () => {
      const mockRequest = {
        user: { userId: "frontdesk-1", roleId: "role-fd", sessionId: "sess-fd-1" },
      } as any;

      const result = await controller.bindForAccount(mockRequest, {
        hotelId: "hotel-1",
        replaceExisting: true,
      });

      expect(hotelAccessService.assertHotelAccess).toHaveBeenCalledWith(
        "frontdesk-1",
        "role-fd",
        "hotel-1",
      );
      expect(service.bindForAccount).toHaveBeenCalledWith({
        hotelId: "hotel-1",
        userId: "frontdesk-1",
        sessionId: "sess-fd-1",
        replaceExisting: true,
      });
      expect(result).toMatchObject({ token: "bound-token", hotelId: "hotel-1" });
    });
  });
});
