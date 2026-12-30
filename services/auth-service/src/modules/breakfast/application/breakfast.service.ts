import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { BreakfastDeliveryMode, BreakfastOrderStatus } from "@prisma/client";
import type { Request } from "express";
import { HOTEL_BREAKFAST_ORDERING } from "../../../common/config/hotel-features.registry";
import { I18nService } from "../../../common/i18n/i18n.service";
import type { SupportedLocale } from "../../../common/i18n/i18n.types";
import { addDaysYmd, resolveTimeZone, todayYmd } from "../../../common/time/vietnam-temporal";
import type { GuestSessionContext } from "../../guest-operations/guest-operations-public";
import {
  HotelAccessService,
  HotelFeatureEntitlementsService,
} from "../../property/property-public";
import {
  canGuestModifyBreakfastOrder,
  computeBreakfastCutoffInstant,
  computeEligibleBreakfastDates,
  availableStaySlots,
  breakfastAllowance,
  normalizedStatus,
  slotCutoffs,
  slotLock,
  normalizeBreakfastConfig,
  type NormalizedBreakfastConfig,
} from "../domain/breakfast-policy";
import type {
  CreateBreakfastMenuItemInput,
  GuestBreakfastMenuQueryInput,
  GuestCancelBreakfastOrderInput,
  GuestUpsertBreakfastOrderInput,
  ListBreakfastMenuQueryInput,
  ListBreakfastScheduleQueryInput,
  StaffUpsertBreakfastOrderInput,
  ToggleBreakfastMenuAvailabilityInput,
  UpdateBreakfastConfigInput,
  UpdateBreakfastMenuItemInput,
  UpdateBreakfastOrderStatusInput,
  UploadBreakfastMediaInput,
} from "../domain/schemas/breakfast.schema";
import { BreakfastMediaStorageService } from "../infrastructure/storage/breakfast-media-storage.service";
import {
  BreakfastRepository,
  type BreakfastMenuItemWithTranslations,
  type BreakfastOrderWithRelations,
} from "../infrastructure/repositories/breakfast.repository";

const FEATURE_DISABLED_MESSAGE =
  "Tính năng đặt bữa sáng trước chưa được kích hoạt cho khách sạn này";

@Injectable()
export class BreakfastService {
  private readonly i18n = new I18nService();

  constructor(
    private readonly breakfastRepository: BreakfastRepository,
    private readonly hotelAccessService: HotelAccessService,
    private readonly hotelFeatureEntitlementsService: HotelFeatureEntitlementsService,
    private readonly mediaStorage?: BreakfastMediaStorageService,
  ) {}

  private async assertBreakfastFeatureEnabled(hotelId: string): Promise<void> {
    const enabledFeatures =
      await this.hotelFeatureEntitlementsService.getEnabledFeaturesForHotel(hotelId);
    if (!enabledFeatures.includes(HOTEL_BREAKFAST_ORDERING)) {
      throw new ForbiddenException({
        code: "HOTEL_FEATURE_DISABLED",
        featureKey: HOTEL_BREAKFAST_ORDERING,
        message: FEATURE_DISABLED_MESSAGE,
      });
    }
  }

  private resolveLocalizedMenuText(
    item: BreakfastMenuItemWithTranslations,
    locale: SupportedLocale,
  ) {
    const shortLocale = String(locale).toLowerCase().split("-")[0];
    if (shortLocale === "vi") {
      return {
        name: item.name,
        description: item.description ?? null,
      };
    }

    const matched =
      item.translations.find((tr) => tr.locale.toLowerCase() === String(locale).toLowerCase()) ??
      item.translations.find((tr) => tr.locale.toLowerCase() === shortLocale);

    return {
      name: matched?.name || item.name,
      description: matched?.description ?? item.description ?? null,
    };
  }

