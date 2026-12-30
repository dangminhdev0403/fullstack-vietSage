import { notFound, redirect } from "next/navigation";

import { auth } from "@/auth";
import { adminService } from "@/features/admin/service/admin-service-instance";
import { canManageHotelFeatures } from "@/features/admin/types/admin-contract";
import type { AdminHotelReportsOverviewResponse } from "@/features/admin-hotel-reports/types/admin-hotel-reports-contract";
import { resolveWorkspacePersona } from "@/features/workspace/utils/workspace-context";
import { createAuthorizedApiExecutor } from "@/libs/server-api-auth";
import { loadServerWorkspaceContext } from "@/libs/server-workspace-context";

import { HotelsAdminClient } from "./hotels-admin-client";

const TENANT_OWNER_SELECTOR_PAGE_SIZE = 100;

const EMPTY_OVERVIEW: AdminHotelReportsOverviewResponse = {
  period: {
    range: "today",
    from: "",
    to: "",
    timezone: "Asia/Ho_Chi_Minh",
    generatedAt: new Date(0).toISOString(),
  },
  summary: {
    totalHotels: 0,
    activeHotels: 0,
    busyHotels: 0,
    quietOrInactiveHotels: 0,
    totalRooms: 0,
    occupiedRooms: 0,
    availableCleanRooms: 0,
    averageOccupancyRate: 0,
    totalCheckIns: 0,
    expectedArrivals: 0,
    totalCheckOuts: 0,
    expectedDepartures: 0,
    hotelsWithSystemAlerts: 0,
  },
  items: [],
  pagination: {
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 0,
  },
};

async function listTenantOwnersForSelector(accessToken?: string) {
  const firstPage = await adminService.listTenantOwners({
    query: { page: 1, limit: TENANT_OWNER_SELECTOR_PAGE_SIZE },
    accessToken,
  });

  const totalPages = Math.ceil(firstPage.total / TENANT_OWNER_SELECTOR_PAGE_SIZE);
  const remainingPages = Array.from(
    { length: Math.max(0, totalPages - 1) },
    (_, index) => index + 2,
  );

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

export default async function AdminHotelsPage({
  searchParams,
}: {
  searchParams?: Promise<{ q?: string | string[] }>;
}) {
  const params = await searchParams;
  const queryParam = Array.isArray(params?.q) ? params.q[0] : params?.q;
  const search = queryParam?.trim() ?? "";
  const callbackUrl = "/admin/hotels" as const;
  const context = await loadServerWorkspaceContext(callbackUrl);
  const persona = resolveWorkspacePersona(context.activeRole.code);

  if (persona === "platform_finance") redirect("/finance/billing");
  if (
    persona === "localmate_manager" ||
    context.activeRole.code.includes("LOCALMATE") ||
    context.activeRole.code.includes("LOCAL_MATE")
  ) {
    redirect("/localmate/guides");
  }
  if (persona !== "platform_admin") notFound();

  const isSuperAdmin = context.activeRole.code === "SUPER_ADMIN";
  const canManageHotels =
    isSuperAdmin || context.permissions.includes("platform.hotels.manage");
  const canViewHotelSettings =
    canManageHotels || context.permissions.includes("platform.hotels.view");
  const canManageFeatures = canManageHotelFeatures(context.permissions);

  const session = await auth();
  const authorizedApi = createAuthorizedApiExecutor({ session, callbackUrl });

  const [initialOverview, tenantOwners] = await Promise.all([
    authorizedApi("get admin hotel reports overview", (accessToken) =>
      adminService.getAdminHotelReportsOverview({
        query: {
          range: "today",
          activityLevel: "all",
          sortBy: "occupancy",
          sortDir: "desc",
          page: 1,
          limit: 25,
          search: search || undefined,
        },
        accessToken,
      }),
    ).catch(() => EMPTY_OVERVIEW),
    canManageHotels
      ? authorizedApi("list tenant owners for tenant selector", (accessToken) =>
          listTenantOwnersForSelector(accessToken),
        ).catch(() => [])
      : Promise.resolve([]),
  ]);

  return (
    <div className="mx-auto max-w-[1600px] space-y-5">
      <header className="space-y-1">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-sm font-semibold uppercase tracking-[0.18em] text-[var(--secondary)]">
            Quản trị nền tảng
          </span>
          <h1 className="text-balance text-2xl font-semibold text-[var(--primary)] sm:text-3xl">
            Khách sạn &amp; Vận hành
          </h1>
        </div>
        <p className="text-pretty text-base text-stone-600">
          Quản lý cơ sở lưu trú, theo dõi công suất phòng và sức khỏe kết nối KBTT/OTA trên toàn hệ thống.
        </p>
      </header>

      <HotelsAdminClient
        initialOverview={initialOverview}
        initialSearch={search}
        initialTenantOwners={tenantOwners}
        canManageHotels={canManageHotels}
        canViewHotelSettings={canViewHotelSettings}
        canManageFeatures={canManageFeatures}
        isSuperAdmin={isSuperAdmin}
      />
    </div>
  );
}
