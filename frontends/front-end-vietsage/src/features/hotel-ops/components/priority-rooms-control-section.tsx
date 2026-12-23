"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import type {
  PriorityRoomAlertItem,
  PriorityRoomBucket,
} from "@/features/hotel-ops/utils/priority-room-alerts";

type FilterBucket = "all" | PriorityRoomBucket;

type BucketStyle = {
  pillClass: string;
  dotClass: string;
  iconName: string;
};

const DEFAULT_BUCKET_STYLE: BucketStyle = {
  pillClass: "border-slate-200 bg-slate-50 text-slate-800",
  dotClass: "bg-slate-600",
  iconName: "info",
};

const BUCKET_STYLES: Record<PriorityRoomBucket, BucketStyle> = {
  overdue: {
    pillClass: "border-rose-200 bg-rose-50 text-rose-800",
    dotClass: "bg-rose-600",
    iconName: "schedule",
  },
  urgent: {
    pillClass: "border-amber-200 bg-amber-50 text-amber-800",
    dotClass: "bg-amber-600",
    iconName: "bolt",
  },
  due: {
    pillClass: "border-purple-200 bg-purple-50 text-purple-800",
    dotClass: "bg-purple-600",
    iconName: "calendar_today",
  },
  upcoming: {
    pillClass: "border-sky-200 bg-sky-50 text-sky-800",
    dotClass: "bg-sky-600",
    iconName: "flight_land",
  },
};

const DEFAULT_VISIBLE_LIMIT = 6;

export type PriorityRoomsExternalFocus = {
  query: string;
  bucket?: FilterBucket;
  seq: number;
};

export type PriorityRoomsControlSectionProps = {
  items: PriorityRoomAlertItem[];
  targetDateLabel: string;
  isFutureDate: boolean;
  canCheckInStay: boolean;
  canManageRooms: boolean;
  canManageReservations: boolean;
  externalFocus?: PriorityRoomsExternalFocus | null;
  fallbackSearchHref?: (query: string) => string;
  onInspectItem: (item: PriorityRoomAlertItem, triggerEl: HTMLElement | null) => void;
  onPrimaryAction: (item: PriorityRoomAlertItem, triggerEl: HTMLElement | null) => void;
  onCancelReservation?: (item: PriorityRoomAlertItem, triggerEl: HTMLElement | null) => void;
};

function getPrimaryActionButtonClass(item: PriorityRoomAlertItem): string {
  switch (item?.bucket) {
    case "overdue":
      return "border-rose-300 bg-rose-600 text-white hover:bg-rose-700";
    case "urgent":
      return "border-amber-300 bg-amber-600 text-white hover:bg-amber-700";
    case "due":
      return "border-purple-300 bg-purple-700 text-white hover:bg-purple-800";
    case "upcoming":
      return "border-sky-300 bg-sky-700 text-white hover:bg-sky-800";
    default:
      return "border-slate-300 bg-slate-600 text-white hover:bg-slate-700";
  }
}

function canExecutePrimaryAction(
  item: PriorityRoomAlertItem,
  permissions?: {
    canCheckInStay: boolean;
    canManageRooms: boolean;
    canManageReservations: boolean;
  },
): boolean {
  if (!item || !permissions) return false;
  switch (item.actionKind) {
    case "check-in":
      return Boolean(permissions.canCheckInStay);
    case "mark-ready":
      return Boolean(permissions.canManageRooms);
    case "assign-room":
    case "resolve-overdue":
      return Boolean(permissions.canManageReservations || permissions.canCheckInStay);
    case "manage-stay":
    case "resolve-room":
      return true;
    default:
      return false;
  }
}

