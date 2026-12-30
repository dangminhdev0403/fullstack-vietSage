import { NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { CodesRepository } from "../codes.repository";
import { CodesService } from "../codes.service";
import { formatReservationCodeWithOtaPrefix } from "../ota-reservation-code";

describe("CodesService", () => {
  let service: CodesService;
  let codesRepository: {
    generateEntityCode: jest.Mock;
  };

  beforeEach(() => {
    codesRepository = {
      generateEntityCode: jest.fn().mockResolvedValue({
        id: "code-1",
        name: "ROOM",
        sequenceNext: 25,
      }),
    };

    service = new CodesService(codesRepository as unknown as CodesRepository);
  });

  it("generates entity code from the reserved sequence row", async () => {
    const result = await service.generateEntityCode(" room ");

    expect(codesRepository.generateEntityCode).toHaveBeenCalledWith("ROOM", undefined);
    expect(result).toBe("VSH_ROOM_0025");
  });

  it("uses provided transaction for code generation", async () => {
    const tx = {} as Prisma.TransactionClient;

    await service.generateEntityCode("ROOM", tx);

    expect(codesRepository.generateEntityCode).toHaveBeenCalledWith("ROOM", tx);
  });

  it("formats reservation codes as compact VietSage identifiers", async () => {
    codesRepository.generateEntityCode.mockResolvedValue({
      id: "code-2",
      name: "RESERVATION",
      sequenceNext: 1,
    });

    await expect(service.generateEntityCode("reservation")).resolves.toBe("000001");
  });

  it("throws not found when active sequence is missing", async () => {
    codesRepository.generateEntityCode.mockResolvedValue(null);

    await expect(service.generateEntityCode("AIRPORT")).rejects.toBeInstanceOf(NotFoundException);
  });

  it("prefixes OTA reservation codes with compact channel prefixes", () => {
    expect(
      formatReservationCodeWithOtaPrefix("000001", { isOta: true, channelName: "Booking.com" }),
    ).toBe("BO-000001");
    expect(
      formatReservationCodeWithOtaPrefix("000002", { isOta: true, channelName: "Agoda" }),
    ).toBe("AG-000002");
    expect(
      formatReservationCodeWithOtaPrefix("000003", { isOta: true, channelName: "Traveloka" }),
    ).toBe("TV-000003");
    expect(
      formatReservationCodeWithOtaPrefix("000004", { isOta: true, channelName: "CustomChannel" }),
    ).toBe("OTA-000004");
    expect(
      formatReservationCodeWithOtaPrefix("000005", { isOta: false, channelName: "Booking.com" }),
    ).toBe("000005");
  });
});
