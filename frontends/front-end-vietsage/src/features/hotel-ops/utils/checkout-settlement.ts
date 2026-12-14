type InvoiceBalance = { id: string; balanceAmount: number | string };

export function isFolioMissingRoomCharge(input: {
  items: ReadonlyArray<{ itemType?: string | null }>;
  folioTotal: number;
  expectedRoomCharge: number;
  hasEstimatedRoomCharge?: boolean;
  hasInvoice?: boolean;
}): boolean {
  if (input.hasInvoice || input.hasEstimatedRoomCharge) {
    return false;
  }
  if (input.items.some((item) => item.itemType === "ROOM_CHARGE" || item.itemType === "ROOM_NIGHT")) {
    return false;
  }
  return input.expectedRoomCharge > 0 && input.folioTotal + 0.5 < input.expectedRoomCharge;
}

export function checkoutRemainingBalance(input: {
  invoice?: { balanceAmount?: number | string } | null;
  total: number;
  deposits: number;
}): number {
  // An invoice already includes applied deposits and all subsequent payments.
  if (input.invoice) return Number(input.invoice.balanceAmount);
  return Math.max(0, input.total - input.deposits);
}

export function checkoutRefundDue(input: {
  invoice?: { totalAmount?: number | string; paidAmount?: number | string; balanceAmount?: number | string } | null;
  total: number;
  deposits: number;
}): number {
  if (input.invoice) {
    const invoiceTotal = Number(input.invoice.totalAmount ?? input.total);
    const invoicePaid = Number(input.invoice.paidAmount ?? 0);
    const effectivePaid = Math.max(invoicePaid, input.deposits);
    return Math.max(0, effectivePaid - invoiceTotal);
  }
  return Math.max(0, input.deposits - input.total);
}

export async function settleCheckoutRefund(input: {
  folioId?: string;
  refundAmount: number;
  autoMarkReady: boolean;
  issueInvoice: () => Promise<InvoiceBalance>;
  refundCheckout: (amount: number) => Promise<unknown>;
  checkOutStay: () => Promise<unknown>;
  markRoomReady: () => Promise<unknown>;
}) {
  if (!Number.isFinite(input.refundAmount) || input.refundAmount <= 0) {
    throw new Error("INVALID_REFUND_AMOUNT");
  }
  if (input.folioId) {
    const invoice = await input.issueInvoice();
    const balance = Number(invoice.balanceAmount);
    if (!Number.isFinite(balance) || balance > 0) {
      throw new Error("CHECKOUT_BALANCE_CHANGED");
    }
    await input.refundCheckout(input.refundAmount);
  } else {
    await input.checkOutStay();
  }

  if (input.autoMarkReady) {
    try {
      await input.markRoomReady();
      return { roomReady: true };
    } catch {
      return { roomReady: false };
    }
  }
  return { roomReady: false };
}

export async function settleUnpaidCheckout(input: {
  folioId?: string;
  hasInvoice: boolean;
  hasPendingReconciliations: boolean;
  autoMarkReady: boolean;
  issueInvoice: () => Promise<InvoiceBalance>;
  transferToReceivable: () => Promise<unknown>;
  markRoomReady: () => Promise<unknown>;
  /** Existing issued invoice id, used when no re-issue is needed before an upfront payment. */
  existingInvoiceId?: string;
  /** Partial amount the guest pays now; the remainder becomes the receivable. */
  upfrontPayment?: {
    amount: number;
    confirm: (invoiceId: string, amount: number) => Promise<unknown>;
  };
}) {
  let invoiceId = input.existingInvoiceId;
  if (input.folioId && (!input.hasInvoice || input.hasPendingReconciliations)) {
    invoiceId = (await input.issueInvoice()).id;
  }
  const upfrontAmount = input.upfrontPayment?.amount ?? 0;
  if (input.upfrontPayment && Number.isFinite(upfrontAmount) && upfrontAmount > 0) {
    if (!invoiceId) {
      if (!input.folioId) throw new Error("CHECKOUT_INVOICE_REQUIRED");
      invoiceId = (await input.issueInvoice()).id;
    }
    await input.upfrontPayment.confirm(invoiceId, upfrontAmount);
  }
  await input.transferToReceivable();

  if (input.autoMarkReady) {
    try {
      await input.markRoomReady();
      return { roomReady: true };
    } catch {
      return { roomReady: false };
    }
  }
  return { roomReady: false };
}

