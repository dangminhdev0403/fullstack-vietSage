import { Injectable } from "@nestjs/common";
import { FolioStatus, Prisma } from "@prisma/client";
import { firstOpenBreakfast } from "../../../breakfast/breakfast-stay-public";
import { PrismaService } from "../../../../prisma/prisma.service";

export const folioListSelect = {
  id: true,
  hotelId: true,
  stayId: true,
  roomId: true,
  folioNumber: true,
  status: true,
  currency: true,
  subtotalAmount: true,
  taxAmount: true,
  discountAmount: true,
  totalAmount: true,
  openedAt: true,
  checkoutStartedAt: true,
  closedAt: true,
  metadataJson: true,
  createdAt: true,
  updatedAt: true,
  room: {
    select: {
      id: true,
      roomNumber: true,
      price: true,
      roomType: { select: { id: true, name: true, basePrice: true } },
    },
  },
  stay: {
    select: {
      id: true,
      reservationCode: true,
      guestDisplayName: true,
      guestPhone: true,
      status: true,
      checkedInAt: true,
      checkedOutAt: true,
      plannedCheckInAt: true,
      plannedCheckOutAt: true,
      billingMode: true,
      hourlyDurationHours: true,
      baseNightlyRateSnapshot: true,
      nightlyRateSnapshot: true,
      reservationId: true,
      reservation: {
        select: {
          id: true,
          reservationCode: true,
          bookingChannel: true,
          groupId: true,
          groupCode: true,
          group: { select: { groupCode: true, leadGuestName: true } },
          sourceCategory: true,
          sourcePartner: { select: { id: true, name: true, code: true } },
          nightlyRateSnapshot: true,
          baseNightlyRateSnapshot: true,
          chargeLines: {
            where: { lineType: "ROOM_NIGHT" },
            select: {
              id: true,
              lineType: true,
              serviceDate: true,
              unitPriceSnapshot: true,
              totalSnapshot: true,
            },
          },
        },
      },
    },
  },
  invoices: {
    select: {
      id: true,
      invoiceNumber: true,
      status: true,
      totalAmount: true,
      paidAmount: true,
      balanceAmount: true,
    },
    orderBy: [{ issuedAt: "desc" }, { id: "desc" }],
    take: 1,
  },
  items: {
    where: { itemType: "ROOM_CHARGE", voidedAt: null },
    select: { id: true, totalSnapshot: true },
  },
  hotelReceivables: {
    select: {
      id: true,
      debtorName: true,
      debtorType: true,
      originalAmount: true,
      paidAmount: true,
      outstandingAmount: true,
      status: true,
      debtorPartner: { select: { id: true, name: true, code: true } },
    },
    take: 1,
  },
} satisfies Prisma.FolioSelect;

export const folioDetailInclude = {
  room: {
    select: {
      id: true,
      roomNumber: true,
      floor: true,
      status: true,
      price: true,
      roomType: { select: { id: true, name: true, basePrice: true } },
    },
  },
  stay: {
    select: {
      id: true,
      reservationCode: true,
      guestDisplayName: true,
      guestPhone: true,
      status: true,
      plannedCheckInAt: true,
      plannedCheckOutAt: true,
      checkedInAt: true,
      checkedOutAt: true,
      billingMode: true,
      hourlyDurationHours: true,
      baseNightlyRateSnapshot: true,
      nightlyRateSnapshot: true,
      reservationId: true,
      reservation: {
        select: {
          id: true,
          reservationCode: true,
          bookingChannel: true,
          sourceCategory: true,
          sourcePartner: { select: { id: true, name: true, code: true } },
          nightlyRateSnapshot: true,
          baseNightlyRateSnapshot: true,
          chargeLines: {
            where: { lineType: "ROOM_NIGHT" },
            select: {
              id: true,
              lineType: true,
              serviceDate: true,
              unitPriceSnapshot: true,
              totalSnapshot: true,
            },
          },
        },
      },
    },
  },
  createdBy: { select: { id: true, fullName: true, email: true } },
  closedBy: { select: { id: true, fullName: true, email: true } },
} satisfies Prisma.FolioInclude;

