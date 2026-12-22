import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";

export type BookingDepositTab = "hotels" | "pending" | "settled" | "review";

export interface BookingDepositPolicy {
  environment: "sandbox" | "production";
  depositPercent: 30 | 50 | 100;
  holdMinutes: number;
  bankCode: string;
  accountNumber: string;
  accountName: string;
  updatedAt: string | null;
}

export interface HotelDepositBalanceRow {
  hotelId: string;
  hotelName: string;
  hotelCode: string;
  outstanding: string;
  settled: string;
  pendingCount?: string;
  settledCount?: string;
}

export interface HotelDepositHoldRow {
  code: string;
  depositPercent: number;
  depositAmount: number;
  totalAmount: number;
  guestName?: string;
  guestPhone?: string;
  checkInAt?: string;
  checkOutAt?: string;
  paidAt: string | null;
  reference: string | null;
  settledAt: string | null;
  settlementRef: string | null;
  settledBy: string | null;
  payoutStatus: "PENDING_PAYOUT" | "SETTLED";
  eligible?: boolean;
}

export interface SePayReviewEventRow {
  id: string;
  code: string | null;
  amount: string | number;
  reference: string | null;
  createdAt: string;
  reviewReason?: "PAYMENT_AFTER_EXPIRY" | "UNKNOWN_BOOKING" | "AMOUNT_MISMATCH" | "REVIEW_REQUIRED";
  holdStatus?: string | null;
  expectedAmount?: string | number | null;
  guestName?: string | null;
  guestPhone?: string | null;
}

export interface BookingDepositsListResponse<TRow = unknown> {
  policy: BookingDepositPolicy;
  ready: boolean;
  rows: TRow[];
  hasMore: boolean;
}

export interface BookingDepositsQuery {
  tab: BookingDepositTab;
  page: number;
  hotelId?: string;
}

export interface UpdateBookingDepositPolicyInput {
  depositPercent: 30 | 50 | 100;
  holdMinutes: number;
  bankCode: string;
  accountNumber: string;
  accountName: string;
  environment: "sandbox" | "production";
  updatedAt: string | null;
}

export interface SettleBookingDepositsInput {
  hotelId?: string;
  all?: boolean;
  environment: "sandbox" | "production";
  reference: string;
  code?: string;
  amount?: number;
  items?: Array<{ code: string; amount: number }>;
}

export const adminBookingDepositsRepository = {
  async list<TRow = unknown>(
    query: BookingDepositsQuery,
    signal?: AbortSignal,
  ): Promise<BookingDepositsListResponse<TRow>> {
    const params = new URLSearchParams({
      tab: query.tab,
      page: String(query.page),
    });
    if (query.hotelId) params.set("hotelId", query.hotelId);
    const { data } = await requestInternalApiEnvelope<BookingDepositsListResponse<TRow>>(
      `/api/admin/platform-billing/booking-deposits?${params.toString()}`,
      { method: "GET", signal },
    );
    return data;
  },

  async configurePolicy(input: UpdateBookingDepositPolicyInput): Promise<{ saved: boolean }> {
    const { data } = await requestInternalApiEnvelope<{ saved: boolean }>(
      "/api/admin/platform-billing/booking-deposits/policy",
      {
        method: "PATCH",
        body: input,
      },
    );
    return data;
  },

  async settle(input: SettleBookingDepositsInput): Promise<{ recorded: boolean; count?: number }> {
    const { data } = await requestInternalApiEnvelope<{ recorded: boolean; count?: number }>(
      "/api/admin/platform-billing/booking-deposits/settlements",
      {
        method: "POST",
        body: input,
      },
    );
    return data;
  },
};
