export type BreakfastCutoffMode = "PREVIOUS_DAY" | "SAME_DAY";

export type BreakfastMenuCategoryType = "COMBO" | "MAIN" | "DRINK" | "SIDE" | "DESSERT";

export type BreakfastDeliveryMode = "RESTAURANT" | "ROOM_DELIVERY";

export type BreakfastOrderStatus = "SUBMITTED" | "CONFIRMED" | "SERVED" | "CANCELLED" | "NO_SHOW";

export type BreakfastTranslationLocale = "en" | "zh" | "ko" | "ru" | "hi";

export type BreakfastMenuTranslation = {
  locale: BreakfastTranslationLocale | string;
  name: string;
  description: string | null;
};

export type BreakfastConfig = {
  hotelId: string;
  isActive: boolean;
  serviceStartTime: string;
  serviceEndTime: string;
  timeSlots: string[];
  cutoffMode: BreakfastCutoffMode;
  cutoffTime: string;
  preparationMinutes: number;
  includePerGuest: boolean;
  includedValue: number;
  allowRestaurantDineIn: boolean;
  allowRoomDelivery: boolean;
  defaultNotice: string | null;
  timezone?: string;
};

export type UpdateBreakfastConfigInput = {
  isActive: boolean;
  serviceStartTime: string;
  serviceEndTime: string;
  timeSlots: string[];
  cutoffMode: BreakfastCutoffMode;
  cutoffTime: string;
  preparationMinutes: number;
  includePerGuest: boolean;
  includedValue: number;
  allowRestaurantDineIn: boolean;
  allowRoomDelivery: boolean;
  defaultNotice?: string | null;
};

export type BreakfastMenuItem = {
  id: string;
  hotelId: string;
  categoryType: BreakfastMenuCategoryType;
  name: string;
  baseName: string;
  description: string | null;
  baseDescription: string | null;
  imageUrl: string | null;
  price: number;
  currency: string;
  dietaryTags: string[];
  maxQuantityPerOrder: number;
  sortOrder: number;
  isAvailableToday: boolean;
  status: "ACTIVE" | "INACTIVE";
  translations: BreakfastMenuTranslation[];
  createdAt: string;
  updatedAt: string;
};

export type CreateBreakfastMenuItemInput = {
  categoryType: BreakfastMenuCategoryType;
  name: string;
  description?: string | null;
  imageUrl?: string | null;
  price: number;
  currency?: string;
  dietaryTags?: string[];
  maxQuantityPerOrder?: number;
  sortOrder?: number;
  isAvailableToday?: boolean;
  status?: "ACTIVE" | "INACTIVE";
  translations?: Array<{
    locale: BreakfastTranslationLocale;
    name: string;
    description?: string | null;
  }>;
};

export type UpdateBreakfastMenuItemInput = Partial<CreateBreakfastMenuItemInput>;

export type BreakfastMenuListResponse = {
  items: BreakfastMenuItem[];
  summary: {
    total: number;
    availableCount: number;
    pausedCount: number;
  };
  config: BreakfastConfig;
  googleSheetId?: string | null;
};

export type BreakfastOrderItem = {
  id: string;
  menuItemId: string | null;
  itemName: string;
  categoryType: BreakfastMenuCategoryType;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  itemNote: string | null;
};

export type BreakfastOrder = {
  id: string;
  hotelId: string;
  roomId: string;
  roomNumber: string;
  roomFloor: string | null;
  roomType: string | null;
  stayId: string;
  guestName: string;
  guestPhone: string | null;
  reservationCode: string;
  guestCount: number;
  serviceDate: string;
  servingSlot: string;
  deliveryMode: BreakfastDeliveryMode;
  guestNote: string | null;
  staffNote: string | null;
  status: BreakfastOrderStatus;
  totalPortions: number;
  withdrawn: boolean;
  includedAmount: number;
  includedPortions: number;
  totalAmount: number;
  currency: string;
  billingPostStatus: "NONE" | "POSTED" | "FAILED" | "VOIDED";
  allowance: number;
  isLocked: boolean;
  availableSlots: string[];
  billingPostedAt: string | null;
  billingFolioItemId: string | null;
  source: string;
  confirmedAt: string | null;
  preparingAt: string | null;
  servedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  updatedAt: string;
  items: BreakfastOrderItem[];
};

export type BreakfastMutationResult = Omit<
  BreakfastOrder,
  "isLocked" | "availableSlots" | "allowance"
>;

export type BreakfastUnorderedStay = {
  availableSlots: string[];
  expectedUpdatedAt?: string | null;
  allowance: number;
  stayId: string;
  roomId: string;
  roomNumber: string;
  roomFloor: string | null;
  roomType: string | null;
  guestName: string;
  guestPhone: string | null;
  reservationCode: string;
  guestCount: number;
  plannedCheckOutAt: string;
};

