import type {
  CancelDirectBookingRequest,
  CreateDirectBookingRequest,
  LookupDirectBookingRequest,
  LookupDirectBookingResponse,
  PublicBookingView,
  PublicCancelResponse,
  PublicHotelDetailResponse,
  PublicHotelsListResponse,
  PublicHotelsQuery,
  PublicQuoteRequest,
  PublicQuoteResponse,
} from "../types/direct-booking-contract";

interface ApiEnvelope<T> {
  status: number;
  error?: string | null;
  message: string;
  data: T;
}

interface ApiErrorPayload {
  status?: number;
  message?: string;
  data?: {
    detail?: string | string[];
    code?: string;
    field?: string;
  };
}

export class DirectBookingApiError extends Error {
  status: number;
  code?: string;
  detail?: string | string[];

  constructor(message: string, status: number, code?: string, detail?: string | string[]) {
    super(message);
    this.name = "DirectBookingApiError";
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  const payload = (await response.json().catch(() => null)) as ApiEnvelope<T> | ApiErrorPayload | null;

  if (!response.ok) {
    const errPayload = payload as ApiErrorPayload | null;
    const code = errPayload?.data?.code ?? errPayload?.message;
    const detail = errPayload?.data?.detail;
    const msg =
      typeof detail === "string"
        ? detail
        : Array.isArray(detail) && detail.length > 0
          ? String(detail[0])
          : code || "Không thể kết nối máy chủ đặt phòng.";
    throw new DirectBookingApiError(msg, response.status, code, detail);
  }

  if (payload && typeof payload === "object" && "data" in payload) {
    return (payload as ApiEnvelope<T>).data;
  }

  return payload as T;
}

function buildHotelsQueryString(query?: PublicHotelsQuery): string {
  if (!query) return "";
  const params = new URLSearchParams();
  if (query.city) params.set("city", query.city);
  if (query.keyword) params.set("keyword", query.keyword);
  if (query.minPrice !== undefined) params.set("minPrice", String(query.minPrice));
  if (query.maxPrice !== undefined) params.set("maxPrice", String(query.maxPrice));
  if (query.starRating !== undefined) params.set("starRating", String(query.starRating));
  if (query.guests !== undefined) params.set("guests", String(query.guests));
  if (query.sortBy) params.set("sortBy", query.sortBy);
  if (query.page !== undefined) params.set("page", String(query.page));
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export const directBookingRepository = {
  listHotels(query?: PublicHotelsQuery, signal?: AbortSignal): Promise<PublicHotelsListResponse> {
    return requestJson<PublicHotelsListResponse>(
      `/api/v1/public/booking/hotels${buildHotelsQueryString(query)}`,
      { method: "GET", signal },
    );
  },

  getHotelDetail(
    slug: string,
    params?: { checkInDate?: string; checkOutDate?: string; guests?: number },
    signal?: AbortSignal,
  ): Promise<PublicHotelDetailResponse> {
    const search = new URLSearchParams();
    if (params?.checkInDate) search.set("checkInDate", params.checkInDate);
    if (params?.checkOutDate) search.set("checkOutDate", params.checkOutDate);
    if (params?.guests) search.set("guests", String(params.guests));
    const qs = search.toString();
    return requestJson<PublicHotelDetailResponse>(
      `/api/v1/public/booking/hotels/${encodeURIComponent(slug)}${qs ? `?${qs}` : ""}`,
      { method: "GET", signal },
    );
  },

  quoteStay(payload: PublicQuoteRequest, signal?: AbortSignal): Promise<PublicQuoteResponse> {
    return requestJson<PublicQuoteResponse>("/api/v1/public/booking/quote", {
      method: "POST",
      body: JSON.stringify(payload),
      signal,
    });
  },

  createReservation(payload: CreateDirectBookingRequest): Promise<PublicBookingView> {
    return requestJson<PublicBookingView>("/api/v1/public/booking/reservations", {
      method: "POST",
      headers: {
        "x-idempotency-key": payload.idempotencyKey,
      },
      body: JSON.stringify(payload),
    });
  },

  lookupBooking(payload: LookupDirectBookingRequest): Promise<LookupDirectBookingResponse> {
    return requestJson<LookupDirectBookingResponse>("/api/v1/public/booking/lookup", {
      method: "POST",
      headers: payload.lookupToken ? { "x-lookup-token": payload.lookupToken } : undefined,
      body: JSON.stringify(payload),
    });
  },

  cancelBooking(payload: CancelDirectBookingRequest): Promise<PublicCancelResponse> {
    const { bookingCode, lookupToken, ...body } = payload;
    return requestJson<PublicCancelResponse>(
      `/api/v1/public/booking/${encodeURIComponent(bookingCode)}/cancel`,
      {
        method: "POST",
        headers: lookupToken ? { "x-lookup-token": lookupToken } : undefined,
        body: JSON.stringify({ ...body, lookupToken }),
      },
    );
  },
};
