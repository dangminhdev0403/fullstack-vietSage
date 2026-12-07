import { NextResponse } from "next/server";
import { z } from "zod";

import {
  executeHotelOpsBackendRequest,
  hotelOpsHttpErrorResponse,
  unknownServerErrorResponse,
  validationErrorResponse,
} from "@/app/api/hotel-ops/_utils";
import { HttpError } from "@/core/http/http-error";
import { httpServer } from "@/core/http/http-server";
import {
  kbttDeclarationListSchema,
  kbttDeliverySchema,
  kbttPaginationQuerySchema,
} from "@/features/kbtt/types/kbtt-contract";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ hotelId: string }>;
};

const hotelIdSchema = z.string().trim().min(1, "Mã khách sạn không hợp lệ.");

export async function GET(request: Request, context: RouteContext) {
  const { hotelId: rawHotelId } = await context.params;
  const hotelIdResult = hotelIdSchema.safeParse(rawHotelId);
  if (!hotelIdResult.success) {
    return validationErrorResponse(hotelIdResult.error.issues[0]?.message ?? "Mã khách sạn không hợp lệ.");
  }
  const hotelId = hotelIdResult.data;

  const url = new URL(request.url);
  const rawQuery = Object.fromEntries(url.searchParams.entries());
  const queryResult = kbttPaginationQuerySchema.safeParse(rawQuery);
  if (!queryResult.success) {
    return validationErrorResponse("Tham số phân trang không hợp lệ.");
  }
  const { page, limit, q, status, nationality, checkInDate, stayIds, skipMissingIdentity } = queryResult.data;
  const backendQuery = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (q) backendQuery.set("q", q);
  if (status) backendQuery.set("status", status);
  if (nationality) backendQuery.set("nationality", nationality);
  if (checkInDate) backendQuery.set("checkInDate", checkInDate);
  if (stayIds) backendQuery.set("stayIds", stayIds);
  if (skipMissingIdentity) backendQuery.set("skipMissingIdentity", "true");

  try {
    const result = await executeHotelOpsBackendRequest("list kbtt declarations", async (accessToken) => {
      const response = await httpServer.request<unknown>(
        "GET",
        `/hotels/${encodeURIComponent(hotelId)}/kbtt/declarations?${backendQuery}`,
        undefined,
        { accessToken, headers: { "Cache-Control": "no-store" } },
      );
      const rawData =
        response && typeof response === "object" && "data" in response
          ? (response as { data: unknown }).data
          : response;

      let itemsData: unknown = rawData;
      let total: number | undefined;
      let totalPages: number | undefined;
      let delivery: unknown;

      if (rawData && typeof rawData === "object" && !Array.isArray(rawData) && "items" in rawData) {
        itemsData = (rawData as { items: unknown }).items;
        total = (rawData as { total?: number }).total;
        totalPages = (rawData as { totalPages?: number }).totalPages;
        delivery = "delivery" in rawData ? rawData.delivery : undefined;
      }

      const items = kbttDeclarationListSchema.parse(itemsData);
      return {
        items,
        total: typeof total === "number" ? total : items.length,
        totalPages: typeof totalPages === "number" ? totalPages : 1,
        delivery: delivery === undefined ? undefined : kbttDeliverySchema.parse(delivery),
      };
    });

    if (result instanceof Response) {
      result.headers.set("Cache-Control", "no-store");
      return result;
    }

    return NextResponse.json(
      {
        status: 200,
        error: null,
        message: "OK",
        data: result.items,
        total: result.total,
        totalPages: result.totalPages,
        delivery: result.delivery,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof HttpError) {
      const response = hotelOpsHttpErrorResponse(error);
      response.headers.set("Cache-Control", "no-store");
      return response;
    }
    const response = unknownServerErrorResponse(error);
    response.headers.set("Cache-Control", "no-store");
    return response;
  }
}
