import { Suspense } from "react";
import { ConfirmationClient } from "@/features/direct-booking/components/confirmation-client";

export default function BookingPaymentPage() {
  return <Suspense><ConfirmationClient paymentPage /></Suspense>;
}
