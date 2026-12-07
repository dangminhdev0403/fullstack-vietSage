import { CitizenshipKind, GuestStayStatus } from "@prisma/client";
import {
  ActiveStayOccupantRow,
  HotelStayOccupantsReadService,
} from "../application/hotel-stay-occupants-read.service";
import { HotelRoomsRepository } from "../infrastructure/repositories/hotel-rooms.repository";
import { updateStayBodySchema } from "../domain/schemas/rooms.schema";

describe("HotelStayOccupantsReadService & Repository (AGY-10/AGY-11 KBTT Foundation)", () => {
  const mockHotelId = "hotel-viet-01";
  const otherHotelId = "hotel-other-99";

  const now = new Date("2026-09-13T10:00:00.000Z");
  const checkInTime = new Date("2026-09-13T07:00:00.000Z");
  const checkOutTime = new Date("2026-09-15T05:00:00.000Z");

  describe("HotelStayOccupantsReadService", () => {
    let mockRepo: jest.Mocked<Partial<HotelRoomsRepository>>;
    let service: HotelStayOccupantsReadService;

    beforeEach(() => {
      mockRepo = {
        findActiveStayOccupantsByHotel: jest.fn(),
      };
      service = new HotelStayOccupantsReadService(mockRepo as unknown as HotelRoomsRepository);
    });

    it("returns empty array when hotelId is missing, empty, or whitespace", async () => {
      expect(await service.getActiveStayOccupants("")).toEqual([]);
      expect(await service.getActiveStayOccupants("   ")).toEqual([]);
      expect(await service.getActiveStayOccupants(null as unknown as string)).toEqual([]);
      expect(await service.getActiveStayOccupants(undefined as unknown as string)).toEqual([]);
      expect(mockRepo.findActiveStayOccupantsByHotel).not.toHaveBeenCalled();
    });

    it("returns mixed primary and co-guests in one active stay, each exactly once", async () => {
      const mockDbRows = [
        {
          id: "occ-primary-01",
          stayId: "stay-active-01",
          hotelId: mockHotelId,
          fullName: "Nguyen Van A",
          phone: "0901234567",
          identityNumber: "001090012345",
          dateOfBirth: "1990-01-01",
          gender: "M",
          nationality: "Vietnamese",
          residencePlace: "123 Le Loi, Da Nang",
          isPrimary: true,
          citizenshipKind: CitizenshipKind.VIETNAMESE,
          createdAt: new Date("2026-09-13T07:00:00.000Z"),
          updatedAt: new Date("2026-09-13T07:00:00.000Z"),
          stay: {
            id: "stay-active-01",
            hotelId: mockHotelId,
            roomId: "room-101",
            reservationCode: "RES-101",
            groupCode: null,
            status: GuestStayStatus.ACTIVE,
            plannedCheckInAt: checkInTime,
            plannedCheckOutAt: checkOutTime,
            checkedInAt: checkInTime,
            room: {
              id: "room-101",
              roomNumber: "101",
            },
          },
        },
        {
          id: "occ-co-guest-02",
          stayId: "stay-active-01",
          hotelId: mockHotelId,
          fullName: "John Doe",
          phone: null,
          identityNumber: "P12345678",
          dateOfBirth: "1988-05-12",
          gender: "M",
          nationality: "American",
          residencePlace: null,
          isPrimary: false,
          citizenshipKind: CitizenshipKind.FOREIGN,
          createdAt: new Date("2026-09-13T07:05:00.000Z"),
          updatedAt: new Date("2026-09-13T07:05:00.000Z"),
          stay: {
            id: "stay-active-01",
            hotelId: mockHotelId,
            roomId: "room-101",
            reservationCode: "RES-101",
            groupCode: null,
            status: GuestStayStatus.ACTIVE,
            plannedCheckInAt: checkInTime,
            plannedCheckOutAt: checkOutTime,
            checkedInAt: checkInTime,
            room: {
              id: "room-101",
              roomNumber: "101",
            },
          },
        },
      ];

      (mockRepo.findActiveStayOccupantsByHotel as jest.Mock).mockResolvedValue(mockDbRows);

      const result = await service.getActiveStayOccupants(`  ${mockHotelId}  `);

      expect(mockRepo.findActiveStayOccupantsByHotel).toHaveBeenCalledWith(mockHotelId);
      expect(result).toHaveLength(2);

      // Verify primary guest
      expect(result[0]).toEqual({
        id: "occ-primary-01",
        occupantId: "occ-primary-01",
        stayId: "stay-active-01",
        hotelId: mockHotelId,
        roomId: "room-101",
        roomNumber: "101",
        isPrimary: true,
        fullName: "Nguyen Van A",
        phone: "0901234567",
        identityNumber: "001090012345",
        dateOfBirth: "1990-01-01",
        gender: "M",
        nationality: "Vietnamese",
        residencePlace: "123 Le Loi, Da Nang",
        citizenshipKind: CitizenshipKind.VIETNAMESE,
        plannedCheckInAt: checkInTime,
        plannedCheckOutAt: checkOutTime,
        checkedInAt: checkInTime,
        stayStatus: GuestStayStatus.ACTIVE,
        billingMode: null,
        reservationCode: "RES-101",
        groupCode: null,
        createdAt: new Date("2026-09-13T07:00:00.000Z"),
        updatedAt: new Date("2026-09-13T07:00:00.000Z"),
      });

      // Verify co-guest
      expect(result[1]).toEqual({
        id: "occ-co-guest-02",
        occupantId: "occ-co-guest-02",
        stayId: "stay-active-01",
        hotelId: mockHotelId,
        roomId: "room-101",
        roomNumber: "101",
        isPrimary: false,
        fullName: "John Doe",
        phone: null,
        identityNumber: "P12345678",
        dateOfBirth: "1988-05-12",
        gender: "M",
        nationality: "American",
        residencePlace: null,
        citizenshipKind: CitizenshipKind.FOREIGN,
        plannedCheckInAt: checkInTime,
        plannedCheckOutAt: checkOutTime,
        checkedInAt: checkInTime,
        stayStatus: GuestStayStatus.ACTIVE,
        billingMode: null,
        reservationCode: "RES-101",
        groupCode: null,
        createdAt: new Date("2026-09-13T07:05:00.000Z"),
        updatedAt: new Date("2026-09-13T07:05:00.000Z"),
      });
    });

    it("leaves legacy rows with null citizenshipKind and does not apply backfill heuristics", async () => {
      const mockDbRows = [
        {
          id: "occ-legacy-01",
          stayId: "stay-active-02",
          hotelId: mockHotelId,
          fullName: "Le Thi C",
          phone: "0987654321",
          identityNumber: "012345678901",
          dateOfBirth: "1995-03-15",
          gender: "F",
          nationality: "Việt Nam", // Free-text nationality string
          residencePlace: "Hanoi",
          isPrimary: true,
          citizenshipKind: null, // Legacy row: null
          createdAt: now,
          updatedAt: now,
          stay: {
            id: "stay-active-02",
            hotelId: mockHotelId,
            roomId: "room-202",
            reservationCode: "RES-202",
            status: GuestStayStatus.ACTIVE,
            plannedCheckInAt: checkInTime,
            plannedCheckOutAt: checkOutTime,
            checkedInAt: checkInTime,
            room: { id: "room-202", roomNumber: "202" },
          },
        },
      ];

      (mockRepo.findActiveStayOccupantsByHotel as jest.Mock).mockResolvedValue(mockDbRows);

      const result = await service.getActiveStayOccupants(mockHotelId);

      expect(result).toHaveLength(1);
      // citizenshipKind must remain strictly null - never guessed from nationality or identity length
      expect(result[0].citizenshipKind).toBeNull();
      expect(result[0].nationality).toBe("Việt Nam");
    });

    it("pages active occupants deterministically using cursor and bounded take", async () => {
      const mockDbRows = Array.from({ length: 15 }, (_, i) => ({
        id: `occ-${String(i + 1).padStart(2, "0")}`,
        stayId: "stay-1",
        hotelId: mockHotelId,
        fullName: `Guest ${i + 1}`,
        phone: null,
        identityNumber: `0010900123${i}`,
        dateOfBirth: "1990-01-01",
        gender: "M",
        nationality: "VNM",
        residencePlace: null,
        isPrimary: i === 0,
        citizenshipKind: CitizenshipKind.VIETNAMESE,
        createdAt: new Date(),
        updatedAt: new Date(),
        stay: {
          id: "stay-1",
          hotelId: mockHotelId,
          roomId: "room-1",
          reservationCode: "RES-1",
          status: GuestStayStatus.ACTIVE,
          plannedCheckInAt: checkInTime,
          plannedCheckOutAt: checkOutTime,
          checkedInAt: checkInTime,
          room: { id: "room-1", roomNumber: "101" },
        },
      }));

      (mockRepo.findActiveStayOccupantsByHotel as jest.Mock).mockImplementation(
        (_hotelId, opts) => {
          const take = opts?.take ?? 10;
          const cursor = opts?.cursor;
          const startIndex = cursor ? mockDbRows.findIndex((r) => r.id === cursor) + 1 : 0;
          return Promise.resolve(mockDbRows.slice(startIndex, startIndex + take));
        },
      );

      const page1 = await service.getActiveStayOccupantsPaged(mockHotelId, { take: 10 });
      expect(page1.items.length).toBe(10);
      expect(page1.nextCursor).toBe("occ-10");
      expect(mockRepo.findActiveStayOccupantsByHotel).toHaveBeenCalledWith(mockHotelId, {
        cursor: undefined,
        take: 11,
      });

      const page2 = await service.getActiveStayOccupantsPaged(mockHotelId, {
        cursor: page1.nextCursor!,
        take: 10,
      });
      expect(page2.items.length).toBe(5);
      expect(page2.nextCursor).toBeNull();
      expect(mockRepo.findActiveStayOccupantsByHotel).toHaveBeenCalledWith(mockHotelId, {
        cursor: "occ-10",
        take: 11,
      });
    });

    it("listActiveStayOccupants delegates to getActiveStayOccupants", async () => {
      const spy = jest.spyOn(service, "getActiveStayOccupants").mockResolvedValue([]);
      const res = await service.listActiveStayOccupants(mockHotelId);
      expect(spy).toHaveBeenCalledWith(mockHotelId);
      expect(res).toEqual([]);
    });

    it("does not expose provider-specific draft fields on the read model", async () => {
      const mockDbRows = [
        {
          id: "occ-01",
          stayId: "stay-01",
          hotelId: mockHotelId,
          fullName: "Tran Van D",
          phone: null,
          identityNumber: "123456789",
          dateOfBirth: "1992-02-02",
          gender: "M",
          nationality: null,
          residencePlace: null,
          isPrimary: true,
          citizenshipKind: CitizenshipKind.VIETNAMESE,
          createdAt: now,
          updatedAt: now,
          stay: {
            id: "stay-01",
            hotelId: mockHotelId,
            roomId: "room-103",
            reservationCode: "RES-103",
            status: GuestStayStatus.ACTIVE,
            plannedCheckInAt: checkInTime,
            plannedCheckOutAt: checkOutTime,
            checkedInAt: checkInTime,
            room: { id: "room-103", roomNumber: "103" },
          },
        },
      ];

      (mockRepo.findActiveStayOccupantsByHotel as jest.Mock).mockResolvedValue(mockDbRows);

      const result = await service.getActiveStayOccupants(mockHotelId);
      const row = result[0] as any;

      // Explicitly verify provider-specific draft fields are NOT present
      expect(row.lyDoCuTru).toBeUndefined();
      expect(row.loaiGiayTo).toBeUndefined();
      expect(row.maQT).toBeUndefined();
      expect(row.maTT).toBeUndefined();
      expect(row.soHoChieu).toBeUndefined();
      expect(row.thoiHanTamTruStr).toBeUndefined();
      expect(row.providerStatus).toBeUndefined();
    });
  });

  describe("HotelRoomsRepository.findActiveStayOccupantsByHotel query construction", () => {
    it("builds hotel-scoped, active-status, and deterministically ordered Prisma query", async () => {
      const mockPrisma = {
        guestStayOccupant: {
          findMany: jest.fn().mockResolvedValue([]),
        },
      };

      const repository = new HotelRoomsRepository(mockPrisma as any);
      await repository.findActiveStayOccupantsByHotel(mockHotelId);

      expect(mockPrisma.guestStayOccupant.findMany).toHaveBeenCalledTimes(1);

      const callArgs = mockPrisma.guestStayOccupant.findMany.mock.calls[0][0];

      // 1. Hotel-scoped on occupant and stay
      expect(callArgs.where.hotelId).toBe(mockHotelId);
      expect(callArgs.where.stay.hotelId).toBe(mockHotelId);

      // 2. Exclude checked-out/cancelled/reserved stays - only active checked-in stays
      expect(callArgs.where.stay.status.in).toEqual([
        GuestStayStatus.ACTIVE,
        GuestStayStatus.CHECKED_IN,
        GuestStayStatus.CHECKOUT_PENDING,
      ]);
      expect(callArgs.where.stay.status.in).not.toContain(GuestStayStatus.CHECKED_OUT);
      expect(callArgs.where.stay.status.in).not.toContain(GuestStayStatus.RESERVED);
      expect(callArgs.where.stay.status.in).not.toContain(GuestStayStatus.CANCELLED);

      // 3. Deterministic ordering: room number asc, stayId asc, isPrimary desc, createdAt asc, id asc
      expect(callArgs.orderBy).toEqual([
        { stay: { room: { roomNumber: "asc" } } },
        { stayId: "asc" },
        { isPrimary: "desc" },
        { createdAt: "asc" },
        { id: "asc" },
      ]);

      // 4. Room number included
      expect(callArgs.include.stay.select.room.select.roomNumber).toBe(true);
    });

    it("excludes occupants from another hotel due to where clause filtering", async () => {
      const mockPrisma = {
        guestStayOccupant: {
          findMany: jest.fn().mockImplementation((args: any) => {
            // Simulate DB filtering
            if (args.where.hotelId === mockHotelId) {
              return [
                {
                  id: "occ-hotel-1",
                  stayId: "stay-1",
                  hotelId: mockHotelId,
                  fullName: "Guest In Target Hotel",
                  isPrimary: true,
                  stay: {
                    id: "stay-1",
                    hotelId: mockHotelId,
                    roomId: "r-1",
                    room: { id: "r-1", roomNumber: "101" },
                  },
                },
              ];
            }
            return [];
          }),
        },
      };

      const repository = new HotelRoomsRepository(mockPrisma as any);

      const targetResults = await repository.findActiveStayOccupantsByHotel(mockHotelId);
      expect(targetResults).toHaveLength(1);
      expect(targetResults[0].hotelId).toBe(mockHotelId);

      const otherResults = await repository.findActiveStayOccupantsByHotel(otherHotelId);
      expect(otherResults).toHaveLength(0);
    });
  });

  describe("AGY-12: Preserve Primary Occupant Consistency", () => {
    it("rejects an occupants payload in updateStayBodySchema", () => {
      const payloadWithOccupants = {
        guestDisplayName: "Updated Guest Name",
        occupants: [
          {
            fullName: "Co Guest",
            isPrimary: false,
          },
        ],
      };

      const result = updateStayBodySchema.safeParse(payloadWithOccupants);
      expect(result.success).toBe(false);
      if (!result.success) {
        const hasOccupantsError = result.error.issues.some(
          (issue) =>
            (issue as any).keys?.includes("occupants") || issue.message.includes("occupants"),
        );
        expect(hasOccupantsError).toBe(true);
      }

      // Valid payload without occupants succeeds
      const validPayload = {
        guestDisplayName: "Updated Guest Name",
        guestPhone: "0901234567",
        plannedCheckOutAt: new Date("2026-09-18T10:00:00.000Z"),
      };
      const validResult = updateStayBodySchema.safeParse(validPayload);
      expect(validResult.success).toBe(true);
    });

    it("performs zero occupant operations when only planned checkout changes", async () => {
      const existingStay = {
        id: "stay-update-1",
        hotelId: mockHotelId,
        plannedCheckOutAt: new Date("2099-09-17T10:00:00.000Z"),
        hotel: { tenantId: "tenant-1" },
        guestDisplayName: "Original Primary",
        guestPhone: "0900000001",
      };

      const mockTx = {
        $queryRaw: jest.fn().mockResolvedValue([{ id: "stay-update-1" }]),
        domainEvent: { create: jest.fn() },
        guestStay: {
          findFirst: jest.fn().mockResolvedValue(existingStay),
          update: jest.fn().mockResolvedValue({
            id: "stay-update-1",
            plannedCheckOutAt: new Date("2099-09-18T10:00:00.000Z"),
          }),
        },
        guestStayOccupant: {
          updateMany: jest.fn(),
          findMany: jest.fn(),
          findFirst: jest.fn(),
          update: jest.fn(),
          create: jest.fn(),
          deleteMany: jest.fn(),
        },
      };

      const mockPrisma = {
        $transaction: jest.fn().mockImplementation(async (cb: any) => cb(mockTx)),
      };

      const repository = new HotelRoomsRepository(mockPrisma as any);

      await repository.updateStay(mockHotelId, "stay-update-1", {
        plannedCheckOutAt: new Date("2099-09-18T10:00:00.000Z"),
      });

      expect(mockTx.guestStay.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "stay-update-1" },
          data: {
            plannedCheckOutAt: new Date("2099-09-18T10:00:00.000Z"),
          },
        }),
      );

      // Crucial check: zero occupant operation when only plannedCheckOutAt changes
      expect(mockTx.guestStayOccupant.updateMany).not.toHaveBeenCalled();
      expect(mockTx.guestStayOccupant.findMany).not.toHaveBeenCalled();
      expect(mockTx.guestStayOccupant.findFirst).not.toHaveBeenCalled();
      expect(mockTx.guestStayOccupant.update).not.toHaveBeenCalled();
      expect(mockTx.guestStayOccupant.create).not.toHaveBeenCalled();
      expect(mockTx.guestStayOccupant.deleteMany).not.toHaveBeenCalled();
    });

    it("updates matching primary occupant using (hotelId, stayId, isPrimary: true) when name or phone changes", async () => {
      const existingStay = {
        id: "stay-update-2",
        hotelId: mockHotelId,
        guestDisplayName: "Original Primary",
        guestPhone: "0900000001",
      };

      const mockTx = {
        $queryRaw: jest.fn().mockResolvedValue([{ id: "stay-update-2" }]),
        guestStay: {
          findFirst: jest.fn().mockResolvedValue(existingStay),
          update: jest.fn().mockResolvedValue({ id: "stay-update-2" }),
        },
        guestStayOccupant: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findMany: jest.fn(),
          findFirst: jest.fn(),
          update: jest.fn(),
          create: jest.fn(),
          deleteMany: jest.fn(),
        },
      };

      const mockPrisma = {
        $transaction: jest.fn().mockImplementation(async (cb: any) => cb(mockTx)),
      };

      const repository = new HotelRoomsRepository(mockPrisma as any);

      await repository.updateStay(mockHotelId, "stay-update-2", {
        guestDisplayName: "  Updated Primary Name  ",
        guestPhone: "0900000099",
      });

      // Stay attributes must be updated
      expect(mockTx.guestStay.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "stay-update-2" },
          data: {
            guestDisplayName: "  Updated Primary Name  ",
            guestPhone: "0900000099",
          },
        }),
      );

      // Primary occupant must be updated via updateMany targeting only (hotelId, stayId, isPrimary: true)
      expect(mockTx.guestStayOccupant.updateMany).toHaveBeenCalledWith({
        where: {
          hotelId: mockHotelId,
          stayId: "stay-update-2",
          isPrimary: true,
        },
        data: {
          fullName: "Updated Primary Name",
          phone: "0900000099",
        },
      });

      // No heuristic find, create, or delete
      expect(mockTx.guestStayOccupant.findMany).not.toHaveBeenCalled();
      expect(mockTx.guestStayOccupant.findFirst).not.toHaveBeenCalled();
      expect(mockTx.guestStayOccupant.update).not.toHaveBeenCalled();
      expect(mockTx.guestStayOccupant.create).not.toHaveBeenCalled();
      expect(mockTx.guestStayOccupant.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe("BCA-01: Authoritative Occupant Paging at Max Page Size (500) & Multi-Hotel Isolation", () => {
    const buildPrismaMockWithDataset = (
      allOccupants: Array<{
        id: string;
        stayId: string;
        hotelId: string;
        fullName: string;
        phone: string | null;
        identityNumber: string | null;
        dateOfBirth: string | null;
        gender: string | null;
        nationality: string | null;
        residencePlace: string | null;
        isPrimary: boolean;
        citizenshipKind: CitizenshipKind | null;
        createdAt: Date;
        updatedAt: Date;
        kbttGuestDeclarations?: Array<{ status: string }>;
        stay: {
          id: string;
          hotelId: string;
          roomId: string;
          reservationCode: string;
          reservation?: { groupCode: string | null };
          status: GuestStayStatus;
          checkedOutAt: Date | null;
          plannedCheckInAt: Date;
          plannedCheckOutAt: Date;
          checkedInAt: Date | null;
          room: { id: string; roomNumber: string };
        };
      }>,
    ) => {
      const findMany = jest.fn().mockImplementation(async (args: any) => {
        const activeStatuses: GuestStayStatus[] = args.where?.stay?.status?.in ?? [
          GuestStayStatus.ACTIVE,
          GuestStayStatus.CHECKED_IN,
          GuestStayStatus.CHECKOUT_PENDING,
        ];
        const filtered = allOccupants.filter((row) => {
          if (args.where?.hotelId && row.hotelId !== args.where.hotelId) return false;
          if (args.where?.id?.gt && row.id <= args.where.id.gt) return false;
          if (args.where?.stayId?.in && !args.where.stayId.in.includes(row.stayId)) return false;
          if (args.where?.stay?.hotelId && row.stay.hotelId !== args.where.stay.hotelId)
            return false;
          if (args.where?.stay?.roomId?.in && !args.where.stay.roomId.in.includes(row.stay.roomId))
            return false;
          if (args.where?.stay?.checkedOutAt === null && row.stay.checkedOutAt !== null)
            return false;
          if (!activeStatuses.includes(row.stay.status)) return false;

          if (args.where?.kbttGuestDeclarations?.none?.status?.in) {
            const excludedStatuses: string[] = args.where.kbttGuestDeclarations.none.status.in;
            const declarations = row.kbttGuestDeclarations ?? [];
            if (declarations.some((d) => excludedStatuses.includes(d.status))) {
              return false;
            }
          }
          if (args.where?.kbttGuestDeclarations?.some?.status) {
            const targetStatus: string = args.where.kbttGuestDeclarations.some.status;
            const declarations = row.kbttGuestDeclarations ?? [];
            if (!declarations.some((d) => d.status === targetStatus)) {
              return false;
            }
          }

          if (Array.isArray(args.where?.stay?.OR)) {
            const matchesOr = args.where.stay.OR.some((branch: any) => {
              if (
                branch.checkedInAt &&
                typeof branch.checkedInAt === "object" &&
                "not" in branch.checkedInAt
              ) {
                if (row.stay.checkedInAt === null) return false;
                if (branch.checkedInAt.gte && row.stay.checkedInAt < branch.checkedInAt.gte)
                  return false;
                if (branch.checkedInAt.lt && row.stay.checkedInAt >= branch.checkedInAt.lt)
                  return false;
                return true;
              }
              if (branch.checkedInAt === null && branch.plannedCheckInAt) {
                if (row.stay.checkedInAt !== null) return false;
                if (
                  branch.plannedCheckInAt.gte &&
                  row.stay.plannedCheckInAt < branch.plannedCheckInAt.gte
                )
                  return false;
                if (
                  branch.plannedCheckInAt.lt &&
                  row.stay.plannedCheckInAt >= branch.plannedCheckInAt.lt
                )
                  return false;
                return true;
              }
              return false;
            });
            if (!matchesOr) return false;
          }

          return true;
        });

        // Sort by id asc when paging (matching orderBy: [{ id: "asc" }])
        const sorted = [...filtered].sort((a, b) => a.id.localeCompare(b.id));

        const afterCursor = args.cursor?.id ? sorted.filter((r) => r.id >= args.cursor.id) : sorted;
        const startIndex = args.skip ?? 0;

        const take = args.take ?? afterCursor.length;
        return afterCursor.slice(startIndex, startIndex + take);
      });

      const repository = new HotelRoomsRepository({
        guestStayOccupant: { findMany },
      } as never);
      const readService = new HotelStayOccupantsReadService(repository);

      return { findMany, repository, readService };
    };

    const createOccupantFixtures = (count: number, hotelId = mockHotelId, prefix = "occ") =>
      Array.from({ length: count }, (_, idx) => {
        const seq = String(idx + 1).padStart(5, "0");
        return {
          id: `${prefix}-${seq}`,
          stayId: `stay-${seq}`,
          hotelId,
          fullName: `Guest ${seq}`,
          phone: null,
          identityNumber: `0010900${seq}`,
          dateOfBirth: "1990-01-01",
          gender: "M",
          nationality: "VNM",
          residencePlace: "Da Nang",
          isPrimary: true,
          citizenshipKind: CitizenshipKind.VIETNAMESE,
          createdAt: checkInTime,
          updatedAt: checkInTime,
          stay: {
            id: `stay-${seq}`,
            hotelId,
            roomId: `room-${seq}`,
            reservationCode: `RES-${seq}`,
            reservation: { groupCode: null },
            status: GuestStayStatus.ACTIVE,
            checkedOutAt: null,
            plannedCheckInAt: checkInTime,
            plannedCheckOutAt: checkOutTime,
            checkedInAt: checkInTime,
            room: { id: `room-${seq}`, roomNumber: `${100 + idx}` },
          },
        };
      });

    it("returns all 500 active guests in a single page with nextCursor = null when exactly 500 guests exist and take = 500", async () => {
      const dataset = createOccupantFixtures(500);
      const { findMany, readService } = buildPrismaMockWithDataset(dataset);

      const page1 = await readService.getActiveStayOccupantsPaged(mockHotelId, { take: 500 });

      // Must pass take: 501 through HotelRoomsRepository to Prisma so sentinel detection works at take=500
      expect(findMany).toHaveBeenCalledTimes(1);
      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          take: 501,
          orderBy: [{ id: "asc" }],
        }),
      );
      expect(findMany.mock.calls[0][0].skip).toBeUndefined();
      expect(findMany.mock.calls[0][0].cursor).toBeUndefined();
      expect(page1.items).toHaveLength(500);
      expect(page1.nextCursor).toBeNull();
      expect(page1.items[0].id).toBe("occ-00001");
      expect(page1.items[499].id).toBe("occ-00500");
    });

    it("detects row 501 when 501 active guests exist with take = 500 (nextCursor is non-null on page 1 and page 2 yields the 501st row)", async () => {
      const dataset = createOccupantFixtures(501);
      const { findMany, readService } = buildPrismaMockWithDataset(dataset);

      const page1 = await readService.getActiveStayOccupantsPaged(mockHotelId, { take: 500 });
      expect(page1.items).toHaveLength(500);
      expect(page1.nextCursor).toBe("occ-00500");

      const page2 = await readService.getActiveStayOccupantsPaged(mockHotelId, {
        cursor: page1.nextCursor!,
        take: 500,
      });
      expect(page2.items).toHaveLength(1);
      expect(page2.items[0].id).toBe("occ-00501");
      expect(page2.nextCursor).toBeNull();

      expect(findMany).toHaveBeenCalledTimes(2);
      expect(findMany).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          take: 501,
          where: expect.objectContaining({
            hotelId: mockHotelId,
            id: { gt: "occ-00500" },
          }),
          orderBy: [{ id: "asc" }],
        }),
      );
      expect(findMany.mock.calls[1][0].cursor).toBeUndefined();
      expect(findMany.mock.calls[1][0].skip).toBeUndefined();

      const combinedIds = [...page1.items, ...page2.items].map((r) => r.id);
      expect(combinedIds).toHaveLength(501);
      expect(new Set(combinedIds).size).toBe(501);
      expect(combinedIds).toEqual(dataset.map((r) => r.id));
    });

    it("iterates through >1000 active guests (1205 rows) with take = 500 in deterministic order with zero duplicates and zero missed rows", async () => {
      const dataset = createOccupantFixtures(1205);
      const { readService } = buildPrismaMockWithDataset(dataset);

      const collected: ActiveStayOccupantRow[] = [];
      const pageSizes: number[] = [];
      let cursor: string | undefined = undefined;

      while (true) {
        const page = await readService.getActiveStayOccupantsPaged(mockHotelId, {
          cursor,
          take: 500,
        });
        pageSizes.push(page.items.length);
        collected.push(...page.items);
        if (!page.nextCursor) {
          break;
        }
        cursor = page.nextCursor;
      }

      expect(pageSizes).toEqual([500, 500, 205]);
      expect(collected).toHaveLength(1205);

      const collectedIds = collected.map((r) => r.id);
      expect(new Set(collectedIds).size).toBe(1205);
      expect(collectedIds).toEqual(dataset.map((r) => r.id));
    });

    it("enforces cursor boundaries and strict multi-hotel isolation on both occupant and stay across pages", async () => {
      const targetHotelOccupants = createOccupantFixtures(502, mockHotelId, "occ-target");
      const otherHotelOccupants = createOccupantFixtures(300, otherHotelId, "occ-other");
      // Cross-tenant/mismatch edge case: occupant has target hotelId, but stay belongs to otherHotelId
      const mismatchedStayOccupant = {
        ...createOccupantFixtures(1, mockHotelId, "occ-mismatch")[0],
        id: "occ-target-00250-mismatch",
        hotelId: mockHotelId,
        stay: {
          ...createOccupantFixtures(1, otherHotelId, "occ-mismatch")[0].stay,
          hotelId: otherHotelId,
        },
      };

      const { findMany, readService } = buildPrismaMockWithDataset([
        ...targetHotelOccupants,
        ...otherHotelOccupants,
        mismatchedStayOccupant,
      ]);

      const collectedTarget: ActiveStayOccupantRow[] = [];
      let cursor: string | undefined = undefined;
      while (true) {
        const page = await readService.getActiveStayOccupantsPaged(mockHotelId, {
          cursor,
          take: 500,
        });
        collectedTarget.push(...page.items);
        if (!page.nextCursor) break;
        cursor = page.nextCursor;
      }

      expect(collectedTarget).toHaveLength(502);
      expect(collectedTarget.every((r) => r.hotelId === mockHotelId)).toBe(true);
      expect(collectedTarget.some((r) => r.id.startsWith("occ-other"))).toBe(false);
      expect(collectedTarget.some((r) => r.id === "occ-target-00250-mismatch")).toBe(false);

      // Verify repository query always scopes both occupant.hotelId and stay.hotelId
      for (const call of findMany.mock.calls) {
        expect(call[0].where.hotelId).toBe(mockHotelId);
        expect(call[0].where.stay.hotelId).toBe(mockHotelId);
      }

      // Clamping check: requesting take > 500 on service clamps page size to 500 while querying 501 sentinel
      findMany.mockClear();
      const clampedPage = await readService.getActiveStayOccupantsPaged(mockHotelId, {
        take: 9999,
      });
      expect(clampedPage.items).toHaveLength(500);
      expect(clampedPage.nextCursor).toBe("occ-target-00500");
      expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 501 }));
    });

    it("returns unsynchronized guest #2001 on page 1 without scanning 2,000 already-SUBMITTED guests when kbttFilter = UNSYNCHRONIZED and arrival bounds are supplied", async () => {
      const arrivalStart = new Date("2026-09-13T00:00:00.000Z");
      const arrivalEnd = new Date("2026-09-14T00:00:00.000Z");

      const submittedGuests = createOccupantFixtures(2000, mockHotelId, "occ").map((row) => ({
        ...row,
        kbttGuestDeclarations: [{ status: "SUBMITTED" }],
      }));
      const pendingGuest2001 = {
        ...createOccupantFixtures(1, mockHotelId, "occ")[0],
        id: "occ-02001",
        stayId: "stay-02001",
        fullName: "Guest 02001 (Failed/Pending)",
        kbttGuestDeclarations: [{ status: "FAILED" }],
      };
      const draftGuest2002 = {
        ...createOccupantFixtures(1, mockHotelId, "occ")[0],
        id: "occ-02002",
        stayId: "stay-02002",
        fullName: "Guest 02002 (Draft)",
        kbttGuestDeclarations: [{ status: "DRAFT" }],
      };
      const noDeclGuest2003 = {
        ...createOccupantFixtures(1, mockHotelId, "occ")[0],
        id: "occ-02003",
        stayId: "stay-02003",
        fullName: "Guest 02003 (No Declaration)",
        kbttGuestDeclarations: [],
      };
      const cancelledGuest2004 = {
        ...createOccupantFixtures(1, mockHotelId, "occ")[0],
        id: "occ-02004",
        stayId: "stay-02004",
        fullName: "Guest 02004 (Cancelled)",
        kbttGuestDeclarations: [{ status: "CANCELLED" }],
      };

      const { findMany, readService } = buildPrismaMockWithDataset([
        ...submittedGuests,
        pendingGuest2001,
        draftGuest2002,
        noDeclGuest2003,
        cancelledGuest2004,
      ]);

      const page1 = await readService.getActiveStayOccupantsPaged(mockHotelId, {
        kbttFilter: "UNSYNCHRONIZED",
        arrivalStart,
        arrivalEnd,
        take: 100,
      });

      expect(findMany).toHaveBeenCalledTimes(1);
      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          take: 101,
          orderBy: [{ id: "asc" }],
          where: expect.objectContaining({
            hotelId: mockHotelId,
            kbttGuestDeclarations: {
              none: {
                status: { in: ["SUBMITTED", "UNKNOWN", "CANCELLED"] },
              },
            },
            stay: expect.objectContaining({
              hotelId: mockHotelId,
              checkedOutAt: null,
              OR: [
                {
                  checkedInAt: {
                    not: null,
                    gte: arrivalStart,
                    lt: arrivalEnd,
                  },
                },
                {
                  checkedInAt: null,
                  plannedCheckInAt: {
                    gte: arrivalStart,
                    lt: arrivalEnd,
                  },
                },
              ],
            }),
          }),
        }),
      );

      expect(page1.items.map((r) => r.id)).toEqual(["occ-02001", "occ-02002", "occ-02003"]);
      expect(page1.nextCursor).toBeNull();
    });

    it("queries Prisma with kbttGuestDeclarations.some.status = UNKNOWN when kbttFilter = UNKNOWN_ONLY and pages across keyset cursors", async () => {
      const baseDataset = createOccupantFixtures(6, mockHotelId, "occ");
      const dataset = [
        { ...baseDataset[0], kbttGuestDeclarations: [{ status: "SUBMITTED" }] },
        { ...baseDataset[1], kbttGuestDeclarations: [{ status: "UNKNOWN" }] },
        { ...baseDataset[2], kbttGuestDeclarations: [{ status: "FAILED" }] },
        { ...baseDataset[3], kbttGuestDeclarations: [{ status: "UNKNOWN" }] },
        { ...baseDataset[4], kbttGuestDeclarations: [] },
        { ...baseDataset[5], kbttGuestDeclarations: [{ status: "UNKNOWN" }] },
      ];

      const { findMany, readService } = buildPrismaMockWithDataset(dataset);

      const page1 = await readService.getActiveStayOccupantsPaged(mockHotelId, {
        kbttFilter: "UNKNOWN_ONLY",
        take: 2,
      });

      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          take: 3,
          where: expect.objectContaining({
            hotelId: mockHotelId,
            kbttGuestDeclarations: {
              some: {
                status: "UNKNOWN",
              },
            },
          }),
        }),
      );
      expect(page1.items.map((r) => r.id)).toEqual(["occ-00002", "occ-00004"]);
      expect(page1.nextCursor).toBe("occ-00004");

      const page2 = await readService.getActiveStayOccupantsPaged(mockHotelId, {
        cursor: page1.nextCursor!,
        kbttFilter: "UNKNOWN_ONLY",
        take: 2,
      });
      expect(page2.items.map((r) => r.id)).toEqual(["occ-00006"]);
      expect(page2.nextCursor).toBeNull();
    });

    it("does not skip the next eligible guest when the page-1 cursor row mutates out of UNSYNCHRONIZED or UNKNOWN_ONLY eligibility before page 2 is queried", async () => {
      const dataset = createOccupantFixtures(5, mockHotelId, "occ").map((row) => ({
        ...row,
        kbttGuestDeclarations: [{ status: "DRAFT" }],
      }));

      const { findMany, readService } = buildPrismaMockWithDataset(dataset);

      // Page 1 returns occ-00001 and occ-00002 (nextCursor = "occ-00002")
      const page1 = await readService.getActiveStayOccupantsPaged(mockHotelId, {
        kbttFilter: "UNSYNCHRONIZED",
        take: 2,
      });
      expect(page1.items.map((r) => r.id)).toEqual(["occ-00001", "occ-00002"]);
      expect(page1.nextCursor).toBe("occ-00002");

      // Simulate page-1 guests being submitted before page 2 is fetched (mutating the UNSYNCHRONIZED predicate)
      dataset[0].kbttGuestDeclarations = [{ status: "SUBMITTED" }];
      dataset[1].kbttGuestDeclarations = [{ status: "SUBMITTED" }];

      // Page 2 with true keyset where.id.gt = "occ-00002" must return occ-00003 and occ-00004 (never skipping occ-00003!)
      const page2 = await readService.getActiveStayOccupantsPaged(mockHotelId, {
        cursor: page1.nextCursor!,
        kbttFilter: "UNSYNCHRONIZED",
        take: 2,
      });
      expect(findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            hotelId: mockHotelId,
            id: { gt: "occ-00002" },
          }),
        }),
      );
      expect(findMany.mock.calls[1][0].cursor).toBeUndefined();
      expect(findMany.mock.calls[1][0].skip).toBeUndefined();
      expect(page2.items.map((r) => r.id)).toEqual(["occ-00003", "occ-00004"]);
      expect(page2.nextCursor).toBe("occ-00004");

      // Mutate occ-00003 and occ-00004 to UNKNOWN before page 3
      dataset[2].kbttGuestDeclarations = [{ status: "UNKNOWN" }];
      dataset[3].kbttGuestDeclarations = [{ status: "UNKNOWN" }];

      const page3 = await readService.getActiveStayOccupantsPaged(mockHotelId, {
        cursor: page2.nextCursor!,
        kbttFilter: "UNSYNCHRONIZED",
        take: 2,
      });
      expect(page3.items.map((r) => r.id)).toEqual(["occ-00005"]);
      expect(page3.nextCursor).toBeNull();
    });

    it("accurately filters day-by-day arrival bounds (arrivalStart, arrivalEnd) across both checkedInAt != null and checkedInAt == null (plannedCheckInAt fallback) while preserving multi-hotel isolation", async () => {
      const dayStart = new Date("2026-09-13T17:00:00.000Z"); // 2026-09-14 00:00 UTC+7
      const dayEnd = new Date("2026-09-14T17:00:00.000Z"); // 2026-09-15 00:00 UTC+7
      const base = createOccupantFixtures(5, mockHotelId, "occ");

      const dataset = [
        // 1. checkedInAt inside window (even though plannedCheckInAt was earlier) -> MATCH
        {
          ...base[0],
          id: "occ-checkedin-in-window",
          stay: {
            ...base[0].stay,
            plannedCheckInAt: new Date("2026-09-12T10:00:00.000Z"),
            checkedInAt: new Date("2026-09-13T18:30:00.000Z"),
          },
        },
        // 2. checkedInAt outside window (even though plannedCheckInAt was inside window) -> EXCLUDE
        {
          ...base[1],
          id: "occ-checkedin-outside-window",
          stay: {
            ...base[1].stay,
            plannedCheckInAt: new Date("2026-09-13T20:00:00.000Z"),
            checkedInAt: new Date("2026-09-12T16:00:00.000Z"),
          },
        },
        // 3. checkedInAt is null, plannedCheckInAt inside window -> MATCH
        {
          ...base[2],
          id: "occ-planned-in-window",
          stay: {
            ...base[2].stay,
            plannedCheckInAt: new Date("2026-09-14T05:00:00.000Z"),
            checkedInAt: null,
          },
        },
        // 4. checkedInAt is null, plannedCheckInAt at exact exclusive arrivalEnd -> EXCLUDE
        {
          ...base[3],
          id: "occ-planned-at-exclusive-end",
          stay: {
            ...base[3].stay,
            plannedCheckInAt: dayEnd,
            checkedInAt: null,
          },
        },
        // 5. Other hotel occupant with arrival inside window -> EXCLUDE
        {
          ...base[4],
          id: "occ-other-hotel-in-window",
          hotelId: otherHotelId,
          stay: {
            ...base[4].stay,
            hotelId: otherHotelId,
            plannedCheckInAt: new Date("2026-09-13T19:00:00.000Z"),
            checkedInAt: new Date("2026-09-13T19:00:00.000Z"),
          },
        },
      ];

      const { findMany, readService } = buildPrismaMockWithDataset(dataset);

      const page = await readService.getActiveStayOccupantsPaged(mockHotelId, {
        arrivalStart: dayStart,
        arrivalEnd: dayEnd,
        take: 50,
      });

      expect(page.items.map((r) => r.id)).toEqual([
        "occ-checkedin-in-window",
        "occ-planned-in-window",
      ]);
      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            hotelId: mockHotelId,
            stay: expect.objectContaining({
              hotelId: mockHotelId,
              OR: [
                {
                  checkedInAt: {
                    not: null,
                    gte: dayStart,
                    lt: dayEnd,
                  },
                },
                {
                  checkedInAt: null,
                  plannedCheckInAt: {
                    gte: dayStart,
                    lt: dayEnd,
                  },
                },
              ],
            }),
          }),
        }),
      );
    });
  });
});

