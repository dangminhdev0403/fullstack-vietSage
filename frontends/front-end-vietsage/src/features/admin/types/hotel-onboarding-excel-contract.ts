export const ONBOARDING_PROPERTY_TYPES = [
  "Khách sạn",
  "Homestay",
  "Resort",
  "Nhà nghỉ",
  "Căn hộ dịch vụ",
  "Villa",
  "Khác",
] as const;

export type OnboardingAccountRole = "TENANT_OWNER" | "HOTEL_FRONTDESK";

export interface OnboardingExcelTemplateResponse {
  fileName: string;
  mimeType: string;
  base64: string;
}

export interface OnboardingHotelInfo {
  name: string;
  propertyType: string;
  province: string;
  area: string;
  address: string;
  hotlinePhone: string;
  expectedRoomCount: number | null;
  expectedFloorCount: number | null;
  salesRep: string;
}

export interface OnboardingAccountRow {
  rowNumber: number;
  role: OnboardingAccountRole;
  fullName: string;
  phone: string;
  email: string;
}

export interface OnboardingRoomRow {
  rowNumber: number;
  roomTypeName: string;
  floor: string;
  roomNumbersRaw: string;
  statedQuantity: number | null;
  pricePerNight: number | null;
  maxOccupancy: number | null;
}

export interface OnboardingBookingRow {
  rowNumber: number;
  roomNumber: string;
  guestDisplayName: string;
  guestPhone: string;
  checkIn: string;
  checkOut: string;
  guestCount: number | null;
  nightlyRate: number | null;
  notes: string;
}

export interface OnboardingEditablePayload {
  hotel: OnboardingHotelInfo;
  accounts: OnboardingAccountRow[];
  roomRows: OnboardingRoomRow[];
  bookingRows?: OnboardingBookingRow[];
}

export type OnboardingExcelPreviewInput =
  | { fileName: string; fileBase64: string }
  | { payload: OnboardingEditablePayload };

export interface OnboardingExcelCommitInput {
  fileName?: string;
  fileBase64?: string;
  payload?: OnboardingEditablePayload;
  skipInvalidRoomRows?: boolean;
}

export interface OnboardingValidationIssue {
  severity: "error" | "warning";
  sheet: string;
  row?: number;
  column?: string;
  field?: string;
  code: string;
  message: string;
}

export interface OnboardingExpandedRoomPreview {
  rowNumber: number;
  roomTypeName: string;
  floor: string | null;
  roomNumber: string;
  pricePerNight: number | null;
  maxOccupancy: number | null;
}

export interface OnboardingPreviewSummary {
  hotelReady: boolean;
  ownerCount: number;
  receptionistCount: number;
  roomTypeCount: number;
  totalRooms: number;
  validRoomRowCount: number;
  invalidRoomRowCount: number;
  errorCount: number;
  warningCount: number;
  canCommitAll: boolean;
  canCommitPartial: boolean;
}

export interface OnboardingExcelPreviewResponse {
  fileName: string;
  payload: OnboardingEditablePayload;
  expandedRooms: OnboardingExpandedRoomPreview[];
  issues: OnboardingValidationIssue[];
  summary: OnboardingPreviewSummary;
}

export interface OnboardingCreatedAccountCredential {
  userId: string;
  role: OnboardingAccountRole;
  roleLabel: string;
  fullName: string;
  phone: string | null;
  email: string;
  temporaryPassword: string;
}

export interface OnboardingSkippedRoomRow {
  rowNumber: number;
  roomTypeName: string;
  floor: string;
  roomNumbersRaw: string;
  reasons: string[];
}

export interface OnboardingExcelCommitResponse {
  createdBookingCount: number;
  tenant: {
    id: string;
    code: string;
    name: string;
  };
  hotel: {
    id: string;
    code: string;
    name: string;
    province: string | null;
    area: string | null;
    hotlinePhone: string | null;
  };
  createdAccounts: OnboardingCreatedAccountCredential[];
  summary: {
    accountsCreated: number;
    roomTypesCreated: number;
    roomsCreated: number;
    skippedRoomRowsCount: number;
    warningCount: number;
  };
  skippedRoomRows: OnboardingSkippedRoomRow[];
  warnings: OnboardingValidationIssue[];
}
