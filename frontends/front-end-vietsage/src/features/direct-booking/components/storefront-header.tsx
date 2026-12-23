"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Compass, Search } from "lucide-react";

export function StorefrontHeader() {
  const pathname = usePathname();

  const navItems = [
    { href: "/", label: "Trang chủ" },
    { href: "/hotels", label: "Khách sạn" },
    { href: "/booking/lookup", label: "Tra cứu đặt phòng" },
  ];

  return (
    <header className="no-print sticky top-0 z-40 border-b border-outline-variant/80 bg-surface/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6 lg:px-8">
        <Link href="/" className="flex items-center gap-2 sm:gap-3">
          <Image
            src="/images/vietsage-logo-mark.png"
            alt="VietSage Booking"
            width={36}
            height={36}
            className="h-9 w-9 rounded-xl object-contain"
          />
          <div className="flex flex-col">
            <span className="text-base font-bold tracking-tight text-on-surface leading-tight">
              VietSage Booking
            </span>
            <span className="text-xs font-medium text-primary whitespace-nowrap">
              Đặt phòng trực tiếp
            </span>
          </div>
        </Link>

        <nav className="hidden lg:flex items-center gap-1" aria-label="Điều hướng chính">
          {navItems.map((item) => {
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`rounded-xl px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? "bg-primary-container text-on-primary-container font-semibold"
                    : "text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <Link
            href="/booking/lookup"
            className="min-h-11 min-w-11 inline-flex items-center justify-center gap-2 rounded-xl border border-outline-variant bg-surface-container-low px-2 sm:px-3.5 py-2 text-xs sm:text-sm font-semibold text-on-surface hover:bg-surface-container transition-colors whitespace-nowrap"
          >
            <Search className="h-4 w-4 text-primary" />
            <span className="max-[360px]:sr-only">Tra cứu đơn</span>
          </Link>
          <Link
            href="/hotels"
            className="hidden sm:inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:bg-primary/90 transition-colors whitespace-nowrap"
          >
            <Compass className="h-4 w-4" />
            <span>Khám phá ngay</span>
          </Link>
        </div>
      </div>
    </header>
  );
}
