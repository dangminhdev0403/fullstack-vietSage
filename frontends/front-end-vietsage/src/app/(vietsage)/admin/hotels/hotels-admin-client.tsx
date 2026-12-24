"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { AdminDirectoryPager } from "../_components/admin-directory-pager";
import { type FormEvent, type KeyboardEvent, useMemo, useRef, useState } from "react";
import {
  SwalVietSage,
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
  showWarningAlert,
} from "@/libs/swal";
import { z } from "zod";

import { useHotelReset } from "@/features/admin/hooks/use-hotel-reset";
import type { HotelResetBackup } from "@/features/admin/types/admin-contract";
import { HttpError } from "@/core/http/http-error";
import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import { runtimeConsole } from "@/core/logging/runtime-console";
import { HotelFeaturesSection } from "@/features/admin/components/hotel-features-section";
import { HotelOnboardingExcelModal } from "@/features/admin/components/hotel-onboarding-excel-modal";
import { ReservationExcelDialog } from "@/features/admin/components/reservation-excel-dialog";
import type { Hotel, TenantOwner, TenantSummary } from "@/features/admin/types/admin-contract";
import { useAdminGoogleSheetConfig } from "@/features/hotel-ops/queries/use-google-sheet-config";
import { LocationFields, type LocationValue } from "@/features/marketplace/components/location-fields";
import {
  useAdminDirectBookingOverview,
  useToggleAdminDirectBookingPublish,
} from "@/features/channel-manager/admin/hooks/use-admin-channel-manager-overview";

import {
  AdminHotelExcelImportModal,
  type AdminExcelImportTarget,
} from "@/features/hotel-reports/components/admin-hotel-excel-import-modal";
import { VsIcon } from "../../_components/vs-icon";

type HotelsAdminClientProps = {
  initialHotels: Hotel[];
  initialTenantOwners: TenantOwner[];
  total: number;
  page: number;
  limit: number;
  search: string;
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
type HotelDialogTab = "basic" | "features" | "reports";

const createHotelFormSchema = z.object({
  tenantId: z.string().trim().min(1, "Vui lòng chọn tổ chức."),
  name: z.string().trim().min(1, "Tên khách sạn là bắt buộc."),
});

const updateHotelFormSchema = z.object({
  name: z.string().trim().min(1, "Tên khách sạn là bắt buộc."),
  status: z.enum(["ACTIVE", "DISABLED"]),
});

function isValidTenant(tenant: TenantSummary | null | undefined): tenant is TenantSummary {
  return Boolean(tenant?.id);
}

function formatTenantDisplayName(name: string, code: string): string {
  const cleanName = name.trim();
  if (!cleanName || cleanName.toUpperCase() === "TENANT_OWNER" || cleanName.toUpperCase().startsWith("TENANT_OWNER_")) {
    const numericSuffix = code.replace(/^VSH_TENANT_0*/i, "").replace(/^0+/, "");
    return `Tổ chức Quản lý ${numericSuffix || code}`;
  }
  return cleanName;
}

function buildTenantOptions(tenantOwners: readonly TenantOwner[]): TenantOption[] {
  const byTenantId = new Map<string, TenantOption>();

  for (const owner of tenantOwners) {
    if (!isValidTenant(owner.tenant)) {
      continue;
    }

    if (!byTenantId.has(owner.tenant.id)) {
      byTenantId.set(owner.tenant.id, {
        id: owner.tenant.id,
        name: owner.tenant.name,
        code: owner.tenant.code,
      });
    }
  }

  return [...byTenantId.values()].sort((first, second) => first.name.localeCompare(second.name, "vi", { sensitivity: "base" }));
}

function formatDate(value: string | null | undefined): string {
  if (!value) {
    return "--";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "--";
  }

  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function tenantLabel(tenantId: string, tenantOptions: readonly TenantOption[]): string {
  const tenant = tenantOptions.find((option) => option.id === tenantId);
  return tenant ? formatTenantDisplayName(tenant.name, tenant.code) : "Chưa xác định";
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
    latitude: hotel.latitude == null ? "" : String(hotel.latitude),
    longitude: hotel.longitude == null ? "" : String(hotel.longitude),
    locationAccuracyMeters: hotel.locationAccuracyMeters == null ? "" : String(hotel.locationAccuracyMeters),
    locationSource: hotel.locationSource ?? undefined,
  };
}

function toApiErrorMessage(payload: unknown): string {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return "Không thể xử lý yêu cầu.";
  }

  const data = "data" in payload ? payload.data : null;
  if (data && typeof data === "object" && !Array.isArray(data) && "detail" in data) {
    const detail = data.detail;
    if (typeof detail === "string" && detail.trim()) {
      return detail;
    }
    if (Array.isArray(detail)) {
      return detail.filter((item): item is string => typeof item === "string").join("\n");
    }
  }

  const message = "message" in payload ? payload.message : null;
  return typeof message === "string" && message.trim() ? message : "Không thể xử lý yêu cầu.";
}

