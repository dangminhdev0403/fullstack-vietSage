import type { Metadata } from "next";

export const metadata: Metadata = {
  metadataBase: new URL("https://booking.vietsage.com"),
  title: {
    default: "VietSage Booking — Đặt Phòng Khách Sạn & Nghỉ Dưỡng Trực Tuyến",
    template: "%s | VietSage Booking",
  },
  description:
    "Khám phá hệ thống khách sạn và khu nghỉ dưỡng tuyển chọn trên VietSage Booking. Đặt phòng trực tiếp, đặt cọc trực tuyến hoặc thanh toán tại quầy theo chính sách khách sạn.",
  openGraph: {
    title: "VietSage Booking — Đặt Phòng Khách Sạn & Nghỉ Dưỡng Trực Tuyến",
    description:
      "Đặt phòng trực tiếp từ hệ thống khách sạn VietSage, đặt cọc trực tuyến hoặc thanh toán tại quầy theo chính sách khách sạn.",
    type: "website",
    images: ["/images/hero-cover.jpg"],
  },
};

export default function BookingSiteLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div className="booking-storefront min-h-screen flex flex-col bg-background text-on-surface font-sans selection:bg-primary-container selection:text-on-primary-container">
      {children}
    </div>
  );
}
