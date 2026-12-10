import { normalizeDayFilter, parseRequestPage, parseRequestSort } from "@/features/hotel-ops/utils/request-date-filter";
import { auth } from "@/auth";

import { notFound } from "next/navigation";
import { RequestQueueClient } from "./request-queue-client";
import { hotelOpsService } from "@/features/hotel-ops/service/hotel-ops-service-instance";
import type { ListHotelRequestsQuery } from "@/features/hotel-ops/types/hotel-ops-contract";
import { assertCanAccessHotelOps, canUseHotelId, requireHotelOpsServerTokens } from "@/features/hotel-ops/utils/hotel-route-auth";
import { canLoadRequestServiceCatalog } from "@/features/hotel-ops/utils/request-page-permissions";
import { createAuthorizedApiExecutor } from "@/libs/server-api-auth";
import { loadServerWorkspaceContext } from "@/libs/server-workspace-context";

type RequestsPageProps = {
  params: Promise<{ hotelId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export const dynamic = "force-dynamic";

function getFirst(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function HotelRequestsPage({ params, searchParams }: RequestsPageProps) {
  const { hotelId } = await Promise.resolve(params);
  const resolvedSearchParams = (await searchParams) ?? {};
  const callbackUrl = `/hotels/${hotelId}/requests` as const;
  const session = await auth();
  assertCanAccessHotelOps(session, callbackUrl);
  const tokens = await requireHotelOpsServerTokens(callbackUrl);
  const workspaceContext = await loadServerWorkspaceContext(callbackUrl, tokens.accessToken);

  const canAccessRequests =
    workspaceContext.permissions.includes("hotel.requests.view") ||
    workspaceContext.permissions.includes("hotel.requests.manage") ||
    workspaceContext.permissions.includes("hotel.requests.coordinate") ||
    workspaceContext.permissions.includes("hotel.requests.execute");

  if (!canUseHotelId(workspaceContext, hotelId) || !canAccessRequests) {
    notFound();
  }

  const query: ListHotelRequestsQuery = {
    page: parseRequestPage(getFirst(resolvedSearchParams.page), 1),
    limit: Math.min(100, parseRequestPage(getFirst(resolvedSearchParams.limit), 20)),
    ...parseRequestSort(getFirst(resolvedSearchParams.sortBy), getFirst(resolvedSearchParams.sortDirection)),
    q: getFirst(resolvedSearchParams.q)?.trim() || undefined,
    roomNumber: getFirst(resolvedSearchParams.roomNumber),
    serviceItemId: getFirst(resolvedSearchParams.serviceItemId),
    priority: getFirst(resolvedSearchParams.priority) as ListHotelRequestsQuery["priority"],
    status: getFirst(resolvedSearchParams.status) as ListHotelRequestsQuery["status"],
    assignedToUserId: getFirst(resolvedSearchParams.assignedToUserId),
    from: normalizeDayFilter(getFirst(resolvedSearchParams.from), "start"),
    to: normalizeDayFilter(getFirst(resolvedSearchParams.to), "end"),
  };

  const summaryQuery = {
    q: query.q,
    roomNumber: query.roomNumber,
    serviceItemId: query.serviceItemId,
    priority: query.priority,
    assignedToUserId: query.assignedToUserId,
  };

  let requestsPage;
  let requestSummary;
  let serviceItemsPage;

  try {
    const authorizedApi = createAuthorizedApiExecutor({ session, callbackUrl });
    [requestsPage, requestSummary, serviceItemsPage] = await Promise.all([
      authorizedApi("list hotel requests", (accessToken) => hotelOpsService.listRequests(hotelId, { query, accessToken })),
      authorizedApi("summarize hotel requests", (accessToken) => hotelOpsService.getRequestsSummary(hotelId, { query: summaryQuery, accessToken })),
      canLoadRequestServiceCatalog(workspaceContext.permissions)
        ? authorizedApi("list service items", (accessToken) => hotelOpsService.listServiceItems(hotelId, { query: { page: 1, limit: 100 }, accessToken }))
        : Promise.resolve({ page: 1, limit: 100, total: 0, items: [] }),
    ]);
  } catch (error) {
    console.error("[STAFF_REQUESTS_PAGE_ERROR]", {
      hotelId,
      errorName: error instanceof Error ? error.name : "Unknown",
      errorMessage: error instanceof Error ? error.message : String(error),
    });

    return (
      <section className="rounded-xl border border-[var(--outline-variant)] bg-white p-6 text-sm text-[var(--on-surface-variant)]">
        <p className="font-semibold text-[var(--primary)]">Không thể tải trung tâm yêu cầu</p>
        <p className="mt-1">Vui lòng kiểm tra quyền hạn của vai trò hiện tại ({workspaceContext.activeRole.name}).</p>
      </section>
    );
  }

  const initialFilters = Object.fromEntries(
    ["q", "status", "roomNumber", "serviceItemId", "priority", "assignedToUserId", "from", "to", "tab", "sortBy", "sortDirection"].map((key) => [key, getFirst(resolvedSearchParams[key]) ?? ""]),
  );

  return (
    <>
      <header className="flex flex-col gap-2">
        <p className="text-sm font-semibold uppercase tracking-[0.12em] text-[var(--on-surface-variant)]">TRUNG TÂM YÊU CẦU</p>
        <h1 className="vs-display text-[32px] font-semibold text-[var(--primary)] md:text-[40px]">Yêu cầu và hội thoại</h1>
      </header>
      <RequestQueueClient
        hotelId={hotelId}
        requests={requestsPage.items}
        total={requestsPage.total}
        page={requestsPage.page}
        pageSize={requestsPage.limit}
        summary={requestSummary}
        serviceItems={serviceItemsPage.items}
        initialFilters={initialFilters}
        canManageServices={canLoadRequestServiceCatalog(workspaceContext.permissions)}
        ownerApiBasePath={`/api/hotel-ops/hotels/${hotelId}/requests`}
        initialDetailRequestId={getFirst(resolvedSearchParams.requestId)}
        initialHighlightOrderId={getFirst(resolvedSearchParams.orderId)}
      />
    </>
  );
}
