import { ConflictException, ForbiddenException, Injectable, ServiceUnavailableException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import type { AuthenticatedUser } from "../../../shared/security/authenticated-user";
import type { CollectionPolicy, DepositsQuery, DepositSettlement } from "../domain/schemas/direct-booking-admin.schema";
import { sepayEnvironment, sepayReady } from "./sepay-config";

const PAGE_SIZE = 20;
type Actor = Pick<AuthenticatedUser, "userId" | "roleId">;
type HotelBalance = { hotelId: string; hotelName: string; hotelCode: string; outstanding: string; settled: string };
const canSettle = (rows: { status: string }[]) =>
  rows.length > 0 && rows.every(row => ["CONFIRMED", "ARRIVAL_READY", "CHECKED_IN"].includes(row.status));

@Injectable()
export class DirectBookingAdminService {
  constructor(private readonly prisma: PrismaService) {}

  private async environment(user: Actor, expected?: string) {
    if (!user?.userId || !user.roleId || !await this.prisma.role.findFirst({
      where: { id: user.roleId, code: "SUPER_ADMIN", status: "ACTIVE" }, select: { id: true },
    })) throw new ForbiddenException();
    const environment = sepayEnvironment();
    if (!environment) throw new ServiceUnavailableException("Cấu hình môi trường SePay không hợp lệ.");
    if (expected && environment !== expected) throw new ConflictException("Môi trường đã thay đổi. Hãy tải lại trang.");
    return environment;
  }

  async list(user: Actor, query: DepositsQuery) {
    const environment = await this.environment(user);
    const [policy, rows] = await Promise.all([
      this.prisma.directBookingPolicy.findUnique({ where: { id: environment } }),
      this.rows(environment, query),
    ]);
    return {
      policy: {
        environment, depositPercent: policy?.depositPercent ?? 30, holdMinutes: policy?.holdMinutes ?? 15,
        bankCode: policy?.bankCode ?? "", accountNumber: policy?.accountNumber ?? "",
        accountName: policy?.accountName ?? "", updatedAt: policy?.updatedAt ?? null,
      },
      ready: sepayReady(policy), rows: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE,
    };
  }

  private async rows(environment: string, { tab, page, hotelId }: DepositsQuery) {
    const skip = (page - 1) * PAGE_SIZE;
    const take = PAGE_SIZE + 1;
    if (tab === "hotels") {
      return this.prisma.$queryRaw<HotelBalance[]>`
        SELECT h.id AS "hotelId", h.name AS "hotelName", h.code AS "hotelCode",
          COALESCE(SUM(d."depositAmount") FILTER (WHERE d."settledAt" IS NULL),0)::text AS outstanding,
          COALESCE(SUM(d."depositAmount") FILTER (WHERE d."settledAt" IS NOT NULL),0)::text AS settled
        FROM "DirectBookingHold" d JOIN "Hotel" h ON h.id = d."hotelId"
        WHERE d.environment = ${environment} AND d.status = 'PAID'
        GROUP BY h.id ORDER BY h.name, h.id LIMIT ${take} OFFSET ${skip}`;
    }
    if (tab === "review") {
      return this.prisma.sePayEvent.findMany({
        where: { environment, success: false },
        select: { id: true, code: true, amount: true, reference: true, createdAt: true },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip, take,
      });
    }
    if (!hotelId) throw new ConflictException("Chưa chọn khách sạn.");
    const holds = await this.prisma.directBookingHold.findMany({
      where: { environment, hotelId, status: "PAID", settledAt: tab === "settled" ? { not: null } : null },
      select: { code: true, depositAmount: true, paidAt: true, reference: true, settledAt: true, settlementRef: true, settledBy: true },
      orderBy: [{ paidAt: "desc" }, { code: "desc" }], skip, take,
    });
    if (!holds.length || tab === "settled") return holds;
    const codes = holds.map(h => h.code);
    const reservations = await this.prisma.reservation.findMany({
      where: { hotelId, bookingChannel: "VIETSAGE_BOOKING", OR: [{ groupCode: { in: codes } }, { reservationCode: { in: codes } }] },
      select: { groupCode: true, reservationCode: true, status: true },
    });
    return holds.map(h => ({ ...h, eligible: canSettle(reservations.filter(r => r.groupCode === h.code || r.reservationCode === h.code)) }));
  }

  async configure(user: Actor, input: CollectionPolicy) {
    const { environment, updatedAt, ...settings } = input;
    const id = await this.environment(user, environment);
    const data = { ...settings, updatedBy: user.userId };
    const stale = "Cấu hình đã thay đổi. Hãy tải lại trước khi lưu.";
    if (updatedAt) {
      const result = await this.prisma.directBookingPolicy.updateMany({ where: { id, updatedAt: new Date(updatedAt) }, data });
      if (result.count !== 1) throw new ConflictException(stale);
    } else {
      try {
        await this.prisma.directBookingPolicy.create({ data: { id, ...data } });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ConflictException(stale);
        throw error;
      }
    }
    return { saved: true };
  }

  async settle(user: Actor, input: DepositSettlement) {
    const { code, hotelId, amount, reference } = input;
    const environment = await this.environment(user, input.environment);
    try {
      return await this.prisma.$transaction(async tx => {
        const reservations = await tx.$queryRaw<{ status: string }[]>`
          SELECT status FROM "Reservation"
          WHERE "hotelId" = ${hotelId} AND "bookingChannel" = 'VIETSAGE_BOOKING'
            AND ("groupCode" = ${code} OR "reservationCode" = ${code}) FOR UPDATE`;
        if (!canSettle(reservations)) throw new ConflictException("Đơn cần đối soát trước khi tất toán.");
        const result = await tx.directBookingHold.updateMany({
          where: { environment, hotelId, code, status: "PAID", depositAmount: amount, settledAt: null },
          data: { settledAt: new Date(), settledBy: user.userId, settlementRef: reference },
        });
        if (result.count !== 1) throw new ConflictException("Khoản cọc đã tất toán hoặc thông tin không khớp.");
        return { recorded: true };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("Mã giao dịch tất toán đã được sử dụng.");
      }
      throw error;
    }
  }
}
