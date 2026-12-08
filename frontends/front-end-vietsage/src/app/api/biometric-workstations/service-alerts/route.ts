import { NextResponse } from "next/server";
import { fetchStationServiceAlerts } from "@/features/local-biometric/workstation/persistent-workstation-client";
import { bearerToken, workstationAuthenticationStatus } from "@/features/local-biometric/workstation/workstation-auth";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store, private" };

export async function GET(request: Request) {
  const token = bearerToken(request);
  if (!token) return NextResponse.json({ error: "Thiếu thông tin kết nối trạm" }, { status: 401, headers });

  try {
    const alerts = await fetchStationServiceAlerts(token, new URL(request.url).searchParams);
    return NextResponse.json(alerts, { headers });
  } catch (error) {
    const upstreamStatus = (error as { status?: number } | null)?.status;
    const status = upstreamStatus === 400 || upstreamStatus === 404
      ? upstreamStatus
      : workstationAuthenticationStatus(error);
    return NextResponse.json({ error: "Chưa đồng bộ được yêu cầu dịch vụ" }, { status, headers });
  }
}