  private serializeMenuItem(item: BreakfastMenuItemWithTranslations, locale?: SupportedLocale) {
    const localized = locale ? this.resolveLocalizedMenuText(item, locale) : null;
    const dietaryTags = Array.isArray(item.dietaryTags)
      ? item.dietaryTags.filter((tag): tag is string => typeof tag === "string")
      : [];

    return {
      id: item.id,
      hotelId: item.hotelId,
      categoryType: item.categoryType,
      name: localized ? localized.name : item.name,
      baseName: item.name,
      description: localized ? localized.description : (item.description ?? null),
      baseDescription: item.description ?? null,
      imageUrl: item.imageUrl ?? null,
      price: Number(item.price),
      currency: item.currency,
      dietaryTags,
      maxQuantityPerOrder: item.maxQuantityPerOrder,
      sortOrder: item.sortOrder,
      isAvailableToday: item.isAvailableToday,
      status: item.status,
      translations: item.translations.map((tr) => ({
        locale: tr.locale,
        name: tr.name,
        description: tr.description ?? null,
      })),
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
    };
  }

  private guestOrder(
    ord: Awaited<ReturnType<BreakfastRepository["listOrdersForStay"]>>[number],
    config: NormalizedBreakfastConfig,
    timeZone: string,
    now: Date,
  ) {
    const lockAt = slotLock(ord.serviceDate, ord.servingSlot, config, timeZone, ord.lockAt);
    const open = config.isActive && now < lockAt;
    return {
      id: ord.id,
      serviceDate: ord.serviceDate,
      servingSlot: ord.servingSlot,
      deliveryMode: ord.deliveryMode,
      guestNote: ord.guestNote,
      status: normalizedStatus(ord.status),
      totalAmount: Number(ord.totalAmount),
      currency: ord.currency,
      includedAmount: Number(ord.includedAmount),
      includedPortions: ord.includedPortions,
      totalPortions: ord.items.reduce((sum, it) => sum + it.quantity, 0),
      canModify: open && canGuestModifyBreakfastOrder(ord.status),
      canCancel: open && ord.status === "SUBMITTED",
      lockAt: lockAt.toISOString(),
      withdrawn: !!ord.withdrawnAt,
      cancelReason: ord.withdrawnAt ? null : ord.cancelReason,
      createdAt: ord.createdAt.toISOString(),
      updatedAt: ord.updatedAt.toISOString(),
      items: ord.items.map((it) => ({
        id: it.id,
        menuItemId: it.menuItemId,
        itemName: it.itemNameSnapshot,
        categoryType: it.categoryTypeSnapshot,
        unitPrice: Number(it.unitPriceSnapshot),
        quantity: it.quantity,
        lineTotal: Number(it.lineTotalSnapshot),
        itemNote: it.itemNote,
      })),
    };
  }

  private serializeOrder(order: BreakfastOrderWithRelations) {
    const totalPortions = order.items.reduce((sum, item) => sum + item.quantity, 0);
    return {
      id: order.id,
      hotelId: order.hotelId,
      roomId: order.roomId,
      roomNumber: order.room.roomNumber,
      roomFloor: order.room.floor ?? null,
      roomType: order.room.type ?? null,
      stayId: order.stayId,
      guestName: order.stay.guestDisplayName,
      guestPhone: order.stay.guestPhone ?? null,
      reservationCode: order.stay.reservationCode,
      guestCount: order.guestCountSnapshot,
      serviceDate: order.serviceDate,
      servingSlot: order.servingSlot,
      deliveryMode: order.deliveryMode,
      guestNote: order.guestNote ?? null,
      staffNote: order.staffNote ?? null,
      status: normalizedStatus(order.status),
      withdrawn: !!order.withdrawnAt,
      includedAmount: Number(order.includedAmount),
      includedPortions: order.includedPortions,
      totalPortions,
      totalAmount: Number(order.totalAmount),
      currency: order.currency,
      billingPostStatus: order.billingFolioItem?.voidedAt ? "VOIDED" : order.billingPostStatus,
      billingPostedAt: order.billingPostedAt?.toISOString() ?? null,
      billingFolioItemId: order.billingFolioItemId ?? null,
      source: order.source,
      confirmedAt: order.confirmedAt?.toISOString() ?? null,
      preparingAt: order.preparingAt?.toISOString() ?? null,
      servedAt: order.servedAt?.toISOString() ?? null,
      cancelledAt: order.cancelledAt?.toISOString() ?? null,
      cancelReason: order.cancelReason ?? null,
      createdAt: order.createdAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
      items: order.items.map((it) => ({
        id: it.id,
        menuItemId: it.menuItemId ?? null,
        itemName: it.itemNameSnapshot,
        categoryType: it.categoryTypeSnapshot,
        unitPrice: Number(it.unitPriceSnapshot),
        quantity: it.quantity,
        lineTotal: Number(it.lineTotalSnapshot),
        itemNote: it.itemNote ?? null,
      })),
    };
  }

