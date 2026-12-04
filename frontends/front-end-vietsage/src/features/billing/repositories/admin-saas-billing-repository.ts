import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";

export type Period = {
  id: string;
  contractId?: string;
  periodStart: string;
  periodEnd: string;
  status: "DRAFT" | "FINALIZED" | "VOID";
  total: number;
  dueAt?: string;
  settledAmount?: number;
  outstandingAmount?: number;
  paymentState?: "UNPAID" | "PARTIALLY_PAID" | "PAID";
  isOverdue?: boolean;
  debtNoticeCount?: number;
  debtNoticeSentAt?: string | null;
  contract?: {
    id: string;
    hotelId: string;
    hotel?: { id: string; name: string; code: string };
    revisions?: Array<{
      pricingModel: "FIXED" | "PERCENTAGE";
      roomDayUnitPrice: number;
      currency: string;
    }>;
  };
  billableDaysCount?: number;
};

export type Contract = {
  id: string;
  hotelId: string;
  status: "ACTIVE" | "SUSPENDED" | "TERMINATED";
  onboardedAt: string;
  billingStartedAt: string;
  hotel: { id: string; name: string; code: string };
  revisions: Array<{
    id: string;
    roomDayUnitPrice: number;
    pricingModel: "FIXED" | "PERCENTAGE";
    currency: string;
    starTierSnapshot: number;
    effectiveFrom?: string;
  }>;
  finalizedPeriodCount: number;
  selectedPeriodId: string | null;
};

export type Summary = {
  activeContracts: number;
  finalizedPeriods: number;
  finalizedAmount: number;
  collectedAmount: number;
  outstandingAmount: number;
  unpaidPeriodCount: number;
  overduePeriodCount: number;
  overdueAmount: number;
  duePeriods: Period[];
};

type HotelOption = {
  id: string;
  name: string;
  code?: string;
};

export const ADMIN_BILLING_PAGE_SIZE = 25;

export type BillingPageQuery = {
  page: number;
  search?: string;
  status?: "ACTIVE";
  periodStart?: string;
  periodEnd?: string;
  unpaidOnly?: boolean;
  paymentState?: "PAID";
  isOverdue?: boolean;
};

type Page<T> = { items: T[]; page: number; total: number; limit: number };

async function read<T>(path: string, signal: AbortSignal) {
  return (await requestInternalApiEnvelope<T>(path, { method: "GET", signal })).data;
}

function pageParams(filters: BillingPageQuery) {
  const params = new URLSearchParams({ limit: String(ADMIN_BILLING_PAGE_SIZE) });
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined) params.set(key, String(value));
  }
  return params.toString();
}

const billingPath = "/api/admin/platform-billing";

export const adminSaasBillingRepository = {
  summary: (signal: AbortSignal) => read<Summary>(`${billingPath}/dashboard/summary`, signal),
  periods: (filters: BillingPageQuery, signal: AbortSignal) =>
    read<Page<Period>>(`${billingPath}/periods?${pageParams(filters)}`, signal),
  period: (periodId: string, signal: AbortSignal) =>
    read<Period>(`${billingPath}/periods/${encodeURIComponent(periodId)}`, signal),
  contracts: (filters: BillingPageQuery, signal: AbortSignal) =>
    read<Page<Contract>>(`${billingPath}/contracts?${pageParams(filters)}`, signal),
  contractHotels: (signal: AbortSignal) =>
    read<Array<{ hotelId: string; status: Contract["status"] }>>(`${billingPath}/contracts?status=ACTIVE`, signal),
  hotels: (signal: AbortSignal) => read<{ items: HotelOption[] }>("/api/admin/hotels?limit=100", signal),
};