export const folioItemListInclude = {
  serviceItem: { select: { id: true, name: true } },
  guestRequest: { select: { id: true, status: true, title: true } },
  postedBy: { select: { id: true, fullName: true, email: true } },
} satisfies Prisma.FolioItemInclude;

export const invoiceDetailInclude = {
  folio: { select: { id: true, folioNumber: true, status: true } },
  stay: {
    select: {
      id: true,
      guestDisplayName: true,
      checkedInAt: true,
      checkedOutAt: true,
      plannedCheckInAt: true,
      plannedCheckOutAt: true,
      room: { select: { id: true, roomNumber: true } },
    },
  },
} satisfies Prisma.InvoiceInclude;

@Injectable()
export class BillingRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listFolios(input: {
    hotelId: string;
    status?: FolioStatus;
    exactStatus?: FolioStatus;
    q?: string;
    groupId?: string;
    groupCode?: string;
    folioId?: string;
    stayId?: string;
    roomId?: string;
    roomNumber?: string;
    allowedRoomIds?: string[] | null;
    includeSummary?: boolean;
    skip: number;
    take: number;
  }) {
    const roomScope = input.allowedRoomIds ? { roomId: { in: input.allowedRoomIds } } : {};
    const scopeWhere: Prisma.FolioWhereInput = {
      hotelId: input.hotelId,
      ...roomScope,
      status: { not: FolioStatus.VOID },
    };
    const rawSearchTerm = input.q?.trim();
    // SePay transfer notes use the compact booking code (for example
    // VSB261222ABC1), while the reservation itself displays VSB-261222-ABC1.
    // Search both forms so reception can use either value from the payment proof.
    const searchTerms = [rawSearchTerm, rawSearchTerm?.replace(/[^a-zA-Z0-9]/g, "")]
      .filter((term): term is string => Boolean(term))
      .filter((term, index, terms) => terms.indexOf(term) === index);
    const group = input.groupId
      ? { groupId: input.groupId }
      : input.groupCode
        ? {
            OR: [
              { groupId: null, groupCode: input.groupCode },
              { group: { groupCode: input.groupCode } },
            ],
          }
        : undefined;
    const where: Prisma.FolioWhereInput = {
      hotelId: input.hotelId,
      ...roomScope,
      status:
        input.exactStatus ??
        (input.status === FolioStatus.CLOSED
          ? { in: [FolioStatus.CLOSED, FolioStatus.CHECKOUT_PENDING] }
          : input.status),
      ...(input.folioId ? { id: input.folioId } : {}),
      ...(input.stayId ? { stayId: input.stayId } : {}),
      ...(input.roomId ? { AND: [{ roomId: input.roomId }] } : {}),
      ...(input.roomNumber
        ? { room: { roomNumber: { equals: input.roomNumber, mode: "insensitive" } } }
        : {}),
      ...(group ? { stay: { reservation: group } } : {}),
      ...(searchTerms.length > 0
        ? {
            OR: searchTerms.flatMap((term) => {
              const search = { contains: term, mode: "insensitive" } as const;
              return [
                { folioNumber: search },
                { room: { roomNumber: search } },
                { stay: { guestDisplayName: search } },
                { stay: { guestPhone: search } },
                { stay: { reservationCode: search } },
                { stay: { reservation: { groupCode: search } } },
                { stay: { reservation: { group: { groupCode: search } } } },
                { stay: { reservation: { group: { leadGuestName: search } } } },
                {
                  stay: {
                    reservation: {
                      bookingPayments: {
                        some: {
                          OR: [{ notes: search }, { transactionReference: search }],
                        },
                      },
                    },
                  },
                },
              ];
            }),
          }
        : {}),
    };

    const [total, rows, summaryRows] = await Promise.all([
      this.prisma.folio.count({ where }),
      this.prisma.folio.findMany({
        where,
        select: folioListSelect,
        orderBy: [{ status: "asc" }, { createdAt: "desc" }, { id: "desc" }],
        skip: input.skip,
        take: input.take,
      }),
      input.includeSummary === false
        ? Promise.resolve([])
        : this.prisma.folio.findMany({
            where: scopeWhere,
            select: {
              status: true,
              openedAt: true,
              createdAt: true,
              subtotalAmount: true,
              totalAmount: true,
              invoices: folioListSelect.invoices,
              items: folioListSelect.items,
              room: folioListSelect.room,
              stay: folioListSelect.stay,
            },
          }),
    ]);

    return { total, rows, summaryRows };
  }

  async findFolioDetail(hotelId: string, folioId: string) {
    return this.prisma.folio.findFirst({
      where: { id: folioId, hotelId },
      include: folioDetailInclude,
    });
  }

  async findActiveFoliosByStay(hotelId: string, stayId: string) {
    return this.prisma.folio.findMany({
      where: {
        hotelId,
        stayId,
        status: { in: [FolioStatus.OPEN, FolioStatus.CHECKOUT_PENDING] },
      },
      select: folioListSelect,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
  }

  async folioExists(hotelId: string, folioId: string) {
    return this.prisma.folio.findFirst({
      where: { id: folioId, hotelId },
      select: { id: true, roomId: true },
    });
  }

  async listFolioItems(input: { hotelId: string; folioId: string; skip: number; take: number }) {
    const where: Prisma.FolioItemWhereInput = {
      hotelId: input.hotelId,
      folioId: input.folioId,
    };

    const [total, rows] = await Promise.all([
      this.prisma.folioItem.count({ where }),
      this.prisma.folioItem.findMany({
        where,
        include: folioItemListInclude,
        orderBy: [{ postedAt: "desc" }, { id: "desc" }],
        skip: input.skip,
        take: input.take,
      }),
    ]);

    return { total, rows };
  }

  async getFolioSummary(hotelId: string, folioId: string) {
    const folio = await this.prisma.folio.findFirst({
      where: { id: folioId, hotelId },
      select: {
        id: true,
        hotelId: true,
        stayId: true,
        folioNumber: true,
        status: true,
        currency: true,
        subtotalAmount: true,
        taxAmount: true,
        discountAmount: true,
        totalAmount: true,
        openedAt: true,
        metadataJson: true,
        createdAt: true,
        updatedAt: true,
        room: {
          select: {
            id: true,
            roomNumber: true,
            price: true,
            roomType: { select: { id: true, name: true, basePrice: true } },
          },
        },
        invoices: {
          select: {
            id: true,
            invoiceNumber: true,
            status: true,
            totalAmount: true,
            paidAmount: true,
            balanceAmount: true,
          },
          orderBy: [{ issuedAt: "desc" }, { id: "desc" }],
          take: 1,
        },
        stay: {
          select: {
            id: true,
            checkedInAt: true,
            checkedOutAt: true,
            plannedCheckInAt: true,
            plannedCheckOutAt: true,
            billingMode: true,
            hourlyDurationHours: true,
            baseNightlyRateSnapshot: true,
            nightlyRateSnapshot: true,
            breakfastOrders: firstOpenBreakfast(hotelId),
            reservationId: true,
            reservation: {
              select: {
                id: true,
                bookingChannel: true,
                groupId: true,
                nightlyRateSnapshot: true,
                baseNightlyRateSnapshot: true,
                chargeLines: {
                  where: { lineType: "ROOM_NIGHT" },
                  select: {
                    id: true,
                    lineType: true,
                    serviceDate: true,
                    unitPriceSnapshot: true,
                    totalSnapshot: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!folio) {
      return null;
    }

    const [grouped, latestItem] = await Promise.all([
      this.prisma.folioItem.groupBy({
        by: ["itemType"],
        where: { hotelId, folioId, voidedAt: null },
        _count: { _all: true },
      }),
      this.prisma.folioItem.aggregate({
        where: { hotelId, folioId, voidedAt: null },
        _max: { postedAt: true },
      }),
    ]);

    return { folio, grouped, latestItemPostedAt: latestItem._max.postedAt };
  }

  async findInvoiceDetail(hotelId: string, invoiceId: string) {
    const invoice = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, hotelId },
      include: invoiceDetailInclude,
    });

    if (!invoice) {
      return null;
    }

    const [items, payments] = await Promise.all([
      this.prisma.folioItem.findMany({
        where: { hotelId, folioId: invoice.folioId, voidedAt: null },
        orderBy: [{ postedAt: "asc" }, { id: "asc" }],
      }),
      this.prisma.payment.findMany({
        where: { hotelId, invoiceId: invoice.id },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      }),
    ]);

    return { invoice, items, payments };
  }
}
