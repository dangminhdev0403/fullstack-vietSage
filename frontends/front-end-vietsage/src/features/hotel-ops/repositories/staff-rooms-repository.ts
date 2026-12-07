import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import type {
  BulkReservationInput,
  BulkReservationResult,
  GroupConfirmationData,
  HotelArrival,
  HotelArrivalGroup,
  HotelOpsPage,
  HotelRoomBlock,
  HotelRoomSummary,
  HotelStaySummary,
  HotelConfirmationTemplateConfig,
  HotelPriorityAlertsResponse,
  CreateRoomBlockInput,
  ReleaseRoomBlockResult,
  ReservationConfirmationData,
  StayFolioContext,
  UpdateReservationInput,
  BookingSourcePartnerItem,
  CreateBookingSourcePartnerInput,
  CreateHotelStayInput,
  HotelStaffAssignmentItem,
  HotelCheckInResult,
} from "@/features/hotel-ops/types/hotel-ops-contract";
import type {
  BillingPage,
  CashMovementsQuery,
  CashMovementsResponse,
  FolioItem,
  FolioListItem,
  FolioSummary,
  ConfirmManualPaymentResult,
} from "@/features/billing/types/billing-contract";
import { generateReceivableCollectionIdempotencyKey } from "@/features/billing/utils/idempotency";

export type StaffRoomsListInput = Readonly<{
  roomTypeId?: string;
  page?: number;
  limit?: number;
  q?: string;
  status?: string;
  floor?: string;
  zone?: string;
  type?: string;
  vipOnly?: boolean;
  businessDate?: string;
}>;

export type { StayFolioContext } from "../types/hotel-ops-contract";

export type HotelArrivalReservationItem = HotelArrival & {
  activeStayId?: string | null;
  assignedRoomId?: string | null;
  assignedRoomNumber?: string | null;
  roomTypeId?: string | null;
  roomTypeName?: string | null;
  guestCount?: number | null;
  ratePerNight?: number | string | null;
  totalAmount?: number | string | null;
  depositAmount?: number | string | null;
};

export type GroupRoomDetailItem = {
  id?: string;
  reservationId?: string;
  reservationCode: string;
  groupCode?: string | null;
  status: HotelArrival["status"];
  guestDisplayName?: string;
  guestName?: string;
  guestPhone?: string | null;
  guestCount?: number | null;
  plannedCheckInAt?: string;
  plannedCheckOutAt?: string;
  checkInDate?: string;
  checkOutDate?: string;
  roomId?: string | null;
  assignedRoomId?: string | null;
  roomNumber?: string | null;
  assignedRoomNumber?: string | null;
  roomTypeId?: string | null;
  roomTypeName?: string | null;
  rate?: number | string | null;
  ratePerNight?: number | string | null;
  nightlyRate?: number | string | null;
  nightlyRateSnapshot?: number | string | null;
  totalAmount?: number | string | null;
  depositAmount?: number | string | null;
  activeStayId?: string | null;
  stayId?: string | null;
  notes?: string | null;
  updatedAt?: string | null;
  room?: {
    id: string;
    roomNumber: string;
    type?: string | null;
    maxOccupancy?: number | null;
  } | null;
};

export type GroupBookingDetailResponse = {
  groupCode?: string;
  leadGuestName?: string;
  leadGuestPhone?: string | null;
  checkInDate?: string;
  checkOutDate?: string;
  plannedCheckInAt?: string;
  plannedCheckOutAt?: string;
  notes?: string | null;
  rooms?: GroupRoomDetailItem[];
};

export type BookingPaymentItem = {
  id: string;
  hotelId: string;
  reservationId?: string | null;
  groupCode?: string | null;
  stayId?: string | null;
  paymentType?: string;
  inputMode?: "AMOUNT" | "PERCENT";
  percentValue?: number | null;
  amount: number | string;
  receivedAmount?: number | string;
  currency?: string;
  paymentMethod: string;
  status?: string;
  referenceCode?: string | null;
  notes?: string | null;
  createdAt?: string;
};

export type ListBookingPaymentsQuery = {
  reservationId?: string;
  groupCode?: string;
  stayId?: string;
  paymentType?: string;
  page?: number;
  limit?: number;
};

export type PaymentSplitPayloadItem = {
  method: "CASH" | "BANK_TRANSFER" | "MANUAL";
  amount: number;
  receivingAccount?: string | null;
  destinationAccount?: string | null;
};

export type CreateBookingPaymentInput = {
  reservationId?: string;
  groupId?: string;
  groupCode?: string;
  stayId?: string;
  paymentType?: "DEPOSIT" | "PREPAYMENT" | "ADJUSTMENT" | "REFUND" | string;
  intent?: "DEPOSIT" | "ADVANCE" | "FULL" | string;
  inputMode?: "AMOUNT" | "PERCENT" | "FULL";
  percentValue?: number;
  amount?: number;
  receivedAmount?: number;
  paymentMethod?: "CASH" | "BANK_TRANSFER" | "QR" | "EWALLET" | "MANUAL" | string;
  splits?: PaymentSplitPayloadItem[];
  referenceCode?: string;
  notes?: string;
  idempotencyKey?: string;
};

