"use client";

import { useEffect } from "react";
import { RouteBoundaryState } from "@/app/(vietsage)/_components/route-boundary-state";
import { extractErrorMessage } from "@/libs/swal";

export default function OwnerRoomsError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[OWNER_ROOMS_ERROR_BOUNDARY]", {
      message: error?.message,
      digest: error?.digest,
      stack: error?.stack,
    });
  }, [error]);

  return (
    <RouteBoundaryState
      eyebrow="Sơ đồ phòng"
      title="Không thể tải sơ đồ phòng"
      message={extractErrorMessage(
        error,
        "Hệ thống dữ liệu phòng đang phản hồi chậm hoặc chưa sẵn sàng. Vui lòng thử tải lại trang.",
      )}
      tone="owner"
      action={{ label: "Thử tải lại", onClick: reset }}
    />
  );
}
