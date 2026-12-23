"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Search } from "lucide-react";
import { StorefrontHeader } from "./storefront-header";
import { StorefrontFooter } from "./storefront-footer";
import { ConfirmationVoucher } from "./confirmation-voucher";
import { useCancelDirectBooking, useLookupDirectBooking } from "../resources/direct-booking-resource";
import { useBookingStore } from "../store/booking-store";
import type { PublicBookingView } from "../types/direct-booking-contract";
import { extractErrorMessage, SwalVietSage, showErrorAlert } from "../utils/booking-swal";

import { canIssueVoucher } from "../utils/formatters";
import { paymentCopy as copy } from "../i18n/payment";
import { PaymentPanel } from "./payment-panel";

export function ConfirmationClient({ paymentPage = false }: { paymentPage?: boolean }) {
  const params = useSearchParams();
  const lastCode = useBookingStore((state) => state.lastBookingCode);
  const code = params.get("code")?.trim().toUpperCase() || lastCode || "";
  const token = params.get("token")?.trim() || "";

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <StorefrontHeader />
      <main className="mx-auto w-full max-w-4xl flex-1 space-y-3 px-3 py-4 sm:space-y-6 sm:px-6 sm:py-8 lg:px-8">
        <BookingStatus key={code} code={code} token={token} paymentPage={paymentPage} />
      </main>
      <StorefrontFooter />
    </div>
  );
}

function BookingStatus({ code, token, paymentPage }: { code: string; token: string; paymentPage: boolean }) {
  const router = useRouter();
  const lastToken = useBookingStore((state) => state.lastBookingCode === code ? state.lastLookupToken : null);
  const lastPhone = useBookingStore((state) => state.lastBookingCode === code ? state.lastLookupPhone : null);
  const save = useBookingStore((state) => state.setLastConfirmation);
  const lookupToken = token || lastToken || undefined;
  const contact = lookupToken ? undefined : lastPhone || undefined;
  const { mutateAsync: lookup, isPending } = useLookupDirectBooking();
  const cancel = useCancelDirectBooking();
  const [booking, setBooking] = useState<PublicBookingView | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [isManualChecking, setIsManualChecking] = useState(false);
  const manualCheckRef = useRef(false);
  const canLookup = Boolean(code && (lookupToken || contact));

  useEffect(() => {
    if (!canLookup || cancel.isPending) return;
    let disposed = false;
    let fetching = false;
    let timer: number | undefined;
    let finished = false;

    async function check() {
      window.clearTimeout(timer);
      if (disposed || fetching || finished || document.hidden) return;
      fetching = true;
      const isManual = manualCheckRef.current;
      if (isManual) {
        manualCheckRef.current = false;
        setIsManualChecking(true);
      }
      try {
        const response = await lookup({ bookingCode: code, lookupToken, contact });
        if (disposed) return;
        const current = response.items.find((item) => item.bookingCode === code);
        setError("");
        setBooking(current ?? null);
        finished = current?.status !== "PAYMENT_PENDING";
        if (!current) return;
        const confirmed = canIssueVoucher(current);
        if ((confirmed && paymentPage) || (!finished && !paymentPage)) {
          finished = true;
          save({ ...current, lookupToken: lookupToken ?? current.lookupToken });
          const page = confirmed ? "confirmation" : "payment";
          router.replace(`/booking/${page}?code=${encodeURIComponent(code)}`);
        }
      } catch (err) {
        if (!disposed) setError(extractErrorMessage(err, copy.failed));
      } finally {
        fetching = false;
        if (isManual && !disposed) {
          setIsManualChecking(false);
        }
        if (!disposed && !finished && !document.hidden && paymentPage) {
          timer = window.setTimeout(check, 3000);
        }
      }
    }

    void check();
    document.addEventListener("visibilitychange", check);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [canLookup, code, lookupToken, contact, lookup, refresh, cancel.isPending, paymentPage, router, save]);

  async function cancelHold() {
    const answer = await SwalVietSage.fire({
      title: copy.cancel,
      text: copy.cancelWarning,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: copy.cancel,
      cancelButtonText: copy.keep,
      reverseButtons: false,
    });
    if (!answer.isConfirmed) return;
    try {
      await cancel.mutateAsync({ bookingCode: code, lookupToken, contact });
      setBooking((current) => current ? { ...current, status: "CANCELLED", canSelfCancel: false } : null);
    } catch (err) {
      await showErrorAlert(err, copy.failed);
    }
  }

  if (booking && canIssueVoucher(booking)) {
    return (
      <>
        <div className="no-print flex items-center gap-3 rounded-2xl border border-tertiary/25 bg-tertiary-container/70 p-4 text-on-tertiary-container">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-tertiary" />
          <h1 className="text-balance text-base font-bold">{copy.confirmed}</h1>
        </div>
        <ConfirmationVoucher booking={booking} />
      </>
    );
  }
  if (booking) {
    return (
      <PaymentPanel
        booking={booking}
        busy={cancel.isPending || isManualChecking}
        error={Boolean(error)}
        onCheck={() => {
          manualCheckRef.current = true;
          setRefresh((count) => count + 1);
        }}
        onCancel={cancelHold}
      />
    );
  }
  if (canLookup && isPending && !error) {
    return <p role="status" className="p-8 text-center text-base text-on-surface-variant">{copy.check}…</p>;
  }
  return (
    <div className="space-y-4 rounded-2xl border border-outline-variant bg-surface p-8 text-center">
      <h1 className="text-balance text-xl font-bold text-on-surface">Tra cứu đặt phòng</h1>
      <p className="mx-auto max-w-md text-pretty text-base text-on-surface-variant">
        {error || "Vui lòng nhập số điện thoại đã dùng khi đặt phòng tại trang tra cứu."}
      </p>
      <Link
        href={code ? `/booking/lookup?code=${encodeURIComponent(code)}` : "/booking/lookup"}
        className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl bg-primary px-5 py-2.5 text-base font-semibold text-on-primary"
      >
        <Search className="h-4 w-4" />
        <span>Tra cứu đặt phòng</span>
      </Link>
    </div>
  );
}
