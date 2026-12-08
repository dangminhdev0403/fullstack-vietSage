import { Suspense } from "react";
import { HotelDetailClient } from "@/features/direct-booking/components/hotel-detail-client";

export default async function BookingHotelDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-background p-8 text-center text-sm text-on-surface-variant">
          Đang tải thông tin khách sạn...
        </div>
      }
    >
      <HotelDetailClient slug={slug} />
    </Suspense>
  );
}
