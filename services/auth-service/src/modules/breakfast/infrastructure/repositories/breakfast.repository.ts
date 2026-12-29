import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  BreakfastCutoffMode,
  BreakfastDeliveryMode,
  BreakfastMenuCategoryType,
  BreakfastOrderStatus,
  FolioItemSourceType,
  FolioItemType,
  FolioStatus,
  GuestRequestBillingPostStatus,
  GuestStayStatus,
  Prisma,
  ServiceCatalogStatus,
} from "@prisma/client";
import { PrismaService } from "../../../../prisma/prisma.service";
import { startOfPlainDate } from "../../../../common/time/vietnam-temporal";
import {
  assertBreakfastOrderStatusTransition,
  canGuestModifyBreakfastOrder,
} from "../../domain/breakfast-policy";
import type {
  CreateBreakfastMenuItemInput,
  ListBreakfastMenuQueryInput,
  UpdateBreakfastConfigInput,
  UpdateBreakfastMenuItemInput,
} from "../../domain/schemas/breakfast.schema";

const orderDetailInclude = {
  items: {
    orderBy: { createdAt: "asc" as const },
  },
  room: {
    select: {
      id: true,
      roomNumber: true,
      floor: true,
      type: true,
    },
  },
  stay: {
    select: {
      id: true,
      guestDisplayName: true,
      guestPhone: true,
      reservationCode: true,
      status: true,
      checkedInAt: true,
      plannedCheckInAt: true,
      plannedCheckOutAt: true,
      checkedOutAt: true,
      reservation: {
        select: { guestCount: true },
      },
      _count: {
        select: { occupants: true },
      },
    },
  },
} satisfies Prisma.GuestBreakfastOrderInclude;

export type BreakfastOrderWithRelations = Prisma.GuestBreakfastOrderGetPayload<{
  include: typeof orderDetailInclude;
}>;

export type BreakfastMenuItemWithTranslations = Prisma.HotelBreakfastMenuItemGetPayload<{
  include: { translations: true };
}>;

