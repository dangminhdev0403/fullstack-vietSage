export type PublicHotelsSortBy = "price_asc" | "price_desc" | "rating_desc" | "newest";

export interface PublicHotelsQuery {
  city?: string;
  keyword?: string;
  minPrice?: number;
  maxPrice?: number;
  starRating?: number;
  guests?: number;
  sortBy?: PublicHotelsSortBy;
  page?: number;
  limit?: number;
}

export interface PublicHotelSummary {
  id: string;
  slug: string;
  displayName: string;
  city: string;
  address: string;
  description: string | null;
  starRating: number;
  thumbnailUrl: string | null;
  galleryImages?: string[];
  minNightlyRate: number | null;
  currency?: string;
  listedRoomTypesCount?: number;
}

export interface PublicHotelsListResponse {
  items: PublicHotelSummary[];
  total: number;
  page: number;
  limit: number;
  cities: string[];
}

export interface PublicConfirmationPolicy {
  title: string;
  subtitle: string | null;
  contactInfo: string | null;
  checkInPolicy: string | null;
  checkOutPolicy: string | null;
  paymentTerms: string | null;
  footerNotes: string | null;
  showLogo?: boolean;
  showPriceBreakdown?: boolean;
}

export interface PublicHotelDetail {
  id: string;
  slug: string;
  displayName: string;
  city: string;
  address: string;
  description: string | null;
  starRating: number;
  thumbnailUrl: string | null;
  galleryImages: string[];
  hotlinePhone: string | null;
  cancellationPolicy: string | null;
  autoAssignRoom?: boolean;
}

export interface PublicRoomTypeItem {
  id: string;
  name: string;
  description: string | null;
  basePrice: number;
  maxOccupancy: number;
  areaSqm: number | null;
  bedType: string | null;
  bedCount: number | null;
  hasSeaView: boolean;
  amenities: string[];
  images: string[];
  availableRooms?: number | null;
  nightlyPriceFrom?: number | null;
}

export interface PublicHotelDetailResponse {
  hotel: PublicHotelDetail;
  confirmationTemplate: PublicConfirmationPolicy;
  roomTypes: PublicRoomTypeItem[];
  maxRoomsPerBooking: number;
  paymentMode: "PAY_AT_HOTEL";
}

export interface PublicQuoteRequest {
  slug: string;
  roomTypeId: string;
  checkInDate: string;
  checkOutDate: string;
  roomsCount: number;
}

export interface PublicQuoteNightlyItem {
  date: string;
  unitRate: number;
  roomsCount: number;
  lineTotal: number;
  ratePlanCode?: string;
}

export interface PublicQuoteResponse {
  hotelId: string;
  hotelName: string;
  slug: string;
  roomTypeId: string;
  roomTypeName: string;
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  roomsCount: number;
  currency: "VND";
  paymentMode: "PAY_AT_HOTEL";
  availableRooms: number;
  maxRoomsPerBooking: number;
  nightlyBreakdown: PublicQuoteNightlyItem[];
  perRoomTotal: number;
  totalAmount: number;
}

export interface CreateDirectBookingRequest {
  slug: string;
  roomTypeId: string;
  checkInDate: string;
  checkOutDate: string;
  roomsCount: number;
  guestName: string;
  guestPhone: string;
  guestEmail: string;
  guestCount: number;
  notes?: string;
  idempotencyKey: string;
  website?: string;
}

export interface PublicAssignedRoom {
  reservationId: string;
  reservationCode: string;
  roomNumber: string | null;
  floor: string | null;
}

export interface PublicBookingView {
  bookingCode: string;
  groupCode: string | null;
  lookupToken: string | null;
  status: "CONFIRMED" | "ARRIVAL_READY" | "CHECKED_IN" | "CHECKED_OUT" | "CANCELLED" | "NO_SHOW";
  paymentMode: "PAY_AT_HOTEL";
  paymentStatusLabel: string;
  bookingChannel: "VIETSAGE_BOOKING";
  hotel: {
    id: string;
    slug: string;
    name: string;
    address: string;
    city: string;
    hotlinePhone: string | null;
  };
  roomType: {
    id: string;
    name: string;
  };
  assignedRooms: PublicAssignedRoom[];
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  roomsCount: number;
  guestName: string;
  guestPhone: string;
  guestEmail: string;
  guestCount: number;
  notes: string | null;
  currency: "VND";
  nightlyBreakdown: PublicQuoteNightlyItem[];
  totalAmount: number;
  confirmationTemplate: PublicConfirmationPolicy;
  canSelfCancel?: boolean;
  createdAt: string;
}

export interface LookupDirectBookingRequest {
  bookingCode: string;
  contact?: string;
  lookupToken?: string;
}

export interface LookupDirectBookingResponse {
  items: PublicBookingView[];
}

export interface CancelDirectBookingRequest {
  bookingCode: string;
  contact?: string;
  lookupToken?: string;
  reason?: string;
}

export interface PublicCancelResponse {
  bookingCode: string;
  status: "CANCELLED";
  cancelledReservationsCount: number;
  message: string;
}
