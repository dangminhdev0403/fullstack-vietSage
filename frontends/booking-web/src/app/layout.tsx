import type { Metadata } from "next";
import { Be_Vietnam_Pro } from "next/font/google";
import "./globals.css";
import { QueryProvider } from "@/libs/query-provider";

const beVietnamPro = Be_Vietnam_Pro({
  subsets: ["latin", "vietnamese"],
  weight: ["300", "400", "500", "600", "700", "800"],
  variable: "--font-be-vietnam",
  display: "swap",
});

export const metadata: Metadata = {
  title: "VietSage Booking — Đặt Phòng Khách Sạn & Nghỉ Dưỡng Trực Tuyến",
  description:
    "Khám phá hệ thống khách sạn và khu nghỉ dưỡng tuyển chọn trên VietSage Booking. Đặt phòng trực tiếp, xác nhận tức thì và thanh toán tại quầy khi nhận phòng.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi" className={`h-full antialiased scroll-smooth ${beVietnamPro.variable}`}>
      <body className="min-h-full flex flex-col bg-background text-on-surface font-sans selection:bg-primary-container selection:text-on-primary-container">
        <QueryProvider>{children}</QueryProvider>
      </body>
    </html>
  );
}
