"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  BedDouble,
  Calendar,
  CheckCircle2,
  MapPin,
  Maximize2,
  Minus,
  Phone,
  Plus,
  ShieldCheck,
  Star,
  Trash2,
  Users,
  Waves,
  X,
} from "lucide-react";
import { paymentCopy as copy } from "../i18n/payment";
import { StorefrontHeader } from "./storefront-header";
import { StorefrontFooter } from "./storefront-footer";
import { SafeMediaImage } from "./safe-media-image";
import { ViDateInput } from "@/components/ui/vi-date-input";
import {
  useCreateDirectBooking,
  usePublicHotelDetail,
  usePublicQuote,
} from "../resources/direct-booking-resource";
import { useBookingStore } from "../store/booking-store";
import { guestBookingFormSchema } from "../schemas/direct-booking.schema";
import {
  calculateNights,
  canIssueVoucher,
  formatDateVi,
  formatHotelLocation,
  formatVnd,
  getTodayYmd,
} from "../utils/formatters";
import { downloadBookingInvoice, resolveBookingRoomItems } from "../utils/invoice-download";
import { extractErrorMessage, showErrorAlert, SwalVietSage } from "../utils/booking-swal";
import { DirectBookingApiError } from "../repositories/direct-booking-repository";
import type { PublicRoomTypeItem } from "../types/direct-booking-contract";
import { FormattedDescription } from "@/components/formatted-description";

interface HotelDetailClientProps {
  slug: string;
}

function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function getSelectableInventory(rt: PublicRoomTypeItem): number {
  if (rt.isSoldOut || rt.isBookable === false) {
    return 0;
  }
  return Math.max(0, rt.availableRooms ?? 0);
}

