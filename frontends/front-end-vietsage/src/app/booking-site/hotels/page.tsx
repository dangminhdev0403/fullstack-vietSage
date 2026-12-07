import { Suspense } from "react";
import { HotelsCatalogClient } from "@/features/direct-booking/components/hotels-catalog-client";

export default function BookingHotelsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-background p-8 text-center text-sm text-on-surface-variant">
          Đang tải danh sách khách sạn...
        </div>
      }
    >
      <HotelsCatalogClient />
    </Suspense>
  );
}
