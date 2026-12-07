"use client";

import { useState } from "react";
import { BedDouble, Building2, ImageOff } from "lucide-react";

interface SafeMediaImageProps {
  src?: string | null;
  alt: string;
  variant?: "hotel" | "room";
  className?: string;
  emptyLabel?: string;
  errorLabel?: string;
}

export function SafeMediaImage({
  src,
  alt,
  variant = "hotel",
  className = "h-full w-full object-cover",
  emptyLabel,
  errorLabel = "Không tải được ảnh",
}: SafeMediaImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const trimmed = src?.trim() || "";
  const isError = Boolean(trimmed && failedSrc === trimmed);

  if (!trimmed || isError) {
    const fallbackText =
      emptyLabel ??
      (variant === "room" ? "Đang chờ ảnh hạng phòng" : "Đang chờ ảnh khách sạn");

    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-surface-container px-4 py-4 text-center text-on-surface-variant">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-outline-variant bg-surface/90 text-primary shadow-2xs">
          {isError ? (
            <ImageOff className="h-5 w-5" />
          ) : variant === "room" ? (
            <BedDouble className="h-5 w-5" />
          ) : (
            <Building2 className="h-5 w-5" />
          )}
        </div>
        <span className="text-xs font-semibold text-pretty">
          {isError ? errorLabel : fallbackText}
        </span>
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={trimmed}
      alt={alt}
      onError={() => setFailedSrc(trimmed)}
      className={className}
    />
  );
}
