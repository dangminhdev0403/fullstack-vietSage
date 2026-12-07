"use client";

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

import { RequestDetailClient } from "./[requestId]/request-detail-client";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import {
  DataTable,
  type DataTableColumn,
  type DataTableSortDirection,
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
import { requestQueueResource } from "@/features/hotel-ops/resources/request-queue-resource";
import { localPartnersResource } from "@/features/local-partners/resources/local-partners-resource";
import type { HotelMarketplaceOrder } from "@/features/local-partners/types/local-partners-contract";
import {
  calculateOrderFinancials,
  getCanonicalOrderItems,
  isTerminalOrderStatus,
} from "@/features/marketplace/utils/marketplace-unit";
import { printMarketplaceVoucherTicket } from "@/features/marketplace/utils/print-voucher";
import {
  SwalVietSage,
  escapeHtml,
  showConfirmDialog,
} from "@/libs/swal";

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
  ownerApiBasePath?: string;
  labels?: Partial<RequestQueueLabels>;
  detailMode?: "page" | "modal";
  initialDetailRequestId?: string;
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

function getExternalOrderStatusLabel(status: string): {
  label: string;
  className: string;
} {
  switch (status) {
    case "PENDING":
      return {
        label: "Chờ tiếp nhận",
        className: "bg-amber-100 text-amber-900 border-amber-300",
      };
    case "ACKNOWLEDGED":
    case "CONFIRMED":
    case "ACCEPTED":
    case "PREPARING":
    case "DELIVERING":
    case "READY":
      return {
        label: "Đã tiếp nhận",
        className: "bg-blue-100 text-blue-900 border-blue-300",
      };
    case "COMPLETED":
      return {
        label: "Hoàn thành",
        className: "bg-emerald-100 text-emerald-900 border-emerald-300",
      };
    case "REJECTED":
      return {
        label: "Đã từ chối",
        className: "bg-rose-100 text-rose-900 border-rose-300",
      };
    case "CANCELLED":
      return {
        label: "Đã hủy",
        className: "bg-zinc-100 text-zinc-800 border-zinc-300",
      };
    default:
      return {
        label: status,
        className: "bg-slate-100 text-slate-800 border-slate-300",
      };
  }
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
  ownerApiBasePath,
  labels,
  page,
  pageSize,
  pageSizeOptions = [10, 20, 50],
  readOnly = false,
  detailMode = "modal",
  initialDetailRequestId,
}: RequestQueueClientProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const mergedLabels = { ...defaultLabels, ...labels };
  const requestQueue = requestQueueResource.bind({
    basePath:
      ownerApiBasePath ||
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/requests`,
  });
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
  const [externalTargetId, setExternalTargetId] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      setExternalSearch(filters.q?.trim() ?? "");
      setExternalPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [filters.q]);
  const [activeDetailRequestId, setActiveDetailRequestId] = useState<string | null>(
    initialDetailRequestId ?? null,
  );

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
      setActiveDetailRequestId(params.get("requestId"));
      const tabParam = params.get("tab");
      setInboxTab(normalizeInitialTab(tabParam ?? undefined));
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (initialDetailRequestId) {
      queueMicrotask(() => setActiveDetailRequestId(initialDetailRequestId));
    }
  }, [initialDetailRequestId]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const reqId = params.get("requestId");
    const tabParam = params.get("tab");
    queueMicrotask(() => {
      if (reqId && reqId !== activeDetailRequestId) {
        setActiveDetailRequestId(reqId);
      }
      if (tabParam) {
        const normalized = normalizeInitialTab(tabParam);
        if (normalized !== inboxTab) {
          setInboxTab(normalized);
        }
      }
    });
  }, [activeDetailRequestId, inboxTab]);

  useEffect(() => {
    function handleOpenRequest(event: Event) {
      const customEvent = event as CustomEvent<{ requestId?: string; hotelId?: string }>;
      const targetRequestId = customEvent.detail?.requestId;
      if (targetRequestId) {
        selectInboxTab("HOTEL_REQUESTS");
        setFilters((prev) => ({
          ...prev,
          status: "",
          roomNumber: "",
          q: "",
        }));
        setActiveDetailRequestId(targetRequestId);
        const url = new URL(window.location.href);
        url.searchParams.set("requestId", targetRequestId);
        url.searchParams.delete("tab");
        window.history.replaceState({}, "", url.toString());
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
  const externalTarget = useQuery({
    ...partnerQueries.marketplaceOrderPage.options({ id: externalTargetId ?? "", page: 1, limit: 1 }),
    enabled: Boolean(externalTargetId),
  });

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
      if (customEvent.detail?.orderId) setExternalTargetId(customEvent.detail.orderId);
    }
    window.addEventListener("vietsage:open-external-order", handleOpenExternalOrder);
    return () => window.removeEventListener("vietsage:open-external-order", handleOpenExternalOrder);
  }, [hotelId]);

  useEffect(() => {
    if (!externalTargetId || (!externalTarget.isSuccess && !externalTarget.isError)) return;
    const order = externalTarget.data?.items[0];
    queueMicrotask(() => {
      setExternalTargetId(null);
      if (order) openExternalOrderDetailModal(order);
      else toast.error("Không mở được đơn dịch vụ.");
    });
  }, [externalTarget.data, externalTarget.isError, externalTarget.isSuccess, externalTargetId]);

  const {
    data: detailRequest,
    isLoading: isDetailLoading,
    error: detailError,
  } = useQuery({
    ...requestQueue.queries.detail.options({ requestId: activeDetailRequestId ?? "" }),
    enabled: Boolean(activeDetailRequestId),
  });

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

  function openRequestRow(request: StaffRequestListItem) {
    if (detailMode === "modal") {
      setActiveDetailRequestId(request.id);
      const url = new URL(window.location.href);
      url.searchParams.set("requestId", request.id);
      window.history.replaceState({}, "", url.toString());
    } else {
      router.push(`${basePath}/${request.id}`);
    }
  }

  function closeDetailModal() {
    setActiveDetailRequestId(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has("requestId")) {
      url.searchParams.delete("requestId");
      window.history.replaceState({}, "", url.pathname + (url.search ? url.search : ""));
    }
  }

  function syncUpdatedRequest(updated: HotelGuestRequest) {
    const listItem = requestToListItem(updated);
    applyLiveRequestChange(listItem);
    toast.dismiss(`hotel-ops-request-created-${updated.id}`);
    toast.dismiss(`owner-request-created-${updated.id}`);
    void invalidateHotelRequestRealtimeQueries(queryClient, hotelId);
    router.refresh();
  }

  const { status: statusMutation, acknowledgeOrder, cancelOrder } = useRequestQueueActions(
    ownerApiBasePath || `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/requests`,
    hotelId,
  );
  const isMutating = statusMutation.isPending;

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

    const meta = actionMeta[action];
    const note = meta.note;

    const confirmation = await SwalVietSage.fire({
      icon:
        meta.status === "CANCELLED" || meta.status === "REJECTED"
          ? "warning"
          : "question",
      title: `${meta.label} yêu cầu phòng ${targetRow.roomNumber}?`,
      text: "Xác nhận cập nhật trạng thái yêu cầu của phòng này.",
      showCancelButton: true,
      confirmButtonText: "Xác nhận",
      cancelButtonText: "Hủy",
      reverseButtons: false,
    });

    if (!confirmation.isConfirmed) return;

    try {
      const updated = await statusMutation.mutateAsync({
        requestId: targetRow.id,
        status: meta.status,
        note,
      });
      syncUpdatedRequest(updated);
      toast.success(
        `Đã ${meta.label.toLowerCase()} yêu cầu phòng ${targetRow.roomNumber}`,
      );
    } catch (error) {
      const message = getHttpErrorMessage(error, mergedLabels.operationError);
      toast.error(message);
    }
  }

  const requestColumns: DataTableColumn<StaffRequestListItem>[] = [
    {
      key: "room",
      sortable: true,
      header: "Phòng / Khách",
      width: "flexible",
      cell: (request) => (
        <button
          type="button"
          className="flex min-h-11 w-full flex-col justify-center rounded-md text-left font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
          onClick={() => openRequestRow(request)}
        >
          <span className="break-words">Phòng {request.roomNumber}</span>
          <span className="break-words font-normal text-slate-600">{request.guestName || "Khách lưu trú"}</span>
        </button>
      ),
    },
    {
      key: "service",
      sortable: true,
      header: mergedLabels.service,
      cell: (request) => request.displayName,
    },
    {
      key: "status",
      sortable: true,
      header: mergedLabels.status,
      cell: (request) => (
        <div className="space-y-1">
          <span className={`inline-flex items-center rounded-full px-2 py-1 text-sm font-semibold ${statusTone(request.status)}`}>
            {requestStatusLabelMap[request.status]}
          </span>
          {isCheckedOutRequest(request) ? (
            <p className="text-sm font-medium text-amber-800">Khách đã trả phòng</p>
          ) : request.priority === "URGENT" ? (
            <p className="text-sm font-semibold text-rose-700">{requestPriorityLabelMap.URGENT}</p>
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
      className: "whitespace-nowrap min-w-[210px]",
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
              return (
                <button
                  key={action}
                  type="button"
                  disabled={isMutating}
                  onClick={(e) => {
                    e.stopPropagation();
                    void updateStatusForRequest(request, action);
                  }}
                  className={`inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition-all duration-150 shadow-2xs hover:shadow-xs active:scale-[0.97] disabled:opacity-50 cursor-pointer ${meta.className}`}
                >
                  <VsIcon
                    name={meta.icon}
                    className="text-xs opacity-75 shrink-0"
                  />
                  <span>{meta.label}</span>
                </button>
              );
            })}
          </div>
        );
      },
    },
  ];

  async function acknowledgeExternalOrder(order: HotelMarketplaceOrder) {
    if (isTerminalOrderStatus(order.status)) {
      toast.error("Đơn hàng đã ở trạng thái kết thúc, không thể tiếp nhận.");
      return;
    }

    const items = getCanonicalOrderItems(order);
    const financials = calculateOrderFinancials(order, items);

    const isConfirmed = await showConfirmDialog({
      title: `Tiếp nhận đơn #${order.orderNumber}?`,
      icon: "question",
      details: [
        { label: "Dịch vụ", value: `${order.serviceNameSnapshot}${items.length > 1 ? ` (+${items.length - 1} mục)` : ""}` },
        { label: "Khách / Phòng", value: `${order.stay?.guestDisplayName ?? "Khách lưu trú"} · P.${order.stay?.room?.roomNumber ?? "—"}` },
        { label: "Đối tác", value: order.serviceTenant?.serviceProfile?.displayName },
        { label: "Tổng thu khách", value: `${financials.customerTotal.toLocaleString("vi-VN")} ${financials.currency}` },
      ],
      text: `Giá đối tác: ${financials.partnerSubtotal.toLocaleString("vi-VN")} ${financials.currency} · Phí khách sạn: ${financials.hotelFee.toLocaleString("vi-VN")} ${financials.currency}`,
      confirmText: "Tiếp nhận đơn",
      cancelText: "Quay lại",
    });

    if (!isConfirmed.isConfirmed) return;

    try {
      await acknowledgeOrder.mutateAsync({ orderId: order.id });
      toast.success(
        `Đã tiếp nhận đơn dịch vụ #${order.orderNumber}! Mã phiếu dịch vụ đã tạo thành công.`,
      );
    } catch (error) {
      toast.error(getHttpErrorMessage(error, "Không thể tiếp nhận đơn hàng"));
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
      toast.success(`Đã hủy đơn dịch vụ #${order.orderNumber}`);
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

  function openExternalOrderDetailModal(order: HotelMarketplaceOrder) {
    const statusMeta = getExternalOrderStatusLabel(order.status);
    const isHotelAcknowledged =
      order.hotelCoordinationStatus === "ACKNOWLEDGED" ||
      order.hotelCoordinationStatus === "VOUCHER_ISSUED";
    const items = getCanonicalOrderItems(order);
    const financials = calculateOrderFinancials(order, items);

    const itemsTableHtml = `
      <div style="margin-top:6px;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;background:#ffffff">
        <table style="width:100%;border-collapse:collapse;font-size:12px;text-align:left">
          <thead style="background:#f8fafc;border-bottom:1px solid #e2e8f0;color:#64748b;font-weight:700">
            <tr>
              <th style="padding:8px 10px">Hạng mục dịch vụ</th>
              <th style="padding:8px 10px;text-align:center">Số lượng</th>
              <th style="padding:8px 10px;text-align:right">Đơn giá</th>
              <th style="padding:8px 10px;text-align:right">Thành tiền</th>
            </tr>
          </thead>
          <tbody>
            ${items
              .map(
                (it) => `
              <tr style="border-bottom:1px solid #f1f5f9">
                <td style="padding:8px 10px">
                  <div style="font-weight:700;color:#0f172a">${escapeHtml(it.serviceName)}</div>
                  <div style="font-size:12px;color:#64748b">${escapeHtml(it.serviceTenantName ?? order.serviceTenant?.serviceProfile?.displayName ?? "Đối tác")}</div>
                </td>
                <td style="padding:8px 10px;text-align:center;font-weight:700;color:#334155">${it.quantity} ${escapeHtml(it.pricingUnit ?? "")}</td>
                <td style="padding:8px 10px;text-align:right;color:#475569;font-family:monospace">${Number(it.unitPrice).toLocaleString("vi-VN")} ${financials.currency}</td>
                <td style="padding:8px 10px;text-align:right;font-weight:700;color:#0f172a;font-family:monospace">${(Number(it.unitPrice) * Number(it.quantity)).toLocaleString("vi-VN")} ${financials.currency}</td>
              </tr>
            `,
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;

    void SwalVietSage.fire({
      titleText: `Đơn dịch vụ #${order.orderNumber}`,
      html: `
        <div style="text-align:left;font-size:13px;color:#334155;line-height:1.6;display:grid;gap:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px">
            <span style="display:inline-block;padding:3px 10px;border-radius:12px;background:#fef3c7;color:#92400e;font-weight:800;font-size:12px">🌐 Đơn hàng dịch vụ đối tác liên kết</span>
            <span style="font-size:12px;color:#64748b">${formatOpsDateTime(order.createdAt)}</span>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;background:#f8fafc;padding:10px 12px;border-radius:10px;border:1px solid #e2e8f0;font-size:12px">
            <div>
              <span style="color:#64748b">Khách hàng / Phòng:</span><br/>
              <b>${escapeHtml(order.stay?.guestDisplayName ?? "Khách lưu trú")}</b> · <span style="background:#e0e7ff;color:#3730a3;padding:1px 6px;border-radius:4px;font-weight:700">Phòng ${escapeHtml(order.stay?.room?.roomNumber ?? "-")}</span>
            </div>
            <div>
              <span style="color:#64748b">Đối tác thực hiện:</span><br/>
              <b>${escapeHtml(order.serviceTenant?.serviceProfile?.displayName ?? "Đối tác dịch vụ")}</b>
            </div>
          </div>

          <div>
            <span style="font-size:12px;font-weight:800;text-transform:uppercase;color:#475569;letter-spacing:0.04em">Danh sách hạng mục dịch vụ (${items.length} món):</span>
            ${itemsTableHtml}
          </div>

          <!-- Pricing breakdown card (Read-only for hotel) -->
          <div style="background:#f0fdf4;border:1.5px solid #86efac;border-radius:12px;padding:12px 14px;display:grid;gap:4px;font-size:13px">
            <div style="display:flex;justify-content:space-between;align-items:center;color:#334155">
              <span>Tạm tính đối tác:</span>
              <span style="font-weight:700;font-family:monospace;color:#1e293b">${financials.partnerSubtotal.toLocaleString("vi-VN")} ${financials.currency}</span>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;color:#0284c7">
              <span>Phí dịch vụ khách sạn:</span>
              <span style="font-weight:700;font-family:monospace">+${financials.hotelFee.toLocaleString("vi-VN")} ${financials.currency}</span>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;border-top:1.5px solid #86efac;padding-top:6px;margin-top:2px;font-size:14px">
              <span style="font-weight:800;color:#065f46">Tổng tiền khách thanh toán:</span>
              <span style="font-weight:900;font-family:monospace;color:#047857;font-size:16px">${financials.customerTotal.toLocaleString("vi-VN")} ${financials.currency}</span>
            </div>
            <div style="font-size:12px;color:#64748b;margin-top:2px;font-style:italic">
              * Khách sạn ghi nhận toàn bộ hạng mục và không điều chỉnh trực tiếp đơn giá dịch vụ của đối tác.
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:12px">
            <div><b>Trạng thái đối tác:</b> <span style="color:#0369a1;font-weight:700">${statusMeta.label}</span></div>
            <div><b>Tiếp nhận khách sạn:</b> <span style="color:${isHotelAcknowledged ? "#047857" : "#b45309"};font-weight:700">${isHotelAcknowledged ? "Đã tiếp nhận" : "Chờ tiếp nhận"}</span></div>
          </div>

          ${order.guestNote ? `<p style="margin:2px 0 0;padding:8px 10px;background:#fffbeb;border-radius:8px;font-style:italic;border:1px solid #fef3c7;font-size:12px;color:#92400e">Ghi chú của khách: &quot;${escapeHtml(order.guestNote)}&quot;</p>` : ""}
          ${order.voucher?.voucherNumber ? `<p style="margin:2px 0 0;padding:8px 10px;background:#eef2ff;border-radius:8px;font-weight:bold;color:#312e81;border:1px solid #c7d2fe;font-size:12px">Mã phiếu dịch vụ: <span style="font-family:monospace;letter-spacing:0.05em">${escapeHtml(order.voucher.voucherNumber)}</span></p>` : ""}
        </div>
      `,
      confirmButtonText: "Đóng",
    });
  }

  const externalOrderColumns: DataTableColumn<HotelMarketplaceOrder>[] = [
    {
      key: "orderNumber",
      header: "Đơn dịch vụ",
      width: "flexible",
      cell: (order) => (
        <button
          type="button"
          onClick={() => openExternalOrderDetailModal(order)}
          className="flex min-h-11 w-full flex-col justify-center rounded-md text-left font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          <span className="break-words">{order.serviceNameSnapshot}</span>
          <span className="break-words font-normal text-slate-600">#{order.orderNumber}</span>
        </button>
      ),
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
        const isHotelAcknowledged =
          order.hotelCoordinationStatus === "ACKNOWLEDGED" ||
          order.hotelCoordinationStatus === "VOUCHER_ISSUED";

        if (order.status === "CANCELLED" || order.status === "REJECTED") {
          return (
            <span className="inline-flex items-center rounded-full bg-rose-50 px-3 py-1 text-xs font-bold text-rose-700 border border-rose-200">
              Đã hủy
            </span>
          );
        }

        if (order.status === "COMPLETED") {
          return (
            <span className="inline-flex items-center rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700 border border-emerald-200">
              Hoàn thành
            </span>
          );
        }

        if (!isHotelAcknowledged) {
          return (
            <span className="inline-flex items-center rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-700 border border-amber-200">
              Chờ tiếp nhận
            </span>
          );
        }

        const partnerMeta = getExternalOrderStatusLabel(order.status);
        return (
          <span
            className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-extrabold border ${partnerMeta.className}`}
          >
            {partnerMeta.label}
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

        const isHotelAcknowledged =
          order.hotelCoordinationStatus === "ACKNOWLEDGED" ||
          order.hotelCoordinationStatus === "VOUCHER_ISSUED";
        const isVoucherIssued = Boolean(
          order.voucher?.voucherNumber ||
          order.hotelCoordinationStatus === "VOUCHER_ISSUED",
        );

        return (
          <div
            className="flex items-center gap-1.5 py-1"
            onClick={(e) => e.stopPropagation()}
          >
            {!isHotelAcknowledged ? (
              <>
                <button
                  type="button"
                  disabled={isMutating || isTerminalOrderStatus(order.status)}
                  onClick={() => {
                    void acknowledgeExternalOrder(order);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-2xs hover:bg-emerald-700 active:scale-[0.97] transition-all disabled:opacity-50"
                  title="Tiếp nhận đơn hàng và khởi tạo mã dịch vụ"
                >
                  <VsIcon name="check_circle" className="text-xs" />
                  <span>Tiếp nhận</span>
                </button>

                {order.status === "PENDING" ? (
                  <button
                    type="button"
                    disabled={isMutating || isTerminalOrderStatus(order.status)}
                    onClick={() => {
                      void cancelExternalOrder(order);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 hover:border-rose-400 active:scale-[0.97] transition-all shadow-2xs disabled:opacity-50"
                    title="Hủy đơn hàng"
                  >
                    <VsIcon name="close" className="text-xs" />
                    <span>Hủy</span>
                  </button>
                ) : null}
              </>
            ) : (
              <>
                {isVoucherIssued ? (
                  <button
                    type="button"
                    disabled={isMutating}
                    onClick={() => openVoucherModal(order)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 active:scale-[0.97] transition-all shadow-2xs disabled:opacity-50"
                    title="Xem mã phiếu dịch vụ"
                  >
                    <VsIcon name="confirmation_number" className="text-xs" />
                    <span>Xem phiếu</span>
                  </button>
                ) : null}
              </>
            )}
          </div>
        );
      },
    },
  ];

  function requestTableHeader(external: boolean) {
    const partnersPath = basePath.startsWith("/owner/hotels/")
      ? `/owner/hotels/${hotelId}/partners`
      : `/hotels/${hotelId}/partners`;
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <p className="text-sm font-semibold text-slate-600">
          {external ? `${externalTotal ?? 0} đơn đối tác` : `${total} yêu cầu nội bộ`}
        </p>
        <Link
          href={external ? partnersPath : serviceCatalogPath}
          className="text-sm font-semibold text-primary hover:underline"
        >
          {external ? "Quản lý đối tác" : mergedLabels.manageCatalog}
        </Link>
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
                  onChange={(event) => updateFilter("from", event.target.value)}
                  placeholder="DD/MM/YYYY"
                  inputMode="numeric"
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
                  onChange={(event) => updateFilter("to", event.target.value)}
                  placeholder="DD/MM/YYYY"
                  inputMode="numeric"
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

      {activeDetailRequestId ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm overflow-y-auto"
          onClick={closeDetailModal}
        >
          <div
            className="relative max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between border-b pb-3">
              <h2 className="text-xl font-bold text-[var(--primary)]">
                {mergedLabels.requestDetail}
              </h2>
              <button
                type="button"
                onClick={closeDetailModal}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 transition cursor-pointer"
                aria-label={mergedLabels.closeDetail}
              >
                <VsIcon name="close" className="text-xl" />
              </button>
            </div>
            {isDetailLoading ? (
              <div className="flex h-64 items-center justify-center">
                <div className="h-8 w-8 animate-spin rounded-full border-4 border-[var(--primary)] border-t-transparent" />
              </div>
            ) : detailError ? (
              <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                {mergedLabels.operationError}
              </div>
            ) : detailRequest ? (
              <RequestDetailClient
                hotelId={hotelId}
                initialRequest={detailRequest}
                apiBasePath={ownerApiBasePath ?? `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/requests`}
                readOnly={readOnly}
              />
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
