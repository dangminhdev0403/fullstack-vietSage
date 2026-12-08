process.env.NODE_ENV = process.env.NODE_ENV || "test";
process.env.PORT = process.env.PORT || "8080";
process.env.DATABASE_URL =
  process.env.DATABASE_URL || "postgresql://postgres:postgres@localhost:5432/vietsage_auth";
process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || "replace-with-local-docker-access-secret-at-least-32-chars";
process.env.JWT_REFRESH_SECRET =
  process.env.JWT_REFRESH_SECRET || "replace-with-local-docker-refresh-secret-at-least-32-chars";
process.env.JWT_ACCESS_TTL = process.env.JWT_ACCESS_TTL || "15m";
process.env.JWT_REFRESH_TTL = process.env.JWT_REFRESH_TTL || "30d";

jest.mock("../../../prisma/prisma.service", () => ({
  PrismaService: class MockPrismaService {},
}));

import {
  FolioStatus,
  GuestStayStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  ReceivableDebtorType,
  ReceivableStatus,
} from "@prisma/client";
import { BillingService } from "../application/billing.service";

function createBillingService(
  prisma: Record<string, unknown>,
  repository: Record<string, unknown> = {},
) {
  return new BillingService(
    repository as never,
    {
      assertHotelAccess: jest.fn().mockResolvedValue(undefined),
      resolveRoomScope: jest.fn().mockResolvedValue({
        hotel: { id: "hotel", tenantId: "tenant", timezone: "Asia/Ho_Chi_Minh" },
        allowedRoomId: null,
      }),
      assertRoomAccess: jest.fn(),
    } as never,
    prisma as never,
    { generateEntityCode: jest.fn().mockResolvedValue("PAY-001") } as never,
    { log: jest.fn(), warn: jest.fn() } as never,
  );
}

