import type { ListServiceCategoriesQuery } from "@/features/hotel-ops/types/hotel-ops-contract";
import { z } from "zod";

import {
  executeHotelOpsBackendRequest,
  hotelOpsHttpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
  validationErrorResponse,
} from "@/app/api/hotel-ops/_utils";
import { HttpError } from "@/core/http/http-error";
import { hotelOpsService } from "@/features/hotel-ops/service/hotel-ops-service-instance";

type Params = { params: Promise<{ hotelId: string }> };

const translationSchema = z.object({ name: z.string().trim().min(1), description: z.string().trim().nullable().optional() }).strict();
const translationsSchema = z.object({ en: translationSchema.optional(), zh: translationSchema.optional(), ko: translationSchema.optional(), ru: translationSchema.optional(), hi: translationSchema.optional() }).strict().optional();
const createCategorySchema = z.object({
  name: z.string().trim().min(1),
  description: z.string().trim().optional(),
  id_group: z.string().trim().min(1).nullable().optional(),
  defaultPrice: z.number().min(0),
  currency: z.string().trim().min(1).optional(),
  sortOrder: z.number().optional(),
  status: z.enum(["ACTIVE", "DISABLED"]).optional(),
  translations: translationsSchema,
}).strict();

export async function GET(request: Request, context: Params) {
  const { hotelId } = await context.params;
  if (!hotelId) return validationErrorResponse("hotelId is required");

  const params = new URL(request.url).searchParams;
  const status = params.get("status");
  const pagination = z.object({
    page: z.coerce.number().int().min(1),
    limit: z.coerce.number().int().min(1).max(100),
  }).safeParse({ page: params.get("page") ?? 1, limit: params.get("limit") ?? 100 });
  if (!pagination.success) return validationErrorResponse("Trang danh mục không hợp lệ.");
  const query: ListServiceCategoriesQuery = {
    ...pagination.data,
    status: status === "ACTIVE" || status === "DISABLED" || status === "ALL" ? status : undefined,
    q: params.get("q")?.trim() || undefined,
  };

  try {
    const data = await executeHotelOpsBackendRequest("list hotel service categories", (accessToken) =>
      hotelOpsService.listServiceCategories(hotelId, { query, accessToken }),
    );
    return data instanceof Response ? data : successResponse(data);
  } catch (error) {
    return error instanceof HttpError ? hotelOpsHttpErrorResponse(error) : unknownServerErrorResponse();
  }
}

export async function POST(request: Request, context: Params) {
  const { hotelId } = await context.params;
  if (!hotelId) return validationErrorResponse("hotelId is required");
  const parsed = createCategorySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return validationErrorResponse("Service category payload is invalid");

  try {
    const data = await executeHotelOpsBackendRequest("create hotel service category", (accessToken) =>
      hotelOpsService.createServiceCategory(hotelId, parsed.data, accessToken),
    );
    return data instanceof Response ? data : successResponse(data, 201);
  } catch (error) {
    return error instanceof HttpError ? hotelOpsHttpErrorResponse(error) : unknownServerErrorResponse();
  }
}
