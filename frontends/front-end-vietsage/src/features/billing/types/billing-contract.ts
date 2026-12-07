export const FOLIO_STATUSES = ["OPEN", "CHECKOUT_PENDING", "CLOSED", "VOID"] as const;
export type FolioStatus = (typeof FOLIO_STATUSES)[number];

export type FolioListSummary = {
  totalFolios: number;
  openFolios: number;
  closedFolios: number;
  totalValue: number;
  collectedAmount: number;
  outstandingAmount: number;
  openValue: number;
  closedValue: number;
};

export type BillingPage<TItem> = {
  page: number;
  limit: number;
  total: number;
  summary?: FolioListSummary;
  items: TItem[];
};

export type MoneyValue = string | number;

export type FolioSummary = {
  id?: string;
  hotelId?: string;
  stayId?: string;
  folioNumber?: string;
  status?: string;
  currency?: string;
  invoice?: {
    id?: string | null;
    invoiceNumber?: string | null;
    status?: string;
    totalAmount?: MoneyValue;
    paidAmount?: MoneyValue;
    balanceAmount?: MoneyValue;
  } | null;
  subtotal: MoneyValue;
  tax: MoneyValue;
  discount: MoneyValue;
  total: MoneyValue;
  estimatedDepositAmount?: MoneyValue;
  itemCount: number;
  serviceCount?: number;
  roomChargeCount?: number;
  isStale?: boolean;
  requiresRecalculation?: boolean;
  isOverdue?: boolean;
  hasDuplicateOpenFolios?: boolean;
  activeServiceRequests?: Array<{ id: string; name: string; roomNumber: string | null; status: string; quantity: number; unitPrice: MoneyValue }>;
  estimatedRoomCharge?: {
    nights: number;
    nightlyRate: MoneyValue;
    subtotal: MoneyValue;
    roomNumber?: string | null;
    plannedNights?: number;
    plannedSubtotal?: MoneyValue;
  } | null;
  roomRateComparison?: {
    direction: "INCREASE" | "DECREASE" | "UNCHANGED";
    baseNightlyRate: MoneyValue;
    appliedNightlyRate: MoneyValue;
    nightlyDifference: MoneyValue;
    baseSubtotal: MoneyValue;
    appliedSubtotal: MoneyValue;
    totalDifference: MoneyValue;
  } | null;
};

export type FolioListItem = FolioSummary & {
  id: string;
  invoiceId?: string | null;
  billId?: string | null;
  postedRoomCharge?: MoneyValue | null;
  paidAmount?: MoneyValue;
  balanceAmount?: MoneyValue;
  invoice?: {
    id?: string | null;
    invoiceNumber?: string | null;
    status?: string;
    totalAmount?: MoneyValue;
    paidAmount?: MoneyValue;
    balanceAmount?: MoneyValue;
  } | null;
  subtotalAmount?: MoneyValue;
  taxAmount?: MoneyValue;
  discountAmount?: MoneyValue;
  totalAmount?: MoneyValue;
  openedAt?: string | null;
  createdAt?: string | null;
  room?: { id?: string; roomNumber?: string | null; price?: MoneyValue | null; roomType?: { basePrice?: MoneyValue | null } | null } | null;
  stay?: {
    reservation?: {
      nightlyRateSnapshot?: MoneyValue | null;
      baseNightlyRateSnapshot?: MoneyValue | null;
      bookingChannel?: string | null;
      groupId?: string | null;
      groupCode?: string | null;
      group?: { groupCode: string; leadGuestName?: string | null } | null;
    } | null;
    id?: string;
    guestNameSnapshot?: string | null;
    status?: string | null;
    reservationCode?: string | null;
    bookingChannel?: string | null;
    guestDisplayName?: string | null;
    checkedInAt?: string | null;
    checkedOutAt?: string | null;
    plannedCheckInAt?: string | null;
    plannedCheckOutAt?: string | null;
    baseNightlyRateSnapshot?: MoneyValue | null;
    nightlyRateSnapshot?: MoneyValue | null;
  } | null;
  estimatedRoomCharge?: {
    nights: number;
    nightlyRate: MoneyValue;
    subtotal: MoneyValue;
    roomNumber?: string | null;
  } | null;
  bookingCode?: string | null;
  bookingChannel?: string | null;
  stayDates?: { checkIn: string | null; checkOut: string | null } | null;
  debtor?: {
    debtorName: string;
    debtorType: string;
    partnerName?: string | null;
    outstandingAmount: number;
    status: string;
  } | null;
};

