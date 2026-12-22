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
    bookingCode?: string;
    field?: string;
  };
}

export class DirectBookingApiError extends Error {
  status: number;
  code?: string;
  detail?: string | string[];
  bookingCode?: string;

  constructor(message: string, status: number, code?: string, detail?: string | string[], bookingCode?: string) {
    super(message);
    this.name = "DirectBookingApiError";
    this.status = status;
    this.code = code;
    this.detail = detail;
    this.bookingCode = bookingCode;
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
    const bookingCode = errPayload?.data?.bookingCode;
    const detail = errPayload?.data?.detail;
    const msg =
      typeof detail === "string"
        ? detail
        : Array.isArray(detail) && detail.length > 0
          ? String(detail[0])
          : code || "Không thể kết nối máy chủ đặt phòng.";
    throw new DirectBookingApiError(msg, response.status, code, detail, bookingCode);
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

interface RawPublicHotelItem {
  id?: string;
  hotelId?: string;
  slug: string;
  displayName?: string;
  name?: string;
  city?: string | null;
  address?: string | null;
  description?: string | null;
  starRating?: number | null;
  thumbnailUrl?: string | null;
  galleryImages?: string[];
  minNightlyRate?: number | null;
  currency?: string;
  listedRoomTypesCount?: number;
  roomTypesCount?: number;
}

interface RawPublicHotelsListResponse {
  items?: RawPublicHotelItem[];
  total: number;
  page: number;
  limit: number;
  cities?: string[];
}

interface RawPublicHotelDetailResponse extends Omit<PublicHotelDetailResponse, "hotel"> {
  hotel?: RawPublicHotelItem & {
    hotlinePhone?: string | null;
    cancellationPolicy?: string | null;
    autoAssignRoom?: boolean;
    maxRoomsPerBooking?: number;
  };
}

export const directBookingRepository = {
  async listHotels(query?: PublicHotelsQuery, signal?: AbortSignal): Promise<PublicHotelsListResponse> {
    const raw = await requestJson<RawPublicHotelsListResponse>(
      `/api/v1/public/booking/hotels${buildHotelsQueryString(query)}`,
      { method: "GET", signal },
    );
    const rawItems = Array.isArray(raw?.items) ? raw.items : [];
    return {
      total: raw?.total ?? rawItems.length,
      page: raw?.page ?? 1,
      limit: raw?.limit ?? 12,
      items: rawItems.map((item) => ({
        id: item.id ?? item.hotelId ?? item.slug,
        slug: item.slug,
        displayName: item.displayName ?? item.name ?? "Khách sạn VietSage",
        city: item.city ?? "",
        address: item.address ?? "",
        description: item.description ?? null,
        starRating: Number(item.starRating ?? 4),
        thumbnailUrl: item.thumbnailUrl ?? null,
        galleryImages: Array.isArray(item.galleryImages) ? item.galleryImages : [],
        minNightlyRate: item.minNightlyRate ?? null,
        currency: item.currency ?? "VND",
        listedRoomTypesCount: item.listedRoomTypesCount ?? item.roomTypesCount,
      })),
      cities: Array.isArray(raw?.cities) ? raw.cities : [],
    };
  },

  async getHotelDetail(
    slug: string,
    params?: { checkInDate?: string; checkOutDate?: string; guests?: number },
    signal?: AbortSignal,
  ): Promise<PublicHotelDetailResponse> {
    const search = new URLSearchParams();
    if (params?.checkInDate) search.set("checkInDate", params.checkInDate);
    if (params?.checkOutDate) search.set("checkOutDate", params.checkOutDate);
    if (params?.guests) search.set("guests", String(params.guests));
    const qs = search.toString();
    const raw = await requestJson<RawPublicHotelDetailResponse>(
      `/api/v1/public/booking/hotels/${encodeURIComponent(slug)}${qs ? `?${qs}` : ""}`,
      { method: "GET", signal },
    );
    const rawHotel = raw?.hotel ?? { slug };
    return {
      ...raw,
      hotel: {
        id: rawHotel.id ?? rawHotel.hotelId ?? slug,
        slug: rawHotel.slug ?? slug,
        displayName: rawHotel.displayName ?? rawHotel.name ?? "Khách sạn VietSage",
        city: rawHotel.city ?? "",
        address: rawHotel.address ?? "",
        description: rawHotel.description ?? null,
        starRating: Number(rawHotel.starRating ?? 4),
        thumbnailUrl: rawHotel.thumbnailUrl ?? null,
        galleryImages: Array.isArray(rawHotel.galleryImages) ? rawHotel.galleryImages : [],
        hotlinePhone: rawHotel.hotlinePhone ?? null,
        cancellationPolicy: rawHotel.cancellationPolicy ?? null,
        autoAssignRoom: Boolean(rawHotel.autoAssignRoom),
      },
      roomTypes: Array.isArray(raw?.roomTypes) ? raw.roomTypes : [],
      maxRoomsPerBooking: raw?.maxRoomsPerBooking ?? rawHotel?.maxRoomsPerBooking ?? 3,
    };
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
