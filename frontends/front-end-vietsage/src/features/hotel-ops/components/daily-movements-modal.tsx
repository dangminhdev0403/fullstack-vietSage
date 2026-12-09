"use client";

import React, { useCallback, useEffect, useId, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { ViDateTimeInput } from "@/components/ui/vi-date-input";
import { staffRoomsRepository } from "@/features/hotel-ops/repositories/staff-rooms-repository";
import { staffRoomsResource } from "@/features/hotel-ops/resources/staff-rooms-resource";
import { formatFriendlyHotelOpsError } from "@/features/hotel-ops/utils/check-in-error";
import { invalidateHotelRealtimeQueries } from "@/features/hotel-ops/utils/invalidate-hotel-realtime-queries";
import {
  addDaysYmd,
  parseHotelDatetimeToIso,
  toVietnamDatetimeLocal,
  toVietnamYmd,
} from "@/libs/vietnam-temporal";
import type {
  HotelArrival,
  HotelRoomSummary,
  HotelStaySummary,
  StayDeparture,
} from "@/features/hotel-ops/types/hotel-ops-contract";
import {
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
  showWarningAlert,
} from "@/libs/swal";

export type DailyMovementsModalProps = {
  isOpen: boolean;
  onClose: () => void;
  hotelId: string;
  businessDate?: string | null;
  todayYmd: string;
  initialTab?: "arrivals" | "departures" | "groups";
  rooms: HotelRoomSummary[];
  arrivalsList: HotelArrival[];
  onRefreshData: () => Promise<void>;
  onCheckInArrival: (arrival: HotelArrival) => void | Promise<void>;
  onCheckInGroup?: (groupCode: string) => void;
  onOpenGroupDetail?: (groupCode: string) => void;
  onPrintGroupConfirmation?: (groupCode: string) => void;
  onCheckOutStay?: (room: HotelRoomSummary, stay: HotelStaySummary) => void | Promise<void>;
  onExtendStay?: (room: HotelRoomSummary) => void | Promise<void>;
  onOpenRoomDetail?: (room: HotelRoomSummary) => void;
  onOpenArrivalDetail?: (arrival: HotelArrival) => void;
  onPrintActiveStays?: () => void;
  canCheckInStay?: boolean;
  canCheckOutStay?: boolean;
  canManageReservations?: boolean;
  canViewBilling?: boolean;
  canCheckoutBilling?: boolean;
};

type MovementTab = "arrivals" | "departures" | "groups";
type ArrivalFilter = "all" | "unassigned" | "assigned" | "checked_in";
type ArrivalScope = "day" | "upcoming";
type DepartureFilter = "all" | "due_today" | "overdue" | "checked_out";
type GroupFilter = "all" | "ready" | "partial" | "completed";

const MOVEMENTS_PAGE_SIZE = 20;
const GROUPS_PER_PAGE = 10;

export type DepartureItem = {
  room: HotelRoomSummary;
  stay: HotelStaySummary;
  status: "DUE_TODAY" | "OVERDUE" | "CHECKED_OUT";
};

function formatVnd(val?: number | string | null): string {
  if (val === null || val === undefined || val === "") return "0 ₫";
  const num = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(num)) return "0 ₫";
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(num);
}

