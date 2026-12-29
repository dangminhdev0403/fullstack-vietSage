"use client";

import { useCallback, useState } from "react";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { useUrlTabState } from "@/core/navigation/use-url-tab-state";
import type { BreakfastScheduleResponse } from "../types/breakfast-contract";
import { formatYmdShort } from "../utils/breakfast-display";
import { BreakfastConfigTab } from "./breakfast-config-tab";
import { BreakfastMenuTab } from "./breakfast-menu-tab";
import { BreakfastScheduleTab } from "./breakfast-schedule-tab";

const BREAKFAST_SUB_TABS = ["schedule", "menu", "config"] as const;
type BreakfastSubTab = (typeof BREAKFAST_SUB_TABS)[number];

type Props = {
  hotelId: string;
  hotelName?: string;
  canManageOrders: boolean;
  canManageMenu: boolean;
};

export function BreakfastWorkspaceClient({
  hotelId,
  canManageOrders,
  canManageMenu,
}: Props) {
  const [activeTab, setActiveTab] = useUrlTabState<BreakfastSubTab>({
    param: "tab",
    values: BREAKFAST_SUB_TABS,
    defaultValue: "schedule",
  });

  const [selectedDate, setSelectedDate] = useState<string | undefined>(undefined);
  const [scheduleMeta, setScheduleMeta] = useState<{
    serviceDate: string;
    todayDate: string;
    tomorrowDate: string;
    cutoffTime: string;
    cutoffMode: "PREVIOUS_DAY" | "SAME_DAY";
    isBeforeCutoff: boolean;
  } | null>(null);
  const [externalOrderTrigger, setExternalOrderTrigger] = useState<string | null>(null);

  const handleScheduleLoaded = useCallback((data: BreakfastScheduleResponse) => {
    setScheduleMeta((prev) => {
      if (
        prev &&
        prev.serviceDate === data.serviceDate &&
        prev.todayDate === data.todayDate &&
        prev.tomorrowDate === data.tomorrowDate &&
        prev.cutoffTime === data.config.cutoffTime &&
        prev.cutoffMode === data.config.cutoffMode &&
        prev.isBeforeCutoff === data.isBeforeCutoff
      ) {
        return prev;
      }
      return {
        serviceDate: data.serviceDate,
        todayDate: data.todayDate,
        tomorrowDate: data.tomorrowDate,
        cutoffTime: data.config.cutoffTime,
        cutoffMode: data.config.cutoffMode,
        isBeforeCutoff: data.isBeforeCutoff,
      };
    });
  }, []);

  const currentServiceDate = selectedDate ?? scheduleMeta?.serviceDate ?? "";

  return (
    <main className="space-y-6 pb-16">
      {/* Page Header */}
      <header className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <h1 className="vs-display text-balance text-3xl font-bold text-[#25483f] sm:text-4xl">
          Bữa sáng đặt trước
        </h1>

        <div className="flex flex-wrap items-center gap-2.5">
          {activeTab === "schedule" && scheduleMeta ? (
            <>
              <div
                role="group"
                aria-label="Chọn ngày bữa sáng"
                className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-1 shadow-2xs"
              >
                <button
                  type="button"
                  onClick={() => setSelectedDate(scheduleMeta.todayDate)}
                  className={`min-h-9 whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition-colors ${
                    currentServiceDate === scheduleMeta.todayDate
                      ? "bg-emerald-50 text-emerald-700"
                      : "text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  Hôm nay · {formatYmdShort(scheduleMeta.todayDate)}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDate(scheduleMeta.tomorrowDate)}
                  className={`min-h-9 whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition-colors ${
                    currentServiceDate === scheduleMeta.tomorrowDate
                      ? "bg-emerald-50 text-emerald-700"
                      : "text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  Ngày mai · {formatYmdShort(scheduleMeta.tomorrowDate)}
                </button>
                <input
                  type="date"
                  value={currentServiceDate}
                  aria-label="Chọn ngày khác"
                  onChange={(e) => {
                    if (e.target.value) setSelectedDate(e.target.value);
                  }}
                  className="ml-1 min-h-9 rounded-lg border-0 bg-transparent px-2 text-sm font-medium text-slate-700 focus:outline-none"
                />
              </div>

              <span
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-semibold ${
                  scheduleMeta.isBeforeCutoff
                    ? "border-amber-200 bg-amber-50 text-amber-800"
                    : "border-slate-200 bg-slate-100 text-slate-600"
                }`}
              >
                <VsIcon name="schedule" className="text-base" />
                {scheduleMeta.isBeforeCutoff
                  ? `Chốt ${scheduleMeta.cutoffTime} ${scheduleMeta.cutoffMode === "PREVIOUS_DAY" ? "hôm trước" : "cùng ngày"}`
                  : "Đã quá giờ chốt"}
              </span>
            </>
          ) : null}

          {activeTab === "schedule" && canManageOrders ? (
            <button
              type="button"
              onClick={() => setExternalOrderTrigger("")}
              className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white shadow-xs shadow-emerald-600/20 transition-colors hover:bg-emerald-500"
            >
              <VsIcon name="add" className="text-lg" />
              Đặt hộ phòng
            </button>
          ) : null}
        </div>
      </header>

      {/* Horizontal Sub-Navigation Tabs */}
      <nav
        role="tablist"
        aria-label="Phân mục quản lý bữa sáng đặt trước"
        className="flex gap-2 overflow-x-auto border-b border-slate-200 pb-px"
      >
        {(
          [
            { key: "schedule", label: "Lịch phục vụ & Bếp", icon: "soup_kitchen" },
            { key: "menu", label: "Thực đơn sáng", icon: "restaurant_menu" },
            { key: "config", label: "Cài đặt phục vụ", icon: "tune" },
          ] as const
        ).map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.key)}
              className={`relative inline-flex min-h-11 items-center gap-2 whitespace-nowrap border-b-2 px-4 text-sm font-semibold transition-colors ${
                isActive
                  ? "border-emerald-600 text-emerald-700"
                  : "border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900"
              }`}
            >
              <VsIcon
                name={tab.icon}
                className={`text-lg ${isActive ? "text-emerald-600" : "text-slate-400"}`}
              />
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* Active Sub-Tab Panel */}
      <section role="tabpanel">
        {activeTab === "schedule" ? (
          <BreakfastScheduleTab
            hotelId={hotelId}
            serviceDate={selectedDate}
            canManage={canManageOrders}
            onScheduleLoaded={handleScheduleLoaded}
            externalOpenOrderForStayId={externalOrderTrigger}
            onConsumeExternalOrderRequest={() => setExternalOrderTrigger(null)}
          />
        ) : activeTab === "menu" ? (
          <BreakfastMenuTab hotelId={hotelId} canManage={canManageMenu} />
        ) : (
          <BreakfastConfigTab hotelId={hotelId} canManage={canManageMenu} />
        )}
      </section>
    </main>
  );
}
