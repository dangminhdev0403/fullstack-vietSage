"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import {
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
} from "@/libs/swal";
import { useChannex } from "../hooks/use-channel-manager";
import { channelManagerResource } from "../api/channel-manager.resource";
import { invalidateHotelRealtimeQueries } from "@/features/hotel-ops/utils/invalidate-hotel-realtime-queries";
import {
  formatFriendlyCheckInError,
  isEarlyCheckInError,
  isLateCheckInError,
} from "@/features/hotel-ops/utils/check-in-error";
import type {
  OtaBookingStatusFilter,
  SimulatedBookingItem,
  SimulatedBookingSegmentItem,
} from "../types/channel-manager.types";
import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import { staffRoomsResource } from "@/features/hotel-ops/resources/staff-rooms-resource";
import { bookingStatus, isActiveStay, needsCheckIn } from "../utils/ota-booking-status";

interface OtaBookingsTabProps {
  hotelId: string;
  roleScope?: "owner" | "admin";
  onSwitchToAri?: () => void;
  baseRoutePrefix?: string;
  showTechnicalTools?: boolean;
}

type StatusFilter = "ALL" | OtaBookingStatusFilter;

const PAGE_SIZE = 20;
const EMPTY_STATS = { total: 0, confirmed: 0, checkedIn: 0, cancelled: 0, arrivals: 0, departures: 0, unassigned: 0, revenue: {} as Record<string, number> };

interface ChannelMeta {
  name: string;
  tag: string;
  bgColor: string;
  textColor: string;
  borderColor: string;
  pillClass: string;
}

const getChannelMeta = (otaName: string): ChannelMeta => {
  const norm = (otaName || "").toLowerCase().replace(/[\s\._-]/g, "");
  if (norm.includes("booking")) {
    return {
      name: "Booking.com",
      tag: "B.",
      bgColor: "bg-[#003580]",
      textColor: "text-white",
      borderColor: "border-[#00224f]",
      pillClass: "bg-blue-50 text-blue-900 border-blue-200/80",
    };
  }
  if (norm.includes("trip") || norm.includes("ctrip")) {
    return {
      name: "Trip.com",
      tag: "Trip",
      bgColor: "bg-[#2681ff]",
      textColor: "text-white",
      borderColor: "border-blue-400",
      pillClass: "bg-indigo-50 text-indigo-900 border-indigo-200/80",
    };
  }
  if (norm.includes("agoda")) {
    return {
      name: "Agoda",
      tag: "agoda",
      bgColor: "bg-[#00a599]",
      textColor: "text-white",
      borderColor: "border-teal-400",
      pillClass: "bg-teal-50 text-teal-900 border-teal-200/80",
    };
  }
  if (norm.includes("airbnb")) {
    return {
      name: "Airbnb",
      tag: "air",
      bgColor: "bg-[#ff385c]",
      textColor: "text-white",
      borderColor: "border-rose-400",
      pillClass: "bg-rose-50 text-rose-900 border-rose-200/80",
    };
  }
  if (norm.includes("expedia")) {
    return {
      name: "Expedia",
      tag: "Exp",
      bgColor: "bg-[#00355f]",
      textColor: "text-amber-300",
      borderColor: "border-amber-400",
      pillClass: "bg-amber-50 text-amber-900 border-amber-200/80",
    };
  }
  if (norm.includes("traveloka")) {
    return {
      name: "Traveloka",
      tag: "Tvlk",
      bgColor: "bg-[#1ba0e2]",
      textColor: "text-white",
      borderColor: "border-sky-400",
      pillClass: "bg-sky-50 text-sky-900 border-sky-200/80",
    };
  }
  return {
    name: otaName || "OTA",
    tag: "OTA",
    bgColor: "bg-slate-700",
    textColor: "text-white",
    borderColor: "border-slate-500",
    pillClass: "bg-slate-100 text-slate-800 border-slate-300",
  };
};

function formatMoneyWithCurrency(
  amount: number | null | undefined,
  currency?: string | null,
): string {
  if (amount === null || amount === undefined || isNaN(amount)) return "—";
  const curr = (currency || "VND").toUpperCase();
  if (!/^[A-Z]{3}$/.test(curr)) return new Intl.NumberFormat("vi-VN").format(amount) + " " + curr;
  if (curr === "VND") {
    return new Intl.NumberFormat("vi-VN", {
      style: "currency",
      currency: "VND",
      maximumFractionDigits: 0,
    }).format(amount);
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: curr,
  }).format(amount);
}

function formatDate(isoStr: string | null | undefined): string {
  if (!isoStr) return "—";
  const [year, month, day] = isoStr.split("T")[0].split("-");
  if (!year || !month || !day) return isoStr;
  return `${day}/${month}/${year}`;
}

