import { Suspense } from "react";
import { LookupClient } from "@/features/direct-booking/components/lookup-client";

export default function BookingLookupPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-background p-8 text-center text-sm text-on-surface-variant">
          Đang tải trang tra cứu đặt phòng...
        </div>
      }
    >
      <LookupClient />
    </Suspense>
  );
}
