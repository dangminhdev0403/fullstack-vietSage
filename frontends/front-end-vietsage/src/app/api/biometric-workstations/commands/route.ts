import { NextResponse } from "next/server";
import { FRONTDESK_CAMERA_INTEGRATION, FRONTDESK_HN2N_CCCD_SCANNER } from "@/features/hotel-features/hotel-features";
import {
  authenticatePersistentWorkstation,
  fetchStationLiveCameraSessions,
} from "@/features/local-biometric/workstation/persistent-workstation-client";
import { bearerToken, workstationAuthenticationStatus } from "@/features/local-biometric/workstation/workstation-auth";
import { workstationStore } from "@/features/local-biometric/workstation/workstation-store";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store, private" };

export async function GET(request: Request) {
  const token = bearerToken(request);
  if (!token)
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers },
    );
  try {
    const workstation = await authenticatePersistentWorkstation(token);
    const enabledFeatures = workstation.enabledFeatures ?? [FRONTDESK_HN2N_CCCD_SCANNER];
    const hasScanner = enabledFeatures.includes(FRONTDESK_HN2N_CCCD_SCANNER);
    const hasCamera = enabledFeatures.includes(FRONTDESK_CAMERA_INTEGRATION);

    const [command, liveCameraSessions] = await Promise.all([
      hasScanner ? workstationStore.pollWorkstation(workstation.hotelId, workstation.id) : null,
      hasCamera ? fetchStationLiveCameraSessions(token) : Promise.resolve([]),
    ]);

    if (!command && (!liveCameraSessions || liveCameraSessions.length === 0)) {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }

    return NextResponse.json(
      {
        command,
        enabledFeatures,
        // A null snapshot leaves current sessions alone. An empty snapshot closes them.
        liveCameraSessions,
      },
      { headers },
    );
  } catch (error) {
    const status = workstationAuthenticationStatus(error);
    return NextResponse.json(
      { error: status === 503 ? "Chưa kết nối được VietSage" : "Trạm máy quét không có quyền kết nối" },
      { status, headers },
    );
  }
}
