import type { operations } from "@/generated/openapi/v1";

export type ChannelType =
  "AIRBNB_ICAL" | "BOOKING_ICAL" | "AGODA_ICAL" | "DIRECT_BOOKING" | "CHANNEX";

export type SyncStatus = "IDLE" | "SYNCING" | "SUCCESS" | "ERROR" | "PAUSED";

export interface ChannexPendingModification {
  id: string;
  createdAt: string;
  bookingId: string;
  revisionId: string;
  reservationIds?: string[];
  proposedArrival?: string;
  proposedDeparture?: string;
}

export interface ChannelConnection {
  id: string;
  hotelId: string;
  channelType: ChannelType;
  name: string;
  inboundUrl: string;
  outboundUrl: string;
  syncStatus: SyncStatus;
  lastSyncAt: string | null;
  errorReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateConnectionPayload {
  channelType: ChannelType;
  name: string;
  inboundUrl: string;
}

export type ChannexMappingBlocker =
  | "PROPERTY_MAPPING_MISSING"
  | "ROOM_TYPE_MAPPING_MISSING"
  | "RATE_PLAN_MAPPING_MISSING"
  | "MAPPING_CONFLICT";

export function getChannexBlockerLabel(blocker: ChannexMappingBlocker): string {
  switch (blocker) {
    case "PROPERTY_MAPPING_MISSING":
      return "Chưa liên kết khách sạn";
    case "ROOM_TYPE_MAPPING_MISSING":
      return "Chưa liên kết hạng phòng";
    case "RATE_PLAN_MAPPING_MISSING":
      return "Chưa liên kết gói giá";
    case "MAPPING_CONFLICT":
      return "Xung đột cấu hình liên kết";
    default:
      return "Chưa hoàn tất liên kết";
  }
}

export function formatChannexBlockersExplanation(
  blockers?: ChannexMappingBlocker[],
): string {
  if (!blockers || blockers.length === 0) return "";
  const unique = Array.from(new Set(blockers));
  return unique.map(getChannexBlockerLabel).join(", ");
}

export interface DayInventory {
  date: string; // YYYY-MM-DD
  available: number;
  total: number;
  rate: number | null;
  minStay: number;
  stopSell: boolean;
  closedToArrival?: boolean;
  closedToDeparture?: boolean;
  isFallbackRate?: boolean;
}

export interface RoomTypeInventory {
  roomTypeId: string;
  roomTypeName: string;
  roomTypeCode: string;
  basePrice: number | null;
  totalRooms: number;
  days: DayInventory[];
  channexMappingBlockers: ChannexMappingBlocker[];
}

export interface InventoryGridResponse {
  hotelId: string;
  dateFrom: string;
  dateTo: string;
  roomTypes: RoomTypeInventory[];
}

export interface RestrictionUpdateItem {
  roomTypeId: string;
  date: string;
  rate: number;
  minStay?: number;
  stopSell?: boolean;
  closedToArrival?: boolean;
  closedToDeparture?: boolean;
}

export interface AvailabilityUpdateItem {
  roomTypeId: string;
  date: string;
  available: number;
  totalRooms: number;
}

export interface BulkRateAdjustment {
  direction: "INCREASE" | "DECREASE";
  kind: "FIXED" | "PERCENT";
  value: number;
}

export interface BulkUpdatePayload {
  roomTypeIds: string[];
  dateFrom: string;
  dateTo: string;
  daysOfWeek: number[]; // 0 = CN, 1 = T2, 2 = T3, 3 = T4, 4 = T5, 5 = T6, 6 = T7
  rate?: number;
  adjustment?: BulkRateAdjustment;
  minStay?: number;
  stopSell?: boolean;
}

export interface ChannexMappingItem {
  id: string;
  kind: string;
  localId: string;
  channexId: string;
  createdAt: string;
  metadata?: unknown;
}

export interface ChannexDoctorCheck {
  id: string;
  name: string;
  status: "PASS" | "WARN" | "FAIL";
  message: string;
  details?: unknown;
}

export interface ChannexDoctorReport {
  hotelId: string;
  healthy: boolean;
  timestamp: string;
  environment: string;
  checks: ChannexDoctorCheck[];
}

export interface ChannexChannelSession {
  iframeUrl: string;
  expiresInSeconds: number;
}

export type ChannexSettingValue = string | number | boolean;

export interface ChannexChannelParameter {
  key: string;
  title?: string;
  type: string;
  position: number;
  default?: ChannexSettingValue;
  options?: string[];
  rules?: Array<{
    apply: string;
    when: string | boolean;
    influence_field: string;
    with_value: string;
  }>;
}

export interface ChannexChannelProvider {
  code: string;
  title: string;
  kind: "ota" | "meta" | "cm";
  mappingMode: string | null;
  propertyMapping: string | null;
  messageSupport: boolean;
  nativeSupported: boolean;
  parameters: ChannexChannelParameter[];
  rateParameters: ChannexChannelParameter[];
}

export interface ChannexConnectedChannel {
  id: string;
  code: string;
  title: string;
  currency: string | null;
  isActive: boolean;
}

export interface ChannexOtaProvidersResponse {
  providers: ChannexChannelProvider[];
  isConfigured?: boolean;
}

export interface ChannexChannelCatalog {
  propertyId: string | null;
  providers: ChannexChannelProvider[];
  connections: ChannexConnectedChannel[];
  isConfigured?: boolean;
}

export interface ChannexLocalRatePlan {
  id: string;
  title: string;
  roomTypeId: string | null;
  occupancy: number | null;
}

export interface ChannexChannelPrepareInput {
  channel: string;
  settings: Record<string, ChannexSettingValue>;
}

export interface ChannexChannelPrepareResult {
  supported: boolean;
  reason?: string;
  propertyId?: string;
  propertyTitle?: string;
  groupId?: string;
  currency?: string;
  adapter: ChannexChannelProvider;
  localRatePlans?: ChannexLocalRatePlan[];
  mappingDetails?: unknown;
}

export interface ChannexChannelCreateInput {
  channel: string;
  title: string;
  settings: Record<string, ChannexSettingValue>;
  ratePlans: Array<{
    rate_plan_id: string;
    settings: Record<string, ChannexSettingValue>;
  }>;
}

export interface ChannexChannelCreateResult {
  channelId: string;
  ready: boolean;
  issues: unknown[];
}

export interface SimulateBookingInput {
  otaName: string;
  roomType?: string;
  checkinDate?: string;
  checkoutDate?: string;
  amount?: number;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
}

export interface SimulateBookingResult {
  success: boolean;
  channexBookingId: string;
  otaReservationCode: string;
  channelName: string;
  feedProcessed?: {
    totalProcessed: number;
    newBookingsCount: number;
  };
  reservation?: {
    id: string;
    bookingCode: string;
    status: string;
    roomId?: string | null;
    roomNumber?: string | null;
    checkInDate: string;
    checkOutDate: string;
    totalAmount: number;
  };
  message: string;
}

export interface AvailableChannexProperty {
  id: string;
  title: string;
  currency: string;
  url: string;
}

export interface ChannexPropertyConfig {
  hotelId: string;
  hotelName: string;
  hotelCode?: string | null;
  tenantName?: string | null;
  channexPropertyId: string | null;
  isConfigured: boolean;
  channexPropertyUrl: string | null;
  availableProperties: AvailableChannexProperty[];
  unpricedRoomTypes?: string[];
}

export interface ConfigureChannexPropertyResult {
  success: boolean;
  hotelId: string;
  channexPropertyId: string;
  propertyTitle: string;
  propertyUrl: string;
  message: string;
}

export type OtaAssignmentStatus =
  "UNASSIGNED" | "PARTIALLY_ASSIGNED" | "FULLY_ASSIGNED";

export interface SimulatedBookingSegmentItem {
  segmentId?: string;
  reservationId: string;
  reservationCode: string;
  roomType: string | null;
  roomId?: string | null;
  roomNumber?: string | null;
  status: string;
  stayId?: string | null;
  stayStatus?: string | null;
  checkInDate: string | null;
  checkOutDate: string | null;
  amount: number | null;
  currency?: string | null;
  groupCode?: string | null;
}

export interface SimulatedBookingItem {
  bookingId: string;
  reservationId: string;
  reservationCode: string;
  otaName: string;
  otaReservationCode: string | null;
  guestName: string;
  guestPhone: string | null;
  roomId?: string | null;
  roomType: string | null;
  roomNumber: string | null;
  status: string;
  stayId?: string | null;
  stayStatus?: string | null;
  checkInDate: string | null;
  checkOutDate: string | null;
  amount: number | null;
  currency?: string | null;
  createdAt: string;
  groupCode?: string | null;
  assignedCount?: number;
  totalSegments?: number;
  assignmentStatus?: OtaAssignmentStatus;
  segments?: SimulatedBookingSegmentItem[];
}

export type OtaBookingStatusFilter = "TODAY_ARRIVALS" | "TODAY_DEPARTURES" | "UNASSIGNED" | "CONFIRMED" | "CHECKED_IN" | "CANCELLED";

type OtaBookingQuery = NonNullable<
  operations["ChannelManagerController_listOtaBookings"]["parameters"]["query"]
>;

export type OtaBookingPageInput = Pick<OtaBookingQuery, "paymentCollect"> & {
  page: number;
  limit: number;
  q?: string;
  channel?: string;
  status?: OtaBookingStatusFilter;
};

export type OtaBookingPage = {
  page: number;
  limit: number;
  total: number;
  items: SimulatedBookingItem[];
  channels: string[];
  stats: {
    total: number;
    confirmed: number;
    checkedIn: number;
    cancelled: number;
    arrivals: number;
    departures: number;
    unassigned: number;
    revenue: Record<string, number>;
  };
};

export interface CancelSimulatedBookingInput {
  bookingId?: string;
  reservationId?: string;
  otaReservationCode?: string;
}

export interface CancelSimulatedBookingResult {
  success: boolean;
  bookingId: string;
  reservationId: string;
  status: string;
  otaName?: string;
  otaReservationCode?: string;
  message: string;
}

export interface ChannexChannelDetailRatePlan {
  rate_plan_id: string;
  settings?: Record<string, ChannexSettingValue>;
}

export interface ChannexChannelDetail {
  id: string;
  code: string;
  title: string;
  currency: string | null;
  isActive: boolean;
  nativeSupported: boolean;
  adapter: ChannexChannelProvider;
  localRatePlans: Array<{
    id: string;
    title: string;
    roomTypeId: string | null;
    occupancy: number | null;
  }>;
  ratePlans: ChannexChannelDetailRatePlan[];
  mappingDetails: Record<string, unknown>;
}

export interface ChannexChannelUpdateInput {
  title?: string;
  ratePlans?: Array<{
    rate_plan_id: string;
    settings: Record<string, ChannexSettingValue>;
  }>;
}

export type DirectBookingPaymentMode = "PAY_AT_HOTEL" | "BANK_DEPOSIT" | "ONLINE_FULL";

export interface HotelConfirmationTemplate {
  id?: string;
  hotelId?: string;
  title: string;
  subtitle: string | null;
  contactInfo: string | null;
  checkInPolicy: string | null;
  checkOutPolicy: string | null;
  paymentTerms: string | null;
  footerNotes: string | null;
  showLogo: boolean;
  showPriceBreakdown: boolean;
}

export interface DirectBookingConfig {
  id?: string;
  hotelId: string;
  isPublished: boolean;
  slug: string;
  thumbnailUrl: string | null;
  galleryImages: string[];
  autoAssignRoom: boolean;
  paymentMode: DirectBookingPaymentMode;
  depositPercent: number;
  holdMinutes: number;
  paymentReady: boolean;
  payoutBankCode?: string | null;
  payoutAccountNumber?: string | null;
  payoutAccountName?: string | null;
}

export interface DirectBookingConfigResponse {
  config: DirectBookingConfig;
  confirmationTemplate: HotelConfirmationTemplate;
  publicBookingUrl: string;
  stripeEnabled: boolean;
}

export interface UpdateDirectBookingConfigInput {
  isPublished?: boolean;
  thumbnailUrl?: string | null;
  galleryImages?: string[];
  autoAssignRoom?: boolean;
  paymentMode?: DirectBookingPaymentMode;
}

export interface DirectBookingRoomTypeItem {
  id: string;
  hotelId?: string;
  name: string;
  code?: string | null;
  normalizedKey?: string;
  basePrice: number | null;
  maxOccupancy: number;
  physicalRoomsCount: number;
  isListedOnline: boolean;
  description: string | null;
  areaSqm: number | null;
  bedType: string | null;
  bedCount: number | null;
  hasSeaView: boolean;
  amenities: string[];
  images: string[];
}

export interface UpdateDirectBookingRoomTypeInput {
  name?: string;
  isListedOnline?: boolean;
  description?: string | null;
  areaSqm?: number | null;
  bedType?: string | null;
  bedCount?: number | null;
  hasSeaView?: boolean;
  amenities?: string[];
  images?: string[];
  basePrice?: number | null;
  maxOccupancy?: number | null;
}

export interface DirectBookingOrderItem {
  id: string;
  bookingCode?: string;
  reservationCode?: string;
  groupCode: string | null;
  status: string;
  guestName?: string;
  guestDisplayName?: string;
  guestPhone: string | null;
  guestEmail: string | null;
  roomType?: string | null;
  roomTypeName?: string | null;
  roomNumber: string | null;
  checkInDate?: string;
  checkOutDate?: string;
  plannedCheckInAt?: string;
  plannedCheckOutAt?: string;
  nights?: number;
  totalAmount: number;
  currency?: string;
  createdAt: string;
}

export interface DirectBookingOrdersQuery {
  status?: string;
  q?: string;
  page?: number;
  limit?: number;
}

export interface DirectBookingDepositsQuery {
  status?: "ALL" | "PENDING_PAYOUT" | "IN_BATCH" | "SETTLED";
  month?: string;
  q?: string;
  page?: number;
  limit?: number;
}

export interface HotelPayoutAccountInfo {
  bankCode: string;
  accountNumber: string;
  accountName: string;
  ready: boolean;
}

export interface UpdateHotelPayoutAccountInput {
  bankCode: string;
  accountNumber: string;
  accountName: string;
}

export interface DirectBookingDepositItem {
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
  payoutBatchId?: string | null;
  payoutBatchCode?: string | null;
  payoutStatus: "PENDING_PAYOUT" | "IN_BATCH" | "SETTLED";
}

export interface DirectBookingDepositsPage {
  summary: {
    totalCollected: number;
    pendingPayout: number;
    settledAmount: number;
    pendingCount: number;
    settledCount: number;
  };
  batchSummary?: {
    availableForRequest: number;
    availableCount: number;
    requestedPayout: number;
    requestedCount: number;
    openBatchCount: number;
  };
  payoutAccount?: HotelPayoutAccountInfo;
  items: DirectBookingDepositItem[];
  page: number;
  limit: number;
  total: number;
}

export interface HotelPayoutBatchesQuery {
  status?: "ALL" | "REQUESTED" | "PAID" | "CANCELLED";
  month?: string;
  page?: number;
  limit?: number;
}

export interface HotelPayoutBatchItem {
  id: string;
  code: string;
  status: "REQUESTED" | "PAID" | "CANCELLED";
  source: string;
  periodMonth: string | null;
  totalAmount: number;
  holdCount: number;
  payoutBankCode: string | null;
  payoutAccountNumber: string | null;
  payoutAccountName: string | null;
  requestedAt: string;
  paidAt: string | null;
  note: string | null;
  cancelledAt?: string | null;
  cancelReason: string | null;
}

export interface HotelPayoutBatchesPage {
  items: HotelPayoutBatchItem[];
  page: number;
  limit: number;
  total: number;
}

export interface HotelPayoutBatchDetailResponse {
  batch: HotelPayoutBatchItem;
  holds: Array<{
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
  }>;
}

export interface CreateHotelPayoutBatchInput {
  month?: string;
  note?: string;
}

export interface CancelHotelPayoutBatchInput {
  batchId: string;
  reason?: string;
}

export interface DirectBookingOrdersPage {
  items: DirectBookingOrderItem[];
  total: number;
  page: number;
  limit: number;
  summary?: {
    totalBookings?: number;
    confirmedCount?: number;
    checkedInCount?: number;
    cancelledCount?: number;
    totalRevenue?: number;
  };
}

export interface UploadedDirectBookingMedia {
  key: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
}

export interface UploadDirectBookingMediaInput {
  scope: "hotel" | "room-type";
  roomTypeId?: string;
  file: File;
}
