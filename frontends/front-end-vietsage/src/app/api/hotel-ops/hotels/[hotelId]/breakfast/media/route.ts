import { HttpError } from "@/core/http/http-error";
import { breakfastBackendService } from "@/features/breakfast/service/breakfast-backend-service";
import {
  executeHotelOpsBackendRequest,
  hotelOpsHttpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
  validationErrorResponse,
} from "@/app/api/hotel-ops/_utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ hotelId: string }> };

const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function hasValidMagicBytes(bytes: Uint8Array, mimeType: string): boolean {
  if (bytes.length < 12) return false;
  if (mimeType === "image/jpeg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === "image/png") {
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    return sig.every((b, idx) => bytes[idx] === b);
  }
  if (mimeType === "image/webp") {
    const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    const webp = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    return riff === "RIFF" && webp === "WEBP";
  }
  return false;
}

export async function POST(request: Request, context: Params) {
  const { hotelId } = await context.params;
  if (!hotelId?.trim()) return validationErrorResponse("hotelId is required");

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return validationErrorResponse("Dữ liệu tải ảnh không hợp lệ.");
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return validationErrorResponse("Vui lòng chọn tệp ảnh hợp lệ.");
  }
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return validationErrorResponse("Chỉ hỗ trợ ảnh JPG, PNG hoặc WEBP.");
  }
  if (file.size <= 0 || file.size > MAX_BYTES) {
    return validationErrorResponse("Dung lượng ảnh tối đa 10MB.");
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!hasValidMagicBytes(bytes, file.type)) {
    return validationErrorResponse("Nội dung tệp không đúng định dạng ảnh.");
  }

  const dataBase64 = Buffer.from(bytes).toString("base64");
  const mimeType = file.type as "image/jpeg" | "image/png" | "image/webp";

  try {
    const data = await executeHotelOpsBackendRequest("upload breakfast menu media", (accessToken) =>
      breakfastBackendService.uploadMenuMedia(
        hotelId.trim(),
        { mimeType, dataBase64 },
        accessToken,
      ),
    );
    if (data instanceof Response) return data;
    return successResponse(data, 201);
  } catch (error) {
    return error instanceof HttpError
      ? hotelOpsHttpErrorResponse(error)
      : unknownServerErrorResponse();
  }
}