function addDaysToYmd(ymd: string, days: number): string {
  const base = ymd ? new Date(`${ymd}T00:00:00Z`) : new Date();
  if (Number.isNaN(base.getTime())) return ymd;
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export function HotelDetailClient({ slug }: HotelDetailClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchDraft = useBookingStore((state) => state.searchDraft);
  const setSearchDraft = useBookingStore((state) => state.setSearchDraft);
  const setLastConfirmation = useBookingStore((state) => state.setLastConfirmation);

  const [checkInDate, setCheckInDate] = useState(
    searchParams.get("checkInDate") || searchDraft.checkInDate,
  );
  const [checkOutDate, setCheckOutDate] = useState(
    searchParams.get("checkOutDate") || searchDraft.checkOutDate,
  );
  const guests = Number(searchParams.get("guests")) || searchDraft.guests || 2;
  const [roomQuantities, setRoomQuantities] = useState<Record<string, number>>({});
  const [roomImageIndexById, setRoomImageIndexById] = useState<Record<string, number>>({});
  const [isMobileSummaryExpanded, setIsMobileSummaryExpanded] = useState(false);
  const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);

  // Minimal guest booking form state: ONLY Name & Phone
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [websiteHoneypot, setWebsiteHoneypot] = useState("");
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [selectedDepositPercent, setSelectedDepositPercent] = useState<number | null>(null);

  const today = getTodayYmd();

  const { data, isLoading, error } = usePublicHotelDetail({
    slug,
    checkInDate,
    checkOutDate,
    guests,
  });

  const maxRooms = data?.maxRoomsPerBooking ?? 3;
  const roomTypes = useMemo(() => data?.roomTypes ?? [], [data?.roomTypes]);

  const { availableRoomTypes, unavailableRoomTypes } = useMemo(() => {
    const avail: PublicRoomTypeItem[] = [];
    const unavail: PublicRoomTypeItem[] = [];
    for (const rt of roomTypes) {
      if (getSelectableInventory(rt) > 0) {
        avail.push(rt);
      } else {
        unavail.push(rt);
      }
    }
    return { availableRoomTypes: avail, unavailableRoomTypes: unavail };
  }, [roomTypes]);

  // Clamp quantities strictly to live inventory and booking cap
  const clampedQuantities = useMemo(() => {
    const next: Record<string, number> = {};
    let runningTotal = 0;
    for (const rt of availableRoomTypes) {
      const requested = roomQuantities[rt.id] ?? 0;
      if (requested <= 0) continue;
      const stockLimit = getSelectableInventory(rt);
      const remainingQuota = Math.max(0, maxRooms - runningTotal);
      const validQty = Math.min(requested, stockLimit, remainingQuota);
      if (validQty > 0) {
        next[rt.id] = validQty;
        runningTotal += validQty;
      }
    }
    return next;
  }, [availableRoomTypes, roomQuantities, maxRooms]);

  const selectedItems = useMemo(
    () =>
      availableRoomTypes
        .filter((rt) => (clampedQuantities[rt.id] ?? 0) > 0)
        .map((rt) => ({
          roomType: rt,
          roomsCount: clampedQuantities[rt.id] ?? 0,
        })),
    [availableRoomTypes, clampedQuantities],
  );

  const totalSelectedRooms = useMemo(
    () => selectedItems.reduce((sum, item) => sum + item.roomsCount, 0),
    [selectedItems],
  );

  const totalSelectedCapacity = useMemo(
    () =>
      selectedItems.reduce(
        (sum, item) => sum + Math.max(1, item.roomType.maxOccupancy) * item.roomsCount,
        0,
      ),
    [selectedItems],
  );

  const depositOptions = useMemo(() => {
    const fromApi = data?.depositOptions;
    if (Array.isArray(fromApi) && fromApi.length > 0) return fromApi;
    if (data?.paymentMode !== "BANK_DEPOSIT") return [];
    const base = data?.depositPercent ?? 30;
    return base >= 100 ? [100] : [base, 100];
  }, [data?.depositOptions, data?.depositPercent, data?.paymentMode]);

  const activeDepositPercent = useMemo(() => {
    if (selectedDepositPercent !== null && depositOptions.includes(selectedDepositPercent)) {
      return selectedDepositPercent;
    }
    return depositOptions[0] ?? data?.depositPercent ?? 30;
  }, [selectedDepositPercent, depositOptions, data?.depositPercent]);

  const quoteInput = useMemo(() => {
    if (selectedItems.length === 0 || !checkInDate || !checkOutDate || checkOutDate <= checkInDate) {
      return null;
    }
    return {
      slug,
      items: selectedItems.map((item) => ({
        roomTypeId: item.roomType.id,
        roomsCount: item.roomsCount,
      })),
      checkInDate,
      checkOutDate,
      ...(data?.paymentMode === "BANK_DEPOSIT" ? { depositPercent: activeDepositPercent } : {}),
    };
  }, [slug, selectedItems, checkInDate, checkOutDate, data?.paymentMode, activeDepositPercent]);

  const quoteQuery = usePublicQuote(quoteInput);
  const createBookingMutation = useCreateDirectBooking();

  const nights = calculateNights(checkInDate, checkOutDate);

  const updateRoomQuantity = (rt: PublicRoomTypeItem, delta: number) => {
    const stockLimit = getSelectableInventory(rt);
    if (stockLimit <= 0 && delta > 0) return;

    setRoomQuantities((prev) => {
      const current = clampedQuantities[rt.id] ?? 0;
      const otherTotal = totalSelectedRooms - current;
      const maxAllowedForType = Math.min(stockLimit, Math.max(0, maxRooms - otherTotal));
      const nextVal = Math.max(0, Math.min(maxAllowedForType, current + delta));
      const nextMap = { ...prev };
      if (nextVal <= 0) {
        delete nextMap[rt.id];
      } else {
        nextMap[rt.id] = nextVal;
      }
      return nextMap;
    });
  };

  const openBookingModal = () => {
    if (selectedItems.length === 0) return;
    setFormErrors({});
    setIdempotencyKey(createIdempotencyKey());
    setIsBookingModalOpen(true);
  };

  const handleStayCheckInChange = (nextIn: string) => {
    setCheckInDate(nextIn);
    if (nextIn && checkOutDate <= nextIn) {
      const nextOut = addDaysToYmd(nextIn, 1);
      setCheckOutDate(nextOut);
      setSearchDraft({ checkInDate: nextIn, checkOutDate: nextOut });
    } else {
      setSearchDraft({ checkInDate: nextIn });
    }
  };

  const handleStayCheckOutChange = (nextOut: string) => {
    setCheckOutDate(nextOut);
    setSearchDraft({ checkOutDate: nextOut });
  };

  const handleQuickNights = (nightsCount: number) => {
    const baseIn = checkInDate || today;
    const nextOut = addDaysToYmd(baseIn, nightsCount);
    setCheckInDate(baseIn);
    setCheckOutDate(nextOut);
    setSearchDraft({ checkInDate: baseIn, checkOutDate: nextOut });
  };

  const fallbackTotalAmount = useMemo(() => {
    const nightCount = Math.max(1, nights);
    return selectedItems.reduce(
      (sum, item) =>
        sum + (item.roomType.nightlyPriceFrom ?? item.roomType.basePrice) * nightCount * item.roomsCount,
      0,
    );
  }, [selectedItems, nights]);

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    const quote = quoteQuery.data;
    if (selectedItems.length === 0 || !quote || cannotSubmit) return;

    const parsed = guestBookingFormSchema.safeParse({
      guestName,
      guestPhone,
    });

    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "form");
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setFormErrors(nextErrors);
      return;
    }

    setFormErrors({});
    try {
      const booking = await createBookingMutation.mutateAsync({
        slug,
        items: selectedItems.map((item) => ({
          roomTypeId: item.roomType.id,
          roomsCount: item.roomsCount,
        })),
        checkInDate,
        checkOutDate,
        guestName: parsed.data.guestName,
        guestPhone: parsed.data.guestPhone,
        guestCount: guests,
        idempotencyKey: idempotencyKey || createIdempotencyKey(),
        website: websiteHoneypot,
        ...(quote.paymentMode === "BANK_DEPOSIT" ? { depositPercent: quote.depositPercent } : {}),
        expectedPaymentMode: quote.paymentMode,
        expectedDepositAmount: quote.depositAmount,
        expectedTotalAmount: quote.totalAmount,
      });

      setLastConfirmation(booking);
      setIsBookingModalOpen(false);
      setRoomQuantities({});
      setIdempotencyKey("");

      const code = encodeURIComponent(booking.bookingCode);
      if (!canIssueVoucher(booking)) {
        router.push(`/booking/payment?code=${code}`);
        return;
      }

      const invoiceDownloaded = booking.paymentMode === "PAY_AT_HOTEL" && await downloadBookingInvoice(booking);
      const roomSummaryHtml = resolveBookingRoomItems(booking)
        .map((item) => `${item.roomsCount} × ${escapeHtml(item.roomTypeName)}`)
        .join(", ");

      await SwalVietSage.fire({
        icon: "success",
        title: "Đặt phòng thành công!",
        html: `
          <div style="text-align:left;font-size:14px;color:#343b36">
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px 16px;padding:12px 0;border-bottom:1px solid #e8e0d5">
              <p style="margin:0"><strong>Mã đặt phòng</strong><br><span style="color:#7d603a;font-weight:700">${escapeHtml(booking.bookingCode)}</span></p>
              <p style="margin:0"><strong>Tổng tiền</strong><br><span style="color:#1e603f;font-weight:700">${escapeHtml(formatVnd(booking.totalAmount))}</span></p>
              <p style="margin:0"><strong>Khách nhận phòng</strong><br>${escapeHtml(booking.guestName)}</p>
              <p style="margin:0"><strong>Lưu trú</strong><br>${escapeHtml(formatDateVi(booking.checkInDate))} → ${escapeHtml(formatDateVi(booking.checkOutDate))}</p>
            </div>
            <p style="margin:12px 0 6px"><strong>Phòng</strong> · ${roomSummaryHtml}</p>
            ${booking.confirmationTemplate.paymentTerms ? `<p style="white-space:pre-line">${escapeHtml(booking.confirmationTemplate.paymentTerms)}</p>` : ""}
            <p class="pt-1 text-xs text-[#524d45]">${
              invoiceDownloaded
                ? "Hóa đơn xác nhận đặt phòng đã được tự động tải về máy của bạn."
                : "Bạn có thể tải hóa đơn PDF ngay tại màn hình phiếu xác nhận."
            }</p>
          </div>
        `,
        showConfirmButton: true,
        confirmButtonText: "Xem phiếu xác nhận",
      });

      router.push(`/booking/confirmation?code=${code}`);
    } catch (err) {
      const result = await showErrorAlert(err, "Đặt phòng chưa thành công");
      if (
        result.isConfirmed &&
        err instanceof DirectBookingApiError &&
        err.code === "ACTIVE_PAYMENT_HOLD_EXISTS" &&
        err.bookingCode
      ) {
        router.push(`/booking/payment?code=${encodeURIComponent(err.bookingCode)}`);
      }
    }
  };

  if (isLoading && !data) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <StorefrontHeader />
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-6 lg:px-8 space-y-6">
          <div className="h-80 animate-pulse rounded-2xl bg-surface-container" />
          <div className="h-48 animate-pulse rounded-2xl bg-surface-container" />
        </main>
        <StorefrontFooter />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <StorefrontHeader />
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-4 py-16 text-center space-y-4">
          <h1 className="text-2xl font-bold text-on-surface text-balance">
            Không tìm thấy khách sạn
          </h1>
          <p className="text-sm text-on-surface-variant text-pretty">
            {extractErrorMessage(error, "Khách sạn này hiện chưa mở đặt phòng trực tuyến.")}
          </p>
          <Link
            href="/hotels"
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary whitespace-nowrap"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Quay lại danh sách khách sạn</span>
          </Link>
        </main>
        <StorefrontFooter />
      </div>
    );
  }

  const { hotel, confirmationTemplate } = data;
  const terms = quoteQuery.data ?? data;
  const isBankDeposit = terms.paymentMode === "BANK_DEPOSIT";
  const cannotSubmit = createBookingMutation.isPending || !quoteQuery.data || quoteQuery.isFetching ||
    Boolean(quoteQuery.error) || (isBankDeposit && !terms.paymentReady);
  const hotelGallery = Array.from(
    new Set(
      [hotel.thumbnailUrl, ...(hotel.galleryImages ?? [])]
        .map((item) => item?.trim())
        .filter((item): item is string => Boolean(item)),
    ),
  ).slice(0, 3);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <StorefrontHeader />

      <main
        className={`flex-1 mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-8 ${
          selectedItems.length > 0 ? "pb-28 lg:pb-8" : ""
        }`}
      >
        <Link
          href="/hotels"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline whitespace-nowrap"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Danh sách khách sạn</span>
        </Link>

        {/* Hotel Header & Gallery */}
        <section className="space-y-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-primary-container px-3 py-1 text-xs font-semibold text-on-primary-container whitespace-nowrap">
                  <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" />
                  <span>{hotel.starRating.toFixed(1)} sao</span>
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-tertiary-container px-3 py-1 text-xs font-semibold text-on-tertiary-container whitespace-nowrap">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>
                    {isBankDeposit
                      ? depositOptions.length > 1
                        ? `${copy.amount} ${depositOptions.join("% / ")}%`
                        : `${copy.amount} ${terms.depositPercent}%`
                      : "Thanh toán tại quầy khi nhận phòng"}
                  </span>
                </span>
              </div>

              <h1 className="text-2xl sm:text-4xl font-extrabold text-on-surface text-balance">
                {hotel.displayName}
              </h1>
              {formatHotelLocation(hotel.address, hotel.city) ? (
                <p className="flex items-center gap-1.5 text-sm text-on-surface-variant">
                  <MapPin className="h-4 w-4 text-primary shrink-0" />
                  <span>{formatHotelLocation(hotel.address, hotel.city)}</span>
                </p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {hotel.hotlinePhone ? (
                <div className="inline-flex items-center gap-2 rounded-xl border border-outline-variant bg-surface px-4 py-2.5 text-sm font-semibold text-on-surface whitespace-nowrap">
                  <Phone className="h-4 w-4 text-primary" />
                  <span>Lễ tân: {hotel.hotlinePhone}</span>
                </div>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  document
                    .getElementById("booking-room-selection")
                    ?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary shadow-sm hover:bg-primary/90 transition-colors cursor-pointer whitespace-nowrap"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>Đặt phòng ngay</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="relative aspect-[16/10] overflow-hidden rounded-2xl border border-outline-variant bg-surface-container md:col-span-8">
              <SafeMediaImage
                src={hotelGallery[0] ?? null}
                alt={hotel.displayName}
                variant="hotel"
                emptyLabel="Chưa có ảnh đại diện khách sạn"
              />
            </div>
            <div className="grid grid-cols-2 gap-3 md:col-span-4 md:grid-cols-1">
              {[1, 2].map((slotIdx) => (
                <div
                  key={slotIdx}
                  className="relative aspect-[16/10] overflow-hidden rounded-2xl border border-outline-variant bg-surface-container"
                >
                  <SafeMediaImage
                    src={hotelGallery[slotIdx] ?? null}
                    alt={`${hotel.displayName} ${slotIdx + 1}`}
                    variant="hotel"
                    emptyLabel={`Chưa có ảnh ${slotIdx + 1}`}
                  />
                </div>
              ))}
            </div>
          </div>

          {hotel.description ? (
            <p className="text-sm sm:text-base text-on-surface-variant text-pretty leading-relaxed max-w-4xl">
              {hotel.description}
            </p>
          ) : null}
        </section>

        {/* Multi-Room Selection + Live Quote */}
        <section
          id="booking-room-selection"
          className="grid grid-cols-1 gap-8 lg:grid-cols-12 scroll-mt-24"
        >
          <div className="lg:col-span-8 space-y-5">
            {/* Available Room Types List */}
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xl font-bold text-on-surface text-balance">
                  Danh sách hạng phòng ({roomTypes.length} hạng • {availableRoomTypes.length} còn phòng)
                </h2>
                <span className="text-xs font-medium text-on-surface-variant whitespace-nowrap">
                  Tối đa {maxRooms} phòng / đơn đặt
                </span>
              </div>

              {availableRoomTypes.length === 0 ? (
                <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-6 text-center space-y-2">
                  <p className="text-base font-bold text-rose-800 text-balance">
                    Tất cả hạng phòng đã hết trong khoảng ngày đã chọn
                  </p>
                  <p className="text-sm text-rose-700 text-pretty">
                    Quý khách vui lòng đổi ngày nhận hoặc trả phòng khác để xem phòng còn trống.
                  </p>
                </div>
              ) : null}

              {availableRoomTypes.map((rt) => {
                const qty = clampedQuantities[rt.id] ?? 0;
                const stockLimit = getSelectableInventory(rt);
                const canIncrement = qty < stockLimit && totalSelectedRooms < maxRooms;
                const roomImages = Array.isArray(rt.images) ? rt.images.filter(Boolean) : [];
                const activeImgIdx = Math.min(
                  roomImageIndexById[rt.id] ?? 0,
                  Math.max(0, roomImages.length - 1),
                );
                const roomImage = roomImages[activeImgIdx] ?? null;

                return (
                  <div
                    key={rt.id}
                    className={`rounded-2xl border bg-surface p-5 transition-all ${
                      qty > 0
                        ? "border-primary ring-2 ring-primary/20 shadow-sm"
                        : "border-outline-variant hover:border-primary/50"
                    }`}
                  >
                    <div className="grid grid-cols-1 gap-5 sm:grid-cols-12">
                      <div className="space-y-2 sm:col-span-4">
                        <div className="relative aspect-[16/10] overflow-hidden rounded-xl bg-surface-container">
                          <SafeMediaImage
                            src={roomImage}
                            alt={rt.name}
                            variant="room"
                            emptyLabel="Chưa có ảnh hạng phòng"
                          />
                        </div>
                        {roomImages.length > 1 && (
                          <div className="flex flex-wrap gap-1.5">
                            {roomImages.slice(0, 4).map((thumbUrl, idx) => (
                              <button
                                key={`${thumbUrl}-${idx}`}
                                type="button"
                                onClick={() =>
                                  setRoomImageIndexById((prev) => ({ ...prev, [rt.id]: idx }))
                                }
                                className={`h-10 w-14 overflow-hidden rounded-lg border transition cursor-pointer ${
                                  idx === activeImgIdx
                                    ? "border-primary ring-2 ring-primary/30"
                                    : "border-outline-variant opacity-80 hover:opacity-100"
                                }`}
                              >
                                <SafeMediaImage
                                  src={thumbUrl}
                                  alt={`${rt.name} ${idx + 1}`}
                                  variant="room"
                                />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col justify-between gap-4 sm:col-span-8">
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <h3 className="text-lg font-bold text-on-surface text-balance">
                              {rt.name}
                            </h3>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex items-center rounded-full bg-tertiary-container px-2.5 py-0.5 text-xs font-semibold text-on-tertiary-container whitespace-nowrap">
                                Còn {stockLimit} phòng trống
                              </span>
                              {qty > 0 ? (
                                <span className="inline-flex items-center rounded-full bg-primary-container px-2.5 py-0.5 text-xs font-semibold text-on-primary-container whitespace-nowrap">
                                  Đã chọn {qty}
                                </span>
                              ) : null}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-3 text-xs text-on-surface-variant">
                            <span className="inline-flex items-center gap-1 whitespace-nowrap">
                              <Users className="h-3.5 w-3.5 text-primary" />
                              Tối đa {rt.maxOccupancy} khách/phòng
                            </span>
                            {rt.areaSqm ? (
                              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                                <Maximize2 className="h-3.5 w-3.5 text-primary" />
                                {rt.areaSqm} m²
                              </span>
                            ) : null}
                            {rt.bedType ? (
                              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                                <BedDouble className="h-3.5 w-3.5 text-primary" />
                                {rt.bedCount ? `${rt.bedCount} × ` : ""}
                                {rt.bedType}
                              </span>
                            ) : null}
                            {rt.hasSeaView ? (
                              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                                <Waves className="h-3.5 w-3.5 text-primary" />
                                Hướng biển
                              </span>
                            ) : null}
                          </div>

                          {rt.description ? (
                            <FormattedDescription text={rt.description} />
                          ) : null}

                          {rt.amenities?.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {rt.amenities.slice(0, 5).map((item) => (
                                <span
                                  key={item}
                                  className="rounded-lg bg-surface-container px-2.5 py-1 text-xs font-medium text-on-surface-variant whitespace-nowrap"
                                >
                                  {item}
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-end justify-between gap-3 border-t border-outline-variant/60 pt-3">
                          <div>
                            <p className="text-xs text-on-surface-variant">Giá tham khảo mỗi đêm</p>
                            <p className="text-lg font-bold text-primary">
                              {formatVnd(rt.nightlyPriceFrom ?? rt.basePrice)}
                            </p>
                          </div>

                          <div className="flex flex-col items-end gap-1.5">
                            <div className="flex flex-wrap items-center justify-end gap-2">
                              <div className="inline-flex items-center gap-2 rounded-xl border border-outline-variant bg-surface-container-low p-1">
                                <button
                                  type="button"
                                  disabled={qty <= 0}
                                  onClick={() => updateRoomQuantity(rt, -1)}
                                  aria-label={`Giảm số lượng ${rt.name}`}
                                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg bg-surface text-on-surface hover:bg-surface-container disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors"
                                >
                                  <Minus className="h-4 w-4" />
                                </button>
                                <span
                                  aria-live="polite"
                                  className="min-w-8 text-center text-base font-bold text-on-surface"
                                >
                                  {qty}
                                </span>
                                <button
                                  type="button"
                                  disabled={!canIncrement}
                                  onClick={() => updateRoomQuantity(rt, 1)}
                                  aria-label={`Tăng số lượng ${rt.name}`}
                                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg bg-primary text-on-primary hover:bg-primary/90 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors"
                                >
                                  <Plus className="h-4 w-4" />
                                </button>
                              </div>

                              <button
                                type="button"
                                disabled={qty === 0 && totalSelectedRooms >= maxRooms}
                                onClick={() =>
                                  qty > 0
                                    ? updateRoomQuantity(rt, -qty)
                                    : updateRoomQuantity(rt, 1)
                                }
                                className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap ${
                                  qty > 0
                                    ? "border border-outline-variant bg-surface text-on-surface hover:bg-surface-container"
                                    : "bg-primary text-on-primary hover:bg-primary/90"
                                }`}
                              >
                                <CheckCircle2 className="h-4 w-4" />
                                <span>{qty > 0 ? "Bỏ chọn" : "Chọn phòng này"}</span>
                              </button>
                            </div>
                            {qty >= stockLimit ? (
                              <span className="text-xs font-medium text-amber-700 whitespace-nowrap">
                                Đã chọn hết tồn kho hạng này
                              </span>
                            ) : totalSelectedRooms >= maxRooms ? (
                              <span className="text-xs font-medium text-on-surface-variant whitespace-nowrap">
                                Đã đạt tối đa {maxRooms} phòng/đơn
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}

              {/* Sold-out / Unavailable Room Types (Always visible, non-interactive) */}
              {unavailableRoomTypes.length > 0 ? (
                <div className="space-y-3 pt-1">
                  {unavailableRoomTypes.map((rt) => {
                    const roomImage = rt.images?.[0] ?? null;
                    const statusText = rt.unavailableReason || "Hết phòng";
                    return (
                      <div
                        key={rt.id}
                        aria-disabled="true"
                        className="rounded-2xl border border-outline-variant bg-surface-container-low/70 p-5 opacity-70 select-none"
                      >
                        <div className="grid grid-cols-1 gap-5 sm:grid-cols-12">
                          <div className="relative aspect-[16/10] overflow-hidden rounded-xl bg-surface-container sm:col-span-4">
                            <SafeMediaImage
                              src={roomImage}
                              alt={rt.name}
                              variant="room"
                              emptyLabel="Chưa có ảnh hạng phòng"
                              className="h-full w-full object-cover grayscale-[45%]"
                            />
                          </div>

                          <div className="flex flex-col justify-between gap-3 sm:col-span-8">
                            <div className="space-y-2">
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <h3 className="text-lg font-bold text-on-surface text-balance">
                                  {rt.name}
                                </h3>
                                <span className="inline-flex items-center rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700 border border-rose-200 whitespace-nowrap">
                                  {statusText}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-3 text-xs text-on-surface-variant">
                                <span className="inline-flex items-center gap-1 whitespace-nowrap">
                                  <Users className="h-3.5 w-3.5 text-primary" />
                                  Tối đa {rt.maxOccupancy} khách/phòng
                                </span>
                                {rt.areaSqm ? (
                                  <span className="inline-flex items-center gap-1 whitespace-nowrap">
                                    <Maximize2 className="h-3.5 w-3.5 text-primary" />
                                    {rt.areaSqm} m²
                                  </span>
                                ) : null}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant/60 pt-3">
                              <div>
                                <p className="text-xs text-on-surface-variant">Giá tham khảo mỗi đêm</p>
                                <p className="text-base font-bold text-on-surface-variant">
                                  {formatVnd(rt.nightlyPriceFrom ?? rt.basePrice)}
                                </p>
                              </div>

                              <button
                                type="button"
                                disabled
                                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-outline-variant bg-surface-container px-4 py-2 text-sm font-semibold text-on-surface-variant opacity-70 cursor-not-allowed whitespace-nowrap"
                              >
                                Hết phòng
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>

            {/* Policies */}
            <div className="rounded-2xl border border-outline-variant bg-surface-container-low p-5 space-y-3">
              <h2 className="text-base font-bold text-on-surface text-balance">
                Chính sách lưu trú &amp; hủy phòng
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-sm text-on-surface-variant">
                {confirmationTemplate.checkInPolicy ? (
                  <div>
                    <p className="font-semibold text-on-surface">Giờ nhận phòng</p>
                    <p className="mt-0.5 text-pretty">{confirmationTemplate.checkInPolicy}</p>
                  </div>
                ) : null}
                {confirmationTemplate.checkOutPolicy ? (
                  <div>
                    <p className="font-semibold text-on-surface">Giờ trả phòng</p>
                    <p className="mt-0.5 text-pretty">{confirmationTemplate.checkOutPolicy}</p>
                  </div>
                ) : null}
              </div>
              {hotel.cancellationPolicy ? (
                <p className="text-sm text-on-surface-variant text-pretty">
                  {hotel.cancellationPolicy}
                </p>
              ) : null}
            </div>
          </div>

          {/* Live Quote Sticky Panel */}
          <aside className="lg:col-span-4">
            <div className="sticky top-24 rounded-2xl border border-outline-variant bg-surface p-6 shadow-sm space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                    Báo giá trực tiếp
                  </p>
                  <h2 className="mt-1 text-lg font-bold text-on-surface text-balance">
                    {selectedItems.length > 0
                      ? `Đã chọn ${totalSelectedRooms} phòng`
                      : "Chọn hạng phòng"}
                  </h2>
                  <p className="mt-1 text-sm text-on-surface-variant">
                    {formatDateVi(checkInDate)} → {formatDateVi(checkOutDate)} ({nights} đêm •{" "}
                    {totalSelectedRooms} phòng)
                  </p>
                </div>
                {selectedItems.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setRoomQuantities({});
                      setIsMobileSummaryExpanded(false);
                    }}
                    className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Xóa hết
                  </button>
                ) : null}
              </div>

              {selectedItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-outline-variant bg-surface-container-low p-4 text-sm text-on-surface-variant text-pretty">
                  Chọn số lượng từng hạng phòng bằng nút <strong>+ / −</strong> ở danh sách bên cạnh để xem báo giá tổng hợp và đặt phòng.
                </div>
              ) : quoteQuery.isLoading ? (
                <div className="space-y-2">
                  <div className="h-5 animate-pulse rounded bg-surface-container" />
                  <div className="h-5 animate-pulse rounded bg-surface-container" />
                  <div className="h-10 animate-pulse rounded-xl bg-surface-container" />
                </div>
              ) : quoteQuery.error ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 text-pretty">
                  {extractErrorMessage(quoteQuery.error)}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="divide-y divide-outline-variant/60 text-sm">
                    {selectedItems.map(({ roomType, roomsCount }) => {
                      const quotedItem = quoteQuery.data?.items?.find(
                        (q) => q.roomTypeId === roomType.id,
                      );
                      const subtotal =
                        quotedItem?.subtotalAmount ??
                        (roomType.nightlyPriceFrom ?? roomType.basePrice) * Math.max(1, nights) * roomsCount;
                      const stockLimit = getSelectableInventory(roomType);
                      const canIncrement = roomsCount < stockLimit && totalSelectedRooms < maxRooms;
                      return (
                        <div key={roomType.id} className="flex items-center justify-between gap-3 py-2.5">
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold text-on-surface truncate">
                              {roomType.name}
                            </p>
                            <div className="mt-1 flex items-center gap-2 text-xs text-on-surface-variant">
                              <span>{Math.max(1, nights)} đêm</span>
                              <span>•</span>
                              <div className="inline-flex items-center gap-1 rounded-lg border border-outline-variant bg-surface-container-low px-1 py-0.5">
                                <button
                                  type="button"
                                  onClick={() => updateRoomQuantity(roomType, -1)}
                                  aria-label={`Giảm ${roomType.name}`}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded text-on-surface hover:bg-surface cursor-pointer"
                                >
                                  <Minus className="h-3 w-3" />
                                </button>
                                <span className="min-w-5 text-center font-bold text-on-surface">
                                  {roomsCount}
                                </span>
                                <button
                                  type="button"
                                  disabled={!canIncrement}
                                  onClick={() => updateRoomQuantity(roomType, 1)}
                                  aria-label={`Tăng ${roomType.name}`}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded text-on-surface hover:bg-surface disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                                >
                                  <Plus className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-semibold text-on-surface whitespace-nowrap">
                              {formatVnd(subtotal)}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateRoomQuantity(roomType, -roomsCount)}
                              aria-label={`Bỏ chọn ${roomType.name}`}
                              className="rounded-lg p-1.5 text-on-surface-variant hover:bg-surface-container hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {guests > totalSelectedCapacity ? (
                    <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 text-pretty">
                      Lưu ý: Sức chứa tiêu chuẩn của các phòng đã chọn là {totalSelectedCapacity} khách (bạn đang chọn {guests} khách).
                    </p>
                  ) : null}

                  <div className="rounded-xl bg-primary-container/70 p-4 flex items-center justify-between">
                    <div>
                      <p className="text-xs font-semibold text-on-primary-container">
                        Tổng tiền đặt phòng
                      </p>
                    </div>
                    <span className="text-xl font-extrabold text-primary whitespace-nowrap">
                      {formatVnd(quoteQuery.data?.totalAmount ?? fallbackTotalAmount)}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={openBookingModal}
                    className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 text-base font-bold text-on-primary hover:bg-primary/90 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Đặt phòng ngay ({totalSelectedRooms} phòng)</span>
                  </button>
                </div>
              )}
            </div>
          </aside>
        </section>
      </main>

      {/* Mobile Sticky Multi-Room Summary Bar */}
      {selectedItems.length > 0 ? (
        <div className="no-print fixed inset-x-0 bottom-0 z-40 pb-[env(safe-area-inset-bottom)] border-t border-outline-variant bg-surface/95 backdrop-blur-md shadow-[0_-8px_24px_rgba(0,0,0,0.08)] lg:hidden">
          {isMobileSummaryExpanded ? (
            <div className="max-h-[min(40dvh,16rem)] overflow-y-auto border-b border-outline-variant bg-surface-container-low px-4 py-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase tracking-wider text-primary">
                  Phòng đã chọn ({totalSelectedRooms}/{maxRooms})
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setRoomQuantities({});
                    setIsMobileSummaryExpanded(false);
                  }}
                  className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer whitespace-nowrap"
                >
                  Xóa hết
                </button>
              </div>
              <div className="divide-y divide-outline-variant/60">
                {selectedItems.map(({ roomType, roomsCount }) => {
                  const stockLimit = getSelectableInventory(roomType);
                  const canIncrement = roomsCount < stockLimit && totalSelectedRooms < maxRooms;
                  return (
                    <div
                      key={roomType.id}
                      className="flex items-center justify-between gap-3 py-2 text-sm"
                    >
                      <span className="min-w-0 font-semibold text-on-surface [overflow-wrap:anywhere] flex-1">
                        {roomType.name}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="inline-flex items-center gap-1 rounded-lg border border-outline-variant bg-surface px-1 py-0.5">
                          <button
                            type="button"
                            onClick={() => updateRoomQuantity(roomType, -1)}
                            aria-label={`Giảm ${roomType.name}`}
                            className="inline-flex h-10 w-10 items-center justify-center rounded text-on-surface hover:bg-surface-container cursor-pointer"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="min-w-6 text-center text-sm font-bold text-on-surface">
                            {roomsCount}
                          </span>
                          <button
                            type="button"
                            disabled={!canIncrement}
                            onClick={() => updateRoomQuantity(roomType, 1)}
                            aria-label={`Tăng ${roomType.name}`}
                            className="inline-flex h-10 w-10 items-center justify-center rounded text-on-surface hover:bg-surface-container disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => updateRoomQuantity(roomType, -roomsCount)}
                          aria-label={`Bỏ chọn ${roomType.name}`}
                          className="rounded-lg p-1.5 text-on-surface-variant hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
            <button
              type="button"
              onClick={() => setIsMobileSummaryExpanded((prev) => !prev)}
              className="min-w-0 text-left cursor-pointer"
            >
              <p className="text-xs font-semibold text-on-surface-variant">
                {totalSelectedRooms} phòng ({selectedItems.length} loại) • {nights} đêm{" "}
                <span className="text-primary underline ml-1">
                  {isMobileSummaryExpanded ? "Thu gọn" : "Chi tiết"}
                </span>
              </p>
              <p className="text-lg font-extrabold text-primary truncate">
                {quoteQuery.isLoading
                  ? "Đang tính giá..."
                  : formatVnd(quoteQuery.data?.totalAmount ?? fallbackTotalAmount)}
              </p>
            </button>

            <button
              type="button"
              onClick={openBookingModal}
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-on-primary shadow-sm hover:bg-primary/90 cursor-pointer whitespace-nowrap"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>Đặt ngay ({totalSelectedRooms})</span>
            </button>
          </div>
        </div>
      ) : null}

      {/* Centered Horizontal Modal for Fast 2-Field Pay-At-Hotel Reservation */}
      {isBookingModalOpen && selectedItems.length > 0 ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/50 p-2 sm:p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="booking-modal-title"
        >
          <div className="w-full max-w-2xl max-h-[calc(100dvh-1rem)] overflow-y-auto overscroll-contain rounded-2xl border border-outline-variant bg-surface p-3 sm:p-6 shadow-2xl space-y-4 sm:space-y-6 [overflow-wrap:anywhere]">
            <div className="flex items-start justify-between gap-4 border-b border-outline-variant pb-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                  Xác nhận đặt phòng trực tiếp
                </p>
                <h2
                  id="booking-modal-title"
                  className="mt-1 text-xl font-bold text-on-surface text-balance"
                >
                  {hotel.displayName}
                </h2>
              </div>
              <button
                type="button"
                disabled={createBookingMutation.isPending}
                onClick={() => setIsBookingModalOpen(false)}
                aria-label="Đóng hộp thoại"
                className="rounded-xl p-2 text-on-surface-variant hover:bg-surface-container cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3 rounded-xl border border-outline-variant bg-surface-container-low p-3 sm:p-4 text-sm">
              <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                <div>
                  <label
                    htmlFor="modal-checkin-date"
                    className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant"
                  >
                    <Calendar className="h-3.5 w-3.5 text-primary" />
                    <span>Nhận phòng</span>
                  </label>
                  <ViDateInput
                    id="modal-checkin-date"
                    ariaLabel="Nhận phòng"
                    min={today}
                    value={checkInDate}
                    onChange={handleStayCheckInChange}
                    className="h-11 w-full rounded-xl border border-outline-variant bg-surface px-3 text-base text-on-surface focus-within:border-primary focus-within:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="modal-checkout-date"
                    className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant"
                  >
                    <Calendar className="h-3.5 w-3.5 text-primary" />
                    <span>Trả phòng</span>
                  </label>
                  <ViDateInput
                    id="modal-checkout-date"
                    ariaLabel="Trả phòng"
                    min={checkInDate || today}
                    value={checkOutDate}
                    onChange={handleStayCheckOutChange}
                    className="h-11 w-full rounded-xl border border-outline-variant bg-surface px-3 text-base text-on-surface focus-within:border-primary focus-within:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-on-surface-variant whitespace-nowrap">
                  Chọn nhanh:
                </span>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => handleQuickNights(n)}
                    className={`min-h-11 rounded-lg px-2 sm:px-3 py-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      nights === n
                        ? "bg-primary text-on-primary"
                        : "border border-outline-variant bg-surface text-on-surface hover:bg-surface-container"
                    }`}
                  >
                    {n} đêm
                  </button>
                ))}
              </div>

              <div className="divide-y divide-outline-variant/60 border-t border-outline-variant/60 pt-2">
                {selectedItems.map(({ roomType, roomsCount }) => {
                  const stockLimit = getSelectableInventory(roomType);
                  const canIncrement = roomsCount < stockLimit && totalSelectedRooms < maxRooms;
                  return (
                    <div
                      key={roomType.id}
                      className="flex items-center justify-between gap-3 py-2"
                    >
                      <span className="min-w-0 font-semibold text-on-surface [overflow-wrap:anywhere] flex-1">
                        {roomType.name}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="inline-flex items-center gap-1 rounded-lg border border-outline-variant bg-surface px-1 py-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              if (roomsCount <= 1 && selectedItems.length === 1) {
                                updateRoomQuantity(roomType, -1);
                                setIsBookingModalOpen(false);
                              } else {
                                updateRoomQuantity(roomType, -1);
                              }
                            }}
                            aria-label={`Giảm ${roomType.name}`}
                            className="inline-flex h-10 w-10 items-center justify-center rounded text-on-surface hover:bg-surface-container cursor-pointer"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="min-w-6 text-center font-bold text-on-surface">
                            {roomsCount}
                          </span>
                          <button
                            type="button"
                            disabled={!canIncrement}
                            onClick={() => updateRoomQuantity(roomType, 1)}
                            aria-label={`Tăng ${roomType.name}`}
                            className="inline-flex h-10 w-10 items-center justify-center rounded text-on-surface hover:bg-surface-container disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (selectedItems.length === 1) {
                              updateRoomQuantity(roomType, -roomsCount);
                              setIsBookingModalOpen(false);
                            } else {
                              updateRoomQuantity(roomType, -roomsCount);
                            }
                          }}
                          aria-label={`Bỏ chọn ${roomType.name}`}
                          className="rounded-lg p-1.5 text-on-surface-variant hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant/60 pt-3">
                <div>
                  <p className="text-xs text-on-surface-variant">
                    {nights} đêm • {totalSelectedRooms} phòng
                  </p>
                  {!isBankDeposit ? (
                    <p className="font-semibold text-tertiary">Thanh toán tại quầy khi nhận phòng</p>
                  ) : null}
                </div>
                <div className="text-right">
                  <p className="text-xs text-on-surface-variant">Tổng cộng dự kiến</p>
                  <p className="text-lg font-extrabold text-primary whitespace-nowrap">
                    {quoteQuery.isLoading
                      ? "Đang tính giá..."
                      : formatVnd(quoteQuery.data?.totalAmount ?? fallbackTotalAmount)}
                  </p>
                </div>
              </div>
            </div>

            {isBankDeposit && (
              <section className="space-y-3 border-b border-outline-variant pb-4 text-base">
                {!terms.paymentReady ? (
                  <p role="alert" className="text-error text-pretty">{copy.unavailable}</p>
                ) : (
                  <>
                    {depositOptions.length > 1 ? (
                      <div className="space-y-2">
                        <p className="text-sm font-semibold text-on-surface">
                          Chọn mức thanh toán trực tuyến
                        </p>
                        <div
                          role="radiogroup"
                          aria-label="Chọn mức thanh toán trực tuyến"
                          className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                        >
                          {depositOptions.map((pct) => {
                            const selected = activeDepositPercent === pct;
                            const totalForPreview = quoteQuery.data?.totalAmount ?? fallbackTotalAmount;
                            const previewAmount = Math.round((totalForPreview * pct) / 100);
                            return (
                              <button
                                key={pct}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                onClick={() => {
                                  setSelectedDepositPercent(pct);
                                  setIdempotencyKey(createIdempotencyKey());
                                }}
                                className={`flex min-h-11 flex-col items-start justify-between gap-1 rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                                  selected
                                    ? "border-primary bg-primary-container/50 text-on-surface ring-1 ring-primary"
                                    : "border-outline-variant bg-surface text-on-surface-variant hover:border-primary/50 hover:bg-surface-container-low"
                                }`}
                              >
                                <div className="flex w-full items-center justify-between gap-2">
                                  <span className="text-sm font-bold text-on-surface whitespace-nowrap">
                                    {pct === 100 ? "Thanh toán đủ 100%" : `Thanh toán trước ${pct}%`}
                                  </span>
                                  {pct === depositOptions[0] ? (
                                    <span className="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-semibold text-primary whitespace-nowrap">
                                      Mặc định
                                    </span>
                                  ) : null}
                                </div>
                                <span className="text-sm font-bold text-primary whitespace-nowrap">
                                  {formatVnd(previewAmount)}
                                </span>
                                <span className="text-xs text-on-surface-variant text-pretty">
                                  {pct === 100
                                    ? "Không cần thanh toán thêm tại quầy"
                                    : `Còn lại ${100 - pct}% thanh toán tại quầy`}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}

                    {quoteQuery.data && (
                      <div className="space-y-1.5 pt-1">
                        <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-primary">
                          <span>{copy.amount} ({quoteQuery.data.depositPercent}%)</span>
                          <span className="whitespace-nowrap">{formatVnd(quoteQuery.data.depositAmount)}</span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span>{copy.due}</span>
                          <span className="whitespace-nowrap">
                            {formatVnd(quoteQuery.data.totalAmount - quoteQuery.data.depositAmount)}
                          </span>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </section>
            )}
            {quoteQuery.error && <p role="alert" className="text-base text-error">{extractErrorMessage(quoteQuery.error)}</p>}

            <form onSubmit={handleConfirmBooking} className="space-y-4">
              {/* Honeypot field */}
              <input
                type="text"
                name="website"
                tabIndex={-1}
                autoComplete="off"
                value={websiteHoneypot}
                onChange={(e) => setWebsiteHoneypot(e.target.value)}
                className="hidden"
                aria-hidden="true"
              />

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="booking-guest-name"
                    className="mb-1.5 block text-sm font-semibold text-on-surface-variant"
                  >
                    Họ và tên khách nhận phòng *
                  </label>
                  <input
                    id="booking-guest-name"
                    type="text"
                    required
                    autoComplete="name"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="VD: Nguyễn Minh Anh"
                    className="h-11 w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 text-base text-on-surface focus:border-primary focus:outline-none"
                  />
                  {formErrors.guestName ? (
                    <p className="mt-1 text-xs text-rose-600">{formErrors.guestName}</p>
                  ) : null}
                </div>

                <div>
                  <label
                    htmlFor="booking-guest-phone"
                    className="mb-1.5 block text-sm font-semibold text-on-surface-variant"
                  >
                    Số điện thoại liên hệ *
                  </label>
                  <input
                    id="booking-guest-phone"
                    type="tel"
                    required
                    autoComplete="tel"
                    value={guestPhone}
                    onChange={(e) => setGuestPhone(e.target.value)}
                    placeholder="VD: 0901234567"
                    className="h-11 w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 text-base text-on-surface focus:border-primary focus:outline-none"
                  />
                  {formErrors.guestPhone ? (
                    <p className="mt-1 text-xs text-rose-600">{formErrors.guestPhone}</p>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-col-reverse gap-2 border-t border-outline-variant pt-4 sm:flex-row sm:justify-end sm:gap-3">
                <button
                  type="button"
                  disabled={createBookingMutation.isPending}
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setIsBookingModalOpen(false);
                  }}
                  className="min-h-11 rounded-xl border border-outline-variant bg-surface px-5 py-2.5 text-base font-semibold text-on-surface hover:bg-surface-container cursor-pointer whitespace-nowrap"
                >
                  Quay lại
                </button>
                <button
                  type="submit"
                  disabled={cannotSubmit}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-3 sm:px-6 py-2.5 text-base font-bold text-on-primary hover:bg-primary/90 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <span>
                    {createBookingMutation.isPending
                      ? "Đang giữ phòng..."
                      : isBankDeposit ? copy.continue : "Hoàn tất đặt phòng"}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      <StorefrontFooter />
    </div>
  );
}
