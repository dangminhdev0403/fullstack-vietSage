import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";

export type BookingDepositTab = "requests" | "hotels" | "batches" | "pending" | "settled" | "review";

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
  payoutBankCode?: string | null;
  payoutAccountNumber?: string | null;
  payoutAccountName?: string | null;
  outstanding: string;
  availableAmount?: string;
  requestedAmount?: string;
  settled: string;
  pendingCount?: string;
  availableCount?: string;
  requestedCount?: string;
  settledCount?: string;
  openRequestCount?: string;
}

export interface AdminPayoutBatchRow {
  id: string;
  code: string;
  hotelId: string;
  hotelName: string;
  hotelCode: string;
  environment?: string;
  status: "REQUESTED" | "PAID" | "CANCELLED";
  source: string;
  periodMonth: string | null;
  totalAmount: number;
  holdCount: number;
  payoutBankCode: string | null;
  payoutAccountNumber: string | null;
  payoutAccountName: string | null;
  qrUrl: string | null;
  requestedAt: string;
  paidAt: string | null;
  bankReference: string | null;
  note: string | null;
  cancelledAt?: string | null;
  cancelReason: string | null;
}

export interface AdminPayoutBatchHoldRow {
  code: string;
  depositPercent: number;
  depositAmount: number;
  totalAmount: number;
  guestName: string;
  guestPhone: string;
  checkInAt: string;
  checkOutAt: string;
  paidAt: string | null;
  reference: string | null;
  settledAt: string | null;
  settlementRef: string | null;
}

export interface AdminPayoutBatchDetailResponse {
  batch: AdminPayoutBatchRow;
  holds: AdminPayoutBatchHoldRow[];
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
  payoutBatchId?: string | null;
  payoutBatchCode?: string | null;
  payoutStatus: "PENDING_PAYOUT" | "IN_BATCH" | "SETTLED";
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
  requestedBatchCount?: number;
  rows: TRow[];
  hasMore: boolean;
}

export interface BookingDepositsQuery {
  tab: BookingDepositTab;
  page: number;
  hotelId?: string;
  month?: string;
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
  reference?: string;
  code?: string;
  amount?: number;
  items?: Array<{ code: string; amount: number }>;
}

export interface UpdateHotelPayoutAccountInput {
  hotelId: string;
  bankCode: string;
  accountNumber: string;
  accountName: string;
}

export interface PayPayoutBatchInput {
  batchId: string;
  environment: "sandbox" | "production";
  bankReference?: string;
  note?: string;
}

export interface CancelPayoutBatchInput {
  batchId: string;
  environment: "sandbox" | "production";
  reason?: string;
}

export interface DirectPayHotelInput {
  hotelId: string;
  environment: "sandbox" | "production";
  month?: string;
  holdCodes?: string[];
  bankReference?: string;
  note?: string;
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
    if (query.month) params.set("month", query.month);
    const { data } = await requestInternalApiEnvelope<BookingDepositsListResponse<TRow>>(
      `/api/admin/platform-billing/booking-deposits?${params.toString()}`,
      { method: "GET", signal },
    );
    return data;
  },

  async getPayoutBatchDetail(
    batchId: string,
    signal?: AbortSignal,
  ): Promise<AdminPayoutBatchDetailResponse> {
    const { data } = await requestInternalApiEnvelope<AdminPayoutBatchDetailResponse>(
      `/api/admin/platform-billing/booking-deposits/payout-batches/${encodeURIComponent(batchId)}`,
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

  async updateHotelPayoutAccount(input: UpdateHotelPayoutAccountInput): Promise<{ saved: boolean }> {
    const { hotelId, ...body } = input;
    const { data } = await requestInternalApiEnvelope<{ saved: boolean }>(
      `/api/admin/platform-billing/booking-deposits/hotels/${encodeURIComponent(hotelId)}/payout-account`,
      {
        method: "PUT",
        body,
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

  async payPayoutBatch(
    input: PayPayoutBatchInput,
  ): Promise<{ recorded: boolean; batchId: string; batchCode: string; count: number; totalAmount: number }> {
    const { batchId, ...body } = input;
    const { data } = await requestInternalApiEnvelope<{
      recorded: boolean;
      batchId: string;
      batchCode: string;
      count: number;
      totalAmount: number;
    }>(
      `/api/admin/platform-billing/booking-deposits/payout-batches/${encodeURIComponent(batchId)}/pay`,
      {
        method: "POST",
        body,
      },
    );
    return data;
  },

  async cancelPayoutBatch(
    input: CancelPayoutBatchInput,
  ): Promise<{ cancelled: boolean; batchId: string; batchCode: string }> {
    const { batchId, ...body } = input;
    const { data } = await requestInternalApiEnvelope<{
      cancelled: boolean;
      batchId: string;
      batchCode: string;
    }>(
      `/api/admin/platform-billing/booking-deposits/payout-batches/${encodeURIComponent(batchId)}/cancel`,
      {
        method: "POST",
        body,
      },
    );
    return data;
  },

  async directPayHotel(
    input: DirectPayHotelInput,
  ): Promise<{ recorded: boolean; batchId: string; batchCode: string; count: number; totalAmount: number }> {
    const { data } = await requestInternalApiEnvelope<{
      recorded: boolean;
      batchId: string;
      batchCode: string;
      count: number;
      totalAmount: number;
    }>("/api/admin/platform-billing/booking-deposits/payout-batches/direct-pay", {
      method: "POST",
      body: input,
    });
    return data;
  },
};
