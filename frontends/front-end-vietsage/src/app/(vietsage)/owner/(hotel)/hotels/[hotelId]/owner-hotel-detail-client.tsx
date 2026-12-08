"use client";

import { type FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { SwalVietSage } from "@/libs/swal";
import { setOperationalResetActive } from "@/features/request-realtime/operational-reset-silence";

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
  const router = useRouter();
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

  const [operationalResetCount, setOperationalResetCount] = useState<number>(() => {
    const bs =
      hotel.brandSettings && typeof hotel.brandSettings === "object"
        ? (hotel.brandSettings as Record<string, unknown>)
        : null;
    return typeof bs?.operationalResetCount === "number" ? bs.operationalResetCount : 0;
  });
  const [isResetting, setIsResetting] = useState(false);

  function handleReset() {
    setForm({
      name: hotel.name,
      hotlinePhone: hotel.hotlinePhone ?? "",
      province: hotel.province ?? "",
      area: hotel.area ?? "",
    });
    setLocation(locationFromHotel(hotel));
  }

  async function handleOperationalReset() {
    const confirmed = await SwalVietSage.fire({
      icon: "warning",
      title: "Khởi động lại dữ liệu vận hành?",
      html: `
        <div class="text-left text-sm space-y-2">
          <p>Hệ thống sẽ thực hiện các thao tác sau:</p>
          <ul class="list-disc pl-5 space-y-1 text-slate-700">
            <li><strong>Đưa toàn bộ tính toán về 0</strong>: xoá hoá đơn, folio, thanh toán, tiền cọc, công nợ, sổ doanh thu, sổ chi phí và phiếu/tồn đầu kỳ sổ xuất nhập kho.</li>
            <li><strong>Xoá dữ liệu lưu trú & đặt phòng</strong>: đặt phòng lẻ/đoàn, lượt lưu trú, phiên khách truy cập, tin nhắn, yêu cầu và công việc buồng phòng.</li>
            <li><strong>Xoá đơn hàng marketplace</strong>, giỏ hàng, voucher dịch vụ và đối soát liên kết.</li>
            <li><strong>Xoá lượt khai báo BCA/KBTT</strong>, nhật ký đồng bộ, sự kiện camera và sự cố khẩn cấp.</li>
            <li><strong>Đưa toàn bộ trạng thái phòng về Trống</strong> và gỡ khoá phòng tạm thời.</li>
            <li class="text-emerald-800 font-semibold"><strong>Bảo toàn toàn bộ cấu hình</strong>: kết nối BCA, kho phòng & mã QR, mapping BookingVietSage/kênh bán, danh mục hàng kho, trạm sinh trắc & camera đã ghép nối, nhân sự.</li>
          </ul>
          <p class="mt-3 font-semibold text-amber-800 bg-amber-50 p-2 rounded-lg border border-amber-200">
            ⚠️ Lưu ý: Thao tác này sẽ làm mới toàn bộ dữ liệu kiểm thử về trạng thái sạch ban đầu và không thể hoàn tác!
          </p>
        </div>
      `,
      showCancelButton: true,
      confirmButtonText: "Đồng ý khởi động lại",
      cancelButtonText: "Hủy bỏ",
      reverseButtons: false,
    });

    if (!confirmed.isConfirmed) return;

    try {
      setIsResetting(true);
      setOperationalResetActive(hotel.id, true);
      toast.dismiss();

      void SwalVietSage.fire({
        title: "Đang khởi động lại dữ liệu...",
        text: "Hệ thống đang xóa dữ liệu vận hành và đưa trạng thái phòng về TRỐNG.",
        allowOutsideClick: false,
        allowEscapeKey: false,
        showConfirmButton: false,
        didOpen: () => SwalVietSage.showLoading(),
      });

      const res = await requestInternalApiEnvelope<{
        hotelId: string;
        operationalResetCount: number;
        remainingResets: number;
        message: string;
      }>(`/api/owner/hotels/${encodeURIComponent(hotel.id)}/operational-reset`, {
        method: "POST",
      });

      const nextCount = res.data.operationalResetCount;
      setOperationalResetCount(nextCount);

      toast.dismiss();

      await SwalVietSage.fire({
        icon: "success",
        title: "Khởi động lại thành công",
        text: res.data.message || "Dữ liệu vận hành đã được làm mới về trạng thái ban đầu.",
        showConfirmButton: true,
        confirmButtonText: "OK",
      });

      router.refresh();
    } catch (error) {
      toast.dismiss();
      await SwalVietSage.fire({
        icon: "error",
        title: "Không thể khởi động lại",
        text:
          error instanceof HttpError
            ? toApiErrorMessage(error.data)
            : error instanceof Error
            ? error.message
            : "Vui lòng thử lại.",
        showConfirmButton: true,
        confirmButtonText: "OK",
      });
    } finally {
      setIsResetting(false);
      setOperationalResetActive(hotel.id, false);
      toast.dismiss();
    }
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

      {/* Operational Reset Card (Khởi động lại dữ liệu vận hành) */}
      <div className="rounded-2xl border border-amber-300/80 bg-gradient-to-br from-amber-50/80 to-orange-50/60 p-5 sm:p-7 shadow-sm space-y-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between border-b border-amber-200/80 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg sm:text-xl font-bold text-amber-950 flex items-center gap-2">
                <span>⚡</span> Khởi động lại dữ liệu vận hành
              </h2>
            </div>
            <p className="mt-1 text-sm text-amber-900/80 text-pretty">
              Làm mới toàn bộ dữ liệu kiểm thử về trạng thái sạch ban đầu để chuẩn bị đón khách hoặc nghiệm thu hệ thống.
            </p>
          </div>

          <button
            type="button"
            disabled={isResetting || isSaving}
            onClick={handleOperationalReset}
            className="shrink-0 inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-amber-600 px-5 text-sm font-bold text-white shadow-sm transition-all hover:bg-amber-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
          >
            {isResetting ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                <span>Đang xử lý...</span>
              </>
            ) : (
              <>
                <span>🔄</span>
                <span>Khởi động lại</span>
              </>
            )}
          </button>
        </div>

          <div className="grid gap-3 sm:grid-cols-2 text-xs sm:text-sm text-amber-950/80">
            <div className="flex items-start gap-2.5 rounded-xl bg-white/70 p-3 border border-amber-200/60">
              <span className="text-base">🗑️</span>
              <div>
                <p className="font-semibold text-slate-800">Đưa hoá đơn, Folio & Sổ sách về 0</p>
                <p className="text-xs text-slate-600 text-pretty">Xoá toàn bộ hoá đơn, folio, tiền cọc, công nợ, sổ doanh thu, sổ chi phí và phiếu/tồn đầu kỳ sổ xuất nhập kho.</p>
              </div>
            </div>
            <div className="flex items-start gap-2.5 rounded-xl bg-white/70 p-3 border border-amber-200/60">
              <span className="text-base">👥</span>
              <div>
                <p className="font-semibold text-slate-800">Xoá đặt phòng, lưu trú & yêu cầu</p>
                <p className="text-xs text-slate-600 text-pretty">Xoá sạch đặt phòng lẻ/đoàn, lượt lưu trú, phiên khách truy cập, buồng phòng và tin nhắn/yêu cầu phục vụ.</p>
              </div>
            </div>
            <div className="flex items-start gap-2.5 rounded-xl bg-white/70 p-3 border border-amber-200/60">
              <span className="text-base">🚪</span>
              <div>
                <p className="font-semibold text-slate-800">Đưa toàn bộ phòng về TRỐNG</p>
                <p className="text-xs text-slate-600 text-pretty">Chuyển toàn bộ phòng về sẵn sàng đón khách và gỡ các khoá phòng tạm thời.</p>
              </div>
            </div>
            <div className="flex items-start gap-2.5 rounded-xl bg-white/70 p-3 border border-amber-200/60">
              <span className="text-base">🛍️</span>
              <div>
                <p className="font-semibold text-slate-800">Xoá đơn Marketplace & Khai báo phát sinh</p>
                <p className="text-xs text-slate-600 text-pretty">Xoá đơn dịch vụ, giỏ hàng, voucher, lượt khai báo BCA/KBTT, sự kiện camera và sự cố khẩn cấp thử nghiệm.</p>
              </div>
            </div>
            <div className="flex items-start gap-2.5 rounded-xl bg-white/70 p-3 border border-amber-200/60">
              <span className="text-base">⚙️</span>
              <div>
                <p className="font-semibold text-slate-800">Bảo toàn kết nối, Mapping & Thiết bị</p>
                <p className="text-xs text-slate-600 text-pretty">Giữ nguyên cấu hình BCA, mapping BookingVietSage/kênh bán, danh mục hàng kho, trạm sinh trắc học và camera đã ghép nối.</p>
              </div>
            </div>
            <div className="flex items-start gap-2.5 rounded-xl bg-white/70 p-3 border border-amber-200/60">
              <span className="text-base">🛡️</span>
              <div>
                <p className="font-semibold text-slate-800">Bảo toàn kho phòng, QR & Nhân sự</p>
                <p className="text-xs text-slate-600 text-pretty">Giữ nguyên danh mục hạng phòng, phòng, mã QR Code, tài khoản và phân công nhân viên.</p>
              </div>
            </div>
          </div>
        </div>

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

