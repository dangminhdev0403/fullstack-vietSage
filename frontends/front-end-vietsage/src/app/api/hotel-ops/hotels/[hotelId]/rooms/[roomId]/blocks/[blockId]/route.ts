import { HttpError } from "@/core/http/http-error";
import { hotelOpsService } from "@/features/hotel-ops/service/hotel-ops-service-instance";
import {
  executeHotelOpsBackendRequest,
  hotelOpsHttpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
  validationErrorResponse,
} from "@/app/api/hotel-ops/_utils";

type Params = {
  params: Promise<{ hotelId: string; roomId: string; blockId: string }>;
};

export const dynamic = "force-dynamic";

export async function DELETE(_request: Request, context: Params) {
  const { hotelId, roomId, blockId } = await context.params;
  if (!hotelId || !roomId || !blockId) {
    return validationErrorResponse("hotelId, roomId and blockId are required");
  }

  try {
    const data = await executeHotelOpsBackendRequest(
      "release room block",
      (accessToken) =>
        hotelOpsService.releaseRoomBlock(hotelId, roomId, blockId, accessToken),
    );
    if (data instanceof Response) return data;
    return successResponse(data, 200, "Mở khóa lịch phòng thành công");
  } catch (error) {
    if (error instanceof HttpError) return hotelOpsHttpErrorResponse(error);
    return unknownServerErrorResponse();
  }
}
