import { HttpError } from "@/core/http/http-error";
import { hotelOpsService } from "@/features/hotel-ops/service/hotel-ops-service-instance";
import type { RoomBlockKind } from "@/features/hotel-ops/types/hotel-ops-contract";
import {
  executeHotelOpsBackendRequest,
  hotelOpsHttpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
  validationErrorResponse,
} from "@/app/api/hotel-ops/_utils";

type Params = { params: Promise<{ hotelId: string; roomId: string }> };

const VALID_KINDS = new Set<RoomBlockKind>([
  "BLOCKED",
  "MAINTENANCE",
  "OUT_OF_SERVICE",
]);

const YMD_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: Params) {
  const { hotelId, roomId } = await context.params;
  if (!hotelId || !roomId) {
    return validationErrorResponse("hotelId and roomId are required");
  }

  const { searchParams } = new URL(request.url);
  const from = searchParams.get("from")?.trim() || undefined;
  const to = searchParams.get("to")?.trim() || undefined;

  if (from && !YMD_PATTERN.test(from)) {
    return validationErrorResponse("Ngày bắt đầu (from) không hợp lệ");
  }
  if (to && !YMD_PATTERN.test(to)) {
    return validationErrorResponse("Ngày kết thúc (to) không hợp lệ");
  }

  try {
    const data = await executeHotelOpsBackendRequest(
      "list room blocks",
      (accessToken) =>
        hotelOpsService.listRoomBlocks(hotelId, roomId, { from, to }, accessToken),
    );
    if (data instanceof Response) return data;
    return successResponse(data, 200);
  } catch (error) {
    if (error instanceof HttpError) return hotelOpsHttpErrorResponse(error);
    return unknownServerErrorResponse();
  }
}

export async function POST(request: Request, context: Params) {
  const { hotelId, roomId } = await context.params;
  if (!hotelId || !roomId) {
    return validationErrorResponse("hotelId and roomId are required");
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return validationErrorResponse("Request body must be valid JSON");
  }

  const record = (payload ?? {}) as Record<string, unknown>;
  const rawKind = typeof record.kind === "string" ? record.kind.trim().toUpperCase() : "";
  const startDate = typeof record.startDate === "string" ? record.startDate.trim() : "";
  const endDate = typeof record.endDate === "string" ? record.endDate.trim() : "";
  const reason = typeof record.reason === "string" ? record.reason.trim() : undefined;

  if (!VALID_KINDS.has(rawKind as RoomBlockKind)) {
    return validationErrorResponse("Loại khóa phòng không hợp lệ");
  }
  if (!YMD_PATTERN.test(startDate) || !YMD_PATTERN.test(endDate)) {
    return validationErrorResponse("Khoảng ngày khóa phòng phải có định dạng YYYY-MM-DD");
  }
  if (startDate >= endDate) {
    return validationErrorResponse("Ngày kết thúc phải sau ngày bắt đầu");
  }

  try {
    const data = await executeHotelOpsBackendRequest(
      "create room block",
      (accessToken) =>
        hotelOpsService.createRoomBlock(
          hotelId,
          roomId,
          {
            kind: rawKind as RoomBlockKind,
            startDate,
            endDate,
            ...(reason ? { reason } : {}),
          },
          accessToken,
        ),
    );
    if (data instanceof Response) return data;
    return successResponse(data, 201, "Tạo lịch khóa phòng thành công");
  } catch (error) {
    if (error instanceof HttpError) return hotelOpsHttpErrorResponse(error);
    return unknownServerErrorResponse();
  }
}
