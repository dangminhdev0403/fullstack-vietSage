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
  const q = searchParams.get("q");
  const page = searchParams.get("page");
  const limit = searchParams.get("limit");

  if (status) query.status = status;
  if (month) query.month = month;
  if (q) query.q = q;
  if (page) query.page = page;
  if (limit) query.limit = limit;

  return proxyChannelManagerRequest({
    operation: "get direct booking deposits",
    method: "GET",
    path: channelManagerBackendPath(hotelId, "direct-booking/deposits"),
    query,
  });
}
