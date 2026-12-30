"use client";

import { useRouter } from "next/navigation";
import {
  type FormEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { z } from "zod";

import { HttpError } from "@/core/http/http-error";
import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import { runtimeConsole } from "@/core/logging/runtime-console";
import { HotelFeaturesSection } from "@/features/admin/components/hotel-features-section";
import { HotelOnboardingExcelModal } from "@/features/admin/components/hotel-onboarding-excel-modal";
import { ReservationExcelDialog } from "@/features/admin/components/reservation-excel-dialog";
import { useHotelReset } from "@/features/admin/hooks/use-hotel-reset";
import type {
  Hotel,
  HotelResetBackup,
  TenantOwner,
  TenantSummary,
} from "@/features/admin/types/admin-contract";
import { HotelReportDetailPanel } from "@/features/admin-hotel-reports/components/hotel-report-detail-modal";
import { useAdminHotelReportsOverview } from "@/features/admin-hotel-reports/hooks/use-admin-hotel-reports";
import { useAdminHotelReportsStore } from "@/features/admin-hotel-reports/store/admin-hotel-reports-store";
import type {
  AdminHotelReportOverviewItem,
  AdminHotelReportsActivityFilter,
  AdminHotelReportsOverviewResponse,
  AdminHotelReportsRange,
  AdminHotelReportsSortBy,
  HotelActivityLevel,
} from "@/features/admin-hotel-reports/types/admin-hotel-reports-contract";
import {
  useAdminDirectBookingOverview,
  useToggleAdminDirectBookingPublish,
} from "@/features/channel-manager/admin/hooks/use-admin-channel-manager-overview";
import { useAdminGoogleSheetConfig } from "@/features/hotel-ops/queries/use-google-sheet-config";
import {
  LocationFields,
  type LocationValue,
} from "@/features/marketplace/components/location-fields";
import {
  SwalVietSage,
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
  showWarningAlert,
} from "@/libs/swal";
import { VsIcon } from "../../_components/vs-icon";

type HotelsAdminClientProps = {
  initialOverview: AdminHotelReportsOverviewResponse;
  initialSearch?: string;
  initialTenantOwners: TenantOwner[];
  canManageHotels?: boolean;
  canViewHotelSettings?: boolean;
  canManageFeatures?: boolean;
  isSuperAdmin?: boolean;
};

type TenantOption = {
  id: string;
  name: string;
  code: string;
};

type HotelFormState = LocationValue & {
  tenantId: string;
  name: string;
  status: "ACTIVE" | "DISABLED";
  googleSheetUrl: string;
};

type SelectedHotelSummary = {
  id: string;
  name: string;
  code: string;
  status: string;
};

const emptyHotelForm: HotelFormState = {
  tenantId: "",
  name: "",
  status: "ACTIVE",
  googleSheetUrl: "",
  googleMapsUrl: "",
  latitude: "",
  longitude: "",
  locationAccuracyMeters: "",
};

type FormMode = "create" | "edit";
type HotelDialogTab = "operations" | "basic" | "features" | "reports";

const RANGE_OPTIONS: Array<{ value: AdminHotelReportsRange; label: string }> = [
  { value: "today", label: "Hôm nay" },
  { value: "yesterday", label: "Hôm qua" },
  { value: "7d", label: "7 ngày" },
  { value: "30d", label: "30 ngày" },
  { value: "this_month", label: "Tháng này" },
];

const ACTIVITY_OPTIONS: Array<{
  value: AdminHotelReportsActivityFilter;
  label: string;
}> = [
  { value: "all", label: "Tất cả trạng thái" },
  { value: "busy", label: "Đông khách (≥ 70%)" },
  { value: "normal", label: "Ổn định (30–69%)" },
  { value: "quiet", label: "Vắng khách (< 30%)" },
  { value: "inactive", label: "Chưa phát sinh" },
];

const createHotelFormSchema = z.object({
  tenantId: z.string().trim().min(1, "Vui lòng chọn tổ chức."),
  name: z.string().trim().min(1, "Tên khách sạn là bắt buộc."),
});

const updateHotelFormSchema = z.object({
  name: z.string().trim().min(1, "Tên khách sạn là bắt buộc."),
  status: z.enum(["ACTIVE", "DISABLED"]),
});

function isValidTenant(
  tenant: TenantSummary | null | undefined,
): tenant is TenantSummary {
  return Boolean(tenant?.id);
}

function formatTenantDisplayName(name: string, code: string): string {
  const cleanName = name.trim();
  if (
    !cleanName ||
    cleanName.toUpperCase() === "TENANT_OWNER" ||
    cleanName.toUpperCase().startsWith("TENANT_OWNER_")
  ) {
    const numericSuffix = code.replace(/^VSH_TENANT_0*/i, "").replace(/^0+/, "");
    return `Tổ chức Quản lý ${numericSuffix || code}`;
  }
  return cleanName;
}

function buildTenantOptions(
  tenantOwners: readonly TenantOwner[],
): TenantOption[] {
  const byTenantId = new Map<string, TenantOption>();
  for (const owner of tenantOwners) {
    if (!isValidTenant(owner.tenant) || byTenantId.has(owner.tenant.id)) {
      continue;
    }
    byTenantId.set(owner.tenant.id, {
      id: owner.tenant.id,
      name: formatTenantDisplayName(owner.tenant.name, owner.tenant.code),
      code: owner.tenant.code,
    });
  }
  return [...byTenantId.values()].sort((a, b) =>
    a.name.localeCompare(b.name, "vi"),
  );
}

function formatDate(value?: string | null): string {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(parsed);
}

function formatRelativeTime(iso: string | null): string {
  if (!iso) return "Chưa có";
  const time = new Date(iso);
  if (Number.isNaN(time.getTime())) return "Chưa có";
  const diffMs = Date.now() - time.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return "Vừa xong";
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} giờ trước`;
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(time);
}

function getActivityBadge(level: HotelActivityLevel): {
  label: string;
  className: string;
} {
  switch (level) {
    case "busy":
      return {
        label: "Đông khách",
        className: "bg-emerald-50 text-emerald-800 border-emerald-200",
      };
    case "normal":
      return {
        label: "Ổn định",
        className: "bg-sky-50 text-sky-800 border-sky-200",
      };
    case "quiet":
      return {
        label: "Vắng khách",
        className: "bg-amber-50 text-amber-800 border-amber-200",
      };
    case "inactive":
    default:
      return {
        label: "Chưa phát sinh",
        className: "bg-stone-100 text-stone-700 border-stone-200",
      };
  }
}

function exportOverviewCsv(
  items: AdminHotelReportOverviewItem[],
  from: string,
  to: string,
) {
  const headers = [
    "Mã KS",
    "Tên khách sạn",
    "Trạng thái",
    "Tổng phòng",
    "Đang có khách",
    "Công suất (%)",
    "Check-in",
    "Dự kiến đến",
    "Check-out",
    "Sắp trả",
    "Phòng trống sạch",
    "Cảnh báo KBTT",
    "Lỗi OTA",
  ];
  const rows = items.map((item) => [
    item.code,
    item.name,
    item.status === "ACTIVE" ? "Hoạt động" : "Tạm ngưng",
    item.totalRooms,
    item.occupiedRooms,
    item.occupancyRate,
    item.checkInsCount,
    item.expectedArrivalsCount,
    item.checkOutsCount,
    item.expectedDeparturesCount,
    item.availableCleanRooms,
    item.kbttAlertCount,
    item.otaErrorCount,
  ]);
  const csvContent =
    "\uFEFF" +
    [headers, ...rows]
      .map((row) =>
        row
          .map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`)
          .join(","),
      )
      .join("\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `bao-cao-khach-san-${from}-den-${to}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function tenantLabel(tenantId: string, options: readonly TenantOption[]): string {
  const found = options.find((item) => item.id === tenantId);
  return found ? found.name : "Tổ chức chưa xác định";
}

