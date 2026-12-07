"use client";

import Image from "next/image";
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
  Phone,
  ShieldCheck,
  Star,
  Users,
  Waves,
  X,
} from "lucide-react";
import { StorefrontHeader } from "./storefront-header";
import { StorefrontFooter } from "./storefront-footer";
import {
  useCreateDirectBooking,
  usePublicHotelDetail,
  usePublicQuote,
} from "../resources/direct-booking-resource";
import { useBookingStore } from "../store/booking-store";
import { guestBookingFormSchema } from "../schemas/direct-booking.schema";
import { calculateNights, formatDateVi, formatVnd, getTodayYmd } from "../utils/formatters";
import { extractErrorMessage, showErrorAlert } from "@/libs/swal";
import type { PublicRoomTypeItem } from "../types/direct-booking-contract";

interface HotelDetailClientProps {
  slug: string;
}

function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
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
  const [guests, setGuests] = useState(
    Number(searchParams.get("guests")) || searchDraft.guests || 2,
  );
  const [roomsCount, setRoomsCount] = useState(1);
  const [selectedRoomType, setSelectedRoomType] = useState<PublicRoomTypeItem | null>(null);
  const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);

  // Guest booking form state
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [websiteHoneypot, setWebsiteHoneypot] = useState("");
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [idempotencyKey, setIdempotencyKey] = useState("");

  const today = getTodayYmd();

  const { data, isLoading, error } = usePublicHotelDetail({
    slug,
    checkInDate,
    checkOutDate,
    guests,
  });

  const activeRoomType = selectedRoomType ?? data?.roomTypes?.[0] ?? null;

  const quoteInput = useMemo(() => {
    if (!activeRoomType || !checkInDate || !checkOutDate || checkOutDate <= checkInDate) {
      return null;
    }
    return {
      slug,
      roomTypeId: activeRoomType.id,
      checkInDate,
      checkOutDate,
      roomsCount,
    };
  }, [slug, activeRoomType, checkInDate, checkOutDate, roomsCount]);

  const quoteQuery = usePublicQuote(quoteInput);
  const createBookingMutation = useCreateDirectBooking();

  const nights = calculateNights(checkInDate, checkOutDate);
  const maxRooms = data?.maxRoomsPerBooking ?? 3;

  const openBookingModal = (roomType: PublicRoomTypeItem) => {
    setSelectedRoomType(roomType);
    setFormErrors({});
    setIdempotencyKey(createIdempotencyKey());
    setIsBookingModalOpen(true);
  };

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoomType) return;

    const parsed = guestBookingFormSchema.safeParse({
      guestName,
      guestPhone,
      guestEmail,
      guestCount: guests,
      notes: notes || undefined,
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
        roomTypeId: activeRoomType.id,
        checkInDate,
        checkOutDate,
        roomsCount,
        guestName: parsed.data.guestName,
        guestPhone: parsed.data.guestPhone,
        guestEmail: parsed.data.guestEmail,
        guestCount: parsed.data.guestCount,
        notes: parsed.data.notes,
        idempotencyKey: idempotencyKey || createIdempotencyKey(),
        website: websiteHoneypot,
      });

      setLastConfirmation(booking);
      setIsBookingModalOpen(false);
      const tokenParam = booking.lookupToken
        ? `&token=${encodeURIComponent(booking.lookupToken)}`
        : "";
      router.push(
        `/booking/confirmation?code=${encodeURIComponent(booking.bookingCode)}${tokenParam}`,
      );
    } catch (err) {
      await showErrorAlert(err, "Đặt phòng chưa thành công");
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

  const { hotel, roomTypes, confirmationTemplate } = data;
  const gallery = [
    ...(hotel.thumbnailUrl ? [hotel.thumbnailUrl] : []),
    ...(hotel.galleryImages ?? []),
  ].filter(Boolean);
  const heroImage = gallery[0] || "/images/hero-cover.jpg";

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <StorefrontHeader />

      <main className="flex-1 mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-8">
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
                  <span>Thanh toán tại quầy khi nhận phòng</span>
                </span>
              </div>
              <h1 className="text-2xl sm:text-4xl font-extrabold text-on-surface text-balance">
                {hotel.displayName}
              </h1>
              <p className="flex items-center gap-1.5 text-sm text-on-surface-variant">
                <MapPin className="h-4 w-4 text-primary shrink-0" />
                <span>
                  {hotel.address}, {hotel.city}
                </span>
              </p>
            </div>

            {hotel.hotlinePhone ? (
              <div className="inline-flex items-center gap-2 rounded-xl border border-outline-variant bg-surface px-4 py-2.5 text-sm font-semibold text-on-surface whitespace-nowrap">
                <Phone className="h-4 w-4 text-primary" />
                <span>Lễ tân: {hotel.hotlinePhone}</span>
              </div>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="relative aspect-[16/10] overflow-hidden rounded-2xl border border-outline-variant bg-surface-container md:col-span-8">
              <Image src={heroImage} alt={hotel.displayName} fill className="object-cover" />
            </div>
            <div className="grid grid-cols-2 gap-3 md:col-span-4 md:grid-cols-1">
              {(gallery.slice(1, 3).length > 0
                ? gallery.slice(1, 3)
                : ["/images/dest-danang.jpg", "/images/dest-phuquoc.jpg"]
              ).map((img, idx) => (
                <div
                  key={`${img}-${idx}`}
                  className="relative aspect-[16/10] overflow-hidden rounded-2xl border border-outline-variant bg-surface-container"
                >
                  <Image
                    src={img}
                    alt={`${hotel.displayName} ${idx + 2}`}
                    fill
                    className="object-cover"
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

        {/* Date & Room Count Bar + Live Quote */}
        <section className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="lg:col-span-8 space-y-5">
            <div className="rounded-2xl border border-outline-variant bg-surface p-5 space-y-4">
              <h2 className="text-base font-bold text-on-surface text-balance">
                Chọn ngày lưu trú &amp; số lượng phòng
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant">
                    <Calendar className="h-3.5 w-3.5 text-primary" />
                    <span>Nhận phòng</span>
                  </label>
                  <input
                    type="date"
                    min={today}
                    value={checkInDate}
                    onChange={(e) => {
                      const nextIn = e.target.value;
                      setCheckInDate(nextIn);
                      if (nextIn && checkOutDate <= nextIn) {
                        const d = new Date(`${nextIn}T00:00:00Z`);
                        d.setUTCDate(d.getUTCDate() + 1);
                        const nextOut = d.toISOString().slice(0, 10);
                        setCheckOutDate(nextOut);
                        setSearchDraft({ checkInDate: nextIn, checkOutDate: nextOut });
                      } else {
                        setSearchDraft({ checkInDate: nextIn });
                      }
                    }}
                    className="h-11 w-full rounded-xl border border-outline-variant bg-surface-container-low px-3 text-sm text-on-surface focus:border-primary focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant">
                    <Calendar className="h-3.5 w-3.5 text-primary" />
                    <span>Trả phòng</span>
                  </label>
                  <input
                    type="date"
                    min={checkInDate || today}
                    value={checkOutDate}
                    onChange={(e) => {
                      setCheckOutDate(e.target.value);
                      setSearchDraft({ checkOutDate: e.target.value });
                    }}
                    className="h-11 w-full rounded-xl border border-outline-variant bg-surface-container-low px-3 text-sm text-on-surface focus:border-primary focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant">
                    <BedDouble className="h-3.5 w-3.5 text-primary" />
                    <span>Số phòng</span>
                  </label>
                  <select
                    value={roomsCount}
                    onChange={(e) => setRoomsCount(Number(e.target.value))}
                    className="h-11 w-full rounded-xl border border-outline-variant bg-surface-container-low px-3 text-sm text-on-surface focus:border-primary focus:outline-none"
                  >
                    {Array.from({ length: maxRooms }, (_, idx) => idx + 1).map((n) => (
                      <option key={n} value={n}>
                        {n} phòng
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant">
                    <Users className="h-3.5 w-3.5 text-primary" />
                    <span>Số khách</span>
                  </label>
                  <select
                    value={guests}
                    onChange={(e) => {
                      const nextG = Number(e.target.value);
                      setGuests(nextG);
                      setSearchDraft({ guests: nextG });
                    }}
                    className="h-11 w-full rounded-xl border border-outline-variant bg-surface-container-low px-3 text-sm text-on-surface focus:border-primary focus:outline-none"
                  >
                    {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                      <option key={n} value={n}>
                        {n} khách
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Room Types List */}
            <div className="space-y-4">
              <h2 className="text-xl font-bold text-on-surface text-balance">
                Danh sách hạng phòng ({roomTypes.length})
              </h2>

              {roomTypes.map((rt) => {
                const isSelected = activeRoomType?.id === rt.id;
                const roomImage = rt.images?.[0] || heroImage;
                return (
                  <div
                    key={rt.id}
                    onClick={() => setSelectedRoomType(rt)}
                    className={`rounded-2xl border bg-surface p-5 transition-all cursor-pointer ${
                      isSelected
                        ? "border-primary ring-2 ring-primary/20 shadow-sm"
                        : "border-outline-variant hover:border-primary/50"
                    }`}
                  >
                    <div className="grid grid-cols-1 gap-5 sm:grid-cols-12">
                      <div className="relative aspect-[16/10] overflow-hidden rounded-xl bg-surface-container sm:col-span-4">
                        <Image src={roomImage} alt={rt.name} fill className="object-cover" />
                      </div>

                      <div className="flex flex-col justify-between gap-4 sm:col-span-8">
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <h3 className="text-lg font-bold text-on-surface text-balance">
                              {rt.name}
                            </h3>
                            {rt.availableRooms !== undefined && rt.availableRooms !== null ? (
                              <span
                                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${
                                  rt.availableRooms >= roomsCount
                                    ? "bg-tertiary-container text-on-tertiary-container"
                                    : "bg-rose-50 text-rose-700"
                                }`}
                              >
                                {rt.availableRooms >= roomsCount
                                  ? `Còn ${rt.availableRooms} phòng trống`
                                  : "Không đủ phòng"}
                              </span>
                            ) : null}
                          </div>

                          <div className="flex flex-wrap items-center gap-3 text-xs text-on-surface-variant">
                            <span className="inline-flex items-center gap-1 whitespace-nowrap">
                              <Users className="h-3.5 w-3.5 text-primary" />
                              Tối đa {rt.maxOccupancy} khách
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
                            <p className="text-sm text-on-surface-variant text-pretty line-clamp-2">
                              {rt.description}
                            </p>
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

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openBookingModal(rt);
                            }}
                            className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary hover:bg-primary/90 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <span>Đặt phòng ngay</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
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
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                  Báo giá trực tiếp
                </p>
                <h2 className="mt-1 text-lg font-bold text-on-surface text-balance">
                  {activeRoomType ? activeRoomType.name : "Chọn hạng phòng"}
                </h2>
                <p className="mt-1 text-xs text-on-surface-variant">
                  {formatDateVi(checkInDate)} → {formatDateVi(checkOutDate)} ({nights} đêm •{" "}
                  {roomsCount} phòng)
                </p>
              </div>

              {quoteQuery.isLoading ? (
                <div className="space-y-2">
                  <div className="h-5 animate-pulse rounded bg-surface-container" />
                  <div className="h-5 animate-pulse rounded bg-surface-container" />
                  <div className="h-10 animate-pulse rounded-xl bg-surface-container" />
                </div>
              ) : quoteQuery.error ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 text-pretty">
                  {extractErrorMessage(quoteQuery.error)}
                </div>
              ) : quoteQuery.data ? (
                <div className="space-y-4">
                  <div className="divide-y divide-outline-variant/60 text-sm">
                    {quoteQuery.data.nightlyBreakdown.map((night) => (
                      <div key={night.date} className="flex justify-between py-2">
                        <span className="text-on-surface-variant">
                          {formatDateVi(night.date)} ({night.roomsCount} phòng)
                        </span>
                        <span className="font-semibold text-on-surface">
                          {formatVnd(night.lineTotal)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="rounded-xl bg-primary-container/70 p-4 flex items-center justify-between">
                    <div>
                      <p className="text-xs font-semibold text-on-primary-container">
                        Tổng thanh toán tại quầy
                      </p>
                      <p className="text-xs text-on-surface-variant">Không thu tiền trước</p>
                    </div>
                    <span className="text-xl font-extrabold text-primary">
                      {formatVnd(quoteQuery.data.totalAmount)}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => activeRoomType && openBookingModal(activeRoomType)}
                    className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-bold text-on-primary hover:bg-primary/90 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Tiếp tục đặt phòng</span>
                  </button>
                </div>
              ) : (
                <p className="text-sm text-on-surface-variant text-pretty">
                  Vui lòng chọn ngày nhận phòng và trả phòng hợp lệ để xem báo giá từng đêm.
                </p>
              )}
            </div>
          </aside>
        </section>
      </main>

      {/* Centered Horizontal Modal for 1-Step Pay-At-Hotel Reservation */}
      {isBookingModalOpen && activeRoomType ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="booking-modal-title"
        >
          <div className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl border border-outline-variant bg-surface p-6 sm:p-8 shadow-2xl space-y-6">
            <div className="flex items-start justify-between gap-4 border-b border-outline-variant pb-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                  Xác nhận đặt phòng trực tiếp
                </p>
                <h2
                  id="booking-modal-title"
                  className="mt-1 text-xl font-bold text-on-surface text-balance"
                >
                  {hotel.displayName} — {activeRoomType.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsBookingModalOpen(false)}
                aria-label="Đóng hộp thoại"
                className="rounded-xl p-2 text-on-surface-variant hover:bg-surface-container cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 rounded-xl border border-outline-variant bg-surface-container-low p-4 sm:grid-cols-3 text-sm">
              <div>
                <p className="text-xs text-on-surface-variant">Thời gian lưu trú</p>
                <p className="font-semibold text-on-surface">
                  {formatDateVi(checkInDate)} → {formatDateVi(checkOutDate)}
                </p>
                <p className="text-xs text-on-surface-variant">
                  {nights} đêm • {roomsCount} phòng
                </p>
              </div>
              <div>
                <p className="text-xs text-on-surface-variant">Hình thức thanh toán</p>
                <p className="font-semibold text-tertiary">Thanh toán tại quầy khi nhận phòng</p>
              </div>
              <div className="sm:text-right">
                <p className="text-xs text-on-surface-variant">Tổng cộng dự kiến</p>
                <p className="text-lg font-extrabold text-primary">
                  {quoteQuery.data
                    ? formatVnd(quoteQuery.data.totalAmount)
                    : formatVnd(activeRoomType.basePrice * nights * roomsCount)}
                </p>
              </div>
            </div>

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
                  <label className="mb-1.5 block text-xs font-semibold text-on-surface-variant">
                    Họ và tên khách nhận phòng *
                  </label>
                  <input
                    type="text"
                    required
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="VD: Nguyễn Minh Anh"
                    className="h-11 w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 text-sm text-on-surface focus:border-primary focus:outline-none"
                  />
                  {formErrors.guestName ? (
                    <p className="mt-1 text-xs text-rose-600">{formErrors.guestName}</p>
                  ) : null}
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-on-surface-variant">
                    Số điện thoại liên hệ *
                  </label>
                  <input
                    type="tel"
                    required
                    value={guestPhone}
                    onChange={(e) => setGuestPhone(e.target.value)}
                    placeholder="VD: 0901234567"
                    className="h-11 w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 text-sm text-on-surface focus:border-primary focus:outline-none"
                  />
                  {formErrors.guestPhone ? (
                    <p className="mt-1 text-xs text-rose-600">{formErrors.guestPhone}</p>
                  ) : null}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-on-surface-variant">
                    Email nhận phiếu xác nhận *
                  </label>
                  <input
                    type="email"
                    required
                    value={guestEmail}
                    onChange={(e) => setGuestEmail(e.target.value)}
                    placeholder="VD: minhanh@example.com"
                    className="h-11 w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 text-sm text-on-surface focus:border-primary focus:outline-none"
                  />
                  {formErrors.guestEmail ? (
                    <p className="mt-1 text-xs text-rose-600">{formErrors.guestEmail}</p>
                  ) : null}
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-on-surface-variant">
                    Số lượng khách lưu trú
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={guests}
                    onChange={(e) => setGuests(Number(e.target.value) || 1)}
                    className="h-11 w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 text-sm text-on-surface focus:border-primary focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-on-surface-variant">
                  Ghi chú thêm cho lễ tân (không bắt buộc)
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="VD: Nhận phòng muộn sau 20:00, ưu tiên tầng cao..."
                  className="w-full rounded-xl border border-outline-variant bg-surface-container-low p-3.5 text-sm text-on-surface focus:border-primary focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-outline-variant pt-4">
                <button
                  type="button"
                  onClick={() => setIsBookingModalOpen(false)}
                  className="rounded-xl border border-outline-variant bg-surface px-5 py-2.5 text-sm font-semibold text-on-surface hover:bg-surface-container cursor-pointer whitespace-nowrap"
                >
                  Quay lại
                </button>
                <button
                  type="submit"
                  disabled={createBookingMutation.isPending}
                  className="inline-flex items-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-sm font-bold text-on-primary hover:bg-primary/90 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <span>
                    {createBookingMutation.isPending
                      ? "Đang giữ phòng..."
                      : "Hoàn tất đặt phòng"}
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
