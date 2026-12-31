import { BadRequestException } from "@nestjs/common";
import { Prisma, type FolioItem } from "@prisma/client";
import { toYmd } from "../../../common/time/vietnam-temporal";
import type {
  RevenueBookBreakfastDetail,
  RevenueBookEntry,
  RevenueBookTotals,
} from "./hotel-revenue-book.types";
import type {
  RevenueBookCategory,
  RevenueBookCategoryFilter,
  RevenueBookPaymentMethodFilter,
  RevenueBookSettlementStatusFilter,
  RevenueBookSourceFilter,
} from "./schemas/hotel-revenue-book.schema";

const STANDARD_PAYMENT_METHODS = new Set(["CASH", "BANK_TRANSFER"]);

// Reserved report column. Never infer breakfast revenue from a localized catalog name.
export const BREAKFAST_REVENUE_CATEGORY = {
  id: "system:breakfast",
  name: "Ăn sáng",
  sortOrder: 0,
} as const;

export function isBreakfastCharge(item: Pick<FolioItem, "sourceType" | "billingSourceSnapshot">) {
  if (item.sourceType === "BREAKFAST_ORDER") return true;
  const snapshot = item.billingSourceSnapshot;
  return (
    item.sourceType === "ROOM" &&
    snapshot !== null &&
    typeof snapshot === "object" &&
    !Array.isArray(snapshot) &&
    snapshot.breakfastEntitlement === true
  );
}

export type RevenueBookBucket = RevenueBookCategory | "CHANNEL" | "BREAKFAST";

export interface RevenueBookFilters {
  category?: RevenueBookCategoryFilter;
  serviceCategoryId?: string | null;
  paymentMethod?: RevenueBookPaymentMethodFilter;
  source?: RevenueBookSourceFilter;
  settlementStatus?: RevenueBookSettlementStatusFilter;
}

export type MoneyEvent = {
  date: Date;
  amount: Prisma.Decimal | number;
  category?: RevenueBookBucket;
  breakfast?: Omit<RevenueBookBreakfastDetail, "amount" | "occurredAt">;
  serviceCategoryId?: string | null;
  id?: string;
  method?: string;
  reference?: string | null;
  splitGroupId?: string | null;
  isRefund?: boolean;
  changeAmount?: number;
};
export type BookAccount = Pick<
  RevenueBookEntry,
  | "id"
  | "source"
  | "date"
  | "roomId"
  | "roomNumber"
  | "documentNumber"
  | "description"
  | "category"
  | "amount"
  | "notes"
  | "declarationStatus"
  | "version"
  | "voidedAt"
  | "hasOpenReceivable"
  | "receivableStatus"
  | "receivableNotes"
> & {
  charges: MoneyEvent[];
  collections: MoneyEvent[];
  adjustments?: MoneyEvent[];
};
const decimal = (value: Prisma.Decimal | number) => new Prisma.Decimal(value);
const sum = (events: MoneyEvent[]) =>
  events.reduce((total, event) => total.add(event.amount), new Prisma.Decimal(0));