  private validateSlotAndDelivery(
    config: NormalizedBreakfastConfig,
    servingSlot: string,
    deliveryMode: BreakfastDeliveryMode,
    isGuest: boolean,
  ): void {
    if (isGuest && !config.timeSlots.includes(servingSlot)) {
      throw new BadRequestException("Khung giờ phục vụ đã chọn không hợp lệ");
    }
    if (deliveryMode === BreakfastDeliveryMode.RESTAURANT && !config.allowRestaurantDineIn) {
      throw new BadRequestException("Khách sạn hiện không hỗ trợ dùng bữa tại nhà hàng");
    }
    if (deliveryMode === BreakfastDeliveryMode.ROOM_DELIVERY && !config.allowRoomDelivery) {
      throw new BadRequestException("Khách sạn hiện không hỗ trợ giao bữa sáng tận phòng");
    }
  }

  // ==================== STAFF / OWNER OPERATIONS ====================

  async getHotelConfig(actorUserId: string, activeRoleId: string, hotelId: string) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    await this.assertBreakfastFeatureEnabled(hotelId);
    const [hotel, rawConfig] = await Promise.all([
      this.breakfastRepository.findHotelMeta(hotelId),
      this.breakfastRepository.getConfig(hotelId),
    ]);
    if (!hotel) throw new NotFoundException("Khách sạn không tồn tại");

