import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma, ReceivableStatus } from "@prisma/client";
import { createHash } from "node:crypto";
import {
  addDaysYmd,
  resolveTimeZone,
  startOfPlainDate,
  todayYmd,
  toYmd,
} from "../../../common/time/vietnam-temporal";
import { PrismaService } from "../../../prisma/prisma.service";
import {
  assertBookLimit,
  BREAKFAST_REVENUE_CATEGORY,
  filterRevenueBookEntries,
  isBreakfastCharge,
  isSalesChannelBooking,
  normalizeServiceCategoryName,
  projectBookAccount,
  revenueCategory,
  totalRevenueBook,
  type BookAccount,
  type MoneyEvent,
} from "../domain/hotel-revenue-book";
import type { RevenueBook } from "../domain/hotel-revenue-book.types";
import type {
  BulkDeferRevenueDebt,
  BulkSettleRevenueDebt,
  CancelDeferRevenueDebt,
  CollectRevenueEntry,
  CreateRevenueEntry,
  DeferRevenueDebt,
  EditRevenueBookCell,
  RevenueBookCategory,
  RevenueBookQuery,
  ToggleFrontdeskRevenueEdit,
  UpdateRevenueEntry,
  UpdateRevenueNote,
  VoidRevenueEntry,
} from "../domain/schemas/hotel-revenue-book.schema";
import { HotelAccessService, type HotelRoomScope } from "./hotel-access.service";