export async function settleCheckout(input: {
  folioId?: string;
  amount: number;
  expectedBalanceAmount: number;
  autoMarkReady: boolean;
  issueInvoice: () => Promise<InvoiceBalance>;
  confirmPayment: (invoiceId: string, amount?: number) => Promise<{ invoice: { status: string; balanceAmount: number | string } }>;
  checkOutStay: () => Promise<unknown>;
  markRoomReady: () => Promise<unknown>;
}) {
  if (!Number.isFinite(input.expectedBalanceAmount) || input.expectedBalanceAmount < 0 ||
      !Number.isFinite(input.amount) || input.amount !== input.expectedBalanceAmount) {
    throw new Error("CHECKOUT_AMOUNT_MISMATCH");
  }
  if (input.folioId) {
    const invoice = await input.issueInvoice();
    const balance = Number(invoice.balanceAmount);
    if (!Number.isFinite(balance) || balance < 0 || input.amount !== balance) {
      throw new Error("CHECKOUT_BALANCE_CHANGED");
    }
    const result = await input.confirmPayment(invoice.id, balance > 0 ? balance : undefined);
    if (result.invoice.status !== "PAID" || Number(result.invoice.balanceAmount) !== 0) {
      throw new Error("CHECKOUT_NOT_SETTLED");
    }
  } else {
    await input.checkOutStay();
  }

  if (input.autoMarkReady) {
    try {
      await input.markRoomReady();
      return { roomReady: true };
    } catch {
      // Checkout is confirmed, but readiness is a separate operation.
      return { roomReady: false };
    }
  }
  return { roomReady: false };
}

