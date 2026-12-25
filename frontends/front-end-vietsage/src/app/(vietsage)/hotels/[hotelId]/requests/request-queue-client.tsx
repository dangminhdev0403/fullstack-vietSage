"use client";
/* eslint-disable react-hooks/exhaustive-deps -- queue subscriptions intentionally follow the selected inbox snapshot. */

import {
  type FormEvent,
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useOwnerRequestRealtime } from "@/features/request-realtime/use-owner-request-realtime";
import { invalidateHotelRequestRealtimeQueries } from "@/features/hotel-ops/utils/invalidate-hotel-realtime-queries";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { formatVnDateInput } from "@/components/ui/vi-date-input";
import {
  DataTable,
  type DataTableColumn,
} from "@/components/ui/data-table";
import { HttpError } from "@/core/http/http-error";
import { useRequestQueueActions } from "@/features/hotel-ops/hooks/use-request-queue-actions";
import { normalizeDayFilter, parseRequestSort } from "@/features/hotel-ops/utils/request-date-filter";
import type { GuestRequestStatus } from "@/features/guest-os/types/guest-os-contract";
import type {
  HotelGuestRequest,
  HotelServiceItem,
  StaffRequestAction,
  StaffRequestListItem,
  StaffRequestSummaryResponse,
} from "@/features/hotel-ops/types/hotel-ops-contract";
import { hotelRequestStatuses } from "@/features/hotel-ops/types/hotel-ops-contract";
import {
  formatOpsDateTime,
  getRequestTitle,
  requestPriorityLabelMap,
  requestStatusLabelMap,
  statusTone,
} from "@/features/hotel-ops/utils/hotel-ops-display";
import { localPartnersResource } from "@/features/local-partners/resources/local-partners-resource";
import type { HotelMarketplaceOrder } from "@/features/local-partners/types/local-partners-contract";
import {
  calculateOrderFinancials,
  getCanonicalOrderItems,
  isTerminalOrderStatus,
} from "@/features/marketplace/utils/marketplace-unit";
import { printMarketplaceVoucherTicket } from "@/features/marketplace/utils/print-voucher";
import { showConfirmDialog } from "@/libs/swal";

type RequestQueueLabels = {
  allStatuses: string;
  roomNumberPlaceholder: string;
  allServiceItems: string;
  assignedUserIdPlaceholder: string;
  filterButton: string;
  requestCountSuffix: string;
  manageCatalog: string;
  room: string;
  guest: string;
  service: string;
  category: string;
  quantity: string;
  priority: string;
  status: string;
  assigned: string;
  created: string;
  unassigned: string;
  emptyState: string;
  closeDetail: string;
  requestDetail: string;
  reservationCode: string;
  details: string;
  actionNote: string;
  assignmentNote: string;
  timelineNote: string;
  staffUserId: string;
  statusActions: string;
  assignment: string;
  timeline: string;
  saveAssignment: string;
  unassign: string;
  noTimeline: string;
  guestVisibleNoteHelp: string;
  openRequest: string;
  loadingDetail: string;
  operationError: string;
};

type RequestQueueClientProps = {
  hotelId: string;
  requests: StaffRequestListItem[];
  total: number;
  summary: StaffRequestSummaryResponse;
  serviceItems?: HotelServiceItem[];
  initialFilters: Record<string, string>;
  basePath?: string;
  serviceCatalogPath?: string;
  canManageServices?: boolean;
  ownerApiBasePath?: string;
  labels?: Partial<RequestQueueLabels>;
  detailMode?: "page" | "modal";
  initialDetailRequestId?: string;
  initialHighlightOrderId?: string;
  page?: number;
  pageSize?: number;
  pageSizeOptions?: number[];
  readOnly?: boolean;
};

const defaultLabels: RequestQueueLabels = {
  allStatuses: "Tất cả trạng thái",
  roomNumberPlaceholder: "Số phòng",
  allServiceItems: "Tất cả dịch vụ",
  assignedUserIdPlaceholder: "Mã nhân viên phụ trách",
  filterButton: "Lọc",
  requestCountSuffix: "yêu cầu",
  manageCatalog: "Quản lý dịch vụ",
  room: "Phòng",
  guest: "Khách hàng",
  service: "Dịch vụ",
  category: "Danh mục",
  quantity: "SL",
  priority: "Độ ưu tiên",
  status: "Trạng thái",
  assigned: "Phụ trách",
  created: "Ngày tạo",
  unassigned: "Chưa phân công",
  emptyState: "Hiện chưa có yêu cầu dịch vụ nào phù hợp.",
  closeDetail: "Đóng",
  requestDetail: "Chi tiết yêu cầu",
  reservationCode: "Mã đặt phòng",
  details: "Ghi chú khách hàng",
  actionNote: "Ghi chú gửi khách hàng",
  assignmentNote: "Ghi chú phân công",
  timelineNote: "Ghi chú nhật ký",
  staffUserId: "Mã nhân viên",
  statusActions: "Thao tác",
  assignment: "Phân công xử lý",
  timeline: "Nhật ký tiến trình",
  saveAssignment: "Lưu phân công",
  unassign: "Bỏ phân công",
  noTimeline: "Chưa có sự kiện tiến trình nào.",
  guestVisibleNoteHelp: "Ghi chú sẽ hiển thị tức thời tới khách hàng.",
  openRequest: "Mở yêu cầu",
  loadingDetail: "Đang tải chi tiết yêu cầu...",
  operationError: "Không thể cập nhật yêu cầu này.",
};

const actionMeta: Record<
  StaffRequestAction,
  {
    label: string;
    status: GuestRequestStatus;
    note: string;
    icon: string;
    className: string;
  }
> = {
  ACCEPT: {
    label: "Tiếp nhận",
    status: "ACKNOWLEDGED",
    note: "Chúng tôi đã tiếp nhận yêu cầu.",
    icon: "check",
    className:
      "border border-blue-200/80 bg-blue-50/80 text-blue-700 hover:bg-blue-100 hover:border-blue-300 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60",
  },
  COMPLETE: {
    label: "Hoàn thành",
    status: "COMPLETED",
    note: "Yêu cầu của quý khách đã được hoàn thành.",
    icon: "task_alt",
    className:
      "border border-emerald-200/80 bg-emerald-50/80 text-emerald-700 hover:bg-emerald-100 hover:border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60",
  },
  REJECT: {
    label: "Từ chối",
    status: "REJECTED",
    note: "Rất tiếc, dịch vụ này hiện không thể thực hiện.",
    icon: "block",
    className:
      "border border-rose-200/80 bg-rose-50/80 text-rose-700 hover:bg-rose-100 hover:border-rose-300 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60",
  },
  CANCEL: {
    label: "Hủy",
    status: "CANCELLED",
    note: "Yêu cầu đã được hủy theo thỏa thuận.",
    icon: "close",
    className:
      "border border-zinc-200/80 bg-zinc-50/80 text-zinc-700 hover:bg-zinc-100 hover:border-zinc-300 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700",
  },
};

