"use client";

import { type FormEvent, useState } from "react";
import { SwalVietSage } from "@/libs/swal";

import { HttpError } from "@/core/http/http-error";
import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import type { Hotel } from "@/features/admin/types/admin-contract";
import { HotelHeroMediaCard } from "@/features/channel-manager/components/hotel-hero-media-card";
import { useDirectBookingConfig } from "@/features/channel-manager/hooks/use-channel-manager";
import { LocationFields, type LocationValue } from "@/features/marketplace/components/location-fields";

type OwnerHotelDetailClientProps = {
  hotel: Readonly<Hotel>;
};

type FormState = {
  name: string;
  hotlinePhone: string;
  province: string;
  area: string;
};

function toApiErrorMessage(data: unknown): string {
  if (typeof data === "string" && data.trim()) return data;
  if (data && typeof data === "object") {
    const errObj = data as Record<string, unknown>;
    if (typeof errObj.detail === "string") return errObj.detail;
    if (typeof errObj.message === "string") return errObj.message;
  }
  return "Đã xảy ra lỗi không xác định.";
}

function locationFromHotel(hotel: Readonly<Hotel>): LocationValue {
  return {
    googleMapsUrl: hotel.googleMapsUrl ?? "",
    latitude: hotel.latitude !== null && hotel.latitude !== undefined ? String(hotel.latitude) : "",
    longitude: hotel.longitude !== null && hotel.longitude !== undefined ? String(hotel.longitude) : "",
    locationAccuracyMeters:
      hotel.locationAccuracyMeters !== null && hotel.locationAccuracyMeters !== undefined
        ? String(hotel.locationAccuracyMeters)
        : "",
    locationSource: hotel.locationSource ?? undefined,
  };
}

const inputClass =
  "h-12 w-full rounded-xl border border-[#dcd3c1] bg-[#f9f6f0] px-4 text-base font-semibold text-[#17201b] placeholder:text-[#8a958e] focus:bg-white focus:border-[#8c6d29] focus:outline-none focus:ring-4 focus:ring-[#8c6d29]/10 transition-all";

const labelClass = "block text-xs sm:text-sm font-semibold text-[#3d4942] mb-1.5";