export type ReceivableItem = {
  id: string;
  hotelId: string;
  stayId?: string | null;
  folioId?: string | null;
  invoiceId?: string | null;
  reservationId?: string | null;
  groupCode?: string | null;
  debtorName: string;
  debtorType?: "GUEST" | "PARTNER" | "COMPANY" | "INDIVIDUAL" | "AGENT" | "GROUP" | string;
  debtorPartnerId?: string | null;
  assigneeUserId?: string | null;
  contactPhone?: string | null;
  amount: number | string;
  originalAmount?: number | string;
  paidAmount?: number | string;
  outstandingAmount?: number | string;
  balanceAmount?: number | string;
  status: "OPEN" | "PARTIALLY_COLLECTED" | "PARTIALLY_PAID" | "SETTLED" | "WRITTEN_OFF" | string;
  dueDate?: string | null;
  notes?: string | null;
  transferredAt?: string | null;
  createdAt?: string;
  bookingCode?: string | null;
  roomNumber?: string | null;
  stayDates?: { checkIn: string | null; checkOut: string | null } | null;
  invoiceNumber?: string | null;
  folioNumber?: string | null;
  debtorPartnerName?: string | null;
  collections?: Array<{
    id: string;
    collectedAmount: number;
    paymentMethod: string;
    destinationAccount?: string | null;
    collectedAt: string;
    reference?: string | null;
    notes?: string | null;
  }>;
};

export type ListReceivablesQuery = {
  status?: string;
  debtorType?: string;
  q?: string;
  stayId?: string;
  reservationId?: string;
  groupCode?: string;
  page?: number;
  limit?: number;
  includeCollections?: boolean;
};

export type ReceivablesPage = HotelOpsPage<ReceivableItem> & {
  summary?: { original: number; paid: number; outstanding: number; openCount: number };
};

export type TransferStayToReceivableInput = {
  debtorName?: string;
  debtorType?: "GUEST" | "PARTNER" | "COMPANY" | "INDIVIDUAL" | "AGENT" | "GROUP" | string;
  debtorPartnerId?: string;
  assigneeUserId?: string;
  contactPhone?: string;
  taxCode?: string;
  companyName?: string;
  amount?: number;
  dueDate?: string;
  notes?: string;
};

export type CollectReceivableInput = {
  amount?: number;
  collectedAmount?: number;
  collectedAt?: string | null;
  paymentMethod?: "CASH" | "BANK_TRANSFER" | "QR" | "EWALLET" | "MANUAL" | string;
  destinationAccount?: string | null;
  receivingAccount?: string | null;
  idempotencyKey?: string;
  splits?: PaymentSplitPayloadItem[];
  collectionSplits?: PaymentSplitPayloadItem[];
  referenceCode?: string;
  reference?: string;
  notes?: string | null;
};

