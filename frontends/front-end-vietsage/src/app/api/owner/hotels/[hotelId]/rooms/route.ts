import { HttpError } from "@/core/http/http-error";
import { hotelOpsService } from "@/features/hotel-ops/service/hotel-ops-service-instance";
import type { CreateHotelRoomInput } from "@/features/hotel-ops/types/hotel-ops-contract";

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

function sanitizeCreateRoomPayload(payload: unknown): CreateHotelRoomInput | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }

  const input = payload as Record<string, unknown>;
  const roomNumber = typeof input.roomNumber === "string" ? input.roomNumber.trim() : "";
  const price = input.price === undefined ? undefined : Number(input.price);
  const roomTypeId = typeof input.roomTypeId === "string" ? input.roomTypeId.trim() : "";
  const newRoomType = input.newRoomType && typeof input.newRoomType === "object" && !Array.isArray(input.newRoomType)
    ? input.newRoomType as Record<string, unknown> : null;
  const type = typeof input.type === "string" ? input.type.trim() : "";

  if (!roomNumber || (price !== undefined && (!Number.isFinite(price) || price < 0)) ||
      [Boolean(roomTypeId), Boolean(newRoomType), Boolean(type)].filter(Boolean).length !== 1 ||
      (newRoomType && (typeof newRoomType.name !== "string" || !newRoomType.name.trim() ||
        !Number.isFinite(Number(newRoomType.basePrice)) || Number(newRoomType.basePrice) <= 0 ||
        (newRoomType.maxOccupancy !== undefined &&
          (!Number.isInteger(Number(newRoomType.maxOccupancy)) ||
            Number(newRoomType.maxOccupancy) < 1 ||
            Number(newRoomType.maxOccupancy) > 50))))) {
    return null;
  }

  const maxActiveGuestDevices =
    "maxActiveGuestDevices" in input && input.maxActiveGuestDevices !== null && input.maxActiveGuestDevices !== ""
      ? Number(input.maxActiveGuestDevices)
      : undefined;
  if (maxActiveGuestDevices !== undefined && (!Number.isInteger(maxActiveGuestDevices) || maxActiveGuestDevices < 1)) {
    return null;
  }

  return {
    roomNumber,
    ...(typeof input.floor === "string" && input.floor.trim() ? { floor: input.floor.trim() } : {}),
    ...(typeof input.zone === "string" && input.zone.trim() ? { zone: input.zone.trim() } : {}),
    ...(type ? { type } : {}),
    ...(roomTypeId ? { roomTypeId } : {}),
    ...(newRoomType ? { newRoomType: {
      name: String(newRoomType.name).trim(),
      basePrice: Number(newRoomType.basePrice),
      ...(newRoomType.maxOccupancy !== undefined ? { maxOccupancy: Number(newRoomType.maxOccupancy) } : {}),
    } } : {}),
    ...(price !== undefined ? { price } : {}),
    ...(maxActiveGuestDevices !== undefined ? { maxActiveGuestDevices } : {}),
  };
}

export async function GET(request: Request, context: Params) {
  const { hotelId } = await context.params;
  if (!hotelId) {
    return validationErrorResponse("hotelId is required");
  }

  const url = new URL(request.url);
  const q = url.searchParams.get("q")?.trim() || undefined;
  const status = url.searchParams.get("status")?.trim() || undefined;
  const type = url.searchParams.get("type")?.trim() || undefined;
  const floor = url.searchParams.get("floor")?.trim() || undefined;
  const zone = url.searchParams.get("zone")?.trim() || undefined;
  const roomTypeId = url.searchParams.get("roomTypeId")?.trim() || undefined;
  const qrStatus = url.searchParams.get("qrStatus");
  const sortBy = url.searchParams.get("sortBy");
  const sortDirection = url.searchParams.get("sortDirection");
  const page = Number(url.searchParams.get("page")) || 1;
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit")) || 100));

  try {
    const data = await executeOwnerBackendRequest("list owner rooms", (accessToken) =>
      hotelOpsService.listRooms(hotelId, {
        query: {
          page,
          limit,
          ...(q ? { q } : {}),
          ...(status ? { status } : {}),
          ...(type ? { type } : {}),
          ...(floor ? { floor } : {}),
          ...(zone ? { zone } : {}),
          ...(roomTypeId ? { roomTypeId } : {}),
          ...(qrStatus === "ACTIVE" || qrStatus === "INACTIVE" || qrStatus === "EXPIRED" ? { qrStatus } : {}),
          ...(sortBy === "roomNumber" || sortBy === "type" || sortBy === "price" ? { sortBy } : {}),
          ...(sortDirection === "asc" || sortDirection === "desc" ? { sortDirection } : {}),
        },
        accessToken,
      }),
      ["tenant_owner", "admin", "staff"],
    );
    if (data instanceof Response) return data;
    return successResponse(data, 200, "Owner rooms fetched successfully");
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

  const createRoomPayload = sanitizeCreateRoomPayload(payload);
  if (!createRoomPayload) {
    return validationErrorResponse("Nhập số phòng, chọn loại phòng hoặc tạo loại phòng mới với giá gốc");
  }

  try {
    const data = await executeOwnerBackendRequest("create owner room", (accessToken) => hotelOpsService.createRoom(
      hotelId,
      createRoomPayload,
      accessToken,
    ), ["tenant_owner", "admin", "staff"]);
    if (data instanceof Response) return data;
    return successResponse(data, 201, "Owner room created successfully");
  } catch (error) {
    if (error instanceof HttpError) {
      return ownerHttpErrorResponse(error);
    }

    return unknownServerErrorResponse();
  }
}
