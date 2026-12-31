import type { RevenueBookCategory } from "./schemas/hotel-revenue-book.schema";

export interface RevenueBookServiceCategory {
  id: string;
  name: string;
  sortOrder: number;
}
export interface RevenueBookCollection {
  id: string;
  receivedAt: string;
  amount: number;
  method: string;
  reference: string | null;
  splitGroupId?: string | null;
  isRefund?: boolean;
  changeAmount?: number;
}
export interface RevenueBookBreakfastDetail {
  description: string;
  amount: number;
  occurredAt: string;
  serviceDate: string | null;
  servingSlot: string | null;
  deliveryMode: string | null;
  includedPortions: number;
  isPrepaid: boolean;
}
export interface RevenueBookEntry {
  id: string;
  source: "FOLIO" | "MANUAL" | "DEPOSIT" | "RECEIVABLE";
  date: string;
  roomId: string | null;
  roomNumber: string | null;
  documentNumber: string | null;
  description: string;
  category: RevenueBookCategory | null;
  amount: number | null;
  roomRevenue: number;
  channelRevenue: number;
  minibarRevenue: number;
  laundryRevenue: number;
  otherRevenue: number;
  serviceCategoryRevenues: Record<string, number>;
  otherServiceRevenue: number;
  revenueTotal: number;
  revenueLines: Array<{
    date: string;
    breakfastDetails?: RevenueBookBreakfastDetail[];
    roomRevenue: number;
    channelRevenue: number;
    minibarRevenue: number;
    laundryRevenue: number;
    otherRevenue: number;
    serviceCategoryRevenues: Record<string, number>;
    otherServiceRevenue: number;
    revenueTotal: number;
  }>;
  balanceAdjustment: number;
  closingBalance: number;
  openingBalance: number;
  priorDebtCollected: number;
  carryForwardBalance: number;
  deferredFromMonth?: string | null;
  deferredToMonth?: string | null;
  deferredOutAmount?: number;
  receivableId?: string | null;
  collections: RevenueBookCollection[];
  notes: string | null;
  declarationStatus: string | null;
  version: number | null;
  voidedAt: string | null;
  hasOpenReceivable?: boolean;
  receivableStatus?: string | null;
  receivableNotes?: string | null;
}
export interface RevenueBookTotals {
  roomRevenue: number;
  channelRevenue: number;
  minibarRevenue: number;
  laundryRevenue: number;
  otherRevenue: number;
  serviceCategoryRevenues: Record<string, number>;
  otherServiceRevenue: number;
  revenueTotal: number;
  collectedTotal: number;
  cashTotal: number;
  bankTransferTotal: number;
  otherCollectedTotal: number;
  refundTotal: number;
  closingBalance: number;
  balanceAdjustment: number;
  openingBalance: number;
  priorDebtCollected: number;
  carryForwardBalance: number;
  deferredOutTotal: number;
}
export interface RevenueBook {
  hotelId: string;
  hotelName: string;
  timeZone: string;
  currency: string;
  from: string;
  to: string;
  entries: RevenueBookEntry[];
  summary: RevenueBookTotals;
  serviceCategories: RevenueBookServiceCategory[];
  rooms: Array<{ id: string; number: string }>;
  canManage: boolean;
  canOwnerEdit: boolean;
  canToggleFrontdeskEdit: boolean;
  allowFrontdeskEdit: boolean;
  canImportExcel: boolean;
}
