import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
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
import { startOfPlainDate, todayYmd } from "../../../../common/time/vietnam-temporal";
import {
  assertBreakfastOrderStatusTransition,
  canGuestModifyBreakfastOrder,
  availableStaySlots,
  breakfastAllowance,
  breakfastCredit,
  normalizeBreakfastConfig,
  slotLock,
} from "../../domain/breakfast-policy";
import type {
  CreateBreakfastMenuItemInput,
  ListBreakfastMenuQueryInput,
  UpdateBreakfastConfigInput,
  UpdateBreakfastMenuItemInput,
} from "../../domain/schemas/breakfast.schema";

const orderDetailInclude = {
  billingFolioItem: { select: { voidedAt: true } },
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

const stayBenefits = {
  where: {
    sourceType: FolioItemSourceType.ROOM,
    voidedAt: null,
    billingSourceSnapshot: { path: ["breakfastEntitlement"], equals: true },
  },
  select: { quantity: true, billingSourceSnapshot: true },
} satisfies Prisma.FolioItemFindManyArgs;

function checkVersion(row: { updatedAt: Date } | null, version: string | null) {
  if ((row?.updatedAt.toISOString() ?? null) !== version) {
    throw new ConflictException(
      "Đơn đã thay đổi trên thiết bị khác. Vui lòng tải lại để kiểm tra.",
    );
  }
}

type AuditOrder = Pick<
  BreakfastOrderWithRelations,
  | "id"
  | "roomId"
  | "serviceDate"
  | "guestNote"
  | "staffNote"
  | "status"
  | "servingSlot"
  | "deliveryMode"
  | "totalAmount"
  | "items"
  | "cancelReason"
  | "withdrawnAt"
>;

function auditSnapshot(order: AuditOrder) {
  return {
    roomId: order.roomId,
    serviceDate: order.serviceDate,
    guestNote: order.guestNote,
    staffNote: order.staffNote,
    status: order.status,
    slot: order.servingSlot,
    delivery: order.deliveryMode,
    amount: order.totalAmount.toString(),
    reason: order.cancelReason,
    withdrawn: !!order.withdrawnAt,
    items: order.items.map((item) => ({
      id: item.menuItemId,
      name: item.itemNameSnapshot,
      quantity: item.quantity,
      price: item.unitPriceSnapshot.toString(),
    })),
  };
}

async function trackOrder(
  tx: Prisma.TransactionClient,
  tenantId: string,
  actorId: string | null,
  before: AuditOrder | null,
  after: AuditOrder,
  reason?: string,
  sessionId?: string | null,
) {
  await tx.auditLog.create({
    data: {
      tenantId,
      actorId,
      action: "BREAKFAST_ORDER_UPDATED",
      entityType: "GuestBreakfastOrder",
      entityId: after.id,
      metadata: {
        before: before ? auditSnapshot(before) : null,
        after: auditSnapshot(after),
        overrideReason: reason ?? null,
        sessionId: sessionId ?? null,
      },
    },
  });
}

async function lockStay(
  tx: Prisma.TransactionClient,
  hotelId: string,
  stayId: string,
  closing = false,
) {
  await tx.$queryRaw`SELECT id FROM "GuestStay" WHERE id = ${stayId} AND "hotelId" = ${hotelId} FOR UPDATE`;
  const stay = await tx.guestStay.findFirst({
    where: {
      id: stayId,
      hotelId,
      checkedOutAt: null,
      status: {
        in: closing ? ["ACTIVE", "CHECKED_IN", "CHECKOUT_PENDING"] : ["ACTIVE", "CHECKED_IN"],
      },
    },
    select: {
      roomId: true,
      checkedInAt: true,
      plannedCheckInAt: true,
      plannedCheckOutAt: true,
      hotel: { select: { tenantId: true, timezone: true, breakfastConfig: true } },
      reservation: { select: { guestCount: true } },
      _count: { select: { occupants: true } },
      folioItems: stayBenefits,
    },
  });
  if (!stay) throw new ConflictException("Lượt lưu trú đã kết thúc hoặc đang thanh toán.");
  return stay;
}

@Injectable()
export class BreakfastRepository {
  constructor(private readonly prisma: PrismaService) {}

  private async writeOrder<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(work, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ["P2034", "P2025", "P2002"].includes(error.code)
      ) {
        throw new ConflictException("Đơn vừa thay đổi. Vui lòng tải lại trước khi thao tác.");
      }
      throw error;
    }
  }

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
    return this.prisma.$transaction(
      async (tx) => {
        const hotel = await tx.hotel.findUniqueOrThrow({
          where: { id: hotelId },
          select: { timezone: true, breakfastConfig: true },
        });
        const oldConfig = normalizeBreakfastConfig(hotelId, hotel.breakfastConfig);
        const { timeSlots, ...columns } = input;
        const values = {
          ...columns,
          timeSlotsJson: timeSlots,
          defaultNotice: input.defaultNotice?.trim() || null,
        };
        const saved = await tx.hotelBreakfastConfig.upsert({
          where: { hotelId },
          create: { hotelId, ...values },
          update: values,
        });
        const config = normalizeBreakfastConfig(hotelId, saved);
        // Keep the earliest promised deadline, even when the hotel later extends its policy.
        const orders = await tx.guestBreakfastOrder.findMany({
          where: {
            hotelId,
            status: { in: ["SUBMITTED", "CONFIRMED"] },
            serviceDate: { gte: todayYmd(hotel.timezone) },
          },
          select: { id: true, lockAt: true, serviceDate: true, servingSlot: true },
        });
        const changes = new Map<number, string[]>();
        for (const order of orders) {
          const prior = slotLock(
            order.serviceDate,
            order.servingSlot,
            oldConfig,
            hotel.timezone,
            order.lockAt,
          );
          const deadline = slotLock(
            order.serviceDate,
            order.servingSlot,
            config,
            hotel.timezone,
            prior,
          ).getTime();
          if (deadline !== order.lockAt?.getTime()) {
            const ids = changes.get(deadline) ?? [];
            ids.push(order.id);
            changes.set(deadline, ids);
          }
        }
        for (const [deadline, ids] of changes) {
          await tx.guestBreakfastOrder.updateMany({
            where: { hotelId, id: { in: ids } },
            data: { lockAt: new Date(deadline) },
          });
        }
        return saved;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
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
        ...(query.categoryType ? { categoryType: query.categoryType } : {}),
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
        categoryType: input.categoryType,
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
          ...(input.categoryType !== undefined ? { categoryType: input.categoryType } : {}),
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
          folioItems: stayBenefits,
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
        folioItems: stayBenefits,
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

  async upsertOrderInTransaction(input: {
    hotelId: string;
    roomId: string;
    stayId: string;
    sessionId?: string | null;
    serviceDate: string;
    servingSlot: string;
    deliveryMode: BreakfastDeliveryMode;
    expectedUpdatedAt: string | null;
    expectedTotalAmount: number;
    overrideReason?: string;
    confirm?: boolean;
    guestNote?: string | null;
    staffNote?: string | null;
    source: "GUEST_QR" | "STAFF";
    actorUserId?: string | null;
    items: Array<{ menuItemId: string; quantity: number; itemNote?: string | null }>;
  }): Promise<BreakfastOrderWithRelations> {
    return this.writeOrder(async (tx) => {
      const stay = await lockStay(tx, input.hotelId, input.stayId);
      const config = normalizeBreakfastConfig(input.hotelId, stay.hotel.breakfastConfig);
      const tz = stay.hotel.timezone;
      const isGuest = input.source === "GUEST_QR";
      const existing = await tx.guestBreakfastOrder.findUnique({
        where: { stayId_serviceDate: { stayId: input.stayId, serviceDate: input.serviceDate } },
        include: { items: true },
      });
      checkVersion(existing, input.expectedUpdatedAt);
      if (stay.roomId !== input.roomId || (existing && existing.hotelId !== input.hotelId)) {
        throw new ConflictException("Phòng đã thay đổi. Vui lòng tải lại.");
      }
      const reopening = existing?.status === "CANCELLED";
      if (existing && !reopening && !canGuestModifyBreakfastOrder(existing.status)) {
        throw new ConflictException("Không thể thay đổi đơn đã kết thúc hoặc đang được chuẩn bị.");
      }
      if (
        !availableStaySlots(stay, input.serviceDate, config, tz).includes(input.servingSlot) ||
        (input.deliveryMode === "RESTAURANT"
          ? !config.allowRestaurantDineIn
          : !config.allowRoomDelivery)
      ) {
        throw new BadRequestException("Ca hoặc hình thức phục vụ không phù hợp với lượt lưu trú.");
      }
      const lockAt = slotLock(
        input.serviceDate,
        input.servingSlot,
        config,
        tz,
        !reopening && existing?.servingSlot === input.servingSlot ? existing.lockAt : null,
      );
      const previousLock =
        existing && !reopening
          ? slotLock(existing.serviceDate, existing.servingSlot, config, tz, existing.lockAt)
          : lockAt;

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
          isAvailableToday: true,
        },
      });

      const menuById = new Map(menuItems.map((m) => [m.id, m]));
      if (menuById.size !== requestedIds.length) {
        throw new BadRequestException(
          "Một số món ăn không tồn tại, không thuộc khách sạn này hoặc đã tạm hết",
        );
      }

      let totalAmount = new Prisma.Decimal(0);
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
        if ((reqItem.itemNote?.length ?? 0) > 300) {
          throw new BadRequestException("Ghi chú mỗi món tối đa 300 ký tự.");
        }
        const unitPrice = new Prisma.Decimal(menu.price);
        const lineTotal = unitPrice.mul(reqItem.quantity);
        totalAmount = totalAmount.add(lineTotal);
        if (menu.currency !== "VND" || !unitPrice.isInteger()) {
          throw new BadRequestException("Vui lòng kiểm tra giá món bằng đồng Việt Nam.");
        }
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

      const allowance = breakfastAllowance(stay, input.serviceDate, config, tz);
      const { includedAmount, includedPortions } = breakfastCredit(
        orderItemCreates,
        allowance,
        config.includedValue,
      );
      totalAmount = totalAmount.sub(includedAmount);
      if (!totalAmount.equals(input.expectedTotalAmount)) {
        throw new ConflictException(
          "Giá món hoặc quyền lợi đã thay đổi. Vui lòng kiểm tra lại số tiền.",
        );
      }
      const now = new Date();
      if (input.serviceDate < todayYmd(tz)) throw new ConflictException("Ngày phục vụ đã qua.");
      if (isGuest && !config.isActive) throw new ConflictException("Đã tạm ngưng nhận đơn.");
      if (
        (now >= lockAt || now >= previousLock || !config.isActive) &&
        (isGuest || !input.overrideReason)
      ) {
        throw new ConflictException("Đã chốt thực đơn. Lễ tân cần ghi lý do khi điều chỉnh.");
      }
      const status =
        isGuest || (existing?.status === "SUBMITTED" && !input.confirm)
          ? BreakfastOrderStatus.SUBMITTED
          : BreakfastOrderStatus.CONFIRMED;
      const values = {
        roomId: stay.roomId,
        servingSlot: input.servingSlot,
        deliveryMode: input.deliveryMode,
        guestCountSnapshot: Math.max(1, stay._count.occupants || stay.reservation?.guestCount || 1),
        guestNote: input.guestNote?.trim() || null,
        staffNote: isGuest && !reopening ? existing?.staffNote : input.staffNote?.trim() || null,
        sessionId: input.sessionId ?? (reopening ? null : existing?.sessionId),
        status,
        totalAmount,
        includedAmount,
        includedPortions,
        currency: "VND",
        lockAt,
        source: input.source,
        updatedByUserId: input.actorUserId ?? null,
        confirmedAt: status === "CONFIRMED" ? now : null,
        cancelledAt: null,
        withdrawnAt: null,
        preparingAt: null,
        cancelReason: null,
      };
      const saved = existing
        ? await tx.guestBreakfastOrder.update({
            where: { id: existing.id, updatedAt: existing.updatedAt },
            data: { ...values, items: { deleteMany: {}, create: orderItemCreates } },
            include: orderDetailInclude,
          })
        : await tx.guestBreakfastOrder.create({
            data: {
              ...values,
              hotelId: input.hotelId,
              stayId: input.stayId,
              serviceDate: input.serviceDate,
              createdByUserId: input.actorUserId ?? null,
              items: { create: orderItemCreates },
            },
            include: orderDetailInclude,
          });
      await trackOrder(
        tx,
        stay.hotel.tenantId,
        input.actorUserId ?? null,
        existing,
        saved,
        input.overrideReason,
        input.sessionId,
      );
      return saved;
    });
  }

  async updateOrderStatusInTransaction(input: {
    hotelId: string;
    orderId: string;
    actorUserId: string;
    status: BreakfastOrderStatus;
    expectedUpdatedAt: string;
    staffNote?: string | null;
    cancelReason?: string | null;
  }): Promise<BreakfastOrderWithRelations> {
    return this.writeOrder(async (tx) => {
      const existing = await tx.guestBreakfastOrder.findFirst({
        where: { id: input.orderId, hotelId: input.hotelId },
        include: { items: true },
      });
      if (!existing) {
        throw new NotFoundException("Không tìm thấy đơn bữa sáng");
      }

      checkVersion(existing, input.expectedUpdatedAt);
      assertBreakfastOrderStatusTransition(existing.status, input.status);
      const ending = input.status === "CANCELLED" || input.status === "NO_SHOW";
      const stay = await lockStay(tx, input.hotelId, existing.stayId, ending);
      if (!ending && stay.roomId !== existing.roomId) {
        throw new ConflictException("Phòng đã thay đổi. Vui lòng kiểm tra đơn trước khi tiếp tục.");
      }
      if (ending && !input.cancelReason?.trim())
        throw new BadRequestException("Vui lòng chọn lý do.");
      if (input.status === "SERVED" && existing.serviceDate > todayYmd(stay.hotel.timezone)) {
        throw new ConflictException("Chưa đến ngày dùng bữa.");
      }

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
          throw new ConflictException("Đơn vị tiền tệ của bữa sáng không khớp với hóa đơn lưu trú");
        }

        const existingFolioItem = await tx.folioItem.findFirst({
          where: {
            folioId: folio.id,
            sourceType: FolioItemSourceType.BREAKFAST_ORDER,
            sourceId: existing.id,
          },
          select: { id: true, voidedAt: true, totalSnapshot: true },
        });

        if (existingFolioItem) {
          if (
            existingFolioItem.voidedAt ||
            !existingFolioItem.totalSnapshot.equals(existing.totalAmount)
          ) {
            throw new ConflictException(
              "Khoản ăn sáng đã thay đổi. Vui lòng đối soát hóa đơn phòng.",
            );
          }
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
                includedAmount: existing.includedAmount.toString(),
                includedPortions: existing.includedPortions,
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

      const saved = await tx.guestBreakfastOrder.update({
        where: { id: existing.id, updatedAt: existing.updatedAt },
        data: {
          status: input.status,
          staffNote:
            input.staffNote !== undefined ? input.staffNote?.trim() || null : existing.staffNote,
          cancelReason: ending ? input.cancelReason?.trim() : null,
          confirmedAt:
            input.status === BreakfastOrderStatus.CONFIRMED
              ? (existing.confirmedAt ?? now)
              : existing.confirmedAt,
          servedAt: input.status === BreakfastOrderStatus.SERVED ? now : existing.servedAt,
          cancelledAt: ending ? now : null,
          billingPostStatus,
          billingPostedAt,
          billingFolioItemId,
          updatedByUserId: input.actorUserId,
        },
        include: orderDetailInclude,
      });
      await trackOrder(tx, stay.hotel.tenantId, input.actorUserId, existing, saved);
      return saved;
    });
  }

  async cancelOrderByGuest(input: {
    hotelId: string;
    stayId: string;
    orderId: string;
    sessionId: string;
    expectedUpdatedAt: string;
    reason?: string | null;
  }) {
    return this.writeOrder(async (tx) => {
      const stay = await lockStay(tx, input.hotelId, input.stayId);
      const existing = await tx.guestBreakfastOrder.findFirst({
        where: { id: input.orderId, stayId: input.stayId, hotelId: input.hotelId },
        include: { items: true },
      });
      if (!existing) throw new NotFoundException("Không tìm thấy đơn bữa sáng");
      checkVersion(existing, input.expectedUpdatedAt);
      const config = normalizeBreakfastConfig(input.hotelId, stay.hotel.breakfastConfig);
      const now = new Date();
      if (
        existing.status !== "SUBMITTED" ||
        !config.isActive ||
        now >=
          slotLock(
            existing.serviceDate,
            existing.servingSlot,
            config,
            stay.hotel.timezone,
            existing.lockAt,
          )
      ) {
        throw new ConflictException("Không thể rút đơn này. Vui lòng liên hệ lễ tân.");
      }
      const saved = await tx.guestBreakfastOrder.update({
        where: { id: existing.id, updatedAt: existing.updatedAt, status: "SUBMITTED" },
        data: {
          status: "CANCELLED",
          cancelledAt: now,
          withdrawnAt: now,
          cancelReason: input.reason?.trim() || "Khách rút đơn",
        },
        include: { items: true },
      });
      await trackOrder(tx, stay.hotel.tenantId, null, existing, saved, undefined, input.sessionId);
      return saved;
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
