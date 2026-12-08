import { NextResponse } from "next/server";
import { getBackendApiBaseUrl } from "@/core/http/backend-api-config";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Context = {
  params: Promise<{ path: string[] }>;
};

const SAFE_SEGMENT_REGEX = /^[a-zA-Z0-9_-]{1,80}$/;
const SAFE_FILENAME_REGEX = /^[a-f0-9-]{8,64}\.(?:jpg|jpeg|png|webp)$/;

function isValidMediaSegments(segments: string[]): boolean {
  if (segments.length === 4 && segments[0] === "hotels" && segments[2] === "hero") {
    return SAFE_SEGMENT_REGEX.test(segments[1]) && SAFE_FILENAME_REGEX.test(segments[3]);
  }
  if (segments.length === 5 && segments[0] === "hotels" && segments[2] === "room-types") {
    return (
      SAFE_SEGMENT_REGEX.test(segments[1]) &&
      SAFE_SEGMENT_REGEX.test(segments[3]) &&
      SAFE_FILENAME_REGEX.test(segments[4])
    );
  }
  return false;
}

export async function GET(_request: Request, context: Context) {
  const { path } = await context.params;
  if (!Array.isArray(path) || !isValidMediaSegments(path)) {
    return NextResponse.json({ error: "Media not found" }, { status: 404 });
  }

  const backendBase = getBackendApiBaseUrl().replace(/\/+$/, "");
  const encodedPath = path.map((segment) => encodeURIComponent(segment)).join("/");
  const upstreamUrl = `${backendBase}/api/v1/public/booking/media/${encodedPath}`;

  try {
    const upstream = await fetch(upstreamUrl, {
      method: "GET",
      cache: "force-cache",
      signal: AbortSignal.timeout(15_000),
    });
    if (!upstream.ok || !upstream.body) {
      return NextResponse.json({ error: "Media not found" }, { status: upstream.status || 404 });
    }

    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.headers.get("content-type") || "application/octet-stream",
        "Cache-Control": upstream.headers.get("cache-control") || "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "Media unavailable" }, { status: 502 });
  }
}