function PriorityRowActions({
  item,
  permissions,
  fullWidthOnMobile,
  onPrimaryAction,
  onCancelReservation,
}: {
  item: PriorityRoomAlertItem;
  permissions: {
    canCheckInStay: boolean;
    canManageRooms: boolean;
    canManageReservations: boolean;
  };
  fullWidthOnMobile?: boolean;
  onPrimaryAction: (item: PriorityRoomAlertItem, triggerEl: HTMLElement | null) => void;
  onCancelReservation?: (item: PriorityRoomAlertItem, triggerEl: HTMLElement | null) => void;
}) {
  const canPrimary = canExecutePrimaryAction(item, permissions);
  const buttonHeight = fullWidthOnMobile ? "min-h-[42px] flex-1" : "min-h-[34px]";
  const isCancellable = Boolean(
    permissions.canManageReservations &&
      (item.reservationId || item.arrival || item.fallbackReservation) &&
      !item.stayId,
  );

  if (!canPrimary && !isCancellable) {
    return null;
  }

  return (
    <>
      {canPrimary ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onPrimaryAction(item, e.currentTarget);
          }}
          className={`inline-flex ${buttonHeight} items-center justify-center rounded-xl border px-3 py-1.5 text-xs font-bold shadow-2xs transition cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/25 ${getPrimaryActionButtonClass(item)}`}
        >
          {item.actionLabel}
        </button>
      ) : null}

      {isCancellable && onCancelReservation ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onCancelReservation(item, e.currentTarget);
          }}
          className={`inline-flex ${buttonHeight} items-center justify-center rounded-xl border border-rose-300 bg-white px-3 py-1.5 text-xs font-bold text-rose-700 hover:border-rose-400 hover:bg-rose-50 hover:text-rose-800 transition cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/20`}
          title="Hủy đặt phòng (Đưa phòng về trạng thái trống & vẫn tính cọc)"
        >
          Hủy đặt phòng
        </button>
      ) : null}
    </>
  );
}

/**
 * Displays overdue stays/arrivals, urgent prep rooms, and due pre-bookings
 * only when at least one actionable item exists.
 */