const statusActions: Record<GuestRequestStatus, StaffRequestAction[]> = {
  PENDING: ["ACCEPT", "REJECT", "CANCEL"],
  ACKNOWLEDGED: ["COMPLETE", "REJECT", "CANCEL"],
  COMPLETED: [],
  CANCELLED: [],
  REJECTED: [],
};

function scrollHighlightedRowIntoView(rowId: string) {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const escapedId =
    typeof CSS !== "undefined" && typeof CSS.escape === "function"
      ? CSS.escape(rowId)
      : rowId.replace(/"/g, '\\"');
  const rowEl = document.querySelector<HTMLElement>(`tr[data-row-id="${escapedId}"]`);
  if (!rowEl) return;
  const prefersReducedMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  rowEl.scrollIntoView({
    behavior: prefersReducedMotion ? "auto" : "smooth",
    block: "center",
  });
}

function formatDayFilterValue(value: string | undefined): string {
  if (!value) return "";
  const trimmed = value.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(trimmed);
  if (!isoMatch) return trimmed;

  return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
}

function toFilterState(
  initialFilters: Record<string, string>,
): Record<string, string> {
  return {
    ...initialFilters,
    from: formatDayFilterValue(initialFilters.from),
    to: formatDayFilterValue(initialFilters.to),
  };
}

function getHttpErrorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof HttpError)) return fallback;
  if (error.status === 403) {
    return "Bạn không có quyền thực hiện thao tác này.";
  }
  const data = error.data;
  if (data && typeof data === "object") {
    if ("message" in data && typeof (data as { message: unknown }).message === "string") {
      return (data as { message: string }).message;
    }
    if ("data" in data) {
      const detail = (data as { data?: { detail?: unknown } }).data?.detail;
      if (typeof detail === "string") return detail;
    }
  }

  return error.message;
}

type RequestSortKey = ReturnType<typeof parseRequestSort>["sortBy"];

function isCheckedOutRequest(
  request: Partial<Pick<StaffRequestListItem, "checkedOutAt" | "stayStatus">>,
): boolean {
  return Boolean(request.checkedOutAt) || request.stayStatus === "CHECKED_OUT";
}

function requestToListItem(request: HotelGuestRequest): StaffRequestListItem {
  return {
    id: request.id,
    displayName: getRequestTitle(request),
    status: request.status,
    priority: request.priority,
    quantity: 1,
    description: request.details,
    latestNote: null,
    createdAt: request.createdAt,
    roomNumber: request.room?.roomNumber ?? "-",
    guestName: request.stay?.guestDisplayName ?? null,
    categoryName: request.serviceItem?.category?.name ?? null,
    assignedToName:
      request.assignedToUser?.name ?? request.assignedToUserId ?? null,
    stayStatus: request.stay?.status ?? undefined,
    checkedOutAt: request.stay?.checkedOutAt ?? undefined,
    actions: statusActions[request.status] ?? [],
  };
}