export function OwnerHotelDetailClient({ hotel }: OwnerHotelDetailClientProps) {
  const [form, setForm] = useState<FormState>({
    name: hotel.name,
    hotlinePhone: hotel.hotlinePhone ?? "",
    province: hotel.province ?? "",
    area: hotel.area ?? "",
  });
  const [location, setLocation] = useState<LocationValue>(() => locationFromHotel(hotel));
  const [isSaving, setIsSaving] = useState(false);
  const [avatarLoadErrorSrc, setAvatarLoadErrorSrc] = useState<string | null>(null);
  const { data: bookingConfigData } = useDirectBookingConfig({
    hotelId: hotel.id,
    roleScope: "owner",
  });
  const hotelAvatarUrl =
    bookingConfigData?.config.thumbnailUrl?.trim() ||
    bookingConfigData?.config.galleryImages?.find((u) => typeof u === "string" && u.trim())?.trim() ||
    null;

  function handleReset() {
    setForm({
      name: hotel.name,
      hotlinePhone: hotel.hotlinePhone ?? "",
      province: hotel.province ?? "",
      area: hotel.area ?? "",
    });
    setLocation(locationFromHotel(hotel));
  }

  async function submitHotel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!form.name.trim()) {
      await SwalVietSage.fire({
        icon: "warning",
        title: "Kiểm tra thông tin",
        text: "Tên khách sạn là bắt buộc.",
        showConfirmButton: true,
        confirmButtonText: "OK",
      });
      return;
    }

    const confirmed = await SwalVietSage.fire({
      icon: "question",
      title: "Lưu thay đổi khách sạn?",
      text: `Cập nhật thông tin & Vị trí của ${form.name.trim()}.`,
      showCancelButton: true,
      confirmButtonText: "Đồng ý lưu",
      cancelButtonText: "Hủy",
    });

    if (!confirmed.isConfirmed) return;

    try {
      setIsSaving(true);
      void SwalVietSage.fire({
        title: "Đang lưu khách sạn",
        text: "Vui lòng chờ trong giây lát.",
        allowOutsideClick: false,
        allowEscapeKey: false,
        showConfirmButton: false,
        didOpen: () => SwalVietSage.showLoading(),
      });

      await requestInternalApiEnvelope<Hotel>(`/api/owner/hotels/${encodeURIComponent(hotel.id)}`, {
        method: "PATCH",
        body: {
          name: form.name.trim(),
          hotlinePhone: form.hotlinePhone.trim() || null,
          province: form.province.trim() || null,
          area: form.area.trim() || null,
          googleMapsUrl: location.googleMapsUrl.trim() || null,
          latitude: location.latitude ? Number(location.latitude) : null,
          longitude: location.longitude ? Number(location.longitude) : null,
          locationAccuracyMeters: location.locationAccuracyMeters ? Number(location.locationAccuracyMeters) : null,
          locationSource: location.locationSource ?? null,
        },
      });

      await SwalVietSage.fire({
        icon: "success",
        title: "Đã lưu thông tin & Vị trí khách sạn",
        timer: 1400,
        showConfirmButton: true,
        confirmButtonText: "OK",
      });
    } catch (error) {
      await SwalVietSage.fire({
        icon: "error",
        title: "Không thể lưu khách sạn",
        text: error instanceof HttpError ? toApiErrorMessage(error.data) : error instanceof Error ? error.message : "Vui lòng thử lại.",
        showConfirmButton: true,
        confirmButtonText: "OK",
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form onSubmit={submitHotel} className="space-y-6">
      {/* Top Banner & Header */}
      <div className="relative overflow-hidden rounded-2xl bg-white p-4 sm:p-6 text-slate-800 shadow-xs border border-emerald-900/10">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1">
            <div className="flex h-14 w-14 sm:h-16 sm:w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-amber-100/70 text-2xl font-black text-amber-900 shadow-xs border border-amber-300/60">
              {hotelAvatarUrl && avatarLoadErrorSrc !== hotelAvatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={hotelAvatarUrl}
                  alt={hotel.name}
                  onError={() => setAvatarLoadErrorSrc(hotelAvatarUrl)}
                  className="h-full w-full object-cover"
                />
              ) : (
                "🏨"
              )}
            </div>
            <div className="space-y-1 min-w-0 flex-1">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-0.5 text-xs font-bold text-emerald-800 border border-emerald-200/80 whitespace-nowrap">
                <span className="h-2 w-2 rounded-full bg-emerald-600 animate-pulse shrink-0" />
                Hồ sơ vận hành chính thức
              </div>
              <h1 className="text-xl sm:text-2xl lg:text-3xl font-extrabold text-[#1a1c1c] text-balance truncate" title={hotel.name}>
                {hotel.name}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 text-xs sm:text-sm font-bold text-slate-700 border border-slate-200 transition-all hover:bg-slate-200 active:scale-[0.98] whitespace-nowrap"
            >
              <span>🔄</span>
              <span>Hoàn tác thay đổi</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Operational Settings Card */}
      <div className="rounded-2xl border border-[#e5ddcd] bg-[#fffcf7] p-7 shadow-[0_4px_20px_rgba(23,32,27,0.04)] space-y-6">
        <div className="border-b border-[#eae3d5] pb-4">
          <h2 className="text-xl font-extrabold text-[#17201b]">Cấu hình vận hành khách sạn</h2>
          <p className="mt-1 text-sm font-medium text-[#5a6760]">
            Cập nhật tên và thông tin nhận diện của khách sạn. Trạng thái vận hành do quản trị nền tảng kiểm soát.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="hotel-name" className={labelClass}>Tên khách sạn</label>
            <input
              id="hotel-name"
              value={form.name}
              onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
              placeholder="Ví dụ: Khách sạn Grand Saigon"
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="hotel-hotline-phone" className={labelClass}>
              Số điện thoại lễ tân / hotline
            </label>
            <input
              id="hotel-hotline-phone"
              type="tel"
              maxLength={40}
              value={form.hotlinePhone}
              onChange={(event) =>
                setForm((current) => ({ ...current, hotlinePhone: event.target.value }))
              }
              placeholder="Ví dụ: 0912 345 678 hoặc 024 3823 4567"
              className={inputClass}
            />
            <p className="mt-1.5 text-xs text-[#5a6760] text-pretty">
              Hiển thị trên kênh đặt phòng VietSage Booking để khách liên hệ trực tiếp.
            </p>
          </div>
        </div>
      </div>

      {/* Location Settings Card */}
      <div className="rounded-2xl border border-[#e5ddcd] bg-[#fffcf7] p-7 shadow-[0_4px_20px_rgba(23,32,27,0.04)] space-y-6">
        <div className="border-b border-[#eae3d5] pb-4">
          <h2 className="text-xl font-semibold text-[#17201b] flex items-center gap-2">
            <span>📍</span> Vị trí khách sạn trên nền tảng
          </h2>
          <p className="mt-1 text-sm font-medium text-[#5a6760]">
            Cập nhật tọa độ GPS và liên kết Google Maps để đối tác & Khách đặt phòng dễ dàng tìm thấy.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="hotel-province" className={labelClass}>
              Tỉnh / Thành phố
            </label>
            <input
              id="hotel-province"
              maxLength={80}
              value={form.province}
              onChange={(event) =>
                setForm((current) => ({ ...current, province: event.target.value }))
              }
              placeholder="Ví dụ: Lào Cai, Hà Nội, TP. Hồ Chí Minh"
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="hotel-area" className={labelClass}>
              Địa điểm chi tiết
            </label>
            <input
              id="hotel-area"
              maxLength={120}
              value={form.area}
              onChange={(event) => setForm((current) => ({ ...current, area: event.target.value }))}
              placeholder="Ví dụ: 311 Đường Trần Phú, P. Văn Phú"
              className={inputClass}
            />
            <p className="mt-1.5 text-xs text-[#5a6760] text-pretty">
              Số nhà, tên đường, phường/xã hiển thị trên kênh đặt phòng.
            </p>
          </div>
        </div>

        <LocationFields value={location} onChange={setLocation} hideMapPreview />
      </div>

      {/* Hotel Hero Images (3 Representative Photos) */}
      <HotelHeroMediaCard hotelId={hotel.id} roleScope="owner" />

      {/* Submit Action Bar */}
      <div className="flex justify-end pt-2">
        <button
          type="submit"
          disabled={isSaving}
          className="flex h-13 min-w-[240px] items-center justify-center gap-2.5 rounded-xl bg-[var(--primary)] px-8 text-base font-semibold text-white shadow-sm transition-all hover:bg-[var(--primary-container)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSaving ? (
            <>
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
              <span>Đang lưu...</span>
            </>
          ) : (
            "💾 Lưu thay đổi khách sạn"
          )}
        </button>
      </div>
    </form>
  );
}