async function requestJson<TData>(path: string, options: { method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE"; body?: unknown }): Promise<TData> {
  try {
    const payload = await requestInternalApiEnvelope<TData>(path, options);
    return payload.data;
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) {
    const callbackUrl = `${window.location.pathname}${window.location.search}`;
    runtimeConsole.info("[AUTH_REDIRECT_LOGIN_SOURCE]", {
      source: "hotels-admin-client",
      reason: "backend_401_after_refresh_failed",
      pathname: callbackUrl,
    });
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/dangnhap?reauth=1&callbackUrl=${encodeURIComponent(callbackUrl)}`);
    throw new Error("UNAUTHORIZED");
  }

    if (error instanceof HttpError) {
      throw new Error(toApiErrorMessage(error.data));
    }

    throw error;
  }
}

async function confirmHotelSave(mode: FormMode, hotelName: string, tenantName: string): Promise<boolean> {
  const result = await showConfirmDialog({
    icon: "question",
    title: mode === "create" ? "Tạo khách sạn?" : "Lưu thay đổi khách sạn?",
    text:
      mode === "create"
        ? `Tạo khách sạn ${hotelName} cho ${tenantName}.`
        : `Cập nhật thông tin khách sạn ${hotelName}.`,
    confirmText: mode === "create" ? "Đồng ý tạo" : "Đồng ý lưu",
    cancelText: "Hủy",
  });

  return result.isConfirmed;
}

const formatBackupTime = (value: string) =>
  new Date(value).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });

export function HotelsAdminClient({ initialHotels, initialTenantOwners, total, page, limit, search, canManageFeatures = false, isSuperAdmin = false }: HotelsAdminClientProps) {
  const router = useRouter();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [formMode, setFormMode] = useState<FormMode>("create");
  const [activeTab, setActiveTab] = useState<HotelDialogTab>("basic");
  const [editingHotel, setEditingHotel] = useState<Hotel | null>(null);
  const [form, setForm] = useState(emptyHotelForm);
  const { backups, execute, isPending } = useHotelReset(isSuperAdmin ? editingHotel?.id : undefined);
  const [isSaving, setIsSaving] = useState(false);
  const [loadingHotelId, setLoadingHotelId] = useState<string | null>(null);
  const [excelImportState, setExcelImportState] = useState<{
    open: boolean;
    hotelId: string | null;
    mode: AdminExcelImportTarget;
  }>({ open: false, hotelId: null, mode: "revenue" });
  const basicTabRef = useRef<HTMLButtonElement | null>(null);
  const featuresTabRef = useRef<HTMLButtonElement | null>(null);
  const reportsTabRef = useRef<HTMLButtonElement | null>(null);
  const updateGoogleSheetConfig = useAdminGoogleSheetConfig(
    editingHotel?.id ?? "not-selected",
  );
  const showFeaturesTab =
    formMode === "edit" && canManageFeatures && Boolean(editingHotel);
  const showReportsTab = formMode === "edit" && Boolean(editingHotel);
  const showDialogTabs = showFeaturesTab || showReportsTab;
  const [onboardingExcelOpen, setOnboardingExcelOpen] = useState(false);
  const [reservationExcelHotel, setReservationExcelHotel] = useState<Hotel | null>(null);

  const tenantOptions = useMemo(() => buildTenantOptions(initialTenantOwners), [initialTenantOwners]);
  const hasTenantOptions = tenantOptions.length > 0;

  function openCreateDialog() {
    if (formMode === "create" && !hasTenantOptions) {
      return;
    }

    setFormMode("create");
    setActiveTab("basic");
    setEditingHotel(null);
    setForm({ ...emptyHotelForm, tenantId: tenantOptions[0]?.id ?? "" });
    setIsDialogOpen(true);
  }

  async function openEditDialog(hotel: Hotel) {
    try {
      setLoadingHotelId(hotel.id);
      const detail = await requestJson<Hotel>(`/api/admin/hotels/${encodeURIComponent(hotel.id)}`, {
        method: "GET",
      });
      setFormMode("edit");
      setActiveTab("basic");
      setEditingHotel(detail);
      setForm(hotelToForm(detail));
      setIsDialogOpen(true);
    } catch (error) {
      if (error instanceof Error && error.message === "UNAUTHORIZED") {
        return;
      }

      await showErrorAlert(
        "Không thể tải khách sạn",
        error instanceof Error ? error.message : "Vui lòng thử lại.",
      );
    } finally {
      setLoadingHotelId(null);
    }
  }

  function closeDialog() {
    if (isSaving) {
      return;
    }

    setIsDialogOpen(false);
    setFormMode("create");
    setActiveTab("basic");
    setEditingHotel(null);
    setForm(emptyHotelForm);
  }

  async function handleOperationalReset(
    input: { action: "reset" } | { action: "restore" | "delete"; backup: HotelResetBackup },
  ) {
    if (!isSuperAdmin || !editingHotel || isSaving) return;
    const hotelLabel = `${editingHotel.name} (${editingHotel.code || editingHotel.id})`;
    const messages = {
      reset: ["Đặt lại dữ liệu vận hành?", "Sao lưu và đặt lại", "Đã sao lưu và đặt lại dữ liệu"],
      restore: ["Khôi phục dữ liệu vận hành?", "Khôi phục", "Đã khôi phục dữ liệu"],
      delete: ["Xóa vĩnh viễn bản sao?", "Xóa vĩnh viễn", "Đã xóa bản sao"],
    };
    const [title, confirmButtonText, success] = messages[input.action];
    const text = input.action === "reset"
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
      await execute(input.action === "reset" ? input : { action: input.action, backupId: input.backup.id });
      router.refresh();
      await showSuccessAlert(success, editingHotel.name);
    } catch (error) {
      void backups.refetch();
      await showErrorAlert(error instanceof HttpError ? toApiErrorMessage(error.data) : "Vui lòng kiểm tra lại danh sách bản sao trước khi thử lại.");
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
      "basic",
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
    if (nextTab === "basic") {
      basicTabRef.current?.focus();
    } else if (nextTab === "features") {
      featuresTabRef.current?.focus();
    } else {
      reportsTabRef.current?.focus();
    }
  }

  async function submitHotel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hasTenantOptions) {
      await showWarningAlert(
        "Chưa có tổ chức",
        "Cần có ít nhất một tổ chức hợp lệ trước khi tạo khách sạn.",
      );
      return;
    }

    const validation = formMode === "create" ? createHotelFormSchema.safeParse(form) : updateHotelFormSchema.safeParse(form);
    if (!validation.success) {
      await showWarningAlert(
        "Kiểm tra thông tin",
        validation.error.issues[0]?.message ?? "Thông tin khách sạn chưa hợp lệ.",
      );
      return;
    }

    const tenantExists = tenantOptions.some((tenant) => tenant.id === form.tenantId);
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
      await (
        formMode === "create"
          ? await requestJson<Hotel>("/api/admin/hotels", {
              method: "POST",
              body: {
                tenantId: form.tenantId,
                name: form.name.trim(),
                ...(form.googleSheetUrl.trim()
                  ? { googleSheetUrl: form.googleSheetUrl.trim() }
                  : {}),
              },
            })
          : await updateGoogleSheetConfig.mutateAsync({
                name: form.name.trim(),
                status: form.status,
                ...(form.googleSheetUrl.trim() ? { googleSheetUrl: form.googleSheetUrl.trim() } : {}),
                ...(form.googleMapsUrl.trim() ? { googleMapsUrl: form.googleMapsUrl.trim() } : {}),
                ...(form.latitude ? { latitude: Number(form.latitude) } : {}),
                ...(form.longitude ? { longitude: Number(form.longitude) } : {}),
                ...(form.locationAccuracyMeters ? { locationAccuracyMeters: Number(form.locationAccuracyMeters) } : {}),
                ...(form.locationSource ? { locationSource: form.locationSource } : {}),
            }));
      router.refresh();
      setIsDialogOpen(false);
      setFormMode("create");
      setActiveTab("basic");
      setEditingHotel(null);
      setForm(emptyHotelForm);
      await showSuccessAlert(
        formMode === "create" ? "Đã tạo khách sạn" : "Đã cập nhật khách sạn",
        formMode === "create" ? "Khách sạn mới đã được tạo thành công." : "Thông tin khách sạn đã được cập nhật.",
      );
    } catch (error) {
      if (error instanceof Error && error.message === "UNAUTHORIZED") {
        return;
      }
      await showErrorAlert(
        formMode === "create" ? "Không thể tạo khách sạn" : "Không thể cập nhật khách sạn",
        error instanceof Error ? error.message : "Vui lòng thử lại.",
      );
    } finally {
      setIsSaving(false);
    }
  }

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

  return (
    <div className="space-y-6">
      {!hasTenantOptions ? (
        <section className="rounded-xl border border-dashed border-[var(--outline-variant)] bg-[var(--surface-container-low)] p-5 text-sm text-[var(--on-surface-variant)]">
          Cần có ít nhất một tổ chức hợp lệ trước khi tạo khách sạn. Tạo đối tác khách sạn ở mục Quản lý chủ sở hữu để thiết lập tổ chức trước.
        </section>
      ) : null}

      <section className="rounded-[1.4rem] border border-[#e8dfd1] bg-white/90 p-5 shadow-[0_16px_40px_rgba(23,32,27,0.05)] backdrop-blur-md">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <form action="/admin/hotels" className="relative flex-1 min-w-[200px]">
            <VsIcon name="search" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#8b948d]" />
            <input
              type="search"
              name="q"
              defaultValue={search}
              aria-label="Tìm khách sạn"
              placeholder="Tìm theo khách sạn, mã, tổ chức..."
              className="w-full rounded-xl border border-[#e2d7c5] bg-[#faf6ef] pl-11 pr-4 py-3 text-sm font-semibold text-[#17201b] outline-none transition-all focus:border-[#24473d] focus:bg-white focus:ring-2 focus:ring-[#24473d]/20"
            />
          </form>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setOnboardingExcelOpen(true)}
              disabled={isSaving}
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full border border-[#24473d]/30 bg-[#faf6ef] px-5 py-3 text-sm font-semibold text-[#24473d] transition-all hover:bg-[#f2e8d7] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <VsIcon name="table_view" className="text-lg text-[#24473d]" />
              Onboarding Excel
            </button>
            <button
              type="button"
              onClick={() =>
                setExcelImportState({
                  open: true,
                  hotelId: initialHotels[0]?.id ?? null,
                  mode: "revenue",
                })
              }
              disabled={initialHotels.length === 0 || isSaving}
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full border border-[#24473d]/30 bg-white px-5 py-3 text-sm font-semibold text-[#24473d] transition-all hover:bg-[#faf6ef] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <VsIcon name="upload_file" className="text-lg" />
              Nhập sổ Excel
            </button>
            <button
              type="button"
              onClick={openCreateDialog}
              disabled={!hasTenantOptions || isSaving}
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[#24473d] px-5 py-3 text-sm font-semibold text-[#fff8e8] shadow-md shadow-[#24473d]/20 transition-all hover:bg-[#1a352d] active:scale-98 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <VsIcon name="hotel" className="text-lg text-[#e8b363]" />
              Tạo khách sạn
            </button>
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-[var(--outline-variant)] bg-white">
        <table className="w-full table-fixed text-left text-sm">
          <thead className="border-b bg-[var(--surface-container-low)]">
            <tr>
              <th scope="col" className="w-[50%] px-3 py-3 sm:w-auto">Khách sạn</th>
              <th scope="col" className="hidden px-3 py-3 sm:table-cell">Tổ chức</th>
              <th scope="col" className="px-3 py-3">Web Đặt Phòng</th>
              <th scope="col" className="px-3 py-3">Trạng thái</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {initialHotels.map((hotel) => {
              const organization = hotel.tenant
                ? formatTenantDisplayName(hotel.tenant.name, hotel.tenant.code)
                : tenantLabel(hotel.tenantId, tenantOptions);
              const dbStatus = directBookingByHotelId.get(hotel.id);
              const isPublished = Boolean(dbStatus?.isPublished);
              return (
                <tr key={hotel.id}>
                  <td className="px-3 py-2">
                    <button type="button" disabled={loadingHotelId === hotel.id} className="min-h-11 text-left font-semibold text-[var(--primary)] hover:underline break-words" onClick={() => void openEditDialog(hotel)}>
                      {hotel.name}
                    </button>
                    <p className="break-words text-sm text-[var(--on-surface-variant)]">{hotel.code}{hotel.code ? <span className="sm:hidden"> · </span> : null}<span className="sm:hidden">{organization}</span></p>
                  </td>
                  <td className="hidden break-words px-3 py-2 sm:table-cell">{organization}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {canManageFeatures ? (
                        <button
                          type="button"
                          disabled={isTogglingDirectBooking}
                          onClick={() =>
                            void handleToggleDirectBooking(
                              hotel.id,
                              hotel.name,
                              isPublished,
                            )
                          }
                          className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold transition whitespace-nowrap cursor-pointer disabled:opacity-50 ${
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
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${
                            isPublished
                              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                              : "border-slate-200 bg-slate-100 text-slate-700"
                          }`}
                        >
                          {isPublished ? "Đang mở bán" : "Chưa mở bán"}
                        </span>
                      )}
                      <Link
                        href="/admin/channel-manager"
                        className="text-xs font-semibold text-[#24473d] hover:underline whitespace-nowrap"
                      >
                        Quản lý
                      </Link>
                    </div>
                  </td>
                  <td className="px-3 py-2 font-semibold whitespace-nowrap">{(hotel.status ?? "ACTIVE") === "ACTIVE" ? "Hoạt động" : "Tạm ngưng"}</td>
                </tr>
              );
            })}
            {initialHotels.length === 0 && <tr><td colSpan={4} className="p-8 text-center">Chưa có khách sạn phù hợp.</td></tr>}
          </tbody>
        </table>
        <AdminDirectoryPager path="/admin/hotels" page={page} limit={limit} total={total} search={search} />
      </section>

      {isDialogOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="hotel-dialog-title"
        >
          <div
            className={`flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 ${
              showDialogTabs ? "sm:h-[min(760px,90vh)]" : ""
            }`}
          >
            <div className="shrink-0 border-b border-slate-200 bg-white px-6 pt-6 dark:border-slate-800 dark:bg-slate-900 sm:px-8">
              <div className={`flex items-start justify-between gap-4 ${showDialogTabs ? "pb-4" : "pb-5"}`}>
                <div className="min-w-0">
                  <h2
                    id="hotel-dialog-title"
                    className="text-balance text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl dark:text-white"
                  >
                    {formMode === "create" ? "Tạo khách sạn mới" : "Cập nhật khách sạn"}
                  </h2>
                  {formMode === "edit" && editingHotel ? (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {editingHotel.name}
                      </span>
                      <span>Cập nhật {formatDate(editingHotel.updatedAt ?? editingHotel.createdAt)}</span>
                      {editingHotel.code ? (
                        <span className="whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {editingHotel.code}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={closeDialog}
                  className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#24473d]/40 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  aria-label="Đóng"
                >
                  <VsIcon name="close" className="text-2xl" />
                </button>
              </div>

              {showDialogTabs ? (
                <div
                  role="tablist"
                  aria-label="Phân mục cập nhật khách sạn"
                  className="-mb-px flex items-center gap-1 overflow-x-auto"
                >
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
                    className={`inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-t-xl border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#24473d]/40 sm:text-base ${
                      activeTab === "basic"
                        ? "border-[#24473d] bg-[#24473d]/[0.06] text-[#24473d] dark:border-emerald-400 dark:bg-emerald-400/10 dark:text-emerald-300"
                        : "border-transparent text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:bg-slate-800/60 dark:hover:text-slate-100"
                    }`}
                  >
                    <VsIcon name="hotel" className="text-lg" />
                    Thông tin cơ bản
                  </button>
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
                      className={`inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-t-xl border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#24473d]/40 sm:text-base ${
                        activeTab === "features"
                          ? "border-[#24473d] bg-[#24473d]/[0.06] text-[#24473d] dark:border-emerald-400 dark:bg-emerald-400/10 dark:text-emerald-300"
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
                      className={`inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-t-xl border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#24473d]/40 sm:text-base ${
                        activeTab === "reports"
                          ? "border-[#24473d] bg-[#24473d]/[0.06] text-[#24473d] dark:border-emerald-400 dark:bg-emerald-400/10 dark:text-emerald-300"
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
              <div
                id="hotel-dialog-panel-basic"
                role={showDialogTabs ? "tabpanel" : undefined}
                aria-labelledby={showDialogTabs ? "hotel-dialog-tab-basic" : undefined}
                hidden={showDialogTabs && activeTab !== "basic"}
                className={showDialogTabs && activeTab !== "basic" ? "hidden" : undefined}
              >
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
                        onChange={(event) => setForm((current) => ({ ...current, tenantId: event.target.value }))}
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
                      onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                      placeholder="Ví dụ: Khách sạn Grand Saigon"
                      className="w-full rounded-xl border border-slate-300 bg-slate-50/50 px-4 py-3 text-sm font-medium text-slate-900 outline-none transition-all focus:border-emerald-600 focus:bg-white focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </label>

                  {formMode === "edit" ? (
                    <label className="space-y-2 text-sm font-medium text-slate-700 dark:text-slate-300">
                      Trạng thái hoạt động
                      <select
                        value={form.status}
                        onChange={(event) => setForm((current) => ({ ...current, status: event.target.value as HotelFormState["status"] }))}
                        className="w-full rounded-xl border border-slate-300 bg-slate-50/50 px-4 py-3 text-sm font-medium text-slate-900 outline-none transition-all focus:border-emerald-600 focus:bg-white focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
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
                    <summary className="cursor-pointer text-sm font-semibold text-slate-700 select-none flex items-center justify-between dark:text-slate-200">
                      <span className="flex items-center gap-2">
                        <VsIcon name="table_chart" className="text-base text-emerald-600" />
                        Tùy chọn nâng cao: Tích hợp Google Sheets
                      </span>
                      <span className="text-xs text-slate-400 group-open:rotate-180 transition-transform">▼</span>
                    </summary>
                    <div className="mt-3 space-y-2">
                      <input
                        type="url"
                        value={form.googleSheetUrl}
                        onChange={(event) => setForm((current) => ({ ...current, googleSheetUrl: event.target.value }))}
                        placeholder="https://docs.google.com/spreadsheets/d/.../edit"
                        className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-medium text-slate-900 outline-none transition-all focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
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
                        onChange={(location) => setForm((current) => ({ ...current, ...location }))}
                      />
                    </div>
                  ) : null}
                </form>
                {isSuperAdmin && formMode === "edit" && editingHotel ? (
                  <section className="mt-6 space-y-3 border-t border-slate-200 pt-4 dark:border-slate-700">
                    <h3 className="text-base font-semibold">Dữ liệu vận hành</h3>
                    <p className="text-sm text-slate-600 dark:text-slate-300">
                      Mỗi lần đặt lại sẽ tạo một bản sao tự xóa sau 30 ngày. Chỉ khôi phục khi chưa có dữ liệu vận hành mới và các phòng vẫn trống.
                    </p>
                    {isPending && <p role="status">Đang xử lý dữ liệu vận hành…</p>}
                    {backups.isLoading ? (
                      <p role="status">Đang tải bản sao…</p>
                    ) : backups.isError ? (
                      <button type="button" className="min-h-11 underline" onClick={() => void backups.refetch()}>
                        Không tải được bản sao. Thử lại
                      </button>
                    ) : backups.data?.length ? (
                      <ul className="divide-y divide-slate-200 dark:divide-slate-700">
                        {backups.data.map((backup) => (
                          <li key={backup.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                            <div>
                              <p className="font-medium">{formatBackupTime(backup.createdAt)} · {backup.rowCount.toLocaleString("vi-VN")} bản ghi</p>
                              <p className="text-sm">Tự xóa lúc {formatBackupTime(backup.expiresAt)}</p>
                              {backup.restoredAt && <p className="text-sm">Đã khôi phục lúc {formatBackupTime(backup.restoredAt)}</p>}
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {backup.canRestore && !backup.restoredAt && (
                                <button
                                  type="button"
                                  disabled={isSaving || backups.isFetching}
                                  onClick={() => handleOperationalReset({ action: "restore", backup })}
                                  className="min-h-11 rounded-xl border px-3 text-base font-semibold disabled:opacity-50"
                                >
                                  Khôi phục
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={isSaving || backups.isFetching}
                                onClick={() => handleOperationalReset({ action: "delete", backup })}
                                className="min-h-11 rounded-xl px-3 text-base font-semibold text-red-700 hover:underline disabled:opacity-50 dark:text-red-300"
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
                      onClick={() => handleOperationalReset({ action: "reset" })}
                      className="min-h-11 rounded-xl border border-red-300 px-4 text-base font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950"
                    >
                      Đặt lại dữ liệu vận hành
                    </button>
                  </section>
                ) : null}
              </div>

              {showFeaturesTab && editingHotel ? (
                <div
                  id="hotel-dialog-panel-features"
                  role="tabpanel"
                  aria-labelledby="hotel-dialog-tab-features"
                  hidden={activeTab !== "features"}
                  className={activeTab !== "features" ? "hidden" : undefined}
                >
                  <HotelFeaturesSection
                    hotelId={editingHotel.id}
                    hotelName={editingHotel.name}
                    embeddedInTab
                  />
                </div>
              ) : null}

              {showReportsTab && editingHotel ? (
                <div
                  id="hotel-dialog-panel-reports"
                  role="tabpanel"
                  aria-labelledby="hotel-dialog-tab-reports"
                  hidden={activeTab !== "reports"}
                  className={activeTab !== "reports" ? "hidden" : "grid gap-4 sm:grid-cols-2"}
                >
                  {isSuperAdmin ? (
                    <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-5 dark:border-slate-700 dark:bg-slate-800/40">
                      <h3 className="text-balance text-base font-bold text-slate-900 dark:text-white">
                        Đặt phòng
                      </h3>
                      <div>
                        <button
                          type="button"
                          onClick={() => {
                            setReservationExcelHotel(editingHotel);
                            closeDialog();
                          }}
                          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[#24473d] px-4 py-2 text-base font-semibold text-white hover:bg-[#183e35] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#24473d]"
                        >
                          <VsIcon name="upload_file" className="text-lg" />
                          Nhập Excel đặt phòng
                        </button>
                      </div>
                    </div>
                  ) : null}
                  <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-5 dark:border-slate-700 dark:bg-slate-800/40">
                    <div className="space-y-1.5">
                      <h3 className="text-balance text-base font-bold text-slate-900 dark:text-white">
                        Sổ doanh thu
                      </h3>
                      <p className="text-pretty text-sm text-slate-600 dark:text-slate-300">
                        Đồng bộ khoản phát sinh bổ sung từ file mẫu hoặc file xuất Sổ doanh thu mà không ảnh hưởng luồng nhận/trả phòng.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const targetId = editingHotel.id;
                          closeDialog();
                          setExcelImportState({
                            open: true,
                            hotelId: targetId,
                            mode: "revenue",
                          });
                        }}
                        className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl bg-emerald-800 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-900"
                      >
                        <VsIcon name="upload_file" className="text-lg" />
                        Nhập Excel doanh thu
                      </button>
                      <Link
                        href={`/hotels/${encodeURIComponent(editingHotel.id)}/reports?tab=book`}
                        className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        <span>Mở sổ</span>
                        <VsIcon name="north_east" className="text-base" />
                      </Link>
                    </div>
                  </div>

                  <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-5 dark:border-slate-700 dark:bg-slate-800/40">
                    <div className="space-y-1.5">
                      <h3 className="text-balance text-base font-bold text-slate-900 dark:text-white">
                        Sổ xuất nhập kho
                      </h3>
                      <p className="text-pretty text-sm text-slate-600 dark:text-slate-300">
                        Đồng bộ danh mục mặt hàng, tồn đầu kỳ và phiếu nhập/xuất từ file mẫu hoặc file xuất Sổ kho (S2d-HKD).
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const targetId = editingHotel.id;
                          closeDialog();
                          setExcelImportState({
                            open: true,
                            hotelId: targetId,
                            mode: "inventory",
                          });
                        }}
                        className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl bg-emerald-800 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-900"
                      >
                        <VsIcon name="upload_file" className="text-lg" />
                        Nhập Excel kho hàng
                      </button>
                      <Link
                        href={`/hotels/${encodeURIComponent(editingHotel.id)}/reports?tab=inventory`}
                        className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        <span>Mở sổ</span>
                        <VsIcon name="north_east" className="text-base" />
                      </Link>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="shrink-0 border-t border-slate-100 bg-slate-50/70 px-6 py-4 dark:border-slate-800 dark:bg-slate-900/90 sm:px-8">
              {showDialogTabs && activeTab !== "basic" ? (
                <div className="flex flex-col-reverse items-stretch justify-between gap-3 sm:flex-row sm:items-center">
                  <p className="text-pretty text-sm text-slate-500 dark:text-slate-400">
                    {activeTab === "features"
                      ? "Thay đổi tính năng được áp dụng ngay sau khi xác nhận."
                      : "Mọi dữ liệu nhập Excel đều được kiểm tra xem trước trước khi ghi sổ."}
                  </p>
                  <button
                    type="button"
                    onClick={closeDialog}
                    className="min-h-11 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#24473d]/30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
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
                    className="min-h-11 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    form="hotel-admin-form"
                    disabled={isSaving || (formMode === "create" && !hasTenantOptions)}
                    className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-semibold text-white shadow-md shadow-emerald-600/20 transition-colors hover:bg-emerald-500 active:scale-98 disabled:opacity-50"
                  >
                    {isSaving && !isPending ? "Đang lưu..." : "Lưu thay đổi"}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {excelImportState.open ? (
        <AdminHotelExcelImportModal
          key={`${excelImportState.hotelId ?? "first"}:${excelImportState.mode}`}
          open={excelImportState.open}
          onClose={() =>
            setExcelImportState((current) => ({ ...current, open: false }))
          }
          hotels={initialHotels.map((hotel) => ({
            id: hotel.id,
            name: hotel.name,
            code: hotel.code,
          }))}
          initialHotelId={excelImportState.hotelId}
          initialMode={excelImportState.mode}
        />
      ) : null}
      {onboardingExcelOpen ? (
        <HotelOnboardingExcelModal
          open={onboardingExcelOpen}
          onClose={() => setOnboardingExcelOpen(false)}
          onCompleted={() => router.refresh()}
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
