"use client";

import Link from "next/link";
import { MapPin, Star, BedDouble, ArrowRight } from "lucide-react";
import type { PublicHotelSummary } from "../types/direct-booking-contract";
import { formatHotelLocation, formatVnd } from "../utils/formatters";
import { SafeMediaImage } from "./safe-media-image";

interface HotelCardProps {
  hotel: PublicHotelSummary;
  checkInDate?: string;
  checkOutDate?: string;
  guests?: number;
}

export function HotelCard({ hotel, checkInDate, checkOutDate, guests }: HotelCardProps) {
  const query = new URLSearchParams();
  if (checkInDate) query.set("checkInDate", checkInDate);
  if (checkOutDate) query.set("checkOutDate", checkOutDate);
  if (guests) query.set("guests", String(guests));
  const qs = query.toString();
  const href = `/hotels/${encodeURIComponent(hotel.slug)}${qs ? `?${qs}` : ""}`;
  const coverSrc = hotel.thumbnailUrl || hotel.galleryImages?.[0] || null;

  return (
    <Link
      href={href}
      className="group flex flex-col overflow-hidden rounded-2xl border border-outline-variant bg-surface shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md"
    >
      <div className="relative aspect-[16/10] w-full overflow-hidden bg-surface-container">
        <SafeMediaImage
          src={coverSrc}
          alt={hotel.displayName}
          variant="hotel"
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
        <div className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-surface/95 px-2.5 py-1 text-xs font-semibold text-on-surface shadow-sm whitespace-nowrap">
          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
          <span>{hotel.starRating.toFixed(1)}</span>
        </div>
        <div className="absolute right-3 top-3 inline-flex items-center rounded-full bg-tertiary-container px-2.5 py-1 text-xs font-semibold text-on-tertiary-container whitespace-nowrap">
          Xem chính sách thanh toán
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-between p-5 space-y-4">
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-primary">
            <MapPin className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              {formatHotelLocation(hotel.address, hotel.city) || "Đang cập nhật địa điểm"}
            </span>
          </div>
          <h3 className="text-lg font-bold text-on-surface text-balance leading-snug group-hover:text-primary transition-colors">
            {hotel.displayName}
          </h3>
          <p className="text-sm text-on-surface-variant text-pretty line-clamp-2">
            {hotel.description || hotel.address}
          </p>
        </div>

        <div className="flex items-end justify-between gap-3 border-t border-outline-variant/60 pt-3.5">
          <div>
            <p className="text-xs text-on-surface-variant">Giá mỗi đêm từ</p>
            <p className="text-lg font-bold text-primary">
              {formatVnd(hotel.minNightlyRate)}
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-xs font-semibold text-on-surface whitespace-nowrap">
            {hotel.listedRoomTypesCount ? (
              <span className="inline-flex items-center gap-1 rounded-lg bg-surface-container px-2.5 py-1.5 text-xs font-medium text-on-surface-variant whitespace-nowrap">
                <BedDouble className="h-3.5 w-3.5" />
                {hotel.listedRoomTypesCount} hạng phòng
              </span>
            ) : null}
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-primary-container text-on-primary-container group-hover:bg-primary group-hover:text-on-primary transition-colors">
              <ArrowRight className="h-4 w-4" />
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}