export type FolioItem = {
  description?: string | null;
  id: string;
  itemType: string;
  nameSnapshot: string;
  quantity: number;
  unitPriceSnapshot: MoneyValue;
  subtotalSnapshot: MoneyValue;
  taxAmountSnapshot?: MoneyValue;
  discountAmountSnapshot?: MoneyValue;
  totalSnapshot: MoneyValue;
  currency: string;
  status?: string | null;
  voidedAt?: string | null;
  postedAt?: string | null;
  serviceSource?: "HOTEL" | "EXTERNAL";
  partnerName?: string;
  billingSourceSnapshot?: unknown;
};

export type IssueInvoiceAdjustment = {
  clientRequestId: string;
  itemType: "MANUAL_CHARGE" | "DISCOUNT";
  name: string;
  description?: string;
  amount: number;
  quantity?: number;
};

export type Invoice = {
  id: string;
  hotelId: string;
  folioId: string;
  stayId: string;
  invoiceNumber: string;
  status: string;
  currency: string;
  subtotalAmount: MoneyValue;
  taxAmount: MoneyValue;
  discountAmount: MoneyValue;
  totalAmount: MoneyValue;
  paidAmount?: MoneyValue;
  balanceAmount?: MoneyValue;
  invoiceSnapshotJson?: unknown;
  issuedAt?: string | null;
  paidAt?: string | null;
};

export type InvoiceDetail = {
  invoice: Invoice;
  folio: {
    id: string;
    folioNumber: string;
    status: string;
  };
  stay: {
    id: string;
    guestName: string | null;
    roomNumber: string | null;
    checkInAt: string | null;
    checkOutAt: string | null;
    bookingChannel?: string | null;
    reservation?: { bookingChannel?: string | null } | null;
  };
  items: Array<{
    id: string;
    type: string;
    name: string;
    description?: string | null;
    quantity: number;
    unitPrice: MoneyValue;
    subtotal: MoneyValue;
    taxAmount: MoneyValue;
    discountAmount: MoneyValue;
    total: MoneyValue;
    postedAt: string | null;
    serviceSource?: "HOTEL" | "EXTERNAL";
    partnerName?: string | null;
  }>;
  payments: Array<{
    id: string;
    status: string;
    method: string;
    amount: MoneyValue;
    paidAmount: MoneyValue;
    confirmedAt: string | null;
  }>;
};

export type Payment = {
  id: string;
  hotelId: string;
  invoiceId: string;
  folioId: string;
  stayId: string;
  paymentNumber: string;
  status: string;
  provider: string;
  method: string;
  currency: string;
  amount: MoneyValue;
  paidAmount?: MoneyValue;
  providerSessionId?: string | null;
  providerPaymentId?: string | null;
  paymentUrl?: string | null;
  confirmedAt?: string | null;
};

export type PlatformBillingPeriod = {
  id: string;
  contractId?: string;
  periodStart: string;
  periodEnd: string;
  status: "DRAFT" | "FINALIZED" | "VOID";
  total: number;
  dueAt?: string;
  settledAmount?: number;
  outstandingAmount?: number;
  paymentState?: "UNPAID" | "PARTIALLY_PAID" | "PAID";
  isOverdue?: boolean;
  debtNoticeCount?: number;
  debtNoticeSentAt?: string | null;
  hotel?: { id: string; name: string; code?: string };
};

