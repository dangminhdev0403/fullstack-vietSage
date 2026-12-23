"use client";

import { type FormEvent, useState } from "react";
import { SwalVietSage } from "@/libs/swal";

import { HttpError } from "@/core/http/http-error";
import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import type { Hotel } from "@/features/admin/types/admin-contract";
import { useVietQrBanks } from "@/features/billing/hooks/use-vietqr-banks";
import { HotelHeroMediaCard } from "@/features/channel-manager/components/hotel-hero-media-card";
import {
  useDirectBookingConfig,
  useHotelPayoutBatches,
} from "@/features/channel-manager/hooks/use-channel-manager";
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
  const { updatePayoutAccount, isUpdatingPayoutAccount } = useHotelPayoutBatches({
    hotelId: hotel.id,
    roleScope: "owner",
    enabled: false,
  });
  const { banks, getBankShortName } = useVietQrBanks();

  const savedPayoutBankCode = bookingConfigData?.config.payoutBankCode ?? "";
  const savedPayoutAccountNumber = bookingConfigData?.config.payoutAccountNumber ?? "";
  const savedPayoutAccountName = bookingConfigData?.config.payoutAccountName ?? "";
  const [payoutDraft, setPayoutDraft] = useState<{
    bankCode: string;
    accountNumber: string;
    accountName: string;
  } | null>(null);

  const activePayout = payoutDraft ?? {
    bankCode: savedPayoutBankCode,
    accountNumber: savedPayoutAccountNumber,
    accountName: savedPayoutAccountName,
  };
  const isPayoutConfigured = Boolean(
    savedPayoutBankCode && savedPayoutAccountNumber && savedPayoutAccountName,
  );
  const hasPayoutDraftChanges =
    payoutDraft !== null &&
    (payoutDraft.bankCode.trim().toUpperCase() !== savedPayoutBankCode ||
      payoutDraft.accountNumber.trim() !== savedPayoutAccountNumber ||
      payoutDraft.accountName.trim().toUpperCase() !== savedPayoutAccountName);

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
    setPayoutDraft(null);
  }

  async function savePayoutAccountOnly() {
    const bankCode = activePayout.bankCode.trim().toUpperCase();
    const accountNumber = activePayout.accountNumber.trim();
    const accountName = activePayout.accountName.trim().toUpperCase();
    if (!bankCode || !accountNumber || accountName.length < 2) {
      await SwalVietSage.fire({
        icon: "warning",
        title: "Thiếu thông tin tài khoản",
        text: "Vui lòng chọn ngân hàng, nhập số tài khoản và tên chủ tài khoản.",
        showConfirmButton: true,
        confirmButtonText: "OK",
      });
      return;
    }
    try {
      await updatePayoutAccount({ bankCode, accountNumber, accountName });
      setPayoutDraft(null);
      await SwalVietSage.fire({
        icon: "success",
        title: "Đã lưu tài khoản nhận tiền",
        text: `Đã cập nhật ${getBankShortName(bankCode)} · ${accountNumber} để tạo mã VietQR khi tất toán.`,
        showConfirmButton: true,
        confirmButtonText: "OK",
      });
    } catch (error) {
      await SwalVietSage.fire({
        icon: "error",
        title: "Không thể lưu tài khoản nhận tiền",
        text:
          error instanceof HttpError
            ? toApiErrorMessage(error.data)
            : error instanceof Error
              ? error.message
              : "Vui lòng kiểm tra lại thông tin tài khoản.",
        showConfirmButton: true,
        confirmButtonText: "OK",
      });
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

      if (
        hasPayoutDraftChanges &&
        activePayout.bankCode.trim() &&
        activePayout.accountNumber.trim() &&
        activePayout.accountName.trim().length >= 2
      ) {
        await updatePayoutAccount({
          bankCode: activePayout.bankCode.trim().toUpperCase(),
          accountNumber: activePayout.accountNumber.trim(),
          accountName: activePayout.accountName.trim().toUpperCase(),
        });
        setPayoutDraft(null);
      }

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
              Hiển thị trên kênh đặt phòng trực tuyến để khách liên hệ trực tiếp.
            </p>
          </div>
        </div>
      </div>

      {/* Payout Bank Account Card (VietQR) */}
      <div className="rounded-2xl border border-[#e5ddcd] bg-[#fffcf7] p-7 shadow-[0_4px_20px_rgba(23,32,27,0.04)] space-y-6">
        <div className="flex flex-col gap-3 border-b border-[#eae3d5] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-extrabold text-[#17201b] text-balance">
                Tài khoản ngân hàng nhận tất toán
              </h2>
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${
                  isPayoutConfigured
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-amber-200 bg-amber-50 text-amber-800"
                }`}
              >
                {isPayoutConfigured ? "Sẵn sàng nhận VietQR" : "Chưa cấu hình"}
              </span>
            </div>
            <p className="mt-1 text-sm font-medium text-[#5a6760] text-pretty">
              Dùng để tạo mã VietQR tự động khi Quản trị nền tảng chi trả tiền đặt phòng cho khách sạn theo đợt.
            </p>
          </div>

          <button
            type="button"
            disabled={isUpdatingPayoutAccount}
            onClick={() => void savePayoutAccountOnly()}
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white shadow-xs shadow-emerald-600/20 transition hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <span>{isUpdatingPayoutAccount ? "Đang lưu..." : "Lưu tài khoản nhận tiền"}</span>
          </button>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <label htmlFor="hotel-payout-bank" className={labelClass}>
              Ngân hàng nhận tiền
            </label>
            <select
              id="hotel-payout-bank"
              value={activePayout.bankCode}
              onChange={(event) =>
                setPayoutDraft({
                  ...activePayout,
                  bankCode: event.target.value,
                })
              }
              className={inputClass}
            >
              <option value="">Chọn ngân hàng...</option>
              {banks.map((bank) => (
                <option key={bank.code} value={bank.code}>
                  {bank.shortName}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="hotel-payout-account-number" className={labelClass}>
              Số tài khoản
            </label>
            <input
              id="hotel-payout-account-number"
              type="text"
              maxLength={32}
              value={activePayout.accountNumber}
              onChange={(event) =>
                setPayoutDraft({
                  ...activePayout,
                  accountNumber: event.target.value,
                })
              }
              placeholder="Ví dụ: 190368686868"
              className={`${inputClass} font-mono`}
            />
          </div>

          <div>
            <label htmlFor="hotel-payout-account-name" className={labelClass}>
              Tên chủ tài khoản
            </label>
            <input
              id="hotel-payout-account-name"
              type="text"
              maxLength={120}
              value={activePayout.accountName}
              onChange={(event) =>
                setPayoutDraft({
                  ...activePayout,
                  accountName: event.target.value.toUpperCase(),
                })
              }
              placeholder="Ví dụ: CONG TY GRAND SAIGON"
              className={`${inputClass} uppercase`}
            />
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

      {/* Submit Action Bar (sticky so owner can save from any scroll position) */}
      <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e5ddcd] bg-[#fffcf7]/95 px-4 py-3 sm:px-6 shadow-[0_10px_30px_rgba(23,32,27,0.12)] backdrop-blur-md">
        <p className="text-xs sm:text-sm font-medium text-[#5a6760] text-pretty">
          Thay đổi thông tin cơ bản, tài khoản nhận tiền và vị trí sẽ được lưu cùng lúc.
        </p>
        <button
          type="submit"
          disabled={isSaving}
          className="ml-auto flex h-12 min-w-[220px] items-center justify-center gap-2.5 rounded-xl bg-emerald-600 px-6 text-base font-semibold text-white shadow-sm shadow-emerald-600/20 transition-all hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap cursor-pointer"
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

