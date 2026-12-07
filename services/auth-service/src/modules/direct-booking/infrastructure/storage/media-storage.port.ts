export const MEDIA_STORAGE_PORT = Symbol("MEDIA_STORAGE_PORT");

export type AllowedImageMimeType = "image/jpeg" | "image/png" | "image/webp";

export interface StoredMediaObject {
  key: string;
  url: string;
  mimeType: AllowedImageMimeType;
  sizeBytes: number;
}

export interface ReadMediaObject {
  buffer: Buffer;
  mimeType: AllowedImageMimeType;
  sizeBytes: number;
}

export interface MediaStoragePort {
  putImage(input: {
    key: string;
    buffer: Buffer;
    mimeType: AllowedImageMimeType;
  }): Promise<StoredMediaObject>;

  readImage(key: string): Promise<ReadMediaObject | null>;

  deleteImage(key: string): Promise<void>;
}
