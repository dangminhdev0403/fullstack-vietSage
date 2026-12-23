"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";

import { FrontDeskArrivalDetailPanel } from "@/features/hotel-ops/components/front-desk-arrival-detail-panel";
import type { HotelArrival } from "@/features/hotel-ops/types/hotel-ops-contract";
import {
  BookingReferenceCode,
  getRecordedChannelCode,
} from "@/features/hotel-ops/components/booking-reference-codes";
import { getArrivalStatusDisplay } from "@/features/hotel-ops/utils/hotel-ops-display";
import { PriorityRoomsControlSection } from "@/features/hotel-ops/components/priority-rooms-control-section";
import { describeScheduleRange, type PriorityRoomAlertItem } from "@/features/hotel-ops/utils/priority-room-alerts";
import { toVietnamYmd } from "@/libs/vietnam-temporal";

export type FrontDeskArrivalsTableProps = {
  hotelId: string;
  arrivals: HotelArrival[];
  range: string;
  todayYmd: string;
  canOperateArrivals: boolean;
  canCheckInStay?: boolean;
  canManageReservations?: boolean;
  canViewBilling?: boolean;
  canCheckoutBilling?: boolean;
  canCheckOutStay?: boolean;
};

type ArrivalColumnMeta = {
  headerClassName: string;
  cellClassName: string;
};

