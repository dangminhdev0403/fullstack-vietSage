import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { loadAppConfig } from "../../../../common/config/env.config";

export type BreakfastAllowedImageMime = "image/jpeg" | "image/png" | "image/webp";

const MAX_BREAKFAST_MEDIA_BYTES = 10 * 1024 * 1024;
const SAFE_SEGMENT_REGEX = /^[a-zA-Z0-9_-]{1,80}$/;
const SAFE_FILENAME_REGEX = /^[a-f0-9-]{8,64}\.(?:jpg|jpeg|png|webp)$/;

const MIME_TO_EXT: Record<BreakfastAllowedImageMime, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const EXT_TO_MIME: Record<string, BreakfastAllowedImageMime> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

function detectImageMimeFromMagicBytes(buffer: Buffer): BreakfastAllowedImageMime | null {
  if (buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

@Injectable()
export class BreakfastMediaStorageService {
  private readonly rootDir: string;

  constructor() {
    const config = loadAppConfig();
    this.rootDir = path.resolve(config.media.localDir);
  }

  private resolveSafeFilePath(hotelId: string, filename: string): string {
    if (!SAFE_SEGMENT_REGEX.test(hotelId) || !SAFE_FILENAME_REGEX.test(filename)) {
      throw new BadRequestException("Đường dẫn ảnh không hợp lệ");
    }
    const resolved = path.resolve(this.rootDir, "hotels", hotelId, "breakfast", filename);
    const expectedPrefix = path.resolve(this.rootDir, "hotels", hotelId, "breakfast") + path.sep;
    if (!resolved.startsWith(expectedPrefix)) {
      throw new BadRequestException("Đường dẫn ảnh không hợp lệ");
    }
    return resolved;
  }

  async saveImage(input: {
    hotelId: string;
    mimeType: BreakfastAllowedImageMime;
    dataBase64: string;
  }): Promise<{ url: string; filename: string }> {
    if (!SAFE_SEGMENT_REGEX.test(input.hotelId)) {
      throw new BadRequestException("Mã khách sạn không hợp lệ");
    }

    const buffer = Buffer.from(input.dataBase64, "base64");
    if (buffer.length === 0 || buffer.length > MAX_BREAKFAST_MEDIA_BYTES) {
      throw new BadRequestException("Dung lượng ảnh phải từ 1 byte đến 10MB");
    }

    const detected = detectImageMimeFromMagicBytes(buffer);
    if (!detected || detected !== input.mimeType) {
      throw new BadRequestException("Tệp ảnh không hợp lệ (chỉ hỗ trợ JPG, PNG, WEBP)");
    }

    const filename = `${randomUUID()}.${MIME_TO_EXT[detected]}`;
    const filePath = this.resolveSafeFilePath(input.hotelId, filename);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, buffer);

    return {
      filename,
      url: `/api/breakfast/media/${encodeURIComponent(input.hotelId)}/${encodeURIComponent(filename)}`,
    };
  }

  async readImage(
    hotelId: string,
    filename: string,
  ): Promise<{ buffer: Buffer; mimeType: BreakfastAllowedImageMime; sizeBytes: number }> {
    const filePath = this.resolveSafeFilePath(hotelId, filename);
    let buffer: Buffer;
    try {
      buffer = await fs.readFile(filePath);
    } catch {
      throw new NotFoundException("Không tìm thấy ảnh món ăn");
    }

    const ext = path.extname(filename).toLowerCase();
    const mimeType = EXT_TO_MIME[ext] ?? "image/jpeg";
    return {
      buffer,
      mimeType,
      sizeBytes: buffer.length,
    };
  }
}
