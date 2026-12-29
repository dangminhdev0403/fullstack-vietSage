import { createHash, randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import {
  BookingPaymentIntent,
  BookingPaymentMode,
  BookingPaymentStatus,
  DomainEventStatus,
  FolioItemSourceType,
  FolioItemType,
  FolioStatus,
  GuestRequestActorType,
  GuestRequestBillingPostStatus,
  GuestRequestStatus,
  GuestSessionStatus,
  GuestStayStatus,
  HousekeepingNotificationStatus,
  HousekeepingTaskPriority,
  HousekeepingTaskStatus,
  Invoice,
  InvoiceStatus,
  PaymentMethod,
  PaymentProvider,
  PaymentStatus,
  Prisma,
  ReceivableDebtorType,
  ReceivableStatus,
  RoomStatus,
} from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import { AppLogger } from "../../../common/logging/app-logger.service";
import {
  ChannexAriSyncTrigger,
  GUEST_REQUEST_EVENT_PUBLISHER,
  NOOP_GUEST_REQUEST_EVENT_PUBLISHER,
  type GuestRequestEventPublisher,
} from "../../../shared/events";
import { CodesService } from "../../codes/codes-public";
import { HotelAccessService } from "../../property/property-public";
import { activeGuestRequestStatuses } from "../../guest-operations/guest-operations-public";
import { BillingRepository } from "../infrastructure/repositories/billing.repository";
import {
  addDaysYmd,
  diffCalendarDays,
  startOfPlainDate,
  toYmd,
  VIETNAM_TIME_ZONE,
} from "../../../common/time/vietnam-temporal";
import { calculateReservationChargeTotal } from "../../../common/pricing/reservation-charge-total";
import {
  RequestRealtimeEmitter,
  type HousekeepingTaskPayload,
} from "../../../request-realtime.emitter";
import {
  CollectReceivableInput,
  CreateBookingPaymentInput,
  ListFoliosQueryInput,
  TransferToReceivableInput,
} from "../domain/schemas/billing.schema";

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

function toPagination(page?: number, limit?: number) {
  const safePage = Math.max(page ?? DEFAULT_PAGE, 1);
  const safeLimit = Math.min(Math.max(limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);

  return {
    page: safePage,
    limit: safeLimit,
    skip: (safePage - 1) * safeLimit,
    take: safeLimit,
  };
}

interface BillingPriceSnapshot {
  unitPrice: Prisma.Decimal;
  currency: string;
}

function extractBillingPriceSnapshot(metadata: unknown): BillingPriceSnapshot | null {
  if (!metadata) return null;
  let parsed = metadata;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const snapshot = (parsed as Record<string, any>).billingPriceSnapshot;
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    return null;
  }

  const rawPrice = snapshot.unitPrice !== undefined ? snapshot.unitPrice : snapshot.price;
  if (rawPrice === undefined || rawPrice === null || rawPrice === "") {
    return null;
  }

  const rawCurrency = snapshot.currency;
  if (typeof rawCurrency !== "string" || !rawCurrency.trim()) {
    return null;
  }

  try {
    const decimal = new Prisma.Decimal(rawPrice);
    if (decimal.isNaN() || decimal.lt(0)) {
      return null;
    }
    return {
      unitPrice: decimal,
      currency: rawCurrency.trim(),
    };
  } catch {
    return null;
  }
}
function parseSnapshot(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as Record<string, any>;
    } catch {
      return {};
    }
  }
  if (typeof raw === "object") return raw as Record<string, any>;
  return {};
}

function resolveServiceSource(item: {
  itemType: string;
  sourceType: string;
  nameSnapshot?: string;
  descriptionSnapshot?: string | null;
  billingSourceSnapshot?: unknown;
}): { isExternal: boolean; partnerName?: string } {
  if (item.itemType === "ROOM_CHARGE" || item.itemType === "DISCOUNT") {
    return { isExternal: false };
  }

  const snapshot = parseSnapshot(item.billingSourceSnapshot);
  const isExternal =
    snapshot.serviceSource === "EXTERNAL" ||
    snapshot.serviceSource === "MARKETPLACE" ||
    snapshot.isExternal === true ||
    !!snapshot.marketplaceOrderId ||
    !!snapshot.partnerName ||
    (item.sourceType === "SYSTEM" && !!snapshot.serviceTenantId) ||
    /đối tác|bên ngoài|marketplace|external|massage|spa/i.test(item.nameSnapshot ?? "") ||
    /đối tác|bên ngoài|marketplace|external|massage|spa/i.test(item.descriptionSnapshot ?? "") ||
    /đối tác|bên ngoài|marketplace|external|massage|spa/i.test(snapshot.categoryName ?? "") ||
    /đối tác|bên ngoài|marketplace|external|massage|spa/i.test(snapshot.serviceName ?? "");

  const partnerName = isExternal
    ? (snapshot.partnerName ?? snapshot.serviceTenantName ?? "Đối tác dịch vụ")
    : undefined;

  return { isExternal, partnerName };
}

// Checkout/invoice generation must use FolioItem rows as financial source of truth;
// Folio cached totals are a read model only and must not be trusted for snapshots.
@Injectable()
export class BillingService {
  private readonly eventPublisher: GuestRequestEventPublisher;
  private readonly stayConversationCloser?: {
    publishConversationClosed?: (payload: any) => Promise<void> | void;
  };

  constructor(
    private readonly billingRepository: BillingRepository,
    private readonly hotelAccessService: HotelAccessService,
    private readonly prisma: PrismaService,
    private readonly codesService: CodesService,
    private readonly logger: AppLogger,
    @Optional()
    @Inject(GUEST_REQUEST_EVENT_PUBLISHER)
    eventPublisher?: GuestRequestEventPublisher,
    @Optional() private readonly channexAriSyncTrigger?: ChannexAriSyncTrigger,
  ) {
    this.eventPublisher = eventPublisher ?? NOOP_GUEST_REQUEST_EVENT_PUBLISHER;
    this.stayConversationCloser = this.eventPublisher;
  }

  private async syncCheckoutAvailability(hotelId: string, stayId: string): Promise<void> {
    if (!this.channexAriSyncTrigger) return;
    try {
      const stay = await this.prisma.guestStay.findFirst({
        where: { id: stayId, hotelId, checkedOutAt: { not: null } },
        select: { plannedCheckOutAt: true },
      });
      if (stay) {
        this.channexAriSyncTrigger.triggerCheckoutAvailabilitySync(hotelId, stay.plannedCheckOutAt);
      }
    } catch (error) {
      this.logger.warn({ event: "CHECKOUT_AVAILABILITY_LOOKUP_FAILED", hotelId, stayId, error });
    }
  }

  private async emitRoomStatusUpdatedAfterCheckout(hotelId: string, roomId?: string | null) {
    if (!roomId) return;
    try {
      const room = await this.prisma.room.findFirst({
        where: { id: roomId, hotelId },
        select: { roomNumber: true, status: true, updatedAt: true },
      });
      if (!room || room.status !== RoomStatus.PROCESSING) return;
      RequestRealtimeEmitter.emitRoomStatusUpdated({
        hotelId,
        roomId,
        roomNumber: room.roomNumber,
        status: room.status,
        previousStatus: RoomStatus.OCCUPIED,
        updatedAt: room.updatedAt,
      });
    } catch {
      // Realtime delivery must not fail a committed checkout.
    }
  }

  private async ensureCheckoutHousekeepingTask(
    tx: Prisma.TransactionClient,
    input: { hotelId: string; roomId: string; stayId: string; actorUserId?: string },
    createdTasks: HousekeepingTaskPayload[],
  ) {
    const existingTask = await tx.housekeepingTask.findFirst({
      where: {
        hotelId: input.hotelId,
        roomId: input.roomId,
        status: {
          in: [
            HousekeepingTaskStatus.QUEUED,
            HousekeepingTaskStatus.CLAIMED,
            HousekeepingTaskStatus.IN_PROGRESS,
            HousekeepingTaskStatus.BLOCKED,
          ],
        },
      },
      select: { id: true },
    });
    if (existingTask) return;

    const task = await tx.housekeepingTask.create({
      data: {
        hotelId: input.hotelId,
        roomId: input.roomId,
        stayId: input.stayId,
        status: HousekeepingTaskStatus.QUEUED,
        priority: HousekeepingTaskPriority.NORMAL,
        notes: null,
        version: 1,
      },
      include: { room: { select: { roomNumber: true } } },
    });
    await tx.housekeepingTaskHistory.create({
      data: {
        taskId: task.id,
        fromStatus: null,
        toStatus: HousekeepingTaskStatus.QUEUED,
        actorUserId: input.actorUserId ?? null,
        reason: "CHECKOUT",
        notes: null,
      },
    });
    await tx.housekeepingNotification.create({
      data: {
        hotelId: input.hotelId,
        taskId: task.id,
        title: "Yêu cầu dọn phòng mới",
        message: `Phòng ${task.room.roomNumber} vừa check-out, cần dọn dẹp`,
        status: HousekeepingNotificationStatus.UNREAD,
      },
    });
    createdTasks.push({
      hotelId: input.hotelId,
      taskId: task.id,
      roomId: task.roomId,
      roomNumber: task.room.roomNumber,
      status: task.status,
      previousStatus: null,
      priority: task.priority,
      notes: task.notes,
      reason: "CHECKOUT",
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
    });
  }

  private emitCheckoutHousekeepingTasks(createdTasks: HousekeepingTaskPayload[]) {
    for (const task of createdTasks) {
      try {
        RequestRealtimeEmitter.emitHousekeepingTaskCreated(task);
      } catch {
        // Durable task and notification were committed before realtime delivery.
      }
    }
  }

  async listFolios(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    query: ListFoliosQueryInput,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    const scope = (await this.hotelAccessService.resolveRoomScope?.(
      actorUserId,
      activeRoleId,
      hotelId,
    )) ?? { allowedRoomId: null, allowedRoomIds: null };
    const pagination = toPagination(query.page, query.limit);
    const result = await this.billingRepository.listFolios({
      hotelId,
      ...query,
      allowedRoomIds: scope.allowedRoomId ? [scope.allowedRoomId] : scope.allowedRoomIds,
      skip: pagination.skip,
      take: pagination.take,
    });

    const resolveFolioFinancials = (folio: any) => {
      const invoice = folio.invoices?.[0] ?? null;
      const roomChargeItems = Array.isArray(folio.items) ? folio.items : [];
      const hasRoomChargeItem = roomChargeItems.length > 0;
      const postedRoomCharge = roomChargeItems.reduce(
        (sum: Prisma.Decimal, it: any) => sum.add(it.totalSnapshot ?? 0),
        new Prisma.Decimal(0),
      );

      let subtotal = new Prisma.Decimal(folio.subtotalAmount ?? 0);
      let total = new Prisma.Decimal(folio.totalAmount ?? 0);
      let estimatedRoomCharge: ReturnType<BillingService["calculateEstimatedRoomCharge"]> | null =
        null;

      if (folio.status === FolioStatus.OPEN && !invoice) {
        try {
          estimatedRoomCharge = this.calculateEstimatedRoomCharge(folio);
          if (estimatedRoomCharge && !hasRoomChargeItem) {
            subtotal = subtotal.add(estimatedRoomCharge.subtotal);
            total = total.add(estimatedRoomCharge.subtotal);
          }
        } catch {
          estimatedRoomCharge = null;
        }
      }

      const totalNum = total.toNumber();
      const paidAmount = invoice
        ? Math.max(0, new Prisma.Decimal(invoice.paidAmount ?? 0).toNumber())
        : 0;
      const balanceAmount = invoice
        ? Math.max(
            0,
            new Prisma.Decimal(
              invoice.balanceAmount ?? Math.max(0, totalNum - paidAmount),
            ).toNumber(),
          )
        : Math.max(0, totalNum);

      return {
        invoice,
        hasRoomChargeItem,
        postedRoomCharge,
        subtotal,
        total,
        estimatedRoomCharge,
        totalNum,
        paidAmount,
        balanceAmount,
      };
    };

    const summarySource: any[] = Array.isArray((result as any).summaryRows)
      ? (result as any).summaryRows
      : result.rows;

    const summary = summarySource.reduce(
      (acc, folio) => {
        const fin = resolveFolioFinancials(folio);
        acc.totalFolios += 1;
        acc.totalValue += fin.totalNum;
        acc.collectedAmount += fin.paidAmount;
        acc.outstandingAmount += fin.balanceAmount;
        if (folio.status === FolioStatus.OPEN) {
          acc.openFolios += 1;
          acc.openValue += fin.totalNum;
        } else if (
          folio.status === FolioStatus.CLOSED ||
          folio.status === FolioStatus.CHECKOUT_PENDING
        ) {
          acc.closedFolios += 1;
          acc.closedValue += fin.totalNum;
        }
        return acc;
      },
      {
        totalFolios: 0,
        openFolios: 0,
        closedFolios: 0,
        totalValue: 0,
        collectedAmount: 0,
        outstandingAmount: 0,
        openValue: 0,
        closedValue: 0,
      },
    );

    return {
      page: pagination.page,
      limit: pagination.limit,
      total: result.total,
      ...(query.includeSummary !== false ? { summary } : {}),
      items: result.rows.map((folio) => {
        const fin = resolveFolioFinancials(folio);
        const primaryReceivable = (folio as any).hotelReceivables?.[0] ?? null;
        const bookingCode =
          folio.stay?.reservationCode ?? (folio.stay as any)?.reservation?.reservationCode ?? null;
        const stayDates = {
          checkIn: folio.stay?.checkedInAt ?? folio.stay?.plannedCheckInAt ?? null,
          checkOut: folio.stay?.checkedOutAt ?? folio.stay?.plannedCheckOutAt ?? null,
        };
        const debtor = primaryReceivable
          ? {
              debtorName: primaryReceivable.debtorName,
              debtorType: primaryReceivable.debtorType,
              partnerName: primaryReceivable.debtorPartner?.name ?? null,
              outstandingAmount: Number(primaryReceivable.outstandingAmount),
              status: primaryReceivable.status,
            }
          : (folio.stay as any)?.reservation?.sourcePartner
            ? {
                debtorName: (folio.stay as any).reservation.sourcePartner.name,
                debtorType: "PARTNER" as const,
                partnerName: (folio.stay as any).reservation.sourcePartner.name,
                outstandingAmount: fin.balanceAmount,
                status: fin.balanceAmount > 0 ? "OPEN" : "SETTLED",
              }
            : null;

        return {
          ...folio,
          invoices: undefined,
          items: undefined,
          hotelReceivables: undefined,
          invoiceId: fin.invoice?.id ?? null,
          invoice: fin.invoice,
          subtotal: fin.subtotal,
          tax: folio.taxAmount,
          discount: folio.discountAmount,
          total: fin.total,
          paidAmount: fin.paidAmount,
          balanceAmount: fin.balanceAmount,
          postedRoomCharge: fin.hasRoomChargeItem ? fin.postedRoomCharge : null,
          estimatedRoomCharge: fin.estimatedRoomCharge,
          roomRateComparison: fin.estimatedRoomCharge?.rateComparison ?? null,
          bookingCode,
          stayDates,
          debtor,
        };
      }),
    };
  }

  async getFolioDetail(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    folioId: string,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    const scope = (await this.hotelAccessService.resolveRoomScope?.(
      actorUserId,
      activeRoleId,
      hotelId,
    )) ?? { hotel: {} as any, allowedRoomId: null, mode: "HOTEL_WIDE" };
    const folio = await this.billingRepository.findFolioDetail(hotelId, folioId);

    if (!folio) {
      throw new NotFoundException("Không tìm thấy hóa đơn lưu trú");
    }
    this.hotelAccessService.assertRoomAccess?.(scope, folio.roomId);

    const summary = await this.buildFolioSummary(hotelId, folioId);

    return {
      ...folio,
      subtotal: summary.subtotal,
      tax: summary.tax,
      discount: summary.discount,
      total: summary.total,
      itemCount: summary.itemCount,
      serviceCount: summary.serviceCount,
      roomChargeCount: summary.roomChargeCount,
      roomRateComparison: summary.roomRateComparison,
      isStale: summary.isStale,
      requiresRecalculation: summary.requiresRecalculation,
      hasDuplicateOpenFolios: summary.hasDuplicateOpenFolios,
    };
  }

  async getActiveFolioByStay(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    stayId: string,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    const scope = (await this.hotelAccessService.resolveRoomScope?.(
      actorUserId,
      activeRoleId,
      hotelId,
    )) ?? { hotel: {} as any, allowedRoomId: null, mode: "HOTEL_WIDE" };
    const folios = await this.billingRepository.findActiveFoliosByStay(hotelId, stayId);

    if (folios.length === 0) {
      throw new NotFoundException("Không tìm thấy hóa đơn lưu trú đang mở cho lượt lưu trú");
    }
    this.hotelAccessService.assertRoomAccess?.(scope, folios[0].roomId);

    if (folios.length > 1) {
      this.logger.warn({
        event: "DUPLICATE_OPEN_FOLIO_DETECTED",
        hotelId,
        stayId,
        folioId: folios[0].id,
        duplicateCount: folios.length,
        timestamp: new Date().toISOString(),
      });
    }

    return { ...folios[0], hasDuplicateOpenFolios: folios.length > 1 };
  }

  async listFolioItems(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    folioId: string,
    query: { page?: number; limit?: number },
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    const scope = (await this.hotelAccessService.resolveRoomScope?.(
      actorUserId,
      activeRoleId,
      hotelId,
    )) ?? { hotel: {} as any, allowedRoomId: null, mode: "HOTEL_WIDE" };
    await this.ensureFolioExists(hotelId, folioId, scope);
    const pagination = toPagination(query.page, query.limit);
    const result = await this.billingRepository.listFolioItems({
      hotelId,
      folioId,
      skip: pagination.skip,
      take: pagination.take,
    });

    const items = result.rows.map((item) => {
      const { isExternal, partnerName } = resolveServiceSource({
        itemType: item.itemType,
        sourceType: item.sourceType,
        nameSnapshot: item.nameSnapshot,
        descriptionSnapshot: item.descriptionSnapshot,
        billingSourceSnapshot: item.billingSourceSnapshot,
      });
      return {
        ...item,
        serviceSource: isExternal ? "EXTERNAL" : "HOTEL",
        partnerName,
      };
    });

    return {
      page: pagination.page,
      limit: pagination.limit,
      total: result.total,
      items,
    };
  }

  async addFolioItem(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    folioId: string,
    input: {
      itemType: FolioItemType;
      name: string;
      description?: string;
      amount: number;
      quantity?: number;
      reportCategory?: "ROOM" | "OTHER";
    },
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    const scope = (await this.hotelAccessService.resolveRoomScope?.(
      actorUserId,
      activeRoleId,
      hotelId,
    )) ?? { hotel: {} as any, allowedRoomId: null, mode: "HOTEL_WIDE" };

    return this.prisma.$transaction(async (tx) => {
      const folio = await tx.folio.findFirst({
        where: { id: folioId, hotelId },
      });
      if (!folio) {
        throw new NotFoundException("Không tìm thấy hóa đơn lưu trú");
      }
      this.hotelAccessService.assertRoomAccess?.(scope, folio.roomId);
      if (folio.status !== FolioStatus.OPEN) {
        throw new BadRequestException("Hóa đơn lưu trú không ở trạng thái Mở để thêm mục");
      }

      const qty = input.quantity ?? 1;
      const amountDecimal = new Prisma.Decimal(input.amount);

      let subtotalSnapshot = new Prisma.Decimal(0);
      let discountAmountSnapshot = new Prisma.Decimal(0);
      let totalSnapshot = new Prisma.Decimal(0);

      if (input.itemType === FolioItemType.DISCOUNT) {
        discountAmountSnapshot = amountDecimal.mul(qty);
        totalSnapshot = discountAmountSnapshot.negated();
      } else {
        subtotalSnapshot = amountDecimal.mul(qty);
        totalSnapshot = subtotalSnapshot;
      }

      const item = await tx.folioItem.create({
        data: {
          hotelId,
          folioId,
          stayId: folio.stayId,
          itemType: input.itemType,
          sourceType: FolioItemSourceType.MANUAL,
          nameSnapshot: input.name,
          descriptionSnapshot: input.description,
          quantity: qty,
          unitPriceSnapshot: amountDecimal,
          subtotalSnapshot,
          taxAmountSnapshot: new Prisma.Decimal(0),
          discountAmountSnapshot,
          totalSnapshot,
          currency: folio.currency,
          ...(input.reportCategory
            ? { metadataSnapshotJson: { reportCategory: input.reportCategory } }
            : {}),
          billingSourceSnapshot: {
            addedByUserId: actorUserId,
            addedAt: new Date().toISOString(),
            ...(input.reportCategory ? { reportCategory: input.reportCategory } : {}),
          },
          postedByUserId: actorUserId,
        },
      });

      const folioItems = await tx.folioItem.findMany({
        where: { hotelId, folioId, voidedAt: null },
      });
      const totals = this.computeTotalsFromFolioItems(folioItems);

      let effectiveTotal = totals.totalAmount;
      const hasRoomChargeItem = folioItems.some((it) => it.itemType === FolioItemType.ROOM_CHARGE);
      if (!hasRoomChargeItem) {
        const fullFolio = await tx.folio.findFirst({
          where: { id: folioId },
          include: { room: true, stay: true },
        });
        if (fullFolio?.stay?.nightlyRateSnapshot != null) {
          try {
            const est = this.calculateEstimatedRoomCharge(fullFolio);
            effectiveTotal = effectiveTotal.add(est.subtotal);
          } catch {
            // Ignore if calculation not available
          }
        }
      }
      if (effectiveTotal.lt(0)) {
        throw new BadRequestException("DISCOUNT_MAKES_TOTAL_NEGATIVE");
      }
      await tx.folio.update({
        where: { id: folioId },
        data: {
          subtotalAmount: totals.subtotalAmount,
          taxAmount: totals.taxAmount,
          discountAmount: totals.discountAmount,
          totalAmount: totals.totalAmount,
        },
      });

      return item;
    });
  }

  async voidFolioItem(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    folioId: string,
    itemId: string,
    reason?: string,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    const scope = (await this.hotelAccessService.resolveRoomScope?.(
      actorUserId,
      activeRoleId,
      hotelId,
    )) ?? { hotel: {} as any, allowedRoomId: null, mode: "HOTEL_WIDE" };

    return this.prisma.$transaction(async (tx) => {
      const folio = await tx.folio.findFirst({
        where: { id: folioId, hotelId },
      });
      if (!folio) {
        throw new NotFoundException("Không tìm thấy hóa đơn lưu trú");
      }
      this.hotelAccessService.assertRoomAccess?.(scope, folio.roomId);
      if (folio.status !== FolioStatus.OPEN) {
        throw new BadRequestException("Hóa đơn lưu trú không ở trạng thái Mở để hủy mục");
      }

      const item = await tx.folioItem.findFirst({
        where: { id: itemId, folioId, hotelId },
      });
      if (!item) {
        throw new NotFoundException("Không tìm thấy mục hóa đơn lưu trú");
      }
      if (item.voidedAt) {
        throw new BadRequestException("Mục này đã bị hủy trước đó");
      }

      await tx.folioItem.update({
        where: { id: itemId },
        data: {
          voidedAt: new Date(),
          voidedByUserId: actorUserId,
          voidReason: reason ?? "Hủy bởi lễ tân",
        },
      });

      const folioItems = await tx.folioItem.findMany({
        where: { hotelId, folioId, voidedAt: null },
      });
      const totals = this.computeTotalsFromFolioItems(folioItems);

      let effectiveTotal = totals.totalAmount;
      const hasRoomChargeItem = folioItems.some((it) => it.itemType === FolioItemType.ROOM_CHARGE);
      if (!hasRoomChargeItem) {
        const fullFolio = await tx.folio.findFirst({
          where: { id: folioId },
          include: { room: true, stay: true },
        });
        if (fullFolio?.stay?.nightlyRateSnapshot != null) {
          try {
            const est = this.calculateEstimatedRoomCharge(fullFolio);
            effectiveTotal = effectiveTotal.add(est.subtotal);
          } catch {
            // Ignore if calculation not available
          }
        }
      }
      if (effectiveTotal.lt(0)) {
        throw new BadRequestException("DISCOUNT_MAKES_TOTAL_NEGATIVE");
      }
      await tx.folio.update({
        where: { id: folioId },
        data: {
          subtotalAmount: totals.subtotalAmount,
          taxAmount: totals.taxAmount,
          discountAmount: totals.discountAmount,
          totalAmount: totals.totalAmount,
        },
      });

      return { success: true };
    });
  }

