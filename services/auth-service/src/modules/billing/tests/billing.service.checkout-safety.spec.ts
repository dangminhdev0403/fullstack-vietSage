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
  BookingPaymentIntent,
  BookingPaymentMode,
  BookingPaymentStatus,
  FolioItemType,
  FolioStatus,
  GuestSessionStatus,
  GuestStayStatus,
  InvoiceStatus,
  PaymentMethod,
  PaymentProvider,
  PaymentStatus,
  Prisma,
  RoomStatus,
} from "@prisma/client";
import { BadRequestException, ConflictException } from "@nestjs/common";
import { REQUIRED_PERMISSION_KEY } from "../../../shared/decorators/require-permission.decorator";
import { FolioController } from "../api/folio.controller";
import { PaymentController } from "../api/payment.controller";
import { BillingService } from "../application/billing.service";
import { BillingRepository } from "../infrastructure/repositories/billing.repository";

const now = new Date("2026-07-18T10:00:00.000Z");

function checkoutHousekeepingTx() {
  return {
    housekeepingTask: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation(({ data }) =>
        Promise.resolve({
          id: "checkout-cleaning-task",
          ...data,
          room: { roomNumber: "101" },
          createdAt: now,
          updatedAt: now,
        }),
      ),
    },
    housekeepingTaskHistory: { create: jest.fn().mockResolvedValue({}) },
    housekeepingNotification: { create: jest.fn().mockResolvedValue({}) },
  };
}

function createService(
  prisma: Record<string, unknown>,
  repository: Record<string, unknown> = {},
  eventPublisher?: Record<string, unknown>,
) {
  return new BillingService(
    repository as never,
    { assertHotelAccess: jest.fn().mockResolvedValue(undefined) } as never,
    prisma as never,
    { generateEntityCode: jest.fn().mockResolvedValue("INV-001") } as never,
    { log: jest.fn(), warn: jest.fn() } as never,
    eventPublisher as never,
  );
}

