import { Suspense } from "react";
import { ConfirmationClient } from "@/features/direct-booking/components/confirmation-client";

export default function BookingConfirmationPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-background p-8 text-center text-sm text-on-surface-variant">
          Đang tải phiếu xác nhận đặt phòng...
        </div>
      }
    >
      <ConfirmationClient />
    </Suspense>
  );
}
