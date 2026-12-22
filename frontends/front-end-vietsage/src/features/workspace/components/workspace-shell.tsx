"use client";

import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";

import {
  VsDashboardSidebar,
  type SidebarBadgeConfig,
  type SidebarBadgeValue,
} from "@/app/(vietsage)/_components/vs-dashboard-sidebar";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { VsTopBar } from "@/app/(vietsage)/_components/vs-top-bar";
import { adminBookingDepositsResource } from "@/features/billing/resources/admin-booking-deposits-resource";
import type { DashboardNavItem } from "@/features/workspace/types/workspace-navigation";
import {
  isNavItemActive,
  resolveWorkspaceSubNavigation,
} from "@/features/workspace/utils/workspace-nav-active";
import { useHotelMessageUnread } from "@/features/hotel-ops/hooks/use-hotel-message-unread";
import { useHotelPendingRequests } from "@/features/hotel-ops/hooks/use-hotel-pending-requests";
import {
  getAlertAudioState,
  initAlertAudioUnlock,
  subscribeAlertAudioState,
  unlockAndTestAlertAudio,
} from "@/features/request-realtime/audio-notifier";
import { useAlertAudioStore } from "@/features/request-realtime/store/alert-audio-store";
import { useWorkspaceUIStore } from "../store/workspace-ui-store";
import { useWorkspaceProfile } from "./workspace-profile-context";

import type { WorkspaceDefinition } from "../config/workspace-registry";

type WorkspaceShellProps = {
  children: ReactNode;
  definition: WorkspaceDefinition;
  navItems: readonly DashboardNavItem[];
  contextLabel?: string;
  hotelName?: string | null;
  activePath?: string;
  profileName?: string | null;
  printFriendly?: boolean;
  sidebarWidth?: "default" | "compact240";
};

function cleanProfileDisplayName(name: string | null | undefined): string | null {
  if (!name) return null;
  const trimmed = name.trim();
  if (!trimmed) return null;

  // Ignore raw technical role tokens like "TENANT_OWNER", "SUPER_ADMIN"
  if (/^(?:TENANT_OWNER|SUPER_ADMIN|HOTEL_STAFF|STAFF)$/i.test(trimmed)) {
    return null;
  }

  // Strip redundant role/unit prefixes like "Chủ đơn vị", "Chủ khách sạn", "Lễ tân", etc.
  const cleaned = trimmed
    .replace(/^(?:chủ đơn vị|chu don vi|chủ khách sạn|chu khach san)\s*[:\-–—]?\s*/i, "")
    .replace(/^(?:quản lý khách sạn|quan ly khach san|quản lý|quan ly)\s*[:\-–—]?\s*/i, "")
    .replace(/^(?:lễ tân khách sạn|le tan khach san|lễ tân|le tan)\s*[:\-–—]?\s*/i, "")
    .replace(/^(?:buồng phòng khách sạn|buong phong khach san|buồng phòng|buong phong)\s*[:\-–—]?\s*/i, "")
    .replace(/^(?:kỹ thuật khách sạn|ky thuat khach san|kỹ thuật|ky thuat)\s*[:\-–—]?\s*/i, "")
    .replace(/^(?:ẩm thực khách sạn|am thuc khach san|ẩm thực|am thuc)\s*[:\-–—]?\s*/i, "")
    .replace(/^(?:tài chính khách sạn|tai chinh khach san|tài chính|tai chinh)\s*[:\-–—]?\s*/i, "")
    .replace(/^(?:đối tác dịch vụ|doi tac dich vu)\s*[:\-–—]?\s*/i, "")
    .replace(/^(?:quản trị viên|quan tri vien|quản trị hệ thống|quan tri he thong)\s*[:\-–—]?\s*/i, "")
    .trim();

  return cleaned || trimmed;
}

const adminDepositsResource = adminBookingDepositsResource.bind({});

