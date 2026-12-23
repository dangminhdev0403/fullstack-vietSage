import { Cron } from "@nestjs/schedule";
import {
  listBackups,
  resetTransaction,
  restoreBackup,
  saveResetBackup,
} from "./hotel-reset-backup";
import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import {
  HotelStatus,
  HotelFeatureStatus,
  HotelStaffAssignmentStatus,
  Prisma,
  RoleStatus,
  RoomStatus,
  TenantUserStatus,
  UserRoleStatus,
} from "@prisma/client";
import { PrismaService } from "../../../../prisma/prisma.service";
import { AppLogger } from "../../../../common/logging/app-logger.service";
import { RequestRealtimeEmitter } from "../../../../request-realtime.emitter";
import { hotelDetailInclude } from "./hotel-repository.types";

@Injectable()
export class HotelCoreRepository {
  private readonly logger = new AppLogger();

  constructor(private readonly prisma: PrismaService) {}
  async findHousekeepingAssignment(userId: string, hotelId: string) {
    return this.prisma.hotelStaffAssignment.findFirst({
      where: { userId, hotelId, status: HotelStaffAssignmentStatus.ACTIVE },
      select: { housekeepingScope: true },
    });
  }

  async findHousekeepingScopeRooms(
    hotelId: string,
    scope: { mode: string; floors: string[]; roomIds: string[] },
  ) {
    return this.prisma.room.findMany({
      where: {
        hotelId,
        ...(scope.mode === "FLOORS"
          ? { floor: { in: scope.floors } }
          : { id: { in: scope.roomIds } }),
      },
      select: { id: true },
    });
  }
  async findActorById(userId: string, activeRoleId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        userRoles: {
          where: {
            roleId: activeRoleId,
            status: UserRoleStatus.ACTIVE,
            role: { status: RoleStatus.ACTIVE },
          },
          select: {
            role: {
              select: {
                id: true,
                code: true,
                baseRoleId: true,
                baseRole: {
                  select: { code: true },
                },
                rolePermissions: {
                  select: {
                    permission: {
                      select: { path: true },
                    },
                  },
                },
              },
            },
          },
        },
        tenantUsers: {
          where: { status: TenantUserStatus.ACTIVE },
          select: { tenantId: true },
        },
        hotelAssignments: {
          where: {
            status: HotelStaffAssignmentStatus.ACTIVE,
            hotel: { status: HotelStatus.ACTIVE },
          },
          select: { hotelId: true, hasHotelWideRoomScope: true },
        },
      },
    });
  }

  async findTenantById(tenantId: string) {
    return this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } });
  }

  async findHotelByTenantId(tenantId: string) {
    return this.prisma.hotel.findFirst({ where: { tenantId }, select: { id: true, name: true } });
  }

  async createHotel(data: Prisma.HotelCreateInput) {
    return this.prisma.hotel.create({ data, include: hotelDetailInclude });
  }

  async listHotels(where: Prisma.HotelWhereInput, skip: number, take: number) {
    return this.prisma.$transaction(async (tx) => {
      const total = await tx.hotel.count({ where });
      const rows = await tx.hotel.findMany({
        where,
        include: hotelDetailInclude,
        orderBy: [{ createdAt: "desc" }],
        skip,
        take,
      });

      return [total, rows] as const;
    });
  }

  async findHotelById(hotelId: string) {
    return this.prisma.hotel.findUnique({
      where: { id: hotelId },
      include: hotelDetailInclude,
    });
  }

  async findHotelByGoogleSheetId(googleSheetId: string) {
    return this.prisma.hotel.findUnique({
      where: { googleSheetId },
      select: { id: true, name: true },
    });
  }

  async findHotelByIdAndTenantIds(hotelId: string, tenantIds: string[]) {
    return this.prisma.hotel.findFirst({
      where: { id: hotelId, tenantId: { in: tenantIds } },
      include: hotelDetailInclude,
    });
  }

  async updateHotel(hotelId: string, data: Prisma.HotelUpdateInput) {
    const hotel = await this.updateHotelScoped(hotelId, undefined, data);
    if (!hotel) throw new NotFoundException("Không tìm thấy khách sạn");
    return hotel;
  }

  async updateHotelScoped(
    hotelId: string,
    tenantIds: string[] | undefined,
    data: Prisma.HotelUpdateInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Hotel" WHERE id = ${hotelId} FOR UPDATE`;
      const hotel = await tx.hotel.findFirst({
        where: { id: hotelId, ...(tenantIds ? { tenantId: { in: tenantIds } } : {}) },
        select: { id: true, brandSettings: true },
      });
      if (!hotel) return null;

      let brandSettings = data.brandSettings;
      if (brandSettings !== undefined) {
        const current = hotel.brandSettings;
        const settings: Prisma.InputJsonObject =
          brandSettings &&
          typeof brandSettings === "object" &&
          brandSettings !== Prisma.JsonNull &&
          brandSettings !== Prisma.DbNull &&
          !Array.isArray(brandSettings)
            ? Object.fromEntries(Object.entries(brandSettings))
            : {};
        const metadata =
          current && typeof current === "object" && !Array.isArray(current) ? current : {};
        const sanitized = { ...settings };
        delete sanitized.operationalResetCount;
        delete sanitized.lastOperationalResetAt;
        for (const key of ["operationalResetCount", "lastOperationalResetAt"]) {
          if (Object.prototype.hasOwnProperty.call(metadata, key)) sanitized[key] = metadata[key];
        }
        brandSettings =
          Object.keys(sanitized).length ||
          (data.brandSettings !== Prisma.JsonNull && data.brandSettings !== Prisma.DbNull)
            ? sanitized
            : Prisma.JsonNull;
      }
      return tx.hotel.update({
        where: { id: hotel.id },
        data: { ...data, brandSettings },
        include: hotelDetailInclude,
      });
    });
  }

  async findRoomStaffAssignment(userId: string, hotelId: string) {
    return this.prisma.hotelRoomStaffAssignment.findFirst({
      where: { userId, hotelId },
      select: { id: true, roomId: true, hotelId: true, userId: true },
    });
  }

  async findRoomById(roomId: string) {
    return this.prisma.room.findUnique({
      where: { id: roomId },
      select: { id: true, hotelId: true, roomNumber: true },
    });
  }

  listResetBackups(hotelId: string) {
    return listBackups(this.prisma, hotelId);
  }

  async restoreResetBackup(hotelId: string, id: string, actorUserId: string) {
    const rooms = await this.prisma.$transaction(
      (tx) => restoreBackup(tx, hotelId, id, actorUserId),
      resetTransaction,
    );
    await this.emitResetRooms(
      hotelId,
      rooms.map((room) => ({ id: room.id, status: RoomStatus.AVAILABLE })),
    );
    return { id };
  }

  async deleteResetBackup(hotelId: string, id: string, _actorUserId: string) {
    const deleted = await this.prisma.$executeRaw`
      DELETE FROM "HotelResetBackup" b USING "Hotel" h
      WHERE b.id = ${id} AND b."hotelId" = ${hotelId} AND h.id = b."hotelId" AND h."tenantId" = b."tenantId"`;
    if (!deleted) throw new NotFoundException("Không tìm thấy bản sao.");
    return { id };
  }

  @Cron("0 * * * * *", { waitForCompletion: true })
  async purgeExpiredResetBackups() {
    await this.prisma.$executeRaw`DELETE FROM "HotelResetBackup" WHERE "expiresAt" <= now()`;
  }

  async resetHotelOperationalData(
    hotelId: string,
    options: { actorUserId?: string; unlimited?: boolean; tenantIds?: string[] } = {},
  ): Promise<{ operationalResetCount: number; remainingResets: number }> {
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Hotel" WHERE id = ${hotelId} FOR UPDATE`;
      const currentHotel = await tx.hotel.findFirst({
        where: {
          id: hotelId,
          ...(options.tenantIds ? { tenantId: { in: options.tenantIds } } : {}),
        },
        select: { brandSettings: true },
      });
      if (!currentHotel) throw new NotFoundException("Khách sạn không tồn tại");
      const currentSettings =
        currentHotel.brandSettings &&
        typeof currentHotel.brandSettings === "object" &&
        !Array.isArray(currentHotel.brandSettings)
          ? currentHotel.brandSettings
          : {};
      const currentCount =
        typeof currentSettings.operationalResetCount === "number"
          ? currentSettings.operationalResetCount
          : 0;

      await tx.$queryRaw`SELECT id FROM "Room" WHERE "hotelId" = ${hotelId} FOR UPDATE`;
      await saveResetBackup(tx, hotelId, options.actorUserId ?? "system");

      // 1. Delete Marketplace Revenue, Settlements, Vouchers, Carts, Conversations, and Orders
      await tx.marketplaceRevenueEntry.deleteMany({ where: { hotelId } });
      await tx.serviceVoucher.deleteMany({ where: { hotelId } });
      await tx.marketplaceSettlement.deleteMany({ where: { hotelId } });
      await tx.guestCart.deleteMany({ where: { hotelId } });
      await tx.marketplaceConversation.deleteMany({ where: { hotelId } });
      await tx.marketplaceOrder.deleteMany({ where: { hotelId } });

      // 2. Delete Receivables, Revenue Ledger, and Expense Ledger (Sổ doanh thu, Công nợ, Chi phí về 0)
      await tx.receivableCollection.deleteMany({ where: { hotelId } });
      await tx.hotelReceivable.deleteMany({ where: { hotelId } });
      await tx.hotelRevenueCollection.deleteMany({ where: { hotelId } });
      await tx.hotelRevenueEntry.deleteMany({ where: { hotelId } });
      await tx.hotelRevenueNote.deleteMany({ where: { hotelId } });
      await tx.hotelRevenueDebtCarryover.deleteMany({ where: { hotelId } });
      await tx.hotelExpensePayment.deleteMany({ where: { hotelId } });
      await tx.hotelExpense.deleteMany({ where: { hotelId } });

      // 3. Delete Inventory Ledger transactions and opening balances (Sổ xuất nhập kho về 0)
      // BẢO TOÀN NGUYÊN VẸN: Giữ nguyên danh mục nhóm hàng (HotelInventoryCategory) và mặt hàng (HotelInventoryItem)!
      await tx.hotelInventoryTransaction.deleteMany({ where: { hotelId } });
      await tx.hotelInventoryOpeningBalance.deleteMany({ where: { hotelId } });

      // 4. Delete Booking Payments, Allocations, Invoices, Payments, Folios, and FolioItems
      await tx.bookingPaymentAllocation.deleteMany({ where: { hotelId } });
      await tx.bookingPayment.deleteMany({ where: { hotelId } });
      await tx.paymentTransaction.deleteMany({ where: { hotelId } });
      await tx.payment.deleteMany({ where: { hotelId } });
      await tx.invoice.deleteMany({ where: { hotelId } });
      await tx.folioItem.deleteMany({ where: { hotelId } });
      await tx.folio.deleteMany({ where: { hotelId } });

      // 5. Delete Guest Request Notifications, Events, Requests, Messages, Housekeeping, and Camera Events
      // BẢO TOÀN NGUYÊN VẸN: Giữ nguyên cấu hình camera (HotelCamera, HotelCameraRoomAssignment)!
      await tx.guestRequestNotification.deleteMany({
        where: { guestRequest: { hotelId } },
      });
      await tx.guestRequestEvent.deleteMany({ where: { hotelId } });
      await tx.guestRequest.deleteMany({ where: { hotelId } });
      await tx.guestMessage.deleteMany({ where: { hotelId } });
      await tx.guestMessageThread.deleteMany({ where: { hotelId } });
      await tx.housekeepingNotification.deleteMany({ where: { hotelId } });
      await tx.housekeepingTaskHistory.deleteMany({
        where: { task: { hotelId } },
      });
      await tx.housekeepingTask.deleteMany({ where: { hotelId } });
      await tx.cameraEvent.deleteMany({ where: { hotelId } });

      // 6. Delete BCA / KBTT operational queues, declarations, audit logs, and auto submit runs
      // Must delete BcaSubmissionQueue before GuestStayOccupant / GuestStay (onDelete: Restrict).
      // BẢO TOÀN NGUYÊN VẸN: Giữ nguyên cấu hình kết nối BCA/KBTT (KbttHotelConnection, BcaSubmissionConfig, BcaCccdException)!
      await tx.bcaSubmissionAuditLog.deleteMany({ where: { hotelId } });
      await tx.bcaSubmissionQueue.deleteMany({ where: { hotelId } });
      await tx.kbttStayOperation.deleteMany({ where: { hotelId } });
      await tx.kbttGuestDeclaration.deleteMany({ where: { hotelId } });
      await tx.kbttAutoSubmitRun.deleteMany({ where: { hotelId } });

      // 7. Delete Local Partner interactions and bookings
      await tx.localPartnerInteractionLog.deleteMany({ where: { hotelId } });
      await tx.localPartnerBookingRequest.deleteMany({ where: { hotelId } });

      // 8. Delete Emergency Notifications, Timelines, Incidents, Call Events, and Location Contexts
      // BẢO TOÀN NGUYÊN VẸN: Giữ nguyên cấu hình vị trí khẩn cấp (EmergencyLocation) và trạm sinh trắc học đã ghép nối (BiometricWorkstation, BiometricWorkstationPairing)!
      await tx.emergencyNotification.deleteMany({
        where: {
          OR: [{ incident: { hotelId } }, { callEvent: { hotelId } }],
        },
      });
      await tx.emergencyIncidentTimeline.deleteMany({
        where: { incident: { hotelId } },
      });
      await tx.emergencyCallEvent.deleteMany({ where: { hotelId } });
      await tx.emergencyIncident.deleteMany({ where: { hotelId } });
      await tx.guestLocationContext.deleteMany({ where: { hotelId } });

      // 9. Delete Domain Events queued for this hotel
      await tx.kbttStayEventReceipt.deleteMany({ where: { event: { hotelId } } });
      await tx.domainEvent.deleteMany({ where: { hotelId } });

      // 10. Delete Guest Sessions, Stays, Occupants, Reservations, Groups, and Room Blocks
      // BẢO TOÀN NGUYÊN VẸN: Giữ nguyên đối tác nguồn đặt phòng (BookingSourcePartner) và mẫu xác nhận (HotelConfirmationTemplate)!
      await tx.guestSession.deleteMany({ where: { hotelId } });
      await tx.guestStayOccupant.deleteMany({ where: { hotelId } });
      await tx.guestStay.deleteMany({ where: { hotelId } });
      await tx.reservationChargeLine.deleteMany({ where: { hotelId } });
      await tx.reservation.deleteMany({ where: { hotelId } });
      await tx.reservationGroup.deleteMany({ where: { hotelId } });
      await tx.roomBlock.deleteMany({ where: { hotelId } });

      // 11. Clear Channel Manager / BookingVietSage operational sync state & booking mappings
      // BẢO TOÀN NGUYÊN VẸN: Giữ nguyên ChannelConnection, ChannelRoomMapping, ChannelDailyRestriction,
      // và toàn bộ ChannexMapping cấu hình (property, room_type, rate_plan)!
      await tx.channelDailyAvailability.deleteMany({ where: { hotelId } });
      await tx.channelSyncLog.deleteMany({ where: { hotelId } });
      await tx.channexMapping.deleteMany({ where: { hotelId, kind: "booking" } });

      // 12. Clear Platform Billing daily summaries / usages
      // Note: PlatformBillableDay is an immutable ledger table protected by the DB trigger
      // "PlatformBillableDay_immutable" (reject_platform_billing_immutable_mutation), so it must not be deleted.
      await tx.platformBillingDailySummary.deleteMany({ where: { hotelId } });
      await tx.platformUsage.deleteMany({ where: { hotelId } });

      // 13. Reset all Rooms to AVAILABLE status (keeping rooms, room types, and QR codes intact!)
      // BẢO TOÀN NGUYÊN VẸN: Không xoá phòng, không xoá hạng phòng, không xoá QR Code, không đổi cấu hình phòng!
      // BẢO TOÀN NGUYÊN VẸN: Tuyệt đối không xoá tài khoản nhân viên, không xoá cấu hình phân công nhân viên!
      const changedRooms = await tx.room.findMany({
        where: { hotelId, status: { not: RoomStatus.AVAILABLE } },
        select: { id: true, status: true },
      });
      await tx.room.updateMany({
        where: { hotelId },
        data: { status: RoomStatus.AVAILABLE },
      });

      // Increment only after all destructive work succeeds, under the same row lock.
      const nextCount = currentCount + 1;

      const updatedSettings = {
        ...currentSettings,
        operationalResetCount: nextCount,
        lastOperationalResetAt: new Date().toISOString(),
      };

      await tx.hotel.update({
        where: { id: hotelId },
        data: { brandSettings: updatedSettings },
      });

      return {
        operationalResetCount: nextCount,
        remainingResets: 999,
        changedRooms,
      };
    }, resetTransaction);

    await this.emitResetRooms(hotelId, result.changedRooms);
    return {
      operationalResetCount: result.operationalResetCount,
      remainingResets: result.remainingResets,
    };
  }

  private async emitResetRooms(
    hotelId: string,
    changedRooms: { id: string; status: RoomStatus }[],
  ) {
    // A notification failure must not turn a committed reset into a failed response.
    if (changedRooms.length) {
      try {
        const rooms = await this.prisma.room.findMany({
          where: { hotelId, id: { in: changedRooms.map((room) => room.id) } },
          select: { id: true, roomNumber: true, status: true, updatedAt: true },
        });
        const previousStatuses = new Map(changedRooms.map((room) => [room.id, room.status]));
        for (const room of rooms) {
          try {
            RequestRealtimeEmitter.emitRoomStatusUpdated({
              hotelId,
              roomId: room.id,
              roomNumber: room.roomNumber,
              status: room.status,
              previousStatus:
                room.status === RoomStatus.AVAILABLE ||
                previousStatuses.get(room.id) === RoomStatus.AVAILABLE
                  ? previousStatuses.get(room.id)
                  : undefined,
              updatedAt: room.updatedAt,
            });
          } catch (error) {
            this.logger.warn(`[HotelCoreRepository] Reset room status emit failed: ${error}`);
          }
        }
      } catch (error) {
        this.logger.warn(`[HotelCoreRepository] Reset room status read failed: ${error}`);
      }
    }
  }

  async findHotelFeatureEntitlements(hotelId: string) {
    return this.prisma.hotelFeatureEntitlement.findMany({
      where: { hotelId },
    });
  }

  async findEnabledHotelFeatureKeys(hotelId: string): Promise<string[]> {
    const rows = await this.prisma.hotelFeatureEntitlement.findMany({
      where: { hotelId, status: HotelFeatureStatus.ENABLED },
      select: { featureKey: true },
    });
    return rows.map((r) => r.featureKey);
  }

  async setHotelFeatureStatus(params: {
    hotelId: string;
    featureKey: string;
    status: HotelFeatureStatus;
    actorId: string;
  }) {
    const { hotelId, featureKey, status, actorId } = params;
    return this.prisma.$transaction(async (tx) => {
      const hotel = await tx.hotel.findUnique({
        where: { id: hotelId },
        select: { id: true, tenantId: true },
      });
      if (!hotel) {
        return null;
      }

      const existing = await tx.hotelFeatureEntitlement.findUnique({
        where: {
          hotelId_featureKey: { hotelId, featureKey },
        },
      });

      const previousStatus: HotelFeatureStatus = existing
        ? existing.status
        : HotelFeatureStatus.DISABLED;

      const changed = previousStatus !== status;

      if (!changed) {
        return { status: previousStatus, changed, previousStatus };
      }

      const entitlement = await tx.hotelFeatureEntitlement.upsert({
        where: {
          hotelId_featureKey: { hotelId, featureKey },
        },
        create: {
          hotelId,
          featureKey,
          status,
        },
        update: {
          status,
        },
      });

      if (changed) {
        await tx.auditLog.create({
          data: {
            actorId,
            tenantId: hotel.tenantId,
            action: "HOTEL_FEATURE_STATUS_CHANGED",
            entityType: "HOTEL_FEATURE_ENTITLEMENT",
            entityId: `${hotelId}:${featureKey}`,
            metadata: {
              featureKey,
              previousStatus,
              nextStatus: status,
            },
          },
        });
      }

      return { status: entitlement.status, changed, previousStatus };
    });
  }
}