function cleanBookingCode(
  code?: string | null,
  otaName?: string | null,
): string {
  if (!code) return "";
  let clean = code.trim().replace(/^#/, "");
  clean = clean.replace(
    /^(BookingCom|Booking\.com|Booking|Agoda|Expedia|TripCom|Trip|Traveloka|Airbnb|Channex)[-_:]?/i,
    "",
  );
  if (otaName) {
    const norm = otaName.replace(/[^a-zA-Z0-9]/g, "");
    if (norm) {
      clean = clean.replace(new RegExp(`^${norm}[-_:]?`, "i"), "");
    }
  }
  return clean || code;
}

export function OtaBookingsTab({
  hotelId,
  roleScope = "owner",
  baseRoutePrefix = "/hotels",
  showTechnicalTools = false,
}: OtaBookingsTabProps) {
  const queryClient = useQueryClient();
  const {
    pollFeed,
    pendingModifications,
    isLoadingPendingModifications,
    pendingModificationsError,
    refreshPendingModifications,
    resolveModification,
  } = useChannex(hotelId, roleScope, {
    loadSimulatedBookings: false,
    loadMappings: false,
    loadConfig: false,
    loadPendingModifications: showTechnicalTools,
  });

  const [searchQuery, setSearchQuery] = useState("");
  const [requestSearch, setRequestSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [channelFilter, setChannelFilter] = useState<string>("ALL");
  const [page, setPage] = useState(1);
  const detailTrigger = useRef<HTMLElement | null>(null);
  const detailCloseButton = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setRequestSearch(searchQuery.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [searchQuery]);

  const scope = channelManagerResource.bind({ hotelId, roleScope });
  const bookingQuery = useQuery(scope.queries.otaBookings.options({
    page,
    limit: PAGE_SIZE,
    q: requestSearch || undefined,
    channel: channelFilter === "ALL" ? undefined : channelFilter,
    status: statusFilter === "ALL" ? undefined : statusFilter,
  }));
  const bookings = bookingQuery.data?.items ?? [];
  const stats = bookingQuery.data?.stats ?? EMPTY_STATS;
  const availableChannels = bookingQuery.data?.channels ?? [];
  const total = bookingQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const refreshSimulatedBookings = () => scope.queries.otaBookings.invalidateAll(queryClient);

  function changeStatus(status: StatusFilter) {
    setStatusFilter(status);
    setPage(1);
  }

  useEffect(() => {
    if (bookingQuery.data && page > totalPages) {
      queueMicrotask(() => setPage(totalPages));
    }
  }, [bookingQuery.data, page, totalPages]);
  const [selectedBooking, setSelectedBooking] =
    useState<SimulatedBookingItem | null>(null);
  const isDetailOpen = selectedBooking !== null;
  useEffect(() => {
    if (!isDetailOpen) return;
    detailCloseButton.current?.focus();
    return () => detailTrigger.current?.focus();
  }, [isDetailOpen]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [assigningBooking, setAssigningBooking] =
    useState<SimulatedBookingItem | null>(null);
  const [selectedRoomIdToAssign, setSelectedRoomIdToAssign] =
    useState<string>("");

  // Query available rooms for quick assignment
  const { data: availableRooms = [] } =
    useQuery({
      ...staffRoomsResource.bind({ hotelId }).queries.list.options({
        status: "AVAILABLE",
        type: assigningBooking?.roomType ?? undefined,
        limit: 100,
      }),
      select: (data) => data.items ?? [],
      enabled: Boolean(hotelId && assigningBooking),
      staleTime: 5000,
    });
  const assignableRooms = useMemo(() => {
    if (!assigningBooking?.roomType) return [];
    const requestedType = assigningBooking.roomType
      .trim()
      .toLocaleLowerCase("vi");
    return availableRooms.filter(
      (room) => room.type?.trim().toLocaleLowerCase("vi") === requestedType,
    );
  }, [assigningBooking, availableRooms]);

  const handleFastCheckIn = async (
    booking: SimulatedBookingItem,
    segment?: SimulatedBookingSegmentItem,
  ) => {
    const reservation = segment ?? booking;
    if (!needsCheckIn(reservation) || !reservation.roomId) return;
    const roomNumber = reservation.roomNumber;
    const guestName = booking.guestName || "Khách";
    const confirm = await showConfirmDialog({
      title: "Xác nhận nhận phòng nhanh?",
      text: `Tiến hành làm thủ tục nhận phòng ${roomNumber} cho ${guestName}?`,
      confirmText: "Nhận phòng",
      cancelText: "Hủy",
    });
    if (!confirm.isConfirmed) return;

    try {
      setIsProcessing(true);
      const url =
        "/api/hotel-ops/hotels/" +
        encodeURIComponent(hotelId) +
        "/reservations/" +
        encodeURIComponent(reservation.reservationId) +
        "/check-in";
      try {
        await requestInternalApiEnvelope(url, {
          method: "POST",
          body: { expectedRoomId: reservation.roomId },
        });
      } catch (firstErr: unknown) {
        const early = isEarlyCheckInError(firstErr);
        const late = isLateCheckInError(firstErr);
        if (!early && !late) throw firstErr;
        const overrideConfirm = await showConfirmDialog({
          icon: "warning",
          title: early ? "Xác nhận nhận phòng sớm?" : "Xác nhận nhận phòng muộn?",
          text: `Phòng ${roomNumber} · ${guestName}. Bạn muốn tiếp tục làm thủ tục nhận phòng?`,
          confirmText: early ? "Nhận phòng sớm" : "Nhận phòng muộn",
          cancelText: "Hủy",
        });
        if (!overrideConfirm.isConfirmed) return;
        await requestInternalApiEnvelope(url, {
          method: "POST",
          body: {
            expectedRoomId: reservation.roomId,
            ...(early
              ? { allowEarlyCheckIn: true, confirmEarlyCheckIn: true }
              : { allowLateCheckIn: true, confirmLateCheckIn: true }),
          },
        });
      }
      setSelectedBooking(null);
      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      await refreshSimulatedBookings();
      await showSuccessAlert(
        "Nhận phòng thành công",
        `Đã nhận phòng ${roomNumber} cho khách ${guestName}.`,
      );
    } catch (err: unknown) {
      await showErrorAlert("Lỗi nhận phòng", formatFriendlyCheckInError(err));
    } finally {
      setIsProcessing(false);
    }
  };

  const handleOpenAssignModalForSegment = (
    parent: SimulatedBookingItem,
    segment?: SimulatedBookingSegmentItem | null,
    e?: React.MouseEvent,
  ) => {
    if (e) e.stopPropagation();
    setSelectedBooking(null);
    const seg =
      segment ||
      parent.segments?.find((s) => !s.roomNumber && !s.roomId) ||
      parent.segments?.[0];
    setAssigningBooking({
      ...parent,
      reservationId: seg?.reservationId || parent.reservationId,
      reservationCode: seg?.reservationCode || parent.reservationCode,
      roomType: seg?.roomType ?? parent.roomType,
      roomId: seg?.roomId ?? null,
      roomNumber: seg?.roomNumber ?? null,
    });
    setSelectedRoomIdToAssign("");
  };

  // Assign Room & Navigate to Check-In
  const handleAssignAndCheckIn = async () => {
    if (!assigningBooking || !selectedRoomIdToAssign) {
      toast.error("Vui lòng chọn phòng để xếp cho khách");
      return;
    }

    const chosenRoom = assignableRooms.find(
      (r) => r.id === selectedRoomIdToAssign,
    );
    if (!chosenRoom) {
      await showErrorAlert(
        "Không thể gán phòng",
        "Phòng phải đúng hạng khách đã đặt.",
      );
      return;
    }
    const roomNumber = chosenRoom.roomNumber || chosenRoom.id || "mới";

    const confirmResult = await showConfirmDialog({
      title: "Xác nhận gán phòng cho khách OTA?",
      text: `Bạn có chắc chắn muốn gán phòng ${roomNumber} cho đặt phòng ${assigningBooking.guestName || "khách"} (${assigningBooking.otaName})?`,
      confirmText: "Gán phòng",
      cancelText: "Hủy bỏ",
    });
    if (!confirmResult.isConfirmed) return;

    setIsProcessing(true);
    try {
      await requestInternalApiEnvelope(
        `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/reservations/${encodeURIComponent(assigningBooking.reservationId)}/room`,
        {
          method: "PUT",
          body: { roomId: selectedRoomIdToAssign },
        },
      );

      const targetBooking = assigningBooking;
      setAssigningBooking(null);
      setSelectedRoomIdToAssign("");

      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      await refreshSimulatedBookings();

      await showSuccessAlert(
        "Gán phòng thành công",
        `Đã gán phòng ${roomNumber} cho đặt phòng của khách ${targetBooking.guestName || "khách"}.`,
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Không thể gán phòng.";
      await showErrorAlert("Lỗi gán phòng", msg);
    } finally {
      setIsProcessing(false);
    }
  };

  // Check-Out action
  const handleCheckOut = async (b: SimulatedBookingItem, segment?: SimulatedBookingSegmentItem) => {
    const stay = segment ?? b;
    if (!isActiveStay(stay) || !stay.stayId) {
      await showErrorAlert(
        "Không thể thực hiện",
        "Đơn đặt phòng này chưa có lượt lưu trú đang hoạt động để làm thủ tục trả phòng.",
      );
      return;
    }
    const confirm = await showConfirmDialog({
      title: "Xác nhận trả phòng?",
      text: `Khách ${b.guestName || "khách"} (Phòng ${stay.roomNumber || ""}) sẽ làm thủ tục trả phòng và hoàn tất thanh toán.`,
      confirmText: "Xác nhận trả phòng",
      cancelText: "Hủy",
    });
    if (!confirm.isConfirmed) return;

    try {
      setIsProcessing(true);
      await requestInternalApiEnvelope(
        `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/billing/stays/${encodeURIComponent(stay.stayId)}/checkout`,
        {
          method: "POST",
          body: {},
        },
      );
      setSelectedBooking(null);
      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      await refreshSimulatedBookings();
      await showSuccessAlert(
        "Trả phòng thành công",
        `Đã hoàn tất trả phòng cho khách ${b.guestName || ""}.`,
      );
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "Vui lòng kiểm tra lại công nợ và hoàn tất thanh toán hóa đơn.";
      await showErrorAlert("Thông báo trả phòng", msg);
    } finally {
      setIsProcessing(false);
    }
  };

  // Registration shortcut
  const handleOpenRegistration = (
    b: SimulatedBookingItem,
    e?: React.MouseEvent,
  ) => {
    if (e) e.stopPropagation();
    void handleFastCheckIn(b);
  };

  // Close modal on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedBooking(null);
        setAssigningBooking(null);
      }
    };
    if (selectedBooking || assigningBooking) {
      window.addEventListener("keydown", handleKeyDown);
      return () => window.removeEventListener("keydown", handleKeyDown);
    }
  }, [selectedBooking, assigningBooking]);


  const handleManualDrain = async () => {
    try {
      const res = await pollFeed.mutateAsync({ limit: 10 });
      await refreshSimulatedBookings();
      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      await showSuccessAlert(
        "Đồng bộ thành công!",
        `Đã kéo ${res.totalProcessed} thông báo (${res.newBookingsCount} đơn mới) từ Channex Feed về hệ thống.`,
      );
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Không thể kéo feed từ Channex.";
      await showErrorAlert("Lỗi kéo feed", msg);
    }
  };

  const handleResolveModification = async (logId: string) => {
    const confirmation = await showConfirmDialog({
      icon: "warning",
      title: "Xác nhận đã đối soát?",
      text: "Chỉ xác nhận sau khi ngày lưu trú và phòng trên PMS đã được kiểm tra, cập nhật thủ công.",
      confirmText: "Đã đối soát",
      cancelText: "Hủy",
    });
    if (!confirmation.isConfirmed) return;
    try {
      await resolveModification.mutateAsync({ logId });
      await refreshPendingModifications();
      await showSuccessAlert(
        "Đã xác nhận đối soát",
        "Channex sẽ ACK revision ở lần đồng bộ tiếp theo.",
      );
    } catch (err: unknown) {
      await showErrorAlert(
        "Không thể xác nhận đối soát",
        err instanceof Error ? err.message : "Vui lòng thử lại.",
      );
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Header Actions (Technical Only) */}
      {showTechnicalTools && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleManualDrain}
            disabled={pollFeed.isPending}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#003580] px-4 text-sm font-bold text-white shadow-xs hover:bg-[#002860] transition active:scale-95 disabled:opacity-50 cursor-pointer"
          >
            <VsIcon
              name="cloud_download"
              className={`text-base ${pollFeed.isPending ? "animate-bounce" : ""}`}
            />
            <span>
              {pollFeed.isPending ? "Đang đồng bộ..." : "Đồng bộ Channex"}
            </span>
          </button>
        </div>
      )}

      {showTechnicalTools &&
        (isLoadingPendingModifications ||
          pendingModificationsError ||
          pendingModifications.length > 0) && (
          <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-amber-950">
                  Booking sửa đổi chờ đối soát
                </h3>
                <p className="text-sm text-amber-800">
                  Channex chưa được ACK cho đến khi nhân viên xác nhận đã cập
                  nhật PMS.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void refreshPendingModifications()}
                disabled={isLoadingPendingModifications}
                className="min-h-10 rounded-xl border border-amber-300 bg-white px-3 text-sm font-semibold text-amber-900 disabled:opacity-50"
              >
                Làm mới
              </button>
            </div>
            {pendingModificationsError && (
              <p
                role="alert"
                className="mt-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800"
              >
                Không thể tải hàng đợi đối soát. Không xác nhận booking cho đến
                khi lỗi được xử lý.
              </p>
            )}
            <div className="mt-3 space-y-2">
              {pendingModifications.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white p-3"
                >
                  <div className="text-sm text-slate-700">
                    <p className="font-semibold text-slate-950">
                      Booking {item.bookingId}
                    </p>
                    <p>
                      Ngày đề xuất: {formatDate(item.proposedArrival)} –{" "}
                      {formatDate(item.proposedDeparture)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleResolveModification(item.id)}
                    disabled={resolveModification.isPending}
                    className="min-h-10 rounded-xl bg-amber-700 px-4 text-sm font-bold text-white disabled:opacity-50"
                  >
                    Đã đối soát
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

      {/* Metric Summary Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between text-slate-600">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Tổng đơn
            </span>
            <VsIcon name="inventory_2" className="text-lg text-slate-400" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-slate-900">
            {stats.total}
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-100 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between text-emerald-700">
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-800">
              Đang giữ phòng
            </span>
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-emerald-200" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-emerald-950">
            {stats.confirmed}
          </p>
        </div>

        <div className="rounded-2xl border border-rose-100 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between text-rose-700">
            <span className="text-xs font-bold uppercase tracking-wider text-rose-800">
              Đã hủy
            </span>
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-rose-400 ring-2 ring-rose-200" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-rose-950">
            {stats.cancelled}
          </p>
        </div>

        <div className="rounded-2xl border border-amber-100 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between text-amber-700">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-800">
              Doanh thu dự kiến
            </span>
            <VsIcon name="payments" className="text-lg text-amber-600" />
          </div>
          <div className="mt-2">
            {Object.keys(stats.revenue).length > 0 ? Object.entries(stats.revenue).map(([currency, amount]) => (
              <p key={currency} className="text-base font-semibold text-amber-950">
                {formatMoneyWithCurrency(amount, currency)}
              </p>
            )) : <p className="text-base font-semibold text-amber-950">—</p>}
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="rounded-2xl border border-[#e5ddcd] bg-white p-4 shadow-xs space-y-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          {/* Search Input */}
          <div className="relative flex-1 max-w-lg">
            <VsIcon
              name="search"
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-lg text-slate-400"
            />
            <input
              type="text"
              placeholder="Tìm theo mã đơn, mã OTA, tên khách, số phòng..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-11 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 transition"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Xóa tìm kiếm"
                onClick={() => setSearchQuery("")}
                className="absolute right-1 top-1/2 min-h-11 min-w-11 -translate-y-1/2 text-sm text-slate-400 hover:text-slate-600 cursor-pointer"
                title="Xóa tìm kiếm"
              >
                ✕
              </button>
            )}
          </div>

          {/* Status & Operational Filters */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Status Segmented Tabs */}
            <div className="inline-flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 text-sm font-semibold">
              <button
                type="button"
                onClick={() => changeStatus("ALL")}
                className={`min-h-11 rounded-lg px-3 py-1.5 transition cursor-pointer ${
                  statusFilter === "ALL"
                    ? "bg-white text-slate-900 shadow-2xs font-bold"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Tất cả ({stats.total})
              </button>

              <button
                type="button"
                onClick={() => changeStatus("TODAY_ARRIVALS")}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-1.5 transition cursor-pointer ${
                  statusFilter === "TODAY_ARRIVALS"
                    ? "bg-emerald-700 text-white shadow-2xs font-bold"
                    : "text-emerald-800 hover:bg-emerald-50 font-bold"
                }`}
              >
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                <span>Đến hôm nay</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-xs ${statusFilter === "TODAY_ARRIVALS" ? "bg-white text-emerald-800 font-black" : "bg-emerald-100 text-emerald-800 font-bold"}`}
                >
                  {stats.arrivals}
                </span>
              </button>

              <button
                type="button"
                onClick={() => changeStatus("TODAY_DEPARTURES")}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-1.5 transition cursor-pointer ${
                  statusFilter === "TODAY_DEPARTURES"
                    ? "bg-blue-700 text-white shadow-2xs font-bold"
                    : "text-blue-800 hover:bg-blue-50 font-bold"
                }`}
              >
                <span className="h-2 w-2 rounded-full bg-blue-500" />
                <span>Trả hôm nay</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-xs ${statusFilter === "TODAY_DEPARTURES" ? "bg-white text-blue-800 font-black" : "bg-blue-100 text-blue-800 font-bold"}`}
                >
                  {stats.departures}
                </span>
              </button>

              {stats.unassigned > 0 && (
                <button
                  type="button"
                  onClick={() => changeStatus("UNASSIGNED")}
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-1.5 transition cursor-pointer ${
                    statusFilter === "UNASSIGNED"
                      ? "bg-amber-600 text-white shadow-2xs font-bold"
                      : "text-amber-800 hover:bg-amber-50 font-bold"
                  }`}
                >
                  <span className="h-2 w-2 rounded-full bg-amber-500" />
                  <span>Cần xếp phòng</span>
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-xs ${statusFilter === "UNASSIGNED" ? "bg-white text-amber-800 font-black" : "bg-amber-100 text-amber-800 font-bold"}`}
                  >
                    {stats.unassigned}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => changeStatus("CONFIRMED")}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-1.5 transition cursor-pointer ${
                  statusFilter === "CONFIRMED"
                    ? "bg-white text-emerald-800 shadow-2xs font-bold"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                <span>Giữ phòng</span>
              </button>

              <button
                type="button"
                onClick={() => changeStatus("CANCELLED")}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-1.5 transition cursor-pointer ${
                  statusFilter === "CANCELLED"
                    ? "bg-white text-rose-800 shadow-2xs font-bold"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <span className="h-2 w-2 rounded-full bg-rose-400" />
                <span>Đã hủy</span>
              </button>

              {stats.checkedIn > 0 && (
                <button
                  type="button"
                  onClick={() => changeStatus("CHECKED_IN")}
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-1.5 transition cursor-pointer ${
                    statusFilter === "CHECKED_IN"
                      ? "bg-white text-blue-800 shadow-2xs font-bold"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <span className="h-2 w-2 rounded-full bg-blue-500" />
                  <span>Đã nhận phòng</span>
                </button>
              )}
            </div>

            {/* Channel Dropdown */}
            {availableChannels.length > 1 && (
              <select
                value={channelFilter}
                aria-label="Lọc kênh OTA"
                onChange={(e) => { setChannelFilter(e.target.value); setPage(1); }}
                className="h-11 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer"
              >
                <option value="ALL">Mọi kênh OTA</option>
                {availableChannels.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {bookingQuery.isPending ? (
          <p role="status" className="p-8 text-center text-slate-600">Đang tải đơn đặt phòng OTA…</p>
        ) : bookingQuery.isError ? (
          <div role="alert" className="p-6 text-center text-slate-800">
            <p>Không tải được đơn đặt phòng OTA.</p>
            <button type="button" className="min-h-11 font-semibold text-blue-800 underline" onClick={() => void bookingQuery.refetch()}>
              Thử lại
            </button>
          </div>
        ) : bookings.length === 0 ? (
          <p className="p-8 text-center text-slate-600">Không tìm thấy đơn đặt phòng phù hợp.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-slate-50 text-sm text-slate-700">
                <tr>
                  <th scope="col" className="px-2 py-3 sm:px-4">Khách / Đơn OTA</th>
                  <th scope="col" className="hidden px-4 py-3 md:table-cell">Lịch lưu trú</th>
                  <th scope="col" className="hidden px-4 py-3 sm:table-cell">Phòng</th>
                  <th scope="col" className="px-2 py-3 sm:px-4">Trạng thái</th>
                  <th scope="col" className="px-2 py-3 text-right sm:px-4">Tác vụ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {bookings.map((booking) => {
                  const segments = booking.segments?.length ? booking.segments : [booking];
                  const unassigned = segments.find((segment) => needsCheckIn(segment) && !segment.roomId);
                  const ready = segments.find((segment) => needsCheckIn(segment) && segment.roomId);
                  const active = segments.find(isActiveStay);
                  const totalRooms = booking.totalSegments ?? segments.length;
                  const assigned = booking.assignedCount ?? segments.filter((segment) => segment.roomId || segment.roomNumber).length;
                  const dates = [booking.checkInDate, booking.checkOutDate].map(formatDate).join(" – ");
                  const rooms = totalRooms > 1
                    ? assigned + "/" + totalRooms + " đã gán"
                    : booking.roomNumber ? "P." + booking.roomNumber : "Chưa gán";
                  const action = unassigned
                    ? { label: "Xếp phòng", run: () => handleOpenAssignModalForSegment(booking, "bookingId" in unassigned ? undefined : unassigned) }
                    : ready
                      ? { label: "Nhận phòng", run: () => void handleFastCheckIn(booking, "bookingId" in ready ? undefined : ready) }
                      : active
                        ? { label: "Trả phòng", run: () => void handleCheckOut(booking, "bookingId" in active ? undefined : active) }
                        : null;
                  return (
                    <tr
                      key={booking.bookingId}
                      tabIndex={0}
                      onClick={(event) => {
                        const target = event.target as HTMLElement | null;
                        if (target?.closest("button, a, input, select, textarea, [data-interactive='true']")) {
                          return;
                        }
                        detailTrigger.current = event.currentTarget;
                        setSelectedBooking(booking);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          const target = event.target as HTMLElement | null;
                          if (target?.closest("button, a, input, select, textarea, [data-interactive='true']")) {
                            return;
                          }
                          event.preventDefault();
                          detailTrigger.current = event.currentTarget;
                          setSelectedBooking(booking);
                        }
                      }}
                      className="cursor-pointer transition-colors hover:bg-slate-50/90 focus-visible:outline-2 focus-visible:outline-blue-700"
                    >
                      <td className="px-2 py-2 align-top sm:px-4">
                        <button
                          type="button"
                          className="min-h-11 max-w-full break-words text-left text-base font-semibold text-blue-800 hover:underline focus-visible:outline-2 focus-visible:outline-blue-700"
                          onClick={(event) => {
                            detailTrigger.current = event.currentTarget;
                            setSelectedBooking(booking);
                          }}
                        >
                          {booking.guestName}
                        </button>
                        <span className="block break-all text-sm text-slate-600">
                          {getChannelMeta(booking.otaName).name} · {cleanBookingCode(booking.otaReservationCode || booking.reservationCode, booking.otaName)}
                        </span>
                        <span className="block text-sm text-slate-600 md:hidden">{dates}</span>
                        <span className="block text-sm text-slate-600 sm:hidden">{rooms}</span>
                      </td>
                      <td className="hidden px-4 py-2 md:table-cell">{dates}</td>
                      <td className="hidden px-4 py-2 sm:table-cell">{rooms}</td>
                      <td className="px-2 py-2 text-sm font-semibold sm:px-4">{bookingStatus(booking)}</td>
                      <td className="px-2 py-2 text-right sm:px-4">
                        {action ? (
                          <button type="button" disabled={isProcessing} onClick={action.run}
                            className="min-h-11 rounded-lg bg-blue-700 px-2 text-sm font-semibold text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-blue-700 disabled:opacity-50 sm:px-3">
                            {action.label}
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {bookingQuery.data && totalPages > 1 ? (
          <nav aria-label="Phân trang đơn đặt phòng OTA" className="flex flex-wrap items-center justify-center gap-3 border-t border-slate-200 px-3 py-2 text-sm">
            <button type="button" disabled={page <= 1 || bookingQuery.isFetching} onClick={() => setPage(page - 1)}
              className="min-h-11 rounded-lg border border-slate-300 px-3 font-semibold disabled:opacity-50">Trang trước</button>
            <span>Trang {page} / {totalPages} · {total} đơn</span>
            <button type="button" disabled={page >= totalPages || bookingQuery.isFetching} onClick={() => setPage(page + 1)}
              className="min-h-11 rounded-lg border border-slate-300 px-3 font-semibold disabled:opacity-50">Trang sau</button>
          </nav>
        ) : null}
      </div>

      {/* Booking Detail Modal */}
      {selectedBooking && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setSelectedBooking(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Chi tiết đơn OTA"
            onKeyDown={(event) => { if (event.key === "Escape") setSelectedBooking(null); }}
            className="max-h-[calc(100dvh-2rem)] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div className="flex items-center gap-3">
                <div
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl font-black text-sm shadow-xs ${getChannelMeta(selectedBooking.otaName).bgColor} ${getChannelMeta(selectedBooking.otaName).textColor}`}
                >
                  {getChannelMeta(selectedBooking.otaName).tag}
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900">
                    Chi tiết đơn đặt phòng OTA
                  </h3>
                  <p className="text-xs text-slate-500 font-mono mt-0.5">
                    {selectedBooking.otaName} • #
                    {cleanBookingCode(
                      selectedBooking.otaReservationCode ||
                        selectedBooking.reservationCode,
                      selectedBooking.otaName,
                    )}
                  </p>
                </div>
              </div>
              <button
                ref={detailCloseButton}
                type="button"
                aria-label="Đóng chi tiết đơn"
                onClick={() => setSelectedBooking(null)}
                className="min-h-11 min-w-11 rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                title="Đóng"
              >
                ✕
              </button>
            </div>

            {/* Modal Content */}
            <div className="mt-5 space-y-4">
              {/* Quick Details Grid */}
              <div className="grid grid-cols-2 gap-3.5 rounded-xl bg-slate-50/80 border border-slate-100 p-4">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Khách hàng
                  </span>
                  <p className="font-bold text-slate-900 text-base mt-1">
                    {selectedBooking.guestName}
                  </p>
                </div>
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Số điện thoại
                  </span>
                  <p className="font-bold text-slate-900 text-base mt-1 font-mono">
                    {selectedBooking.guestPhone || "Không có"}
                  </p>
                </div>
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Hạng phòng
                  </span>
                  <p className="font-semibold text-slate-900 text-sm mt-1">
                    {selectedBooking.roomType || "Chưa xác định"}
                  </p>
                </div>
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Phòng xếp thực tế
                  </span>
                  <p className="font-bold text-slate-900 text-sm mt-1">
                    {selectedBooking.roomNumber
                      ? `Phòng ${selectedBooking.roomNumber}`
                      : "Chờ xếp phòng"}
                  </p>
                </div>
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Ngày Check-in
                  </span>
                  <p className="font-semibold text-slate-900 text-sm mt-1">
                    {formatDate(selectedBooking.checkInDate)}
                  </p>
                </div>
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Ngày Check-out
                  </span>
                  <p className="font-semibold text-slate-900 text-sm mt-1">
                    {formatDate(selectedBooking.checkOutDate)}
                  </p>
                </div>
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Tổng thanh toán
                  </span>
                  <p className="font-extrabold text-blue-700 text-lg mt-1">
                    {formatMoneyWithCurrency(
                      selectedBooking.amount,
                      selectedBooking.currency,
                    )}
                  </p>
                </div>
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Trạng thái phòng
                  </span>
                  <p className="font-bold mt-1 text-sm">
                    {bookingStatus(selectedBooking)}
                  </p>
                </div>
              </div>

              {/* Segments Breakdown */}
              {selectedBooking.segments &&
                selectedBooking.segments.length > 0 && (
                  <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                        Danh sách phòng ({selectedBooking.assignedCount ?? 0}/
                        {selectedBooking.totalSegments ??
                          selectedBooking.segments.length}{" "}
                        đã gán)
                      </span>
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-bold ${
                          selectedBooking.assignmentStatus === "FULLY_ASSIGNED"
                            ? "bg-emerald-100 text-emerald-800"
                            : selectedBooking.assignmentStatus ===
                                "PARTIALLY_ASSIGNED"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-slate-200 text-slate-700"
                        }`}
                      >
                        {selectedBooking.assignmentStatus === "FULLY_ASSIGNED"
                          ? "Đủ phòng"
                          : selectedBooking.assignmentStatus ===
                              "PARTIALLY_ASSIGNED"
                            ? "Gán một phần"
                            : "Chưa gán"}
                      </span>
                    </div>

                    <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                      {selectedBooking.segments.map((seg, sIdx) => {
                        const isSegCancelled = seg.status === "CANCELLED";
                        const isSegCheckedIn = isActiveStay(seg);
                        const isSegConfirmed = needsCheckIn(seg);
                        const segModalKey = `modal-seg-${selectedBooking.bookingId}-${seg.reservationId || sIdx}`;

                        return (
                          <div
                            key={segModalKey}
                            className="flex items-center justify-between rounded-lg border border-slate-200/70 bg-white p-2.5 text-xs shadow-2xs"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span
                                  className="font-bold text-slate-800 truncate"
                                  title={
                                    seg.roomType ||
                                    selectedBooking.roomType ||
                                    "Tiêu chuẩn"
                                  }
                                >
                                  {seg.roomType ||
                                    selectedBooking.roomType ||
                                    "Tiêu chuẩn"}
                                </span>
                                {seg.reservationCode && (
                                  <span className="font-mono text-xs text-slate-400">
                                    PMS: #{seg.reservationCode}
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 flex items-center gap-2">
                                {seg.roomNumber ? (
                                  <span
                                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-semibold ${
                                      isSegCancelled
                                        ? "bg-slate-100 text-slate-500"
                                        : isSegCheckedIn
                                          ? "bg-blue-50 text-blue-800 border border-blue-200"
                                          : "bg-emerald-50 text-emerald-800 border border-emerald-200"
                                    }`}
                                  >
                                    <span>
                                      {isSegCancelled
                                        ? "🔓"
                                        : isSegCheckedIn
                                          ? "🏨"
                                          : "🔑"}
                                    </span>
                                    <span>Phòng {seg.roomNumber}</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 border border-amber-200">
                                    <span>⏳</span>
                                    <span>Chờ gán phòng</span>
                                  </span>
                                )}
                                {seg.amount != null && (
                                  <span className="font-mono text-slate-500 text-xs">
                                    {formatMoneyWithCurrency(
                                      seg.amount,
                                      seg.currency || selectedBooking.currency,
                                    )}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 ml-2 shrink-0">
                              {!isSegCancelled &&
                                !seg.roomNumber &&
                                isSegConfirmed && (
                                  <button
                                    type="button"
                                    disabled={isProcessing}
                                    onClick={() =>
                                      handleOpenAssignModalForSegment(
                                        selectedBooking,
                                        seg,
                                      )
                                    }
                                    className="inline-flex items-center rounded-lg bg-amber-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-amber-700 active:scale-95 transition cursor-pointer"
                                  >
                                    Xếp phòng
                                  </button>
                                )}
                              {seg.roomId && isSegConfirmed ? (
                                <button type="button" disabled={isProcessing} onClick={() => void handleFastCheckIn(selectedBooking, seg)}
                                  className="min-h-11 rounded-lg bg-emerald-700 px-2 font-semibold text-white hover:bg-emerald-800">
                                  Nhận phòng
                                </button>
                              ) : null}
                              {isSegCheckedIn ? (
                                <button type="button" disabled={isProcessing} onClick={() => void handleCheckOut(selectedBooking, seg)}
                                  className="min-h-11 rounded-lg bg-rose-700 px-2 font-semibold text-white hover:bg-rose-800">
                                  Trả phòng
                                </button>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

              {/* Technical / Reference IDs */}
              <div className="rounded-xl border border-slate-200/80 p-3.5 space-y-2 font-mono text-xs">
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">Channex Booking ID:</span>
                  <span className="text-slate-700 font-semibold">
                    {selectedBooking.bookingId}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">VietSage PMS Code:</span>
                  <span className="text-slate-700 font-semibold">
                    {selectedBooking.reservationCode}
                  </span>
                </div>
                {selectedBooking.groupCode && (
                  <div className="flex justify-between items-center">
                    <span className="text-slate-400">Mã đoàn:</span>
                    <span className="text-slate-700 font-semibold">
                      {selectedBooking.groupCode}
                    </span>
                  </div>
                )}
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">Thời điểm nhận đơn:</span>
                  <span className="text-slate-700">
                    {new Date(selectedBooking.createdAt).toLocaleString(
                      "vi-VN",
                      { timeZone: "Asia/Ho_Chi_Minh" },
                    )}
                  </span>
                </div>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center gap-2">
                {!selectedBooking.segments?.length && needsCheckIn(selectedBooking) ? (
                  <button type="button" disabled={isProcessing}
                    onClick={() => selectedBooking.roomId ? void handleFastCheckIn(selectedBooking) : handleOpenAssignModalForSegment(selectedBooking)}
                    className="min-h-11 rounded-lg bg-blue-700 px-3 font-semibold text-white hover:bg-blue-800">
                    {selectedBooking.roomId ? "Nhận phòng" : "Xếp phòng"}
                  </button>
                ) : null}
                {!selectedBooking.segments?.length && isActiveStay(selectedBooking) ? (
                  <button type="button" disabled={isProcessing} onClick={() => void handleCheckOut(selectedBooking)}
                    className="min-h-11 rounded-lg bg-rose-700 px-3 font-semibold text-white hover:bg-rose-800">
                    Trả phòng
                  </button>
                ) : null}
                {(selectedBooking.segments?.length ? selectedBooking.segments : [selectedBooking]).some(needsCheckIn) ? (
                  <button type="button" onClick={() => handleOpenRegistration(selectedBooking)}
                    className="min-h-11 rounded-lg border border-slate-300 px-3 font-semibold text-slate-800">
                    Đăng ký CCCD
                  </button>
                ) : null}
              </div>

              <button
                type="button"
                onClick={() => setSelectedBooking(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Room Assignment Modal */}
      {assigningBooking && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={() => setAssigningBooking(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-800 text-xl font-bold">
                  🔑
                </span>
                <div>
                  <h3 className="text-lg font-bold text-slate-900">
                    Xếp phòng cho khách
                  </h3>
                  <p className="text-xs text-slate-500">
                    {assigningBooking.otaName} • {assigningBooking.guestName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Đóng hộp thoại xếp phòng"
                onClick={() => setAssigningBooking(null)}
                className="min-h-11 min-w-11 rounded-xl text-slate-400 hover:bg-slate-100 transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div className="rounded-xl bg-slate-50 p-4 border border-slate-100 text-sm space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-500">Hạng phòng khách đặt:</span>
                  <span className="font-bold text-slate-900">
                    {assigningBooking.roomType || "Tiêu chuẩn"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Lưu trú:</span>
                  <span className="font-semibold text-slate-800">
                    {formatDate(assigningBooking.checkInDate)} →{" "}
                    {formatDate(assigningBooking.checkOutDate)}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
                  Chọn phòng trống:
                </label>
                {assignableRooms.length === 0 ? (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 p-4 text-center text-sm text-rose-700">
                    Không có phòng trống đúng hạng khách đã đặt.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {assignableRooms.map((r) => {
                      const isSelected = selectedRoomIdToAssign === r.id;
                      return (
                        <div
                          key={r.id}
                          onClick={() => setSelectedRoomIdToAssign(r.id)}
                          className={`flex items-center justify-between rounded-xl border p-3.5 cursor-pointer transition ${
                            isSelected
                              ? "border-blue-600 bg-blue-50/70 ring-2 ring-blue-500/20"
                              : "border-slate-200 bg-white hover:bg-slate-50"
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <span className="text-base font-extrabold text-slate-900">
                              Phòng {r.roomNumber || r.id}
                            </span>
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-600 font-medium">
                              {r.type ?? "Tiêu chuẩn"}
                            </span>
                            {r.floor && (
                              <span className="text-xs text-slate-400">
                                Tầng {r.floor}
                              </span>
                            )}
                          </div>
                          <span className="rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5 text-xs font-bold">
                            Đúng hạng đặt
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2.5 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setAssigningBooking(null)}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 transition cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={!selectedRoomIdToAssign || isProcessing}
                onClick={() => void handleAssignAndCheckIn()}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-bold text-white shadow-xs hover:bg-emerald-800 active:scale-95 disabled:opacity-50 transition cursor-pointer"
              >
                {isProcessing ? (
                  <span>Đang xử lý...</span>
                ) : (
                  <span>Xếp phòng & Nhận phòng</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
