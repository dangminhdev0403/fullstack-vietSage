"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Sparkles } from "lucide-react";
import { StorefrontHeader } from "@/features/direct-booking/components/storefront-header";
import { StorefrontFooter } from "@/features/direct-booking/components/storefront-footer";
import { SearchBar } from "@/features/direct-booking/components/search-bar";
import { HotelCard } from "@/features/direct-booking/components/hotel-card";
import { usePublicHotels } from "@/features/direct-booking/resources/direct-booking-resource";
import { useBookingStore } from "@/features/direct-booking/store/booking-store";

const CURATED_DESTINATIONS = [
  { name: "Hà Nội", subtitle: "Di sản & phố cổ", image: "/images/dest-hanoi.jpg" },
  { name: "Đà Nẵng", subtitle: "Biển xanh & nghỉ dưỡng", image: "/images/dest-danang.jpg" },
  { name: "Đà Lạt", subtitle: "Thông reo & sương sớm", image: "/images/dest-dalat.jpg" },
  { name: "Nha Trang", subtitle: "Vịnh biển nhiệt đới", image: "/images/dest-nhatrang.jpg" },
  { name: "Phú Quốc", subtitle: "Đảo ngọc hoàng hôn", image: "/images/dest-phuquoc.jpg" },
];

export default function HomePage() {
  const searchDraft = useBookingStore((state) => state.searchDraft);
  const setSearchDraft = useBookingStore((state) => state.setSearchDraft);
  const { data, isLoading } = usePublicHotels({ page: 1, limit: 6, sortBy: "rating_desc" });

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <StorefrontHeader />

      <main className="flex-1">
        {/* Hero Section */}
        <section className="relative overflow-hidden border-b border-outline-variant bg-on-surface text-white">
          <div className="absolute inset-0">
            <Image
              src="/images/hero-cover.jpg"
              alt="VietSage Booking Resort"
              fill
              priority
              className="object-cover opacity-55"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#1e1b18]/90 via-[#1e1b18]/45 to-[#1e1b18]/30" />
          </div>

          <div className="relative mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
            <div className="max-w-2xl space-y-5">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3.5 py-1 text-xs font-semibold text-primary-fixed backdrop-blur-sm whitespace-nowrap">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Đặt phòng trực tiếp từ hệ thống khách sạn</span>
              </span>
              <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-5xl text-balance leading-tight">
                Nghỉ dưỡng tinh tế, xác nhận tức thì
              </h1>
              <p className="text-base text-white/85 sm:text-lg text-pretty leading-relaxed">
                Khám phá bộ sưu tập khách sạn và khu nghỉ dưỡng tuyển chọn khắp Việt Nam. Giá phòng minh bạch theo từng đêm, không cần đặt cọc trực tuyến.
              </p>
              <div className="flex flex-wrap items-center gap-4 pt-1 text-xs sm:text-sm text-white/90">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <CheckCircle2 className="h-4 w-4 text-emerald-300" />
                  <span>Thanh toán tại quầy khi nhận phòng</span>
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <CheckCircle2 className="h-4 w-4 text-emerald-300" />
                  <span>Giữ phòng trực tiếp trên hệ thống lễ tân</span>
                </span>
              </div>
            </div>

            <div className="mt-10">
              <SearchBar cities={data?.cities ?? []} />
            </div>
          </div>
        </section>

        {/* Curated Destinations */}
        <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                Điểm đến nổi bật
              </p>
              <h2 className="mt-1 text-2xl font-bold text-on-surface text-balance">
                Hành trình khắp Việt Nam
              </h2>
            </div>
            <Link
              href="/hotels"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline whitespace-nowrap"
            >
              <span>Xem tất cả khách sạn</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {CURATED_DESTINATIONS.map((dest) => (
              <Link
                key={dest.name}
                href={`/hotels?city=${encodeURIComponent(dest.name)}`}
                onClick={() => setSearchDraft({ city: dest.name, keyword: "" })}
                className="group relative aspect-[4/5] overflow-hidden rounded-2xl border border-outline-variant bg-surface-container"
              >
                <Image
                  src={dest.image}
                  alt={dest.name}
                  fill
                  className="object-cover transition-transform duration-300 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#1e1b18]/85 via-transparent to-transparent" />
                <div className="absolute inset-x-0 bottom-0 p-4 text-white">
                  <p className="text-base font-bold text-balance">{dest.name}</p>
                  <p className="text-xs text-white/80">{dest.subtitle}</p>
                </div>
              </Link>
            ))}
          </div>
        </section>

        {/* Published Hotels Stream */}
        <section className="border-t border-outline-variant bg-surface-container-low/60 py-14">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                  Hệ thống đối tác VietSage
                </p>
                <h2 className="mt-1 text-2xl font-bold text-on-surface text-balance">
                  Khách sạn đang mở đặt phòng trực tuyến
                </h2>
              </div>
              <Link
                href="/hotels"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline whitespace-nowrap"
              >
                <span>Lọc theo điểm đến &amp; mức giá</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            {isLoading ? (
              <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                {[1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className="h-80 animate-pulse rounded-2xl border border-outline-variant bg-surface"
                  />
                ))}
              </div>
            ) : data && data.items.length > 0 ? (
              <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                {data.items.map((hotel) => (
                  <HotelCard
                    key={hotel.id}
                    hotel={hotel}
                    checkInDate={searchDraft.checkInDate}
                    checkOutDate={searchDraft.checkOutDate}
                    guests={searchDraft.guests}
                  />
                ))}
              </div>
            ) : (
              <div className="mt-8 rounded-2xl border border-outline-variant bg-surface p-10 text-center space-y-3">
                <p className="text-base font-semibold text-on-surface text-balance">
                  Hiện chưa có khách sạn nào mở bán trực tuyến
                </p>
                <p className="text-sm text-on-surface-variant text-pretty max-w-md mx-auto">
                  Vui lòng quay lại sau hoặc tra cứu mã đặt phòng hiện có của bạn.
                </p>
              </div>
            )}
          </div>
        </section>
      </main>

      <StorefrontFooter />
    </div>
  );
}
