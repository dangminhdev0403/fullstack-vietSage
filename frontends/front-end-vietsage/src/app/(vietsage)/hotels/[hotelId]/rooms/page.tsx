import { notFound } from "next/navigation";
import { auth } from "@/auth";
import { hotelOpsService } from "@/features/hotel-ops/service/hotel-ops-service-instance";
import {
  assertCanAccessHotelOps,
  canUseHotelId,
  requireHotelOpsServerTokens,
} from "@/features/hotel-ops/utils/hotel-route-auth";
import { createAuthorizedApiExecutor } from "@/libs/server-api-auth";
import { loadServerWorkspaceContext } from "@/libs/server-workspace-context";
import { resolveWorkspacePersona } from "@/features/workspace/config/workspace-registry";
import { HousekeepingWorkspace } from "@/features/housekeeping";
import { StaffRoomsClient } from "./staff-rooms-client";

type PageProps = {
  params: Promise<{ hotelId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
  baseRoutePrefix?: string;
  lockedView?: "grid" | "tape-chart";
};
export const dynamic = "force-dynamic";

function getFirst(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function StaffRoomsPage({
  params,
  searchParams,
  baseRoutePrefix,
  lockedView,
}: PageProps) {
  const { hotelId } = await Promise.resolve(params);
  const resolvedSearchParams = (await searchParams) ?? {};
  const initialFlow = getFirst(resolvedSearchParams.flow);
  const initialBusinessDate = getFirst(resolvedSearchParams.businessDate);
  const initialBusinessEndDate = getFirst(resolvedSearchParams.businessEndDate);
  const initialArrivalRange = getFirst(resolvedSearchParams.range);
  const initialQuery = getFirst(resolvedSearchParams.q);
  const initialStatus = getFirst(resolvedSearchParams.status);
  const initialViewParam = getFirst(resolvedSearchParams.view) || getFirst(resolvedSearchParams.tab);
  const initialView =
    lockedView ??
    (initialViewParam === "tape-chart" ||
    initialViewParam === "room-plan" ||
    initialViewParam === "plan"
      ? ("tape-chart" as const)
      : initialViewParam === "grid" || initialViewParam === "rooms"
        ? ("grid" as const)
        : ("grid" as const));
  const effectiveLockedView =
    lockedView ??
    (initialViewParam === "tape-chart" ||
    initialViewParam === "room-plan" ||
    initialViewParam === "plan"
      ? undefined
      : ("grid" as const));
  const initialStartDate = getFirst(resolvedSearchParams.startDate);
  const initialViewMode = getFirst(resolvedSearchParams.viewMode) as "week" | "biweek" | "month" | undefined;
  const routePrefix = (baseRoutePrefix as `/${string}`) ?? "/hotels";
  const callbackUrl: `/${string}` =
    lockedView === "tape-chart"
      ? `${routePrefix}/${hotelId}/room-plan`
      : `${routePrefix}/${hotelId}/rooms`;
  const session = await auth();
  assertCanAccessHotelOps(session, callbackUrl);
  const tokens = await requireHotelOpsServerTokens(callbackUrl);
  const context = await loadServerWorkspaceContext(
    callbackUrl,
    tokens.accessToken,
  );
  const userPersona = resolveWorkspacePersona(context.activeRole.baseRoleCode ?? context.activeRole.code);
  const isHousekeeping = userPersona === "housekeeping";
  const isPrivileged = userPersona === "owner" || userPersona === "manager";
  const canViewRooms =
    isPrivileged ||
    context.permissions.includes("hotel.rooms.view") ||
    context.permissions.includes("hotel.rooms.manage") ||
    context.permissions.includes("hotel.rooms.status.manage") ||
    context.permissions.includes("hotel.rooms.ready.confirm") ||
    context.permissions.includes("hotel.all");
  const canViewReservations =
    isPrivileged ||
    context.permissions.includes("hotel.reservations.view") ||
    context.permissions.includes("hotel.reservations.manage") ||
    context.permissions.includes("hotel.all");
  if (
    !canUseHotelId(context, hotelId) ||
    (!canViewRooms && !canViewReservations)
  ) {
    notFound();
  }

  let roomsPage: Awaited<ReturnType<typeof hotelOpsService.listRooms>> = {
    items: [],
    total: 0,
    page: 1,
    limit: 100,
    totalPages: 1,
    floors: [],
    types: [],
  };

  try {
    const authorizedApi = createAuthorizedApiExecutor({ session, callbackUrl });
    const effectiveInitialStatus = initialStatus?.toUpperCase();
    const res = await authorizedApi("list staff rooms", (accessToken) =>
      hotelOpsService.listRooms(hotelId, {
        query: {
          page: 1,
          limit: 100,
          ...(!isHousekeeping && effectiveInitialStatus && effectiveInitialStatus !== "ALL"
            ? { status: effectiveInitialStatus }
            : {}),
          ...(!isHousekeeping && initialBusinessDate
            ? { businessDate: initialBusinessDate }
            : {}),
          ...(!isHousekeeping && initialBusinessDate && initialBusinessEndDate
            ? { businessEndDate: initialBusinessEndDate }
            : {}),
        },
        accessToken,
      }),
    );
    if (res && Array.isArray(res.items)) {
      roomsPage = res;
    }
  } catch (error) {
    console.error("[STAFF_ROOMS_PAGE_ERROR]", {
      hotelId,
      errorName: error instanceof Error ? error.name : "Unknown",
      errorMessage: error instanceof Error ? error.message : String(error),
    });

    const errorMessage = error instanceof Error ? error.message : String(error);
    const isUnassigned =
      errorMessage.includes("chưa được gán phòng") ||
      errorMessage.includes("Chưa gán phòng") ||
      (error as { status?: number })?.status === 403;

    if (isUnassigned) {
      return (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center shadow-xs">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 text-amber-800">
            <span className="material-symbols-outlined text-3xl">warning</span>
          </div>
          <h2 className="mt-4 text-xl font-bold text-amber-950">
            Chưa gán phòng — tài khoản chưa thể thao tác vận hành
          </h2>
          <p className="mt-2 text-sm text-amber-800 max-w-md mx-auto">
            Khách sạn này áp dụng mô hình phân quyền độc quyền phòng. Vui lòng
            liên hệ Chủ khách sạn để được gán phòng phụ trách trước khi
            thao tác sơ đồ phòng và lưu trú.
          </p>
        </section>
      );
    }

    return (
      <section className="rounded-xl border border-[var(--outline-variant)] bg-white p-6 text-sm text-[var(--on-surface-variant)]">
        <p className="font-semibold text-[var(--primary)]">
          Không thể tải dữ liệu sơ đồ phòng
        </p>
        <p className="mt-1">
          Hệ thống dữ liệu đang phản hồi chậm. Vui lòng thử tải lại trang sau ít
          phút.
        </p>
      </section>
    );
  }

  const currentHotel = context.accessibleHotels.find((h) => h.id === hotelId);

  if (isHousekeeping) {
    return (
      <HousekeepingWorkspace
        hotelId={hotelId}
        initialRoomsPage={roomsPage}
        canViewRequests={context.permissions.includes("hotel.requests.view")}
        currentUser={
          session?.user
            ? {
                id:
                  session.user.id ||
                  ("userId" in session.user && typeof session.user.userId === "string"
                    ? session.user.userId
                    : ""),
                name: session.user.name,
                email: session.user.email,
              }
            : undefined
        }
      />
    );
  }

  return (
    <>
      <section>
        <h1 className="sr-only">Lịch phòng {currentHotel?.name}</h1>
        <StaffRoomsClient
          hotelId={hotelId}
          baseRoutePrefix={baseRoutePrefix}
          initialRoomsPage={roomsPage}
          hasFullRoomScope={isPrivileged}
          canManageRooms={!isHousekeeping && context.permissions.includes("hotel.rooms.manage")}
          canManageReservations={
            !isHousekeeping &&
            (context.permissions.includes("hotel.reservations.manage") ||
              context.permissions.includes("hotel.reservations.view") ||
              context.permissions.includes("hotel.stays.manage") ||
              context.permissions.includes("hotel.stays.check-in") ||
              userPersona === "front_desk" ||
              userPersona === "manager" ||
              userPersona === "owner")
          }
          canCancelReservation={
            !isHousekeeping &&
            (isPrivileged ||
              context.permissions.includes("hotel.reservations.manage") ||
              context.permissions.includes("hotel.all"))
          }
          canManageStays={
            !isHousekeeping &&
            (context.permissions.includes("hotel.stays.manage") ||
              context.permissions.includes("hotel.stays.check-in") ||
              userPersona === "front_desk" ||
              userPersona === "manager")
          }
          canViewBilling={
            !isHousekeeping &&
            (context.permissions.includes("hotel.billing.view") ||
              context.permissions.includes("hotel.billing.manage") ||
              userPersona === "owner" ||
              userPersona === "front_desk" ||
              userPersona === "manager")
          }
          canCheckoutBilling={
            !isHousekeeping &&
            (context.permissions.includes("hotel.billing.manage") ||
              context.permissions.includes("hotel.billing.checkout") ||
              userPersona === "owner" ||
              userPersona === "front_desk" ||
              userPersona === "manager")
          }
          canCheckOutStay={
            !isHousekeeping &&
            (context.permissions.includes("hotel.stays.manage") ||
              context.permissions.includes("hotel.stays.check-out") ||
              userPersona === "front_desk" ||
              userPersona === "manager")
          }
          canCheckInStay={
            !isHousekeeping &&
            (context.permissions.includes("hotel.stays.check-in") ||
              context.permissions.includes("hotel.stays.manage") ||
              userPersona === "front_desk" ||
              userPersona === "manager")
          }
          initialFlow={initialFlow}
          initialBusinessDate={initialBusinessDate}
          initialBusinessEndDate={initialBusinessEndDate}
          initialArrivalRange={initialArrivalRange}
          initialQuery={initialQuery}
          initialStatus={initialStatus}
          initialView={initialView}
          lockedView={effectiveLockedView}
          initialStartDate={initialStartDate}
          initialViewMode={initialViewMode}
          isHousekeeping={isHousekeeping}
          currentUser={
            session?.user
              ? {
                  id: session.user.id || ("userId" in session.user && typeof session.user.userId === "string" ? session.user.userId : ""),
                  name: session.user.name,
                  email: session.user.email,
                }
              : undefined
          }
          enabledFeatures={
            context.accessibleHotels.find((hotel) => hotel.id === hotelId)
              ?.enabledFeatures ?? []
          }
        />
      </section>
    </>
  );
}
