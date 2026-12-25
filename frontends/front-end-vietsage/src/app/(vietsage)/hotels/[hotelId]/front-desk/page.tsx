import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { resolveWorkspacePersona } from "@/features/workspace/config/workspace-registry";

import { auth } from "@/auth";
import { hotelOpsService } from "@/features/hotel-ops/service/hotel-ops-service-instance";
import type {
  HotelArrival,
  HotelArrivalGroup,
  HotelOpsPage,
  HotelRoomSummary,
} from "@/features/hotel-ops/types/hotel-ops-contract";
import {
  assertCanAccessHotelOps,
  canUseHotelId,
  requireHotelOpsServerTokens,
} from "@/features/hotel-ops/utils/hotel-route-auth";
import {
  getArrivalDateRange,
  type ArrivalRange,
} from "@/features/hotel-ops/utils/arrival-date-range";
import { HttpError } from "@/core/http/http-error";
import { createAuthorizedApiExecutor } from "@/libs/server-api-auth";
import { loadServerWorkspaceContext } from "@/libs/server-workspace-context";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import {
  FRONTDESK_CAMERA_INTEGRATION,
  hasHotelFeature,
} from "@/features/hotel-features/hotel-features";
import { CameraIntegrationTab } from "@/features/camera/components/camera-integration-tab";
import { InHouseReconciliation } from "@/features/kbtt/components/in-house-reconciliation";
import { FrontDeskInHouseTable } from "./front-desk-in-house-table";
import { FrontDeskArrivalsTable } from "./front-desk-arrivals-table";
import { FrontDeskGroupsTable } from "./front-desk-groups-table";
import { FrontDeskSearchBar } from "./front-desk-search-bar";
import { FrontDeskLiveRefresh } from "./front-desk-live-refresh";

export const dynamic = "force-dynamic";

function isNextRouterError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "digest" in error;
}

const PAGE_SIZE = 20;

type FrontDeskTab = "in-house" | "arrivals" | "groups" | "kbtt" | "traffic";
type PageProps = {
  params: Promise<{ hotelId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
  baseRoutePrefix?: `/${string}`;
};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function positivePage(value: string | undefined): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
}

function frontDeskHref(
  hotelId: string,
  input: { tab: FrontDeskTab; range?: ArrivalRange; q?: string; page?: number },
  baseRoutePrefix = "/hotels",
): string {
  const query = new URLSearchParams({ tab: input.tab });
  if (input.range && (input.tab === "arrivals" || input.tab === "groups")) query.set("range", input.range);
  if (input.q && input.tab !== "kbtt") query.set("q", input.q);
  if (input.page && input.page > 1 && input.tab !== "kbtt") query.set("page", String(input.page));
  return `${baseRoutePrefix}/${encodeURIComponent(hotelId)}/front-desk?${query.toString()}`;
}