function formatDateTimeVi(value?: string | Date | null): string {
  if (!value) return "Chưa xác định";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Chưa xác định";
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function formatDateVi(value?: string | Date | null): string {
  if (!value) return "Chưa xác định";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Chưa xác định";
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function toLocalDatetimeInput(isoStr?: string | null): string {
  return toVietnamDatetimeLocal(isoStr);
}

function fromLocalDatetimeInput(localVal: string): string {
  return parseHotelDatetimeToIso(localVal) || "";
}

export function DailyMovementsModal({
  isOpen,
  onClose,
  hotelId,
  businessDate,
  todayYmd,
  initialTab = "arrivals",
  rooms,
  arrivalsList,
  onRefreshData,
  onCheckInArrival,
  onCheckInGroup,
  onOpenGroupDetail,
  onPrintGroupConfirmation,
  onCheckOutStay,
  onExtendStay,
  onOpenRoomDetail,
  onOpenArrivalDetail,
  onPrintActiveStays,
  canCheckInStay = false,
  canCheckOutStay = false,
  canManageReservations = false,
  canViewBilling = false,
  canCheckoutBilling = false,
}: DailyMovementsModalProps) {
  const queryClient = useQueryClient();
  const titleId = useId();

  const [activeTab, setActiveTab] = useState<MovementTab>(initialTab);
  const [searchQuery, setSearchQuery] = useState("");
  const [arrivalFilter, setArrivalFilter] = useState<ArrivalFilter>("all");
  const [arrivalScope, setArrivalScope] = useState<ArrivalScope>("day");
  const [departureFilter, setDepartureFilter] = useState<DepartureFilter>("all");
  const [groupFilter, setGroupFilter] = useState<GroupFilter>("all");
  const [arrivalPage, setArrivalPage] = useState(1);
  const [departurePage, setDeparturePage] = useState(1);
  const [groupPage, setGroupPage] = useState(1);
  const [isAutoCheckInAfterAssign, setIsAutoCheckInAfterAssign] = useState(false);

  // Sub-dialog states
  const [editingArrival, setEditingArrival] = useState<HotelArrival | null>(null);
  const [assigningArrival, setAssigningArrival] = useState<HotelArrival | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Sync initial tab when modal opens
  const [previousOpening, setPreviousOpening] = useState({ isOpen, initialTab });
  if (previousOpening.isOpen !== isOpen || previousOpening.initialTab !== initialTab) {
    setPreviousOpening({ isOpen, initialTab });
    if (isOpen) {
      setActiveTab(initialTab);
      setSearchQuery("");
      setArrivalFilter("all");
      setDepartureFilter("all");
      setGroupFilter("all");
      setArrivalPage(1);
      setDeparturePage(1);
      setGroupPage(1);
      setIsAutoCheckInAfterAssign(false);
    }
  }

  // Keyboard escape: closes modal if on list
  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !editingArrival && !assigningArrival && !isSubmitting) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, editingArrival, assigningArrival, isSubmitting, onClose]);

  const targetDateYmd = businessDate || todayYmd;
  const nextDateYmd = useMemo(() => addDaysYmd(targetDateYmd, 1), [targetDateYmd]);
  const upcomingEndYmd = useMemo(() => addDaysYmd(targetDateYmd, 365), [targetDateYmd]);
  const groupWindowEndYmd = useMemo(() => addDaysYmd(targetDateYmd, 7), [targetDateYmd]);
  const trimmedSearch = searchQuery.trim();
  const resource = useMemo(() => staffRoomsResource.bind({ hotelId }), [hotelId]);

  const arrivalsQuery = useQuery({
    ...resource.queries.arrivals.options({
      from: targetDateYmd,
      to: arrivalScope === "upcoming" ? upcomingEndYmd : nextDateYmd,
      arrivalStatus: arrivalFilter === "all" ? undefined : arrivalFilter,
      q: trimmedSearch || undefined,
      page: arrivalPage,
      limit: MOVEMENTS_PAGE_SIZE,
    }),
    enabled: isOpen,
    placeholderData: keepPreviousData,
  });

  const departuresQuery = useQuery({
    ...resource.queries.departures.options({
      date: targetDateYmd,
      status: departureFilter === "all" ? undefined : departureFilter,
      q: trimmedSearch || undefined,
      page: departurePage,
      limit: MOVEMENTS_PAGE_SIZE,
    }),
    enabled: isOpen,
    placeholderData: keepPreviousData,
  });

  const groupsQuery = useQuery({
    ...resource.queries.arrivalGroups.options({
      from: trimmedSearch ? undefined : targetDateYmd,
      to: trimmedSearch ? undefined : groupWindowEndYmd,
      groupStatus: groupFilter === "all" ? undefined : groupFilter,
      q: trimmedSearch || undefined,
      page: groupPage,
      limit: GROUPS_PER_PAGE,
    }),
    enabled: isOpen,
    placeholderData: keepPreviousData,
  });

  const pagedArrivals = arrivalsQuery.data?.items ?? [];
  const arrivalsTotal = arrivalsQuery.data?.total ?? 0;
  const arrivalsTotalPages = Math.max(1, Math.ceil(arrivalsTotal / MOVEMENTS_PAGE_SIZE));

  const pagedDepartures = departuresQuery.data?.items ?? [];
  const departuresTotal = departuresQuery.data?.total ?? 0;
  const departuresTotalPages = Math.max(1, Math.ceil(departuresTotal / MOVEMENTS_PAGE_SIZE));

  const pagedGroups = groupsQuery.data?.items ?? [];
  const groupsTotal = groupsQuery.data?.total ?? 0;
  const groupTotalPages = Math.max(1, Math.ceil(groupsTotal / GROUPS_PER_PAGE));

  useEffect(() => {
    if (arrivalsQuery.data && !arrivalsQuery.isFetching && arrivalPage > arrivalsTotalPages) {
      queueMicrotask(() => setArrivalPage(arrivalsTotalPages));
    }
  }, [arrivalsQuery.data, arrivalsQuery.isFetching, arrivalPage, arrivalsTotalPages]);

  useEffect(() => {
    if (departuresQuery.data && !departuresQuery.isFetching && departurePage > departuresTotalPages) {
      queueMicrotask(() => setDeparturePage(departuresTotalPages));
    }
  }, [departuresQuery.data, departuresQuery.isFetching, departurePage, departuresTotalPages]);

  useEffect(() => {
    if (groupsQuery.data && !groupsQuery.isFetching && groupPage > groupTotalPages) {
      queueMicrotask(() => setGroupPage(groupTotalPages));
    }
  }, [groupsQuery.data, groupsQuery.isFetching, groupPage, groupTotalPages]);

  const roomById = useMemo(() => new Map(rooms.map((room) => [room.id, room])), [rooms]);

  // Handle Quick Check-In
  const handleQuickCheckIn = useCallback(
    async (arrival: HotelArrival) => {
      if (!arrival.roomId) {
        setIsAutoCheckInAfterAssign(true);
        setAssigningArrival(arrival);
        return;
      }
      onCheckInArrival(arrival);
    },
    [onCheckInArrival],
  );

  // Open Departure Room Detail (on-demand lookup if room is outside current room-map page)
  const handleOpenDepartureDetail = useCallback(
    async (departure: StayDeparture) => {
      if (!onOpenRoomDetail) return;
      const cached = roomById.get(departure.roomId);
      if (cached && cached.activeStay?.id === departure.id) {
        onOpenRoomDetail(cached);
        return;
      }
      setIsSubmitting(true);
      try {
        const room = await staffRoomsRepository.getDepartureRoom(hotelId, departure.id);
        onOpenRoomDetail(room);
      } catch (err) {
        await showErrorAlert("Không thể tải chi tiết phòng", formatFriendlyHotelOpsError(err));
      } finally {
        setIsSubmitting(false);
      }
    },
    [hotelId, onOpenRoomDetail, roomById],
  );

  // Handle Quick Check-Out Stay
  const handleQuickCheckOut = useCallback(
    async (departure: StayDeparture) => {
      if (!canCheckOutStay && !canCheckoutBilling) return;

      const roomLabel = departure.roomNumber || departure.roomId;
      const res = await showConfirmDialog({
        title: `Trả phòng Phòng ${roomLabel}?`,
        details: [
          { label: "Khách", value: departure.guestDisplayName || "Khách lưu trú" },
          { label: "Hạn trả", value: formatDateTimeVi(departure.plannedCheckOutAt) },
        ],
        text: "Phòng chuyển sang Chờ dọn.",
        confirmText: "Xác nhận trả phòng",
        cancelText: "Hủy bỏ",
        confirmVariant: "danger",
      });

      if (!res.isConfirmed) return;

      setIsSubmitting(true);
      try {
        await staffRoomsRepository.checkOutStay(hotelId, departure.id, {
          nextRoomStatus: "PROCESSING",
        });
        await invalidateHotelRealtimeQueries(queryClient, hotelId);
        await onRefreshData();
        await showSuccessAlert(
          "Trả phòng thành công",
          `Phòng ${roomLabel} đã hoàn tất trả phòng và chuyển sang trạng thái chờ dọn.`,
        );
      } catch (err) {
        await showErrorAlert(
          "Không thể trả phòng",
          formatFriendlyHotelOpsError(err),
        );
      } finally {
        setIsSubmitting(false);
      }
    },
    [hotelId, queryClient, onRefreshData, canCheckOutStay, canCheckoutBilling],
  );

  if (!isOpen) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/60 backdrop-blur-xs p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isSubmitting && !editingArrival && !assigningArrival) {
          onClose();
        }
      }}
    >
      <div className="relative my-auto flex flex-col w-full max-w-[96vw] 2xl:max-w-[1600px] xl:max-w-[1440px] max-h-[92vh] rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden text-left">

            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-5 sm:px-7 py-4 shrink-0">
              <div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-sky-100 text-sky-800 border border-sky-200 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider whitespace-nowrap">
                    <VsIcon name="calendar_today" className="text-sm" />
                    <span>Ngày vận hành: {formatDateVi(targetDateYmd)}</span>
                  </span>
                  {businessDate && businessDate !== todayYmd ? (
                    <span className="rounded-lg bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 text-xs font-bold whitespace-nowrap">
                      Xem ngày chỉ định
                    </span>
                  ) : null}
                </div>
                <h2 id={titleId} className="vs-display mt-1 text-xl sm:text-2xl font-black text-slate-900 text-balance">
                  Danh sách khách đến / khách đi trong ngày
                </h2>
                <p className="text-xs text-slate-500 text-pretty">
                  Theo dõi và thực hiện nhận phòng, trả phòng, gán/tráo phòng hoặc chỉnh sửa thông tin đặt phòng trực tiếp.
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {onPrintActiveStays ? (
                  <button
                    type="button"
                    onClick={onPrintActiveStays}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 px-3.5 text-xs font-bold shadow-2xs transition cursor-pointer min-h-[40px] whitespace-nowrap"
                    title="In danh sách khách đang lưu trú tại khách sạn"
                  >
                    <VsIcon name="print" className="text-base text-slate-500" />
                    <span>In danh sách lưu trú</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-200 hover:text-slate-700 transition cursor-pointer"
                  aria-label="Đóng hộp thoại"
                >
                  <VsIcon name="close" className="text-xl" />
                </button>
              </div>
            </div>

            {/* Tab Switcher & Filters */}
            <div className="border-b border-slate-200 bg-white px-5 sm:px-7 py-3 shrink-0 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              {/* Tabs */}
              <div className="inline-flex h-11 items-center rounded-xl border border-slate-200 bg-slate-100 p-1 shadow-2xs">
                <button
                  type="button"
                  onClick={() => setActiveTab("arrivals")}
                  className={`inline-flex h-full items-center gap-2 rounded-lg px-3.5 text-xs sm:text-sm font-bold transition cursor-pointer ${
                    activeTab === "arrivals"
                      ? "bg-white text-emerald-800 shadow-xs font-black border border-slate-200"
                      : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
                  }`}
                >
                  <VsIcon name="login" className="text-base text-emerald-600" />
                  <span>{arrivalScope === "upcoming" ? "Khách đặt sắp tới" : "Khách đến trong ngày"}</span>
                  <span className="rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5 text-xs font-black tabular-nums">
                    {arrivalsTotal}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("departures")}
                  className={`inline-flex h-full items-center gap-2 rounded-lg px-3.5 text-xs sm:text-sm font-bold transition cursor-pointer ${
                    activeTab === "departures"
                      ? "bg-white text-amber-900 shadow-xs font-black border border-slate-200"
                      : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
                  }`}
                >
                  <VsIcon name="logout" className="text-base text-amber-600" />
                  <span>Khách đi trong ngày</span>
                  <span className="rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-xs font-black tabular-nums">
                    {departuresTotal}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("groups")}
                  className={`inline-flex h-full items-center gap-2 rounded-lg px-3.5 text-xs sm:text-sm font-bold transition cursor-pointer whitespace-nowrap ${
                    activeTab === "groups"
                      ? "bg-white text-purple-900 shadow-xs font-black border border-slate-200"
                      : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
                  }`}
                >
                  <VsIcon name="groups" className="text-base text-purple-600" />
                  <span>Đoàn khách</span>
                  <span className="rounded-full bg-purple-100 text-purple-800 px-2 py-0.5 text-xs font-black tabular-nums">
                    {groupsTotal}
                  </span>
                </button>
              </div>

              {/* Search & Status Filters */}
              <div className="flex flex-wrap items-center gap-2.5 flex-1 max-w-xl md:justify-end">
                <div className="relative flex-1 min-w-[200px]">
                  <VsIcon
                    name="search"
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-base text-slate-400"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setArrivalPage(1);
                      setDeparturePage(1);
                      setGroupPage(1);
                    }}
                    placeholder={
                      activeTab === "arrivals"
                        ? "Tìm tên khách, SĐT, số phòng, mã đặt..."
                        : activeTab === "groups"
                          ? "Tìm mã đoàn, trưởng đoàn, SĐT, số phòng..."
                          : "Tìm tên khách, số phòng, SĐT..."
                    }
                    className="h-10 w-full rounded-xl border border-slate-300 pl-9 pr-3 text-xs sm:text-sm font-semibold text-slate-800 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery("");
                        setArrivalPage(1);
                        setDeparturePage(1);
                        setGroupPage(1);
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      <VsIcon name="close" className="text-sm" />
                    </button>
                  ) : null}
                </div>

                {activeTab === "arrivals" ? (
                  <>
                    <select
                      aria-label="Phạm vi ngày nhận phòng"
                      value={arrivalScope}
                      onChange={(e) => {
                        setArrivalScope(e.target.value as ArrivalScope);
                        setArrivalPage(1);
                      }}
                      className="h-10 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 shadow-2xs focus:border-sky-600 focus:outline-none"
                    >
                      <option value="day">Trong ngày</option>
                      <option value="upcoming">Tất cả sắp tới</option>
                    </select>
                    <select
                      aria-label="Trạng thái gán phòng"
                      value={arrivalFilter}
                      onChange={(e) => {
                        setArrivalFilter(e.target.value as ArrivalFilter);
                        setArrivalPage(1);
                      }}
                      className="h-10 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 shadow-2xs focus:border-sky-600 focus:outline-none"
                    >
                      <option value="all">Tất cả trạng thái</option>
                      <option value="unassigned">Chưa gán phòng</option>
                      <option value="assigned">Đã gán phòng</option>
                      <option value="checked_in">Đã nhận phòng (IN)</option>
                    </select>
                  </>
                ) : activeTab === "groups" ? (
                  <select
                    value={groupFilter}
                    onChange={(e) => { setGroupFilter(e.target.value as GroupFilter); setGroupPage(1); }}
                    className="h-10 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 shadow-2xs focus:border-sky-600 focus:outline-none"
                  >
                    <option value="all">Tất cả đoàn</option>
                    <option value="ready">Chờ nhận phòng</option>
                    <option value="partial">Đang nhận dở</option>
                    <option value="completed">Đã nhận đủ phòng</option>
                  </select>
                ) : (
                  <select
                    value={departureFilter}
                    onChange={(e) => {
                      setDepartureFilter(e.target.value as DepartureFilter);
                      setDeparturePage(1);
                    }}
                    className="h-10 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 shadow-2xs focus:border-sky-600 focus:outline-none"
                  >
                    <option value="all">Tất cả tình trạng</option>
                    <option value="due_today">Chờ trả phòng hôm nay</option>
                    <option value="overdue">Quá hạn trả phòng</option>
                    <option value="checked_out">Đã trả phòng</option>
                  </select>
                )}
              </div>
            </div>

            {/* Content Body: Clean Tables with zero overflow */}
            <div className="flex-1 overflow-y-auto overflow-x-auto p-4 sm:p-6">
              {activeTab === "arrivals" ? (
                /* TAB 1: ARRIVALS TABLE */
                arrivalsQuery.isLoading ? (
                  <div className="flex flex-col items-center justify-center py-16 text-center text-slate-500">
                    <p className="text-sm font-semibold text-slate-600">Đang tải danh sách khách đến...</p>
                  </div>
                ) : pagedArrivals.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 text-center text-slate-500 bg-slate-50/60 rounded-2xl border border-dashed border-slate-200">
                    <VsIcon name="login" className="text-4xl text-slate-300 mb-2" />
                    <p className="text-sm font-bold text-slate-700">Không có khách đến trong ngày phù hợp</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Kiểm tra lại bộ lọc tìm kiếm hoặc xem các ngày khác trên sơ đồ phòng.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="overflow-hidden rounded-2xl border border-slate-200 shadow-2xs bg-white">
                      <table className="w-full border-collapse text-left">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wider text-slate-500">
                            <th scope="col" className="px-4 py-3 sm:px-5">Khách / Phòng</th>
                            <th scope="col" className="hidden px-4 py-3 whitespace-nowrap sm:table-cell">Giờ đến</th>
                            <th scope="col" className="px-4 py-3 whitespace-nowrap">Trạng thái</th>
                            <th scope="col" className="px-4 py-3 text-right whitespace-nowrap sm:px-5">Thao tác</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {pagedArrivals.map((arrival) => {
                            const isCheckedIn = arrival.status === "CHECKED_IN";
                            const assignedRoom = arrival.roomId ? roomById.get(arrival.roomId) : undefined;
                            const physicalStatus = (assignedRoom?.physicalStatus || assignedRoom?.status || "").toUpperCase();
                            const hasActiveStay = Boolean(assignedRoom?.activeStay && !assignedRoom.activeStay.checkedOutAt);
                            const roomReady = assignedRoom ? (physicalStatus === "AVAILABLE" && !hasActiveStay) : true;
                            const readinessLabel = assignedRoom
                              ? hasActiveStay || physicalStatus === "OCCUPIED"
                                ? "Chưa trả phòng"
                                : ["PROCESSING", "DIRTY"].includes(physicalStatus)
                                  ? "Chờ dọn"
                                  : ["BLOCKED", "MAINTENANCE", "OUT_OF_SERVICE"].includes(physicalStatus)
                                    ? "Phòng bị chặn"
                                    : roomReady ? "Đã gán phòng" : "Cần kiểm tra phòng"
                              : "Đã gán phòng";
                            return (
                              <tr key={arrival.id} className="transition-colors hover:bg-sky-50/60">
                                {/* Khách / Phòng */}
                                <td className="px-4 py-3 align-middle sm:px-5">
                                  <button
                                    type="button"
                                    onClick={() => onOpenArrivalDetail?.(arrival)}
                                    className="flex min-h-11 flex-col justify-center text-left font-bold text-slate-900 hover:text-sky-800 hover:underline focus-visible:outline-2"
                                  >
                                    <span className="text-sm">{arrival.guestDisplayName}</span>
                                    <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs font-medium text-slate-600">
                                      {arrival.room?.roomNumber ? (
                                        <span className="font-semibold text-emerald-800">Phòng {arrival.room.roomNumber}</span>
                                      ) : (
                                        <span className="font-semibold text-amber-800">Chưa gán phòng</span>
                                      )}
                                      <span className="sm:hidden tabular-nums">· {formatDateTimeVi(arrival.plannedCheckInAt)}</span>
                                    </span>
                                  </button>
                                </td>

                                {/* Giờ đến */}
                                <td className="hidden px-4 py-3 align-middle whitespace-nowrap text-xs font-semibold tabular-nums text-slate-700 sm:table-cell">
                                  {formatDateTimeVi(arrival.plannedCheckInAt)}
                                </td>

                                {/* Trạng thái */}
                                <td className="px-4 py-3 align-middle whitespace-nowrap">
                                  {isCheckedIn ? (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 px-3 py-0.5 text-xs font-bold whitespace-nowrap">
                                      <VsIcon name="check" className="text-xs" />
                                      <span>Đã nhận phòng</span>
                                    </span>
                                  ) : arrival.roomId ? (
                                    <span className={`inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-xs font-bold whitespace-nowrap ${roomReady ? "bg-blue-100 text-blue-800" : "bg-amber-100 text-amber-900"}`}>
                                      <span>{readinessLabel}</span>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-800 px-3 py-0.5 text-xs font-bold whitespace-nowrap">
                                      <span>Chờ xếp phòng</span>
                                    </span>
                                  )}
                                </td>

                                {/* Thao tác */}
                                <td className="px-4 py-3 align-middle text-right whitespace-nowrap sm:px-5">
                                  {!isCheckedIn && canCheckInStay ? (
                                    <button
                                      type="button"
                                      onClick={() => void handleQuickCheckIn(arrival)}
                                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white px-3 text-xs font-bold shadow-2xs transition cursor-pointer whitespace-nowrap"
                                    >
                                      <VsIcon name="login" className="text-sm" />
                                      <span>Nhận phòng</span>
                                    </button>
                                  ) : null}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {arrivalsTotalPages > 1 ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-medium tabular-nums text-slate-600">
                          {(arrivalPage - 1) * MOVEMENTS_PAGE_SIZE + 1}–{Math.min(arrivalPage * MOVEMENTS_PAGE_SIZE, arrivalsTotal)} / {arrivalsTotal} khách đến
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={arrivalPage <= 1 || arrivalsQuery.isFetching}
                            onClick={() => setArrivalPage((p) => Math.max(1, p - 1))}
                            aria-label="Trang trước"
                            className="inline-flex h-8 min-w-[32px] items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                          >
                            <VsIcon name="chevron_left" className="text-sm" />
                          </button>
                          <span className="px-2 text-xs font-bold tabular-nums text-slate-700">
                            Trang {arrivalPage} / {arrivalsTotalPages}
                          </span>
                          <button
                            type="button"
                            disabled={arrivalPage >= arrivalsTotalPages || arrivalsQuery.isFetching}
                            onClick={() => setArrivalPage((p) => Math.min(arrivalsTotalPages, p + 1))}
                            aria-label="Trang sau"
                            className="inline-flex h-8 min-w-[32px] items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                          >
                            <VsIcon name="chevron_right" className="text-sm" />
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                )
              ) : activeTab === "groups" ? (
                /* TAB 3: GROUPS TABLE */
                groupsQuery.isLoading ? (
                  <div className="flex flex-col items-center justify-center py-16 text-center text-slate-500">
                    <p className="text-sm font-semibold text-slate-600">Đang tải danh sách đoàn khách...</p>
                  </div>
                ) : pagedGroups.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 text-center text-slate-500 bg-slate-50/60 rounded-2xl border border-dashed border-slate-200">
                    <VsIcon name="groups" className="text-4xl text-slate-300 mb-2" />
                    <p className="text-sm font-bold text-slate-700">Không có đoàn khách phù hợp</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="overflow-hidden rounded-2xl border border-slate-200 shadow-2xs bg-white">
                      <table className="w-full border-collapse text-left">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wider text-slate-500">
                            <th scope="col" className="px-4 py-3 sm:px-5">Đoàn khách</th>
                            <th scope="col" className="px-4 py-3 whitespace-nowrap">Số phòng</th>
                            <th scope="col" className="hidden px-4 py-3 whitespace-nowrap sm:table-cell">Lịch trình</th>
                            <th scope="col" className="px-4 py-3 whitespace-nowrap">Tình trạng</th>
                            <th scope="col" className="px-4 py-3 text-right whitespace-nowrap sm:px-5">Thao tác</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {pagedGroups.map((group) => {
                            const isCompleted = group.checkedInRooms === group.totalRooms;
                            const isPartial = group.checkedInRooms > 0 && !isCompleted;
                            const canCheckInGroup = canCheckInStay && !isCompleted && group.arrivingRooms > 0;

                            return (
                              <tr key={group.groupCode} className="transition-colors hover:bg-purple-50/50">
                                {/* Đoàn khách */}
                                <td className="px-4 py-3 align-middle sm:px-5">
                                  <button
                                    type="button"
                                    onClick={() => onOpenGroupDetail?.(group.groupCode)}
                                    className="flex min-h-11 flex-col justify-center text-left hover:underline focus-visible:outline-2"
                                  >
                                    <span className="font-bold text-slate-900 text-sm hover:text-purple-900 transition-colors">
                                      {group.leadGuestName}
                                    </span>
                                    <span className="mt-0.5 inline-flex w-fit items-center rounded-md border border-purple-200 bg-purple-50 px-1.5 py-0.5 font-mono text-xs font-bold text-purple-700 whitespace-nowrap">
                                      #{group.groupCode}
                                    </span>
                                  </button>
                                </td>

                                {/* Số phòng */}
                                <td className="px-4 py-3 align-middle whitespace-nowrap">
                                  <span className="text-sm font-bold tabular-nums text-slate-800">{group.totalRooms} phòng</span>
                                  {group.unassignedRoomCount > 0 ? (
                                    <span className="ml-2 inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-xs font-semibold text-amber-800 whitespace-nowrap">
                                      {group.unassignedRoomCount} chưa gán
                                    </span>
                                  ) : null}
                                </td>

                                {/* Lịch trình */}
                                <td className="hidden px-4 py-3 align-middle whitespace-nowrap text-xs font-semibold tabular-nums text-slate-700 sm:table-cell">
                                  {formatDateVi(group.earliestCheckInAt)} → {formatDateVi(group.latestCheckOutAt)}
                                </td>

                                {/* Tình trạng */}
                                <td className="px-4 py-3 align-middle whitespace-nowrap">
                                  {isCompleted ? (
                                    <span className="inline-flex items-center rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 px-3 py-0.5 text-xs font-bold whitespace-nowrap">
                                      Đã nhận đủ phòng
                                    </span>
                                  ) : isPartial ? (
                                    <span className="inline-flex items-center rounded-full bg-purple-100 text-purple-800 border border-purple-200 px-3 py-0.5 text-xs font-bold whitespace-nowrap">
                                      Đang nhận {group.checkedInRooms}/{group.totalRooms}
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center rounded-full bg-sky-100 text-sky-800 border border-sky-200 px-3 py-0.5 text-xs font-bold whitespace-nowrap">
                                      Chờ nhận phòng
                                    </span>
                                  )}
                                </td>

                                {/* Thao tác */}
                                <td className="px-4 py-3 align-middle text-right whitespace-nowrap sm:px-5">
                                  <div className="inline-flex items-center justify-end gap-2">
                                    {canCheckInGroup && onCheckInGroup ? (
                                      <button
                                        type="button"
                                        onClick={() => onCheckInGroup(group.groupCode)}
                                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-purple-700 hover:bg-purple-800 text-white px-3 text-xs font-bold shadow-2xs transition cursor-pointer whitespace-nowrap"
                                      >
                                        <VsIcon name="badge" className="text-sm" />
                                        <span>Check-in đoàn</span>
                                      </button>
                                    ) : null}
                                    {onPrintGroupConfirmation ? (
                                      <button
                                        type="button"
                                        onClick={() => onPrintGroupConfirmation(group.groupCode)}
                                        className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 px-2.5 text-xs font-bold shadow-2xs transition cursor-pointer whitespace-nowrap"
                                        title="In xác nhận đoàn"
                                      >
                                        <VsIcon name="print" className="text-sm text-slate-500" />
                                        <span>In</span>
                                      </button>
                                    ) : null}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {groupTotalPages > 1 ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-medium tabular-nums text-slate-600">
                          {(groupPage - 1) * GROUPS_PER_PAGE + 1}–{Math.min(groupPage * GROUPS_PER_PAGE, groupsTotal)} / {groupsTotal} đoàn
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={groupPage <= 1 || groupsQuery.isFetching}
                            onClick={() => setGroupPage((p) => Math.max(1, p - 1))}
                            aria-label="Trang trước"
                            className="inline-flex h-8 min-w-[32px] items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                          >
                            <VsIcon name="chevron_left" className="text-sm" />
                          </button>
                          <span className="px-2 text-xs font-bold tabular-nums text-slate-700">
                            Trang {groupPage} / {groupTotalPages}
                          </span>
                          <button
                            type="button"
                            disabled={groupPage >= groupTotalPages || groupsQuery.isFetching}
                            onClick={() => setGroupPage((p) => Math.min(groupTotalPages, p + 1))}
                            aria-label="Trang sau"
                            className="inline-flex h-8 min-w-[32px] items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                          >
                            <VsIcon name="chevron_right" className="text-sm" />
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                )
              ) : (
                /* TAB 2: DEPARTURES TABLE */
                departuresQuery.isLoading ? (
                  <div className="flex flex-col items-center justify-center py-16 text-center text-slate-500">
                    <p className="text-sm font-semibold text-slate-600">Đang tải danh sách khách đi...</p>
                  </div>
                ) : pagedDepartures.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 text-center text-slate-500 bg-slate-50/60 rounded-2xl border border-dashed border-slate-200">
                    <VsIcon name="logout" className="text-4xl text-slate-300 mb-2" />
                    <p className="text-sm font-bold text-slate-700">Không có khách đi trong ngày phù hợp</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Không có phòng nào lên lịch trả phòng hoặc quá hạn vào ngày vận hành đã chọn.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="overflow-hidden rounded-2xl border border-slate-200 shadow-2xs bg-white">
                      <table className="w-full border-collapse text-left">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wider text-slate-500">
                            <th scope="col" className="px-4 py-3 sm:px-5">Khách / Phòng</th>
                            <th scope="col" className="hidden px-4 py-3 whitespace-nowrap sm:table-cell">Hạn trả phòng</th>
                            <th scope="col" className="px-4 py-3 whitespace-nowrap">Tình trạng</th>
                            <th scope="col" className="px-4 py-3 text-right whitespace-nowrap sm:px-5">Thao tác</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {pagedDepartures.map((departure) => {
                            const isCheckedOut = departure.status === "CHECKED_OUT" || Boolean(departure.checkedOutAt);
                            const isOverdue = departure.status === "OVERDUE";

                            return (
                              <tr key={departure.id} className="transition-colors hover:bg-amber-50/50">
                                {/* Khách / Phòng */}
                                <td className="px-4 py-3 align-middle sm:px-5">
                                  <button
                                    type="button"
                                    onClick={() => void handleOpenDepartureDetail(departure)}
                                    className="flex min-h-11 flex-col justify-center text-left font-bold text-slate-900 hover:text-amber-900 hover:underline focus-visible:outline-2"
                                  >
                                    <span className="text-sm">{departure.guestDisplayName || "Khách lưu trú"}</span>
                                    <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs font-medium text-slate-600">
                                      <span className="font-semibold text-slate-700">Phòng {departure.roomNumber || departure.roomId}</span>
                                      <span className="sm:hidden tabular-nums">· {formatDateTimeVi(departure.plannedCheckOutAt)}</span>
                                    </span>
                                  </button>
                                </td>

                                {/* Hạn trả phòng */}
                                <td className="hidden px-4 py-3 align-middle whitespace-nowrap text-xs font-semibold tabular-nums text-slate-700 sm:table-cell">
                                  {formatDateTimeVi(departure.plannedCheckOutAt)}
                                </td>

                                {/* Tình trạng */}
                                <td className="px-4 py-3 align-middle whitespace-nowrap">
                                  {isCheckedOut ? (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 text-slate-700 px-3 py-0.5 text-xs font-bold whitespace-nowrap">
                                      <span>Đã trả phòng</span>
                                    </span>
                                  ) : isOverdue ? (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 text-rose-800 border border-rose-300 px-3 py-0.5 text-xs font-bold whitespace-nowrap">
                                      <VsIcon name="priority_high" className="text-xs" />
                                      <span>Quá hạn trả phòng</span>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-900 border border-amber-300 px-3 py-0.5 text-xs font-bold whitespace-nowrap">
                                      <VsIcon name="schedule" className="text-xs" />
                                      <span>Chờ trả phòng</span>
                                    </span>
                                  )}
                                </td>

                                {/* Thao tác */}
                                <td className="px-4 py-3 align-middle text-right whitespace-nowrap sm:px-5">
                                  {!isCheckedOut && (canCheckOutStay || canCheckoutBilling) ? (
                                    <button
                                      type="button"
                                      onClick={() => void handleQuickCheckOut(departure)}
                                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white px-3 text-xs font-bold shadow-2xs transition cursor-pointer whitespace-nowrap"
                                    >
                                      <VsIcon name="logout" className="text-sm" />
                                      <span>Trả phòng</span>
                                    </button>
                                  ) : null}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {departuresTotalPages > 1 ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-medium tabular-nums text-slate-600">
                          {(departurePage - 1) * MOVEMENTS_PAGE_SIZE + 1}–{Math.min(departurePage * MOVEMENTS_PAGE_SIZE, departuresTotal)} / {departuresTotal} khách đi
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={departurePage <= 1 || departuresQuery.isFetching}
                            onClick={() => setDeparturePage((p) => Math.max(1, p - 1))}
                            aria-label="Trang trước"
                            className="inline-flex h-8 min-w-[32px] items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                          >
                            <VsIcon name="chevron_left" className="text-sm" />
                          </button>
                          <span className="px-2 text-xs font-bold tabular-nums text-slate-700">
                            Trang {departurePage} / {departuresTotalPages}
                          </span>
                          <button
                            type="button"
                            disabled={departurePage >= departuresTotalPages || departuresQuery.isFetching}
                            onClick={() => setDeparturePage((p) => Math.min(departuresTotalPages, p + 1))}
                            aria-label="Trang sau"
                            className="inline-flex h-8 min-w-[32px] items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                          >
                            <VsIcon name="chevron_right" className="text-sm" />
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                )
              )}
            </div>
      </div>

      {/* Sub-Modal: Sửa thông tin booking */}
      {editingArrival ? (
        <EditBookingSubModal
          arrival={editingArrival}
          hotelId={hotelId}
          onClose={() => setEditingArrival(null)}
          onSuccess={async () => {
            setEditingArrival(null);
            await invalidateHotelRealtimeQueries(queryClient, hotelId);
            await onRefreshData();
          }}
        />
      ) : null}

      {/* Sub-Modal: Gán phòng / Tráo phòng */}
      {assigningArrival ? (
        <AssignOrSwapRoomSubModal
          arrival={assigningArrival}
          hotelId={hotelId}
          rooms={rooms}
          otherArrivals={(pagedArrivals.length > 0 ? pagedArrivals : arrivalsList).filter((a) => a.id !== assigningArrival.id && a.status !== "CHECKED_IN")}
          onClose={() => {
            setIsAutoCheckInAfterAssign(false);
            setAssigningArrival(null);
          }}
          onSuccess={async () => {
            const updated = isAutoCheckInAfterAssign
              ? await staffRoomsRepository.getReservation(hotelId, assigningArrival.id)
              : null;
            await invalidateHotelRealtimeQueries(queryClient, hotelId);
            await onRefreshData();
            setAssigningArrival(null);
            if (isAutoCheckInAfterAssign) {
              setIsAutoCheckInAfterAssign(false);
              if (updated) {
                await onCheckInArrival(updated);
              }
            }
          }}
        />
      ) : null}
    </div>,
    document.body,
  );
}

// ==========================================
// Sub-Modal: Chỉnh sửa thông tin đặt phòng
// ==========================================
function EditBookingSubModal({
  arrival,
  hotelId,
  onClose,
  onSuccess,
}: {
  arrival: HotelArrival;
  hotelId: string;
  onClose: () => void;
  onSuccess: () => Promise<void>;
}) {
  const [checkInAt, setCheckInAt] = useState(() => toLocalDatetimeInput(arrival.plannedCheckInAt));
  const [checkOutAt, setCheckOutAt] = useState(() => toLocalDatetimeInput(arrival.plannedCheckOutAt));
  const [rate, setRate] = useState(String(arrival.rate || arrival.nightlyRateSnapshot || ""));
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!checkInAt || !checkOutAt) {
      void showWarningAlert("Thiếu thời gian", "Vui lòng chọn thời gian nhận phòng và trả phòng.");
      return;
    }

    const checkInIso = fromLocalDatetimeInput(checkInAt);
    const checkOutIso = fromLocalDatetimeInput(checkOutAt);

    if (new Date(checkOutIso).getTime() <= new Date(checkInIso).getTime()) {
      void showWarningAlert("Thời gian không hợp lệ", "Thời gian trả phòng phải sau thời gian nhận phòng.");
      return;
    }

    setSaving(true);
    try {
      const parsedRate = rate.trim() ? Number(rate.replace(/\D/g, "")) : undefined;
      const payload = {
        startDate: toVietnamYmd(checkInIso) || checkInIso.slice(0, 10),
        endDate: toVietnamYmd(checkOutIso) || checkOutIso.slice(0, 10),
        plannedCheckInAt: checkInIso,
        plannedCheckOutAt: checkOutIso,
        ...(parsedRate !== undefined && !Number.isNaN(parsedRate)
          ? { rate: parsedRate, nightlyRateSnapshot: parsedRate }
          : {}),
        expectedUpdatedAt: arrival.updatedAt ?? undefined,
      };

      await staffRoomsRepository.updateReservationDates(hotelId, arrival.id, payload);

      await showSuccessAlert(
        "Cập nhật thành công",
        `Đã lưu các thay đổi cho đơn đặt phòng ${arrival.reservationCode || arrival.id}.`,
      );
      await onSuccess();
    } catch (err) {
      await showErrorAlert(
        "Không thể cập nhật",
        formatFriendlyHotelOpsError(err),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] grid place-items-center bg-black/50 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl bg-white p-5 sm:p-6 shadow-2xl border border-slate-200">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <h3 className="vs-display text-lg font-bold text-slate-900 text-balance">
            Chỉnh sửa thông tin đặt phòng
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700"
            disabled={saving}
          >
            <VsIcon name="close" className="text-xl" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div>
            <p className="text-sm font-semibold text-slate-700">Khách hàng</p>
            <p className="mt-1 text-base font-semibold text-slate-900">
              {arrival.guestDisplayName || "Chưa có tên khách"}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Thời gian nhận phòng
              </label>
              <ViDateTimeInput
                ariaLabel="Thời gian nhận phòng"
                value={checkInAt}
                onChange={setCheckInAt}
                required
                className="h-10 w-full rounded-xl border border-slate-300 px-2.5 text-xs font-bold text-slate-800 focus-within:border-sky-600 focus-within:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Thời gian trả phòng
              </label>
              <ViDateTimeInput
                ariaLabel="Thời gian trả phòng"
                value={checkOutAt}
                onChange={setCheckOutAt}
                required
                className="h-10 w-full rounded-xl border border-slate-300 px-2.5 text-xs font-bold text-slate-800 focus-within:border-sky-600 focus-within:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Giá phòng mỗi đêm (VNĐ)
            </label>
            <input
              type="text"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              placeholder="VD: 500000"
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs sm:text-sm font-semibold text-slate-800 focus:border-sky-600 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="h-10 rounded-xl border border-slate-300 bg-white px-4 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white px-5 text-xs font-bold shadow-2xs transition cursor-pointer"
            >
              {saving ? <VsIcon name="refresh" className="animate-spin text-sm" /> : null}
              <span>{saving ? "Đang lưu..." : "Lưu thay đổi"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ==========================================
// Sub-Modal: Tráo phòng & Gán phòng
// ==========================================
function AssignOrSwapRoomSubModal({
  arrival,
  hotelId,
  rooms,
  otherArrivals,
  onClose,
  onSuccess,
}: {
  arrival: HotelArrival;
  hotelId: string;
  rooms: HotelRoomSummary[];
  otherArrivals: HotelArrival[];
  onClose: () => void;
  onSuccess: (roomId: string) => Promise<void>;
}) {
  const [mode, setMode] = useState<"ASSIGN" | "SWAP">("ASSIGN");
  const [selectedRoomId, setSelectedRoomId] = useState(arrival.roomId || "");
  const [selectedSwapArrivalId, setSelectedSwapArrivalId] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Available empty rooms
  const availableRooms = useMemo(() => {
    return rooms.filter((r) => {
      const isOccupied = Boolean(r.activeStay && !r.activeStay.checkedOutAt);
      if (isOccupied) return false;
      if (r.id === arrival.roomId) return true;
      const status = (r.physicalStatus || r.status || "").toLowerCase();
      return status === "available";
    });
  }, [rooms, arrival.roomId]);

  // Other arrivals that currently have assigned rooms
  const swappableArrivals = useMemo(() => {
    return otherArrivals.filter((a) => Boolean(a.roomId));
  }, [otherArrivals]);

  async function handleAssignSubmit() {
    if (!selectedRoomId) {
      void showWarningAlert("Chưa chọn phòng", "Vui lòng chọn phòng trống khả dụng từ danh sách.");
      return;
    }

    setSubmitting(true);
    try {
      await staffRoomsRepository.assignReservationRoom(hotelId, arrival.id, {
        roomId: selectedRoomId,
        expectedUpdatedAt: arrival.updatedAt ?? undefined,
      });
      await showSuccessAlert(
        "Gán phòng thành công",
        `Đã gán phòng cho khách ${arrival.guestDisplayName}.`,
      );
      await onSuccess(selectedRoomId);
    } catch (err) {
      await showErrorAlert(
        "Không thể gán phòng",
        formatFriendlyHotelOpsError(err),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSwapSubmit() {
    if (!selectedSwapArrivalId) {
      void showWarningAlert("Chưa chọn đối tượng tráo", "Vui lòng chọn đơn đặt phòng bạn muốn tráo đổi.");
      return;
    }

    const targetSwap = swappableArrivals.find((a) => a.id === selectedSwapArrivalId);
    if (!targetSwap || !targetSwap.roomId) {
      void showErrorAlert("Lỗi", "Không tìm thấy thông tin phòng của đơn được chọn.");
      return;
    }

    const currentRoomNum = arrival.room?.roomNumber || "phòng hiện tại";
    const targetRoomNum = targetSwap.room?.roomNumber || "phòng đối tác";

    const confirmRes = await showConfirmDialog({
      title: "Xác nhận tráo phòng giữa 2 khách",
      details: [
        { label: arrival.guestDisplayName, value: `P.${currentRoomNum} → P.${targetRoomNum}` },
        { label: targetSwap.guestDisplayName, value: `P.${targetRoomNum} → P.${currentRoomNum}` },
      ],
      confirmText: "Xác nhận tráo phòng",
      cancelText: "Hủy",
    });

    if (!confirmRes.isConfirmed) return;

    setSubmitting(true);
    try {
      await staffRoomsRepository.placeReservationRoom(hotelId, arrival.id, {
        targetRoomId: targetSwap.roomId,
        swapWithReservationId: targetSwap.id,
        expectedUpdatedAt: arrival.updatedAt ?? undefined,
      });
      await showSuccessAlert(
        "Tráo phòng thành công",
        `Đã tráo đổi phòng giữa ${arrival.guestDisplayName} và ${targetSwap.guestDisplayName}.`,
      );
      await onSuccess(targetSwap.roomId);
    } catch (err) {
      await showErrorAlert(
        "Không thể tráo phòng",
        formatFriendlyHotelOpsError(err),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] grid place-items-center bg-black/50 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl bg-white p-5 sm:p-6 shadow-2xl border border-slate-200">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div>
            <h3 className="vs-display text-lg font-bold text-slate-900 text-balance">
              Phân bổ & Tráo phòng cho khách
            </h3>
            <p className="text-xs text-slate-500 text-pretty">
              Khách: <strong>{arrival.guestDisplayName}</strong> · Hiện tại:{" "}
              {arrival.room?.roomNumber ? `Phòng ${arrival.room.roomNumber}` : "Chưa gán phòng"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700"
            disabled={submitting}
          >
            <VsIcon name="close" className="text-xl" />
          </button>
        </div>

        {/* Mode Selector */}
        <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setMode("ASSIGN")}
            className={`py-2 rounded-lg text-xs font-bold transition ${
              mode === "ASSIGN" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Gán vào phòng trống
          </button>
          <button
            type="button"
            onClick={() => setMode("SWAP")}
            disabled={!arrival.roomId || swappableArrivals.length === 0}
            className={`py-2 rounded-lg text-xs font-bold transition ${
              mode === "SWAP" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600 hover:text-slate-900"
            } ${!arrival.roomId || swappableArrivals.length === 0 ? "opacity-50 cursor-not-allowed" : ""}`}
            title={
              !arrival.roomId
                ? "Cần có phòng trước khi thực hiện tráo đổi"
                : swappableArrivals.length === 0
                ? "Không có đơn đặt phòng nào khác để tráo"
                : "Tráo phòng với đơn đặt khác"
            }
          >
            Tráo phòng với khách khác
          </button>
        </div>

        {/* Content based on Mode */}
        <div className="mt-4 space-y-4">
          {mode === "ASSIGN" ? (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Chọn phòng trống từ danh sách:
              </label>
              {availableRooms.length === 0 ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                  Hiện tại không có phòng trống khả dụng nào. Vui lòng rà soát lại sơ đồ phòng hoặc chọn tráo phòng.
                </div>
              ) : (
                <select
                  value={selectedRoomId}
                  onChange={(e) => setSelectedRoomId(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm font-semibold text-slate-800 focus:border-sky-600 focus:outline-none"
                >
                  <option value="">-- Chọn phòng trống phù hợp --</option>
                  {availableRooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      Phòng {r.roomNumber || r.id} ({r.type || "Tiêu chuẩn"}
                      {r.floor ? ` · Tầng ${r.floor}` : ""})
                    </option>
                  ))}
                </select>
              )}
            </div>
          ) : (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Chọn đơn đặt phòng muốn tráo đổi phòng:
              </label>
              <select
                value={selectedSwapArrivalId}
                onChange={(e) => setSelectedSwapArrivalId(e.target.value)}
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm font-semibold text-slate-800 focus:border-sky-600 focus:outline-none"
              >
                <option value="">-- Chọn đơn đặt để tráo phòng --</option>
                {swappableArrivals.map((a) => (
                  <option key={a.id} value={a.id}>
                    Phòng {a.room?.roomNumber || a.roomId} ⇄ Khách {a.guestDisplayName} (Mã: {a.reservationCode || a.id.slice(0, 8)})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div className="mt-6 flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="h-10 rounded-xl border border-slate-300 bg-white px-4 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
          >
            Đóng
          </button>
          <button
            type="button"
            onClick={mode === "ASSIGN" ? handleAssignSubmit : handleSwapSubmit}
            disabled={submitting}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white px-5 text-xs font-bold shadow-2xs transition cursor-pointer"
          >
            {submitting ? <VsIcon name="refresh" className="animate-spin text-sm" /> : null}
            <span>
              {submitting
                ? "Đang xử lý..."
                : mode === "ASSIGN"
                ? "Xác nhận gán phòng"
                : "Xác nhận tráo phòng"}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
