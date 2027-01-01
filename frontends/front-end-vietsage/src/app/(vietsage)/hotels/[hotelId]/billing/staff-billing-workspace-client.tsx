"use client";
/* eslint-disable react-hooks/exhaustive-deps -- billing overlays intentionally bind to the active workspace snapshot. */

import { useCallback, useEffect, useMemo, useRef, useState, type UIEvent } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  escapeHtml,
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
  showWarningAlert,
  SwalVietSage,
  SWAL_DANGER_BTN_CLASS,
} from "@/libs/swal";

import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import { BookingSourceBadge } from "@/features/hotel-ops/components/booking-source-badge";
import { FOLIO_STATUSES } from "@/features/billing/types/billing-contract";
import type {
  BillingPage,
  FolioItem,
  FolioListItem,
  FolioSummary,
  Invoice,
  InvoiceDetail,
  IssueInvoiceAdjustment,
  Payment,
} from "@/features/billing/types/billing-contract";
import { groupFoliosResource } from "@/features/billing/resources/group-folios-resource";
import { folioPreviewResource } from "@/features/billing/resources/folio-preview-resource";
import { folioListResource } from "@/features/billing/resources/folio-list-resource";
import { formatMoney } from "@/features/billing/utils/money";
import { PaymentMethodSplitInput } from "@/features/billing/components/payment-method-split-input";
import {
  allocateGroupPaymentForInvoice,
  createPaymentSplitState,
  resolvePaymentSplit,
  type PaymentSplitState,
} from "@/features/billing/utils/payment-split";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { invalidateHotelRealtimeQueries } from "@/features/hotel-ops/utils/invalidate-hotel-realtime-queries";
import { publishHotelRoomChange } from "@/features/hotel-ops/utils/hotel-ops-tab-sync";
import { staffRoomsRepository } from "@/features/hotel-ops/repositories/staff-rooms-repository";
import { staffRoomsResource } from "@/features/hotel-ops/resources/staff-rooms-resource";
import { formatFriendlyHotelOpsError } from "@/features/hotel-ops/utils/check-in-error";

type Props = {
  hotelId: string;
  foliosPage: BillingPage<FolioListItem>;
  targetFolio: FolioListItem | null;
  canManage: boolean;
  canManageRoomStatus?: boolean;
  canConfirmRoomReady?: boolean;
  workspacePath?: string;
  invoiceBasePath?: string;
};

type StatusFilter = "ALL" | "CHECKOUT_PENDING" | "OPEN" | "CLOSED";
type ReconciliationChoice = {
  action: "provided" | "cancelled" | "";
  cancelReason: string;
};

export type BillingGroup = {
  id: string;
  leadGuestName: string;
  groupCode: string;
  folioIds: string[];
  folios: FolioListItem[];
  totalAmount: number;
  roomChargeTotal: number;
  serviceTotal: number;
  roomCount: number;
  pendingCount: number;
  openCount: number;
  closedCount: number;
  currency: string;
};

function canSettleGroupFolio(folio: FolioListItem): boolean {
  return folio.status === "OPEN" || folio.status === "CHECKOUT_PENDING";
}

function getFolioStatusSortRank(status?: string | null): number {
  if (status === "OPEN") return 0;
  if (status === "CHECKOUT_PENDING") return 1;
  if (status === "CLOSED") return 2;
  if (status === "VOID") return 3;
  return 4;
}

function sortFoliosOpenFirst<T extends { status?: string | null }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => getFolioStatusSortRank(a.status) - getFolioStatusSortRank(b.status));
}

function isFolioItemVoided(item: FolioItem): boolean {
  return (
    Boolean(item.voidedAt) ||
    item.status === "VOID" ||
    item.status === "VOIDED" ||
    item.status === "CANCELLED"
  );
}

function parseFormattedNumber(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return 0;

    // Plain integer string: "500000", "-50000"
    if (/^-?\d+$/.test(trimmed)) {
      const num = parseInt(trimmed, 10);
      return Number.isFinite(num) ? num : 0;
    }

    // Database / API Decimal with 1-2 decimal places: e.g. "500000.00", "-50000.00"
    if (/^-?\d+\.\d{1,2}$/.test(trimmed)) {
      const num = Math.round(Number(trimmed));
      return Number.isFinite(num) ? num : 0;
    }

    // Formatted Vietnamese string with thousand dots or commas (e.g. "500.000", "-50.000", "1.000.000")
    const isNegative = trimmed.startsWith("-");
    const cleanDigits = trimmed.replace(/[^\d]/g, "");
    const parsed = cleanDigits ? parseInt(cleanDigits, 10) : 0;
    return isNegative ? -parsed : parsed;
  }
  return 0;
}

const toNumber = parseFormattedNumber;

export function isCashSettlementAllowed(
  cashGivenInput: string | number,
  amountDue: number,
): boolean {
  if (amountDue <= 0) {
    return true;
  }
  if (cashGivenInput === "" || cashGivenInput === null || cashGivenInput === undefined) {
    return false;
  }
  if (typeof cashGivenInput === "number") {
    return Number.isFinite(cashGivenInput) && cashGivenInput > 0;
  }
  if (typeof cashGivenInput === "string") {
    const trimmed = cashGivenInput.trim();
    if (!trimmed) return false;
    if (!/^\d[\d.,\s]*$/.test(trimmed)) return false;
    const cash = parseFormattedNumber(trimmed);
    return Number.isFinite(cash) && cash > 0;
  }
  return false;
}

function formatNumberInput(value: string | number): string {
  if (value === "" || value === null || value === undefined) return "";
  const rawDigits = String(value).replace(/\D/g, "");
  if (!rawDigits) return "";
  const num = parseInt(rawDigits, 10);
  if (isNaN(num)) return "";
  return new Intl.NumberFormat("vi-VN").format(num);
}

function formatNumberOrPercentInput(value: string | number): string {
  if (value === "" || value === null || value === undefined) return "";
  const str = String(value).trim();
  if (str.endsWith("%") || str.includes("%")) {
    const rawDigits = str.replace(/\D/g, "");
    return rawDigits ? `${rawDigits}%` : "";
  }
  return formatNumberInput(str);
}

type ParsedAmountResult = {
  amount: number;
  isPercentage: boolean;
  percentage: number;
};

function parseAmountOrPercentage(
  input: string | number,
  subtotal: number,
): ParsedAmountResult {
  if (input === "" || input === null || input === undefined) {
    return { amount: 0, isPercentage: false, percentage: 0 };
  }
  if (typeof input === "number") {
    return { amount: input, isPercentage: false, percentage: 0 };
  }
  const str = input.trim();
  if (str.includes("%")) {
    const rawDigits = str.replace(/\D/g, "");
    const percentage = rawDigits ? parseInt(rawDigits, 10) : 0;
    const amount = Math.round((subtotal * percentage) / 100);
    return { amount, isPercentage: true, percentage };
  }
  const amount = parseFormattedNumber(str);
  return {
    amount: isNaN(amount) ? 0 : amount,
    isPercentage: false,
    percentage: 0,
  };
}