function Pagination({
  hotelId,
  tab,
  range,
  q,
  page,
  total,
  pageSize = PAGE_SIZE,
  baseRoutePrefix = "/hotels",
}: {
  hotelId: string;
  tab: FrontDeskTab;
  range: ArrivalRange;
  q: string;
  page: number;
  total: number;
  pageSize?: number;
  baseRoutePrefix?: `/${string}`;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (totalPages === 1) return null;

  return (
    <nav
      className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-5"
      aria-label="Phân trang"
    >
      {page > 1 ? (
        <Link
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 shadow-2xs transition-all hover:border-slate-400 hover:bg-slate-50 hover:text-slate-900"
          href={frontDeskHref(hotelId, { tab, range, q, page: page - 1 }, baseRoutePrefix)}
        >
          <VsIcon name="arrow_back" className="h-4 w-4" />
          <span>Trang trước</span>
        </Link>
      ) : (
        <span />
      )}
      <span className="text-sm font-semibold text-slate-600">
        Trang {page} / {totalPages}
      </span>
      {page < totalPages ? (
        <Link
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 shadow-2xs transition-all hover:border-slate-400 hover:bg-slate-50 hover:text-slate-900"
          href={frontDeskHref(hotelId, { tab, range, q, page: page + 1 }, baseRoutePrefix)}
        >
          <span>Trang sau</span>
          <VsIcon name="arrow_forward" className="h-4 w-4" />
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

export default async function FrontDeskPage({ params, searchParams, baseRoutePrefix = "/hotels" }: PageProps) {
  const { hotelId } = await params;
  const query = (await searchParams) ?? {};
  const callbackUrl = `${baseRoutePrefix}/${hotelId}/front-desk` as `/${string}`;
  const session = await auth();
  assertCanAccessHotelOps(session, callbackUrl);
  const tokens = await requireHotelOpsServerTokens(callbackUrl);
  const context = await loadServerWorkspaceContext(callbackUrl, tokens.accessToken);
  const userPersona = resolveWorkspacePersona(context.activeRole.code);
  if (userPersona === "housekeeping") {
    redirect(`${baseRoutePrefix}/${encodeURIComponent(hotelId)}/rooms?status=processing`);
  }

  const currentHotel = context.accessibleHotels.find((hotel) => hotel.id === hotelId);
  const canViewArrivals = context.permissions.includes("hotel.reservations.view");
  const canViewKbtt = context.permissions.some((p) =>
    ["hotel.kbtt.declarations.view", "hotel.kbtt.declarations.manage"].includes(p),
  );
  const canManageKbttDeclarations = context.permissions.includes("hotel.kbtt.declarations.manage");
  const canViewInHouse = context.permissions.includes("hotel.rooms.view");
  const canViewCameraTraffic =
    hasHotelFeature(currentHotel?.enabledFeatures, FRONTDESK_CAMERA_INTEGRATION) &&
    (context.permissions.includes("hotel.stays.view") ||
      context.permissions.includes("hotel.stays.manage"));
  const canManageCamera = context.permissions.includes("hotel.stays.manage");
  if (
    !canUseHotelId(context, hotelId) ||
    (!canViewArrivals && !canViewInHouse && !canViewKbtt && !canViewCameraTraffic)
  ) {
    notFound();
  }

  const rawTab = first(query.tab);
  if (rawTab === "kbtt") {
    redirect(frontDeskHref(hotelId, { tab: "in-house", q: first(query.q), page: positivePage(first(query.page)) }, baseRoutePrefix));
  }
  const requestedTab: FrontDeskTab =
    rawTab === "kbtt"
      ? "in-house"
      : rawTab === "traffic"
        ? "traffic"
        : rawTab === "groups"
          ? "groups"
          : rawTab === "arrivals"
            ? "arrivals"
            : "in-house";
  const tab: FrontDeskTab =
    requestedTab === "traffic" && canViewCameraTraffic && !canViewKbtt
      ? "traffic"
      : requestedTab === "traffic" && canViewCameraTraffic && canViewKbtt
        ? "in-house"
        : requestedTab === "in-house" && canViewKbtt && !canViewInHouse
          ? "in-house"
          : requestedTab === "groups" && canViewArrivals
            ? "groups"
            : requestedTab === "in-house" && canViewInHouse
              ? "in-house"
              : requestedTab === "arrivals" && canViewArrivals
                ? "arrivals"
                : canViewInHouse || canViewKbtt
                  ? "in-house"
                  : canViewCameraTraffic
                    ? "traffic"
                    : canViewArrivals
                      ? "arrivals"
                      : "in-house";
  const rawRange = first(query.range);
  const range: ArrivalRange =
    rawRange === "today" || rawRange === "tomorrow" || rawRange === "week"
      ? rawRange
      : "upcoming";
  const q = (first(query.q) ?? "").trim().slice(0, 120);
  const page = positivePage(first(query.page));
  const renderedAt = new Date();
  const todayYmd = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(renderedAt);
  const dateRange = getArrivalDateRange(range, todayYmd);
  const authorizedApi = createAuthorizedApiExecutor({ session, callbackUrl });

  let arrivalsPage: HotelOpsPage<HotelArrival> | null = null;
  let groupsPage: HotelOpsPage<HotelArrivalGroup> | null = null;
  let inHousePage: HotelOpsPage<HotelRoomSummary> | null = null;
  let loadFailed = false;

  try {
    if (tab === "groups") {
      groupsPage = await authorizedApi("load front desk booking groups", (accessToken) =>
        hotelOpsService.listArrivalGroups(hotelId, {
          query: { ...(q ? { q } : dateRange), page, limit: PAGE_SIZE },
          accessToken,
        }),
      );
    } else if (tab === "arrivals") {
      arrivalsPage = await authorizedApi("load front desk bookings", (accessToken) =>
        hotelOpsService.listArrivals(hotelId, {
          query: {
            view: "individual-bookings",
            ...(q ? {} : dateRange),
            ...(q ? { q } : {}),
            page,
            limit: PAGE_SIZE,
          },
          accessToken,
        }),
      );
    } else if (tab === "in-house" && canViewInHouse && !canViewKbtt) {
      inHousePage = await authorizedApi("load in-house guests", (accessToken) =>
        hotelOpsService.listRooms(hotelId, {
          query: {
            status: "IN_HOUSE",
            ...(q ? { q } : {}),
            page,
            limit: PAGE_SIZE,
          },
          accessToken,
        }),
      );
    }
  } catch (error) {
    if (isNextRouterError(error)) {
      throw error;
    }
    loadFailed = true;
    console.error("[FRONT_DESK_PAGE_ERROR]", {
      hotelId,
      tab,
      errorName: error instanceof Error ? error.name : "Unknown",
      errorMessage: error instanceof Error ? error.message : String(error),
      errorStatus: error instanceof HttpError ? error.status : undefined,
      requestUrl: error instanceof HttpError ? error.requestUrl : undefined,
    });
  }

  const total = groupsPage?.total ?? arrivalsPage?.total ?? inHousePage?.total ?? 0;
  const isBookingTab = tab === "arrivals" || tab === "groups";
  const canOperateArrivals =
    canViewInHouse &&
    (context.permissions.includes("hotel.reservations.manage") ||
      context.permissions.includes("hotel.stays.check-in"));
  const canViewBilling =
    context.permissions.includes("hotel.billing.view") ||
    context.permissions.includes("hotel.billing.manage") ||
    context.permissions.includes("hotel.billing.checkout");
  const canCheckoutBilling =
    context.permissions.includes("hotel.billing.checkout") ||
    context.permissions.includes("hotel.billing.manage");
  const canManageStays =
    context.permissions.includes("hotel.stays.manage") ||
    context.permissions.includes("hotel.stays.check-in");
  const canCheckOutStay =
    context.permissions.includes("hotel.stays.checkout") ||
    context.permissions.includes("hotel.stays.manage");
  const canCheckInStay =
    context.permissions.includes("hotel.stays.check-in") ||
    context.permissions.includes("hotel.stays.manage");
  const canManageReservations = context.permissions.includes("hotel.reservations.manage");
  const canViewRequests =
    context.permissions.includes("hotel.requests.view") ||
    context.permissions.includes("hotel.requests.manage") ||
    context.permissions.includes("hotel.requests.execute");

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.14em] text-[var(--secondary)]">
            VẬN HÀNH LỄ TÂN{currentHotel?.name ? ` — ${currentHotel.name}` : ""}
          </p>
          <h1 className="vs-display mt-2 text-4xl font-semibold text-[var(--primary)] text-balance">
            Quản lý khách lưu trú
          </h1>
        </div>
      </header>

      {/* Primary Navigation & Booking Type Switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <nav
          className="inline-flex flex-wrap gap-1.5 rounded-2xl border border-slate-200 bg-slate-100/80 p-1 shadow-2xs md:hidden"
          aria-label="Nghiệp vụ lễ tân"
        >
          {canViewInHouse || canViewKbtt ? (
            <Link
              aria-current={tab === "in-house" ? "page" : undefined}
              className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-bold whitespace-nowrap transition-all ${
                tab === "in-house"
                  ? "border border-slate-200 bg-white text-blue-700 shadow-xs"
                  : "text-slate-600 hover:bg-white/60 hover:text-slate-900"
              }`}
              href={frontDeskHref(hotelId, { tab: "in-house" }, baseRoutePrefix)}
            >
              <VsIcon name="person" className="h-4 w-4" />
              <span>Khách đang lưu trú</span>
              {tab === "in-house" && !loadFailed && inHousePage?.total !== undefined ? (
                <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-bold text-blue-800 whitespace-nowrap">
                  {inHousePage.total}
                </span>
              ) : null}
            </Link>
          ) : null}
          {canViewArrivals ? (
            <Link
              aria-current={isBookingTab ? "page" : undefined}
              className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-bold whitespace-nowrap transition-all ${
                isBookingTab
                  ? "border border-slate-200 bg-white text-blue-700 shadow-xs"
                  : "text-slate-600 hover:bg-white/60 hover:text-slate-900"
              }`}
              href={frontDeskHref(hotelId, { tab: "arrivals", range: "upcoming" }, baseRoutePrefix)}
            >
              <VsIcon name="calendar_today" className="h-4 w-4" />
              <span>Khách hàng đặt phòng</span>
              {isBookingTab && !loadFailed && (groupsPage ?? arrivalsPage) ? (
                <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-bold text-blue-800 whitespace-nowrap">
                  {total}
                </span>
              ) : null}
            </Link>
          ) : null}
        </nav>

        {isBookingTab ? (
          <nav
            className="inline-flex w-fit items-center gap-1 rounded-2xl border border-slate-200 bg-slate-100/90 p-1 shadow-2xs"
            aria-label="Phân loại đặt phòng"
          >
            {(
              [
                ["arrivals", "Khách lẻ", "person"],
                ["groups", "Đoàn", "groups"],
              ] as const
            ).map(([value, label, iconName]) => {
              const isActive = tab === value;
              return (
                <Link
                  key={value}
                  aria-current={isActive ? "page" : undefined}
                  className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-bold whitespace-nowrap transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                    isActive
                      ? "border border-slate-200 bg-white text-blue-700 shadow-xs"
                      : "text-slate-600 hover:bg-white/60 hover:text-slate-900"
                  }`}
                  href={frontDeskHref(hotelId, { tab: value, q, range }, baseRoutePrefix)}
                >
                  <VsIcon name={iconName} className="h-4 w-4" />
                  <span>{label}</span>
                </Link>
              );
            })}
          </nav>
        ) : null}
      </div>

      {tab === "in-house" && canViewKbtt ? (
        <InHouseReconciliation
          key={hotelId + ":" + q}
          hotelId={hotelId}
          canManage={canManageKbttDeclarations}
          canConfigureKbtt={context.permissions.includes("hotel.kbtt.manage")}
          initialQuery={q}
          canViewCameraTraffic={canViewCameraTraffic}
          initialTab={rawTab === "traffic" ? "TRAFFIC" : undefined}
          cameraTrafficPanel={
            canViewCameraTraffic ? (
              <CameraIntegrationTab
                hotelId={hotelId}
                canManage={canManageCamera}
              />
            ) : null
          }
        />
      ) : tab === "traffic" && canViewCameraTraffic ? (
        <section className="space-y-4 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <h2 className="text-xl font-bold text-slate-900 text-balance">
              Lượt ra vào
            </h2>
            {canViewInHouse ? (
              <div
                className="inline-flex flex-wrap gap-1 rounded-xl border border-slate-200/80 bg-slate-100/90 p-1.5"
                role="tablist"
                aria-label="Chế độ xem khách lưu trú"
              >
                <Link
                  role="tab"
                  aria-selected={false}
                  href={frontDeskHref(hotelId, { tab: "in-house" }, baseRoutePrefix)}
                  className="inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 transition-all hover:bg-white/60 hover:text-slate-900 whitespace-nowrap"
                >
                  Khách đang lưu trú
                </Link>
                <Link
                  role="tab"
                  aria-selected={true}
                  href={frontDeskHref(hotelId, { tab: "traffic" }, baseRoutePrefix)}
                  className="inline-flex items-center justify-center rounded-lg bg-[#003B2A] px-4 py-2 text-sm font-semibold text-white shadow-xs whitespace-nowrap"
                >
                  <span>Lượt ra vào</span>
                </Link>
              </div>
            ) : null}
          </div>
          <CameraIntegrationTab hotelId={hotelId} canManage={canManageCamera} />
        </section>
      ) : (
        <>
          {isBookingTab ? <FrontDeskLiveRefresh hotelId={hotelId} /> : null}

      {/* Main Content Section */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-xl font-bold text-slate-900 text-balance">
                {tab === "groups"
                  ? "Đặt phòng theo đoàn"
                  : tab === "arrivals"
                    ? "Đặt phòng khách lẻ"
                    : "Khách đang lưu trú"}
              </h2>
              {!loadFailed ? (
                <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-bold text-blue-800 whitespace-nowrap">
                  {tab === "groups"
                    ? `${total} đặt phòng thuộc đoàn${q ? " (tất cả ngày)" : ""}`
                    : `${total} kết quả${q && isBookingTab ? " (tất cả ngày)" : ""}`}
                </span>
              ) : null}
            </div>
            {loadFailed ? (
              <p className="mt-1 text-xs text-red-600 text-pretty">Dữ liệu chưa tải được — vui lòng kiểm tra kết nối</p>
            ) : null}
          </div>
          {!isBookingTab && canViewCameraTraffic ? (
            <div
              className="inline-flex flex-wrap gap-1 rounded-xl border border-slate-200/80 bg-slate-100/90 p-1.5"
              role="tablist"
              aria-label="Chế độ xem khách lưu trú"
            >
              <Link
                role="tab"
                aria-selected={true}
                href={frontDeskHref(hotelId, { tab: "in-house" }, baseRoutePrefix)}
                className="inline-flex items-center justify-center rounded-lg bg-[#003B2A] px-4 py-2 text-sm font-semibold text-white shadow-xs whitespace-nowrap"
              >
                Khách đang lưu trú
              </Link>
              <Link
                role="tab"
                aria-selected={false}
                href={frontDeskHref(hotelId, { tab: "traffic" }, baseRoutePrefix)}
                className="inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 transition-all hover:bg-white/60 hover:text-slate-900 whitespace-nowrap"
              >
                <span>Lượt ra vào</span>
              </Link>
            </div>
          ) : null}
          {isBookingTab && canOperateArrivals ? (
            <Link
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 shadow-2xs whitespace-nowrap transition-all hover:bg-slate-50 hover:text-slate-900"
              href={`${baseRoutePrefix}/${encodeURIComponent(hotelId)}/rooms?flow=arrivals&range=${range}`}
            >
              <VsIcon name="grid_view" className="h-4 w-4 text-slate-500" />
              <span>Xem trên sơ đồ phòng</span>
            </Link>
          ) : null}
        </div>

        {/* Unified Filter Bar (Search + Date Range Filter) */}
        <div className="flex flex-col gap-3 border-b border-slate-100 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1">
            <FrontDeskSearchBar
              initialQuery={q}
              tab={tab}
              range={range}
            />
          </div>

          {isBookingTab ? (
            <div
              className="flex flex-wrap items-center gap-2 lg:shrink-0"
              role="group"
              aria-label="Bộ lọc thời gian nhận phòng"
            >
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 whitespace-nowrap">
                <VsIcon name="calendar_today" className="h-4 w-4 text-slate-400" />
                <span>Ngày đến:</span>
              </span>
              <div className="inline-flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ["upcoming", "Tất cả sắp tới"],
                    ["today", "Hôm nay"],
                    ["tomorrow", "Ngày mai"],
                    ["week", "7 ngày tới"],
                  ] as const
                ).map(([value, label]) => {
                  const isActive = !q && range === value;
                  return (
                    <Link
                      key={value}
                      aria-current={isActive ? "page" : undefined}
                      className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3.5 text-sm font-semibold whitespace-nowrap transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                        isActive
                          ? "border border-blue-600 bg-blue-50 text-blue-800 shadow-2xs"
                          : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900"
                      }`}
                      href={frontDeskHref(hotelId, { tab, range: value }, baseRoutePrefix)}
                    >
                      {isActive ? (
                        <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                      ) : null}
                      <span>{label}</span>
                    </Link>
                  );
                })}
              </div>
              {q ? (
                <span className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50/70 px-3 text-xs font-semibold text-blue-700 whitespace-nowrap">
                  <VsIcon name="search" className="h-3.5 w-3.5" />
                  <span>Tìm trên tất cả ngày</span>
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        {loadFailed ? (
          /* Error State */
          <div className="mx-auto max-w-lg px-4 py-12 text-center">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-rose-200 bg-rose-50 text-rose-600 shadow-xs">
              <VsIcon name="refresh" className="h-8 w-8" />
            </div>
            <h3 className="text-xl font-bold text-slate-900 text-balance">
              Không thể tải dữ liệu lễ tân
            </h3>
            <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-slate-600 text-pretty">
              Hệ thống tạm thời không thể kết nối tới máy chủ hoặc tài khoản chưa có đủ quyền xem danh sách này. Vui lòng thử tải lại hoặc liên hệ quản trị viên.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <Link
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-bold text-white shadow-xs whitespace-nowrap transition-all hover:bg-blue-700"
                href={frontDeskHref(hotelId, { tab, range, q, page }, baseRoutePrefix)}
              >
                <VsIcon name="refresh" className="h-4 w-4" />
                <span>Thử lại ngay</span>
              </Link>
              <Link
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 whitespace-nowrap transition-all hover:bg-slate-50 hover:text-slate-900"
                href={`${baseRoutePrefix}/${encodeURIComponent(hotelId)}/rooms`}
              >
                <span>Về sơ đồ phòng</span>
              </Link>
            </div>
          </div>
        ) : tab === "groups" ? (
          groupsPage?.items.length ? (
            <FrontDeskGroupsTable
              hotelId={hotelId}
              groups={groupsPage.items}
              todayYmd={todayYmd}
              canOperateArrivals={canOperateArrivals}
              canCheckInStay={canCheckInStay}
              canCheckOutStay={canCheckOutStay}
            />
          ) : (
            /* Empty State for Groups */
            <div className="mx-auto max-w-lg px-4 py-12 text-center">
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-purple-200 bg-purple-50 text-purple-600 shadow-xs">
                <VsIcon name="groups" className="h-8 w-8 text-purple-600" />
              </div>
              <h3 className="text-xl font-bold text-slate-900 text-balance">
                {q ? "Không tìm thấy đoàn đặt phòng phù hợp" : "Không có đoàn đặt phòng trong khoảng thời gian này"}
              </h3>
              <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-slate-600 text-pretty">
                {q
                  ? `Không có đoàn nào trùng khớp với từ khóa "${q}". Bạn có thể tìm theo mã đoàn, tên trưởng đoàn hoặc số phòng.`
                  : range === "today"
                    ? "Hôm nay chưa có đoàn đặt trước nào. Bạn có thể chuyển bộ lọc sang ngày mai hoặc 7 ngày tới."
                    : "Chưa ghi nhận đoàn đặt trước nào trong khoảng thời gian đã chọn."}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                {q ? (
                  <Link
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-bold text-white shadow-xs whitespace-nowrap transition-all hover:bg-blue-700"
                    href={frontDeskHref(hotelId, { tab, range }, baseRoutePrefix)}
                  >
                    <VsIcon name="close" className="h-4 w-4" />
                    <span>Xóa bộ lọc tìm kiếm</span>
                  </Link>
                ) : (
                  <>
                    {range === "today" ? (
                      <Link
                        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border-2 border-blue-600 bg-white px-4 text-sm font-bold text-blue-700 whitespace-nowrap transition-all hover:bg-blue-50"
                        href={frontDeskHref(hotelId, { tab, range: "tomorrow" }, baseRoutePrefix)}
                      >
                        <span>Xem đoàn ngày mai</span>
                        <VsIcon name="arrow_forward" className="h-4 w-4" />
                      </Link>
                    ) : null}
                    {context.permissions.includes("hotel.reservations.manage") ? (
                      <Link
                        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-bold text-white shadow-xs whitespace-nowrap transition-all hover:bg-blue-700"
                        href={`${baseRoutePrefix}/${encodeURIComponent(hotelId)}/rooms?flow=reservation&businessDate=${encodeURIComponent(dateRange.from)}`}
                      >
                        <VsIcon name="calendar_today" className="h-4 w-4" />
                        <span>Tạo đặt phòng mới</span>
                      </Link>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          )
        ) : tab === "arrivals" ? (
          arrivalsPage?.items.length ? (
            <FrontDeskArrivalsTable
              hotelId={hotelId}
              arrivals={arrivalsPage.items}
              range={range}
              todayYmd={todayYmd}
              canOperateArrivals={canOperateArrivals}
              canCheckInStay={canCheckInStay}
              canManageReservations={canManageReservations}
              canViewBilling={canViewBilling}
              canCheckoutBilling={canCheckoutBilling}
              canCheckOutStay={canCheckOutStay}
            />
          ) : (
            /* Empty State for Individual Bookings */
            <div className="mx-auto max-w-lg px-4 py-12 text-center">
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-blue-200 bg-blue-50 text-blue-600 shadow-xs">
                <VsIcon name="calendar_today" className="h-8 w-8 text-blue-600" />
              </div>
              <h3 className="text-xl font-bold text-slate-900 text-balance">
                {q ? "Không tìm thấy đặt phòng khách lẻ phù hợp" : "Không có khách lẻ đặt phòng trong khoảng thời gian này"}
              </h3>
              <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-slate-600 text-pretty">
                {q
                  ? `Không có kết quả nào trùng khớp với từ khóa "${q}". Bạn có thể tìm theo mã đặt phòng, tên khách hoặc số phòng.`
                  : range === "today"
                    ? "Hôm nay chưa có lượt khách lẻ đặt trước nào. Bạn có thể chuyển bộ lọc sang ngày mai hoặc 7 ngày tới."
                    : "Chưa ghi nhận lượt khách lẻ đặt trước nào trong khoảng thời gian đã chọn."}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                {q ? (
                  <Link
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-bold text-white shadow-xs whitespace-nowrap transition-all hover:bg-blue-700"
                    href={frontDeskHref(hotelId, { tab, range }, baseRoutePrefix)}
                  >
                    <VsIcon name="close" className="h-4 w-4" />
                    <span>Xóa bộ lọc tìm kiếm</span>
                  </Link>
                ) : (
                  <>
                    {range === "today" ? (
                      <Link
                        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border-2 border-blue-600 bg-white px-4 text-sm font-bold text-blue-700 whitespace-nowrap transition-all hover:bg-blue-50"
                        href={frontDeskHref(hotelId, { tab, range: "tomorrow" }, baseRoutePrefix)}
                      >
                        <span>Xem khách ngày mai</span>
                        <VsIcon name="arrow_forward" className="h-4 w-4" />
                      </Link>
                    ) : null}
                    {context.permissions.includes("hotel.reservations.manage") ? (
                      <Link
                        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-bold text-white shadow-xs whitespace-nowrap transition-all hover:bg-blue-700"
                        href={`${baseRoutePrefix}/${encodeURIComponent(hotelId)}/rooms?flow=reservation&businessDate=${encodeURIComponent(dateRange.from)}`}
                      >
                        <VsIcon name="calendar_today" className="h-4 w-4" />
                        <span>Tạo đặt phòng mới</span>
                      </Link>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          )
        ) : inHousePage?.items.length ? (
          <FrontDeskInHouseTable
            hotelId={hotelId}
            rooms={inHousePage.items}
            renderedAtIso={renderedAt.toISOString()}
            canViewBilling={canViewBilling}
            canCheckoutBilling={canCheckoutBilling}
            canManageStays={canManageStays}
            canCheckOutStay={canCheckOutStay}
            canCheckInStay={canCheckInStay}
            canViewRequests={canViewRequests}
            canViewKbtt={canViewKbtt}
            canManageKbtt={canManageKbttDeclarations}
            canConfigureKbtt={context.permissions.includes("hotel.kbtt.manage")}
          />
        ) : (
          /* Empty State for In-House */
          <div className="mx-auto max-w-lg px-4 py-12 text-center">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-blue-200 bg-blue-50 text-blue-600 shadow-xs">
              <VsIcon name="bed" className="h-8 w-8 text-blue-600" />
            </div>
            <h3 className="text-xl font-bold text-slate-900 text-balance">
              {q ? "Không tìm thấy khách đang lưu trú phù hợp" : "Hiện tại không có phòng nào có khách lưu trú"}
            </h3>
            <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-slate-600 text-pretty">
              {q
                ? `Không có khách lưu trú nào phù hợp với từ khóa "${q}". Bạn hãy kiểm tra lại số phòng hoặc tên khách.`
                : "Tất cả các phòng trong khách sạn hiện đang trống hoặc đang trong quy trình dọn dẹp, chưa có khách làm thủ tục nhận phòng."}
            </p>
            {q ? (
              <div className="mt-5">
                <Link
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-bold text-white shadow-xs whitespace-nowrap transition-all hover:bg-blue-700"
                  href={frontDeskHref(hotelId, { tab, range }, baseRoutePrefix)}
                >
                  <VsIcon name="close" className="h-4 w-4" />
                  <span>Xóa bộ lọc tìm kiếm</span>
                </Link>
              </div>
            ) : null}
          </div>
        )}

        {!loadFailed ? (
          <Pagination
            hotelId={hotelId}
            page={page}
            pageSize={PAGE_SIZE}
            q={q}
            range={range}
            tab={tab}
            total={total}
            baseRoutePrefix={baseRoutePrefix}
          />
        ) : null}
      </section>
        </>
      )}
    </div>
  );
}
