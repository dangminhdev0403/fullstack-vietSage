"use client";

import { useId, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { ViDateInput } from "./vi-date-input";

export type ReportQuickRange = "7d" | "this_month" | "last_month" | "this_year";

export const REPORT_RANGE_OPTIONS: ReadonlyArray<{
  key: ReportQuickRange;
  label: string;
}> = [
  { key: "7d", label: "7 ngày qua" },
  { key: "this_month", label: "Tháng này" },
  { key: "last_month", label: "Tháng trước" },
  { key: "this_year", label: "Năm nay" },
];

export type ReportsWorkspaceHeaderProps = {
  title: string;
  hotelName?: string;
  periodLabel?: string;
  isUpdating?: boolean;
  actions?: ReactNode;
  activeRange?: ReportQuickRange | null;
  onSelectRange: (range: ReportQuickRange) => void;
  fromValue: string;
  toValue: string;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
  onSubmitCustomRange: (event: FormEvent<HTMLFormElement>) => void;
  isSubmitting?: boolean;
  extraFilterAction?: ReactNode;
};

export function ReportsWorkspaceHeader({
  title,
  hotelName,
  periodLabel,
  isUpdating = false,
  actions,
  activeRange = null,
  onSelectRange,
  fromValue,
  toValue,
  onFromChange,
  onToChange,
  onSubmitCustomRange,
  isSubmitting = false,
  extraFilterAction,
}: ReportsWorkspaceHeaderProps) {
  const fromInputId = useId();
  const toInputId = useId();

  return (
    <header className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs print:hidden dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 text-balance dark:text-white">
            {title}
          </h1>
          {(hotelName || periodLabel) && (
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-slate-600 dark:text-slate-400">
              {hotelName && (
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {hotelName}
                </span>
              )}
              {hotelName && periodLabel && (
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
              )}
              {periodLabel && (
                <span className="tabular-nums">Kỳ: {periodLabel}</span>
              )}
              {isUpdating && (
                <span className="font-semibold text-emerald-700 animate-pulse dark:text-emerald-400">
                  · Đang cập nhật…
                </span>
              )}
            </p>
          )}
        </div>

        {actions && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {actions}
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4 xl:flex-row xl:items-center xl:justify-between dark:border-slate-800">
        <div
          role="group"
          aria-label="Chọn nhanh kỳ báo cáo"
          className="inline-flex w-fit flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-100/90 p-1 dark:border-slate-800 dark:bg-slate-800/80"
        >
          {REPORT_RANGE_OPTIONS.map((opt) => {
            const active = activeRange === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                disabled={isSubmitting}
                aria-pressed={active}
                onClick={() => onSelectRange(opt.key)}
                className={`min-h-9 rounded-lg px-3 py-1.5 text-sm font-semibold whitespace-nowrap transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
                  active
                    ? "bg-emerald-800 text-white shadow-xs dark:bg-emerald-600"
                    : "text-slate-700 hover:bg-white/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <form
          onSubmit={onSubmitCustomRange}
          className="flex flex-wrap items-center gap-2 text-sm"
        >
          <label
            htmlFor={fromInputId}
            className="font-medium text-slate-600 whitespace-nowrap dark:text-slate-300"
          >
            Từ
          </label>
          <ViDateInput
            id={fromInputId}
            required
            ariaLabel="Từ ngày (dd/mm/yyyy)"
            value={fromValue}
            onChange={onFromChange}
          />
          <label
            htmlFor={toInputId}
            className="font-medium text-slate-600 whitespace-nowrap dark:text-slate-300"
          >
            đến
          </label>
          <ViDateInput
            id={toInputId}
            required
            ariaLabel="Đến ngày (dd/mm/yyyy)"
            value={toValue}
            onChange={onToChange}
          />
          <button
            type="submit"
            disabled={isSubmitting || !fromValue || !toValue || fromValue > toValue}
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-emerald-800 px-4 py-2 text-sm font-semibold text-white whitespace-nowrap transition-colors hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-700"
          >
            Lọc
          </button>
          {extraFilterAction}
        </form>
      </div>
    </header>
  );
}

export type ReportWorkspaceTab =
  | "overview"
  | "pnl"
  | "book"
  | "daily"
  | "monthly"
  | "sources"
  | "staff"
  | "demographics"
  | "inventory"
  | "deposits"
  | "saas"
  | "ota-receivables";

export type ReportClientTab = Exclude<
  ReportWorkspaceTab,
  "book" | "inventory" | "deposits" | "saas" | "ota-receivables"
>;

function isReportClientTab(tab: ReportWorkspaceTab): tab is ReportClientTab {
  return !["book", "inventory", "deposits", "saas", "ota-receivables"].includes(tab);
}

export type ReportsNavigationProps = {
  activeTab: ReportWorkspaceTab;
  pathname: string;
  from?: string;
  to?: string;
  onSelectClientTab?: (tab: ReportClientTab) => void;
};

const REVENUE_GROUP_TABS: ReadonlyArray<ReportWorkspaceTab> = [
  "book",
  "daily",
  "monthly",
  "staff",
];

const MARKET_GROUP_TABS: ReadonlyArray<ReportWorkspaceTab> = [
  "sources",
  "demographics",
];

const VIETSAGE_GROUP_TABS: ReadonlyArray<ReportWorkspaceTab> = [
  "deposits",
  "saas",
];

const PRIMARY_MOBILE_GROUPS: ReadonlyArray<{
  target: ReportWorkspaceTab;
  label: string;
  icon: string;
  matches: ReadonlyArray<ReportWorkspaceTab>;
  ownerOnly?: boolean;
}> = [
  {
    target: "overview",
    label: "Kết quả kinh doanh",
    icon: "dashboard",
    matches: ["overview", "pnl"],
  },
  {
    target: "book",
    label: "Sổ doanh thu",
    icon: "receipt_long",
    matches: REVENUE_GROUP_TABS,
  },
  {
    target: "inventory",
    label: "Sổ xuất nhập kho",
    icon: "inventory_2",
    matches: ["inventory"],
  },
  {
    target: "sources",
    label: "Kênh & Thị trường",
    icon: "hub",
    matches: MARKET_GROUP_TABS,
  },
  {
    target: "deposits",
    label: "Đối soát VietSage",
    icon: "account_balance",
    matches: VIETSAGE_GROUP_TABS,
    ownerOnly: true,
  },
  {
    target: "ota-receivables",
    label: "Công nợ từ OTA",
    icon: "receipt_long",
    matches: ["ota-receivables"],
    ownerOnly: true,
  },
];

const PERFORMANCE_SEGMENTS: ReadonlyArray<{ id: ReportWorkspaceTab; label: string; icon: string }> = [
  { id: "overview", label: "Chỉ số vận hành", icon: "dashboard" },
  { id: "pnl", label: "Báo cáo lãi lỗ", icon: "account_balance" },
];

const REVENUE_SEGMENTS: ReadonlyArray<{
  id: ReportWorkspaceTab;
  label: string;
  icon: string;
}> = [
  { id: "book", label: "Chi tiết bút toán", icon: "receipt_long" },
  { id: "daily", label: "Theo ngày", icon: "calendar_today" },
  { id: "monthly", label: "Theo tháng", icon: "table_chart" },
  { id: "staff", label: "Thu ngân & NV", icon: "badge" },
];

const MARKET_SEGMENTS: ReadonlyArray<{
  id: ReportWorkspaceTab;
  label: string;
  icon: string;
}> = [
  { id: "sources", label: "Kênh đặt phòng", icon: "hub" },
  { id: "demographics", label: "Nguồn khách & Quốc tịch", icon: "globe" },
];

export function buildReportTabHref(
  pathname: string,
  tab: ReportWorkspaceTab,
  from?: string,
  to?: string,
): string {
  const params = new URLSearchParams();
  params.set("tab", tab);
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  return `${pathname}?${params.toString()}`;
}

export function ReportsPrimaryMobileNav({
  activeTab,
  pathname,
  from,
  to,
  onSelectClientTab,
}: ReportsNavigationProps) {
  return (
    <nav
      aria-label="Danh mục báo cáo chính"
      className="flex items-center gap-1.5 overflow-x-auto rounded-2xl border border-slate-200/90 bg-slate-100/90 p-1.5 md:hidden print:hidden dark:border-slate-800 dark:bg-slate-900/80"
    >
      {PRIMARY_MOBILE_GROUPS.filter(
        (group) => !group.ownerOnly || pathname.startsWith("/owner"),
      ).map((group) => {
        const isGroupActive = group.matches.includes(activeTab);
        const className = `inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-bold transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
          isGroupActive
            ? "bg-white text-emerald-900 shadow-xs ring-1 ring-slate-200/80 dark:bg-slate-800 dark:text-emerald-300 dark:ring-slate-700"
            : "text-slate-700 hover:bg-white/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-white"
        }`;

        if (activeTab === group.target) {
          return (
            <button
              key={group.target}
              type="button"
              aria-current="page"
              className={className}
            >
              <VsIcon name={group.icon} className="text-lg" />
              <span>{group.label}</span>
            </button>
          );
        }

        if (
          !isReportClientTab(group.target) ||
          !isReportClientTab(activeTab) ||
          !onSelectClientTab
        ) {
          return (
            <Link
              key={group.target}
              href={buildReportTabHref(pathname, group.target, from, to)}
              aria-current={isGroupActive ? "page" : undefined}
              className={className}
            >
              <VsIcon name={group.icon} className="text-lg" />
              <span>{group.label}</span>
            </Link>
          );
        }

        const targetTab: ReportClientTab = group.target;
        return (
          <button
            key={group.target}
            type="button"
            aria-current={isGroupActive ? "page" : undefined}
            onClick={() => onSelectClientTab(targetTab)}
            className={className}
          >
            <VsIcon name={group.icon} className="text-lg" />
            <span>{group.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

export function ReportsGroupSegmentedBar({
  activeTab,
  pathname,
  from,
  to,
  onSelectClientTab,
}: ReportsNavigationProps) {
  const isOverviewGroup = activeTab === "overview" || activeTab === "pnl";
  const isRevenueGroup = REVENUE_GROUP_TABS.includes(activeTab);
  const isMarketGroup = MARKET_GROUP_TABS.includes(activeTab);

  if (!isOverviewGroup && !isRevenueGroup && !isMarketGroup) {
    return null;
  }

  const segments = isOverviewGroup ? PERFORMANCE_SEGMENTS : isRevenueGroup ? REVENUE_SEGMENTS : MARKET_SEGMENTS;
  const ariaLabel = isOverviewGroup ? "Chế độ xem kết quả kinh doanh" : isRevenueGroup
    ? "Chế độ xem sổ doanh thu và đối soát"
    : "Chế độ xem kênh đặt phòng và thị trường khách";

  return (
    <nav aria-label={ariaLabel} className="print:hidden">
      <div className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl border border-slate-200/90 bg-slate-100/90 p-1.5 dark:border-slate-800 dark:bg-slate-900/80">
        {segments.map((segment) => {
          const isActive = activeTab === segment.id;
          const className = `inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-sm font-bold transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
            isActive
              ? "bg-emerald-800 text-white shadow-xs dark:bg-emerald-600"
              : "text-slate-700 hover:bg-white/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
          }`;

          if (isActive) {
            return (
              <button
                key={segment.id}
                type="button"
                aria-current="page"
                className={className}
              >
                <VsIcon name={segment.icon} className="text-lg" />
                <span>{segment.label}</span>
              </button>
            );
          }

          if (
            !isReportClientTab(segment.id) ||
            !isReportClientTab(activeTab) ||
            !onSelectClientTab
          ) {
            return (
              <Link
                key={segment.id}
                href={buildReportTabHref(pathname, segment.id, from, to)}
                className={className}
              >
                <VsIcon name={segment.icon} className="text-lg" />
                <span>{segment.label}</span>
              </Link>
            );
          }

          const targetTab: ReportClientTab = segment.id;
          return (
            <button
              key={segment.id}
              type="button"
              onClick={() => onSelectClientTab(targetTab)}
              className={className}
            >
              <VsIcon name={segment.icon} className="text-lg" />
              <span>{segment.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
