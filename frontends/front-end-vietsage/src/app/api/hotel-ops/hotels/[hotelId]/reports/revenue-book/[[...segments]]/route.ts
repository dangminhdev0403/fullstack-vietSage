import { HttpError } from "@/core/http/http-error";
import { createBffTrace, traceBffResponse } from "@/core/http/bff-error-telemetry.server";
import { requestRevenueBookBackend } from "@/features/hotel-reports/service/revenue-book-service";
import {
  executeHotelOpsBackendRequest,
  hotelOpsHttpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
  validationErrorResponse,
} from "@/app/api/hotel-ops/_utils";

type Context = { params: Promise<{ hotelId: string; segments?: string[] }> };

async function forward(request: Request, context: Context) {
  const trace = createBffTrace(request, "revenue_book");
  const { hotelId, segments = [] } = await context.params;
  const [entries, id, action] = segments;
  const valid =
    request.method === "GET"
      ? segments.length === 0 ||
        (segments.length === 2 &&
          entries === "import-excel" &&
          id === "template")
      : request.method === "PATCH"
        ? (segments.length === 2 && entries === "entries" && Boolean(id)) ||
          (segments.length === 1 &&
            (entries === "notes" ||
              entries === "inline-cell" ||
              entries === "frontdesk-edit-permission"))
        : request.method === "DELETE"
          ? segments.length === 1 && entries === "debt-carryover"
          : request.method === "POST" &&
            (((segments.length === 1 || (segments.length === 2 && id === "bulk")) &&
              entries === "debt-carryover") ||
              (segments.length === 2 &&
                entries === "debts" &&
                id === "settle-bulk") ||
              (segments.length === 2 &&
                entries === "import-excel" &&
                (id === "preview" || id === "commit")) ||
              (entries === "entries" &&
                (segments.length === 1 ||
                  (segments.length === 3 &&
                    Boolean(id) &&
                    (action === "collections" || action === "void")))));
  if (!hotelId || !valid)
    return validationErrorResponse("Thao tác sổ doanh thu không hợp lệ.", trace);
  let body: unknown;
  if (request.method !== "GET") {
    try {
      body = await request.json();
    } catch {
      return validationErrorResponse("Nội dung gửi lên không hợp lệ.", trace);
    }
  }
  const url = new URL(request.url);
  try {
    const result = await executeHotelOpsBackendRequest(
      "hotel revenue book",
      (accessToken) =>
        requestRevenueBookBackend(hotelId, accessToken, {
          method:
            request.method === "GET"
              ? "GET"
              : request.method === "PATCH"
                ? "PATCH"
                : request.method === "DELETE"
                  ? "DELETE"
                  : "POST",
          suffix: segments.length
            ? `/${segments.map(encodeURIComponent).join("/")}`
            : "",
          query: {
            from: url.searchParams.get("from") || undefined,
            to: url.searchParams.get("to") || undefined,
            category: url.searchParams.get("category") || undefined,
            serviceCategoryId: url.searchParams.get("serviceCategoryId") || undefined,
            paymentMethod: url.searchParams.get("paymentMethod") || undefined,
            source: url.searchParams.get("source") || undefined,
            settlementStatus:
              url.searchParams.get("settlementStatus") || undefined,
          },
          body,
          requestId: trace.requestId,
        }),
    );
    if (result instanceof Response) return traceBffResponse(result, trace);
    return successResponse(result, 200, "OK", trace.requestId);
  } catch (error) {
    if (error instanceof HttpError) return hotelOpsHttpErrorResponse(error, trace);
    return unknownServerErrorResponse(error, trace);
  }
}

export const GET = forward;
export const POST = forward;
export const PATCH = forward;
export const DELETE = forward;
