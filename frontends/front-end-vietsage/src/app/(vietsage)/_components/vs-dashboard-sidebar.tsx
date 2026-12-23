"use client";

import { useMemo, useState } from "react";
import Link from "next/link";

import { VietSageBrand } from "@/components/brand/vietsage-brand";
import type {
  DashboardNavItem,
  DashboardNavSection,
} from "@/features/workspace/types/workspace-navigation";
import {
  isNavItemActive,
  isSubNavItemActive,
} from "@/features/workspace/utils/workspace-nav-active";

import { VsIcon } from "./vs-icon";

export type SidebarBadgeConfig = {
  count: number;
  tone?: "default" | "attention";
  showExclamation?: boolean;
  pulse?: boolean;
  ariaSuffix?: string;
};

export type SidebarBadgeValue = number | SidebarBadgeConfig;

function resolveSidebarBadge(value: SidebarBadgeValue | undefined): SidebarBadgeConfig | null {
  if (typeof value === "number") {
    return value > 0 ? { count: value, tone: "default" } : null;
  }
  if (!value || value.count <= 0) return null;
  return value;
}

type VsDashboardSidebarProps = {
  activePath: string;
  eyebrow?: string;
  items?: readonly DashboardNavItem[];
  badgeByKey?: Readonly<Record<string, SidebarBadgeValue>>;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  sidebarWidth?: "default" | "compact240";
};

const SECTION_ORDER: readonly DashboardNavSection[] = [
  "OVERVIEW",
  "OPERATIONS",
  "ADMINISTRATION",
  "PARTNERS",
];

const SECTION_LABELS: Record<DashboardNavSection, string> = {
  OVERVIEW: "Tổng quan",
  OPERATIONS: "Vận hành",
  ADMINISTRATION: "Thiết lập & Cấu hình",
  PARTNERS: "Đối tác",
};

