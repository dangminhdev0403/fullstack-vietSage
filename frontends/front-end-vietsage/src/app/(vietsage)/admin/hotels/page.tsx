import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { adminService } from "@/features/admin/service/admin-service-instance";
import { canManageHotelFeatures } from "@/features/admin/types/admin-contract";
import { resolveWorkspacePersona } from "@/features/workspace/utils/workspace-context";
import { createAuthorizedApiExecutor } from "@/libs/server-api-auth";
import { loadServerWorkspaceContext } from "@/libs/server-workspace-context";

import { HotelsAdminClient } from "./hotels-admin-client";

const TENANT_OWNER_SELECTOR_PAGE_SIZE = 100;

async function listTenantOwnersForSelector(accessToken?: string) {
  const firstPage = await adminService.listTenantOwners({
    query: { page: 1, limit: TENANT_OWNER_SELECTOR_PAGE_SIZE },
    accessToken,
  });

  const totalPages = Math.ceil(firstPage.total / TENANT_OWNER_SELECTOR_PAGE_SIZE);
  const remainingPages = Array.from({ length: Math.max(0, totalPages - 1) }, (_, index) => index + 2);

  if (remainingPages.length === 0) {
    return firstPage.items;
  }

  const pages = await Promise.all(
    remainingPages.map((page) =>
      adminService.listTenantOwners({
        query: { page, limit: TENANT_OWNER_SELECTOR_PAGE_SIZE },
        accessToken,
      }),
    ),
  );

  return [firstPage, ...pages].flatMap((page) => page.items);
}

export default async function AdminHotelsPage({ searchParams }: {
  searchParams?: Promise<{ page?: string | string[]; q?: string | string[] }>;
}) {
  const params = await searchParams;
  const pageParam = Array.isArray(params?.page) ? params.page[0] : params?.page;
  const queryParam = Array.isArray(params?.q) ? params.q[0] : params?.q;
  const page = Math.max(1, Number.parseInt(pageParam ?? "", 10) || 1);
  const search = queryParam?.trim() ?? "";
  const callbackUrl = "/admin/hotels" as const;
  const context = await loadServerWorkspaceContext(callbackUrl);
  const persona = resolveWorkspacePersona(context.activeRole.code);
  if (persona === "platform_finance") redirect("/finance/billing");
  if (persona !== "platform_admin") notFound();

  const session = await auth();
  const authorizedApi = createAuthorizedApiExecutor({ session, callbackUrl });

  const [hotelsPage, tenantOwners] = await Promise.all([
    authorizedApi("list hotels", (accessToken) =>
      adminService.listHotels({
        query: { page, limit: 25, q: search || undefined },
        accessToken,
      }),
    ),
    authorizedApi("list tenant owners for tenant selector", (accessToken) =>
      listTenantOwnersForSelector(accessToken),
    ),
  ]);

  const canManageFeatures = canManageHotelFeatures(context.permissions);

  return (
    <>
        <div className="mx-auto max-w-[1600px] space-y-5">
          <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="text-sm font-semibold uppercase tracking-[0.18em] text-[var(--secondary)]">
              Nền tảng quản trị
            </span>
            <h1 className="text-balance text-2xl font-semibold text-[var(--primary)] sm:text-3xl">
              Khách sạn &amp; Cơ sở lưu trú
            </h1>
          </header>

          <HotelsAdminClient
            key={search}
            initialHotels={hotelsPage.items}
            page={hotelsPage.page}
            limit={hotelsPage.limit}
            search={search}
            initialTenantOwners={tenantOwners}
            total={hotelsPage.total}
            canManageFeatures={canManageFeatures}
            canResetHotel={context.activeRole.code === "SUPER_ADMIN"}
          />
        </div>
    </>
  );
}