  async getFolioSummary(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    folioId: string,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    const scope = (await this.hotelAccessService.resolveRoomScope?.(
      actorUserId,
      activeRoleId,
      hotelId,
    )) ?? { hotel: {} as any, allowedRoomId: null, mode: "HOTEL_WIDE" };
    await this.ensureFolioExists(hotelId, folioId, scope);
    return this.buildFolioSummary(hotelId, folioId);
  }

  async getInvoiceDetail(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    invoiceId: string,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    const scope = (await this.hotelAccessService.resolveRoomScope?.(
      actorUserId,
      activeRoleId,
      hotelId,
    )) ?? { hotel: {} as any, allowedRoomId: null, mode: "HOTEL_WIDE" };
    const detail = await this.billingRepository.findInvoiceDetail(hotelId, invoiceId);

    if (!detail) {
      throw new NotFoundException("Không tìm thấy invoice");
    }
    this.hotelAccessService.assertRoomAccess?.(
      scope,
      detail.invoice.stay.room?.id ?? (detail.invoice.stay as any).roomId,
    );

    return {
      invoice: {
        id: detail.invoice.id,
        invoiceNumber: detail.invoice.invoiceNumber,
        status: detail.invoice.status,
        currency: detail.invoice.currency,
        issuedAt: detail.invoice.issuedAt,
        subtotalAmount: detail.invoice.subtotalAmount,
        taxAmount: detail.invoice.taxAmount,
        discountAmount: detail.invoice.discountAmount,
        totalAmount: detail.invoice.totalAmount,
        paidAmount: detail.invoice.paidAmount,
        balanceAmount: detail.invoice.balanceAmount,
      },
      folio: {
        id: detail.invoice.folio.id,
        folioNumber: detail.invoice.folio.folioNumber,
        status: detail.invoice.folio.status,
      },
      stay: {
        id: detail.invoice.stay.id,
        guestName: detail.invoice.stay.guestDisplayName,
        roomNumber: detail.invoice.stay.room.roomNumber,
        checkInAt: detail.invoice.stay.checkedInAt ?? detail.invoice.stay.plannedCheckInAt,
        checkOutAt: detail.invoice.stay.checkedOutAt ?? detail.invoice.stay.plannedCheckOutAt,
      },
      items: detail.items.map((item) => {
        const { isExternal, partnerName } = resolveServiceSource({
          itemType: item.itemType,
          sourceType: item.sourceType,
          nameSnapshot: item.nameSnapshot,
          descriptionSnapshot: item.descriptionSnapshot,
          billingSourceSnapshot: item.billingSourceSnapshot,
        });
        return {
          id: item.id,
          type: item.itemType,
          name: item.nameSnapshot,
          description: item.descriptionSnapshot ?? null,
          quantity: item.quantity,
          unitPrice: item.unitPriceSnapshot,
          subtotal: item.subtotalSnapshot,
          taxAmount: item.taxAmountSnapshot,
          discountAmount: item.discountAmountSnapshot,
          total: item.totalSnapshot,
          postedAt: item.postedAt,
          serviceSource: isExternal ? ("EXTERNAL" as const) : ("HOTEL" as const),
          partnerName,
        };
      }),
      payments: detail.payments.map((payment) => ({
        id: payment.id,
        hotelId: payment.hotelId,
        invoiceId: payment.invoiceId,
        folioId: payment.folioId,
        stayId: payment.stayId,
        paymentNumber: payment.paymentNumber,
        status: payment.status,
        provider: payment.provider,
        method: payment.method,
        currency: payment.currency,
        amount: payment.amount,
        paidAmount: payment.paidAmount,
        refundedAmount: payment.refundedAmount,
        providerSessionId: payment.providerSessionId,
        providerPaymentId: payment.providerPaymentId,
        paymentUrl: payment.paymentUrl,
        expiresAt: payment.expiresAt,
        confirmedAt: payment.confirmedAt,
        failedAt: payment.failedAt,
        failureReason: payment.failureReason,
        createdAt: payment.createdAt,
        updatedAt: payment.updatedAt,
      })),
    };
  }

  async validateFolioForCheckout(hotelId: string, folioId: string) {
    const summary = await this.buildFolioSummary(hotelId, folioId);

    if (summary.isStale) {
      this.logger.warn({
        event: "FOLIO_CHECKOUT_BLOCKED_DUE_TO_STALE",
        hotelId,
        stayId: summary.stayId,
        folioId,
        timestamp: new Date().toISOString(),
      });
      throw new ConflictException("FOLIO_STALE_MUST_RECALCULATE_BEFORE_CHECKOUT");
    }

    if (summary.total.lt(0)) {
      throw new ConflictException("FOLIO_TOTAL_CANNOT_BE_NEGATIVE");
    }

    if (this.prisma.folioItem?.findFirst) {
      const mismatchedItem = await this.prisma.folioItem.findFirst({
        where: {
          hotelId,
          folioId,
          voidedAt: null,
          currency: { not: summary.currency },
        },
      });
      if (mismatchedItem) {
        throw new ConflictException("FOLIO_CURRENCY_MISMATCH");
      }
    }

    return summary;
  }

