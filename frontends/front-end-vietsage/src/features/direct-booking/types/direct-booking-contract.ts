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
  isSoldOut?: boolean;
  isBookable?: boolean;
  unavailableReason?: string | null;
  nightlyPriceFrom?: number | null;
}

export interface PublicHotelDetailResponse {
  hotel: PublicHotelDetail;
  confirmationTemplate: PublicConfirmationPolicy;
  roomTypes: PublicRoomTypeItem[];
  maxRoomsPerBooking: number;
  paymentMode: "PAY_AT_HOTEL" | "BANK_DEPOSIT" | "ONLINE_FULL";
  depositPercent: number;
  depositOptions?: number[];
  paymentReady: boolean;
}

export interface PublicRoomSelectionItem {
  roomTypeId: string;
  roomsCount: number;
}

export interface PublicQuoteRequest {
  slug: string;
  roomTypeId?: string;
  roomsCount?: number;
  items?: PublicRoomSelectionItem[];
  checkInDate: string;
  checkOutDate: string;
  depositPercent?: number;
}

export interface PublicQuoteNightlyItem {
  date: string;
  unitRate: number;
  roomsCount: number;
  lineTotal: number;
  ratePlanCode?: string;
}

export interface PublicQuoteRoomItem {
  roomTypeId: string;
  roomTypeName: string;
  roomsCount: number;
  availableRooms: number;
  perRoomTotal: number;
  subtotalAmount: number;
  nightlyBreakdown: PublicQuoteNightlyItem[];
}

export interface PublicQuoteResponse {
  depositPercent: number;
  depositOptions?: number[];
  depositAmount: number;
  paymentReady: boolean;
  hotelId: string;
  hotelName: string;
  slug: string;
  roomTypeId: string;
  roomTypeName: string;
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  roomsCount: number;
  totalRoomsCount?: number;
  currency: "VND";
  paymentMode: "PAY_AT_HOTEL" | "BANK_DEPOSIT" | "ONLINE_FULL";
  availableRooms: number;
  maxRoomsPerBooking: number;
  items?: PublicQuoteRoomItem[];
  nightlyBreakdown: PublicQuoteNightlyItem[];
  perRoomTotal: number;
  totalAmount: number;
}

export interface CreateDirectBookingRequest {
  depositPercent?: number;
  expectedPaymentMode?: PublicQuoteResponse["paymentMode"];
  expectedDepositAmount?: number;
  expectedTotalAmount?: number;
  slug: string;
  roomTypeId?: string;
  roomsCount?: number;
  items?: PublicRoomSelectionItem[];
  checkInDate: string;
  checkOutDate: string;
  guestName: string;
  guestPhone: string;
  guestEmail?: string;
  guestCount?: number;
  notes?: string;
  idempotencyKey: string;
  website?: string;
}

export interface PublicAssignedRoom {
  reservationId: string;
  reservationCode: string;
  roomTypeId?: string | null;
  roomTypeName?: string | null;
  roomNumber: string | null;
  floor: string | null;
}

export interface PublicBookingRoomItem {
  roomTypeId: string;
  roomTypeName: string;
  roomsCount: number;
  perRoomTotal: number;
  subtotalAmount: number;
  nightlyBreakdown: PublicQuoteNightlyItem[];
}

export interface PublicBookingView {
  depositPercent: number;
  depositAmount: number;
  paidAmount: number;
  paymentExpiresAt: string | null;
  paymentAccount: { bankCode: string; accountNumber: string; accountName: string } | null;
  qrUrl: string | null;
  paymentCode: string | null;
  sandbox: boolean;
  bookingCode: string;
  groupCode: string | null;
  lookupToken: string | null;
  status: "PAYMENT_PENDING" | "PAYMENT_EXPIRED" | "CONFIRMED" | "ARRIVAL_READY" | "CHECKED_IN" | "CHECKED_OUT" | "CANCELLED" | "NO_SHOW";
  paymentMode: "PAY_AT_HOTEL" | "BANK_DEPOSIT" | "ONLINE_FULL";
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
  roomItems?: PublicBookingRoomItem[];
  assignedRooms: PublicAssignedRoom[];
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  roomsCount: number;
  guestName: string;
  guestPhone: string;
  guestEmail: string | null;
  guestCount: number;
  notes: string | null;
  currency: "VND";
  nightlyBreakdown: PublicQuoteNightlyItem[];
  totalAmount: number;
  confirmationTemplate: PublicConfirmationPolicy;
  canSelfCancel?: boolean;
  isNearestUpcoming?: boolean;
  createdAt: string;
}

export interface LookupDirectBookingRequest {
  bookingCode?: string;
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
