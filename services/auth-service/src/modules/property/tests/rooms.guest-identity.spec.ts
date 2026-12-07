import { checkInReservationBodySchema } from "../domain/schemas/reservations.schema";
import { createStayBodySchema } from "../domain/schemas/rooms.schema";
import { HotelRoomsRepository } from "../infrastructure/repositories/hotel-rooms.repository";
import { inferCitizenshipKind } from "../domain/infer-citizenship-kind";

const stayInput = {
  roomId: "room-1",
  guestDisplayName: "Nguyen Van A",
  plannedCheckInAt: "2026-07-31T10:00:00.000Z",
  plannedCheckOutAt: "2026-08-01T10:00:00.000Z",
};

describe("guest stay CCCD identity", () => {
  it("infers citizenship from reliable check-in data and fails closed on ambiguity", () => {
    expect(inferCitizenshipKind({ identityNumber: "034205005951" })).toBe("VIETNAMESE");
    expect(inferCitizenshipKind({ nationality: "VNM", identityNumber: "P1234567" })).toBe(
      "VIETNAMESE",
    );
    expect(inferCitizenshipKind({ nationality: "Hàn Quốc", identityNumber: "M1234567" })).toBe(
      "FOREIGN",
    );
    expect(inferCitizenshipKind({ identityNumber: "P1234567" })).toBeNull();
    expect(
      inferCitizenshipKind({ nationality: "Hoa Kỳ", identityNumber: "034205005951" }),
    ).toBeNull();
  });

  it.each(["123456789", " 034205005951 "])(
    "accepts and trims a valid identity number: %s",
    (value) => {
      expect(
        createStayBodySchema.parse({ ...stayInput, guestIdentityNumber: value })
          .guestIdentityNumber,
      ).toBe(value.trim());
    },
  );

  it.each([
    ["L898902C3", "L898902C3"],
    ["  ab1234567 ", "AB1234567"],
  ])("accepts and normalizes passport numbers: %s -> %s", (value, expected) => {
    expect(
      createStayBodySchema.parse({ ...stayInput, guestIdentityNumber: value }).guestIdentityNumber,
    ).toBe(expected);
  });

  it.each([
    "   ",
    "AB 12345",
    "AB-12345",
    "AB_12345",
    "AB123456789012345678901234567890123",
    "AB\n12345",
    "AB\t12345",
    "AB12345é",
  ])("rejects invalid passport/CCCD formatting: %s", (value) => {
    expect(
      createStayBodySchema.safeParse({ ...stayInput, guestIdentityNumber: value }).success,
    ).toBe(false);
  });

  it("applies the same identity schema and normalization to occupants", () => {
    const parsed = createStayBodySchema.parse({
      ...stayInput,
      occupants: [
        {
          fullName: "Anna Eriksson",
          identityNumber: "  l898902c3  ",
        },
      ],
    });
    expect(parsed.occupants?.[0].identityNumber).toBe("L898902C3");

    expect(
      createStayBodySchema.safeParse({
        ...stayInput,
        occupants: [
          {
            fullName: "Anna Eriksson",
            identityNumber: "INVALID-NUM",
          },
        ],
      }).success,
    ).toBe(false);
  });

  it("keeps manual check-in valid without an identity number", () => {
    expect(createStayBodySchema.safeParse(stayInput).success).toBe(true);
  });

  it("persists the identity number when creating a reservation stay", async () => {
    const tx = {
      guestStay: { create: jest.fn().mockResolvedValue({ id: "stay-1" }) },
      folio: {
        findFirst: jest.fn().mockResolvedValue({ id: "folio-1" }),
        create: jest.fn(),
      },
      room: {
        update: jest.fn(),
        findFirst: jest.fn().mockResolvedValue({
          id: "room-1",
          status: "AVAILABLE",
          roomTypeId: "type-1",
          roomType: { id: "type-1", maxOccupancy: 10 },
        }),
      },
      domainEvent: { create: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const repository = new HotelRoomsRepository(prisma as never);

    await repository.createStay({
      hotelId: "hotel-1",
      roomId: "room-1",
      guestDisplayName: "Nguyen Van A",
      guestIdentityNumber: "034205005951",
      plannedCheckInAt: new Date(stayInput.plannedCheckInAt),
      plannedCheckOutAt: new Date(stayInput.plannedCheckOutAt),
      createdByUserId: "staff-1",
      tenantId: "tenant-1",
      generateReservationCode: async () => "RES-1",
      generateFolioNumber: async () => "FOLIO-1",
    });

    expect(tx.guestStay.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ guestIdentityNumber: "034205005951" }),
      }),
    );
  });

  it("accepts and persists optional guest identity attributes", async () => {
    const fullPayload = {
      ...stayInput,
      guestIdentityNumber: "034205005951",
      guestDateOfBirth: "1990-01-01",
      guestGender: "Nam",
      guestNationality: "Việt Nam",
      guestResidencePlace: "Lào Cai, Việt Nam",
    };
    const parsed = createStayBodySchema.parse(fullPayload);
    expect(parsed.guestDateOfBirth).toBe("1990-01-01");
    expect(parsed.guestGender).toBe("Nam");
    expect(parsed.guestNationality).toBe("Việt Nam");
    expect(parsed.guestResidencePlace).toBe("Lào Cai, Việt Nam");

    const tx = {
      guestStay: { create: jest.fn().mockResolvedValue({ id: "stay-1" }) },
      folio: {
        findFirst: jest.fn().mockResolvedValue({ id: "folio-1" }),
        create: jest.fn(),
      },
      room: {
        update: jest.fn(),
        findFirst: jest.fn().mockResolvedValue({
          id: "room-1",
          status: "AVAILABLE",
          roomTypeId: "type-1",
          roomType: { id: "type-1", maxOccupancy: 10 },
        }),
      },
      domainEvent: { create: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const repository = new HotelRoomsRepository(prisma as never);

    await repository.createStay({
      hotelId: "hotel-1",
      roomId: "room-1",
      guestDisplayName: "Nguyen Van A",
      guestIdentityNumber: "034205005951",
      guestDateOfBirth: "1990-01-01",
      guestGender: "Nam",
      guestNationality: "Việt Nam",
      guestResidencePlace: "Lào Cai, Việt Nam",
      plannedCheckInAt: new Date(stayInput.plannedCheckInAt),
      plannedCheckOutAt: new Date(stayInput.plannedCheckOutAt),
      createdByUserId: "staff-1",
      tenantId: "tenant-1",
      generateReservationCode: async () => "RES-1",
      generateFolioNumber: async () => "FOLIO-1",
    });

    expect(tx.guestStay.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          guestIdentityNumber: "034205005951",
          guestDateOfBirth: "1990-01-01",
          guestGender: "Nam",
          guestNationality: "Việt Nam",
          guestResidencePlace: "Lào Cai, Việt Nam",
        }),
      }),
    );
  });

  it("persists the primary guest and every co-guest in a reservation stay", async () => {
    const tx = {
      guestStay: { create: jest.fn().mockResolvedValue({ id: "stay-1" }) },
      folio: {
        findFirst: jest.fn().mockResolvedValue({ id: "folio-1" }),
        create: jest.fn(),
      },
      room: {
        update: jest.fn(),
        findFirst: jest.fn().mockResolvedValue({
          id: "room-1",
          status: "AVAILABLE",
          roomTypeId: "type-1",
          roomType: { id: "type-1", maxOccupancy: 10 },
        }),
      },
      domainEvent: { create: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const repository = new HotelRoomsRepository(prisma as never);

    await repository.createStay({
      hotelId: "hotel-1",
      roomId: "room-1",
      guestDisplayName: "Nguyen Van A",
      guestIdentityNumber: "034205005951",
      guestNationality: "Việt Nam",
      guestResidencePlace: "Lào Cai",
      occupants: [
        {
          fullName: "Tran Thi B",
          identityNumber: "034205005952",
          nationality: "Việt Nam",
          residencePlace: "Hà Nội",
        },
        {
          fullName: "Le Van C",
          identityNumber: "034205005953",
          nationality: "Việt Nam",
          residencePlace: "Đà Nẵng",
        },
      ],
      plannedCheckInAt: new Date(stayInput.plannedCheckInAt),
      plannedCheckOutAt: new Date(stayInput.plannedCheckOutAt),
      createdByUserId: "staff-1",
      tenantId: "tenant-1",
      generateReservationCode: async () => "RES-1",
      generateFolioNumber: async () => "FOLIO-1",
    });

    expect(tx.guestStay.create.mock.calls[0][0].data.occupants.create).toEqual([
      expect.objectContaining({
        fullName: "Nguyen Van A",
        isPrimary: true,
        nationality: "Việt Nam",
        residencePlace: "Lào Cai",
        citizenshipKind: "VIETNAMESE",
      }),
      expect.objectContaining({
        fullName: "Tran Thi B",
        isPrimary: false,
        nationality: "Việt Nam",
        residencePlace: "Hà Nội",
        citizenshipKind: "VIETNAMESE",
      }),
      expect.objectContaining({
        fullName: "Le Van C",
        isPrimary: false,
        nationality: "Việt Nam",
        residencePlace: "Đà Nẵng",
        citizenshipKind: "VIETNAMESE",
      }),
    ]);
  });

  it("normalizes diverse date of birth formats into standard YYYY-MM-DD", () => {
    const parsed = createStayBodySchema.parse({
      ...stayInput,
      guestDateOfBirth: "15/05/1995",
      occupants: [
        {
          fullName: "Tran Thi B",
          dateOfBirth: "1/1/1990",
        },
        {
          fullName: "Le Van C",
          dateOfBirth: "2000-12-31",
        },
      ],
    });

    expect(parsed.guestDateOfBirth).toBe("1995-05-15");
    expect(parsed.occupants?.[0].dateOfBirth).toBe("1990-01-01");
    expect(parsed.occupants?.[1].dateOfBirth).toBe("2000-12-31");
  });
  it.each([
    "31/02/1990",
    "1990-02-31",
    "29/02/1900",
    "1990-13-01",
    "abc1990",
    "not a date",
    "2999-01-01",
    "2999",
    "1899",
    "0000",
  ])("rejects invalid or future DOB for all check-in guests: %s", (dateOfBirth) => {
    expect(
      createStayBodySchema.safeParse({ ...stayInput, guestDateOfBirth: dateOfBirth }).success,
    ).toBe(false);
    expect(
      createStayBodySchema.safeParse({
        ...stayInput,
        occupants: [{ fullName: "Anna Eriksson", dateOfBirth }],
      }).success,
    ).toBe(false);
    expect(checkInReservationBodySchema.safeParse({ guestDateOfBirth: dateOfBirth }).success).toBe(
      false,
    );
    expect(
      checkInReservationBodySchema.safeParse({
        occupants: [{ fullName: "Anna Eriksson", dateOfBirth }],
      }).success,
    ).toBe(false);
  });

  it.each([
    ["29/02/2000", "2000-02-29"],
    ["29022000", "2000-02-29"],
    ["20000229", "2000-02-29"],
    ["1990", "1990"],
  ])("accepts valid DOB formats: %s", (value, expected) => {
    expect(
      createStayBodySchema.parse({ ...stayInput, guestDateOfBirth: value }).guestDateOfBirth,
    ).toBe(expected);
    expect(checkInReservationBodySchema.parse({ guestDateOfBirth: value }).guestDateOfBirth).toBe(
      expected,
    );
  });

  it("keeps blank optional DOB absent", () => {
    expect(
      createStayBodySchema.parse({ ...stayInput, guestDateOfBirth: " " }).guestDateOfBirth,
    ).toBeUndefined();
    expect(checkInReservationBodySchema.parse({}).guestDateOfBirth).toBeUndefined();
  });
});
