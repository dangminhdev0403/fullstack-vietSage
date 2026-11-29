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
      pair: jest.fn().mockResolvedValue({ token: "workstation-token", hotelId: "hotel-1" }),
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
    };
    hotelAccessService = {
      assertHotelAccess: jest.fn().mockResolvedValue(undefined),
    };
    controller = new BiometricWorkstationsController(
      service as unknown as BiometricWorkstationsService,
      hotelAccessService as unknown as HotelAccessService,
    );
  });

  describe("pair", () => {
    it("parses valid pairing code with parseWithZod", async () => {
      const result = await controller.pair({ code: "PAIR-123456" });
      expect(service.pair).toHaveBeenCalledWith("PAIR-123456");
      expect(result).toEqual({ token: "workstation-token", hotelId: "hotel-1" });
    });

    it("rejects empty pairing code", () => {
      expect(() => controller.pair({ code: "" })).toThrow(BadRequestException);
    });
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

      expect(hotelAccessService.assertHotelAccess).toHaveBeenCalledWith("user-1", "role-1", "hotel-1");
      expect(service.issuePairing).toHaveBeenCalledWith("hotel-1", "user-1", { challenge });
    });

    it("works without challenge for legacy pairing", async () => {
      await controller.issuePairing(mockRequest, "hotel-1");

      expect(hotelAccessService.assertHotelAccess).toHaveBeenCalledWith("user-1", "role-1", "hotel-1");
      expect(service.issuePairing).toHaveBeenCalledWith("hotel-1", "user-1", { challenge: undefined });
    });

    it("rejects a malformed supplied challenge instead of issuing a legacy pairing code", async () => {
      for (const body of [null, [], { challenge: "!".repeat(43) }, { challenge: 123 }]) {
        await expect(controller.issuePairing(mockRequest, "hotel-1", body)).rejects.toBeInstanceOf(BadRequestException);
      }
      expect(service.issuePairing).not.toHaveBeenCalled();
    });
  });
});
