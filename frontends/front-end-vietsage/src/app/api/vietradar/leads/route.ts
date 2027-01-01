import { httpServer } from "@/core/http/http-server";
import { withRadarSession } from "./_backend";

export function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const query: Record<string, string> = {};
  for (const key of [
    "q",
    "market",
    "businessStatus",
    "firstSeenFrom",
    "firstSeenTo",
    "batchId",
    "page",
    "limit",
  ]) {
    const value = searchParams.get(key);
    if (value) query[key] = value;
  }
  return withRadarSession((accessToken) =>
    httpServer.get("/vietradar/leads", {
      accessToken,
      query,
      signal: request.signal,
    }),
  );
}
