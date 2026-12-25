import Link from "next/link";
import { auth } from "@/auth";
import { adminService } from "@/features/admin/service/admin-service-instance";
import { AdminStaffClient } from "./admin-staff-client";
import { hasWorkspaceCapability } from "@/features/workspace/utils/workspace-context";
import { createAuthorizedApiExecutor } from "@/libs/server-api-auth";
import { loadServerWorkspaceContext } from "@/libs/server-workspace-context";
import type { TenantOption, TenantOwnerPage } from "@/features/admin/types/admin-contract";
import { TenantOwnersClient } from "./tenant-owners-client";

type Props = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function first(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

export default async function AdminUsersPage({ searchParams }: Props) {
  const params = (await searchParams) ?? {};
  const requestedTab = first(params.tab) === "staff" ? "staff" : "owners";
  const requestedTenantId = first(params.tenantId).trim();
  const session = await auth();
  const callbackUrl = "/admin/users" as const;
  const authorizedApi = createAuthorizedApiExecutor({ session, callbackUrl });
  const workspaceContext = await loadServerWorkspaceContext(callbackUrl);
  const canViewPlatformUsers = hasWorkspaceCapability(workspaceContext, "platform.users.view") || hasWorkspaceCapability(workspaceContext, "platform.users.manage");
  const canViewStaff = canViewPlatformUsers && (hasWorkspaceCapability(workspaceContext, "hotel.staff.view") || hasWorkspaceCapability(workspaceContext, "hotel.staff.manage"));
  const canManageStaff = hasWorkspaceCapability(workspaceContext, "hotel.staff.manage");
  const tab = requestedTab === "staff" && canViewStaff ? "staff" : "owners";

  const pageParam = first(params.page);
  const page = pageParam ? Math.max(1, Number.parseInt(pageParam, 10) || 1) : 1;
  const q = first(params.q).trim();

  let ownersPage: TenantOwnerPage = { items: [], total: 0, page: 1, limit: 20 };
  let tenantOptions: TenantOption[] = [];

  if (tab === "owners") {
    ownersPage = await authorizedApi("list tenant owners", (accessToken) =>
      adminService.listTenantOwners({ query: { page, limit: 20, q: q || undefined }, accessToken }),
    );
  } else if (canViewStaff) {
    tenantOptions = await authorizedApi("list tenant options", (accessToken) =>
      adminService.listTenantOptions(accessToken),
    );
  }

  const tenantId = tenantOptions.some((tenant) => tenant.id === requestedTenantId)
    ? requestedTenantId
    : tenantOptions[0]?.id ?? "";

  return (
    <>
      <div className="mx-auto max-w-[1600px] space-y-8">
        <header>
          <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">Quản trị nền tảng</p>
          <h1 className="mt-1.5 text-balance text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Người dùng &amp; Phạm vi truy cập</h1>
        </header>

        <nav className="inline-flex rounded-xl border border-slate-200 bg-white p-1 md:hidden">
          <Link href="/admin/users?tab=owners" prefetch={true} className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${tab === "owners" ? "bg-emerald-600 text-white" : "text-slate-700 hover:bg-slate-50"}`}>Chủ đơn vị</Link>
          {canViewStaff ? <Link href="/admin/users?tab=staff" prefetch={true} className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${tab === "staff" ? "bg-emerald-600 text-white" : "text-slate-700 hover:bg-slate-50"}`}>Nhân viên khách sạn</Link> : null}
        </nav>

        {tab === "owners" ? (
          <TenantOwnersClient
            key={q}
            initialOwners={ownersPage.items}
            total={ownersPage.total}
            page={ownersPage.page}
            limit={ownersPage.limit}
            search={q}
          />
        ) : canViewStaff ? (
          <AdminStaffClient
            tenantOptions={tenantOptions}
            initialTenantId={tenantId}
            canManageStaff={canManageStaff}
          />
        ) : (
          <div className="rounded-xl border border-[var(--outline-variant)] bg-white p-8 text-center text-sm text-[var(--on-surface-variant)]">
            Vai trò hiện tại không có quyền xem nhân viên khách sạn.
          </div>
        )}
      </div>
    </>
  );
}
