import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import type { AuthenticatedUser } from "../../../shared/security/authenticated-user";
import type {
  AdminCancelPayoutBatch,
  AdminDirectPayHotel,
  AdminPayPayoutBatch,
  AdminUpdateHotelPayoutAccount,
  CollectionPolicy,
  DepositsQuery,
  DepositSettlement,
} from "../domain/schemas/direct-booking-admin.schema";
import { ensureDirectBookingConfig } from "./direct-booking-config.helper";
import { sepayEnvironment, sepayReady } from "./sepay-config";
import {
  buildVietQrImageUrl,
  generatePayoutBatchCode,
  resolveVietnamMonthRange,
} from "./vietqr.helper";

const PAGE_SIZE = 20;
type Actor = Pick<AuthenticatedUser, "userId" | "roleId">;
type HotelBalance = {
  hotelId: string;
  hotelName: string;
  hotelCode: string;
  payoutBankCode: string | null;
  payoutAccountNumber: string | null;
  payoutAccountName: string | null;
  outstanding: string;
  availableAmount: string;
  requestedAmount: string;
  settled: string;
  pendingCount: string;
  availableCount: string;
  requestedCount: string;
  settledCount: string;
  openRequestCount: string;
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
    if (
      !user?.userId ||
      !user.roleId ||
      !(await this.prisma.role.findFirst({
        where: { id: user.roleId, code: "SUPER_ADMIN", status: "ACTIVE" },
        select: { id: true },
      }))
    )
      throw new ForbiddenException();
    const environment = sepayEnvironment();
    if (!environment)
      throw new ServiceUnavailableException("Cấu hình môi trường SePay không hợp lệ.");
    if (expected && environment !== expected)
      throw new ConflictException("Môi trường đã thay đổi. Hãy tải lại trang.");
    return environment;
  }

  async list(user: Actor, query: DepositsQuery) {
    const environment = await this.environment(user);
    const [policy, rows, requestedBatchCount, pendingHotelRows, reviewEventCount] =
      await Promise.all([
        this.prisma.directBookingPolicy.findUnique({ where: { id: environment } }),
        this.rows(environment, query),
        typeof this.prisma.directBookingPayoutBatch?.count === "function"
          ? this.prisma.directBookingPayoutBatch.count({
              where: { environment, status: "REQUESTED" },
            })
          : Promise.resolve(0),
        typeof this.prisma.$queryRaw === "function"
          ? this.prisma.$queryRaw<Array<{ count: string }>>`
            SELECT COUNT(DISTINCT "hotelId")::text AS count
            FROM "DirectBookingHold"
            WHERE environment = ${environment} AND status = 'PAID' AND "settledAt" IS NULL`
          : Promise.resolve([{ count: "0" }]),
        typeof this.prisma.sePayEvent?.count === "function"
          ? this.prisma.sePayEvent.count({
              where: { environment, success: false },
            })
          : Promise.resolve(0),
      ]);
    const pendingHotelCount = Number(pendingHotelRows?.[0]?.count ?? 0);
    return {
      policy: {
        environment,
        depositPercent: policy?.depositPercent ?? 30,
        holdMinutes: policy?.holdMinutes ?? 10,
        bankCode: policy?.bankCode ?? "",
        accountNumber: policy?.accountNumber ?? "",
        accountName: policy?.accountName ?? "",
        updatedAt: policy?.updatedAt ?? null,
      },
      ready: sepayReady(policy),
      requestedBatchCount,
      pendingHotelCount,
      reviewEventCount,
      rows: rows.slice(0, PAGE_SIZE),
      hasMore: rows.length > PAGE_SIZE,
    };
  }

  private async rows(environment: string, { tab, page, hotelId, month }: DepositsQuery) {
    const skip = (page - 1) * PAGE_SIZE;
    const take = PAGE_SIZE + 1;
    const monthRange = resolveVietnamMonthRange(month);

    if (tab === "requests") {
      const batches = await this.prisma.directBookingPayoutBatch.findMany({
        where: {
          environment,
          status: "REQUESTED",
          ...(monthRange ? { requestedAt: { gte: monthRange.start, lt: monthRange.end } } : {}),
        },
        include: {
          hotel: {
            select: {
              id: true,
              name: true,
              code: true,
              directBookingConfig: {
                select: {
                  payoutBankCode: true,
                  payoutAccountNumber: true,
                  payoutAccountName: true,
                },
              },
            },
          },
        },
        orderBy: [{ requestedAt: "asc" }, { id: "asc" }],
        skip,
        take,
      });

      return batches.map((b) => {
        const bankCode = b.payoutBankCode || b.hotel.directBookingConfig?.payoutBankCode || null;
        const accountNumber =
          b.payoutAccountNumber || b.hotel.directBookingConfig?.payoutAccountNumber || null;
        const accountName =
          b.payoutAccountName || b.hotel.directBookingConfig?.payoutAccountName || null;
        return {
          id: b.id,
          code: b.code,
          hotelId: b.hotelId,
          hotelName: b.hotel.name,
          hotelCode: b.hotel.code,
          status: b.status,
          source: b.source,
          periodMonth: b.periodMonth,
          totalAmount: b.totalAmount,
          holdCount: b.holdCount,
          payoutBankCode: bankCode,
          payoutAccountNumber: accountNumber,
          payoutAccountName: accountName,
          qrUrl: buildVietQrImageUrl({
            bankCode,
            accountNumber,
            accountName,
            amount: b.totalAmount,
            description: `VIETSAGE THUC HIEN TAT TOAN ${b.code}`,
          }),
          requestedAt: b.requestedAt,
          paidAt: b.paidAt,
          note: b.note,
          cancelReason: b.cancelReason,
        };
      });
    }

    if (tab === "batches") {
      const batches = await this.prisma.directBookingPayoutBatch.findMany({
        where: {
          environment,
          status: { in: ["PAID", "CANCELLED"] },
          ...(monthRange
            ? {
                OR: [
                  { paidAt: { gte: monthRange.start, lt: monthRange.end } },
                  { paidAt: null, requestedAt: { gte: monthRange.start, lt: monthRange.end } },
                ],
              }
            : {}),
        },
        include: {
          hotel: { select: { id: true, name: true, code: true } },
        },
        orderBy: [{ paidAt: "desc" }, { updatedAt: "desc" }],
        skip,
        take,
      });

      return batches.map((b) => ({
        id: b.id,
        code: b.code,
        hotelId: b.hotelId,
        hotelName: b.hotel.name,
        hotelCode: b.hotel.code,
        status: b.status,
        source: b.source,
        periodMonth: b.periodMonth,
        totalAmount: b.totalAmount,
        holdCount: b.holdCount,
        payoutBankCode: b.payoutBankCode,
        payoutAccountNumber: b.payoutAccountNumber,
        payoutAccountName: b.payoutAccountName,
        qrUrl: null,
        requestedAt: b.requestedAt,
        paidAt: b.paidAt,
        note: b.note,
        cancelReason: b.cancelReason,
      }));
    }

    if (tab === "hotels") {
      const dateFilter = monthRange
        ? Prisma.sql`AND d."paidAt" >= ${monthRange.start} AND d."paidAt" < ${monthRange.end}`
        : Prisma.empty;
      return this.prisma.$queryRaw<HotelBalance[]>`
        SELECT h.id AS "hotelId", h.name AS "hotelName", h.code AS "hotelCode",
          c."payoutBankCode" AS "payoutBankCode",
          c."payoutAccountNumber" AS "payoutAccountNumber",
          c."payoutAccountName" AS "payoutAccountName",
          COALESCE(SUM(d."depositAmount") FILTER (WHERE d."settledAt" IS NULL),0)::text AS outstanding,
          COALESCE(SUM(d."depositAmount") FILTER (WHERE d."settledAt" IS NULL AND d."payoutBatchId" IS NULL),0)::text AS "availableAmount",
          COALESCE(SUM(d."depositAmount") FILTER (WHERE d."settledAt" IS NULL AND d."payoutBatchId" IS NOT NULL),0)::text AS "requestedAmount",
          COALESCE(SUM(d."depositAmount") FILTER (WHERE d."settledAt" IS NOT NULL),0)::text AS settled,
          COUNT(*) FILTER (WHERE d."settledAt" IS NULL)::text AS "pendingCount",
          COUNT(*) FILTER (WHERE d."settledAt" IS NULL AND d."payoutBatchId" IS NULL)::text AS "availableCount",
          COUNT(*) FILTER (WHERE d."settledAt" IS NULL AND d."payoutBatchId" IS NOT NULL)::text AS "requestedCount",
          COUNT(*) FILTER (WHERE d."settledAt" IS NOT NULL)::text AS "settledCount",
          (
            SELECT COUNT(*)::text
            FROM "DirectBookingPayoutBatch" b
            WHERE b."hotelId" = h.id AND b.environment = ${environment} AND b.status = 'REQUESTED'
          ) AS "openRequestCount"
        FROM "DirectBookingHold" d
        JOIN "Hotel" h ON h.id = d."hotelId"
        LEFT JOIN "HotelDirectBookingConfig" c ON c."hotelId" = h.id
        WHERE d.environment = ${environment} AND d.status = 'PAID' ${dateFilter}
        GROUP BY h.id, c."payoutBankCode", c."payoutAccountNumber", c."payoutAccountName"
        ORDER BY
          COALESCE(SUM(d."depositAmount") FILTER (WHERE d."settledAt" IS NULL),0) DESC,
          h.name,
          h.id
        LIMIT ${take} OFFSET ${skip}`;
    }
    if (tab === "review") {
      const events = await this.prisma.sePayEvent.findMany({
        where: { environment, success: false },
        select: { id: true, code: true, amount: true, reference: true, createdAt: true },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take,
      });
      const codes = events
        .map((event) => event.code)
        .filter((code): code is string => Boolean(code));
      const holds =
        codes.length > 0
          ? await this.prisma.directBookingHold.findMany({
              where: {
                environment,
                code: {
                  in: [...new Set(codes.flatMap((code) => [code, canonicalBookingCode(code)]))],
                },
              },
              select: {
                code: true,
                status: true,
                expiresAt: true,
                depositAmount: true,
                guestPhone: true,
                snapshot: true,
              },
            })
          : [];
      const holdByCode = new Map(holds.map((hold) => [hold.code, hold]));

      return events.map((event) => {
        const hold = event.code
          ? (holdByCode.get(event.code) ?? holdByCode.get(canonicalBookingCode(event.code)))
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
      where: {
        environment,
        hotelId,
        status: "PAID",
        settledAt: tab === "settled" ? { not: null } : null,
        ...(monthRange ? { paidAt: { gte: monthRange.start, lt: monthRange.end } } : {}),
      },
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
        payoutBatchId: true,
        payoutBatch: { select: { code: true, status: true } },
        snapshot: true,
      },
      orderBy: [{ paidAt: "desc" }, { code: "desc" }],
      skip,
      take,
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
        payoutBatchId: h.payoutBatchId ?? null,
        payoutBatchCode: h.payoutBatch?.code ?? null,
        payoutStatus: h.settledAt
          ? ("SETTLED" as const)
          : h.payoutBatchId
            ? ("IN_BATCH" as const)
            : ("PENDING_PAYOUT" as const),
        eligible: h.settledAt === null && !h.payoutBatchId,
      };
    });
  }

  async getPayoutBatchDetail(user: Actor, batchId: string) {
    const environment = await this.environment(user);
    const batch = await this.prisma.directBookingPayoutBatch.findFirst({
      where: { id: batchId, environment },
      include: {
        hotel: {
          select: {
            id: true,
            name: true,
            code: true,
            directBookingConfig: {
              select: {
                payoutBankCode: true,
                payoutAccountNumber: true,
                payoutAccountName: true,
              },
            },
          },
        },
        holds: {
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
            snapshot: true,
          },
          orderBy: [{ paidAt: "desc" }, { code: "desc" }],
        },
      },
    });
    if (!batch) {
      throw new NotFoundException("Không tìm thấy đợt chi trả.");
    }

    const bankCode =
      batch.payoutBankCode || batch.hotel.directBookingConfig?.payoutBankCode || null;
    const accountNumber =
      batch.payoutAccountNumber || batch.hotel.directBookingConfig?.payoutAccountNumber || null;
    const accountName =
      batch.payoutAccountName || batch.hotel.directBookingConfig?.payoutAccountName || null;

    return {
      batch: {
        id: batch.id,
        code: batch.code,
        hotelId: batch.hotelId,
        hotelName: batch.hotel.name,
        hotelCode: batch.hotel.code,
        environment: batch.environment,
        status: batch.status,
        source: batch.source,
        periodMonth: batch.periodMonth,
        totalAmount: batch.totalAmount,
        holdCount: batch.holdCount,
        payoutBankCode: bankCode,
        payoutAccountNumber: accountNumber,
        payoutAccountName: accountName,
        qrUrl:
          batch.status === "REQUESTED"
            ? buildVietQrImageUrl({
                bankCode,
                accountNumber,
                accountName,
                amount: batch.totalAmount,
                description: `VIETSAGE THUC HIEN TAT TOAN ${batch.code}`,
              })
            : null,
        requestedAt: batch.requestedAt,
        paidAt: batch.paidAt,
        note: batch.note,
        cancelledAt: batch.cancelledAt,
        cancelReason: batch.cancelReason,
      },
      holds: batch.holds.map((h) => {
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
        };
      }),
    };
  }

  async updateHotelPayoutAccount(
    user: Actor,
    hotelId: string,
    input: AdminUpdateHotelPayoutAccount,
  ) {
    const environment = await this.environment(user);
    const hotel = await this.prisma.hotel.findUnique({
      where: { id: hotelId },
      select: { id: true },
    });
    if (!hotel) throw new NotFoundException("Không tìm thấy khách sạn.");

    await ensureDirectBookingConfig(this.prisma, hotelId);
    const payoutBankCode = input.bankCode.trim().toUpperCase();
    const payoutAccountNumber = input.accountNumber.trim();
    const payoutAccountName = input.accountName.trim().toUpperCase();

    await this.prisma.$transaction(async (tx) => {
      await tx.hotelDirectBookingConfig.update({
        where: { hotelId },
        data: { payoutBankCode, payoutAccountNumber, payoutAccountName },
      });
      await tx.directBookingPayoutBatch.updateMany({
        where: { hotelId, environment, status: "REQUESTED" },
        data: { payoutBankCode, payoutAccountNumber, payoutAccountName },
      });
    });

    return {
      saved: true,
      payoutAccount: {
        bankCode: payoutBankCode,
        accountNumber: payoutAccountNumber,
        accountName: payoutAccountName,
        ready: true,
      },
    };
  }

  async payPayoutBatch(user: Actor, batchId: string, input: AdminPayPayoutBatch) {
    const environment = await this.environment(user, input.environment);
    const settledAt = new Date();
    try {
      return await this.prisma.$transaction(async (tx) => {
        const batch = await tx.directBookingPayoutBatch.findFirst({
          where: { id: batchId, environment },
        });
        if (!batch) throw new NotFoundException("Không tìm thấy đợt chi trả.");
        if (batch.status !== "REQUESTED") {
          throw new ConflictException("Đợt chi trả này không còn ở trạng thái chờ duyệt.");
        }

        const holds = await tx.directBookingHold.findMany({
          where: { payoutBatchId: batch.id, environment, status: "PAID", settledAt: null },
          select: { code: true, hotelId: true, depositAmount: true },
          orderBy: [{ paidAt: "asc" }, { code: "asc" }],
        });
        if (holds.length === 0) {
          throw new ConflictException("Đợt chi trả không còn đơn hợp lệ để xác nhận.");
        }

        const refRoot = batch.code;
        const isMulti = holds.length > 1;
        for (const hold of holds) {
          const uniqueRef = isMulti ? `${refRoot}/${hold.code}` : refRoot;
          const updated = await tx.directBookingHold.updateMany({
            where: {
              code: hold.code,
              hotelId: batch.hotelId,
              environment,
              status: "PAID",
              settledAt: null,
              payoutBatchId: batch.id,
            },
            data: { settledAt, settledBy: user.userId, settlementRef: uniqueRef },
          });
          if (updated.count !== 1) {
            throw new ConflictException(`Khoản thu hộ ${hold.code} đã thay đổi trạng thái.`);
          }
        }

        const totalAmount = holds.reduce((sum, h) => sum + Number(h.depositAmount), 0);
        await tx.directBookingPayoutBatch.update({
          where: { id: batch.id },
          data: {
            status: "PAID",
            paidAt: settledAt,
            paidBy: user.userId,
            note: input.note?.trim() || batch.note,
            totalAmount,
            holdCount: holds.length,
          },
        });

        return {
          recorded: true,
          batchId: batch.id,
          batchCode: batch.code,
          count: holds.length,
          totalAmount,
        };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("Mã giao dịch chi trả đã được sử dụng.");
      }
      throw error;
    }
  }

  async cancelPayoutBatch(user: Actor, batchId: string, input: AdminCancelPayoutBatch) {
    const environment = await this.environment(user, input.environment);
    return this.prisma.$transaction(async (tx) => {
      const batch = await tx.directBookingPayoutBatch.findFirst({
        where: { id: batchId, environment },
      });
      if (!batch) throw new NotFoundException("Không tìm thấy đợt chi trả.");
      if (batch.status !== "REQUESTED") {
        throw new ConflictException("Chỉ có thể hủy đợt chi trả đang ở trạng thái chờ duyệt.");
      }

      await tx.directBookingHold.updateMany({
        where: { payoutBatchId: batch.id, settledAt: null },
        data: { payoutBatchId: null },
      });
      await tx.directBookingPayoutBatch.update({
        where: { id: batch.id },
        data: {
          status: "CANCELLED",
          cancelledAt: new Date(),
          cancelledBy: user.userId,
          cancelReason: input.reason?.trim() || null,
        },
      });
      return { cancelled: true, batchId: batch.id, batchCode: batch.code };
    });
  }

  async directPayHotel(user: Actor, input: AdminDirectPayHotel) {
    const environment = await this.environment(user, input.environment);
    const monthRange = resolveVietnamMonthRange(input.month);
    const settledAt = new Date();
    const batchCode = generatePayoutBatchCode(settledAt);
    const refRoot = batchCode;

    try {
      return await this.prisma.$transaction(async (tx) => {
        const config = await tx.hotelDirectBookingConfig.findUnique({
          where: { hotelId: input.hotelId },
          select: {
            payoutBankCode: true,
            payoutAccountNumber: true,
            payoutAccountName: true,
          },
        });

        const holds = await tx.directBookingHold.findMany({
          where: {
            hotelId: input.hotelId,
            environment,
            status: "PAID",
            settledAt: null,
            payoutBatchId: null,
            ...(monthRange ? { paidAt: { gte: monthRange.start, lt: monthRange.end } } : {}),
            ...(input.holdCodes && input.holdCodes.length > 0
              ? { code: { in: input.holdCodes } }
              : {}),
          },
          select: { code: true, depositAmount: true },
          orderBy: [{ paidAt: "asc" }, { code: "asc" }],
        });

        if (holds.length === 0) {
          throw new ConflictException(
            "Không còn khoản thu hộ khả dụng nào (chưa nằm trong đợt yêu cầu) để chi trả.",
          );
        }

        const totalAmount = holds.reduce((sum, h) => sum + Number(h.depositAmount), 0);
        const batch = await tx.directBookingPayoutBatch.create({
          data: {
            code: batchCode,
            hotelId: input.hotelId,
            environment,
            status: "PAID",
            source: "ADMIN_DIRECT",
            periodMonth: input.month ?? null,
            totalAmount,
            holdCount: holds.length,
            payoutBankCode: config?.payoutBankCode ?? null,
            payoutAccountNumber: config?.payoutAccountNumber ?? null,
            payoutAccountName: config?.payoutAccountName ?? null,
            requestedBy: user.userId,
            requestedAt: settledAt,
            paidAt: settledAt,
            paidBy: user.userId,
            note: input.note?.trim() || null,
          },
        });

        const isMulti = holds.length > 1;
        for (const hold of holds) {
          const uniqueRef = isMulti ? `${refRoot}/${hold.code}` : refRoot;
          const updated = await tx.directBookingHold.updateMany({
            where: {
              code: hold.code,
              hotelId: input.hotelId,
              environment,
              status: "PAID",
              settledAt: null,
              payoutBatchId: null,
            },
            data: {
              settledAt,
              settledBy: user.userId,
              settlementRef: uniqueRef,
              payoutBatchId: batch.id,
            },
          });
          if (updated.count !== 1) {
            throw new ConflictException(
              `Khoản thu hộ ${hold.code} đã chi trả hoặc nằm trong đợt khác.`,
            );
          }
        }

        return {
          recorded: true,
          batchId: batch.id,
          batchCode: batch.code,
          count: holds.length,
          totalAmount,
        };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("Mã giao dịch chi trả đã được sử dụng.");
      }
      throw error;
    }
  }

  async configure(user: Actor, input: CollectionPolicy) {
    const { environment, updatedAt, ...settings } = input;
    const id = await this.environment(user, environment);
    const data = { ...settings, updatedBy: user.userId };
    const stale = "Cấu hình đã thay đổi. Hãy tải lại trước khi lưu.";
    if (updatedAt) {
      const result = await this.prisma.directBookingPolicy.updateMany({
        where: { id, updatedAt: new Date(updatedAt) },
        data,
      });
      if (result.count !== 1) throw new ConflictException(stale);
    } else {
      try {
        await this.prisma.directBookingPolicy.create({ data: { id, ...data } });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
          throw new ConflictException(stale);
        throw error;
      }
    }
    return { saved: true };
  }

  async settle(user: Actor, input: DepositSettlement) {
    const { hotelId } = input;
    const reference = input.reference?.trim().toUpperCase() || generatePayoutBatchCode();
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
      return await this.prisma.$transaction(async (tx) => {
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
          if (items.length === 0)
            throw new ConflictException("Không còn khoản thu hộ nào đang chờ chi trả.");
        }

        // Group by hotelId to record payout batch history when batch table is available.
        const batchIdByHotel = new Map<string, string>();
        if (typeof tx.directBookingPayoutBatch?.create === "function") {
          const grouped = new Map<string, { amount: number; count: number }>();
          for (const item of items) {
            const targetHotelId = item.hotelId ?? hotelId;
            if (!targetHotelId) continue;
            const prev = grouped.get(targetHotelId) ?? { amount: 0, count: 0 };
            grouped.set(targetHotelId, {
              amount: prev.amount + Number(item.amount),
              count: prev.count + 1,
            });
          }
          const hotelIds = [...grouped.keys()];
          const configs =
            hotelIds.length > 0 && typeof tx.hotelDirectBookingConfig?.findMany === "function"
              ? await tx.hotelDirectBookingConfig.findMany({
                  where: { hotelId: { in: hotelIds } },
                  select: {
                    hotelId: true,
                    payoutBankCode: true,
                    payoutAccountNumber: true,
                    payoutAccountName: true,
                  },
                })
              : [];
          const configByHotel = new Map(configs.map((c) => [c.hotelId, c]));

          for (const [targetHotelId, stats] of grouped.entries()) {
            const cfg = configByHotel.get(targetHotelId);
            const batch = await tx.directBookingPayoutBatch.create({
              data: {
                code: generatePayoutBatchCode(settledAt),
                hotelId: targetHotelId,
                environment,
                status: "PAID",
                source: "ADMIN_DIRECT",
                totalAmount: stats.amount,
                holdCount: stats.count,
                payoutBankCode: cfg?.payoutBankCode ?? null,
                payoutAccountNumber: cfg?.payoutAccountNumber ?? null,
                payoutAccountName: cfg?.payoutAccountName ?? null,
                requestedBy: user.userId,
                requestedAt: settledAt,
                paidAt: settledAt,
                paidBy: user.userId,
              },
            });
            batchIdByHotel.set(targetHotelId, batch.id);
          }

          if (input.all && typeof tx.directBookingPayoutBatch.updateMany === "function") {
            await tx.directBookingPayoutBatch.updateMany({
              where: { environment, status: "REQUESTED" },
              data: {
                status: "PAID",
                paidAt: settledAt,
                paidBy: user.userId,
              },
            });
          }
        }

        const isBatch = items.length > 1;
        for (const item of items) {
          const uniqueRef = isBatch ? `${reference}/${item.code}` : reference;
          const targetHotelId = item.hotelId ?? hotelId;
          const batchId = targetHotelId ? batchIdByHotel.get(targetHotelId) : undefined;
          const result = await tx.directBookingHold.updateMany({
            where: {
              environment,
              hotelId: targetHotelId,
              code: item.code,
              status: "PAID",
              depositAmount: item.amount,
              settledAt: null,
            },
            data: {
              settledAt,
              settledBy: user.userId,
              settlementRef: uniqueRef,
              ...(batchId ? { payoutBatchId: batchId } : {}),
            },
          });
          if (result.count !== 1) {
            throw new ConflictException(
              `Khoản thu hộ ${item.code} đã chi trả hoặc thông tin không khớp.`,
            );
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
