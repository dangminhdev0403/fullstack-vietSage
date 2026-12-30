import { auth } from "@/auth";
import { notFound } from "next/navigation";
import Link from "next/link";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { BreakfastWorkspaceClient } from "@/features/breakfast/components/breakfast-workspace-client";
import {
  HOTEL_BREAKFAST_ORDERING,
  hasHotelFeature,
} from "@/features/hotel-features/hotel-features";
import {
  assertCanAccessHotelOps,
  canUseHotelId,
  requireHotelOpsServerTokens,
} from "@/features/hotel-ops/utils/hotel-route-auth";
import { loadServerWorkspaceContext } from "@/libs/server-workspace-context";

type PageProps = {
  params: Promise<{ hotelId: string }>;
  baseRoutePrefix?: `/${string}`;
};

export const dynamic = "force-dynamic";

export default async function StaffHotelBreakfastPage({
  params,
  baseRoutePrefix = "/hotels",
}: PageProps) {
  const { hotelId } = await Promise.resolve(params);
  const callbackUrl = `${baseRoutePrefix}/${hotelId}/breakfast` as `/${string}`;
  const session = await auth();
  assertCanAccessHotelOps(session, callbackUrl);
  const tokens = await requireHotelOpsServerTokens(callbackUrl);
  const context = await loadServerWorkspaceContext(callbackUrl, tokens.accessToken);

  const canView = context.permissions.some((p) =>
    [
      "hotel.requests.view",
      "hotel.requests.manage",
      "hotel.requests.execute",
      "hotel.services.view",
      "hotel.services.manage",
      "hotel.stays.view",
      "hotel.stays.manage",
    ].includes(p),
  );
  if (!canUseHotelId(context, hotelId) || !canView) {
    notFound();
  }

  const selectedHotel = context.accessibleHotels.find((hotel) => hotel.id === hotelId);
  const isFeatureEnabled = hasHotelFeature(
    selectedHotel?.enabledFeatures,
    HOTEL_BREAKFAST_ORDERING,
  );

  const canManageOrders = context.permissions.some((p) =>
    ["hotel.requests.manage", "hotel.requests.execute", "hotel.stays.manage"].includes(p),
  );
  const canManageMenu = context.permissions.some((p) =>
    ["hotel.services.manage", "hotel.requests.manage"].includes(p),
  );

  if (!isFeatureEnabled) {
    return (
      <main className="space-y-6 pb-12">
        <header className="border-b border-slate-200 pb-5">
          <h1 className="vs-display text-balance text-3xl font-bold text-[#25483f]">
            Bữa sáng đặt trước
          </h1>
        </header>

        <section
          data-ui="feature-disabled-notice"
          className="rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center shadow-2xs"
        >
          <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-amber-100 text-amber-800">
            <VsIcon name="restaurant" className="text-3xl" />
          </div>
          <h2 className="mt-4 text-balance text-xl font-bold text-slate-900">
            Tính năng chưa được kích hoạt
          </h2>
          <p className="mx-auto mt-2 max-w-md text-pretty text-sm text-slate-600">
            Liên hệ Quản trị nền tảng để bật tính năng Đặt bữa sáng trước.
          </p>
          <div className="mt-6">
            <Link
              href={`${baseRoutePrefix}/${hotelId}/rooms`}
              className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Quay về sơ đồ phòng
            </Link>
          </div>
        </section>
      </main>
    );
  }

  return (
    <BreakfastWorkspaceClient
      hotelId={hotelId}
      hotelName={selectedHotel?.name ?? ""}
      canManageOrders={canManageOrders}
      canManageMenu={canManageMenu}
    />
  );
}