export function checkoutErrorMessage(error: unknown): string {
  const candidates: string[] = [];
  const pushCandidate = (value: unknown) => {
    if (typeof value === "string" && value.trim()) {
      candidates.push(value.trim());
    }
  };
  const collectObject = (obj: unknown, depth = 0) => {
    if (!obj || typeof obj !== "object" || depth > 4) return;
    const record = obj as Record<string, unknown>;
    pushCandidate(record.code);
    pushCandidate(record.detail);
    pushCandidate(record.message);
    if (record.error) collectObject(record.error, depth + 1);
    if (record.data) collectObject(record.data, depth + 1);
  };

  if (error instanceof Error) {
    pushCandidate(error.message);
  }
  collectObject(error);

  const messages: Record<string, string> = {
    CHECKOUT_AMOUNT_MISMATCH: "Số tiền thanh toán phải bằng số tiền còn phải thu.",
    CHECKOUT_BALANCE_CHANGED: "Số dư hóa đơn đã thay đổi. Hệ thống đã làm mới số liệu, vui lòng kiểm tra lại trước khi thanh toán.",
    CHECKOUT_NOT_SETTLED: "Hóa đơn chưa được tất toán. Vui lòng kiểm tra kết quả thanh toán trước khi thử lại.",
    RECEIVABLE_AMOUNT_MISMATCH: "Số dư công nợ đã thay đổi. Vui lòng tải lại thông tin.",
    NO_OUTSTANDING_DEBT: "Lượt lưu trú không còn số dư cần chuyển công nợ.",
    FOLIO_NOT_TRANSFERABLE: "Hồ sơ thanh toán đã đóng hoặc bị hủy. Vui lòng kiểm tra tại Thu ngân.",
    INVOICE_FOLIO_TOTAL_MISMATCH: "Hóa đơn chưa khớp các khoản phí hiện tại. Vui lòng kiểm tra tại Thu ngân.",
    INVALID_RECEIVABLE_ASSIGNEE: "Nhân viên được chọn không còn được phân công cho khách sạn này.",
    FOLIO_NOT_OPEN_FOR_CHECKOUT: "Hồ sơ lưu trú không còn ở trạng thái mở. Vui lòng tải lại thông tin thu ngân trước khi thử lại.",
    FOLIO_STALE_MUST_RECALCULATE_BEFORE_CHECKOUT: "Bảng kê chi phí vừa cập nhật và cần tính lại tổng tiền. Vui lòng tải lại thông tin trước khi thanh toán.",
    FOLIO_TOTAL_CANNOT_BE_NEGATIVE: "Tổng tiền hóa đơn đang âm. Vui lòng kiểm tra lại các khoản giảm trừ tại Thu ngân.",
    FOLIO_CURRENCY_MISMATCH: "Có khoản chi phí khác đơn vị tiền tệ với hóa đơn lưu trú.",
    DISCOUNT_MAKES_TOTAL_NEGATIVE: "Khoản giảm trừ vượt quá tổng chi phí, làm tổng hóa đơn bị âm.",
    MISSING_AGREED_ROOM_RATE_SNAPSHOT: "Lượt lưu trú chưa có giá phòng thỏa thuận. Vui lòng kiểm tra lại giá phòng hoặc bảng kê tại Thu ngân.",
    ROOM_CHECKOUT_STATUS_CONFLICT: "Trạng thái phòng hiện tại không thể hoàn tất trả phòng. Vui lòng tải lại sơ đồ phòng.",
    CHECKOUT_ROOM_VERSION_UNAVAILABLE: "Không thể đồng bộ trạng thái phòng khi trả phòng. Vui lòng kiểm tra kết quả tại Thu ngân.",
    COUNTER_PAYMENT_CONFLICT: "Giao dịch thu tiền trước đó có thông tin khác biệt. Vui lòng tải lại trước khi thử lại.",
    INVALID_PAYMENT_AMOUNT: "Số tiền thanh toán không hợp lệ.",
    INVALID_REFUND_AMOUNT: "Số tiền trả lại khách phải lớn hơn 0.",
    PAYMENT_AMOUNT_EXCEEDS_BALANCE: "Số tiền thực thu vượt quá số tiền còn phải thu trên hóa đơn.",
    DUPLICATE_SPLIT_PAYMENT_METHOD: "Không được trùng phương thức thanh toán trong cùng một lần thu.",
    INVOICE_NOT_ISSUED_FOR_PAYMENT_SESSION: "Hóa đơn đã được tất toán hoặc không ở trạng thái chờ thanh toán.",
    INVOICE_HAS_NO_BALANCE_TO_PAY: "Hóa đơn đã hết dư nợ cần thu.",
    "Please complete billing checkout before closing the stay.": "Lượt lưu trú vẫn còn hóa đơn chưa tất toán. Vui lòng hoàn tất thu tiền tại Thu ngân.",
    "Không thể check-out lượt lưu trú từ trạng thái hiện tại": "Lượt lưu trú hiện không ở trạng thái đang ở để trả phòng. Vui lòng tải lại dữ liệu.",
    "Guest request is missing a valid billing price snapshot": "Yêu cầu dịch vụ chưa có đơn giá hợp lệ để tính tiền. Vui lòng kiểm tra mục dịch vụ trước khi trả phòng.",
  };

  for (const candidate of candidates) {
    if (messages[candidate]) {
      return messages[candidate];
    }
    const matchedKey = Object.keys(messages).find((key) => candidate.includes(key));
    if (matchedKey) {
      return messages[matchedKey];
    }
  }

  const genericOrInternal = new Set([
    "CONFLICT",
    "BAD_REQUEST",
    "INTERNAL_SERVER_ERROR",
    "UNAUTHORIZED",
    "FORBIDDEN",
    "NOT_FOUND",
    "BACKEND_ERROR",
    "UPSTREAM_ERROR",
    "UPSTREAM_NETWORK_ERROR",
    "REQUEST_FAILED",
  ]);
  const readableDetail = candidates.find(
    (item) =>
      !genericOrInternal.has(item.toUpperCase()) &&
      !/^[A-Z0-9_]+$/.test(item) &&
      !/^(?:Prisma|TypeError|ReferenceError|SyntaxError|HTTP\s+\d+|Cannot\s+|SELECT\s+)/i.test(item) &&
      item.length >= 6 &&
      item.length <= 280,
  );
  if (readableDetail) {
    return readableDetail;
  }

  return "Không thể hoàn tất thao tác. Vui lòng tải lại thông tin và kiểm tra kết quả tại Thu ngân trước khi thử lại.";
}
