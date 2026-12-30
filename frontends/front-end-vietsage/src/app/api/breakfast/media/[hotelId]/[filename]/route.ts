import { NextResponse } from "next/server";
import { getBackendApiBaseUrl } from "@/core/http/backend-api-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ hotelId: string; filename: string }> };

export async function GET(_request: Request, context: Params) {
  const { hotelId, filename } = await context.params;
  if (!hotelId?.trim() || !filename?.trim()) {
    return NextResponse.json({ message: "Not found" }, { status: 404 });
  }

  const baseUrl = getBackendApiBaseUrl().replace(/\/+$/, "");
  const upstreamUrl = `${baseUrl}/breakfast/media/${encodeURIComponent(hotelId)}/${encodeURIComponent(filename)}`;

  try {
    const res = await fetch(upstreamUrl, { cache: "force-cache" });
    if (!res.ok) {
      return new NextResponse(null, { status: res.status });
    }
    const contentType = res.headers.get("content-type") ?? "image/jpeg";
    const buffer = await res.arrayBuffer();
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new NextResponse(null, { status: 502 });
  }
}