export type KitchenPrepSummaryItem = {
  key: string;
  menuItemId: string | null;
  itemName: string;
  categoryType: BreakfastMenuCategoryType | string;
  totalQuantity: number;
  orderCount: number;
};

export type BreakfastScheduleResponse = {
  serviceDate: string;
  todayDate: string;
  tomorrowDate: string;
  timezone: string;
  serverNow: string;
  slotCutoffs: Record<string, string>;
  cutoffAt: string;
  isBeforeCutoff: boolean;
  config: BreakfastConfig;
  summary: {
    totalEligibleRooms: number;
    orderedRooms: number;
    unorderedRooms: number;
    submitted: number;
    confirmed: number;
    preparing: number;
    served: number;
    cancelled: number;
    noShow: number;
  };
  kitchenPrepSummary: KitchenPrepSummaryItem[];
  orders: BreakfastOrder[];
  unorderedStays: BreakfastUnorderedStay[];
};

export type BreakfastScheduleQuery = {
  serviceDate?: string;
  status?: BreakfastOrderStatus | "UNORDERED";
  servingSlot?: string;
  deliveryMode?: BreakfastDeliveryMode;
  q?: string;
};

export type StaffUpsertBreakfastOrderInput = {
  overrideReason?: string;
  confirm?: boolean;
  expectedUpdatedAt: string | null;
  expectedTotalAmount: number;
  stayId: string;
  serviceDate: string;
  servingSlot: string;
  deliveryMode: BreakfastDeliveryMode;
  guestNote?: string | null;
  staffNote?: string | null;
  items: Array<{
    menuItemId: string;
    quantity: number;
    itemNote?: string | null;
  }>;
};

export type UpdateBreakfastOrderStatusInput = {
  expectedUpdatedAt: string;
  status: Exclude<BreakfastOrderStatus, "SUBMITTED">;
  staffNote?: string | null;
  cancelReason?: string | null;
};

// ==================== GUEST OS TYPES ====================

export type EligibleBreakfastDateOption = {
  serviceDate: string;
  cutoffAt: string;
  canOrder: boolean;
  slots: string[];
};

export type GuestBreakfastOrderSummary = {
  id: string;
  serviceDate: string;
  servingSlot: string;
  deliveryMode: BreakfastDeliveryMode;
  guestNote: string | null;
  status: BreakfastOrderStatus;
  totalAmount: number;
  currency: string;
  totalPortions: number;
  withdrawn: boolean;
  includedAmount: number;
  includedPortions: number;
  canModify: boolean;
  canCancel: boolean;
  lockAt: string;
  cancelReason: string | null;
  createdAt: string;
  updatedAt: string;
  items: BreakfastOrderItem[];
};

export type GuestBreakfastMenuResponse = {
  featureEnabled: boolean;
  hotelName: string;
  timezone: string;
  serverNow: string;
  slotCutoffs: Record<string, string>;
  stayGuestCount: number;
  allowance: number;
  config: BreakfastConfig;
  eligibleDates: EligibleBreakfastDateOption[];
  selectedServiceDate: string;
  cutoffAt: string;
  canOrderSelectedDate: boolean;
  menuItems: BreakfastMenuItem[];
  currentOrder: GuestBreakfastOrderSummary | null;
  orders: GuestBreakfastOrderSummary[];
};

export type GuestUpsertBreakfastOrderInput = {
  expectedUpdatedAt: string | null;
  expectedTotalAmount: number;
  serviceDate: string;
  servingSlot: string;
  deliveryMode: BreakfastDeliveryMode;
  guestNote?: string | null;
  items: Array<{
    menuItemId: string;
    quantity: number;
    itemNote?: string | null;
  }>;
};

export type BreakfastGoogleSheetMode = "upsert" | "replace";

export type BreakfastGoogleSheetSummary = {
  creates?: number;
  create?: number;
  updates?: number;
  update?: number;
  deletes?: number;
  delete?: number;
  errors?: number;
  warnings?: number;
};

export type BreakfastGoogleSheetPreviewResponse = {
  sheetTitle: string;
  workbookHash: string;
  mode: BreakfastGoogleSheetMode;
  summary: BreakfastGoogleSheetSummary;
  errors: string[];
  warnings: string[];
  diff: Array<{
    action: "create" | "update" | "delete";
    name: string;
    price: number;
    isAvailableToday: boolean;
  }>;
};

export type BreakfastGoogleSheetCommitResponse = {
  summary: BreakfastGoogleSheetSummary;
};
