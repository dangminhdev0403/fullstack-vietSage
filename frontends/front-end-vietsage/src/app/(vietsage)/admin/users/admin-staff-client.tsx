"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { StaffManagementClient } from "@/features/staff-management/components/staff-management-client";
import type { TenantOption } from "@/features/admin/types/admin-contract";
import { VsIcon } from "../../_components/vs-icon";

type Props = {
  tenantOptions: TenantOption[];
  initialTenantId: string;
  canManageStaff: boolean;
};

function formatTenantDisplayName(name: string, code: string): string {
  const cleanName = name.trim();
  if (!cleanName || cleanName.toUpperCase() === "TENANT_OWNER" || cleanName.toUpperCase().startsWith("TENANT_OWNER_")) {
    const numericSuffix = code.replace(/^VSH_TENANT_0*/i, "").replace(/^0+/, "");
    return `Tổ chức Quản lý ${numericSuffix || code}`;
  }
  return cleanName;
}

export function AdminStaffClient({ tenantOptions, initialTenantId, canManageStaff }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [tenantId, setTenantId] = useState(initialTenantId);

  const handleTenantChange = (newTenantId: string) => {
    setTenantId(newTenantId);
    const params = new URLSearchParams(searchParams?.toString() ?? "");
    params.set("tab", "staff");
    if (newTenantId) {
      params.set("tenantId", newTenantId);
    } else {
      params.delete("tenantId");
    }
    router.replace(`/admin/users?${params.toString()}`);
  };

  if (tenantOptions.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        Chưa có tổ chức nào để quản lý nhân viên.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {tenantOptions.length > 1 ? (
        <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <VsIcon name="domain" className="text-xl" />
            </span>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Tổ chức</p>
              <p className="text-sm font-semibold text-slate-900">Chọn tổ chức quản lý nhân sự</p>
            </div>
          </div>
          <div className="w-full sm:w-80">
            <select
              value={tenantId}
              onChange={(e) => handleTenantChange(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 transition-colors focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            >
              {tenantOptions.map((tenant) => (
                <option key={tenant.id} value={tenant.id}>
                  {tenant.code ? `${tenant.code} · ` : ""}{formatTenantDisplayName(tenant.name, tenant.code)}
                </option>
              ))}
            </select>
          </div>
        </section>
      ) : tenantOptions.length === 1 ? (
        <section className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
            <VsIcon name="domain" className="text-lg" />
          </span>
          <div>
            <p className="text-xs font-medium text-slate-500">Tổ chức quản lý</p>
            <p className="text-sm font-semibold text-slate-900">
              {tenantOptions[0].code ? `${tenantOptions[0].code} · ` : ""}{formatTenantDisplayName(tenantOptions[0].name, tenantOptions[0].code)}
            </p>
          </div>
        </section>
      ) : null}

      {tenantId ? (
        <StaffManagementClient
          key={tenantId}
          scope={{ surface: "admin", tenantId }}
          canManage={canManageStaff}
        />
      ) : null}
    </div>
  );
}
