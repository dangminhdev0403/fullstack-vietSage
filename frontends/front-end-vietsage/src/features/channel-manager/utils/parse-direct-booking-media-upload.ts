export interface ParsedMediaUploadPayload {
  scope: "hotel" | "room-type";
  roomTypeId?: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  fileName: string;
  dataBase64: string;
}

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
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

export async function parseDirectBookingMediaUploadRequest(
  request: Request,
): Promise<{ payload: ParsedMediaUploadPayload } | { error: string }> {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return { error: "Dữ liệu tải ảnh không hợp lệ." };
  }

  const file = formData.get("file");
  const scopeRaw = formData.get("scope");
  const roomTypeIdRaw = formData.get("roomTypeId");

  const scope = scopeRaw === "room-type" ? "room-type" : scopeRaw === "hotel" ? "hotel" : null;
  if (!scope) {
    return { error: "Phạm vi tải ảnh không hợp lệ." };
  }

  const roomTypeId =
    typeof roomTypeIdRaw === "string" && roomTypeIdRaw.trim() ? roomTypeIdRaw.trim() : undefined;
  if (scope === "room-type" && !roomTypeId) {
    return { error: "Thiếu mã hạng phòng cần tải ảnh." };
  }

  if (!(file instanceof File)) {
    return { error: "Vui lòng chọn tệp hình ảnh hợp lệ." };
  }
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return { error: "Chỉ hỗ trợ ảnh JPG, PNG hoặc WEBP." };
  }
  if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
    return { error: "Kích thước ảnh không được vượt quá 15MB." };
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!hasValidMagicBytes(bytes, file.type)) {
    return { error: "Nội dung tệp không đúng định dạng ảnh." };
  }

  return {
    payload: {
      scope,
      ...(roomTypeId ? { roomTypeId } : {}),
      mimeType: file.type as ParsedMediaUploadPayload["mimeType"],
      fileName: file.name || "image",
      dataBase64: Buffer.from(bytes).toString("base64"),
    },
  };
}
