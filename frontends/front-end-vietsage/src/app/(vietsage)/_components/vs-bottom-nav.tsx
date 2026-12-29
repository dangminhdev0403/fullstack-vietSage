"use client";

import Link from "next/link";

import { useGuestI18n } from "@/features/guest-os/i18n/use-guest-i18n";
import { useGuestMessageUnread } from "@/features/guest-os/hooks/use-guest-message-unread";
import { useGuestStore } from "@/features/guest-os/store/guest-store";
import {
  HOTEL_BREAKFAST_ORDERING,
  hasHotelFeature,
} from "@/features/hotel-features/hotel-features";

import { VsIcon } from "./vs-icon";

type NavKey = "home" | "services" | "breakfast" | "requests" | "messages";

type VsBottomNavProps = {
  active: NavKey;
};

const baseNavItems: Array<{ key: NavKey; labelKey: string; href: string; icon: string }> = [
  { key: "home", labelKey: "nav.home", href: "/g/home", icon: "home" },
  { key: "services", labelKey: "nav.services", href: "/g/services", icon: "reorder" },
  { key: "breakfast", labelKey: "nav.breakfast", href: "/g/breakfast", icon: "restaurant" },
  { key: "requests", labelKey: "nav.requests", href: "/g/requests", icon: "notifications" },
  { key: "messages", labelKey: "nav.messages", href: "/g/messages", icon: "support_agent" },
];

export function VsBottomNav({ active }: VsBottomNavProps) {
  const { t } = useGuestI18n();
  const { unreadCount } = useGuestMessageUnread();
  const enabledFeatures = useGuestStore((state) => state.hotel?.enabledFeatures);
  const showBreakfast = hasHotelFeature(enabledFeatures, HOTEL_BREAKFAST_ORDERING);

  const navItems = showBreakfast
    ? baseNavItems
    : baseNavItems.filter((item) => item.key !== "breakfast");

  return (
    <nav
      aria-label="Guest navigation"
      className="fixed bottom-0 left-0 right-0 z-30 rounded-t-xl border-t border-outline-variant/60 bg-surface-container-lowest/95 px-2 shadow-[0_-12px_36px_rgba(31,61,53,0.1)] backdrop-blur-xl sm:px-4 md:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <ul
        className={`mx-auto grid h-[72px] max-w-[460px] items-stretch gap-1 py-1.5 ${
          showBreakfast ? "grid-cols-5" : "grid-cols-4"
        }`}
      >
        {navItems.map((item) => {
          const isActive = item.key === active;

          return (
            <li key={item.key} className="min-w-0">
              <Link
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={`relative flex h-full min-h-11 w-full flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b18b26] ${
                  isActive
                    ? "bg-primary-fixed text-on-primary-fixed"
                    : "text-on-surface-variant hover:bg-primary-fixed/60 hover:text-primary"
                }`}
              >
                <span className="relative shrink-0">
                  <VsIcon name={item.icon} className="text-[22px]" />
                  {item.key === "messages" && unreadCount > 0 && !isActive ? (
                    <span
                      className="absolute -right-2.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#e8b363] px-1 text-xs font-bold text-[#17201b] shadow"
                      aria-label={`${t(item.labelKey)}, ${unreadCount} tin chưa đọc`}
                    >
                      {unreadCount > 99 ? "99+" : unreadCount}
                    </span>
                  ) : null}
                </span>
                <span className="max-w-full truncate leading-tight">{t(item.labelKey)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