export function PriorityRoomsControlSection({
  items,
  targetDateLabel,
  isFutureDate,
  canCheckInStay,
  canManageRooms,
  canManageReservations,
  externalFocus,
  fallbackSearchHref,
  onInspectItem,
  onPrimaryAction,
  onCancelReservation,
}: PriorityRoomsControlSectionProps) {
  const permissions = useMemo(
    () => ({ canCheckInStay, canManageRooms, canManageReservations }),
    [canCheckInStay, canManageRooms, canManageReservations],
  );
  const panelId = useId();
  const sectionRef = useRef<HTMLElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const lastFocusSeqRef = useRef<number | null>(null);
  const [selectedBucket, setSelectedBucket] = useState<FilterBucket>("all");
  const [isCollapsed, setIsCollapsed] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    if (!externalFocus || lastFocusSeqRef.current === externalFocus.seq) return;
    lastFocusSeqRef.current = externalFocus.seq;
    setSelectedBucket(externalFocus.bucket ?? "all");
    setSearchQuery(externalFocus.query);
    setShowAll(false);
    setIsCollapsed(false);

    const frame = window.requestAnimationFrame(() => {
      sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      searchInputRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [externalFocus]);

  const handleToggleCollapsed = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      if (next) {
        setShowAll(false);
      }
      return next;
    });
  };

  const handleExpandBucket = (bucket: FilterBucket) => {
    setSelectedBucket(bucket);
    setShowAll(false);
    setIsCollapsed(false);
  };

  const counts = useMemo(() => {
    let overdue = 0;
    let urgent = 0;
    let due = 0;
    let upcoming = 0;
    for (const item of items) {
      if (item.bucket === "overdue") overdue += 1;
      else if (item.bucket === "urgent") urgent += 1;
      else if (item.bucket === "upcoming") upcoming += 1;
      else due += 1;
    }
    return { overdue, urgent, due, upcoming };
  }, [items]);

  const effectiveBucket: FilterBucket = selectedBucket;

  const filteredItems = useMemo(() => {
    const byBucket =
      effectiveBucket === "all"
        ? items
        : items.filter((item) => item.bucket === effectiveBucket);
    const q = searchQuery.trim().toLowerCase();
    if (!q) return byBucket;
    return byBucket.filter((item) => {
      const haystacks = [
        item.guestName,
        item.guestPhone,
        item.code,
        item.groupCode,
        item.roomNumber,
      ];
      return haystacks.some((val) => val && val.toLowerCase().includes(q));
    });
  }, [items, effectiveBucket, searchQuery]);

  if (items.length === 0) {
    return null;
  }

  const visibleItems = showAll ? filteredItems : filteredItems.slice(0, DEFAULT_VISIBLE_LIMIT);
  const hiddenCount = Math.max(0, filteredItems.length - visibleItems.length);
  const hasOverdue = counts.overdue > 0;
  const sectionTitle = isFutureDate
    ? `Kế hoạch đặt trước & Cần xử lý (${targetDateLabel})`
    : "Cần xử lý trước & Khách đặt trước";

  const summaryBuckets: Array<{
    id: PriorityRoomBucket;
    label: string;
    count: number;
    badgeClass: string;
  }> = [
    ...(counts.overdue > 0
      ? [
          {
            id: "overdue" as const,
            label: "Quá hạn",
            count: counts.overdue,
            badgeClass: "bg-rose-600 text-white",
          },
        ]
      : []),
    ...(counts.urgent > 0
      ? [
          {
            id: "urgent" as const,
            label: "Cần xử lý trước",
            count: counts.urgent,
            badgeClass: "bg-amber-600 text-white",
          },
        ]
      : []),
    ...(counts.due > 0
      ? [
          {
            id: "due" as const,
            label: "Đặt trước đến ngày",
            count: counts.due,
            badgeClass: "bg-purple-700 text-white",
          },
        ]
      : []),
    ...(counts.upcoming > 0
      ? [
          {
            id: "upcoming" as const,
            label: "Sắp đến 7 ngày",
            count: counts.upcoming,
            badgeClass: "bg-sky-700 text-white",
          },
        ]
      : []),
  ];

  const filterTabs: Array<{
    id: FilterBucket;
    label: string;
    count: number;
    badgeClass: string;
    activeClass: string;
  }> = [
    {
      id: "all",
      label: "Tất cả",
      count: items.length,
      badgeClass: "bg-blue-600 text-white",
      activeClass: "border-blue-600 bg-blue-50 text-blue-800 ring-2 ring-blue-500/15 shadow-2xs",
    },
    ...(counts.overdue > 0
      ? [
          {
            id: "overdue" as const,
            label: "Quá hạn",
            count: counts.overdue,
            badgeClass: "bg-rose-600 text-white",
            activeClass: "border-rose-600 bg-rose-50 text-rose-800 ring-2 ring-rose-500/15 shadow-2xs",
          },
        ]
      : []),
    ...(counts.urgent > 0
      ? [
          {
            id: "urgent" as const,
            label: "Cần xử lý trước",
            count: counts.urgent,
            badgeClass: "bg-amber-600 text-white",
            activeClass: "border-amber-600 bg-amber-50 text-amber-900 ring-2 ring-amber-500/15 shadow-2xs",
          },
        ]
      : []),
    {
      id: "due" as const,
      label: "Đặt trước đến ngày",
      count: counts.due,
      badgeClass: counts.due > 0 ? "bg-purple-700 text-white" : "bg-slate-200 text-slate-600",
      activeClass: "border-purple-600 bg-purple-50 text-purple-800 ring-2 ring-purple-500/15 shadow-2xs",
    },
    {
      id: "upcoming" as const,
      label: "Sắp đến 7 ngày",
      count: counts.upcoming,
      badgeClass: counts.upcoming > 0 ? "bg-sky-700 text-white" : "bg-slate-200 text-slate-600",
      activeClass: "border-sky-600 bg-sky-50 text-sky-800 ring-2 ring-sky-500/15 shadow-2xs",
    },
  ];

  return (
    <section
      ref={sectionRef}
      aria-label={sectionTitle}
      className={`overflow-hidden rounded-xl border bg-white shadow-2xs ${
        hasOverdue ? "border-rose-200/90" : "border-amber-200/90"
      }`}
    >
      <div
        className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 ${
          hasOverdue ? "bg-rose-50/45" : "bg-amber-50/45"
        } ${
          !isCollapsed
            ? hasOverdue
              ? "border-b border-rose-100"
              : "border-b border-amber-100"
            : ""
        }`}
      >
        <h2 className="min-w-0 text-sm font-bold text-slate-900 text-balance">
          <button
            type="button"
            onClick={handleToggleCollapsed}
            aria-expanded={!isCollapsed}
            aria-controls={panelId}
            className="flex flex-wrap items-center gap-2 text-left rounded-lg cursor-pointer transition hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
          >
            <span
              className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                hasOverdue ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-800"
              }`}
              aria-hidden="true"
            >
              <VsIcon name={hasOverdue ? "schedule" : "bolt"} className="text-sm" />
            </span>
            <span className="text-balance">{sectionTitle}</span>
            <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-2 py-0.5 text-xs font-bold text-slate-700 whitespace-nowrap tabular-nums">
              {items.length} mục
            </span>
          </button>
        </h2>

        <div className="flex flex-wrap items-center gap-1.5">
          {isCollapsed ? (
            <div className="flex flex-wrap items-center gap-1.5" aria-label="Tóm tắt ưu tiên">
              {summaryBuckets.map((bucket) => {
                const style = BUCKET_STYLES[bucket.id] ?? DEFAULT_BUCKET_STYLE;
                return (
                  <button
                    key={bucket.id}
                    type="button"
                    onClick={() => handleExpandBucket(bucket.id)}
                    className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 ${style.pillClass}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${style.dotClass}`} aria-hidden="true" />
                    <span>{bucket.label}</span>
                    <span
                      className={`inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-bold tabular-nums leading-none whitespace-nowrap ${bucket.badgeClass}`}
                    >
                      {bucket.count}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Lọc danh sách ưu tiên">
              {filterTabs.map((tab) => {
                const active = effectiveBucket === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setSelectedBucket(tab.id);
                      setShowAll(false);
                    }}
                    className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 ${
                      active
                        ? tab.activeClass
                        : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-bold tabular-nums leading-none whitespace-nowrap ${tab.badgeClass}`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            onClick={handleToggleCollapsed}
            aria-expanded={!isCollapsed}
            aria-controls={panelId}
            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-950 transition cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
          >
            <VsIcon name={isCollapsed ? "expand_more" : "expand_less"} className="text-sm" />
            <span>{isCollapsed ? "Mở danh sách" : "Thu gọn"}</span>
          </button>
        </div>
      </div>

      {!isCollapsed ? (
        <div id={panelId}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/50 px-3 py-2">
            <div className="relative w-full sm:max-w-xs">
              <VsIcon
                name="search"
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-slate-400"
              />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setShowAll(false);
                }}
                aria-label="Tìm theo tên khách, SĐT, mã đặt phòng hoặc số phòng"
                placeholder="Tìm tên khách, SĐT, mã đặt phòng..."
                className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-8 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setShowAll(false);
                  }}
                  aria-label="Xóa tìm kiếm"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                >
                  <VsIcon name="close" className="text-sm" />
                </button>
              ) : null}
            </div>
            {searchQuery.trim() ? (
              <span className="text-xs font-medium text-slate-600 whitespace-nowrap">
                Tìm thấy {filteredItems.length} mục phù hợp
              </span>
            ) : null}
          </div>

          {visibleItems.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-slate-500">
              {searchQuery.trim() ? (
                <div className="flex flex-col items-center gap-3">
                  <span>{`Không có khách nào khớp với "${searchQuery.trim()}".`}</span>
                  {fallbackSearchHref ? (
                    <Link
                      href={fallbackSearchHref(searchQuery.trim())}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 whitespace-nowrap"
                    >
                      <VsIcon name="search" className="text-sm" />
                      <span>Tìm toàn bộ đặt phòng</span>
                    </Link>
                  ) : null}
                </div>
              ) : (
                "Chưa có mục nào trong nhóm này."
              )}
            </div>
          ) : (
            <>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-bold uppercase tracking-wide text-slate-600">
                  <th className="w-[16%] min-w-[130px] px-4 py-3 whitespace-nowrap">Phòng</th>
                  <th className="w-[22%] min-w-[160px] px-4 py-3 whitespace-nowrap">Khách hàng</th>
                  <th className="w-[18%] min-w-[150px] px-4 py-3 whitespace-nowrap">Trạng thái</th>
                  <th className="w-[22%] min-w-[170px] px-4 py-3 whitespace-nowrap">Lịch lưu trú</th>
                  <th className="w-[22%] min-w-[190px] px-4 py-3 text-right whitespace-nowrap">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleItems.map((item) => {
                  const style = (item?.bucket && BUCKET_STYLES[item.bucket]) || DEFAULT_BUCKET_STYLE;
                  return (
                    <tr
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      onClick={(event) => onInspectItem(item, event.currentTarget)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          onInspectItem(item, event.currentTarget);
                        }
                      }}
                      className="cursor-pointer transition-colors hover:bg-slate-50/90 focus-visible:outline-2 focus-visible:outline-blue-700"
                    >
                      <td className="px-4 py-3 align-middle">
                        <div className="flex flex-col gap-0.5">
                          <span
                            className={`inline-flex w-fit items-center rounded-lg border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${
                              item.roomNumber
                                ? "border-slate-300 bg-slate-50 text-slate-900"
                                : "border-amber-300 bg-amber-50 text-amber-900"
                            }`}
                          >
                            {item.roomNumber ? `P.${item.roomNumber}` : "Chưa gán phòng"}
                          </span>
                          {item.roomTypeName ? (
                            <span className="text-xs text-slate-500 truncate max-w-[180px] text-pretty">
                              {item.roomTypeName}
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td className="px-4 py-3 align-middle">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button type="button" onClick={(event) => { event.stopPropagation(); onInspectItem(item, event.currentTarget); }} className="min-h-11 rounded text-left text-sm font-semibold text-primary hover:underline focus-visible:outline-2">
                            {item.guestName || item.roomNumber || "Chi tiết"}
                          </button>
                          {item.groupCode ? (
                            <span className="inline-flex items-center rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 whitespace-nowrap">
                              Đoàn khách
                            </span>
                          ) : item.sourceLabel ? (
                            <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 whitespace-nowrap">
                              {item.sourceLabel}
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td className="px-4 py-3 align-middle">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${style.pillClass}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${style.dotClass}`} aria-hidden="true" />
                          <span>{item.badgeLabel}</span>
                        </span>
                      </td>

                      <td className="px-4 py-3 align-middle">
                        <span className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                          {item.scheduleText}
                        </span>
                      </td>

                      <td className="px-4 py-3 align-middle text-right">
                        <div
                          className="inline-flex items-center justify-end gap-2"
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                        >
                          <PriorityRowActions
                            item={item}
                            permissions={{ canCheckInStay, canManageRooms, canManageReservations }}
                            onPrimaryAction={onPrimaryAction}
                            onCancelReservation={onCancelReservation}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="divide-y divide-slate-100 md:hidden">
            {visibleItems.map((item) => {
              const style = (item?.bucket && BUCKET_STYLES[item.bucket]) || DEFAULT_BUCKET_STYLE;
              return (
                <div
                  key={item.id}
                  onClick={() => onInspectItem(item, null)}
                  className="space-y-2 px-4 py-3 transition-colors hover:bg-slate-50/80 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded-lg border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${
                          item.roomNumber
                            ? "border-slate-300 bg-slate-50 text-slate-900"
                            : "border-amber-300 bg-amber-50 text-amber-900"
                        }`}
                      >
                        {item.roomNumber ? `P.${item.roomNumber}` : "Chưa gán phòng"}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${style.pillClass}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${style.dotClass}`} aria-hidden="true" />
                        <span>{item.badgeLabel}</span>
                      </span>
                    </div>
                    <span className="text-xs font-semibold text-slate-600 whitespace-nowrap">
                      {item.scheduleText}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-xs font-bold text-slate-900 truncate">
                        {item.guestName}
                      </span>
                      {item.groupCode ? (
                        <span className="inline-flex items-center rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 whitespace-nowrap">
                          Đoàn khách
                        </span>
                      ) : item.sourceLabel ? (
                        <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 whitespace-nowrap">
                          {item.sourceLabel}
                        </span>
                      ) : null}
                    </div>
                    {item.roomTypeName ? (
                      <span className="text-xs text-slate-500 truncate max-w-[140px] text-right">
                        {item.roomTypeName}
                      </span>
                    ) : null}
                  </div>

                  <div
                    className="flex items-center gap-2 pt-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <PriorityRowActions
                      item={item}
                      permissions={{ canCheckInStay, canManageRooms, canManageReservations }}
                      fullWidthOnMobile
                      onPrimaryAction={onPrimaryAction}
                      onCancelReservation={onCancelReservation}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {filteredItems.length > DEFAULT_VISIBLE_LIMIT ? (
            <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/50 px-4 py-2.5">
              <span className="text-xs font-medium text-slate-600">
                Đang hiển thị {visibleItems.length}/{filteredItems.length} mục
              </span>
              <button
                type="button"
                onClick={() => setShowAll((prev) => !prev)}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold text-slate-800 hover:bg-white hover:text-slate-950 transition cursor-pointer whitespace-nowrap"
              >
                <VsIcon name={showAll ? "expand_less" : "expand_more"} className="text-sm" />
                <span>
                  {showAll ? "Thu gọn bớt" : `Xem thêm ${hiddenCount} mục`}
                </span>
              </button>
            </div>
          ) : null}
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}