    return {
      ...normalizeBreakfastConfig(hotelId, rawConfig),
      timezone: resolveTimeZone(hotel.timezone),
    };
  }

  async updateHotelConfig(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    dto: UpdateBreakfastConfigInput,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    await this.assertBreakfastFeatureEnabled(hotelId);
    const hotel = await this.breakfastRepository.findHotelMeta(hotelId);
    if (!hotel) throw new NotFoundException("Khách sạn không tồn tại");

    const saved = await this.breakfastRepository.upsertConfig(hotelId, dto);
    return {
      ...normalizeBreakfastConfig(hotelId, saved),
      timezone: resolveTimeZone(hotel.timezone),
    };
  }

  async listHotelMenu(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    query: ListBreakfastMenuQueryInput,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    await this.assertBreakfastFeatureEnabled(hotelId);

    const [hotel, items, rawConfig] = await Promise.all([
      this.breakfastRepository.findHotelMeta(hotelId),
      this.breakfastRepository.listMenuItems(hotelId, query),
      this.breakfastRepository.getConfig(hotelId),
    ]);

    const serialized = items.map((item) => this.serializeMenuItem(item));
    const availableCount = serialized.filter(
      (item) => item.status === "ACTIVE" && item.isAvailableToday,
    ).length;
    const pausedCount = serialized.filter(
      (item) => item.status === "ACTIVE" && !item.isAvailableToday,
    ).length;

    return {
      items: serialized,
      summary: {
        total: serialized.length,
        availableCount,
        pausedCount,
      },
      config: normalizeBreakfastConfig(hotelId, rawConfig),
      googleSheetId: hotel?.googleSheetId ?? null,
    };
  }

  async uploadMenuMedia(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    dto: UploadBreakfastMediaInput,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    await this.assertBreakfastFeatureEnabled(hotelId);
    if (!this.mediaStorage) {
      throw new BadRequestException("Chức năng lưu trữ ảnh chưa sẵn sàng");
    }
    return this.mediaStorage.saveImage({
      hotelId,
      mimeType: dto.mimeType,
      dataBase64: dto.dataBase64,
    });
  }

  async createHotelMenuItem(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    dto: CreateBreakfastMenuItemInput,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    await this.assertBreakfastFeatureEnabled(hotelId);

    const created = await this.breakfastRepository.createMenuItem(hotelId, dto);
    return this.serializeMenuItem(created);
  }

  async updateHotelMenuItem(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    itemId: string,
    dto: UpdateBreakfastMenuItemInput,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    await this.assertBreakfastFeatureEnabled(hotelId);

    const updated = await this.breakfastRepository.updateMenuItem(hotelId, itemId, dto);
    if (!updated) {
      throw new NotFoundException("Không tìm thấy món ăn sáng");
    }
    return this.serializeMenuItem(updated);
  }

  async toggleHotelMenuItemAvailability(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    itemId: string,
    dto: ToggleBreakfastMenuAvailabilityInput,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    await this.assertBreakfastFeatureEnabled(hotelId);

    const updated = await this.breakfastRepository.toggleMenuItemAvailability(
      hotelId,
      itemId,
      dto.isAvailableToday,
    );
    if (!updated) {
      throw new NotFoundException("Không tìm thấy món ăn sáng");
    }
    return this.serializeMenuItem(updated);
  }

  async deleteHotelMenuItem(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    itemId: string,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    await this.assertBreakfastFeatureEnabled(hotelId);

    const deleted = await this.breakfastRepository.deleteMenuItem(hotelId, itemId);
    if (!deleted) {
      throw new NotFoundException("Không tìm thấy món ăn sáng");
    }
    return { deleted: true, id: itemId };
  }

  async getHotelSchedule(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    query: ListBreakfastScheduleQueryInput,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    await this.assertBreakfastFeatureEnabled(hotelId);

    const [hotel, rawConfig] = await Promise.all([
      this.breakfastRepository.findHotelMeta(hotelId),
      this.breakfastRepository.getConfig(hotelId),
    ]);
    if (!hotel) throw new NotFoundException("Khách sạn không tồn tại");

    const timeZone = resolveTimeZone(hotel.timezone);
    const config = normalizeBreakfastConfig(hotelId, rawConfig);
    const today = todayYmd(timeZone);
    const tomorrow = addDaysYmd(today, 1);
    const serviceDate = query.serviceDate ?? tomorrow;
    const now = new Date();
    const deadlines = slotCutoffs(serviceDate, config, timeZone);
    const cutoffAt = new Date(Object.values(deadlines).sort().at(-1)!);

    const candidates = await this.breakfastRepository.listScheduleForDate(
      hotelId,
      serviceDate,
      timeZone,
    );

    const orders = candidates.orders.filter((o) => !o.withdrawnAt);
    const activeStays = candidates.activeStays
      .map((stay) => ({ ...stay, slots: availableStaySlots(stay, serviceDate, config, timeZone) }))
      .filter((stay) => stay.slots.length > 0);
    const byStay = new Map(activeStays.map((stay) => [stay.id, stay]));
    const withdrawnByStay = new Map(
      candidates.orders.filter((o) => o.withdrawnAt).map((o) => [o.stayId, o.updatedAt]),
    );
    const activeOrderByStay = new Map<string, BreakfastOrderWithRelations>();
    for (const ord of orders) {
      activeOrderByStay.set(ord.stayId, ord);
    }

    // Only confirmed portions for the selected service slot enter production.
    const prepMap = new Map<
      string,
      {
        key: string;
        menuItemId: string | null;
        itemName: string;
        categoryType: string;
        totalQuantity: number;
        orderCount: number;
      }
    >();

    for (const ord of orders) {
      if (
        normalizedStatus(ord.status) !== "CONFIRMED" ||
        (query.servingSlot && ord.servingSlot !== query.servingSlot) ||
        (query.deliveryMode && ord.deliveryMode !== query.deliveryMode)
      ) {
        continue;
      }
      for (const it of ord.items) {
        const key = it.menuItemId ?? `name:${it.itemNameSnapshot}`;
        const existing = prepMap.get(key);
        if (existing) {
          existing.totalQuantity += it.quantity;
          existing.orderCount += 1;
        } else {
          prepMap.set(key, {
            key,
            menuItemId: it.menuItemId ?? null,
            itemName: it.itemNameSnapshot,
            categoryType: it.categoryTypeSnapshot,
            totalQuantity: it.quantity,
            orderCount: 1,
          });
        }
      }
    }

    const kitchenPrepSummary = Array.from(prepMap.values()).sort(
      (a, b) => b.totalQuantity - a.totalQuantity || a.itemName.localeCompare(b.itemName, "vi"),
    );

    const unorderedStays = activeStays
      .filter((stay) => {
        const ord = activeOrderByStay.get(stay.id);
        return !ord;
      })
      .map((stay) => ({
        stayId: stay.id,
        expectedUpdatedAt: withdrawnByStay.get(stay.id)?.toISOString() ?? null,
        availableSlots: stay.slots,
        allowance: breakfastAllowance(stay, serviceDate, config, timeZone),
        roomId: stay.roomId,
        roomNumber: stay.room.roomNumber,
        roomFloor: stay.room.floor ?? null,
        roomType: stay.room.type ?? null,
        guestName: stay.guestDisplayName,
        guestPhone: stay.guestPhone ?? null,
        reservationCode: stay.reservationCode,
        guestCount: Math.max(stay._count.occupants || stay.reservation?.guestCount || 1, 1),
        plannedCheckOutAt: stay.plannedCheckOutAt.toISOString(),
      }));

    const counts = {
      totalEligibleRooms: activeStays.length,
      orderedRooms: orders.filter(
        (o) =>
          o.status !== BreakfastOrderStatus.CANCELLED && o.status !== BreakfastOrderStatus.NO_SHOW,
      ).length,
      unorderedRooms: unorderedStays.length,
      submitted: orders.filter((o) => o.status === BreakfastOrderStatus.SUBMITTED).length,
      confirmed: orders.filter((o) => normalizedStatus(o.status) === "CONFIRMED").length,
      preparing: 0,
      served: orders.filter((o) => o.status === BreakfastOrderStatus.SERVED).length,
      cancelled: orders.filter((o) => o.status === BreakfastOrderStatus.CANCELLED).length,
      noShow: orders.filter((o) => o.status === BreakfastOrderStatus.NO_SHOW).length,
    };

    const searchQ = query.q?.trim().toLowerCase();
    const matchesSearch = (roomNumber: string, guestName: string, reservationCode: string) => {
      if (!searchQ) return true;
      return (
        roomNumber.toLowerCase().includes(searchQ) ||
        guestName.toLowerCase().includes(searchQ) ||
        reservationCode.toLowerCase().includes(searchQ)
      );
    };

    const filteredOrders =
      query.status === "UNORDERED"
        ? []
        : orders
            .filter((ord) => {
              if (query.status && normalizedStatus(ord.status) !== query.status) return false;
              if (query.servingSlot && ord.servingSlot !== query.servingSlot) return false;
              if (query.deliveryMode && ord.deliveryMode !== query.deliveryMode) return false;
              return matchesSearch(
                ord.room.roomNumber,
                ord.stay.guestDisplayName,
                ord.stay.reservationCode,
              );
            })
            .map((ord) => {
              const stay = byStay.get(ord.stayId);
              return {
                ...this.serializeOrder(ord),
                availableSlots: stay?.slots ?? [],
                allowance: stay ? breakfastAllowance(stay, serviceDate, config, timeZone) : 0,
                isLocked:
                  !config.isActive ||
                  !canGuestModifyBreakfastOrder(ord.status) ||
                  now >= slotLock(serviceDate, ord.servingSlot, config, timeZone, ord.lockAt),
              };
            });

    const filteredUnordered =
      query.status && query.status !== "UNORDERED"
        ? []
        : unorderedStays.filter((stay) =>
            matchesSearch(stay.roomNumber, stay.guestName, stay.reservationCode),
          );

    return {
      serviceDate,
      serverNow: now.toISOString(),
      slotCutoffs: deadlines,
      todayDate: today,
      tomorrowDate: tomorrow,
      timezone: timeZone,
      cutoffAt: cutoffAt.toISOString(),
      isBeforeCutoff: now.getTime() < cutoffAt.getTime(),
      config,
      summary: counts,
      kitchenPrepSummary,
      orders: filteredOrders,
      unorderedStays: filteredUnordered,
    };
  }

  async staffUpsertOrder(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    dto: StaffUpsertBreakfastOrderInput,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    await this.assertBreakfastFeatureEnabled(hotelId);

    const [stay, rawConfig] = await Promise.all([
      this.breakfastRepository.findActiveStayInHotel(hotelId, dto.stayId),
      this.breakfastRepository.getConfig(hotelId),
    ]);
    if (!stay) {
      throw new NotFoundException("Không tìm thấy lượt lưu trú đang hoạt động cho phòng này");
    }

    const config = normalizeBreakfastConfig(hotelId, rawConfig);
    this.validateSlotAndDelivery(config, dto.servingSlot, dto.deliveryMode, false);

    const saved = await this.breakfastRepository.upsertOrderInTransaction({
      hotelId,
      roomId: stay.roomId,
      stayId: stay.id,
      serviceDate: dto.serviceDate,
      servingSlot: dto.servingSlot,
      deliveryMode: dto.deliveryMode,
      expectedUpdatedAt: dto.expectedUpdatedAt,
      expectedTotalAmount: dto.expectedTotalAmount,
      guestNote: dto.guestNote,
      staffNote: dto.staffNote,
      source: "STAFF",
      confirm: dto.confirm,
      overrideReason: dto.overrideReason,
      actorUserId,
      items: dto.items,
    });

    return this.serializeOrder(saved);
  }

  async updateOrderStatus(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    orderId: string,
    dto: UpdateBreakfastOrderStatusInput,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    await this.assertBreakfastFeatureEnabled(hotelId);

    const updated = await this.breakfastRepository.updateOrderStatusInTransaction({
      hotelId,
      orderId,
      actorUserId,
      status: dto.status,
      expectedUpdatedAt: dto.expectedUpdatedAt,
      staffNote: dto.staffNote,
      cancelReason: dto.cancelReason,
    });

    return this.serializeOrder(updated);
  }

  // ==================== GUEST QR OPERATIONS ====================

  async getGuestBreakfastMenu(
    context: GuestSessionContext,
    query: GuestBreakfastMenuQueryInput,
    httpRequest?: Request,
  ) {
    await this.assertBreakfastFeatureEnabled(context.hotelId);

    const [hotel, stay, rawConfig, menuItems, stayOrders] = await Promise.all([
      this.breakfastRepository.findHotelMeta(context.hotelId),
      this.breakfastRepository.findActiveStayInHotel(context.hotelId, context.stayId),
      this.breakfastRepository.getConfig(context.hotelId),
      this.breakfastRepository.listMenuItems(context.hotelId, {}, { activeOnly: true }),
      this.breakfastRepository.listOrdersForStay(context.hotelId, context.stayId),
    ]);

    if (!hotel || !stay) {
      throw new NotFoundException("Phiên lưu trú không khả dụng");
    }

    const locale = this.i18n.resolveLocale(httpRequest);
    const timeZone = resolveTimeZone(hotel.timezone);
    const config = normalizeBreakfastConfig(context.hotelId, rawConfig);
    const now = new Date();

    const eligibleDates = computeEligibleBreakfastDates({
      checkedInAt: stay.checkedInAt,
      plannedCheckInAt: stay.plannedCheckInAt,
      plannedCheckOutAt: stay.plannedCheckOutAt,
      config,
      timeZone,
      now,
    });

    const requestedDate = query.serviceDate;
    const selectedDateOption =
      (requestedDate ? eligibleDates.find((d) => d.serviceDate === requestedDate) : undefined) ??
      eligibleDates.find((day) =>
        stayOrders.some(
          (o) =>
            o.serviceDate === day.serviceDate &&
            !o.withdrawnAt &&
            (o.status === "SUBMITTED" || normalizedStatus(o.status) === "CONFIRMED"),
        ),
      ) ??
      eligibleDates.find((d) => d.canOrder) ??
      eligibleDates[0] ??
      null;

    const selectedServiceDate =
      selectedDateOption?.serviceDate ?? addDaysYmd(todayYmd(timeZone), 1);
    const cutoffAt =
      selectedDateOption?.cutoffAt ??
      computeBreakfastCutoffInstant(selectedServiceDate, config, timeZone).toISOString();
    const canOrderSelectedDate = selectedDateOption?.canOrder ?? false;

    const currentOrderRow =
      stayOrders.find((ord) => ord.serviceDate === selectedServiceDate) ?? null;

    const serializeGuestOrder = (ord: (typeof stayOrders)[number]) =>
      this.guestOrder(ord, config, timeZone, now);
    const guestCount = Math.max(stay._count.occupants || stay.reservation?.guestCount || 1, 1);

    return {
      featureEnabled: true,
      hotelName: hotel.name,
      timezone: timeZone,
      serverNow: now.toISOString(),
      slotCutoffs: slotCutoffs(selectedServiceDate, config, timeZone),
      allowance: breakfastAllowance(stay, selectedServiceDate, config, timeZone),
      stayGuestCount: guestCount,
      config,
      eligibleDates,
      selectedServiceDate,
      cutoffAt,
      canOrderSelectedDate,
      menuItems: menuItems
        .filter((item) => item.isAvailableToday && item.currency === "VND")
        .map((item) => this.serializeMenuItem(item, locale)),
      currentOrder: currentOrderRow ? serializeGuestOrder(currentOrderRow) : null,
      orders: stayOrders.map(serializeGuestOrder),
    };
  }

  async guestUpsertOrder(context: GuestSessionContext, dto: GuestUpsertBreakfastOrderInput) {
    await this.assertBreakfastFeatureEnabled(context.hotelId);

    const [hotel, stay, rawConfig] = await Promise.all([
      this.breakfastRepository.findHotelMeta(context.hotelId),
      this.breakfastRepository.findActiveStayInHotel(context.hotelId, context.stayId),
      this.breakfastRepository.getConfig(context.hotelId),
    ]);

    if (!hotel || !stay) {
      throw new NotFoundException("Phiên lưu trú không khả dụng");
    }

    const config = normalizeBreakfastConfig(context.hotelId, rawConfig);
    if (!config.isActive) {
      throw new BadRequestException("Khách sạn tạm ngưng nhận đặt bữa sáng trước");
    }

    const timeZone = resolveTimeZone(hotel.timezone);
    const now = new Date();
    const eligibleDates = computeEligibleBreakfastDates({
      checkedInAt: stay.checkedInAt,
      plannedCheckInAt: stay.plannedCheckInAt,
      plannedCheckOutAt: stay.plannedCheckOutAt,
      config,
      timeZone,
      now,
    });

    const dateOption = eligibleDates.find((d) => d.serviceDate === dto.serviceDate);
    if (!dateOption) {
      throw new BadRequestException("Ngày dùng bữa không nằm trong lịch lưu trú của phòng");
    }

    if (
      !dateOption.slots.includes(dto.servingSlot) ||
      now >= slotLock(dto.serviceDate, dto.servingSlot, config, timeZone)
    ) {
      throw new ConflictException("Ca đã chốt. Vui lòng chọn ca khác hoặc liên hệ lễ tân.");
    }

    this.validateSlotAndDelivery(config, dto.servingSlot, dto.deliveryMode, true);

    const saved = await this.breakfastRepository.upsertOrderInTransaction({
      hotelId: context.hotelId,
      roomId: context.roomId,
      stayId: context.stayId,
      sessionId: context.sessionId,
      serviceDate: dto.serviceDate,
      servingSlot: dto.servingSlot,
      deliveryMode: dto.deliveryMode,
      expectedUpdatedAt: dto.expectedUpdatedAt,
      expectedTotalAmount: dto.expectedTotalAmount,
      guestNote: dto.guestNote,
      source: "GUEST_QR",
      items: dto.items,
    });

    return this.guestOrder(saved, config, timeZone, new Date());
  }

  async guestCancelOrder(
    context: GuestSessionContext,
    orderId: string,
    dto: GuestCancelBreakfastOrderInput,
  ) {
    await this.assertBreakfastFeatureEnabled(context.hotelId);

    const cancelled = await this.breakfastRepository.cancelOrderByGuest({
      hotelId: context.hotelId,
      sessionId: context.sessionId,
      expectedUpdatedAt: dto.expectedUpdatedAt,
      stayId: context.stayId,
      orderId,
      reason: dto.reason,
    });

    return {
      id: cancelled.id,
      serviceDate: cancelled.serviceDate,
      status: cancelled.status,
      cancelledAt: cancelled.cancelledAt?.toISOString() ?? null,
      cancelReason: cancelled.cancelReason ?? null,
    };
  }
}
