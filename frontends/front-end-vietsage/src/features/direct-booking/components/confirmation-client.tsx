"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Search } from "lucide-react";
import { StorefrontHeader } from "./storefront-header";
import { StorefrontFooter } from "./storefront-footer";
import { ConfirmationVoucher } from "./confirmation-voucher";
import { useLookupDirectBooking } from "../resources/direct-booking-resource";
import { useBookingStore } from "../store/booking-store";
import type { PublicBookingView } from "../types/direct-booking-contract";
import { extractErrorMessage } from "../utils/booking-swal";

export function ConfirmationClient() {
  const searchParams = useSearchParams();
  const codeParam = searchParams.get("code")?.trim() || "";
  const tokenParam = searchParams.get("token")?.trim() || "";

  const lastConfirmation = useBookingStore((state) => state.lastConfirmation);
  const lastLookupToken = useBookingStore((state) => state.lastLookupToken);
  const lookupMutation = useLookupDirectBooking();

  const [fetchedBooking, setFetchedBooking] = useState<PublicBookingView | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const cachedMatch =
    lastConfirmation && (!codeParam || lastConfirmation.bookingCode === codeParam)
      ? lastConfirmation
      : null;

  const activeBooking = fetchedBooking ?? cachedMatch;

  useEffect(() => {
    if (cachedMatch || !codeParam) return;
    const tokenToUse = tokenParam || lastLookupToken || "";
    if (!tokenToUse) return;

    let cancelled = false;
    lookupMutation
      .mutateAsync({ bookingCode: codeParam, lookupToken: tokenToUse })
      .then((res) => {
        if (!cancelled && res.items.length > 0) {
          setFetchedBooking(res.items[0]);
          setLookupError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLookupError(extractErrorMessage(err));
        }
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codeParam, tokenParam, cachedMatch]);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <StorefrontHeader />

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 lg:px-8 space-y-6">
        {activeBooking ? (
          <>
            <div className="no-print flex items-center gap-3 rounded-2xl border border-tertiary/25 bg-tertiary-container/70 p-4 text-on-tertiary-container">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-tertiary" />
              <div className="text-sm">
                <p className="font-bold">Đặt phòng đã được ghi nhận trên hệ thống khách sạn</p>
                <p className="text-xs sm:text-sm opacity-90 text-pretty">
                  Quý khách vui lòng lưu lại mã đặt phòng{" "}
                  <strong>{activeBooking.bookingCode}</strong> để xuất trình tại quầy lễ tân khi nhận phòng.
                </p>
              </div>
            </div>

            <ConfirmationVoucher booking={activeBooking} />
          </>
        ) : lookupMutation.isPending ? (
          <div className="rounded-2xl border border-outline-variant bg-surface p-10 text-center text-sm text-on-surface-variant">
            Đang tải phiếu xác nhận đặt phòng...
          </div>
        ) : (
          <div className="rounded-2xl border border-outline-variant bg-surface p-8 text-center space-y-4">
            <h1 className="text-xl font-bold text-on-surface text-balance">
              Chưa tìm thấy thông tin phiếu xác nhận
            </h1>
            <p className="text-sm text-on-surface-variant text-pretty max-w-md mx-auto">
              {lookupError ||
                "Vui lòng nhập số điện thoại đã dùng khi đặt phòng tại trang tra cứu để xem lại phiếu xác nhận."}
            </p>
            <Link
              href={
                codeParam
                  ? `/booking/lookup?code=${encodeURIComponent(codeParam)}`
                  : "/booking/lookup"
              }
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary whitespace-nowrap"
            >
              <Search className="h-4 w-4" />
              <span>Tra cứu đặt phòng</span>
            </Link>
          </div>
        )}
      </main>

      <StorefrontFooter />
    </div>
  );
}
