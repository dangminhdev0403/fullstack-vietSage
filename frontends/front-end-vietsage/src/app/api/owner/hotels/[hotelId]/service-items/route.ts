import type { ListServiceItemsQuery } from "@/features/hotel-ops/types/hotel-ops-contract";
import { collectCatalogPages } from "@/features/owner/utils/owner-settings";
import { z } from "zod";

import { HttpError } from "@/core/http/http-error";
import { hotelOpsService } from "@/features/hotel-ops/service/hotel-ops-service-instance";
import type {
  CreateServiceItemInput,
} from "@/features/hotel-ops/types/hotel-ops-contract";

import {
  executeOwnerBackendRequest,
  ownerHttpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
  validationErrorResponse,
} from "../../../_utils";

type Params = {
  params: Promise<{ hotelId: string }>;
};

const translationSchema = z.object({ name: z.string().trim().min(1), description: z.string().trim().nullable().optional() }).strict();
const translationsSchema = z.object({ en: translationSchema.optional(), zh: translationSchema.optional(), ko: translationSchema.optional(), ru: translationSchema.optional(), hi: translationSchema.optional() }).strict().optional();

const createItemSchema = z
  .object({
    categoryId: z.string().trim().min(1),
    name: z.string().trim().min(1),
    description: z.string().trim().optional(),
    priceOverride: z.number().nullable().optional(),
    quantityEnabled: z.boolean().optional(),
    minQuantity: z.number().int().min(1).optional(),
    maxQuantity: z.number().int().min(1).nullable().optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
    sortOrder: z.number().optional(),
    status: z.enum(["ACTIVE", "DISABLED"]).optional(),
    translations: translationsSchema,
  })
  .strict();

export async function GET(request: Request, context: Params) {
  const { hotelId } = await context.params;
  if (!hotelId) {
    return validationErrorResponse("hotelId is required");
  }

  const { searchParams } = new URL(request.url);
  const statusParam = searchParams.get("status");
  const status = statusParam === "ACTIVE" || statusParam === "DISABLED" || statusParam === "ALL" ? statusParam : undefined;
  const q = searchParams.get("q")?.trim() || undefined;
  const pageParam = searchParams.get("page");
  const limitParam = searchParams.get("limit");
  const pagination = z.object({
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  }).safeParse({ page: pageParam ?? undefined, limit: limitParam ?? undefined });
  if (!pagination.success) return validationErrorResponse("Phân trang danh mục không hợp lệ.");

  try {
    const data = await executeOwnerBackendRequest(
      "list owner service items",
      async (accessToken) => {
        if (pageParam || limitParam) {
          const page = pagination.data.page ?? 1;
          const limit = pagination.data.limit ?? 100;
          return hotelOpsService.listServiceItems(hotelId, {
            query: { page, limit, status, q, categoryId: searchParams.get("categoryId") || undefined } satisfies ListServiceItemsQuery,
            accessToken,
          });
        }
        const items = await collectCatalogPages((page) => hotelOpsService.listServiceItems(hotelId, { query: { page, limit: 100 }, accessToken }));
        return {
          items,
          total: items.length,
          page: 1,
          limit: Math.max(1, items.length),
        };
      },
      ["tenant_owner", "admin", "staff"],
    );
    if (data instanceof Response) return data;
    return successResponse(data, 200, "Owner service items fetched successfully");
  } catch (error) {
    if (error instanceof HttpError) {
      return ownerHttpErrorResponse(error);
    }

    return unknownServerErrorResponse();
  }
}

export async function POST(request: Request, context: Params) {
  const { hotelId } = await context.params;
  if (!hotelId) {
    return validationErrorResponse("hotelId is required");
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return validationErrorResponse("Request body must be valid JSON");
  }

  if (payload && typeof payload === "object" && !Array.isArray(payload) && "tenantId" in payload) {
    return validationErrorResponse("Không được gửi tenantId từ giao diện chủ khách sạn.");
  }

  const parsed = createItemSchema.safeParse(payload);
  if (!parsed.success) {
    return validationErrorResponse("Service item payload is invalid");
  }

  try {
    const data = await executeOwnerBackendRequest("create owner service item", (accessToken) => hotelOpsService.createServiceItem(hotelId, parsed.data satisfies CreateServiceItemInput, accessToken), ["tenant_owner", "admin", "staff"]);
    if (data instanceof Response) return data;
    return successResponse(data, 201, "Owner service item created successfully");
  } catch (error) {
    if (error instanceof HttpError) {
      return ownerHttpErrorResponse(error);
    }

    return unknownServerErrorResponse();
  }
}
