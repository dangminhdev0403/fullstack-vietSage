import { BadRequestException, Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { loadAppConfig } from "../../../../common/config/env.config";
import type {
  AllowedImageMimeType,
  MediaStoragePort,
  ReadMediaObject,
  StoredMediaObject,
} from "./media-storage.port";

export const MAX_MEDIA_FILE_BYTES = 15 * 1024 * 1024;
export const PUBLIC_MEDIA_ROUTE_PREFIX = "/api/v1/public/booking/media";

const SAFE_SEGMENT_REGEX = /^[a-zA-Z0-9_-]{1,80}$/;
const SAFE_FILENAME_REGEX = /^[a-f0-9-]{8,64}\.(?:jpg|jpeg|png|webp)$/;

const EXT_TO_MIME: Record<string, AllowedImageMimeType> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

const MIME_TO_EXT: Record<AllowedImageMimeType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function detectImageMimeFromMagicBytes(buffer: Buffer): AllowedImageMimeType | null {
  if (buffer.length < 12) {
    return null;
  }
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (isJpeg) return "image/jpeg";

  const isPng =
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;
  if (isPng) return "image/png";

  const isWebp =
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP";
  if (isWebp) return "image/webp";

  return null;
}

export function buildHotelMediaKey(input: {
  hotelId: string;
  scope: "hotel" | "room-type";
  roomTypeId?: string;
  mimeType: AllowedImageMimeType;
}): string {
  if (!SAFE_SEGMENT_REGEX.test(input.hotelId)) {
    throw new BadRequestException("HOTEL_ID_INVALID");
  }
  const ext = MIME_TO_EXT[input.mimeType];
  const fileName = `${randomUUID()}.${ext}`;
  if (input.scope === "hotel") {
    return `hotels/${input.hotelId}/hero/${fileName}`;
  }
  if (!input.roomTypeId || !SAFE_SEGMENT_REGEX.test(input.roomTypeId)) {
    throw new BadRequestException("ROOM_TYPE_ID_INVALID");
  }
  return `hotels/${input.hotelId}/room-types/${input.roomTypeId}/${fileName}`;
}

export function extractHotelMediaKeyFromUrl(hotelId: string, rawUrl: string): string | null {
  if (!SAFE_SEGMENT_REGEX.test(hotelId)) return null;
  const trimmed = rawUrl.trim();
  const marker = `${PUBLIC_MEDIA_ROUTE_PREFIX}/`;
  const idx = trimmed.indexOf(marker);
  if (idx === -1) return null;
  const key = trimmed.slice(idx + marker.length).split("?")[0];
  const parts = key.split("/");
  if (parts.length === 4 && parts[0] === "hotels" && parts[1] === hotelId && parts[2] === "hero") {
    return SAFE_FILENAME_REGEX.test(parts[3]) ? key : null;
  }
  if (
    parts.length === 5 &&
    parts[0] === "hotels" &&
    parts[1] === hotelId &&
    parts[2] === "room-types" &&
    SAFE_SEGMENT_REGEX.test(parts[3]) &&
    SAFE_FILENAME_REGEX.test(parts[4])
  ) {
    return key;
  }
  return null;
}

@Injectable()
export class LocalDiskMediaStorageService implements MediaStoragePort {
  private readonly rootDir: string;
  private readonly publicBaseUrl: string;

  constructor(options?: { rootDir?: string; publicBaseUrl?: string }) {
    const config = loadAppConfig();
    this.rootDir = path.resolve(options?.rootDir ?? config.media.localDir);
    this.publicBaseUrl = (options?.publicBaseUrl ?? config.media.publicBaseUrl).replace(/\/+$/, "");
  }

  private resolveSafePath(key: string): string {
    const cleanKey = key.replace(/^\/+/, "");
    const parts = cleanKey.split("/");
    if (parts.length < 4 || parts[0] !== "hotels" || !SAFE_SEGMENT_REGEX.test(parts[1])) {
      throw new BadRequestException("INVALID_MEDIA_KEY");
    }
    const fileName = parts[parts.length - 1];
    if (!SAFE_FILENAME_REGEX.test(fileName)) {
      throw new BadRequestException("INVALID_MEDIA_FILENAME");
    }
    for (let i = 1; i < parts.length - 1; i += 1) {
      if (!SAFE_SEGMENT_REGEX.test(parts[i])) {
        throw new BadRequestException("INVALID_MEDIA_KEY");
      }
    }
    const resolved = path.resolve(this.rootDir, ...parts);
    const rootWithSep = this.rootDir.endsWith(path.sep)
      ? this.rootDir
      : `${this.rootDir}${path.sep}`;
    if (!resolved.startsWith(rootWithSep)) {
      throw new BadRequestException("INVALID_MEDIA_PATH");
    }
    return resolved;
  }

  buildPublicUrl(key: string): string {
    const normalizedKey = key.replace(/^\/+/, "");
    return this.publicBaseUrl
      ? `${this.publicBaseUrl}${PUBLIC_MEDIA_ROUTE_PREFIX}/${normalizedKey}`
      : `${PUBLIC_MEDIA_ROUTE_PREFIX}/${normalizedKey}`;
  }

  async putImage(input: {
    key: string;
    buffer: Buffer;
    mimeType: AllowedImageMimeType;
  }): Promise<StoredMediaObject> {
    if (input.buffer.length === 0 || input.buffer.length > MAX_MEDIA_FILE_BYTES) {
      throw new BadRequestException("IMAGE_SIZE_INVALID");
    }
    const detected = detectImageMimeFromMagicBytes(input.buffer);
    if (!detected || detected !== input.mimeType) {
      throw new BadRequestException("IMAGE_CONTENT_MISMATCH");
    }

    const filePath = this.resolveSafePath(input.key);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, input.buffer);

    return {
      key: input.key,
      url: this.buildPublicUrl(input.key),
      mimeType: detected,
      sizeBytes: input.buffer.length,
    };
  }

  async readImage(key: string): Promise<ReadMediaObject | null> {
    const filePath = this.resolveSafePath(key);
    try {
      const buffer = await fs.readFile(filePath);
      const ext = path.extname(filePath).toLowerCase();
      const mimeType = EXT_TO_MIME[ext] ?? detectImageMimeFromMagicBytes(buffer);
      if (!mimeType) return null;
      return {
        buffer,
        mimeType,
        sizeBytes: buffer.length,
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
        return null;
      }
      throw error;
    }
  }

  async deleteImage(key: string): Promise<void> {
    const filePath = this.resolveSafePath(key);
    try {
      await fs.unlink(filePath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== "ENOENT") {
        throw error;
      }
    }
  }
}