export function RequestQueueClient({
  hotelId,
  requests,
  total,
  serviceItems = [],
  initialFilters,
  basePath = `/hotels/${hotelId}/requests`,
  serviceCatalogPath = `/hotels/${hotelId}/services`,
  canManageServices = true,
  ownerApiBasePath,
  labels,
  page,
  pageSize,
  pageSizeOptions = [10, 20, 50],
  readOnly = false,
  initialDetailRequestId,
  initialHighlightOrderId,
}: RequestQueueClientProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const mergedLabels = { ...defaultLabels, ...labels };
  const [filters, setFilters] = useState(() => toFilterState(initialFilters));
  const [isFilterExpanded, setIsFilterExpanded] = useState<boolean>(() =>
    Boolean(
      initialFilters.status ||
        initialFilters.roomNumber ||
        initialFilters.priority ||
        initialFilters.serviceItemId ||
        initialFilters.from ||
        initialFilters.to,
    ),
  );
  const sortState = parseRequestSort(filters.sortBy, filters.sortDirection);
  const [liveRequestChanges, setLiveRequestChanges] = useState<
    Record<string, Partial<StaffRequestListItem> & { id: string }>
  >({});
  const normalizeInitialTab = (
    tabValue?: string,
  ): "HOTEL_REQUESTS" | "EXTERNAL_ORDERS" | "ALL" => {
    if (!tabValue) return "HOTEL_REQUESTS";
    const lower = tabValue.toLowerCase();
    if (lower === "external" || lower === "external_orders")
      return "EXTERNAL_ORDERS";
    if (lower === "all") return "ALL";
    return "HOTEL_REQUESTS";
  };

  const [inboxTab, setInboxTab] = useState<
    "HOTEL_REQUESTS" | "EXTERNAL_ORDERS" | "ALL"
  >(() => normalizeInitialTab(initialFilters.tab));
  const [externalPage, setExternalPage] = useState(1);
  const [externalPageSize, setExternalPageSize] = useState(10);
  const [externalSearch, setExternalSearch] = useState(initialFilters.q ?? "");
  const [highlightedRequestId, setHighlightedRequestId] = useState<string | null>(
    initialDetailRequestId ?? null,
  );
  const [highlightedOrderId, setHighlightedOrderId] = useState<string | null>(
    initialHighlightOrderId ?? null,
  );
  const [pendingActionKey, setPendingActionKey] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      setExternalSearch(filters.q?.trim() ?? "");
      setExternalPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [filters.q]);

  function selectInboxTab(nextTab: "HOTEL_REQUESTS" | "EXTERNAL_ORDERS" | "ALL") {
    setInboxTab(nextTab);
    setFilters((prev) => ({
      ...prev,
      tab: nextTab === "HOTEL_REQUESTS" ? "" : nextTab === "EXTERNAL_ORDERS" ? "external" : "all",
    }));
    const params = new URLSearchParams(window.location.search);
    if (nextTab === "HOTEL_REQUESTS") {
      params.delete("tab");
    } else if (nextTab === "EXTERNAL_ORDERS") {
      params.set("tab", "external");
    } else {
      params.set("tab", "all");
    }
    const nextUrl = `${basePath}${params.size ? `?${params.toString()}` : ""}`;
    if (nextTab === "EXTERNAL_ORDERS") {
      window.history.pushState({}, "", nextUrl);
    } else {
      router.push(nextUrl, { scroll: false });
    }
  }

  useEffect(() => {
    function onPopState() {
      const params = new URLSearchParams(window.location.search);
      const reqId = params.get("requestId");
      const ordId = params.get("orderId");
      if (reqId) setHighlightedRequestId(reqId);
      if (ordId) setHighlightedOrderId(ordId);
      const tabParam = params.get("tab");
      setInboxTab(normalizeInitialTab(tabParam ?? undefined));
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (initialDetailRequestId) {
      queueMicrotask(() => setHighlightedRequestId(initialDetailRequestId));
    }
  }, [initialDetailRequestId]);

  useEffect(() => {
    if (initialHighlightOrderId) {
      queueMicrotask(() => setHighlightedOrderId(initialHighlightOrderId));
    }
  }, [initialHighlightOrderId]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const reqId = params.get("requestId");
    const ordId = params.get("orderId");
    const tabParam = params.get("tab");

    if (reqId || ordId) {
      const url = new URL(window.location.href);
      url.searchParams.delete("requestId");
      url.searchParams.delete("orderId");
      window.history.replaceState({}, "", url.pathname + (url.search ? url.search : ""));
    }

    queueMicrotask(() => {
      if (reqId) {
        setHighlightedRequestId(reqId);
      }
      if (ordId) {
        setHighlightedOrderId(ordId);
      }
      if (tabParam) {
        const normalized = normalizeInitialTab(tabParam);
        setInboxTab((prev) => (prev === normalized ? prev : normalized));
      }
    });
  }, []);

  useEffect(() => {
    function handleOpenRequest(event: Event) {
      const customEvent = event as CustomEvent<{ requestId?: string; hotelId?: string }>;
      const targetRequestId = customEvent.detail?.requestId;
      selectInboxTab("HOTEL_REQUESTS");
      setFilters((prev) => ({
        ...prev,
        status: "",
        roomNumber: "",
        q: "",
      }));
      if (targetRequestId) {
        setHighlightedRequestId(targetRequestId);
        const url = new URL(window.location.href);
        url.searchParams.delete("requestId");
        url.searchParams.delete("tab");
        window.history.replaceState({}, "", url.pathname + (url.search ? url.search : ""));
      }
    }
    window.addEventListener("vietsage:open-request", handleOpenRequest);
    return () => window.removeEventListener("vietsage:open-request", handleOpenRequest);
  }, []);

  const partnerQueries = localPartnersResource.bind({ hotelId }).queries;
  const externalOrdersQuery = useQuery({
    ...partnerQueries.marketplaceOrderPage.options({
      page: externalPage,
      limit: externalPageSize,
      q: externalSearch,
      status: filters.status || undefined,
      roomNumber: filters.roomNumber?.trim() || undefined,
      from: normalizeDayFilter(filters.from, "start"),
      to: normalizeDayFilter(filters.to, "end"),
    }),
    enabled: inboxTab !== "HOTEL_REQUESTS",
  });
  const externalOrders = useMemo(() => externalOrdersQuery.data?.items ?? [], [externalOrdersQuery.data]);
  const externalTotal = externalOrdersQuery.data?.total;

  useEffect(() => {
    function handleOpenExternalOrder(event: Event) {
      const customEvent = event as CustomEvent<{ orderId?: string; hotelId?: string }>;
      selectInboxTab("EXTERNAL_ORDERS");
      setFilters((prev) => ({
        ...prev,
        status: "",
        roomNumber: "",
        q: "",
      }));
      setExternalPage(1);
      if (customEvent.detail?.orderId) {
        setHighlightedOrderId(customEvent.detail.orderId);
        const url = new URL(window.location.href);
        url.searchParams.delete("orderId");
        url.searchParams.set("tab", "external");
        window.history.replaceState({}, "", url.pathname + (url.search ? url.search : ""));
      }
    }
    window.addEventListener("vietsage:open-external-order", handleOpenExternalOrder);
    return () => window.removeEventListener("vietsage:open-external-order", handleOpenExternalOrder);
  }, [hotelId]);

  useEffect(() => {
    if (!highlightedRequestId) return;
    const rafId = window.requestAnimationFrame(() => {
      scrollHighlightedRowIntoView(highlightedRequestId);
    });
    const clearTimer = window.setTimeout(() => {
      setHighlightedRequestId((current) => (current === highlightedRequestId ? null : current));
    }, 6000);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(clearTimer);
    };
  }, [highlightedRequestId, requests.length]);

  useEffect(() => {
    if (!highlightedOrderId) return;
    const rafId = window.requestAnimationFrame(() => {
      scrollHighlightedRowIntoView(highlightedOrderId);
    });
    const clearTimer = window.setTimeout(() => {
      setHighlightedOrderId((current) => (current === highlightedOrderId ? null : current));
    }, 6000);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(clearTimer);
    };
  }, [highlightedOrderId, externalOrders.length]);

  useEffect(() => {
    startTransition(() => {
      setFilters(toFilterState(initialFilters));
      setInboxTab(normalizeInitialTab(initialFilters.tab));
    });
  }, [initialFilters]);

  const applyLiveRequestChange = useCallback(
    (request: Partial<StaffRequestListItem> & { id: string }) => {
      setLiveRequestChanges((currentChanges) => ({
        ...currentChanges,
        [request.id]: {
          ...currentChanges[request.id],
          ...request,
        },
      }));
    },
    [],
  );

  useEffect(() => {
    function handleLiveRequestCreated(event: Event) {
      const customEvent = event as CustomEvent<StaffRequestListItem>;
      if (customEvent.detail?.id) {
        applyLiveRequestChange(customEvent.detail);
      }
    }
    window.addEventListener("vietsage:live-request-created", handleLiveRequestCreated);
    return () => window.removeEventListener("vietsage:live-request-created", handleLiveRequestCreated);
  }, [applyLiveRequestChange]);

  const realtimeHandlers = useMemo(
    () => ({
      onCreated: (request: StaffRequestListItem) => {
        applyLiveRequestChange(request);
        router.refresh();
      },
      onUpdated: (request: Partial<StaffRequestListItem> & { id: string }) => {
        applyLiveRequestChange(request);
        router.refresh();
      },
      onAnswered: (request?: Partial<StaffRequestListItem> & { id?: string }) => {
        if (request?.id) {
          applyLiveRequestChange(request as Partial<StaffRequestListItem> & { id: string });
        }
        router.refresh();
      },
      onExternalOrderCreated: () => {
        void localPartnersResource.bind({ hotelId }).queries.marketplaceOrderPage.invalidateAll(queryClient);
        void externalOrdersQuery.refetch();
        router.refresh();
      },
      onExternalOrderStatusChanged: () => {
        void localPartnersResource.bind({ hotelId }).queries.marketplaceOrderPage.invalidateAll(queryClient);
        void externalOrdersQuery.refetch();
        router.refresh();
      },
      onExternalOrderHotelAcknowledged: () => {
        void localPartnersResource.bind({ hotelId }).queries.marketplaceOrderPage.invalidateAll(queryClient);
        void externalOrdersQuery.refetch();
        router.refresh();
      },
      onExternalOrderVoucherIssued: () => {
        void localPartnersResource.bind({ hotelId }).queries.marketplaceOrderPage.invalidateAll(queryClient);
        void externalOrdersQuery.refetch();
        router.refresh();
      },
      onReconnect: () => {
        void invalidateHotelRequestRealtimeQueries(queryClient, hotelId);
        void externalOrdersQuery.refetch();
        router.refresh();
      },
    }),
    [applyLiveRequestChange, externalOrdersQuery, hotelId, queryClient, router],
  );

  useOwnerRequestRealtime(hotelId, realtimeHandlers);

  const displayedRequests = useMemo(() => requests.map((request) => {
    const updated = liveRequestChanges[request.id];
    if (!updated) return request;
    const status = updated.status ?? request.status;
    return { ...request, ...updated, actions: statusActions[status] ?? [] };
  }), [requests, liveRequestChanges]);

  useEffect(() => {
    queueMicrotask(() => setLiveRequestChanges({}));
  }, [requests]);

  function syncUpdatedRequest(updated: HotelGuestRequest) {
    const listItem = requestToListItem(updated);
    applyLiveRequestChange(listItem);
    toast.dismiss(`hotel-ops-request-created-${updated.id}`);
    toast.dismiss(`owner-request-created-${updated.id}`);
    void invalidateHotelRequestRealtimeQueries(queryClient, hotelId);
    router.refresh();
  }

  const { status: statusMutation, completeOrder, cancelOrder } = useRequestQueueActions(
    ownerApiBasePath || `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/requests`,
    hotelId,
  );
  const isMutating = statusMutation.isPending || completeOrder.isPending || cancelOrder.isPending;

  function updateFilter(key: string, value: string) {
    const nextFilters = { ...filters, [key]: value };
    setFilters(nextFilters);
    pushFilters(nextFilters);
  }

  function _applyFilters(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
  }

  function resetFilters() {
    const nextFilters: Record<string, string> = {};
    if (inboxTab === "EXTERNAL_ORDERS") {
      nextFilters.tab = "external";
    } else if (inboxTab === "ALL") {
      nextFilters.tab = "all";
    }
    setFilters(nextFilters);
    pushFilters(nextFilters);
  }

  function pushFilters(nextFilters: Record<string, string>) {
    setExternalPage(1);
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(nextFilters)) {
      if (value.trim()) {
        params.set(key, value.trim());
      }
    }
    if (pageSize) {
      params.set("limit", String(pageSize));
    }
    if (typeof window !== "undefined") {
      const nextQuery = params.size ? `?${params.toString()}` : "";
      const href = `${basePath}${nextQuery}`;
      if (inboxTab === "EXTERNAL_ORDERS") {
        window.history.replaceState(null, "", href);
      } else {
        router.replace(href, { scroll: false });
      }
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      if ((filters.q ?? "") !== (initialFilters.q ?? "")) {
        pushFilters(filters);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [filters.q]);

  function getPaginationHref(nextPage: number, nextPageSize = pageSize) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value.trim()) {
        params.set(key, value.trim());
      }
    }
    params.set("page", String(nextPage));
    if (nextPageSize) {
      params.set("limit", String(nextPageSize));
    }
    return `${basePath}?${params.toString()}`;
  }

  function applyStatusFilter(status: GuestRequestStatus) {
    const nextFilters = {
      ...filters,
      status: filters.status === status ? "" : status,
    };
    setFilters(nextFilters);
    pushFilters(nextFilters);
  }

  async function updateStatusForRequest(
    targetRow: StaffRequestListItem,
    action: StaffRequestAction,
  ) {
    if (readOnly) return;

    const actionKey = `${targetRow.id}:${action}`;
    if (pendingActionKey) return;

    const meta = actionMeta[action];
    const note = meta.note;

    // 1-click instant execution for ACCEPT ("Tiếp nhận"); confirmation dialog for COMPLETE, REJECT, CANCEL
    if (action !== "ACCEPT") {
      const isNegativeAction =
        meta.status === "CANCELLED" || meta.status === "REJECTED";
      const confirmation = await showConfirmDialog({
        icon: isNegativeAction ? "warning" : "question",
        confirmVariant: isNegativeAction ? "danger" : "primary",
        title: `${meta.label} yêu cầu phòng ${targetRow.roomNumber}?`,
        details: [
          { label: "Dịch vụ", value: targetRow.displayName },
          {
            label: "Khách lưu trú",
            value: targetRow.guestName || "Khách lưu trú",
          },
        ],
        text: "Xác nhận cập nhật trạng thái yêu cầu của phòng này.",
        confirmText: meta.label,
        cancelText: "Quay lại",
      });

      if (!confirmation.isConfirmed) return;
    }

    setPendingActionKey(actionKey);
    try {
      const updated = await statusMutation.mutateAsync({
        requestId: targetRow.id,
        status: meta.status,
        note,
      });
      setHighlightedRequestId((current) =>
        current === targetRow.id ? null : current,
      );
      syncUpdatedRequest(updated);
      toast.success(
        `Đã ${meta.label.toLowerCase()} yêu cầu phòng ${targetRow.roomNumber}`,
      );
    } catch (error) {
      const message = getHttpErrorMessage(error, mergedLabels.operationError);
      toast.error(message);
    } finally {
      setPendingActionKey(null);
    }
  }

  const requestColumns: DataTableColumn<StaffRequestListItem>[] = [
    {
      key: "room",
      sortable: true,
      header: "Phòng / Khách",
      width: "flexible",
      cell: (request) => (
        <div className="flex min-h-11 flex-col justify-center">
          <span className="break-words font-bold text-slate-900">
            Phòng {request.roomNumber}
          </span>
          <span className="break-words text-sm font-normal text-slate-600">
            {request.guestName || "Khách lưu trú"}
          </span>
        </div>
      ),
    },
    {
      key: "service",
      sortable: true,
      header: mergedLabels.service,
      cell: (request) => {
        const cleanNote = request.description?.trim();
        const hasDistinctNote =
          Boolean(cleanNote) &&
          cleanNote?.toLowerCase() !== request.displayName.trim().toLowerCase();
        return (
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-slate-900">
                {request.displayName}
              </span>
              {request.quantity > 1 ? (
                <span className="inline-flex items-center rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-bold text-slate-700 whitespace-nowrap">
                  ×{request.quantity}
                </span>
              ) : null}
            </div>
            {hasDistinctNote ? (
              <p
                className="line-clamp-1 text-xs font-normal text-slate-500 text-pretty"
                title={cleanNote}
              >
                {cleanNote}
              </p>
            ) : null}
          </div>
        );
      },
    },
    {
      key: "status",
      sortable: true,
      header: mergedLabels.status,
      cell: (request) => (
        <div className="space-y-1">
          <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold whitespace-nowrap ${statusTone(request.status)}`}>
            {requestStatusLabelMap[request.status]}
          </span>
          {isCheckedOutRequest(request) ? (
            <p className="text-xs font-medium text-amber-800 whitespace-nowrap">Khách đã trả phòng</p>
          ) : request.priority === "URGENT" ? (
            <p className="text-xs font-semibold text-rose-700 whitespace-nowrap">{requestPriorityLabelMap.URGENT}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: "created",
      sortable: true,
      header: mergedLabels.created,
      cell: (request) => formatOpsDateTime(request.createdAt),
    },
    {
      key: "actions" as RequestSortKey,
      sortable: false,
      header: mergedLabels.statusActions,
      className: "whitespace-nowrap min-w-[220px]",
      cell: (request) => {
        const available =
          request.actions && request.actions.length > 0
            ? request.actions
            : statusActions[request.status] ?? [];
        if (readOnly || !available.length || isCheckedOutRequest(request))
          return <span className="text-xs text-slate-400">-</span>;
        return (
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            {available.map((action) => {
              const meta = actionMeta[action];
              const isRowActionPending =
                pendingActionKey === `${request.id}:${action}`;
              return (
                <button
                  key={action}
                  type="button"
                  disabled={isMutating || Boolean(pendingActionKey)}
                  onClick={(e) => {
                    e.stopPropagation();
                    void updateStatusForRequest(request, action);
                  }}
                  className={`inline-flex min-h-9 items-center justify-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-all duration-150 shadow-2xs hover:shadow-xs active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-1 disabled:opacity-50 cursor-pointer ${meta.className}`}
                >
                  <VsIcon
                    name={meta.icon}
                    className="text-xs opacity-75 shrink-0"
                  />
                  <span>{isRowActionPending ? "Đang xử lý..." : meta.label}</span>
                </button>
              );
            })}
          </div>
        );
      },
    },
  ];

  async function completeExternalOrder(order: HotelMarketplaceOrder) {
    if (isTerminalOrderStatus(order.status)) {
      toast.error("Đơn hàng đã ở trạng thái kết thúc.");
      return;
    }

    const items = getCanonicalOrderItems(order);
    const financials = calculateOrderFinancials(order, items);

    const isConfirmed = await showConfirmDialog({
      title: `Hoàn thành đơn #${order.orderNumber}?`,
      icon: "question",
      details: [
        { label: "Dịch vụ", value: `${order.serviceNameSnapshot}${items.length > 1 ? ` (+${items.length - 1} mục)` : ""}` },
        { label: "Khách / Phòng", value: `${order.stay?.guestDisplayName ?? "Khách lưu trú"} · P.${order.stay?.room?.roomNumber ?? "—"}` },
        { label: "Đối tác", value: order.serviceTenant?.serviceProfile?.displayName },
        { label: "Tạm tính đối tác", value: `${financials.partnerSubtotal.toLocaleString("vi-VN")} ${financials.currency}` },
        { label: "Tổng thu khách", value: `${financials.customerTotal.toLocaleString("vi-VN")} ${financials.currency}` },
      ],
      confirmText: "Hoàn thành",
      cancelText: "Quay lại",
    });

    if (!isConfirmed.isConfirmed) return;

    try {
      await completeOrder.mutateAsync({ orderId: order.id });
      toast.success("Hoàn thành đơn dịch vụ • Đã ghi hóa đơn");
    } catch (error) {
      toast.error(getHttpErrorMessage(error, "Không thể hoàn thành đơn hàng"));
    }
  }

  async function cancelExternalOrder(order: HotelMarketplaceOrder) {
    if (isTerminalOrderStatus(order.status) || order.status !== "PENDING") {
      toast.error("Chỉ có thể hủy đơn hàng đang chờ tiếp nhận.");
      return;
    }

    const items = getCanonicalOrderItems(order);
    const financials = calculateOrderFinancials(order, items);

    const isConfirmed = await showConfirmDialog({
      title: `Hủy đơn #${order.orderNumber}?`,
      icon: "warning",
      confirmVariant: "danger",
      details: [
        { label: "Dịch vụ", value: `${order.serviceNameSnapshot}${items.length > 1 ? ` (+${items.length - 1} mục)` : ""}` },
        { label: "Khách / Phòng", value: `${order.stay?.guestDisplayName ?? "Khách lưu trú"} · P.${order.stay?.room?.roomNumber ?? "—"}` },
        { label: "Đối tác", value: order.serviceTenant?.serviceProfile?.displayName },
        { label: "Giá trị đơn", value: `${financials.customerTotal.toLocaleString("vi-VN")} ${financials.currency}` },
      ],
      text: "Đơn sẽ bị hủy và thông báo tới đối tác, khách hàng.",
      confirmText: "Hủy đơn hàng",
      cancelText: "Quay lại",
    });

    if (!isConfirmed.isConfirmed) return;

    try {
      await cancelOrder.mutateAsync({ orderId: order.id });
      toast.success("Đã hủy đơn dịch vụ");
    } catch (error) {
      toast.error(getHttpErrorMessage(error, "Không thể hủy đơn hàng"));
    }
  }

  function openVoucherModal(order: HotelMarketplaceOrder) {
    if (
      !order.voucher?.voucherNumber &&
      order.hotelCoordinationStatus !== "VOUCHER_ISSUED"
    ) {
      toast.info("Chưa có mã phiếu cho đơn hàng này");
      return;
    }
    const items = getCanonicalOrderItems(order);
    const financials = calculateOrderFinancials(order, items);
    const totalQty = items.reduce((s, it) => s + (Number(it.quantity) || 1), 0);
    const serviceName =
      items.length > 1
        ? `${items[0].serviceName} (+${items.length - 1} mục khác)`
        : order.serviceNameSnapshot;

    printMarketplaceVoucherTicket({
      voucherCode: order.voucher?.voucherNumber ?? "VOUCHER",

      guestDisplayName: order.stay?.guestDisplayName ?? "Khách lưu trú",
      roomNumber: order.stay?.room?.roomNumber ?? "-",
      providerDisplayName:
        order.serviceTenant?.serviceProfile?.displayName ?? "Đối tác dịch vụ",
      orderNumber: order.orderNumber,
      serviceName,
      quantity: totalQty,
      totalAmount: financials.customerTotal,
      currency: financials.currency,
      guestNote: order.guestNote,
      items: items.map(({ serviceName, quantity, unitPrice }) => ({
        serviceName,
        quantity,
        unitPrice,
      })),
    });
  }

  const externalOrderColumns: DataTableColumn<HotelMarketplaceOrder>[] = [
    {
      key: "orderNumber",
      header: "Đơn dịch vụ",
      width: "flexible",
      cell: (order) => {
        const items = getCanonicalOrderItems(order);
        const extraItemsCount = items.length > 1 ? items.length - 1 : 0;
        const guestNote = order.guestNote?.trim();
        return (
          <div className="flex min-h-11 flex-col justify-center">
            <span className="break-words font-bold text-slate-900">
              {order.serviceNameSnapshot}
              {extraItemsCount > 0 ? ` (+${extraItemsCount} mục)` : ""}
            </span>
            <span
              className="line-clamp-1 text-xs font-medium text-slate-500"
              title={
                guestNote
                  ? `#${order.orderNumber} · ${guestNote}`
                  : `#${order.orderNumber}`
              }
            >
              #{order.orderNumber}
              {guestNote ? ` · ${guestNote}` : ""}
            </span>
          </div>
        );
      },
    },
    {
      key: "guestRoom",
      sortable: true,
      header: "Khách / Phòng",
      cell: (order) => (
        <div className="text-sm text-slate-800 font-medium py-1">
          <span className="inline-flex items-center rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-black text-indigo-950 border border-indigo-200 mr-1.5">
            Phòng {order.stay?.room?.roomNumber ?? "-"}
          </span>
          <span className="font-bold text-slate-900">
            {order.stay?.guestDisplayName ?? "Khách lưu trú"}
          </span>
        </div>
      ),
    },
    {
      key: "totalAmount",
      sortable: true,
      header: "Thanh toán",
      cell: (order) => {
        const financials = calculateOrderFinancials(order);
        return (
          <div className="py-1 space-y-0.5">
            <div className="font-black text-emerald-700 text-sm">
              {financials.customerTotal.toLocaleString("vi-VN")}{" "}
              {financials.currency}
            </div>
          </div>
        );
      },
    },
    {
      key: "status",
      sortable: true,
      header: "Trạng thái",
      cell: (order) => {
        if (order.status === "CANCELLED") {
          return (
            <span className="inline-flex items-center rounded-full bg-rose-50 px-3 py-1 text-xs font-bold text-rose-700 border border-rose-200 whitespace-nowrap">
              Đã hủy
            </span>
          );
        }

        if (order.status === "REJECTED") {
          return (
            <span className="inline-flex items-center rounded-full bg-rose-50 px-3 py-1 text-xs font-bold text-rose-700 border border-rose-200 whitespace-nowrap">
              Đối tác từ chối
            </span>
          );
        }

        if (order.status === "COMPLETED") {
          return (
            <span className="inline-flex items-center rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700 border border-emerald-200 whitespace-nowrap">
              Hoàn thành
            </span>
          );
        }

        if (order.status === "PENDING") {
          return (
            <span className="inline-flex items-center rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-700 border border-amber-200 whitespace-nowrap">
              Chờ đối tác duyệt
            </span>
          );
        }

        return (
          <span className="inline-flex items-center rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700 border border-blue-200 whitespace-nowrap">
            Đối tác đã tiếp nhận
          </span>
        );
      },
    },
    {
      key: "actions",
      sortable: false,
      header: "Thao tác",
      className: "whitespace-nowrap min-w-[100px]",
      cell: (order) => {
        if (readOnly) {
          return <span className="text-xs font-semibold text-slate-500">Chỉ xem</span>;
        }
        const isFinished = isTerminalOrderStatus(order.status);
        if (isFinished) {
          return <span className="text-xs font-medium text-slate-400">-</span>;
        }

        const isVoucherIssued = Boolean(
          order.voucher?.voucherNumber ||
          order.hotelCoordinationStatus === "VOUCHER_ISSUED",
        );

        return (
          <div
            className="flex items-center gap-1.5 py-1"
            onClick={(e) => e.stopPropagation()}
          >
            {order.status === "ACKNOWLEDGED" ? (
              <button
                type="button"
                disabled={isMutating}
                onClick={() => {
                  void completeExternalOrder(order);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-2xs hover:bg-emerald-700 active:scale-[0.97] transition-all disabled:opacity-50 whitespace-nowrap"
                title="Xác nhận đã nhận bàn giao từ đối tác và hoàn thành đơn"
              >
                <VsIcon name="task_alt" className="text-xs" />
                <span>Hoàn thành</span>
              </button>
            ) : order.status === "PENDING" ? (
              <button
                type="button"
                disabled={isMutating}
                onClick={() => {
                  void cancelExternalOrder(order);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 hover:border-rose-400 active:scale-[0.97] transition-all shadow-2xs disabled:opacity-50 whitespace-nowrap"
                title="Hủy đơn hàng"
              >
                <VsIcon name="close" className="text-xs" />
                <span>Hủy</span>
              </button>
            ) : null}
            {isVoucherIssued ? (
              <button
                type="button"
                disabled={isMutating}
                onClick={() => openVoucherModal(order)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 active:scale-[0.97] transition-all shadow-2xs disabled:opacity-50 whitespace-nowrap"
                title="Xem mã phiếu dịch vụ"
              >
                <VsIcon name="confirmation_number" className="text-xs" />
                <span>Xem phiếu</span>
              </button>
            ) : null}
          </div>
        );
      },
    },
  ];

  function requestTableHeader(external: boolean) {
    const isOwnerScope = basePath.startsWith("/owner/hotels/");
    const partnersPath = isOwnerScope ? `/owner/hotels/${hotelId}/partners` : null;
    const actionHref = external ? partnersPath : canManageServices ? serviceCatalogPath : null;
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <p className="text-sm font-semibold text-slate-600">
          {external ? `${externalTotal ?? 0} đơn đối tác` : `${total} yêu cầu nội bộ`}
        </p>
        {actionHref ? (
          <Link
            href={actionHref}
            className="text-sm font-semibold text-primary hover:underline"
          >
            {external ? "Quản lý đối tác" : mergedLabels.manageCatalog}
          </Link>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top level Inbox Tabs */}
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 pb-3.5">
        <button
          type="button"
          onClick={() => selectInboxTab("HOTEL_REQUESTS")}
          className={`inline-flex items-center gap-2.5 rounded-xl px-4 py-2.5 text-sm font-bold transition-all cursor-pointer ${
            inboxTab === "HOTEL_REQUESTS"
              ? "bg-primary text-on-primary shadow-xs"
              : "bg-slate-100 text-slate-700 hover:bg-slate-200"
          }`}
        >
          <span>🛎️ Yêu cầu dịch vụ khách sạn</span>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-black ${inboxTab === "HOTEL_REQUESTS" ? "bg-white/20 text-white" : "bg-slate-200 text-slate-800"}`}
          >
            {total}
          </span>
        </button>

        <button
          type="button"
          onClick={() => selectInboxTab("EXTERNAL_ORDERS")}
          className={`inline-flex items-center gap-2.5 rounded-xl px-4 py-2.5 text-sm font-bold transition-all cursor-pointer ${
            inboxTab === "EXTERNAL_ORDERS"
              ? "bg-amber-800 text-white shadow-xs"
              : "bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100"
          }`}
        >
          <span>🌐 Dịch vụ ngoài khách sạn</span>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-black ${inboxTab === "EXTERNAL_ORDERS" ? "bg-white/20 text-white" : "bg-amber-200 text-amber-900"}`}
          >
            {externalTotal ?? "—"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => selectInboxTab("ALL")}
          className={`inline-flex items-center gap-2.5 rounded-xl px-4 py-2.5 text-sm font-bold transition-all cursor-pointer ${
            inboxTab === "ALL"
              ? "bg-primary text-on-primary shadow-xs"
              : "bg-slate-100 text-slate-700 hover:bg-slate-200"
          }`}
        >
          <span>📋 Tất cả</span>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-black ${inboxTab === "ALL" ? "bg-white/20 text-white" : "bg-slate-200 text-slate-800"}`}
          >
            {externalTotal === undefined ? "—" : total + externalTotal}
          </span>
        </button>
      </div>

      {/* Arrow Filter Bar */}
      <div className="rounded-2xl border border-[color:rgba(198,197,213,0.24)] bg-white p-3.5 shadow-2xs space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {/* Main search bar */}
          <div className="relative flex-1">
            <VsIcon
              name="search"
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-lg text-slate-400"
            />
            <input
              value={filters.q ?? ""}
              onChange={(event) => {
                const nextQ = event.target.value;
                setFilters((prev) => ({ ...prev, q: nextQ }));
              }}
              placeholder="Tìm theo mã phòng, tên khách, danh mục, nội dung..."
              className="min-h-11 w-full rounded-xl border border-slate-200 bg-slate-50/50 pl-10 pr-9 text-sm text-slate-800 placeholder:text-slate-400 transition-colors focus:border-[var(--primary)] focus:bg-white focus:outline-none"
            />
            {filters.q ? (
              <button
                type="button"
                onClick={() => {
                  const nextFilters = { ...filters, q: "" };
                  setFilters(nextFilters);
                  pushFilters(nextFilters);
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                title="Xóa tìm kiếm"
              >
                <VsIcon name="close" className="text-base" />
              </button>
            ) : null}
          </div>

          {/* Arrow filter toggle button */}
          <button
            type="button"
            onClick={() => setIsFilterExpanded((prev) => !prev)}
            className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-4 text-sm font-bold transition-all cursor-pointer ${
              isFilterExpanded || [filters.status, filters.roomNumber, filters.priority, filters.serviceItemId, filters.from, filters.to].some(Boolean)
                ? "border-[var(--primary)] bg-indigo-50/60 text-[var(--primary)] shadow-2xs"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
            title="Mở rộng / Thu gọn bộ lọc nâng cao"
          >
            <VsIcon name="tune" className="text-base shrink-0" />
            <span>Bộ lọc</span>
            {[filters.status, filters.roomNumber, filters.priority, filters.serviceItemId, filters.from, filters.to].filter(Boolean).length > 0 ? (
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--primary)] px-1.5 text-xs font-black text-white">
                {[filters.status, filters.roomNumber, filters.priority, filters.serviceItemId, filters.from, filters.to].filter(Boolean).length}
              </span>
            ) : null}
            <VsIcon
              name={isFilterExpanded ? "keyboard_arrow_up" : "keyboard_arrow_down"}
              className="text-lg transition-transform"
            />
          </button>

          {/* Quick reset button if any filter is active */}
          {filters.q || [filters.status, filters.roomNumber, filters.priority, filters.serviceItemId, filters.from, filters.to].some(Boolean) ? (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/70 px-3.5 text-xs font-bold text-rose-700 hover:bg-rose-100 transition cursor-pointer"
              title="Đặt lại toàn bộ bộ lọc"
            >
              <VsIcon name="refresh" className="text-sm" />
              <span>Đặt lại</span>
            </button>
          ) : null}
        </div>

        {/* Collapsible Filter Panel (Arrow Filter Drawer) */}
        {isFilterExpanded ? (
          <div className="pt-3 border-t border-slate-100">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              {/* Status Select with Arrow */}
              <div className="space-y-1">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  {mergedLabels.status}
                </label>
                <div className="relative">
                  <select
                    value={filters.status ?? ""}
                    onChange={(event) => updateFilter("status", event.target.value)}
                    className="min-h-10 w-full appearance-none rounded-xl border border-slate-200 bg-white px-3 pr-8 text-sm font-medium text-slate-800 focus:border-[var(--primary)] focus:outline-none"
                  >
                    <option value="">{mergedLabels.allStatuses}</option>
                    {hotelRequestStatuses.map((status) => (
                      <option key={status} value={status}>
                        {requestStatusLabelMap[status]}
                      </option>
                    ))}
                  </select>
                  <VsIcon
                    name="keyboard_arrow_down"
                    className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-lg"
                  />
                </div>
              </div>

              {/* Service Item Select with Arrow */}
              <div className="space-y-1">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  {mergedLabels.service}
                </label>
                <div className="relative">
                  <select
                    value={filters.serviceItemId ?? ""}
                    onChange={(event) => updateFilter("serviceItemId", event.target.value)}
                    className="min-h-10 w-full appearance-none rounded-xl border border-slate-200 bg-white px-3 pr-8 text-sm font-medium text-slate-800 focus:border-[var(--primary)] focus:outline-none truncate"
                  >
                    <option value="">{mergedLabels.allServiceItems}</option>
                    {serviceItems.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                  <VsIcon
                    name="keyboard_arrow_down"
                    className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-lg"
                  />
                </div>
              </div>

              {/* Priority Select with Arrow */}
              <div className="space-y-1">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  {mergedLabels.priority}
                </label>
                <div className="relative">
                  <select
                    value={filters.priority ?? ""}
                    onChange={(event) => updateFilter("priority", event.target.value)}
                    className="min-h-10 w-full appearance-none rounded-xl border border-slate-200 bg-white px-3 pr-8 text-sm font-medium text-slate-800 focus:border-[var(--primary)] focus:outline-none"
                  >
                    <option value="">Tất cả mức ưu tiên</option>
                    <option value="NORMAL">{requestPriorityLabelMap.NORMAL}</option>
                    <option value="URGENT">{requestPriorityLabelMap.URGENT}</option>
                  </select>
                  <VsIcon
                    name="keyboard_arrow_down"
                    className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-lg"
                  />
                </div>
              </div>

              {/* From Date Input */}
              <div className="space-y-1">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Từ ngày
                </label>
                <input
                  value={filters.from ?? ""}
                  onChange={(event) =>
                    updateFilter(
                      "from",
                      formatVnDateInput(event.target.value, filters.from ?? ""),
                    )
                  }
                  placeholder="DD/MM/YYYY"
                  inputMode="numeric"
                  maxLength={10}
                  pattern="\d{2}/\d{2}/\d{4}"
                  className="min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800 placeholder:text-slate-400 focus:border-[var(--primary)] focus:outline-none"
                />
              </div>

              {/* To Date Input */}
              <div className="space-y-1">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Đến ngày
                </label>
                <input
                  value={filters.to ?? ""}
                  onChange={(event) =>
                    updateFilter(
                      "to",
                      formatVnDateInput(event.target.value, filters.to ?? ""),
                    )
                  }
                  placeholder="DD/MM/YYYY"
                  inputMode="numeric"
                  maxLength={10}
                  pattern="\d{2}/\d{2}/\d{4}"
                  className="min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800 placeholder:text-slate-400 focus:border-[var(--primary)] focus:outline-none"
                />
              </div>
            </div>
          </div>
        ) : null}

        {/* Active Filter Badges */}
        {[filters.status, filters.roomNumber, filters.priority, filters.serviceItemId, filters.from, filters.to].some(Boolean) ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
            <span className="font-semibold text-slate-400">Đang lọc:</span>
            {filters.status ? (
              <span className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2 py-0.5 font-bold text-indigo-800 border border-indigo-200">
                {requestStatusLabelMap[filters.status as GuestRequestStatus] ?? filters.status}
                <button
                  type="button"
                  onClick={() => updateFilter("status", "")}
                  className="hover:text-indigo-950 cursor-pointer"
                >
                  <VsIcon name="close" className="text-xs" />
                </button>
              </span>
            ) : null}
            {filters.serviceItemId ? (
              <span className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2 py-0.5 font-bold text-indigo-800 border border-indigo-200">
                {serviceItems.find((s) => s.id === filters.serviceItemId)?.name ?? "Dịch vụ"}
                <button
                  type="button"
                  onClick={() => updateFilter("serviceItemId", "")}
                  className="hover:text-indigo-950 cursor-pointer"
                >
                  <VsIcon name="close" className="text-xs" />
                </button>
              </span>
            ) : null}
            {filters.roomNumber ? (
              <span className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2 py-0.5 font-bold text-indigo-800 border border-indigo-200">
                Phòng {filters.roomNumber}
                <button
                  type="button"
                  onClick={() => updateFilter("roomNumber", "")}
                  className="hover:text-indigo-950 cursor-pointer"
                >
                  <VsIcon name="close" className="text-xs" />
                </button>
              </span>
            ) : null}
            {filters.priority ? (
              <span className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2 py-0.5 font-bold text-indigo-800 border border-indigo-200">
                Ưu tiên: {requestPriorityLabelMap[filters.priority as "NORMAL" | "URGENT"] ?? filters.priority}
                <button
                  type="button"
                  onClick={() => updateFilter("priority", "")}
                  className="hover:text-indigo-950 cursor-pointer"
                >
                  <VsIcon name="close" className="text-xs" />
                </button>
              </span>
            ) : null}
            {filters.from || filters.to ? (
              <span className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2 py-0.5 font-bold text-indigo-800 border border-indigo-200">
                Ngày: {filters.from || "..."} - {filters.to || "..."}
                <button
                  type="button"
                  onClick={() => {
                    const next = { ...filters };
                    delete next.from;
                    delete next.to;
                    setFilters(next);
                    pushFilters(next);
                  }}
                  className="hover:text-indigo-950 cursor-pointer"
                >
                  <VsIcon name="close" className="text-xs" />
                </button>
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      {inboxTab !== "HOTEL_REQUESTS" ? (
        <DataTable<HotelMarketplaceOrder>
          columns={externalOrderColumns}
          data={externalOrders}
          loading={externalOrdersQuery.isPending}
          error={externalOrdersQuery.error}
          onRetry={() => void externalOrdersQuery.refetch()}
          getRowKey={(order) => order.id}
          onRowClick={(order) => openVoucherModal(order)}
          rowClassName={(order) =>
            highlightedOrderId === order.id
              ? "!bg-amber-50/95 ring-2 ring-inset ring-amber-400"
              : ""
          }
          emptyMessage="Hiện chưa có đơn hàng dịch vụ ngoài khách sạn nào phù hợp."
          minWidth="690px"
          header={requestTableHeader(true)}
          pagination={{
            page: externalPage,
            pageSize: externalPageSize,
            totalItems: externalTotal ?? 0,
            serverSide: true,
            pageSizeOptions: [10, 20, 50],
            onPageChange: (newPage) => setExternalPage(newPage),
            onPageSizeChange: (newPageSize) => {
              setExternalPageSize(newPageSize);
              setExternalPage(1);
            },
          }}
        />
      ) : null}

      {inboxTab !== "EXTERNAL_ORDERS" ? (
        <DataTable
          columns={requestColumns}
          data={displayedRequests}
          getRowKey={(request) => request.id}
          rowClassName={(request) =>
            highlightedRequestId === request.id
              ? "!bg-amber-50/95 ring-2 ring-inset ring-amber-400"
              : ""
          }
          emptyMessage={mergedLabels.emptyState}
          minWidth="690px"
          header={requestTableHeader(false)}
          sort={{
            key: sortState.sortBy,
            direction: sortState.sortDirection,
            onSortChange: (sortBy, sortDirection) => {
              const nextFilters = { ...filters, sortBy, sortDirection };
              setFilters(nextFilters);
              pushFilters(nextFilters);
            },
          }}
          pagination={{
            page: page ?? 1,
            pageSize: pageSize ?? 20,
            pageSizeOptions,
            totalItems: total,
            serverSide: true,
            getPageHref: (nextPage) => getPaginationHref(nextPage),
            getPageSizeHref: (nextPageSize) => getPaginationHref(1, nextPageSize),
          }}
        />
      ) : null}
    </div>
  );
}