@Injectable()
export class BreakfastRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findHotelMeta(hotelId: string) {
    return this.prisma.hotel.findUnique({
      where: { id: hotelId },
      select: {
        id: true,
        tenantId: true,
        name: true,
        timezone: true,
        googleSheetId: true,
      },
    });
  }

  async getConfig(hotelId: string) {
    return this.prisma.hotelBreakfastConfig.findUnique({
      where: { hotelId },
    });
  }

  async upsertConfig(hotelId: string, input: UpdateBreakfastConfigInput) {
    return this.prisma.hotelBreakfastConfig.upsert({
      where: { hotelId },
      create: {
        hotelId,
        isActive: input.isActive,
        serviceStartTime: input.serviceStartTime,
        serviceEndTime: input.serviceEndTime,
        timeSlotsJson: input.timeSlots,
        cutoffMode: input.cutoffMode as BreakfastCutoffMode,
        cutoffTime: input.cutoffTime,
        allowRestaurantDineIn: input.allowRestaurantDineIn,
        allowRoomDelivery: input.allowRoomDelivery,
        defaultNotice: input.defaultNotice?.trim() || null,
      },
      update: {
        isActive: input.isActive,
        serviceStartTime: input.serviceStartTime,
        serviceEndTime: input.serviceEndTime,
        timeSlotsJson: input.timeSlots,
        cutoffMode: input.cutoffMode as BreakfastCutoffMode,
        cutoffTime: input.cutoffTime,
        allowRestaurantDineIn: input.allowRestaurantDineIn,
        allowRoomDelivery: input.allowRoomDelivery,
        defaultNotice: input.defaultNotice?.trim() || null,
      },
    });
  }

  async listMenuItems(
    hotelId: string,
    query: ListBreakfastMenuQueryInput = {},
    options?: { activeOnly?: boolean },
  ): Promise<BreakfastMenuItemWithTranslations[]> {
    const q = query.q?.trim();
    return this.prisma.hotelBreakfastMenuItem.findMany({
      where: {
        hotelId,
        ...(options?.activeOnly
          ? { status: ServiceCatalogStatus.ACTIVE }
          : query.status
            ? { status: query.status as ServiceCatalogStatus }
            : {}),
        ...(query.categoryType
          ? { categoryType: query.categoryType as BreakfastMenuCategoryType }
          : {}),
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { description: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      include: { translations: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
  }

  async findMenuItemById(hotelId: string, itemId: string) {
    return this.prisma.hotelBreakfastMenuItem.findFirst({
      where: { id: itemId, hotelId },
      include: { translations: true },
    });
  }

  async createMenuItem(
    hotelId: string,
    input: CreateBreakfastMenuItemInput,
  ): Promise<BreakfastMenuItemWithTranslations> {
    return this.prisma.hotelBreakfastMenuItem.create({
      data: {
        hotelId,
        categoryType: input.categoryType as BreakfastMenuCategoryType,
        name: input.name,
        description: input.description?.trim() || null,
        imageUrl: input.imageUrl?.trim() || null,
        price: new Prisma.Decimal(input.price ?? 0),
        currency: (input.currency ?? "VND").toUpperCase(),
        dietaryTags: input.dietaryTags ?? [],
        maxQuantityPerOrder: input.maxQuantityPerOrder ?? 10,
        sortOrder: input.sortOrder ?? 0,
        isAvailableToday: input.isAvailableToday ?? true,
        status: (input.status ?? "ACTIVE") as ServiceCatalogStatus,
        translations:
          input.translations && input.translations.length > 0
            ? {
                create: input.translations.map((tr) => ({
                  locale: tr.locale,
                  name: tr.name,
                  description: tr.description?.trim() || null,
                })),
              }
            : undefined,
      },
      include: { translations: true },
    });
  }

  async updateMenuItem(
    hotelId: string,
    itemId: string,
    input: UpdateBreakfastMenuItemInput,
  ): Promise<BreakfastMenuItemWithTranslations | null> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.hotelBreakfastMenuItem.findFirst({
        where: { id: itemId, hotelId },
        select: { id: true },
      });
      if (!existing) {
        return null;
      }

      if (input.translations !== undefined) {
        await tx.hotelBreakfastMenuItemTranslation.deleteMany({
          where: { menuItemId: itemId },
        });
        if (input.translations.length > 0) {
          await tx.hotelBreakfastMenuItemTranslation.createMany({
            data: input.translations.map((tr) => ({
              menuItemId: itemId,
              locale: tr.locale,
              name: tr.name,
              description: tr.description?.trim() || null,
            })),
          });
        }
      }

      return tx.hotelBreakfastMenuItem.update({
        where: { id: itemId },
        data: {
          ...(input.categoryType !== undefined
            ? { categoryType: input.categoryType as BreakfastMenuCategoryType }
            : {}),
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined
            ? { description: input.description?.trim() || null }
            : {}),
          ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl?.trim() || null } : {}),
          ...(input.price !== undefined ? { price: new Prisma.Decimal(input.price) } : {}),
          ...(input.currency !== undefined ? { currency: input.currency.toUpperCase() } : {}),
          ...(input.dietaryTags !== undefined ? { dietaryTags: input.dietaryTags } : {}),
          ...(input.maxQuantityPerOrder !== undefined
            ? { maxQuantityPerOrder: input.maxQuantityPerOrder }
            : {}),
          ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
          ...(input.isAvailableToday !== undefined
            ? { isAvailableToday: input.isAvailableToday }
            : {}),
          ...(input.status !== undefined ? { status: input.status as ServiceCatalogStatus } : {}),
        },
        include: { translations: true },
      });
    });
  }

  async toggleMenuItemAvailability(hotelId: string, itemId: string, isAvailableToday: boolean) {
    const existing = await this.prisma.hotelBreakfastMenuItem.findFirst({
      where: { id: itemId, hotelId },
      select: { id: true },
    });
    if (!existing) return null;

    return this.prisma.hotelBreakfastMenuItem.update({
      where: { id: itemId },
      data: { isAvailableToday },
      include: { translations: true },
    });
  }

  async deleteMenuItem(hotelId: string, itemId: string): Promise<boolean> {
    const deleted = await this.prisma.hotelBreakfastMenuItem.deleteMany({
      where: { id: itemId, hotelId },
    });
    return deleted.count > 0;
  }

  async listScheduleForDate(hotelId: string, serviceDate: string, timeZone?: string | null) {
    const dayStart = startOfPlainDate(serviceDate, timeZone);

    const [orders, activeStays] = await Promise.all([
      this.prisma.guestBreakfastOrder.findMany({
        where: { hotelId, serviceDate },
        include: orderDetailInclude,
        orderBy: [{ servingSlot: "asc" }, { room: { roomNumber: "asc" } }, { createdAt: "asc" }],
      }),
      this.prisma.guestStay.findMany({
        where: {
          hotelId,
          status: { in: [GuestStayStatus.ACTIVE, GuestStayStatus.CHECKED_IN] },
          checkedOutAt: null,
          plannedCheckOutAt: { gte: dayStart },
        },
        select: {
          id: true,
          roomId: true,
          guestDisplayName: true,
          guestPhone: true,
          reservationCode: true,
          checkedInAt: true,
          plannedCheckInAt: true,
          plannedCheckOutAt: true,
          room: {
            select: {
              id: true,
              roomNumber: true,
              floor: true,
              type: true,
            },
          },
          reservation: {
            select: { guestCount: true },
          },
          _count: {
            select: { occupants: true },
          },
        },
        orderBy: [{ room: { roomNumber: "asc" } }],
      }),
    ]);

    return { orders, activeStays };
  }

  async findActiveStayInHotel(hotelId: string, stayId: string) {
    return this.prisma.guestStay.findFirst({
      where: {
        id: stayId,
        hotelId,
        status: { in: [GuestStayStatus.ACTIVE, GuestStayStatus.CHECKED_IN] },
        checkedOutAt: null,
      },
      select: {
        id: true,
        hotelId: true,
        roomId: true,
        guestDisplayName: true,
        checkedInAt: true,
        plannedCheckInAt: true,
        plannedCheckOutAt: true,
        reservation: { select: { guestCount: true } },
        _count: { select: { occupants: true } },
      },
    });
  }

  async listOrdersForStay(hotelId: string, stayId: string) {
    return this.prisma.guestBreakfastOrder.findMany({
      where: { hotelId, stayId },
      include: { items: { orderBy: { createdAt: "asc" } } },
      orderBy: { serviceDate: "asc" },
    });
  }

  async findOrderByIdInHotel(hotelId: string, orderId: string) {
    return this.prisma.guestBreakfastOrder.findFirst({
      where: { id: orderId, hotelId },
      include: orderDetailInclude,
    });
  }

  async findOrderForStayById(stayId: string, orderId: string) {
    return this.prisma.guestBreakfastOrder.findFirst({
      where: { id: orderId, stayId },
      include: { items: { orderBy: { createdAt: "asc" } } },
    });
  }

  async upsertOrderInTransaction(input: {
    hotelId: string;
    roomId: string;
    stayId: string;
    sessionId?: string | null;
    serviceDate: string;
    servingSlot: string;
    deliveryMode: BreakfastDeliveryMode;
    guestCountSnapshot: number;
    guestNote?: string | null;
    staffNote?: string | null;
    source: "GUEST_QR" | "STAFF";
    actorUserId?: string | null;
    items: Array<{ menuItemId: string; quantity: number; itemNote?: string | null }>;
  }): Promise<BreakfastOrderWithRelations> {
    return this.prisma.$transaction(
      async (tx) => {
        const existing = await tx.guestBreakfastOrder.findUnique({
          where: {
            stayId_serviceDate: {
              stayId: input.stayId,
              serviceDate: input.serviceDate,
            },
          },
        });

        if (existing) {
          if (existing.hotelId !== input.hotelId) {
            throw new NotFoundException("Không tìm thấy đơn bữa sáng");
          }
          if (
            input.source === "GUEST_QR" &&
            existing.status !== BreakfastOrderStatus.CANCELLED &&
            !canGuestModifyBreakfastOrder(existing.status)
          ) {
            throw new ConflictException(
              "Đơn bữa sáng đã được bếp tiếp nhận chuẩn bị hoặc đã phục vụ, không thể thay đổi",
            );
          }
          if (
            input.source === "STAFF" &&
            existing.status === BreakfastOrderStatus.SERVED
          ) {
            throw new ConflictException("Đơn bữa sáng đã phục vụ, không thể chỉnh sửa món");
          }
        }

        // Deduplicate & aggregate quantities if the same menuItemId appears multiple times
        const mergedItemsMap = new Map<
          string,
          { menuItemId: string; quantity: number; itemNote: string | null }
        >();
        for (const row of input.items) {
          const prev = mergedItemsMap.get(row.menuItemId);
          if (prev) {
            prev.quantity += row.quantity;
            if (row.itemNote?.trim()) {
              prev.itemNote = prev.itemNote
                ? `${prev.itemNote}; ${row.itemNote.trim()}`
                : row.itemNote.trim();
            }
          } else {
            mergedItemsMap.set(row.menuItemId, {
              menuItemId: row.menuItemId,
              quantity: row.quantity,
              itemNote: row.itemNote?.trim() || null,
            });
          }
        }

        const requestedIds = Array.from(mergedItemsMap.keys());
        const menuItems = await tx.hotelBreakfastMenuItem.findMany({
          where: {
            hotelId: input.hotelId,
            id: { in: requestedIds },
            status: ServiceCatalogStatus.ACTIVE,
            ...(input.source === "GUEST_QR" ? { isAvailableToday: true } : {}),
          },
        });

        const menuById = new Map(menuItems.map((m) => [m.id, m]));
        if (menuById.size !== requestedIds.length) {
          throw new BadRequestException(
            "Một số món ăn không tồn tại, không thuộc khách sạn này hoặc đã tạm hết",
          );
        }

        let totalAmount = new Prisma.Decimal(0);
        let currency = "VND";
        const orderItemCreates: Array<{
          menuItemId: string;
          itemNameSnapshot: string;
          categoryTypeSnapshot: BreakfastMenuCategoryType;
          unitPriceSnapshot: Prisma.Decimal;
          quantity: number;
          lineTotalSnapshot: Prisma.Decimal;
          itemNote: string | null;
        }> = [];

        for (const reqItem of mergedItemsMap.values()) {
          const menu = menuById.get(reqItem.menuItemId)!;
          if (reqItem.quantity > menu.maxQuantityPerOrder) {
            throw new BadRequestException(
              `Món "${menu.name}" chỉ cho phép tối đa ${menu.maxQuantityPerOrder} suất mỗi đơn`,
            );
          }
          const unitPrice = new Prisma.Decimal(menu.price);
          const lineTotal = unitPrice.mul(reqItem.quantity);
          totalAmount = totalAmount.add(lineTotal);
          currency = menu.currency || currency;
          orderItemCreates.push({
            menuItemId: menu.id,
            itemNameSnapshot: menu.name,
            categoryTypeSnapshot: menu.categoryType,
            unitPriceSnapshot: unitPrice,
            quantity: reqItem.quantity,
            lineTotalSnapshot: lineTotal,
            itemNote: reqItem.itemNote,
          });
        }

        const nextStatus =
          input.source === "STAFF"
            ? BreakfastOrderStatus.CONFIRMED
            : BreakfastOrderStatus.SUBMITTED;
        const now = new Date();

        let orderId: string;
        if (existing) {
          const updated = await tx.guestBreakfastOrder.update({
            where: { id: existing.id },
            data: {
              roomId: input.roomId,
              sessionId: input.sessionId ?? existing.sessionId,
              servingSlot: input.servingSlot,
              deliveryMode: input.deliveryMode,
              guestCountSnapshot: input.guestCountSnapshot,
              guestNote: input.guestNote !== undefined ? input.guestNote?.trim() || null : existing.guestNote,
              staffNote: input.staffNote !== undefined ? input.staffNote?.trim() || null : existing.staffNote,
              status:
                existing.status === BreakfastOrderStatus.CANCELLED ||
                existing.status === BreakfastOrderStatus.NO_SHOW
                  ? nextStatus
                  : input.source === "STAFF" && existing.status === BreakfastOrderStatus.SUBMITTED
                    ? BreakfastOrderStatus.CONFIRMED
                    : existing.status,
              totalAmount,
              currency,
              source: input.source,
              updatedByUserId: input.actorUserId ?? existing.updatedByUserId,
              confirmedAt:
                input.source === "STAFF" ? (existing.confirmedAt ?? now) : existing.confirmedAt,
              cancelledAt: null,
              cancelReason: null,
            },
            select: { id: true },
          });
          orderId = updated.id;
          await tx.guestBreakfastOrderItem.deleteMany({ where: { orderId } });
        } else {
          const created = await tx.guestBreakfastOrder.create({
            data: {
              hotelId: input.hotelId,
              roomId: input.roomId,
              stayId: input.stayId,
              sessionId: input.sessionId ?? null,
              serviceDate: input.serviceDate,
              servingSlot: input.servingSlot,
              deliveryMode: input.deliveryMode,
              guestCountSnapshot: input.guestCountSnapshot,
              guestNote: input.guestNote?.trim() || null,
              staffNote: input.staffNote?.trim() || null,
              status: nextStatus,
              totalAmount,
              currency,
              source: input.source,
              createdByUserId: input.actorUserId ?? null,
              updatedByUserId: input.actorUserId ?? null,
              confirmedAt: input.source === "STAFF" ? now : null,
            },
            select: { id: true },
          });
          orderId = created.id;
        }

        await tx.guestBreakfastOrderItem.createMany({
          data: orderItemCreates.map((item) => ({
            orderId,
            ...item,
          })),
        });

        return tx.guestBreakfastOrder.findUniqueOrThrow({
          where: { id: orderId },
          include: orderDetailInclude,
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async updateOrderStatusInTransaction(input: {
    hotelId: string;
    orderId: string;
    actorUserId: string;
    status: BreakfastOrderStatus;
    staffNote?: string | null;
    cancelReason?: string | null;
  }): Promise<BreakfastOrderWithRelations> {
    return this.prisma.$transaction(
      async (tx) => {
        const existing = await tx.guestBreakfastOrder.findFirst({
          where: { id: input.orderId, hotelId: input.hotelId },
          include: { items: true },
        });
        if (!existing) {
          throw new NotFoundException("Không tìm thấy đơn bữa sáng");
        }

        assertBreakfastOrderStatusTransition(existing.status, input.status);

        const now = new Date();
        let billingPostStatus = existing.billingPostStatus;
        let billingPostedAt = existing.billingPostedAt;
        let billingFolioItemId = existing.billingFolioItemId;

        if (
          input.status === BreakfastOrderStatus.SERVED &&
          new Prisma.Decimal(existing.totalAmount).gt(0) &&
          existing.billingPostStatus !== GuestRequestBillingPostStatus.POSTED
        ) {
          const folio = await tx.folio.findFirst({
            where: {
              hotelId: input.hotelId,
              stayId: existing.stayId,
              status: FolioStatus.OPEN,
            },
            select: { id: true, currency: true },
          });

          if (!folio) {
            throw new ConflictException(
              "Không tìm thấy hóa đơn lưu trú đang mở để ghi nhận phụ thu bữa sáng",
            );
          }

          if (folio.currency !== existing.currency) {
            throw new ConflictException(
              "Đơn vị tiền tệ của bữa sáng không khớp với hóa đơn lưu trú",
            );
          }

          const existingFolioItem = await tx.folioItem.findFirst({
            where: {
              folioId: folio.id,
              sourceType: FolioItemSourceType.BREAKFAST_ORDER,
              sourceId: existing.id,
            },
            select: { id: true },
          });

          if (existingFolioItem) {
            billingFolioItemId = existingFolioItem.id;
          } else {
            const totalDecimal = new Prisma.Decimal(existing.totalAmount);
            const zero = new Prisma.Decimal(0);
            const itemsSummary = existing.items
              .map((it) => `${it.itemNameSnapshot} x${it.quantity}`)
              .join(", ")
              .slice(0, 950);

            const createdItem = await tx.folioItem.create({
              data: {
                hotelId: input.hotelId,
                folioId: folio.id,
                stayId: existing.stayId,
                itemType: FolioItemType.SERVICE,
                sourceType: FolioItemSourceType.BREAKFAST_ORDER,
                sourceId: existing.id,
                roomId: existing.roomId,
                codeSnapshot: `BREAKFAST_${existing.serviceDate}`,
                nameSnapshot: `Bữa sáng đặt trước (${existing.serviceDate})`,
                descriptionSnapshot: itemsSummary || null,
                quantity: 1,
                unitPriceSnapshot: totalDecimal,
                taxRateSnapshot: zero,
                taxAmountSnapshot: zero,
                discountAmountSnapshot: zero,
                subtotalSnapshot: totalDecimal,
                totalSnapshot: totalDecimal,
                currency: folio.currency,
                billingSourceSnapshot: {
                  breakfastOrderId: existing.id,
                  serviceDate: existing.serviceDate,
                  servingSlot: existing.servingSlot,
                  deliveryMode: existing.deliveryMode,
                  serviceSource: "HOTEL",
                  categoryName: "Bữa sáng đặt trước",
                  items: existing.items.map((it) => ({
                    menuItemId: it.menuItemId,
                    name: it.itemNameSnapshot,
                    quantity: it.quantity,
                    unitPrice: it.unitPriceSnapshot.toString(),
                    lineTotal: it.lineTotalSnapshot.toString(),
                  })),
                },
                serviceCompletedAt: now,
                postedAt: now,
                postedByUserId: input.actorUserId,
              },
              select: { id: true },
            });
            billingFolioItemId = createdItem.id;
            await this.recalculateFolioTotals(tx, folio.id);
          }

          billingPostStatus = GuestRequestBillingPostStatus.POSTED;
          billingPostedAt = now;
        }

        return tx.guestBreakfastOrder.update({
          where: { id: existing.id },
          data: {
            status: input.status,
            staffNote:
              input.staffNote !== undefined ? input.staffNote?.trim() || null : existing.staffNote,
            cancelReason:
              input.status === BreakfastOrderStatus.CANCELLED
                ? (input.cancelReason?.trim() || existing.cancelReason || "Hủy bởi lễ tân")
                : existing.cancelReason,
            confirmedAt:
              input.status === BreakfastOrderStatus.CONFIRMED
                ? (existing.confirmedAt ?? now)
                : existing.confirmedAt,
            preparingAt:
              input.status === BreakfastOrderStatus.PREPARING
                ? (existing.preparingAt ?? now)
                : existing.preparingAt,
            servedAt:
              input.status === BreakfastOrderStatus.SERVED ? now : existing.servedAt,
            cancelledAt:
              input.status === BreakfastOrderStatus.CANCELLED ? now : existing.cancelledAt,
            billingPostStatus,
            billingPostedAt,
            billingFolioItemId,
            updatedByUserId: input.actorUserId,
          },
          include: orderDetailInclude,
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async cancelOrderByGuest(input: {
    stayId: string;
    orderId: string;
    reason?: string | null;
  }) {
    return this.prisma.guestBreakfastOrder.update({
      where: { id: input.orderId },
      data: {
        status: BreakfastOrderStatus.CANCELLED,
        cancelledAt: new Date(),
        cancelReason: input.reason?.trim() || "Khách hủy trước giờ chốt",
      },
      include: { items: { orderBy: { createdAt: "asc" } } },
    });
  }

  private async recalculateFolioTotals(tx: Prisma.TransactionClient, folioId: string) {
    const totals = await tx.folioItem.aggregate({
      where: { folioId, voidedAt: null },
      _sum: {
        subtotalSnapshot: true,
        taxAmountSnapshot: true,
        discountAmountSnapshot: true,
        totalSnapshot: true,
      },
    });

    await tx.folio.update({
      where: { id: folioId },
      data: {
        subtotalAmount: totals._sum.subtotalSnapshot ?? new Prisma.Decimal(0),
        taxAmount: totals._sum.taxAmountSnapshot ?? new Prisma.Decimal(0),
        discountAmount: totals._sum.discountAmountSnapshot ?? new Prisma.Decimal(0),
        totalAmount: totals._sum.totalSnapshot ?? new Prisma.Decimal(0),
      },
    });
  }
}
