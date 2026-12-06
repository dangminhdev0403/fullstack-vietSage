import { NextResponse } from "next/server";
import { z } from "zod";

import {
  executeHotelOpsBackendRequest,
  hotelOpsHttpErrorResponse,
  unknownServerErrorResponse,
  validationErrorResponse,
} from "@/app/api/hotel-ops/_utils";
import { getBackendApiBaseUrl } from "@/core/http/backend-api-config";
import { HttpError } from "@/core/http/http-error";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ hotelId: string }>;
};

const hotelIdSchema = z.string().trim().min(1, "Mã khách sạn không hợp lệ.");

const downloadQuerySchema = z.object({
  kind: z.enum(["VIETNAMESE", "FOREIGN"]),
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
  const parsed = downloadQuerySchema.safeParse(rawQuery);
  if (!parsed.success) {
    return validationErrorResponse("Tham số tải file Excel BCA không hợp lệ.");
  }

  const backendQuery = new URLSearchParams({ kind: parsed.data.kind });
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
      "download kbtt excel export",
      async (accessToken) => {
        const baseUrl = getBackendApiBaseUrl().replace(/\/$/, "");
        const backendUrl = `${baseUrl}/hotels/${encodeURIComponent(hotelId)}/kbtt/declarations/export-excel/download?${backendQuery.toString()}`;
        const upstream = await fetch(backendUrl, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Cache-Control": "no-store",
          },
          cache: "no-store",
        });

        if (!upstream.ok) {
          let payload: unknown = null;
          try {
            payload = await upstream.json();
          } catch {
            payload = null;
          }
          const detailMessage =
            payload &&
            typeof payload === "object" &&
            "message" in payload &&
            typeof (payload as { message?: unknown }).message === "string"
              ? (payload as { message: string }).message
              : "Không thể tạo file Excel BCA.";
          throw new HttpError({
            message: detailMessage,
            status: upstream.status,
            requestUrl: backendUrl,
            data: payload,
          });
        }

        const buffer = await upstream.arrayBuffer();
        const contentDisposition =
          upstream.headers.get("content-disposition") ??
          `attachment; filename="BCA-${parsed.data.kind === "VIETNAMESE" ? "TBLT-VietNam" : "KBTT-NuocNgoai"}.xlsx"`;

        return { buffer, contentDisposition };
      },
    );

    if (result instanceof Response) {
      result.headers.set("Cache-Control", "no-store");
      return result;
    }

    return new NextResponse(result.buffer, {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": result.contentDisposition,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return hotelOpsHttpErrorResponse(error);
    }
    return unknownServerErrorResponse("Không thể tải file Excel BCA.");
  }
}