describe("BillingService checkout safety", () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(now);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("shows the next unresolved breakfast at checkout without charging it as a service", async () => {
    const service = createService(
      {},
      {
        getFolioSummary: jest.fn().mockResolvedValue({
          latestItemPostedAt: null,
          grouped: [],
          folio: {
            id: "folio-1",
            hotelId: "hotel-1",
            stayId: "stay-1",
            status: FolioStatus.OPEN,
            totalAmount: new Prisma.Decimal(400000),
            stay: {
              breakfastOrders: [
                {
                  serviceDate: "2026-07-18",
                  servingSlot: "07:30-08:30",
                  hotel: { timezone: "Asia/Ho_Chi_Minh" },
                },
              ],
            },
          },
        }),
      },
    );

    const summary = await service.getFolioSummary("staff", "role", "hotel-1", "folio-1");
    expect(summary.breakfastCheckout).toEqual({
      serviceDate: "2026-07-18",
      servingSlot: "07:30-08:30",
      requiresResolution: true,
    });
    expect(summary.activeServiceRequests).toEqual([]);
    expect(summary.total.toString()).toBe("400000");
  });

  it("issueInvoice issues an invoice and only moves an OPEN folio to CHECKOUT_PENDING", async () => {
    const tx = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([]),
      folio: {
        findFirst: jest.fn().mockResolvedValue({
          id: "folio-1",
          hotelId: "hotel-1",
          stayId: "stay-1",
          roomId: "room-1",
          folioNumber: "FOL-001",
          status: FolioStatus.OPEN,
          currency: "VND",
          openedAt: new Date("2026-07-17T10:00:00.000Z"),
          subtotalAmount: new Prisma.Decimal(100),
          taxAmount: new Prisma.Decimal(0),
          discountAmount: new Prisma.Decimal(0),
          totalAmount: new Prisma.Decimal(100),
          updatedAt: new Date("2026-07-17T10:00:00.000Z"),
          hotel: { id: "hotel-1", name: "Hotel" },
          room: { id: "room-1", roomNumber: "101", price: new Prisma.Decimal(100) },
          stay: {
            id: "stay-1",
            plannedCheckInAt: new Date("2026-07-17T10:00:00.000Z"),
            plannedCheckOutAt: new Date("2026-09-29T05:00:00.000Z"),
            checkedInAt: new Date("2026-07-18T09:40:00.000Z"),
            nightlyRateSnapshot: new Prisma.Decimal(100),
          },
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      invoice: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest
          .fn()
          .mockResolvedValue({ id: "invoice-1", totalAmount: new Prisma.Decimal(100) }),
      },
      folioItem: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: "room-charge-1" }),
        findMany: jest.fn().mockResolvedValue([
          {
            subtotalSnapshot: new Prisma.Decimal(100),
            taxAmountSnapshot: new Prisma.Decimal(0),
            discountAmountSnapshot: new Prisma.Decimal(0),
            totalSnapshot: new Prisma.Decimal(100),
          },
        ]),
      },
      guestStay: { update: jest.fn(), updateMany: jest.fn() },
      room: { update: jest.fn() },
      roomQRCode: { updateMany: jest.fn() },
    };
    const prisma = {
      invoice: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((callback: (tx: any) => Promise<unknown>) => callback(tx)),
    };
    const repository = {
      getFolioSummary: jest.fn().mockResolvedValue({
        latestItemPostedAt: null,
        grouped: [],
        folio: {
          id: "folio-1",
          hotelId: "hotel-1",
          stayId: "stay-1",
          folioNumber: "FOL-001",
          status: FolioStatus.OPEN,
          currency: "VND",
          subtotalAmount: new Prisma.Decimal(100),
          taxAmount: new Prisma.Decimal(0),
          discountAmount: new Prisma.Decimal(0),
          totalAmount: new Prisma.Decimal(100),
          updatedAt: new Date("2026-07-17T10:00:00.000Z"),
        },
      }),
    };
    const service = createService(prisma, repository);

    await service.issueInvoice("user-1", "active-role", "hotel-1", "folio-1", {
      isEarlyDeparture: true,
    });

    expect(Reflect.get(service, "codesService").generateEntityCode).toHaveBeenCalledWith(
      "INVOICE",
      tx,
    );
    expect(tx.folio.update).toHaveBeenCalledWith({
      where: { id: "folio-1" },
      data: { status: FolioStatus.CHECKOUT_PENDING, checkoutStartedAt: now },
    });
    expect(tx.folioItem.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        quantity: 1,
        subtotalSnapshot: new Prisma.Decimal(100),
        totalSnapshot: new Prisma.Decimal(100),
        billingSourceSnapshot: expect.objectContaining({
          chargeStart: "2026-07-18T09:40:00.000Z",
          chargeEnd: now.toISOString(),
          nights: 1,
        }),
      }),
    });
    expect(tx.guestStay.updateMany).toHaveBeenCalledWith({
      where: {
        id: "stay-1",
        hotelId: "hotel-1",
        status: { in: [GuestStayStatus.ACTIVE, GuestStayStatus.CHECKED_IN] },
      },
      data: { status: GuestStayStatus.CHECKOUT_PENDING },
    });
    expect(tx.room.update).not.toHaveBeenCalled();
    expect(tx.roomQRCode.updateMany).not.toHaveBeenCalled();
  });

  it("issueInvoice rejects stale folio state before reusing an existing invoice", async () => {
    const prisma = {
      invoice: { findFirst: jest.fn().mockResolvedValue({ id: "invoice-existing" }) },
      folio: { updateMany: jest.fn() },
      $transaction: jest.fn(),
    };
    const repository = {
      getFolioSummary: jest.fn().mockResolvedValue({
        latestItemPostedAt: new Date("2026-07-18T09:30:00.000Z"),
        grouped: [],
        folio: {
          id: "folio-1",
          hotelId: "hotel-1",
          stayId: "stay-1",
          folioNumber: "FOL-001",
          status: FolioStatus.OPEN,
          currency: "VND",
          subtotalAmount: new Prisma.Decimal(100),
          taxAmount: new Prisma.Decimal(0),
          discountAmount: new Prisma.Decimal(0),
          totalAmount: new Prisma.Decimal(100),
          updatedAt: new Date("2026-07-18T09:00:00.000Z"),
        },
      }),
    };
    const service = createService(prisma, repository);

    await expect(
      service.issueInvoice("user-1", "active-role", "hotel-1", "folio-1"),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(prisma.invoice.findFirst).not.toHaveBeenCalled();
    expect(prisma.folio.updateMany).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("processPaymentWebhook settles checkout and revokes guest access only once payment succeeds", async () => {
    const tx = {
      ...checkoutHousekeepingTx(),
      payment: {
        findFirst: jest.fn().mockResolvedValue({
          id: "payment-1",
          hotelId: "hotel-1",
          invoiceId: "invoice-1",
          folioId: "folio-1",
          stayId: "stay-1",
          status: PaymentStatus.PENDING,
          provider: PaymentProvider.MOMO,
          amount: new Prisma.Decimal(100),
          currency: "VND",
        }),
        findUnique: jest.fn().mockResolvedValue({
          id: "payment-1",
          hotelId: "hotel-1",
          invoiceId: "invoice-1",
          folioId: "folio-1",
          stayId: "stay-1",
          status: PaymentStatus.PENDING,
          provider: PaymentProvider.MOMO,
          method: PaymentMethod.MOMO,
          amount: new Prisma.Decimal(100),
          currency: "VND",
          invoice: {
            id: "invoice-1",
            status: InvoiceStatus.ISSUED,
            balanceAmount: new Prisma.Decimal(100),
            stay: { id: "stay-1", roomId: "room-1" },
          },
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      paymentTransaction: {
        create: jest.fn().mockResolvedValue({ id: "transaction-1" }),
      },
      invoice: { update: jest.fn().mockResolvedValue({}) },
      folio: { update: jest.fn().mockResolvedValue({}) },
      guestStay: {
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      hotel: { findUniqueOrThrow: jest.fn().mockResolvedValue({ tenantId: "tenant-1" }) },
      domainEvent: { create: jest.fn().mockResolvedValue({ id: "checkout-event" }) },
      guestSession: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) },
      room: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      roomQRCode: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      $queryRawUnsafe: jest.fn().mockResolvedValue([]),
    };
    const prisma = {
      paymentTransaction: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((callback: (tx: any) => Promise<unknown>) => callback(tx)),
    };
    const eventPublisher = {
      publishConversationClosed: jest.fn(),
    };
    const service = createService(prisma, {}, eventPublisher);

    await service.processPaymentWebhook(PaymentProvider.MOMO, {
      providerEventId: "event-1",
      paymentId: "payment-1",
      amount: "100",
      eventType: "payment.succeeded",
      signatureVerified: true,
    });

    expect(tx.folio.update).toHaveBeenCalledWith({
      where: { id: "folio-1" },
      data: { status: FolioStatus.CLOSED, closedAt: now },
    });
    expect(tx.guestStay.updateMany).toHaveBeenCalledWith({
      where: { id: "stay-1", hotelId: "hotel-1", status: { not: GuestStayStatus.CHECKED_OUT } },
      data: {
        status: GuestStayStatus.CHECKED_OUT,
        checkedOutAt: now,
        accessCodeHash: null,
        accessCodeExpiresAt: null,
      },
    });
    expect(tx.guestSession.updateMany).toHaveBeenCalledWith({
      where: {
        stayId: "stay-1",
        status: {
          in: [GuestSessionStatus.CREATED, GuestSessionStatus.ACTIVE, GuestSessionStatus.IDLE],
        },
      },
      data: { status: GuestSessionStatus.CLOSED, closedAt: now },
    });
    expect(tx.room.updateMany).toHaveBeenCalledWith({
      where: {
        id: "room-1",
        hotelId: "hotel-1",
        status: RoomStatus.OCCUPIED,
      },
      data: { status: RoomStatus.PROCESSING },
    });
    expect(tx.roomQRCode.updateMany).not.toHaveBeenCalled();
    expect(eventPublisher.publishConversationClosed).toHaveBeenCalledWith({
      hotelId: "hotel-1",
      stayId: "stay-1",
      roomId: "room-1",
    });
  });

  it("publishes conversation closure after a zero-balance checkout commits", async () => {
    const payment = { id: "payment-zero", status: PaymentStatus.SUCCEEDED };
    const tx = {
      ...checkoutHousekeepingTx(),
      $queryRawUnsafe: jest.fn().mockResolvedValue([]),
      invoice: {
        findFirst: jest.fn().mockResolvedValue({
          id: "invoice-zero",
          hotelId: "hotel-1",
          folioId: "folio-1",
          stayId: "stay-1",
          status: InvoiceStatus.ISSUED,
          paidAmount: new Prisma.Decimal(0),
          balanceAmount: new Prisma.Decimal(0),
          currency: "VND",
          stay: { roomId: "room-1" },
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      payment: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue(payment),
      },
      folio: { update: jest.fn().mockResolvedValue({}) },
      guestStay: {
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      hotel: { findUniqueOrThrow: jest.fn().mockResolvedValue({ tenantId: "tenant-1" }) },
      domainEvent: { create: jest.fn().mockResolvedValue({ id: "checkout-event" }) },
      guestSession: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      room: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      roomQRCode: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const prisma = {
      invoice: {
        findFirst: jest.fn().mockResolvedValue({ balanceAmount: new Prisma.Decimal(0) }),
      },
      $transaction: jest.fn((callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const eventPublisher = { publishConversationClosed: jest.fn() };
    const service = createService(prisma, {}, eventPublisher);
    jest
      .spyOn(service, "getInvoiceDetail")
      .mockResolvedValue({ invoice: { id: "invoice-zero" } } as never);

    await service.confirmManualPayment("staff-1", "frontdesk-role", "hotel-1", "invoice-zero", {
      method: PaymentMethod.CASH,
    });

    expect(eventPublisher.publishConversationClosed).toHaveBeenCalledWith({
      hotelId: "hotel-1",
      stayId: "stay-1",
      roomId: "room-1",
    });
    expect(tx.room.updateMany).toHaveBeenCalledWith({
      where: {
        id: "room-1",
        hotelId: "hotel-1",
        status: RoomStatus.OCCUPIED,
      },
      data: { status: RoomStatus.PROCESSING },
    });
    expect(tx.roomQRCode.updateMany).not.toHaveBeenCalled();
  });

  it("rejects zero-balance checkout settlement when room status is no longer OCCUPIED", async () => {
    const payment = { id: "payment-zero", status: PaymentStatus.SUCCEEDED };
    const tx = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([]),
      invoice: {
        findFirst: jest.fn().mockResolvedValue({
          id: "invoice-zero",
          hotelId: "hotel-1",
          folioId: "folio-1",
          stayId: "stay-1",
          status: InvoiceStatus.ISSUED,
          paidAmount: new Prisma.Decimal(0),
          balanceAmount: new Prisma.Decimal(0),
          currency: "VND",
          stay: { roomId: "room-1" },
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      payment: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue(payment),
      },
      folio: { update: jest.fn().mockResolvedValue({}) },
      guestStay: {
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      hotel: { findUniqueOrThrow: jest.fn().mockResolvedValue({ tenantId: "tenant-1" }) },
      domainEvent: { create: jest.fn().mockResolvedValue({ id: "checkout-event" }) },
      guestSession: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      room: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      roomQRCode: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const prisma = {
      invoice: {
        findFirst: jest.fn().mockResolvedValue({ balanceAmount: new Prisma.Decimal(0) }),
      },
      $transaction: jest.fn((callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const eventPublisher = { publishConversationClosed: jest.fn() };
    const service = createService(prisma, {}, eventPublisher);
    jest
      .spyOn(service, "getInvoiceDetail")
      .mockResolvedValue({ invoice: { id: "invoice-zero" } } as never);

    await expect(
      service.confirmManualPayment("staff-1", "frontdesk-role", "hotel-1", "invoice-zero", {
        method: PaymentMethod.CASH,
      }),
    ).rejects.toThrow(new ConflictException("ROOM_CHECKOUT_STATUS_CONFLICT"));

    expect(eventPublisher.publishConversationClosed).not.toHaveBeenCalled();
  });

  it("rejects payment webhook checkout settlement when room status is no longer OCCUPIED", async () => {
    const lockedPayment = {
      id: "payment-conflict",
      hotelId: "hotel-1",
      invoiceId: "invoice-1",
      folioId: "folio-1",
      stayId: "stay-1",
      status: PaymentStatus.PENDING,
      amount: new Prisma.Decimal(100),
      currency: "VND",
      invoice: {
        id: "invoice-1",
        hotelId: "hotel-1",
        folioId: "folio-1",
        stayId: "stay-1",
        status: InvoiceStatus.ISSUED,
        paidAmount: new Prisma.Decimal(0),
        balanceAmount: new Prisma.Decimal(100),
        currency: "VND",
        stay: { roomId: "room-1" },
      },
    };
    const tx = {
      payment: {
        findFirst: jest.fn().mockResolvedValue(lockedPayment),
        findUnique: jest.fn().mockResolvedValue(lockedPayment),
        update: jest.fn().mockResolvedValue({}),
      },
      paymentTransaction: {
        create: jest.fn().mockResolvedValue({ id: "transaction-1" }),
      },
      invoice: { update: jest.fn().mockResolvedValue({}) },
      folio: { update: jest.fn().mockResolvedValue({}) },
      guestStay: {
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      hotel: { findUniqueOrThrow: jest.fn().mockResolvedValue({ tenantId: "tenant-1" }) },
      domainEvent: { create: jest.fn().mockResolvedValue({ id: "checkout-event" }) },
      guestSession: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      room: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      roomQRCode: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      $queryRawUnsafe: jest.fn().mockResolvedValue([]),
    };
    const prisma = {
      paymentTransaction: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const eventPublisher = { publishConversationClosed: jest.fn() };
    const service = createService(prisma, {}, eventPublisher);

    await expect(
      service.processPaymentWebhook(PaymentProvider.MOMO, {
        providerEventId: "event-conflict",
        paymentId: "payment-conflict",
        amount: "100",
        eventType: "payment.succeeded",
        signatureVerified: true,
      }),
    ).rejects.toThrow(new ConflictException("ROOM_CHECKOUT_STATUS_CONFLICT"));

    expect(eventPublisher.publishConversationClosed).not.toHaveBeenCalled();
  });

  function setupManualPaymentTx(invoiceOverrides: Record<string, unknown> = {}) {
    const invoice = {
      id: "invoice-1",
      hotelId: "hotel-1",
      folioId: "folio-1",
      stayId: "stay-1",
      status: InvoiceStatus.ISSUED,
      paidAmount: new Prisma.Decimal(0),
      balanceAmount: new Prisma.Decimal(500000),
      currency: "VND",
      stay: { roomId: "room-1" },
      ...invoiceOverrides,
    };
    const payment = {
      id: "payment-counter-1",
      hotelId: "hotel-1",
      invoiceId: "invoice-1",
      folioId: "folio-1",
      stayId: "stay-1",
      paymentNumber: "PAY-001",
      provider: PaymentProvider.MANUAL,
      status: PaymentStatus.SUCCEEDED,
      method: PaymentMethod.CASH,
      amount: new Prisma.Decimal(500000),
      paidAmount: new Prisma.Decimal(500000),
      currency: "VND",
    };
    const tx = {
      ...checkoutHousekeepingTx(),
      $queryRawUnsafe: jest.fn().mockResolvedValue([]),
      invoice: {
        findFirst: jest.fn().mockResolvedValue(invoice),
        update: jest
          .fn()
          .mockImplementation(({ data }) => Promise.resolve({ ...invoice, ...data })),
      },
      payment: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest
          .fn()
          .mockImplementation(({ data }) => Promise.resolve({ ...payment, ...data })),
      },
      paymentTransaction: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: "tx-1" }),
      },
      folio: { update: jest.fn().mockResolvedValue({}) },
      guestStay: {
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      hotel: { findUniqueOrThrow: jest.fn().mockResolvedValue({ tenantId: "tenant-1" }) },
      domainEvent: { create: jest.fn().mockResolvedValue({ id: "checkout-event" }) },
      guestSession: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      room: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      roomQRCode: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const prisma = {
      $transaction: jest.fn((callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
      paymentTransaction: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    return { tx, prisma, invoice, payment };
  }

  it("legacy no-amount request pays full", async () => {
    const { tx, prisma, invoice } = setupManualPaymentTx({
      balanceAmount: new Prisma.Decimal(250000),
      totalAmount: new Prisma.Decimal(250000),
    });
    const eventPublisher = { publishConversationClosed: jest.fn() };
    const service = createService(prisma, {}, eventPublisher);
    jest
      .spyOn(service, "getInvoiceDetail")
      .mockResolvedValue({ invoice: { id: "invoice-1", status: InvoiceStatus.PAID } } as never);

    const result = await service.confirmManualPayment(
      "staff-1",
      "frontdesk-role",
      "hotel-1",
      "invoice-1",
      {
        method: PaymentMethod.CASH,
        note: "Thu đủ tại quầy",
      },
    );

    expect(tx.payment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        amount: new Prisma.Decimal(250000),
        paidAmount: new Prisma.Decimal(250000),
        method: PaymentMethod.CASH,
      }),
    });
    expect(tx.paymentTransaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        providerEventId: expect.stringMatching(/^counter:/),
        amount: new Prisma.Decimal(250000),
      }),
    });
    expect(tx.invoice.update).toHaveBeenCalledWith({
      where: { id: invoice.id },
      data: expect.objectContaining({
        status: InvoiceStatus.PAID,
        paidAmount: new Prisma.Decimal(250000),
        balanceAmount: new Prisma.Decimal(0),
      }),
    });
    expect(tx.folio.update).toHaveBeenCalledWith({
      where: { id: invoice.folioId },
      data: expect.objectContaining({ status: FolioStatus.CLOSED }),
    });
    expect(tx.guestStay.updateMany).toHaveBeenCalledWith({
      where: {
        id: invoice.stayId,
        hotelId: "hotel-1",
        status: { not: GuestStayStatus.CHECKED_OUT },
      },
      data: expect.objectContaining({ status: GuestStayStatus.CHECKED_OUT }),
    });
    expect(tx.room.updateMany).toHaveBeenCalledWith({
      where: { id: "room-1", hotelId: "hotel-1", status: RoomStatus.OCCUPIED },
      data: { status: RoomStatus.PROCESSING },
    });
    expect(eventPublisher.publishConversationClosed).toHaveBeenCalledWith({
      hotelId: "hotel-1",
      stayId: "stay-1",
      roomId: "room-1",
    });
    expect(result.changeAmount).toBe(0);
  });

  it("focused tests prove partial keeps stay open and balance accurate", async () => {
    const { tx, prisma, invoice } = setupManualPaymentTx({
      balanceAmount: new Prisma.Decimal(500000),
      paidAmount: new Prisma.Decimal(0),
    });
    const eventPublisher = { publishConversationClosed: jest.fn() };
    const service = createService(prisma, {}, eventPublisher);
    jest.spyOn(service, "getInvoiceDetail").mockResolvedValue({
      invoice: {
        id: "invoice-1",
        status: InvoiceStatus.ISSUED,
        balanceAmount: new Prisma.Decimal(300000),
      },
    } as never);

    const result = await service.confirmManualPayment(
      "staff-1",
      "frontdesk-role",
      "hotel-1",
      "invoice-1",
      {
        method: PaymentMethod.CASH,
        amount: 200000,
        cashReceived: 200000,
        clientRequestId: "req-partial-1",
      },
    );

    expect(tx.payment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        amount: new Prisma.Decimal(200000),
        paidAmount: new Prisma.Decimal(200000),
      }),
    });
    expect(tx.paymentTransaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        providerEventId: "counter:req-partial-1",
        amount: new Prisma.Decimal(200000),
      }),
    });
    expect(tx.invoice.update).toHaveBeenCalledWith({
      where: { id: invoice.id },
      data: {
        status: InvoiceStatus.ISSUED,
        paidAmount: new Prisma.Decimal(200000),
        balanceAmount: new Prisma.Decimal(300000),
      },
    });
    expect(tx.folio.update).not.toHaveBeenCalled();
    expect(tx.guestStay.updateMany).not.toHaveBeenCalled();
    expect(tx.guestSession.updateMany).not.toHaveBeenCalled();
    expect(tx.room.updateMany).not.toHaveBeenCalled();
    expect(eventPublisher.publishConversationClosed).not.toHaveBeenCalled();
    expect(result.changeAmount).toBe(0);
  });

  it("second payment closes", async () => {
    const { tx, prisma, invoice } = setupManualPaymentTx({
      paidAmount: new Prisma.Decimal(200000),
      balanceAmount: new Prisma.Decimal(300000),
    });
    const eventPublisher = { publishConversationClosed: jest.fn() };
    const service = createService(prisma, {}, eventPublisher);
    jest.spyOn(service, "getInvoiceDetail").mockResolvedValue({
      invoice: {
        id: "invoice-1",
        status: InvoiceStatus.PAID,
        balanceAmount: new Prisma.Decimal(0),
      },
    } as never);

    const result = await service.confirmManualPayment(
      "staff-1",
      "frontdesk-role",
      "hotel-1",
      "invoice-1",
      {
        method: PaymentMethod.CASH,
        amount: 300000,
        cashReceived: 300000,
        clientRequestId: "req-final-2",
      },
    );

    expect(tx.payment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        amount: new Prisma.Decimal(300000),
        paidAmount: new Prisma.Decimal(300000),
      }),
    });
    expect(tx.invoice.update).toHaveBeenCalledWith({
      where: { id: invoice.id },
      data: expect.objectContaining({
        status: InvoiceStatus.PAID,
        paidAmount: new Prisma.Decimal(500000),
        balanceAmount: new Prisma.Decimal(0),
      }),
    });
    expect(tx.folio.update).toHaveBeenCalledWith({
      where: { id: invoice.folioId },
      data: expect.objectContaining({ status: FolioStatus.CLOSED }),
    });
    expect(tx.guestStay.updateMany).toHaveBeenCalledWith({
      where: {
        id: invoice.stayId,
        hotelId: "hotel-1",
        status: { not: GuestStayStatus.CHECKED_OUT },
      },
      data: expect.objectContaining({ status: GuestStayStatus.CHECKED_OUT }),
    });
    expect(tx.room.updateMany).toHaveBeenCalledWith({
      where: { id: "room-1", hotelId: "hotel-1", status: RoomStatus.OCCUPIED },
      data: { status: RoomStatus.PROCESSING },
    });
    expect(eventPublisher.publishConversationClosed).toHaveBeenCalledWith({
      hotelId: "hotel-1",
      stayId: "stay-1",
      roomId: "room-1",
    });
    expect(result.changeAmount).toBe(0);
  });

  it("over-tender returns change and applies balance only", async () => {
    const { tx, prisma, invoice } = setupManualPaymentTx({
      balanceAmount: new Prisma.Decimal(300000),
      paidAmount: new Prisma.Decimal(200000),
    });
    const service = createService(prisma);
    jest.spyOn(service, "getInvoiceDetail").mockResolvedValue({
      invoice: {
        id: "invoice-1",
        status: InvoiceStatus.PAID,
        balanceAmount: new Prisma.Decimal(0),
      },
    } as never);

    const result = await service.confirmManualPayment(
      "staff-1",
      "frontdesk-role",
      "hotel-1",
      "invoice-1",
      {
        method: PaymentMethod.CASH,
        amount: 300000,
        cashReceived: 500000,
        clientRequestId: "req-over-1",
      },
    );

    expect(tx.payment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        amount: new Prisma.Decimal(300000),
        paidAmount: new Prisma.Decimal(300000),
      }),
    });
    expect(tx.paymentTransaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        amount: new Prisma.Decimal(300000),
      }),
    });
    expect(tx.invoice.update).toHaveBeenCalledWith({
      where: { id: invoice.id },
      data: expect.objectContaining({
        balanceAmount: new Prisma.Decimal(0),
      }),
    });
    expect(result.changeAmount).toBe(200000);
  });

  it("under-tender accepted as partial", async () => {
    const { tx, prisma, invoice } = setupManualPaymentTx({
      balanceAmount: new Prisma.Decimal(500000),
      paidAmount: new Prisma.Decimal(0),
    });
    const service = createService(prisma);
    jest.spyOn(service, "getInvoiceDetail").mockResolvedValue({
      invoice: {
        id: "invoice-1",
        status: InvoiceStatus.ISSUED,
        balanceAmount: new Prisma.Decimal(400000),
      },
    } as never);

    const result = await service.confirmManualPayment(
      "staff-1",
      "frontdesk-role",
      "hotel-1",
      "invoice-1",
      {
        method: PaymentMethod.CASH,
        amount: 100000,
        cashReceived: 100000,
        clientRequestId: "req-under-1",
      },
    );

    expect(tx.payment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        amount: new Prisma.Decimal(100000),
      }),
    });
    expect(tx.invoice.update).toHaveBeenCalledWith({
      where: { id: invoice.id },
      data: {
        status: InvoiceStatus.ISSUED,
        paidAmount: new Prisma.Decimal(100000),
        balanceAmount: new Prisma.Decimal(400000),
      },
    });
    expect(tx.room.updateMany).not.toHaveBeenCalled();
    expect(result.changeAmount).toBe(0);
  });

  it("duplicate exact clientRequestId no duplicate payment", async () => {
    const existingPayment = {
      id: "payment-existing",
      hotelId: "hotel-1",
      invoiceId: "invoice-1",
      method: PaymentMethod.CASH,
      amount: new Prisma.Decimal(200000),
      status: PaymentStatus.SUCCEEDED,
    };
    const existingTx = {
      id: "tx-existing",
      hotelId: "hotel-1",
      provider: PaymentProvider.MANUAL,
      providerEventId: "counter:req-dup-1",
      amount: new Prisma.Decimal(200000),
      status: PaymentStatus.SUCCEEDED,
      payment: existingPayment,
      invoice: { id: "invoice-1" },
      rawPayloadJson: { cashReceived: 200000, changeAmount: 0 },
    };
    const { tx, prisma } = setupManualPaymentTx();
    tx.paymentTransaction.findFirst = jest.fn().mockResolvedValue(existingTx);
    const service = createService(prisma);
    jest
      .spyOn(service, "getInvoiceDetail")
      .mockResolvedValue({ invoice: { id: "invoice-1" } } as never);

    const result = await service.confirmManualPayment(
      "staff-1",
      "frontdesk-role",
      "hotel-1",
      "invoice-1",
      {
        method: PaymentMethod.CASH,
        amount: 200000,
        cashReceived: 200000,
        clientRequestId: "req-dup-1",
      },
    );

    expect(result.payment).toEqual(existingPayment);
    expect(tx.payment.create).not.toHaveBeenCalled();
    expect(tx.invoice.update).not.toHaveBeenCalled();
  });

  it("conflicting retry rejected", async () => {
    const existingPayment = {
      id: "payment-existing",
      hotelId: "hotel-1",
      invoiceId: "invoice-1",
      method: PaymentMethod.CASH,
      amount: new Prisma.Decimal(200000),
      status: PaymentStatus.SUCCEEDED,
    };
    const existingTx = {
      id: "tx-existing",
      hotelId: "hotel-1",
      provider: PaymentProvider.MANUAL,
      providerEventId: "counter:req-conflict-1",
      amount: new Prisma.Decimal(200000),
      status: PaymentStatus.SUCCEEDED,
      payment: existingPayment,
      invoice: { id: "invoice-1" },
      rawPayloadJson: { cashReceived: 200000, changeAmount: 0 },
    };
    const { tx, prisma } = setupManualPaymentTx();
    tx.paymentTransaction.findFirst = jest.fn().mockResolvedValue(existingTx);
    const service = createService(prisma);

    await expect(
      service.confirmManualPayment("staff-1", "frontdesk-role", "hotel-1", "invoice-1", {
        method: PaymentMethod.CASH,
        amount: 300000,
        clientRequestId: "req-conflict-1",
      }),
    ).rejects.toThrow(new ConflictException("COUNTER_PAYMENT_CONFLICT"));

    await expect(
      service.confirmManualPayment("staff-1", "frontdesk-role", "hotel-1", "invoice-1", {
        method: PaymentMethod.BANK_TRANSFER,
        amount: 200000,
        clientRequestId: "req-conflict-1",
      }),
    ).rejects.toThrow(new ConflictException("COUNTER_PAYMENT_CONFLICT"));

    await expect(
      service.confirmManualPayment("staff-1", "frontdesk-role", "hotel-1", "invoice-1", {
        method: PaymentMethod.CASH,
        amount: 200000,
        cashReceived: 300000,
        clientRequestId: "req-conflict-1",
      }),
    ).rejects.toThrow(new ConflictException("COUNTER_PAYMENT_CONFLICT"));
  });

  it("processPaymentWebhook rejects an unverified webhook before any database side effect", async () => {
    const prisma = {
      paymentTransaction: { findFirst: jest.fn() },
      $transaction: jest.fn(),
    };
    const service = createService(prisma);

    await expect(
      service.processPaymentWebhook(PaymentProvider.MOMO, {
        providerEventId: "event-unverified",
        eventType: "payment.succeeded",
        signatureVerified: false,
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(prisma.paymentTransaction.findFirst).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("processPaymentWebhook rejects non-success provider events before settlement", async () => {
    const prisma = {
      paymentTransaction: { findFirst: jest.fn() },
      $transaction: jest.fn(),
    };
    const service = createService(prisma);

    await expect(
      service.processPaymentWebhook(PaymentProvider.MOMO, {
        providerEventId: "event-failed",
        eventType: "payment.failed",
        signatureVerified: true,
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(prisma.paymentTransaction.findFirst).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("processPaymentWebhook recovers a concurrent duplicate provider event as idempotent", async () => {
    const winningTransaction = { id: "transaction-winner" };
    const duplicateError = new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
      code: "P2002",
      clientVersion: "test",
      meta: { target: ["hotelId", "provider", "providerEventId"] },
    });
    const prisma = {
      paymentTransaction: {
        findFirst: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(winningTransaction),
      },
      $transaction: jest.fn().mockRejectedValue(duplicateError),
    };
    const service = createService(prisma);

    await expect(
      service.processPaymentWebhook(PaymentProvider.MOMO, {
        providerEventId: "event-race",
        eventType: "payment.succeeded",
        signatureVerified: true,
      }),
    ).resolves.toEqual({
      received: true,
      idempotent: true,
      matched: true,
      transaction: winningTransaction,
    });

    expect(prisma.paymentTransaction.findFirst).toHaveBeenNthCalledWith(2, {
      where: { provider: PaymentProvider.MOMO, providerEventId: "event-race" },
      include: { invoice: true, payment: true },
    });
  });

  it("processPaymentWebhook does not swallow unrelated unique constraint errors", async () => {
    const unrelatedDuplicate = new Prisma.PrismaClientKnownRequestError(
      "Unique constraint failed",
      {
        code: "P2002",
        clientVersion: "test",
        meta: { target: ["providerTransactionId"] },
      },
    );
    const prisma = {
      paymentTransaction: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn().mockRejectedValue(unrelatedDuplicate),
    };
    const service = createService(prisma);

    await expect(
      service.processPaymentWebhook(PaymentProvider.MOMO, {
        providerEventId: "event-unrelated-duplicate",
        eventType: "payment.succeeded",
        signatureVerified: true,
      }),
    ).rejects.toBe(unrelatedDuplicate);

    expect(prisma.paymentTransaction.findFirst).toHaveBeenCalledTimes(1);
  });

  it("processPaymentWebhook treats a repeated provider event as idempotent without side effects", async () => {
    const existingTransaction = { id: "transaction-1" };
    const prisma = {
      paymentTransaction: {
        findFirst: jest.fn().mockResolvedValue(existingTransaction),
      },
      $transaction: jest.fn(),
    };
    const service = createService(prisma);

    await expect(
      service.processPaymentWebhook(PaymentProvider.MOMO, {
        providerEventId: "event-1",
        eventType: "payment.succeeded",
        signatureVerified: true,
      }),
    ).resolves.toEqual({
      received: true,
      idempotent: true,
      matched: true,
      transaction: existingTransaction,
    });

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("caps room charges at planned checkout when payment is confirmed late", async () => {
    const tx = {
      folioItem: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: "room-charge-1" }),
      },
    };
    const service = createService({});
    const ensureRoomCharge = Reflect.get(service, "ensureRoomChargeFolioItem") as (
      ...args: unknown[]
    ) => Promise<unknown>;

    await ensureRoomCharge.call(
      service,
      tx,
      {
        id: "folio-1",
        hotelId: "hotel-1",
        stayId: "stay-1",
        roomId: "room-1",
        currency: "VND",
        status: FolioStatus.OPEN,
        hotel: { id: "hotel-1", name: "Hotel" },
        room: { id: "room-1", roomNumber: "101", price: new Prisma.Decimal(100) },
        stay: {
          id: "stay-1",
          checkedInAt: new Date("2026-07-16T10:00:00.000Z"),
          plannedCheckInAt: new Date("2026-07-16T10:00:00.000Z"),
          plannedCheckOutAt: new Date("2026-07-17T10:00:00.000Z"),
          checkedOutAt: new Date("2026-07-17T10:00:00.000Z"),
          nightlyRateSnapshot: new Prisma.Decimal(100),
        },
      },
      "user-1",
    );

    expect(tx.folioItem.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        quantity: 1,
        billingSourceSnapshot: expect.objectContaining({ chargeEnd: "2026-07-17T10:00:00.000Z" }),
      }),
    });
  });

  it("recalculates an existing room charge before invoice issuance", async () => {
    const tx = {
      folioItem: {
        findFirst: jest.fn().mockResolvedValue({ id: "room-charge-existing" }),
        update: jest.fn().mockResolvedValue({ id: "room-charge-existing" }),
      },
    };
    const service = createService({});
    const ensureRoomCharge = Reflect.get(service, "ensureRoomChargeFolioItem") as (
      ...args: unknown[]
    ) => Promise<unknown>;

    await ensureRoomCharge.call(
      service,
      tx,
      {
        id: "folio-1",
        hotelId: "hotel-1",
        stayId: "stay-1",
        roomId: "room-1",
        currency: "VND",
        status: FolioStatus.OPEN,
        hotel: { id: "hotel-1", name: "Hotel" },
        room: { id: "room-1", roomNumber: "101", price: new Prisma.Decimal(100) },
        stay: {
          id: "stay-1",
          checkedInAt: new Date("2026-07-18T09:40:00.000Z"),
          plannedCheckInAt: new Date("2026-07-18T09:40:00.000Z"),
          plannedCheckOutAt: new Date("2026-09-29T05:00:00.000Z"),
          nightlyRateSnapshot: new Prisma.Decimal(100),
        },
      },
      "user-1",
      { isEarlyDeparture: true },
    );

    expect(tx.folioItem.update).toHaveBeenCalledWith({
      where: { id: "room-charge-existing" },
      data: expect.objectContaining({ quantity: 1, totalSnapshot: new Prisma.Decimal(100) }),
    });
  });

  it("refuses to recalculate room charges after the folio stops being open", async () => {
    const service = createService({});
    const ensureRoomCharge = Reflect.get(service, "ensureRoomChargeFolioItem") as (
      ...args: unknown[]
    ) => Promise<unknown>;

    await expect(
      ensureRoomCharge.call(
        service,
        { folioItem: { findFirst: jest.fn() } },
        { status: FolioStatus.CHECKOUT_PENDING },
        "user-1",
      ),
    ).rejects.toThrow("ROOM_CHARGE_RECALCULATION_REQUIRES_OPEN_FOLIO");
  });

  it("adds a surcharge (ADJUSTMENT) item to an open folio and updates folio totals", async () => {
    const tx = {
      folio: {
        findFirst: jest.fn().mockResolvedValue({
          id: "folio-1",
          hotelId: "hotel-1",
          stayId: "stay-1",
          status: FolioStatus.OPEN,
          currency: "VND",
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      folioItem: {
        create: jest.fn().mockResolvedValue({
          id: "item-adj-1",
          itemType: "ADJUSTMENT",
          totalSnapshot: new Prisma.Decimal(50000),
        }),
        findMany: jest.fn().mockResolvedValue([
          {
            subtotalSnapshot: new Prisma.Decimal(100000),
            taxAmountSnapshot: new Prisma.Decimal(0),
            discountAmountSnapshot: new Prisma.Decimal(0),
            totalSnapshot: new Prisma.Decimal(100000),
          },
          {
            subtotalSnapshot: new Prisma.Decimal(50000),
            taxAmountSnapshot: new Prisma.Decimal(0),
            discountAmountSnapshot: new Prisma.Decimal(0),
            totalSnapshot: new Prisma.Decimal(50000),
          },
        ]),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback: (tx: any) => Promise<unknown>) => callback(tx)),
    };
    const service = createService(prisma);

    const result = await service.addFolioItem("user-1", "role-1", "hotel-1", "folio-1", {
      itemType: "ADJUSTMENT",
      name: "Phụ thu Check-out muộn",
      amount: 50000,
    });

    expect(tx.folioItem.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        hotelId: "hotel-1",
        folioId: "folio-1",
        itemType: "ADJUSTMENT",
        nameSnapshot: "Phụ thu Check-out muộn",
        subtotalSnapshot: new Prisma.Decimal(50000),
        totalSnapshot: new Prisma.Decimal(50000),
      }),
    });
    expect(tx.folio.update).toHaveBeenCalledWith({
      where: { id: "folio-1" },
      data: expect.objectContaining({
        subtotalAmount: new Prisma.Decimal(150000),
        totalAmount: new Prisma.Decimal(150000),
      }),
    });
    expect(result).toEqual(expect.objectContaining({ id: "item-adj-1" }));
  });

  it("adds a DISCOUNT item to an open folio and updates folio totals", async () => {
    const tx = {
      folio: {
        findFirst: jest.fn().mockResolvedValue({
          id: "folio-1",
          hotelId: "hotel-1",
          stayId: "stay-1",
          status: FolioStatus.OPEN,
          currency: "VND",
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      folioItem: {
        create: jest.fn().mockResolvedValue({
          id: "item-disc-1",
          itemType: "DISCOUNT",
          discountAmountSnapshot: new Prisma.Decimal(20000),
          totalSnapshot: new Prisma.Decimal(-20000),
        }),
        findMany: jest.fn().mockResolvedValue([
          {
            subtotalSnapshot: new Prisma.Decimal(100000),
            taxAmountSnapshot: new Prisma.Decimal(0),
            discountAmountSnapshot: new Prisma.Decimal(0),
            totalSnapshot: new Prisma.Decimal(100000),
          },
          {
            subtotalSnapshot: new Prisma.Decimal(0),
            taxAmountSnapshot: new Prisma.Decimal(0),
            discountAmountSnapshot: new Prisma.Decimal(20000),
            totalSnapshot: new Prisma.Decimal(-20000),
          },
        ]),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback: (tx: any) => Promise<unknown>) => callback(tx)),
    };
    const service = createService(prisma);

    const result = await service.addFolioItem("user-1", "role-1", "hotel-1", "folio-1", {
      itemType: "DISCOUNT",
      name: "Giảm giá 20k Khách thân thiết",
      amount: 20000,
    });

    expect(tx.folioItem.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        itemType: "DISCOUNT",
        discountAmountSnapshot: new Prisma.Decimal(20000),
        totalSnapshot: new Prisma.Decimal(-20000),
      }),
    });
    expect(tx.folio.update).toHaveBeenCalledWith({
      where: { id: "folio-1" },
      data: expect.objectContaining({
        discountAmount: new Prisma.Decimal(20000),
        totalAmount: new Prisma.Decimal(80000),
      }),
    });
    expect(result).toEqual(expect.objectContaining({ id: "item-disc-1" }));
  });

  it("voids a folio item and recalculates folio totals", async () => {
    const tx = {
      folio: {
        findFirst: jest.fn().mockResolvedValue({
          id: "folio-1",
          hotelId: "hotel-1",
          status: FolioStatus.OPEN,
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      folioItem: {
        findFirst: jest.fn().mockResolvedValue({
          id: "item-1",
          folioId: "folio-1",
          hotelId: "hotel-1",
          voidedAt: null,
        }),
        update: jest.fn().mockResolvedValue({ id: "item-1", voidedAt: new Date() }),
        findMany: jest.fn().mockResolvedValue([
          {
            subtotalSnapshot: new Prisma.Decimal(100000),
            taxAmountSnapshot: new Prisma.Decimal(0),
            discountAmountSnapshot: new Prisma.Decimal(0),
            totalSnapshot: new Prisma.Decimal(100000),
          },
        ]),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback: (tx: any) => Promise<unknown>) => callback(tx)),
    };
    const service = createService(prisma);

    const result = await service.voidFolioItem(
      "user-1",
      "role-1",
      "hotel-1",
      "folio-1",
      "item-1",
      "Nhập nhầm",
    );

    expect(tx.folioItem.update).toHaveBeenCalledWith({
      where: { id: "item-1" },
      data: expect.objectContaining({
        voidedByUserId: "user-1",
        voidReason: "Nhập nhầm",
      }),
    });
    expect(result).toEqual({ success: true });
  });

  it("maps serviceSource and partnerName correctly in getInvoiceDetail", async () => {
    const mockInvoiceDetail = {
      invoice: {
        id: "inv-1",
        invoiceNumber: "INV-001",
        status: InvoiceStatus.ISSUED,
        currency: "VND",
        issuedAt: new Date("2026-08-13T00:00:00.000Z"),
        subtotalAmount: new Prisma.Decimal(300000),
        taxAmount: new Prisma.Decimal(0),
        discountAmount: new Prisma.Decimal(0),
        totalAmount: new Prisma.Decimal(300000),
        paidAmount: new Prisma.Decimal(0),
        balanceAmount: new Prisma.Decimal(300000),
        folio: { id: "folio-1", folioNumber: "FOL-001", status: FolioStatus.OPEN },
        stay: {
          id: "stay-1",
          guestDisplayName: "Nguyen Van A",
          room: { roomNumber: "101" },
          plannedCheckInAt: new Date(),
          plannedCheckOutAt: new Date(),
        },
      },
      items: [
        {
          id: "item-hotel",
          itemType: "ROOM_CHARGE",
          sourceType: "ROOM",
          nameSnapshot: "Tiền phòng",
          quantity: 1,
          unitPriceSnapshot: new Prisma.Decimal(200000),
          subtotalSnapshot: new Prisma.Decimal(200000),
          taxAmountSnapshot: new Prisma.Decimal(0),
          discountAmountSnapshot: new Prisma.Decimal(0),
          totalSnapshot: new Prisma.Decimal(200000),
          postedAt: new Date(),
          billingSourceSnapshot: {},
        },
        {
          id: "item-external",
          itemType: "SERVICE",
          sourceType: "SYSTEM",
          nameSnapshot: "Tour Sapa",
          quantity: 1,
          unitPriceSnapshot: new Prisma.Decimal(100000),
          subtotalSnapshot: new Prisma.Decimal(100000),
          taxAmountSnapshot: new Prisma.Decimal(0),
          discountAmountSnapshot: new Prisma.Decimal(0),
          totalSnapshot: new Prisma.Decimal(100000),
          postedAt: new Date(),
          billingSourceSnapshot: {
            serviceSource: "EXTERNAL",
            partnerName: "Công ty du lịch Sapa",
            marketplaceOrderId: "ord-1",
          },
        },
      ],
      payments: [],
    };

    const billingRepo = {
      findInvoiceDetail: jest.fn().mockResolvedValue(mockInvoiceDetail),
    };
    const hotelAccess = {
      assertHotelAccess: jest.fn().mockResolvedValue(undefined),
    };

    const service = createService({}, billingRepo, hotelAccess);
    const detail = await service.getInvoiceDetail("user-1", "role-1", "hotel-1", "inv-1");

    expect(detail.items).toHaveLength(2);
    expect(detail.items[0]).toMatchObject({
      id: "item-hotel",
      serviceSource: "HOTEL",
      partnerName: undefined,
    });
    expect(detail.items[1]).toMatchObject({
      id: "item-external",
      serviceSource: "EXTERNAL",
      partnerName: "Công ty du lịch Sapa",
    });
  });

  it("retains service classification and calculates totals matching acceptance criteria (Benchmark Test)", async () => {
    const benchmarkInvoice = {
      invoice: {
        id: "inv-benchmark",
        invoiceNumber: "INV-2026-001",
        status: InvoiceStatus.ISSUED,
        currency: "VND",
        issuedAt: new Date("2026-08-13T09:00:00.000Z"),
        subtotalAmount: new Prisma.Decimal(2001100),
        taxAmount: new Prisma.Decimal(0),
        discountAmount: new Prisma.Decimal(0),
        totalAmount: new Prisma.Decimal(2001100),
        paidAmount: new Prisma.Decimal(0),
        balanceAmount: new Prisma.Decimal(2001100),
        folio: { id: "folio-bm", folioNumber: "FOL-200", status: FolioStatus.CHECKOUT_PENDING },
        stay: {
          id: "stay-200",
          guestDisplayName: "Guest 200",
          room: { roomNumber: "200" },
          plannedCheckInAt: new Date(),
          plannedCheckOutAt: new Date(),
        },
      },
      items: [
        {
          id: "item-room-1",
          itemType: "ROOM_CHARGE",
          sourceType: "STAY",
          nameSnapshot: "Room charge - 200",
          quantity: 1,
          unitPriceSnapshot: new Prisma.Decimal(1000000),
          subtotalSnapshot: new Prisma.Decimal(1000000),
          taxAmountSnapshot: new Prisma.Decimal(0),
          discountAmountSnapshot: new Prisma.Decimal(0),
          totalSnapshot: new Prisma.Decimal(1000000),
          postedAt: new Date(),
          billingSourceSnapshot: { roomNumber: "200" },
        },
        {
          id: "item-room-2",
          itemType: "ROOM_CHARGE",
          sourceType: "STAY",
          nameSnapshot: "Room charge - 200",
          quantity: 1,
          unitPriceSnapshot: new Prisma.Decimal(1000000),
          subtotalSnapshot: new Prisma.Decimal(1000000),
          taxAmountSnapshot: new Prisma.Decimal(0),
          discountAmountSnapshot: new Prisma.Decimal(0),
          totalSnapshot: new Prisma.Decimal(1000000),
          postedAt: new Date(),
          billingSourceSnapshot: { roomNumber: "200" },
        },
        {
          id: "item-massage-60",
          itemType: "SERVICE",
          sourceType: "GUEST_REQUEST",
          nameSnapshot: "Massage 60 minutes",
          quantity: 1,
          unitPriceSnapshot: new Prisma.Decimal(450),
          subtotalSnapshot: new Prisma.Decimal(450),
          taxAmountSnapshot: new Prisma.Decimal(0),
          discountAmountSnapshot: new Prisma.Decimal(0),
          totalSnapshot: new Prisma.Decimal(450),
          postedAt: new Date(),
          billingSourceSnapshot: { categoryName: "Spa & Massage", serviceSource: "EXTERNAL" },
        },
        {
          id: "item-massage-90",
          itemType: "SERVICE",
          sourceType: "GUEST_REQUEST",
          nameSnapshot: "Massage 90 minutes",
          quantity: 1,
          unitPriceSnapshot: new Prisma.Decimal(650),
          subtotalSnapshot: new Prisma.Decimal(650),
          taxAmountSnapshot: new Prisma.Decimal(0),
          discountAmountSnapshot: new Prisma.Decimal(0),
          totalSnapshot: new Prisma.Decimal(650),
          postedAt: new Date(),
          billingSourceSnapshot: { categoryName: "Spa & Massage", serviceSource: "EXTERNAL" },
        },
        {
          id: "item-towel-free",
          itemType: "SERVICE",
          sourceType: "GUEST_REQUEST",
          nameSnapshot: "Extra towel",
          quantity: 1,
          unitPriceSnapshot: new Prisma.Decimal(0),
          subtotalSnapshot: new Prisma.Decimal(0),
          taxAmountSnapshot: new Prisma.Decimal(0),
          discountAmountSnapshot: new Prisma.Decimal(0),
          totalSnapshot: new Prisma.Decimal(0),
          postedAt: new Date(),
          billingSourceSnapshot: { categoryName: "Housekeeping", serviceSource: "HOTEL" },
        },
      ],
      payments: [],
    };

    const billingRepo = { findInvoiceDetail: jest.fn().mockResolvedValue(benchmarkInvoice) };
    const hotelAccess = { assertHotelAccess: jest.fn().mockResolvedValue(undefined) };

    const service = createService({}, billingRepo, hotelAccess);
    const detail = await service.getInvoiceDetail("user-1", "role-1", "hotel-1", "inv-benchmark");

    expect(detail.items).toHaveLength(5);
    expect(detail.items[0]).toMatchObject({
      name: "Room charge - 200",
      serviceSource: "HOTEL",
      type: "ROOM_CHARGE",
    });
    expect(detail.items[1]).toMatchObject({
      name: "Room charge - 200",
      serviceSource: "HOTEL",
      type: "ROOM_CHARGE",
    });
    expect(detail.items[2]).toMatchObject({
      name: "Massage 60 minutes",
      serviceSource: "EXTERNAL",
      type: "SERVICE",
    });
    expect(detail.items[3]).toMatchObject({
      name: "Massage 90 minutes",
      serviceSource: "EXTERNAL",
      type: "SERVICE",
    });
    expect(detail.items[4]).toMatchObject({
      name: "Extra towel",
      serviceSource: "HOTEL",
      type: "SERVICE",
    });

    const hotelTotal = detail.items
      .filter((i) => i.serviceSource === "HOTEL")
      .reduce((sum, i) => sum + Number(i.total), 0);

    const externalTotal = detail.items
      .filter((i) => i.serviceSource === "EXTERNAL")
      .reduce((sum, i) => sum + Number(i.total), 0);

    expect(hotelTotal).toBe(2000000);
    expect(externalTotal).toBe(1100);
    expect(hotelTotal + externalTotal).toBe(2001100);
    expect(Number(detail.invoice.totalAmount)).toBe(2001100);
  });

  it("getFolioSummary performs no create or update in the database (query purity)", async () => {
    const prisma = {
      folio: {
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      folioItem: {
        create: jest.fn(),
        update: jest.fn(),
      },
      guestRequest: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const repository = {
      getFolioSummary: jest.fn().mockResolvedValue({
        latestItemPostedAt: null,
        grouped: [],
        folio: {
          id: "folio-pure",
          hotelId: "hotel-1",
          stayId: "stay-1",
          folioNumber: "FOL-PURE",
          status: FolioStatus.OPEN,
          currency: "VND",
          subtotalAmount: new Prisma.Decimal(500000),
          taxAmount: new Prisma.Decimal(0),
          discountAmount: new Prisma.Decimal(0),
          totalAmount: new Prisma.Decimal(500000),
          updatedAt: new Date("2026-07-18T00:00:00.000Z"),
        },
      }),
    };
    const service = createService(prisma, repository);

    const summary = await service.getFolioSummary("user-1", "active-role", "hotel-1", "folio-pure");

    expect(summary).toBeDefined();
    expect(summary.total).toEqual(new Prisma.Decimal(500000));
    expect(repository.getFolioSummary).toHaveBeenCalledWith("hotel-1", "folio-pure");
    expect(prisma.folio.findFirst).not.toHaveBeenCalled();
    expect(prisma.folio.update).not.toHaveBeenCalled();
    expect(prisma.folioItem.create).not.toHaveBeenCalled();
    expect(prisma.folioItem.update).not.toHaveBeenCalled();
  });

  it("getFolioSummary computes estimated room charge for OPEN folio with room rate and stay dates", async () => {
    const prisma = {
      guestRequest: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const repository = {
      getFolioSummary: jest.fn().mockResolvedValue({
        latestItemPostedAt: null,
        grouped: [],
        folio: {
          id: "folio-open-1",
          hotelId: "hotel-1",
          stayId: "stay-1",
          folioNumber: "FOL-OPEN-1",
          status: FolioStatus.OPEN,
          currency: "VND",
          subtotalAmount: new Prisma.Decimal(0),
          taxAmount: new Prisma.Decimal(0),
          discountAmount: new Prisma.Decimal(0),
          totalAmount: new Prisma.Decimal(0),
          updatedAt: new Date("2026-07-18T00:00:00.000Z"),
          room: { id: "room-501", roomNumber: "501", price: new Prisma.Decimal(600000) },
          stay: {
            id: "stay-1",
            checkedInAt: new Date("2026-07-17T14:00:00.000Z"),
            plannedCheckInAt: new Date("2026-07-17T14:00:00.000Z"),
            plannedCheckOutAt: new Date("2026-07-18T12:00:00.000Z"),
            baseNightlyRateSnapshot: new Prisma.Decimal(800000),
            nightlyRateSnapshot: new Prisma.Decimal(600000),
          },
        },
      }),
    };
    const service = createService(prisma, repository);
    const summary = await service.getFolioSummary(
      "user-1",
      "active-role",
      "hotel-1",
      "folio-open-1",
    );

    expect(summary).toBeDefined();
    expect(summary.estimatedRoomCharge).toBeDefined();
    expect(summary.estimatedRoomCharge?.nights).toBe(1);
    expect(summary.estimatedRoomCharge?.nightlyRate).toEqual(new Prisma.Decimal(600000));
    expect(summary.estimatedRoomCharge?.subtotal).toEqual(new Prisma.Decimal(600000));
    expect(summary.roomRateComparison).toEqual({
      direction: "DECREASE",
      baseNightlyRate: new Prisma.Decimal(800000),
      appliedNightlyRate: new Prisma.Decimal(600000),
      nightlyDifference: new Prisma.Decimal(-200000),
      baseSubtotal: new Prisma.Decimal(800000),
      appliedSubtotal: new Prisma.Decimal(600000),
      totalDifference: new Prisma.Decimal(-200000),
    });
    expect(summary.subtotal).toEqual(new Prisma.Decimal(600000));
    expect(summary.total).toEqual(new Prisma.Decimal(600000));
  });

  it("requires hotel.billing.checkout permission for issueInvoice and confirmManualPayment", () => {
    const issueInvoicePermission = Reflect.getMetadata(
      REQUIRED_PERMISSION_KEY,
      FolioController.prototype.issueInvoice,
    );
    const confirmManualPaymentPermission = Reflect.getMetadata(
      REQUIRED_PERMISSION_KEY,
      PaymentController.prototype.confirmManualPayment,
    );

    expect(issueInvoicePermission).toBe("hotel.billing.checkout");
    expect(confirmManualPaymentPermission).toBe("hotel.billing.checkout");
  });

  it("BillingService calculateEstimatedRoomCharge compares the applied rate with its base snapshot", () => {
    const service = createService({});
    const charge = service.calculateEstimatedRoomCharge({
      room: { roomNumber: "101", price: new Prisma.Decimal(2000000) },
      stay: {
        checkedInAt: new Date("2026-07-17T14:00:00.000Z"),
        plannedCheckOutAt: new Date("2026-07-18T12:00:00.000Z"),
        baseNightlyRateSnapshot: new Prisma.Decimal(800000),
        nightlyRateSnapshot: new Prisma.Decimal(650000),
      },
    });

    expect(charge.nightlyRate).toEqual(new Prisma.Decimal(650000));
    expect(charge.subtotal).toEqual(new Prisma.Decimal(650000));
    expect(charge.rateComparison).toEqual({
      direction: "DECREASE",
      baseNightlyRate: new Prisma.Decimal(800000),
      appliedNightlyRate: new Prisma.Decimal(650000),
      nightlyDifference: new Prisma.Decimal(-150000),
      baseSubtotal: new Prisma.Decimal(800000),
      appliedSubtotal: new Prisma.Decimal(650000),
      totalDifference: new Prisma.Decimal(-150000),
    });
  });

  it("BillingService calculateEstimatedRoomCharge ensures room-price edits cannot alter stay charge when stay snapshot exists", () => {
    const service = createService({});
    // Even if room price changes to 2,000,000, stay locked snapshot remains 650,000
    const charge = service.calculateEstimatedRoomCharge({
      room: { roomNumber: "101", price: new Prisma.Decimal(2000000) },
      stay: {
        checkedInAt: new Date("2026-07-17T14:00:00.000Z"),
        plannedCheckOutAt: new Date("2026-07-18T12:00:00.000Z"),
        nightlyRateSnapshot: new Prisma.Decimal(650000),
      },
    });

    expect(charge.nightlyRate).toEqual(new Prisma.Decimal(650000));
    expect(charge.subtotal).toEqual(new Prisma.Decimal(650000));
  });

  it("BillingService calculateEstimatedRoomCharge treats 0 as free stay (subtotal 0) and rejects missing rate snapshot (H3)", () => {
    const service = createService({});
    // 0 is free stay
    const freeCharge = service.calculateEstimatedRoomCharge({
      room: { roomNumber: "101", price: new Prisma.Decimal(800000) },
      stay: {
        checkedInAt: new Date("2026-07-17T14:00:00.000Z"),
        plannedCheckOutAt: new Date("2026-07-18T12:00:00.000Z"),
        nightlyRateSnapshot: new Prisma.Decimal(0),
      },
    });
    expect(freeCharge.nightlyRate).toEqual(new Prisma.Decimal(0));
    expect(freeCharge.subtotal).toEqual(new Prisma.Decimal(0));

    // null rejects instead of falling back to room price (H3)
    expect(() =>
      service.calculateEstimatedRoomCharge({
        room: { roomNumber: "101", price: new Prisma.Decimal(750000) },
        stay: {
          checkedInAt: new Date("2026-07-17T14:00:00.000Z"),
          plannedCheckOutAt: new Date("2026-07-18T12:00:00.000Z"),
          nightlyRateSnapshot: null,
        },
      }),
    ).toThrow(ConflictException);

    // null stay snapshot and null room price rejects instead of fallback 500,000 (H3)
    expect(() =>
      service.calculateEstimatedRoomCharge({
        room: { roomNumber: "101", price: null },
        stay: {
          checkedInAt: new Date("2026-07-17T14:00:00.000Z"),
          plannedCheckOutAt: new Date("2026-07-18T12:00:00.000Z"),
          nightlyRateSnapshot: null,
        },
      }),
    ).toThrow(ConflictException);
  });

  it("calculateEstimatedRoomCharge prevents phantom night overcharging on early check-in (AUDIT-BILLING-001)", () => {
    const service = createService({});
    // Checked in early at 11:30 AM (2.5h early), checkout at 11:45 AM next day (15m late) -> total 24h15m = 24.25h
    const charge = service.calculateEstimatedRoomCharge({
      room: { roomNumber: "101", price: new Prisma.Decimal(500000) },
      stay: {
        checkedInAt: new Date("2026-10-20T11:30:00.000Z"),
        plannedCheckOutAt: new Date("2026-10-21T11:45:00.000Z"),
        nightlyRateSnapshot: new Prisma.Decimal(500000),
      },
    });
    // Must remain 1 night, NOT inflated to 2 nights
    expect(charge.nights).toBe(1);
    expect(charge.subtotal).toEqual(new Prisma.Decimal(500000));
  });

  it("calculateEstimatedRoomCharge calculates plannedNights and plannedSubtotal for multi-night stays (AUDIT-BILLING-002)", () => {
    const service = createService({});
    // 5-night stay from Oct 20 14:00 to Oct 25 12:00
    const charge = service.calculateEstimatedRoomCharge({
      room: { roomNumber: "101", price: new Prisma.Decimal(600000) },
      stay: {
        plannedCheckInAt: new Date("2026-10-20T14:00:00.000Z"),
        plannedCheckOutAt: new Date("2026-10-25T12:00:00.000Z"),
        checkedInAt: new Date("2026-10-20T14:00:00.000Z"),
        nightlyRateSnapshot: new Prisma.Decimal(600000),
      },
    });
    expect(charge.plannedNights).toBe(5);
    expect(charge.plannedSubtotal).toEqual(new Prisma.Decimal(3000000));
  });

  it("H1: calculateEstimatedRoomCharge uses committed nights by default and explicit early departure intent for shortening", () => {
    const service = createService({});
    jest.useFakeTimers().setSystemTime(new Date("2026-10-21T10:00:00.000Z"));

    const defaultCharge = service.calculateEstimatedRoomCharge({
      room: { roomNumber: "101", price: new Prisma.Decimal(500000) },
      stay: {
        plannedCheckInAt: new Date("2026-10-20T14:00:00.000Z"),
        plannedCheckOutAt: new Date("2026-10-25T12:00:00.000Z"),
        checkedInAt: new Date("2026-10-20T14:00:00.000Z"),
        nightlyRateSnapshot: new Prisma.Decimal(500000),
      },
    });
    expect(defaultCharge.nights).toBe(5);
    expect(defaultCharge.subtotal).toEqual(new Prisma.Decimal(2500000));

    const earlyCharge = service.calculateEstimatedRoomCharge(
      {
        room: { roomNumber: "101", price: new Prisma.Decimal(500000) },
        stay: {
          plannedCheckInAt: new Date("2026-10-20T14:00:00.000Z"),
          plannedCheckOutAt: new Date("2026-10-25T12:00:00.000Z"),
          checkedInAt: new Date("2026-10-20T14:00:00.000Z"),
          nightlyRateSnapshot: new Prisma.Decimal(500000),
        },
      },
      { isEarlyDeparture: true },
    );
    expect(earlyCharge.nights).toBe(1);
    expect(earlyCharge.subtotal).toEqual(new Prisma.Decimal(500000));
  });

  it("F3: calculateEstimatedRoomCharge preserves agreed dated nightly prices (500k + 700k = 1.2M)", () => {
    const service = createService({});
    const charge = service.calculateEstimatedRoomCharge({
      room: { roomNumber: "101", price: new Prisma.Decimal(600000) },
      stay: {
        plannedCheckInAt: new Date("2026-10-21T14:00:00.000Z"),
        plannedCheckOutAt: new Date("2026-10-23T12:00:00.000Z"),
        checkedInAt: new Date("2026-10-21T14:00:00.000Z"),
        nightlyRateSnapshot: new Prisma.Decimal(500000),
        roomNightChargeLines: [
          { serviceDate: new Date("2026-10-21T00:00:00.000Z"), totalSnapshot: 500000 },
          { serviceDate: new Date("2026-10-22T00:00:00.000Z"), totalSnapshot: 700000 },
        ],
      },
    });

    expect(charge.nights).toBe(2);
    expect(charge.plannedNights).toBe(2);
    expect(charge.subtotal).toEqual(new Prisma.Decimal(1200000));
    expect(charge.plannedSubtotal).toEqual(new Prisma.Decimal(1200000));
  });

  it("F3: calculateEstimatedRoomCharge on early checkout after night 1 charges exact first night 500k (not flat 600k average)", () => {
    const service = createService({});
    jest.useFakeTimers().setSystemTime(new Date("2026-10-22T10:00:00.000Z"));

    const earlyCharge = service.calculateEstimatedRoomCharge(
      {
        room: { roomNumber: "101", price: new Prisma.Decimal(600000) },
        stay: {
          plannedCheckInAt: new Date("2026-10-21T14:00:00.000Z"),
          plannedCheckOutAt: new Date("2026-10-23T12:00:00.000Z"),
          checkedInAt: new Date("2026-10-21T14:00:00.000Z"),
          nightlyRateSnapshot: new Prisma.Decimal(500000),
          roomNightChargeLines: [
            { serviceDate: new Date("2026-10-21T00:00:00.000Z"), totalSnapshot: 500000 },
            { serviceDate: new Date("2026-10-22T00:00:00.000Z"), totalSnapshot: 700000 },
          ],
        },
      },
      { isEarlyDeparture: true },
    );

    expect(earlyCharge.nights).toBe(1);
    expect(earlyCharge.subtotal).toEqual(new Prisma.Decimal(500000));
    expect(earlyCharge.plannedSubtotal).toEqual(new Prisma.Decimal(1200000));
  });

  it("F3: calculateEstimatedRoomCharge on extension falls back to flat nightlyRateSnapshot for unscheduled dates", () => {
    const service = createService({});
    jest.useFakeTimers().setSystemTime(new Date("2026-10-24T10:00:00.000Z"));

    const extensionCharge = service.calculateEstimatedRoomCharge({
      room: { roomNumber: "101", price: new Prisma.Decimal(600000) },
      stay: {
        plannedCheckInAt: new Date("2026-10-21T14:00:00.000Z"),
        plannedCheckOutAt: new Date("2026-10-23T12:00:00.000Z"),
        checkedInAt: new Date("2026-10-21T14:00:00.000Z"),
        nightlyRateSnapshot: new Prisma.Decimal(500000),
        roomNightChargeLines: [
          { serviceDate: new Date("2026-10-21T00:00:00.000Z"), totalSnapshot: 500000 },
          { serviceDate: new Date("2026-10-22T00:00:00.000Z"), totalSnapshot: 700000 },
        ],
      },
    });

    expect(extensionCharge.nights).toBe(3);
    expect(extensionCharge.plannedNights).toBe(2);
    expect(extensionCharge.subtotal).toEqual(new Prisma.Decimal(1700000));
    expect(extensionCharge.plannedSubtotal).toEqual(new Prisma.Decimal(1200000));
  });

  it("F3: calculateEstimatedRoomCharge handles sparse second-night override (500k flat + 700k override = 1.2M)", () => {
    const service = createService({});
    const charge = service.calculateEstimatedRoomCharge({
      stay: {
        plannedCheckInAt: new Date("2026-10-21T14:00:00.000Z"),
        plannedCheckOutAt: new Date("2026-10-23T12:00:00.000Z"),
        nightlyRateSnapshot: new Prisma.Decimal(500000),
        roomNightChargeLines: [
          // Sparse: only night 2 has a chargeLine
          { serviceDate: new Date("2026-10-22T00:00:00.000Z"), totalSnapshot: 700000 },
        ],
      },
    });

    expect(charge.nights).toBe(2);
    expect(charge.subtotal).toEqual(new Prisma.Decimal(1200000));
  });

  it("F3: calculateEstimatedRoomCharge allows complete dated schedule when flat snapshot is null", () => {
    const service = createService({});
    const charge = service.calculateEstimatedRoomCharge({
      stay: {
        plannedCheckInAt: new Date("2026-10-21T14:00:00.000Z"),
        plannedCheckOutAt: new Date("2026-10-23T12:00:00.000Z"),
        nightlyRateSnapshot: null,
        roomNightChargeLines: [
          { serviceDate: new Date("2026-10-21T00:00:00.000Z"), totalSnapshot: 500000 },
          { serviceDate: new Date("2026-10-22T00:00:00.000Z"), totalSnapshot: 700000 },
        ],
      },
    });

    expect(charge.nights).toBe(2);
    expect(charge.subtotal).toEqual(new Prisma.Decimal(1200000));
  });

  it("F3: calculateEstimatedRoomCharge rejects incomplete dated schedule when flat snapshot is null", () => {
    const service = createService({});
    expect(() =>
      service.calculateEstimatedRoomCharge({
        stay: {
          plannedCheckInAt: new Date("2026-10-21T14:00:00.000Z"),
          plannedCheckOutAt: new Date("2026-10-23T12:00:00.000Z"),
          nightlyRateSnapshot: null,
          roomNightChargeLines: [
            // Only night 2 is dated, night 1 has no fallback
            { serviceDate: new Date("2026-10-22T00:00:00.000Z"), totalSnapshot: 700000 },
          ],
        },
      }),
    ).toThrow(ConflictException);
  });

  it.each([true, false])(
    "F3: early departure after late check-in uses occupied dates (dated schedule: %s)",
    (dated) => {
      const charge = createService({}).calculateEstimatedRoomCharge(
        {
          room: { roomNumber: "101" },
          stay: {
            plannedCheckInAt: new Date("2026-10-21T07:00:00.000Z"),
            plannedCheckOutAt: new Date("2026-10-24T05:00:00.000Z"),
            checkedInAt: new Date("2026-10-22T07:00:00.000Z"),
            checkedOutAt: new Date("2026-10-23T05:00:00.000Z"),
            nightlyRateSnapshot: new Prisma.Decimal(500000),
            reservation: {
              chargeLines: [500000, 700000, 900000].map((rate, index) => ({
                lineType: "ROOM_NIGHT",
                serviceDate: dated ? new Date(`2026-10-${21 + index}T07:00:00.000Z`) : null,
                totalSnapshot: rate,
              })),
            },
          },
        },
        { isEarlyDeparture: true },
      );

      expect(charge.nights).toBe(1);
      expect(charge.subtotal).toEqual(new Prisma.Decimal(700000));
      expect(charge.plannedSubtotal).toEqual(new Prisma.Decimal(2100000));
    },
  );

  it("F3 seam: issueInvoice uses repository-loaded dated chargeLines to compute correct folio and invoice total (1.2M)", async () => {
    const createdItems: any[] = [];
    const tx = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([]),
      folio: {
        findFirst: jest.fn().mockResolvedValue({
          id: "folio-1",
          hotelId: "hotel-1",
          stayId: "stay-1",
          roomId: "room-1",
          folioNumber: "FOL-001",
          status: FolioStatus.OPEN,
          currency: "VND",
          openedAt: new Date("2026-10-21T14:00:00.000Z"),
          subtotalAmount: new Prisma.Decimal(0),
          taxAmount: new Prisma.Decimal(0),
          discountAmount: new Prisma.Decimal(0),
          totalAmount: new Prisma.Decimal(0),
          updatedAt: new Date("2026-10-21T14:00:00.000Z"),
          hotel: { id: "hotel-1", name: "Hotel" },
          room: { id: "room-1", roomNumber: "101", price: new Prisma.Decimal(600000) },
          stay: {
            id: "stay-1",
            reservationId: "res-1",
            plannedCheckInAt: new Date("2026-10-21T14:00:00.000Z"),
            plannedCheckOutAt: new Date("2026-10-23T12:00:00.000Z"),
            checkedInAt: new Date("2026-10-21T14:00:00.000Z"),
            nightlyRateSnapshot: new Prisma.Decimal(500000),
            reservation: {
              chargeLines: [
                {
                  id: "rcl-1",
                  lineType: "ROOM_NIGHT",
                  serviceDate: new Date("2026-10-21T00:00:00.000Z"),
                  unitPriceSnapshot: new Prisma.Decimal(500000),
                  totalSnapshot: new Prisma.Decimal(500000),
                },
                {
                  id: "rcl-2",
                  lineType: "ROOM_NIGHT",
                  serviceDate: new Date("2026-10-22T00:00:00.000Z"),
                  unitPriceSnapshot: new Prisma.Decimal(700000),
                  totalSnapshot: new Prisma.Decimal(700000),
                },
              ],
            },
          },
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      invoice: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest
          .fn()
          .mockImplementation(({ data }) => Promise.resolve({ id: "invoice-1", ...data })),
      },
      folioItem: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation((payload) => {
          const item = { id: "room-charge-1", ...payload.data };
          createdItems.push(item);
          return Promise.resolve(item);
        }),
        findMany: jest.fn().mockImplementation(() => Promise.resolve(createdItems)),
      },
      reservationChargeLine: {
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
      guestStay: { update: jest.fn() },
      room: { update: jest.fn() },
      roomQRCode: { updateMany: jest.fn() },
    };
    const prisma = {
      invoice: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((callback: (tx: any) => Promise<unknown>) => callback(tx)),
    };
    const repository = {
      getFolioSummary: jest.fn().mockResolvedValue({
        latestItemPostedAt: null,
        grouped: [],
        folio: {
          id: "folio-1",
          hotelId: "hotel-1",
          stayId: "stay-1",
          folioNumber: "FOL-001",
          status: FolioStatus.OPEN,
          currency: "VND",
          subtotalAmount: new Prisma.Decimal(0),
          taxAmount: new Prisma.Decimal(0),
          discountAmount: new Prisma.Decimal(0),
          totalAmount: new Prisma.Decimal(0),
          updatedAt: new Date("2026-10-21T14:00:00.000Z"),
          room: { id: "room-1", roomNumber: "101", price: new Prisma.Decimal(600000) },
          stay: {
            id: "stay-1",
            reservationId: "res-1",
            plannedCheckInAt: new Date("2026-10-21T14:00:00.000Z"),
            plannedCheckOutAt: new Date("2026-10-23T12:00:00.000Z"),
            checkedInAt: new Date("2026-10-21T14:00:00.000Z"),
            nightlyRateSnapshot: new Prisma.Decimal(500000),
            reservation: {
              chargeLines: [
                {
                  id: "rcl-1",
                  lineType: "ROOM_NIGHT",
                  serviceDate: new Date("2026-10-21T00:00:00.000Z"),
                  unitPriceSnapshot: new Prisma.Decimal(500000),
                  totalSnapshot: new Prisma.Decimal(500000),
                },
                {
                  id: "rcl-2",
                  lineType: "ROOM_NIGHT",
                  serviceDate: new Date("2026-10-22T00:00:00.000Z"),
                  unitPriceSnapshot: new Prisma.Decimal(700000),
                  totalSnapshot: new Prisma.Decimal(700000),
                },
              ],
            },
          },
        },
      }),
    };
    const service = createService(prisma, repository);

    const invoice = await service.issueInvoice("user-1", "active-role", "hotel-1", "folio-1");

    expect(tx.folioItem.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          subtotalSnapshot: new Prisma.Decimal(1200000),
          totalSnapshot: new Prisma.Decimal(1200000),
        }),
      }),
    );
    expect(tx.invoice.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          totalAmount: new Prisma.Decimal(1200000),
          subtotalAmount: new Prisma.Decimal(1200000),
        }),
      }),
    );
    expect(invoice.totalAmount).toEqual(new Prisma.Decimal(1200000));
  });

  it("H4: addFolioItem rejects discount/adjustment that makes total negative", async () => {
    const tx = {
      folio: {
        findFirst: jest.fn().mockResolvedValue({
          id: "folio-1",
          hotelId: "hotel-1",
          stayId: "stay-1",
          roomId: "room-1",
          status: FolioStatus.OPEN,
          currency: "VND",
          room: { id: "room-1" },
          stay: {
            plannedCheckInAt: new Date("2026-10-20T14:00:00.000Z"),
            plannedCheckOutAt: new Date("2026-10-21T12:00:00.000Z"),
            checkedInAt: new Date("2026-10-20T14:00:00.000Z"),
            nightlyRateSnapshot: new Prisma.Decimal(500000),
          },
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      folioItem: {
        create: jest.fn().mockResolvedValue({ id: "item-discount" }),
        findMany: jest.fn().mockResolvedValue([
          {
            itemType: "DISCOUNT",
            subtotalSnapshot: new Prisma.Decimal(0),
            taxAmountSnapshot: new Prisma.Decimal(0),
            discountAmountSnapshot: new Prisma.Decimal(600000),
            totalSnapshot: new Prisma.Decimal(-600000),
          },
        ]),
      },
    };
    const prisma = {
      $transaction: jest.fn((cb: any) => cb(tx)),
    };
    const service = createService(prisma);

    await expect(
      service.addFolioItem("user-1", "role-1", "hotel-1", "folio-1", {
        itemType: "DISCOUNT" as any,
        name: "Discount VIP",
        amount: 600000,
        quantity: 1,
      }),
    ).rejects.toThrow("DISCOUNT_MAKES_TOTAL_NEGATIVE");
  });

  it("C1: validateFolioForCheckout rejects folio with mismatched item currency", async () => {
    const prisma = {
      folioItem: {
        findFirst: jest.fn().mockResolvedValue({
          id: "item-mismatch",
          currency: "USD",
        }),
      },
    };
    const repository = {
      getFolioSummary: jest.fn().mockResolvedValue({
        latestItemPostedAt: null,
        grouped: [],
        folio: {
          id: "folio-1",
          hotelId: "hotel-1",
          stayId: "stay-1",
          status: FolioStatus.OPEN,
          currency: "VND",
          subtotalAmount: new Prisma.Decimal(100),
          taxAmount: new Prisma.Decimal(0),
          discountAmount: new Prisma.Decimal(0),
          totalAmount: new Prisma.Decimal(100),
          updatedAt: new Date(),
        },
      }),
    };
    const service = createService(prisma, repository);

    await expect(service.validateFolioForCheckout("hotel-1", "folio-1")).rejects.toThrow(
      ConflictException,
    );
  });

  it("issueInvoice creates adjustments and invoice atomically in a single request", async () => {
    const createdItems: any[] = [];
    const tx = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([]),
      folio: {
        findFirst: jest.fn().mockResolvedValue({
          id: "folio-1",
          hotelId: "hotel-1",
          stayId: "stay-1",
          roomId: "room-1",
          folioNumber: "FOL-001",
          status: FolioStatus.OPEN,
          currency: "VND",
          openedAt: new Date("2026-07-17T10:00:00.000Z"),
          subtotalAmount: new Prisma.Decimal(100),
          taxAmount: new Prisma.Decimal(0),
          discountAmount: new Prisma.Decimal(0),
          totalAmount: new Prisma.Decimal(100),
          updatedAt: new Date("2026-07-17T10:00:00.000Z"),
          hotel: { id: "hotel-1", name: "Hotel" },
          room: { id: "room-1", roomNumber: "101", price: new Prisma.Decimal(100) },
          stay: {
            id: "stay-1",
            plannedCheckInAt: new Date("2026-07-17T10:00:00.000Z"),
            plannedCheckOutAt: new Date("2026-09-29T05:00:00.000Z"),
            checkedInAt: new Date("2026-07-18T09:40:00.000Z"),
            nightlyRateSnapshot: new Prisma.Decimal(100),
          },
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      invoice: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest
          .fn()
          .mockImplementation(({ data }) => Promise.resolve({ id: "invoice-1", ...data })),
      },
      folioItem: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(({ data }) => {
          const item = { id: `item-${createdItems.length + 1}`, ...data };
          createdItems.push(item);
          return Promise.resolve(item);
        }),
        findMany: jest.fn().mockImplementation(() => Promise.resolve([...createdItems])),
      },
      guestStay: { update: jest.fn(), updateMany: jest.fn() },
      room: { update: jest.fn() },
      roomQRCode: { updateMany: jest.fn() },
    };
    const prisma = {
      invoice: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((callback: (tx: any) => Promise<unknown>) => callback(tx)),
    };
    const repository = {
      getFolioSummary: jest.fn().mockResolvedValue({
        latestItemPostedAt: null,
        grouped: [],
        folio: {
          id: "folio-1",
          hotelId: "hotel-1",
          stayId: "stay-1",
          folioNumber: "FOL-001",
          status: FolioStatus.OPEN,
          currency: "VND",
          subtotalAmount: new Prisma.Decimal(100),
          taxAmount: new Prisma.Decimal(0),
          discountAmount: new Prisma.Decimal(0),
          totalAmount: new Prisma.Decimal(100),
          updatedAt: new Date("2026-07-17T10:00:00.000Z"),
        },
      }),
    };
    const service = createService(prisma, repository);

    const result = await service.issueInvoice("user-1", "active-role", "hotel-1", "folio-1", {
      adjustments: [
        {
          clientRequestId: "req-surcharge-1",
          itemType: "MANUAL_CHARGE",
          name: "Phụ thu lễ tân",
          amount: 50,
          quantity: 1,
        },
        {
          clientRequestId: "req-discount-1",
          itemType: "DISCOUNT",
          name: "Giảm giá đặc biệt",
          amount: 20,
          quantity: 1,
        },
      ],
    });

    expect(result).toBeDefined();
    expect(tx.folioItem.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          nameSnapshot: "Phụ thu lễ tân",
          itemType: "MANUAL_CHARGE",
          subtotalSnapshot: new Prisma.Decimal(50),
          totalSnapshot: new Prisma.Decimal(50),
          billingSourceSnapshot: expect.objectContaining({
            clientRequestId: "req-surcharge-1",
          }),
        }),
      }),
    );
    expect(tx.folioItem.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          nameSnapshot: "Giảm giá đặc biệt",
          itemType: "DISCOUNT",
          discountAmountSnapshot: new Prisma.Decimal(20),
          totalSnapshot: new Prisma.Decimal(-20),
          billingSourceSnapshot: expect.objectContaining({
            clientRequestId: "req-discount-1",
          }),
        }),
      }),
    );
    expect(tx.invoice.create).toHaveBeenCalledTimes(1);
  });

  it("issueInvoice exact retry returns same invoice without adding items", async () => {
    const existingAdjustmentItem = {
      id: "item-adj-1",
      hotelId: "hotel-1",
      folioId: "folio-1",
      itemType: "MANUAL_CHARGE",
      nameSnapshot: "Phụ thu lễ tân",
      descriptionSnapshot: null,
      quantity: 1,
      unitPriceSnapshot: new Prisma.Decimal(50),
      subtotalSnapshot: new Prisma.Decimal(50),
      discountAmountSnapshot: new Prisma.Decimal(0),
      taxAmountSnapshot: new Prisma.Decimal(0),
      totalSnapshot: new Prisma.Decimal(50),
      currency: "VND",
      billingSourceSnapshot: {
        clientRequestId: "req-surcharge-1",
        itemType: "MANUAL_CHARGE",
        name: "Phụ thu lễ tân",
        amount: 50,
        quantity: 1,
      },
      voidedAt: null,
    };
    const existingInvoice = {
      id: "invoice-existing-1",
      hotelId: "hotel-1",
      folioId: "folio-1",
      totalAmount: new Prisma.Decimal(150),
    };

    const tx = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([]),
      folio: {
        findFirst: jest.fn().mockResolvedValue({
          id: "folio-1",
          hotelId: "hotel-1",
          stayId: "stay-1",
          status: FolioStatus.OPEN,
          currency: "VND",
          subtotalAmount: new Prisma.Decimal(150),
          taxAmount: new Prisma.Decimal(0),
          discountAmount: new Prisma.Decimal(0),
          totalAmount: new Prisma.Decimal(150),
          updatedAt: new Date("2026-07-17T10:00:00.000Z"),
          hotel: { id: "hotel-1", name: "Hotel" },
          room: { id: "room-1" },
          stay: { id: "stay-1" },
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      invoice: {
        findFirst: jest.fn().mockResolvedValue(existingInvoice),
        create: jest.fn(),
      },
      folioItem: {
        create: jest.fn(),
        findMany: jest.fn().mockResolvedValue([existingAdjustmentItem]),
      },
      guestStay: { updateMany: jest.fn() },
    };
    const prisma = {
      invoice: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((callback: (tx: any) => Promise<unknown>) => callback(tx)),
    };
    const repository = {
      getFolioSummary: jest.fn().mockResolvedValue({
        latestItemPostedAt: null,
        grouped: [],
        folio: {
          id: "folio-1",
          hotelId: "hotel-1",
          stayId: "stay-1",
          folioNumber: "FOL-001",
          status: FolioStatus.OPEN,
          currency: "VND",
          subtotalAmount: new Prisma.Decimal(150),
          taxAmount: new Prisma.Decimal(0),
          discountAmount: new Prisma.Decimal(0),
          totalAmount: new Prisma.Decimal(150),
          updatedAt: new Date("2026-07-17T10:00:00.000Z"),
        },
      }),
    };
    const service = createService(prisma, repository);

    const result = await service.issueInvoice("user-1", "active-role", "hotel-1", "folio-1", {
      adjustments: [
        {
          clientRequestId: "req-surcharge-1",
          itemType: "MANUAL_CHARGE",
          name: "Phụ thu lễ tân",
          amount: 50,
          quantity: 1,
        },
      ],
    });

    expect(result).toEqual(existingInvoice);
    expect(tx.folioItem.create).not.toHaveBeenCalled();
    expect(tx.invoice.create).not.toHaveBeenCalled();
  });

  it("issueInvoice conflicting retry fails with ConflictException", async () => {
    const existingAdjustmentItem = {
      id: "item-adj-1",
      hotelId: "hotel-1",
      folioId: "folio-1",
      itemType: "MANUAL_CHARGE",
      nameSnapshot: "Phụ thu lễ tân",
      quantity: 1,
      unitPriceSnapshot: new Prisma.Decimal(50),
      billingSourceSnapshot: {
        clientRequestId: "req-surcharge-1",
      },
      voidedAt: null,
    };
    const existingInvoice = {
      id: "invoice-existing-1",
      hotelId: "hotel-1",
      folioId: "folio-1",
    };

    const tx = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([]),
      folio: {
        findFirst: jest.fn().mockResolvedValue({
          id: "folio-1",
          hotelId: "hotel-1",
          stayId: "stay-1",
          status: FolioStatus.OPEN,
          currency: "VND",
          updatedAt: new Date("2026-07-17T10:00:00.000Z"),
          hotel: { id: "hotel-1", name: "Hotel" },
          room: { id: "room-1" },
          stay: { id: "stay-1" },
        }),
      },
      invoice: {
        findFirst: jest.fn().mockResolvedValue(existingInvoice),
      },
      folioItem: {
        findMany: jest.fn().mockResolvedValue([existingAdjustmentItem]),
      },
    };
    const prisma = {
      invoice: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((callback: (tx: any) => Promise<unknown>) => callback(tx)),
    };
    const repository = {
      getFolioSummary: jest.fn().mockResolvedValue({
        latestItemPostedAt: null,
        grouped: [],
        folio: {
          id: "folio-1",
          hotelId: "hotel-1",
          stayId: "stay-1",
          folioNumber: "FOL-001",
          status: FolioStatus.OPEN,
          currency: "VND",
          subtotalAmount: new Prisma.Decimal(150),
          taxAmount: new Prisma.Decimal(0),
          discountAmount: new Prisma.Decimal(0),
          totalAmount: new Prisma.Decimal(150),
          updatedAt: new Date("2026-07-17T10:00:00.000Z"),
        },
      }),
    };
    const service = createService(prisma, repository);

    await expect(
      service.issueInvoice("user-1", "active-role", "hotel-1", "folio-1", {
        adjustments: [
          {
            clientRequestId: "req-surcharge-1",
            itemType: "MANUAL_CHARGE",
            name: "Phụ thu lễ tân",
            amount: 999999,
            quantity: 1,
          },
        ],
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("issueInvoice duplicate request IDs with conflicting payload fails with ConflictException", async () => {
    const tx = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([]),
      folio: {
        findFirst: jest.fn().mockResolvedValue({
          id: "folio-1",
          hotelId: "hotel-1",
          stayId: "stay-1",
          status: FolioStatus.OPEN,
          currency: "VND",
          updatedAt: new Date("2026-07-17T10:00:00.000Z"),
          hotel: { id: "hotel-1", name: "Hotel" },
          room: { id: "room-1" },
          stay: { id: "stay-1" },
        }),
      },
      invoice: { findFirst: jest.fn().mockResolvedValue(null) },
      folioItem: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const prisma = {
      invoice: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((callback: (tx: any) => Promise<unknown>) => callback(tx)),
    };
    const repository = {
      getFolioSummary: jest.fn().mockResolvedValue({
        latestItemPostedAt: null,
        grouped: [],
        folio: {
          id: "folio-1",
          hotelId: "hotel-1",
          stayId: "stay-1",
          status: FolioStatus.OPEN,
          currency: "VND",
          subtotalAmount: new Prisma.Decimal(100),
          taxAmount: new Prisma.Decimal(0),
          discountAmount: new Prisma.Decimal(0),
          totalAmount: new Prisma.Decimal(100),
          updatedAt: new Date("2026-07-17T10:00:00.000Z"),
        },
      }),
    };
    const service = createService(prisma, repository);

    await expect(
      service.issueInvoice("user-1", "active-role", "hotel-1", "folio-1", {
        adjustments: [
          {
            clientRequestId: "req-duplicate",
            itemType: "MANUAL_CHARGE",
            name: "Phụ thu A",
            amount: 50,
            quantity: 1,
          },
          {
            clientRequestId: "req-duplicate",
            itemType: "MANUAL_CHARGE",
            name: "Phụ thu B",
            amount: 100,
            quantity: 1,
          },
        ],
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("issueInvoice rolls back and rejects when discount makes total negative", async () => {
    const tx = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([]),
      folio: {
        findFirst: jest.fn().mockResolvedValue({
          id: "folio-1",
          hotelId: "hotel-1",
          stayId: "stay-1",
          status: FolioStatus.OPEN,
          currency: "VND",
          updatedAt: new Date("2026-07-17T10:00:00.000Z"),
          hotel: { id: "hotel-1", name: "Hotel" },
          room: { id: "room-1", roomNumber: "101", price: new Prisma.Decimal(100) },
          stay: {
            id: "stay-1",
            plannedCheckInAt: new Date("2026-07-17T10:00:00.000Z"),
            plannedCheckOutAt: new Date("2026-09-29T05:00:00.000Z"),
            checkedInAt: new Date("2026-07-18T09:40:00.000Z"),
            nightlyRateSnapshot: new Prisma.Decimal(100),
          },
        }),
      },
      invoice: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn() },
      folioItem: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: "item-discount" }),
        findMany: jest.fn().mockResolvedValue([
          {
            itemType: "DISCOUNT",
            subtotalSnapshot: new Prisma.Decimal(0),
            taxAmountSnapshot: new Prisma.Decimal(0),
            discountAmountSnapshot: new Prisma.Decimal(999999),
            totalSnapshot: new Prisma.Decimal(-999999),
            currency: "VND",
          },
        ]),
      },
    };
    const prisma = {
      invoice: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((callback: (tx: any) => Promise<unknown>) => callback(tx)),
    };
    const repository = {
      getFolioSummary: jest.fn().mockResolvedValue({
        latestItemPostedAt: null,
        grouped: [],
        folio: {
          id: "folio-1",
          hotelId: "hotel-1",
          stayId: "stay-1",
          status: FolioStatus.OPEN,
          currency: "VND",
          subtotalAmount: new Prisma.Decimal(100),
          taxAmount: new Prisma.Decimal(0),
          discountAmount: new Prisma.Decimal(0),
          totalAmount: new Prisma.Decimal(100),
          updatedAt: new Date("2026-07-17T10:00:00.000Z"),
        },
      }),
    };
    const service = createService(prisma, repository);

    await expect(
      service.issueInvoice("user-1", "active-role", "hotel-1", "folio-1", {
        adjustments: [
          {
            clientRequestId: "req-discount-excessive",
            itemType: "DISCOUNT",
            name: "Giảm giá quá mức",
            amount: 999999,
            quantity: 1,
          },
        ],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.invoice.create).not.toHaveBeenCalled();
  });

  describe("Authoritative booking deposits, allocations, and invoice integration regressions", () => {
    it("issueInvoice applies completed booking deposit and settles full prepaid checkout atomically", async () => {
      const tx: any = {
        ...checkoutHousekeepingTx(),
        $queryRawUnsafe: jest.fn().mockResolvedValue([]),
        folio: {
          findFirst: jest.fn().mockResolvedValue({
            id: "folio-dep-1",
            hotelId: "hotel-1",
            stayId: "stay-dep-1",
            roomId: "room-1",
            folioNumber: "FOL-DEP-001",
            status: FolioStatus.OPEN,
            currency: "VND",
            subtotalAmount: new Prisma.Decimal(1000000),
            taxAmount: new Prisma.Decimal(0),
            discountAmount: new Prisma.Decimal(0),
            totalAmount: new Prisma.Decimal(1000000),
            hotel: { id: "hotel-1", name: "Hotel" },
            room: { id: "room-1", roomNumber: "101" },
            stay: {
              id: "stay-dep-1",
              reservationId: "res-dep-1",
              roomId: "room-1",
              checkedInAt: new Date("2026-07-17T14:00:00.000Z"),
              nightlyRateSnapshot: new Prisma.Decimal(1000000),
            },
          }),
          update: jest.fn().mockResolvedValue({}),
        },
        invoice: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({
            id: "inv-dep-1",
            hotelId: "hotel-1",
            folioId: "folio-dep-1",
            stayId: "stay-dep-1",
            totalAmount: new Prisma.Decimal(1000000),
            paidAmount: new Prisma.Decimal(0),
            balanceAmount: new Prisma.Decimal(1000000),
            currency: "VND",
            status: InvoiceStatus.ISSUED,
          }),
          update: jest.fn().mockImplementation(({ data }) =>
            Promise.resolve({
              id: "inv-dep-1",
              hotelId: "hotel-1",
              folioId: "folio-dep-1",
              stayId: "stay-dep-1",
              totalAmount: new Prisma.Decimal(1000000),
              paidAmount: data.paidAmount,
              balanceAmount: data.balanceAmount,
              status: data.status,
              stay: { roomId: "room-1", checkedInAt: new Date() },
            }),
          ),
        },
        folioItem: {
          findFirst: jest.fn().mockResolvedValue({ id: "item-1" }),
          update: jest.fn().mockResolvedValue({ id: "item-1" }),
          findMany: jest.fn().mockResolvedValue([
            {
              id: "item-1",
              itemType: FolioItemType.ROOM_CHARGE,
              subtotalSnapshot: new Prisma.Decimal(1000000),
              taxAmountSnapshot: new Prisma.Decimal(0),
              discountAmountSnapshot: new Prisma.Decimal(0),
              totalSnapshot: new Prisma.Decimal(1000000),
              currency: "VND",
            },
          ]),
        },
        bookingPaymentAllocation: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: "bpa-1",
              hotelId: "hotel-1",
              bookingPaymentId: "bp-1",
              reservationId: "res-dep-1",
              folioId: null,
              invoiceId: null,
              allocatedAmount: new Prisma.Decimal(1000000),
              bookingPayment: {
                id: "bp-1",
                hotelId: "hotel-1",
                paymentMethod: PaymentMethod.BANK_TRANSFER,
                status: BookingPaymentStatus.COMPLETED,
              },
            },
          ]),
          update: jest.fn().mockResolvedValue({}),
          create: jest.fn().mockResolvedValue({}),
        },
        bookingPayment: {
          findMany: jest.fn().mockResolvedValue([]),
        },
        payment: {
          create: jest.fn().mockResolvedValue({ id: "pay-1" }),
        },
        guestStay: {
          update: jest.fn().mockResolvedValue({}),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        hotel: { findUniqueOrThrow: jest.fn().mockResolvedValue({ tenantId: "tenant-1" }) },
        domainEvent: { create: jest.fn().mockResolvedValue({ id: "checkout-event" }) },
        guestSession: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        room: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        roomQRCode: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        reservation: {
          findUnique: jest.fn().mockResolvedValue({ id: "res-dep-1", groupId: null }),
        },
      };

      const prisma = {
        invoice: { findFirst: jest.fn().mockResolvedValue(null) },
        $transaction: jest.fn((cb) => cb(tx)),
      };
      const repository = {
        getFolioSummary: jest.fn().mockResolvedValue({
          latestItemPostedAt: null,
          grouped: [],
          folio: {
            id: "folio-dep-1",
            hotelId: "hotel-1",
            stayId: "stay-dep-1",
            totalAmount: new Prisma.Decimal(1000000),
            status: FolioStatus.OPEN,
          },
        }),
      };
      const service = createService(prisma, repository);

      const invoice = await service.issueInvoice("user-1", "active-role", "hotel-1", "folio-dep-1");

      expect(invoice.status).toBe(InvoiceStatus.PAID);
      expect(invoice.balanceAmount).toEqual(new Prisma.Decimal(0));
      expect(invoice.paidAmount).toEqual(new Prisma.Decimal(1000000));
      expect(tx.housekeepingTask.create).toHaveBeenCalledTimes(1);
      expect(tx.housekeepingTaskHistory.create).toHaveBeenCalledTimes(1);
      expect(tx.housekeepingNotification.create).toHaveBeenCalledTimes(1);
      expect(tx.bookingPaymentAllocation.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "bpa-1" },
          data: expect.objectContaining({
            invoiceId: "inv-dep-1",
            folioId: "folio-dep-1",
          }),
        }),
      );
      expect(tx.payment.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            invoiceId: "inv-dep-1",
            amount: new Prisma.Decimal(1000000),
            paidAmount: new Prisma.Decimal(1000000),
            status: PaymentStatus.SUCCEEDED,
          }),
        }),
      );
      expect(tx.guestStay.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: "stay-dep-1",
            hotelId: "hotel-1",
            status: { not: GuestStayStatus.CHECKED_OUT },
          },
          data: expect.objectContaining({ status: GuestStayStatus.CHECKED_OUT }),
        }),
      );
    });

    it("issueInvoice ignores pending or refunded allocations and does not apply fake credit", async () => {
      const tx: any = {
        $queryRawUnsafe: jest.fn().mockResolvedValue([]),
        folio: {
          findFirst: jest.fn().mockResolvedValue({
            id: "folio-pending-1",
            hotelId: "hotel-1",
            stayId: "stay-p-1",
            roomId: "room-1",
            folioNumber: "FOL-P-001",
            status: FolioStatus.OPEN,
            currency: "VND",
            subtotalAmount: new Prisma.Decimal(1000000),
            taxAmount: new Prisma.Decimal(0),
            discountAmount: new Prisma.Decimal(0),
            totalAmount: new Prisma.Decimal(1000000),
            hotel: { id: "hotel-1", name: "Hotel" },
            room: { id: "room-1", roomNumber: "101" },
            stay: {
              id: "stay-p-1",
              reservationId: "res-p-1",
              roomId: "room-1",
              checkedInAt: new Date("2026-07-17T14:00:00.000Z"),
              nightlyRateSnapshot: new Prisma.Decimal(1000000),
            },
          }),
          update: jest.fn().mockResolvedValue({}),
        },
        invoice: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({
            id: "inv-p-1",
            hotelId: "hotel-1",
            folioId: "folio-pending-1",
            stayId: "stay-p-1",
            totalAmount: new Prisma.Decimal(1000000),
            paidAmount: new Prisma.Decimal(0),
            balanceAmount: new Prisma.Decimal(1000000),
            currency: "VND",
            status: InvoiceStatus.ISSUED,
          }),
          update: jest.fn(),
        },
        folioItem: {
          findFirst: jest.fn().mockResolvedValue({ id: "item-1" }),
          update: jest.fn().mockResolvedValue({ id: "item-1" }),
          findMany: jest.fn().mockResolvedValue([
            {
              id: "item-1",
              itemType: FolioItemType.ROOM_CHARGE,
              totalSnapshot: new Prisma.Decimal(1000000),
              currency: "VND",
            },
          ]),
        },
        bookingPaymentAllocation: {
          // findMany filters for COMPLETED/ALLOCATED status, so pending returns []
          findMany: jest.fn().mockResolvedValue([]),
        },
        bookingPayment: {
          findMany: jest.fn().mockResolvedValue([]),
        },
        payment: {
          create: jest.fn(),
        },
        guestStay: { updateMany: jest.fn() },
        reservation: { findUnique: jest.fn().mockResolvedValue({ id: "res-p-1", groupId: null }) },
      };

      const prisma = {
        invoice: { findFirst: jest.fn().mockResolvedValue(null) },
        $transaction: jest.fn((cb) => cb(tx)),
      };
      const repository = {
        getFolioSummary: jest.fn().mockResolvedValue({
          latestItemPostedAt: null,
          grouped: [],
          folio: {
            id: "folio-pending-1",
            hotelId: "hotel-1",
            stayId: "stay-p-1",
            totalAmount: new Prisma.Decimal(1000000),
            status: FolioStatus.OPEN,
          },
        }),
      };
      const service = createService(prisma, repository);

      const invoice = await service.issueInvoice(
        "user-1",
        "active-role",
        "hotel-1",
        "folio-pending-1",
      );

      expect(invoice.status).toBe(InvoiceStatus.ISSUED);
      expect(invoice.paidAmount).toEqual(new Prisma.Decimal(0));
      expect(invoice.balanceAmount).toEqual(new Prisma.Decimal(1000000));
      expect(tx.payment.create).not.toHaveBeenCalled();
      expect(tx.bookingPaymentAllocation.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            bookingPayment: {
              hotelId: "hotel-1",
              status: { in: [BookingPaymentStatus.COMPLETED, BookingPaymentStatus.ALLOCATED] },
            },
          }),
        }),
      );
    });

    it("issueInvoice splits excess allocation and preserves remainder on original target", async () => {
      const tx: any = {
        ...checkoutHousekeepingTx(),
        $queryRawUnsafe: jest.fn().mockResolvedValue([]),
        folio: {
          findFirst: jest.fn().mockResolvedValue({
            id: "folio-split-1",
            hotelId: "hotel-1",
            stayId: "stay-split-1",
            roomId: "room-1",
            folioNumber: "FOL-SPLIT-001",
            status: FolioStatus.OPEN,
            currency: "VND",
            subtotalAmount: new Prisma.Decimal(1000000),
            taxAmount: new Prisma.Decimal(0),
            discountAmount: new Prisma.Decimal(0),
            totalAmount: new Prisma.Decimal(1000000),
            hotel: { id: "hotel-1", name: "Hotel" },
            room: { id: "room-1", roomNumber: "101" },
            stay: {
              id: "stay-split-1",
              reservationId: "res-split-1",
              roomId: "room-1",
              checkedInAt: new Date("2026-07-17T14:00:00.000Z"),
              nightlyRateSnapshot: new Prisma.Decimal(1000000),
            },
          }),
          update: jest.fn().mockResolvedValue({}),
        },
        invoice: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({
            id: "inv-split-1",
            hotelId: "hotel-1",
            folioId: "folio-split-1",
            stayId: "stay-split-1",
            totalAmount: new Prisma.Decimal(1000000),
            paidAmount: new Prisma.Decimal(0),
            balanceAmount: new Prisma.Decimal(1000000),
            currency: "VND",
            status: InvoiceStatus.ISSUED,
          }),
          update: jest.fn().mockImplementation(({ data }) =>
            Promise.resolve({
              id: "inv-split-1",
              totalAmount: new Prisma.Decimal(1000000),
              paidAmount: data.paidAmount,
              balanceAmount: data.balanceAmount,
              status: data.status,
              stay: { roomId: "room-1", checkedInAt: new Date() },
            }),
          ),
        },
        folioItem: {
          findFirst: jest.fn().mockResolvedValue({ id: "item-1" }),
          update: jest.fn().mockResolvedValue({ id: "item-1" }),
          findMany: jest.fn().mockResolvedValue([
            {
              id: "item-1",
              itemType: FolioItemType.ROOM_CHARGE,
              totalSnapshot: new Prisma.Decimal(1000000),
              currency: "VND",
            },
          ]),
        },
        bookingPaymentAllocation: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: "bpa-split-1",
              hotelId: "hotel-1",
              bookingPaymentId: "bp-split-1",
              reservationId: "res-split-1",
              groupId: null,
              folioId: "folio-split-1",
              invoiceId: null,
              allocatedAmount: new Prisma.Decimal(1500000), // 1.5M deposit on 1.0M invoice
              bookingPayment: {
                id: "bp-split-1",
                paymentMethod: PaymentMethod.CASH,
                status: BookingPaymentStatus.COMPLETED,
              },
            },
          ]),
          update: jest.fn().mockResolvedValue({}),
          create: jest.fn().mockResolvedValue({}),
        },
        bookingPayment: {
          findMany: jest.fn().mockResolvedValue([]),
        },
        payment: {
          create: jest.fn().mockResolvedValue({ id: "pay-1" }),
        },
        guestStay: {
          update: jest.fn().mockResolvedValue({}),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        hotel: { findUniqueOrThrow: jest.fn().mockResolvedValue({ tenantId: "tenant-1" }) },
        domainEvent: { create: jest.fn().mockResolvedValue({ id: "checkout-event" }) },
        guestSession: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
        room: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
        roomQRCode: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
        reservation: {
          findUnique: jest.fn().mockResolvedValue({ id: "res-split-1", groupId: null }),
        },
      };

      const prisma = {
        invoice: { findFirst: jest.fn().mockResolvedValue(null) },
        $transaction: jest.fn((cb) => cb(tx)),
      };
      const repository = {
        getFolioSummary: jest.fn().mockResolvedValue({
          latestItemPostedAt: null,
          grouped: [],
          folio: {
            id: "folio-split-1",
            hotelId: "hotel-1",
            stayId: "stay-split-1",
            totalAmount: new Prisma.Decimal(1000000),
            status: FolioStatus.OPEN,
          },
        }),
      };
      const service = createService(prisma, repository);

      const invoice = await service.issueInvoice(
        "user-1",
        "active-role",
        "hotel-1",
        "folio-split-1",
      );

      expect(invoice.status).toBe(InvoiceStatus.PAID);
      expect(invoice.paidAmount).toEqual(new Prisma.Decimal(1000000));
      expect(tx.bookingPaymentAllocation.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "bpa-split-1" },
          data: expect.objectContaining({
            allocatedAmount: new Prisma.Decimal(1000000),
            invoiceId: "inv-split-1",
            folioId: "folio-split-1",
          }),
        }),
      );
      // Remainder created preserving folioId and reservationId
      expect(tx.bookingPaymentAllocation.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            allocatedAmount: new Prisma.Decimal(500000),
            folioId: "folio-split-1",
            reservationId: "res-split-1",
            invoiceId: null,
          }),
        }),
      );
    });

    it("webhook settlement preserves prior deposit and adds newly received payment", async () => {
      const paymentRecord = {
        id: "pay-wb-1",
        hotelId: "hotel-1",
        invoiceId: "inv-wb-1",
        folioId: "folio-wb-1",
        stayId: "stay-wb-1",
        status: PaymentStatus.PENDING,
        amount: new Prisma.Decimal(600000), // remaining balance after 400k deposit
        currency: "VND",
        invoice: {
          id: "inv-wb-1",
          hotelId: "hotel-1",
          status: InvoiceStatus.ISSUED,
          totalAmount: new Prisma.Decimal(1000000),
          paidAmount: new Prisma.Decimal(400000), // deposit already paid
          balanceAmount: new Prisma.Decimal(600000),
          stay: { roomId: "room-1" },
        },
      };

      const tx: any = {
        ...checkoutHousekeepingTx(),
        $queryRawUnsafe: jest.fn().mockResolvedValue([]),
        payment: {
          findFirst: jest.fn().mockResolvedValue(paymentRecord),
          findUnique: jest.fn().mockResolvedValue(paymentRecord),
          update: jest.fn().mockResolvedValue({}),
        },
        paymentTransaction: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "pt-1" }),
        },
        invoice: {
          update: jest.fn().mockResolvedValue({}),
        },
        folio: { update: jest.fn().mockResolvedValue({}) },
        guestStay: {
          update: jest.fn().mockResolvedValue({}),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        hotel: { findUniqueOrThrow: jest.fn().mockResolvedValue({ tenantId: "tenant-1" }) },
        domainEvent: { create: jest.fn().mockResolvedValue({ id: "checkout-event" }) },
        guestSession: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
        room: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
        roomQRCode: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      };

      const prisma = {
        paymentTransaction: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
        $transaction: jest.fn((cb) => cb(tx)),
      };
      const service = createService(prisma);

      await service.processPaymentWebhook(PaymentProvider.BANK_TRANSFER, {
        hotelId: "hotel-1",
        providerEventId: "evt-wb-1",
        eventType: "payment.succeeded",
        paymentId: "pay-wb-1",
        amount: 600000,
        signatureVerified: true,
      });

      // Verifies paidAmount is 1,000,000 (400k prior deposit + 600k webhook payment)
      expect(tx.invoice.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "inv-wb-1" },
          data: expect.objectContaining({
            status: InvoiceStatus.PAID,
            paidAmount: new Prisma.Decimal(1000000),
            balanceAmount: new Prisma.Decimal(0),
          }),
        }),
      );
    });

    it("recordBookingPayment calculates PERCENT from authoritative dated ROOM_NIGHT and extras", async () => {
      const mockCreate = jest.fn().mockImplementation(({ data }) =>
        Promise.resolve({
          id: "bp-percent-1",
          ...data,
        }),
      );

      const tx: any = {
        bookingPayment: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: mockCreate,
          findMany: jest.fn().mockResolvedValue([]),
        },
        reservation: {
          findFirst: jest.fn().mockResolvedValue({
            id: "res-dated-1",
            hotelId: "hotel-1",
            groupId: null,
            groupCode: "GROUP-LEGACY",
            plannedCheckInAt: "2026-11-01T14:00:00+07:00",
            plannedCheckOutAt: "2026-11-03T12:00:00+07:00",
            chargeLines: [
              {
                lineType: "ROOM_NIGHT",
                serviceDate: "2026-11-01",
                totalSnapshot: new Prisma.Decimal(500000),
              },
              {
                lineType: "ROOM_NIGHT",
                serviceDate: "2026-11-02",
                totalSnapshot: new Prisma.Decimal(700000),
              },
              { lineType: "EXTRA_SERVICE", totalSnapshot: new Prisma.Decimal(70000) },
            ],
          }),
        },
        bookingPaymentAllocation: {
          create: jest.fn().mockResolvedValue({ id: "alloc-1" }),
        },
        invoice: { findFirst: jest.fn().mockResolvedValue(null) },
        reservationGroup: {
          findFirst: jest.fn().mockResolvedValue({
            id: "group-legacy",
            groupCode: "GROUP-LEGACY",
            reservations: [
              { id: "res-dated-1", status: "CONFIRMED" },
              { id: "other-room", status: "CONFIRMED" },
            ],
          }),
        },
      };

      const prisma = {
        paymentTransaction: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
        $transaction: jest.fn((cb) => cb(tx)),
      };
      const service = createService(prisma);

      await service.recordBookingPayment("user-1", "active-role", "hotel-1", {
        reservationId: "res-dated-1",
        groupCode: "GROUP-LEGACY",
        intent: BookingPaymentIntent.DEPOSIT,
        inputMode: BookingPaymentMode.PERCENT,
        percentValue: 10, // 10% of (500k + 700k + 70k = 1,270,000) = 127,000
        paymentMethod: PaymentMethod.BANK_TRANSFER,
      });

      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            requestedAmount: new Prisma.Decimal(127000),
            receivedAmount: new Prisma.Decimal(127000),
          }),
        }),
      );
    });

    it("recordBookingPayment calculates sparse schedule with agreed snapshot gaps (3 nights, 500k agreed, 700k override -> 1,700,000)", async () => {
      const mockCreate = jest.fn().mockImplementation(({ data }) =>
        Promise.resolve({
          id: "bp-sparse-1",
          ...data,
        }),
      );

      const tx: any = {
        bookingPayment: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: mockCreate,
          findMany: jest.fn().mockResolvedValue([]),
        },
        reservation: {
          findFirst: jest.fn().mockResolvedValue({
            id: "res-sparse-1",
            hotelId: "hotel-1",
            plannedCheckInAt: "2026-11-01T14:00:00+07:00",
            plannedCheckOutAt: "2026-11-04T12:00:00+07:00",
            nightlyRateSnapshot: new Prisma.Decimal(500000),
            chargeLines: [
              {
                lineType: "ROOM_NIGHT",
                serviceDate: "2026-11-01",
                totalSnapshot: new Prisma.Decimal(700000),
              },
            ],
          }),
        },
        bookingPaymentAllocation: {
          create: jest.fn().mockResolvedValue({ id: "alloc-sparse-1" }),
        },
        invoice: { findFirst: jest.fn().mockResolvedValue(null) },
      };

      const prisma = {
        paymentTransaction: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
        $transaction: jest.fn((cb) => cb(tx)),
      };
      const service = createService(prisma);

      await service.recordBookingPayment("user-1", "active-role", "hotel-1", {
        reservationId: "res-sparse-1",
        intent: BookingPaymentIntent.DEPOSIT,
        inputMode: BookingPaymentMode.PERCENT,
        percentValue: 10, // 10% of 1,700,000 = 170,000
        paymentMethod: PaymentMethod.BANK_TRANSFER,
      });

      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            requestedAmount: new Prisma.Decimal(170000),
            receivedAmount: new Prisma.Decimal(170000),
          }),
        }),
      );
    });

    it("recordBookingPayment in PERCENT mode throws MISSING_AGREED_ROOM_RATE_SNAPSHOT when rate snapshot is missing and days uncovered", async () => {
      const tx: any = {
        bookingPayment: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn(),
          findMany: jest.fn().mockResolvedValue([]),
        },
        reservation: {
          findFirst: jest.fn().mockResolvedValue({
            id: "res-missing-snapshot",
            hotelId: "hotel-1",
            plannedCheckInAt: "2026-11-01T14:00:00+07:00",
            plannedCheckOutAt: "2026-11-04T12:00:00+07:00",
            nightlyRateSnapshot: null,
            baseNightlyRateSnapshot: null,
            chargeLines: [
              {
                lineType: "ROOM_NIGHT",
                serviceDate: "2026-11-01",
                totalSnapshot: new Prisma.Decimal(700000),
              },
            ],
          }),
        },
      };

      const prisma = {
        paymentTransaction: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
        $transaction: jest.fn((cb) => cb(tx)),
      };
      const service = createService(prisma);

      await expect(
        service.recordBookingPayment("user-1", "active-role", "hotel-1", {
          reservationId: "res-missing-snapshot",
          intent: BookingPaymentIntent.DEPOSIT,
          inputMode: BookingPaymentMode.PERCENT,
          percentValue: 10,
          paymentMethod: PaymentMethod.BANK_TRANSFER,
        }),
      ).rejects.toThrow("MISSING_AGREED_ROOM_RATE_SNAPSHOT");
    });

    it("rejects a new booking deposit after its invoice has been issued", async () => {
      const tx = {
        bookingPayment: { findMany: jest.fn().mockResolvedValue([]), create: jest.fn() },
        reservation: {
          findFirst: jest.fn().mockResolvedValue({ id: "res-late", hotelId: "hotel-1" }),
        },
        invoice: { findFirst: jest.fn().mockResolvedValue({ id: "invoice-issued" }) },
      };
      const prisma = { $transaction: jest.fn(async (callback) => callback(tx)) };
      const service = createService(prisma);
      await expect(
        service.recordBookingPayment("user-1", "role-1", "hotel-1", {
          reservationId: "res-late",
          amount: 200,
          inputMode: BookingPaymentMode.AMOUNT,
        }),
      ).rejects.toThrow("Hóa đơn đã được phát hành");
      expect(tx.bookingPayment.create).not.toHaveBeenCalled();
      expect(tx.invoice.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            hotelId: "hotel-1",
            voidedAt: null,
            stay: { reservationId: { in: ["res-late"] } },
          },
        }),
      );
      expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    });

    it("calculates group percentage from active rooms and excludes cancelled/no-show bookings", async () => {
      const quote = {
        plannedCheckInAt: "2026-11-01T07:00:00Z",
        plannedCheckOutAt: "2026-11-03T05:00:00Z",
        nightlyRateSnapshot: 500,
      };
      const tx = {
        bookingPayment: {
          findMany: jest.fn().mockResolvedValue([]),
          create: jest.fn(async ({ data }) => ({ id: "bp-group", ...data })),
        },
        bookingPaymentAllocation: { create: jest.fn().mockResolvedValue({ id: "allocation" }) },
        reservationGroup: {
          findFirst: jest.fn().mockResolvedValue({
            id: "group-1",
            reservations: [
              { ...quote, id: "active", status: "CONFIRMED" },
              { ...quote, id: "cancelled", status: "CANCELLED" },
              { ...quote, id: "no-show", status: "NO_SHOW" },
            ],
          }),
        },
        invoice: { findFirst: jest.fn().mockResolvedValue(null) },
      };
      const service = createService({ $transaction: jest.fn(async (callback) => callback(tx)) });
      const payment = await service.recordBookingPayment("user-1", "role-1", "hotel-1", {
        groupId: "group-1",
        inputMode: BookingPaymentMode.PERCENT,
        percentValue: 10,
      });
      expect(payment.receivedAmount.toString()).toBe("100");
      expect(tx.invoice.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ stay: { reservationId: { in: ["active"] } } }),
        }),
      );
    });

    it("shares a legacy group deposit once across invoices without taking another room's credit", async () => {
      const receivedAt = new Date("2026-07-10T10:00:00Z");
      const bookingPayments = [
        {
          id: "group-credit",
          groupId: "group-1",
          reservationId: null,
          status: BookingPaymentStatus.COMPLETED,
          paymentMethod: PaymentMethod.CASH,
          receivedAmount: new Prisma.Decimal(2000),
          receivedAt,
          createdAt: receivedAt,
        },
        {
          id: "other-room-credit",
          groupId: "group-1",
          reservationId: "res-other",
          status: BookingPaymentStatus.COMPLETED,
          paymentMethod: PaymentMethod.CASH,
          receivedAmount: new Prisma.Decimal(9000),
          receivedAt,
          createdAt: receivedAt,
        },
      ];
      type Target = {
        reservationId?: string | null;
        groupId?: string | null;
        folioId?: string | null;
      };
      type Allocation = {
        id: string;
        hotelId: string;
        bookingPaymentId: string;
        reservationId: string | null;
        groupId: string | null;
        folioId: string | null;
        invoiceId: string | null;
        allocatedAmount: Prisma.Decimal;
      };
      let allocations: Allocation[] = [];
      const matches = (row: Target, target: Target) =>
        (target.reservationId === undefined || row.reservationId === target.reservationId) &&
        (target.groupId === undefined || row.groupId === target.groupId) &&
        (target.folioId === undefined || row.folioId === target.folioId);
      const invoices = ["a", "b"].map((key) => ({
        id: `invoice-${key}`,
        folioId: `folio-${key}`,
        stayId: `stay-${key}`,
        currency: "VND",
        totalAmount: new Prisma.Decimal(1000),
        paidAmount: new Prisma.Decimal(0),
        balanceAmount: new Prisma.Decimal(1000),
        status: InvoiceStatus.ISSUED,
      }));
      const tx = {
        reservation: { findUnique: jest.fn().mockResolvedValue({ groupId: "group-1" }) },
        bookingPaymentAllocation: {
          findMany: jest.fn(async ({ where }) =>
            allocations
              .filter(
                (entry) =>
                  entry.invoiceId === null &&
                  where.OR.some((target: Target) => matches(entry, target)),
              )
              .map((entry) => ({
                ...entry,
                bookingPayment: bookingPayments.find(
                  (payment) => payment.id === entry.bookingPaymentId,
                ),
              })),
          ),
          create: jest.fn(async ({ data }) => {
            const result = { id: `allocation-${allocations.length}`, ...data };
            allocations.push(result);
            return result;
          }),
          update: jest.fn(async ({ where, data }) => {
            allocations = allocations.map((entry) =>
              entry.id === where.id ? { ...entry, ...data } : entry,
            );
            return allocations.find((entry) => entry.id === where.id);
          }),
        },
        bookingPayment: {
          findMany: jest.fn(async ({ where }) =>
            bookingPayments
              .filter((payment) => where.OR.some((target: Target) => matches(payment, target)))
              .map((payment) => ({
                ...payment,
                allocations: allocations.filter((entry) => entry.bookingPaymentId === payment.id),
              })),
          ),
        },
        payment: { create: jest.fn(async ({ data }) => ({ id: "invoice-payment", ...data })) },
        invoice: {
          update: jest.fn(async ({ where, data }) => ({
            ...invoices.find((invoice) => invoice.id === where.id),
            ...data,
          })),
        },
      };
      const service = createService({});
      const close = jest.fn().mockResolvedValue(undefined);
      Reflect.set(service, "closeCheckoutEntities", close);
      const apply = Reflect.get(service, "applyBookingDepositsToInvoice").bind(service);
      for (const [index, invoice] of invoices.entries()) {
        const result = await apply(
          tx,
          "hotel-1",
          invoice,
          {
            id: invoice.folioId,
            stay: { reservationId: `res-${index}` },
          },
          "user-1",
        );
        expect(result.paidAmount.toNumber()).toBe(1000);
        expect(result.balanceAmount.toNumber()).toBe(0);
      }
      expect(
        allocations
          .reduce((sum, entry) => sum.add(entry.allocatedAmount), new Prisma.Decimal(0))
          .toNumber(),
      ).toBe(2000);
      expect(allocations.some((entry) => entry.bookingPaymentId === "other-room-credit")).toBe(
        false,
      );
      expect(bookingPayments[0].receivedAmount.toNumber()).toBe(2000);
      expect(close).toHaveBeenCalledTimes(2);
      expect(tx.payment.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ confirmedAt: receivedAt }),
        }),
      );
    });
  });
});