it("filters BCA occupants by hotel and requested stay IDs in the database", async () => {
  const findMany = jest.fn().mockResolvedValue([]);
  const repository = new HotelRoomsRepository({ guestStayOccupant: { findMany } } as never);
  const service = new HotelStayOccupantsReadService(repository);
  await expect(
    service.getActiveStayOccupants("hotel-1", { stayIds: ["stay-1", "stay-2"] }),
  ).resolves.toEqual([]);
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        hotelId: "hotel-1",
        stayId: { in: ["stay-1", "stay-2"] },
        stay: expect.objectContaining({ hotelId: "hotel-1" }),
      }),
    }),
  );
});

it("keeps assigned-room scope and unclosed stay predicates in SQL before reading guests", async () => {
  const findMany = jest.fn().mockResolvedValue([]);
  const service = new HotelStayOccupantsReadService(
    new HotelRoomsRepository({ guestStayOccupant: { findMany } } as never),
  );
  await service.getActiveStayOccupants("hotel-1", { roomIds: ["room-1"] });
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        hotelId: "hotel-1",
        stay: expect.objectContaining({
          hotelId: "hotel-1",
          roomId: { in: ["room-1"] },
          checkedOutAt: null,
        }),
      }),
    }),
  );
  findMany.mockClear();
  await service.getActiveStayOccupants("hotel-1", { roomIds: [] });
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({ stay: expect.objectContaining({ roomId: { in: [] } }) }),
    }),
  );
});
