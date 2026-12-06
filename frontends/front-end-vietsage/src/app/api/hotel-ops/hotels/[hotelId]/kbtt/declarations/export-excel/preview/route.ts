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
import { kbttExcelExportPreviewSchema } from "@/features/kbtt/types/kbtt-contract";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ hotelId: string }>;
};

const hotelIdSchema = z.string().trim().min(1, "Mã khách sạn không hợp lệ.");

const queryParamsSchema = z.object({
  q: z.string().trim().max(200).optional(),
  status: z
    .enum(["UNSENT", "SUBMITTED", "LOCAL_ERROR", "REJECTED", "UNKNOWN", "CANCELLED"])
    .optional(),
  nationality: z.enum(["VNM", "FOREIGN"]).optional(),
  checkInDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  includeSubmitted: z.enum(["true", "false", "1", "0"]).optional(),
  rebaseOutOfWindowToToday: z.enum(["true", "false", "1", "0"]).optional(),
});

export async function GET(request: Request, context: RouteContext) {
  const { hotelId: rawHotelId } = await context.params;
  const hotelIdResult = hotelIdSchema.safeParse(rawHotelId);
  if (!hotelIdResult.success) {
    return validationErrorResponse(
      hotelIdResult.error.issues[0]?.message ?? "Mã khách sạn không hợp lệ.",
    );
  }
  const hotelId = hotelIdResult.data;

  const url = new URL(request.url);
  const rawQuery = Object.fromEntries(url.searchParams.entries());
  const parsed = queryParamsSchema.safeParse(rawQuery);
  if (!parsed.success) {
    return validationErrorResponse("Tham số xuất Excel BCA không hợp lệ.");
  }

  const backendQuery = new URLSearchParams();
  if (parsed.data.q) backendQuery.set("q", parsed.data.q);
  if (parsed.data.status) backendQuery.set("status", parsed.data.status);
  if (parsed.data.nationality) backendQuery.set("nationality", parsed.data.nationality);
  if (parsed.data.checkInDate) backendQuery.set("checkInDate", parsed.data.checkInDate);
  if (parsed.data.includeSubmitted) {
    backendQuery.set("includeSubmitted", parsed.data.includeSubmitted);
  }
  if (parsed.data.rebaseOutOfWindowToToday) {
    backendQuery.set(
      "rebaseOutOfWindowToToday",
      parsed.data.rebaseOutOfWindowToToday,
    );
  }

  try {
    const result = await executeHotelOpsBackendRequest(
      "preview kbtt excel export",
      async (accessToken) => {
        const qs = backendQuery.toString();
        const path = `/hotels/${encodeURIComponent(hotelId)}/kbtt/declarations/export-excel/preview${qs ? `?${qs}` : ""}`;
        const response = await httpServer.request<unknown>(
          "GET",
          path,
          undefined,
          { accessToken, headers: { "Cache-Control": "no-store" } },
        );
        const rawData =
          response && typeof response === "object" && "data" in response
            ? (response as { data: unknown }).data
            : response;
        return kbttExcelExportPreviewSchema.parse(rawData);
      },
    );

    if (result instanceof Response) {
      result.headers.set("Cache-Control", "no-store");
      return result;
    }

    return NextResponse.json(
      {
        status: 200,
        error: null,
        message: "OK",
        data: result,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof HttpError) {
      return hotelOpsHttpErrorResponse(error);
    }
    return unknownServerErrorResponse(
      "Không thể kiểm duyệt danh sách xuất Excel BCA.",
    );
  }
}
