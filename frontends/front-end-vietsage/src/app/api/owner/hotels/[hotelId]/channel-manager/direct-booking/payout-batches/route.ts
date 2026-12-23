import {
  channelManagerBackendPath,
  proxyChannelManagerRequest,
  validationErrorResponse,
} from "../../_backend";

type Params = {
  params: Promise<{ hotelId: string }>;
};

export async function GET(request: Request, context: Params) {
  const { hotelId } = await context.params;
  if (!hotelId) return validationErrorResponse("hotelId is required");

  const { searchParams } = new URL(request.url);
  const query: Record<string, string> = {};
  const status = searchParams.get("status");
  const month = searchParams.get("month");
  const page = searchParams.get("page");
  const limit = searchParams.get("limit");

  if (status) query.status = status;
  if (month) query.month = month;
  if (page) query.page = page;
  if (limit) query.limit = limit;

  return proxyChannelManagerRequest({
    operation: "list hotel payout batches",
    method: "GET",
    path: channelManagerBackendPath(hotelId, "direct-booking/payout-batches"),
    query,
  });
}

export async function POST(request: Request, context: Params) {
  const { hotelId } = await context.params;
  if (!hotelId) return validationErrorResponse("hotelId is required");

  const body = await request.json().catch(() => ({}));

  return proxyChannelManagerRequest({
    operation: "create hotel payout batch",
    method: "POST",
    path: channelManagerBackendPath(hotelId, "direct-booking/payout-batches"),
    body: body && typeof body === "object" ? body : {},
  });
}
