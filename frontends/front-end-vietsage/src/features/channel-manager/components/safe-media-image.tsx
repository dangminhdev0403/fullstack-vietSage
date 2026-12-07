"use client";

import { useState } from "react";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";

interface SafeMediaImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  emptyLabel?: string;
  errorLabel?: string;
  iconName?: string;
}

export function SafeMediaImage({
  src,
  alt,
  className = "h-full w-full object-cover",
  emptyLabel = "Đang chờ cập nhật ảnh",
  errorLabel = "Không tải được ảnh",
  iconName = "image",
}: SafeMediaImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const trimmed = src?.trim() || "";
  const isError = Boolean(trimmed && failedSrc === trimmed);

  if (!trimmed || isError) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[#f4efe6] px-3 py-4 text-center text-[#7a6f5d]">
        <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#dfd5c4] bg-white/85 text-[#8c6d29] shadow-2xs">
          <VsIcon name={isError ? "broken_image" : iconName} className="text-xl" />
        </div>
        <span className="text-xs font-semibold text-pretty">
          {isError ? errorLabel : emptyLabel}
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
