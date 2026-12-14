import { notFound, redirect } from "next/navigation";

import { auth } from "@/auth";
import { adminService } from "@/features/admin/service/admin-service-instance";
import { AdminHotelReportsClient } from "@/features/admin-hotel-reports/components/admin-hotel-reports-client";
import type { AdminHotelReportsOverviewResponse } from "@/features/admin-hotel-reports/types/admin-hotel-reports-contract";
import { resolveWorkspacePersona } from "@/features/workspace/utils/workspace-context";
import { createAuthorizedApiExecutor } from "@/libs/server-api-auth";
import { loadServerWorkspaceContext } from "@/libs/server-workspace-context";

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

export default async function AdminHotelReportsPage() {
  const callbackUrl = "/admin/hotel-reports" as const;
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

  const session = await auth();
  const authorizedApi = createAuthorizedApiExecutor({ session, callbackUrl });

  let initialOverview = EMPTY_OVERVIEW;
  try {
    initialOverview = await authorizedApi(
      "get admin hotel reports overview",
      (accessToken) =>
        adminService.getAdminHotelReportsOverview({
          query: {
            range: "today",
            activityLevel: "all",
            sortBy: "occupancy",
            sortDir: "desc",
            page: 1,
            limit: 25,
          },
          accessToken,
        }),
    );
  } catch {
    // Client query will surface error or retry cleanly
  }

  return (
    <div className="mx-auto max-w-[1600px] space-y-5">
      <header className="space-y-1">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-sm font-semibold uppercase tracking-[0.18em] text-[var(--secondary)]">
            Quản trị nền tảng
          </span>
          <h1 className="text-balance text-2xl font-semibold text-[var(--primary)] sm:text-3xl">
            Báo cáo vận hành khách sạn
          </h1>
        </div>
        <p className="text-pretty text-base text-stone-600">
          Theo dõi công suất phòng, lượt nhận trả phòng và sức khỏe kết nối KBTT/OTA trên toàn hệ thống ở chế độ chỉ đọc, ẩn danh khách lưu trú.
        </p>
      </header>

      <AdminHotelReportsClient initialOverview={initialOverview} />
    </div>
  );
}
