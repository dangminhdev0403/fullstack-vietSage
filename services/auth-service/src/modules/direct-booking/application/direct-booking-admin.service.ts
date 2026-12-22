import { ConflictException, ForbiddenException, Injectable, ServiceUnavailableException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import type { AuthenticatedUser } from "../../../shared/security/authenticated-user";
import type { CollectionPolicy, DepositsQuery, DepositSettlement } from "../domain/schemas/direct-booking-admin.schema";
import { sepayEnvironment, sepayReady } from "./sepay-config";

const PAGE_SIZE = 20;
type Actor = Pick<AuthenticatedUser, "userId" | "roleId">;
type HotelBalance = {
  hotelId: string;
  hotelName: string;
  hotelCode: string;
  outstanding: string;
  settled: string;
  pendingCount: string;
  settledCount: string;
};

function canonicalBookingCode(value: string): string {
  const compact = value.replace(/[^A-Z0-9]/gi, "").toUpperCase();
  const match = compact.match(/^(VSB)(\d{6})([A-Z0-9]{4})$/);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : value;
}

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
        environment, depositPercent: policy?.depositPercent ?? 30, holdMinutes: policy?.holdMinutes ?? 10,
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
          COALESCE(SUM(d."depositAmount") FILTER (WHERE d."settledAt" IS NOT NULL),0)::text AS settled,
          COUNT(*) FILTER (WHERE d."settledAt" IS NULL)::text AS "pendingCount",
          COUNT(*) FILTER (WHERE d."settledAt" IS NOT NULL)::text AS "settledCount"
        FROM "DirectBookingHold" d JOIN "Hotel" h ON h.id = d."hotelId"
        WHERE d.environment = ${environment} AND d.status = 'PAID'
        GROUP BY h.id ORDER BY h.name, h.id LIMIT ${take} OFFSET ${skip}`;
    }
    if (tab === "review") {
      const events = await this.prisma.sePayEvent.findMany({
        where: { environment, success: false },
        select: { id: true, code: true, amount: true, reference: true, createdAt: true },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip, take,
      });
      const codes = events
        .map((event) => event.code)
        .filter((code): code is string => Boolean(code));
      const holds = codes.length > 0
        ? await this.prisma.directBookingHold.findMany({
            where: {
              environment,
              code: { in: [...new Set(codes.flatMap((code) => [code, canonicalBookingCode(code)]))] },
            },
            select: { code: true, status: true, expiresAt: true, depositAmount: true, guestPhone: true, snapshot: true },
          })
        : [];
      const holdByCode = new Map(holds.map((hold) => [hold.code, hold]));

      return events.map((event) => {
        const hold = event.code
          ? holdByCode.get(event.code) ?? holdByCode.get(canonicalBookingCode(event.code))
          : undefined;
        const snapshot = (hold?.snapshot ?? {}) as { guestName?: string };
        const amountMatches = hold ? Number(hold.depositAmount) === Number(event.amount) : false;
        const reviewReason = !hold
          ? "UNKNOWN_BOOKING"
          : hold.status === "EXPIRED"
            ? "PAYMENT_AFTER_EXPIRY"
            : !amountMatches
              ? "AMOUNT_MISMATCH"
              : "REVIEW_REQUIRED";

        return {
          ...event,
          reviewReason,
          holdStatus: hold?.status ?? null,
          expectedAmount: hold?.depositAmount ?? null,
          guestName: snapshot.guestName ?? null,
          guestPhone: hold?.guestPhone ?? null,
        };
      });
    }
    if (!hotelId) throw new ConflictException("Chưa chọn khách sạn.");
    const holds = await this.prisma.directBookingHold.findMany({
      where: { environment, hotelId, status: "PAID", settledAt: tab === "settled" ? { not: null } : null },
      select: {
        code: true,
        depositPercent: true,
        depositAmount: true,
        totalAmount: true,
        guestPhone: true,
        checkInAt: true,
        checkOutAt: true,
        paidAt: true,
        reference: true,
        settledAt: true,
        settlementRef: true,
        settledBy: true,
        snapshot: true,
      },
      orderBy: [{ paidAt: "desc" }, { code: "desc" }], skip, take,
    });
    return holds.map((h) => {
      const snap = (h.snapshot ?? {}) as { guestName?: string };
      return {
        code: h.code,
        depositPercent: h.depositPercent,
        depositAmount: h.depositAmount,
        totalAmount: h.totalAmount,
        guestName: snap.guestName ?? "",
        guestPhone: h.guestPhone,
        checkInAt: h.checkInAt,
        checkOutAt: h.checkOutAt,
        paidAt: h.paidAt,
        reference: h.reference,
        settledAt: h.settledAt,
        settlementRef: h.settlementRef,
        settledBy: h.settledBy,
        payoutStatus: h.settledAt ? ("SETTLED" as const) : ("PENDING_PAYOUT" as const),
        eligible: h.settledAt === null,
      };
    });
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
    const { hotelId, reference } = input;
    let items: Array<{ code: string; amount: number; hotelId?: string }> =
      input.items && input.items.length > 0
        ? input.items
        : input.code && input.amount !== undefined
          ? [{ code: input.code, amount: input.amount }]
          : [];
    if (items.length === 0 && !input.all) {
      throw new ConflictException("Chưa chọn đơn thu hộ để chốt chi trả.");
    }
    const environment = await this.environment(user, input.environment);
    const settledAt = new Date();
    try {
      return await this.prisma.$transaction(async tx => {
        if (input.all) {
          const pending = await tx.directBookingHold.findMany({
            where: { environment, status: "PAID", settledAt: null },
            select: { hotelId: true, code: true, depositAmount: true },
            orderBy: [{ paidAt: "asc" }, { code: "asc" }],
          });
          items = pending.map((hold) => ({
            code: hold.code,
            amount: Number(hold.depositAmount),
            hotelId: hold.hotelId,
          }));
          if (items.length === 0) throw new ConflictException("Không còn khoản thu hộ nào đang chờ chi trả.");
        }
        const isBatch = items.length > 1;
        for (const item of items) {
          const uniqueRef = isBatch ? `${reference}/${item.code}` : reference;
          const result = await tx.directBookingHold.updateMany({
            where: {
              environment,
              hotelId: item.hotelId ?? hotelId,
              code: item.code,
              status: "PAID",
              depositAmount: item.amount,
              settledAt: null,
            },
            data: { settledAt, settledBy: user.userId, settlementRef: uniqueRef },
          });
          if (result.count !== 1) {
            throw new ConflictException(`Khoản thu hộ ${item.code} đã chi trả hoặc thông tin không khớp.`);
          }
        }
        return { recorded: true, count: items.length };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("Mã giao dịch chi trả đã được sử dụng.");
      }
      throw error;
    }
  }
}
