import type { Session } from "next-auth";

import { executeOwnerBackendRequest } from "@/app/api/owner/_utils";
import { hotelOpsService } from "@/features/hotel-ops/service/hotel-ops-service-instance";
import { canUseHotelId } from "@/features/hotel-ops/utils/hotel-route-auth";
import { resolveIntakeAuthorizationMode } from "../intake/intake-authorization";
import { createAuthorizedApiExecutor } from "@/libs/server-api-auth";
import { loadServerWorkspaceContext } from "@/libs/server-workspace-context";
import {
  FRONTDESK_HN2N_CCCD_SCANNER,
  hasHotelFeature,
} from "@/features/hotel-features/hotel-features";
import { hasWorkstationFeature } from "./workstation-feature";

function requireWorkstationFeature(
  enabledFeatures: readonly string[] | null | undefined,
  allowCamera: boolean | undefined,
): Response | null {
  const enabled = allowCamera
    ? hasWorkstationFeature(enabledFeatures)
    : hasHotelFeature(enabledFeatures, FRONTDESK_HN2N_CCCD_SCANNER);
  return enabled
    ? null
    : Response.json(
        {
          error: allowCamera
            ? "Khách sạn chưa bật Camera hoặc máy quét CCCD."
            : "Tính năng máy quét CCCD HN2N chưa được kích hoạt cho khách sạn này",
        },
        { status: 403 },
      );
}

export async function authorizeHotelWorkstation(
  session: Session,
  hotelId: string,
  options?: { requireFeature?: boolean; allowCamera?: boolean },
): Promise<Response | null> {
  const requireFeature = options?.requireFeature ?? false;
  if (
    resolveIntakeAuthorizationMode(session.activeRoleCode) === "owner-backend"
  ) {
    const authorized = await executeOwnerBackendRequest(
      "authorize owner workstation",
      async (accessToken) => {
        await hotelOpsService.listRooms(hotelId, {
          query: { page: 1, limit: 1 },
          accessToken,
        });
        return loadServerWorkspaceContext(
          `/owner/hotels/${encodeURIComponent(hotelId)}/rooms`,
          accessToken,
        );
      },
    );
    if (authorized instanceof Response) return authorized;
    const hotel = authorized.accessibleHotels.find((item) => item.id === hotelId);
    return requireFeature
      ? requireWorkstationFeature(hotel?.enabledFeatures, options?.allowCamera)
      : null;
  }

  const callbackUrl = `/hotels/${encodeURIComponent(hotelId)}/rooms` as const;
  const execute = createAuthorizedApiExecutor({ session, callbackUrl });
  const workspace = await execute(
    "authorize hotel workstation",
    (accessToken) => {
      if (!accessToken) throw new Error("Missing access token");
      return loadServerWorkspaceContext(callbackUrl, accessToken);
    },
  );
  const canScan =
    workspace.permissions.includes("hotel.stays.manage") ||
    workspace.permissions.includes("hotel.stays.check-in");
  if (!canUseHotelId(workspace, hotelId) || !canScan) {
    return Response.json(
      {
        error: options?.allowCamera
          ? "Bạn không có quyền quản lý trạm của khách sạn này."
          : "Không có quyền sử dụng máy quét cho khách sạn này",
      },
      { status: 403 },
    );
  }

  const hotel = workspace.accessibleHotels.find((item) => item.id === hotelId);
  return requireFeature
    ? requireWorkstationFeature(hotel?.enabledFeatures, options?.allowCamera)
    : null;
}
