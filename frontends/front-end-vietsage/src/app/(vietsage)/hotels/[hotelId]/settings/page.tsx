import { notFound } from "next/navigation";

import { auth } from "@/auth";
import { HttpError } from "@/core/http/http-error";
import { hotelOpsService } from "@/features/hotel-ops/service/hotel-ops-service-instance";
import {
  assertCanAccessHotelOps,
  canUseHotelId,
  requireHotelOpsServerTokens,
} from "@/features/hotel-ops/utils/hotel-route-auth";
import { collectCatalogPages, getFrontdeskSettingsTabs } from "@/features/owner/utils/owner-settings";
import { createAuthorizedApiExecutor } from "@/libs/server-api-auth";
import { loadServerWorkspaceContext } from "@/libs/server-workspace-context";
import { OwnerHotelSettingsClient } from "@/app/(vietsage)/owner/(hotel)/hotels/[hotelId]/settings/owner-hotel-settings-client";

type PageProps = {
  params: Promise<{ hotelId: string }>;
  searchParams?: Promise<{ tab?: string }>;
};

export const dynamic = "force-dynamic";

export default async function FrontdeskHotelSettingsPage({ params, searchParams }: PageProps) {
  const { hotelId } = await params;
  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const callbackUrl = `/hotels/${encodeURIComponent(hotelId)}/settings` as const;
  const session = await auth();
  assertCanAccessHotelOps(session, callbackUrl);
  const tokens = await requireHotelOpsServerTokens(callbackUrl);
  const context = await loadServerWorkspaceContext(callbackUrl, tokens.accessToken);

  if (!canUseHotelId(context, hotelId)) {
    notFound();
  }

  const availableTabs = getFrontdeskSettingsTabs(context.permissions);
  const requestedTab = resolvedSearchParams?.tab?.toLowerCase();
  const activeTab = availableTabs.find((tab) => tab === requestedTab) ?? availableTabs[0];
  if (!activeTab) {
    notFound();
  }

  const authorizedApi = createAuthorizedApiExecutor({ session, callbackUrl });
  let roomsPage;
  let categoriesPage;
  let itemsPage;

  try {
    [roomsPage, categoriesPage, itemsPage] = await Promise.all([
      activeTab === "rooms"
        ? authorizedApi("list frontdesk config rooms", (accessToken) =>
            hotelOpsService.listRooms(hotelId, {
              query: { page: 1, limit: 100 },
              accessToken,
            }),
          )
        : Promise.resolve({ items: [] }),
      activeTab === "services"
        ? authorizedApi("list frontdesk service categories", (accessToken) =>
            collectCatalogPages((page) =>
              hotelOpsService.listServiceCategories(hotelId, {
                query: { page, limit: 100 },
                accessToken,
              }),
            ),
          )
        : Promise.resolve([]),
      activeTab === "services"
        ? authorizedApi("list frontdesk service items", (accessToken) =>
            collectCatalogPages((page) =>
              hotelOpsService.listServiceItems(hotelId, {
                query: { page, limit: 100 },
                accessToken,
              }),
            ),
          )
        : Promise.resolve([]),
    ]);
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) {
      notFound();
    }

    return (
      <section className="rounded-xl border border-[var(--outline-variant)] bg-white p-6 text-sm text-[var(--on-surface-variant)]">
        Không thể tải dữ liệu cấu hình. Vui lòng thử lại.
      </section>
    );
  }

  const currentAccessibleHotel = context.accessibleHotels.find((h) => h.id === hotelId);
  const tenantId = currentAccessibleHotel?.tenantId ?? null;

  return (
    <OwnerHotelSettingsClient
      availableTabs={availableTabs}
      activeTab={activeTab}
      canManageTemplate={false}
      canManageServices={context.permissions.includes("hotel.services.manage")}
      canViewKbtt={false}
      canViewChannels={false}
      canViewCamera={false}
      canManageCamera={false}
      hotelId={hotelId}
      hotel={null}
      tenantId={tenantId}
      initialRooms={roomsPage.items}
      initialRoomTotal={"total" in roomsPage ? roomsPage.total : 0}
      initialCategories={categoriesPage}
      initialItems={itemsPage}
      canManageStaff={false}
      canManagePartners={false}
      canManageKbtt={false}
      canManageChannels={false}
      settingsBasePath={callbackUrl}
      eyebrow="CẤU HÌNH VẬN HÀNH"
      qrExportPath={`/hotels/${encodeURIComponent(hotelId)}/room-management/qr-export`}
    />
  );
}