function formatDateTime(value?: string | null): string {
  if (!value) return "Chưa xác định";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Chưa xác định";
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

function buildArrivalPriorityItems(arrivals: HotelArrival[], todayYmd: string): PriorityRoomAlertItem[] {
  const items: PriorityRoomAlertItem[] = [];
  for (const arrival of arrivals) {
    if (arrival.status !== "CONFIRMED" && arrival.status !== "ARRIVAL_READY") continue;
    const checkInMs = new Date(arrival.plannedCheckInAt).getTime();
    if (Number.isNaN(checkInMs)) continue;
    const checkInYmd = toVietnamYmd(arrival.plannedCheckInAt);
    if (checkInYmd > todayYmd) continue;

    const hasRoom = Boolean(arrival.roomId);
    const isOverdue = checkInYmd < todayYmd;
    const schedule = formatDateTime(arrival.plannedCheckInAt);
    const common = {
      roomId: arrival.roomId,
      roomNumber: arrival.room?.roomNumber ?? null,
      floorLabel: null,
      roomTypeName: arrival.room?.type ?? null,
      guestName: arrival.guestDisplayName,
      guestPhone: arrival.guestPhone,
      guestCount: arrival.guestCount ?? null,
      code: arrival.reservationCode,
      groupCode: arrival.groupCode ?? null,
      sourceLabel: null,
      scheduleText: describeScheduleRange(arrival.plannedCheckInAt, arrival.plannedCheckOutAt),
      sortTimestamp: checkInMs,
      reservationId: arrival.id,
      room: null,
      arrival,
      otaBooking: null,
      fallbackReservation: null,
    } as const;

    if (isOverdue) {
      items.push({
        ...common,
        id: `arrival-overdue-${arrival.id}`,
        bucket: "overdue",
        priorityRank: 1,
        badgeLabel: "Quá hạn nhận phòng",
        reasonText: `Lịch nhận ${schedule}`,
        readinessLabel: hasRoom ? `Phòng ${arrival.room?.roomNumber ?? "--"}` : "Chưa gán số phòng",
        actionKind: "resolve-overdue",
        actionLabel: "Xử lý quá hạn",
      });
    } else if (!hasRoom) {
      items.push({
        ...common,
        id: `arrival-unassigned-${arrival.id}`,
        bucket: "urgent",
        priorityRank: 2,
        badgeLabel: "Chưa gán phòng",
        reasonText: `Đơn đến ${schedule} chưa được xếp số phòng`,
        readinessLabel: "Chờ gán phòng trống phù hợp",
        actionKind: "assign-room",
        actionLabel: "Gán phòng",
      });
    } else {
      items.push({
        ...common,
        id: `arrival-due-${arrival.id}`,
        bucket: "due",
        priorityRank: 3,
        badgeLabel: "Đặt trước đến ngày",
        reasonText: `Lịch nhận ${schedule}`,
        readinessLabel: `Phòng ${arrival.room?.roomNumber ?? "--"}`,
        actionKind: "check-in",
        actionLabel: "Nhận phòng",
      });
    }
  }
  return items.sort((a, b) =>
    a.priorityRank !== b.priorityRank ? a.priorityRank - b.priorityRank : a.sortTimestamp - b.sortTimestamp,
  );
}

export function FrontDeskArrivalsTable({
  hotelId,
  arrivals,
  todayYmd,
  canOperateArrivals,
  canCheckInStay = false,
  canManageReservations = false,
  canViewBilling = false,
  canCheckoutBilling = false,
  canCheckOutStay = false,
}: FrontDeskArrivalsTableProps) {
  const [selectedArrival, setSelectedArrival] = useState<HotelArrival | null>(null);
  const lastFocusedTriggerRef = useRef<HTMLElement | null>(null);
  const canAssignRoom = Boolean(canManageReservations || canOperateArrivals);

  const priorityItems = useMemo(
    () => buildArrivalPriorityItems(arrivals, todayYmd),
    [arrivals, todayYmd],
  );

  const openArrivalFromPriority = (item: PriorityRoomAlertItem, triggerEl: HTMLElement | null) => {
    if (!item.arrival) return;
    lastFocusedTriggerRef.current = triggerEl;
    setSelectedArrival(item.arrival);
  };

  const columns = useMemo<ColumnDef<HotelArrival>[]>(
    () => [
      {
        id: "reservationCode",
        header: "Mã đặt phòng",
        meta: {
          headerClassName: "px-2 py-3 sm:px-4",
          cellClassName: "px-2 py-3 sm:px-4 align-middle",
        } satisfies ArrivalColumnMeta,
        cell: ({ row }) => {
          const arrival = row.original;
          return (
            <BookingReferenceCode
              reservationCode={arrival.reservationCode}
              channelCode={getRecordedChannelCode(arrival.externalBookingCode, arrival.groupCode)}
              bookingChannel={arrival.bookingChannel}
            />
          );
        },
      },
      {
        id: "guestDisplayName",
        header: "Khách hàng",
        meta: {
          headerClassName: "px-2 py-3 sm:px-4",
          cellClassName: "px-2 py-3 sm:px-4 align-middle",
        } satisfies ArrivalColumnMeta,
        cell: ({ row }) => {
          const arrival = row.original;
          return (
            <div>
              <button type="button" className="min-h-11 text-left text-base font-semibold text-blue-800 hover:underline focus-visible:outline-2 focus-visible:outline-blue-700 [overflow-wrap:anywhere]"
                onClick={(event) => {
                  event.stopPropagation();
                  lastFocusedTriggerRef.current = event.currentTarget;
                  setSelectedArrival(arrival);
                }}>
                {arrival.guestDisplayName}
              </button>
              <span className="block text-sm text-slate-600 sm:hidden">{formatDateTime(arrival.plannedCheckInAt)}</span>
            </div>
          );
        },
      },
      {
        id: "room",
        header: "Phòng",
        meta: {
          headerClassName: "px-2 py-3 sm:px-4 ",
          cellClassName: "px-2 py-3 sm:px-4 align-middle ",
        } satisfies ArrivalColumnMeta,
        cell: ({ row }) => {
          const arrival = row.original;
          return arrival.room?.roomNumber ? (
            <span className="font-bold text-slate-800 text-base group-hover:text-blue-900 transition-colors">
              Phòng {arrival.room.roomNumber}
            </span>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center whitespace-nowrap rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 ">
                Chưa gán phòng
              </span>
              {canAssignRoom && !arrival.roomId ? (
                <button
                  type="button"
                  className="inline-flex min-h-9 items-center whitespace-nowrap rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-blue-700"
                  onClick={(event) => {
                    event.stopPropagation();
                    lastFocusedTriggerRef.current = event.currentTarget;
                    setSelectedArrival(arrival);
                  }}
                >
                  Gán phòng
                </button>
              ) : null}
            </div>
          );
        },
      },
      {
        id: "plannedCheckInAt",
        header: "Dự kiến nhận",
        meta: {
          headerClassName: "hidden px-2 py-3 sm:px-4 sm:table-cell",
          cellClassName: "hidden px-2 py-3 sm:px-4 align-middle text-sm font-medium text-slate-700 sm:table-cell",
        } satisfies ArrivalColumnMeta,
        cell: ({ row }) => formatDateTime(row.original.plannedCheckInAt),
      },
      {
        id: "status",
        header: "Trạng thái",
        meta: {
          headerClassName: "px-2 py-3 sm:px-4 ",
          cellClassName: "px-2 py-3 sm:px-4 align-middle ",
        } satisfies ArrivalColumnMeta,
        cell: ({ row }) => {
          const statusDisplay = getArrivalStatusDisplay(row.original, todayYmd);
          return (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold  ${statusDisplay.badgeClass}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${statusDisplay.dotClass}`} />
              <span>{statusDisplay.label}</span>
            </span>
          );
        },
      },
    ],
    [todayYmd, canAssignRoom],
  );

  const table = useReactTable({
    data: arrivals,
    columns,
    getRowId: (row) => row.id,
    getCoreRowModel: getCoreRowModel(),
  });

  return (
    <>
      {priorityItems.length > 0 ? (
        <div className="mt-3">
          <PriorityRoomsControlSection
            items={priorityItems}
            targetDateLabel={todayYmd.split("-").reverse().join("/")}
            isFutureDate={false}
            canCheckInStay={canCheckInStay}
            canManageRooms={false}
            canManageReservations={canAssignRoom}
            onInspectItem={openArrivalFromPriority}
            onPrimaryAction={openArrivalFromPriority}
          />
        </div>
      ) : null}
      <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              {table.getHeaderGroups().map((headerGroup) => (
                <tr
                  key={headerGroup.id}
                  className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wider text-slate-500"
                >
                  {headerGroup.headers.map((header) => {
                    const meta = header.column.columnDef.meta as ArrivalColumnMeta | undefined;
                    return (
                      <th
                        key={header.id}
                        scope="col"
                        className={meta?.headerClassName ?? "px-2 py-3 sm:px-4"}
                      >
                        {header.isPlaceholder
                          ? null
                          : flexRender(header.column.columnDef.header, header.getContext())}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {table.getRowModel().rows.map((row) => {
                return (
                  <tr
                    key={row.id}
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      lastFocusedTriggerRef.current = e.currentTarget;
                      setSelectedArrival(row.original);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        lastFocusedTriggerRef.current = e.currentTarget;
                        setSelectedArrival(row.original);
                      }
                    }}
                    className="cursor-pointer transition-colors hover:bg-slate-50/90 focus-visible:outline-2 focus-visible:outline-blue-700"
                  >
                    {row.getVisibleCells().map((cell) => {
                      const meta = cell.column.columnDef.meta as ArrivalColumnMeta | undefined;
                      return (
                        <td
                          key={cell.id}
                          className={meta?.cellClassName ?? "px-2 py-3 sm:px-4 align-middle"}
                        >
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <FrontDeskArrivalDetailPanel
        isOpen={Boolean(selectedArrival)}
        onClose={() => setSelectedArrival(null)}
        hotelId={hotelId}
        arrival={selectedArrival}
        todayYmd={todayYmd}
        canCheckInStay={canCheckInStay}
        canManageReservations={canManageReservations}
        canOperateArrivals={canOperateArrivals}
        canViewBilling={canViewBilling}
        canCheckoutBilling={canCheckoutBilling}
        canCheckOutStay={canCheckOutStay}
        triggerElementRef={lastFocusedTriggerRef}
      />
    </>
  );
}