function getStatusBadge(status: string | undefined) {
  if (status === "OPEN") {
    return {
      label: "Đang mở",
      colorClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    };
  }
  if (status === "CHECKOUT_PENDING") {
    return {
      label: "Chờ trả phòng",
      colorClass: "bg-amber-50 text-amber-800 border-amber-200 animate-pulse",
    };
  }
  if (status === "CLOSED") {
    return {
      label: "Đã đóng",
      colorClass: "bg-slate-100 text-slate-700 border-slate-200",
    };
  }
  if (status === "VOID") {
    return {
      label: "Đã hủy",
      colorClass: "bg-red-50 text-red-700 border-red-200",
    };
  }
  return {
    label: status ?? "-",
    colorClass: "bg-gray-100 text-gray-600 border-gray-200",
  };
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "-";
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function displayRoom(folio: FolioListItem | undefined): string {
  return folio?.room?.roomNumber
    ? `Phòng ${folio.room.roomNumber}`
    : "Chưa rõ phòng";
}

function displayGuest(folio: FolioListItem | undefined): string {
  return folio?.stay?.guestNameSnapshot ?? "Khách lưu trú";
}

function displayBookingCode(folio: FolioListItem | undefined): string | null {
  const code = folio?.stay?.reservationCode;
  if (!code) return null;

  const compact = code.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  const match = compact.match(/^(VSB)(\d{6})([A-Z0-9]+)$/);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : code;
}

function getFolioInvoiceId(folio: FolioListItem | undefined): string | null {
  if (!folio) return null;
  return folio.invoiceId ?? folio.billId ?? folio.invoice?.id ?? null;
}

function getItemIcon(itemType: string): string {
  if (itemType === "ROOM_CHARGE") return "king_bed";
  if (itemType === "SERVICE") return "room_service";
  if (itemType === "FOOD_BEVERAGE") return "restaurant";
  if (itemType === "DISCOUNT") return "loyalty";
  return "receipt_long";
}

function generateFallbackAttemptId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function StaffBillingWorkspaceClient({
  hotelId,
  foliosPage,
  targetFolio,
  canManage,
  canManageRoomStatus = canManage,
  canConfirmRoomReady = canManage,
  workspacePath,
  invoiceBasePath,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams?.get("folioQuery") ?? "";
  const statusFilter = searchParams?.get("folioStatus") ?? "ALL";
  const exactStatus = FOLIO_STATUSES.find((status) => status === statusFilter);
  const folioListInput = useMemo(
    () => ({ q: search, exactStatus, limit: foliosPage.limit }),
    [exactStatus, foliosPage.limit, search],
  );
  const folioListQuery = useInfiniteQuery({
    ...folioListResource.bind({ hotelId }).infiniteQueries.list.options(folioListInput),
    initialData: { pages: [foliosPage], pageParams: [1] },
    initialDataUpdatedAt: 0,
  });
  const loadedFolios = useMemo(() => {
    const rows = folioListQuery.data?.pages.flatMap((page) => page.items) ?? foliosPage.items;
    return Array.from(new Map(rows.map((folio) => [folio.id, folio])).values());
  }, [folioListQuery.data?.pages, foliosPage.items]);
  const folios = useMemo(() => sortFoliosOpenFirst(loadedFolios), [loadedFolios]);
  const queryClient = useQueryClient();
  const encodedHotelId = encodeURIComponent(hotelId);
  const resolvedWorkspacePath =
    pathname || workspacePath || `/hotels/${encodedHotelId}/billing`;
  const isOwnerWorkspace = resolvedWorkspacePath.startsWith("/owner/hotels/");
  const resolvedInvoiceBasePath =
    invoiceBasePath ||
    (isOwnerWorkspace
      ? `/owner/hotels/${encodedHotelId}/billing/invoices`
      : `/hotels/${encodedHotelId}/billing/invoices`);
  const apiBase = `/api/hotel-ops/hotels/${encodedHotelId}/billing`;

  const queryRoomNumber =
    searchParams?.get("roomNumber") ?? searchParams?.get("room") ?? "";
  const queryFolioId =
    searchParams?.get("folioId") ?? searchParams?.get("folio") ?? "";
  const queryStayId =
    searchParams?.get("stayId") ?? searchParams?.get("stay") ?? "";
  const queryRoomId = searchParams?.get("roomId") ?? "";
  const queryGroupCode = searchParams?.get("groupCode") ?? "";
  const hasFolioTarget = Boolean(queryFolioId || queryStayId || queryRoomId || queryRoomNumber);
  const folioTargetKey = [queryFolioId, queryStayId, queryRoomId, queryRoomNumber].join("|");

  // Chế độ thanh toán: Khách lẻ (SINGLE) mặc định, hoặc Theo đoàn (GROUP) khi mở trực tiếp theo groupCode
  const [checkoutMode, setCheckoutMode] = useState<"SINGLE" | "GROUP">(
    queryGroupCode && !hasFolioTarget ? "GROUP" : "SINGLE",
  );
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(
    queryGroupCode ? `code:${queryGroupCode}` : null,
  );
  const [selectedSingleFolio, setSelectedSingleFolio] = useState<FolioListItem | null>(null);
  const groupQuery = useQuery({
    ...groupFoliosResource.bind({ hotelId }).queries.list.options(selectedGroupId ?? ""),
    enabled: checkoutMode === "GROUP" && Boolean(selectedGroupId),
    staleTime: 0,
  });
  const [selectedGroupFolioIds, setSelectedGroupFolioIds] = useState<Set<string>>(new Set());
  const [groupDiscountInput, setGroupDiscountInput] = useState<string>("");
  const [groupSurchargeInput, setGroupSurchargeInput] = useState<string>("");
  const [groupDiscountNote, setGroupDiscountNote] = useState<string>("");
  const [groupSurchargeNote, setGroupSurchargeNote] = useState<string>("");
  const [groupCashGivenInput, setGroupCashGivenInput] = useState<string>("");
  const [groupTableSearch, setGroupTableSearch] = useState<string>("");
  const [groupTableStatusFilter, setGroupTableStatusFilter] = useState<
    "ALL" | "PENDING" | "OPEN" | "CLOSED"
  >("ALL");
  const [bankCopied, setBankCopied] = useState<boolean>(false);
  const [previewFolioId, setPreviewFolioId] = useState<string | null>(null);
  const previewQuery = useQuery({
    ...folioPreviewResource.bind({ hotelId }).queries.detail.options(previewFolioId ?? ""),
    enabled: Boolean(previewFolioId),
    staleTime: 0,
  });
  const previewFolioLoading = previewQuery.isFetching;
  const previewFolioSummary = previewFolioId ? previewQuery.data?.summary ?? null : null;
  const previewFolioItems = previewFolioId ? previewQuery.data?.items ?? [] : [];

  const initialFolio = hasFolioTarget ? targetFolio : folios[0] ?? null;

  const [selectedFolioId, setSelectedFolioId] = useState(
    () => initialFolio?.id ?? "",
  );
  const [prevSelectedFolioId, setPrevSelectedFolioId] =
    useState(selectedFolioId);

  if (!selectedFolioId && initialFolio?.id) {
    setSelectedFolioId(initialFolio.id);
  }

  const [appliedFolioTarget, setAppliedFolioTarget] = useState({
    key: folioTargetKey,
    folioId: initialFolio?.id ?? null,
  });
  if (appliedFolioTarget.key !== folioTargetKey ||
    (hasFolioTarget && !appliedFolioTarget.folioId && initialFolio)) {
    setAppliedFolioTarget({ key: folioTargetKey, folioId: initialFolio?.id ?? null });
    if (hasFolioTarget) {
      setSelectedFolioId(initialFolio?.id ?? "");
      setCheckoutMode("SINGLE");
    }
  }
  const hasSelectedFolioInView = Boolean(
    selectedFolioId &&
      (folios.some((entry) => entry.id === selectedFolioId) ||
        (hasFolioTarget && targetFolio?.id === selectedFolioId)),
  );
  if (selectedFolioId && !hasSelectedFolioInView) {
    const nextFolioId = hasFolioTarget
      ? (targetFolio?.id ?? folios[0]?.id ?? "")
      : (folios[0]?.id ?? "");
    if (nextFolioId !== selectedFolioId) {
      setSelectedFolioId(nextFolioId);
      setSelectedSingleFolio(null);
    }
  }
  const [itemsPage, setItemsPage] = useState(1);
  const detailQuery = useQuery({
    ...folioPreviewResource.bind({ hotelId }).queries.detail.options(selectedFolioId),
    enabled: checkoutMode === "SINGLE" && Boolean(selectedFolioId),
    staleTime: 10_000,
    refetchInterval: 10_000,
  });
  const [saving, setSaving] = useState(false);
  const [searchDraft, setSearchDraft] = useState(search);
  const [prevSearch, setPrevSearch] = useState(search);
  if (search !== prevSearch) {
    setPrevSearch(search);
    setSearchDraft(search);
  }
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const folioListViewportRef = useRef<HTMLDivElement | null>(null);
  const loadMoreFolios = useCallback(() => {
    if (!folioListQuery.hasNextPage || folioListQuery.isFetchingNextPage) return;
    void folioListQuery.fetchNextPage();
  }, [folioListQuery.fetchNextPage, folioListQuery.hasNextPage, folioListQuery.isFetchingNextPage]);
  const handleFolioListScroll = useCallback((event: UIEvent<HTMLDivElement>) => {
    const viewport = event.currentTarget;
    const distanceToBottom = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
    if (distanceToBottom <= 160) loadMoreFolios();
  }, [loadMoreFolios]);

  useEffect(() => {
    return () => {
      if (searchDebounceRef.current) {
        clearTimeout(searchDebounceRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const viewport = folioListViewportRef.current;
    if (!viewport || viewport.scrollHeight > viewport.clientHeight + 40) return;
    loadMoreFolios();
  }, [folios.length, loadMoreFolios]);

  function updateList(params: Record<string, string | null>) {
    const next = new URLSearchParams(searchParams?.toString());
    for (const [name, value] of Object.entries(params)) {
      if (value) next.set(name, value);
      else next.delete(name);
    }
    const queryString = next.toString();
    router.replace(
      queryString ? `${resolvedWorkspacePath}?${queryString}` : resolvedWorkspacePath,
      { scroll: false },
    );
  }

  function handleSearchChange(rawValue: string) {
    setSearchDraft(rawValue);
    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }
    const normalized = rawValue.trim();
    if (normalized === search.trim()) return;
    if (!normalized) {
      updateList({ folioQuery: null, folioPage: null });
      return;
    }
    searchDebounceRef.current = setTimeout(() => {
      searchDebounceRef.current = null;
      updateList({ folioQuery: normalized, folioPage: null });
    }, 250);
  }

  function setStatusFilter(status: StatusFilter) {
    updateList({ folioStatus: status === "ALL" ? null : status, folioPage: null });
  }
  const [reconciliations, setReconciliations] = useState<
    Record<string, ReconciliationChoice>
  >({});
  const [checkoutError, setCheckoutError] = useState("");
  const [discountInput, setDiscountInput] = useState<string>("");
  const [surchargeInput, setSurchargeInput] = useState<string>("");
  const [discountNote, setDiscountNote] = useState<string>("");
  const [surchargeNote, setSurchargeNote] = useState<string>("");
  const [surchargeReportCategory, setSurchargeReportCategory] = useState<"ROOM" | "OTHER">("OTHER");
  const [discountReportCategory, setDiscountReportCategory] = useState<"ROOM" | "OTHER">("OTHER");
  const [isGuestUnpaid, setIsGuestUnpaid] = useState(false);
  const [unpaidNote, setUnpaidNote] = useState("");
  const [unpaidPaidInput, setUnpaidPaidInput] = useState("");
  const [unpaidPaidMethod, setUnpaidPaidMethod] = useState<"CASH" | "BANK_TRANSFER">("CASH");
  const unpaidPaymentAttemptRef = useRef<string | null>(null);
  const [changeAmountInput, setChangeAmountInput] = useState("");
  const [refundOverride, setRefundOverride] = useState<boolean | null>(null);
  const [refundAmountInput, setRefundAmountInput] = useState<string | undefined>(undefined);
  const [refundNote, setRefundNote] = useState("");
  const [refundSplit, setRefundSplit] = useState<PaymentSplitState>(() =>
    createPaymentSplitState("CASH"),
  );
  const [paymentSplit, setPaymentSplit] = useState<PaymentSplitState>(() =>
    createPaymentSplitState("CASH"),
  );
  const [groupPaymentSplit, setGroupPaymentSplit] = useState<PaymentSplitState>(() =>
    createPaymentSplitState("CASH"),
  );
  const checkoutAttemptIdsRef = useRef<Record<string, string>>({});
  const checkoutPaymentAttemptRef = useRef<{
    invoiceId: string;
    amount: number;
    clientRequestId: string;
  } | null>(null);

  if (selectedFolioId !== prevSelectedFolioId) {
      setPrevSelectedFolioId(selectedFolioId);
      setItemsPage(1);
      setDiscountInput("");
      setSurchargeInput("");
      setDiscountNote("");
      setSurchargeNote("");
      setIsGuestUnpaid(false);
      setUnpaidNote("");
      setChangeAmountInput("");
      setRefundOverride(null);
      setRefundAmountInput(undefined);
      setRefundNote("");
      setRefundSplit(createPaymentSplitState("CASH"));
      setPaymentSplit(createPaymentSplitState("CASH"));
      setReconciliations({});
      setCheckoutError("");
  }
  useEffect(() => {
    checkoutAttemptIdsRef.current = {};
    checkoutPaymentAttemptRef.current = null;
  }, [selectedFolioId]);

  const isDetailLoaded = Boolean(detailQuery.data) && !detailQuery.isError;
  const loading = Boolean(selectedFolioId) && detailQuery.isLoading;
  const activeSummary = isDetailLoaded ? detailQuery.data?.summary ?? null : null;
  const selectedFolio = useMemo(() => {
    const folio = folios.find((entry) => entry.id === selectedFolioId)
      ?? (targetFolio?.id === selectedFolioId ? targetFolio : null)
      ?? (selectedSingleFolio?.id === selectedFolioId ? selectedSingleFolio : null);
    return folio ? { ...folio, ...activeSummary, id: folio.id } : undefined;
  }, [folios, targetFolio, selectedSingleFolio, selectedFolioId, activeSummary]);

  const closedFolioRoomId = selectedFolio?.room?.id ?? "";
  const closedFolioRoomNumber = selectedFolio?.room?.roomNumber ?? undefined;
  const closedFolioRoomQuery = useQuery({
    ...staffRoomsResource.bind({ hotelId }).queries.list.options({
      q: closedFolioRoomNumber,
      limit: 100,
    }),
    enabled: Boolean(
      checkoutMode === "SINGLE" &&
        selectedFolio?.status === "CLOSED" &&
        closedFolioRoomId,
    ),
    staleTime: 0,
  });
  const closedFolioLiveRoom = useMemo(() => {
    if (!closedFolioRoomId) return null;
    return (
      closedFolioRoomQuery.data?.items.find((r) => r.id === closedFolioRoomId) ??
      null
    );
  }, [closedFolioRoomId, closedFolioRoomQuery.data?.items]);
  const [updatingClosedRoomStatus, setUpdatingClosedRoomStatus] = useState(false);

  async function handleUpdateClosedRoomStatus(
    targetStatus: "PROCESSING" | "AVAILABLE" | "BLOCKED",
  ) {
    const currentLiveStatus = (closedFolioLiveRoom?.status ?? "").toUpperCase();
    const canPerformTargetStatus =
      targetStatus === "AVAILABLE" && currentLiveStatus === "PROCESSING"
        ? canConfirmRoomReady
        : canManageRoomStatus;
    if (!closedFolioRoomId || !canPerformTargetStatus || updatingClosedRoomStatus) return;
    const statusLabels: Record<"PROCESSING" | "AVAILABLE" | "BLOCKED", string> = {
      PROCESSING: "Đang dọn",
      AVAILABLE: "Trống",
      BLOCKED: "Khóa phòng",
    };
    const roomLabel = closedFolioRoomNumber
      ? `Phòng ${closedFolioRoomNumber}`
      : "phòng này";
    const confirmation = await showConfirmDialog({
      icon: targetStatus === "BLOCKED" ? "warning" : "question",
      title: `Chuyển ${roomLabel} sang ${statusLabels[targetStatus]}?`,
      text:
        targetStatus === "BLOCKED"
          ? "Tạm ngừng đặt và nhận khách cho đến khi mở khóa."
          : targetStatus === "PROCESSING"
            ? "Phòng sẽ chuyển sang trạng thái chờ dọn dẹp."
            : "Phòng sẽ sẵn sàng đón khách mới ngay.",
      confirmText: `Chuyển sang ${statusLabels[targetStatus]}`,
      cancelText: "Hủy",
    });
    if (!confirmation.isConfirmed) return;

    setUpdatingClosedRoomStatus(true);
    try {
      const page = await staffRoomsRepository.list(hotelId, {
        q: closedFolioRoomNumber || closedFolioLiveRoom?.roomNumber || undefined,
        limit: 100,
      });
      let freshRoom = page.items.find((r) => r.id === closedFolioRoomId) ?? null;
      if (!freshRoom) {
        const allPage = await staffRoomsRepository.listAll(hotelId);
        freshRoom = allPage.items.find((r) => r.id === closedFolioRoomId) ?? null;
      }
      if (!freshRoom?.updatedAt) {
        await showErrorAlert(
          "Không thể cập nhật trạng thái phòng",
          "Không tìm thấy phiên bản dữ liệu mới nhất của phòng. Vui lòng tải lại trang.",
        );
        return;
      }
      const freshStatus = (freshRoom.status ?? "").toUpperCase();
      if (targetStatus === "AVAILABLE" && freshStatus === "PROCESSING") {
        if (!canConfirmRoomReady) return;
        await staffRoomsRepository.markRoomReady(hotelId, freshRoom.id, freshRoom.updatedAt);
      } else {
        if (!canManageRoomStatus) return;
        await staffRoomsRepository.updateRoomStatus(hotelId, freshRoom.id, {
          status: targetStatus,
          expectedUpdatedAt: freshRoom.updatedAt,
        });
      }
      publishHotelRoomChange(hotelId);
      await Promise.all([
        invalidateHotelRealtimeQueries(queryClient, hotelId),
        closedFolioRoomQuery.refetch(),
      ]);
      await showSuccessAlert(
        "Đã cập nhật trạng thái",
        `${roomLabel} · ${statusLabels[targetStatus]}`,
      );
    } catch (error) {
      await showErrorAlert(
        "Không thể cập nhật trạng thái phòng",
        formatFriendlyHotelOpsError(error),
      );
    } finally {
      setUpdatingClosedRoomStatus(false);
    }
  }
  const activeItems = useMemo(
    () => isDetailLoaded ? detailQuery.data?.items ?? [] : [],
    [detailQuery.data?.items, isDetailLoaded],
  );
  const itemsPageCount = Math.max(1, Math.ceil(activeItems.length / 25));
  const currentItemsPage = Math.min(itemsPage, itemsPageCount);
  const visibleItems = activeItems.slice((currentItemsPage - 1) * 25, currentItemsPage * 25);

  const currency = activeSummary?.currency ?? selectedFolio?.currency ?? "VND";
  const hasPostedRoomCharge = useMemo(() => {
    return activeItems.some(
      (item) => item.itemType === "ROOM_CHARGE" && !isFolioItemVoided(item),
    );
  }, [activeItems]);

  const estimatedRoomChargeData = useMemo(() => {
    if (activeSummary?.estimatedRoomCharge) {

      return {
        nights: Number(activeSummary.estimatedRoomCharge.nights || 1),
        nightlyRate: toNumber(activeSummary.estimatedRoomCharge.nightlyRate),
        subtotal: toNumber(activeSummary.estimatedRoomCharge.subtotal),
      };
    }
    if (selectedFolio?.estimatedRoomCharge) {
      return {
        nights: Number(selectedFolio.estimatedRoomCharge.nights || 1),
        nightlyRate: toNumber(selectedFolio.estimatedRoomCharge.nightlyRate),
        subtotal: toNumber(selectedFolio.estimatedRoomCharge.subtotal),
      };
    }
    return null;
  }, [activeSummary, selectedFolio]);

  const roomChargeTotal = useMemo(() => {
    const fromItems = activeItems
      .filter(
        (item) => item.itemType === "ROOM_CHARGE" && !isFolioItemVoided(item),
      )
      .reduce((sum, item) => sum + toNumber(item.totalSnapshot), 0);
    if (fromItems > 0) return fromItems;
    if (selectedFolio?.status === "OPEN" && estimatedRoomChargeData) {
      return estimatedRoomChargeData.subtotal;
    }
    return 0;
  }, [activeItems, selectedFolio, estimatedRoomChargeData]);

  const roomRateComparison =
    activeSummary?.roomRateComparison ?? selectedFolio?.roomRateComparison ?? null;
  const roomRateDifference = toNumber(roomRateComparison?.totalDifference ?? 0);

  const reconciledServiceTotal = useMemo(() => {
    const requests = activeSummary?.activeServiceRequests ?? [];
    return requests.reduce((sum, req) => {
      const choice = reconciliations[req.id];
      if (choice?.action === "provided") {
        return sum + toNumber(req.unitPrice) * Number(req.quantity || 1);
      }
      return sum;
    }, 0);
  }, [activeSummary?.activeServiceRequests, reconciliations]);

  const hotelServiceChargeTotal = useMemo(() => {
    const fromPostedItems = activeItems
      .filter(
        (item) =>
          item.itemType === "SERVICE" &&
          !isFolioItemVoided(item) &&
          item.serviceSource !== "EXTERNAL",
      )
      .reduce((sum, item) => sum + toNumber(item.totalSnapshot), 0);
    return fromPostedItems + reconciledServiceTotal;
  }, [activeItems, reconciledServiceTotal]);

  const externalServiceCollectionTotal = useMemo(() => {
    return activeItems
      .filter(
        (item) =>
          item.itemType === "SERVICE" &&
          !isFolioItemVoided(item) &&
          item.serviceSource === "EXTERNAL",
      )
      .reduce((sum, item) => sum + toNumber(item.totalSnapshot), 0);
  }, [activeItems]);

  const manualChargeTotal = useMemo(() => {
    return activeItems
      .filter(
        (item) =>
          (item.itemType === "MANUAL_CHARGE" || item.itemType === "ADJUSTMENT") &&
          !isFolioItemVoided(item),
      )
      .reduce((sum, item) => sum + toNumber(item.totalSnapshot), 0);
  }, [activeItems]);

  const subtotal = useMemo(() => {
    const fromSummary = toNumber(activeSummary?.subtotal ?? 0) + reconciledServiceTotal;
    const itemTotal =
      roomChargeTotal +
      hotelServiceChargeTotal +
      externalServiceCollectionTotal +
      manualChargeTotal;
    return Math.max(fromSummary, itemTotal);
  }, [
    activeSummary,
    reconciledServiceTotal,
    roomChargeTotal,
    hotelServiceChargeTotal,
    externalServiceCollectionTotal,
    manualChargeTotal,
  ]);

  const tax = toNumber(activeSummary?.tax ?? 0);

  const existingDiscountTotal = useMemo(() => {
    const fromItems = activeItems
      .filter(
        (item) => item.itemType === "DISCOUNT" && !isFolioItemVoided(item),
      )
      .reduce((sum, item) => {
        const amt = toNumber(item.totalSnapshot || item.discountAmountSnapshot);
        return sum + Math.abs(amt);
      }, 0);
    if (fromItems > 0) return fromItems;
    return Math.abs(toNumber(activeSummary?.discount ?? 0));
  }, [activeItems, activeSummary]);

  const currentInvoice = useMemo(() => {
    return (
      (activeSummary as { invoice?: FolioSummary["invoice"] } | null)?.invoice ??
      (selectedFolio as { invoice?: FolioSummary["invoice"] } | null)?.invoice ??
      null
    );
  }, [activeSummary, selectedFolio]);

  const estimatedDepositAmount = useMemo(() => {
    return Math.max(
      0,
      toNumber(
        activeSummary?.estimatedDepositAmount ??
          selectedFolio?.estimatedDepositAmount ??
          0,
      ),
    );
  }, [activeSummary, selectedFolio]);

  const alreadyPaidAmount = useMemo(() => {
    const invoicePaid = toNumber(currentInvoice?.paidAmount ?? 0);
    return currentInvoice
      ? Math.max(invoicePaid, estimatedDepositAmount)
      : estimatedDepositAmount;
  }, [currentInvoice, estimatedDepositAmount]);

  const isClosedFolio = selectedFolio?.status === "CLOSED";
  const discountParsed = parseAmountOrPercentage(discountInput, subtotal);
  const surchargeParsed = parseAmountOrPercentage(surchargeInput, subtotal);

  const discountVal = Math.max(0, discountParsed.amount);
  const surchargeVal = Math.max(0, surchargeParsed.amount);

  const grossTotal = useMemo(() => {
    return Math.max(0, subtotal + tax - existingDiscountTotal + surchargeVal - discountVal);
  }, [subtotal, tax, existingDiscountTotal, surchargeVal, discountVal]);

  const computedTotal = (() => {
    if (isClosedFolio) {
      const closedTotal = toNumber(
        activeSummary?.total ?? selectedFolio?.total ?? selectedFolio?.totalAmount,
      );
      if (closedTotal > 0 || (activeSummary && activeSummary.total !== undefined)) {
        return closedTotal;
      }
      return Math.max(0, subtotal + tax - existingDiscountTotal);
    }
    return Math.max(0, grossTotal - alreadyPaidAmount);
  })();

  const effectiveIsGuestUnpaid = !isClosedFolio && isGuestUnpaid && computedTotal > 0;
  const unpaidPaidRaw = Number(unpaidPaidInput.replace(/\D/g, ""));
  const unpaidPaidNow =
    effectiveIsGuestUnpaid && Number.isFinite(unpaidPaidRaw) && unpaidPaidRaw > 0
      ? Math.round(unpaidPaidRaw * 100) / 100
      : 0;
  const unpaidDebtAmount = Math.max(
    0,
    Math.round((computedTotal - unpaidPaidNow) * 100) / 100,
  );

  const refundDue = useMemo(() => {
    if (isClosedFolio) return 0;
    return Math.max(0, alreadyPaidAmount - grossTotal);
  }, [isClosedFolio, alreadyPaidAmount, grossTotal]);

  const isRefundToGuest =
    !isClosedFolio && computedTotal === 0 && (refundOverride ?? refundDue > 0);
  const effectiveRefundAmount =
    refundAmountInput !== undefined
      ? toNumber(refundAmountInput)
      : refundDue;

  // Prefer server quotes, including zero, over immutable agreed-rate fallback.
  const getFolioRoomCharge = useCallback((f: FolioListItem): number => {
    if (f.postedRoomCharge !== undefined && f.postedRoomCharge !== null) {
      return toNumber(f.postedRoomCharge);
    }
    if (f.estimatedRoomCharge?.subtotal != null) {
      return toNumber(f.estimatedRoomCharge.subtotal);
    }
    const agreedRate =
      f.stay?.nightlyRateSnapshot ??
        f.stay?.baseNightlyRateSnapshot ??
        f.stay?.reservation?.nightlyRateSnapshot ??
        f.stay?.reservation?.baseNightlyRateSnapshot;

    const checkIn =
      f.stay?.checkedInAt ??
      f.stay?.plannedCheckInAt ??
      f.openedAt ??
      f.createdAt;
    const checkOut = f.stay?.checkedOutAt ?? f.stay?.plannedCheckOutAt;
    let nights = Number(f.estimatedRoomCharge?.nights ?? 0);
    if (nights <= 0 && checkIn && checkOut) {
      const ms = new Date(checkOut).getTime() - new Date(checkIn).getTime();
      nights = Math.max(1, Math.round(ms / (1000 * 60 * 60 * 24)));
    }
    if (nights <= 0) nights = 1;

    return agreedRate != null ? toNumber(agreedRate) * nights : 0;
  }, []);

  const getFolioTotalAmount = useCallback((f: FolioListItem): number => {
    const total = f.total ?? f.totalAmount;
    return total != null ? toNumber(total) : getFolioRoomCharge(f);
  }, [getFolioRoomCharge]);

  const selectedGroupFolios = useMemo(
    () => (groupQuery.data ?? []).filter((folio) => selectedGroupFolioIds.has(folio.id)),
    [groupQuery.data, selectedGroupFolioIds],
  );

  const toggleGroupFolio = useCallback((id: string) => {
    setSelectedGroupFolioIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const clearGroupSelection = useCallback(() => {
    setSelectedGroupFolioIds(new Set());
  }, []);

  const billingGroups = useMemo(() => {
    const groups = new Map<
      string,
      { id: string; groupCode: string; leadGuestName: string; statusRank: number }
    >();
    for (const folio of folios) {
      const reservation = folio.stay?.reservation;
      const groupCode = reservation?.group?.groupCode ?? reservation?.groupCode;
      if (!groupCode) continue;
      const key = reservation?.groupId ? `id:${reservation.groupId}` : `code:${groupCode}`;
      const rank = getFolioStatusSortRank(folio.status);
      const existing = groups.get(key);
      if (!existing) {
        groups.set(key, {
          id: key,
          groupCode,
          leadGuestName: reservation?.group?.leadGuestName ?? displayGuest(folio),
          statusRank: rank,
        });
      } else if (rank < existing.statusRank) {
        existing.statusRank = rank;
      }
    }
    return [...groups.values()]
      .sort((a, b) => a.statusRank - b.statusRank)
      .map(({ id, groupCode, leadGuestName }) => ({ id, groupCode, leadGuestName }));
  }, [folios]);

  const activeGroup = useMemo((): BillingGroup | null => {
    if (!selectedGroupId || !groupQuery.data?.length) return null;
    const rows = sortFoliosOpenFirst(groupQuery.data);
    const first = rows[0];
    const reservation = first.stay?.reservation;
    const roomChargeTotal = rows.reduce((sum, folio) => sum + getFolioRoomCharge(folio), 0);
    const totalAmount = rows.reduce((sum, folio) => sum + getFolioTotalAmount(folio), 0);

    return {
      id: selectedGroupId,
      groupCode: reservation?.group?.groupCode ?? reservation?.groupCode ?? queryGroupCode,
      leadGuestName: reservation?.group?.leadGuestName ?? displayGuest(first),
      folioIds: rows.map((folio) => folio.id),
      folios: rows,
      roomChargeTotal,
      totalAmount,
      serviceTotal: Math.max(0, totalAmount - roomChargeTotal),
      roomCount: rows.length,
      pendingCount: rows.filter((folio) => folio.status === "CHECKOUT_PENDING").length,
      openCount: rows.filter((folio) => folio.status === "OPEN").length,
      closedCount: rows.filter((folio) => folio.status === "CLOSED").length,
      currency: first.currency ?? "VND",
    };
  }, [selectedGroupId, groupQuery.data, queryGroupCode, getFolioRoomCharge, getFolioTotalAmount]);

  const selectGroup = useCallback((group: { id: string }) => {
    setSelectedGroupId(group.id);
    setCheckoutMode("GROUP");
    setSelectedGroupFolioIds(new Set());
    setGroupTableSearch("");
  }, []);

  const selectSoloFolio = useCallback((folio: FolioListItem) => {
    setSelectedFolioId(folio.id);
    setSelectedSingleFolio(folio);
    setCheckoutMode("SINGLE");
    setSelectedGroupId(null);
  }, []);

  const selectAllActiveGroupFolios = useCallback(() => {
    setSelectedGroupFolioIds(new Set((activeGroup?.folios ?? [])
      .filter(canSettleGroupFolio)
      .map((folio) => folio.id)));
  }, [activeGroup]);

  // Danh sách các phòng thuộc đoàn đang được lọc tìm kiếm trong bảng đoàn (Cột 2)
  const filteredGroupRooms = useMemo(() => {
    if (!activeGroup) return [];
    return activeGroup.folios.filter((folio) => {
      const rNum = (folio.room?.roomNumber ?? "").toLowerCase();
      const gName = (folio.stay?.guestDisplayName ?? folio.stay?.guestNameSnapshot ?? "").toLowerCase();
      const fCode = (folio.folioNumber ?? folio.id).toLowerCase();
      const q = groupTableSearch.trim().toLowerCase();
      const matchesSearch = !q || rNum.includes(q) || gName.includes(q) || fCode.includes(q);

      const matchesStatus =
        groupTableStatusFilter === "ALL" ||
        (groupTableStatusFilter === "PENDING" && folio.status === "CHECKOUT_PENDING") ||
        (groupTableStatusFilter === "OPEN" && folio.status === "OPEN") ||
        (groupTableStatusFilter === "CLOSED" && folio.status === "CLOSED");

      return matchesSearch && matchesStatus;
    });
  }, [activeGroup, groupTableSearch, groupTableStatusFilter]);

  const previewFolioItem = useMemo(() => {
    if (!previewFolioId) return null;
    return folios.find((f) => f.id === previewFolioId) ?? null;
  }, [previewFolioId, folios]);

  const previewFolioMetrics = useMemo(() => {
    if (!previewFolioItem) return { roomCharge: 0, serviceCharge: 0, total: 0, nights: 1 };

    const roomItems = previewFolioItems.filter(
      (it) => it.itemType === "ROOM_CHARGE" && !isFolioItemVoided(it),
    );
    const serviceItems = previewFolioItems.filter(
      (it) => (it.itemType === "SERVICE" || it.itemType === "MANUAL_CHARGE") && !isFolioItemVoided(it),
    );

    let roomCharge = 0;
    let nights = 1;
    if (roomItems.length > 0) {
      roomCharge = roomItems.reduce((sum, it) => sum + toNumber(it.totalSnapshot), 0);
      nights = roomItems.reduce((sum, it) => sum + Number(it.quantity || 1), 0);
    } else if (previewFolioSummary?.estimatedRoomCharge?.subtotal) {
      roomCharge = toNumber(previewFolioSummary.estimatedRoomCharge.subtotal);
      nights = Number(previewFolioSummary.estimatedRoomCharge.nights || 1);
    } else {
      roomCharge = getFolioRoomCharge(previewFolioItem);
      const estNights = Number(previewFolioItem.estimatedRoomCharge?.nights ?? 0);
      nights = estNights > 0 ? estNights : 1;
    }

    const serviceCharge = serviceItems.reduce((sum, it) => sum + toNumber(it.totalSnapshot), 0);
    const total = previewFolioItems.length > 0
      ? previewFolioItems.filter((it) => !isFolioItemVoided(it)).reduce((sum, it) => sum + toNumber(it.totalSnapshot), 0)
      : getFolioTotalAmount(previewFolioItem);

    return {
      roomCharge,
      serviceCharge,
      total: Math.max(total, roomCharge + serviceCharge),
      nights: Math.max(1, nights),
    };
  }, [previewFolioItem, previewFolioItems, previewFolioSummary, getFolioRoomCharge, getFolioTotalAmount]);

  const groupRoomChargeTotal = useMemo(() => {
    return selectedGroupFolios.reduce((sum, f) => sum + getFolioRoomCharge(f), 0);
  }, [selectedGroupFolios, getFolioRoomCharge]);

  const groupServiceTotal = useMemo(() => {
    return selectedGroupFolios.reduce((sum, f) => {
      const roomTotal = getFolioTotalAmount(f);
      const roomCharge = getFolioRoomCharge(f);
      return sum + Math.max(0, roomTotal - roomCharge);
    }, 0);
  }, [selectedGroupFolios, getFolioTotalAmount, getFolioRoomCharge]);

  const groupSubtotal = useMemo(() => {
    return groupRoomChargeTotal + groupServiceTotal;
  }, [groupRoomChargeTotal, groupServiceTotal]);

  const groupDiscountParsed = parseAmountOrPercentage(groupDiscountInput, groupSubtotal);
  const groupSurchargeParsed = parseAmountOrPercentage(groupSurchargeInput, groupSubtotal);
  const groupDiscountVal = Math.max(0, groupDiscountParsed.amount);
  const groupSurchargeVal = Math.max(0, groupSurchargeParsed.amount);

  const computedGroupTotal = useMemo(() => {
    return Math.max(0, groupSubtotal + groupSurchargeVal - groupDiscountVal);
  }, [groupSubtotal, groupSurchargeVal, groupDiscountVal]);

  async function refreshActiveFolio() {
    if (selectedFolioId) await detailQuery.refetch();
  }

  async function issueInvoiceAndCollect() {
    if (!selectedFolioId || !selectedFolio || !canManage || saving || !isDetailLoaded || !activeSummary || isClosedFolio) return;
    const activeRequests = activeSummary?.activeServiceRequests ?? [];
    const unresolved = activeRequests.find((request) => {
      const choice = reconciliations[request.id];
      return !choice?.action;
    });
    if (unresolved) {
      setCheckoutError(
        `Vui lòng xác nhận xử lý dịch vụ “${unresolved.name}” trước khi xuất hóa đơn.`,
      );
      return;
    }

    const discountCheck = parseAmountOrPercentage(discountInput, subtotal);
    if (
      discountCheck.amount > 0 &&
      subtotal + tax - existingDiscountTotal + surchargeVal - discountCheck.amount < 0
    ) {
      setCheckoutError("Số tiền giảm giá không được làm tổng tiền trở thành số âm.");
      return;
    }

    setCheckoutError("");
    const isZeroBalance = computedTotal <= 0;
    const unpaidMode = computedTotal > 0 && effectiveIsGuestUnpaid;
    const refundMode = !unpaidMode && isRefundToGuest;
    const stayId = activeSummary?.stayId ?? selectedFolio.stayId ?? selectedFolio.stay?.id;

    if (unpaidMode && !stayId) {
      const msg = "Không tìm thấy lượt lưu trú để chuyển công nợ.";
      setCheckoutError(msg);
      await showWarningAlert("Thiếu thông tin lưu trú", msg);
      return;
    }

    if (unpaidMode && unpaidPaidNow >= computedTotal) {
      const msg =
        "Số tiền khách đã trả bằng hoặc lớn hơn tổng phải thu. Vui lòng bỏ chọn ghi nhận công nợ và thu tiền như bình thường.";
      setCheckoutError(msg);
      await showWarningAlert("Khách đã trả đủ", msg);
      return;
    }

    if (refundMode && (!Number.isFinite(effectiveRefundAmount) || effectiveRefundAmount <= 0)) {
      const msg = "Vui lòng nhập số tiền trả lại khách lớn hơn 0.";
      setCheckoutError(msg);
      await showWarningAlert("Kiểm tra số tiền trả lại", msg);
      return;
    }

    const refundSplitCheck = refundMode
      ? resolvePaymentSplit(refundSplit, effectiveRefundAmount, currency)
      : null;
    if (refundSplitCheck && !refundSplitCheck.ok) {
      setCheckoutError(refundSplitCheck.error);
      await showWarningAlert("Kiểm tra phân bổ hoàn tiền", refundSplitCheck.error);
      return;
    }

    const splitCheck =
      !unpaidMode && !refundMode && !isZeroBalance
        ? resolvePaymentSplit(paymentSplit, computedTotal, currency)
        : null;
    if (splitCheck && !splitCheck.ok) {
      setCheckoutError(splitCheck.error);
      await showWarningAlert("Kiểm tra phân bổ thanh toán", splitCheck.error);
      return;
    }

    const confirmation = await showConfirmDialog({
      icon: "question",
      title: unpaidMode
        ? "Xác nhận ghi nhận công nợ & Trả phòng"
        : refundMode
          ? "Xác nhận trả lại khách & Trả phòng"
          : isZeroBalance
            ? "Xác nhận trả phòng"
            : "Xác nhận thanh toán & Trả phòng",
      details: [
        { label: "Phòng", value: displayRoom(selectedFolio) },
        { label: "Khách lưu trú", value: displayGuest(selectedFolio) },
        { label: "Tiền phòng", value: formatMoney(roomChargeTotal, currency) },
        ...(hotelServiceChargeTotal > 0
          ? [{ label: "Dịch vụ khách sạn", value: formatMoney(hotelServiceChargeTotal, currency) }]
          : []),
        ...(externalServiceCollectionTotal > 0
          ? [{ label: "Thu hộ đối tác", value: formatMoney(externalServiceCollectionTotal, currency) }]
          : []),
        ...(manualChargeTotal > 0
          ? [{ label: "Phụ thu đã thêm", value: `+${formatMoney(manualChargeTotal, currency)}` }]
          : []),
        ...(existingDiscountTotal > 0
          ? [{ label: "Giảm giá đã áp dụng", value: `-${formatMoney(existingDiscountTotal, currency)}` }]
          : []),
        ...(surchargeParsed.amount > 0
          ? [{
              label: `Phụ thu (${surchargeNote || "Phụ thu"})`,
              value: `+${formatMoney(surchargeParsed.amount, currency)}`,
            }]
          : []),
        ...(discountParsed.amount > 0
          ? [{
              label: `Giảm giá (${discountNote || "Giảm giá"})`,
              value: `-${formatMoney(discountParsed.amount, currency)}`,
            }]
          : []),
        ...(alreadyPaidAmount > 0
          ? [{ label: "Đã đặt cọc / Đã trả", value: `-${formatMoney(alreadyPaidAmount, currency)}` }]
          : []),
        ...(unpaidMode
          ? [
              ...(unpaidPaidNow > 0
                ? [
                    {
                      label: `Khách đã trả (${unpaidPaidMethod === "BANK_TRANSFER" ? "Chuyển khoản" : "Tiền mặt"})`,
                      value: formatMoney(unpaidPaidNow, currency),
                    },
                  ]
                : []),
              {
                label: "Ghi nhận công nợ",
                value: formatMoney(unpaidDebtAmount, currency),
              },
              {
                label: "Lý do công nợ",
                value: unpaidNote.trim() || "Khách chưa trả tiền khi trả phòng",
              },
            ]
          : refundMode
            ? [
                { label: "Khách sạn trả lại", value: formatMoney(effectiveRefundAmount, currency) },
                ...(refundSplitCheck && refundSplitCheck.ok
                  ? [{ label: "Phương thức trả lại", value: refundSplitCheck.summaryLabel }]
                  : []),
              ]
            : [
                { label: "Tổng thanh toán", value: formatMoney(computedTotal, currency) },
                ...(splitCheck && splitCheck.ok
                  ? [{ label: "Phương thức thanh toán", value: splitCheck.summaryLabel }]
                  : []),
              ]),
      ],
      text: unpaidMode
        ? "Số tiền chưa thanh toán sẽ được chuyển sang Công nợ phải thu và phòng chuyển sang trạng thái chờ dọn."
        : refundMode
          ? "Hệ thống sẽ ghi nhận hoàn tiền cho khách và chuyển phòng sang trạng thái chờ dọn."
          : isZeroBalance
            ? "Không còn số dư phải thu. Phòng sẽ chuyển sang trạng thái chờ dọn dẹp."
            : undefined,
      confirmText: unpaidMode
        ? "Xác nhận công nợ"
        : refundMode
          ? "Xác nhận trả lại"
          : isZeroBalance
            ? "Trả phòng"
            : "Thanh toán ngay",
      cancelText: "Hủy bỏ",
    });
    if (!confirmation.isConfirmed) return;

    setSaving(true);
    try {
      const adjustments: Array<{
        clientRequestId: string;
        itemType: "MANUAL_CHARGE" | "DISCOUNT";
        name: string;
        description?: string;
        amount: number;
        quantity?: number;
        reportCategory?: "ROOM" | "OTHER";
      }> = [];

      const surchargeParsed = parseAmountOrPercentage(surchargeInput, subtotal);
      if (surchargeParsed.amount > 0) {
        const noteText = surchargeNote.trim();
        const defaultName = surchargeParsed.isPercentage
          ? `Phụ thu ${surchargeParsed.percentage}%`
          : "Phụ thu thủ công";
        const name = noteText ? `Phụ thu: ${noteText}` : defaultName;
        const description = surchargeParsed.isPercentage
          ? `Quy đổi ${surchargeParsed.percentage}% từ Tạm tính (${formatMoney(subtotal, currency)})`
          : noteText || undefined;

        const surchargeKey = `${selectedFolioId}:surcharge:${surchargeParsed.amount}:${surchargeReportCategory}:${noteText}`;
        if (!checkoutAttemptIdsRef.current[surchargeKey]) {
          checkoutAttemptIdsRef.current[surchargeKey] = generateFallbackAttemptId("surcharge");
        }
        adjustments.push({
          clientRequestId: checkoutAttemptIdsRef.current[surchargeKey],
          itemType: "MANUAL_CHARGE",
          name,
          description,
          amount: surchargeParsed.amount,
          quantity: 1,
          reportCategory: surchargeReportCategory,
        });
      }

      const discountParsed = parseAmountOrPercentage(discountInput, subtotal);
      if (discountParsed.amount > 0) {
        const noteText = discountNote.trim();
        const defaultName = discountParsed.isPercentage
          ? `Giảm giá ${discountParsed.percentage}%`
          : "Giảm giá";
        const name = noteText ? `Giảm giá: ${noteText}` : defaultName;
        const description = discountParsed.isPercentage
          ? `Quy đổi ${discountParsed.percentage}% từ Tạm tính (${formatMoney(subtotal, currency)})`
          : noteText || undefined;

        const discountKey = `${selectedFolioId}:discount:${discountParsed.amount}:${discountReportCategory}:${noteText}`;
        if (!checkoutAttemptIdsRef.current[discountKey]) {
          checkoutAttemptIdsRef.current[discountKey] = generateFallbackAttemptId("discount");
        }
        adjustments.push({
          clientRequestId: checkoutAttemptIdsRef.current[discountKey],
          itemType: "DISCOUNT",
          name,
          description,
          amount: discountParsed.amount,
          quantity: 1,
          reportCategory: discountReportCategory,
        });
      }

      const invoiceResponse = await requestInternalApiEnvelope<Invoice>(
        `${apiBase}/folios/${encodeURIComponent(selectedFolioId)}/invoice`,
        {
          method: "POST",
          body: {
            reconciliations: activeRequests.map((request) => ({
              requestId: request.id,
              action: reconciliations[request.id].action,
            })),
            adjustments: adjustments.length > 0 ? adjustments : undefined,
            ...(unpaidMode ? { forReceivable: true } : {}),
          },
        },
      );
      const invoice = invoiceResponse.data;
      setDiscountInput("");
      setSurchargeInput("");
      setDiscountNote("");
      setSurchargeNote("");
      checkoutAttemptIdsRef.current = {};

      const invoiceBalance = toNumber(invoice.balanceAmount ?? invoice.totalAmount);
      if (unpaidMode && stayId) {
        const paidNow = unpaidPaidNow;
        const paidLabel = unpaidPaidMethod === "BANK_TRANSFER" ? "chuyển khoản" : "tiền mặt";
        const baseNote = unpaidNote.trim() || "Khách chưa trả tiền khi trả phòng";

        if (paidNow > 0) {
          unpaidPaymentAttemptRef.current ??= generateFallbackAttemptId("unpaid-partial");
          await requestInternalApiEnvelope(
            `${apiBase}/invoices/${encodeURIComponent(invoice.id)}/manual-payment`,
            {
              method: "POST",
              body: {
                method: unpaidPaidMethod,
                amount: paidNow,
                note: `Khách trả trước ${formatMoney(paidNow, currency)} khi trả phòng (phần còn lại ghi công nợ)`,
                clientRequestId: unpaidPaymentAttemptRef.current,
              },
            },
          );
        }

        const remainingDebt = Math.max(
          0,
          Math.round(((invoiceBalance > 0 ? invoiceBalance : computedTotal) - paidNow) * 100) / 100,
        );
        const debtAmount = remainingDebt > 0 ? remainingDebt : unpaidDebtAmount;

        await requestInternalApiEnvelope(
          `${apiBase}/stays/${encodeURIComponent(stayId)}/transfer-to-receivable`,
          {
            method: "POST",
            body: {
              debtorName:
                selectedFolio.stay?.guestDisplayName ||
                selectedFolio.stay?.guestNameSnapshot ||
                "Khách lưu trú",
              debtorType: "GUEST",
              amount: debtAmount,
              notes:
                paidNow > 0
                  ? `${baseNote} · Khách đã trả ${formatMoney(paidNow, currency)} (${paidLabel})`
                  : baseNote,
            },
          },
        );
        checkoutPaymentAttemptRef.current = null;
        unpaidPaymentAttemptRef.current = null;
        checkoutAttemptIdsRef.current = {};
        setIsGuestUnpaid(false);
        setUnpaidPaidInput("");
        setUnpaidNote("");
        setChangeAmountInput("");
        publishHotelRoomChange(hotelId);
        const paidSummary =
          paidNow > 0
            ? ` Khách đã trả ${formatMoney(paidNow, currency)} (${paidLabel}).`
            : "";
        await showSuccessAlert(
          "Đã ghi nhận công nợ & Trả phòng",
          `Đã chuyển ${formatMoney(debtAmount, currency)} vào công nợ khách hàng.${paidSummary} Phòng đang chờ dọn.`,
        );
      } else if (refundMode) {
        if (invoiceBalance > 0) {
          throw new Error("Số dư hóa đơn chưa về 0 nên chưa thể hoàn tiền trả lại khách.");
        }
        const refundKey = `${selectedFolioId}:refund:${effectiveRefundAmount}`;
        if (!checkoutAttemptIdsRef.current[refundKey]) {
          checkoutAttemptIdsRef.current[refundKey] = generateFallbackAttemptId("refund");
        }
        const resolvedRefundMethod =
          refundSplitCheck && refundSplitCheck.ok && refundSplitCheck.method !== "OTHER"
            ? refundSplitCheck.method
            : "CASH";
        await requestInternalApiEnvelope(
          `${apiBase}/folios/${encodeURIComponent(selectedFolioId)}/refund`,
          {
            method: "POST",
            body: {
              amount: effectiveRefundAmount,
              method: resolvedRefundMethod,
              ...(refundSplitCheck && refundSplitCheck.ok && refundSplitCheck.splits
                ? { splits: refundSplitCheck.splits }
                : {}),
              note: refundNote.trim() || "Khách sạn trả lại tiền khi trả phòng",
              clientRequestId: checkoutAttemptIdsRef.current[refundKey],
            },
          },
        );
        checkoutPaymentAttemptRef.current = null;
        checkoutAttemptIdsRef.current = {};
        setRefundOverride(null);
        setRefundAmountInput(undefined);
        setRefundNote("");
        publishHotelRoomChange(hotelId);
        await showSuccessAlert(
          "Đã trả lại khách & Trả phòng",
          `Đã hoàn ${formatMoney(effectiveRefundAmount, currency)} cho khách. Phòng đang chờ dọn.`,
        );
      } else if (invoiceBalance > 0) {
        const appliedAmount = invoiceBalance;
        const previousAttempt = checkoutPaymentAttemptRef.current;
        const paymentAttempt =
          previousAttempt?.invoiceId === invoice.id &&
          previousAttempt.amount === appliedAmount
            ? previousAttempt
            : {
                invoiceId: invoice.id,
                amount: appliedAmount,
                clientRequestId: generateFallbackAttemptId("pay"),
              };
        checkoutPaymentAttemptRef.current = paymentAttempt;

        const singleAllocation =
          splitCheck && splitCheck.ok && splitCheck.isMixed
            ? allocateGroupPaymentForInvoice(appliedAmount, {
                cash: splitCheck.cashAmount,
                bank: splitCheck.bankTransferAmount,
              })
            : {
                method:
                  splitCheck && splitCheck.ok && splitCheck.method !== "OTHER"
                    ? splitCheck.method
                    : ("MANUAL" as const),
                amount: appliedAmount,
              };

        const rawChangeAmount = Number(changeAmountInput.replace(/\D/g, ""));
        const parsedChangeAmount =
          Number.isFinite(rawChangeAmount) && rawChangeAmount > 0
            ? Math.round(rawChangeAmount * 100) / 100
            : 0;

        const paymentResponse = await requestInternalApiEnvelope<{
          payment: Payment;
          invoice: InvoiceDetail;
          changeAmount?: number;
        }>(
          `${apiBase}/invoices/${encodeURIComponent(invoice.id)}/manual-payment`,
          {
            method: "POST",
            body: {
              method: singleAllocation.method,
              ...(parsedChangeAmount > 0 ? { changeAmount: parsedChangeAmount } : {}),
              ...(singleAllocation.splits ? { splits: singleAllocation.splits } : {}),
              note: "Thu tiền tại quầy lễ tân",
              amount: appliedAmount,
              clientRequestId: paymentAttempt.clientRequestId,
            },
          },
        );
        checkoutPaymentAttemptRef.current = null;
        checkoutAttemptIdsRef.current = {};
        setChangeAmountInput("");
        publishHotelRoomChange(hotelId);

        const resData = paymentResponse?.data;
        const updatedInvoice = resData?.invoice?.invoice ?? resData?.invoice ?? invoice;
        const remainingBalance = toNumber(
          updatedInvoice?.balanceAmount ?? Math.max(0, invoiceBalance - appliedAmount),
        );
        const changeAmount = resData?.changeAmount ?? 0;

        if (appliedAmount < invoiceBalance || remainingBalance > 0) {
          await showSuccessAlert(
            "Đã thu một phần",
            `Đã thu ${formatMoney(appliedAmount, currency)} · Còn lại ${formatMoney(remainingBalance, currency)}.`,
          );
        } else if (changeAmount > 0) {
          await showSuccessAlert(
            "Đã trả phòng",
            `Tiền thừa: ${formatMoney(changeAmount, currency)} · Phòng chờ dọn.`,
          );
        } else {
          await showSuccessAlert("Đã trả phòng", "Phòng đang chờ dọn.");
        }
      } else {
        const paymentKey = `${invoice.id}:zero-payment`;
        if (!checkoutAttemptIdsRef.current[paymentKey]) {
          checkoutAttemptIdsRef.current[paymentKey] = generateFallbackAttemptId("zero");
        }
        const clientRequestId = checkoutAttemptIdsRef.current[paymentKey];

        await requestInternalApiEnvelope(
          `${apiBase}/invoices/${encodeURIComponent(invoice.id)}/manual-payment`,
          {
            method: "POST",
            body: {
              method: "MANUAL",
              note: "Đóng checkout không còn số dư",
              clientRequestId,
            },
          },
        );
        checkoutAttemptIdsRef.current = {};
        publishHotelRoomChange(hotelId);
        await showSuccessAlert("Đã trả phòng", "Phòng đang chờ dọn.");
      }
      await invalidateHotelRealtimeQueries(queryClient, hotelId);
    } catch (error) {
      await showErrorAlert("Không thể hoàn tất trả phòng", error);
    } finally {
      await refreshActiveFolio();
      router.refresh();
      setSaving(false);
    }
  }

  async function issueGroupInvoicesAndCollect() {
    if (!activeGroup || groupQuery.isFetching || groupQuery.isError || selectedGroupFolios.length === 0 || !canManage || saving) return;

    if (groupDiscountVal > groupSubtotal + groupSurchargeVal) {
      await showWarningAlert(
        "Giảm giá vượt quá tổng tiền",
        "Số tiền giảm giá không được vượt quá tổng tạm tính của đoàn.",
      );
      return;
    }

    const foliosToSettle = selectedGroupFolios.filter(canSettleGroupFolio);
    if (foliosToSettle.length === 0) {
      await showWarningAlert(
        "Tất cả phòng đã đóng",
        "Tất cả các phòng được chọn đã hoàn tất thanh toán & đóng trước đó.",
      );
      return;
    }

    const groupSplitCheck =
      computedGroupTotal > 0
        ? resolvePaymentSplit(groupPaymentSplit, computedGroupTotal, currency)
        : null;
    if (groupSplitCheck && !groupSplitCheck.ok) {
      await showWarningAlert("Kiểm tra phân bổ thanh toán đoàn", groupSplitCheck.error);
      return;
    }

    const roomNames = foliosToSettle.map((f) => displayRoom(f)).join(", ");
    const confirm = await showConfirmDialog({
      icon: "question",
      title: `Thanh toán đoàn (${foliosToSettle.length} phòng)`,
      details: [
        { label: "Trưởng đoàn", value: activeGroup?.leadGuestName || "Khách đoàn" },
        { label: "Mã đoàn", value: activeGroup?.groupCode || "-" },
        { label: "Danh sách phòng", value: roomNames },
        { label: "Tiền phòng cả đoàn", value: formatMoney(groupRoomChargeTotal, currency) },
        ...(groupServiceTotal > 0
          ? [{ label: "Dịch vụ cả đoàn", value: formatMoney(groupServiceTotal, currency) }]
          : []),
        ...(groupSurchargeParsed.amount > 0
          ? [{
              label: `Phụ thu (${groupSurchargeNote || "Phụ thu đoàn"})`,
              value: `+${formatMoney(groupSurchargeParsed.amount, currency)}`,
            }]
          : []),
        ...(groupDiscountParsed.amount > 0
          ? [{
              label: `Giảm giá (${groupDiscountNote || "Giảm giá đoàn"})`,
              value: `-${formatMoney(groupDiscountParsed.amount, currency)}`,
            }]
          : []),
        { label: "Tổng thanh toán đoàn", value: formatMoney(computedGroupTotal, currency) },
        ...(groupSplitCheck && groupSplitCheck.ok
          ? [{ label: "Phương thức thanh toán", value: groupSplitCheck.summaryLabel }]
          : []),
      ],
      confirmText: `Thanh toán (${foliosToSettle.length} phòng)`,
      cancelText: "Hủy bỏ",
      reverseButtons: false,
    });

    if (!confirm.isConfirmed) return;

    setSaving(true);
    let successCount = 0;
    let failCount = 0;
    let firstInvoiceId: string | null = null;
    const errors: string[] = [];
    const groupSplitBudgets =
      groupSplitCheck && groupSplitCheck.ok && groupSplitCheck.isMixed
        ? { cash: groupSplitCheck.cashAmount, bank: groupSplitCheck.bankTransferAmount }
        : null;

    for (let i = 0; i < foliosToSettle.length; i++) {
      const folio = foliosToSettle[i];
      try {
        const adjustments: IssueInvoiceAdjustment[] = [];
        // Áp dụng phụ thu / giảm giá của cả đoàn vào folio chưa thanh toán đầu tiên
        if (i === 0) {
          if (groupSurchargeParsed.amount > 0) {
            adjustments.push({
              clientRequestId: generateFallbackAttemptId(`grp-sur-${folio.id}`),
              itemType: "MANUAL_CHARGE",
              name: groupSurchargeNote || "Phụ thu đoàn",
              description: groupSurchargeParsed.isPercentage
                ? `Phụ thu đoàn ${groupSurchargeParsed.percentage}%`
                : groupSurchargeNote || "Phụ thu cả đoàn",
              amount: groupSurchargeParsed.amount,
              quantity: 1,
            });
          }
          if (groupDiscountParsed.amount > 0) {
            adjustments.push({
              clientRequestId: generateFallbackAttemptId(`grp-disc-${folio.id}`),
              itemType: "DISCOUNT",
              name: groupDiscountNote || "Giảm giá đoàn",
              description: groupDiscountParsed.isPercentage
                ? `Giảm giá đoàn ${groupDiscountParsed.percentage}%`
                : groupDiscountNote || "Ưu đãi đoàn",
              amount: groupDiscountParsed.amount,
              quantity: 1,
            });
          }
        }

        const invRes = await requestInternalApiEnvelope<Invoice>(
          `${apiBase}/folios/${encodeURIComponent(folio.id)}/invoice`,
          {
            method: "POST",
            body: {
              adjustments: adjustments.length > 0 ? adjustments : undefined,
            },
          },
        );
        const invoice = invRes.data;
        if (!firstInvoiceId && invoice?.id) {
          firstInvoiceId = invoice.id;
        }
        const invoiceBalance = toNumber(invoice.balanceAmount ?? invoice.totalAmount);

        if (invoiceBalance > 0) {
          const folioAlloc = groupSplitBudgets
            ? allocateGroupPaymentForInvoice(invoiceBalance, groupSplitBudgets)
            : {
                method:
                  groupSplitCheck && groupSplitCheck.ok && groupSplitCheck.method !== "OTHER"
                    ? groupSplitCheck.method
                    : ("MANUAL" as const),
                amount: invoiceBalance,
              };
          await requestInternalApiEnvelope(
            `${apiBase}/invoices/${encodeURIComponent(invoice.id)}/manual-payment`,
            {
              method: "POST",
              body: {
                method: folioAlloc.method,
                ...(folioAlloc.splits ? { splits: folioAlloc.splits } : {}),
                note: `Thanh toán gộp đoàn (${foliosToSettle.length} phòng: ${roomNames})`,
                amount: invoiceBalance,
                clientRequestId: generateFallbackAttemptId(`grp-pay-${invoice.id}`),
              },
            },
          );
        } else {
          await requestInternalApiEnvelope(
            `${apiBase}/invoices/${encodeURIComponent(invoice.id)}/manual-payment`,
            {
              method: "POST",
              body: {
                method: "MANUAL",
                note: "Đóng checkout đoàn không còn số dư",
                clientRequestId: generateFallbackAttemptId(`grp-zero-${invoice.id}`),
              },
            },
          );
        }
        successCount++;
      } catch (err: unknown) {
        failCount++;
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`${displayRoom(folio)}: ${msg}`);
      }
    }

    if (successCount > 0) publishHotelRoomChange(hotelId);
    await refreshActiveFolio();
    router.refresh();
    setSaving(false);
    await invalidateHotelRealtimeQueries(queryClient, hotelId);

    if (failCount === 0) {
      if (firstInvoiceId) {
        const confirmResult = await showConfirmDialog({
          icon: "question",
          title: "Thanh toán đoàn thành công",
          details: [
            { label: "Đoàn khách", value: activeGroup?.leadGuestName || "Khách đoàn" },
            { label: "Số phòng hoàn tất", value: `${successCount} phòng` },
            { label: "Trạng thái", value: "Đã trả phòng & Chờ dọn dẹp" },
          ],
          text: "Bạn có muốn xem và in hóa đơn đoàn ngay bây giờ không?",
          confirmText: "Xem hóa đơn",
          cancelText: "Đóng",
          reverseButtons: false,
        });
        if (confirmResult.isConfirmed) {
          router.push(
            `${resolvedInvoiceBasePath}/${encodeURIComponent(firstInvoiceId)}`,
          );
          return;
        }
      } else {
        await showSuccessAlert(
          "Đã thanh toán đoàn",
          `${successCount} phòng đang chờ dọn.`,
        );
      }
      setSelectedGroupFolioIds(new Set());
    } else {
      const cleanErrors = errors.map((e) =>
        e
          .replace(/MISSING_AGREED_ROOM_RATE_SNAPSHOT/g, "Chưa có thông tin đơn giá phòng thỏa thuận")
          .replace(/FOLIO_NOT_OPEN_FOR_CHECKOUT/g, "Phòng đã đóng hoặc chưa sẵn sàng trả phòng")
          .replace(/ADJUSTMENT_CLIENT_REQUEST_ID_CONFLICT/g, "Xung đột thông tin phụ thu / giảm giá")
          .replace(/ROOM_CHECKOUT_STATUS_CONFLICT/g, "Trạng thái phòng đã thay đổi hoặc đã trả phòng")
          .replace(/DUPLICATE_CLIENT_REQUEST_ID_CONFLICT/g, "Yêu cầu thanh toán trùng lặp")
          .replace(/INVALID_PAYMENT_AMOUNT/g, "Số tiền thanh toán không hợp lệ")
          .replace(/INVOICE_ALREADY_PAID/g, "Hóa đơn đã được thanh toán trước đó")
          .replace(/COUNTER_PAYMENT_CONFLICT/g, "Xung đột giao dịch thanh toán tại quầy"),
      );
      await showWarningAlert(
        "Hoàn tất một phần",
        `Thành công ${successCount} phòng. ${failCount} phòng gặp sự cố:\n${cleanErrors.join("\n")}`,
      );
    }
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[312px_1fr] 2xl:grid-cols-[332px_1fr_340px] items-start">
      {/* CỘT 1: HÀNG ĐỢI FOLIO & CHỌN PHÒNG / ĐOÀN */}
      <aside className="xl:sticky xl:top-20 flex max-h-[calc(100vh-6.5rem)] flex-col min-h-0 overflow-hidden rounded-2xl border border-[var(--outline-variant)] bg-white shadow-[0_4px_20px_rgba(0,0,0,0.03)]">
        <div className="space-y-3 border-b border-[var(--outline-variant)] bg-[var(--surface-container-lowest,#fdfbf7)] px-2.5 py-3 shrink-0">
          <div className="flex items-center justify-between px-0.5">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--secondary)]">
                HÀNG ĐỢI THANH TOÁN
              </p>
              <h2 className="vs-display mt-0.5 text-lg font-black text-[var(--primary)] text-balance">
                {checkoutMode === "GROUP" ? "Danh sách đoàn" : "Danh sách phòng"}
              </h2>
            </div>
            {checkoutMode === "GROUP" ? (
              <span className="rounded-full bg-amber-100 border border-amber-300 px-2.5 py-0.5 text-xs font-black text-amber-900 whitespace-nowrap">
                {billingGroups.length} đoàn
              </span>
            ) : (
              <span className="rounded-full bg-emerald-100 border border-emerald-300 px-2.5 py-0.5 text-xs font-black text-emerald-900 whitespace-nowrap">
                {folios.length} phòng
              </span>
            )}
          </div>

          {/* Mode Switcher Toggle: Khách lẻ vs Theo đoàn */}
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--outline-variant)]/60 bg-[var(--surface-container-low,#f4efe6)] p-0.5 text-sm font-bold">
            <button
              type="button"
              onClick={() => {
                setCheckoutMode("SINGLE");
                if (folios.length > 0 && !selectedFolioId) {
                  setSelectedFolioId(folios[0].id);
                }
              }}
              className={`min-h-11 rounded-lg px-2 py-2.5 transition flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                checkoutMode === "SINGLE"
                  ? "bg-[var(--primary)] text-white shadow-xs font-black"
                  : "text-[var(--on-surface-variant)] hover:bg-white/60 hover:text-[var(--primary)]"
              }`}
            >
              <VsIcon name="person" className="text-base shrink-0" />
              <span>Khách lẻ</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCheckoutMode("GROUP");
                if (!selectedGroupId && billingGroups.length > 0) {
                  selectGroup(billingGroups[0]);
                }
              }}
              className={`min-h-11 rounded-lg px-2 py-2.5 transition flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                checkoutMode === "GROUP"
                  ? "bg-[var(--primary)] text-white shadow-xs font-black"
                  : "text-[var(--on-surface-variant)] hover:bg-white/60 hover:text-[var(--primary)]"
              }`}
            >
              <VsIcon name="groups" className="text-base shrink-0" />
              <span>Theo đoàn</span>
            </button>
          </div>

          <form
            className="flex"
            onSubmit={(event) => {
              event.preventDefault();
              if (searchDebounceRef.current) {
                clearTimeout(searchDebounceRef.current);
                searchDebounceRef.current = null;
              }
              const q = searchDraft.trim();
              updateList({ folioQuery: q || null, folioPage: null });
            }}
          >
            <input
              aria-label="Tìm hóa đơn lưu trú"
              name="folioQuery"
              type="search"
              value={searchDraft}
              onChange={(event) => handleSearchChange(event.target.value)}
              maxLength={120}
              placeholder="Số điện thoại, tên khách, mã đặt phòng"
              className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-base"
            />
          </form>

          {/* Filter Pills khi ở chế độ Phòng lẻ */}
          {checkoutMode === "SINGLE" ? (
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => setStatusFilter("ALL")}
                className={`rounded-lg px-2.5 py-1 text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                  statusFilter === "ALL"
                    ? "bg-primary text-on-primary shadow-xs"
                    : "bg-[var(--surface-container-low)] text-[var(--on-surface-variant)] hover:bg-gray-200"
                }`}
              >
                Tất cả
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter("CHECKOUT_PENDING")}
                className={`rounded-lg px-2.5 py-1 text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                  statusFilter === "CHECKOUT_PENDING"
                    ? "bg-amber-700 text-white shadow-xs"
                    : "bg-amber-50 text-amber-900 border border-amber-200/80 hover:bg-amber-100"
                }`}
              >
                Chờ trả phòng
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter("OPEN")}
                className={`rounded-lg px-2.5 py-1 text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                  statusFilter === "OPEN"
                    ? "bg-emerald-700 text-white shadow-xs"
                    : "bg-emerald-50 text-emerald-900 border border-emerald-200/80 hover:bg-emerald-100"
                }`}
              >
                Đang mở
              </button>
            </div>
          ) : null}
        </div>

        {/* List items - Viewport Scrollable */}
        <div
          ref={folioListViewportRef}
          onScroll={handleFolioListScroll}
          aria-busy={folioListQuery.isFetchingNextPage}
          className="flex-1 min-h-0 overflow-y-auto divide-y divide-[var(--outline-variant)]/40"
        >
          {checkoutMode === "GROUP" ? (
            <>
              {billingGroups.map((group) => (
                <button
                  key={group.id}
                  type="button"
                  aria-pressed={selectedGroupId === group.id}
                  onClick={() => selectGroup(group)}
                  className="w-full px-2.5 py-2.5 text-left text-base font-semibold hover:bg-amber-50 aria-pressed:bg-amber-100"
                >
                  {group.leadGuestName}
                  <span className="block text-sm font-normal text-slate-600">{group.groupCode}</span>
                </button>
              ))}

              {billingGroups.length === 0 ? (
                <div className="p-8 text-center text-xs text-[var(--on-surface-variant)]">
                  Không tìm thấy đoàn khách nào phù hợp.
                </div>
              ) : null}
            </>
          ) : (
            <>
              {folios.map((folio) => {
                const isSingleSelected = selectedFolioId === folio.id;
                const badge = getStatusBadge(folio.status);

                return (
                  <button
                    key={folio.id}
                    type="button"
                    onClick={() => selectSoloFolio(folio)}
                    className={`w-full px-2.5 py-3 text-left transition-all cursor-pointer ${
                      isSingleSelected
                        ? "bg-primary-fixed border-l-4 border-l-primary"
                        : "hover:bg-[var(--surface-container-low)]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="rounded-lg bg-[var(--primary)] px-2 py-0.5 text-xs font-black text-white shadow-xs">
                        {displayRoom(folio)}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-xs font-extrabold whitespace-nowrap ${badge.colorClass}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-extrabold text-sm text-[var(--primary)] truncate">
                            {displayGuest(folio)}
                          </p>
                          <BookingSourceBadge
                            bookingChannel={
                              folio.bookingChannel ??
                              folio.stay?.bookingChannel ??
                              folio.stay?.reservation?.bookingChannel
                            }
                          />
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-black text-[var(--primary)]">
                          {formatMoney(getFolioTotalAmount(folio), folio.currency ?? "VND")}
                        </p>
                      </div>
                    </div>
                  </button>
                );
              })}

              {folios.length === 0 ? (
                <div className="p-8 text-center text-xs text-[var(--on-surface-variant)]">
                  Không tìm thấy hóa đơn lưu trú phù hợp với bộ lọc.
                </div>
              ) : null}
            </>
          )}
        </div>
        {folioListQuery.isError ? (
          <div className="flex shrink-0 items-center justify-between gap-3 border-t border-rose-100 bg-rose-50 px-3 py-2 text-sm text-rose-800">
            <span>Không tải được thêm hóa đơn.</span>
            <button
              type="button"
              className="min-h-11 font-semibold underline"
              onClick={() => void folioListQuery.refetch()}
            >
              Thử lại
            </button>
          </div>
        ) : folioListQuery.isFetchingNextPage ? (
          <div className="shrink-0 border-t border-slate-100 px-3 py-2 text-center text-sm text-[var(--on-surface-variant)]" aria-live="polite">
            Đang tải thêm hóa đơn...
          </div>
        ) : folioListQuery.hasNextPage ? null : folios.length > 0 ? (
          <div className="shrink-0 border-t border-slate-100 px-3 py-2 text-center text-sm text-[var(--on-surface-variant)]">
            Đã hiển thị toàn bộ danh sách.
          </div>
        ) : null}
      </aside>

      {/* CỘT 2: CHI TIẾT FOLIO HOẶC BẢNG THANH TOÁN ĐOÀN */}
      <main className="xl:sticky xl:top-20 flex max-h-[calc(100vh-6.5rem)] flex-col min-h-0 overflow-hidden rounded-2xl border border-[var(--outline-variant)] bg-white shadow-[0_4px_20px_rgba(0,0,0,0.03)]">
        {checkoutMode === "GROUP" ? (
          <>
            {/* Header Đoàn gọn gàng */}
            <div className="flex items-center justify-between border-b border-[var(--outline-variant)] bg-[var(--surface-container-lowest,#fdfbf7)] px-4 py-2.5 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-600 text-white shadow-xs shrink-0">
                  <VsIcon name="groups" className="text-base" />
                </span>
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="vs-display text-sm sm:text-base font-extrabold text-[var(--primary)] truncate">
                    {activeGroup ? activeGroup.leadGuestName : "Thanh toán đoàn"}
                  </h2>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={selectAllActiveGroupFolios}
                  className="text-xs font-bold text-[var(--primary)] hover:bg-[var(--surface-container-low)] border border-[var(--outline-variant)] rounded-lg px-2.5 py-1 transition flex items-center gap-1 cursor-pointer"
                >
                  <VsIcon name="done_all" className="text-sm" />
                  <span>Chọn hết</span>
                </button>
                {selectedGroupFolioIds.size > 0 ? (
                  <button
                    type="button"
                    onClick={clearGroupSelection}
                    className="text-xs font-bold text-rose-700 hover:bg-rose-50 border border-rose-200 rounded-lg px-2 py-1 transition cursor-pointer"
                  >
                    Bỏ chọn
                  </button>
                ) : null}
              </div>
            </div>

            {/* Filter Bar */}
            <div className="px-3.5 py-1.5 border-b border-[var(--outline-variant)] bg-white flex items-center justify-between gap-2 shrink-0">
              <div className="relative flex-1 min-w-0">
                <VsIcon
                  name="search"
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-base text-[var(--outline)]"
                />
                <input
                  type="text"
                  value={groupTableSearch}
                  onChange={(e) => setGroupTableSearch(e.target.value)}
                  placeholder="Lọc số phòng..."
                  className="h-7.5 w-full rounded-lg border border-[var(--outline-variant)]/80 bg-[var(--surface-container-low,#f4efe6)] pl-7.5 pr-2.5 text-xs font-semibold outline-none ring-1 ring-transparent focus:ring-[var(--primary)]"
                />
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setGroupTableStatusFilter("ALL")}
                  className={`rounded-lg px-2.5 py-1 text-xs font-black transition cursor-pointer whitespace-nowrap ${
                    groupTableStatusFilter === "ALL"
                      ? "bg-primary text-on-primary shadow-xs"
                      : "bg-[var(--surface-container-low)] text-[var(--on-surface-variant)] hover:bg-gray-200"
                  }`}
                >
                  Tất cả ({activeGroup?.folios.length ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => setGroupTableStatusFilter("PENDING")}
                  className={`rounded-lg px-2.5 py-1 text-xs font-black transition cursor-pointer whitespace-nowrap ${
                    groupTableStatusFilter === "PENDING"
                      ? "bg-amber-700 text-white shadow-xs"
                      : "bg-amber-50 text-amber-900 border border-amber-200/80 hover:bg-amber-100"
                  }`}
                >
                  Chờ trả phòng ({activeGroup?.pendingCount ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => setGroupTableStatusFilter("OPEN")}
                  className={`rounded-lg px-2.5 py-1 text-xs font-black transition cursor-pointer whitespace-nowrap ${
                    groupTableStatusFilter === "OPEN"
                      ? "bg-emerald-700 text-white shadow-xs"
                      : "bg-emerald-50 text-emerald-900 border border-emerald-200/80 hover:bg-emerald-100"
                  }`}
                >
                  Đang mở ({activeGroup?.openCount ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => setGroupTableStatusFilter("CLOSED")}
                  className={`rounded-lg px-2.5 py-1 text-xs font-black transition cursor-pointer whitespace-nowrap ${
                    groupTableStatusFilter === "CLOSED"
                      ? "bg-slate-700 text-white shadow-xs"
                      : "bg-slate-100 text-slate-700 border border-slate-200/80 hover:bg-slate-200"
                  }`}
                >
                  Đã đóng ({activeGroup?.closedCount ?? 0})
                </button>
              </div>
            </div>

            {/* Bảng Dịch Vụ & Phòng Đoàn */}
            {groupQuery.isError ? (
              <div role="alert" className="p-4 text-sm">
                Không tải được hóa đơn của đoàn.
                <button type="button" className="ml-2 min-h-11 underline" onClick={() => void groupQuery.refetch()}>Thử lại</button>
              </div>
            ) : selectedGroupId && groupQuery.isFetching ? (
              <p role="status" className="p-4 text-sm">Đang tải hóa đơn của đoàn…</p>
            ) : !activeGroup || filteredGroupRooms.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-[var(--on-surface-variant)]">
                <VsIcon
                  name="checklist"
                  className="text-4xl text-[var(--outline)] mb-2"
                />
                <p className="text-sm font-bold text-[var(--primary)]">
                  Không tìm thấy phòng nào trong đoàn
                </p>
                <p className="text-xs mt-0.5 text-[var(--on-surface-variant)]">
                  {groupTableSearch ? "Thử xóa bộ lọc để xem toàn bộ danh sách phòng." : "Vui lòng chọn một đoàn từ danh sách bên trái."}
                </p>
              </div>
            ) : (
              <div className="flex-1 min-h-0 overflow-y-auto overflow-x-auto">
                <table className="w-full text-left text-sm border-collapse table-fixed min-w-[550px]">
                  <thead className="sticky top-0 z-10 border-b border-[var(--outline-variant)] bg-[var(--surface-container-low,#f4efe6)] text-xs font-black uppercase tracking-wider text-[var(--on-surface-variant)] shadow-xs">
                    <tr>
                      <th className="py-2 px-3 w-[8%] text-center whitespace-nowrap">
                        <input
                          type="checkbox"
                          disabled={filteredGroupRooms.length === 0 || filteredGroupRooms.every((f) => f.status === "CLOSED")}
                          checked={
                            filteredGroupRooms.filter(canSettleGroupFolio).length > 0 &&
                            filteredGroupRooms
                              .filter(canSettleGroupFolio)
                              .every((f) => selectedGroupFolioIds.has(f.id))
                          }
                          onChange={(e) => {
                            const openFolios = filteredGroupRooms.filter(canSettleGroupFolio);
                            if (e.target.checked) {
                              setSelectedGroupFolioIds((prev) => {
                                const next = new Set(prev);
                                openFolios.forEach((f) => next.add(f.id));
                                return next;
                              });
                            } else {
                              setSelectedGroupFolioIds((prev) => {
                                const next = new Set(prev);
                                openFolios.forEach((f) => next.delete(f.id));
                                return next;
                              });
                            }
                          }}
                          className="h-4 w-4 rounded border-gray-300 text-amber-600 focus:ring-amber-500 cursor-pointer disabled:opacity-40"
                        />
                      </th>
                      <th className="py-2 px-3 w-[22%] whitespace-nowrap">Phòng</th>
                      <th className="py-2 px-2.5 w-[22%] whitespace-nowrap">Khách</th>
                      <th className="py-2 px-2.5 w-[16%] whitespace-nowrap">Trạng thái</th>
                      <th className="py-2 px-3 text-right w-[20%] whitespace-nowrap">Thành tiền</th>
                      <th className="py-2 px-2 text-center w-[12%] whitespace-nowrap"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--outline-variant)]/50 text-sm">
                    {filteredGroupRooms.map((folio) => {
                      const isChecked = selectedGroupFolioIds.has(folio.id);
                      const isClosed = folio.status === "CLOSED";
                      const totalAmt = getFolioTotalAmount(folio);
                      const rCharge = getFolioRoomCharge(folio);
                      const svcCharge = Math.max(0, totalAmt - rCharge);
                      const badge = getStatusBadge(folio.status);
                      const guestName = displayGuest(folio);

                      return (
                        <tr
                          key={folio.id}
                          className={`transition ${
                            isChecked
                              ? "bg-amber-50/35 hover:bg-amber-50/50"
                              : isClosed
                                ? "bg-slate-50/60 hover:bg-slate-100/60"
                                : "hover:bg-amber-50/20"
                          }`}
                        >
                          <td className="py-2.5 px-3 text-center">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              disabled={!canSettleGroupFolio(folio)}
                              onChange={() => toggleGroupFolio(folio.id)}
                              className="h-4 w-4 rounded border-gray-300 text-amber-600 focus:ring-amber-500 cursor-pointer disabled:opacity-40"
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="rounded-lg bg-[var(--primary)] px-2 py-0.5 text-xs font-black text-white shadow-xs">
                              {displayRoom(folio)}
                            </span>
                          </td>
                          <td className="py-2.5 px-2.5">
                            <p className="font-semibold text-xs text-[var(--primary)] truncate">
                              {guestName}
                            </p>
                          </td>
                          <td className="py-2.5 px-2.5">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-extrabold whitespace-nowrap ${badge.colorClass}`}
                            >
                              {folio.status === "OPEN" ? (
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
                              ) : folio.status === "CHECKOUT_PENDING" ? (
                                <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse"></span>
                              ) : folio.status === "CLOSED" ? (
                                <span className="h-1.5 w-1.5 rounded-full bg-slate-400"></span>
                              ) : null}
                              <span>{badge.label}</span>
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-black text-xs text-[var(--primary)]">
                            <div>{formatMoney(totalAmt, folio.currency ?? "VND")}</div>
                          </td>
                          <td className="py-2.5 px-2 text-center">
                            <button
                              type="button"
                              onClick={() => setPreviewFolioId(folio.id)}
                              title="Xem chi tiết các khoản phí phòng"
                              className="inline-flex items-center justify-center gap-1 rounded-lg bg-white border border-[var(--outline-variant)] px-2.5 py-1 text-xs font-bold text-[var(--primary)] hover:bg-[var(--surface-container-low)] hover:border-amber-400 shadow-2xs transition cursor-pointer whitespace-nowrap"
                            >
                              <VsIcon name="visibility" className="text-xs" />
                              <span>Chi tiết</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="sticky bottom-0 bg-[var(--surface-container-low,#f4efe6)] border-t-2 border-[var(--outline-variant)] font-bold shadow-xs">
                    <tr>
                      <td colSpan={4} className="py-2 px-3 text-xs font-black text-[var(--primary)] uppercase">
                        Đã chọn ({selectedGroupFolios.length} phòng)
                      </td>
                      <td className="py-2 px-3 text-right font-black text-sm text-[var(--primary)]">
                        {formatMoney(groupSubtotal, currency)}
                      </td>
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </>
        ) : (
          <>
            {/* Header Chi Tiết Đơn Phòng */}
            <div className="flex flex-col gap-3 border-b border-[var(--outline-variant)] bg-[var(--surface-container-lowest,#fdfbf7)] p-4 sm:flex-row sm:items-center sm:justify-between shrink-0">
              <div className="flex items-center gap-3.5 min-w-0">
                {/* Custom Luxury VietSage "V" Crest Emblem Badge */}
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#2a1b08] via-[#38240b] to-[#140b02] shadow-lg shrink-0 border border-[#d4af37]/60 relative overflow-hidden group">
                  <svg
                    viewBox="0 0 40 40"
                    className="h-7 w-7 relative z-10 drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                  >
                    <defs>
                      <linearGradient
                        id="vGoldGrad"
                        x1="0%"
                        y1="0%"
                        x2="100%"
                        y2="100%"
                      >
                        <stop offset="0%" stopColor="#fffbeb" />
                        <stop offset="35%" stopColor="#fef08a" />
                        <stop offset="70%" stopColor="#f59e0b" />
                        <stop offset="100%" stopColor="#b45309" />
                      </linearGradient>
                      <linearGradient
                        id="vAccentGrad"
                        x1="0%"
                        y1="100%"
                        x2="100%"
                        y2="0%"
                      >
                        <stop offset="0%" stopColor="#d4af37" />
                        <stop offset="100%" stopColor="#ffe270" />
                      </linearGradient>
                    </defs>

                    {/* Sharp Architectural Luxury "V" Path */}
                    <path
                      d="M7 9 L17.5 32 C18.2 33.5 19.8 33.5 20.5 32 L31 9 C31.5 7.8 30.6 6.5 29.3 6.5 L24.5 6.5 C23.8 6.5 23.2 6.9 22.9 7.5 L19 18.5 L15.1 7.5 C14.8 6.9 14.2 6.5 13.5 6.5 L8.7 6.5 C7.4 6.5 6.5 7.8 7 9 Z"
                      fill="url(#vGoldGrad)"
                    />

                    {/* Inner Facet Highlight for 3D Polished Gold Effect */}
                    <path
                      d="M19 18.5 L24.5 6.5 L29.3 6.5 L20.5 32 C19.8 33.5 18.2 33.5 17.5 32 L19 18.5 Z"
                      fill="url(#vAccentGrad)"
                      opacity="0.75"
                    />

                    {/* Diamond Star Accent on Top */}
                    <path
                      d="M19 2.5 L20 4.5 L22 5.5 L20 6.5 L19 8.5 L18 6.5 L16 5.5 L18 4.5 Z"
                      fill="#fef08a"
                    />
                  </svg>
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="vs-display text-xl font-extrabold text-[var(--primary)] tracking-tight">
                      {displayRoom(selectedFolio)}
                    </h2>
                    <span className="rounded-full bg-emerald-100/90 text-emerald-900 border border-emerald-300/80 px-2.5 py-0.5 text-xs font-black shadow-xs whitespace-nowrap">
                      {displayGuest(selectedFolio)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--on-surface-variant)] flex items-center gap-2">
                    <span>
                      Mã hóa đơn:{" "}
                      <span className="font-mono text-xs font-bold text-[var(--primary)]">
                        {selectedFolio?.folioNumber ?? selectedFolio?.id ?? "-"}
                      </span>
                    </span>
                  </p>
                  {displayBookingCode(selectedFolio) ? (
                    <p className="mt-1 inline-flex rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-black tracking-wide text-amber-900">
                      Mã đặt phòng: {displayBookingCode(selectedFolio)}
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="text-left sm:text-right text-xs font-medium text-[var(--on-surface-variant)] shrink-0">
                <p>
                  Mở lúc:{" "}
                  <span className="font-bold text-xs text-[var(--primary)]">
                    {formatDate(
                      selectedFolio?.openedAt ?? selectedFolio?.createdAt,
                    )}
                  </span>
                </p>
              </div>
            </div>

            {/* Bảng Dịch Vụ & Chi Phí Phòng Lẻ */}
            <div className="flex-1 min-h-0 overflow-y-auto overflow-x-auto">
              <table className="w-full text-left text-sm border-collapse table-fixed min-w-[550px]">
                <thead className="sticky top-0 z-10 border-b border-[var(--outline-variant)] bg-[var(--surface-container-low,#f4efe6)] text-xs font-black uppercase tracking-wider text-[var(--on-surface-variant)] shadow-xs">
                  <tr>
                    <th className="py-3 px-3.5 w-[35%] whitespace-nowrap">
                      Tên chi phí / Dịch vụ
                    </th>
                    <th className="py-3 px-3 text-center w-[15%] whitespace-nowrap">
                      Số lượng
                    </th>
                    <th className="py-3 px-3 text-right w-[18%] whitespace-nowrap">
                      Đơn giá
                    </th>
                    <th className="py-3 px-3 text-right w-[18%] whitespace-nowrap">
                      Thành tiền
                    </th>
                    <th className="py-3 px-2 text-center w-[14%] whitespace-nowrap">
                      Thao tác
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--outline-variant)]/50 text-sm">
                  {/* Hàng Tiền phòng khi folio đang mở và chưa phát hành hóa đơn */}
                  {!hasPostedRoomCharge &&
                  selectedFolio?.status === "OPEN" &&
                  roomChargeTotal > 0 ? (
                    <tr className="border-b border-amber-200/80 bg-amber-50/50 hover:bg-amber-100/40 transition">
                      <td className="py-3.5 px-3.5">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100/80 border border-amber-300 text-amber-900 shrink-0 shadow-2xs">
                            <VsIcon name="hotel" className="text-lg" />
                          </span>
                          <div className="min-w-0">
                            <p className="font-extrabold text-sm text-[var(--primary)] truncate">
                              Tiền phòng
                            </p>
                            <div className="mt-0.5">
                              <span
                                className="inline-flex items-center whitespace-nowrap rounded-md bg-amber-100 text-amber-900 border border-amber-300/80 px-2 py-0.5 text-xs font-bold"
                                title={`${estimatedRoomChargeData?.nights ?? 1} đêm × ${formatMoney(estimatedRoomChargeData?.nightlyRate ?? roomChargeTotal, currency)}`}
                              >
                                Tạm tính
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-3 text-center font-bold text-sm text-[var(--primary)]">
                        {estimatedRoomChargeData?.nights ?? 1}
                      </td>
                      <td className="py-3.5 px-3 text-right font-semibold text-sm text-[var(--on-surface-variant)]">
                        {formatMoney(
                          estimatedRoomChargeData?.nightlyRate ?? roomChargeTotal,
                          currency,
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-right font-black text-sm text-[var(--primary)]">
                        {formatMoney(roomChargeTotal, currency)}
                      </td>
                      <td className="py-3.5 px-2 text-center">
                        <span className="text-xs text-[var(--on-surface-variant)]">—</span>
                      </td>
                    </tr>
                  ) : null}
                  {visibleItems.map((item) => {
                    const isVoided = item.status === "VOID";
                    return (
                      <tr
                        key={item.id}
                        className={`transition ${isVoided ? "bg-red-50/50 opacity-60 line-through" : "hover:bg-slate-50/80"}`}
                      >
                        <td className="py-3.5 px-3.5">
                          <div className="flex items-center gap-2.5">
                            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 border border-amber-200/80 text-[var(--primary)] shrink-0 shadow-2xs">
                              <VsIcon
                                name={getItemIcon(item.itemType)}
                                className="text-lg"
                              />
                            </span>
                            <div className="min-w-0">
                              <p className="font-extrabold text-sm text-[var(--primary)] truncate">
                                {item.nameSnapshot}
                              </p>
                              {(() => {
                                const isExternal =
                                  item.serviceSource === "EXTERNAL" ||
                                  (typeof item.billingSourceSnapshot === "object" &&
                                    item.billingSourceSnapshot !== null &&
                                    ("marketplaceOrderId" in
                                      (item.billingSourceSnapshot as object) ||
                                      (
                                        item.billingSourceSnapshot as Record<
                                          string,
                                          unknown
                                        >
                                      ).serviceSource === "EXTERNAL"));

                                const partnerName =
                                  item.partnerName ??
                                  (typeof item.billingSourceSnapshot === "object" &&
                                  item.billingSourceSnapshot !== null
                                    ? (
                                        item.billingSourceSnapshot as Record<
                                          string,
                                          unknown
                                        >
                                      ).partnerName
                                    : null);

                                if (isExternal) {
                                  return (
                                    <div className="space-y-0.5 mt-0.5">
                                      <span className="inline-block whitespace-nowrap text-xs font-extrabold text-purple-900 bg-purple-100 border border-purple-300 rounded-md px-2 py-0.5 shadow-2xs">
                                        Dịch vụ bên ngoài
                                      </span>
                                      {partnerName ? (
                                        <span className="block text-xs font-semibold text-purple-800">
                                          🤝 {String(partnerName)}
                                        </span>
                                      ) : null}
                                    </div>
                                  );
                                }

                                return (
                                  <span className="inline-block whitespace-nowrap text-xs font-extrabold text-[var(--secondary)] bg-amber-50 border border-amber-200/80 rounded-md px-2 py-0.5 mt-0.5">
                                    {item.itemType === "ROOM_CHARGE"
                                      ? "Tiền phòng"
                                      : item.itemType === "SERVICE"
                                        ? "Dịch vụ khách sạn"
                                        : item.itemType === "DISCOUNT"
                                          ? "Giảm giá"
                                          : item.itemType === "MANUAL_CHARGE"
                                            ? "Phụ thu"
                                            : item.itemType}
                                  </span>
                                );
                              })()}
                              {isVoided ? (
                                <span className="ml-1 inline-block text-xs font-bold text-red-700 bg-red-100 rounded px-1.5 py-0.5 whitespace-nowrap">
                                  Đã hủy
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-center font-black text-sm">
                          {item.quantity}
                        </td>
                        <td className="py-3.5 px-3 text-right font-medium text-slate-600 text-sm">
                          {item.itemType === "DISCOUNT" ? (
                            <span className="text-emerald-700 font-semibold">
                              -{formatMoney(Math.abs(toNumber(item.unitPriceSnapshot)), item.currency)}
                            </span>
                          ) : (
                            formatMoney(
                              toNumber(item.unitPriceSnapshot),
                              item.currency,
                            )
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-right font-black text-sm text-[var(--primary)]">
                          {item.itemType === "DISCOUNT" ? (
                            <span className="text-emerald-700 font-bold">
                              -{formatMoney(Math.abs(toNumber(item.totalSnapshot || item.discountAmountSnapshot)), item.currency)}
                            </span>
                          ) : (
                            formatMoney(toNumber(item.totalSnapshot), item.currency)
                          )}
                        </td>
                        <td className="py-3.5 px-2 text-center">
                          {canManage &&
                          selectedFolio?.status === "OPEN" &&
                          !isVoided &&
                          item.itemType !== "ROOM_CHARGE" ? (
                            <button
                              type="button"
                              title="Hủy khoản mục này"
                              onClick={async () => {
                                const res = await SwalVietSage.fire({
                                  icon: "warning",
                                  title: "Hủy khoản thu này?",
                                  html: `<div class="p-3 my-2 rounded-xl bg-amber-50 border border-amber-200 text-left"><p class="text-xs font-bold text-amber-800">Khoản mục:</p><p class="text-sm font-extrabold text-amber-950 mt-0.5">${escapeHtml(item.nameSnapshot)}</p><p class="text-xs font-black text-amber-900 mt-1">${formatMoney(toNumber(item.totalSnapshot), currency)}</p></div>`,
                                  input: "text",
                                  inputPlaceholder: "Nhập lý do hủy...",
                                  showCancelButton: true,
                                  confirmButtonText: "Hủy khoản thu",
                                  cancelButtonText: "Quay lại",
                                  customClass: {
                                    confirmButton: SWAL_DANGER_BTN_CLASS,
                                  },
                                });
                                if (!res.isConfirmed) return;
                                try {
                                  await requestInternalApiEnvelope(
                                    `${apiBase}/folios/${encodeURIComponent(selectedFolioId)}/items/${encodeURIComponent(item.id)}/void`,
                                    {
                                      method: "POST",
                                      body: {
                                        reason:
                                          res.value || "Hủy theo yêu cầu thu ngân",
                                      },
                                    },
                                  );
                                  await refreshActiveFolio();
                                  await invalidateHotelRealtimeQueries(
                                    queryClient,
                                    hotelId,
                                  );
                                  await showSuccessAlert(
                                    "Đã hủy khoản thu",
                                    `Đã hủy "${item.nameSnapshot}" khỏi hóa đơn lưu trú.`,
                                  );
                                } catch (err) {
                                  void showErrorAlert("Không thể hủy khoản mục", err);
                                }
                              }}
                              className="inline-flex items-center justify-center h-7 px-2 text-xs font-bold rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 transition cursor-pointer"
                            >
                              <VsIcon name="delete" className="text-xs mr-0.5" />
                              Hủy
                            </button>
                          ) : (
                            <span className="text-xs text-[var(--on-surface-variant)]">
                              —
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {itemsPageCount > 1 ? (
                <nav aria-label="Phân trang dòng phí" className="flex flex-wrap items-center justify-between gap-2 border-y border-slate-200 px-4 py-2 text-sm">
                  <span>Trang {currentItemsPage}/{itemsPageCount} · {activeItems.length} khoản</span>
                  <div className="flex gap-3">
                    <button type="button" className="min-h-11 font-semibold disabled:text-slate-500" disabled={currentItemsPage <= 1} onClick={() => setItemsPage(currentItemsPage - 1)}>Trang trước</button>
                    <button type="button" className="min-h-11 font-semibold disabled:text-slate-500" disabled={currentItemsPage >= itemsPageCount} onClick={() => setItemsPage(currentItemsPage + 1)}>Trang sau</button>
                  </div>
                </nav>
              ) : null}
              {detailQuery.isError ? (
                <p role="alert" className="p-4 text-sm text-rose-800">Không tải được khoản phí. <button type="button" className="min-h-11 font-semibold underline" onClick={() => void refreshActiveFolio()}>Thử lại</button></p>
              ) : null}
              {!loading && !detailQuery.isError && activeItems.length === 0 && (!roomChargeTotal || selectedFolio?.status !== "OPEN") ? (
                <div className="flex flex-col items-center justify-center p-12 text-center text-[var(--on-surface-variant)]">
                  <VsIcon
                    name="receipt_long"
                    className="text-4xl text-[var(--outline)] mb-2"
                  />
                  <p className="text-sm font-bold text-[var(--primary)]">
                    Chưa có khoản phí nào trong hóa đơn
                  </p>
                  <p className="text-xs mt-1 text-[var(--on-surface-variant)] max-w-sm text-pretty">
                    Vui lòng kiểm tra lại thông tin lưu trú hoặc thêm phụ thu/dịch vụ nếu cần.
                  </p>
                </div>
              ) : null}

              {loading ? (
                <div className="flex items-center justify-center gap-2 p-12 text-xs font-semibold text-[var(--on-surface-variant)]">
                  <VsIcon
                    name="progress_activity"
                    className="animate-spin text-lg text-[var(--primary)]"
                  />
                  Đang tải chi tiết phí phòng...
                </div>
              ) : null}
            </div>
          </>
        )}
      </main>

      {/* CỘT 3: TỔNG TIỀN & XÁC NHẬN THU TIỀN */}
      <aside className="xl:sticky xl:top-20 flex max-h-[calc(100vh-6.5rem)] flex-col min-h-0 xl:col-span-2 2xl:col-span-1">
        {checkoutMode === "GROUP" ? (
          <div className="flex-1 min-h-0 flex flex-col rounded-2xl border border-[#d4af37]/50 bg-gradient-to-br from-[#2a1b08] via-[#38240b] to-[#1a1004] text-white shadow-2xl overflow-hidden">
            {/* Header cố định ở đầu thẻ */}
            <div className="shrink-0 border-b border-[#d4af37]/30 bg-[#1c1204]/80 p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-black uppercase tracking-wider text-[#fce8b3]">
                    Tổng tiền đoàn
                  </p>
                </div>
                <span className="rounded-full bg-[#f59e0b]/30 px-3 py-1 text-xs font-black text-[#ffe270] border border-[#f59e0b]/60 shadow-xs whitespace-nowrap">
                  {currency}
                </span>
              </div>
              <p className="vs-display text-2xl sm:text-3xl font-black text-[#ffe270] tracking-tight drop-shadow-md break-words mt-1">
                {formatMoney(computedGroupTotal, currency)}
              </p>
            </div>

            {/* Thân thẻ cuộn mượt bên trong */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3.5">
              <dl className="space-y-2.5 text-xs sm:text-sm text-[#fff3d1]">
                {/* Tổng tiền phòng */}
                <div className="flex justify-between items-center">
                  <dt className="text-amber-100 font-bold text-xs sm:text-sm flex items-center gap-1">
                    <span>🏨 Tiền phòng cả đoàn</span>
                  </dt>
                  <dd className="font-black text-sm sm:text-base text-white">
                    {formatMoney(groupRoomChargeTotal, currency)}
                  </dd>
                </div>

                {/* Dịch vụ cả đoàn */}
                <div className="flex justify-between items-center">
                  <dt className="text-amber-100 font-bold text-xs sm:text-sm flex items-center gap-1">
                    <span>🔔 Dịch vụ cả đoàn</span>
                  </dt>
                  <dd className="font-black text-sm sm:text-base text-white">
                    {formatMoney(groupServiceTotal, currency)}
                  </dd>
                </div>

                {/* Tạm tính */}
                <div className="flex justify-between items-center border-t border-[#d4af37]/20 pt-2">
                  <dt className="text-amber-200 font-extrabold text-xs sm:text-sm">
                    Tổng tạm tính
                  </dt>
                  <dd className="font-black text-sm sm:text-base text-[#ffe270]">
                    {formatMoney(groupSubtotal, currency)}
                  </dd>
                </div>

                {/* Thuế GTGT */}
                <div className="flex justify-between items-center">
                  <dt className="text-amber-100 font-bold text-xs sm:text-sm">
                    Thuế GTGT
                  </dt>
                  <dd className="font-black text-sm sm:text-base text-white">
                    {formatMoney(0, currency)}
                  </dd>
                </div>

                {/* Trạng thái đã đóng cả đoàn */}
                {(selectedGroupFolios.length > 0 &&
                  selectedGroupFolios.every((f) => f.status === "CLOSED")) ||
                (activeGroup &&
                  activeGroup.folios.length > 0 &&
                  activeGroup.folios.every((f) => f.status === "CLOSED")) ? (
                  <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/60 p-3 text-center space-y-1">
                    <div className="flex items-center justify-center gap-1.5 text-xs font-black text-emerald-400">
                      <VsIcon name="check_circle" className="text-base" />
                      <span>Các phòng trong đoàn đã hoàn tất thanh toán &amp; đóng</span>
                    </div>
                    <p className="text-xs text-emerald-300/80">
                      Hóa đơn đã được phát hành. Bấm nút bên dưới để xem hoặc in lại hóa đơn.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Phụ thu cả đoàn */}
                    <div className="space-y-1.5 border-t border-[#d4af37]/25 pt-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-amber-100 font-extrabold text-xs sm:text-sm min-w-0 truncate">
                          Phụ thu đoàn (Tăng giá)
                        </dt>
                        <dd className="flex-1 min-w-0 max-w-[150px] shrink-0">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={groupSurchargeInput}
                            onChange={(e) =>
                              setGroupSurchargeInput(
                                formatNumberOrPercentInput(e.target.value),
                              )
                            }
                            placeholder="0 hoặc 10%"
                            className="h-11 w-full min-w-0 rounded-xl border border-[#d4af37]/70 bg-[#1c1204] px-3 py-1.5 text-right text-base font-black text-[#ffe270] placeholder-[#ffe270]/60 outline-none focus:border-[#fbbf24] focus:ring-1 focus:ring-[#fbbf24] shadow-inner"
                          />
                        </dd>
                      </div>

                      {canManage ? (
                        <input
                          type="text"
                          value={groupSurchargeNote}
                          onChange={(e) => setGroupSurchargeNote(e.target.value)}
                          placeholder="Lý do phụ thu đoàn..."
                          className="h-11 w-full rounded-xl border border-[#d4af37]/40 bg-[#1c1204]/90 px-3.5 py-2 text-sm font-medium text-[#ffe270] placeholder-[#ffe270]/60 outline-none focus:border-[#fbbf24] focus:ring-1 focus:ring-[#fbbf24]"
                        />
                      ) : null}

                      {groupSurchargeParsed.isPercentage && groupSurchargeParsed.amount > 0 ? (
                        <p className="text-xs font-bold text-right text-[#ffe270]">
                          ⚡ Quy đổi {groupSurchargeParsed.percentage}% Tạm tính: +
                          {formatMoney(groupSurchargeParsed.amount, currency)}
                        </p>
                      ) : null}

                      {canManage ? (
                        <div className="flex flex-nowrap gap-1 justify-end overflow-x-auto no-scrollbar pt-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setGroupSurchargeInput("5%");
                              if (!groupSurchargeNote) setGroupSurchargeNote("Phụ thu đoàn 5%");
                            }}
                            className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#ffe270] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer"
                          >
                            +5%
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setGroupSurchargeInput("10%");
                              if (!groupSurchargeNote) setGroupSurchargeNote("Phụ thu đoàn 10%");
                            }}
                            className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#ffe270] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer"
                          >
                            +10%
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setGroupSurchargeInput(formatNumberInput("50000"));
                              if (!groupSurchargeNote) setGroupSurchargeNote("Phụ thu nhận phòng sớm");
                            }}
                            className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#ffe270] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer"
                          >
                            +50k Sớm
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setGroupSurchargeInput(formatNumberInput("100000"));
                              if (!groupSurchargeNote) setGroupSurchargeNote("Phụ thu trả phòng muộn");
                            }}
                            className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#ffe270] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer"
                          >
                            +100k Muộn
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setGroupSurchargeInput(formatNumberInput("200000"));
                              if (!groupSurchargeNote) setGroupSurchargeNote("Phụ thu đoàn");
                            }}
                            className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#ffe270] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer"
                          >
                            +200k
                          </button>
                        </div>
                      ) : null}
                    </div>

                    {/* Giảm giá cả đoàn */}
                    <div className="space-y-1.5 border-t border-[#d4af37]/25 pt-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-amber-100 font-extrabold text-xs sm:text-sm min-w-0 truncate">
                          Giảm giá đoàn
                        </dt>
                        <dd className="flex-1 min-w-0 max-w-[150px] shrink-0">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={groupDiscountInput}
                            onChange={(e) =>
                              setGroupDiscountInput(
                                formatNumberOrPercentInput(e.target.value),
                              )
                            }
                            placeholder="0 hoặc 10%"
                            className="h-11 w-full min-w-0 rounded-xl border border-[#d4af37]/70 bg-[#1c1204] px-3 py-1.5 text-right text-base font-black text-[#fef08a] placeholder-[#fef08a]/60 outline-none focus:border-[#fbbf24] focus:ring-1 focus:ring-[#fbbf24] shadow-inner"
                          />
                        </dd>
                      </div>

                      {canManage ? (
                        <input
                          type="text"
                          value={groupDiscountNote}
                          onChange={(e) => setGroupDiscountNote(e.target.value)}
                          placeholder="Lý do giảm giá đoàn..."
                          className="h-11 w-full rounded-xl border border-[#d4af37]/40 bg-[#1c1204]/90 px-3.5 py-2 text-sm font-medium text-[#fef08a] placeholder-[#fef08a]/60 outline-none focus:border-[#fbbf24] focus:ring-1 focus:ring-[#fbbf24]"
                        />
                      ) : null}

                      {groupDiscountParsed.isPercentage && groupDiscountParsed.amount > 0 ? (
                        <p className="text-xs font-bold text-right text-[#fef08a]">
                          ⚡ Quy đổi {groupDiscountParsed.percentage}% Tạm tính: -
                          {formatMoney(groupDiscountParsed.amount, currency)}
                        </p>
                      ) : null}

                      {canManage ? (
                        <div className="flex flex-nowrap gap-1 justify-end overflow-x-auto no-scrollbar pt-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setGroupDiscountInput("5%");
                              setGroupDiscountNote("Chiết khấu đoàn 5%");
                            }}
                            className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#fef08a] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer"
                          >
                            -5% VIP
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setGroupDiscountInput("10%");
                              setGroupDiscountNote("Chiết khấu đoàn 10%");
                            }}
                            className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#fef08a] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer"
                          >
                            -10% VIP
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setGroupDiscountInput("15%");
                              setGroupDiscountNote("Ưu đãi voucher đoàn -15%");
                            }}
                            className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#fef08a] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer"
                          >
                            -15% Voucher
                          </button>
                        </div>
                      ) : null}
                    </div>

                    {canManage && computedGroupTotal > 0 ? (
                      <div className="border-t border-[#d4af37]/25 pt-2.5">
                        <PaymentMethodSplitInput
                          label="Phương thức thanh toán đoàn"
                          value={groupPaymentSplit}
                          onChange={setGroupPaymentSplit}
                          totalAmount={computedGroupTotal}
                          allowedMethods={["CASH", "BANK_TRANSFER"]}
                          currency={currency}
                          variant="gold-dark"
                          compact
                          disabled={saving}
                          idPrefix="billing-group-payment"
                        />
                      </div>
                    ) : null}
                  </>
                )}
              </dl>
            </div>

            {/* Chân ghim cố định cho nút thanh toán đoàn (Sticky Action Footer) */}
            <div className="shrink-0 border-t border-[#d4af37]/40 bg-[#140c03] p-3 shadow-[0_-4px_16px_rgba(0,0,0,0.5)]">
              {(selectedGroupFolios.length > 0 &&
                selectedGroupFolios.every((f) => f.status === "CLOSED")) ||
              (activeGroup &&
                activeGroup.folios.length > 0 &&
                activeGroup.folios.every((f) => f.status === "CLOSED")) ? (
                <button
                  type="button"
                  onClick={async () => {
                    const closedInvoiceId = (
                      selectedGroupFolios.length > 0 ? selectedGroupFolios : (activeGroup?.folios ?? [])
                    )
                      .map((f) => getFolioInvoiceId(f))
                      .find(Boolean);
                    if (!closedInvoiceId) {
                      await showWarningAlert(
                        "Chưa tìm thấy hóa đơn",
                        "Đoàn đã hoàn tất trả phòng nhưng chưa có mã hóa đơn lưu trữ.",
                      );
                      return;
                    }
                    const result = await showConfirmDialog({
                      icon: "question",
                      title: "Xem hóa đơn đoàn?",
                      details: [
                        { label: "Trưởng đoàn", value: activeGroup?.leadGuestName || "Khách đoàn" },
                        { label: "Mã hóa đơn", value: closedInvoiceId },
                      ],
                      text: "Chuyển sang trang xem & in hóa đơn chi tiết của đoàn.",
                      confirmText: "Xem hóa đơn",
                      cancelText: "Hủy bỏ",
                    });
                    if (result.isConfirmed) {
                      router.push(
                        `${resolvedInvoiceBasePath}/${encodeURIComponent(closedInvoiceId)}`,
                      );
                    }
                  }}
                  className="w-full inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#fbbf24] via-[#f59e0b] to-[#d97706] px-4 text-sm sm:text-base font-black text-[#1c1204] shadow-lg shadow-amber-950/60 transition hover:from-[#f59e0b] hover:to-[#b45309] active:scale-[0.99] cursor-pointer"
                >
                  <VsIcon name="description" className="text-xl" />
                  <span>Xem &amp; In hóa đơn đoàn</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void issueGroupInvoicesAndCollect()}
                  disabled={
                    groupQuery.isFetching ||
                    groupQuery.isError ||
                    selectedGroupFolios.filter(canSettleGroupFolio).length === 0 ||
                    !canManage ||
                    saving
                  }
                  className="w-full inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#fbbf24] via-[#f59e0b] to-[#d97706] px-4 text-sm sm:text-base font-black text-[#1c1204] shadow-lg shadow-amber-950/60 transition hover:from-[#f59e0b] hover:to-[#b45309] active:scale-[0.99] disabled:opacity-50 cursor-pointer"
                >
                  <VsIcon
                    name={saving ? "sync" : "payments"}
                    className={`text-xl ${saving ? "animate-spin" : ""}`}
                  />
                  {saving
                    ? "Đang xử lý trả phòng..."
                    : `Thanh toán & Trả phòng (${selectedGroupFolios.filter(canSettleGroupFolio).length} phòng)`}
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {(activeSummary?.activeServiceRequests?.length ?? 0) > 0 ? (
              <section
                aria-label="Đối soát dịch vụ chưa hoàn thành"
                className="shrink-0 mb-2 max-h-36 overflow-y-auto rounded-2xl border border-amber-300 bg-amber-50 p-2.5 text-xs"
              >
                <h3 className="font-bold text-amber-950">
                  Dịch vụ chưa hoàn thành
                </h3>
                <p className="mt-0.5 text-xs text-amber-900">
                  Xác nhận thực tế cung cấp trước khi xuất hóa đơn.
                </p>
                <div className="mt-2 space-y-2">
                  {activeSummary?.activeServiceRequests?.map((request) => {
                    const choice = reconciliations[request.id] ?? {
                      action: "",
                      cancelReason: "",
                    };
                    return (
                      <div
                        key={request.id}
                        className="rounded-xl border border-amber-200 bg-white p-2.5"
                      >
                        <p className="text-xs font-bold">
                          {request.name} · SL {request.quantity}
                        </p>
                        <select
                          aria-label={`Xử lý ${request.name}`}
                          value={choice.action}
                          onChange={(event) =>
                            setReconciliations((current) => ({
                              ...current,
                              [request.id]: {
                                ...choice,
                                action: event.target
                                  .value as ReconciliationChoice["action"],
                              },
                            }))
                          }
                          className="mt-1.5 h-8.5 w-full rounded-lg border px-2 text-xs"
                        >
                          <option value="">Chọn xử lý</option>
                          <option value="provided">
                            Đã cung cấp — tính vào hóa đơn
                          </option>
                          <option value="cancelled">Hủy — không tính tiền</option>
                        </select>
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : null}

            {checkoutError ? (
              <p
                role="alert"
                className="shrink-0 mb-2 rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs text-red-800"
              >
                {checkoutError}
              </p>
            ) : null}

            {/* Luxurious Orange-Yellow Golden Checkout Card Cho Phòng Lẻ Với Chân Ghim Cố Định */}
            <div className="flex-1 min-h-0 flex flex-col rounded-2xl border border-[#d4af37]/50 bg-gradient-to-br from-[#2a1b08] via-[#38240b] to-[#1a1004] text-white shadow-2xl overflow-hidden">
              {/* Header cố định ở đầu thẻ */}
              <div className="shrink-0 border-b border-[#d4af37]/30 bg-[#1c1204]/80 p-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-black uppercase tracking-wider text-[#fce8b3]">
                    {!isClosedFolio && refundDue > 0
                      ? "Khách sạn trả lại"
                      : !isClosedFolio && alreadyPaidAmount > 0
                        ? "Còn phải thu"
                        : "Tổng tiền"}
                  </p>
                  <span className="rounded-full bg-[#f59e0b]/30 px-3 py-1 text-xs font-black text-[#ffe270] border border-[#f59e0b]/60 shadow-xs whitespace-nowrap">
                    {currency}
                  </span>
                </div>
                <p
                  className={`vs-display text-3xl font-black tracking-tight drop-shadow-md break-words mt-1 ${
                    !isClosedFolio && refundDue > 0 ? "text-sky-300" : "text-[#ffe270]"
                  }`}
                >
                  {formatMoney(!isClosedFolio && refundDue > 0 ? refundDue : computedTotal, currency)}
                </p>
              </div>

              {/* Thân thẻ cuộn mượt bên trong */}
              <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3.5">
                <dl className="space-y-2.5 text-xs sm:text-sm text-[#fff3d1]">
                {/* Tiền phòng */}
                <div className="flex justify-between items-center">
                  <dt className="text-amber-100 font-bold text-xs sm:text-sm flex items-center gap-1">
                    <span>🏨 Tiền phòng</span>
                  </dt>
                  <dd className="font-black text-sm sm:text-base text-white">
                    {formatMoney(roomChargeTotal, currency)}
                  </dd>
                </div>

                {roomRateComparison ? (
                  <div className="space-y-1.5 rounded-xl border border-[#d4af37]/40 bg-[#1c1204]/70 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-xs font-bold text-[#fce8b3]">Giá gốc tiền phòng</dt>
                      <dd className="text-sm font-black text-white">
                        {formatMoney(toNumber(roomRateComparison.baseSubtotal), currency)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-[#d4af37]/25 pt-1.5">
                      <dt
                        className={`text-xs font-extrabold ${
                          roomRateDifference > 0
                            ? "text-amber-300"
                            : roomRateDifference < 0
                              ? "text-emerald-300"
                              : "text-[#fce8b3]"
                        }`}
                      >
                        {roomRateDifference > 0
                          ? "Tăng so với giá gốc"
                          : roomRateDifference < 0
                            ? "Giảm so với giá gốc"
                            : "Không đổi so với giá gốc"}
                      </dt>
                      <dd
                        className={`text-sm font-black ${
                          roomRateDifference > 0
                            ? "text-amber-300"
                            : roomRateDifference < 0
                              ? "text-emerald-300"
                              : "text-white"
                        }`}
                      >
                        {roomRateDifference > 0 ? "+" : roomRateDifference < 0 ? "−" : ""}
                        {formatMoney(Math.abs(roomRateDifference), currency)}
                      </dd>
                    </div>
                    <p className="text-xs text-[#fce8b3]">
                      {roomRateComparison.direction === "UNCHANGED"
                        ? `${estimatedRoomChargeData?.nights ?? 1} đêm cùng giá gốc.`
                        : `${estimatedRoomChargeData?.nights ?? 1} đêm × ${formatMoney(
                            Math.abs(toNumber(roomRateComparison.nightlyDifference)),
                            currency,
                          )} mỗi đêm.`}
                    </p>
                  </div>
                ) : null}

                {/* Dịch vụ khách sạn (Internal) */}
                <div className="flex justify-between items-center">
                  <dt className="text-amber-100 font-bold text-xs sm:text-sm flex items-center gap-1">
                    <span>🔔 Dịch vụ khách sạn</span>
                  </dt>
                  <dd className="font-black text-sm sm:text-base text-white">
                    {formatMoney(hotelServiceChargeTotal, currency)}
                  </dd>
                </div>

                {/* Thu hộ dịch vụ bên ngoài */}
                {externalServiceCollectionTotal > 0 ? (
                  <div className="space-y-1 rounded-xl bg-purple-950/40 p-2 border border-purple-400/40">
                    <div className="flex justify-between items-center">
                      <dt className="text-purple-200 font-extrabold text-xs flex items-center gap-1.5">
                        <span className="rounded-md bg-purple-500/30 px-1.5 py-0.5 text-xs text-purple-200 whitespace-nowrap">
                          🤝 Thu hộ đối tác
                        </span>
                        <span className="truncate">Dịch vụ bên ngoài</span>
                      </dt>
                      <dd className="font-black text-sm text-purple-200 whitespace-nowrap">
                        {formatMoney(externalServiceCollectionTotal, currency)}
                      </dd>
                    </div>
                    <p className="text-xs text-purple-300 font-semibold">
                      (Thu hộ đối tác — Không ghi nhận vào doanh thu khách sạn)
                    </p>
                  </div>
                ) : null}

                {/* Phụ thu đã ghi nhận trong folio */}
                {manualChargeTotal > 0 ? (
                  <div className="flex justify-between items-center">
                    <dt className="text-amber-100 font-bold text-xs sm:text-sm flex items-center gap-1">
                      <span>⚡ Phụ thu đã thêm</span>
                    </dt>
                    <dd className="font-black text-sm sm:text-base text-amber-300">
                      +{formatMoney(manualChargeTotal, currency)}
                    </dd>
                  </div>
                ) : null}

                {/* Tạm tính */}
                <div className="flex justify-between items-center border-t border-[#d4af37]/20 pt-2">
                  <dt className="text-amber-200 font-extrabold text-xs sm:text-sm">
                    Tổng tạm tính
                  </dt>
                  <dd className="font-black text-sm sm:text-base text-[#ffe270]">
                    {formatMoney(subtotal, currency)}
                  </dd>
                </div>

                <div className="flex justify-between items-center">
                  <dt className="text-amber-100 font-bold text-xs sm:text-sm">
                    Thuế GTGT
                  </dt>
                  <dd className="font-black text-sm sm:text-base text-white">
                    {formatMoney(tax, currency)}
                  </dd>
                </div>

                {/* Giảm giá đã áp dụng trong folio */}
                {existingDiscountTotal > 0 ? (
                  <div className="flex justify-between items-center border-t border-[#d4af37]/20 pt-2">
                    <dt className="text-emerald-300 font-extrabold text-xs sm:text-sm flex items-center gap-1">
                      <span>🏷️ Giảm giá đã áp dụng</span>
                    </dt>
                    <dd className="font-black text-sm sm:text-base text-emerald-400">
                      -{formatMoney(existingDiscountTotal, currency)}
                    </dd>
                  </div>
                ) : null}

                {/* Đã đặt cọc / Đã trả trước */}
                {alreadyPaidAmount > 0 && !isClosedFolio ? (
                  <div className="flex justify-between items-center border-t border-[#d4af37]/20 pt-2">
                    <dt className="text-emerald-300 font-extrabold text-xs sm:text-sm flex items-center gap-1">
                      <span>💳 Đã đặt cọc / Đã trả</span>
                    </dt>
                    <dd className="font-black text-sm sm:text-base text-emerald-400">
                      -{formatMoney(alreadyPaidAmount, currency)}
                    </dd>
                  </div>
                ) : null}

                {/* Khi folio đã đóng */}
                {selectedFolio?.status === "CLOSED" ? (
                  <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/60 p-3 text-center space-y-1">
                    <div className="flex items-center justify-center gap-1.5 text-xs font-black text-emerald-400">
                      <VsIcon name="check_circle" className="text-base" />
                      <span>Hóa đơn lưu trú đã hoàn tất thanh toán &amp; đóng</span>
                    </div>
                    <p className="text-xs text-emerald-300/80">
                      Hóa đơn đã được phát hành. Bấm nút bên dưới để xem hoặc in lại hóa đơn.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Phụ thu (Tăng giá) */}
                    <div className="space-y-1.5 border-t border-[#d4af37]/25 pt-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-amber-100 font-extrabold text-xs sm:text-sm min-w-0 truncate">
                          Phụ thu (Tăng giá)
                        </dt>
                        <dd className="flex-1 min-w-0 max-w-[150px] shrink-0">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={surchargeInput}
                            disabled={saving}
                            onChange={(e) => {
                              setSurchargeInput(
                                formatNumberOrPercentInput(e.target.value),
                              );
                            }}
                            placeholder="0 hoặc 10%"
                            className="h-11 w-full min-w-0 rounded-xl border border-[#d4af37]/70 bg-[#1c1204] px-3 py-1.5 text-right text-base font-black text-[#ffe270] placeholder-[#ffe270]/60 outline-none focus:border-[#fbbf24] focus:ring-1 focus:ring-[#fbbf24] shadow-inner disabled:opacity-50 disabled:cursor-not-allowed"
                          />
                        </dd>
                      </div>

                      {canManage ? (
                        <input
                          type="text"
                          value={surchargeNote}
                          disabled={saving}
                          onChange={(e) => setSurchargeNote(e.target.value)}
                          placeholder="Lý do phụ thu..."
                          className="h-11 w-full rounded-xl border border-[#d4af37]/40 bg-[#1c1204]/90 px-3.5 py-2 text-sm font-medium text-[#ffe270] placeholder-[#ffe270]/60 outline-none focus:border-[#fbbf24] focus:ring-1 focus:ring-[#fbbf24] disabled:opacity-50 disabled:cursor-not-allowed"
                        />
                      ) : null}

                      {canManage ? (
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <span className="text-xs font-medium text-amber-100/80 whitespace-nowrap">
                            Tính vào sổ:
                          </span>
                          <div className="inline-flex rounded-lg border border-[#d4af37]/40 bg-[#1c1204]/90 p-0.5">
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => setSurchargeReportCategory("ROOM")}
                              className={`rounded-md px-2 py-0.5 text-xs font-bold whitespace-nowrap transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                surchargeReportCategory === "ROOM"
                                  ? "!bg-[#fbbf24] !text-[#1c1204] shadow-sm"
                                  : "!bg-transparent text-[#ffe270]/85 hover:text-[#ffe270]"
                              }`}
                            >
                              Tiền phòng
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => setSurchargeReportCategory("OTHER")}
                              className={`rounded-md px-2 py-0.5 text-xs font-bold whitespace-nowrap transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                surchargeReportCategory === "OTHER"
                                  ? "!bg-[#fbbf24] !text-[#1c1204] shadow-sm"
                                  : "!bg-transparent text-[#ffe270]/85 hover:text-[#ffe270]"
                              }`}
                            >
                              Dịch vụ khác
                            </button>
                          </div>
                        </div>
                      ) : null}

                      {surchargeParsed.isPercentage && surchargeParsed.amount > 0 ? (
                        <p className="text-xs font-bold text-right text-[#ffe270]">
                          ⚡ Quy đổi {surchargeParsed.percentage}% Tạm tính: +
                          {formatMoney(surchargeParsed.amount, currency)}
                        </p>
                      ) : null}

                      {canManage ? (
                        <div className="flex flex-nowrap gap-1 justify-end overflow-x-auto no-scrollbar pt-0.5">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => {
                              setSurchargeInput("5%");
                              if (!surchargeNote) setSurchargeNote("Phụ thu 5%");
                            }}
                            className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#ffe270] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-[#d4af37]/30"
                          >
                            +5%
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => {
                              setSurchargeInput("10%");
                              if (!surchargeNote) setSurchargeNote("Phụ thu 10%");
                            }}
                            className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#ffe270] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-[#d4af37]/30"
                          >
                            +10%
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => {
                              setSurchargeInput(formatNumberInput("50000"));
                              setSurchargeNote("Phụ thu nhận phòng sớm");
                            }}
                            className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#ffe270] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-[#d4af37]/30"
                          >
                            +50k Sớm
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => {
                              setSurchargeInput(formatNumberInput("100000"));
                              setSurchargeNote("Phụ thu trả phòng muộn");
                            }}
                            className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#ffe270] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-[#d4af37]/30"
                          >
                            +100k Muộn
                          </button>
                        </div>
                      ) : null}
                    </div>

                    {/* Giảm giá */}
                    <div className="space-y-1.5 border-t border-[#d4af37]/25 pt-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-amber-100 font-extrabold text-xs sm:text-sm min-w-0 truncate">
                          Giảm giá
                        </dt>
                        <dd className="flex-1 min-w-0 max-w-[150px] shrink-0">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={discountInput}
                            disabled={saving}
                            onChange={(e) => {
                              setDiscountInput(
                                formatNumberOrPercentInput(e.target.value),
                              );
                            }}
                            placeholder="0 hoặc 10%"
                            className="h-11 w-full min-w-0 rounded-xl border border-[#d4af37]/70 bg-[#1c1204] px-3 py-1.5 text-right text-base font-black text-[#fef08a] placeholder-[#fef08a]/60 outline-none focus:border-[#fbbf24] focus:ring-1 focus:ring-[#fbbf24] shadow-inner disabled:opacity-50 disabled:cursor-not-allowed"
                          />
                        </dd>
                      </div>

                      {canManage ? (
                        <input
                          type="text"
                          value={discountNote}
                          disabled={saving}
                          onChange={(e) => setDiscountNote(e.target.value)}
                          placeholder="Lý do giảm giá..."
                          className="h-11 w-full rounded-xl border border-[#d4af37]/40 bg-[#1c1204]/90 px-3.5 py-2 text-sm font-medium text-[#fef08a] placeholder-[#fef08a]/60 outline-none focus:border-[#fbbf24] focus:ring-1 focus:ring-[#fbbf24] disabled:opacity-50 disabled:cursor-not-allowed"
                        />
                      ) : null}

                      {canManage ? (
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <span className="text-xs font-medium text-amber-100/80 whitespace-nowrap">
                            Tính vào sổ:
                          </span>
                          <div className="inline-flex rounded-lg border border-[#d4af37]/40 bg-[#1c1204]/90 p-0.5">
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => setDiscountReportCategory("ROOM")}
                              className={`rounded-md px-2 py-0.5 text-xs font-bold whitespace-nowrap transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                discountReportCategory === "ROOM"
                                  ? "!bg-[#fbbf24] !text-[#1c1204] shadow-sm"
                                  : "!bg-transparent text-[#fef08a]/85 hover:text-[#fef08a]"
                              }`}
                            >
                              Tiền phòng
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => setDiscountReportCategory("OTHER")}
                              className={`rounded-md px-2 py-0.5 text-xs font-bold whitespace-nowrap transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                discountReportCategory === "OTHER"
                                  ? "!bg-[#fbbf24] !text-[#1c1204] shadow-sm"
                                  : "!bg-transparent text-[#fef08a]/85 hover:text-[#fef08a]"
                              }`}
                            >
                              Dịch vụ khác
                            </button>
                          </div>
                        </div>
                      ) : null}

                      {discountParsed.isPercentage && discountParsed.amount > 0 ? (
                        <p className="text-xs font-bold text-right text-[#fef08a]">
                          ⚡ Quy đổi {discountParsed.percentage}% Tạm tính: -
                          {formatMoney(discountParsed.amount, currency)}
                        </p>
                      ) : null}

                      {canManage ? (
                        <div className="flex flex-nowrap gap-1 justify-end overflow-x-auto no-scrollbar pt-0.5">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => {
                              setDiscountInput("5%");
                              setDiscountNote("Giảm giá 5% Khách VIP");
                            }}
                            className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#fef08a] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-[#d4af37]/30"
                          >
                            -5% VIP
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => {
                              setDiscountInput("10%");
                              setDiscountNote("Giảm giá 10% Khách VIP");
                            }}
                            className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#fef08a] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-[#d4af37]/30"
                          >
                            -10% VIP
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => {
                              setDiscountInput("15%");
                              setDiscountNote("Ưu đãi voucher -15%");
                            }}
                            className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#fef08a] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-[#d4af37]/30"
                          >
                            -15% Voucher
                          </button>
                        </div>
                      ) : null}
                    </div>

                    {canManage && computedTotal > 0 ? (
                      <div className="space-y-3 border-t border-[#d4af37]/25 pt-2.5">
                        <label className="inline-flex items-center gap-2 cursor-pointer text-xs sm:text-sm font-bold text-rose-200">
                          <input
                            type="checkbox"
                            checked={effectiveIsGuestUnpaid}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              checkoutPaymentAttemptRef.current = null;
                              unpaidPaymentAttemptRef.current = null;
                              setChangeAmountInput("");
                              if (!checked) setUnpaidPaidInput("");
                              setIsGuestUnpaid(checked);
                            }}
                            disabled={saving}
                            className="h-4 w-4 rounded border-rose-400/70 bg-[#1c1204] text-rose-500 focus:ring-rose-400"
                          />
                          <span>Khách chưa trả tiền (ghi nhận công nợ)</span>
                        </label>

                        {effectiveIsGuestUnpaid ? (
                          <div className="space-y-2.5 rounded-xl border border-rose-400/50 bg-rose-950/50 p-3">
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <label
                                  htmlFor="billing-unpaid-paid"
                                  className="text-xs font-extrabold text-rose-100"
                                >
                                  Khách đã trả (VND)
                                </label>
                                <input
                                  id="billing-unpaid-paid"
                                  type="text"
                                  inputMode="numeric"
                                  value={unpaidPaidInput}
                                  onChange={(e) => {
                                    unpaidPaymentAttemptRef.current = null;
                                    setUnpaidPaidInput(formatNumberInput(e.target.value));
                                  }}
                                  placeholder="0"
                                  disabled={saving}
                                  className="h-11 w-40 rounded-xl border border-rose-400/50 bg-[#1c1204]/90 px-3 py-1.5 text-right text-base font-bold tabular-nums text-rose-100 placeholder-rose-200/60 outline-none focus:border-rose-400 focus:ring-1 focus:ring-rose-400"
                                />
                              </div>
                              {unpaidPaidNow > 0 ? (
                                <div className="flex items-center justify-end gap-1.5">
                                  {(["CASH", "BANK_TRANSFER"] as const).map((method) => (
                                    <button
                                      key={method}
                                      type="button"
                                      disabled={saving}
                                      aria-pressed={unpaidPaidMethod === method}
                                      onClick={() => {
                                        unpaidPaymentAttemptRef.current = null;
                                        setUnpaidPaidMethod(method);
                                      }}
                                      className={`rounded-lg border px-2.5 py-1 text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                                        unpaidPaidMethod === method
                                          ? "border-rose-300 bg-rose-500/30 text-rose-50"
                                          : "border-rose-400/40 bg-transparent text-rose-200 hover:bg-rose-500/10"
                                      }`}
                                    >
                                      {method === "CASH" ? "Tiền mặt" : "Chuyển khoản"}
                                    </button>
                                  ))}
                                </div>
                              ) : null}
                            </div>
                            <p className="text-xs font-semibold text-rose-200 text-pretty">
                              {unpaidPaidNow > 0
                                ? unpaidPaidNow >= computedTotal
                                  ? `Khách đã trả đủ ${formatMoney(computedTotal, currency)}. Vui lòng bỏ chọn ghi nhận công nợ để thu tiền như bình thường.`
                                  : `Khách trả trước ${formatMoney(unpaidPaidNow, currency)}; phần còn lại ${formatMoney(unpaidDebtAmount, currency)} sẽ được ghi nhận vào công nợ khách hàng và đồng bộ lên Sổ doanh thu.`
                                : `Số tiền chưa thanh toán (${formatMoney(computedTotal, currency)}) sẽ được chuyển vào công nợ khách hàng và đồng bộ lên Sổ doanh thu.`}
                            </p>
                            <input
                              type="text"
                              value={unpaidNote}
                              onChange={(e) => setUnpaidNote(e.target.value)}
                              placeholder="Lý do chưa trả (VD: Hẹn chuyển khoản sau)..."
                              disabled={saving}
                              className="h-11 w-full rounded-xl border border-rose-400/50 bg-[#1c1204]/90 px-3.5 py-2 text-sm font-medium text-rose-100 placeholder-rose-200/60 outline-none focus:border-rose-400 focus:ring-1 focus:ring-rose-400"
                            />
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-extrabold text-amber-100">
                                  Tiền trả lại khách (VND)
                                </span>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={changeAmountInput}
                                  onChange={(e) => {
                                    checkoutPaymentAttemptRef.current = null;
                                    setChangeAmountInput(formatNumberInput(e.target.value));
                                  }}
                                  placeholder="0"
                                  disabled={saving}
                                  aria-label="Tiền trả lại khách (VND)"
                                  className="h-11 w-40 rounded-xl border border-[#d4af37]/70 bg-[#1c1204] px-3 py-1.5 text-right text-base font-black tabular-nums text-[#ffe270] placeholder-[#ffe270]/50 outline-none focus:border-[#fbbf24] focus:ring-1 focus:ring-[#fbbf24]"
                                />
                              </div>
                              {Number(changeAmountInput.replace(/\D/g, "")) > 0 ? (
                                <p className="text-xs text-amber-200/90 text-pretty">
                                  Hiển thị ở cột Khách trả lại trên Sổ doanh thu, không làm thay đổi doanh thu thực tế.
                                </p>
                              ) : null}
                            </div>

                            <PaymentMethodSplitInput
                              label="Phương thức thanh toán"
                              value={paymentSplit}
                              onChange={(next) => {
                                checkoutPaymentAttemptRef.current = null;
                                setPaymentSplit(next);
                              }}
                              totalAmount={computedTotal}
                              allowedMethods={["CASH", "BANK_TRANSFER"]}
                              currency={currency}
                              variant="gold-dark"
                              compact
                              disabled={saving}
                              idPrefix="billing-single-payment"
                            />
                          </div>
                        )}
                      </div>
                    ) : canManage && computedTotal === 0 ? (
                      <div className="space-y-3 border-t border-[#d4af37]/25 pt-2.5">
                        {refundDue > 0 ? (
                          <div className="rounded-xl border border-sky-400/50 bg-sky-950/50 p-2.5 text-xs font-semibold text-sky-200 text-pretty">
                            Khách đã đặt cọc / trả trước dư {formatMoney(refundDue, currency)} so với tổng chi phí.
                          </div>
                        ) : (
                          <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/50 p-2.5 text-xs font-semibold text-emerald-200 text-pretty">
                            Khách đã thanh toán đủ 100% chi phí. Không còn số dư cần thu thêm.
                          </div>
                        )}

                        <label className="inline-flex items-center gap-2 cursor-pointer text-xs sm:text-sm font-bold text-sky-200">
                          <input
                            type="checkbox"
                            checked={isRefundToGuest}
                            onChange={(e) => {
                              checkoutPaymentAttemptRef.current = null;
                              setRefundOverride(e.target.checked);
                            }}
                            disabled={saving}
                            className="h-4 w-4 rounded border-sky-400/70 bg-[#1c1204] text-sky-500 focus:ring-sky-400"
                          />
                          <span>Khách sạn trả lại khách</span>
                        </label>

                        {isRefundToGuest ? (
                          <div className="space-y-2.5 rounded-xl border border-sky-400/50 bg-sky-950/40 p-3">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-extrabold text-sky-100">
                                Số tiền trả lại
                              </span>
                              <input
                                type="text"
                                inputMode="numeric"
                                value={
                                  refundAmountInput ??
                                  (refundDue > 0 ? formatNumberInput(refundDue) : "")
                                }
                                onChange={(e) => {
                                  checkoutPaymentAttemptRef.current = null;
                                  setRefundAmountInput(formatNumberInput(e.target.value));
                                }}
                                placeholder={refundDue > 0 ? formatNumberInput(refundDue) : "Nhập số tiền"}
                                disabled={saving}
                                className="h-11 w-40 rounded-xl border border-sky-400/70 bg-[#1c1204] px-3 py-1.5 text-right text-base font-black text-sky-200 placeholder-sky-200/50 outline-none focus:border-sky-400 focus:ring-1 focus:ring-sky-400"
                              />
                            </div>

                            <PaymentMethodSplitInput
                              label="Phương thức trả lại"
                              value={refundSplit}
                              onChange={(next) => {
                                checkoutPaymentAttemptRef.current = null;
                                setRefundSplit(next);
                              }}
                              totalAmount={effectiveRefundAmount}
                              allowedMethods={["CASH", "BANK_TRANSFER"]}
                              currency={currency}
                              variant="gold-dark"
                              compact
                              disabled={saving}
                              idPrefix="billing-single-refund"
                            />

                            <input
                              type="text"
                              value={refundNote}
                              onChange={(e) => setRefundNote(e.target.value)}
                              placeholder="Ghi chú hoàn tiền (VD: Trả lại tiền cọc dư)..."
                              disabled={saving}
                              className="h-11 w-full rounded-xl border border-sky-400/40 bg-[#1c1204]/90 px-3.5 py-2 text-sm font-medium text-sky-100 placeholder-sky-200/60 outline-none focus:border-sky-400 focus:ring-1 focus:ring-sky-400"
                            />
                          </div>
                        ) : refundDue > 0 ? (
                          <div className="rounded-xl border border-amber-400/50 bg-amber-950/50 p-2.5 text-xs font-semibold text-amber-200 text-pretty">
                            Chưa trả lại ngay: Khoản dư cọc {formatMoney(refundDue, currency)} sẽ được ghi nhận là số âm (-{formatMoney(refundDue, currency)}) ở cột Còn nợ trên Sổ doanh thu với trạng thái KS nợ khách để theo dõi hoàn sau.
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </>
                )}

              </dl>
            </div>

            {/* Chân ghim cố định cho nút thao tác chính (Sticky Action Footer) */}
            <div className="shrink-0 border-t border-[#d4af37]/40 bg-[#140c03] p-3 shadow-[0_-4px_16px_rgba(0,0,0,0.5)] space-y-2.5">
              {selectedFolio?.status === "CLOSED" ? (
                <>
                  {(canManageRoomStatus || canConfirmRoomReady) && closedFolioRoomId ? (() => {
                    const freshStatus = (closedFolioLiveRoom?.status ?? "").toUpperCase();
                    const canClickAvailable =
                      freshStatus === "PROCESSING" ? canConfirmRoomReady : canManageRoomStatus;
                    return (
                    <div className="rounded-xl border border-[#d4af37]/30 bg-[#1c1204]/90 p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-[#ffe270]/80">
                          Trạng thái phòng hiện tại
                        </span>
                        <span className="rounded-md bg-[#2a1c08] border border-[#d4af37]/40 px-2 py-0.5 font-extrabold text-[#ffe270] whitespace-nowrap">
                          {(() => {
                            if (freshStatus === "PROCESSING" || freshStatus === "DIRTY") return "Đang dọn";
                            if (freshStatus === "AVAILABLE") return "Trống";
                            if (freshStatus === "BLOCKED" || freshStatus === "MAINTENANCE") return "Đã khóa";
                            if (freshStatus === "OCCUPIED") return "Đang ở";
                            return closedFolioRoomQuery.isLoading ? "Đang tải..." : "Chờ cập nhật";
                          })()}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          disabled={
                            !canManageRoomStatus ||
                            updatingClosedRoomStatus ||
                            freshStatus === "PROCESSING"
                          }
                          onClick={() => void handleUpdateClosedRoomStatus("PROCESSING")}
                          className="inline-flex min-h-[36px] items-center justify-center rounded-lg border border-amber-400/50 bg-amber-950/60 hover:bg-amber-900/80 px-2 py-1.5 text-xs font-bold text-amber-200 transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                        >
                          Đang dọn
                        </button>
                        <button
                          type="button"
                          disabled={
                            !canClickAvailable ||
                            updatingClosedRoomStatus ||
                            freshStatus === "AVAILABLE"
                          }
                          onClick={() => void handleUpdateClosedRoomStatus("AVAILABLE")}
                          className="inline-flex min-h-[36px] items-center justify-center rounded-lg border border-emerald-400/50 bg-emerald-950/60 hover:bg-emerald-900/80 px-2 py-1.5 text-xs font-bold text-emerald-200 transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                        >
                          Trống
                        </button>
                        <button
                          type="button"
                          disabled={
                            !canManageRoomStatus ||
                            updatingClosedRoomStatus ||
                            freshStatus === "BLOCKED" ||
                            freshStatus === "MAINTENANCE"
                          }
                          onClick={() => void handleUpdateClosedRoomStatus("BLOCKED")}
                          className="inline-flex min-h-[36px] items-center justify-center rounded-lg border border-rose-400/50 bg-rose-950/60 hover:bg-rose-900/80 px-2 py-1.5 text-xs font-bold text-rose-200 transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                        >
                          Khóa phòng
                        </button>
                      </div>
                    </div>
                    );
                  })() : null}
                  <button
                    type="button"
                    onClick={async () => {
                      const invoiceId = getFolioInvoiceId(selectedFolio);
                      if (!invoiceId) {
                        await showWarningAlert(
                          "Chưa tìm thấy hóa đơn",
                          "Phòng đã hoàn tất trả phòng nhưng chưa có mã hóa đơn lưu trữ.",
                        );
                        return;
                      }
                      const result = await showConfirmDialog({
                        icon: "question",
                        title: "Xem hóa đơn lưu trú?",
                        details: [
                          { label: "Phòng", value: displayRoom(selectedFolio) },
                          { label: "Mã hóa đơn", value: invoiceId },
                        ],
                        text: "Chuyển sang trang xem & in hóa đơn chi tiết.",
                        confirmText: "Xem hóa đơn",
                        cancelText: "Hủy bỏ",
                      });
                      if (result.isConfirmed) {
                        router.push(
                          `${resolvedInvoiceBasePath}/${encodeURIComponent(invoiceId)}`,
                        );
                      }
                    }}
                    disabled={!selectedFolioId}
                    className="w-full inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#fbbf24] via-[#f59e0b] to-[#d97706] px-4 text-sm sm:text-base font-black text-[#1c1204] shadow-xl shadow-amber-950/60 transition hover:from-[#f59e0b] hover:to-[#b45309] active:scale-[0.99] disabled:opacity-50 cursor-pointer"
                  >
                    <VsIcon name="description" className="text-xl" />
                    Xem &amp; Xuất hóa đơn
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => void issueInvoiceAndCollect()}
                  disabled={
                    !selectedFolioId ||
                    !selectedFolio ||
                    !canManage ||
                    loading ||
                    !activeSummary ||
                    saving
                  }
                  className={`w-full inline-flex h-12 items-center justify-center gap-2 rounded-xl px-4 text-sm sm:text-base font-black shadow-xl transition active:scale-[0.99] disabled:opacity-50 cursor-pointer text-balance ${
                    computedTotal > 0 && effectiveIsGuestUnpaid
                      ? "bg-gradient-to-r from-rose-600 to-rose-700 text-white shadow-rose-950/60 hover:from-rose-700 hover:to-rose-800"
                      : isRefundToGuest
                        ? "bg-gradient-to-r from-sky-500 to-sky-600 text-white shadow-sky-950/60 hover:from-sky-600 hover:to-sky-700"
                        : "bg-gradient-to-r from-[#fbbf24] via-[#f59e0b] to-[#d97706] text-[#1c1204] shadow-amber-950/60 hover:from-[#f59e0b] hover:to-[#b45309]"
                  }`}
                >
                  <VsIcon
                    name={saving ? "sync" : "payments"}
                    className={`text-xl ${saving ? "animate-spin" : ""}`}
                  />
                  {saving
                    ? "Đang xử lý trả phòng..."
                    : computedTotal > 0 && effectiveIsGuestUnpaid
                      ? "Xác nhận công nợ & Trả phòng"
                      : isRefundToGuest
                        ? "Xác nhận trả lại khách & Trả phòng"
                        : computedTotal === 0 && refundDue > 0
                          ? "Hoàn tất (giữ lại dư cọc)"
                          : computedTotal === 0
                            ? "Hoàn tất trả phòng"
                            : "Thanh toán & Trả phòng"}
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </aside>

      {/* MODAL SOI CHI TIẾT PHÒNG IN-PLACE (BOX NGANG CĂN GIỮA MÀN HÌNH CHUẨN VIETSAGE) */}
      {previewFolioId && previewFolioItem ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="relative w-full max-w-4xl max-h-[90vh] bg-white rounded-2xl shadow-2xl flex flex-col overflow-hidden border border-[var(--outline-variant)]">
            {/* Modal Header */}
            <div className="flex items-center justify-between p-4 border-b border-[var(--outline-variant)] bg-[var(--surface-container-lowest,#fdfbf7)] shrink-0">
              <div className="flex items-center gap-3">
                <span className="rounded-xl bg-[var(--primary)] px-3 py-1 text-sm font-black text-white shadow-xs">
                  {displayRoom(previewFolioItem)}
                </span>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-black text-[var(--primary)]">
                      {displayGuest(previewFolioItem)}
                    </h3>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-xs font-extrabold whitespace-nowrap ${
                        getStatusBadge(previewFolioItem.status).colorClass
                      }`}
                    >
                      {getStatusBadge(previewFolioItem.status).label}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--on-surface-variant)] font-mono font-bold">
                    Mã hóa đơn: {previewFolioItem.folioNumber ?? previewFolioItem.id}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewFolioId(null)}
                className="h-8 w-8 rounded-full bg-[var(--surface-container-low)] hover:bg-gray-200 flex items-center justify-center text-slate-700 transition cursor-pointer"
              >
                <VsIcon name="close" className="text-lg" />
              </button>
            </div>

            {/* Modal Content */}
            <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
              {previewFolioLoading ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs font-bold text-[var(--on-surface-variant)]">
                  <VsIcon name="progress_activity" className="animate-spin text-2xl text-[var(--primary)]" />
                  <span>Đang tải dữ liệu chi tiết phòng...</span>
                </div>
              ) : (
                <>
                  {/* Tóm tắt chỉ số nhanh của phòng */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-3 shadow-2xs">
                      <p className="text-xs font-bold text-[var(--on-surface-variant)]">Tiền phòng ({previewFolioMetrics.nights} đêm)</p>
                      <p className="text-base font-black text-[var(--primary)] mt-1">
                        {formatMoney(
                          previewFolioMetrics.roomCharge,
                          previewFolioItem.currency ?? "VND",
                        )}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-3 shadow-2xs">
                      <p className="text-xs font-bold text-[var(--on-surface-variant)]">Dịch vụ &amp; Minibar</p>
                      <p className="text-base font-black text-amber-900 mt-1">
                        {formatMoney(
                          previewFolioMetrics.serviceCharge,
                          previewFolioItem.currency ?? "VND",
                        )}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[var(--outline-variant)] bg-emerald-50/50 p-3 shadow-2xs">
                      <p className="text-xs font-bold text-emerald-900">Tổng cộng phòng này</p>
                      <p className="text-base font-black text-emerald-700 mt-1">
                        {formatMoney(
                          previewFolioMetrics.total,
                          previewFolioItem.currency ?? "VND",
                        )}
                      </p>
                    </div>
                  </div>

                  {/* Danh sách mục chi phí trong Folio */}
                  <div className="rounded-xl border border-[var(--outline-variant)] overflow-hidden">
                    <div className="bg-[var(--surface-container-low,#f4efe6)] px-3.5 py-2 text-xs font-black uppercase text-[var(--on-surface-variant)] border-b border-[var(--outline-variant)]">
                      Danh mục khoản phí phát sinh ({previewFolioItems.length} mục)
                    </div>
                    {previewFolioItems.length === 0 ? (
                      <div className="p-6 text-center text-xs text-[var(--on-surface-variant)]">
                        Không có dịch vụ phát sinh ngoài tiền phòng cơ bản.
                      </div>
                    ) : (
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="border-b border-[var(--outline-variant)]/60 bg-white font-bold text-[var(--on-surface-variant)]">
                          <tr>
                            <th className="py-2 px-3">Loại phí / Tên mục</th>
                            <th className="py-2 px-2 text-center">SL</th>
                            <th className="py-2 px-3 text-right">Đơn giá</th>
                            <th className="py-2 px-3 text-right">Thành tiền</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--outline-variant)]/40">
                          {previewFolioItems.map((item) => (
                            <tr key={item.id} className="hover:bg-slate-50/80">
                              <td className="py-2 px-3 font-semibold text-[var(--primary)]">
                                {item.nameSnapshot || item.description || item.itemType}
                              </td>
                              <td className="py-2 px-2 text-center text-slate-600 font-bold">
                                {item.quantity ?? 1}
                              </td>
                              <td className="py-2 px-3 text-right text-slate-700">
                                {formatMoney(toNumber(item.unitPriceSnapshot), previewFolioItem.currency ?? "VND")}
                              </td>
                              <td className="py-2 px-3 text-right font-black text-[var(--primary)]">
                                {formatMoney(toNumber(item.totalSnapshot), previewFolioItem.currency ?? "VND")}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-end p-3.5 border-t border-[var(--outline-variant)] bg-[var(--surface-container-lowest,#fdfbf7)] shrink-0 gap-2">
              {previewFolioItem?.invoiceId || (previewFolioSummary as FolioListItem | null)?.invoiceId ? (
                <button
                  type="button"
                  onClick={() => {
                    const invId =
                      previewFolioItem?.invoiceId || (previewFolioSummary as FolioListItem | null)?.invoiceId;
                    if (invId) {
                      setPreviewFolioId(null);
                      router.push(
                        `${resolvedInvoiceBasePath}/${encodeURIComponent(invId)}`,
                      );
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-black shadow-xs transition flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <VsIcon name="print" className="text-sm" />
                  <span>In hóa đơn phòng này</span>
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setPreviewFolioId(null)}
                className="px-4 py-2 rounded-xl bg-[var(--primary)] text-white text-xs font-bold hover:opacity-90 transition cursor-pointer"
              >
                Đóng chi tiết
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