function hotelToForm(hotel: Hotel): HotelFormState {
  return {
    tenantId: hotel.tenantId,
    name: hotel.name,
    status: hotel.status === "DISABLED" ? "DISABLED" : "ACTIVE",
    googleSheetUrl: hotel.googleSheetId
      ? `https://docs.google.com/spreadsheets/d/${hotel.googleSheetId}/edit`
      : "",
    googleMapsUrl: hotel.googleMapsUrl ?? "",
    latitude: hotel.latitude != null ? String(hotel.latitude) : "",
    longitude: hotel.longitude != null ? String(hotel.longitude) : "",
    locationAccuracyMeters:
      hotel.locationAccuracyMeters != null
        ? String(hotel.locationAccuracyMeters)
        : "",
    locationSource: hotel.locationSource ?? undefined,
  };
}

function toApiErrorMessage(payload: unknown): string {
  if (typeof payload === "object" && payload !== null) {
    if (
      "error" in payload &&
      typeof payload.error === "object" &&
      payload.error !== null &&
      "message" in payload.error &&
      typeof payload.error.message === "string"
    ) {
      return payload.error.message;
    }
    if ("message" in payload) {
      if (Array.isArray(payload.message)) {
        return payload.message
          .map((item) => String(item))
          .filter(Boolean)
          .join(" ");
      }
      if (typeof payload.message === "string") return payload.message;
    }
  }
  return "Yêu cầu không thành công. Vui lòng thử lại.";
}

async function requestJson<T>(
  url: string,
  init: { method: "GET" | "POST" | "PATCH"; body?: unknown },
  onUnauthorized?: () => void,
): Promise<T> {
  try {
    const envelope = await requestInternalApiEnvelope<T>(url, init);
    return envelope.data;
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) {
      runtimeConsole.warn("Admin hotels request unauthorized; redirecting to login.");
      onUnauthorized?.();
      throw new Error("UNAUTHORIZED");
    }
    throw new Error(
      error instanceof HttpError
        ? toApiErrorMessage(error.data)
        : "Yêu cầu không thành công. Vui lòng thử lại.",
    );
  }
}

async function confirmHotelSave(
  mode: FormMode,
  hotelName: string,
  organizationName: string,
): Promise<boolean> {
  const result = await showConfirmDialog({
    title: mode === "create" ? "Xác nhận tạo khách sạn?" : "Xác nhận lưu thay đổi?",
    text:
      mode === "create"
        ? `Khách sạn "${hotelName}" sẽ được tạo dưới tổ chức ${organizationName}.`
        : `Lưu các thay đổi mới cho khách sạn "${hotelName}".`,
    icon: "question",
    confirmText: mode === "create" ? "Tạo khách sạn" : "Lưu thay đổi",
    cancelText: "Hủy",
  });
  return result.isConfirmed;
}

const formatBackupTime = (value: string) =>
  new Date(value).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });

const columnHelper = createColumnHelper<AdminHotelReportOverviewItem>();