export const staffRoomsRepository = {
  async issueCheckoutInvoice(
    hotelId: string,
    folioId: string,
    expectedBalanceAmount: number,
    reconciliations?: Array<{
      requestId: string;
      action: "provided" | "cancelled";
      cancelReason?: string;
    }>,
    adjustments?: Array<{
      clientRequestId: string;
      itemType: "MANUAL_CHARGE" | "DISCOUNT";
      name: string;
      description?: string;
      amount: number;
      quantity?: number;
    }>,
    checkoutTiming?: {
      effectiveCheckOutAt?: string;
      hourlyCheckoutMode?: "ON_TIME" | "ADJUSTED";
      forReceivable?: boolean;
    },
  ) {
    const response = await requestInternalApiEnvelope<{ id: string; balanceAmount: number | string }>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/billing/folios/${encodeURIComponent(folioId)}/invoice`,
      {
        method: "POST",
        body: {
          expectedBalanceAmount,
          ...(reconciliations && reconciliations.length > 0 ? { reconciliations } : {}),
          ...(adjustments && adjustments.length > 0 ? { adjustments } : {}),
          ...(checkoutTiming?.effectiveCheckOutAt
            ? { effectiveCheckOutAt: checkoutTiming.effectiveCheckOutAt }
            : {}),
          ...(checkoutTiming?.hourlyCheckoutMode
            ? { hourlyCheckoutMode: checkoutTiming.hourlyCheckoutMode }
            : {}),
          ...(checkoutTiming?.forReceivable ? { forReceivable: true } : {}),
        },
      },
    );
    return response.data;
  },

  async confirmCheckoutPayment(hotelId: string, invoiceId: string, input: {
    method?: "CASH" | "BANK_TRANSFER" | "MANUAL";
    amount?: number;
    splits?: PaymentSplitPayloadItem[];
    note: string;
    clientRequestId: string;
  }) {
    const response = await requestInternalApiEnvelope<ConfirmManualPaymentResult>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/billing/invoices/${encodeURIComponent(invoiceId)}/manual-payment`,
      { method: "POST", body: input },
    );
    const invoice = response.data.invoice.invoice;
    if (invoice.balanceAmount === undefined || invoice.balanceAmount === null) {
      throw new Error("CHECKOUT_NOT_SETTLED");
    }
    return { invoice: { status: invoice.status, balanceAmount: invoice.balanceAmount } };
  },

  async refundCheckout(hotelId: string, folioId: string, input: {
    amount: number;
    method?: "CASH" | "BANK_TRANSFER" | "MANUAL";
    splits?: PaymentSplitPayloadItem[];
    note?: string;
    clientRequestId?: string;
  }) {
    const response = await requestInternalApiEnvelope<{
      refundedAmount: number;
      invoice: { status: string; balanceAmount: number | string };
    }>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/billing/folios/${encodeURIComponent(folioId)}/refund`,
      { method: "POST", body: input },
    );
    return response.data;
  },

  async markRoomReady(hotelId: string, roomId: string, expectedUpdatedAt: string | undefined | null) {
    const response = await requestInternalApiEnvelope<HotelRoomSummary>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/rooms/${encodeURIComponent(roomId)}/ready`,
      { method: "PATCH", body: { expectedUpdatedAt } },
    );
    return response.data;
  },

  async updateRoomStatus(
    hotelId: string,
    roomId: string,
    payload: {
      status: "AVAILABLE" | "PROCESSING" | "MAINTENANCE" | "BLOCKED";
      expectedUpdatedAt?: string | null;
    },
    signal?: AbortSignal,
  ): Promise<HotelRoomSummary> {
    const response = await requestInternalApiEnvelope<HotelRoomSummary>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/rooms/${encodeURIComponent(roomId)}/status`,
      { method: "PATCH", body: payload, signal },
    );
    return response.data;
  },

  async createReservation(
    hotelId: string,
    payload: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<HotelArrival> {
    const response = await requestInternalApiEnvelope<HotelArrival>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/reservations`,
      { method: "POST", body: payload, signal },
    );
    return response.data;
  },

  async updateStay(
    hotelId: string,
    stayId: string,
    payload: {
      plannedCheckOutAt?: string;
      guestDisplayName?: string;
      guestPhone?: string;
      nightlyRateSnapshot?: number;
      expectedUpdatedAt?: string | null;
    },
    signal?: AbortSignal,
  ): Promise<HotelStaySummary> {
    const response = await requestInternalApiEnvelope<HotelStaySummary>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/stays/${encodeURIComponent(stayId)}`,
      { method: "PATCH", body: payload, signal },
    );
    return response.data;
  },

  async findOpenRoomFolio(hotelId: string, roomId: string, signal?: AbortSignal): Promise<FolioListItem | null> {
    const query = new URLSearchParams({ roomId });
    const response = await requestInternalApiEnvelope<FolioListItem | null>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/billing/folios?${query}`,
      { method: "GET", signal },
    );
    return response.data;
  },
  async list(
    hotelId: string,
    input?: StaffRoomsListInput,
    signal?: AbortSignal,
  ): Promise<HotelOpsPage<HotelRoomSummary>> {
    const params = new URLSearchParams();
    if (input?.page) params.set("page", String(input.page));
    if (input?.limit) params.set("limit", String(input.limit));
    if (input?.q?.trim()) params.set("q", input.q.trim());
    if (input?.status && input.status !== "all")
      params.set("status", input.status.toUpperCase());
    if (input?.floor && input.floor !== "all")
      params.set("floor", input.floor.trim());
    if (input?.zone && input.zone !== "all")
      params.set("zone", input.zone.trim());
    if (input?.type && input.type !== "all")
      params.set("type", input.type.trim());
    if (input?.roomTypeId) params.set("roomTypeId", input.roomTypeId);
    if (input?.vipOnly) params.set("vipOnly", "true");
    if (input?.businessDate) params.set("businessDate", input.businessDate);

    const qs = params.toString();
    const response = await requestInternalApiEnvelope<
      HotelOpsPage<HotelRoomSummary>
    >(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/rooms${qs ? `?${qs}` : ""}`,
      { method: "GET", signal },
    );
    return response.data;
  },

  async listAll(hotelId: string, signal?: AbortSignal): Promise<HotelOpsPage<HotelRoomSummary>> {
    const first = await staffRoomsRepository.list(hotelId, { page: 1, limit: 100 }, signal);
    const items = [...first.items];
    const seen = new Set(items.map((room) => room.id));
    for (let page = 2; items.length < first.total; page += 1) {
      const next = await staffRoomsRepository.list(hotelId, { page, limit: first.limit }, signal);
      const additions = next.items.filter((room) => !seen.has(room.id));
      if (!additions.length) throw new Error("Không thể tải đủ danh sách phòng. Vui lòng cập nhật lại.");
      for (const room of additions) seen.add(room.id);
      items.push(...additions);
    }
    return { ...first, items };
  },

  async getActiveFolioByStay(
    hotelId: string,
    stayId: string,
    signal?: AbortSignal,
  ): Promise<FolioListItem | null> {
    try {
      const response = await requestInternalApiEnvelope<FolioListItem>(
        `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/billing/stays/${encodeURIComponent(stayId)}/active-folio`,
        { method: "GET", signal },
      );
      return response.data;
    } catch (err: unknown) {
      const errorObj = err as { status?: number; data?: { code?: string } };
      if (errorObj?.status === 404 || errorObj?.data?.code === "NOT_FOUND") {
        return null;
      }
      throw err;
    }
  },

  async getFolioSummary(
    hotelId: string,
    folioId: string,
    signal?: AbortSignal,
  ): Promise<FolioSummary | null> {
    const response = await requestInternalApiEnvelope<FolioSummary>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/billing/folios/${encodeURIComponent(folioId)}/summary`,
      { method: "GET", signal },
    );
    return response.data;
  },

  async listFolioItems(
    hotelId: string,
    folioId: string,
    signal?: AbortSignal,
  ): Promise<FolioItem[]> {
    const response = await requestInternalApiEnvelope<BillingPage<FolioItem>>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/billing/folios/${encodeURIComponent(folioId)}/items?limit=100`,
      { method: "GET", signal },
    );
    return response.data?.items ?? [];
  },

  async getStayFolioContext(
    hotelId: string,
    stayId: string,
    signal?: AbortSignal,
  ): Promise<StayFolioContext> {
    const folio = await this.getActiveFolioByStay(hotelId, stayId, signal);
    if (!folio?.id) {
      return { folio: null, summary: null, items: [] };
    }
    const [summary, items] = await Promise.all([
      this.getFolioSummary(hotelId, folio.id, signal),
      this.listFolioItems(hotelId, folio.id, signal),
    ]);
    return {
      folio,
      summary,
      items,
    };
  },

  async createBulkReservations(
    hotelId: string,
    input: BulkReservationInput,
    signal?: AbortSignal,
  ): Promise<BulkReservationResult> {
    const response = await requestInternalApiEnvelope<BulkReservationResult>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/reservations/bulk`,
      {
        method: "POST",
        body: input,
        signal,
      },
    );
    return response.data;
  },

  async createAndCheckInStay(
    hotelId: string,
    input: CreateHotelStayInput,
    signal?: AbortSignal,
  ): Promise<HotelCheckInResult> {
    const response = await requestInternalApiEnvelope<HotelCheckInResult>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/stays/check-in`,
      {
        method: "POST",
        body: input,
        signal,
      },
    );
    return response.data;
  },

  async getReservationConfirmation(
    hotelId: string,
    reservationId: string,
    signal?: AbortSignal,
  ): Promise<ReservationConfirmationData> {
    const response = await requestInternalApiEnvelope<ReservationConfirmationData>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/reservations/${encodeURIComponent(reservationId)}/confirmation`,
      {
        method: "GET",
        signal,
      },
    );
    return response.data;
  },

  async getGroupConfirmation(
    hotelId: string,
    groupCode: string,
    signal?: AbortSignal,
  ): Promise<GroupConfirmationData> {
    const response = await requestInternalApiEnvelope<GroupConfirmationData>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/reservations/groups/${encodeURIComponent(groupCode)}/confirmation`,
      {
        method: "GET",
        signal,
      },
    );
    return response.data;
  },

  async getConfirmationTemplate(
    hotelId: string,
    signal?: AbortSignal,
  ): Promise<HotelConfirmationTemplateConfig | null> {
    const response = await requestInternalApiEnvelope<HotelConfirmationTemplateConfig | null>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/reservations/confirmation-template`,
      { method: "GET", signal },
    );
    return response.data;
  },

  async upsertConfirmationTemplate(
    hotelId: string,
    body: Partial<HotelConfirmationTemplateConfig>,
  ): Promise<HotelConfirmationTemplateConfig> {
    const response = await requestInternalApiEnvelope<HotelConfirmationTemplateConfig>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/reservations/confirmation-template`,
      {
        method: "PUT",
        body,
      },
    );
    return response.data;
  },

  async listGroupArrivals(
    hotelId: string,
    groupCode: string,
    signal?: AbortSignal,
  ): Promise<HotelArrivalReservationItem[]> {
    const trimmed = groupCode.trim();
    if (!trimmed) return [];
    const response = await requestInternalApiEnvelope<GroupBookingDetailResponse>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/reservations/groups/${encodeURIComponent(trimmed)}`,
      { method: "GET", signal },
    );
    const detail = response.data;
    const rooms = detail?.rooms ?? [];
    return rooms.map((room) => {
      const resolvedRoomId = room.assignedRoomId ?? room.roomId ?? room.room?.id ?? null;
      const resolvedRoomNumber =
        room.assignedRoomNumber ?? room.roomNumber ?? room.room?.roomNumber ?? null;
      const resolvedRoomType = room.roomTypeName ?? room.room?.type ?? null;
      const resolvedRate =
        room.ratePerNight ?? room.rate ?? room.nightlyRateSnapshot ?? room.nightlyRate ?? null;
      const resolvedActiveStayId = room.activeStayId ?? room.stayId ?? null;
      return {
        id: room.id ?? room.reservationId ?? room.reservationCode,
        hotelId,
        reservationCode: room.reservationCode,
        groupCode: room.groupCode ?? detail?.groupCode ?? trimmed,
        status: room.status,
        guestDisplayName: room.guestDisplayName ?? room.guestName ?? detail?.leadGuestName ?? "Khách đoàn",
        guestPhone: room.guestPhone ?? detail?.leadGuestPhone ?? null,
        plannedCheckInAt:
          room.plannedCheckInAt ??
          room.checkInDate ??
          detail?.plannedCheckInAt ??
          detail?.checkInDate ??
          "",
        plannedCheckOutAt:
          room.plannedCheckOutAt ??
          room.checkOutDate ??
          detail?.plannedCheckOutAt ??
          detail?.checkOutDate ??
          "",
        roomId: resolvedRoomId,
        room:
          resolvedRoomId || resolvedRoomNumber
            ? {
                id: resolvedRoomId ?? "",
                roomNumber: resolvedRoomNumber ?? "",
                type: resolvedRoomType,
                maxOccupancy: room.room?.maxOccupancy ?? room.guestCount ?? null,
              }
            : null,
        rate:
          resolvedRate !== null && resolvedRate !== undefined
            ? String(resolvedRate)
            : null,
        nightlyRateSnapshot:
          resolvedRate !== null && resolvedRate !== undefined
            ? String(resolvedRate)
            : null,
        notes: room.notes ?? detail?.notes ?? null,
        updatedAt: room.updatedAt ?? undefined,
        activeStayId: resolvedActiveStayId,
        assignedRoomId: resolvedRoomId,
        assignedRoomNumber: resolvedRoomNumber,
        roomTypeId: room.roomTypeId ?? null,
        roomTypeName: resolvedRoomType,
        guestCount: room.guestCount,
        ratePerNight: resolvedRate,
        totalAmount:
          room.totalAmount !== null && room.totalAmount !== undefined
            ? Number(room.totalAmount)
            : null,
        depositAmount: room.depositAmount ?? null,
      };
    });
  },

  async getGroupDetails(
    hotelId: string,
    groupCode: string,
    signal?: AbortSignal,
  ): Promise<GroupBookingDetailResponse> {
    const response = await requestInternalApiEnvelope<GroupBookingDetailResponse>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/reservations/groups/${encodeURIComponent(groupCode.trim())}`,
      { method: "GET", signal },
    );
    return response.data;
  },

  async updateGroupSharedFields(
    hotelId: string,
    groupCode: string,
    payload: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const response = await requestInternalApiEnvelope<unknown>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/reservations/groups/${encodeURIComponent(groupCode.trim())}`,
      {
        method: "PATCH",
        body: payload,
        signal,
      },
    );
    return response.data;
  },

  async assignReservationRoom(
    hotelId: string,
    reservationId: string,
    payload: {
      roomId: string;
      nightlyRateSnapshot?: number;
      expectedUpdatedAt?: string;
      expectedRoomId?: string | null;
    },
    signal?: AbortSignal,
  ): Promise<HotelArrival> {
    const response = await requestInternalApiEnvelope<HotelArrival>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/reservations/${encodeURIComponent(reservationId)}/room`,
      {
        method: "PUT",
        body: payload,
        signal,
      },
    );
    return response.data;
  },

  async updateReservation(
    hotelId: string,
    reservationId: string,
    payload: UpdateReservationInput,
    signal?: AbortSignal,
  ): Promise<HotelArrival> {
    const response = await requestInternalApiEnvelope<HotelArrival>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/reservations/${encodeURIComponent(reservationId)}`,
      {
        method: "PATCH",
        body: payload,
        signal,
      },
    );
    return response.data;
  },

  async updateReservationDates(
    hotelId: string,
    reservationId: string,
    payload: {
      startDate: string;
      endDate: string;
      plannedCheckInAt: string;
      plannedCheckOutAt: string;
      rate?: number;
      nightlyRateSnapshot?: number;
      expectedUpdatedAt?: string;
    },
    signal?: AbortSignal,
  ): Promise<HotelArrival> {
    const response = await requestInternalApiEnvelope<HotelArrival>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/reservations/${encodeURIComponent(reservationId)}/dates`,
      {
        method: "PATCH",
        body: payload,
        signal,
      },
    );
    return response.data;
  },

  async placeReservationRoom(
    hotelId: string,
    reservationId: string,
    payload: {
      targetRoomId?: string | null;
      swapWithReservationId?: string;
      expectedUpdatedAt?: string;
    },
    signal?: AbortSignal,
  ): Promise<unknown> {
    const response = await requestInternalApiEnvelope<unknown>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/reservations/${encodeURIComponent(reservationId)}/placement`,
      {
        method: "PUT",
        body: payload,
        signal,
      },
    );
    return response.data;
  },

  async getReservation(
    hotelId: string,
    reservationId: string,
    signal?: AbortSignal,
  ): Promise<HotelArrival> {
    const response = await requestInternalApiEnvelope<HotelArrival>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/reservations/${encodeURIComponent(reservationId)}`,
      {
        method: "GET",
        signal,
      },
    );
    return response.data;
  },

  async getPriorityAlerts(
    hotelId: string,
    signal?: AbortSignal,
  ): Promise<HotelPriorityAlertsResponse> {
    const response = await requestInternalApiEnvelope<HotelPriorityAlertsResponse>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/rooms/priority-alerts`,
      { method: "GET", signal },
    );
    return response.data;
  },

  async listDepartures(
    hotelId: string,
    input: import("../types/hotel-ops-contract").ListStayDeparturesQuery,
    signal?: AbortSignal,
  ) {
    const params = new URLSearchParams({
      date: input.date, page: String(input.page ?? 1), limit: String(input.limit ?? 20),
      ...(input.q?.trim() ? { q: input.q.trim() } : {}),
      ...(input.status ? { status: input.status } : {}),
    });
    return (await requestInternalApiEnvelope<HotelOpsPage<import("../types/hotel-ops-contract").StayDeparture>>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/stay-departures?${params}`, { method: "GET", signal },
    )).data;
  },

  async getDepartureRoom(hotelId: string, stayId: string, signal?: AbortSignal) {
    return (await requestInternalApiEnvelope<HotelRoomSummary>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/stay-departures/${encodeURIComponent(stayId)}/room`, { method: "GET", signal },
    )).data;
  },

  async listArrivals(
    hotelId: string,
    input: {
      from?: string;
      to?: string;
      includeOverdue?: boolean;
      arrivalStatus?: "assigned" | "unassigned" | "checked_in";
      q?: string;
      limit?: number;
      page?: number;
    },
    signal?: AbortSignal,
  ): Promise<HotelOpsPage<HotelArrival>> {
    const params = new URLSearchParams({
      limit: String(input.limit ?? 100),
      ...(input.page ? { page: String(input.page) } : {}),
      ...(input.to ? { to: input.to } : {}),
      ...(input.from ? { from: input.from } : {}),
      ...(input.includeOverdue ? { includeOverdue: "true" } : {}),
      ...(input.arrivalStatus ? { arrivalStatus: input.arrivalStatus } : {}),
      ...(input.q?.trim() ? { q: input.q.trim() } : {}),
    });
    const response = await requestInternalApiEnvelope<HotelOpsPage<HotelArrival>>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/arrivals?${params}`,
      { method: "GET", signal },
    );
    return response.data;
  },

  async listArrivalGroups(
    hotelId: string,
    input: {
      from?: string;
      to?: string;
      groupStatus?: "ready" | "partial" | "completed";
      q?: string;
      limit?: number;
      page?: number;
    },
    signal?: AbortSignal,
  ): Promise<HotelOpsPage<HotelArrivalGroup>> {
    const params = new URLSearchParams({
      limit: String(input.limit ?? 20),
      ...(input.page ? { page: String(input.page) } : {}),
      ...(input.to ? { to: input.to } : {}),
      ...(input.from ? { from: input.from } : {}),
      ...(input.groupStatus ? { groupStatus: input.groupStatus } : {}),
      ...(input.q?.trim() ? { q: input.q.trim() } : {}),
    });
    const response = await requestInternalApiEnvelope<HotelOpsPage<HotelArrivalGroup>>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/arrival-groups?${params}`,
      { method: "GET", signal },
    );
    return response.data;
  },

  async cancelReservation(
    hotelId: string,
    reservationId: string,
    payload?: { reason?: string },
    signal?: AbortSignal,
  ): Promise<HotelArrival> {
    const response = await requestInternalApiEnvelope<HotelArrival>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/reservations/${encodeURIComponent(reservationId)}/cancel`,
      {
        method: "POST",
        body: payload ?? {},
        signal,
      },
    );
    return response.data;
  },

  async markNoShowReservation(
    hotelId: string,
    reservationId: string,
    payload?: { reason?: string },
    signal?: AbortSignal,
  ): Promise<HotelArrival> {
    const response = await requestInternalApiEnvelope<HotelArrival>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/reservations/${encodeURIComponent(reservationId)}/no-show`,
      {
        method: "POST",
        body: payload ?? {},
        signal,
      },
    );
    return response.data;
  },

  async listBookingPayments(
    hotelId: string,
    query?: ListBookingPaymentsQuery,
    signal?: AbortSignal,
  ): Promise<HotelOpsPage<BookingPaymentItem>> {
    const params = new URLSearchParams();
    if (query?.reservationId) params.set("reservationId", query.reservationId);
    if (query?.groupCode) params.set("groupCode", query.groupCode);
    if (query?.stayId) params.set("stayId", query.stayId);
    if (query?.paymentType) params.set("paymentType", query.paymentType);
    if (query?.page) params.set("page", String(query.page));
    if (query?.limit) params.set("limit", String(query.limit));

    const qs = params.toString();
    const response = await requestInternalApiEnvelope<
      HotelOpsPage<BookingPaymentItem> | BookingPaymentItem[]
    >(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/billing/booking-payments${qs ? `?${qs}` : ""}`,
      { method: "GET", signal },
    );
    if (Array.isArray(response.data)) {
      return {
        items: response.data,
        total: response.data.length,
        page: 1,
        limit: response.data.length || 50,
      };
    }
    return response.data;
  },

  async createBookingPayment(
    hotelId: string,
    payload: CreateBookingPaymentInput,
    signal?: AbortSignal,
  ): Promise<BookingPaymentItem> {
    const hasSplits = Boolean(payload.splits && payload.splits.length > 0);
    const mappedMethod =
      payload.paymentMethod === "QR" ? "BANK_TRANSFER" :
      payload.paymentMethod || (hasSplits ? payload.splits![0].method : "CASH");
    const mappedMode = hasSplits ? "AMOUNT" : (payload.inputMode || "AMOUNT");
    const splitSum = hasSplits
      ? Math.round(payload.splits!.reduce((acc, item) => acc + item.amount, 0) * 100) / 100
      : undefined;
    const body = {
      reservationId: payload.reservationId,
      groupId: payload.groupId,
      groupCode: payload.groupCode,
      stayId: payload.stayId,
      paymentType: payload.paymentType,
      intent: payload.intent || "DEPOSIT",
      inputMode: mappedMode,
      percentValue: hasSplits ? undefined : payload.percentValue,
      amount: splitSum ?? payload.amount,
      receivedAmount: splitSum ?? payload.receivedAmount ?? payload.amount,
      paymentMethod: mappedMethod,
      ...(hasSplits ? { splits: payload.splits } : {}),
      ...(payload.idempotencyKey ? { idempotencyKey: payload.idempotencyKey } : {}),
      notes: [payload.referenceCode ? `Tham chiếu: ${payload.referenceCode}` : "", payload.notes].filter(Boolean).join(" - ") || undefined,
    };
    const response = await requestInternalApiEnvelope<BookingPaymentItem>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/billing/booking-payments`,
      {
        method: "POST",
        body,
        signal,
      },
    );
    return response.data;
  },

  async listReceivables(
    hotelId: string,
    query?: ListReceivablesQuery,
    signal?: AbortSignal,
  ): Promise<ReceivablesPage> {
    const params = new URLSearchParams();
    if (query?.status) params.set("status", query.status);
    if (query?.debtorType) params.set("debtorType", query.debtorType);
    if (query?.q?.trim()) params.set("q", query.q.trim());
    if (query?.stayId) params.set("stayId", query.stayId);
    if (query?.reservationId) params.set("reservationId", query.reservationId);
    if (query?.groupCode) params.set("groupCode", query.groupCode);
    if (query?.includeCollections === false) params.set("includeCollections", "false");
    if (query?.page) params.set("page", String(query.page));
    if (query?.limit) params.set("limit", String(query.limit));

    const qs = params.toString();
    const response = await requestInternalApiEnvelope<
      ReceivablesPage | ReceivableItem[]
    >(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/billing/receivables${qs ? `?${qs}` : ""}`,
      { method: "GET", signal },
    );
    if (Array.isArray(response.data)) {
      return {
        items: response.data,
        total: response.data.length,
        page: 1,
        limit: response.data.length || 50,
      };
    }
    return response.data;
  },

  async getReceivable(hotelId: string, id: string, signal?: AbortSignal): Promise<ReceivableItem> {
    const response = await requestInternalApiEnvelope<ReceivableItem>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/billing/receivables/${encodeURIComponent(id)}`,
      { method: "GET", signal },
    );
    return response.data;
  },

  async transferStayToReceivable(
    hotelId: string,
    stayId: string,
    payload: TransferStayToReceivableInput,
    signal?: AbortSignal,
  ): Promise<ReceivableItem> {
    const mappedDebtorType =
      payload.debtorType === "INDIVIDUAL" ? "GUEST" :
      payload.debtorType === "AGENT" ? "PARTNER" :
      payload.debtorType || "GUEST";
    const body = {
      debtorName: payload.debtorName,
      debtorType: mappedDebtorType,
      debtorPartnerId: payload.debtorPartnerId,
      assigneeUserId: payload.assigneeUserId,
      amount: payload.amount,
      dueDate: payload.dueDate,
      notes: [
        payload.contactPhone ? `SĐT: ${payload.contactPhone}` : "",
        payload.companyName ? `Đơn vị: ${payload.companyName}` : "",
        payload.notes,
      ].filter(Boolean).join(" - ") || undefined,
    };
    const response = await requestInternalApiEnvelope<ReceivableItem>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/billing/stays/${encodeURIComponent(stayId)}/transfer-to-receivable`,
      {
        method: "POST",
        body,
        signal,
      },
    );
    return response.data;
  },

  async collectReceivable(
    hotelId: string,
    receivableId: string,
    payload: CollectReceivableInput,
    signal?: AbortSignal,
  ): Promise<ReceivableItem> {
    const rawSplits = payload.splits ?? payload.collectionSplits;
    const hasSplits = Boolean(rawSplits && rawSplits.length > 0);
    const mappedMethod =
      payload.paymentMethod === "QR" ? "BANK_TRANSFER" :
      payload.paymentMethod || (hasSplits ? rawSplits![0].method : "CASH");
    const splitSum = hasSplits
      ? Math.round(rawSplits!.reduce((acc, item) => acc + item.amount, 0) * 100) / 100
      : undefined;
    const finalAmount = splitSum ?? payload.collectedAmount ?? payload.amount ?? 0;
    const collectedAtDate = payload.collectedAt ? payload.collectedAt.slice(0, 10) : new Date().toISOString().slice(0, 10);
    const resolvedAccount = payload.destinationAccount ?? payload.receivingAccount ?? undefined;

    const normalizedSplits = hasSplits
      ? rawSplits!.map((leg) => {
          const legAcc = leg.receivingAccount ?? leg.destinationAccount ?? resolvedAccount ?? null;
          return {
            method: leg.method,
            amount: leg.amount,
            ...(legAcc ? { receivingAccount: legAcc, destinationAccount: legAcc } : {}),
          };
        })
      : undefined;

    const idempotencyKey =
      payload.idempotencyKey?.trim() ||
      generateReceivableCollectionIdempotencyKey({
        receivableId,
        amount: finalAmount,
        collectedAtDate,
        method: mappedMethod,
        destinationAccount: resolvedAccount,
        splits: normalizedSplits,
      });

    const body = {
      collectedAmount: finalAmount,
      amount: finalAmount,
      paymentMethod: mappedMethod,
      ...(normalizedSplits
        ? { splits: normalizedSplits, collectionSplits: normalizedSplits }
        : {}),
      destinationAccount: resolvedAccount,
      receivingAccount: resolvedAccount,
      ...(payload.collectedAt ? { collectedAt: payload.collectedAt } : {}),
      idempotencyKey,
      reference: payload.reference ?? payload.referenceCode ?? idempotencyKey,
      notes: payload.notes || undefined,
    };
    const response = await requestInternalApiEnvelope<ReceivableItem>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/billing/receivables/${encodeURIComponent(receivableId)}/collect`,
      {
        method: "POST",
        body,
        signal,
      },
    );
    return response.data;
  },

  async getCashMovements(
    hotelId: string,
    query?: CashMovementsQuery,
    signal?: AbortSignal,
  ): Promise<CashMovementsResponse> {
    const params = new URLSearchParams();
    if (query?.from) params.set("from", query.from);
    if (query?.to) params.set("to", query.to);
    if (query?.paymentMethod) params.set("paymentMethod", query.paymentMethod);
    if (query?.destinationAccount) params.set("destinationAccount", query.destinationAccount);
    if (query?.movementType) params.set("movementType", query.movementType);
    if (query?.page) params.set("page", String(query.page));
    if (query?.pageSize) params.set("pageSize", String(query.pageSize));
    if (query?.q?.trim()) params.set("q", query.q.trim());

    const queryStr = params.toString() ? `?${params.toString()}` : "";
    const response = await requestInternalApiEnvelope<CashMovementsResponse>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/billing/cash-movements${queryStr}`,
      { method: "GET", signal },
    );
    return response.data;
  },

  async checkInReservation(
    hotelId: string,
    reservationId: string,
    payload?: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<{ accessCode: string; stayId: string; idempotent?: boolean }> {
    const response = await requestInternalApiEnvelope<{
      accessCode: string;
      stayId: string;
      idempotent?: boolean;
    }>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/reservations/${encodeURIComponent(reservationId)}/check-in`,
      {
        method: "POST",
        body: payload ?? {},
        signal,
      },
    );
    return response.data;
  },

  async checkOutStay(
    hotelId: string,
    stayId: string,
    payload?: {
      nextRoomStatus?: "PROCESSING" | "MAINTENANCE";
      effectiveCheckOutAt?: string;
    },
    signal?: AbortSignal,
  ): Promise<unknown> {
    const response = await requestInternalApiEnvelope(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/stays/${encodeURIComponent(stayId)}/check-out`,
      {
        method: "POST",
        body: payload ?? {},
        signal,
      },
    );
    return response.data;
  },

  async listBookingPartners(
    hotelId: string,
    query?: { category?: string; q?: string },
    signal?: AbortSignal,
  ): Promise<BookingSourcePartnerItem[]> {
    const params = new URLSearchParams();
    if (query?.category) params.set("category", query.category);
    if (query?.q) params.set("q", query.q);
    const qs = params.toString() ? `?${params.toString()}` : "";
    const response = await requestInternalApiEnvelope<BookingSourcePartnerItem[]>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/booking-partners${qs}`,
      { method: "GET", signal },
    );
    return response.data ?? [];
  },

  async createBookingPartner(
    hotelId: string,
    payload: CreateBookingSourcePartnerInput,
    signal?: AbortSignal,
  ): Promise<BookingSourcePartnerItem> {
    const response = await requestInternalApiEnvelope<BookingSourcePartnerItem>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/booking-partners`,
      {
        method: "POST",
        body: payload,
        signal,
      },
    );
    return response.data;
  },

  async listStaffAssignments(
    hotelId: string,
    signal?: AbortSignal,
  ): Promise<HotelStaffAssignmentItem[]> {
    const items: HotelStaffAssignmentItem[] = [];
    for (let page = 1; page <= 100; page += 1) {
      const response = await requestInternalApiEnvelope<HotelOpsPage<HotelStaffAssignmentItem>>(
        `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/staff-assignments?status=ACTIVE&limit=100&page=${page}`,
        { method: "GET", signal },
      );
      const data = response.data;
      const pages = data.totalPages ?? Math.ceil(data.total / data.limit);
      if (!Number.isFinite(pages) || data.page !== page || data.limit <= 0) {
        throw new Error("Không thể tải đầy đủ danh sách nhân viên.");
      }
      items.push(...data.items);
      if (page >= pages) return items;
      if (!data.items.length) break;
    }
    throw new Error("Không thể tải đầy đủ danh sách nhân viên.");
  },

  async listRoomBlocks(
    hotelId: string,
    roomId: string,
    query?: { from?: string; to?: string },
    signal?: AbortSignal,
  ): Promise<{ items: HotelRoomBlock[] }> {
    const params = new URLSearchParams();
    if (query?.from) params.set("from", query.from);
    if (query?.to) params.set("to", query.to);
    const qs = params.toString() ? `?${params.toString()}` : "";
    const response = await requestInternalApiEnvelope<{ items: HotelRoomBlock[] }>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/rooms/${encodeURIComponent(roomId)}/blocks${qs}`,
      { method: "GET", signal },
    );
    return response.data ?? { items: [] };
  },

  async createRoomBlock(
    hotelId: string,
    roomId: string,
    payload: CreateRoomBlockInput,
    signal?: AbortSignal,
  ): Promise<HotelRoomBlock> {
    const response = await requestInternalApiEnvelope<HotelRoomBlock>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/rooms/${encodeURIComponent(roomId)}/blocks`,
      {
        method: "POST",
        body: payload,
        signal,
      },
    );
    return response.data;
  },

  async releaseRoomBlock(
    hotelId: string,
    roomId: string,
    blockId: string,
    signal?: AbortSignal,
  ): Promise<ReleaseRoomBlockResult> {
    const response = await requestInternalApiEnvelope<ReleaseRoomBlockResult>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/rooms/${encodeURIComponent(roomId)}/blocks/${encodeURIComponent(blockId)}`,
      {
        method: "DELETE",
        signal,
      },
    );
    return response.data;
  },
};
