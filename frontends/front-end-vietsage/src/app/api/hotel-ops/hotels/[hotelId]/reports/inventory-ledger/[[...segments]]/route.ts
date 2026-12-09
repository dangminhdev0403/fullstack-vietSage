import { HttpError } from "@/core/http/http-error";
import { requestInventoryLedgerBackend } from "@/features/hotel-reports/service/inventory-ledger-service";
import {
  executeHotelOpsBackendRequest,
  hotelOpsHttpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
  validationErrorResponse,
} from "@/app/api/hotel-ops/_utils";

type Context = { params: Promise<{ hotelId: string; segments?: string[] }> };

async function forward(request: Request, context: Context) {
  const { hotelId, segments = [] } = await context.params;
  const [first, second, third] = segments;

  const isValid =
    request.method === "GET"
      ? segments.length === 0 ||
        (segments.length === 2 &&
          first === "import-excel" &&
          second === "template")
      : request.method === "POST"
        ? (segments.length === 1 &&
            (first === "items" ||
              first === "categories" ||
              first === "transactions")) ||
          (segments.length === 2 &&
            first === "transactions" &&
            second === "batch") ||
          (segments.length === 2 &&
            first === "import-excel" &&
            (second === "preview" || second === "commit")) ||
          (segments.length === 3 &&
            first === "transactions" &&
            Boolean(second) &&
            (third === "void" || third === "restore"))
        : request.method === "PATCH"
          ? segments.length === 2 &&
            (first === "items" ||
              first === "categories" ||
              first === "transactions") &&
            Boolean(second)
          : request.method === "DELETE"
            ? segments.length === 2 &&
              (first === "items" || first === "categories") &&
              Boolean(second)
            : request.method === "PUT"
              ? segments.length === 1 && first === "opening-balance"
              : false;

  if (!hotelId || !isValid) {
    return validationErrorResponse("Thao tác sổ xuất nhập kho không hợp lệ.");
  }

  let body: unknown;
  if (request.method !== "GET" && request.method !== "DELETE") {
    try {
      body = await request.json();
    } catch {
      return validationErrorResponse("Nội dung gửi lên không hợp lệ.");
    }
  }

  const url = new URL(request.url);
  try {
    const result = await executeHotelOpsBackendRequest(
      "hotel inventory ledger",
      (accessToken) =>
        requestInventoryLedgerBackend(hotelId, accessToken, {
          method:
            request.method === "GET"
              ? "GET"
              : request.method === "PATCH"
                ? "PATCH"
                : request.method === "DELETE"
                  ? "DELETE"
                  : request.method === "PUT"
                    ? "PUT"
                    : "POST",
          suffix: segments.length
            ? `/${segments.map(encodeURIComponent).join("/")}`
            : "",
          query: {
            from: url.searchParams.get("from") || undefined,
            to: url.searchParams.get("to") || undefined,
            itemId: url.searchParams.get("itemId") || undefined,
            type: url.searchParams.get("type") || undefined,
            includeInactive:
              url.searchParams.get("includeInactive") || undefined,
            includeAllLedgers:
              url.searchParams.get("includeAllLedgers") || undefined,
            periodMonth: url.searchParams.get("periodMonth") || undefined,
          },
          body,
        }),
    );
    if (result instanceof Response) return result;
    return successResponse(result);
  } catch (error) {
    if (error instanceof HttpError) return hotelOpsHttpErrorResponse(error);
    return unknownServerErrorResponse(error);
  }
}

export const GET = forward;
export const POST = forward;
export const PATCH = forward;
export const PUT = forward;
export const DELETE = forward;