describe("Finance Workstream B Test Suite", () => {
  const hotelId = "hotel-b-1";
  const actorUserId = "staff-accountant-1";
  const activeRoleId = "role-accountant";

  describe("1. Debtor & Booking Traceability in Folios & Receivables", () => {
    it("listReceivables trả về đầy đủ liên kết bookingCode, phòng, ngày lưu trú, hóa đơn và lịch sử thu nợ", async () => {
      const mockReceivable = {
        id: "rec-1",
        hotelId,
        stayId: "stay-1",
        folioId: "folio-1",
        invoiceId: "inv-1",
        debtorName: "Agoda Vietnam",
        debtorType: ReceivableDebtorType.PARTNER,
        originalAmount: new Prisma.Decimal(2500000),
        paidAmount: new Prisma.Decimal(1000000),
        outstandingAmount: new Prisma.Decimal(1500000),
        status: ReceivableStatus.PARTIALLY_COLLECTED,
        createdAt: new Date("2026-11-20T10:00:00Z"),
        stay: {
          id: "stay-1",
          reservationCode: "BK-AGODA-999",
          guestDisplayName: "John Smith",
          status: GuestStayStatus.CHECKED_OUT,
          checkedInAt: new Date("2026-11-18T14:00:00Z"),
          checkedOutAt: new Date("2026-11-20T11:00:00Z"),
          room: { id: "room-201", roomNumber: "201" },
          reservation: {
            id: "res-1",
            reservationCode: "BK-AGODA-999",
            sourceCategory: "OTA",
            sourcePartner: { id: "p-1", name: "Agoda", code: "AGODA" },
          },
        },
        folio: {
          id: "folio-1",
          folioNumber: "FOLIO-201-01",
          totalAmount: new Prisma.Decimal(2500000),
        },
        invoice: {
          id: "inv-1",
          invoiceNumber: "INV-202611-001",
          totalAmount: new Prisma.Decimal(2500000),
          paidAmount: new Prisma.Decimal(1000000),
          balanceAmount: new Prisma.Decimal(1500000),
        },
        debtorPartner: { id: "p-1", name: "Agoda", code: "AGODA" },
        collections: [
          {
            id: "col-1",
            collectedAmount: new Prisma.Decimal(1000000),
            paymentMethod: PaymentMethod.BANK_TRANSFER,
            destinationAccount: "Vietcombank - 1012345678",
            collectedAt: new Date("2026-11-22T09:00:00Z"),
            reference: "VCB-REF-001",
            notes: "Thu đợt 1",
          },
        ],
      };

      const prismaMock = {
        hotelReceivable: {
          findMany: jest.fn().mockResolvedValue([mockReceivable]),
          count: jest.fn().mockResolvedValue(1),
        },
      };

      const service = createBillingService(prismaMock);
      const result = await service.listReceivables(actorUserId, activeRoleId, hotelId);

      expect(result.total).toBe(1);
      const item = result.items[0];
      expect(item.bookingCode).toBe("BK-AGODA-999");
      expect(item.roomNumber).toBe("201");
      expect(item.invoiceNumber).toBe("INV-202611-001");
      expect(item.folioNumber).toBe("FOLIO-201-01");
      expect(item.debtorPartnerName).toBe("Agoda");
      expect(item.stayDates).toEqual({
        checkIn: "2026-11-18T14:00:00.000Z",
        checkOut: "2026-11-20T11:00:00.000Z",
      });
      expect(item.collections).toHaveLength(1);
      expect(item.collections[0].destinationAccount).toBe("Vietcombank - 1012345678");
    });
  });

  describe("2. Verification Case 2: OTA prepay, zero cash at checkout, 2 later receipts, idempotent retry", () => {
    it("thu nợ 2 lần vào 2 ngày khác nhau giảm dần dư nợ, lặp lại submission không sinh biên nhận thứ hai", async () => {
      let currentPaid = new Prisma.Decimal(0);
      let currentOut = new Prisma.Decimal(2000000);
      let currentStatus: ReceivableStatus = ReceivableStatus.OPEN;
      const collections: any[] = [];

      const txMock = {
        $queryRaw: jest.fn().mockResolvedValue([
          {
            id: "rec-ota-1",
            status: currentStatus,
            outstandingAmount: currentOut,
            paidAmount: currentPaid,
          },
        ]),
        hotelReceivable: {
          findFirst: jest.fn().mockImplementation(() =>
            Promise.resolve({
              id: "rec-ota-1",
              hotelId,
              debtorName: "Agoda",
              status: currentStatus,
              outstandingAmount: currentOut,
              paidAmount: currentPaid,
            }),
          ),
          update: jest.fn().mockImplementation(({ data }) => {
            currentPaid = data.paidAmount;
            currentOut = data.outstandingAmount;
            currentStatus = data.status;
            return Promise.resolve({
              id: "rec-ota-1",
              paidAmount: currentPaid,
              outstandingAmount: currentOut,
              status: currentStatus,
              collections,
            });
          }),
        },
        receivableCollection: {
          findMany: jest.fn().mockImplementation(({ where }) => {
            const matched = collections.filter((c) => {
              if (where?.receivableId && c.receivableId !== where.receivableId) return false;
              if (where?.submissionKey !== undefined)
                return c.submissionKey === where.submissionKey;
              if (where?.reference !== undefined) return c.reference === where.reference;
              return false;
            });
            return Promise.resolve(matched);
          }),
          create: jest.fn().mockImplementation(({ data }) => {
            const created = { id: `col-${collections.length + 1}`, ...data };
            collections.push(created);
            return Promise.resolve(created);
          }),
        },
      };

      const prismaMock = {
        $transaction: jest.fn().mockImplementation((cb) => cb(txMock)),
      };

      const service = createBillingService(prismaMock);

      // Đợt 1: Thu 400,000 VND có cả idempotencyKey và mã tham chiếu ngân hàng (R2)
      const collect1 = await service.collectReceivable(
        actorUserId,
        activeRoleId,
        hotelId,
        "rec-ota-1",
        {
          collectedAmount: 400000,
          paymentMethod: PaymentMethod.BANK_TRANSFER,
          destinationAccount: "Techcombank - 1902837465",
          reference: "BANK-TX-400K",
          idempotencyKey: "idem-receipt-1",
        },
      );

      expect(collect1.receivable.paidAmount.toNumber()).toBe(400000);
      expect(collect1.receivable.outstandingAmount.toNumber()).toBe(1600000);
      expect(collect1.receivable.status).toBe(ReceivableStatus.PARTIALLY_COLLECTED);
      expect(collections).toHaveLength(1);
      expect(collections[0].destinationAccount).toBe("Techcombank - 1902837465");

      // Retry đợt 1 với cùng idempotencyKey + cùng mã ngân hàng: KHÔNG sinh biên nhận thứ hai!
      const retry1 = await service.collectReceivable(
        actorUserId,
        activeRoleId,
        hotelId,
        "rec-ota-1",
        {
          collectedAmount: 400000,
          paymentMethod: PaymentMethod.BANK_TRANSFER,
          destinationAccount: "Techcombank - 1902837465",
          reference: "BANK-TX-400K",
          idempotencyKey: "idem-receipt-1",
        },
      );
      expect(collections).toHaveLength(1); // Vẫn 1 collection, paid = 400k, outstanding = 1,600k!
      expect(retry1.collection.id).toBe("col-1");

      // Đợt 2: Thu nốt 1,600,000 VND chia 2 phương thức vào ngày khác -> tất toán
      const collect2 = await service.collectReceivable(
        actorUserId,
        activeRoleId,
        hotelId,
        "rec-ota-1",
        {
          collectedAmount: 1600000,
          splits: [
            {
              method: PaymentMethod.BANK_TRANSFER,
              amount: 1000000,
              destinationAccount: "Vietcombank - 1012345678",
            },
            {
              method: PaymentMethod.CASH,
              amount: 600000,
              destinationAccount: "Két tiền mặt lễ tân",
            },
          ],
          idempotencyKey: "idem-receipt-2",
          collectedAt: "2026-11-24T10:00:00.000Z",
        },
      );

      expect(collect2.receivable.paidAmount.toNumber()).toBe(2000000);
      expect(collect2.receivable.outstandingAmount.toNumber()).toBe(0);
      expect(collect2.receivable.status).toBe(ReceivableStatus.SETTLED);
      expect(collections).toHaveLength(3);
      expect(collect2.collections).toHaveLength(2);
      expect(collections[1].collectedAt.toISOString()).toBe("2026-11-24T10:00:00.000Z");

      // Replay đợt 2 SAU KHI đã SETTLED -> vẫn trả về đủ 2 dòng đã ghi, không bị từ chối theo trạng thái!
      const retrySettled = await service.collectReceivable(
        actorUserId,
        activeRoleId,
        hotelId,
        "rec-ota-1",
        {
          collectedAmount: 1600000,
          splits: [
            {
              method: PaymentMethod.BANK_TRANSFER,
              amount: 1000000,
              destinationAccount: "Vietcombank - 1012345678",
            },
            {
              method: PaymentMethod.CASH,
              amount: 600000,
              destinationAccount: "Két tiền mặt lễ tân",
            },
          ],
          idempotencyKey: "idem-receipt-2",
          collectedAt: "2026-11-24T10:00:00.000Z",
        },
      );
      expect(retrySettled.collections).toHaveLength(2);
      expect(collections).toHaveLength(3);

      // Durable replay conflict: Retry cùng key nhưng khác nội dung -> ném ConflictException
      await expect(
        service.collectReceivable(actorUserId, activeRoleId, hotelId, "rec-ota-1", {
          collectedAmount: 500000, // Khác 1,600,000
          idempotencyKey: "idem-receipt-2",
        }),
      ).rejects.toThrow("CONCURRENT_SUBMISSION_CONFLICT");
    });
  });

  describe("4. Debtor Partner Validation & Room Access Enforcement", () => {
    it("từ chối transferStayToReceivable nếu debtorPartnerId không thuộc khách sạn", async () => {
      const stay = {
        id: "stay-test",
        hotelId,
        guestDisplayName: "Khách Test",
        status: GuestStayStatus.ACTIVE,
        roomId: "room-1",
        reservationId: "res-1",
        checkedOutAt: null,
      };

      const folio = {
        id: "folio-test",
        hotelId,
        status: FolioStatus.OPEN,
        totalAmount: new Prisma.Decimal(500000),
      };

      const txMock = {
        $queryRaw: jest.fn().mockResolvedValue([{ id: "stay-test" }]),
        guestStay: { findFirst: jest.fn().mockResolvedValue(stay) },
        folio: { findFirst: jest.fn().mockResolvedValue(folio) },
        invoice: { findFirst: jest.fn().mockResolvedValue(null) },
        bookingPayment: { findMany: jest.fn().mockResolvedValue([]) },
        payment: { findMany: jest.fn().mockResolvedValue([]) },
        folioItem: {
          findMany: jest.fn().mockResolvedValue([{ amount: new Prisma.Decimal(500000) }]),
        },
        bookingSourcePartner: { findFirst: jest.fn().mockResolvedValue(null) }, // Partner KHÔNG tồn tại trong hotel!
      };

      const prismaMock = {
        $transaction: jest.fn().mockImplementation((cb) => cb(txMock)),
      };

      const service = createBillingService(prismaMock);

      await expect(
        service.transferStayToReceivable(actorUserId, activeRoleId, hotelId, "stay-test", {
          debtorPartnerId: "partner-foreign-hotel", // Partner lạ
        }),
      ).rejects.toThrow("INVALID_DEBTOR_PARTNER");
    });

    it("chặn thu nợ collectReceivable nếu nhân viên bị giới hạn ROOM_EXCLUSIVE ngoài phòng được phân công", async () => {
      const accessMock = {
        assertHotelAccess: jest.fn().mockResolvedValue(undefined),
        resolveRoomScope: jest.fn().mockResolvedValue({
          mode: "ROOM_EXCLUSIVE",
          allowedRoomId: "room-101",
          allowedRoomIds: ["room-101"],
          hotel: { id: hotelId },
        }),
        assertRoomAccess: jest.fn().mockImplementation((scope, roomId) => {
          if (roomId !== scope.allowedRoomId) {
            throw new Error("FORBIDDEN_ROOM_ACCESS");
          }
        }),
      };

      const txMock = {
        $queryRaw: jest.fn().mockResolvedValue([
          {
            id: "rec-other-room",
            status: ReceivableStatus.OPEN,
            outstandingAmount: new Prisma.Decimal(500000),
            paidAmount: new Prisma.Decimal(0),
          },
        ]),
        hotelReceivable: {
          findFirst: jest.fn().mockResolvedValue({
            id: "rec-other-room",
            hotelId,
            stayId: "stay-other",
            status: ReceivableStatus.OPEN,
            outstandingAmount: new Prisma.Decimal(500000),
            stay: { roomId: "room-999" }, // Phòng 999 khác phòng 101!
          }),
        },
      };

      const prismaMock = {
        $transaction: jest.fn().mockImplementation((cb) => cb(txMock)),
      };

      const service = new BillingService(
        {} as never,
        accessMock as never,
        prismaMock as never,
        { generateEntityCode: jest.fn().mockResolvedValue("PAY-001") } as never,
        { log: jest.fn(), warn: jest.fn() } as never,
      );

      await expect(
        service.collectReceivable(actorUserId, activeRoleId, hotelId, "rec-other-room", {
          collectedAmount: 500000,
        }),
      ).rejects.toThrow("FORBIDDEN_ROOM_ACCESS");
    });
  });
});