export function VsDashboardSidebar({
  activePath,
  eyebrow = "Workspace",
  items,
  badgeByKey,
  isCollapsed = false,
  onToggleCollapse,
  sidebarWidth = "default",
}: Readonly<VsDashboardSidebarProps>) {
  const navigationItems = useMemo(() => items ?? [], [items]);
  const [expandedOverrides, setExpandedOverrides] = useState<Record<string, boolean>>({});

  const groupedItems = useMemo(() => {
    const map = new Map<DashboardNavSection, DashboardNavItem[]>();
    for (const section of SECTION_ORDER) {
      map.set(section, []);
    }

    for (const item of navigationItems) {
      const sec = item.section ?? "OPERATIONS";
      if (!map.has(sec)) {
        map.set(sec, []);
      }
      map.get(sec)!.push(item);
    }

    return SECTION_ORDER.map((sec) => ({
      section: sec,
      label: SECTION_LABELS[sec] ?? sec,
      items: map.get(sec) ?? [],
    })).filter((group) => group.items.length > 0);
  }, [navigationItems]);

  const sidebarWidthClass = sidebarWidth === "compact240" ? "w-60" : "w-72 2xl:w-80";

  return (
    <aside
      className={`fixed left-0 top-0 z-50 hidden h-full flex-col border-r border-[#e8b363]/20 bg-[#17201b] pt-5 text-[#f8f1e6] shadow-[18px_0_50px_rgba(232,179,99,0.22),6px_0_18px_rgba(217,140,50,0.12)] transition-all duration-300 md:flex ${
        isCollapsed ? "w-20" : sidebarWidthClass
      }`}
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_18%_10%,rgba(232,179,99,0.14),transparent_40%),linear-gradient(180deg,rgba(232,179,99,0.10)_0%,rgba(232,179,99,0.07)_50%,rgba(232,179,99,0.05)_100%),linear-gradient(180deg,rgba(255,255,255,0.05),transparent_25%)]" />

      {/* Floating edge toggle button on sidebar border */}
      {onToggleCollapse ? (
        <button
          type="button"
          onClick={onToggleCollapse}
          className="group absolute -right-3.5 top-6 z-50 flex h-7 w-7 min-h-[28px] min-w-[28px] before:absolute before:-inset-2.5 before:content-[''] before:min-w-[44px] before:min-h-[44px] items-center justify-center rounded-full border border-[#e8b363]/40 bg-[#17201b] text-[#e8b363] shadow-[0_2px_10px_rgba(0,0,0,0.35),0_0_0_1px_rgba(232,179,99,0.12)] transition-all duration-200 hover:scale-110 hover:border-[#e8b363] hover:bg-[#23352a] hover:text-[#fff8e8] hover:shadow-[0_4px_16px_rgba(232,179,99,0.35)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8b363] focus-visible:ring-offset-2 focus-visible:ring-offset-[#17201b] cursor-pointer"
          title={isCollapsed ? "Mở rộng thanh điều hướng" : "Thu gọn thanh điều hướng"}
          aria-label={isCollapsed ? "Mở rộng thanh điều hướng" : "Thu gọn thanh điều hướng"}
        >
          <VsIcon
            name="chevron_left"
            className={`text-sm transition-transform duration-300 ${
              isCollapsed ? "rotate-180" : "rotate-0"
            }`}
          />
        </button>
      ) : null}

      {/* Header section */}
      <div className={`relative mb-5 transition-all duration-300 ${isCollapsed ? "px-2" : "px-5"}`}>
        {isCollapsed ? (
          <div className="flex justify-center">
            <VietSageBrand
              variant="mark"
              priority
              className="h-11 w-11 rounded-[1.1rem] p-1.5 shadow-[0_16px_36px_rgba(0,0,0,0.18)]"
              markClassName="h-full w-full"
            />
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-center gap-3">
              <VietSageBrand
                variant="mark"
                priority
                className="h-11 w-11 shrink-0 rounded-2xl p-1.5 shadow-[0_12px_28px_rgba(0,0,0,0.22)]"
                markClassName="h-full w-full"
              />
              <span className="font-serif text-2xl font-bold leading-none tracking-[-0.03em] text-[#fff8e8]">
                VietSage
              </span>
            </div>
            {eyebrow ? (
              <div>
                <span className="inline-block rounded-full border border-[#e8b363]/30 bg-[#e8b363]/10 px-2.5 py-0.5 text-xs font-semibold uppercase tracking-[0.18em] text-[#e8b363] whitespace-nowrap">
                  {eyebrow}
                </span>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {/* Navigation items with vertical scrolling */}
      <nav
        className={`relative flex-1 space-y-5 overflow-y-auto pb-6 custom-scrollbar transition-all duration-300 ${
          isCollapsed ? "px-2" : "px-4"
        }`}
      >
        {groupedItems.map((group, groupIdx) => (
          <div key={group.section} className="space-y-1">
            {/* Section Header */}
            {!isCollapsed ? (
              <div className="px-3 pb-1 pt-2">
                <span className="text-xs font-semibold uppercase tracking-[0.16em] text-[#e8b363]/80 whitespace-nowrap">
                  {group.label}
                </span>
              </div>
            ) : groupIdx > 0 ? (
              <div className="my-2 mx-auto w-8 border-t border-[#f8f1e6]/10" />
            ) : null}

            {/* Section Items */}
            <div className="space-y-1">
              {group.items.map((item) => {
                const isActive = isNavItemActive(item.href, activePath, navigationItems);
                const badgeConfig = resolveSidebarBadge(badgeByKey?.[item.key]);
                const badge = badgeConfig?.count ?? 0;
                const isAttentionBadge = badgeConfig?.tone === "attention";
                const badgeText = badge > 99 ? "99+" : String(badge);
                const badgeDisplay = badgeConfig?.showExclamation ? `! ${badgeText}` : badgeText;
                const badgeAriaSuffix = badgeConfig?.ariaSuffix ?? "tin chưa đọc";
                const badgeToneClass = isAttentionBadge
                  ? "bg-[#d93829] text-white ring-2 ring-[#d93829]/35"
                  : "bg-[#e8b363] text-[#17201b]";
                const badgePulseClass = badgeConfig?.pulse ? "motion-safe:animate-pulse" : "";
                const subItems = item.children ?? [];
                const hasSubItems = subItems.length > 0;
                const isExpanded = hasSubItems && (expandedOverrides[item.key] ?? isActive);

                if (isCollapsed) {
                  return (
                    <div key={item.key} className="relative group flex justify-center">
                      <Link
                        href={item.href}
                        prefetch={true}
                        className={`flex h-11 w-11 items-center justify-center rounded-xl transition-all duration-200 ${
                          isActive
                            ? "bg-[#f8f1e6] text-[#17201b] shadow-[0_4px_16px_rgba(0,0,0,0.18)]"
                            : "text-[#d7cbb8] hover:bg-white/10 hover:text-[#fff8e8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8b363]"
                        }`}
                      >
                        <span
                          className={`grid h-8 w-8 place-items-center rounded-lg transition-colors ${
                            isActive
                              ? "bg-[#e8b363] text-[#17201b]"
                              : "bg-transparent text-[#e8b363] group-hover:bg-white/10"
                          }`}
                        >
                          <VsIcon name={item.icon} className="text-[18px]" />
                        </span>
                        {badge > 0 ? (
                          <span
                            className={`absolute right-0.5 top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs font-bold shadow whitespace-nowrap ${badgeToneClass} ${badgePulseClass}`}
                            aria-label={`${item.label}, ${badge} ${badgeAriaSuffix}`}
                          >
                            {badgeConfig?.showExclamation ? `!${badge > 9 ? "+" : badge}` : badgeText}
                          </span>
                        ) : null}
                      </Link>

                      {/* Tooltip / Sub-navigation flyout on hover when collapsed */}
                      {hasSubItems ? (
                        <div className="absolute left-full ml-3 top-0 z-50 hidden min-w-64 flex-col gap-1.5 rounded-2xl border border-[#e8b363]/25 bg-[#17201b] p-2.5 text-sm text-[#f8f1e6] shadow-[0_14px_36px_rgba(0,0,0,0.45)] backdrop-blur-md before:absolute before:-left-3 before:inset-y-0 before:w-3 before:content-[''] group-hover:flex hover:flex">
                          <div className="flex items-center justify-between gap-2 border-b border-[#e8b363]/15 px-3 py-2 text-sm font-semibold text-[#e8b363] whitespace-nowrap">
                            <span>{item.label}</span>
                            {badge > 0 ? (
                              <span className={`rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap ${badgeToneClass}`}>
                                {badgeDisplay}
                              </span>
                            ) : null}
                          </div>
                          {subItems.map((subItem) => {
                            const isSubActive =
                              isActive &&
                              isSubNavItemActive(subItem, item.href, activePath, subItems);
                            const subBadgeConfig =
                              resolveSidebarBadge(badgeByKey?.[`${item.key}.${subItem.key}`]) ??
                              resolveSidebarBadge(badgeByKey?.[subItem.key]);
                            const subBadge = subBadgeConfig?.count ?? 0;
                            const subBadgeDisplay =
                              subBadge > 99 ? "99+" : String(subBadge);
                            return (
                              <Link
                                key={subItem.key}
                                href={subItem.href}
                                prefetch={true}
                                className={`flex min-h-11 items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                                  isSubActive
                                    ? "bg-[#e8b363]/20 text-[#fff8e8] font-semibold border border-[#e8b363]/40"
                                    : "text-[#d7cbb8] hover:bg-white/10 hover:text-[#fff8e8]"
                                }`}
                              >
                                {subItem.icon ? (
                                  <VsIcon
                                    name={subItem.icon}
                                    className={`text-[17px] shrink-0 ${
                                      isSubActive ? "text-[#e8b363]" : "text-[#e8b363]/75"
                                    }`}
                                  />
                                ) : null}
                                <span className="min-w-0 flex-1 truncate">{subItem.label}</span>
                                {subBadge > 0 ? (
                                  <span className="rounded-full bg-[#e8b363] px-2 py-0.5 text-xs font-bold text-[#17201b] whitespace-nowrap">
                                    {subBadgeDisplay}
                                  </span>
                                ) : null}
                              </Link>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="pointer-events-none absolute left-full ml-3 top-1/2 -translate-y-1/2 z-50 hidden group-hover:flex items-center gap-2 rounded-xl border border-[#e8b363]/25 bg-[#17201b] px-3.5 py-2 text-xs font-medium text-[#f8f1e6] shadow-[0_10px_30px_rgba(0,0,0,0.35)] backdrop-blur-md whitespace-nowrap">
                          <span>{item.label}</span>
                          {badge > 0 ? (
                            <span className={`rounded-full px-1.5 py-0.5 text-xs font-bold whitespace-nowrap ${badgeToneClass}`}>
                              {badgeDisplay}
                            </span>
                          ) : null}
                        </div>
                      )}
                    </div>
                  );
                }

                return (
                  <div key={item.key} className="space-y-1">
                    <div
                      className={`group flex h-11 items-center rounded-xl transition-all duration-200 ${
                        isActive
                          ? "bg-[#f8f1e6] text-[#17201b] shadow-[0_4px_16px_rgba(0,0,0,0.18)]"
                          : "text-[#d7cbb8] hover:bg-white/10 hover:text-[#fff8e8]"
                      }`}
                    >
                      <Link
                        href={item.href}
                        prefetch={true}
                        onClick={() => {
                          if (hasSubItems) {
                            setExpandedOverrides((prev) => ({
                              ...prev,
                              [item.key]: true,
                            }));
                          }
                        }}
                        className="flex h-full min-w-0 flex-1 items-center gap-3 rounded-xl pl-3 pr-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8b363]"
                      >
                        <span
                          className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg transition-colors ${
                            isActive
                              ? "bg-[#e8b363] text-[#17201b]"
                              : "bg-white/8 text-[#e8b363] group-hover:bg-white/14"
                          }`}
                        >
                          <VsIcon name={item.icon} className="text-[18px]" />
                        </span>
                        <span className="min-w-0 flex-1 truncate text-sm font-medium whitespace-nowrap">
                          {item.label}
                        </span>
                        {badge > 0 ? (
                          <span
                            className={`ml-auto flex h-6 min-w-6 items-center justify-center gap-1 rounded-full px-1.5 text-xs font-bold shadow-sm transition-all whitespace-nowrap ${badgeToneClass} ${badgePulseClass}`}
                            aria-label={`${item.label}, ${badge} ${badgeAriaSuffix}`}
                          >
                            {badgeConfig?.showExclamation ? (
                              <>
                                <span
                                  aria-hidden="true"
                                  className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-white text-xs font-extrabold leading-none text-[#d93829]"
                                >
                                  !
                                </span>
                                <span className="pr-0.5">{badgeText}</span>
                              </>
                            ) : (
                              badgeText
                            )}
                          </span>
                        ) : null}
                      </Link>

                      {hasSubItems ? (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedOverrides((prev) => ({
                              ...prev,
                              [item.key]: !isExpanded,
                            }))
                          }
                          aria-expanded={isExpanded}
                          aria-label={
                            isExpanded
                              ? `Thu gọn mục con của ${item.label}`
                              : `Mở rộng mục con của ${item.label}`
                          }
                          className={`mr-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8b363] ${
                            isActive
                              ? "text-[#17201b]/75 hover:bg-[#17201b]/10 hover:text-[#17201b]"
                              : "text-[#e8b363]/80 hover:bg-white/10 hover:text-[#fff8e8]"
                          }`}
                        >
                          <VsIcon
                            name="expand_more"
                            className={`text-[18px] transition-transform duration-200 ${
                              isExpanded ? "rotate-180" : "rotate-0"
                            }`}
                          />
                        </button>
                      ) : null}
                    </div>

                    {hasSubItems && isExpanded ? (
                      <div
                        role="group"
                        aria-label={`Danh mục con của ${item.label}`}
                        className="ml-4 space-y-1.5 border-l border-[#e8b363]/25 pl-3 py-1"
                      >
                        {subItems.map((subItem) => {
                          const isSubActive =
                            isActive &&
                            isSubNavItemActive(subItem, item.href, activePath, subItems);
                          const subBadgeConfig =
                            resolveSidebarBadge(badgeByKey?.[`${item.key}.${subItem.key}`]) ??
                            resolveSidebarBadge(badgeByKey?.[subItem.key]);
                          const subBadge = subBadgeConfig?.count ?? 0;
                          const subBadgeDisplay =
                            subBadge > 99 ? "99+" : String(subBadge);
                          const isSubAttention = subBadgeConfig?.tone === "attention";
                          return (
                            <Link
                              key={subItem.key}
                              href={subItem.href}
                              prefetch={true}
                              aria-current={isSubActive ? "page" : undefined}
                              className={`group/sub flex min-h-11 items-center gap-2.5 rounded-xl px-3.5 py-2 text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8b363] ${
                                isSubActive
                                  ? "border border-[#e8b363]/45 bg-[#e8b363]/20 font-semibold text-[#fff8e8] shadow-2xs"
                                  : "text-[#d7cbb8]/90 hover:bg-white/8 hover:text-[#fff8e8]"
                              }`}
                            >
                              {subItem.icon ? (
                                <VsIcon
                                  name={subItem.icon}
                                  className={`text-[17px] shrink-0 transition-colors ${
                                    isSubActive
                                      ? "text-[#e8b363]"
                                      : "text-[#e8b363]/70 group-hover/sub:text-[#e8b363]"
                                  }`}
                                />
                              ) : null}
                              <span className="min-w-0 flex-1 truncate whitespace-nowrap">
                                {subItem.label}
                              </span>
                              {subBadge > 0 ? (
                                <span
                                  className={`flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-xs font-bold whitespace-nowrap ${
                                    isSubAttention
                                      ? "bg-[#d93829] text-white"
                                      : "bg-[#e8b363] text-[#17201b]"
                                  }`}
                                  aria-label={`${subItem.label}, ${subBadge} ${subBadgeConfig?.ariaSuffix ?? "đang chờ"}`}
                                >
                                  {subBadgeDisplay}
                                </span>
                              ) : isSubActive ? (
                                <span className="h-2 w-2 shrink-0 rounded-full bg-[#e8b363]" />
                              ) : null}
                            </Link>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ))}

        {groupedItems.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-white/8 px-4 py-3 text-xs text-[#d7cbb8]">
            Chưa có mục điều hướng.
          </div>
        ) : null}
      </nav>
    </aside>
  );
}