function jsonText(value: Prisma.JsonValue | null, key: string): string | null {
  return value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    typeof value[key] === "string"
    ? value[key]
    : null;
}
function jsonNumber(value: Prisma.JsonValue | null, key: string): number {
  if (!value || typeof value !== "object" || Array.isArray(value)) return 0;
  const raw = value[key];
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return raw;
  if (typeof raw === "string") {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}
function fingerprint(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
const plainDate = (date: string) => new Date(`${date}T00:00:00.000Z`);
const changed = () =>
  new ConflictException(
    "Khoản phát sinh đã thay đổi. Vui lòng tải lại báo cáo trước khi tiếp tục.",
  );

function extractSplitKey(idempotencyKey: string | null | undefined): string | null {
  if (!idempotencyKey || !idempotencyKey.startsWith("split:")) return null;
  const lastColon = idempotencyKey.lastIndexOf(":");
  if (lastColon <= "split:".length) return null;
  return idempotencyKey.slice("split:".length, lastColon);
}
function normalizeRevenueCollectionLegs(input: {
  amount?: number;
  method?: string;
  destinationAccount?: string | null;
  splits?: Array<{ method: string; amount: number; destinationAccount?: string | null }>;
}): Array<{ method: string; amount: number; destinationAccount: string | null }> {
  if (input.splits && input.splits.length > 0) {
    return input.splits.map((leg) => ({
      method: leg.method,
      amount: leg.amount,
      destinationAccount:
        leg.destinationAccount?.trim() ||
        (input.splits?.length === 1 ? input.destinationAccount?.trim() : null) ||
        null,
    }));
  }
  if (input.amount !== undefined && input.method) {
    return [
      {
        method: input.method,
        amount: input.amount,
        destinationAccount: input.destinationAccount?.trim() || null,
      },
    ];
  }
  throw new BadRequestException("Vui lòng nhập phương thức và số tiền thu hợp lệ");
}

@Injectable()
export class HotelRevenueBookService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HotelAccessService,
  ) {}

  async getBook(
    userId: string,
    roleId: string,
    hotelId: string,
    query: RevenueBookQuery,
  ): Promise<RevenueBook> {
    const scope = await this.access.resolveRoomScope(userId, roleId, hotelId);
    const actor = await this.access.loadActorContext(userId, roleId);
    const timeZone = resolveTimeZone(scope.hotel.timezone);
    const today = todayYmd(timeZone);
    const from = query.from ?? `${today.slice(0, 7)}-01`;
    const to = query.to ?? today;
    const start = startOfPlainDate(from, timeZone);
    const end = startOfPlainDate(addDaysYmd(to, 1), timeZone);
    const roomIds = scope.allowedRoomIds ?? (scope.allowedRoomId ? [scope.allowedRoomId] : null);
    const roomFilter = roomIds === null ? {} : { roomId: { in: roomIds } };
    const instantWindow = { gte: start, lt: end };
    try {
      const data = await this.prisma.$transaction(
        async (tx) => {
          const [
            folios,
            deposits,
            manual,
            rooms,
            persistedNotes,
            serviceCategories,
            debtCarryovers,
            settledVietSageHolds,
          ] = await Promise.all([
            tx.folio.findMany({
              where: {
                hotelId,
                ...roomFilter,
                openedAt: { lt: end },
                OR: [
                  {
                    items: {
                      some: { OR: [{ postedAt: instantWindow }, { voidedAt: instantWindow }] },
                    },
                  },
                  {
                    payments: {
                      some: {
                        confirmedAt: instantWindow,
                        status: { in: ["SUCCEEDED", "REFUNDED"] },
                      },
                    },
                  },
                  {
                    payments: {
                      some: {
                        transactions: {
                          some: {
                            status: "REFUNDED",
                            OR: [
                              { processedAt: instantWindow },
                              { processedAt: null, createdAt: instantWindow },
                            ],
                          },
                        },
                      },
                    },
                  },
                  {
                    bookingPaymentAllocations: {
                      some: {
                        allocatedAt: instantWindow,
                        bookingPayment: { status: { in: ["COMPLETED", "ALLOCATED"] } },
                      },
                    },
                  },
                  {
                    hotelReceivables: {
                      some: {
                        collections: {
                          some: {
                            OR: [
                              { collectedAt: instantWindow },
                              { isVoided: true, voidedAt: instantWindow },
                            ],
                          },
                        },
                      },
                    },
                  },
                  { status: "OPEN" },
                  { closedAt: { gte: start } },
                  { hotelReceivables: { some: { outstandingAmount: { gt: 0 } } } },
                ],
              },
              take: 10001,
              include: {
                room: { select: { roomNumber: true } },
                stay: {
                  select: {
                    guestDisplayName: true,
                    billingMode: true,
                    hourlyDurationHours: true,
                    kbttGuestDeclarations: {
                      select: { status: true },
                      take: 1,
                      orderBy: { updatedAt: "desc" },
                    },
                    reservation: {
                      select: {
                        sourceCategory: true,
                        groupCode: true,
                        group: { select: { sourceCategory: true, groupCode: true } },
                      },
                    },
                  },
                },
                items: {
                  where: { postedAt: { lt: end } },
                  include: {
                    serviceItem: {
                      select: {
                        categoryId: true,
                        category: { select: { id: true, name: true, status: true } },
                      },
                    },
                    guestRequest: {
                      select: {
                        serviceItem: {
                          select: {
                            categoryId: true,
                            category: { select: { id: true, name: true, status: true } },
                          },
                        },
                      },
                    },
                  },
                },
                payments: {
                  where: { confirmedAt: { lt: end }, status: { in: ["SUCCEEDED", "REFUNDED"] } },
                  include: { transactions: { where: { status: "REFUNDED" } } },
                },
                bookingPaymentAllocations: {
                  where: {
                    allocatedAt: { lt: end },
                    bookingPayment: { status: { in: ["COMPLETED", "ALLOCATED"] } },
                  },
                },
                hotelReceivables: {
                  orderBy: [{ createdAt: "asc" }, { id: "asc" }],
                  include: { collections: { where: { collectedAt: { lt: end } } } },
                },
              },
            }),
            tx.bookingPayment.findMany({
              where: {
                hotelId,
                // Admin-held funds reduce the guest balance but are not hotel cash receipts.
                NOT: { destinationAccount: { equals: "VIETSAGE_COLLECT", not: null } },
                receivedAt: { lt: end },
                status: { in: ["COMPLETED", "ALLOCATED", "REFUNDED"] },
                ...(roomIds === null ? {} : { reservation: { roomId: { in: roomIds } } }),
                OR: [
                  { receivedAt: instantWindow },
                  { allocations: { some: { allocatedAt: instantWindow, folioId: { not: null } } } },
                  { status: "COMPLETED" },
                ],
              },
              take: 10001,
              include: {
                allocations: { where: { folioId: { not: null }, allocatedAt: { lt: end } } },
                reservation: {
                  select: {
                    guestDisplayName: true,
                    reservationCode: true,
                    roomId: true,
                    room: { select: { roomNumber: true } },
                  },
                },
              },
            }),
            tx.hotelRevenueEntry.findMany({
              where: {
                hotelId,
                ...roomFilter,
                OR: [
                  { date: { gte: plainDate(from), lt: plainDate(addDaysYmd(to, 1)) } },
                  { voidedAt: instantWindow },
                  { collections: { some: { receivedAt: instantWindow } } },
                  { date: { lt: plainDate(from) }, voidedAt: null },
                ],
              },
              take: 10001,
              include: {
                collections: { where: { receivedAt: { lt: end } }, orderBy: { receivedAt: "asc" } },
              },
            }),
            tx.room.findMany({
              where: { hotelId, ...(roomIds === null ? {} : { id: { in: roomIds } }) },
              select: { id: true, roomNumber: true },
              orderBy: { roomNumber: "asc" },
              take: 10001,
            }),
            tx.hotelRevenueNote.findMany({
              where: { hotelId, ...roomFilter },
              select: { accountKey: true, notes: true },
            }),
            tx.hotelServiceCategory.findMany({
              where: { hotelId, status: "ACTIVE" },
              select: { id: true, name: true, sortOrder: true },
              orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
            }),
            tx.hotelRevenueDebtCarryover.findMany({
              where: { hotelId, ...roomFilter },
              select: { accountKey: true, sourceMonth: true, targetMonth: true, amount: true },
            }),
            typeof (tx as { directBookingHold?: { findMany?: unknown } }).directBookingHold
              ?.findMany === "function"
              ? tx.directBookingHold.findMany({
                  where: {
                    hotelId,
                    status: "PAID",
                    settledAt: instantWindow,
                    ...(roomIds === null ? {} : { rooms: { some: { roomId: { in: roomIds } } } }),
                  },
                  select: {
                    code: true,
                    depositPercent: true,
                    depositAmount: true,
                    settledAt: true,
                    settlementRef: true,
                    snapshot: true,
                    rooms: { select: { roomId: true }, take: 1 },
                  },
                  orderBy: [{ settledAt: "asc" }, { code: "asc" }],
                  take: 10001,
                })
              : Promise.resolve([]),
          ]);
          assertBookLimit(folios.length);
          assertBookLimit(deposits.length);
          assertBookLimit(manual.length);
          assertBookLimit(rooms.length);
          return {
            folios,
            deposits,
            manual,
            rooms,
            persistedNotes,
            serviceCategories,
            debtCarryovers,
            settledVietSageHolds,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );
      const noteMap = new Map<string, string | null>();
      for (const n of data.persistedNotes) {
        noteMap.set(n.accountKey, n.notes?.trim() || null);
      }
      const resolveAccountNote = (
        accountKey: string,
        legacyNote?: string | null,
      ): string | null => {
        if (noteMap.has(accountKey)) {
          return noteMap.get(accountKey) ?? null;
        }
        return legacyNote?.trim() || null;
      };
      const activeCategoryIds = new Set(data.serviceCategories.map((cat) => cat.id));
      const activeCategoryByName = new Map<string, string>();
      for (const cat of data.serviceCategories) {
        const normalized = normalizeServiceCategoryName(cat.name);
        if (!activeCategoryByName.has(normalized)) activeCategoryByName.set(normalized, cat.id);
      }
      const matchActiveManualCategoryId = (category: RevenueBookCategory): string | null => {
        if (category === "LAUNDRY") {
          const hit = data.serviceCategories.find((cat) =>
            /giat|laundry/.test(normalizeServiceCategoryName(cat.name)),
          );
          return hit?.id ?? null;
        }
        if (category === "MINIBAR") {
          const hit = data.serviceCategories.find((cat) =>
            /minibar|nuoc uong|beverage|do uong/.test(normalizeServiceCategoryName(cat.name)),
          );
          return hit?.id ?? null;
        }
        return null;
      };
      const resolveFolioItemServiceCategoryId = (
        item: (typeof data.folios)[number]["items"][number],
      ): string | null => {
        const directCategoryId = item.serviceItem?.category?.id ?? item.serviceItem?.categoryId;
        if (directCategoryId)
          return activeCategoryIds.has(directCategoryId) ? directCategoryId : null;
        const reqCategoryId =
          item.guestRequest?.serviceItem?.category?.id ??
          item.guestRequest?.serviceItem?.categoryId;
        if (reqCategoryId) return activeCategoryIds.has(reqCategoryId) ? reqCategoryId : null;
        const snapshotName = jsonText(item.billingSourceSnapshot, "categoryName");
        if (snapshotName) {
          const matched = activeCategoryByName.get(normalizeServiceCategoryName(snapshotName));
          if (matched) return matched;
        }
        return null;
      };
      const accounts: BookAccount[] = [];
      for (const folio of data.folios) {
        if (folio.currency !== "VND")
          throw new BadRequestException(
            "Báo cáo hiện hỗ trợ VND. Vui lòng đối soát riêng hồ sơ dùng loại tiền khác.",
          );
        const isChannelBooking = isSalesChannelBooking(folio.stay.reservation);
        const charges: MoneyEvent[] = [];
        for (const item of folio.items) {
          const linkedCategoryName =
            item.serviceItem?.category?.name ??
            item.guestRequest?.serviceItem?.category?.name ??
            jsonText(item.billingSourceSnapshot, "categoryName");
          const baseCategory = isBreakfastCharge(item)
            ? "BREAKFAST"
            : revenueCategory(
                item.itemType,
                linkedCategoryName ?? item.nameSnapshot,
                jsonText(item.metadataSnapshotJson, "reportCategory"),
              );
          const category = isChannelBooking && baseCategory === "ROOM" ? "CHANNEL" : baseCategory;
          const serviceCategoryId =
            category === "ROOM" || category === "CHANNEL" || category === "BREAKFAST"
              ? null
              : resolveFolioItemServiceCategoryId(item);
          const amount =
            item.itemType === "DISCOUNT"
              ? new Prisma.Decimal(
                  item.discountAmountSnapshot.isZero()
                    ? item.totalSnapshot
                    : item.discountAmountSnapshot,
                )
                  .abs()
                  .neg()
              : item.totalSnapshot;
          const snapshot = item.billingSourceSnapshot;
          const breakfast =
            category === "BREAKFAST"
              ? {
                  description:
                    item.sourceType === "ROOM"
                      ? `${item.nameSnapshot} × ${item.quantity}`
                      : item.descriptionSnapshot || item.nameSnapshot,
                  isPrepaid: item.sourceType === "ROOM",
                  serviceDate: jsonText(snapshot, "serviceDate"),
                  servingSlot: jsonText(snapshot, "servingSlot"),
                  deliveryMode: jsonText(snapshot, "deliveryMode"),
                  includedPortions: Math.trunc(jsonNumber(snapshot, "includedPortions")),
                }
              : undefined;
          charges.push({ date: item.postedAt, amount, category, serviceCategoryId, breakfast });
          if (item.voidedAt && item.voidedAt < end)
            charges.push({
              date: item.voidedAt,
              amount: amount.neg(),
              category,
              serviceCategoryId,
              breakfast,
            });
        }
        const collections: MoneyEvent[] = [];
        for (const payment of folio.payments) {
          if (jsonText(payment.metadataJson, "source") === "booking_deposit") continue;
          if (!payment.confirmedAt) continue;
          const paymentSplitGroupId = jsonText(payment.metadataJson, "splitGroupId");
          const paymentChangeAmount = jsonNumber(payment.metadataJson, "changeAmount");
          if (payment.paidAmount.gt(0)) {
            collections.push({
              id: payment.id,
              date: payment.confirmedAt,
              amount: payment.paidAmount,
              method: payment.method,
              reference: payment.paymentNumber,
              ...(paymentSplitGroupId
                ? { splitGroupId: `folio:${folio.id}:${paymentSplitGroupId}` }
                : {}),
              ...(paymentChangeAmount > 0 ? { changeAmount: paymentChangeAmount } : {}),
            });
          }
          if (payment.refundedAmount.gt(0)) {
            const refundTotal = payment.transactions.reduce(
              (sum, event) => sum.add(event.amount),
              new Prisma.Decimal(0),
            );
            if (!refundTotal.equals(payment.refundedAmount))
              throw new BadRequestException(
                `Khoản hoàn tiền của thanh toán ${payment.paymentNumber ?? payment.id} (hồ sơ ${folio.folioNumber}) chưa có lịch sử giao dịch đầy đủ. Vui lòng đối soát khoản hoàn tiền trước khi xuất báo cáo.`,
              );
            for (const refund of payment.transactions) {
              collections.push({
                id: refund.id,
                date: refund.processedAt ?? refund.createdAt,
                amount: refund.amount.neg(),
                method: payment.method,
                reference: payment.paymentNumber,
                isRefund: true,
                ...(paymentSplitGroupId
                  ? { splitGroupId: `folio:${folio.id}:${paymentSplitGroupId}` }
                  : {}),
              });
            }
          }
        }
        for (const receivable of folio.hotelReceivables) {
          const methodsByTimestamp = new Map<string, Set<string>>();
          for (const collection of receivable.collections) {
            const tsKey = collection.collectedAt.toISOString();
            const set = methodsByTimestamp.get(tsKey) ?? new Set<string>();
            set.add(collection.paymentMethod);
            methodsByTimestamp.set(tsKey, set);
          }
          for (const collection of receivable.collections) {
            const tsKey = collection.collectedAt.toISOString();
            const isTimestampSplit = (methodsByTimestamp.get(tsKey)?.size ?? 0) > 1;
            collections.push({
              id: collection.id,
              date: collection.collectedAt,
              amount: collection.collectedAmount,
              method: collection.paymentMethod,
              reference: collection.reference,
              ...(isTimestampSplit ? { splitGroupId: `receivable:${receivable.id}:${tsKey}` } : {}),
            });
            if (collection.isVoided) {
              if (!collection.voidedAt)
                throw new BadRequestException(
                  `Khoản thu nợ đã hủy ${collection.reference ?? collection.id} (hồ sơ ${folio.folioNumber}) thiếu ngày điều chỉnh. Vui lòng đối soát trước khi xuất báo cáo.`,
                );
              collections.push({
                id: `${collection.id}:void`,
                date: collection.voidedAt,
                amount: collection.collectedAmount.neg(),
                method: collection.paymentMethod,
                reference: collection.reference,
              });
            }
          }
        }
        const openReceivable =
          folio.hotelReceivables.find(
            (rec) =>
              rec.status !== "WRITTEN_OFF" &&
              (rec.outstandingAmount.gt(0) ||
                rec.status === "OPEN" ||
                rec.status === "PARTIALLY_COLLECTED"),
          ) ??
          folio.hotelReceivables.find((rec) => rec.status === "WRITTEN_OFF") ??
          null;
        const folioAccountId = `folio:${folio.id}`;
        const stayModeSuffix =
          folio.stay.billingMode === "HOURLY"
            ? folio.stay.hourlyDurationHours
              ? ` (Theo giờ · ${folio.stay.hourlyDurationHours}h)`
              : " (Theo giờ)"
            : "";
        accounts.push({
          id: folioAccountId,
          source: "FOLIO",
          date: toYmd(folio.openedAt, timeZone),
          roomId: folio.roomId,
          roomNumber: folio.room.roomNumber,
          documentNumber: folio.folioNumber,
          description: `${folio.stay.guestDisplayName}${stayModeSuffix}`,
          category: null,
          amount: null,
          notes: resolveAccountNote(folioAccountId, null),
          declarationStatus: folio.stay.kbttGuestDeclarations[0]?.status ?? null,
          version: null,
          voidedAt: folio.voidedAt?.toISOString() ?? null,
          ...(openReceivable
            ? {
                hasOpenReceivable: true,
                receivableStatus: openReceivable.status,
                receivableNotes: openReceivable.notes ?? null,
              }
            : {}),
          charges,
          collections,
          adjustments: folio.bookingPaymentAllocations.map((allocation) => ({
            date: allocation.allocatedAt,
            amount: allocation.allocatedAmount.neg(),
          })),
        });
      }
      const depositGroups = new Map<string, typeof data.deposits>();
      const standaloneDeposits: typeof data.deposits = [];
      for (const deposit of data.deposits) {
        if (deposit.status === "REFUNDED") {
          const depositDocRef = deposit.reservation?.reservationCode
            ? `${deposit.reservation.reservationCode} (${deposit.transactionReference ?? deposit.id})`
            : (deposit.transactionReference ?? deposit.id);
          throw new BadRequestException(
            `Khoản đặt cọc ${depositDocRef} đã hoàn nhưng chưa có ngày hoàn chi tiết. Vui lòng đối soát khoản cọc trước khi xuất báo cáo.`,
          );
        }
        const splitKey = extractSplitKey(
          (deposit as { idempotencyKey?: string | null }).idempotencyKey,
        );
        if (splitKey) {
          const groupKey = `${deposit.reservationId ?? deposit.groupId ?? ""}:${splitKey}`;
          const list = depositGroups.get(groupKey) ?? [];
          list.push(deposit);
          depositGroups.set(groupKey, list);
        } else {
          standaloneDeposits.push(deposit);
        }
      }
      for (const deposit of standaloneDeposits) {
        const depositAccountId = `deposit:${deposit.id}`;
        accounts.push({
          id: depositAccountId,
          source: "DEPOSIT",
          date: toYmd(deposit.receivedAt, timeZone),
          roomId: deposit.reservation?.roomId ?? null,
          roomNumber: deposit.reservation?.room?.roomNumber ?? null,
          documentNumber: deposit.reservation?.reservationCode ?? deposit.transactionReference,
          description: `Tiền đặt cọc${deposit.reservation?.guestDisplayName ? ` · ${deposit.reservation.guestDisplayName}` : ""}`,
          category: null,
          amount: null,
          notes: resolveAccountNote(depositAccountId, deposit.notes),
          declarationStatus: null,
          version: null,
          voidedAt: null,
          charges: [],
          collections: [
            {
              id: deposit.id,
              date: deposit.receivedAt,
              amount: deposit.receivedAmount,
              method: deposit.paymentMethod,
              reference: deposit.transactionReference,
            },
          ],
          adjustments: deposit.allocations.map((allocation) => ({
            date: allocation.allocatedAt,
            amount: allocation.allocatedAmount,
          })),
        });
      }
      for (const [groupKey, groupList] of depositGroups.entries()) {
        const primary = groupList[0];
        const isSplitGroup = groupList.length > 1;
        const splitGroupId = isSplitGroup ? `deposit:${groupKey}` : null;
        const depositGroupAccountId = isSplitGroup
          ? `deposit:split:${groupKey}`
          : `deposit:${primary.id}`;
        accounts.push({
          id: depositGroupAccountId,
          source: "DEPOSIT",
          date: toYmd(primary.receivedAt, timeZone),
          roomId: primary.reservation?.roomId ?? null,
          roomNumber: primary.reservation?.room?.roomNumber ?? null,
          documentNumber: primary.reservation?.reservationCode ?? primary.transactionReference,
          description: `Tiền đặt cọc${primary.reservation?.guestDisplayName ? ` · ${primary.reservation.guestDisplayName}` : ""}`,
          category: null,
          amount: null,
          notes: resolveAccountNote(
            depositGroupAccountId,
            groupList.map((item) => item.notes).find(Boolean) ?? null,
          ),
          declarationStatus: null,
          version: null,
          voidedAt: null,
          charges: [],
          collections: groupList.map((item) => ({
            id: item.id,
            date: item.receivedAt,
            amount: item.receivedAmount,
            method: item.paymentMethod,
            reference: item.transactionReference,
            ...(splitGroupId ? { splitGroupId } : {}),
          })),
          adjustments: groupList.flatMap((item) =>
            item.allocations.map((allocation) => ({
              date: allocation.allocatedAt,
              amount: allocation.allocatedAmount,
            })),
          ),
        });
      }
      for (const hold of data.settledVietSageHolds) {
        if (!hold.settledAt) continue;
        const snap = (hold.snapshot ?? {}) as { guestName?: string };
        const accountId = `vietsage-settlement:${hold.code}`;
        const guestSuffix = snap.guestName ? ` · ${snap.guestName}` : "";
        accounts.push({
          id: accountId,
          source: "DEPOSIT",
          date: toYmd(hold.settledAt, timeZone),
          roomId: hold.rooms[0]?.roomId ?? null,
          roomNumber: null,
          documentNumber: hold.settlementRef ?? hold.code,
          description: `VietSage tất toán thu hộ ${hold.depositPercent}% (${hold.code}${guestSuffix})`,
          category: null,
          amount: null,
          notes: `Tự động ghi nhận từ tất toán SePay VietSage · Mã GD: ${hold.settlementRef ?? "—"} (Khóa chỉnh sửa)`,
          declarationStatus: null,
          version: null,
          voidedAt: null,
          charges: [],
          collections: [
            {
              id: accountId,
              date: hold.settledAt,
              amount: new Prisma.Decimal(hold.depositAmount),
              method: "BANK_TRANSFER",
              reference: hold.settlementRef,
            },
          ],
          adjustments: [
            {
              date: hold.settledAt,
              amount: new Prisma.Decimal(hold.depositAmount),
            },
          ],
        });
      }
      for (const entry of data.manual) {
        const businessDate = entry.date.toISOString().slice(0, 10);
        const category = entry.category as RevenueBookCategory;
        const serviceCategoryId =
          category === "ROOM" ? null : matchActiveManualCategoryId(category);
        const charges: MoneyEvent[] = [
          {
            date: startOfPlainDate(businessDate, timeZone),
            amount: entry.amount,
            category,
            serviceCategoryId,
          },
        ];
        if (entry.voidedAt)
          charges.push({
            date: new Date(Math.max(entry.voidedAt.getTime(), charges[0].date.getTime())),
            amount: entry.amount.neg(),
            category,
            serviceCategoryId,
          });
        accounts.push({
          id: entry.id,
          source: "MANUAL",
          date: businessDate,
          roomId: entry.roomId,
          roomNumber: entry.roomNumberSnapshot,
          documentNumber: entry.documentNumber,
          description: entry.description,
          category,
          amount: entry.amount.toNumber(),
          notes: resolveAccountNote(entry.id, entry.notes),
          declarationStatus: null,
          version: entry.version,
          voidedAt: entry.voidedAt?.toISOString() ?? null,
          charges,
          collections: entry.collections.map((collection) => {
            const splitKey = extractSplitKey(collection.idempotencyKey);
            return {
              id: collection.id,
              date: collection.receivedAt,
              amount: collection.amount,
              method: collection.method,
              reference: collection.reference,
              ...(splitKey ? { splitGroupId: `manual:${entry.id}:${splitKey}` } : {}),
            };
          }),
        });
      }
      const fromMonth = from.slice(0, 7);
      const toMonth = to.slice(0, 7);
      const receivableByAccountId = new Map<string, string>();
      for (const folio of data.folios) {
        const openReceivable = folio.hotelReceivables.find(
          (r) => r.status !== "WRITTEN_OFF" && r.outstandingAmount.gt(0),
        );
        if (openReceivable) {
          receivableByAccountId.set(`folio:${folio.id}`, openReceivable.id);
        }
      }
      const rawEntries = accounts
        .map((account) => projectBookAccount(account, start, end, timeZone))
        .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
        .map((entry) => {
          const deferredOut = data.debtCarryovers.find(
            (c) =>
              c.accountKey === entry.id && c.sourceMonth >= fromMonth && c.sourceMonth <= toMonth,
          );
          const deferredIn = data.debtCarryovers.find(
            (c) =>
              c.accountKey === entry.id && c.targetMonth >= fromMonth && c.targetMonth <= toMonth,
          );
          const deferredOutAmount =
            deferredOut && entry.carryForwardBalance > 0
              ? Math.min(Number(deferredOut.amount), entry.carryForwardBalance)
              : 0;
          const remainingCarryForward =
            deferredOutAmount > 0
              ? Math.max(
                  0,
                  new Prisma.Decimal(entry.carryForwardBalance).sub(deferredOutAmount).toNumber(),
                )
              : entry.carryForwardBalance;
          const remainingClosing =
            deferredOutAmount > 0 && entry.closingBalance > 0
              ? Math.max(
                  0,
                  new Prisma.Decimal(entry.closingBalance).sub(deferredOutAmount).toNumber(),
                )
              : entry.closingBalance;
          return {
            ...entry,
            closingBalance: remainingClosing,
            carryForwardBalance: remainingCarryForward,
            deferredFromMonth: deferredIn?.sourceMonth ?? null,
            deferredToMonth: deferredOut?.targetMonth ?? null,
            deferredOutAmount,
            receivableId: receivableByAccountId.get(entry.id) ?? null,
          };
        })
        .filter((entry) => {
          const hasInPeriodActivity =
            entry.revenueLines.length > 0 ||
            entry.collections.length > 0 ||
            entry.balanceAdjustment !== 0;
          if (hasInPeriodActivity) return true;
          return Boolean(entry.deferredFromMonth) && entry.carryForwardBalance > 0;
        })
        .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
      assertBookLimit(rawEntries.length);
      const entries = filterRevenueBookEntries(rawEntries, query);
      const allowFrontdeskEdit = await this.isFrontdeskEditAllowed(hotelId);
      const isOwner = this.isOwnerActor(actor);
      const canManage = this.canManageBook(actor);
      return {
        hotelId,
        hotelName: scope.hotel.name,
        timeZone,
        currency: "VND",
        from,
        to,
        entries,
        summary: totalRevenueBook(entries),
        serviceCategories: [
          BREAKFAST_REVENUE_CATEGORY,
          ...data.serviceCategories.map((category) =>
            normalizeServiceCategoryName(category.name) === "an sang"
              ? { ...category, name: `${category.name} (dịch vụ)` }
              : category,
          ),
        ],
        rooms: data.rooms.map((room) => ({ id: room.id, number: room.roomNumber })),
        canManage,
        canOwnerEdit: isOwner || (canManage && allowFrontdeskEdit),
        canToggleFrontdeskEdit: isOwner,
        allowFrontdeskEdit,
        canImportExcel: isOwner,
      };
    } catch (error) {
      return this.storageError(error);
    }
  }

  private extractAllowFrontdeskEdit(brandSettings: unknown): boolean {
    if (!brandSettings || typeof brandSettings !== "object" || Array.isArray(brandSettings)) {
      return false;
    }
    return (brandSettings as Record<string, unknown>).allowFrontdeskRevenueBookEdit === true;
  }

  private async isFrontdeskEditAllowed(hotelId: string): Promise<boolean> {
    const hotelModel = (
      this.prisma as unknown as {
        hotel?: {
          findUnique?: (args: {
            where: { id: string };
            select: { brandSettings: true };
          }) => Promise<{ brandSettings: unknown } | null>;
        };
      }
    ).hotel;
    if (!hotelModel?.findUnique) return false;
    const record = await hotelModel.findUnique({
      where: { id: hotelId },
      select: { brandSettings: true },
    });
    return this.extractAllowFrontdeskEdit(record?.brandSettings);
  }

  private isOwnerActor(actor: { isSuperAdmin?: boolean; isTenantOwner?: boolean }): boolean {
    return actor.isSuperAdmin === true || actor.isTenantOwner === true;
  }

  private canManageBook(actor: {
    isSuperAdmin?: boolean;
    isTenantOwner?: boolean;
    permissions?: Set<string>;
  }): boolean {
    return (
      actor.isSuperAdmin === true ||
      actor.isTenantOwner === true ||
      actor.permissions?.has("hotel.billing.manage") === true
    );
  }

  private async assertCanOwnerEditBook(userId: string, roleId: string, hotelId: string) {
    const scope = await this.access.resolveRoomScope(userId, roleId, hotelId);
    const actor = await this.access.loadActorContext(userId, roleId);
    if (this.isOwnerActor(actor)) {
      return { scope, actor };
    }
    if (this.canManageBook(actor) && (await this.isFrontdeskEditAllowed(hotelId))) {
      return { scope, actor };
    }
    throw new ForbiddenException("Chỉ chủ khách sạn mới được chỉnh sửa trực tiếp sổ doanh thu.");
  }

  async toggleFrontdeskEditPermission(
    userId: string,
    roleId: string,
    hotelId: string,
    input: ToggleFrontdeskRevenueEdit,
  ) {
    const scope = await this.access.resolveRoomScope(userId, roleId, hotelId);
    const actor = await this.access.loadActorContext(userId, roleId);
    if (!this.isOwnerActor(actor)) {
      throw new ForbiddenException(
        "Chỉ chủ khách sạn mới được thay đổi quyền sửa sổ doanh thu của lễ tân.",
      );
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        const hotel = await tx.hotel.findUnique({
          where: { id: hotelId },
          select: { id: true, tenantId: true, brandSettings: true },
        });
        if (!hotel) throw new NotFoundException("Không tìm thấy khách sạn.");
        const currentSettings =
          hotel.brandSettings &&
          typeof hotel.brandSettings === "object" &&
          !Array.isArray(hotel.brandSettings)
            ? { ...(hotel.brandSettings as Record<string, unknown>) }
            : {};
        const before = currentSettings.allowFrontdeskRevenueBookEdit === true;
        const nextSettings: Prisma.InputJsonObject = {
          ...(currentSettings as Prisma.InputJsonObject),
          allowFrontdeskRevenueBookEdit: input.allowFrontdeskEdit,
        };
        await tx.hotel.update({
          where: { id: hotelId },
          data: { brandSettings: nextSettings },
        });
        await this.audit(
          tx,
          userId,
          scope.hotel.tenantId,
          hotelId,
          "HOTEL_REVENUE_BOOK_FRONTDESK_EDIT_TOGGLED",
          {
            hotelId,
            before,
            after: input.allowFrontdeskEdit,
          },
        );
        return { allowFrontdeskEdit: input.allowFrontdeskEdit };
      });
    } catch (error) {
      return this.storageError(error);
    }
  }

  private async assertCanManageBook(userId: string, roleId: string, hotelId: string) {
    const scope = await this.access.resolveRoomScope(userId, roleId, hotelId);
    const actor = await this.access.loadActorContext(userId, roleId);
    if (!this.canManageBook(actor)) {
      throw new ForbiddenException("Không có quyền quản lý sổ doanh thu.");
    }
    return { scope, actor };
  }

  private async room(scope: HotelRoomScope, roomId?: string | null) {
    this.access.assertRoomAccess(scope, roomId);
    if (!roomId) return null;
    const room = await this.prisma.room.findFirst({
      where: { id: roomId, hotelId: scope.hotel.id },
      select: { roomNumber: true },
    });
    if (!room) throw new NotFoundException("Không tìm thấy phòng trong khách sạn này");
    return room.roomNumber;
  }
  private collectionTime(receivedAt: string) {
    const date = new Date(receivedAt);
    if (date.getTime() > Date.now() + 60_000)
      throw new BadRequestException("Ngày nhận tiền không được ở tương lai");
    return date;
  }
  private async audit(
    tx: Prisma.TransactionClient,
    actorId: string,
    tenantId: string,
    id: string,
    action: string,
    metadata: Prisma.InputJsonObject,
  ) {
    await tx.auditLog.create({
      data: { actorId, tenantId, entityType: "HotelRevenueEntry", entityId: id, action, metadata },
    });
  }
  private storageError(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2021" || error.code === "P2022")
        throw new ServiceUnavailableException(
          "Sổ doanh thu cần được cập nhật dữ liệu trước khi sử dụng. Vui lòng liên hệ quản trị viên.",
        );
      if (error.code === "P2034") throw changed();
    }
    throw error;
  }
  private assertReplay(
    hash: string,
    existing: { requestHash: string; id: string; version?: number },
  ) {
    if (hash !== existing.requestHash)
      throw new ConflictException(
        "Yêu cầu đã được dùng cho nội dung khác. Vui lòng tải lại và thử lại.",
      );
  }
  async create(userId: string, roleId: string, hotelId: string, input: CreateRevenueEntry) {
    const { scope } = await this.assertCanOwnerEditBook(userId, roleId, hotelId);
    const roomNumberSnapshot = await this.room(scope, input.roomId);
    const requestHash = fingerprint(input);
    if (input.collection) this.collectionTime(input.collection.receivedAt);
    const collectionLegs = input.collection ? normalizeRevenueCollectionLegs(input.collection) : [];
    const collectionCreateData =
      input.collection && collectionLegs.length > 0
        ? collectionLegs.length === 1
          ? {
              amount: collectionLegs[0].amount,
              method: collectionLegs[0].method,
              receivedAt: new Date(input.collection.receivedAt),
              reference: input.collection.reference || null,
              destinationAccount: collectionLegs[0].destinationAccount,
              idempotencyKey: `initial:${requestHash}`,
              requestHash: fingerprint(input.collection),
              createdByUserId: userId,
            }
          : collectionLegs.map((leg, idx) => ({
              amount: leg.amount,
              method: leg.method,
              receivedAt: new Date(input.collection!.receivedAt),
              reference: input.collection!.reference || null,
              destinationAccount: leg.destinationAccount,
              idempotencyKey: `split:${requestHash.slice(0, 48)}:${idx}`,
              requestHash: fingerprint({ ...input.collection, splitIndex: idx }),
              createdByUserId: userId,
            }))
        : undefined;
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const existing = await tx.hotelRevenueEntry.findUnique({
            where: { hotelId_idempotencyKey: { hotelId, idempotencyKey: input.idempotencyKey } },
          });
          if (existing) {
            this.access.assertRoomAccess(scope, existing.roomId);
            this.assertReplay(requestHash, existing);
            return { id: existing.id, version: existing.version };
          }
          const entry = await tx.hotelRevenueEntry.create({
            data: {
              hotelId,
              roomId: input.roomId || null,
              roomNumberSnapshot,
              date: plainDate(input.date),
              description: input.description,
              category: input.category,
              amount: input.amount,
              documentNumber: input.documentNumber || null,
              notes: input.notes || null,
              idempotencyKey: input.idempotencyKey,
              requestHash,
              createdByUserId: userId,
              ...(collectionCreateData ? { collections: { create: collectionCreateData } } : {}),
            },
          });
          await this.audit(
            tx,
            userId,
            scope.hotel.tenantId,
            entry.id,
            "HOTEL_REVENUE_ENTRY_CREATED",
            { hotelId, input },
          );
          return { id: entry.id, version: entry.version };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const existing = await this.prisma.hotelRevenueEntry.findUnique({
          where: { hotelId_idempotencyKey: { hotelId, idempotencyKey: input.idempotencyKey } },
        });
        if (existing) {
          this.access.assertRoomAccess(scope, existing.roomId);
          this.assertReplay(requestHash, existing);
          return { id: existing.id, version: existing.version };
        }
      }
      return this.storageError(error);
    }
  }
  private async lockedEntry(tx: Prisma.TransactionClient, scope: HotelRoomScope, id: string) {
    const locked = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM "HotelRevenueEntry" WHERE id = ${id} AND "hotelId" = ${scope.hotel.id} FOR UPDATE`;
    if (!locked.length) throw new NotFoundException("Không tìm thấy khoản phát sinh");
    const entry = await tx.hotelRevenueEntry.findFirst({
      where: { id, hotelId: scope.hotel.id },
      include: { collections: true },
    });
    if (!entry) throw new NotFoundException("Không tìm thấy khoản phát sinh");
    this.access.assertRoomAccess(scope, entry.roomId);
    return entry;
  }
  async update(
    userId: string,
    roleId: string,
    hotelId: string,
    id: string,
    input: UpdateRevenueEntry,
  ) {
    const { scope } = await this.assertCanOwnerEditBook(userId, roleId, hotelId);
    const roomNumberSnapshot = await this.room(scope, input.roomId);
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const entry = await this.lockedEntry(tx, scope, id);
          if (entry.version !== input.version) throw changed();
          if (entry.voidedAt)
            throw new BadRequestException("Khoản phát sinh đã hủy không thể chỉnh sửa");
          if (!entry.amount.equals(new Prisma.Decimal(input.amount))) {
            throw new BadRequestException(
              "Không được chỉnh sửa số tiền của khoản đã ghi nhận. Nếu sai số tiền, vui lòng hủy khoản và tạo khoản mới.",
            );
          }
          const entryDate = entry.date.toISOString().slice(0, 10);
          if (entryDate !== input.date || entry.category !== input.category) {
            throw new BadRequestException(
              "Không được chỉnh sửa ngày phát sinh hoặc nhóm doanh thu của khoản đã ghi nhận. Vui lòng hủy khoản và tạo khoản mới.",
            );
          }
          const updated = await tx.hotelRevenueEntry.update({
            where: { id },
            data: {
              description: input.description,
              roomId: input.roomId || null,
              roomNumberSnapshot,
              documentNumber: input.documentNumber || null,
              notes: input.notes || null,
              version: { increment: 1 },
            },
          });
          await this.audit(tx, userId, scope.hotel.tenantId, id, "HOTEL_REVENUE_ENTRY_UPDATED", {
            hotelId,
            before: {
              date: entryDate,
              description: entry.description,
              category: entry.category,
              amount: entry.amount.toString(),
              roomId: entry.roomId,
              documentNumber: entry.documentNumber,
              notes: entry.notes,
              version: entry.version,
            },
            after: {
              ...input,
              date: entryDate,
              category: entry.category,
              amount: entry.amount.toNumber(),
            },
          });
          return { id, version: updated.version };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      return this.storageError(error);
    }
  }
  async collect(
    userId: string,
    roleId: string,
    hotelId: string,
    id: string,
    input: CollectRevenueEntry,
  ) {
    const { scope } = await this.assertCanManageBook(userId, roleId, hotelId);
    const receivedAt = this.collectionTime(input.receivedAt);
    const requestHash = fingerprint({ entryId: id, ...input });
    const legs = normalizeRevenueCollectionLegs(input);
    const isMultiSplit = legs.length > 1;
    const totalAmount = legs.reduce(
      (sum, leg) => sum.add(new Prisma.Decimal(leg.amount)),
      new Prisma.Decimal(0),
    );
    const safeKeyBase = input.idempotencyKey.slice(0, 100);
    const primaryKey = isMultiSplit ? `split:${safeKeyBase}:0` : input.idempotencyKey;
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const entry = await this.lockedEntry(tx, scope, id);
          const existing = await tx.hotelRevenueCollection.findUnique({
            where: { hotelId_idempotencyKey: { hotelId, idempotencyKey: primaryKey } },
          });
          if (existing) {
            this.assertReplay(requestHash, existing);
            return { id, version: entry.version };
          }
          if (entry.version !== input.version) throw changed();
          if (entry.voidedAt)
            throw new BadRequestException("Khoản phát sinh đã hủy không thể thu tiền");
          const collected = entry.collections.reduce(
            (sum, value) => sum.add(value.amount),
            new Prisma.Decimal(0),
          );
          if (collected.add(totalAmount).gt(entry.amount))
            throw new BadRequestException("Số tiền thu vượt quá số còn phải thu");
          if (isMultiSplit) {
            for (let idx = 0; idx < legs.length; idx++) {
              const leg = legs[idx];
              await tx.hotelRevenueCollection.create({
                data: {
                  hotelId,
                  entryId: id,
                  amount: leg.amount,
                  method: leg.method,
                  receivedAt,
                  reference: input.reference || null,
                  destinationAccount: leg.destinationAccount,
                  idempotencyKey: `split:${safeKeyBase}:${idx}`,
                  requestHash,
                  createdByUserId: userId,
                },
              });
            }
          } else {
            await tx.hotelRevenueCollection.create({
              data: {
                hotelId,
                entryId: id,
                amount: legs[0].amount,
                method: legs[0].method,
                receivedAt,
                reference: input.reference || null,
                destinationAccount: legs[0].destinationAccount,
                idempotencyKey: input.idempotencyKey,
                requestHash,
                createdByUserId: userId,
              },
            });
          }
          const updated = await tx.hotelRevenueEntry.update({
            where: { id },
            data: { version: { increment: 1 } },
          });
          await this.audit(tx, userId, scope.hotel.tenantId, id, "HOTEL_REVENUE_ENTRY_COLLECTED", {
            hotelId,
            input,
          });
          return { id, version: updated.version };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const existing = await this.prisma.hotelRevenueCollection.findUnique({
          where: { hotelId_idempotencyKey: { hotelId, idempotencyKey: primaryKey } },
        });
        if (existing) {
          this.assertReplay(requestHash, existing);
          const entry = await this.prisma.hotelRevenueEntry.findFirst({ where: { id, hotelId } });
          if (entry) {
            this.access.assertRoomAccess(scope, entry.roomId);
            return { id, version: entry.version };
          }
        }
      }
      return this.storageError(error);
    }
  }
  async void(userId: string, roleId: string, hotelId: string, id: string, input: VoidRevenueEntry) {
    const { scope } = await this.assertCanOwnerEditBook(userId, roleId, hotelId);
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const entry = await this.lockedEntry(tx, scope, id);
          if (entry.voidedAt) return { id, version: entry.version };
          if (entry.version !== input.version) throw changed();
          if (entry.collections.length)
            throw new BadRequestException(
              "Khoản này đã có tiền thu. Vui lòng đối soát và xử lý hoàn tiền với quản lý trước khi hủy.",
            );
          const updated = await tx.hotelRevenueEntry.update({
            where: { id },
            data: { voidedAt: new Date(), voidReason: input.reason, version: { increment: 1 } },
          });
          await this.audit(tx, userId, scope.hotel.tenantId, id, "HOTEL_REVENUE_ENTRY_VOIDED", {
            hotelId,
            reason: input.reason,
          });
          return { id, version: updated.version };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      return this.storageError(error);
    }
  }

  async updateNote(userId: string, roleId: string, hotelId: string, input: UpdateRevenueNote) {
    if (input.accountKey.startsWith("vietsage-settlement:")) {
      throw new ForbiddenException(
        "Khoản tất toán thu hộ VietSage là dữ liệu đối soát hệ thống, không thể chỉnh sửa.",
      );
    }
    const { scope } = await this.assertCanManageBook(userId, roleId, hotelId);
    const cleanNote = input.notes?.trim() || "";
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          let authoritativeRoomId: string | null = null;
          let legacyNote: string | null = null;

          if (input.accountKey.startsWith("folio:")) {
            const folioId = input.accountKey.slice("folio:".length);
            const folio = await tx.folio.findFirst({
              where: { id: folioId, hotelId },
              select: { id: true, roomId: true },
            });
            if (!folio) {
              throw new NotFoundException("Không tìm thấy hồ sơ thanh toán thuộc khách sạn này");
            }
            authoritativeRoomId = folio.roomId;
            legacyNote = null;
          } else if (input.accountKey.startsWith("deposit:")) {
            if (input.accountKey.startsWith("deposit:split:")) {
              const groupKey = input.accountKey.slice("deposit:split:".length);
              const colonIdx = groupKey.lastIndexOf(":");
              const targetEntityId = colonIdx >= 0 ? groupKey.slice(0, colonIdx) : "";
              const splitKey = colonIdx >= 0 ? groupKey.slice(colonIdx + 1) : groupKey;

              const depositWhere: Prisma.BookingPaymentWhereInput = {
                hotelId,
                idempotencyKey: { startsWith: `split:${splitKey}:` },
              };
              if (targetEntityId) {
                depositWhere.OR = [{ reservationId: targetEntityId }, { groupId: targetEntityId }];
              } else {
                depositWhere.reservationId = null;
                depositWhere.groupId = null;
              }

              const deposit = await tx.bookingPayment.findFirst({
                where: depositWhere,
                select: {
                  id: true,
                  notes: true,
                  reservationId: true,
                  groupId: true,
                  reservation: { select: { roomId: true } },
                },
              });
              if (!deposit) {
                throw new NotFoundException("Không tìm thấy khoản đặt cọc thuộc khách sạn này");
              }
              authoritativeRoomId = deposit.reservation?.roomId ?? null;
              legacyNote = deposit.notes?.trim() || null;

              await tx.bookingPayment.updateMany({
                where: depositWhere,
                data: { notes: cleanNote || null },
              });
            } else {
              const depositId = input.accountKey.slice("deposit:".length);
              const deposit = await tx.bookingPayment.findFirst({
                where: { id: depositId, hotelId },
                select: { id: true, notes: true, reservation: { select: { roomId: true } } },
              });
              if (!deposit) {
                throw new NotFoundException("Không tìm thấy khoản đặt cọc thuộc khách sạn này");
              }
              authoritativeRoomId = deposit.reservation?.roomId ?? null;
              legacyNote = deposit.notes?.trim() || null;

              await tx.bookingPayment.update({
                where: { id: deposit.id },
                data: { notes: cleanNote || null },
              });
            }
          } else {
            const manualEntry = await tx.hotelRevenueEntry.findFirst({
              where: { id: input.accountKey, hotelId },
              select: { id: true, roomId: true, notes: true },
            });
            if (!manualEntry) {
              throw new NotFoundException("Không tìm thấy khoản phát sinh thuộc khách sạn này");
            }
            authoritativeRoomId = manualEntry.roomId;
            legacyNote = manualEntry.notes?.trim() || null;
            await tx.hotelRevenueEntry.update({
              where: { id: manualEntry.id },
              data: { notes: cleanNote || null, version: { increment: 1 } },
            });
          }

          // Authoritatively check room access: user cannot update notes on rooms they are not permitted for
          this.access.assertRoomAccess(scope, authoritativeRoomId);

          // Concurrent overwrite protection: check expected prior note against current persisted or legacy note
          const existingNoteRecord = await tx.hotelRevenueNote.findUnique({
            where: { hotelId_accountKey: { hotelId, accountKey: input.accountKey } },
            select: { notes: true },
          });
          const currentPriorNote = existingNoteRecord
            ? existingNoteRecord.notes?.trim() || null
            : legacyNote;

          if (input.expectedPriorNote !== undefined) {
            const expected = input.expectedPriorNote?.trim() || null;
            if (currentPriorNote !== expected) {
              throw new ConflictException(
                "Ghi chú đã được cập nhật từ thiết bị khác. Vui lòng tải lại sổ doanh thu.",
              );
            }
          }

          await tx.hotelRevenueNote.upsert({
            where: { hotelId_accountKey: { hotelId, accountKey: input.accountKey } },
            create: {
              hotelId,
              accountKey: input.accountKey,
              roomId: authoritativeRoomId,
              notes: cleanNote,
              updatedByUserId: userId,
            },
            update: {
              roomId: authoritativeRoomId,
              notes: cleanNote,
              updatedByUserId: userId,
            },
          });
          await this.audit(
            tx,
            userId,
            scope.hotel.tenantId,
            input.accountKey,
            "HOTEL_REVENUE_NOTE_UPDATED",
            {
              hotelId,
              accountKey: input.accountKey,
              roomId: authoritativeRoomId,
              notes: cleanNote,
            },
          );
          return { accountKey: input.accountKey, notes: cleanNote };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      return this.storageError(error);
    }
  }

  async deferDebt(userId: string, roleId: string, hotelId: string, input: DeferRevenueDebt) {
    const { scope } = await this.assertCanManageBook(userId, roleId, hotelId);
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          let authoritativeRoomId: string | null = null;
          if (input.accountKey.startsWith("folio:")) {
            const folioId = input.accountKey.slice("folio:".length);
            const folio = await tx.folio.findFirst({
              where: { id: folioId, hotelId },
              select: { id: true, roomId: true },
            });
            if (!folio)
              throw new NotFoundException("Không tìm thấy hồ sơ lưu trú thuộc khách sạn này");
            authoritativeRoomId = folio.roomId;
          } else {
            const manualEntry = await tx.hotelRevenueEntry.findFirst({
              where: { id: input.accountKey, hotelId },
              select: { id: true, roomId: true, voidedAt: true },
            });
            if (!manualEntry)
              throw new NotFoundException("Không tìm thấy khoản phát sinh thuộc khách sạn này");
            if (manualEntry.voidedAt)
              throw new BadRequestException("Khoản phát sinh đã hủy không thể chuyển nợ");
            authoritativeRoomId = manualEntry.roomId;
          }
          this.access.assertRoomAccess(scope, authoritativeRoomId);

          const record = await tx.hotelRevenueDebtCarryover.upsert({
            where: {
              hotelId_accountKey_sourceMonth: {
                hotelId,
                accountKey: input.accountKey,
                sourceMonth: input.sourceMonth,
              },
            },
            create: {
              hotelId,
              accountKey: input.accountKey,
              sourceMonth: input.sourceMonth,
              targetMonth: input.targetMonth,
              roomId: authoritativeRoomId,
              amount: input.amount,
              notes: input.notes?.trim() || null,
              createdByUserId: userId,
            },
            update: {
              targetMonth: input.targetMonth,
              roomId: authoritativeRoomId,
              amount: input.amount,
              notes: input.notes?.trim() || null,
              createdByUserId: userId,
            },
          });
          await this.audit(
            tx,
            userId,
            scope.hotel.tenantId,
            input.accountKey,
            "HOTEL_REVENUE_DEBT_DEFERRED",
            {
              hotelId,
              accountKey: input.accountKey,
              sourceMonth: input.sourceMonth,
              targetMonth: input.targetMonth,
              amount: input.amount,
            },
          );
          return {
            id: record.id,
            accountKey: record.accountKey,
            sourceMonth: record.sourceMonth,
            targetMonth: record.targetMonth,
            amount: Number(record.amount),
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      return this.storageError(error);
    }
  }

  async cancelDeferDebt(
    userId: string,
    roleId: string,
    hotelId: string,
    input: CancelDeferRevenueDebt,
  ) {
    const { scope } = await this.assertCanManageBook(userId, roleId, hotelId);
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const existing = await tx.hotelRevenueDebtCarryover.findUnique({
            where: {
              hotelId_accountKey_sourceMonth: {
                hotelId,
                accountKey: input.accountKey,
                sourceMonth: input.sourceMonth,
              },
            },
          });
          if (!existing) {
            return {
              accountKey: input.accountKey,
              sourceMonth: input.sourceMonth,
              cancelled: false,
            };
          }
          this.access.assertRoomAccess(scope, existing.roomId);
          await tx.hotelRevenueDebtCarryover.delete({ where: { id: existing.id } });
          await this.audit(
            tx,
            userId,
            scope.hotel.tenantId,
            input.accountKey,
            "HOTEL_REVENUE_DEBT_DEFER_CANCELLED",
            {
              hotelId,
              accountKey: input.accountKey,
              sourceMonth: input.sourceMonth,
              targetMonth: existing.targetMonth,
            },
          );
          return { accountKey: input.accountKey, sourceMonth: input.sourceMonth, cancelled: true };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      return this.storageError(error);
    }
  }

  /** Open debts of the period, computed by the same projection as the book (never from client amounts). */
  private async openDebts(
    userId: string,
    roleId: string,
    hotelId: string,
    input: { from: string; to: string; accountKeys?: string[] },
  ) {
    const book = await this.getBook(userId, roleId, hotelId, { from: input.from, to: input.to });
    const wanted = input.accountKeys ? new Set(input.accountKeys) : null;
    const debts = book.entries.filter(
      (entry) =>
        (entry.source === "FOLIO" || entry.source === "MANUAL") &&
        !entry.voidedAt &&
        entry.carryForwardBalance > 0 &&
        (!wanted || wanted.has(entry.id)),
    );
    return debts;
  }

  private async appendNoteInTx(
    tx: Prisma.TransactionClient,
    hotelId: string,
    userId: string,
    entry: { id: string; roomId: string | null; notes: string | null },
    addition: string,
  ) {
    const existing = await tx.hotelRevenueNote.findUnique({
      where: { hotelId_accountKey: { hotelId, accountKey: entry.id } },
      select: { notes: true },
    });
    const current = (existing ? existing.notes : entry.notes)?.trim() ?? "";
    if (current.includes(addition)) return;
    const notes = (current ? `${current} · ${addition}` : addition).slice(0, 1000);
    await tx.hotelRevenueNote.upsert({
      where: { hotelId_accountKey: { hotelId, accountKey: entry.id } },
      create: {
        hotelId,
        accountKey: entry.id,
        roomId: entry.roomId,
        notes,
        updatedByUserId: userId,
      },
      update: { notes, updatedByUserId: userId },
    });
  }

  async bulkDeferDebt(
    userId: string,
    roleId: string,
    hotelId: string,
    input: BulkDeferRevenueDebt,
  ) {
    const { scope } = await this.assertCanManageBook(userId, roleId, hotelId);
    const debts = await this.openDebts(userId, roleId, hotelId, input);
    const sourceMonth = input.to.slice(0, 7);
    const [year, month] = sourceMonth.split("-").map(Number);
    const targetMonth = `${month === 12 ? year + 1 : year}-${String(month === 12 ? 1 : month + 1).padStart(2, "0")}`;
    const noteText = `Chuyển công nợ sang T${targetMonth.slice(5)}/${targetMonth.slice(0, 4)}`;
    if (!debts.length) return { sourceMonth, targetMonth, count: 0, totalAmount: 0 };
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          let total = new Prisma.Decimal(0);
          for (const debt of debts) {
            this.access.assertRoomAccess(scope, debt.roomId);
            const remaining = new Prisma.Decimal(debt.carryForwardBalance);
            const key = { hotelId, accountKey: debt.id, sourceMonth };
            const existing = await tx.hotelRevenueDebtCarryover.findUnique({
              where: { hotelId_accountKey_sourceMonth: key },
              select: { amount: true },
            });
            // carryForwardBalance is already net of an earlier deferral, so extend it instead of replacing it.
            const amount = remaining.add(existing?.amount ?? 0);
            await tx.hotelRevenueDebtCarryover.upsert({
              where: { hotelId_accountKey_sourceMonth: key },
              create: { ...key, targetMonth, roomId: debt.roomId, amount, createdByUserId: userId },
              update: { targetMonth, roomId: debt.roomId, amount, createdByUserId: userId },
            });
            await this.appendNoteInTx(tx, hotelId, userId, debt, noteText);
            total = total.add(remaining);
          }
          await this.audit(
            tx,
            userId,
            scope.hotel.tenantId,
            hotelId,
            "HOTEL_REVENUE_DEBT_BULK_DEFERRED",
            {
              hotelId,
              sourceMonth,
              targetMonth,
              accountKeys: debts.map((debt) => debt.id),
              totalAmount: total.toNumber(),
            },
          );
          return { sourceMonth, targetMonth, count: debts.length, totalAmount: total.toNumber() };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30_000 },
      );
    } catch (error) {
      return this.storageError(error);
    }
  }

  async bulkSettleDebt(
    userId: string,
    roleId: string,
    hotelId: string,
    input: BulkSettleRevenueDebt,
  ) {
    const { scope } = await this.assertCanManageBook(userId, roleId, hotelId);
    const debts = await this.openDebts(userId, roleId, hotelId, input);
    const manual = debts.filter((debt) => debt.source === "MANUAL");
    const skipped = debts
      .filter((debt) => debt.source !== "MANUAL")
      .map((debt) => ({
        accountKey: debt.id,
        description: debt.description,
        amount: debt.carryForwardBalance,
        reason: "Hồ sơ lưu trú cần tất toán tại Thu ngân",
      }));
    if (!manual.length) return { settledCount: 0, totalAmount: 0, skipped };
    const receivedAt = new Date();
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          let total = new Prisma.Decimal(0);
          let settledCount = 0;
          for (const debt of manual) {
            const entry = await this.lockedEntry(tx, scope, debt.id);
            if (entry.voidedAt) continue;
            const idempotencyKey = `bulk:${input.idempotencyKey}:${entry.id}`.slice(0, 120);
            const replay = await tx.hotelRevenueCollection.findUnique({
              where: { hotelId_idempotencyKey: { hotelId, idempotencyKey } },
            });
            if (replay) continue;
            const collected = entry.collections.reduce(
              (sum, value) => sum.add(value.amount),
              new Prisma.Decimal(0),
            );
            // Re-read under row lock; never collect more than the locked remainder or the book's open debt.
            const amount = Prisma.Decimal.min(
              entry.amount.sub(collected),
              new Prisma.Decimal(debt.carryForwardBalance),
            );
            if (amount.lte(0)) continue;
            await tx.hotelRevenueCollection.create({
              data: {
                hotelId,
                entryId: entry.id,
                amount,
                method: input.method,
                receivedAt,
                reference: null,
                destinationAccount: null,
                idempotencyKey,
                requestHash: fingerprint({
                  entryId: entry.id,
                  amount: amount.toString(),
                  method: input.method,
                }),
                createdByUserId: userId,
              },
            });
            await tx.hotelRevenueEntry.update({
              where: { id: entry.id },
              data: { version: { increment: 1 } },
            });
            await this.appendNoteInTx(tx, hotelId, userId, debt, "Đã tất toán công nợ");
            total = total.add(amount);
            settledCount += 1;
          }
          await this.audit(
            tx,
            userId,
            scope.hotel.tenantId,
            hotelId,
            "HOTEL_REVENUE_DEBT_BULK_SETTLED",
            {
              hotelId,
              method: input.method,
              accountKeys: manual.map((debt) => debt.id),
              totalAmount: total.toNumber(),
            },
          );
          return { settledCount, totalAmount: total.toNumber(), skipped };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30_000 },
      );
    } catch (error) {
      return this.storageError(error);
    }
  }

  async editInlineCell(
    userId: string,
    roleId: string,
    hotelId: string,
    input: EditRevenueBookCell,
  ) {
    if (input.accountKey.startsWith("vietsage-settlement:")) {
      throw new ForbiddenException(
        "Khoản tất toán thu hộ VietSage là dữ liệu đối soát hệ thống, không thể chỉnh sửa.",
      );
    }
    const { scope } = await this.assertCanOwnerEditBook(userId, roleId, hotelId);
    const timeZone = resolveTimeZone(scope.hotel.timezone);
    const targetAmount = new Prisma.Decimal(input.amount);
    const now = new Date();

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          if (input.accountKey.startsWith("folio:")) {
            const folioId = input.accountKey.slice("folio:".length);
            const folio = await tx.folio.findFirst({
              where: { id: folioId, hotelId },
              include: {
                room: { select: { roomNumber: true } },
                items: { where: { voidedAt: null }, orderBy: { postedAt: "asc" } },
                invoices: { where: { voidedAt: null }, orderBy: { issuedAt: "desc" }, take: 1 },
                payments: {
                  where: { status: { in: ["SUCCEEDED", "REFUNDED"] } },
                  include: { transactions: { orderBy: { createdAt: "desc" }, take: 1 } },
                  orderBy: { confirmedAt: "asc" },
                },
              },
            });
            if (!folio) throw new NotFoundException("Không tìm thấy hồ sơ thanh toán (Folio)");
            this.access.assertRoomAccess(scope, folio.roomId);

            const latestInvoice = folio.invoices[0] ?? null;

            if (input.field === "ROOM_REVENUE" || input.field === "OTHER_REVENUE") {
              const isRoom = input.field === "ROOM_REVENUE";
              const matchingItems = folio.items.filter((item) => {
                if (isBreakfastCharge(item)) return false;
                if (isRoom) return item.itemType === "ROOM_CHARGE";
                return (
                  item.itemType !== "ROOM_CHARGE" &&
                  !item.serviceItemId &&
                  (!input.date || toYmd(item.postedAt, timeZone) === input.date)
                );
              });
              if (!isRoom && !input.date && matchingItems.length > 1) {
                throw new BadRequestException("Vui lòng chọn ngày điều chỉnh dịch vụ khác.");
              }
              const beforeTotal = matchingItems.reduce(
                (sum, item) => sum.add(item.totalSnapshot),
                new Prisma.Decimal(0),
              );

              if (matchingItems.length > 0) {
                const primary = matchingItems[0];
                const extras = matchingItems.slice(1);
                if (extras.length > 0) {
                  await tx.folioItem.updateMany({
                    where: { id: { in: extras.map((item) => item.id) } },
                    data: {
                      voidedAt: now,
                      voidedByUserId: userId,
                      voidReason: "Chủ khách sạn chỉnh sửa trực tiếp trên sổ doanh thu",
                    },
                  });
                }
                let qty = primary.quantity > 0 ? primary.quantity : 1;
                let unitPrice = targetAmount.div(qty).toDecimalPlaces(2);
                if (!unitPrice.mul(qty).equals(targetAmount)) {
                  qty = 1;
                  unitPrice = targetAmount;
                }
                const billingSnapshot =
                  primary.billingSourceSnapshot &&
                  typeof primary.billingSourceSnapshot === "object" &&
                  !Array.isArray(primary.billingSourceSnapshot)
                    ? {
                        ...(primary.billingSourceSnapshot as Record<string, unknown>),
                        ...(isRoom ? { nightlyRate: unitPrice.toString() } : {}),
                      }
                    : undefined;
                await tx.folioItem.update({
                  where: { id: primary.id },
                  data: {
                    quantity: qty,
                    unitPriceSnapshot: unitPrice,
                    subtotalSnapshot: targetAmount,
                    totalSnapshot: targetAmount,
                    taxAmountSnapshot: new Prisma.Decimal(0),
                    discountAmountSnapshot: new Prisma.Decimal(0),
                    ...(billingSnapshot !== undefined
                      ? { billingSourceSnapshot: billingSnapshot }
                      : {}),
                  },
                });
                if (isRoom && folio.stayId && qty > 0) {
                  await tx.guestStay.update({
                    where: { id: folio.stayId },
                    data: { nightlyRateSnapshot: unitPrice },
                  });
                }
              } else if (targetAmount.gt(0)) {
                await tx.folioItem.create({
                  data: {
                    hotelId,
                    folioId: folio.id,
                    stayId: folio.stayId,
                    roomId: folio.roomId,
                    itemType: isRoom ? "ROOM_CHARGE" : "MANUAL_CHARGE",
                    sourceType: "MANUAL",
                    codeSnapshot: isRoom ? (folio.room?.roomNumber ?? "ROOM") : "OTHER",
                    nameSnapshot: isRoom
                      ? `Tiền phòng - ${folio.room?.roomNumber ?? ""}`.trim()
                      : "Dịch vụ khác (Chủ KS điều chỉnh)",
                    quantity: 1,
                    unitPriceSnapshot: targetAmount,
                    taxRateSnapshot: new Prisma.Decimal(0),
                    taxAmountSnapshot: new Prisma.Decimal(0),
                    discountAmountSnapshot: new Prisma.Decimal(0),
                    subtotalSnapshot: targetAmount,
                    totalSnapshot: targetAmount,
                    currency: folio.currency,
                    billingSourceSnapshot: {
                      source: "revenue_book_owner_edit",
                      roomNumber: folio.room?.roomNumber ?? null,
                    },
                    postedAt:
                      !isRoom && input.date
                        ? startOfPlainDate(input.date, timeZone)
                        : (folio.closedAt ?? folio.openedAt),
                    postedByUserId: userId,
                  },
                });
              }

              const activeItems = await tx.folioItem.findMany({
                where: { folioId: folio.id, voidedAt: null },
                select: {
                  subtotalSnapshot: true,
                  taxAmountSnapshot: true,
                  discountAmountSnapshot: true,
                  totalSnapshot: true,
                },
              });
              const subtotalAmount = activeItems.reduce(
                (sum, item) => sum.add(item.subtotalSnapshot),
                new Prisma.Decimal(0),
              );
              const taxAmount = activeItems.reduce(
                (sum, item) => sum.add(item.taxAmountSnapshot),
                new Prisma.Decimal(0),
              );
              const discountAmount = activeItems.reduce(
                (sum, item) => sum.add(item.discountAmountSnapshot),
                new Prisma.Decimal(0),
              );
              const totalAmount = activeItems.reduce(
                (sum, item) => sum.add(item.totalSnapshot),
                new Prisma.Decimal(0),
              );
              await tx.folio.update({
                where: { id: folio.id },
                data: { subtotalAmount, taxAmount, discountAmount, totalAmount },
              });
              await this.syncOpenFolioReceivablesInTx(tx, hotelId, folio.id, totalAmount);

              if (latestInvoice) {
                const paidAmount = latestInvoice.paidAmount;
                const balanceAmount = Prisma.Decimal.max(
                  new Prisma.Decimal(0),
                  totalAmount.sub(paidAmount),
                );
                const nextStatus = paidAmount.gte(totalAmount) ? "PAID" : "ISSUED";
                const snap =
                  latestInvoice.invoiceSnapshotJson &&
                  typeof latestInvoice.invoiceSnapshotJson === "object" &&
                  !Array.isArray(latestInvoice.invoiceSnapshotJson)
                    ? {
                        ...(latestInvoice.invoiceSnapshotJson as Record<string, unknown>),
                        totals: {
                          subtotalAmount: subtotalAmount.toString(),
                          taxAmount: taxAmount.toString(),
                          discountAmount: discountAmount.toString(),
                          totalAmount: totalAmount.toString(),
                        },
                      }
                    : undefined;
                await tx.invoice.update({
                  where: { id: latestInvoice.id },
                  data: {
                    subtotalAmount,
                    taxAmount,
                    discountAmount,
                    totalAmount,
                    balanceAmount,
                    status: nextStatus,
                    ...(snap !== undefined ? { invoiceSnapshotJson: snap } : {}),
                  },
                });
              }

              await this.audit(
                tx,
                userId,
                scope.hotel.tenantId,
                folio.id,
                "HOTEL_REVENUE_BOOK_CELL_EDITED",
                {
                  hotelId,
                  accountKey: input.accountKey,
                  field: input.field,
                  beforeAmount: beforeTotal.toNumber(),
                  afterAmount: targetAmount.toNumber(),
                },
              );
              return { accountKey: input.accountKey, field: input.field, amount: input.amount };
            }

            // Payment cell edits on FOLIO
            const targetMethod =
              input.field === "PAYMENT_CASH"
                ? ("CASH" as const)
                : input.field === "PAYMENT_BANK_TRANSFER"
                  ? ("BANK_TRANSFER" as const)
                  : ("MANUAL" as const);
            const matchesMethod = (method: string) =>
              input.field === "PAYMENT_CASH"
                ? method === "CASH"
                : input.field === "PAYMENT_BANK_TRANSFER"
                  ? method === "BANK_TRANSFER"
                  : method !== "CASH" && method !== "BANK_TRANSFER";

            const succeededPayments = folio.payments.filter(
              (payment) => payment.status === "SUCCEEDED" && matchesMethod(payment.method),
            );
            const prioritized =
              input.paymentId && succeededPayments.some((p) => p.id === input.paymentId)
                ? succeededPayments.filter((p) => p.id === input.paymentId)
                : succeededPayments;
            const beforeTotal = prioritized.reduce(
              (sum, payment) => sum.add(payment.paidAmount),
              new Prisma.Decimal(0),
            );

            if (targetAmount.eq(0)) {
              if (prioritized.length > 0) {
                await tx.payment.updateMany({
                  where: { id: { in: prioritized.map((p) => p.id) } },
                  data: { status: "CANCELLED" },
                });
              }
            } else if (prioritized.length > 0) {
              const primary = prioritized[0];
              const extras = prioritized.slice(1);
              if (extras.length > 0) {
                await tx.payment.updateMany({
                  where: { id: { in: extras.map((p) => p.id) } },
                  data: { status: "CANCELLED" },
                });
              }
              await tx.payment.update({
                where: { id: primary.id },
                data: { amount: targetAmount, paidAmount: targetAmount },
              });
              const latestTx = primary.transactions[0];
              if (latestTx) {
                const rawPayload =
                  latestTx.rawPayloadJson &&
                  typeof latestTx.rawPayloadJson === "object" &&
                  !Array.isArray(latestTx.rawPayloadJson)
                    ? {
                        ...(latestTx.rawPayloadJson as Record<string, unknown>),
                        amount: targetAmount.toString(),
                        method: primary.method,
                      }
                    : { amount: targetAmount.toString(), method: primary.method };
                await tx.paymentTransaction.update({
                  where: { id: latestTx.id },
                  data: {
                    amount: targetAmount,
                    rawPayloadJson: rawPayload,
                  },
                });
              }
            } else {
              const confirmedAt = input.date
                ? startOfPlainDate(input.date, timeZone)
                : (folio.closedAt ?? now);
              const paymentNumber = `ADJ_${Date.now().toString(36).toUpperCase()}_${Math.random()
                .toString(36)
                .slice(2, 6)
                .toUpperCase()}`;
              const created = await tx.payment.create({
                data: {
                  hotelId,
                  folioId: folio.id,
                  stayId: folio.stayId,
                  invoiceId: latestInvoice?.id ?? null,
                  paymentNumber,
                  status: "SUCCEEDED",
                  provider: "MANUAL",
                  method: targetMethod,
                  currency: folio.currency,
                  amount: targetAmount,
                  paidAmount: targetAmount,
                  refundedAmount: new Prisma.Decimal(0),
                  createdByUserId: userId,
                  confirmedAt,
                  metadataJson: {
                    source: "revenue_book_owner_edit",
                    note: "Chủ khách sạn chỉnh sửa trực tiếp trên sổ doanh thu",
                  },
                },
              });
              await tx.paymentTransaction.create({
                data: {
                  hotelId,
                  paymentId: created.id,
                  invoiceId: latestInvoice?.id ?? null,
                  provider: "MANUAL",
                  providerEventId: `owner-edit:${created.id}`,
                  providerTransactionId: `owner-edit:${paymentNumber}`,
                  eventType: "payment.succeeded",
                  status: "SUCCEEDED",
                  amount: targetAmount,
                  currency: folio.currency,
                  signatureVerified: true,
                  processedAt: confirmedAt,
                  rawPayloadJson: {
                    source: "revenue_book_owner_edit",
                    method: targetMethod,
                    amount: targetAmount.toString(),
                  },
                },
              });
            }

            if (latestInvoice) {
              const remainingPayments = await tx.payment.findMany({
                where: { folioId: folio.id, status: { in: ["SUCCEEDED", "REFUNDED"] } },
                select: { paidAmount: true, refundedAmount: true },
              });
              const totalPaid = remainingPayments.reduce(
                (sum, p) => sum.add(p.paidAmount).sub(p.refundedAmount),
                new Prisma.Decimal(0),
              );
              const balanceAmount = Prisma.Decimal.max(
                new Prisma.Decimal(0),
                latestInvoice.totalAmount.sub(totalPaid),
              );
              const nextStatus = totalPaid.gte(latestInvoice.totalAmount) ? "PAID" : "ISSUED";
              await tx.invoice.update({
                where: { id: latestInvoice.id },
                data: {
                  paidAmount: totalPaid,
                  balanceAmount,
                  status: nextStatus,
                  paidAt: nextStatus === "PAID" ? (latestInvoice.paidAt ?? now) : null,
                },
              });
            }
            await this.syncOpenFolioReceivablesInTx(
              tx,
              hotelId,
              folio.id,
              new Prisma.Decimal(folio.totalAmount ?? 0),
            );

            await this.audit(
              tx,
              userId,
              scope.hotel.tenantId,
              folio.id,
              "HOTEL_REVENUE_BOOK_CELL_EDITED",
              {
                hotelId,
                accountKey: input.accountKey,
                field: input.field,
                beforeAmount: beforeTotal.toNumber(),
                afterAmount: targetAmount.toNumber(),
              },
            );
            return { accountKey: input.accountKey, field: input.field, amount: input.amount };
          }

          if (input.accountKey.includes(":")) {
            throw new BadRequestException(
              "Dòng chứng từ này không hỗ trợ chỉnh sửa trực tiếp số tiền.",
            );
          }

          // MANUAL entry (HotelRevenueEntry)
          const entry = await this.lockedEntry(tx, scope, input.accountKey);
          if (entry.voidedAt) {
            throw new BadRequestException("Khoản phát sinh đã hủy không thể chỉnh sửa.");
          }

          if (input.field === "ROOM_REVENUE" || input.field === "OTHER_REVENUE") {
            if (targetAmount.lte(0)) {
              throw new BadRequestException(
                "Số tiền khoản phát sinh phải lớn hơn 0. Nếu muốn hủy, vui lòng dùng thao tác Hủy khoản.",
              );
            }
            const beforeAmount = entry.amount.toNumber();
            await tx.hotelRevenueEntry.update({
              where: { id: entry.id },
              data: { amount: targetAmount, version: { increment: 1 } },
            });
            await this.audit(
              tx,
              userId,
              scope.hotel.tenantId,
              entry.id,
              "HOTEL_REVENUE_BOOK_CELL_EDITED",
              {
                hotelId,
                accountKey: input.accountKey,
                field: input.field,
                beforeAmount,
                afterAmount: targetAmount.toNumber(),
              },
            );
            return { accountKey: input.accountKey, field: input.field, amount: input.amount };
          }

          const collectionMethod =
            input.field === "PAYMENT_CASH"
              ? ("CASH" as const)
              : input.field === "PAYMENT_BANK_TRANSFER"
                ? ("BANK_TRANSFER" as const)
                : ("OTHER" as const);
          const matchingCollections = entry.collections.filter(
            (item) => item.method === collectionMethod,
          );
          const prioritized =
            input.collectionId && matchingCollections.some((c) => c.id === input.collectionId)
              ? matchingCollections.filter((c) => c.id === input.collectionId)
              : matchingCollections;
          const beforeTotal = prioritized.reduce(
            (sum, c) => sum.add(c.amount),
            new Prisma.Decimal(0),
          );

          if (targetAmount.eq(0)) {
            if (prioritized.length > 0) {
              await tx.hotelRevenueCollection.deleteMany({
                where: { id: { in: prioritized.map((c) => c.id) } },
              });
            }
          } else if (prioritized.length > 0) {
            const primary = prioritized[0];
            const extras = prioritized.slice(1);
            if (extras.length > 0) {
              await tx.hotelRevenueCollection.deleteMany({
                where: { id: { in: extras.map((c) => c.id) } },
              });
            }
            await tx.hotelRevenueCollection.update({
              where: { id: primary.id },
              data: { amount: targetAmount },
            });
          } else {
            const receivedAt = input.date
              ? startOfPlainDate(input.date, timeZone)
              : startOfPlainDate(entry.date.toISOString().slice(0, 10), timeZone);
            const idempotencyKey = `owner-inline:${entry.id}:${collectionMethod}:${Date.now()}`;
            await tx.hotelRevenueCollection.create({
              data: {
                hotelId,
                entryId: entry.id,
                amount: targetAmount,
                method: collectionMethod,
                receivedAt,
                reference: null,
                destinationAccount: null,
                idempotencyKey,
                requestHash: fingerprint({
                  entryId: entry.id,
                  method: collectionMethod,
                  amount: targetAmount.toString(),
                }),
                createdByUserId: userId,
              },
            });
          }

          await tx.hotelRevenueEntry.update({
            where: { id: entry.id },
            data: { version: { increment: 1 } },
          });
          await this.audit(
            tx,
            userId,
            scope.hotel.tenantId,
            entry.id,
            "HOTEL_REVENUE_BOOK_CELL_EDITED",
            {
              hotelId,
              accountKey: input.accountKey,
              field: input.field,
              beforeAmount: beforeTotal.toNumber(),
              afterAmount: targetAmount.toNumber(),
            },
          );
          return { accountKey: input.accountKey, field: input.field, amount: input.amount };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      return this.storageError(error);
    }
  }

  /**
   * Keeps non-written-off HotelReceivable balances aligned with the folio's
   * authoritative net debt (`folioTotal - payments - allocatedDeposits - collected`)
   * whenever revenue items or payments on a folio are edited inline.
   */
  private async syncOpenFolioReceivablesInTx(
    tx: Prisma.TransactionClient,
    hotelId: string,
    folioId: string,
    folioTotal: Prisma.Decimal,
  ): Promise<void> {
    if (typeof tx.hotelReceivable?.findMany !== "function") return;
    const receivables = await tx.hotelReceivable.findMany({
      where: {
        hotelId,
        folioId,
        status: { not: ReceivableStatus.WRITTEN_OFF },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    if (receivables.length === 0) return;

    const activePayments =
      typeof tx.payment?.findMany === "function"
        ? await tx.payment.findMany({
            where: { folioId, status: { in: ["SUCCEEDED", "REFUNDED"] } },
            select: { paidAmount: true, refundedAmount: true, metadataJson: true },
          })
        : [];
    const totalPaidViaPayments = activePayments.reduce((sum, payment) => {
      if (jsonText(payment.metadataJson ?? null, "source") === "booking_deposit") {
        return sum;
      }
      return sum
        .add(new Prisma.Decimal(payment.paidAmount ?? 0))
        .sub(new Prisma.Decimal(payment.refundedAmount ?? 0));
    }, new Prisma.Decimal(0));

    const activeAllocations =
      typeof tx.bookingPaymentAllocation?.findMany === "function"
        ? await tx.bookingPaymentAllocation.findMany({
            where: {
              folioId,
              bookingPayment: { status: { in: ["COMPLETED", "ALLOCATED"] } },
            },
            select: { allocatedAmount: true },
          })
        : [];
    const totalAllocatedDeposits = activeAllocations.reduce(
      (sum, allocation) => sum.add(new Prisma.Decimal(allocation.allocatedAmount ?? 0)),
      new Prisma.Decimal(0),
    );

    const totalCollectedViaReceivables = receivables.reduce(
      (sum, receivable) => sum.add(new Prisma.Decimal(receivable.paidAmount ?? 0)),
      new Prisma.Decimal(0),
    );

    const targetOutstandingTotal = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      folioTotal
        .sub(totalPaidViaPayments)
        .sub(totalAllocatedDeposits)
        .sub(totalCollectedViaReceivables),
    );
    const currentOutstandingTotal = receivables.reduce(
      (sum, receivable) => sum.add(new Prisma.Decimal(receivable.outstandingAmount ?? 0)),
      new Prisma.Decimal(0),
    );
    if (targetOutstandingTotal.equals(currentOutstandingTotal)) return;

    let delta = targetOutstandingTotal.sub(currentOutstandingTotal);
    for (let index = 0; index < receivables.length; index += 1) {
      const receivable = receivables[index];
      const currentOutstanding = new Prisma.Decimal(receivable.outstandingAmount ?? 0);
      const currentPaid = new Prisma.Decimal(receivable.paidAmount ?? 0);
      let nextOutstanding = currentOutstanding;

      if (delta.gt(0) && index === 0) {
        nextOutstanding = currentOutstanding.add(delta);
        delta = new Prisma.Decimal(0);
      } else if (delta.lt(0)) {
        const reduction = Prisma.Decimal.min(currentOutstanding, delta.abs());
        nextOutstanding = currentOutstanding.sub(reduction);
        delta = delta.add(reduction);
      }

      if (nextOutstanding.equals(currentOutstanding)) continue;
      const nextOriginal = currentPaid.add(nextOutstanding);
      const nextStatus = nextOutstanding.eq(0)
        ? ReceivableStatus.SETTLED
        : currentPaid.gt(0)
          ? ReceivableStatus.PARTIALLY_COLLECTED
          : ReceivableStatus.OPEN;

      await tx.hotelReceivable.update({
        where: { id: receivable.id },
        data: {
          originalAmount: nextOriginal,
          outstandingAmount: nextOutstanding,
          status: nextStatus,
        },
      });
    }
  }
}