export function WorkspaceShell({
  children,
  definition,
  navItems,
  contextLabel,
  hotelName,
  activePath: explicitActivePath,
  profileName,
  printFriendly = false,
  sidebarWidth = "default",
}: Readonly<WorkspaceShellProps>) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = searchParams?.get("tab");
  const activePath =
    explicitActivePath ??
    (tab ? `${pathname ?? ""}?tab=${tab}` : pathname ?? "");
  const inheritedProfile = useWorkspaceProfile();
  const rawProfileName = profileName ?? inheritedProfile.profileName;
  const resolvedProfileName = cleanProfileDisplayName(rawProfileName);

  const isCollapsed = useWorkspaceUIStore((state) => state.isSidebarCollapsed);
  const toggleCollapse = useWorkspaceUIStore((state) => state.toggleSidebar);

  const hotelIdMatch = pathname?.match(/^\/(?:hotels|owner\/hotels)\/([^/]+)/);
  const currentHotelId =
    hotelIdMatch?.[1] ??
    searchParams?.get("hotelId") ??
    inheritedProfile.accessibleHotels?.[0]?.id ??
    null;
  const hotelId = currentHotelId;

  const matchedHotel =
    currentHotelId && inheritedProfile.accessibleHotels
      ? inheritedProfile.accessibleHotels.find((h) => h.id === currentHotelId)
      : null;

  const resolvedHotelName =
    hotelName ?? matchedHotel?.name ?? inheritedProfile.hotelName ?? null;

  const effectiveNavItems = useMemo(() => {
    const resolvedHotelItems = !hotelId
      ? navItems
      : navItems.map((item) => {
          if (item.href.includes("/owner/hotels/") || item.href.includes("/hotels/")) {
            const updatedHref = item.href.replace(
              /(\/(?:owner\/)?hotels\/)[^/]+(\/.*)?$/,
              `$1${hotelId}$2`,
            ) as `/${string}`;
            return { ...item, href: updatedHref };
          }
          return item;
        });

    return resolveWorkspaceSubNavigation(resolvedHotelItems, {
      persona: definition.persona,
      permissions: inheritedProfile.permissions,
    });
  }, [navItems, hotelId, definition.persona, inheritedProfile.permissions]);

  const showMobileNavigation =
    definition.persona !== "housekeeping" || effectiveNavItems.length > 1;

  const hasMessagePermission = useMemo(
    () =>
      effectiveNavItems.some(
        (item) =>
          item.key === "staff.messages" ||
          item.key === "room-messages" ||
          item.href.includes("/messages"),
      ),
    [effectiveNavItems],
  );
  const requestsNavItem = useMemo(
    () =>
      effectiveNavItems.find(
        (item) => item.key === "staff.requests" || item.href.includes("/requests"),
      ) ?? null,
    [effectiveNavItems],
  );
  const hasRequestsPermission = Boolean(requestsNavItem);
  const hasAdminBillingNav = useMemo(
    () => effectiveNavItems.some((item) => item.key === "admin.billing"),
    [effectiveNavItems],
  );

  const { unreadCount } = useHotelMessageUnread(hotelId, {
    enabled: hasMessagePermission,
  });
  const { pendingCount } = useHotelPendingRequests(hotelId, {
    enabled: hasRequestsPermission,
  });
  const adminDepositsSummaryQuery = useQuery({
    ...adminDepositsResource.queries.list.options({ tab: "requests", page: 1 }),
    enabled: hasAdminBillingNav,
    staleTime: 30_000,
  });

  const adminPendingPayoutCount = Number(
    adminDepositsSummaryQuery.data?.requestedBatchCount ?? 0,
  );

  const soundEnabled = useAlertAudioStore((state) => state.soundEnabled);
  const setSoundEnabled = useAlertAudioStore((state) => state.setSoundEnabled);
  const audioState = useSyncExternalStore(
    subscribeAlertAudioState,
    getAlertAudioState,
    () => "locked",
  );

  useEffect(() => {
    if (!hotelId || (!hasRequestsPermission && !hasMessagePermission)) return;
    initAlertAudioUnlock();
  }, [hotelId, hasRequestsPermission, hasMessagePermission]);

  const baseDocumentTitleRef = useRef<string | null>(null);
  useEffect(() => {
    if (typeof document === "undefined") return;
    const strippedCurrent = document.title.replace(/^\((?:!\s*)?\d+\+?\)\s*/, "");
    if (!baseDocumentTitleRef.current || baseDocumentTitleRef.current !== strippedCurrent) {
      baseDocumentTitleRef.current = strippedCurrent || "VietSage";
    }
    const baseTitle = baseDocumentTitleRef.current;

    if (pendingCount > 0) {
      const display = pendingCount > 99 ? "99+" : String(pendingCount);
      document.title = `(${display}) ${baseTitle}`;
    } else if (unreadCount > 0) {
      const display = unreadCount > 99 ? "99+" : String(unreadCount);
      document.title = `(${display}) ${baseTitle}`;
    } else {
      document.title = baseTitle;
    }

    return () => {
      if (baseDocumentTitleRef.current) {
        document.title = baseDocumentTitleRef.current;
      }
    };
  }, [pendingCount, unreadCount, pathname]);

  const handleToggleAlertSound = useCallback(() => {
    if (soundEnabled && audioState === "locked") {
      void unlockAndTestAlertAudio().then((ok) => {
        if (ok) {
          toast.success("Đã bật âm thanh thông báo", {
            id: "vietsage-audio-unlocked",
            description: "Bạn sẽ nghe thấy chuông báo ngay khi có yêu cầu QR hoặc tin nhắn mới.",
            duration: 2500,
          });
        }
      });
      return;
    }

    if (soundEnabled) {
      setSoundEnabled(false);
      toast.info("Đã tạm tắt âm thanh thông báo", {
        id: "vietsage-audio-muted",
        description: "Nhấn lại biểu tượng loa trên thanh công cụ để bật lại.",
        duration: 2500,
      });
    } else {
      setSoundEnabled(true);
      void unlockAndTestAlertAudio();
      toast.success("Đã bật âm thanh thông báo", {
        id: "vietsage-audio-enabled",
        description: "Chuông báo yêu cầu dịch vụ QR và tin nhắn đã sẵn sàng.",
        duration: 2500,
      });
    }
  }, [audioState, setSoundEnabled, soundEnabled]);

  const badgeByKey = useMemo<Record<string, SidebarBadgeValue>>(
    () => ({
      "staff.requests": {
        count: pendingCount,
        tone: "default",
        ariaSuffix: "yêu cầu chờ xử lý",
      },
      "staff.messages": {
        count: unreadCount,
        tone: "default",
        ariaSuffix: "tin chưa đọc",
      },
      "room-messages": {
        count: unreadCount,
        tone: "default",
        ariaSuffix: "tin chưa đọc",
      },
      "admin.billing": {
        count: adminPendingPayoutCount,
        tone: "default",
        ariaSuffix: "yêu cầu tất toán chờ duyệt",
      },
      "admin.billing.deposits": {
        count: adminPendingPayoutCount,
        tone: "default",
        ariaSuffix: "yêu cầu tất toán chờ duyệt",
      },
    }),
    [pendingCount, unreadCount, adminPendingPayoutCount],
  );

  const showOpsTopBarControls = Boolean(
    hotelId && (hasRequestsPermission || hasMessagePermission) && audioState !== "unsupported",
  );

  const topBarOpsControls = showOpsTopBarControls ? (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={handleToggleAlertSound}
        aria-pressed={soundEnabled}
        aria-label={
          !soundEnabled
            ? "Âm thanh thông báo đang tắt, nhấn để bật"
            : audioState === "locked"
              ? "Bật âm thanh thông báo"
              : "Âm thanh thông báo đang bật, nhấn để tắt"
        }
        title={
          !soundEnabled
            ? "Âm thanh thông báo đang tắt — nhấn để bật"
            : audioState === "locked"
              ? "Nhấn để kích hoạt chuông báo trình duyệt"
              : "Âm thanh thông báo đang bật — nhấn để tắt"
        }
        className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full border px-3 py-2 text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#24473d] ${
          !soundEnabled
            ? "border-[#cbd5d0] bg-[#f4f6f5] text-[#5f6b63] hover:bg-[#e8ecea]"
            : audioState === "locked"
              ? "border-[#d97706]/50 bg-[#fef3c7] text-[#92400e] hover:bg-[#fde68a]"
              : "border-[#24473d]/20 bg-[#edf5f1] text-[#1f4d3f] hover:bg-[#dfeee7]"
        }`}
      >
        <VsIcon
          name={soundEnabled ? "volume_up" : "volume_off"}
          className="text-[19px] shrink-0"
        />
        {soundEnabled && audioState === "locked" ? (
          <span className="hidden md:inline">Bật âm thanh</span>
        ) : null}
      </button>
    </div>
  ) : null;

  const isMoreActive = useMemo(
    () =>
      effectiveNavItems.length > 4 &&
      effectiveNavItems.slice(3).some((item) => isNavItemActive(item.href, activePath, effectiveNavItems)),
    [effectiveNavItems, activePath],
  );

  return (
    <div
      className={`relative min-h-screen overflow-hidden bg-[#f5f1e8] text-[#17201b] ${
        printFriendly ? "owner-shell-print" : ""
      }`}
    >
      <div className="pointer-events-none fixed inset-0 -z-10 bg-[radial-gradient(circle_at_12%_8%,rgba(191,120,54,0.20),transparent_30%),radial-gradient(circle_at_82%_12%,rgba(38,101,89,0.18),transparent_34%),linear-gradient(135deg,#fffaf0_0%,#f3efe6_45%,#e9f0ea_100%)] print:hidden" />
      <div className="print:hidden">
        <VsTopBar
          title="VietSage"
          brandLockup="mobile"
          showLeftControl={false}
          rightMode="profile"
          rightLabel={resolvedProfileName ?? definition.profileLabel}
          subtitle={contextLabel ?? definition.profileLabel}
          hotelName={resolvedHotelName}
          extraRightControls={topBarOpsControls}
          headerClassName={`transition-all duration-300 ${
            isCollapsed
              ? "md:left-20 md:w-[calc(100%-5rem)]"
              : sidebarWidth === "compact240"
                ? "md:left-60 md:w-[calc(100%-15rem)]"
                : "md:left-72 2xl:left-80 md:w-[calc(100%-18rem)] 2xl:w-[calc(100%-20rem)]"
          }`}
        />
        <VsDashboardSidebar
          activePath={activePath}
          items={effectiveNavItems}
          eyebrow={definition.eyebrow}
          badgeByKey={badgeByKey}
          isCollapsed={isCollapsed}
          onToggleCollapse={toggleCollapse}
          sidebarWidth={sidebarWidth}
        />
      </div>
      <main
        className={`min-h-screen px-4 ${showMobileNavigation ? "pb-[calc(7rem+env(safe-area-inset-bottom))]" : "pb-6"} pt-20 transition-all duration-300 md:pb-16 print:p-0 ${
          isCollapsed
            ? "md:ml-20"
            : sidebarWidth === "compact240" ? "md:ml-60" : "md:ml-72 2xl:ml-80"
        } sm:px-6 lg:px-8 print:md:ml-0 ${
          printFriendly ? "owner-shell-main" : ""
        }`}
      >
        <div
          className={`w-full ${
            sidebarWidth === "compact240" ? "space-y-6" : "space-y-8"
          } ${printFriendly ? "owner-shell-content" : ""}`}
        >
          {children}
        </div>
      </main>
      {showMobileNavigation && (
      <nav aria-label="Điều hướng" className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-50 flex items-stretch justify-around gap-1 rounded-2xl border border-outline-variant/60 bg-surface-container-lowest/95 p-2 text-on-surface shadow-lg shadow-primary/10 backdrop-blur-xl print:hidden md:hidden">
        {effectiveNavItems.slice(0, effectiveNavItems.length > 4 ? 3 : 4).map((item) => {
          const active = isNavItemActive(item.href, activePath, effectiveNavItems);
          const rawBadge = badgeByKey[item.key];
          const badgeConfig: SidebarBadgeConfig | null =
            typeof rawBadge === "number"
              ? rawBadge > 0
                ? { count: rawBadge, tone: "default" }
                : null
              : rawBadge && rawBadge.count > 0
                ? rawBadge
                : null;
          const badge = badgeConfig?.count ?? 0;
          const isAttentionBadge = badgeConfig?.tone === "attention";
          const mobileLabel =
            item.key === "owner.hotel.billing"
              ? "Tài chính"
              : item.key === "owner.hotel.reports" || item.key === "staff.reports"
                ? "Báo cáo"
                : item.label;
          return (
            <Link
              key={item.key}
              href={item.href}
              aria-current={active ? "page" : undefined}
              aria-label={item.label}
              prefetch={true}
              className={`relative flex min-h-11 min-w-0 flex-1 flex-col items-center gap-1 rounded-xl px-1 py-2 text-center text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#25483f] ${
                active ? "bg-primary-fixed text-on-primary-fixed font-bold" : "text-on-surface-variant hover:bg-primary-fixed/60 hover:text-primary"
              }`}
            >
              <span className="relative">
                <VsIcon name={item.icon} className="text-xl" />
                {badge > 0 ? (
                  <span
                    className={`absolute -right-2.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs font-bold shadow whitespace-nowrap ${
                      isAttentionBadge
                        ? "bg-[#d93829] text-white"
                        : "bg-[#e8b363] text-[#17201b]"
                    } ${badgeConfig?.pulse ? "motion-safe:animate-pulse" : ""}`}
                    aria-label={`${item.label}, ${badge} ${badgeConfig?.ariaSuffix ?? "tin chưa đọc"}`}
                  >
                    {badgeConfig?.showExclamation
                      ? `!${badge > 9 ? "+" : badge}`
                      : badge > 99
                        ? "99+"
                        : badge}
                  </span>
                ) : null}
              </span>
              <span className="line-clamp-2 max-w-full break-words leading-tight">{mobileLabel}</span>
            </Link>
          );
        })}
        {effectiveNavItems.length > 4 ? (
          <details className="group min-w-0 flex-1">
            <summary className={`flex min-h-11 cursor-pointer list-none flex-col items-center gap-1 rounded-xl px-1 py-2 text-center text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#25483f] [&::-webkit-details-marker]:hidden ${
              isMoreActive ? "bg-primary-fixed text-on-primary-fixed font-bold" : "text-on-surface-variant hover:bg-primary-fixed/60 hover:text-primary"
            }`}>
              <VsIcon name="menu" className="text-xl" />
              <span className="whitespace-nowrap">Thêm</span>
            </summary>
            <div className="absolute inset-x-0 bottom-full mb-3 max-h-[calc(100dvh-10rem)] overflow-y-auto overscroll-contain rounded-2xl border border-outline-variant/60 bg-surface-container-lowest p-2 shadow-lg shadow-primary/10">
              {effectiveNavItems.slice(3).map((item) => {
                const active = isNavItemActive(item.href, activePath, effectiveNavItems);
                const rawBadge = badgeByKey[item.key];
                const badgeConfig: SidebarBadgeConfig | null =
                  typeof rawBadge === "number"
                    ? rawBadge > 0
                      ? { count: rawBadge, tone: "default" }
                      : null
                    : rawBadge && rawBadge.count > 0
                      ? rawBadge
                      : null;
                const badge = badgeConfig?.count ?? 0;
                const isAttentionBadge = badgeConfig?.tone === "attention";
                return (
                  <Link
                    key={item.key}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={(event) => event.currentTarget.closest("details")?.removeAttribute("open")}
                    className={`flex min-h-11 items-center gap-3 rounded-xl px-3 py-3 text-base font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#25483f] ${
                      active
                        ? "bg-[#25483f]/10 text-[#25483f] font-semibold"
                        : "text-[#24332c] hover:bg-[#25483f]/6 hover:text-[#17201b]"
                    }`}
                  >
                    <VsIcon name={item.icon} className={`text-xl ${active ? "text-[#25483f]" : "text-[#41554a]"}`} />
                    <span className="min-w-0 flex-1 break-words">{item.label}</span>
                    {badge > 0 ? (
                      <span
                        className={`flex h-5 min-w-5 items-center justify-center rounded-full px-2 text-xs font-bold whitespace-nowrap ${
                          isAttentionBadge
                            ? "bg-[#d93829] text-white"
                            : "bg-[#e8b363] text-[#17201b]"
                        }`}
                      >
                        {badgeConfig?.showExclamation
                          ? `! ${badge > 99 ? "99+" : badge}`
                          : badge > 99
                            ? "99+"
                            : badge}
                      </span>
                    ) : null}
                  </Link>
                );
              })}
            </div>
          </details>
        ) : null}
      </nav>
      )}
    </div>
  );
}
