"use client";

import { type FormEvent, type KeyboardEvent, useMemo, useRef, useState } from "react";
import {
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
  showWarningAlert,
} from "@/libs/swal";
import { z } from "zod";

import { HttpError } from "@/core/http/http-error";
import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import { runtimeConsole } from "@/core/logging/runtime-console";
import { HotelFeaturesSection } from "@/features/admin/components/hotel-features-section";
import type { Hotel, TenantOwner, TenantSummary } from "@/features/admin/types/admin-contract";
import { useAdminGoogleSheetConfig } from "@/features/hotel-ops/queries/use-google-sheet-config";
import { LocationFields, type LocationValue } from "@/features/marketplace/components/location-fields";

import { VsIcon } from "../../_components/vs-icon";

type HotelsAdminClientProps = {
  initialHotels: Hotel[];
  initialTenantOwners: TenantOwner[];
  total: number;
  canManageFeatures?: boolean;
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
type HotelDialogTab = "basic" | "features";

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

export function HotelsAdminClient({ initialHotels, initialTenantOwners, total, canManageFeatures = false }: HotelsAdminClientProps) {
  const [hotels, setHotels] = useState(initialHotels);
  const [query, setQuery] = useState("");
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [formMode, setFormMode] = useState<FormMode>("create");
  const [activeTab, setActiveTab] = useState<HotelDialogTab>("basic");
  const [editingHotel, setEditingHotel] = useState<Hotel | null>(null);
  const [form, setForm] = useState(emptyHotelForm);
  const [isSaving, setIsSaving] = useState(false);
  const [loadingHotelId, setLoadingHotelId] = useState<string | null>(null);
  const basicTabRef = useRef<HTMLButtonElement | null>(null);
  const featuresTabRef = useRef<HTMLButtonElement | null>(null);
  const updateGoogleSheetConfig = useAdminGoogleSheetConfig(
    editingHotel?.id ?? "not-selected",
  );
  const showFeaturesTab =
    formMode === "edit" && canManageFeatures && Boolean(editingHotel);

  const tenantOptions = useMemo(() => buildTenantOptions(initialTenantOwners), [initialTenantOwners]);
  const hasTenantOptions = tenantOptions.length > 0;

  const filteredHotels = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) {
      return hotels;
    }

    return hotels.filter((hotel) =>
      [hotel.name, hotel.code ?? "", tenantLabel(hotel.tenantId, tenantOptions)]
        .join(" ")
        .toLowerCase()
        .includes(normalizedQuery),
    );
  }, [hotels, query, tenantOptions]);

  const activeCount = hotels.filter((hotel) => hotel.status === "ACTIVE" || !hotel.status).length;
  const tenantCount = tenantOptions.length;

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
    let nextTab: HotelDialogTab;
    if (event.key === "Home") {
      nextTab = "basic";
    } else if (event.key === "End") {
      nextTab = "features";
    } else {
      nextTab = activeTab === "basic" ? "features" : "basic";
    }

    setActiveTab(nextTab);
    if (nextTab === "basic") {
      basicTabRef.current?.focus();
    } else {
      featuresTabRef.current?.focus();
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
      const saved =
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
            });

      setHotels((current) => {
        const exists = current.some((hotel) => hotel.id === saved.id);
        return exists ? current.map((hotel) => (hotel.id === saved.id ? saved : hotel)) : [saved, ...current];
      });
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

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: "Tổng khách sạn", value: total || hotels.length, icon: "hotel" },
          { label: "Đang vận hành", value: activeCount, icon: "verified_user" },
          { label: "Tổ chức khả dụng", value: tenantCount, icon: "domain" },
        ].map((metric) => (
          <article key={metric.label} className="rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-low)] p-6">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-[var(--on-surface-variant)]">{metric.label}</p>
                <p className="mt-3 text-4xl font-semibold text-[var(--primary)]">{metric.value}</p>
              </div>
              <span className="inline-flex h-14 w-14 items-center justify-center rounded-xl bg-[var(--secondary-container)] text-[var(--on-secondary-container)]">
                <VsIcon name={metric.icon} className="text-[24px]" />
              </span>
            </div>
          </article>
        ))}
      </section>

      {!hasTenantOptions ? (
        <section className="rounded-xl border border-dashed border-[var(--outline-variant)] bg-[var(--surface-container-low)] p-5 text-sm text-[var(--on-surface-variant)]">
          Cần có ít nhất một tổ chức hợp lệ trước khi tạo khách sạn. Tạo đối tác khách sạn ở mục Quản lý chủ sở hữu để thiết lập tổ chức trước.
        </section>
      ) : null}

      <section className="rounded-[1.4rem] border border-[#e8dfd1] bg-white/90 p-5 shadow-[0_16px_40px_rgba(23,32,27,0.05)] backdrop-blur-md">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 min-w-[200px]">
            <VsIcon name="search" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#8b948d]" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Tìm theo khách sạn, mã, tổ chức..."
              className="w-full rounded-xl border border-[#e2d7c5] bg-[#faf6ef] pl-11 pr-4 py-3 text-sm font-semibold text-[#17201b] outline-none transition-all focus:border-[#24473d] focus:bg-white focus:ring-2 focus:ring-[#24473d]/20"
            />
          </div>
          <button
            type="button"
            onClick={openCreateDialog}
            disabled={!hasTenantOptions || isSaving}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-[#24473d] px-5 py-3 text-sm font-semibold text-[#fff8e8] shadow-md shadow-[#24473d]/20 transition-all hover:bg-[#1a352d] active:scale-98 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <VsIcon name="hotel" className="text-lg text-[#e8b363]" />
            Tạo khách sạn
          </button>
        </div>
      </section>

      <section className="overflow-hidden rounded-[1.6rem] border border-[#e8dfd1] bg-white/95 shadow-[0_16px_45px_rgba(23,32,27,0.06)] backdrop-blur-md">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-sm">
            <colgroup>
              <col className="w-[35%]" />
              <col className="w-[27%]" />
              <col className="w-[19%]" />
              <col className="w-[19%]" />
            </colgroup>
            <thead className="border-b border-[#e5dcd0] bg-[#f6f1e7]/90 text-xs font-semibold uppercase tracking-[0.1em] text-[#69726b]">
              <tr>
                <th className="px-6 py-4 font-semibold">Khách sạn</th>
                <th className="px-6 py-4 font-semibold">Tổ chức</th>
                <th className="px-6 py-4 text-center font-semibold">Trạng thái</th>
                <th className="px-6 py-4 text-center font-semibold">Cập nhật</th>

              </tr>
            </thead>
            <tbody className="divide-y divide-[#f2ebd9]">
              {filteredHotels.map((hotel) => (
                <tr
                  key={hotel.id}
                  onClick={() => void openEditDialog(hotel)}
                  className="group cursor-pointer transition-colors hover:bg-[#fcf8f2]"
                >
                  <td className="px-6 py-4.5 align-middle">
                    <div className="flex items-center gap-3">
                      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-[#24473d] text-[#e8b363] shadow-xs ring-2 ring-[#e8b363]/30">
                        <VsIcon name="hotel" className="text-lg" />
                      </div>
                      <div>
                        <p className="font-semibold text-[#17201b] group-hover:text-[#24473d] transition-colors">{hotel.name}</p>
                        <p className="text-xs font-medium text-[#69726b]">{hotel.code || "Chưa có mã"}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4.5 align-middle">
                    <span className="inline-flex items-center gap-1.5 rounded-xl border border-[#e8dfd1] bg-[#fbf8f2] px-3 py-1.5 font-sans text-xs font-medium text-[#17201b]">
                      <VsIcon name="domain" className="text-[#24473d]" />
                      {hotel.tenant ? formatTenantDisplayName(hotel.tenant.name, hotel.tenant.code) : tenantLabel(hotel.tenantId, tenantOptions)}
                    </span>
                  </td>
                  <td className="px-6 py-4.5 align-middle">
                    <div className="flex items-center justify-center">
                      {(hotel.status ?? "ACTIVE") === "ACTIVE" ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#cbe5d8] bg-[#ecf7f1] px-3.5 py-1 text-xs font-semibold text-[#1a5d3f]">
                        <span className="h-2 w-2 rounded-full bg-[#1a5d3f] animate-pulse"></span>
                        Hoạt động
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e2dad0] bg-[#f5efe8] px-3.5 py-1 text-xs font-semibold text-[#6b6660]">
                        <span className="h-2 w-2 rounded-full bg-[#8c857d]"></span>
                        Tạm ngưng
                      </span>
                    )}
                    </div>
                  </td>
                  <td className="px-6 py-4.5 align-middle text-center text-xs font-medium text-[#69726b]">{formatDate(hotel.updatedAt ?? hotel.createdAt)}</td>
                </tr>
              ))}
              {filteredHotels.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-6 py-12 text-center text-sm font-semibold text-[#6d756e]">Chưa có khách sạn phù hợp.</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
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
              showFeaturesTab ? "sm:h-[min(760px,90vh)]" : ""
            }`}
          >
            <div className="shrink-0 border-b border-slate-200 bg-white px-6 pt-6 dark:border-slate-800 dark:bg-slate-900 sm:px-8">
              <div className={`flex items-start justify-between gap-4 ${showFeaturesTab ? "pb-4" : "pb-5"}`}>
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

              {showFeaturesTab ? (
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
                </div>
              ) : null}
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-6 sm:px-8">
              <div
                id="hotel-dialog-panel-basic"
                role={showFeaturesTab ? "tabpanel" : undefined}
                aria-labelledby={showFeaturesTab ? "hotel-dialog-tab-basic" : undefined}
                hidden={showFeaturesTab && activeTab !== "basic"}
                className={showFeaturesTab && activeTab !== "basic" ? "hidden" : undefined}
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
            </div>

            <div className="shrink-0 border-t border-slate-100 bg-slate-50/70 px-6 py-4 dark:border-slate-800 dark:bg-slate-900/90 sm:px-8">
              {showFeaturesTab && activeTab === "features" ? (
                <div className="flex flex-col-reverse items-stretch justify-between gap-3 sm:flex-row sm:items-center">
                  <p className="text-pretty text-sm text-slate-500 dark:text-slate-400">
                    Thay đổi tính năng được áp dụng ngay sau khi xác nhận.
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
                    {isSaving ? "Đang lưu..." : "Lưu thay đổi"}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