export function normalizeServiceCategoryName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/đ/g, "d")
    .trim()
    .replace(/\s+/g, " ");
}
export function revenueCategory(
  itemType: string,
  name: string,
  explicit?: unknown,
): RevenueBookCategory {
  if (
    explicit === "ROOM" ||
    explicit === "MINIBAR" ||
    explicit === "LAUNDRY" ||
    explicit === "OTHER"
  )
    return explicit;
  if (itemType === "ROOM_CHARGE") return "ROOM";
  const normalized = normalizeServiceCategoryName(name);
  if (/minibar|nuoc uong|beverage|do uong/.test(normalized)) return "MINIBAR";
  if (/giat|laundry/.test(normalized)) return "LAUNDRY";
  return "OTHER";
}
export function isSalesChannelBooking(
  booking?: {
    sourceCategory?: string | null;
    groupCode?: string | null;
    group?: { sourceCategory?: string | null; groupCode?: string | null } | null;
  } | null,
): boolean {
  const category = booking?.sourceCategory ?? booking?.group?.sourceCategory ?? null;
  if (category === "OTA" || category === "TRAVEL_AGENCY") return true;
  if (category) return false;
  const groupCode = booking?.groupCode ?? booking?.group?.groupCode ?? null;
  return Boolean(groupCode?.startsWith("CHANNEX:"));
}
export function projectBookAccount(
  account: BookAccount,
  from: Date,
  end: Date,
  timeZone: string,
): RevenueBookEntry | null {
  const beforePeriod = (event: MoneyEvent) => event.date < from;
  const inPeriod = (event: MoneyEvent) => event.date >= from && event.date < end;
  const preCharges = account.charges.filter(beforePeriod);
  const preCollections = account.collections.filter(beforePeriod);
  const preAdjustments = (account.adjustments ?? []).filter(beforePeriod);
  const openingBalance = sum(preCharges).sub(sum(preCollections)).add(sum(preAdjustments));
  const charges = account.charges.filter(inPeriod);
  const collections = account.collections.filter(inPeriod);
  const adjustments = (account.adjustments ?? []).filter(inPeriod);
  const revenueTotal = sum(charges);
  const collectedTotal = sum(collections);
  const adjustment = sum(adjustments);
  const hasInPeriodActivity = charges.length > 0 || collections.length > 0 || !adjustment.isZero();
  if (!hasInPeriodActivity && openingBalance.isZero()) return null;
  const closing = revenueTotal.sub(collectedTotal).add(adjustment);
  const effectiveSettled = Prisma.Decimal.max(decimal(0), collectedTotal.sub(adjustment));
  const priorDebtCollected = openingBalance.gt(0)
    ? Prisma.Decimal.min(openingBalance, effectiveSettled)
    : decimal(0);
  const carryForwardBalance = openingBalance.add(closing);
  const lines = new Map<
    string,
    {
      ROOM: Prisma.Decimal;
      CHANNEL: Prisma.Decimal;
      BREAKFAST: Prisma.Decimal;
      breakfastDetails: RevenueBookBreakfastDetail[];
      MINIBAR: Prisma.Decimal;
      LAUNDRY: Prisma.Decimal;
      OTHER: Prisma.Decimal;
      otherService: Prisma.Decimal;
      byServiceCategory: Map<string, Prisma.Decimal>;
    }
  >();
  const entryServiceCategories = new Map<string, Prisma.Decimal>();
  let entryOtherService = decimal(0);
  for (const charge of charges) {
    const key = toYmd(charge.date, timeZone);
    const line = lines.get(key) ?? {
      ROOM: decimal(0),
      CHANNEL: decimal(0),
      BREAKFAST: decimal(0),
      breakfastDetails: new Array<RevenueBookBreakfastDetail>(),
      MINIBAR: decimal(0),
      LAUNDRY: decimal(0),
      OTHER: decimal(0),
      otherService: decimal(0),
      byServiceCategory: new Map<string, Prisma.Decimal>(),
    };
    const category = charge.category ?? "OTHER";
    line[category] = line[category].add(charge.amount);
    if (charge.breakfast) {
      line.breakfastDetails.push({
        ...charge.breakfast,
        amount: decimal(charge.amount).toNumber(),
        occurredAt: charge.date.toISOString(),
      });
    }
    if (category !== "ROOM" && category !== "CHANNEL") {
      const serviceCategoryId =
        category === "BREAKFAST" ? BREAKFAST_REVENUE_CATEGORY.id : charge.serviceCategoryId;
      if (serviceCategoryId) {
        line.byServiceCategory.set(
          serviceCategoryId,
          (line.byServiceCategory.get(serviceCategoryId) ?? decimal(0)).add(charge.amount),
        );
        entryServiceCategories.set(
          serviceCategoryId,
          (entryServiceCategories.get(serviceCategoryId) ?? decimal(0)).add(charge.amount),
        );
      } else {
        line.otherService = line.otherService.add(charge.amount);
        entryOtherService = entryOtherService.add(charge.amount);
      }
    }
    lines.set(key, line);
  }
  const mapToNumbers = (source: Map<string, Prisma.Decimal>): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const [id, value] of source.entries()) {
      if (!value.isZero()) out[id] = value.toNumber();
    }
    return out;
  };
  const byCategory = (category: RevenueBookBucket) =>
    sum(charges.filter((charge) => (charge.category ?? "OTHER") === category)).toNumber();
  return {
    id: account.id,
    source: account.source,
    date: account.date,
    roomId: account.roomId,
    roomNumber: account.roomNumber,
    documentNumber: account.documentNumber,
    description: account.description,
    category: account.category,
    amount: account.amount,
    notes: account.notes,
    declarationStatus: account.declarationStatus,
    version: account.version,
    voidedAt: account.voidedAt,
    ...(account.hasOpenReceivable
      ? {
          hasOpenReceivable: true,
          receivableStatus: account.receivableStatus ?? null,
          receivableNotes: account.receivableNotes ?? null,
        }
      : {}),
    roomRevenue: byCategory("ROOM"),
    channelRevenue: byCategory("CHANNEL"),
    minibarRevenue: byCategory("MINIBAR"),
    laundryRevenue: byCategory("LAUNDRY"),
    otherRevenue: byCategory("OTHER"),
    serviceCategoryRevenues: mapToNumbers(entryServiceCategories),
    otherServiceRevenue: entryOtherService.toNumber(),
    revenueTotal: revenueTotal.toNumber(),
    closingBalance: closing.toNumber(),
    balanceAdjustment: adjustment.toNumber(),
    openingBalance: openingBalance.toNumber(),
    priorDebtCollected: priorDebtCollected.toNumber(),
    carryForwardBalance: carryForwardBalance.toNumber(),
    deferredFromMonth: null,
    deferredToMonth: null,
    deferredOutAmount: 0,
    receivableId: null,
    revenueLines: [...lines.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, line]) => ({
        date,
        roomRevenue: line.ROOM.toNumber(),
        channelRevenue: line.CHANNEL.toNumber(),
        minibarRevenue: line.MINIBAR.toNumber(),
        laundryRevenue: line.LAUNDRY.toNumber(),
        otherRevenue: line.OTHER.toNumber(),
        serviceCategoryRevenues: mapToNumbers(line.byServiceCategory),
        ...(line.breakfastDetails.length ? { breakfastDetails: line.breakfastDetails } : {}),
        otherServiceRevenue: line.otherService.toNumber(),
        revenueTotal: line.ROOM.add(line.CHANNEL)
          .add(line.BREAKFAST)
          .add(line.MINIBAR)
          .add(line.LAUNDRY)
          .add(line.OTHER)
          .toNumber(),
      })),
    collections: collections
      .sort((a, b) => a.date.getTime() - b.date.getTime())
      .map((collection) => ({
        id: collection.id!,
        receivedAt: collection.date.toISOString(),
        amount: decimal(collection.amount).toNumber(),
        method: collection.method ?? "OTHER",
        reference: collection.reference ?? null,
        ...(collection.splitGroupId ? { splitGroupId: collection.splitGroupId } : {}),
        ...(collection.isRefund ? { isRefund: true } : {}),
        ...(collection.changeAmount && collection.changeAmount > 0
          ? { changeAmount: collection.changeAmount }
          : {}),
      })),
  };
}
export function filterRevenueBookEntries(
  entries: RevenueBookEntry[],
  filters: RevenueBookFilters,
): RevenueBookEntry[] {
  return entries.filter((entry) => {
    if (filters.source && entry.source !== filters.source) {
      return false;
    }
    if (filters.serviceCategoryId) {
      const id = filters.serviceCategoryId;
      if (
        !entry.serviceCategoryRevenues[id] &&
        !entry.revenueLines.some(
          (line) =>
            line.serviceCategoryRevenues[id] ||
            (id === BREAKFAST_REVENUE_CATEGORY.id && line.breakfastDetails?.length),
        )
      ) {
        return false;
      }
    }
    if (filters.category) {
      const matchesCategory =
        entry.category === filters.category ||
        (filters.category === "ROOM" && entry.roomRevenue !== 0) ||
        (filters.category === "CHANNEL" && entry.channelRevenue !== 0) ||
        (filters.category === "MINIBAR" && entry.minibarRevenue !== 0) ||
        (filters.category === "LAUNDRY" && entry.laundryRevenue !== 0) ||
        (filters.category === "OTHER" && entry.otherRevenue !== 0);
      if (!matchesCategory) return false;
    }
    if (filters.paymentMethod) {
      const matchesPaymentMethod = entry.collections.some((collection) =>
        filters.paymentMethod === "OTHER"
          ? !STANDARD_PAYMENT_METHODS.has(collection.method)
          : collection.method === filters.paymentMethod,
      );
      if (!matchesPaymentMethod) return false;
    }
    if (filters.settlementStatus) {
      if (filters.settlementStatus === "SETTLED" && entry.closingBalance !== 0) return false;
      if (filters.settlementStatus === "UNPAID" && !(entry.closingBalance > 0)) return false;
      if (filters.settlementStatus === "OVERPAID" && !(entry.closingBalance < 0)) return false;
    }
    return true;
  });
}
export function totalRevenueBook(entries: RevenueBookEntry[]): RevenueBookTotals {
  const fields = [
    "roomRevenue",
    "channelRevenue",
    "minibarRevenue",
    "laundryRevenue",
    "otherRevenue",
    "otherServiceRevenue",
    "revenueTotal",
    "closingBalance",
    "balanceAdjustment",
    "openingBalance",
    "priorDebtCollected",
    "carryForwardBalance",
  ] as const;
  const totals: RevenueBookTotals = {
    roomRevenue: 0,
    channelRevenue: 0,
    minibarRevenue: 0,
    laundryRevenue: 0,
    otherRevenue: 0,
    serviceCategoryRevenues: {},
    otherServiceRevenue: 0,
    revenueTotal: 0,
    collectedTotal: 0,
    cashTotal: 0,
    bankTransferTotal: 0,
    otherCollectedTotal: 0,
    refundTotal: 0,
    closingBalance: 0,
    balanceAdjustment: 0,
    openingBalance: 0,
    priorDebtCollected: 0,
    carryForwardBalance: 0,
    deferredOutTotal: 0,
  };
  for (const field of fields)
    totals[field] = entries
      .reduce((total, entry) => total.add(entry[field]), decimal(0))
      .toNumber();
  totals.deferredOutTotal = entries
    .reduce((total, entry) => total.add(entry.deferredOutAmount ?? 0), decimal(0))
    .toNumber();
  const serviceCategoryTotals = new Map<string, Prisma.Decimal>();
  for (const entry of entries) {
    for (const [categoryId, amount] of Object.entries(entry.serviceCategoryRevenues)) {
      serviceCategoryTotals.set(
        categoryId,
        (serviceCategoryTotals.get(categoryId) ?? decimal(0)).add(amount),
      );
    }
  }
  for (const [categoryId, total] of serviceCategoryTotals.entries()) {
    if (!total.isZero()) totals.serviceCategoryRevenues[categoryId] = total.toNumber();
  }
  for (const collection of entries.flatMap((entry) => entry.collections)) {
    totals.collectedTotal = decimal(totals.collectedTotal).add(collection.amount).toNumber();
    const field =
      collection.method === "CASH"
        ? "cashTotal"
        : collection.method === "BANK_TRANSFER"
          ? "bankTransferTotal"
          : "otherCollectedTotal";
    totals[field] = decimal(totals[field]).add(collection.amount).toNumber();
    if (collection.isRefund || collection.amount < 0) {
      totals.refundTotal = decimal(totals.refundTotal).add(Math.abs(collection.amount)).toNumber();
    }
  }
  return totals;
}
export function assertBookLimit(count: number): void {
  if (count > 10000)
    throw new BadRequestException(
      "Báo cáo vượt giới hạn 10.000 hồ sơ. Vui lòng chọn khoảng thời gian ngắn hơn hoặc liên hệ quản lý để đối soát.",
    );
}
