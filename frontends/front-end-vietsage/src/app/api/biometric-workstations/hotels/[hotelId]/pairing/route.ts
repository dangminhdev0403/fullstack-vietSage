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

const CHALLENGE_REPLAY_TTL_MS = 10 * 60 * 1_000;
const RATE_LIMIT_WINDOW_MS = 60 * 1_000;
const RATE_LIMIT_MAX_ATTEMPTS = 5;
const MAX_TRACKED_ENTRIES = 1_000;

const consumedChallenges = new Map<string, number>();
const pairingAttemptBuckets = new Map<string, number[]>();

function pruneConsumedChallenges(now: number) {
  for (const [key, expiresAt] of consumedChallenges) {
    if (expiresAt <= now) consumedChallenges.delete(key);
  }
  if (consumedChallenges.size > MAX_TRACKED_ENTRIES) {
    const excess = consumedChallenges.size - MAX_TRACKED_ENTRIES;
    let removed = 0;
    for (const key of consumedChallenges.keys()) {
      consumedChallenges.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

function isRateLimited(userId: string, now: number): boolean {
  const recent = (pairingAttemptBuckets.get(userId) ?? []).filter(
    (ts) => now - ts < RATE_LIMIT_WINDOW_MS,
  );
  if (recent.length >= RATE_LIMIT_MAX_ATTEMPTS) {
    pairingAttemptBuckets.set(userId, recent);
    return true;
  }
  recent.push(now);
  pairingAttemptBuckets.set(userId, recent);
  if (pairingAttemptBuckets.size > MAX_TRACKED_ENTRIES) {
    for (const [key, timestamps] of pairingAttemptBuckets) {
      if (timestamps.every((ts) => now - ts >= RATE_LIMIT_WINDOW_MS)) {
        pairingAttemptBuckets.delete(key);
      }
    }
  }
  return false;
}

async function context(
  request: Request,
  routeContext: Context,
  requireFeature: boolean,
) {
  const { hotelId } = await Promise.resolve(routeContext.params);
  const session = await auth();
  if (!session?.user?.id) return { response: NextResponse.json({ error: "Unauthorized" }, { status: 401, headers }) };
  const denied = await authorizeHotelWorkstation(session, hotelId, { requireFeature, allowCamera: true });
  if (denied) return { response: denied };
  const { accessToken } = await readServerSessionTokens(request);
  if (!accessToken) return { response: NextResponse.json({ error: "Unauthorized" }, { status: 401, headers }) };
  return { hotelId, accessToken, userId: session.user.id };
}

export async function POST(request: Request, routeContext: Context) {
  try {
    const authorized = await context(request, routeContext, false);
    if ("response" in authorized) return authorized.response;

    const now = Date.now();
    if (isRateLimited(authorized.userId, now)) {
      return NextResponse.json(
        { error: "Bạn thao tác quá nhanh. Vui lòng chờ giây lát rồi thử lại." },
        { status: 429, headers },
      );
    }

    let challenge: string;
    try {
      const body: unknown = await request.json();
      if (!body || typeof body !== "object" || Array.isArray(body) || !("challenge" in body)) {
        throw new Error("Invalid body");
      }
      if (typeof body.challenge !== "string") throw new Error("Invalid challenge");
      challenge = validateChallenge(body.challenge);
    } catch {
      return NextResponse.json({ error: "Yêu cầu ghép trạm không hợp lệ." }, { status: 400, headers });
    }

    pruneConsumedChallenges(now);
    const existingExpiry = consumedChallenges.get(challenge);
    if (existingExpiry && existingExpiry > now) {
      return NextResponse.json(
        {
          code: "CHALLENGE_ALREADY_USED",
          error: "Phiên ghép trạm đã được sử dụng. Hãy tạo phiên mới trong VietSage Trạm lễ tân.",
        },
        { status: 409, headers },
      );
    }

    const expiresAt = now + CHALLENGE_REPLAY_TTL_MS;
    consumedChallenges.set(challenge, expiresAt);
    try {
      const pairing = await issuePersistentPairing(
        authorized.hotelId,
        authorized.accessToken,
        challenge,
      );
      return NextResponse.json(pairing, { status: 201, headers });
    } catch (error) {
      if (consumedChallenges.get(challenge) === expiresAt) {
        consumedChallenges.delete(challenge);
      }
      throw error;
    }
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 409) {
      return NextResponse.json(
        { error: "Hãy ngắt kết nối trạm hiện tại của khách sạn trước khi kết nối trạm mới." },
        { status, headers },
      );
    }
    if (status === 400 || status === 401 || status === 403 || status === 404) {
      return NextResponse.json({ error: "Không thể cấp quyền ghép trạm." }, { status, headers });
    }
    return NextResponse.json({ error: "Chưa kết nối được máy chủ VietSage" }, { status: 503, headers });
  }
}

export async function GET(request: Request, routeContext: Context) {
  try {
    const authorized = await context(request, routeContext, true);
    if ("response" in authorized) return authorized.response;
    return NextResponse.json(await persistentWorkstationStatus(authorized.hotelId, authorized.accessToken), { headers });
  } catch {
    return NextResponse.json({ error: "Không thể kiểm tra trạng thái trạm." }, { status: 502, headers });
  }
}

export async function DELETE(request: Request, routeContext: Context) {
  try {
    const authorized = await context(request, routeContext, false);
    if ("response" in authorized) return authorized.response;
    return NextResponse.json(await disconnectPersistentWorkstations(authorized.hotelId, authorized.accessToken), { headers });
  } catch {
    return NextResponse.json({ error: "Không thể ngắt kết nối trạm." }, { status: 502, headers });
  }
}
