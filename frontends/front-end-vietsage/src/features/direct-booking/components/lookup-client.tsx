"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Phone, Search } from "lucide-react";
import { StorefrontHeader } from "./storefront-header";
import { StorefrontFooter } from "./storefront-footer";
import { ConfirmationVoucher } from "./confirmation-voucher";
import {
  useCancelDirectBooking,
  useLookupDirectBooking,
} from "../resources/direct-booking-resource";
import { lookupBookingFormSchema } from "../schemas/direct-booking.schema";
import { useBookingStore } from "../store/booking-store";
import type { PublicBookingView } from "../types/direct-booking-contract";
import {
  extractErrorMessage,
  showErrorAlert,
  showSuccessAlert,
  SwalVietSage,
} from "../utils/booking-swal";

export function LookupClient() {
  const searchParams = useSearchParams();
  const codeParam = searchParams.get("code")?.trim() || "";
  const tokenParam = searchParams.get("token")?.trim() || "";
  const lastLookupPhone = useBookingStore((state) => state.lastLookupPhone);

  const [contact, setContact] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [foundBookings, setFoundBookings] = useState<PublicBookingView[]>([]);
  const [activeToken, setActiveToken] = useState(tokenParam);

  const lookupMutation = useLookupDirectBooking();
  const cancelMutation = useCancelDirectBooking();

  useEffect(() => {
    if (!codeParam || !tokenParam) return;
    let cancelled = false;
    lookupMutation
      .mutateAsync({ bookingCode: codeParam, lookupToken: tokenParam })
      .then((res) => {
        if (!cancelled) {
          setFoundBookings(res.items);
          setFormError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setFormError(extractErrorMessage(err));
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codeParam, tokenParam]);

  const executeLookup = async (contactValue: string) => {
    const parsed = lookupBookingFormSchema.safeParse({
      contact: contactValue,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message || "Số điện thoại tra cứu chưa hợp lệ.");
      return;
    }

    setFormError(null);
    setActiveToken("");
    try {
      const res = await lookupMutation.mutateAsync({
        contact: parsed.data.contact,
      });
      setFoundBookings(res.items);
    } catch (err) {
      setFoundBookings([]);
      setFormError(extractErrorMessage(err));
    }
  };

  const handleLookupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeLookup(contact);
  };

  const handleCancelBooking = async (booking: PublicBookingView) => {
    const result = await SwalVietSage.fire({
      icon: "warning",
      title: `Hủy đặt phòng ${booking.bookingCode}?`,
      text: "Thao tác này sẽ giải phóng phòng đã giữ trên hệ thống khách sạn và không thể hoàn tác.",
      input: "text",
      inputLabel: "Lý do hủy (không bắt buộc)",
      inputPlaceholder: "VD: Thay đổi lịch trình...",
      showCancelButton: true,
      confirmButtonText: "Xác nhận hủy phòng",
      cancelButtonText: "Giữ lại đơn",
      reverseButtons: false,
      customClass: {
        confirmButton:
          "inline-flex min-h-[44px] items-center justify-center rounded-xl bg-rose-600 hover:bg-rose-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer whitespace-nowrap",
      },
    });

    if (!result.isConfirmed) return;

    try {
      const res = await cancelMutation.mutateAsync({
        bookingCode: booking.bookingCode,
        contact: contact.trim() || booking.guestPhone || undefined,
        lookupToken: activeToken || undefined,
        reason: typeof result.value === "string" && result.value.trim() ? result.value.trim() : undefined,
      });

      setFoundBookings((prev) =>
        prev.map((item) =>
          item.bookingCode === booking.bookingCode
            ? { ...item, status: "CANCELLED", canSelfCancel: false, isNearestUpcoming: false }
            : item,
        ),
      );
      await showSuccessAlert("Đã hủy đặt phòng", res.message);
    } catch (err) {
      await showErrorAlert(err, "Không thể hủy đặt phòng");
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <StorefrontHeader />

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-10 sm:px-6 lg:px-8 space-y-8">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">
            Tra cứu trực tuyến
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-on-surface text-balance">
            Tra cứu &amp; quản lý đặt phòng
          </h1>
          <p className="text-sm text-on-surface-variant text-pretty">
            Nhập số điện thoại đã dùng khi đặt phòng để xem lại phiếu xác nhận hoặc hủy đặt phòng.
          </p>
        </div>

        <form
          onSubmit={handleLookupSubmit}
          className="no-print rounded-2xl border border-outline-variant bg-surface p-5 sm:p-6 shadow-sm space-y-4"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-end">
            <div className="sm:col-span-9">
              <label
                htmlFor="lookup-contact-input"
                className="mb-1.5 block text-sm font-semibold text-on-surface-variant"
              >
                Số điện thoại đặt phòng *
              </label>
              <input
                id="lookup-contact-input"
                type="tel"
                required={!activeToken}
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder="VD: 0901234567"
                className="h-11 w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 text-base text-on-surface focus:border-primary focus:outline-none"
              />
            </div>

            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={lookupMutation.isPending}
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-base font-semibold text-on-primary hover:bg-primary/90 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Search className="h-4 w-4" />
                <span>{lookupMutation.isPending ? "Đang tìm..." : "Tra cứu"}</span>
              </button>
            </div>
          </div>

          {lastLookupPhone && !contact ? (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setContact(lastLookupPhone);
                  void executeLookup(lastLookupPhone);
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-low px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary-container transition-colors cursor-pointer whitespace-nowrap"
              >
                <Phone className="h-3.5 w-3.5" />
                <span>Tra nhanh bằng số vừa đặt: {lastLookupPhone}</span>
              </button>
            </div>
          ) : null}

          {formError ? (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700 text-pretty">
              {formError}
            </p>
          ) : null}
        </form>

        {foundBookings.length > 0 ? (
          <div className="space-y-6">
            <div className="no-print rounded-xl border border-outline-variant bg-surface-container-low px-4 py-3 text-sm text-on-surface-variant text-pretty">
              Tìm thấy <strong className="text-on-surface">{foundBookings.length}</strong> đơn đặt phòng
              {foundBookings.length > 1
                ? " — sắp xếp ưu tiên theo số điện thoại và ngày nhận phòng gần ngày hiện tại nhất."
                : "."}
            </div>
            {foundBookings.map((booking) => (
              <ConfirmationVoucher
                key={booking.bookingCode}
                booking={booking}
                onCancelBooking={() => handleCancelBooking(booking)}
                isCancelling={cancelMutation.isPending}
              />
            ))}
          </div>
        ) : null}
      </main>

      <StorefrontFooter />
    </div>
  );
}
