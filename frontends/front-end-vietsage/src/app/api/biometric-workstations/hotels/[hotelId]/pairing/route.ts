import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { readServerSessionTokens } from "@/libs/server-session-tokens";
import { authorizeHotelWorkstation } from "@/features/local-biometric/workstation/authorize-hotel-workstation";
import { validateChallenge } from "@/features/local-biometric/utils/loopback-uri";
import {
  disconnectPersistentWorkstations,
  issuePersistentPairing,
  persistentWorkstationStatus,
} from "@/features/local-biometric/workstation/persistent-workstation-client";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store, private" };
type Context = { params: Promise<{ hotelId: string }> };

async function context(
  request: Request,
  routeContext: Context,
  options?: { requireFeature?: boolean },
) {
  const { hotelId } = await Promise.resolve(routeContext.params);
  const session = await auth();
  if (!session?.user?.id) return { response: NextResponse.json({ error: "Unauthorized" }, { status: 401, headers }) };
  const denied = await authorizeHotelWorkstation(session, hotelId, options);
  if (denied) return { response: denied };
  const { accessToken } = await readServerSessionTokens(request);
  if (!accessToken) return { response: NextResponse.json({ error: "Unauthorized" }, { status: 401, headers }) };
  return { hotelId, accessToken };
}

export async function POST(request: Request, routeContext: Context) {
  try {
    const authorized = await context(request, routeContext, { requireFeature: true });
    if ("response" in authorized) return authorized.response;

    let challenge: string | undefined;
    try {
      const raw = await request.text();
      if (raw.trim()) {
        const body: unknown = JSON.parse(raw);
        if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid body");
        if ("challenge" in body) {
          if (typeof body.challenge !== "string") throw new Error("Invalid challenge");
          challenge = validateChallenge(body.challenge);
        } else if (Object.keys(body).length) {
          throw new Error("Invalid body");
        }
      }
    } catch {
      return NextResponse.json({ error: "Yêu cầu kết nối máy quét không hợp lệ" }, { status: 400, headers });
    }

    return NextResponse.json(
      await issuePersistentPairing(authorized.hotelId, authorized.accessToken, challenge),
      { status: 201, headers },
    );
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 409) {
      return NextResponse.json(
        { error: "Hãy ngắt kết nối trạm hiện tại của khách sạn trước khi kết nối trạm mới." },
        { status, headers },
      );
    }
    if (status === 400 || status === 401 || status === 403 || status === 404) {
      return NextResponse.json({ error: "Không thể cấp quyền kết nối máy quét" }, { status, headers });
    }
    return NextResponse.json({ error: "Chưa kết nối được máy chủ VietSage" }, { status: 503, headers });
  }
}

export async function GET(request: Request, routeContext: Context) {
  try {
    const authorized = await context(request, routeContext, { requireFeature: true });
    if ("response" in authorized) return authorized.response;
    return NextResponse.json(await persistentWorkstationStatus(authorized.hotelId, authorized.accessToken), { headers });
  } catch {
    return NextResponse.json({ error: "Không thể kiểm tra máy quét" }, { status: 502, headers });
  }
}

export async function DELETE(request: Request, routeContext: Context) {
  try {
    const authorized = await context(request, routeContext, { requireFeature: false });
    if ("response" in authorized) return authorized.response;
    return NextResponse.json(await disconnectPersistentWorkstations(authorized.hotelId, authorized.accessToken), { headers });
  } catch {
    return NextResponse.json({ error: "Không thể hủy kết nối máy quét" }, { status: 502, headers });
  }
}
