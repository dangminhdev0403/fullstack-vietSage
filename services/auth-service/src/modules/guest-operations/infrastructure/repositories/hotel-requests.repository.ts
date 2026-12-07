import { BadRequestException, ConflictException, Injectable } from "@nestjs/common";
import {
  DomainEventStatus,
  FolioItemSourceType,
  FolioItemType,
  FolioStatus,
  GuestRequestActorType,
  GuestRequestPriority,
  GuestRequestStatus,
  GuestStayStatus,
  HotelStaffAssignmentStatus,
  Prisma,
  TenantUserStatus,
  UserStatus,
} from "@prisma/client";
import { PrismaService } from "../../../../prisma/prisma.service";
import { getDayBounds, toYmd, VIETNAM_TIME_ZONE } from "../../../../common/time/vietnam-temporal";
import { requestDetailInclude, requestListInclude } from "./guest-request-repository.types";
import type { ListStaffRequestsQueryInput } from "../../domain/schemas/requests.schema";

function requestOrder(
  field: NonNullable<ListStaffRequestsQueryInput["sortBy"]>,
  direction: Prisma.SortOrder,
): Prisma.GuestRequestOrderByWithRelationInput[] {
  switch (field) {
    case "room":
      return [{ room: { roomNumber: direction } }];
    case "guest":
      return [{ stay: { guestDisplayName: direction } }];
    case "service":
      return [{ serviceItem: { name: direction } }, { title: direction }];
    case "priority":
      return [{ priority: direction === "asc" ? "desc" : "asc" }];
    case "status":
      return [{ status: direction }];
    case "created":
      return [{ createdAt: direction }];
  }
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
@Injectable()
export class HotelRequestsRepository {
  constructor(private readonly prisma: PrismaService) {}
  async listRequests(
    where: Prisma.GuestRequestWhereInput,
    skip: number,
    take: number,
    sort?: Pick<ListStaffRequestsQueryInput, "sortBy" | "sortDirection">,
  ) {
    const orderBy: Prisma.GuestRequestOrderByWithRelationInput[] = sort?.sortBy
      ? [...requestOrder(sort.sortBy, sort.sortDirection ?? "asc"), { id: "asc" }]
      : [{ status: "asc" }, { priority: "desc" }, { createdAt: "asc" }, { id: "asc" }];
    const [total, rows] = await Promise.all([
      this.prisma.guestRequest.count({ where }),
      this.prisma.guestRequest.findMany({
        where,
        include: requestListInclude,
        orderBy,
        skip,
        take,
      }),
    ]);
    return [total, rows] as const;
  }

  async countRequests(where: Prisma.GuestRequestWhereInput) {
    return this.prisma.guestRequest.count({ where });
  }

  async summarizeRequests(where: Prisma.GuestRequestWhereInput) {
    const [total, statuses] = await Promise.all([
      this.prisma.guestRequest.count({ where }),
      this.prisma.guestRequest.groupBy({
        by: ["status"],
        where,
        _count: { _all: true },
      }),
    ]);
    return { total, statuses };
  }

  async summarizeOperationalRequests(where: Prisma.GuestRequestWhereInput) {
    const today = getDayBounds(toYmd(new Date(), VIETNAM_TIME_ZONE), VIETNAM_TIME_ZONE).start;
    const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);

    const activeStatuses = [GuestRequestStatus.PENDING, GuestRequestStatus.ACKNOWLEDGED];

    const [pending, urgent, unassigned, completedToday] = await Promise.all([
      this.prisma.guestRequest.count({
        where: { ...where, status: { in: activeStatuses } },
      }),
      this.prisma.guestRequest.count({
        where: {
          ...where,
          status: { in: activeStatuses },
          priority: GuestRequestPriority.URGENT,
        },
      }),
      this.prisma.guestRequest.count({
        where: { ...where, status: { in: activeStatuses }, assignedToUserId: null },
      }),
      this.prisma.guestRequest.count({
        where: {
          ...where,
          status: GuestRequestStatus.COMPLETED,
          completedAt: { gte: today, lt: tomorrow },
        },
      }),
    ]);
    return { pending, urgent, unassigned, completedToday };
  }

  async findRequestInHotel(hotelId: string, requestId: string) {
    return this.prisma.guestRequest.findFirst({ where: { id: requestId, hotelId } });
  }

  async findRequestDetailInHotel(hotelId: string, requestId: string) {
    return this.prisma.guestRequest.findFirst({
      where: { id: requestId, hotelId },
      include: requestDetailInclude,
    });
  }

  async findAssignableStaffInTenant(userId: string, tenantId: string, hotelId: string) {
    return this.prisma.user.findFirst({
      where: {
        id: userId,
        status: UserStatus.ACTIVE,
        tenantUsers: { some: { tenantId, status: TenantUserStatus.ACTIVE } },
        hotelAssignments: { some: { hotelId, status: HotelStaffAssignmentStatus.ACTIVE } },
      },
      select: { id: true },
    });
  }

  async updateRequestStatus(input: {
    hotelId: string;
    requestId: string;
    actorUserId: string;
    expectedStatus: GuestRequestStatus;
    status: GuestRequestStatus;
    note?: string;
    assignedToUserId?: string | null;
    priority?: Prisma.GuestRequestUpdateInput["priority"];
    tenantId: string;
  }) {
    return this.prisma.$transaction(
      async (tx) => {
        const existing = await tx.guestRequest.findFirstOrThrow({
          where: { id: input.requestId, hotelId: input.hotelId },
        });

        if (existing.status !== input.expectedStatus) {
          throw new ConflictException("Guest request status changed concurrently");
        }

        let billingFolioItemId: string | undefined;
        const completedAt = input.status === GuestRequestStatus.COMPLETED ? new Date() : undefined;

        if (input.status === GuestRequestStatus.COMPLETED) {
          const folioItem = await this.createServiceFolioItemFromGuestRequest(tx, {
            request: existing as any,
            hotelId: input.hotelId,
            requestId: input.requestId,
            actorUserId: input.actorUserId,
            completedAt: completedAt ?? new Date(),
          });
          billingFolioItemId = folioItem.id;
        }

        const data: Prisma.GuestRequestUncheckedUpdateInput = {
          status: input.status,
          assignedToUserId: input.assignedToUserId,
          priority: input.priority,
          completedAt,
          cancelledAt: input.status === GuestRequestStatus.CANCELLED ? new Date() : undefined,
          billingPostStatus: input.status === GuestRequestStatus.COMPLETED ? "POSTED" : undefined,
          billingPostedAt: input.status === GuestRequestStatus.COMPLETED ? new Date() : undefined,
          billingFolioItemId,
        };
        const updated = await tx.guestRequest.update({
          where: { id: input.requestId },
          data,
          include: requestDetailInclude,
        });

        await tx.guestRequestEvent.create({
          data: {
            requestId: input.requestId,
            hotelId: input.hotelId,
            actorType: GuestRequestActorType.STAFF,
            actorUserId: input.actorUserId,
            eventType: "REQUEST_UPDATED",
            fromStatus: existing.status,
            toStatus: updated.status,
            note: input.note,
            visibility: "GUEST",
          },
        });

        await this.createDomainEvent(tx, {
          eventType: "REQUEST_UPDATED",
          aggregateType: "GuestRequest",
          aggregateId: updated.id,
          hotelId: input.hotelId,
          tenantId: input.tenantId,
          payload: { requestId: updated.id, fromStatus: existing.status, toStatus: updated.status },
        });

        return updated;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async updateRequestAssignment(input: {
    hotelId: string;
    requestId: string;
    actorUserId: string;
    assignedToUserId?: string | null;
    priority?: Prisma.GuestRequestUpdateInput["priority"];
    note?: string;
    tenantId: string;
  }) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.guestRequest.findFirstOrThrow({
        where: { id: input.requestId, hotelId: input.hotelId },
      });

      const data: Prisma.GuestRequestUncheckedUpdateInput = {};
      if (input.assignedToUserId !== undefined) {
        data.assignedToUserId = input.assignedToUserId;
      }
      if (input.priority !== undefined) {
        data.priority = input.priority;
      }

      const updated = await tx.guestRequest.update({
        where: { id: input.requestId },
        data,
        include: requestDetailInclude,
      });

      const toAssignedToUserId =
        input.assignedToUserId !== undefined ? input.assignedToUserId : existing.assignedToUserId;
      const toPriority = input.priority !== undefined ? input.priority : existing.priority;

      await tx.guestRequestEvent.create({
        data: {
          requestId: input.requestId,
          hotelId: input.hotelId,
          actorType: GuestRequestActorType.STAFF,
          actorUserId: input.actorUserId,
          eventType: "REQUEST_ASSIGNMENT_UPDATED",
          note: input.note,
          visibility: "INTERNAL",
          metadata: {
            fromAssignedToUserId: existing.assignedToUserId,
            toAssignedToUserId,
            fromPriority: existing.priority,
            toPriority,
          },
        },
      });

      await this.createDomainEvent(tx, {
        eventType: "REQUEST_ASSIGNMENT_UPDATED",
        aggregateType: "GuestRequest",
        aggregateId: updated.id,
        hotelId: input.hotelId,
        tenantId: input.tenantId,
        payload: {
          requestId: updated.id,
          fromAssignedToUserId: existing.assignedToUserId,
          toAssignedToUserId,
          fromPriority: existing.priority,
          toPriority,
        },
      });

      return updated;
    });
  }

  async createRequestEvent(input: {
    hotelId: string;
    requestId: string;
    actorUserId: string;
    note: string;
    metadata?: Prisma.InputJsonValue;
    visibility: "GUEST" | "INTERNAL";
    tenantId: string;
  }) {
    return this.prisma.$transaction(async (tx) => {
      const event = await tx.guestRequestEvent.create({
        data: {
          requestId: input.requestId,
          hotelId: input.hotelId,
          actorType: GuestRequestActorType.STAFF,
          actorUserId: input.actorUserId,
          eventType: "REQUEST_NOTE_ADDED",
          note: input.note,
          visibility: input.visibility,
          metadata: input.metadata,
        },
      });

      await this.createDomainEvent(tx, {
        eventType: "REQUEST_NOTE_ADDED",
        aggregateType: "GuestRequest",
        aggregateId: input.requestId,
        hotelId: input.hotelId,
        tenantId: input.tenantId,
        payload: { requestId: input.requestId, eventId: event.id },
      });

      return event;
    });
  }

  private async findExistingFolioItemByGuestRequest(
    tx: Prisma.TransactionClient,
    requestId: string,
  ) {
    return tx.folioItem.findUnique({
      where: { guestRequestId: requestId },
      select: { id: true, folioId: true },
    });
  }

  private async createServiceFolioItemFromGuestRequest(
    tx: Prisma.TransactionClient,
    input: {
      hotelId: string;
      requestId: string;
      actorUserId: string;
      completedAt: Date;
      request?: any;
    },
  ) {
    const existingFolioItem = await this.findExistingFolioItemByGuestRequest(tx, input.requestId);

    if (existingFolioItem) {
      await this.recalculateFolioTotals(tx, existingFolioItem.folioId);
      return existingFolioItem;
    }

    const request =
      input.request?.stay && input.request?.serviceItem !== undefined
        ? input.request
        : await tx.guestRequest.findFirstOrThrow({
            where: { id: input.requestId, hotelId: input.hotelId },
            include: {
              stay: { select: { id: true, status: true } },
              serviceItem: {
                include: {
                  category: {
                    select: {
                      id: true,
                      name: true,
                      defaultPrice: true,
                      currency: true,
                    },
                  },
                },
              },
            },
          });

    if (request.stay.status !== GuestStayStatus.ACTIVE) {
      throw new ConflictException("Không thể ghi nhận phí dịch vụ cho lượt lưu trú chưa hoạt động");
    }

    if (!request.serviceItem) {
      throw new BadRequestException("Yêu cầu không có dịch vụ để ghi nhận tính phí");
    }

    const folio = await tx.folio.findFirst({
      where: { hotelId: input.hotelId, stayId: request.stayId, status: FolioStatus.OPEN },
      select: { id: true, currency: true },
    });

    if (!folio) {
      throw new ConflictException("Không tìm thấy hóa đơn lưu trú đang mở cho lượt lưu trú");
    }

    const priceSnapshot = extractBillingPriceSnapshot(request.metadata);
    if (!priceSnapshot) {
      throw new BadRequestException("Guest request is missing a valid billing price snapshot");
    }

    if (priceSnapshot.currency !== folio.currency) {
      throw new ConflictException("Đơn vị tiền tệ của dịch vụ không khớp với hóa đơn lưu trú");
    }

    const unitPrice = priceSnapshot.unitPrice;
    const quantity = Math.max(request.quantity ?? 1, 1);
    const subtotal = unitPrice.mul(quantity);
    const zero = new Prisma.Decimal(0);

    const isExt =
      Boolean(
        request.serviceItem.category.name &&
        /massage|spa|đối tác|bên ngoài|marketplace|external/i.test(
          request.serviceItem.category.name,
        ),
      ) ||
      Boolean(
        request.serviceItem.name &&
        /massage|spa|đối tác|bên ngoài|marketplace|external/i.test(request.serviceItem.name),
      ) ||
      Boolean(
        request.title && /massage|spa|đối tác|bên ngoài|marketplace|external/i.test(request.title),
      );

    const folioItem = await tx.folioItem.create({
      data: {
        hotelId: input.hotelId,
        folioId: folio.id,
        stayId: request.stayId,
        itemType: FolioItemType.SERVICE,
        sourceType: FolioItemSourceType.GUEST_REQUEST,
        sourceId: request.id,
        roomId: request.roomId,
        serviceItemId: request.serviceItemId,
        guestRequestId: request.id,
        codeSnapshot: request.serviceItem.id,
        nameSnapshot: request.serviceItem.name,
        descriptionSnapshot: request.description ?? request.title,
        quantity,
        unitPriceSnapshot: unitPrice,
        taxRateSnapshot: zero,
        taxAmountSnapshot: zero,
        discountAmountSnapshot: zero,
        subtotalSnapshot: subtotal,
        totalSnapshot: subtotal,
        currency: folio.currency,
        billingSourceSnapshot: {
          guestRequestId: request.id,
          serviceItemId: request.serviceItem.id,
          serviceName: request.serviceItem.name,
          categoryId: request.serviceItem.category.id,
          categoryName: request.serviceItem.category.name,
          serviceSource: isExt ? "EXTERNAL" : "HOTEL",
          partnerName: isExt ? "Đối tác dịch vụ" : undefined,
          priceSource:
            request.serviceItem.priceOverride !== null &&
            request.serviceItem.priceOverride !== undefined
              ? "SERVICE_OVERRIDE"
              : "CATEGORY_DEFAULT",
          originalUnitPrice: unitPrice.toString(),
          quantity,
        },
        serviceCompletedAt: input.completedAt,
        postedAt: input.completedAt,
        postedByUserId: input.actorUserId,
      },
      select: { id: true, folioId: true },
    });

    await this.recalculateFolioTotals(tx, folio.id);
    return folioItem;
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

  private async createDomainEvent(
    tx: Prisma.TransactionClient,
    input: {
      eventType: string;
      aggregateType: string;
      aggregateId: string;
      hotelId?: string;
      tenantId?: string;
      payload: Prisma.InputJsonValue;
    },
  ) {
    return tx.domainEvent.create({
      data: {
        ...input,
        status: DomainEventStatus.PENDING,
      },
    });
  }
}