  private async buildFolioSummary(hotelId: string, folioId: string) {
    const result = await this.billingRepository.getFolioSummary(hotelId, folioId);

    if (!result) {
      throw new NotFoundException("Không tìm thấy hóa đơn lưu trú");
    }

    const counts = result.grouped.reduce(
      (acc, group) => {
        acc.itemCount += group._count._all;

        if (group.itemType === FolioItemType.SERVICE) {
          acc.serviceCount = group._count._all;
        }

        if (group.itemType === FolioItemType.ROOM_CHARGE) {
          acc.roomChargeCount = group._count._all;
        }

        return acc;
      },
      { itemCount: 0, serviceCount: 0, roomChargeCount: 0 },
    );
    const activeServiceRequests = this.prisma.guestRequest?.findMany
      ? await this.prisma.guestRequest.findMany({
          where: {
            hotelId,
            stayId: result.folio.stayId,
            status: { in: [...activeGuestRequestStatuses] },
          },
          include: {
            serviceItem: {
              include: { category: true },
            },
            room: true,
          },
          orderBy: { createdAt: "asc" },
        })
      : [];
    const latestItemPostedAt = result.latestItemPostedAt;
    const isStale = Boolean(latestItemPostedAt && result.folio.updatedAt < latestItemPostedAt);
    const requiresRecalculation = isStale;

    if (isStale) {
      this.logger.warn({
        event: "FOLIO_STALE_DETECTED",
        hotelId,
        stayId: result.folio.stayId,
        folioId,
        folioUpdatedAt: result.folio.updatedAt.toISOString(),
        latestItemPostedAt: latestItemPostedAt?.toISOString(),
        timestamp: new Date().toISOString(),
      });
    }

    let subtotal = result.folio.subtotalAmount;
    let total = result.folio.totalAmount;
    let estimatedRoomCharge: ReturnType<BillingService["calculateEstimatedRoomCharge"]> | null =
      null;

    if (
      result.folio.status === FolioStatus.OPEN &&
      counts.roomChargeCount === 0 &&
      Boolean((result.folio as any).room)
    ) {
      try {
        estimatedRoomCharge = this.calculateEstimatedRoomCharge(result.folio);
        subtotal = subtotal.add(estimatedRoomCharge.subtotal);
        total = total.add(estimatedRoomCharge.subtotal);
      } catch (err) {
        this.logger?.warn?.({
          event: "CALCULATE_ESTIMATED_ROOM_CHARGE_FALLBACK_ZERO",
          folioId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    const invoice = (result.folio as any).invoices?.[0] ?? null;

    let estimatedDepositAmount = 0;
    if (!invoice) {
      const stayReservationId = (result.folio as any)?.stay?.reservationId ?? null;
      const stayGroupId = (result.folio as any)?.stay?.reservation?.groupId ?? null;
      let unappliedDeposit = new Prisma.Decimal(0);
      try {
        if (typeof this.prisma.bookingPaymentAllocation?.findMany === "function") {
          const unconsumedAllocs = await this.prisma.bookingPaymentAllocation.findMany({
            where: {
              hotelId,
              invoiceId: null,
              bookingPayment: {
                hotelId,
                status: { in: [BookingPaymentStatus.COMPLETED, BookingPaymentStatus.ALLOCATED] },
              },
              OR: [
                { folioId },
                ...(stayReservationId ? [{ reservationId: stayReservationId, folioId: null }] : []),
                ...(stayGroupId
                  ? [{ groupId: stayGroupId, folioId: null, reservationId: null }]
                  : []),
              ],
            },
            select: { allocatedAmount: true },
          });
          for (const alloc of unconsumedAllocs) {
            const amt = new Prisma.Decimal(alloc.allocatedAmount ?? 0);
            if (amt.gt(0)) unappliedDeposit = unappliedDeposit.add(amt);
          }
        }
        if (
          (stayReservationId || stayGroupId) &&
          typeof this.prisma.bookingPayment?.findMany === "function"
        ) {
          const payments = await this.prisma.bookingPayment.findMany({
            where: {
              hotelId,
              OR: [
                ...(stayReservationId ? [{ reservationId: stayReservationId }] : []),
                ...(stayGroupId ? [{ groupId: stayGroupId, reservationId: null }] : []),
              ],
              status: { in: [BookingPaymentStatus.COMPLETED, BookingPaymentStatus.ALLOCATED] },
            },
            select: {
              receivedAmount: true,
              allocations: { select: { allocatedAmount: true } },
            },
          });
          for (const p of payments) {
            const alreadyAllocated = (p.allocations || []).reduce(
              (sum: Prisma.Decimal, a) => sum.add(new Prisma.Decimal(a.allocatedAmount ?? 0)),
              new Prisma.Decimal(0),
            );
            const unallocated = new Prisma.Decimal(p.receivedAmount ?? 0).sub(alreadyAllocated);
            if (unallocated.gt(0)) unappliedDeposit = unappliedDeposit.add(unallocated);
          }
        }
      } catch (error) {
        this.logger?.warn?.("Unable to estimate unapplied deposit in buildFolioSummary", {
          module: "billing",
          service: BillingService.name,
          operation: "buildFolioSummary",
          hotelId,
          folioId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
      estimatedDepositAmount = unappliedDeposit.toNumber();
    } else {
      estimatedDepositAmount = Number(invoice.paidAmount ?? 0);
    }

    let rateComparison = estimatedRoomCharge?.rateComparison ?? null;
    if (!rateComparison && Boolean((result.folio as any).room)) {
      try {
        rateComparison = this.calculateEstimatedRoomCharge(result.folio).rateComparison;
      } catch {
        rateComparison = null;
      }
    }

    return {
      id: result.folio.id,
      hotelId: result.folio.hotelId,
      stayId: result.folio.stayId,
      folioNumber: result.folio.folioNumber,
      status: result.folio.status,
      currency: result.folio.currency,
      invoiceId: invoice?.id ?? null,
      invoice,
      subtotal,
      tax: result.folio.taxAmount,
      discount: result.folio.discountAmount,
      total,
      estimatedDepositAmount,
      estimatedRoomCharge,
      roomRateComparison: rateComparison,
      ...counts,
      isStale,
      isOverdue: Boolean(
        result.folio.status === FolioStatus.OPEN &&
        (result.folio as any)?.stay?.plannedCheckOutAt &&
        new Date((result.folio as any).stay.plannedCheckOutAt).getTime() < Date.now(),
      ),
      requiresRecalculation,
      hasDuplicateOpenFolios: false,
      activeServiceRequests: activeServiceRequests.map((request) => ({
        id: request.id,
        name: request.serviceItem?.name ?? request.title ?? "Dịch vụ",
        roomNumber: request.room?.roomNumber ?? null,
        status: request.status,
        quantity: request.quantity,
        unitPrice: (() => {
          const snapshot = extractBillingPriceSnapshot(request.metadata);
          if (snapshot) return snapshot.unitPrice.toNumber();
          const fallback =
            request.serviceItem?.priceOverride ??
            (request.serviceItem as any)?.category?.defaultPrice ??
            0;
          return Number(fallback);
        })(),
      })),
      latestItemPostedAt,
      updatedAt: result.folio.updatedAt,
    };
  }

  async issueInvoice(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    folioId: string,
    options?: {
      reconciliations?: Array<{
        requestId: string;
        action: "provided" | "cancelled";
        cancelReason?: string;
      }>;
      isEarlyDeparture?: boolean;
      expectedBalanceAmount?: number;
      adjustments?: Array<{
        clientRequestId: string;
        itemType: "MANUAL_CHARGE" | "DISCOUNT";
        name: string;
        description?: string;
        amount: number;
        quantity?: number;
        reportCategory?: "ROOM" | "OTHER";
      }>;
      effectiveCheckOutAt?: Date;
      hourlyCheckoutMode?: "ON_TIME" | "ADJUSTED";
      forReceivable?: boolean;
    },
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    const scope = (await this.hotelAccessService.resolveRoomScope?.(
      actorUserId,
      activeRoleId,
      hotelId,
    )) ?? { hotel: {} as any, allowedRoomId: null, mode: "HOTEL_WIDE" };
    await this.ensureFolioExists(hotelId, folioId, scope);
    const isReceivableCheckout = options?.forReceivable === true;
    const effectiveAdjustments = options?.adjustments;
    const effectiveIsEarlyDeparture = isReceivableCheckout ? false : options?.isEarlyDeparture;
    const effectiveHourlyCheckoutMode = isReceivableCheckout
      ? options?.hourlyCheckoutMode
        ? "ON_TIME"
        : undefined
      : options?.hourlyCheckoutMode;
    this.logger?.log?.({
      event: "CHECKOUT_ISSUE_INVOICE_REQUESTED",
      hotelId,
      folioId,
      actorUserId,
      ...(isReceivableCheckout ? { forReceivable: true } : {}),
      timestamp: new Date().toISOString(),
    });
    await this.validateFolioForCheckout(hotelId, folioId);

    const existingBeforeValidation = await this.prisma.invoice.findFirst({
      where: { hotelId, folioId },
    });
    if (existingBeforeValidation && options?.expectedBalanceAmount === undefined) {
      if (effectiveAdjustments && effectiveAdjustments.length > 0) {
        const existingItems = await this.prisma.folioItem.findMany({
          where: { hotelId, folioId, voidedAt: null },
        });
        this.assertAdjustmentsMatchExisting(effectiveAdjustments, existingItems);
      }
      await this.prisma.folio.updateMany({
        where: { id: folioId, hotelId, status: FolioStatus.OPEN },
        data: { status: FolioStatus.CHECKOUT_PENDING, checkoutStartedAt: new Date() },
      });
      if (this.prisma.guestStay?.updateMany) {
        await this.prisma.guestStay.updateMany({
          where: {
            id: existingBeforeValidation.stayId,
            hotelId,
            status: { in: [GuestStayStatus.ACTIVE, GuestStayStatus.CHECKED_IN] },
          },
          data: { status: GuestStayStatus.CHECKOUT_PENDING },
        });
      }
      this.logger?.warn?.({
        event: "CHECKOUT_ISSUE_INVOICE_REUSED_EXISTING_BEFORE_VALIDATION",
        hotelId,
        folioId,
        invoiceId: existingBeforeValidation.id,
        invoiceStatus: existingBeforeValidation.status,
        timestamp: new Date().toISOString(),
      });
      return existingBeforeValidation;
    }

    const createdHousekeepingTasks: HousekeepingTaskPayload[] = [];
    const issuedInvoice = await this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRawUnsafe(
          'SELECT id FROM "Folio" WHERE id = $1 AND "hotelId" = $2 FOR UPDATE',
          folioId,
          hotelId,
        );

        const folio = await tx.folio.findFirst({
          where: { id: folioId, hotelId },
          include: {
            hotel: { select: { id: true, name: true } },
            room: true,
            stay: true,
          },
        });

        if (!folio) {
          throw new NotFoundException("Không tìm thấy hóa đơn lưu trú");
        }

        if (
          folio.stay?.reservationId &&
          typeof (tx as any).reservation?.findUnique === "function"
        ) {
          const linkedReservation = await (tx as any).reservation.findUnique({
            where: { id: folio.stay.reservationId },
            select: { paymentCollect: true, otaPrepaidAmount: true, groupId: true },
          });
          const otaPrepaid = new Prisma.Decimal(linkedReservation?.otaPrepaidAmount ?? 0);
          if (linkedReservation?.paymentCollect === "OTA" && otaPrepaid.gt(0)) {
            const activeBookingPaymentCount =
              typeof tx.bookingPayment?.count === "function"
                ? await tx.bookingPayment.count({
                    where: {
                      hotelId,
                      OR: [
                        { reservationId: folio.stay.reservationId },
                        ...(linkedReservation.groupId
                          ? [{ groupId: linkedReservation.groupId, reservationId: null }]
                          : []),
                      ],
                      status: {
                        in: [BookingPaymentStatus.COMPLETED, BookingPaymentStatus.ALLOCATED],
                      },
                    },
                  })
                : typeof tx.bookingPayment?.findMany === "function"
                  ? (
                      await tx.bookingPayment.findMany({
                        where: {
                          hotelId,
                          OR: [
                            { reservationId: folio.stay.reservationId },
                            ...(linkedReservation.groupId
                              ? [{ groupId: linkedReservation.groupId, reservationId: null }]
                              : []),
                          ],
                          status: {
                            in: [BookingPaymentStatus.COMPLETED, BookingPaymentStatus.ALLOCATED],
                          },
                        },
                      })
                    ).length
                  : 1;
            const activeAllocationCount =
              typeof tx.bookingPaymentAllocation?.findMany === "function"
                ? (
                    await tx.bookingPaymentAllocation.findMany({
                      where: {
                        hotelId,
                        invoiceId: null,
                        bookingPayment: {
                          hotelId,
                          status: {
                            in: [BookingPaymentStatus.COMPLETED, BookingPaymentStatus.ALLOCATED],
                          },
                        },
                        OR: [
                          { folioId: folio.id },
                          { reservationId: folio.stay.reservationId, folioId: null },
                        ],
                      },
                    })
                  ).length
                : 0;
            if (activeBookingPaymentCount === 0 && activeAllocationCount === 0) {
              throw new ConflictException("OTA_PAYMENT_RECONCILIATION_REQUIRED");
            }
          }
        }

        const existingInvoice = await tx.invoice.findFirst({ where: { hotelId, folioId } });
        if (existingInvoice) {
          if (
            options?.expectedBalanceAmount !== undefined &&
            !new Prisma.Decimal(existingInvoice.balanceAmount).equals(options.expectedBalanceAmount)
          ) {
            throw new ConflictException("CHECKOUT_BALANCE_CHANGED");
          }
          if (effectiveAdjustments && effectiveAdjustments.length > 0) {
            const existingItems = await tx.folioItem.findMany({
              where: { hotelId, folioId, voidedAt: null },
            });
            this.assertAdjustmentsMatchExisting(effectiveAdjustments, existingItems);
          }
          if (folio.status === FolioStatus.OPEN) {
            await tx.folio.update({
              where: { id: folioId },
              data: { status: FolioStatus.CHECKOUT_PENDING, checkoutStartedAt: new Date() },
            });
            if (tx.guestStay?.updateMany) {
              await tx.guestStay.updateMany({
                where: {
                  id: folio.stayId,
                  hotelId,
                  status: { in: [GuestStayStatus.ACTIVE, GuestStayStatus.CHECKED_IN] },
                },
                data: { status: GuestStayStatus.CHECKOUT_PENDING },
              });
            }
          }
          this.logger?.warn?.({
            event: "CHECKOUT_ISSUE_INVOICE_REUSED_EXISTING",
            hotelId,
            stayId: folio.stayId,
            folioId,
            invoiceId: existingInvoice.id,
            folioStatus: folio.status,
            timestamp: new Date().toISOString(),
          });
          return existingInvoice;
        }

        if (folio.status !== FolioStatus.OPEN) {
          this.logger?.warn?.({
            event: "CHECKOUT_ISSUE_INVOICE_BLOCKED_INVALID_FOLIO_STATUS",
            hotelId,
            stayId: folio.stayId,
            folioId,
            folioStatus: folio.status,
            timestamp: new Date().toISOString(),
          });
          throw new ConflictException("FOLIO_NOT_OPEN_FOR_CHECKOUT");
        }

        await this.reconcileStayServiceRequests(
          tx,
          hotelId,
          folio,
          actorUserId,
          options?.reconciliations,
        );

        if (effectiveAdjustments && effectiveAdjustments.length > 0) {
          await this.processInvoiceAdjustments(
            tx,
            hotelId,
            folio,
            actorUserId,
            effectiveAdjustments,
          );
        }

        const issueNow = new Date();
        let resolvedEffectiveCheckOutAt: Date | undefined;
        if (options?.effectiveCheckOutAt !== undefined) {
          const candidate =
            options.effectiveCheckOutAt instanceof Date
              ? options.effectiveCheckOutAt
              : new Date(options.effectiveCheckOutAt);
          if (!Number.isFinite(candidate.getTime())) {
            throw new BadRequestException("Thời gian trả phòng không hợp lệ");
          }
          const stayStartRaw = folio.stay?.checkedInAt ?? folio.stay?.plannedCheckInAt;
          const stayStart = stayStartRaw ? new Date(stayStartRaw) : null;
          if (
            stayStart &&
            Number.isFinite(stayStart.getTime()) &&
            candidate.getTime() <= stayStart.getTime()
          ) {
            throw new BadRequestException("Thời gian trả phòng phải sau thời gian nhận phòng");
          }
          if (candidate.getTime() > issueNow.getTime() + 5 * 60 * 1000) {
            throw new BadRequestException(
              "Thời gian trả phòng không được lớn hơn thời điểm hiện tại",
            );
          }
          resolvedEffectiveCheckOutAt = candidate;
        }

        const invoiceNumber = await this.codesService.generateEntityCode("INVOICE", tx);

        await this.ensureRoomChargeFolioItem(tx, folio, actorUserId, {
          isEarlyDeparture: effectiveIsEarlyDeparture,
          effectiveCheckOutAt: resolvedEffectiveCheckOutAt,
          hourlyCheckoutMode: effectiveHourlyCheckoutMode,
        });
        const folioItems = await tx.folioItem.findMany({
          where: { hotelId, folioId, voidedAt: null },
          orderBy: [{ postedAt: "asc" }, { id: "asc" }],
        });

        const mismatchedItem = folioItems.find(
          (item) => item.currency && item.currency !== folio.currency,
        );
        if (mismatchedItem) {
          throw new ConflictException("FOLIO_CURRENCY_MISMATCH");
        }

        const totals = this.computeTotalsFromFolioItems(folioItems);

        let effectiveTotal = totals.totalAmount;
        const hasRoomChargeItem = folioItems.some(
          (it) => it.itemType === FolioItemType.ROOM_CHARGE,
        );
        if (!hasRoomChargeItem) {
          const fullFolio = await tx.folio.findFirst({
            where: { id: folioId },
            include: { room: true, stay: true },
          });
          if (fullFolio?.stay?.nightlyRateSnapshot != null) {
            try {
              const est = this.calculateEstimatedRoomCharge(fullFolio);
              effectiveTotal = effectiveTotal.add(est.subtotal);
            } catch {
              // Ignore if calculation not available
            }
          }
        }
        if (effectiveTotal.lt(0)) {
          throw new BadRequestException("DISCOUNT_MAKES_TOTAL_NEGATIVE");
        }
        const snapshot = {
          issuedAt: issueNow.toISOString(),
          hotel: folio.hotel,
          stay: folio.stay,
          room: folio.room,
          folio: {
            id: folio.id,
            folioNumber: folio.folioNumber,
            status: folio.status,
            openedAt: folio.openedAt,
          },
          items: folioItems,
          totals,
          ...(resolvedEffectiveCheckOutAt || effectiveHourlyCheckoutMode
            ? {
                checkoutTiming: {
                  effectiveCheckOutAt: resolvedEffectiveCheckOutAt?.toISOString() ?? null,
                  hourlyCheckoutMode: effectiveHourlyCheckoutMode ?? null,
                  recordedAt: issueNow.toISOString(),
                },
              }
            : {}),
        };

        const invoice = await tx.invoice.create({
          data: {
            hotelId,
            folioId,
            stayId: folio.stayId,
            invoiceNumber,
            status: InvoiceStatus.ISSUED,
            currency: folio.currency,
            subtotalAmount: totals.subtotalAmount,
            taxAmount: totals.taxAmount,
            discountAmount: totals.discountAmount,
            totalAmount: totals.totalAmount,
            paidAmount: new Prisma.Decimal(0),
            balanceAmount: totals.totalAmount,
            invoiceSnapshotJson: JSON.parse(JSON.stringify(snapshot)) as Prisma.InputJsonValue,
            issuedByUserId: actorUserId,
          },
        });

        const settledInvoice = await this.applyBookingDepositsToInvoice(
          tx,
          hotelId,
          invoice,
          folio,
          actorUserId,
          createdHousekeepingTasks,
        );

        if (
          options?.expectedBalanceAmount !== undefined &&
          !new Prisma.Decimal(settledInvoice.balanceAmount).equals(options.expectedBalanceAmount)
        ) {
          throw new ConflictException("CHECKOUT_BALANCE_CHANGED");
        }

        if (settledInvoice.status !== InvoiceStatus.PAID) {
          await tx.folio.update({
            where: { id: folioId },
            data: { status: FolioStatus.CHECKOUT_PENDING, checkoutStartedAt: new Date() },
          });
          if (tx.guestStay?.updateMany) {
            await tx.guestStay.updateMany({
              where: {
                id: folio.stayId,
                hotelId,
                status: { in: [GuestStayStatus.ACTIVE, GuestStayStatus.CHECKED_IN] },
              },
              data: { status: GuestStayStatus.CHECKOUT_PENDING },
            });
          }
        }

        this.logger.log({
          event: "CHECKOUT_ISSUE_INVOICE_SUCCEEDED",
          hotelId,
          stayId: folio.stayId,
          folioId,
          invoiceId: settledInvoice.id,
          totalAmount: settledInvoice.totalAmount.toString(),
          timestamp: new Date().toISOString(),
        });

        return settledInvoice;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    this.emitCheckoutHousekeepingTasks(createdHousekeepingTasks);
    if (issuedInvoice.status === InvoiceStatus.PAID) {
      await this.syncCheckoutAvailability(hotelId, issuedInvoice.stayId);
      await this.emitRoomStatusUpdatedAfterCheckout(
        hotelId,
        (issuedInvoice as { stay?: { roomId?: string | null } }).stay?.roomId,
      );
    }
    return issuedInvoice;
  }

  async refundAtCheckout(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    folioId: string,
    input: {
      amount: number;
      method?: PaymentMethod;
      splits?: Array<{ method: PaymentMethod; amount: number }>;
      note?: string;
      clientRequestId?: string;
    },
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    const scope = (await this.hotelAccessService.resolveRoomScope?.(
      actorUserId,
      activeRoleId,
      hotelId,
    )) ?? { hotel: {} as any, allowedRoomId: null, mode: "HOTEL_WIDE" };
    await this.ensureFolioExists(hotelId, folioId, scope);

    const legs =
      input.splits && input.splits.length > 0
        ? input.splits
        : [{ method: input.method ?? PaymentMethod.CASH, amount: input.amount }];

    if (new Set(legs.map((leg) => leg.method)).size !== legs.length) {
      throw new BadRequestException("DUPLICATE_SPLIT_PAYMENT_METHOD");
    }
    for (const leg of legs) {
      if (!Number.isFinite(leg.amount) || leg.amount <= 0) {
        throw new BadRequestException("INVALID_PAYMENT_AMOUNT");
      }
    }
    const legSum = legs.reduce((sum, leg) => sum + leg.amount, 0);
    if (Math.abs(legSum - input.amount) >= 0.01) {
      throw new BadRequestException("INVALID_PAYMENT_AMOUNT");
    }

    const resolveProvider = (method: PaymentMethod) =>
      method === PaymentMethod.BANK_TRANSFER
        ? PaymentProvider.BANK_TRANSFER
        : PaymentProvider.MANUAL;

    const clientRequestId = input.clientRequestId?.trim();
    const now = new Date();
    const createdHousekeepingTasks: HousekeepingTaskPayload[] = [];

    const result = await this.prisma.$transaction(
      async (tx) => {
        if (clientRequestId && tx.paymentTransaction?.findMany) {
          const eventIds = legs.map((_, idx) =>
            legs.length === 1 ? `refund:${clientRequestId}` : `refund:${clientRequestId}:${idx}`,
          );
          const existingTxs = await tx.paymentTransaction.findMany({
            where: { hotelId, providerEventId: { in: eventIds } },
            include: { payment: true, invoice: true },
            orderBy: { providerEventId: "asc" },
          });
          if (existingTxs.length > 0) {
            return {
              payments: existingTxs.map((row) => row.payment),
              invoice: existingTxs[0].invoice,
              refundedAmount: input.amount,
              roomId: null as string | null,
            };
          }
        }

        await tx.$queryRawUnsafe(
          'SELECT id FROM "Folio" WHERE id = $1 AND "hotelId" = $2 FOR UPDATE',
          folioId,
          hotelId,
        );

        const folio = await tx.folio.findFirst({
          where: { id: folioId, hotelId },
          include: {
            room: true,
            stay: {
              include: {
                reservation: { select: { id: true, groupId: true } },
              },
            },
          },
        });
        if (!folio) {
          throw new NotFoundException("Không tìm thấy hóa đơn lưu trú");
        }
        if (folio.status === FolioStatus.VOID) {
          throw new ConflictException("FOLIO_NOT_OPEN_FOR_CHECKOUT");
        }

        const invoice = await tx.invoice.findFirst({
          where: { hotelId, folioId, voidedAt: null },
          include: { stay: { select: { roomId: true, checkedInAt: true } } },
          orderBy: { createdAt: "desc" },
        });
        if (!invoice) {
          throw new ConflictException("INVOICE_NOT_ISSUED_FOR_PAYMENT_SESSION");
        }

        // Allocate unapplied booking deposits to this folio (without invoiceId) so deposit
        // overpayments net cleanly to 0 in the revenue book when refunded.
        let refundToCoverFromDeposit = new Prisma.Decimal(input.amount);
        const stayReservationId: string | null = folio.stay?.reservationId ?? null;
        const stayGroupId: string | null = folio.stay?.reservation?.groupId ?? null;

        if (tx.bookingPaymentAllocation && tx.bookingPayment && refundToCoverFromDeposit.gt(0)) {
          const unconsumedAllocations = await tx.bookingPaymentAllocation.findMany({
            where: {
              hotelId,
              invoiceId: null,
              bookingPayment: {
                hotelId,
                status: { in: [BookingPaymentStatus.COMPLETED, BookingPaymentStatus.ALLOCATED] },
              },
              OR: [
                { folioId: folio.id },
                ...(stayReservationId ? [{ reservationId: stayReservationId, folioId: null }] : []),
                ...(stayGroupId
                  ? [{ groupId: stayGroupId, folioId: null, reservationId: null }]
                  : []),
              ],
            },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          });

          for (const alloc of unconsumedAllocations) {
            if (refundToCoverFromDeposit.lte(0)) break;
            const allocAmt = new Prisma.Decimal(alloc.allocatedAmount ?? 0);
            if (allocAmt.lte(0)) continue;
            const toUse = Prisma.Decimal.min(allocAmt, refundToCoverFromDeposit);

            if (toUse.equals(allocAmt)) {
              await tx.bookingPaymentAllocation.update({
                where: { id: alloc.id },
                data: { folioId: folio.id, allocatedAt: now },
              });
            } else {
              await tx.bookingPaymentAllocation.update({
                where: { id: alloc.id },
                data: { allocatedAmount: toUse, folioId: folio.id, allocatedAt: now },
              });
              await tx.bookingPaymentAllocation.create({
                data: {
                  hotelId,
                  bookingPaymentId: alloc.bookingPaymentId,
                  reservationId: alloc.reservationId ?? null,
                  groupId: alloc.groupId ?? null,
                  folioId: null,
                  invoiceId: null,
                  allocatedAmount: allocAmt.sub(toUse),
                  allocatedByUserId: actorUserId,
                },
              });
            }
            refundToCoverFromDeposit = refundToCoverFromDeposit.sub(toUse);
          }

          if (refundToCoverFromDeposit.gt(0) && (stayReservationId || stayGroupId)) {
            const deposits = await tx.bookingPayment.findMany({
              where: {
                hotelId,
                OR: [
                  ...(stayReservationId ? [{ reservationId: stayReservationId }] : []),
                  ...(stayGroupId ? [{ groupId: stayGroupId, reservationId: null }] : []),
                ],
                status: { in: [BookingPaymentStatus.COMPLETED, BookingPaymentStatus.ALLOCATED] },
              },
              include: { allocations: true },
              orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            });

            for (const p of deposits) {
              if (refundToCoverFromDeposit.lte(0)) break;
              const alreadyAllocated = (p.allocations || []).reduce(
                (sum: Prisma.Decimal, a) => sum.add(new Prisma.Decimal(a.allocatedAmount ?? 0)),
                new Prisma.Decimal(0),
              );
              const unallocated = new Prisma.Decimal(p.receivedAmount).sub(alreadyAllocated);
              if (unallocated.lte(0)) continue;
              const toUse = Prisma.Decimal.min(unallocated, refundToCoverFromDeposit);
              await tx.bookingPaymentAllocation.create({
                data: {
                  hotelId,
                  bookingPaymentId: p.id,
                  reservationId: stayReservationId,
                  groupId: p.groupId ?? stayGroupId,
                  folioId: folio.id,
                  invoiceId: null,
                  allocatedAmount: toUse,
                  allocatedAt: now,
                  allocatedByUserId: actorUserId,
                },
              });
              refundToCoverFromDeposit = refundToCoverFromDeposit.sub(toUse);
            }
          }
        }

        const splitGroupId = legs.length > 1 ? `refund-${folioId}-${now.getTime()}` : undefined;
        const createdPayments: any[] = [];
        for (let idx = 0; idx < legs.length; idx++) {
          const leg = legs[idx];
          const provider = resolveProvider(leg.method);
          const paymentNumber = await this.codesService.generateEntityCode("PAYMENT", tx);
          const payment = await tx.payment.create({
            data: {
              hotelId,
              invoiceId: invoice.id,
              folioId: folio.id,
              stayId: folio.stayId,
              paymentNumber,
              status: PaymentStatus.REFUNDED,
              provider,
              method: leg.method,
              currency: invoice.currency,
              amount: new Prisma.Decimal(0),
              paidAmount: new Prisma.Decimal(0),
              refundedAmount: new Prisma.Decimal(leg.amount),
              confirmedAt: now,
              createdByUserId: actorUserId,
              metadataJson: {
                source: "checkout_refund",
                note: input.note?.trim() || "Trả lại khách khi trả phòng",
                ...(clientRequestId ? { clientRequestId } : {}),
                ...(splitGroupId ? { splitGroupId } : {}),
              },
            },
          });

          await tx.paymentTransaction.create({
            data: {
              hotelId,
              paymentId: payment.id,
              invoiceId: invoice.id,
              provider,
              providerEventId: clientRequestId
                ? legs.length === 1
                  ? `refund:${clientRequestId}`
                  : `refund:${clientRequestId}:${idx}`
                : null,
              eventType: "CHECKOUT_REFUND",
              status: PaymentStatus.REFUNDED,
              amount: new Prisma.Decimal(leg.amount),
              currency: invoice.currency,
              signatureVerified: true,
              processedAt: now,
              rawPayloadJson: {
                method: leg.method,
                note: input.note?.trim() || "Trả lại khách khi trả phòng",
              },
            },
          });

          createdPayments.push(payment);
        }

        if (
          folio.status !== FolioStatus.CLOSED ||
          folio.stay?.status !== GuestStayStatus.CHECKED_OUT
        ) {
          await this.closeCheckoutEntities(
            tx,
            hotelId,
            invoice,
            createdHousekeepingTasks,
            actorUserId,
          );
        }

        return {
          payments: createdPayments,
          invoice,
          refundedAmount: input.amount,
          roomId: folio.roomId,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    this.emitCheckoutHousekeepingTasks(createdHousekeepingTasks);
    if (result.roomId) {
      await this.syncCheckoutAvailability(hotelId, result.invoice.stayId);
      await this.emitRoomStatusUpdatedAfterCheckout(hotelId, result.roomId);
    }
    return {
      payments: result.payments,
      invoice: result.invoice,
      refundedAmount: result.refundedAmount,
    };
  }

  private async applyBookingDepositsToInvoice(
    tx: Prisma.TransactionClient,
    hotelId: string,
    invoice: Invoice,
    folio: Prisma.FolioGetPayload<{
      include: { room: true; stay: true; hotel: { select: { id: true; name: true } } };
    }>,
    actorUserId: string,
    createdHousekeepingTasks: HousekeepingTaskPayload[],
  ): Promise<Invoice> {
    if (!tx.bookingPaymentAllocation || !tx.bookingPayment || !tx.payment) {
      return invoice;
    }

    const stayReservationId: string | null = folio.stay?.reservationId ?? null;
    let stayGroupId: string | null = (folio.stay as any)?.reservation?.groupId ?? null;

    if (stayReservationId && !stayGroupId && tx.reservation) {
      const res = await tx.reservation.findUnique({
        where: { id: stayReservationId },
        select: { id: true, groupId: true },
      });
      if (res?.groupId) {
        stayGroupId = res.groupId;
      }
    }

    let totalApplied = new Prisma.Decimal(0);
    let remainingBalance = new Prisma.Decimal(invoice.totalAmount ?? 0);

    if (remainingBalance.lte(0)) {
      return invoice;
    }

    // 1. Consume unconsumed allocations (invoiceId is null) under transaction with status check
    const unconsumedAllocations = await tx.bookingPaymentAllocation.findMany({
      where: {
        hotelId,
        invoiceId: null,
        bookingPayment: {
          hotelId,
          status: { in: [BookingPaymentStatus.COMPLETED, BookingPaymentStatus.ALLOCATED] },
        },
        OR: [
          { folioId: folio.id },
          ...(stayReservationId ? [{ reservationId: stayReservationId, folioId: null }] : []),
          ...(stayGroupId ? [{ groupId: stayGroupId, folioId: null, reservationId: null }] : []),
        ],
      },
      include: { bookingPayment: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });

    for (const allocation of unconsumedAllocations) {
      if (remainingBalance.lte(0)) break;
      const allocAmount = new Prisma.Decimal(allocation.allocatedAmount ?? 0);
      if (allocAmount.lte(0)) continue;

      const toApply = Prisma.Decimal.min(allocAmount, remainingBalance);

      if (toApply.equals(allocAmount)) {
        await tx.bookingPaymentAllocation.update({
          where: { id: allocation.id },
          data: {
            folioId: folio.id,
            invoiceId: invoice.id,
            allocatedAt: new Date(),
          },
        });
      } else {
        await tx.bookingPaymentAllocation.update({
          where: { id: allocation.id },
          data: {
            allocatedAmount: toApply,
            folioId: folio.id,
            invoiceId: invoice.id,
            allocatedAt: new Date(),
          },
        });
        await tx.bookingPaymentAllocation.create({
          data: {
            hotelId,
            bookingPaymentId: allocation.bookingPaymentId,
            reservationId: allocation.reservationId ?? null,
            groupId: allocation.groupId ?? null,
            folioId: allocation.folioId ?? null,
            invoiceId: null,
            allocatedAmount: allocAmount.sub(toApply),
            allocatedByUserId: actorUserId,
          },
        });
      }

      const paymentNumber = await this.codesService.generateEntityCode("PAYMENT", tx);
      const method = allocation.bookingPayment?.paymentMethod ?? PaymentMethod.MANUAL;
      const provider =
        method === PaymentMethod.BANK_TRANSFER
          ? PaymentProvider.BANK_TRANSFER
          : PaymentProvider.MANUAL;
      await tx.payment.create({
        data: {
          hotelId,
          invoiceId: invoice.id,
          folioId: invoice.folioId,
          stayId: invoice.stayId,
          paymentNumber,
          status: PaymentStatus.SUCCEEDED,
          provider,
          method,
          currency: invoice.currency,
          amount: toApply,
          paidAmount: toApply,
          confirmedAt: allocation.bookingPayment.receivedAt ?? allocation.bookingPayment.createdAt,
          createdByUserId: actorUserId,
          metadataJson: {
            source: "booking_deposit",
            bookingPaymentId: allocation.bookingPaymentId,
            bookingPaymentAllocationId: allocation.id,
          },
        },
      });

      totalApplied = totalApplied.add(toApply);
      remainingBalance = remainingBalance.sub(toApply);
    }

    // 2. Consume any completed BookingPayment for this reservation or group without allocation rows
    if (remainingBalance.gt(0) && (stayReservationId || stayGroupId)) {
      const payments = await tx.bookingPayment.findMany({
        where: {
          hotelId,
          OR: [
            ...(stayReservationId ? [{ reservationId: stayReservationId }] : []),
            ...(stayGroupId ? [{ groupId: stayGroupId, reservationId: null }] : []),
          ],
          status: { in: [BookingPaymentStatus.COMPLETED, BookingPaymentStatus.ALLOCATED] },
        },
        include: { allocations: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });

      for (const p of payments) {
        if (remainingBalance.lte(0)) break;
        const alreadyAllocated = (p.allocations || []).reduce(
          (sum: Prisma.Decimal, a) => sum.add(new Prisma.Decimal(a.allocatedAmount ?? 0)),
          new Prisma.Decimal(0),
        );
        const unallocated = new Prisma.Decimal(p.receivedAmount).sub(alreadyAllocated);
        if (unallocated.lte(0)) continue;

        const toApply = Prisma.Decimal.min(unallocated, remainingBalance);

        const newAlloc = await tx.bookingPaymentAllocation.create({
          data: {
            hotelId,
            bookingPaymentId: p.id,
            reservationId: stayReservationId,
            groupId: p.groupId ?? stayGroupId,
            folioId: folio.id,
            invoiceId: invoice.id,
            allocatedAmount: toApply,
            allocatedByUserId: actorUserId,
          },
        });

        if (unallocated.gt(toApply)) {
          await tx.bookingPaymentAllocation.create({
            data: {
              hotelId,
              bookingPaymentId: p.id,
              reservationId: p.reservationId ?? null,
              groupId: p.groupId ?? stayGroupId,
              folioId: null,
              invoiceId: null,
              allocatedAmount: unallocated.sub(toApply),
              allocatedByUserId: actorUserId,
            },
          });
        }

        const paymentNumber = await this.codesService.generateEntityCode("PAYMENT", tx);
        const method = p.paymentMethod ?? PaymentMethod.MANUAL;
        const provider =
          method === PaymentMethod.BANK_TRANSFER
            ? PaymentProvider.BANK_TRANSFER
            : PaymentProvider.MANUAL;
        await tx.payment.create({
          data: {
            hotelId,
            invoiceId: invoice.id,
            folioId: invoice.folioId,
            stayId: invoice.stayId,
            paymentNumber,
            status: PaymentStatus.SUCCEEDED,
            provider,
            method,
            currency: invoice.currency,
            amount: toApply,
            paidAmount: toApply,
            confirmedAt: p.receivedAt ?? p.createdAt,
            createdByUserId: actorUserId,
            metadataJson: {
              source: "booking_deposit",
              bookingPaymentId: p.id,
              bookingPaymentAllocationId: newAlloc.id,
            },
          },
        });

        totalApplied = totalApplied.add(toApply);
        remainingBalance = remainingBalance.sub(toApply);
      }
    }

    if (totalApplied.gt(0)) {
      const isFull = remainingBalance.lte(0);
      const updatedInvoice = await tx.invoice.update({
        where: { id: invoice.id },
        data: {
          paidAmount: totalApplied,
          balanceAmount: Prisma.Decimal.max(new Prisma.Decimal(0), remainingBalance),
          status: isFull ? InvoiceStatus.PAID : InvoiceStatus.ISSUED,
          ...(isFull ? { paidAt: new Date(), paidByUserId: actorUserId } : {}),
        },
        include: { stay: { select: { roomId: true, checkedInAt: true } } },
      });

      if (isFull) {
        await this.closeCheckoutEntities(
          tx,
          hotelId,
          updatedInvoice,
          createdHousekeepingTasks,
          actorUserId,
        );
      }

      return updatedInvoice;
    }

    return invoice;
  }

  async createPaymentSession(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    invoiceId: string,
    input: {
      provider: PaymentProvider;
      providerSessionId?: string;
      providerPaymentId?: string;
      metadataReference?: string;
    },
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);

    return this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRawUnsafe(
          'SELECT id FROM "Invoice" WHERE id = $1 AND "hotelId" = $2 FOR UPDATE',
          invoiceId,
          hotelId,
        );
        const invoice = await tx.invoice.findFirst({ where: { id: invoiceId, hotelId } });

        if (!invoice) {
          throw new NotFoundException("Không tìm thấy invoice");
        }

        if (invoice.status !== InvoiceStatus.ISSUED) {
          throw new ConflictException("INVOICE_NOT_ISSUED_FOR_PAYMENT_SESSION");
        }

        if (invoice.balanceAmount.lte(0)) {
          throw new ConflictException("INVOICE_HAS_NO_BALANCE_TO_PAY");
        }

        const existingPayment = await tx.payment.findFirst({
          where: {
            invoiceId: invoice.id,
            provider: input.provider,
            status: {
              in: [PaymentStatus.PENDING, PaymentStatus.PROCESSING, PaymentStatus.SUCCEEDED],
            },
          },
        });

        if (existingPayment) {
          if (
            existingPayment.status === PaymentStatus.PENDING &&
            !existingPayment.amount.equals(invoice.balanceAmount)
          ) {
            await tx.payment.update({
              where: { id: existingPayment.id },
              data: {
                status: PaymentStatus.FAILED,
                failedAt: new Date(),
                failureReason: "SUPERSEDED_BY_BALANCE_CHANGE",
              },
            });
          } else {
            return { reused: true, payment: existingPayment };
          }
        }

        const paymentNumber = await this.codesService.generateEntityCode("PAYMENT", tx);
        const payment = await tx.payment.create({
          data: {
            hotelId,
            invoiceId: invoice.id,
            folioId: invoice.folioId,
            stayId: invoice.stayId,
            paymentNumber,
            status: PaymentStatus.PENDING,
            provider: input.provider,
            method: this.methodFromProvider(input.provider),
            currency: invoice.currency,
            amount: invoice.balanceAmount,
            providerSessionId: input.providerSessionId,
            providerPaymentId: input.providerPaymentId,
            createdByUserId: actorUserId,
            metadataJson: input.metadataReference
              ? { metadataReference: input.metadataReference }
              : undefined,
          },
        });

        return { reused: false, payment };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async getPaymentStatus(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    paymentId: string,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    const payment = await this.prisma.payment.findFirst({
      where: { id: paymentId, hotelId },
      select: {
        id: true,
        hotelId: true,
        invoiceId: true,
        folioId: true,
        stayId: true,
        paymentNumber: true,
        status: true,
        provider: true,
        method: true,
        currency: true,
        amount: true,
        paidAmount: true,
        refundedAmount: true,
        providerSessionId: true,
        providerPaymentId: true,
        paymentUrl: true,
        expiresAt: true,
        confirmedAt: true,
        failedAt: true,
        failureReason: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!payment) {
      throw new NotFoundException("Không tìm thấy payment");
    }

    return payment;
  }

  async confirmManualPayment(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    invoiceId: string,
    input: {
      method?: PaymentMethod;
      note?: string;
      amount?: number;
      cashReceived?: number;
      changeAmount?: number;
      splits?: Array<{ method: PaymentMethod; amount: number }>;
      clientRequestId?: string;
    },
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);

    const clientRequestId = input.clientRequestId?.trim();
    const normalizedSplits = input.splits && input.splits.length > 0 ? input.splits : null;
    const isMultiSplit = Boolean(normalizedSplits && normalizedSplits.length > 1);
    const effectiveMethod: PaymentMethod =
      normalizedSplits && normalizedSplits.length === 1
        ? normalizedSplits[0].method
        : (input.method ?? PaymentMethod.MANUAL);
    const effectiveAmount: number | undefined =
      normalizedSplits && normalizedSplits.length === 1 ? normalizedSplits[0].amount : input.amount;

    const resolveProvider = (method: PaymentMethod) =>
      method === PaymentMethod.BANK_TRANSFER
        ? PaymentProvider.BANK_TRANSFER
        : PaymentProvider.MANUAL;

    const provider = resolveProvider(effectiveMethod);

    if (isMultiSplit && normalizedSplits) {
      if (new Set(normalizedSplits.map((leg) => leg.method)).size !== normalizedSplits.length) {
        throw new BadRequestException("DUPLICATE_SPLIT_PAYMENT_METHOD");
      }
      for (const leg of normalizedSplits) {
        if (!Number.isFinite(leg.amount) || leg.amount <= 0) {
          throw new BadRequestException("INVALID_PAYMENT_AMOUNT");
        }
      }
      if (input.cashReceived !== undefined) {
        throw new BadRequestException("CASH_RECEIVED_ONLY_FOR_CASH");
      }
    }

    const createdHousekeepingTasks: HousekeepingTaskPayload[] = [];
    let result: {
      payment: any;
      payments?: any[];
      invoice: any;
      changeAmount: number;
      conversation: { hotelId: string; stayId: string; roomId: string } | null;
    };

    try {
      result = await this.prisma.$transaction(
        async (tx) => {
          if (clientRequestId && isMultiSplit && normalizedSplits) {
            const eventIds = [
              `counter:${clientRequestId}`,
              ...normalizedSplits.map((_, idx) => `counter:${clientRequestId}:${idx}`),
            ];
            const existingTxs = tx.paymentTransaction?.findMany
              ? await tx.paymentTransaction.findMany({
                  where: { hotelId, providerEventId: { in: eventIds } },
                  include: { payment: true, invoice: true },
                  orderBy: { providerEventId: "asc" },
                })
              : tx.paymentTransaction?.findFirst
                ? await Promise.all(
                    normalizedSplits.map((leg, idx) =>
                      tx.paymentTransaction.findFirst({
                        where: {
                          hotelId,
                          provider: resolveProvider(leg.method),
                          providerEventId: `counter:${clientRequestId}:${idx}`,
                        },
                        include: { payment: true, invoice: true },
                      }),
                    ),
                  ).then((rows) =>
                    rows.filter((row): row is NonNullable<typeof row> => Boolean(row)),
                  )
                : [];

            if (existingTxs.length > 0) {
              const allMatch =
                existingTxs.length === normalizedSplits.length &&
                normalizedSplits.every((leg, idx) => {
                  const matched = existingTxs.find(
                    (row) => row.providerEventId === `counter:${clientRequestId}:${idx}`,
                  );
                  return (
                    Boolean(matched) &&
                    matched!.payment.method === leg.method &&
                    new Prisma.Decimal(leg.amount).equals(matched!.amount)
                  );
                });

              if (!allMatch) {
                throw new ConflictException("COUNTER_PAYMENT_CONFLICT");
              }

              const orderedPayments = normalizedSplits.map(
                (_, idx) =>
                  existingTxs.find(
                    (row) => row.providerEventId === `counter:${clientRequestId}:${idx}`,
                  )!.payment,
              );

              return {
                payment: orderedPayments[0],
                payments: orderedPayments,
                invoice: existingTxs[0].invoice,
                changeAmount: 0,
                conversation: null,
              };
            }
          } else if (clientRequestId && tx.paymentTransaction?.findFirst) {
            const providerEventId = `counter:${clientRequestId}`;
            const existingTx = await tx.paymentTransaction.findFirst({
              where: { hotelId, provider, providerEventId },
              include: { payment: true, invoice: true },
            });

            if (existingTx) {
              const rawPayload = existingTx.rawPayloadJson as Record<string, unknown> | null;
              const methodMatches = existingTx.payment.method === effectiveMethod;
              const amountMatches =
                effectiveAmount === undefined ||
                new Prisma.Decimal(effectiveAmount).equals(existingTx.amount);
              const existingCashReceived = rawPayload?.cashReceived;
              const cashReceivedMatches =
                input.cashReceived === undefined
                  ? existingCashReceived === undefined || existingCashReceived === null
                  : typeof existingCashReceived === "number" &&
                    new Prisma.Decimal(input.cashReceived).equals(existingCashReceived);

              if (!methodMatches || !amountMatches || !cashReceivedMatches) {
                throw new ConflictException("COUNTER_PAYMENT_CONFLICT");
              }

              const changeAmount =
                typeof rawPayload?.changeAmount === "number" ? rawPayload.changeAmount : 0;

              return {
                payment: existingTx.payment,
                invoice: existingTx.invoice,
                changeAmount,
                conversation: null,
              };
            }
          }

          await tx.$queryRawUnsafe(
            'SELECT id FROM "Invoice" WHERE id = $1 AND "hotelId" = $2 FOR UPDATE',
            invoiceId,
            hotelId,
          );
          const invoice = await tx.invoice.findFirst({
            where: { id: invoiceId, hotelId },
            include: { stay: { select: { roomId: true, checkedInAt: true } } },
          });

          if (!invoice) {
            throw new NotFoundException("Không tìm thấy invoice");
          }

          if (invoice.balanceAmount.lte(0)) {
            const existingPayment = await tx.payment.findFirst({
              where: { hotelId, invoiceId, status: PaymentStatus.SUCCEEDED },
            });
            if (existingPayment && invoice.status === InvoiceStatus.PAID) {
              return { payment: existingPayment, invoice, changeAmount: 0, conversation: null };
            }

            const paymentNumber = await this.codesService.generateEntityCode("PAYMENT", tx);
            const payment =
              existingPayment ??
              (await tx.payment.create({
                data: {
                  hotelId,
                  invoiceId: invoice.id,
                  folioId: invoice.folioId,
                  stayId: invoice.stayId,
                  paymentNumber,
                  status: PaymentStatus.SUCCEEDED,
                  provider: PaymentProvider.MANUAL,
                  method: effectiveMethod,
                  currency: invoice.currency,
                  amount: new Prisma.Decimal(0),
                  paidAmount: new Prisma.Decimal(0),
                  confirmedAt: new Date(),
                  metadataJson: {
                    source: "front_desk",
                    zeroBalance: true,
                    ...(input.note ? { note: input.note } : {}),
                  },
                },
              }));

            if (clientRequestId && tx.paymentTransaction?.create) {
              await tx.paymentTransaction.create({
                data: {
                  hotelId,
                  paymentId: payment.id,
                  invoiceId: invoice.id,
                  provider,
                  providerEventId: `counter:${clientRequestId}`,
                  providerTransactionId: `counter:${payment.paymentNumber}`,
                  eventType: "payment.succeeded",
                  status: PaymentStatus.SUCCEEDED,
                  amount: new Prisma.Decimal(0),
                  currency: invoice.currency,
                  rawPayloadJson: {
                    method: effectiveMethod,
                    amount: "0",
                    changeAmount: 0,
                    clientRequestId,
                    note: input.note,
                  },
                  signatureVerified: true,
                  processedAt: new Date(),
                },
              });
            }

            const updatedInvoice = await tx.invoice.update({
              where: { id: invoice.id },
              data: {
                status: InvoiceStatus.PAID,
                paidAmount: invoice.paidAmount,
                balanceAmount: new Prisma.Decimal(0),
                paidAt: new Date(),
                paidByUserId: actorUserId,
              },
            });

            await this.closeCheckoutEntities(
              tx,
              hotelId,
              invoice,
              createdHousekeepingTasks,
              actorUserId,
            );

            return {
              payment,
              invoice: updatedInvoice,
              changeAmount: 0,
              conversation: { hotelId, stayId: invoice.stayId, roomId: invoice.stay.roomId },
            };
          }

          let appliedAmount: Prisma.Decimal;
          const legDecimals: Array<{ method: PaymentMethod; amount: Prisma.Decimal }> = [];

          if (isMultiSplit && normalizedSplits) {
            const rawSum = normalizedSplits.reduce(
              (sum, leg) => sum.plus(new Prisma.Decimal(leg.amount)),
              new Prisma.Decimal(0),
            );
            if (
              effectiveAmount !== undefined &&
              rawSum.sub(new Prisma.Decimal(effectiveAmount)).abs().gte("0.01")
            ) {
              throw new BadRequestException("INVALID_PAYMENT_AMOUNT");
            }
            const isVnd = (invoice.currency ?? "VND").toUpperCase() === "VND";
            const diffFromBalance = rawSum.sub(invoice.balanceAmount).abs();
            if (isVnd && diffFromBalance.gt(0) && diffFromBalance.lt(1)) {
              appliedAmount = invoice.balanceAmount;
              const adjustment = invoice.balanceAmount.sub(rawSum);
              normalizedSplits.forEach((leg, idx) => {
                const dec =
                  idx === normalizedSplits.length - 1
                    ? new Prisma.Decimal(leg.amount).plus(adjustment)
                    : new Prisma.Decimal(leg.amount);
                legDecimals.push({ method: leg.method, amount: dec });
              });
            } else if (rawSum.gt(invoice.balanceAmount)) {
              throw new BadRequestException("PAYMENT_AMOUNT_EXCEEDS_BALANCE");
            } else {
              appliedAmount = rawSum;
              for (const leg of normalizedSplits) {
                legDecimals.push({ method: leg.method, amount: new Prisma.Decimal(leg.amount) });
              }
            }
          } else if (effectiveAmount !== undefined) {
            if (!Number.isFinite(effectiveAmount) || effectiveAmount <= 0) {
              throw new BadRequestException("INVALID_PAYMENT_AMOUNT");
            }
            const reqAmount = new Prisma.Decimal(effectiveAmount);
            const isVnd = (invoice.currency ?? "VND").toUpperCase() === "VND";
            const diffFromBalance = reqAmount.sub(invoice.balanceAmount).abs();
            if (isVnd && diffFromBalance.gt(0) && diffFromBalance.lt(1)) {
              appliedAmount = invoice.balanceAmount;
            } else if (reqAmount.gt(invoice.balanceAmount)) {
              throw new BadRequestException("PAYMENT_AMOUNT_EXCEEDS_BALANCE");
            } else {
              appliedAmount = reqAmount;
            }
          } else {
            appliedAmount = invoice.balanceAmount;
          }

          let changeAmount = 0;
          if (input.cashReceived !== undefined) {
            if (effectiveMethod !== PaymentMethod.CASH) {
              throw new BadRequestException("CASH_RECEIVED_ONLY_FOR_CASH");
            }
            if (!Number.isFinite(input.cashReceived)) {
              throw new BadRequestException("INVALID_CASH_RECEIVED");
            }
            const cashDec = new Prisma.Decimal(input.cashReceived);
            if (cashDec.lt(appliedAmount)) {
              throw new BadRequestException("CASH_RECEIVED_LESS_THAN_AMOUNT");
            }
            changeAmount = Number(cashDec.minus(appliedAmount));
          } else if (input.changeAmount !== undefined && input.changeAmount > 0) {
            changeAmount = Math.round(input.changeAmount * 100) / 100;
          }

          let primaryPayment: any;
          let createdPayments: any[] | undefined;

          if (isMultiSplit && legDecimals.length > 1) {
            const confirmedAt = new Date();
            const splitGroupId = clientRequestId || randomUUID();
            createdPayments = [];

            for (let idx = 0; idx < legDecimals.length; idx++) {
              const leg = legDecimals[idx];
              const legProvider = resolveProvider(leg.method);
              const paymentNumber = await this.codesService.generateEntityCode("PAYMENT", tx);
              const legPayment = await tx.payment.create({
                data: {
                  hotelId,
                  invoiceId: invoice.id,
                  folioId: invoice.folioId,
                  stayId: invoice.stayId,
                  paymentNumber,
                  status: PaymentStatus.SUCCEEDED,
                  provider: legProvider,
                  method: leg.method,
                  currency: invoice.currency,
                  amount: leg.amount,
                  paidAmount: leg.amount,
                  confirmedAt,
                  createdByUserId: actorUserId,
                  metadataJson: {
                    source: "front_desk",
                    splitGroupId,
                    splitIndex: idx,
                    splitCount: legDecimals.length,
                    splitTotal: appliedAmount.toString(),
                    ...(idx === 0 && changeAmount > 0 ? { changeAmount } : {}),
                    ...(clientRequestId ? { clientRequestId } : {}),
                    ...(input.note ? { note: input.note } : {}),
                  },
                },
              });
              createdPayments.push(legPayment);

              const legEventId = clientRequestId
                ? `counter:${clientRequestId}:${idx}`
                : `counter:${legPayment.id}`;
              if (tx.paymentTransaction?.create) {
                await tx.paymentTransaction.create({
                  data: {
                    hotelId,
                    paymentId: legPayment.id,
                    invoiceId: invoice.id,
                    provider: legProvider,
                    providerEventId: legEventId,
                    providerTransactionId: `counter:${legPayment.paymentNumber}`,
                    eventType: "payment.succeeded",
                    status: PaymentStatus.SUCCEEDED,
                    amount: leg.amount,
                    currency: invoice.currency,
                    rawPayloadJson: {
                      method: leg.method,
                      amount: leg.amount.toString(),
                      splitGroupId,
                      splitIndex: idx,
                      splitCount: legDecimals.length,
                      changeAmount: idx === 0 ? changeAmount : 0,
                      clientRequestId,
                      note: input.note,
                    },
                    signatureVerified: true,
                    processedAt: confirmedAt,
                  },
                });
              }
            }

            primaryPayment = createdPayments[0];
          } else {
            const paymentNumber = await this.codesService.generateEntityCode("PAYMENT", tx);
            const payment = await tx.payment.create({
              data: {
                hotelId,
                invoiceId: invoice.id,
                folioId: invoice.folioId,
                stayId: invoice.stayId,
                paymentNumber,
                status: PaymentStatus.SUCCEEDED,
                provider,
                method: effectiveMethod,
                currency: invoice.currency,
                amount: appliedAmount,
                paidAmount: appliedAmount,
                confirmedAt: new Date(),
                createdByUserId: actorUserId,
                metadataJson: {
                  source: "front_desk",
                  ...(clientRequestId ? { clientRequestId } : {}),
                  ...(input.cashReceived !== undefined ? { cashReceived: input.cashReceived } : {}),
                  ...(changeAmount > 0 ? { changeAmount } : {}),
                  ...(input.note ? { note: input.note } : {}),
                },
              },
            });

            const providerEventId = clientRequestId
              ? `counter:${clientRequestId}`
              : `counter:${payment.id}`;
            const providerTransactionId = `counter:${payment.paymentNumber}`;
            if (tx.paymentTransaction?.create) {
              await tx.paymentTransaction.create({
                data: {
                  hotelId,
                  paymentId: payment.id,
                  invoiceId: invoice.id,
                  provider,
                  providerEventId,
                  providerTransactionId,
                  eventType: "payment.succeeded",
                  status: PaymentStatus.SUCCEEDED,
                  amount: appliedAmount,
                  currency: invoice.currency,
                  rawPayloadJson: {
                    method: effectiveMethod,
                    amount: appliedAmount.toString(),
                    cashReceived: input.cashReceived,
                    changeAmount,
                    clientRequestId,
                    note: input.note,
                  },
                  signatureVerified: true,
                  processedAt: new Date(),
                },
              });
            }

            primaryPayment = payment;
          }

          const isFullSettlement = appliedAmount.equals(invoice.balanceAmount);
          const newPaidAmount = invoice.paidAmount.plus(appliedAmount);
          const newBalanceAmount = invoice.balanceAmount.minus(appliedAmount);

          let updatedInvoice;
          let conversation: { hotelId: string; stayId: string; roomId: string } | null = null;

          if (isFullSettlement) {
            updatedInvoice = await tx.invoice.update({
              where: { id: invoice.id },
              data: {
                status: InvoiceStatus.PAID,
                paidAmount: newPaidAmount,
                balanceAmount: new Prisma.Decimal(0),
                paidAt: new Date(),
                paidByUserId: actorUserId,
              },
            });
            await this.closeCheckoutEntities(
              tx,
              hotelId,
              invoice,
              createdHousekeepingTasks,
              actorUserId,
            );
            conversation = { hotelId, stayId: invoice.stayId, roomId: invoice.stay.roomId };
          } else {
            updatedInvoice = await tx.invoice.update({
              where: { id: invoice.id },
              data: {
                status: InvoiceStatus.ISSUED,
                paidAmount: newPaidAmount,
                balanceAmount: newBalanceAmount,
              },
            });
          }

          return {
            payment: primaryPayment,
            ...(createdPayments ? { payments: createdPayments } : {}),
            invoice: updatedInvoice,
            changeAmount,
            conversation,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (clientRequestId && this.isDuplicateCounterEventError(error)) {
        if (isMultiSplit && normalizedSplits && this.prisma.paymentTransaction?.findMany) {
          const eventIds = normalizedSplits.map((_, idx) => `counter:${clientRequestId}:${idx}`);
          const existingTxs = await this.prisma.paymentTransaction.findMany({
            where: { hotelId, providerEventId: { in: eventIds } },
            include: { payment: true, invoice: true },
          });
          if (existingTxs.length > 0) {
            const allMatch =
              existingTxs.length === normalizedSplits.length &&
              normalizedSplits.every((leg, idx) => {
                const matched = existingTxs.find(
                  (row) => row.providerEventId === `counter:${clientRequestId}:${idx}`,
                );
                return (
                  Boolean(matched) &&
                  matched!.payment.method === leg.method &&
                  new Prisma.Decimal(leg.amount).equals(matched!.amount)
                );
              });
            if (!allMatch) {
              throw new ConflictException("COUNTER_PAYMENT_CONFLICT");
            }
            const orderedPayments = normalizedSplits.map(
              (_, idx) =>
                existingTxs.find(
                  (row) => row.providerEventId === `counter:${clientRequestId}:${idx}`,
                )!.payment,
            );
            result = {
              payment: orderedPayments[0],
              payments: orderedPayments,
              invoice: existingTxs[0].invoice,
              changeAmount: 0,
              conversation: null,
            };
          } else {
            throw error;
          }
        } else if (this.prisma.paymentTransaction?.findFirst) {
          const providerEventId = `counter:${clientRequestId}`;
          const existingTx = await this.prisma.paymentTransaction.findFirst({
            where: { hotelId, provider, providerEventId },
            include: { payment: true, invoice: true },
          });
          if (existingTx) {
            const rawPayload = existingTx.rawPayloadJson as Record<string, unknown> | null;
            const methodMatches = existingTx.payment.method === effectiveMethod;
            const amountMatches =
              effectiveAmount === undefined ||
              new Prisma.Decimal(effectiveAmount).equals(existingTx.amount);
            const existingCashReceived = rawPayload?.cashReceived;
            const cashReceivedMatches =
              input.cashReceived === undefined
                ? existingCashReceived === undefined || existingCashReceived === null
                : typeof existingCashReceived === "number" &&
                  new Prisma.Decimal(input.cashReceived).equals(existingCashReceived);

            if (!methodMatches || !amountMatches || !cashReceivedMatches) {
              throw new ConflictException("COUNTER_PAYMENT_CONFLICT");
            }

            const changeAmount =
              typeof rawPayload?.changeAmount === "number" ? rawPayload.changeAmount : 0;

            result = {
              payment: existingTx.payment,
              invoice: existingTx.invoice,
              changeAmount,
              conversation: null,
            };
          } else {
            throw error;
          }
        } else {
          throw error;
        }
      } else {
        throw error;
      }
    }

    if (result.conversation) {
      this.emitCheckoutHousekeepingTasks(createdHousekeepingTasks);
      await this.syncCheckoutAvailability(hotelId, result.conversation.stayId);
      await this.emitRoomStatusUpdatedAfterCheckout(hotelId, result.conversation.roomId);
      this.eventPublisher?.publishConversationClosed?.(result.conversation);
    }

    const invoiceDetail = await this.getInvoiceDetail(
      actorUserId,
      activeRoleId,
      hotelId,
      invoiceId,
    );

    return {
      payment: result.payment,
      ...(result.payments ? { payments: result.payments } : {}),
      invoice: invoiceDetail,
      changeAmount: result.changeAmount,
    };
  }

  private isDuplicateCounterEventError(error: unknown): boolean {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
      return false;
    }

    const target = error.meta?.target;
    const fields = Array.isArray(target)
      ? target.filter((field): field is string => typeof field === "string")
      : typeof target === "string"
        ? [target]
        : [];
    return fields.some((field) => field.includes("providerEventId"));
  }

  private resolveInvoiceCheckoutTiming(
    invoice:
      | {
          invoiceSnapshotJson?: unknown;
          stay?: {
            checkedInAt?: Date | string | null;
            plannedCheckInAt?: Date | string | null;
          } | null;
        }
      | null
      | undefined,
    now: Date,
    fallbackStayStart?: Date | string | null,
  ): { checkedOutAt: Date; hourlyCheckoutMode?: "ON_TIME" | "ADJUSTED" } {
    const snapshot = parseSnapshot(invoice?.invoiceSnapshotJson);
    const checkoutTiming = parseSnapshot(snapshot?.checkoutTiming);
    const rawMode = checkoutTiming?.hourlyCheckoutMode;
    const hourlyCheckoutMode =
      rawMode === "ON_TIME" || rawMode === "ADJUSTED" ? rawMode : undefined;

    const rawEffective = checkoutTiming?.effectiveCheckOutAt;
    if (typeof rawEffective === "string" && rawEffective.trim()) {
      const parsed = new Date(rawEffective);
      if (Number.isFinite(parsed.getTime()) && parsed.getTime() <= now.getTime() + 5 * 60 * 1000) {
        const stayStartRaw =
          invoice?.stay?.checkedInAt ?? invoice?.stay?.plannedCheckInAt ?? fallbackStayStart;
        const stayStart = stayStartRaw ? new Date(stayStartRaw) : null;
        if (
          !stayStart ||
          !Number.isFinite(stayStart.getTime()) ||
          parsed.getTime() > stayStart.getTime()
        ) {
          return { checkedOutAt: parsed, hourlyCheckoutMode };
        }
      }
    }

    return { checkedOutAt: now, hourlyCheckoutMode };
  }

  private async closeStayWithEvent(
    tx: Prisma.TransactionClient,
    input: {
      hotelId: string;
      stayId: string;
      roomId: string;
      checkedOutAt: Date;
      recordedAt?: Date;
      hourlyCheckoutMode?: "ON_TIME" | "ADJUSTED";
      actorUserId?: string;
    },
  ) {
    const transition = await tx.guestStay.updateMany({
      where: {
        id: input.stayId,
        hotelId: input.hotelId,
        status: { not: GuestStayStatus.CHECKED_OUT },
      },
      data: {
        status: GuestStayStatus.CHECKED_OUT,
        checkedOutAt: input.checkedOutAt,
        accessCodeHash: null,
        accessCodeExpiresAt: null,
      },
    });
    if (transition.count !== 1) {
      const stay = await tx.guestStay.findFirst({
        where: { id: input.stayId, hotelId: input.hotelId },
        select: { id: true },
      });
      if (!stay) throw new NotFoundException("Không tìm thấy lượt lưu trú trong khách sạn.");
      return;
    }

    const hotel = await tx.hotel.findUniqueOrThrow({
      where: { id: input.hotelId },
      select: { tenantId: true },
    });
    await tx.domainEvent.create({
      data: {
        eventType: "GUEST_CHECKED_OUT",
        aggregateType: "GuestStay",
        aggregateId: input.stayId,
        hotelId: input.hotelId,
        tenantId: hotel.tenantId,
        occurredAt: input.recordedAt ?? input.checkedOutAt,
        payload: {
          version: 1,
          stayId: input.stayId,
          roomId: input.roomId,
          checkedOutAt: input.checkedOutAt.toISOString(),
          ...(input.recordedAt ? { recordedAt: input.recordedAt.toISOString() } : {}),
          ...(input.hourlyCheckoutMode ? { hourlyCheckoutMode: input.hourlyCheckoutMode } : {}),
          ...(input.actorUserId ? { actorUserId: input.actorUserId } : {}),
          closureReason: "CHECKOUT",
        },
        status: DomainEventStatus.PENDING,
      },
    });
    return { tenantId: hotel.tenantId };
  }

  private async closeCheckoutEntities(
    tx: Prisma.TransactionClient,
    hotelId: string,
    invoice: {
      folioId: string;
      stayId: string;
      invoiceSnapshotJson?: unknown;
      stay: { roomId: string; checkedInAt?: Date | string | null };
    },
    createdHousekeepingTasks: HousekeepingTaskPayload[],
    actorUserId?: string,
  ) {
    const now = new Date();
    await tx.folio.update({
      where: { id: invoice.folioId },
      data: { status: FolioStatus.CLOSED, closedAt: now },
    });
    const resolvedTiming = this.resolveInvoiceCheckoutTiming(invoice, now);
    await this.closeStayWithEvent(tx, {
      hotelId,
      stayId: invoice.stayId,
      roomId: invoice.stay.roomId,
      checkedOutAt: resolvedTiming.checkedOutAt,
      recordedAt: now,
      hourlyCheckoutMode: resolvedTiming.hourlyCheckoutMode,
      actorUserId,
    });
    await tx.guestSession.updateMany({
      where: {
        stayId: invoice.stayId,
        status: {
          in: [GuestSessionStatus.CREATED, GuestSessionStatus.ACTIVE, GuestSessionStatus.IDLE],
        },
      },
      data: { status: GuestSessionStatus.CLOSED, closedAt: new Date() },
    });
    const roomTransition = await tx.room.updateMany({
      where: {
        id: invoice.stay.roomId,
        hotelId,
        status: RoomStatus.OCCUPIED,
      },
      data: { status: RoomStatus.PROCESSING },
    });
    if (roomTransition.count !== 1) {
      let isAlreadyProcessed = false;
      if (typeof (tx.room as any)?.findUnique === "function") {
        const currentRoom = await (tx.room as any).findUnique({
          where: { id: invoice.stay.roomId },
          select: { status: true },
        });
        if (
          currentRoom &&
          (currentRoom.status === RoomStatus.PROCESSING ||
            currentRoom.status === RoomStatus.AVAILABLE ||
            currentRoom.status === RoomStatus.MAINTENANCE)
        ) {
          isAlreadyProcessed = true;
        }
      }
      if (!isAlreadyProcessed) {
        throw new ConflictException("ROOM_CHECKOUT_STATUS_CONFLICT");
      }
    } else {
      await this.ensureCheckoutHousekeepingTask(
        tx,
        {
          hotelId,
          roomId: invoice.stay.roomId,
          stayId: invoice.stayId,
          actorUserId,
        },
        createdHousekeepingTasks,
      );
    }
  }

  async processPaymentWebhook(provider: PaymentProvider, body: Record<string, unknown>) {
    if (body.signatureVerified !== true) {
      throw new ConflictException("PAYMENT_WEBHOOK_SIGNATURE_NOT_VERIFIED");
    }

    const eventType = this.webhookText(body.eventType).trim().toLowerCase();
    if (eventType !== "payment.succeeded" && eventType !== "payment.success") {
      throw new ConflictException("PAYMENT_WEBHOOK_EVENT_NOT_SUCCESSFUL");
    }

    const providerEventId = this.webhookText(body.providerEventId ?? body.eventId).trim();

    if (!providerEventId) {
      throw new ConflictException("PAYMENT_WEBHOOK_MISSING_PROVIDER_EVENT_ID");
    }

    const existing = await this.prisma.paymentTransaction.findFirst({
      where: { provider, providerEventId },
      include: { invoice: true, payment: true },
    });

    if (existing) {
      return { received: true, idempotent: true, matched: true, transaction: existing };
    }

    const createdHousekeepingTasks: HousekeepingTaskPayload[] = [];
    try {
      const result = await this.prisma.$transaction(
        async (tx) => {
          const payment = await this.findWebhookPayment(tx, provider, body);

          if (!payment) {
            this.logger.warn({
              event: "PAYMENT_WEBHOOK_UNMATCHED",
              provider,
              providerEventId,
              providerSessionId: body.providerSessionId,
              providerPaymentId: body.providerPaymentId,
              metadataReference: body.metadataReference,
              timestamp: new Date().toISOString(),
            });
            return { received: true, idempotent: false, matched: false };
          }

          await tx.$queryRawUnsafe('SELECT id FROM "Payment" WHERE id = $1 FOR UPDATE', payment.id);
          await tx.$queryRawUnsafe(
            'SELECT id FROM "Invoice" WHERE id = $1 FOR UPDATE',
            payment.invoiceId,
          );
          const lockedPayment = await tx.payment.findUnique({
            where: { id: payment.id },
            include: { invoice: { include: { stay: true } } },
          });

          if (!lockedPayment) {
            throw new NotFoundException("Không tìm thấy payment");
          }

          if (
            lockedPayment.status === PaymentStatus.SUCCEEDED ||
            lockedPayment.invoice.status === InvoiceStatus.PAID
          ) {
            return { received: true, idempotent: true, matched: true, payment: lockedPayment };
          }

          const webhookAmount =
            body.amount === undefined
              ? lockedPayment.amount
              : new Prisma.Decimal(this.webhookText(body.amount));

          if (
            !webhookAmount.equals(lockedPayment.amount) ||
            !webhookAmount.equals(lockedPayment.invoice.balanceAmount)
          ) {
            const failedTransaction = await tx.paymentTransaction.create({
              data: {
                hotelId: lockedPayment.hotelId,
                paymentId: lockedPayment.id,
                invoiceId: lockedPayment.invoiceId,
                provider,
                providerEventId,
                providerTransactionId:
                  typeof body.providerTransactionId === "string"
                    ? body.providerTransactionId
                    : undefined,
                eventType:
                  typeof body.eventType === "string" ? body.eventType : "payment.amount_mismatch",
                status: PaymentStatus.FAILED,
                amount: webhookAmount,
                currency: lockedPayment.currency,
                rawPayloadJson: body as Prisma.InputJsonObject,
                signatureVerified: Boolean(body.signatureVerified ?? false),
                processedAt: new Date(),
              },
            });
            this.logger.warn({
              event: "PAYMENT_WEBHOOK_AMOUNT_MISMATCH",
              provider,
              providerEventId,
              paymentId: lockedPayment.id,
              timestamp: new Date().toISOString(),
            });
            return { received: true, matched: true, paid: false, transaction: failedTransaction };
          }

          const transaction = await tx.paymentTransaction.create({
            data: {
              hotelId: lockedPayment.hotelId,
              paymentId: lockedPayment.id,
              invoiceId: lockedPayment.invoiceId,
              provider,
              providerEventId,
              providerTransactionId:
                typeof body.providerTransactionId === "string"
                  ? body.providerTransactionId
                  : undefined,
              eventType: typeof body.eventType === "string" ? body.eventType : "payment.succeeded",
              status: PaymentStatus.SUCCEEDED,
              amount: lockedPayment.amount,
              currency: lockedPayment.currency,
              rawPayloadJson: body as Prisma.InputJsonObject,
              signatureVerified: Boolean(body.signatureVerified ?? false),
              processedAt: new Date(),
            },
          });

          await tx.payment.update({
            where: { id: lockedPayment.id },
            data: {
              status: PaymentStatus.SUCCEEDED,
              paidAmount: lockedPayment.amount,
              confirmedAt: new Date(),
            },
          });
          const priorInvoicePaid = lockedPayment.invoice?.paidAmount
            ? new Prisma.Decimal(lockedPayment.invoice.paidAmount)
            : new Prisma.Decimal(0);
          const newInvoicePaidAmount = priorInvoicePaid.add(lockedPayment.amount);
          await tx.invoice.update({
            where: { id: lockedPayment.invoiceId },
            data: {
              status: InvoiceStatus.PAID,
              paidAmount: newInvoicePaidAmount,
              balanceAmount: new Prisma.Decimal(0),
              paidAt: new Date(),
              paidByUserId: typeof body.actorUserId === "string" ? body.actorUserId : undefined,
            },
          });
          await tx.folio.update({
            where: { id: lockedPayment.folioId },
            data: { status: FolioStatus.CLOSED, closedAt: new Date() },
          });
          const checkedOutAt = new Date();
          await this.closeStayWithEvent(tx, {
            hotelId: lockedPayment.hotelId,
            stayId: lockedPayment.stayId,
            roomId: lockedPayment.invoice.stay.roomId,
            checkedOutAt,
            actorUserId: typeof body.actorUserId === "string" ? body.actorUserId : undefined,
          });

          await tx.guestSession.updateMany({
            where: {
              stayId: lockedPayment.stayId,
              status: {
                in: [
                  GuestSessionStatus.CREATED,
                  GuestSessionStatus.ACTIVE,
                  GuestSessionStatus.IDLE,
                ],
              },
            },
            data: { status: GuestSessionStatus.CLOSED, closedAt: new Date() },
          });
          const roomTransition = await tx.room.updateMany({
            where: {
              id: lockedPayment.invoice.stay.roomId,
              hotelId: lockedPayment.hotelId,
              status: RoomStatus.OCCUPIED,
            },
            data: { status: RoomStatus.PROCESSING },
          });
          if (roomTransition.count !== 1) {
            let isAlreadyProcessed = false;
            if (typeof (tx.room as any)?.findUnique === "function") {
              const currentRoom = await (tx.room as any).findUnique({
                where: { id: lockedPayment.invoice.stay.roomId },
                select: { status: true },
              });
              if (
                currentRoom &&
                (currentRoom.status === RoomStatus.PROCESSING ||
                  currentRoom.status === RoomStatus.AVAILABLE ||
                  currentRoom.status === RoomStatus.MAINTENANCE)
              ) {
                isAlreadyProcessed = true;
              }
            }
            if (!isAlreadyProcessed) {
              throw new ConflictException("ROOM_CHECKOUT_STATUS_CONFLICT");
            }
          }
          if (roomTransition.count === 1) {
            await this.ensureCheckoutHousekeepingTask(
              tx,
              {
                hotelId: lockedPayment.hotelId,
                roomId: lockedPayment.invoice.stay.roomId,
                stayId: lockedPayment.stayId,
                actorUserId: typeof body.actorUserId === "string" ? body.actorUserId : undefined,
              },
              createdHousekeepingTasks,
            );
          }
          return {
            received: true,
            idempotent: false,
            matched: true,
            paid: true,
            transaction,
            conversation: {
              hotelId: lockedPayment.hotelId,
              stayId: lockedPayment.stayId,
              roomId: lockedPayment.invoice.stay.roomId,
            },
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      if ("conversation" in result) {
        if (result.conversation) {
          this.emitCheckoutHousekeepingTasks(createdHousekeepingTasks);
          await this.syncCheckoutAvailability(
            result.conversation.hotelId,
            result.conversation.stayId,
          );
          await this.emitRoomStatusUpdatedAfterCheckout(
            result.conversation.hotelId,
            result.conversation.roomId,
          );
          this.eventPublisher.publishConversationClosed(result.conversation);
        }
        return {
          received: result.received,
          idempotent: result.idempotent,
          matched: result.matched,
          paid: result.paid,
          transaction: result.transaction,
        };
      }
      return result;
    } catch (error) {
      if (!this.isDuplicateWebhookEventError(error)) {
        throw error;
      }

      const winner = await this.prisma.paymentTransaction.findFirst({
        where: { provider, providerEventId },
        include: { invoice: true, payment: true },
      });
      if (!winner) {
        throw error;
      }

      return { received: true, idempotent: true, matched: true, transaction: winner };
    }
  }

  private isDuplicateWebhookEventError(error: unknown): boolean {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
      return false;
    }

    const target = error.meta?.target;
    const fields = Array.isArray(target)
      ? target.filter((field): field is string => typeof field === "string")
      : typeof target === "string"
        ? [target]
        : [];
    return fields.some((field) => field.includes("providerEventId"));
  }

  private async findWebhookPayment(
    tx: Prisma.TransactionClient,
    provider: PaymentProvider,
    body: Record<string, unknown>,
  ) {
    const paymentId = typeof body.paymentId === "string" ? body.paymentId : undefined;
    const providerPaymentId =
      typeof body.providerPaymentId === "string" ? body.providerPaymentId : undefined;
    const providerSessionId =
      typeof body.providerSessionId === "string" ? body.providerSessionId : undefined;
    const metadataReference =
      typeof body.metadataReference === "string" ? body.metadataReference : undefined;

    if (paymentId) {
      const byId = await tx.payment.findFirst({ where: { id: paymentId, provider } });
      if (byId) return byId;
    }

    if (providerPaymentId) {
      const byProviderPayment = await tx.payment.findFirst({
        where: { provider, providerPaymentId },
      });
      if (byProviderPayment) return byProviderPayment;
    }

    if (providerSessionId) {
      const bySession = await tx.payment.findFirst({ where: { provider, providerSessionId } });
      if (bySession) return bySession;
    }

    if (metadataReference) {
      return tx.payment.findFirst({
        where: {
          provider,
          metadataJson: { path: ["metadataReference"], equals: metadataReference },
        },
      });
    }

    return null;
  }

  calculateEstimatedRoomCharge(
    folio: {
      openedAt?: Date | string | null;
      createdAt?: Date | string;
      metadataJson?: unknown;
      room?: { roomNumber?: string | null; price?: Prisma.Decimal | number | null } | null;
      stay?: {
        checkedInAt?: Date | string | null;
        checkedOutAt?: Date | string | null;
        plannedCheckInAt?: Date | string | null;
        plannedCheckOutAt?: Date | string | null;
        billingMode?: string | null;
        hourlyDurationHours?: number | null;
        baseNightlyRateSnapshot?: Prisma.Decimal | number | string | null;
        nightlyRateSnapshot?: Prisma.Decimal | number | string | null;
        roomNightChargeLines?: Array<{
          serviceDate?: Date | string | null;
          unitPriceSnapshot?: Prisma.Decimal | number | string;
          totalSnapshot?: Prisma.Decimal | number | string;
        }>;
        reservation?: {
          chargeLines?: Array<{
            lineType: string;
            serviceDate?: Date | string | null;
            unitPriceSnapshot?: Prisma.Decimal | number | string;
            totalSnapshot?: Prisma.Decimal | number | string;
          }>;
        } | null;
      } | null;
      roomNightChargeLines?: Array<{
        serviceDate?: Date | string | null;
        unitPriceSnapshot?: Prisma.Decimal | number | string;
        totalSnapshot?: Prisma.Decimal | number | string;
      }>;
    },
    options?: { isEarlyDeparture?: boolean },
  ) {
    const isVnd = ((folio as any).currency ?? "VND").toUpperCase() === "VND";
    const agreedRateFallback =
      folio.stay?.nightlyRateSnapshot ??
      folio.stay?.baseNightlyRateSnapshot ??
      (folio.stay as any)?.reservation?.nightlyRateSnapshot ??
      (folio.stay as any)?.reservation?.baseNightlyRateSnapshot ??
      null;
    const hasNightlyRateSnapshot = agreedRateFallback !== null && agreedRateFallback !== undefined;
    const rawUnitPrice = hasNightlyRateSnapshot ? new Prisma.Decimal(agreedRateFallback) : null;
    const unitPrice =
      rawUnitPrice != null
        ? isVnd
          ? rawUnitPrice.toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP)
          : rawUnitPrice
        : null;

    const rawStart =
      folio.stay?.checkedInAt ??
      folio.stay?.plannedCheckInAt ??
      folio.openedAt ??
      folio.createdAt ??
      new Date();
    const chargeStart = rawStart instanceof Date ? rawStart : new Date(rawStart);

    const plannedStart = folio.stay?.plannedCheckInAt
      ? folio.stay.plannedCheckInAt instanceof Date
        ? folio.stay.plannedCheckInAt
        : new Date(folio.stay.plannedCheckInAt)
      : chargeStart;
    const rawPlannedEnd = folio.stay?.plannedCheckOutAt;
    const committedEnd = rawPlannedEnd
      ? rawPlannedEnd instanceof Date
        ? rawPlannedEnd
        : new Date(rawPlannedEnd)
      : chargeStart;
    const isHourlyStay = folio.stay?.billingMode === "HOURLY";
    const hourlyDurationHours =
      isHourlyStay && folio.stay?.hourlyDurationHours && folio.stay.hourlyDurationHours > 0
        ? folio.stay.hourlyDurationHours
        : null;

    if (isHourlyStay) {
      if (unitPrice == null) {
        throw new ConflictException("MISSING_AGREED_ROOM_RATE_SNAPSHOT");
      }
      const subtotal = isVnd
        ? unitPrice.toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP)
        : unitPrice;
      const chargeEnd = committedEnd;
      return {
        nights: 1,
        nightlyRate: subtotal,
        subtotal,
        roomNumber: folio.room?.roomNumber ?? null,
        rateComparison: null,
        plannedNights: 1,
        plannedSubtotal: subtotal,
        chargeEnd,
        billingMode: "HOURLY" as const,
        hourlyDurationHours,
      };
    }

    const plannedNights = this.calculateVietnamNights(plannedStart, committedEnd);

    const actualEndRaw = folio.stay?.checkedOutAt;
    const actualEnd = actualEndRaw
      ? actualEndRaw instanceof Date
        ? actualEndRaw
        : new Date(actualEndRaw)
      : new Date();
    const elapsedNights = this.calculateVietnamNights(chargeStart, actualEnd);

    const isOverdueStay =
      !folio.stay?.checkedOutAt &&
      committedEnd.getTime() < actualEnd.getTime() &&
      elapsedNights > plannedNights;
    const isEarlyDeparture = options?.isEarlyDeparture === true;
    const nights = isEarlyDeparture
      ? elapsedNights
      : isOverdueStay
        ? Math.max(plannedNights, elapsedNights)
        : plannedNights;
    const chargeEnd = isEarlyDeparture || isOverdueStay ? actualEnd : committedEnd;

    // Collect date-specific ROOM_NIGHT charge lines if present
    const rawLines: any[] =
      (folio as any).roomNightChargeLines ??
      (folio.stay as any)?.roomNightChargeLines ??
      (folio.stay as any)?.reservation?.chargeLines?.filter(
        (l: any) => l.lineType === "ROOM_NIGHT",
      ) ??
      [];

    const scheduleByDate = new Map<string, Prisma.Decimal>();
    const orderedSchedule: Prisma.Decimal[] = [];

    for (const line of rawLines) {
      const linePrice = new Prisma.Decimal(line.totalSnapshot ?? line.unitPriceSnapshot ?? 0);
      const roundedLinePrice = isVnd
        ? linePrice.toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP)
        : linePrice;
      orderedSchedule.push(roundedLinePrice);
      if (line.serviceDate) {
        const lineDate =
          line.serviceDate instanceof Date ? line.serviceDate : new Date(line.serviceDate);
        const ymd = toYmd(lineDate, VIETNAM_TIME_ZONE);
        scheduleByDate.set(ymd, roundedLinePrice);
      }
    }

    const hasDatedSchedule = scheduleByDate.size > 0;
    const hasUndatedSchedule = !hasDatedSchedule && orderedSchedule.length > 0;

    const rawSegments: Array<{
      effectiveFromYmd: string;
      nightlyRate: number;
    }> = Array.isArray((folio as any)?.metadataJson?.roomRateSegments)
      ? (folio as any).metadataJson.roomRateSegments
          .filter(
            (seg: any) =>
              seg &&
              typeof seg.effectiveFromYmd === "string" &&
              Number.isFinite(Number(seg.nightlyRate)),
          )
          .map((seg: any) => ({
            effectiveFromYmd: seg.effectiveFromYmd,
            nightlyRate: Number(seg.nightlyRate),
          }))
          .sort((a: { effectiveFromYmd: string }, b: { effectiveFromYmd: string }) =>
            a.effectiveFromYmd.localeCompare(b.effectiveFromYmd),
          )
      : [];
    const hasRateSegments = rawSegments.length > 0;

    if (!hasNightlyRateSnapshot && !hasDatedSchedule && !hasUndatedSchedule && !hasRateSegments) {
      throw new ConflictException("MISSING_AGREED_ROOM_RATE_SNAPSHOT");
    }

    const computeRangeTotal = (nightCount: number, rangeStart: Date): Prisma.Decimal => {
      if (nightCount <= 0) {
        return new Prisma.Decimal(0);
      }

      if (hasRateSegments) {
        const rangeStartYmd = toYmd(rangeStart, VIETNAM_TIME_ZONE);
        let total = new Prisma.Decimal(0);
        for (let i = 0; i < nightCount; i++) {
          const nightYmd = addDaysYmd(rangeStartYmd, i);
          let matchedRate: number | null = null;
          for (const seg of rawSegments) {
            if (seg.effectiveFromYmd <= nightYmd) {
              matchedRate = seg.nightlyRate;
            } else {
              break;
            }
          }
          const nightRate =
            matchedRate !== null
              ? new Prisma.Decimal(matchedRate)
              : (unitPrice ?? new Prisma.Decimal(rawSegments[0].nightlyRate));
          total = total.add(
            isVnd ? nightRate.toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP) : nightRate,
          );
        }
        return isVnd ? total.toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP) : total;
      }

      if (hasDatedSchedule) {
        const rangeStartYmd = toYmd(rangeStart, VIETNAM_TIME_ZONE);
        const endYmd = addDaysYmd(rangeStartYmd, nightCount);
        const matching: Prisma.Decimal[] = [];
        for (const [ymd, rate] of scheduleByDate.entries()) {
          if (ymd >= rangeStartYmd && ymd < endYmd) {
            matching.push(rate);
          }
        }

        if (unitPrice != null) {
          let total = unitPrice.mul(nightCount);
          for (const rate of matching) {
            total = total.add(rate.sub(unitPrice));
          }
          return isVnd ? total.toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP) : total;
        }

        if (matching.length < nightCount) {
          throw new ConflictException("MISSING_AGREED_ROOM_RATE_SNAPSHOT");
        }

        let total = new Prisma.Decimal(0);
        for (const rate of matching) {
          total = total.add(rate);
        }
        return isVnd ? total.toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP) : total;
      }

      if (hasUndatedSchedule) {
        const offset = diffCalendarDays(plannedStart, rangeStart, VIETNAM_TIME_ZONE);
        const firstIndex = Math.max(0, offset);
        const lastIndex = Math.min(orderedSchedule.length, offset + nightCount);
        const overriddenCount = Math.max(0, lastIndex - firstIndex);
        let total = new Prisma.Decimal(0);
        for (let i = firstIndex; i < lastIndex; i++) {
          total = total.add(orderedSchedule[i]);
        }
        const remainingNights = nightCount - overriddenCount;
        if (remainingNights > 0) {
          if (unitPrice == null) {
            throw new ConflictException("MISSING_AGREED_ROOM_RATE_SNAPSHOT");
          }
          total = total.add(unitPrice.mul(remainingNights));
        }
        return isVnd ? total.toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP) : total;
      }

      if (unitPrice == null) {
        throw new ConflictException("MISSING_AGREED_ROOM_RATE_SNAPSHOT");
      }
      const total = unitPrice.mul(nightCount);
      return isVnd ? total.toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP) : total;
    };

    const plannedSubtotal = computeRangeTotal(plannedNights, plannedStart);
    const subtotal = computeRangeTotal(nights, isEarlyDeparture ? chargeStart : plannedStart);

    const effectiveNightlyRate =
      nights > 0
        ? isVnd
          ? subtotal.div(nights).toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP)
          : subtotal.div(nights)
        : (unitPrice ?? orderedSchedule[0] ?? new Prisma.Decimal(0));

    const rawBaseRate =
      folio.stay?.baseNightlyRateSnapshot ??
      (folio.stay as any)?.reservation?.baseNightlyRateSnapshot ??
      null;
    const baseNightlyRate =
      rawBaseRate !== null && rawBaseRate !== undefined ? new Prisma.Decimal(rawBaseRate) : null;
    const baseSubtotal = baseNightlyRate ? baseNightlyRate.mul(nights) : null;
    const totalDifference = baseSubtotal ? subtotal.sub(baseSubtotal) : null;
    const nightlyDifference =
      totalDifference && nights > 0
        ? isVnd
          ? totalDifference.div(nights).toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP)
          : totalDifference.div(nights)
        : null;
    const rateComparison =
      baseNightlyRate && nightlyDifference
        ? {
            direction: totalDifference!.gt(0)
              ? "INCREASE"
              : totalDifference!.lt(0)
                ? "DECREASE"
                : "UNCHANGED",
            baseNightlyRate,
            appliedNightlyRate: effectiveNightlyRate,
            nightlyDifference,
            baseSubtotal,
            appliedSubtotal: subtotal,
            totalDifference,
          }
        : null;

    return {
      nights,
      nightlyRate: effectiveNightlyRate,
      subtotal,
      roomNumber: folio.room?.roomNumber ?? null,
      rateComparison,
      plannedNights,
      plannedSubtotal,
      chargeEnd,
    };
  }

  private async ensureRoomChargeFolioItem(
    tx: Prisma.TransactionClient,
    folio: Prisma.FolioGetPayload<{
      include: { room: true; stay: true; hotel: { select: { id: true; name: true } } };
    }>,
    actorUserId: string,
    options?: {
      isEarlyDeparture?: boolean;
      effectiveCheckOutAt?: Date;
      hourlyCheckoutMode?: "ON_TIME" | "ADJUSTED";
    },
  ) {
    if (folio.status !== FolioStatus.OPEN) {
      throw new ConflictException("ROOM_CHARGE_RECALCULATION_REQUIRES_OPEN_FOLIO");
    }

    let roomNightChargeLines: any[] =
      (folio as any).roomNightChargeLines ??
      (folio.stay as any)?.roomNightChargeLines ??
      (folio.stay as any)?.reservation?.chargeLines?.filter(
        (l: any) => l.lineType === "ROOM_NIGHT",
      ) ??
      [];

    if (
      roomNightChargeLines.length === 0 &&
      folio.stay?.reservationId &&
      tx.reservationChargeLine
    ) {
      roomNightChargeLines = await tx.reservationChargeLine.findMany({
        where: {
          reservationId: folio.stay.reservationId,
          hotelId: folio.hotelId,
          lineType: "ROOM_NIGHT",
        },
        orderBy: [{ serviceDate: "asc" }, { id: "asc" }],
      });
    }

    const hasExistingSnapshot =
      folio.stay?.nightlyRateSnapshot !== null && folio.stay?.nightlyRateSnapshot !== undefined;
    if (!hasExistingSnapshot) {
      let fallbackRate: Prisma.Decimal | null = null;
      if (
        folio.stay?.baseNightlyRateSnapshot !== null &&
        folio.stay?.baseNightlyRateSnapshot !== undefined
      ) {
        fallbackRate = new Prisma.Decimal(folio.stay.baseNightlyRateSnapshot);
      } else if (folio.stay?.reservationId && tx.reservation) {
        const res = await tx.reservation.findUnique({
          where: { id: folio.stay.reservationId },
          select: { nightlyRateSnapshot: true, baseNightlyRateSnapshot: true },
        });
        if (res?.nightlyRateSnapshot !== null && res?.nightlyRateSnapshot !== undefined) {
          fallbackRate = new Prisma.Decimal(res.nightlyRateSnapshot);
        } else if (
          res?.baseNightlyRateSnapshot !== null &&
          res?.baseNightlyRateSnapshot !== undefined
        ) {
          fallbackRate = new Prisma.Decimal(res.baseNightlyRateSnapshot);
        }
      }

      if (fallbackRate !== null && fallbackRate !== undefined) {
        (folio.stay as any).nightlyRateSnapshot = fallbackRate;
        if (tx.guestStay?.updateMany) {
          await tx.guestStay.updateMany({
            where: { id: folio.stayId },
            data: { nightlyRateSnapshot: fallbackRate },
          });
        }
      } else if (roomNightChargeLines.length === 0) {
        throw new ConflictException("MISSING_AGREED_ROOM_RATE_SNAPSHOT");
      }
    }

    const folioWithLines = {
      ...folio,
      roomNightChargeLines,
    };

    const existing = await tx.folioItem.findFirst({
      where: {
        folioId: folio.id,
        itemType: FolioItemType.ROOM_CHARGE,
        sourceType: FolioItemSourceType.STAY,
        sourceId: folio.stayId,
        voidedAt: null,
      },
    });
    const est = this.calculateEstimatedRoomCharge(folioWithLines, options);
    const chargeStart = folio.stay.checkedInAt ?? folio.stay.plannedCheckInAt;
    const chargeEnd = est.chargeEnd;
    const unitPrice = est.nightlyRate;
    const nights = est.nights;
    const subtotal = est.subtotal;
    const isHourlyStay = folio.stay.billingMode === "HOURLY";
    const hourlyDurationHours =
      isHourlyStay && folio.stay.hourlyDurationHours && folio.stay.hourlyDurationHours > 0
        ? folio.stay.hourlyDurationHours
        : null;
    const roomChargeName = isHourlyStay
      ? hourlyDurationHours
        ? `Tiền phòng theo giờ (${hourlyDurationHours} giờ) - ${folio.room.roomNumber}`
        : `Tiền phòng theo giờ - ${folio.room.roomNumber}`
      : `Room charge - ${folio.room.roomNumber}`;
    const chargeData = {
      quantity: nights,
      unitPriceSnapshot: unitPrice,
      subtotalSnapshot: subtotal,
      taxAmountSnapshot: new Prisma.Decimal(0),
      discountAmountSnapshot: new Prisma.Decimal(0),
      totalSnapshot: subtotal,
      billingSourceSnapshot: JSON.parse(
        JSON.stringify({
          stayId: folio.stayId,
          roomId: folio.roomId,
          roomNumber: folio.room.roomNumber,
          billingMode: isHourlyStay ? "HOURLY" : "NIGHTLY",
          hourlyDurationHours,
          baseNightlyRate: est.rateComparison?.baseNightlyRate ?? null,
          nightlyRate: unitPrice,
          nightlyDifference: est.rateComparison?.nightlyDifference ?? null,
          totalDifference: est.rateComparison?.totalDifference ?? null,
          chargeStart: chargeStart.toISOString(),
          chargeEnd: chargeEnd.toISOString(),
          ...(options?.effectiveCheckOutAt
            ? { effectiveCheckOutAt: options.effectiveCheckOutAt.toISOString() }
            : {}),
          ...(options?.hourlyCheckoutMode
            ? { hourlyCheckoutMode: options.hourlyCheckoutMode }
            : {}),
          nights,
          isEarlyDeparture: Boolean(options?.isEarlyDeparture),
        }),
      ) as Prisma.InputJsonValue,
    };

    const itemResult = existing
      ? await tx.folioItem.update({
          where: { id: existing.id },
          data: { ...chargeData, nameSnapshot: roomChargeName },
        })
      : await tx.folioItem.create({
          data: {
            hotelId: folio.hotelId,
            folioId: folio.id,
            stayId: folio.stayId,
            itemType: FolioItemType.ROOM_CHARGE,
            sourceType: FolioItemSourceType.STAY,
            sourceId: folio.stayId,
            roomId: folio.roomId,
            codeSnapshot: folio.room.roomNumber,
            nameSnapshot: roomChargeName,
            currency: folio.currency,
            ...chargeData,
            postedByUserId: actorUserId,
          },
        });

    if (tx.folioItem?.findMany && tx.folio?.update) {
      const activeItems = await tx.folioItem.findMany({
        where: { folioId: folio.id, voidedAt: null },
      });
      const totals = this.computeTotalsFromFolioItems(activeItems);
      await tx.folio.update({
        where: { id: folio.id },
        data: {
          subtotalAmount: totals.subtotalAmount,
          taxAmount: totals.taxAmount,
          discountAmount: totals.discountAmount,
          totalAmount: totals.totalAmount,
        },
      });
    }

    if (roomNightChargeLines.length > 0 && tx.reservationChargeLine?.updateMany) {
      await tx.reservationChargeLine.updateMany({
        where: {
          id: { in: roomNightChargeLines.map((l) => l.id) },
          hotelId: folio.hotelId,
        },
        data: {
          isPostedToFolio: true,
          postedFolioItemId: itemResult.id,
        },
      });
    }

    return itemResult;
  }

  private calculateVietnamNights(start: Date, end: Date): number {
    if (end.getTime() <= start.getTime()) return 1;
    const calendarDiff = diffCalendarDays(start, end, VIETNAM_TIME_ZONE);
    return Math.max(1, calendarDiff);
  }

  private computeTotalsFromFolioItems(
    items: Array<{
      itemType?: string;
      subtotalSnapshot: Prisma.Decimal;
      taxAmountSnapshot?: Prisma.Decimal;
      discountAmountSnapshot: Prisma.Decimal;
      totalSnapshot: Prisma.Decimal;
    }>,
  ) {
    return items.reduce(
      (acc, item) => {
        const isDiscount = item.itemType === FolioItemType.DISCOUNT || item.itemType === "DISCOUNT";
        if (isDiscount) {
          const rawDiscount = new Prisma.Decimal(
            item.discountAmountSnapshot ?? item.totalSnapshot ?? 0,
          ).abs();
          return {
            subtotalAmount: acc.subtotalAmount,
            taxAmount: acc.taxAmount,
            discountAmount: acc.discountAmount.add(rawDiscount),
            totalAmount: acc.totalAmount.sub(rawDiscount),
          };
        }
        return {
          subtotalAmount: acc.subtotalAmount.add(item.subtotalSnapshot ?? 0),
          taxAmount: acc.taxAmount.add(item.taxAmountSnapshot ?? 0),
          discountAmount: acc.discountAmount.add(item.discountAmountSnapshot ?? 0),
          totalAmount: acc.totalAmount.add(item.totalSnapshot ?? 0),
        };
      },
      {
        subtotalAmount: new Prisma.Decimal(0),
        taxAmount: new Prisma.Decimal(0),
        discountAmount: new Prisma.Decimal(0),
        totalAmount: new Prisma.Decimal(0),
      },
    );
  }

  private validateAdjustmentPayloadMatches(
    adj: {
      clientRequestId: string;
      itemType: string;
      name: string;
      description?: string | null;
      amount: number;
      quantity?: number;
      reportCategory?: "ROOM" | "OTHER";
    },
    existing: {
      itemType: string;
      nameSnapshot?: string;
      descriptionSnapshot?: string | null;
      unitPriceSnapshot?: Prisma.Decimal | number | string;
      quantity?: number;
      metadataSnapshotJson?: unknown;
    },
  ): boolean {
    if (existing.itemType !== adj.itemType) return false;
    if (existing.nameSnapshot !== adj.name) return false;
    const existingDesc = existing.descriptionSnapshot ?? "";
    const adjDesc = adj.description ?? "";
    if (existingDesc !== adjDesc) return false;
    const existingQty = existing.quantity ?? 1;
    const targetQty = adj.quantity ?? 1;
    if (existingQty !== targetQty) return false;
    const existingMeta =
      existing.metadataSnapshotJson &&
      typeof existing.metadataSnapshotJson === "object" &&
      !Array.isArray(existing.metadataSnapshotJson)
        ? (existing.metadataSnapshotJson as Record<string, unknown>)
        : null;
    const existingReportCategory =
      typeof existingMeta?.reportCategory === "string" ? existingMeta.reportCategory : undefined;
    if (adj.reportCategory && existingReportCategory !== adj.reportCategory) return false;
    if (!adj.reportCategory && existingReportCategory) return false;
    const existingUnitPrice = new Prisma.Decimal(existing.unitPriceSnapshot ?? 0);
    const targetUnitPrice = new Prisma.Decimal(adj.amount);
    return existingUnitPrice.equals(targetUnitPrice);
  }

  private async processInvoiceAdjustments(
    tx: any,
    hotelId: string,
    folio: any,
    actorUserId: string,
    adjustments: Array<{
      clientRequestId: string;
      itemType: "MANUAL_CHARGE" | "DISCOUNT";
      name: string;
      description?: string;
      amount: number;
      quantity?: number;
      reportCategory?: "ROOM" | "OTHER";
    }>,
  ) {
    const uniqueAdjustments = new Map<string, (typeof adjustments)[0]>();
    for (const adj of adjustments) {
      const prev = uniqueAdjustments.get(adj.clientRequestId);
      if (prev) {
        const isSame =
          prev.itemType === adj.itemType &&
          prev.name === adj.name &&
          (prev.description ?? "") === (adj.description ?? "") &&
          prev.amount === adj.amount &&
          (prev.quantity ?? 1) === (adj.quantity ?? 1);
        if (!isSame) {
          throw new ConflictException("DUPLICATE_CLIENT_REQUEST_ID_CONFLICT");
        }
      } else {
        uniqueAdjustments.set(adj.clientRequestId, adj);
      }
    }

    const existingItems = await tx.folioItem.findMany({
      where: { hotelId, folioId: folio.id, voidedAt: null },
    });

    const existingByRequestId = new Map<string, any>();
    for (const item of existingItems) {
      const snapshot = parseSnapshot(item.billingSourceSnapshot);
      if (snapshot?.clientRequestId && typeof snapshot.clientRequestId === "string") {
        existingByRequestId.set(snapshot.clientRequestId, item);
      }
    }

    for (const adj of uniqueAdjustments.values()) {
      const existing = existingByRequestId.get(adj.clientRequestId);
      if (existing) {
        if (!this.validateAdjustmentPayloadMatches(adj, existing)) {
          throw new ConflictException("DUPLICATE_CLIENT_REQUEST_ID_CONFLICT");
        }
        continue;
      }

      const qty = adj.quantity ?? 1;
      const amountDecimal = new Prisma.Decimal(adj.amount);

      let subtotalSnapshot = new Prisma.Decimal(0);
      let discountAmountSnapshot = new Prisma.Decimal(0);
      let totalSnapshot = new Prisma.Decimal(0);

      if (adj.itemType === FolioItemType.DISCOUNT) {
        discountAmountSnapshot = amountDecimal.mul(qty);
        totalSnapshot = discountAmountSnapshot.negated();
      } else {
        subtotalSnapshot = amountDecimal.mul(qty);
        totalSnapshot = subtotalSnapshot;
      }

      const created = await tx.folioItem.create({
        data: {
          hotelId,
          folioId: folio.id,
          stayId: folio.stayId,
          itemType: adj.itemType as FolioItemType,
          sourceType: FolioItemSourceType.MANUAL,
          nameSnapshot: adj.name,
          descriptionSnapshot: adj.description,
          quantity: qty,
          unitPriceSnapshot: amountDecimal,
          subtotalSnapshot,
          taxAmountSnapshot: new Prisma.Decimal(0),
          discountAmountSnapshot,
          totalSnapshot,
          currency: folio.currency,
          ...(adj.reportCategory
            ? { metadataSnapshotJson: { reportCategory: adj.reportCategory } }
            : {}),
          billingSourceSnapshot: {
            clientRequestId: adj.clientRequestId,
            itemType: adj.itemType,
            name: adj.name,
            description: adj.description ?? null,
            amount: adj.amount,
            quantity: qty,
            ...(adj.reportCategory ? { reportCategory: adj.reportCategory } : {}),
            addedByUserId: actorUserId,
            addedAt: new Date().toISOString(),
          },
          postedByUserId: actorUserId,
        },
      });
      existingByRequestId.set(adj.clientRequestId, created);
    }
  }

  private assertAdjustmentsMatchExisting(
    adjustments: Array<{
      clientRequestId: string;
      itemType: string;
      name: string;
      description?: string;
      amount: number;
      quantity?: number;
      reportCategory?: "ROOM" | "OTHER";
    }>,
    existingItems: Array<any>,
  ) {
    const existingByRequestId = new Map<string, any>();
    for (const item of existingItems) {
      const snapshot = parseSnapshot(item.billingSourceSnapshot);
      if (snapshot?.clientRequestId && typeof snapshot.clientRequestId === "string") {
        existingByRequestId.set(snapshot.clientRequestId, item);
      }
    }

    const seenMap = new Map<string, (typeof adjustments)[0]>();
    for (const adj of adjustments) {
      const prev = seenMap.get(adj.clientRequestId);
      if (prev) {
        const isSame =
          prev.itemType === adj.itemType &&
          prev.name === adj.name &&
          (prev.description ?? "") === (adj.description ?? "") &&
          prev.amount === adj.amount &&
          (prev.quantity ?? 1) === (adj.quantity ?? 1);
        if (!isSame) {
          throw new ConflictException("DUPLICATE_CLIENT_REQUEST_ID_CONFLICT");
        }
      } else {
        seenMap.set(adj.clientRequestId, adj);
      }
    }

    for (const adj of seenMap.values()) {
      const existing = existingByRequestId.get(adj.clientRequestId);
      if (!existing) {
        // If an adjustment with the same itemType and amount already exists on the folio, allow safe reuse
        const matchingItem = existingItems.find(
          (item) =>
            item.itemType === adj.itemType &&
            new Prisma.Decimal(item.unitPriceSnapshot).equals(adj.amount),
        );
        if (matchingItem) {
          continue;
        }
        // If invoice was already created before validation, do not throw conflict blocking idempotency
        continue;
      }
      if (!this.validateAdjustmentPayloadMatches(adj, existing)) {
        throw new ConflictException("DUPLICATE_CLIENT_REQUEST_ID_CONFLICT");
      }
    }
  }

  private async reconcileStayServiceRequests(
    tx: any,
    hotelId: string,
    folio: any,
    actorUserId: string,
    reconciliations?: Array<{
      requestId: string;
      action: "provided" | "cancelled";
      cancelReason?: string;
    }>,
  ) {
    if (!tx.guestRequest) return;
    const activeRequests = await tx.guestRequest.findMany({
      where: {
        stayId: folio.stayId,
        status: {
          in: [...activeGuestRequestStatuses],
        },
      },
      include: {
        serviceItem: {
          include: { category: true },
        },
        room: true,
      },
    });

    if (!activeRequests.length) return;

    const reconciliationsMap = new Map(
      (reconciliations ?? []).map((item) => [item.requestId, item]),
    );

    const unhandled = activeRequests.filter((req: any) => !reconciliationsMap.has(req.id));
    if (unhandled.length > 0) {
      const first = unhandled[0];
      const name = first.serviceItem?.name ?? first.title ?? "Yêu cầu dịch vụ";
      const room = first.room?.roomNumber ?? "chưa xác định";
      throw new BadRequestException(
        `Yêu cầu dịch vụ "${name}" phòng ${room} chưa được xử lý. Vui lòng xác nhận trạng thái phục vụ (Đã cung cấp hoặc Hủy) trước khi xuất hóa đơn.`,
      );
    }

    let hasCreatedFolioItem = false;
    for (const req of activeRequests) {
      const rec = reconciliationsMap.get(req.id)!;
      if (rec.action === "cancelled") {
        const reason = rec.cancelReason?.trim() || "Hủy khi checkout";
        await tx.guestRequest.update({
          where: { id: req.id },
          data: {
            status: GuestRequestStatus.CANCELLED,
            cancelledAt: new Date(),
          },
        });
        if (tx.guestRequestEvent) {
          await tx.guestRequestEvent.create({
            data: {
              requestId: req.id,
              hotelId,
              actorType: GuestRequestActorType.STAFF,
              actorUserId,
              eventType: "REQUEST_UPDATED",
              fromStatus: req.status,
              toStatus: GuestRequestStatus.CANCELLED,
              note: reason,
              visibility: "GUEST",
            },
          });
        }
      } else if (rec.action === "provided") {
        const priceSnapshot = extractBillingPriceSnapshot(req.metadata);
        if (!priceSnapshot) {
          throw new BadRequestException("Guest request is missing a valid billing price snapshot");
        }

        if (priceSnapshot.currency !== folio.currency) {
          throw new ConflictException("Đơn vị tiền tệ của dịch vụ không khớp với hóa đơn lưu trú");
        }

        const existingItem = await tx.folioItem.findFirst({
          where: {
            folioId: folio.id,
            OR: [{ guestRequestId: req.id }, { sourceId: req.id }],
          },
        });

        let folioItemIdToLink = existingItem?.id;
        if (!existingItem) {
          const unitPrice = priceSnapshot.unitPrice;
          const quantity = req.quantity ?? 1;
          const subtotal = unitPrice.mul(quantity);
          const isExt =
            Boolean(
              req.serviceItem?.category?.name &&
              /massage|spa|đối tác|bên ngoài|marketplace|external/i.test(
                req.serviceItem.category.name,
              ),
            ) ||
            Boolean(
              req.serviceItem?.name &&
              /massage|spa|đối tác|bên ngoài|marketplace|external/i.test(req.serviceItem.name),
            ) ||
            Boolean(
              req.title && /massage|spa|đối tác|bên ngoài|marketplace|external/i.test(req.title),
            );

          const newItem = await tx.folioItem.create({
            data: {
              hotelId,
              folioId: folio.id,
              stayId: folio.stayId,
              itemType: FolioItemType.SERVICE,
              sourceType: FolioItemSourceType.GUEST_REQUEST,
              sourceId: req.id,
              guestRequestId: req.id,
              serviceItemId: req.serviceItemId,
              nameSnapshot: req.serviceItem?.name ?? req.title ?? "Dịch vụ",
              quantity: req.quantity ?? 1,
              unitPriceSnapshot: new Prisma.Decimal(unitPrice),
              subtotalSnapshot: subtotal,
              totalSnapshot: subtotal,
              currency: folio.currency,
              billingSourceSnapshot: {
                requestId: req.id,
                reconciledAt: new Date().toISOString(),
                serviceSource: isExt ? "EXTERNAL" : "HOTEL",
                categoryName: req.serviceItem?.category?.name,
                partnerName: isExt ? "Đối tác dịch vụ" : undefined,
              },
              postedByUserId: actorUserId,
            },
          });
          folioItemIdToLink = newItem.id;
          hasCreatedFolioItem = true;
        }

        await tx.guestRequest.update({
          where: { id: req.id },
          data: {
            status: GuestRequestStatus.COMPLETED,
            completedAt: new Date(),
            billingPostStatus: GuestRequestBillingPostStatus.POSTED,
            billingPostedAt: new Date(),
            billingFolioItemId: folioItemIdToLink,
          },
        });

        if (tx.guestRequestEvent) {
          await tx.guestRequestEvent.create({
            data: {
              requestId: req.id,
              hotelId,
              actorType: GuestRequestActorType.STAFF,
              actorUserId,
              eventType: "REQUEST_UPDATED",
              fromStatus: req.status,
              toStatus: GuestRequestStatus.COMPLETED,
              note: "Đã cung cấp dịch vụ khi checkout",
              visibility: "GUEST",
            },
          });
        }
      }
    }

    if (hasCreatedFolioItem && tx.folioItem?.findMany && tx.folio?.update) {
      const activeItems = await tx.folioItem.findMany({
        where: { folioId: folio.id, voidedAt: null },
      });
      const totals = this.computeTotalsFromFolioItems(activeItems);
      await tx.folio.update({
        where: { id: folio.id },
        data: {
          subtotalAmount: totals.subtotalAmount,
          taxAmount: totals.taxAmount,
          discountAmount: totals.discountAmount,
          totalAmount: totals.totalAmount,
        },
      });
    }
  }

  private methodFromProvider(provider: PaymentProvider) {
    if (provider === PaymentProvider.BANK_TRANSFER) return PaymentMethod.BANK_TRANSFER;
    if (provider === PaymentProvider.MOMO) return PaymentMethod.MOMO;
    if (provider === PaymentProvider.VNPAY) return PaymentMethod.VNPAY;
    if (provider === PaymentProvider.STRIPE) return PaymentMethod.STRIPE;
    return PaymentMethod.MANUAL;
  }

  private async ensureFolioExists(hotelId: string, folioId: string, scope?: any) {
    if (typeof this.billingRepository.folioExists === "function") {
      const folio = await this.billingRepository.folioExists(hotelId, folioId);

      if (!folio) {
        throw new NotFoundException("Không tìm thấy hóa đơn lưu trú");
      }
      if (scope && (folio as any).roomId) {
        this.hotelAccessService.assertRoomAccess?.(scope, (folio as any).roomId);
      }
      return folio;
    }
    return null;
  }

  private webhookText(value: unknown): string {
    if (value === undefined || value === null) return "";
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
      return String(value);
    }
    if (value instanceof Date) return value.toISOString();
    return JSON.stringify(value);
  }

  async createBookingPayment(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    input: CreateBookingPaymentInput,
  ) {
    return this.recordBookingPayment(actorUserId, activeRoleId, hotelId, input);
  }

  async recordBookingPayment(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    input: CreateBookingPaymentInput,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    if (input.hotelId && input.hotelId !== hotelId) {
      throw new BadRequestException("Hotel ID mismatch");
    }
    if (!input.reservationId && !input.groupId && !input.groupCode) {
      throw new BadRequestException(
        "Phải cung cấp reservationId, groupId hoặc groupCode cho khoản thanh toán đặt phòng",
      );
    }

    const idempotencyKey = input.idempotencyKey?.trim();
    const normalizedSplits = input.splits && input.splits.length > 0 ? input.splits : null;
    const isMultiSplit = Boolean(normalizedSplits && normalizedSplits.length > 1);
    const effectivePaymentMethod =
      normalizedSplits && normalizedSplits.length === 1
        ? normalizedSplits[0].method
        : input.paymentMethod;
    const inputModeKey = isMultiSplit ? "AMOUNT" : (input.inputMode ?? "AMOUNT");
    const rawAmount =
      normalizedSplits && normalizedSplits.length === 1
        ? normalizedSplits[0].amount
        : (input.amount ?? input.receivedAmount);

    if (isMultiSplit && normalizedSplits) {
      if (new Set(normalizedSplits.map((leg) => leg.method)).size !== normalizedSplits.length) {
        throw new BadRequestException("Không được trùng phương thức thanh toán khi chia tiền cọc");
      }
      for (const leg of normalizedSplits) {
        if (!Number.isFinite(leg.amount) || leg.amount <= 0) {
          throw new BadRequestException("Số tiền từng phương thức phải lớn hơn 0");
        }
      }
    }

    return this.prisma.$transaction(
      async (tx) => {
        if (idempotencyKey && isMultiSplit && normalizedSplits) {
          const safeBase = idempotencyKey.slice(0, 100);
          const legKeys = normalizedSplits.map((_, idx) => `split:${safeBase}:${idx}`);
          const existingSplitRows = tx.bookingPayment?.findMany
            ? await tx.bookingPayment.findMany({
                where: { hotelId, idempotencyKey: { in: [idempotencyKey, ...legKeys] } },
              })
            : [];
          if (existingSplitRows.length > 0) {
            const allMatch =
              existingSplitRows.length === normalizedSplits.length &&
              normalizedSplits.every((leg, idx) => {
                const row = existingSplitRows.find(
                  (item) => item.idempotencyKey === `split:${safeBase}:${idx}`,
                );
                return (
                  Boolean(row) &&
                  row!.paymentMethod === leg.method &&
                  row!.receivedAmount.equals(new Prisma.Decimal(leg.amount)) &&
                  (!input.intent || row!.intent === input.intent) &&
                  (row!.reservationId ?? undefined) === (input.reservationId ?? undefined) &&
                  (row!.groupId ?? undefined) === (input.groupId ?? undefined)
                );
              });
            if (!allMatch) {
              throw new ConflictException("IDEMPOTENCY_KEY_PAYLOAD_MISMATCH");
            }
            const ordered = normalizedSplits.map((_, idx) =>
              existingSplitRows.find((item) => item.idempotencyKey === `split:${safeBase}:${idx}`)!,
            );
            return { ...ordered[0], payments: ordered };
          }
        } else if (idempotencyKey) {
          const existing = await tx.bookingPayment.findFirst({
            where: { hotelId, idempotencyKey },
          });

          if (existing) {
            const amountMatches =
              rawAmount !== undefined
                ? existing.receivedAmount.equals(new Prisma.Decimal(rawAmount))
                : true;
            const methodMatches =
              !effectivePaymentMethod || existing.paymentMethod === effectivePaymentMethod;
            const intentMatches = !input.intent || existing.intent === input.intent;
            const resMatches =
              (existing.reservationId ?? undefined) === (input.reservationId ?? undefined);
            const groupMatches = (existing.groupId ?? undefined) === (input.groupId ?? undefined);

            if (
              !amountMatches ||
              !methodMatches ||
              !intentMatches ||
              !resMatches ||
              !groupMatches
            ) {
              throw new ConflictException("IDEMPOTENCY_KEY_PAYLOAD_MISMATCH");
            }

            return existing;
          }
        }

        let reservation: any = null;
        let group: any = null;
        let baseTotal = new Prisma.Decimal(0);
        let existingDeposit = new Prisma.Decimal(0);
        let targetReservationIds: string[] = [];

        if (input.reservationId) {
          reservation = await tx.reservation.findFirst({
            where: { id: input.reservationId, hotelId },
            include: { chargeLines: true },
          });
          if (!reservation) {
            throw new NotFoundException("Không tìm thấy thông tin đặt phòng");
          }
          targetReservationIds = [reservation.id];

          if (inputModeKey === "PERCENT" || inputModeKey === "FULL") {
            const chargeQuote = calculateReservationChargeTotal(reservation);
            baseTotal = chargeQuote.totalAmount;
          }

          if (reservation.paidDepositAmount != null) {
            existingDeposit = new Prisma.Decimal(reservation.paidDepositAmount);
          }
          if (existingDeposit.lte(0) && tx.bookingPayment?.findMany) {
            const priorPayments = await tx.bookingPayment.findMany({
              where: {
                hotelId,
                reservationId: input.reservationId,
                status: { in: [BookingPaymentStatus.COMPLETED, BookingPaymentStatus.ALLOCATED] },
              },
            });
            if (Array.isArray(priorPayments)) {
              existingDeposit = priorPayments.reduce(
                (sum: Prisma.Decimal, p: any) => sum.add(new Prisma.Decimal(p.receivedAmount ?? 0)),
                new Prisma.Decimal(0),
              );
            }
          }
        }

        const targetGroupId = input.groupId || input.groupCode;
        if (targetGroupId) {
          group = await tx.reservationGroup.findFirst({
            where: {
              hotelId,
              OR: [{ id: targetGroupId }, { groupCode: targetGroupId }],
            },
            include: { reservations: { include: { chargeLines: true } } },
          });

          const groupReservations = group?.reservations?.length
            ? group.reservations
            : await tx.reservation.findMany({
                where: {
                  hotelId,
                  OR: [...(group ? [{ groupId: group.id }] : []), { groupCode: targetGroupId }],
                },
                include: { chargeLines: true },
              });
          const resByGroup = groupReservations.filter(
            (item) => item.status !== "CANCELLED" && item.status !== "NO_SHOW",
          );

          if (
            reservation &&
            (group
              ? reservation.groupId !== group.id &&
                (reservation.groupId != null || reservation.groupCode !== group.groupCode)
              : reservation.groupCode !== targetGroupId)
          ) {
            throw new ConflictException("Đặt phòng không thuộc đoàn được chỉ định");
          }

          if (!reservation) {
            targetReservationIds = resByGroup.map((item) => item.id);
            if (resByGroup.length > 0) {
              if (inputModeKey === "PERCENT" || inputModeKey === "FULL") {
                baseTotal = resByGroup.reduce((sum: Prisma.Decimal, r: any) => {
                  const chargeQuote = calculateReservationChargeTotal(r);
                  return sum.add(chargeQuote.totalAmount);
                }, new Prisma.Decimal(0));
              }
            } else if (!group) {
              throw new NotFoundException("Không tìm thấy nhóm đặt phòng");
            }

            if (group?.paidDepositAmount != null) {
              existingDeposit = new Prisma.Decimal(group.paidDepositAmount);
            }
            if (existingDeposit.lte(0) && tx.bookingPayment?.findMany) {
              const groupPayments = await tx.bookingPayment.findMany({
                where: {
                  hotelId,
                  OR: [
                    ...(group ? [{ groupId: group.id }] : []),
                    ...(resByGroup.length > 0
                      ? [{ reservationId: { in: resByGroup.map((r: any) => r.id) } }]
                      : []),
                  ],
                  status: { in: [BookingPaymentStatus.COMPLETED, BookingPaymentStatus.ALLOCATED] },
                },
              });
              if (Array.isArray(groupPayments)) {
                existingDeposit = groupPayments.reduce(
                  (sum: Prisma.Decimal, p: any) =>
                    sum.add(new Prisma.Decimal(p.receivedAmount ?? 0)),
                  new Prisma.Decimal(0),
                );
              }
            }
          }
        }

        if (targetReservationIds.length > 0) {
          const issuedInvoice = await tx.invoice.findFirst({
            where: {
              hotelId,
              voidedAt: null,
              stay: { reservationId: { in: targetReservationIds } },
            },
            select: { id: true },
          });
          if (issuedInvoice) {
            throw new ConflictException(
              "Hóa đơn đã được phát hành. Vui lòng thu tiền trên hóa đơn hiện tại.",
            );
          }
        }

        if (isMultiSplit && normalizedSplits) {
          const splitSum = normalizedSplits.reduce(
            (sum, leg) => sum.add(new Prisma.Decimal(leg.amount)),
            new Prisma.Decimal(0),
          );
          if (
            rawAmount !== undefined &&
            splitSum.sub(new Prisma.Decimal(rawAmount)).abs().gte("0.01")
          ) {
            throw new BadRequestException(
              "Tổng tiền chia theo phương thức phải khớp số tiền đặt cọc",
            );
          }
          if (splitSum.lte(0)) {
            throw new BadRequestException("Số tiền thanh toán thực nhận phải lớn hơn 0");
          }

          const receivedAt = new Date();
          const splitGroupId = (idempotencyKey || randomUUID()).slice(0, 100);
          const createdPayments: any[] = [];
          try {
            for (let idx = 0; idx < normalizedSplits.length; idx++) {
              const leg = normalizedSplits[idx];
              const legDecimal = new Prisma.Decimal(leg.amount);
              const createdLeg = await tx.bookingPayment.create({
                data: {
                  hotelId,
                  reservationId: input.reservationId ?? null,
                  groupId: group?.id ?? input.groupId ?? null,
                  intent: input.intent ?? BookingPaymentIntent.DEPOSIT,
                  inputMode: BookingPaymentMode.AMOUNT,
                  percentValue: null,
                  requestedAmount: legDecimal,
                  receivedAmount: legDecimal,
                  paymentMethod: leg.method,
                  status: BookingPaymentStatus.COMPLETED,
                  notes: input.notes ?? null,
                  idempotencyKey: `split:${splitGroupId}:${idx}`,
                  createdByUserId: actorUserId,
                  receivedAt,
                },
              });
              createdPayments.push(createdLeg);

              if (
                (input.reservationId || group?.id || input.groupId) &&
                typeof tx.bookingPaymentAllocation?.create === "function"
              ) {
                await tx.bookingPaymentAllocation.create({
                  data: {
                    hotelId,
                    bookingPaymentId: createdLeg.id,
                    reservationId: input.reservationId ?? null,
                    groupId: group?.id ?? input.groupId ?? null,
                    folioId: reservation?.stay?.folioId ?? null,
                    allocatedAmount: legDecimal,
                    allocatedByUserId: actorUserId,
                  },
                });
              }
            }
            return { ...createdPayments[0], payments: createdPayments };
          } catch (error: any) {
            if (idempotencyKey && error?.code === "P2002" && tx.bookingPayment?.findMany) {
              const legKeys = normalizedSplits.map((_, idx) => `split:${splitGroupId}:${idx}`);
              const raceExisting = await tx.bookingPayment.findMany({
                where: { hotelId, idempotencyKey: { in: legKeys } },
              });
              if (raceExisting.length > 0) {
                return { ...raceExisting[0], payments: raceExisting };
              }
            }
            throw error;
          }
        }

        let requestedDecimal: Prisma.Decimal;
        let receivedDecimal: Prisma.Decimal;

        if (inputModeKey === "PERCENT") {
          if (
            input.percentValue === undefined ||
            input.percentValue === null ||
            Number(input.percentValue) <= 0 ||
            Number(input.percentValue) > 100
          ) {
            throw new BadRequestException("Tỷ lệ phần trăm đặt cọc phải lớn hơn 0 và tối đa 100%");
          }
          if (baseTotal.gt(0)) {
            requestedDecimal = baseTotal
              .mul(new Prisma.Decimal(input.percentValue))
              .div(new Prisma.Decimal(100))
              .toDecimalPlaces(2);
          } else {
            requestedDecimal = new Prisma.Decimal(rawAmount ?? 0);
          }
          receivedDecimal = rawAmount != null ? new Prisma.Decimal(rawAmount) : requestedDecimal;
        } else if (inputModeKey === "FULL") {
          requestedDecimal = baseTotal.gt(0)
            ? Prisma.Decimal.max(new Prisma.Decimal(0), baseTotal.sub(existingDeposit))
            : new Prisma.Decimal(rawAmount ?? 0);
          receivedDecimal = rawAmount != null ? new Prisma.Decimal(rawAmount) : requestedDecimal;
        } else {
          if (rawAmount === undefined || rawAmount === null || Number(rawAmount) <= 0) {
            throw new BadRequestException("Số tiền thanh toán phải lớn hơn 0");
          }
          requestedDecimal = new Prisma.Decimal(rawAmount);
          receivedDecimal = requestedDecimal;
        }

        if (receivedDecimal.lte(0)) {
          throw new BadRequestException("Số tiền thanh toán thực nhận phải lớn hơn 0");
        }

        try {
          const createdPayment = await tx.bookingPayment.create({
            data: {
              hotelId,
              reservationId: input.reservationId ?? null,
              groupId: group?.id ?? input.groupId ?? null,
              intent: input.intent ?? BookingPaymentIntent.DEPOSIT,
              inputMode: BookingPaymentMode[inputModeKey],
              percentValue:
                input.percentValue != null ? new Prisma.Decimal(input.percentValue) : null,
              requestedAmount: requestedDecimal,
              receivedAmount: receivedDecimal,
              paymentMethod: effectivePaymentMethod ?? PaymentMethod.MANUAL,
              status: BookingPaymentStatus.COMPLETED,
              notes: input.notes ?? null,
              idempotencyKey: idempotencyKey || null,
              createdByUserId: actorUserId,
              receivedAt: new Date(),
            },
          });

          if (
            (input.reservationId || input.groupId) &&
            typeof tx.bookingPaymentAllocation?.create === "function"
          ) {
            await tx.bookingPaymentAllocation.create({
              data: {
                hotelId,
                bookingPaymentId: createdPayment.id,
                reservationId: input.reservationId ?? null,
                groupId: input.groupId ?? null,
                folioId: reservation?.stay?.folioId ?? null,
                allocatedAmount: receivedDecimal,
                allocatedByUserId: actorUserId,
              },
            });
          }

          return createdPayment;
        } catch (error: any) {
          if (idempotencyKey && error?.code === "P2002") {
            const raceExisting = await tx.bookingPayment.findFirst({
              where: { hotelId, idempotencyKey },
            });
            if (raceExisting) {
              return raceExisting;
            }
          }
          throw error;
        }
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async listBookingPayments(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    query?: {
      reservationId?: string;
      groupId?: string;
      groupCode?: string;
      page?: number;
      limit?: number;
    },
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);

    const page = Math.max(1, Number(query?.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query?.limit) || 20));
    const skip = (page - 1) * limit;

    let targetGroupId = query?.groupId;
    if (!targetGroupId && query?.groupCode) {
      const group = await this.prisma.reservationGroup.findFirst({
        where: { hotelId, groupCode: query.groupCode },
        select: { id: true },
      });
      if (group) targetGroupId = group.id;
    }

    const where: Prisma.BookingPaymentWhereInput = {
      hotelId,
      ...(query?.reservationId ? { reservationId: query.reservationId } : {}),
      ...(targetGroupId ? { groupId: targetGroupId } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.bookingPayment.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      this.prisma.bookingPayment.count({ where }),
    ]);

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    };
  }

  async listReceivables(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    query?: {
      status?: ReceivableStatus;
      debtorType?: ReceivableDebtorType;
      q?: string;
      stayId?: string;
      reservationId?: string;
      groupCode?: string;
      page?: number;
      limit?: number;
      includeCollections?: boolean;
    },
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    const scope = (await this.hotelAccessService.resolveRoomScope?.(
      actorUserId,
      activeRoleId,
      hotelId,
    )) ?? { hotel: {} as any, allowedRoomId: null, allowedRoomIds: null, mode: "HOTEL_WIDE" };

    const scopedIds = scope.allowedRoomId
      ? (scope.allowedRoomIds ?? [scope.allowedRoomId]).filter((id) => id === scope.allowedRoomId)
      : (scope.allowedRoomIds ?? null);

    const page = Math.max(1, Number(query?.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query?.limit) || 20));
    const skip = (page - 1) * limit;
    const includeCollections = query?.includeCollections !== false;

    if (scopedIds !== null && scopedIds.length === 0) {
      return {
        items: [],
        total: 0,
        page,
        limit,
        totalPages: 1,
        ...(!includeCollections
          ? { summary: { original: 0, paid: 0, outstanding: 0, openCount: 0 } }
          : {}),
      };
    }

    const where: Prisma.HotelReceivableWhereInput = {
      hotelId,
      ...(query?.stayId ? { stayId: query.stayId } : {}),
      ...(query?.status ? { status: query.status } : {}),
      ...(query?.debtorType ? { debtorType: query.debtorType } : {}),
      stay: {
        ...(scopedIds !== null ? { roomId: { in: scopedIds } } : {}),
        ...(query?.groupCode
          ? {
              reservation: {
                OR: [{ groupCode: query.groupCode }, { group: { groupCode: query.groupCode } }],
              },
            }
          : query?.reservationId
            ? { reservationId: query.reservationId }
            : {}),
      },
      ...(query?.q?.trim()
        ? {
            OR: [
              { debtorName: { contains: query.q.trim(), mode: "insensitive" } },
              { notes: { contains: query.q.trim(), mode: "insensitive" } },
              { stay: { guestDisplayName: { contains: query.q.trim(), mode: "insensitive" } } },
              { stay: { reservationCode: { contains: query.q.trim(), mode: "insensitive" } } },
              { stay: { room: { roomNumber: { contains: query.q.trim(), mode: "insensitive" } } } },
              { invoice: { invoiceNumber: { contains: query.q.trim(), mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const [rows, totals] = await Promise.all([
      this.prisma.hotelReceivable.findMany({
        where,
        include: {
          stay: {
            select: {
              id: true,
              reservationCode: true,
              guestDisplayName: true,
              status: true,
              checkedInAt: true,
              checkedOutAt: true,
              plannedCheckInAt: true,
              plannedCheckOutAt: true,
              room: { select: { id: true, roomNumber: true } },
              reservation: {
                select: {
                  id: true,
                  reservationCode: true,
                  sourceCategory: true,
                  sourcePartner: { select: { id: true, name: true, code: true } },
                },
              },
            },
          },
          folio: {
            select: { id: true, folioNumber: true, totalAmount: true },
          },
          invoice: {
            select: {
              id: true,
              invoiceNumber: true,
              totalAmount: true,
              paidAmount: true,
              balanceAmount: true,
            },
          },
          debtorPartner: {
            select: { id: true, name: true, code: true },
          },
          collections: includeCollections
            ? { where: { isVoided: false }, orderBy: { collectedAt: "desc" } }
            : false,
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take: limit,
      }),
      includeCollections
        ? this.prisma.hotelReceivable.count({ where })
        : this.prisma.hotelReceivable.groupBy({
            by: ["status"],
            where,
            _sum: { originalAmount: true, paidAmount: true, outstandingAmount: true },
            _count: { _all: true },
          }),
    ]);

    const summary =
      typeof totals === "number"
        ? undefined
        : totals.reduce(
            (current, row) => ({
              original: current.original.add(row._sum.originalAmount ?? 0),
              paid: current.paid.add(row._sum.paidAmount ?? 0),
              outstanding: current.outstanding.add(row._sum.outstandingAmount ?? 0),
              openCount:
                current.openCount +
                (row.status === ReceivableStatus.OPEN ||
                row.status === ReceivableStatus.PARTIALLY_COLLECTED
                  ? row._count._all
                  : 0),
            }),
            {
              original: new Prisma.Decimal(0),
              paid: new Prisma.Decimal(0),
              outstanding: new Prisma.Decimal(0),
              openCount: 0,
            },
          );
    const total =
      typeof totals === "number" ? totals : totals.reduce((sum, row) => sum + row._count._all, 0);

    const items = rows.map((rec) => {
      const stay = rec.stay;
      const bookingCode = stay?.reservationCode ?? stay?.reservation?.reservationCode ?? null;
      const stayDates = stay
        ? {
            checkIn: stay.checkedInAt
              ? stay.checkedInAt.toISOString()
              : stay.plannedCheckInAt
                ? stay.plannedCheckInAt.toISOString()
                : null,
            checkOut: stay.checkedOutAt
              ? stay.checkedOutAt.toISOString()
              : stay.plannedCheckOutAt
                ? stay.plannedCheckOutAt.toISOString()
                : null,
          }
        : null;

      return {
        ...rec,
        bookingCode,
        roomNumber: stay?.room?.roomNumber ?? null,
        stayDates,
        invoiceNumber: rec.invoice?.invoiceNumber ?? null,
        folioNumber: rec.folio?.folioNumber ?? null,
        debtorPartnerName: rec.debtorPartner?.name ?? null,
        collections: (rec.collections || []).map((c) => ({
          id: c.id,
          collectedAmount: Number(c.collectedAmount),
          paymentMethod: c.paymentMethod,
          destinationAccount: (c as any).destinationAccount ?? null,
          collectedAt: c.collectedAt.toISOString(),
          reference: c.reference,
          notes: c.notes,
        })),
      };
    });

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
      ...(summary
        ? {
            summary: {
              original: summary.original.toNumber(),
              paid: summary.paid.toNumber(),
              outstanding: summary.outstanding.toNumber(),
              openCount: summary.openCount,
            },
          }
        : {}),
    };
  }

  async getReceivableDetail(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    receivableId: string,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    const scope = (await this.hotelAccessService.resolveRoomScope?.(
      actorUserId,
      activeRoleId,
      hotelId,
    )) ?? { hotel: {} as any, allowedRoomId: null, mode: "HOTEL_WIDE" };

    const rec = await this.prisma.hotelReceivable.findFirst({
      where: { id: receivableId, hotelId },
      include: {
        stay: {
          select: {
            id: true,
            roomId: true,
            reservationCode: true,
            guestDisplayName: true,
            status: true,
            checkedInAt: true,
            checkedOutAt: true,
            plannedCheckInAt: true,
            plannedCheckOutAt: true,
            room: { select: { id: true, roomNumber: true } },
          },
        },
        folio: { select: { id: true, folioNumber: true, totalAmount: true } },
        invoice: {
          select: {
            id: true,
            invoiceNumber: true,
            totalAmount: true,
            paidAmount: true,
            balanceAmount: true,
          },
        },
        debtorPartner: { select: { id: true, name: true, code: true } },
        collections: {
          where: { isVoided: false },
          orderBy: { collectedAt: "desc" },
        },
      },
    });

    if (!rec) {
      throw new NotFoundException("Không tìm thấy công nợ");
    }

    const detailScopedIds = scope.allowedRoomId
      ? (scope.allowedRoomIds ?? [scope.allowedRoomId]).filter((id) => id === scope.allowedRoomId)
      : (scope.allowedRoomIds ?? null);
    if (detailScopedIds !== null || rec.stay?.roomId) {
      this.hotelAccessService.assertRoomAccess?.(scope, rec.stay?.roomId ?? null);
    }

    return {
      ...rec,
      bookingCode: rec.stay?.reservationCode ?? null,
      roomNumber: rec.stay?.room?.roomNumber ?? null,
      stayDates: {
        checkIn: (rec.stay?.checkedInAt ?? rec.stay?.plannedCheckInAt)?.toISOString() ?? null,
        checkOut: (rec.stay?.checkedOutAt ?? rec.stay?.plannedCheckOutAt)?.toISOString() ?? null,
      },
      invoiceNumber: rec.invoice?.invoiceNumber ?? null,
      folioNumber: rec.folio?.folioNumber ?? null,
      debtorPartnerName: rec.debtorPartner?.name ?? null,
      collections: rec.collections.map((collection) => ({
        ...collection,
        collectedAmount: Number(collection.collectedAmount),
      })),
    };
  }

  async transferStayToReceivable(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    stayId: string,
    input: TransferToReceivableInput,
  ) {
    const hotel = await this.hotelAccessService.assertHotelAccess(
      actorUserId,
      activeRoleId,
      hotelId,
    );

    const now = new Date();
    const createdHousekeepingTasks: HousekeepingTaskPayload[] = [];
    const result = await this.prisma.$transaction(
      async (tx) => {
        const lockedStayRows =
          typeof tx.$queryRaw === "function"
            ? await tx.$queryRaw<
                Array<{ id: string; status: string; roomId: string; reservationId: string | null }>
              >`SELECT id, status, "roomId", "reservationId" FROM "GuestStay" WHERE id = ${stayId} AND "hotelId" = ${hotelId} FOR UPDATE`
            : undefined;

        if (Array.isArray(lockedStayRows) && lockedStayRows.length === 0) {
          throw new NotFoundException("Không tìm thấy lượt lưu trú");
        }

        const stay = await tx.guestStay.findFirst({
          where: { id: stayId, hotelId },
          include: { room: true },
        });

        if (!stay) {
          throw new NotFoundException("Không tìm thấy lượt lưu trú");
        }
        if (stay.status === GuestStayStatus.CHECKED_OUT) {
          throw new ConflictException("Lượt lưu trú đã được trả phòng trước đó");
        }

        const existingReceivable = await tx.hotelReceivable?.findFirst?.({
          where: { hotelId, stayId },
        });
        if (
          existingReceivable &&
          (!existingReceivable.status ||
            existingReceivable.status === ReceivableStatus.OPEN ||
            existingReceivable.status === ReceivableStatus.PARTIALLY_COLLECTED)
        ) {
          throw new ConflictException("Lượt lưu trú này đã được chuyển công nợ trước đó");
        }

        const folio =
          (await tx.folio.findFirst({
            where: {
              hotelId,
              stayId,
              status: { in: [FolioStatus.OPEN, FolioStatus.CHECKOUT_PENDING] },
            },
            orderBy: { createdAt: "desc" },
          })) ??
          (await tx.folio.findFirst({
            where: { hotelId, stayId },
            orderBy: { createdAt: "desc" },
          }));

        if (!folio) {
          throw new NotFoundException("Không tìm thấy hóa đơn lưu trú cho lượt lưu trú này");
        }

        const invoice = await tx.invoice.findFirst({
          where: { hotelId, folioId: folio.id },
          orderBy: { createdAt: "desc" },
        });

        // Lock the financial snapshots as well as the stay; a concurrent payment or
        // charge must either precede this transfer or abort the serializable tx.
        await tx.$queryRaw`SELECT id FROM "Folio" WHERE id = ${folio.id} AND "hotelId" = ${hotelId} FOR UPDATE`;
        if (folio.status === FolioStatus.CLOSED || folio.status === FolioStatus.VOID) {
          throw new ConflictException("FOLIO_NOT_TRANSFERABLE");
        }
        if (invoice) {
          await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${invoice.id} AND "hotelId" = ${hotelId} FOR UPDATE`;
          if (invoice.voidedAt || !invoice.totalAmount.equals(folio.totalAmount)) {
            throw new ConflictException("INVOICE_FOLIO_TOTAL_MISMATCH");
          }
        }

        let outstandingDecimal = new Prisma.Decimal(invoice?.balanceAmount ?? folio.totalAmount);
        if (outstandingDecimal.lte(0)) {
          throw new BadRequestException("NO_OUTSTANDING_DEBT");
        }

        const deposits = await tx.bookingPayment.findMany({
          where: {
            hotelId,
            status: BookingPaymentStatus.COMPLETED,
            OR: [
              { allocations: { some: { hotelId, folioId: folio.id } } },
              ...(stay.reservationId
                ? [
                    { reservationId: stay.reservationId },
                    {
                      allocations: {
                        some: { hotelId, reservationId: stay.reservationId, folioId: null },
                      },
                    },
                  ]
                : []),
            ],
          },
          include: { allocations: true },
        });
        let depositCredit = new Prisma.Decimal(0);
        let invoiceDepositCredit = new Prisma.Decimal(0);
        for (const deposit of deposits) {
          let allocated = new Prisma.Decimal(0);
          for (const allocation of deposit.allocations) {
            allocated = allocated.add(allocation.allocatedAmount);
            const targetsFolio =
              allocation.hotelId === hotelId &&
              (allocation.folioId === folio.id ||
                (!allocation.folioId &&
                  stay.reservationId &&
                  allocation.reservationId === stay.reservationId));
            if (targetsFolio) {
              depositCredit = depositCredit.add(allocation.allocatedAmount);
              if (invoice && allocation.invoiceId === invoice.id) {
                invoiceDepositCredit = invoiceDepositCredit.add(allocation.allocatedAmount);
              }
            }
          }
          if (deposit.reservationId === stay.reservationId && stay.reservationId) {
            depositCredit = depositCredit.add(
              Prisma.Decimal.max(0, deposit.receivedAmount.sub(allocated)),
            );
          }
        }
        // An invoice-linked allocation is already reflected in invoice.paidAmount.
        outstandingDecimal = outstandingDecimal.sub(depositCredit.sub(invoiceDepositCredit));
        if (!invoice) {
          const payments = await tx.payment.findMany({
            where: {
              hotelId,
              folioId: folio.id,
              status: {
                in: [PaymentStatus.SUCCEEDED, PaymentStatus.REFUNDED],
              },
            },
            select: { paidAmount: true, refundedAmount: true },
          });
          for (const payment of payments) {
            outstandingDecimal = outstandingDecimal.sub(
              payment.paidAmount.sub(payment.refundedAmount),
            );
          }
        }
        if (!outstandingDecimal.isFinite() || outstandingDecimal.lte(0)) {
          throw new BadRequestException("NO_OUTSTANDING_DEBT");
        }
        if (input.amount !== undefined && !outstandingDecimal.equals(input.amount)) {
          throw new ConflictException("RECEIVABLE_AMOUNT_MISMATCH");
        }
        if (input.assigneeUserId !== undefined) {
          const assignee = await tx.user.findFirst({
            where: {
              id: input.assigneeUserId,
              status: "ACTIVE",
              hotelAssignments: { some: { hotelId, status: "ACTIVE" } },
              tenantUsers: { some: { status: "ACTIVE", tenant: { hotel: { id: hotelId } } } },
            },
            select: { id: true },
          });
          if (!assignee) {
            throw new BadRequestException("INVALID_RECEIVABLE_ASSIGNEE");
          }
        }

        if (input.debtorPartnerId) {
          const partner = await tx.bookingSourcePartner?.findFirst?.({
            where: { id: input.debtorPartnerId, hotelId },
            select: { id: true, name: true },
          });
          if (!partner) {
            throw new BadRequestException("INVALID_DEBTOR_PARTNER");
          }
        }

        const debtorName = input.debtorName?.trim() || stay.guestDisplayName || "Khách lưu trú";
        const debtorType = input.debtorType ?? ReceivableDebtorType.GUEST;

        const receivable = await tx.hotelReceivable.create({
          data: {
            hotelId,
            stayId: stay.id,
            folioId: folio.id,
            invoiceId: invoice?.id ?? null,
            debtorName,
            debtorType,
            debtorPartnerId: input.debtorPartnerId ?? null,
            assigneeUserId: input.assigneeUserId ?? null,
            originalAmount: outstandingDecimal,
            paidAmount: new Prisma.Decimal(0),
            outstandingAmount: outstandingDecimal,
            dueDate: input.dueDate ? new Date(input.dueDate) : null,
            status: ReceivableStatus.OPEN,
            notes: input.notes ?? null,
            transferredAt: now,
            transferredByUserId: actorUserId,
          },
        });

        // Đóng folio và trả phòng
        await tx.folio.update({
          where: { id: folio.id },
          data: { status: FolioStatus.CLOSED, closedAt: now },
        });

        const resolvedTiming = this.resolveInvoiceCheckoutTiming(
          invoice,
          now,
          stay.checkedInAt ?? stay.plannedCheckInAt,
        );
        const closedStay = await this.closeStayWithEvent(tx, {
          hotelId,
          stayId: stay.id,
          roomId: stay.roomId,
          checkedOutAt: resolvedTiming.checkedOutAt,
          recordedAt: now,
          hourlyCheckoutMode: resolvedTiming.hourlyCheckoutMode,
          actorUserId,
        });

        await tx.guestSession.updateMany({
          where: {
            stayId: stay.id,
            status: {
              in: [GuestSessionStatus.CREATED, GuestSessionStatus.ACTIVE, GuestSessionStatus.IDLE],
            },
          },
          data: { status: GuestSessionStatus.CLOSED, closedAt: now },
        });

        // Room QR status is preserved across checkout; GuestOS access is revoked by closing stay & sessions.
        if (stay.roomId) {
          const roomTransition = await tx.room.updateMany({
            where: {
              id: stay.roomId,
              hotelId,
              status: RoomStatus.OCCUPIED,
            },
            data: { status: RoomStatus.PROCESSING },
          });
          if (roomTransition.count === 1) {
            await this.ensureCheckoutHousekeepingTask(
              tx,
              {
                hotelId,
                roomId: stay.roomId,
                stayId: stay.id,
                actorUserId,
              },
              createdHousekeepingTasks,
            );
          }
        }

        if (typeof tx.auditLog?.create === "function") {
          await tx.auditLog.create({
            data: {
              actorId: actorUserId,
              tenantId: hotel?.tenantId ?? closedStay?.tenantId ?? hotelId,
              action: "STAY_TRANSFERRED_TO_RECEIVABLE",
              entityType: "HotelReceivable",
              entityId: receivable.id,
              metadata: {
                hotelId,
                stayId: stay.id,
                folioId: folio.id,
                invoiceId: invoice?.id ?? null,
                outstandingAmount: outstandingDecimal.toString(),
                debtorName,
                debtorType,
              },
            },
          });
        }

        // Bất biến an toàn: Tuyệt đối không ghi nhận payment hay tăng invoice.paidAmount bằng tiền mặt

        return {
          success: true,
          receivable,
          stayId: stay.id,
          folioId: folio.id,
          outstandingAmount: outstandingDecimal,
          debtorName,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    this.emitCheckoutHousekeepingTasks(createdHousekeepingTasks);
    await this.syncCheckoutAvailability(hotelId, stayId);
    try {
      const transferredStay = await this.prisma.guestStay.findFirst({
        where: { id: stayId, hotelId },
        select: { roomId: true },
      });
      await this.emitRoomStatusUpdatedAfterCheckout(hotelId, transferredStay?.roomId);
    } catch {
      // Realtime lookup must not fail a committed receivable transfer.
    }

    try {
      await this.stayConversationCloser?.publishConversationClosed?.({
        hotelId,
        stayId,
        closedAt: now.toISOString(),
      });
    } catch {
      // Ignore post-commit event publish error
    }

    return result;
  }

  async collectReceivable(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    receivableId: string,
    input: CollectReceivableInput,
  ) {
    const scope = await this.hotelAccessService.resolveRoomScope(
      actorUserId,
      activeRoleId,
      hotelId,
    );
    const requestedDate = input.collectedAt
      ? input.collectedAt.length === 10
        ? startOfPlainDate(input.collectedAt, scope.hotel.timezone)
        : new Date(input.collectedAt)
      : null;
    if (requestedDate && !Number.isFinite(requestedDate.getTime())) {
      throw new BadRequestException("Ngày thu tiền không hợp lệ");
    }
    const explicitTotal = input.collectedAmount ?? input.amount;
    if (
      input.amount !== undefined &&
      input.collectedAmount !== undefined &&
      input.amount !== input.collectedAmount
    ) {
      throw new BadRequestException("Hai giá trị số tiền thu không khớp");
    }
    const splits = input.splits?.length
      ? input.splits
      : [
          {
            method: input.paymentMethod ?? PaymentMethod.MANUAL,
            amount: explicitTotal ?? 0,
            destinationAccount: input.destinationAccount,
          },
        ];
    if (new Set(splits.map((leg) => leg.method)).size !== splits.length) {
      throw new BadRequestException("Không được trùng phương thức thanh toán khi thu nợ kết hợp");
    }
    if (splits.length > 1 && input.destinationAccount?.trim()) {
      throw new BadRequestException("Chọn tài khoản nhận riêng cho từng phương thức");
    }
    const collectionLegs = splits.map((leg) => {
      const amount = new Prisma.Decimal(leg.amount);
      if (
        !amount.isFinite() ||
        amount.lte(0) ||
        amount.decimalPlaces() > 2 ||
        amount.gt("9999999999.99")
      ) {
        throw new BadRequestException(
          "Số tiền thu nợ phải lớn hơn 0 và có tối đa hai chữ số thập phân",
        );
      }
      return {
        method: leg.method,
        amount,
        destinationAccount:
          leg.destinationAccount?.trim() ||
          (splits.length === 1 && input.destinationAccount?.trim()) ||
          null,
      };
    });
    const collectAmount = collectionLegs.reduce(
      (sum, leg) => sum.add(leg.amount),
      new Prisma.Decimal(0),
    );
    if (explicitTotal !== undefined && !collectAmount.equals(explicitTotal)) {
      throw new BadRequestException("Tổng tiền chia theo phương thức phải khớp số tiền thu nợ");
    }
    const submissionKey = input.idempotencyKey?.trim() || null;
    const reference = input.reference?.trim() || null;
    const notes = input.notes?.trim() || null;
    const requestHash = submissionKey
      ? createHash("sha256")
          .update(
            JSON.stringify({
              legs: [...collectionLegs].sort((a, b) => a.method.localeCompare(b.method)),
              collectedAt: requestedDate?.toISOString() ?? null,
              reference,
              notes,
            }),
          )
          .digest("hex")
      : null;

    // READ COMMITTED lets a waiting recorder see the first commit immediately after the row lock.
    return this.prisma.$transaction(
      async (tx) => {
        const locked = await tx.$queryRaw<
          Array<{ id: string }>
        >`SELECT id FROM "HotelReceivable" WHERE id = ${receivableId} AND "hotelId" = ${hotelId} FOR UPDATE`;
        if (!locked.length) throw new NotFoundException("Không tìm thấy công nợ");
        const receivable = await tx.hotelReceivable.findFirst({
          where: { id: receivableId, hotelId },
          include: { stay: { select: { roomId: true } } },
        });
        if (!receivable) throw new NotFoundException("Không tìm thấy công nợ");
        this.hotelAccessService.assertRoomAccess(scope, receivable.stay?.roomId);

        if (submissionKey) {
          const existing = await tx.receivableCollection.findMany({
            where: { hotelId, receivableId, submissionKey },
            orderBy: { legIndex: "asc" },
          });
          if (existing.length) {
            if (
              existing.length !== collectionLegs.length ||
              existing.some((leg) => leg.requestHash !== requestHash)
            ) {
              throw new ConflictException("CONCURRENT_SUBMISSION_CONFLICT");
            }
            return { receivable, collection: existing[0], collections: existing };
          }
          // Older rows stored the client key in reference only when no separate business reference was sent.
          const legacy = await tx.receivableCollection.findMany({
            where: {
              hotelId,
              receivableId,
              submissionKey: null,
              reference: reference ?? submissionKey,
            },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          });
          if (legacy.length) {
            const exact =
              !reference &&
              legacy.length === collectionLegs.length &&
              collectionLegs.every((leg) =>
                legacy.some(
                  (row) =>
                    row.paymentMethod === leg.method &&
                    row.collectedAmount.equals(leg.amount) &&
                    row.destinationAccount === leg.destinationAccount &&
                    row.notes === notes &&
                    (!requestedDate || row.collectedAt.getTime() === requestedDate.getTime()),
                ),
              );
            if (!exact)
              throw new ConflictException(
                "Mã tham chiếu trùng phiếu thu cũ. Vui lòng đối chiếu chứng từ trước khi lập phiếu.",
              );
            return { receivable, collection: legacy[0], collections: legacy };
          }
        }

        if (receivable.status === ReceivableStatus.SETTLED) {
          throw new BadRequestException("Công nợ đã được tất toán (SETTLED)");
        }
        if (receivable.status === ReceivableStatus.WRITTEN_OFF) {
          throw new BadRequestException("Công nợ đã bị xóa sổ (WRITTEN_OFF)");
        }

        const currentOutstanding = new Prisma.Decimal(receivable.outstandingAmount);
        const currentPaid = new Prisma.Decimal(
          receivable.paidAmount ??
            (receivable.originalAmount
              ? new Prisma.Decimal(receivable.originalAmount).sub(currentOutstanding)
              : 0),
        );

        if (collectAmount.gt(currentOutstanding)) {
          throw new BadRequestException("Số tiền thu nợ vượt quá số tiền nợ còn lại");
        }

        const newOutstanding = currentOutstanding.sub(collectAmount);
        const newPaidAmount = currentPaid.add(collectAmount);
        const newStatus = newOutstanding.equals(0)
          ? ReceivableStatus.SETTLED
          : ReceivableStatus.PARTIALLY_COLLECTED;

        const collectedAt = requestedDate ?? new Date();
        const createdCollections: Array<
          Awaited<ReturnType<typeof tx.receivableCollection.create>>
        > = [];
        for (const [legIndex, leg] of collectionLegs.entries()) {
          const created = await tx.receivableCollection.create({
            data: {
              hotelId,
              receivableId: receivable.id,
              collectedAmount: leg.amount,
              paymentMethod: leg.method,
              destinationAccount: leg.destinationAccount,
              submissionKey,
              legIndex: submissionKey ? legIndex : null,
              requestHash,
              reference,
              notes,
              collectedByUserId: actorUserId,
              collectedAt,
            },
          });
          createdCollections.push(created);
        }
        const collection = createdCollections[0];

        const updatedReceivable = await tx.hotelReceivable.update({
          where: { id: receivable.id },
          data: {
            paidAmount: newPaidAmount,
            outstandingAmount: newOutstanding,
            status: newStatus,
            updatedAt: new Date(),
          },
          include: {
            collections: {
              orderBy: { collectedAt: "desc" },
            },
          },
        });

        if ((tx as any).auditLog?.create) {
          await (tx as any).auditLog.create({
            data: {
              actorId: actorUserId,
              tenantId: scope.hotel.tenantId,
              action: "HOTEL_RECEIVABLE_COLLECTED",
              entityType: "HotelReceivable",
              entityId: receivable.id,
              metadata: {
                hotelId,
                receivableId: receivable.id,
                collectionId: collection.id,
                ...(createdCollections.length > 1
                  ? {
                      collectionIds: createdCollections.map((item) => item.id),
                      splits: collectionLegs.map((leg) => ({
                        method: leg.method,
                        amount: leg.amount.toString(),
                      })),
                    }
                  : {}),
                collectedAmount: collectAmount.toString(),
                paidAmount: newPaidAmount.toString(),
                outstandingAmount: newOutstanding.toString(),
                status: newStatus,
              },
            },
          });
        }

        return {
          receivable: updatedReceivable,
          collection,
          collections: createdCollections,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
}