export type PlatformBillingSummary = {
  activeContracts: number;
  finalizedPeriods: number;
  finalizedAmount: number;
  collectedAmount: number;
  outstandingAmount: number;
  unpaidPeriodCount: number;
  overduePeriodCount: number;
  overdueAmount: number;
  duePeriods: PlatformBillingPeriod[];
};

export type OwnerPlatformBillingDebtSummary = {
  totalOutstandingAmount: number;
  unpaidPeriodCount: number;
  totalSettledAmount: number;
  totalFinalizedAmount: number;
  overdueAmount: number;
  overdueCount: number;
  dueSoonAmount: number;
  dueSoonCount: number;
  nearestDueAt: string | null;
};

export type ConfirmManualPaymentInput = {
  method: "MANUAL";
  note?: string;
  amount?: number;
  clientRequestId?: string;
};

export type ConfirmManualPaymentResult = {
  payment: Payment;
  invoice: InvoiceDetail;
  changeAmount?: number;
};

export type CashMovementType = "RECEIPT" | "DISBURSEMENT";
export type CashMovementSourceType =
  | "FRONT_DESK_PAYMENT"
  | "ONLINE_PAYMENT"
  | "BOOKING_DEPOSIT"
  | "RECEIVABLE_COLLECTION"
  | "HOTEL_EXPENSE"
  | "MANUAL_COLLECTION"
  | "PAYMENT_REFUND"
  | "RECEIVABLE_REVERSAL";

export type CashMovementItem = {
  id: string;
  movementType: CashMovementType;
  sourceType: CashMovementSourceType;
  transactionDate: string;
  amount: number;
  currency: string;
  paymentMethod: string;
  destinationAccount: string | null;
  referenceCode: string | null;
  description: string;
  payerOrPayee: string | null;
  roomNumber: string | null;
  bookingCode: string | null;
  stayId: string | null;
  invoiceId: string | null;
  folioId: string | null;
  isLegacyAccount: boolean;
};

export type AccountBalanceSummary = {
  accountName: string;
  isLegacy: boolean;
  cashIn: number;
  cashOut: number;
  netCash: number;
  transactionCount: number;
};

export type CashMovementsQuery = {
  from?: string;
  to?: string;
  paymentMethod?: string;
  destinationAccount?: string;
  movementType?: string;
  q?: string;
  page?: number;
  pageSize?: number;
};

export type CashMovementsResponse = {
  hotelId: string;
  from: string;
  to: string;
  currency: string;
  timeZone: string;
  page: number;
  pageSize: number;
  totalPages: number;
  undatedExpensePayments: { amount: number; expenseCount: number };
  summary: {
    totalCashIn: number;
    totalCashOut: number;
    netCashFlow: number;
    byMethod: Record<string, { cashIn: number; cashOut: number }>;
    byAccount: AccountBalanceSummary[];
    entryCount: number;
    receiptCount: number;
    disbursementCount: number;
  };
  items: CashMovementItem[];
};

export type PaymentSplitItemInput = {
  method: "CASH" | "BANK_TRANSFER" | "MANUAL" | string;
  amount: number;
  receivingAccount?: string | null;
  destinationAccount?: string | null;
};

export type CollectReceivableInput = {
  amount?: number;
  collectedAmount?: number;
  collectedAt?: string | null;
  paymentMethod?: "CASH" | "BANK_TRANSFER" | "QR" | "EWALLET" | "MANUAL" | string;
  destinationAccount?: string | null;
  receivingAccount?: string | null;
  idempotencyKey?: string;
  splits?: PaymentSplitItemInput[];
  collectionSplits?: PaymentSplitItemInput[];
  referenceCode?: string;
  reference?: string;
  notes?: string | null;
  isUnknownAccount?: boolean;
};