export function HotelsAdminClient({
  initialOverview,
  initialSearch = "",
  initialTenantOwners,
  canManageHotels = false,
  canViewHotelSettings = false,
  canManageFeatures = false,
  isSuperAdmin = false,
}: HotelsAdminClientProps) {
  const router = useRouter();
  const [searchInput, setSearchInput] = useState(initialSearch);
  const [page, setPage] = useState(1);

  const range = useAdminHotelReportsStore((s) => s.range);
  const activityLevel = useAdminHotelReportsStore((s) => s.activityLevel);
  const sortBy = useAdminHotelReportsStore((s) => s.sortBy);
  const sortDir = useAdminHotelReportsStore((s) => s.sortDir);
  const setRange = useAdminHotelReportsStore((s) => s.setRange);
  const setActivityLevel = useAdminHotelReportsStore((s) => s.setActivityLevel);
  const setSort = useAdminHotelReportsStore((s) => s.setSort);

  const query = useMemo(
    () => ({
      range,
      search: searchInput.trim() || undefined,
      activityLevel,
      sortBy,
      sortDir,
      page,
      limit: 25,
    }),
    [range, searchInput, activityLevel, sortBy, sortDir, page],
  );

  const isDefaultInitialQuery =
    range === "today" &&
    searchInput.trim() === initialSearch.trim() &&
    activityLevel === "all" &&
    sortBy === "occupancy" &&
    sortDir === "desc" &&
    page === 1;

  const {
    data: overviewData,
    isFetching: isFetchingOverview,
    isError: isOverviewError,
    refetch: refetchOverview,
  } = useAdminHotelReportsOverview(
    query,
    isDefaultInitialQuery ? initialOverview : undefined,
  );

  const report = overviewData ?? initialOverview;
  const { summary, items, pagination, period } = report;

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [formMode, setFormMode] = useState<FormMode>("create");
  const [activeTab, setActiveTab] = useState<HotelDialogTab>("operations");
  const [selectedHotel, setSelectedHotel] = useState<SelectedHotelSummary | null>(
    null,
  );
  const [editingHotel, setEditingHotel] = useState<Hotel | null>(null);
  const [isLoadingHotelDetail, setIsLoadingHotelDetail] = useState(false);
  const [hotelDetailError, setHotelDetailError] = useState<string | null>(null);
  const [form, setForm] = useState<HotelFormState>(emptyHotelForm);
  const [isSaving, setIsSaving] = useState(false);
  const [onboardingExcelOpen, setOnboardingExcelOpen] = useState(false);
  const [reservationExcelHotel, setReservationExcelHotel] = useState<Hotel | null>(
    null,
  );

  const operationsTabRef = useRef<HTMLButtonElement | null>(null);
  const basicTabRef = useRef<HTMLButtonElement | null>(null);
  const featuresTabRef = useRef<HTMLButtonElement | null>(null);
  const reportsTabRef = useRef<HTMLButtonElement | null>(null);

  const activeHotelId = editingHotel?.id ?? selectedHotel?.id;
  const { backups, execute, isPending } = useHotelReset(
    isSuperAdmin && formMode === "edit" ? activeHotelId : undefined,
  );
  const updateGoogleSheetConfig = useAdminGoogleSheetConfig(
    activeHotelId ?? "not-selected",
  );

  const showBasicTab = formMode === "edit" && canViewHotelSettings;
  const showFeaturesTab = formMode === "edit" && canManageFeatures;
  const showReportsTab = formMode === "edit" && isSuperAdmin;
  const showDialogTabs = formMode === "edit" && Boolean(selectedHotel);

  const tenantOptions = useMemo(
    () => buildTenantOptions(initialTenantOwners),
    [initialTenantOwners],
  );
  const hasTenantOptions = tenantOptions.length > 0;

  const { items: directBookingItems } = useAdminDirectBookingOverview({
    query: { limit: 100 },
  });
  const { togglePublish, isToggling: isTogglingDirectBooking } =
    useToggleAdminDirectBookingPublish();

  const directBookingByHotelId = useMemo(() => {
    const map = new Map<string, { isPublished: boolean; slug: string | null }>();
    for (const item of directBookingItems) {
      map.set(item.hotelId, {
        isPublished: item.isPublished,
        slug: item.slug,
      });
    }
    return map;
  }, [directBookingItems]);

  const closeDialog = useCallback(() => {
    if (isSaving) {
      return;
    }
    setIsDialogOpen(false);
    setFormMode("create");
    setActiveTab("operations");
    setSelectedHotel(null);
    setEditingHotel(null);
    setHotelDetailError(null);
    setForm(emptyHotelForm);
  }, [isSaving]);

  useEffect(() => {
    if (!isDialogOpen) return;
    const handleEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && !isSaving) {
        closeDialog();
      }
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [isDialogOpen, isSaving, closeDialog]);

  async function loadHotelForEdit(hotelId: string) {
    if (!canViewHotelSettings) return;
    setIsLoadingHotelDetail(true);
    setHotelDetailError(null);
    try {
      const detail = await requestJson<Hotel>(
        `/api/admin/hotels/${encodeURIComponent(hotelId)}`,
        { method: "GET" },
        () => router.push("/dangnhap?callbackUrl=/admin/hotels"),
      );
      setEditingHotel(detail);
      setForm(hotelToForm(detail));
    } catch (error) {
      if (error instanceof Error && error.message === "UNAUTHORIZED") {
        return;
      }
      setHotelDetailError(
        error instanceof Error
          ? error.message
          : "Không thể tải thông tin cấu hình khách sạn.",
      );
    } finally {
      setIsLoadingHotelDetail(false);
    }
  }

  function openCreateDialog() {
    if (!canManageHotels || !hasTenantOptions) {
      return;
    }
    setFormMode("create");
    setActiveTab("basic");
    setSelectedHotel(null);
    setEditingHotel(null);
    setHotelDetailError(null);
    setForm({ ...emptyHotelForm, tenantId: tenantOptions[0]?.id ?? "" });
    setIsDialogOpen(true);
  }

  function openHotelDetailDialog(
    hotel: AdminHotelReportOverviewItem,
    initialTab: HotelDialogTab = "operations",
  ) {
    setFormMode("edit");
    setActiveTab(initialTab);
    setSelectedHotel({
      id: hotel.hotelId,
      name: hotel.name,
      code: hotel.code,
      status: hotel.status,
    });
    setEditingHotel(null);
    setHotelDetailError(null);
    setForm({
      ...emptyHotelForm,
      name: hotel.name,
      status: hotel.status === "DISABLED" ? "DISABLED" : "ACTIVE",
    });
    setIsDialogOpen(true);
    if (canViewHotelSettings) {
      void loadHotelForEdit(hotel.hotelId);
    }
  }

  async function handleOperationalReset(
    input:
      | { action: "reset" }
      | { action: "restore" | "delete"; backup: HotelResetBackup },
  ) {
    if (!isSuperAdmin || !editingHotel || isSaving) return;
    const hotelLabel = `${editingHotel.name} (${editingHotel.code || editingHotel.id})`;
    const messages = {
      reset: [
        "Đặt lại dữ liệu vận hành?",
        "Sao lưu và đặt lại",
        "Đã sao lưu và đặt lại dữ liệu",
      ],
      restore: [
        "Khôi phục dữ liệu vận hành?",
        "Khôi phục",
        "Đã khôi phục dữ liệu",
      ],
      delete: ["Xóa vĩnh viễn bản sao?", "Xóa vĩnh viễn", "Đã xóa bản sao"],
    };
    const [title, confirmButtonText, success] = messages[input.action];
    const text =
      input.action === "reset"
        ? `Hệ thống sẽ sao lưu dữ liệu của ${hotelLabel} trong 30 ngày trước khi xóa đặt phòng, lưu trú, hóa đơn, sổ sách, giao dịch kho, đơn dịch vụ, khai báo và lịch sử vận hành. Tất cả phòng sẽ chuyển về trống. Nếu sao lưu thất bại, hệ thống sẽ dừng đặt lại.`
        : `Bản sao của ${hotelLabel} lúc ${formatBackupTime(input.backup.createdAt)}. ` +
          (input.action === "delete"
            ? "Bản sao sẽ bị xóa ngay và không thể khôi phục. Dữ liệu hiện tại của khách sạn vẫn được giữ nguyên."
            : "Hệ thống sẽ khôi phục dữ liệu và trạng thái phòng trước lần đặt lại. Nếu có xung đột với dữ liệu mới, hệ thống sẽ dừng khôi phục.");

    const confirmed = await SwalVietSage.fire({
      icon: "warning",
      title,
      text,
      showCancelButton: true,
      confirmButtonText,
      cancelButtonText: "Hủy",
      reverseButtons: false,
      focusCancel: true,
    });
    if (!confirmed.isConfirmed) return;

    setIsSaving(true);
    try {
      await execute(
        input.action === "reset"
          ? input
          : { action: input.action, backupId: input.backup.id },
      );
      void refetchOverview();
      router.refresh();
      await showSuccessAlert(success, editingHotel.name);
    } catch (error) {
      void backups.refetch();
      await showErrorAlert(
        error instanceof HttpError
          ? toApiErrorMessage(error.data)
          : "Vui lòng kiểm tra lại danh sách bản sao trước khi thử lại.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (
      event.key !== "ArrowRight" &&
      event.key !== "ArrowLeft" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }

    event.preventDefault();
    const visibleTabs: HotelDialogTab[] = [
      "operations",
      ...(showBasicTab ? (["basic"] as const) : []),
      ...(showFeaturesTab ? (["features"] as const) : []),
      ...(showReportsTab ? (["reports"] as const) : []),
    ];
    const currentIndex = visibleTabs.indexOf(activeTab);
    let nextTab: HotelDialogTab;
    if (event.key === "Home") {
      nextTab = visibleTabs[0];
    } else if (event.key === "End") {
      nextTab = visibleTabs[visibleTabs.length - 1];
    } else if (event.key === "ArrowRight") {
      nextTab = visibleTabs[(currentIndex + 1) % visibleTabs.length];
    } else {
      nextTab =
        visibleTabs[(currentIndex - 1 + visibleTabs.length) % visibleTabs.length];
    }

    setActiveTab(nextTab);
    if (nextTab === "operations") {
      operationsTabRef.current?.focus();
    } else if (nextTab === "basic") {
      basicTabRef.current?.focus();
    } else if (nextTab === "features") {
      featuresTabRef.current?.focus();
    } else {
      reportsTabRef.current?.focus();
    }
  }

  async function submitHotel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManageHotels) {
      return;
    }
    if (formMode === "create" && !hasTenantOptions) {
      await showWarningAlert(
        "Chưa có tổ chức",
        "Cần có ít nhất một tổ chức hợp lệ trước khi tạo khách sạn.",
      );
      return;
    }

    const validation =
      formMode === "create"
        ? createHotelFormSchema.safeParse(form)
        : updateHotelFormSchema.safeParse(form);
    if (!validation.success) {
      await showWarningAlert(
        "Kiểm tra thông tin",
        validation.error.issues[0]?.message ?? "Thông tin khách sạn chưa hợp lệ.",
      );
      return;
    }

    const tenantExists = tenantOptions.some(
      (tenant) => tenant.id === form.tenantId,
    );
    if (formMode === "create" && !tenantExists) {
      await showWarningAlert(
        "Tổ chức không hợp lệ",
        "Vui lòng chọn tổ chức trong danh sách hiện có.",
      );
      return;
    }

    if (formMode === "edit" && !editingHotel) {
      return;
    }

    const hotelName = form.name.trim();
    const confirmed = await confirmHotelSave(
      formMode,
      hotelName,
      tenantLabel(form.tenantId, tenantOptions),
    );
    if (!confirmed) {
      return;
    }

    try {
      setIsSaving(true);
      await (formMode === "create"
        ? requestJson<Hotel>(
            "/api/admin/hotels",
            {
              method: "POST",
              body: {
                tenantId: form.tenantId,
                name: form.name.trim(),
                ...(form.googleSheetUrl.trim()
                  ? { googleSheetUrl: form.googleSheetUrl.trim() }
                  : {}),
              },
            },
            () => router.push("/dangnhap?callbackUrl=/admin/hotels"),
          )
        : updateGoogleSheetConfig.mutateAsync({
            name: form.name.trim(),
            status: form.status,
            ...(form.googleSheetUrl.trim()
              ? { googleSheetUrl: form.googleSheetUrl.trim() }
              : {}),
            ...(form.googleMapsUrl.trim()
              ? { googleMapsUrl: form.googleMapsUrl.trim() }
              : {}),
            ...(form.latitude ? { latitude: Number(form.latitude) } : {}),
            ...(form.longitude ? { longitude: Number(form.longitude) } : {}),
            ...(form.locationAccuracyMeters
              ? { locationAccuracyMeters: Number(form.locationAccuracyMeters) }
              : {}),
            ...(form.locationSource ? { locationSource: form.locationSource } : {}),
          }));
      void refetchOverview();
      router.refresh();
      closeDialog();
      await showSuccessAlert(
        formMode === "create" ? "Đã tạo khách sạn" : "Đã cập nhật khách sạn",
        formMode === "create"
          ? "Khách sạn mới đã được tạo thành công."
          : "Thông tin khách sạn đã được cập nhật.",
      );
    } catch (error) {
      if (error instanceof Error && error.message === "UNAUTHORIZED") {
        return;
      }
      await showErrorAlert(
        formMode === "create"
          ? "Không thể tạo khách sạn"
          : "Không thể cập nhật khách sạn",
        error instanceof Error ? error.message : "Vui lòng thử lại.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  const handleToggleDirectBooking = async (
    hotelId: string,
    hotelName: string,
    currentPublished: boolean,
  ) => {
    try {
      await togglePublish(hotelId, !currentPublished);
      await showSuccessAlert(
        "Cập nhật thành công",
        !currentPublished
          ? `Đã mở bán Web Đặt Phòng cho ${hotelName}.`
          : `Đã tạm ngưng Web Đặt Phòng cho ${hotelName}.`,
      );
    } catch (err) {
      await showErrorAlert(
        err instanceof Error
          ? err.message
          : "Không thể cập nhật trạng thái Web Đặt Phòng.",
      );
    }
  };

  const handleSort = (column: AdminHotelReportsSortBy) => {
    setPage(1);
    setSort(column);
  };

  const columns = useMemo(
    () => [
      columnHelper.accessor("name", {
        header: () => (
          <button
            type="button"
            onClick={() => handleSort("name")}
            className="inline-flex items-center gap-1 font-semibold text-stone-700 hover:text-[var(--primary)]"
          >
            Khách sạn
          </button>
        ),
        cell: (info) => {
          const row = info.row.original;
          return <span className="font-semibold text-stone-900">{row.name}</span>;
        },
      }),
      columnHelper.accessor("ownerName", {
        header: "Chủ sở hữu",
        cell: (info) => {
          const ownerName = info.getValue();
          return (
            <span className="whitespace-nowrap font-medium text-stone-700">
              {ownerName || "—"}
            </span>
          );
        },
      }),
      columnHelper.accessor("occupancyRate", {
        header: () => (
          <button
            type="button"
            onClick={() => handleSort("occupancy")}
            className="inline-flex items-center gap-1 font-semibold text-stone-700 hover:text-[var(--primary)]"
          >
            Đang lưu trú
          </button>
        ),
        cell: (info) => {
          const row = info.row.original;
          return (
            <span className="whitespace-nowrap font-semibold text-stone-900">
              {row.occupiedRooms}/{row.totalRooms}
            </span>
          );
        },
      }),
      columnHelper.accessor("checkInsCount", {
        header: () => (
          <button
            type="button"
            onClick={() => handleSort("checkIns")}
            className="inline-flex items-center gap-1 font-semibold text-stone-700 hover:text-[var(--primary)]"
          >
            Check-in
          </button>
        ),
        cell: (info) => {
          const row = info.row.original;
          return (
            <span className="font-semibold text-emerald-700">
              {row.checkInsCount}
            </span>
          );
        },
      }),
      columnHelper.accessor("checkOutsCount", {
        header: () => (
          <button
            type="button"
            onClick={() => handleSort("checkOuts")}
            className="inline-flex items-center gap-1 font-semibold text-stone-700 hover:text-[var(--primary)]"
          >
            Check-out
          </button>
        ),
        cell: (info) => {
          const row = info.row.original;
          return (
            <span className="font-semibold text-sky-700">
              {row.checkOutsCount}
            </span>
          );
        },
      }),
      columnHelper.display({
        id: "directBooking",
        header: "Web Đặt Phòng",
        cell: (info) => {
          const row = info.row.original;
          const dbStatus = directBookingByHotelId.get(row.hotelId);
          const isPublished = Boolean(dbStatus?.isPublished);
          return (
            <div
              className="flex items-center justify-center gap-2"
              onClick={(e) => e.stopPropagation()}
            >
              {canManageFeatures ? (
                <button
                  type="button"
                  disabled={isTogglingDirectBooking}
                  onClick={() =>
                    void handleToggleDirectBooking(
                      row.hotelId,
                      row.name,
                      isPublished,
                    )
                  }
                  className={`inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-bold transition cursor-pointer disabled:opacity-50 ${
                    isPublished
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                      : "border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isPublished ? "bg-emerald-600" : "bg-slate-400"
                    }`}
                  />
                  {isPublished ? "Đang mở bán" : "Chưa mở bán"}
                </button>
              ) : (
                <span
                  className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                    isPublished
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-slate-200 bg-slate-100 text-slate-700"
                  }`}
                >
                  {isPublished ? "Đang mở bán" : "Chưa mở bán"}
                </span>
              )}
            </div>
          );
        },
      }),
      columnHelper.accessor("activityLevel", {
        header: "Trạng thái",
        cell: (info) => {
          const row = info.row.original;
          const isDisabled = row.status !== "ACTIVE";
          const badge = getActivityBadge(row.activityLevel);
          return (
            <div className="flex items-center justify-center">
              {isDisabled ? (
                <span className="whitespace-nowrap rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                  Tạm ngưng
                </span>
              ) : (
                <span
                  className={`whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badge.className}`}
                >
                  {badge.label}
                </span>
              )}
            </div>
          );
        },
      }),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      sortBy,
      sortDir,
      directBookingByHotelId,
      canManageFeatures,
      isTogglingDirectBooking,
    ],
  );

  const table = useReactTable({
    data: items,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  return (
    <div className="space-y-5">
      {canManageHotels && !hasTenantOptions ? (
        <section className="rounded-xl border border-dashed border-[var(--outline-variant)] bg-[var(--surface-container-low)] p-4 text-sm text-[var(--on-surface-variant)]">
          Cần có ít nhất một tổ chức hợp lệ trước khi tạo khách sạn. Tạo đối tác khách sạn ở mục Quản lý chủ sở hữu để thiết lập tổ chức trước.
        </section>
      ) : null}

      {/* 4 Platform KPI Cards */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <p className="text-sm font-medium text-stone-600">
            Công suất toàn hệ thống
          </p>
          <p className="mt-1.5 text-2xl font-bold text-[var(--primary)] sm:text-3xl">
            {summary.averageOccupancyRate}%
          </p>
          <p className="mt-1 text-sm text-stone-600">
            {summary.occupiedRooms} / {summary.totalRooms} phòng đang có khách
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <p className="text-sm font-medium text-stone-600">Lượt Check-in</p>
          <p className="mt-1.5 text-2xl font-bold text-emerald-700 sm:text-3xl">
            {summary.totalCheckIns}
          </p>
          <p className="mt-1 text-sm text-stone-600">
            {summary.expectedArrivals} lượt dự kiến đến
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <p className="text-sm font-medium text-stone-600">Lượt Check-out</p>
          <p className="mt-1.5 text-2xl font-bold text-sky-700 sm:text-3xl">
            {summary.totalCheckOuts}
          </p>
          <p className="mt-1 text-sm text-stone-600">
            {summary.expectedDepartures} phòng sắp trả
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <p className="text-sm font-medium text-stone-600">
            Cơ sở đang hoạt động
          </p>
          <p className="mt-1.5 text-2xl font-bold text-stone-900 sm:text-3xl">
            {summary.activeHotels} / {summary.totalHotels}
          </p>
          <p className="mt-1 text-sm text-stone-600">
            {summary.hotelsWithSystemAlerts > 0
              ? `${summary.hotelsWithSystemAlerts} cơ sở có cảnh báo KBTT/OTA`
              : `${summary.busyHotels} cơ sở đang đông khách`}
          </p>
        </div>
      </section>

      {/* Unified Search, Filters & Actions Toolbar */}
      <section className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 lg:max-w-md">
            <label htmlFor="admin-hotels-search" className="sr-only">
              Tìm khách sạn theo tên, mã hoặc khu vực
            </label>
            <VsIcon
              name="search"
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400"
            />
            <input
              id="admin-hotels-search"
              type="search"
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setPage(1);
              }}
              placeholder="Tìm khách sạn (VD: A21, Grand Saigon...)"
              className="min-h-11 w-full rounded-xl border border-stone-300 bg-stone-50/60 py-2 pl-10 pr-4 text-base text-stone-900 placeholder:text-stone-500 focus:border-emerald-600 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canManageHotels && (
              <button
                type="button"
                onClick={() => setOnboardingExcelOpen(true)}
                disabled={isSaving}
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <VsIcon name="table_view" className="text-lg text-emerald-700" />
                Onboarding Excel
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (items.length === 0) {
                  void showWarningAlert(
                    "Không có dữ liệu",
                    "Không có dữ liệu khách sạn để xuất tệp CSV.",
                  );
                  return;
                }
                exportOverviewCsv(items, period.from, period.to);
                void showSuccessAlert(
                  "Xuất báo cáo CSV thành công",
                  `Đã xuất dữ liệu ${items.length} khách sạn từ ${period.from} đến ${period.to}.`,
                );
              }}
              disabled={items.length === 0}
              className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              <VsIcon name="download" className="h-4 w-4" />
              Xuất CSV
            </button>

            {canManageHotels && (
              <button
                type="button"
                onClick={openCreateDialog}
                disabled={!hasTenantOptions || isSaving}
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-xs shadow-emerald-600/20 transition hover:bg-emerald-500 active:scale-98 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <VsIcon name="hotel" className="text-lg" />
                Tạo khách sạn
              </button>
            )}
          </div>
        </div>

        {/* Range & Activity Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3">
          <div className="flex flex-wrap items-center gap-1 rounded-xl border border-stone-200 bg-stone-50 p-1">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setRange(opt.value);
                  setPage(1);
                }}
                className={`min-h-9 whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition ${
                  range === opt.value
                    ? "bg-emerald-600 text-white shadow-xs"
                    : "text-stone-700 hover:bg-white"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Lọc theo mức độ hoạt động"
              value={activityLevel}
              onChange={(e) => {
                setActivityLevel(
                  e.target.value as AdminHotelReportsActivityFilter,
                );
                setPage(1);
              }}
              className="min-h-11 rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-800 focus:border-emerald-600 focus:outline-none"
            >
              {ACTIVITY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => refetchOverview()}
              disabled={isFetchingOverview}
              className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
            >
              <VsIcon name="refresh" className="h-4 w-4" />
              Làm mới
            </button>
          </div>
        </div>
      </section>

      {isOverviewError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
          Không thể cập nhật dữ liệu mới nhất. Đang hiển thị dữ liệu gần nhất.
        </div>
      )}

      {/* Desktop Unified Lean Table */}
      <section className="hidden overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs md:block">
        <div className="overflow-x-auto">
          <table className="w-full text-center text-sm">
            <thead className="border-b border-stone-200 bg-stone-50/80 text-stone-700">
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id}>
                  {headerGroup.headers.map((header) => (
                    <th
                      key={header.id}
                      className="whitespace-nowrap px-4 py-3.5 font-semibold"
                    >
                      {header.isPlaceholder
                        ? null
                        : flexRender(
                            header.column.columnDef.header,
                            header.getContext(),
                          )}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-stone-100">
              {items.length === 0 ? (
                <tr>
                  <td
                    colSpan={columns.length}
                    className="px-4 py-10 text-center text-base text-stone-600"
                  >
                    Không tìm thấy khách sạn nào phù hợp với bộ lọc hiện tại.
                  </td>
                </tr>
              ) : (
                table.getRowModel().rows.map((row) => {
                  const hotel = row.original;
                  return (
                    <tr
                      key={row.id}
                      tabIndex={0}
                      onClick={(e) => {
                        const target = e.target as HTMLElement | null;
                        if (
                          target?.closest(
                            "button, a, input, select, textarea, [data-interactive='true']",
                          )
                        ) {
                          return;
                        }
                        openHotelDetailDialog(hotel, "operations");
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          const target = e.target as HTMLElement | null;
                          if (
                            target?.closest(
                              "button, a, input, select, textarea, [data-interactive='true']",
                            )
                          ) {
                            return;
                          }
                          e.preventDefault();
                          openHotelDetailDialog(hotel, "operations");
                        }
                      }}
                      className="cursor-pointer transition hover:bg-stone-50/80 focus-visible:outline-2 focus-visible:outline-emerald-600"
                    >
                      {row.getVisibleCells().map((cell) => (
                        <td key={cell.id} className="px-4 py-3.5">
                          {flexRender(
                            cell.column.columnDef.cell,
                            cell.getContext(),
                          )}
                        </td>
                      ))}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Mobile Compact Cards */}
      <section className="space-y-3 md:hidden">
        {items.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-base text-stone-600">
            Không tìm thấy khách sạn nào phù hợp.
          </div>
        ) : (
          items.map((hotel) => {
            const isDisabled = hotel.status !== "ACTIVE";
            const badge = getActivityBadge(hotel.activityLevel);
            const hasAlert = hotel.kbttAlertCount > 0 || hotel.otaErrorCount > 0;
            return (
              <button
                key={hotel.hotelId}
                type="button"
                onClick={() => openHotelDetailDialog(hotel, "operations")}
                className="w-full rounded-2xl border border-stone-200 bg-white p-4 text-left shadow-xs transition active:scale-[0.99]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="whitespace-nowrap rounded-md border border-stone-200 bg-stone-50 px-2 py-0.5 text-xs font-semibold text-stone-700">
                        {hotel.code}
                      </span>
                      {isDisabled ? (
                        <span className="whitespace-nowrap rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                          Tạm ngưng
                        </span>
                      ) : (
                        <span
                          className={`whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      )}
                    </div>
                    <h2 className="mt-1 text-balance text-lg font-semibold text-stone-900">
                      {hotel.name}
                    </h2>
                  </div>
                  <span className="whitespace-nowrap text-xs text-stone-500">
                    {formatRelativeTime(hotel.lastActivityAt)}
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl bg-stone-50 p-2.5">
                    <p className="text-xs font-medium text-stone-600">Đang ở</p>
                    <p className="text-base font-bold text-[var(--primary)]">
                      {hotel.occupiedRooms}/{hotel.totalRooms} ({hotel.occupancyRate}%)
                    </p>
                  </div>
                  <div className="rounded-xl bg-emerald-50/70 p-2.5">
                    <p className="text-xs font-medium text-emerald-800">
                      Check-in
                    </p>
                    <p className="text-base font-bold text-emerald-900">
                      {hotel.checkInsCount}
                      {hotel.expectedArrivalsCount > 0
                        ? ` (+${hotel.expectedArrivalsCount} dự kiến)`
                        : ""}
                    </p>
                  </div>
                  <div className="rounded-xl bg-sky-50/70 p-2.5">
                    <p className="text-xs font-medium text-sky-800">Check-out</p>
                    <p className="text-base font-bold text-sky-900">
                      {hotel.checkOutsCount}
                    </p>
                  </div>
                  <div className="rounded-xl bg-stone-50 p-2.5">
                    <p className="text-xs font-medium text-stone-600">
                      Trống sạch
                    </p>
                    <p className="text-base font-bold text-stone-900">
                      {hotel.availableCleanRooms} phòng
                    </p>
                  </div>
                </div>

                {hasAlert && (
                  <p className="mt-2.5 text-xs font-semibold text-rose-700">
                    Cần kiểm tra:{" "}
                    {hotel.kbttAlertCount > 0
                      ? `${hotel.kbttAlertCount} KBTT lỗi`
                      : ""}
                    {hotel.kbttAlertCount > 0 && hotel.otaErrorCount > 0
                      ? " · "
                      : ""}
                    {hotel.otaErrorCount > 0
                      ? `${hotel.otaErrorCount} kênh OTA lỗi`
                      : ""}
                  </p>
                )}
              </button>
            );
          })
        )}
      </section>

      {/* Pagination */}
      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-between rounded-2xl border border-stone-200 bg-white px-4 py-3 text-sm">
          <span className="text-stone-600">
            Trang <strong>{pagination.page}</strong> / {pagination.totalPages} (
            {pagination.total} khách sạn)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pagination.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="min-h-10 whitespace-nowrap rounded-xl border border-stone-300 px-3.5 font-medium text-stone-800 hover:bg-stone-50 disabled:opacity-50"
            >
              Trang trước
            </button>
            <button
              type="button"
              disabled={pagination.page >= pagination.totalPages}
              onClick={() =>
                setPage((p) => Math.min(pagination.totalPages, p + 1))
              }
              className="min-h-10 whitespace-nowrap rounded-xl border border-stone-300 px-3.5 font-medium text-stone-800 hover:bg-stone-50 disabled:opacity-50"
            >
              Trang sau
            </button>
          </div>
        </div>
      )}

      {/* Centered Horizontal Detail / Create Modal */}
      {isDialogOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="hotel-dialog-title"
          onClick={closeDialog}
        >
          <div
            className={`flex max-h-[92vh] w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 ${
              showDialogTabs ? "max-w-5xl sm:h-[min(820px,92vh)]" : "max-w-4xl"
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="shrink-0 border-b border-slate-200 bg-white px-6 pt-5 dark:border-slate-800 dark:bg-slate-900 sm:px-8">
              <div
                className={`flex items-start justify-between gap-4 ${
                  showDialogTabs ? "pb-4" : "pb-5"
                }`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2
                      id="hotel-dialog-title"
                      className="text-balance text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl dark:text-white"
                    >
                      {formMode === "create"
                        ? "Tạo khách sạn mới"
                        : selectedHotel?.name ?? "Chi tiết khách sạn"}
                    </h2>
                    {formMode === "edit" && selectedHotel?.code ? (
                      <span className="whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {selectedHotel.code}
                      </span>
                    ) : null}
                  </div>
                  {formMode === "edit" && editingHotel ? (
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                      Cập nhật {formatDate(editingHotel.updatedAt ?? editingHotel.createdAt)}
                    </p>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={closeDialog}
                  className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  aria-label="Đóng"
                >
                  <VsIcon name="close" className="text-2xl" />
                </button>
              </div>

              {showDialogTabs ? (
                <div
                  role="tablist"
                  aria-label="Phân mục chi tiết khách sạn"
                  className="-mb-px flex items-center gap-1 overflow-x-auto"
                >
                  <button
                    ref={operationsTabRef}
                    id="hotel-dialog-tab-operations"
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "operations"}
                    aria-controls="hotel-dialog-panel-operations"
                    tabIndex={activeTab === "operations" ? 0 : -1}
                    onClick={() => setActiveTab("operations")}
                    onKeyDown={handleTabKeyDown}
                    className={`inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-t-xl border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600/40 sm:text-base ${
                      activeTab === "operations"
                        ? "border-emerald-600 bg-emerald-50/70 text-emerald-800 dark:border-emerald-400 dark:bg-emerald-400/10 dark:text-emerald-300"
                        : "border-transparent text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:bg-slate-800/60 dark:hover:text-slate-100"
                    }`}
                  >
                    <VsIcon name="analytics" className="text-lg" />
                    Báo cáo vận hành
                  </button>

                  {showBasicTab ? (
                    <button
                      ref={basicTabRef}
                      id="hotel-dialog-tab-basic"
                      type="button"
                      role="tab"
                      aria-selected={activeTab === "basic"}
                      aria-controls="hotel-dialog-panel-basic"
                      tabIndex={activeTab === "basic" ? 0 : -1}
                      onClick={() => setActiveTab("basic")}
                      onKeyDown={handleTabKeyDown}
                      className={`inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-t-xl border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600/40 sm:text-base ${
                        activeTab === "basic"
                          ? "border-emerald-600 bg-emerald-50/70 text-emerald-800 dark:border-emerald-400 dark:bg-emerald-400/10 dark:text-emerald-300"
                          : "border-transparent text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:bg-slate-800/60 dark:hover:text-slate-100"
                      }`}
                    >
                      <VsIcon name="hotel" className="text-lg" />
                      Thông tin cơ bản
                    </button>
                  ) : null}

                  {showFeaturesTab ? (
                    <button
                      ref={featuresTabRef}
                      id="hotel-dialog-tab-features"
                      type="button"
                      role="tab"
                      aria-selected={activeTab === "features"}
                      aria-controls="hotel-dialog-panel-features"
                      tabIndex={activeTab === "features" ? 0 : -1}
                      onClick={() => setActiveTab("features")}
                      onKeyDown={handleTabKeyDown}
                      className={`inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-t-xl border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600/40 sm:text-base ${
                        activeTab === "features"
                          ? "border-emerald-600 bg-emerald-50/70 text-emerald-800 dark:border-emerald-400 dark:bg-emerald-400/10 dark:text-emerald-300"
                          : "border-transparent text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:bg-slate-800/60 dark:hover:text-slate-100"
                      }`}
                    >
                      <VsIcon name="tune" className="text-lg" />
                      Tính năng
                    </button>
                  ) : null}

                  {showReportsTab ? (
                    <button
                      ref={reportsTabRef}
                      id="hotel-dialog-tab-reports"
                      type="button"
                      role="tab"
                      aria-selected={activeTab === "reports"}
                      aria-controls="hotel-dialog-panel-reports"
                      tabIndex={activeTab === "reports" ? 0 : -1}
                      onClick={() => setActiveTab("reports")}
                      onKeyDown={handleTabKeyDown}
                      className={`inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-t-xl border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600/40 sm:text-base ${
                        activeTab === "reports"
                          ? "border-emerald-600 bg-emerald-50/70 text-emerald-800 dark:border-emerald-400 dark:bg-emerald-400/10 dark:text-emerald-300"
                          : "border-transparent text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:bg-slate-800/60 dark:hover:text-slate-100"
                      }`}
                    >
                      <VsIcon name="upload_file" className="text-lg" />
                      Sổ &amp; Nhập Excel
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-6 sm:px-8">
              {/* Tab 1: Operations Report (Edit mode only) */}
              {showDialogTabs && selectedHotel ? (
                <div
                  id="hotel-dialog-panel-operations"
                  role="tabpanel"
                  aria-labelledby="hotel-dialog-tab-operations"
                  hidden={activeTab !== "operations"}
                  className={activeTab !== "operations" ? "hidden" : undefined}
                >
                  <HotelReportDetailPanel hotelId={selectedHotel.id} />
                </div>
              ) : null}

              {/* Tab 2: Basic Info (Create or Edit mode) */}
              {formMode === "create" || showBasicTab ? (
                <div
                  id="hotel-dialog-panel-basic"
                  role={showDialogTabs ? "tabpanel" : undefined}
                  aria-labelledby={
                    showDialogTabs ? "hotel-dialog-tab-basic" : undefined
                  }
                  hidden={showDialogTabs && activeTab !== "basic"}
                  className={
                    showDialogTabs && activeTab !== "basic" ? "hidden" : undefined
                  }
                >
                  {formMode === "edit" && isLoadingHotelDetail ? (
                    <div className="space-y-4">
                      <div className="grid gap-4 md:grid-cols-2">
                        <div className="h-16 animate-pulse rounded-xl bg-slate-100" />
                        <div className="h-16 animate-pulse rounded-xl bg-slate-100" />
                      </div>
                      <div className="h-28 animate-pulse rounded-xl bg-slate-100" />
                    </div>
                  ) : formMode === "edit" && hotelDetailError ? (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-center">
                      <p className="text-pretty text-base font-medium text-rose-800">
                        {hotelDetailError}
                      </p>
                      {selectedHotel && (
                        <button
                          type="button"
                          onClick={() => void loadHotelForEdit(selectedHotel.id)}
                          className="mt-3 inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800"
                        >
                          Thử tải lại
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      <form
                        id="hotel-admin-form"
                        onSubmit={submitHotel}
                        className="grid gap-5 md:grid-cols-2"
                      >
                        {formMode === "create" ? (
                          <label className="space-y-2 text-sm font-medium text-slate-700 dark:text-slate-300 md:col-span-2">
                            Tổ chức sở hữu
                            <select
                              value={form.tenantId}
                              onChange={(event) =>
                                setForm((current) => ({
                                  ...current,
                                  tenantId: event.target.value,
                                }))
                              }
                              className="w-full rounded-xl border border-slate-300 bg-slate-50/50 px-4 py-3 text-sm font-medium text-slate-900 outline-none transition-all focus:border-emerald-600 focus:bg-white focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                            >
                              {tenantOptions.map((tenant) => (
                                <option key={tenant.id} value={tenant.id}>
                                  {formatTenantDisplayName(tenant.name, tenant.code)}
                                </option>
                              ))}
                            </select>
                          </label>
                        ) : null}

                        <label className="space-y-2 text-sm font-medium text-slate-700 dark:text-slate-300">
                          Tên khách sạn
                          <input
                            value={form.name}
                            disabled={!canManageHotels}
                            onChange={(event) =>
                              setForm((current) => ({
                                ...current,
                                name: event.target.value,
                              }))
                            }
                            placeholder="Ví dụ: Khách sạn Grand Saigon"
                            className="w-full rounded-xl border border-slate-300 bg-slate-50/50 px-4 py-3 text-sm font-medium text-slate-900 outline-none transition-all focus:border-emerald-600 focus:bg-white focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                          />
                        </label>

                        {formMode === "edit" ? (
                          <label className="space-y-2 text-sm font-medium text-slate-700 dark:text-slate-300">
                            Trạng thái hoạt động
                            <select
                              value={form.status}
                              disabled={!canManageHotels}
                              onChange={(event) =>
                                setForm((current) => ({
                                  ...current,
                                  status: event.target.value as HotelFormState["status"],
                                }))
                              }
                              className="w-full rounded-xl border border-slate-300 bg-slate-50/50 px-4 py-3 text-sm font-medium text-slate-900 outline-none transition-all focus:border-emerald-600 focus:bg-white focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                            >
                              <option value="ACTIVE">Đang hoạt động</option>
                              <option value="DISABLED">Tạm ngưng</option>
                            </select>
                          </label>
                        ) : null}

                        <details
                          open={Boolean(form.googleSheetUrl)}
                          className="group md:col-span-2 rounded-xl border border-slate-200 bg-slate-50/50 p-4 transition-all dark:border-slate-700 dark:bg-slate-800/40"
                        >
                          <summary className="flex cursor-pointer select-none items-center justify-between text-sm font-semibold text-slate-700 dark:text-slate-200">
                            <span className="flex items-center gap-2">
                              <VsIcon
                                name="table_chart"
                                className="text-base text-emerald-600"
                              />
                              Tùy chọn nâng cao: Tích hợp Google Sheets
                            </span>
                            <span className="text-xs text-slate-400 transition-transform group-open:rotate-180">
                              ▼
                            </span>
                          </summary>
                          <div className="mt-3 space-y-2">
                            <input
                              type="url"
                              disabled={!canManageHotels}
                              value={form.googleSheetUrl}
                              onChange={(event) =>
                                setForm((current) => ({
                                  ...current,
                                  googleSheetUrl: event.target.value,
                                }))
                              }
                              placeholder="https://docs.google.com/spreadsheets/d/.../edit"
                              className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-medium text-slate-900 outline-none transition-all focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                            />
                            <span className="block text-pretty text-xs font-normal text-slate-500 dark:text-slate-400">
                              {formMode === "create"
                                ? "Có thể để trống và cấu hình sau. Nếu nhập, hệ thống sẽ kiểm tra quyền truy cập trước khi tạo."
                                : "Để trống để ngắt kết nối. Hệ thống kiểm tra quyền truy cập trước khi lưu."}
                            </span>
                          </div>
                        </details>

                        {formMode === "edit" ? (
                          <div className="md:col-span-2">
                            <LocationFields
                              value={form}
                              onChange={(location) =>
                                setForm((current) => ({ ...current, ...location }))
                              }
                            />
                          </div>
                        ) : null}
                      </form>

                      {isSuperAdmin && formMode === "edit" && editingHotel ? (
                        <section className="mt-6 space-y-3 border-t border-slate-200 pt-4 dark:border-slate-700">
                          <h3 className="text-balance text-base font-semibold">
                            Dữ liệu vận hành
                          </h3>
                          <p className="text-pretty text-sm text-slate-600 dark:text-slate-300">
                            Mỗi lần đặt lại sẽ tạo một bản sao tự xóa sau 30 ngày. Chỉ khôi phục khi chưa có dữ liệu vận hành mới và các phòng vẫn trống.
                          </p>
                          {isPending && (
                            <p role="status">Đang xử lý dữ liệu vận hành…</p>
                          )}
                          {backups.isLoading ? (
                            <p role="status">Đang tải bản sao…</p>
                          ) : backups.isError ? (
                            <button
                              type="button"
                              className="min-h-11 underline"
                              onClick={() => void backups.refetch()}
                            >
                              Không tải được bản sao. Thử lại
                            </button>
                          ) : backups.data?.length ? (
                            <ul className="divide-y divide-slate-200 dark:divide-slate-700">
                              {backups.data.map((backup) => (
                                <li
                                  key={backup.id}
                                  className="flex flex-wrap items-center justify-between gap-2 py-3"
                                >
                                  <div>
                                    <p className="font-medium">
                                      {formatBackupTime(backup.createdAt)} ·{" "}
                                      {backup.rowCount.toLocaleString("vi-VN")} bản ghi
                                    </p>
                                    <p className="text-sm">
                                      Tự xóa lúc {formatBackupTime(backup.expiresAt)}
                                    </p>
                                    {backup.restoredAt && (
                                      <p className="text-sm">
                                        Đã khôi phục lúc{" "}
                                        {formatBackupTime(backup.restoredAt)}
                                      </p>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap gap-2">
                                    {backup.canRestore && !backup.restoredAt && (
                                      <button
                                        type="button"
                                        disabled={isSaving || backups.isFetching}
                                        onClick={() =>
                                          handleOperationalReset({
                                            action: "restore",
                                            backup,
                                          })
                                        }
                                        className="min-h-11 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                      >
                                        Khôi phục
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      disabled={isSaving || backups.isFetching}
                                      onClick={() =>
                                        handleOperationalReset({
                                          action: "delete",
                                          backup,
                                        })
                                      }
                                      className="min-h-11 whitespace-nowrap rounded-xl px-3 text-sm font-semibold text-red-700 hover:underline disabled:opacity-50 dark:text-red-300"
                                    >
                                      Xóa vĩnh viễn
                                    </button>
                                  </div>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-sm">Chưa có bản sao.</p>
                          )}
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() =>
                              handleOperationalReset({ action: "reset" })
                            }
                            className="min-h-11 whitespace-nowrap rounded-xl border border-red-300 bg-white px-4 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950"
                          >
                            Đặt lại dữ liệu vận hành
                          </button>
                        </section>
                      ) : null}
                    </>
                  )}
                </div>
              ) : null}

              {/* Tab 3: Features */}
              {showFeaturesTab && selectedHotel ? (
                <div
                  id="hotel-dialog-panel-features"
                  role="tabpanel"
                  aria-labelledby="hotel-dialog-tab-features"
                  hidden={activeTab !== "features"}
                  className={activeTab !== "features" ? "hidden" : undefined}
                >
                  <HotelFeaturesSection
                    hotelId={selectedHotel.id}
                    hotelName={selectedHotel.name}
                    embeddedInTab
                  />
                </div>
              ) : null}

              {/* Tab 4: Ledgers & Excel Import */}
              {showReportsTab && selectedHotel ? (
                <div
                  id="hotel-dialog-panel-reports"
                  role="tabpanel"
                  aria-labelledby="hotel-dialog-tab-reports"
                  hidden={activeTab !== "reports"}
                  className={
                    activeTab !== "reports"
                      ? "hidden"
                      : "grid gap-4 sm:grid-cols-2"
                  }
                >
                  {isSuperAdmin && editingHotel ? (
                    <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-5 dark:border-slate-700 dark:bg-slate-800/40">
                      <h3 className="text-balance text-base font-bold text-slate-900 dark:text-white">
                        Đặt phòng
                      </h3>
                      <div>
                        <button
                          type="button"
                          onClick={() => {
                            const target = editingHotel;
                            closeDialog();
                            setReservationExcelHotel(target);
                          }}
                          className="inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-xs shadow-emerald-600/20 hover:bg-emerald-500"
                        >
                          <VsIcon name="upload_file" className="text-lg" />
                          Nhập Excel đặt phòng
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="shrink-0 border-t border-slate-100 bg-slate-50/70 px-6 py-4 dark:border-slate-800 dark:bg-slate-900/90 sm:px-8">
              {showDialogTabs && activeTab !== "basic" ? (
                <div className="flex flex-col-reverse items-stretch justify-between gap-3 sm:flex-row sm:items-center">
                  <p className="text-pretty text-sm text-slate-500 dark:text-slate-400">
                    {activeTab === "operations"
                      ? "Dữ liệu vận hành tổng hợp theo thời gian thực, ẩn danh khách lưu trú."
                      : activeTab === "features"
                        ? "Thay đổi tính năng được áp dụng ngay sau khi xác nhận."
                        : "Mọi dữ liệu nhập Excel đều được kiểm tra xem trước trước khi ghi sổ."}
                  </p>
                  <button
                    type="button"
                    onClick={closeDialog}
                    className="min-h-11 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    Đóng
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={closeDialog}
                    disabled={isSaving}
                    className="min-h-11 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                  >
                    {canManageHotels ? "Hủy" : "Đóng"}
                  </button>
                  {canManageHotels ? (
                    <button
                      type="submit"
                      form="hotel-admin-form"
                      disabled={
                        isSaving ||
                        (formMode === "create" && !hasTenantOptions) ||
                        (formMode === "edit" &&
                          (isLoadingHotelDetail || Boolean(hotelDetailError)))
                      }
                      className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-semibold text-white shadow-xs shadow-emerald-600/20 transition-colors hover:bg-emerald-500 active:scale-98 disabled:opacity-50"
                    >
                      {isSaving && !isPending ? "Đang lưu..." : "Lưu thay đổi"}
                    </button>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {onboardingExcelOpen ? (
        <HotelOnboardingExcelModal
          open={onboardingExcelOpen}
          onClose={() => setOnboardingExcelOpen(false)}
          onCompleted={() => {
            void refetchOverview();
            router.refresh();
          }}
        />
      ) : null}

      {isSuperAdmin && reservationExcelHotel ? (
        <ReservationExcelDialog
          hotel={reservationExcelHotel}
          onClose={() => setReservationExcelHotel(null)}
        />
      ) : null}
    </div>
  );
}
