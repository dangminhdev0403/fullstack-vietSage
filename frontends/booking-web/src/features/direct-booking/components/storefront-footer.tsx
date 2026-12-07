import Image from "next/image";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";

export function StorefrontFooter() {
  return (
    <footer className="no-print mt-auto border-t border-outline-variant bg-surface-container-low">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <Image
                src="/images/vietsage-logo-mark.png"
                alt="VietSage Booking"
                width={32}
                height={32}
                className="h-8 w-8 rounded-lg object-contain"
              />
              <span className="text-base font-bold text-on-surface">VietSage Booking</span>
            </div>
            <p className="text-sm text-on-surface-variant text-pretty leading-relaxed max-w-sm">
              Kênh đặt phòng trực tuyến chính thức từ hệ thống khách sạn đối tác VietSage. Xác nhận tức thì, giữ phòng minh bạch và thanh toán tại quầy khi nhận phòng.
            </p>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-bold text-on-surface text-balance">Khám phá</h3>
            <ul className="space-y-2 text-sm text-on-surface-variant">
              <li>
                <Link href="/" className="hover:text-primary transition-colors">
                  Trang chủ
                </Link>
              </li>
              <li>
                <Link href="/hotels" className="hover:text-primary transition-colors">
                  Danh sách khách sạn
                </Link>
              </li>
              <li>
                <Link href="/booking/lookup" className="hover:text-primary transition-colors">
                  Tra cứu &amp; hủy đặt phòng
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-bold text-on-surface text-balance">Cam kết đặt trực tiếp</h3>
            <div className="rounded-2xl border border-outline-variant bg-surface p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-tertiary">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>Không cần đặt cọc trực tuyến</span>
              </div>
              <p className="text-xs text-on-surface-variant text-pretty leading-relaxed">
                Giá phòng hiển thị theo từng đêm từ hệ thống khách sạn, thanh toán trực tiếp tại quầy lễ tân khi nhận phòng.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-8 flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-outline-variant/70 pt-6 text-xs text-on-surface-variant">
          <p>© {new Date().getFullYear()} VietSage Booking. Nền tảng đặt phòng trực tiếp.</p>
          <p>Hỗ trợ chuẩn lưu trú tại Việt Nam • Múi giờ Asia/Ho_Chi_Minh</p>
        </div>
      </div>
    </footer>
  );
}