describe("Checkout expected balance guard", () => {
  function guardedFixture(existingBalance?: number, breakfastDate?: string) {
    const folio = {
      id: "folio-1",
      hotelId: "hotel-1",
      stayId: "stay-1",
      status: FolioStatus.OPEN,
      currency: "VND",
      hotel: { id: "hotel-1" },
      room: {},
      stay: {
        breakfastOrders: breakfastDate
          ? [
              {
                serviceDate: breakfastDate,
                servingSlot: "06:30-07:30",
                hotel: { timezone: "Asia/Ho_Chi_Minh" },
              },
            ]
          : [],
      },
    };
    const invoice = {
      id: "invoice-1",
      stayId: "stay-1",
      status: InvoiceStatus.ISSUED,
      totalAmount: new Prisma.Decimal(200000),
      balanceAmount: new Prisma.Decimal(existingBalance ?? 200000),
    };
    const tx = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([]),
      folio: { findFirst: jest.fn().mockResolvedValue(folio), update: jest.fn() },
      invoice: {
        findFirst: jest.fn().mockResolvedValue(existingBalance === undefined ? null : invoice),
        create: jest.fn().mockResolvedValue(invoice),
      },
      folioItem: {
        findMany: jest.fn().mockResolvedValue([
          {
            itemType: FolioItemType.ROOM_CHARGE,
            subtotalSnapshot: new Prisma.Decimal(200000),
            taxAmountSnapshot: new Prisma.Decimal(0),
            discountAmountSnapshot: new Prisma.Decimal(0),
            totalSnapshot: new Prisma.Decimal(200000),
          },
        ]),
      },
      guestStay: { updateMany: jest.fn() },
      guestBreakfastOrder: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) },
    };
    const prisma = {
      invoice: {
        findFirst: jest.fn().mockResolvedValue(existingBalance === undefined ? null : invoice),
      },
      folio: { updateMany: jest.fn() },
      $transaction: jest.fn((cb: (transaction: typeof tx) => Promise<unknown>) => cb(tx)),
    };
    const service = createService(prisma);
    Reflect.set(service, "ensureFolioExists", jest.fn().mockResolvedValue(folio));
    jest.spyOn(service, "validateFolioForCheckout").mockResolvedValue(undefined as never);
    Reflect.set(service, "reconcileStayServiceRequests", jest.fn().mockResolvedValue(undefined));
    Reflect.set(service, "ensureRoomChargeFolioItem", jest.fn().mockResolvedValue(undefined));
    Reflect.set(service, "applyBookingDepositsToInvoice", jest.fn().mockResolvedValue(invoice));
    return { service, tx, prisma, invoice };
  }

  describe("breakfast at checkout", () => {
    beforeEach(() => {
      jest.useFakeTimers().setSystemTime(new Date("2026-07-18T17:00:00.000Z"));
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    it.each([undefined, 200000])(
      "blocks today's meal at local midnight before creating or reusing an invoice (%s)",
      async (existingBalance) => {
        const f = guardedFixture(existingBalance, "2026-07-19");
        await expect(
          f.service.issueInvoice("user-1", "role", "hotel-1", "folio-1", {
            isEarlyDeparture: true,
          }),
        ).rejects.toThrow("Bữa sáng ngày 19/07/2026, khung 06:30-07:30");
        expect(f.tx.invoice.create).not.toHaveBeenCalled();
        expect(f.tx.guestBreakfastOrder.updateMany).not.toHaveBeenCalled();
        expect(f.tx.folio.update).not.toHaveBeenCalled();
        expect(f.tx.guestStay.updateMany).not.toHaveBeenCalled();
      },
    );

    it("cancels only this stay's future open meals without adding them to the invoice", async () => {
      const f = guardedFixture(undefined, "2026-07-20");
      await f.service.issueInvoice("user-1", "role", "hotel-1", "folio-1", {
        isEarlyDeparture: true,
      });
      expect(f.tx.guestBreakfastOrder.updateMany).toHaveBeenCalledWith({
        where: {
          hotelId: "hotel-1",
          stayId: "stay-1",
          status: { in: ["SUBMITTED", "CONFIRMED", "PREPARING"] },
          serviceDate: { gte: "2026-07-20" },
        },
        data: {
          status: "CANCELLED",
          cancelReason: expect.any(String),
          cancelledAt: expect.any(Date),
          withdrawnAt: expect.any(Date),
          updatedByUserId: "user-1",
        },
      });
      const { data } = f.tx.invoice.create.mock.calls[0][0];
      expect(data.totalAmount.toString()).toBe("200000");
      expect(data.invoiceSnapshotJson.stay).not.toHaveProperty("breakfastOrders");
    });
  });

  it.each([0, 1, 200001])(
    "rejects mismatched expected balance %s on reused invoice before state changes",
    async (expectedBalanceAmount) => {
      const f = guardedFixture(200000);
      await expect(
        f.service.issueInvoice("user-1", "role", "hotel-1", "folio-1", { expectedBalanceAmount }),
      ).rejects.toThrow("CHECKOUT_BALANCE_CHANGED");
      expect(f.prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
      expect(f.prisma.folio.updateMany).not.toHaveBeenCalled();
      expect(f.tx.folio.update).not.toHaveBeenCalled();
      expect(f.tx.guestStay.updateMany).not.toHaveBeenCalled();
      expect(f.tx.invoice.create).not.toHaveBeenCalled();
    },
  );

  it("uses post-deposit balance and aborts transaction when it differs from submitted balance", async () => {
    const f = guardedFixture();
    Reflect.set(
      f.service,
      "applyBookingDepositsToInvoice",
      jest.fn().mockResolvedValue({
        ...f.invoice,
        balanceAmount: new Prisma.Decimal(150000),
      }),
    );
    await expect(
      f.service.issueInvoice("user-1", "role", "hotel-1", "folio-1", {
        expectedBalanceAmount: 200000,
      }),
    ).rejects.toThrow("CHECKOUT_BALANCE_CHANGED");
    expect(f.tx.folio.update).not.toHaveBeenCalled();
    expect(f.tx.guestStay.updateMany).not.toHaveBeenCalled();
  });

  it("accepts an exact balance, preserving existing checkout flow", async () => {
    const f = guardedFixture(200000);
    await expect(
      f.service.issueInvoice("user-1", "role", "hotel-1", "folio-1", {
        expectedBalanceAmount: 200000,
      }),
    ).resolves.toMatchObject({ id: "invoice-1" });
    expect(f.tx.folio.update).toHaveBeenCalledTimes(1);
  });

  it("accepts zero balance only when the acknowledged invoice also has zero balance", async () => {
    const f = guardedFixture(0);
    await expect(
      f.service.issueInvoice("user-1", "role", "hotel-1", "folio-1", { expectedBalanceAmount: 0 }),
    ).resolves.toMatchObject({ balanceAmount: new Prisma.Decimal(0) });
  });
});

describe("Invoice expected amount request validation", () => {
  it.each([-1, NaN, Infinity, "200000", null])(
    "rejects invalid expected amount %s before service dispatch",
    async (expectedBalanceAmount) => {
      const service = { issueInvoice: jest.fn() };
      const controller = new FolioController(service as never);
      await expect(
        controller.issueInvoice(
          { user: { userId: "user-1", roleId: "role" } } as never,
          "hotel-1",
          "folio-1",
          { expectedBalanceAmount },
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(service.issueInvoice).not.toHaveBeenCalled();
    },
  );

  it("preserves zero expected amount through the controller boundary", async () => {
    const service = { issueInvoice: jest.fn().mockResolvedValue({ id: "invoice-1" }) };
    const controller = new FolioController(service as never);
    await controller.issueInvoice(
      { user: { userId: "user-1", roleId: "role" } } as never,
      "hotel-1",
      "folio-1",
      { expectedBalanceAmount: 0 },
    );
    expect(service.issueInvoice).toHaveBeenCalledWith("user-1", "role", "hotel-1", "folio-1", {
      reconciliations: [],
      expectedBalanceAmount: 0,
    });
  });
});

describe("Checkout active folio lookup & deposit summary parity", () => {
  it("BillingRepository.findActiveFoliosByStay matches both OPEN and CHECKOUT_PENDING folios", async () => {
    const findMany = jest
      .fn()
      .mockResolvedValue([{ id: "folio-pending", status: FolioStatus.CHECKOUT_PENDING }]);
    const repository = new BillingRepository({ folio: { findMany } } as never);

    const rows = await repository.findActiveFoliosByStay("hotel-1", "stay-1");

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          hotelId: "hotel-1",
          stayId: "stay-1",
          status: { in: [FolioStatus.OPEN, FolioStatus.CHECKOUT_PENDING] },
        },
      }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe(FolioStatus.CHECKOUT_PENDING);
  });

  it("getFolioSummary computes estimatedDepositAmount for OPEN folios without mutating DB", async () => {
    const prisma = {
      guestRequest: { findMany: jest.fn().mockResolvedValue([]) },
      bookingPaymentAllocation: {
        findMany: jest.fn().mockResolvedValue([{ allocatedAmount: new Prisma.Decimal(1_500_000) }]),
      },
      bookingPayment: {
        findMany: jest.fn().mockResolvedValue([
          {
            receivedAmount: new Prisma.Decimal(2_000_000),
            allocations: [{ allocatedAmount: new Prisma.Decimal(1_500_000) }],
          },
        ]),
      },
    };
    const repository = {
      getFolioSummary: jest.fn().mockResolvedValue({
        latestItemPostedAt: null,
        grouped: [],
        folio: {
          id: "folio-open-dep",
          hotelId: "hotel-1",
          stayId: "stay-1",
          folioNumber: "FOL-DEP",
          status: FolioStatus.OPEN,
          currency: "VND",
          subtotalAmount: new Prisma.Decimal(5_000_000),
          taxAmount: new Prisma.Decimal(0),
          discountAmount: new Prisma.Decimal(0),
          totalAmount: new Prisma.Decimal(5_000_000),
          updatedAt: new Date("2026-11-26T00:00:00.000Z"),
          stay: {
            id: "stay-1",
            reservationId: "res-1",
            reservation: { id: "res-1", groupId: "grp-1" },
          },
        },
      }),
    };
    const service = createService(prisma, repository);

    const summary = await service.getFolioSummary(
      "user-1",
      "active-role",
      "hotel-1",
      "folio-open-dep",
    );

    expect(summary.estimatedDepositAmount).toBe(2_000_000);
    expect(summary.total).toEqual(new Prisma.Decimal(5_000_000));
  });
});

describe("Hourly checkout effectiveCheckOutAt & audit timing", () => {
  it("confirmManualPayment uses invoiceSnapshotJson.checkoutTiming.effectiveCheckOutAt for GuestStay.checkedOutAt while keeping recordedAt in DomainEvent", async () => {
    const effectiveCheckOutAt = new Date("2026-12-06T09:00:00.000Z");
    const checkInAt = new Date("2026-12-06T07:00:00.000Z");
    const payment = { id: "payment-hourly", status: PaymentStatus.SUCCEEDED };
    const tx = {
      ...checkoutHousekeepingTx(),
      $queryRawUnsafe: jest.fn().mockResolvedValue([]),
      invoice: {
        findFirst: jest.fn().mockResolvedValue({
          id: "invoice-hourly",
          hotelId: "hotel-1",
          folioId: "folio-1",
          stayId: "stay-1",
          status: InvoiceStatus.ISSUED,
          paidAmount: new Prisma.Decimal(0),
          balanceAmount: new Prisma.Decimal(0),
          currency: "VND",
          invoiceSnapshotJson: {
            checkoutTiming: {
              effectiveCheckOutAt: effectiveCheckOutAt.toISOString(),
              hourlyCheckoutMode: "ON_TIME",
              recordedAt: "2026-12-06T12:30:00.000Z",
            },
          },
          stay: { roomId: "room-1", checkedInAt: checkInAt },
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      payment: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue(payment),
      },
      folio: { update: jest.fn().mockResolvedValue({}) },
      guestStay: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      hotel: { findUniqueOrThrow: jest.fn().mockResolvedValue({ tenantId: "tenant-1" }) },
      domainEvent: { create: jest.fn().mockResolvedValue({ id: "checkout-event" }) },
      guestSession: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      room: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const prisma = {
      invoice: {
        findFirst: jest.fn().mockResolvedValue({ balanceAmount: new Prisma.Decimal(0) }),
      },
      $transaction: jest.fn((callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const eventPublisher = { publishConversationClosed: jest.fn() };
    const service = createService(prisma, {}, eventPublisher);
    jest
      .spyOn(service, "getInvoiceDetail")
      .mockResolvedValue({ invoice: { id: "invoice-hourly" } } as never);

    await service.confirmManualPayment("staff-1", "frontdesk-role", "hotel-1", "invoice-hourly", {
      method: PaymentMethod.CASH,
    });

    expect(tx.guestStay.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: GuestStayStatus.CHECKED_OUT,
          checkedOutAt: effectiveCheckOutAt,
        }),
      }),
    );
    expect(tx.domainEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventType: "GUEST_CHECKED_OUT",
          payload: expect.objectContaining({
            checkedOutAt: effectiveCheckOutAt.toISOString(),
            hourlyCheckoutMode: "ON_TIME",
            recordedAt: expect.any(String),
          }),
        }),
      }),
    );
  });

  it("issueInvoice rejects effectiveCheckOutAt before check-in or in the future", async () => {
    const checkedInAt = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const makeTx = () => ({
      $queryRawUnsafe: jest.fn().mockResolvedValue([]),
      folio: {
        findFirst: jest.fn().mockResolvedValue({
          id: "folio-1",
          hotelId: "hotel-1",
          stayId: "stay-1",
          roomId: "room-1",
          folioNumber: "FOL-1",
          status: FolioStatus.OPEN,
          currency: "VND",
          openedAt: checkedInAt,
          hotel: { id: "hotel-1", name: "Test Hotel" },
          room: { id: "room-1", roomNumber: "201", price: new Prisma.Decimal(500_000) },
          stay: {
            id: "stay-1",
            billingMode: "HOURLY",
            hourlyDurationHours: 2,
            nightlyRateSnapshot: new Prisma.Decimal(250_000),
            plannedCheckInAt: checkedInAt,
            checkedInAt,
            plannedCheckOutAt: new Date(checkedInAt.getTime() + 2 * 60 * 60 * 1000),
          },
        }),
      },
      invoice: { findFirst: jest.fn().mockResolvedValue(null) },
      guestRequest: { findMany: jest.fn().mockResolvedValue([]) },
    });

    const prisma = {
      invoice: { findFirst: jest.fn().mockResolvedValue(null) },
      folioItem: { findFirst: jest.fn().mockResolvedValue(null) },
      guestRequest: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn((callback: (client: any) => Promise<unknown>) => callback(makeTx())),
    };
    const repository = {
      getFolioSummary: jest.fn().mockResolvedValue({
        latestItemPostedAt: null,
        grouped: [],
        folio: {
          id: "folio-1",
          hotelId: "hotel-1",
          stayId: "stay-1",
          folioNumber: "FOL-1",
          status: FolioStatus.OPEN,
          currency: "VND",
          subtotalAmount: new Prisma.Decimal(0),
          taxAmount: new Prisma.Decimal(0),
          discountAmount: new Prisma.Decimal(0),
          totalAmount: new Prisma.Decimal(0),
          updatedAt: checkedInAt,
          room: { roomNumber: "201", price: new Prisma.Decimal(500_000) },
          stay: {
            id: "stay-1",
            billingMode: "HOURLY",
            hourlyDurationHours: 2,
            nightlyRateSnapshot: new Prisma.Decimal(250_000),
            plannedCheckInAt: checkedInAt,
            checkedInAt,
            plannedCheckOutAt: new Date(checkedInAt.getTime() + 2 * 60 * 60 * 1000),
          },
        },
      }),
    };
    const service = createService(prisma, repository);

    await expect(
      service.issueInvoice("staff-1", "frontdesk-role", "hotel-1", "folio-1", {
        effectiveCheckOutAt: new Date(checkedInAt.getTime() - 60_000),
        hourlyCheckoutMode: "ADJUSTED",
      }),
    ).rejects.toThrow("Thời gian trả phòng phải sau thời gian nhận phòng");

    await expect(
      service.issueInvoice("staff-1", "frontdesk-role", "hotel-1", "folio-1", {
        effectiveCheckOutAt: new Date(Date.now() + 30 * 60_000),
        hourlyCheckoutMode: "ADJUSTED",
      }),
    ).rejects.toThrow("Thời gian trả phòng không được lớn hơn thời điểm hiện tại");
  });

  it("issueInvoice applies checkout adjustments while keeping early-departure/adjusted overrides on-time when forReceivable is true", async () => {
    const now = new Date("2026-12-06T12:00:00.000Z");
    jest.useFakeTimers();
    jest.setSystemTime(now);
    try {
      const checkedInAt = new Date("2026-12-05T14:00:00.000Z");
      const plannedCheckOutAt = new Date("2026-12-07T12:00:00.000Z");
      const baseItem = {
        id: "item-room-1",
        itemType: FolioItemType.ROOM_CHARGE,
        subtotalSnapshot: new Prisma.Decimal(4_400_000),
        taxAmountSnapshot: new Prisma.Decimal(0),
        discountAmountSnapshot: new Prisma.Decimal(0),
        totalSnapshot: new Prisma.Decimal(4_400_000),
        currency: "VND",
      };
      const surchargeItem = {
        id: "item-surcharge-1",
        itemType: FolioItemType.MANUAL_CHARGE,
        subtotalSnapshot: new Prisma.Decimal(50_000),
        taxAmountSnapshot: new Prisma.Decimal(0),
        discountAmountSnapshot: new Prisma.Decimal(0),
        totalSnapshot: new Prisma.Decimal(50_000),
        currency: "VND",
      };
      const discountItem = {
        id: "item-discount-1",
        itemType: FolioItemType.DISCOUNT,
        subtotalSnapshot: new Prisma.Decimal(0),
        taxAmountSnapshot: new Prisma.Decimal(0),
        discountAmountSnapshot: new Prisma.Decimal(660_000),
        totalSnapshot: new Prisma.Decimal(660_000),
        currency: "VND",
      };

      const createTx = () => {
        const createdAdjustments: Array<typeof surchargeItem | typeof discountItem> = [];
        return {
          ...checkoutHousekeepingTx(),
          $queryRawUnsafe: jest.fn().mockResolvedValue([]),
          folio: {
            findFirst: jest.fn().mockResolvedValue({
              id: "folio-1",
              hotelId: "hotel-1",
              stayId: "stay-1",
              roomId: "room-1",
              folioNumber: "FOL-1",
              status: FolioStatus.OPEN,
              currency: "VND",
              openedAt: checkedInAt,
              hotel: { id: "hotel-1", name: "Test Hotel" },
              room: { id: "room-1", roomNumber: "302", price: new Prisma.Decimal(2_200_000) },
              stay: {
                id: "stay-1",
                billingMode: "NIGHTLY",
                nightlyRateSnapshot: new Prisma.Decimal(2_200_000),
                plannedCheckInAt: checkedInAt,
                checkedInAt,
                plannedCheckOutAt,
              },
            }),
            update: jest.fn().mockResolvedValue({}),
          },
          invoice: {
            findFirst: jest.fn().mockResolvedValue(null),
            create: jest.fn().mockImplementation(async ({ data }: any) => ({
              id: "inv-rec-1",
              ...data,
            })),
          },
          folioItem: {
            findFirst: jest.fn().mockImplementation(async ({ where }: any) => {
              if (where?.itemType === FolioItemType.ROOM_CHARGE) return baseItem;
              return null;
            }),
            findMany: jest.fn().mockImplementation(async () => [baseItem, ...createdAdjustments]),
            create: jest.fn().mockImplementation(async ({ data }: any) => {
              const item = data.itemType === FolioItemType.DISCOUNT ? discountItem : surchargeItem;
              createdAdjustments.push(item);
              return item;
            }),
            update: jest.fn().mockResolvedValue(baseItem),
          },
          guestRequest: { findMany: jest.fn().mockResolvedValue([]) },
          guestStay: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
          bookingPayment: { findMany: jest.fn().mockResolvedValue([]) },
          bookingPaymentAllocation: { findMany: jest.fn().mockResolvedValue([]) },
        };
      };

      const tx = createTx();
      const prisma = {
        invoice: { findFirst: jest.fn().mockResolvedValue(null) },
        $transaction: jest.fn((callback: (client: any) => Promise<unknown>) => callback(tx)),
      };
      const repository = {
        getFolioSummary: jest.fn().mockResolvedValue({
          latestItemPostedAt: null,
          grouped: [],
          folio: {
            id: "folio-1",
            hotelId: "hotel-1",
            stayId: "stay-1",
            folioNumber: "FOL-1",
            status: FolioStatus.OPEN,
            currency: "VND",
            subtotalAmount: new Prisma.Decimal(4_400_000),
            taxAmount: new Prisma.Decimal(0),
            discountAmount: new Prisma.Decimal(0),
            totalAmount: new Prisma.Decimal(4_400_000),
            updatedAt: now,
          },
        }),
      };
      const service = createService(prisma, repository);

      const invoice = await service.issueInvoice(
        "staff-1",
        "frontdesk-role",
        "hotel-1",
        "folio-1",
        {
          forReceivable: true,
          isEarlyDeparture: true,
          hourlyCheckoutMode: "ADJUSTED",
          expectedBalanceAmount: 3_790_000,
          adjustments: [
            {
              clientRequestId: "surcharge-rec-1",
              itemType: "MANUAL_CHARGE",
              name: "Phụ thu nhận phòng sớm",
              amount: 50_000,
              quantity: 1,
            },
            {
              clientRequestId: "discount-rec-1",
              itemType: "DISCOUNT",
              name: "Giảm giá 15%",
              amount: 660_000,
              quantity: 1,
            },
          ],
        },
      );

      expect(tx.folioItem.create).toHaveBeenCalledTimes(2);
      expect(tx.folioItem.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            quantity: 2,
            totalSnapshot: new Prisma.Decimal(4_400_000),
          }),
        }),
      );
      expect(invoice.totalAmount).toEqual(new Prisma.Decimal(3_790_000));
      expect(invoice.balanceAmount).toEqual(new Prisma.Decimal(3_790_000));

      // Client expecting the unadjusted balance (4,400,000) when adjustments apply must fail closed
      const txMismatch = createTx();
      prisma.$transaction = jest.fn((callback: (client: any) => Promise<unknown>) =>
        callback(txMismatch),
      );
      await expect(
        service.issueInvoice("staff-1", "frontdesk-role", "hotel-1", "folio-1", {
          forReceivable: true,
          expectedBalanceAmount: 4_400_000,
          adjustments: [
            {
              clientRequestId: "discount-rec-2",
              itemType: "DISCOUNT",
              name: "Giảm giá 15%",
              amount: 610_000,
              quantity: 1,
            },
          ],
        }),
      ).rejects.toThrow(ConflictException);
    } finally {
      jest.useRealTimers();
    }
  });

  it("BillingRepository.listFolios orders OPEN folios first before CHECKOUT_PENDING and CLOSED", async () => {
    const count = jest.fn().mockResolvedValue(0);
    const findMany = jest.fn().mockResolvedValue([]);
    const repository = new BillingRepository({ folio: { count, findMany } } as never);

    await repository.listFolios({
      hotelId: "hotel-1",
      includeSummary: false,
      skip: 0,
      take: 25,
    });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ status: "asc" }, { createdAt: "desc" }, { id: "desc" }],
      }),
    );
  });

  it("REG-AUD-002: blocks checkout invoice with OTA_PAYMENT_RECONCILIATION_REQUIRED when paymentCollect=OTA has no BookingPayment", async () => {
    const tx = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([]),
      folio: {
        findFirst: jest.fn().mockResolvedValue({
          id: "folio-ota-unreconciled",
          hotelId: "hotel-1",
          stayId: "stay-ota-1",
          roomId: "room-1",
          folioNumber: "F-OTA-1",
          status: FolioStatus.OPEN,
          currency: "VND",
          hotel: { id: "hotel-1", name: "VietSage Hotel" },
          room: { id: "room-1", roomNumber: "101" },
          stay: {
            id: "stay-ota-1",
            reservationId: "res-ota-1",
            checkedInAt: new Date("2026-12-09T07:00:00Z"),
            plannedCheckInAt: new Date("2026-12-09T07:00:00Z"),
            plannedCheckOutAt: new Date("2026-12-11T05:00:00Z"),
          },
        }),
      },
      reservation: {
        findUnique: jest.fn().mockResolvedValue({
          paymentCollect: "OTA",
          otaPrepaidAmount: new Prisma.Decimal(2500000),
          groupId: null,
        }),
      },
      bookingPayment: {
        count: jest.fn().mockResolvedValue(0),
      },
      bookingPaymentAllocation: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const prisma = {
      invoice: { findFirst: jest.fn().mockResolvedValue(null) },
      folioItem: { findMany: jest.fn().mockResolvedValue([]) },
      guestRequest: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    };
    const repository = {
      getFolioSummary: jest.fn().mockResolvedValue({
        folio: {
          id: "folio-ota-unreconciled",
          hotelId: "hotel-1",
          stayId: "stay-ota-1",
          roomId: "room-1",
          status: FolioStatus.OPEN,
          currency: "VND",
          totalAmount: new Prisma.Decimal(0),
          subtotalAmount: new Prisma.Decimal(0),
          taxAmount: new Prisma.Decimal(0),
          discountAmount: new Prisma.Decimal(0),
          stay: {
            id: "stay-ota-1",
            reservationId: "res-ota-1",
            checkedInAt: new Date("2026-12-09T07:00:00Z"),
            plannedCheckInAt: new Date("2026-12-09T07:00:00Z"),
            plannedCheckOutAt: new Date("2026-12-11T05:00:00Z"),
            nightlyRateSnapshot: 1250000,
          },
          room: { id: "room-1", roomNumber: "101" },
          items: [],
          invoices: [],
        },
        grouped: [],
        totals: {
          subtotalAmount: new Prisma.Decimal(0),
          taxAmount: new Prisma.Decimal(0),
          discountAmount: new Prisma.Decimal(0),
          totalAmount: new Prisma.Decimal(0),
        },
      }),
    };
    const billingService = createService(prisma, repository);

    await expect(
      billingService.issueInvoice("user-1", "role-1", "hotel-1", "folio-ota-unreconciled"),
    ).rejects.toThrow("OTA_PAYMENT_RECONCILIATION_REQUIRED");
  });

  it("calculateEstimatedRoomCharge preserves prior room rate and applies new rate from room-move date (2M + 1.5M = 3.5M)", () => {
    const service = createService({});
    const folio = {
      currency: "VND",
      metadataJson: {
        roomRateSegments: [
          { effectiveFromYmd: "2026-12-27", nightlyRate: 1000000, roomNumber: "101" },
          { effectiveFromYmd: "2026-12-29", nightlyRate: 1500000, roomNumber: "102" },
        ],
      },
      room: { roomNumber: "102", price: 1500000 },
      stay: {
        checkedInAt: new Date("2026-12-27T07:00:00Z"),
        plannedCheckInAt: new Date("2026-12-27T07:00:00Z"),
        plannedCheckOutAt: new Date("2026-12-30T05:00:00Z"),
        checkedOutAt: new Date("2026-12-30T05:00:00Z"),
        nightlyRateSnapshot: 1500000,
      },
    };

    const fullStay = service.calculateEstimatedRoomCharge(folio);
    expect(fullStay.nights).toBe(3);
    expect(fullStay.subtotal.toNumber()).toBe(3500000);

    const earlyAfter2Nights = service.calculateEstimatedRoomCharge(
      {
        ...folio,
        stay: {
          ...folio.stay,
          checkedOutAt: new Date("2026-12-29T04:00:00Z"),
        },
      },
      { isEarlyDeparture: true },
    );
    expect(earlyAfter2Nights.nights).toBe(2);
    expect(earlyAfter2Nights.subtotal.toNumber()).toBe(2000000);
  });
});
