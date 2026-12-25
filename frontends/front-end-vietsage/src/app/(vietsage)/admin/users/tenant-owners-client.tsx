"use client";

import { type FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import {
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
  showWarningAlert,
} from "@/libs/swal";
import { z } from "zod";

import { HttpError } from "@/core/http/http-error";
import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import type { TenantOwner } from "@/features/admin/types/admin-contract";
import { DataTable } from "@/components/ui/data-table";
import { OneTimePasswordDialog } from "@/features/account/security/one-time-password-dialog";
import { useResetTenantOwnerPassword } from "@/features/admin/hooks/use-reset-tenant-owner-password";
import { exportToExcel } from "@/libs/excel-export";
import { AdminDirectoryPager } from "../_components/admin-directory-pager";
import { VsIcon } from "../../_components/vs-icon";

type TenantOwnersClientProps = {
  initialOwners: TenantOwner[];
  total: number;
  page: number;
  limit: number;
  search: string;
};

type FormMode = "create" | "edit";

type OwnerFormState = {
  fullName: string;
  email: string;
  password: string;
  tenantName: string;
  ownerStatus: TenantOwner["status"];
  tenantUserStatus: TenantOwner["tenantUser"]["status"];
};

const _ownerStatuses: TenantOwner["status"][] = ["ACTIVE", "LOCKED", "DISABLED"];
const _tenantUserStatuses: TenantOwner["tenantUser"]["status"][] = ["ACTIVE", "INVITED", "DISABLED"];

const createOwnerSchema = z.object({
  fullName: z.string().trim().min(1, "Tên người đại diện là bắt buộc."),
  email: z.string().trim().email("Email không hợp lệ."),
  password: z.string().min(8, "Mật khẩu cần tối thiểu 8 ký tự."),
  tenantName: z.string().trim().min(1, "Tên tổ chức là bắt buộc."),
});

const editOwnerSchema = z.object({
  fullName: z.string().trim().min(1, "Tên người đại diện là bắt buộc."),
  tenantName: z.string().trim().min(1, "Tên tổ chức là bắt buộc."),
  ownerStatus: z.enum(["ACTIVE", "LOCKED", "DISABLED"]),
  tenantUserStatus: z.enum(["ACTIVE", "INVITED", "DISABLED"]),
});

const OWNER_STATUS_LABELS: Record<string, string> = {
  ACTIVE: "Hoạt động",
  LOCKED: "Đã khóa",
  DISABLED: "Tạm ngưng",
};

function accessLabel(owner: TenantOwner) {
  if (owner.status !== "ACTIVE") return OWNER_STATUS_LABELS[owner.status];
  if (owner.tenantUser.status === "INVITED") return "Chờ kích hoạt";
  return owner.tenantUser.status === "ACTIVE" ? "Hoạt động" : "Tạm ngưng";
}

const emptyForm: OwnerFormState = {
  fullName: "",
  email: "",
  password: "",
  tenantName: "",
  ownerStatus: "ACTIVE",
  tenantUserStatus: "ACTIVE",
};

function ownerToForm(owner: TenantOwner): OwnerFormState {
  return {
    fullName: owner.fullName,
    email: owner.email,
    password: "",
    tenantName: owner.tenant.name,
    ownerStatus: owner.status,
    tenantUserStatus: owner.tenantUser.status,
  };
}

function formatTenantDisplayName(name: string, code: string): string {
  const cleanName = name.trim();
  if (!cleanName || cleanName.toUpperCase() === "TENANT_OWNER" || cleanName.toUpperCase().startsWith("TENANT_OWNER_")) {
    const numericSuffix = code.replace(/^VSH_TENANT_0*/i, "").replace(/^0+/, "");
    return `Tổ chức Quản lý ${numericSuffix || code}`;
  }
  return cleanName;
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

async function requestJson<TData>(path: string, options: { method: "POST" | "PATCH" | "PUT" | "DELETE"; body?: unknown }): Promise<TData> {
  try {
    const res = await requestInternalApiEnvelope<TData>(path, options);
    return res.data;
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) {
      if (typeof window !== "undefined") {
        const callbackUrl = `${window.location.pathname}${window.location.search}`;
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign(`/dangnhap?reauth=1&callbackUrl=${encodeURIComponent(callbackUrl)}`);
      }
      throw new Error("UNAUTHORIZED");
    }
    if (error instanceof HttpError) {
      const data = error.data as Record<string, unknown> | null;
      const detail = typeof data?.detail === "string" ? data.detail : typeof data?.message === "string" ? data.message : null;
      throw new Error(detail ?? "Yêu cầu máy chủ không thành công. Vui lòng thử lại.");
    }
    throw error;
  }
}

async function confirmOwnerSave(mode: FormMode, ownerName: string, tenantName: string): Promise<boolean> {
  const result = await showConfirmDialog({
    icon: "question",
    title: mode === "create" ? "Tạo đối tác mới?" : "Lưu thay đổi đối tác?",
    text:
      mode === "create"
        ? `Tạo tài khoản cho ${ownerName} và tổ chức ${tenantName}.`
        : `Cập nhật thông tin của ${ownerName}.`,
    confirmText: mode === "create" ? "Đồng ý tạo" : "Đồng ý lưu",
    cancelText: "Hủy",
  });

  return result.isConfirmed;
}

export function TenantOwnersClient({ initialOwners, total, page, limit, search }: TenantOwnersClientProps) {
  const router = useRouter();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [formMode, setFormMode] = useState<FormMode>("create");
  const [editingOwner, setEditingOwner] = useState<TenantOwner | null>(null);
  const [form, setForm] = useState<OwnerFormState>(emptyForm);
  const [isSaving, setIsSaving] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const resetPassword = useResetTenantOwnerPassword();
  const [temporaryPassword, setTemporaryPassword] = useState<string | null>(null);
  const [resetAccountLabel, setResetAccountLabel] = useState("");

  async function resetOwnerPassword(owner: TenantOwner) {
    const confirmed = await showConfirmDialog({
      icon: "warning",
      title: "Cấp lại mật khẩu?",
      text: `Tạo mật khẩu tạm thời mới cho ${owner.fullName}. Tất cả phiên hiện tại sẽ bị thu hồi.`,
      confirmText: "Cấp lại mật khẩu",
      cancelText: "Hủy",
    });
    if (!confirmed.isConfirmed) return;
    try {
      const result = await resetPassword.mutateAsync({ tenantOwnerId: owner.id });
      setResetAccountLabel(owner.fullName);
      setTemporaryPassword(result.temporaryPassword);
    } catch (error) {
      await showErrorAlert(
        "Không thể cấp lại mật khẩu",
        error instanceof Error ? error.message : "Vui lòng thử lại.",
      );
    }
  }

  function openCreateDialog() {
    setFormMode("create");
    setEditingOwner(null);
    setForm(emptyForm);
    setShowPassword(false);
    setIsDialogOpen(true);
  }

  function openEditDialog(owner: TenantOwner) {
    setFormMode("edit");
    setEditingOwner(owner);
    setForm(ownerToForm(owner));
    setShowPassword(false);
    setIsDialogOpen(true);
  }

  function closeDialog() {
    if (isSaving) {
      return;
    }
    setIsDialogOpen(false);
    setEditingOwner(null);
    setForm(emptyForm);
    setShowPassword(false);
  }

  async function submitForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validation = formMode === "create" ? createOwnerSchema.safeParse(form) : editOwnerSchema.safeParse(form);
    if (!validation.success) {
      await showWarningAlert(
        "Kiểm tra thông tin",
        validation.error.issues[0]?.message ?? "Thông tin chưa hợp lệ.",
      );
      return;
    }

    const ownerName = form.fullName.trim();
    const tenantName = form.tenantName.trim();
    const confirmed = await confirmOwnerSave(formMode, ownerName, tenantName);
    if (!confirmed) {
      return;
    }

    try {
      setIsSaving(true);
      await (
        formMode === "create"
          ? await requestJson<TenantOwner>("/api/admin/tenant-owners", {
              method: "POST",
              body: {
                owner: {
                  fullName: form.fullName.trim(),
                  email: form.email.trim().toLowerCase(),
                  password: form.password,
                },
                tenant: {
                  name: form.tenantName.trim(),
                },
              },
            })
          : await requestJson<TenantOwner>(`/api/admin/tenant-owners/${encodeURIComponent(editingOwner?.id ?? "")}`, {
              method: "PATCH",
              body: {
                owner: {
                  fullName: form.fullName.trim(),
                  status: form.ownerStatus,
                },
                tenant: {
                  name: form.tenantName.trim(),
                },
                tenantUserStatus: form.tenantUserStatus,
              },
            }));
      router.refresh();
      closeDialog();
      await showSuccessAlert(
        "Thành công",
        formMode === "create" ? "Đã tạo đối tác mới" : "Đã cập nhật đối tác",
      );
    } catch (error) {
      if (error instanceof Error && error.message === "UNAUTHORIZED") {
        return;
      }
      await showErrorAlert(
        "Không thể lưu",
        error instanceof Error ? error.message : "Vui lòng thử lại.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  function handleExportExcel() {
    const listToExport = initialOwners;
    if (listToExport.length === 0) {
      void showWarningAlert(
        "Không có dữ liệu",
        "Không có tài khoản nào để xuất Excel.",
      );
      return;
    }

    const exportData = listToExport.map((owner, idx) => ({
      index: idx + 1,
      tenantCode: owner.tenant.code,
      tenantName: formatTenantDisplayName(owner.tenant.name, owner.tenant.code),
      fullName: owner.fullName,
      email: owner.email,
      tenantUserStatus:
        owner.status === "LOCKED" || owner.tenantUser.status === "DISABLED"
          ? "Vô hiệu hóa"
          : owner.tenantUser.status === "INVITED"
          ? "Đã mời"
          : "Đang hoạt động",
      createdAt: formatDate(owner.createdAt),
      updatedAt: formatDate(owner.updatedAt),
    }));

    exportToExcel({
      filename: `danh-sach-tai-khoan-chu-don-vi-${new Date().toISOString().slice(0, 10)}.xls`,
      sheetName: "Tài khoản Chủ đơn vị",
      columns: [
        { header: "STT", key: "index" },
        { header: "Mã tổ chức", key: "tenantCode" },
        { header: "Tên tổ chức", key: "tenantName" },
        { header: "Họ và tên chủ đơn vị", key: "fullName" },
        { header: "Email tài khoản", key: "email" },
        { header: "Trạng thái tổ chức", key: "tenantUserStatus" },
        { header: "Ngày tạo", key: "createdAt" },
        { header: "Cập nhật lần cuối", key: "updatedAt" },
      ],
      data: exportData,
    });

    void showSuccessAlert(
      "Xuất Excel thành công",
      `Đã xuất ${listToExport.length} tài khoản ra tệp Excel.`,
    );
  }

  return (
    <div className="space-y-6">
      <section className="rounded-[1.4rem] border border-[#e8dfd1] bg-white/90 p-5 shadow-[0_16px_40px_rgba(23,32,27,0.05)] backdrop-blur-md">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <form action="/admin/users" className="relative flex-1 min-w-[200px]">
            <VsIcon name="search" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#8b948d]" />
            <input
              type="search"
              name="q"
              defaultValue={search}
              aria-label="Tìm chủ đơn vị"
              placeholder="Tìm theo tên, email, tổ chức..."
              className="w-full rounded-xl border border-[#e2d7c5] bg-[#faf6ef] pl-11 pr-4 py-3 text-sm font-semibold text-[#17201b] outline-none transition-all focus:border-[#24473d] focus:bg-white focus:ring-2 focus:ring-[#24473d]/20"
            />
          </form>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full border border-[#24473d]/20 bg-white px-5 py-3 text-sm font-semibold text-[#24473d] shadow-sm transition-all hover:bg-[#faf6ef] active:scale-98"
            >
              <VsIcon name="file_download" className="text-lg text-[#24473d]" />
              Xuất trang này ({initialOwners.length})
            </button>
            <button type="button" onClick={openCreateDialog} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-xs shadow-emerald-600/20 transition-all hover:bg-emerald-500 active:scale-98">
              <VsIcon name="person_add" className="text-lg" />
              Tạo đối tác mới
            </button>
          </div>
        </div>
      </section>

      <section className="space-y-2">
        <DataTable
          onRowClick={(owner) => openEditDialog(owner)}
          columns={[
            {
              key: "owner",
              header: "Chủ sở hữu",
              cell: (owner) => (
                <div className="min-w-0">
                  <button type="button" className="min-h-11 text-left font-semibold text-[var(--primary)] hover:underline break-words" onClick={() => openEditDialog(owner)}>
                    {owner.fullName}
                  </button>
                  <p className="break-words text-sm text-[var(--on-surface-variant)] sm:hidden">
                    {formatTenantDisplayName(owner.tenant.name, owner.tenant.code)}
                  </p>
                </div>
              ),
            },
            {
              key: "tenant",
              header: "Tổ chức",
              className: "hidden sm:table-cell",
              headerClassName: "hidden sm:table-cell",
              cell: (owner) => formatTenantDisplayName(owner.tenant.name, owner.tenant.code),
            },
            {
              key: "status",
              header: "Trạng thái",
              cell: (owner) => <span className="text-sm font-semibold">{accessLabel(owner)}</span>,
            },
          ]}
          data={initialOwners}
          getRowKey={(owner) => owner.id}
          emptyMessage="Chưa có đối tác phù hợp."
        />
        <AdminDirectoryPager path="/admin/users" page={page} limit={limit} total={total} search={search} />
      </section>

      {isDialogOpen ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 px-4 py-6 md:items-center">
          <form onSubmit={submitForm} className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h2 className="text-2xl font-semibold text-[var(--primary)]">{formMode === "create" ? "Tạo đối tác mới" : "Cập nhật thông tin đối tác"}</h2>
                {editingOwner && <p className="mt-1 text-sm text-[var(--on-surface-variant)]">Cập nhật {formatDate(editingOwner.updatedAt)}</p>}
              </div>
              <button type="button" onClick={closeDialog} className="rounded-lg p-2 text-[var(--on-surface-variant)] hover:bg-[var(--surface-container-low)]" aria-label="Đóng">
                <VsIcon name="close" className="text-[22px]" />
              </button>
            </div>
            {editingOwner && (
              <button type="button" disabled={resetPassword.isPending} onClick={() => void resetOwnerPassword(editingOwner)} className="mb-4 min-h-11 rounded-lg border px-3 font-semibold">
                Cấp lại mật khẩu
              </button>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              <label className="space-y-2 text-sm font-semibold text-[var(--on-surface)]">
                Tên người đại diện
                <input value={form.fullName} onChange={(event) => setForm((current) => ({ ...current, fullName: event.target.value }))} className="w-full rounded-lg border border-[var(--outline-variant)] px-3 py-2 font-normal outline-none focus:border-[var(--primary)]" />
              </label>
              <label className="space-y-2 text-sm font-semibold text-[var(--on-surface)]">
                Email đăng nhập
                <input type="email" value={form.email} disabled={formMode === "edit"} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} className="w-full rounded-lg border border-[var(--outline-variant)] px-3 py-2 font-normal outline-none disabled:bg-[var(--surface-container-low)] focus:border-[var(--primary)]" />
              </label>
              {formMode === "create" ? (
                <label className="space-y-2 text-sm font-semibold text-[var(--on-surface)]">
                  Mật khẩu
                  <span className="relative block">
                    <input type={showPassword ? "text" : "password"} value={form.password} onChange={(event) => setForm((current) => ({ ...current, password: event.target.value }))} className="w-full rounded-lg border border-[var(--outline-variant)] px-3 py-2 pr-11 font-normal outline-none focus:border-[var(--primary)]" />
                    <button type="button" onClick={() => setShowPassword((value) => !value)} className="absolute right-2 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-[var(--on-surface-variant)] hover:bg-[var(--surface-container-low)]" aria-label={showPassword ? "Hide password" : "Show password"}>
                      <VsIcon name={showPassword ? "visibility_off" : "visibility"} className="text-[20px]" />
                    </button>
                  </span>
                </label>
              ) : null}
              <label className="space-y-2 text-sm font-semibold text-[var(--on-surface)]">
                Tên tổ chức
                <input value={form.tenantName} onChange={(event) => setForm((current) => ({ ...current, tenantName: event.target.value }))} className="w-full rounded-lg border border-[var(--outline-variant)] px-3 py-2 font-normal outline-none focus:border-[var(--primary)]" />
              </label>
              {formMode === "edit" ? (
                <label className="space-y-2 text-sm font-semibold text-[var(--on-surface)]">
                  Trạng thái tổ chức
                  <select
                    value={
                      form.ownerStatus === "LOCKED" || form.tenantUserStatus === "DISABLED"
                        ? "DISABLED"
                        : form.tenantUserStatus === "INVITED"
                        ? "INVITED"
                        : "ACTIVE"
                    }
                    onChange={(event) => {
                      const val = event.target.value;
                      if (val === "DISABLED") {
                        setForm((current) => ({
                          ...current,
                          ownerStatus: "LOCKED",
                          tenantUserStatus: "DISABLED",
                        }));
                      } else if (val === "INVITED") {
                        setForm((current) => ({
                          ...current,
                          ownerStatus: "ACTIVE",
                          tenantUserStatus: "INVITED",
                        }));
                      } else {
                        setForm((current) => ({
                          ...current,
                          ownerStatus: "ACTIVE",
                          tenantUserStatus: "ACTIVE",
                        }));
                      }
                    }}
                    className="w-full rounded-lg border border-[var(--outline-variant)] px-3 py-2 font-normal outline-none focus:border-[var(--primary)]"
                  >
                    <option value="ACTIVE">Đang hoạt động</option>
                    <option value="DISABLED">Vô hiệu hóa</option>
                    <option value="INVITED">Đã mời</option>
                  </select>
                </label>
              ) : null}
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={closeDialog} disabled={isSaving} className="min-h-11 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50">Hủy</button>
              <button type="submit" disabled={isSaving} className="min-h-11 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs shadow-emerald-600/20 transition-colors hover:bg-emerald-500 disabled:opacity-50">{isSaving ? "Đang lưu..." : "Lưu"}</button>
            </div>
          </form>
        </div>
      ) : null}
      <OneTimePasswordDialog temporaryPassword={temporaryPassword} accountLabel={resetAccountLabel} onClose={() => { setTemporaryPassword(null); setResetAccountLabel(""); resetPassword.reset(); }} />
    </div>
  );
}
