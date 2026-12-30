"use client";

import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type CellContext,
  type ColumnDef,
} from "@tanstack/react-table";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { FrontDeskRoomDetailPanel } from "@/features/hotel-ops/components/front-desk-room-detail-panel";
import type { HotelRoomSummary } from "@/features/hotel-ops/types/hotel-ops-contract";
import { BookingSourceBadge } from "@/features/hotel-ops/components/booking-source-badge";
import { InHouseBcaControls, InHouseBcaStatus, useInHouseBca } from "@/features/kbtt/components/in-house-bca-status";
import type { KbttDeclarationListItem } from "@/features/kbtt/types/kbtt-contract";

export type FrontDeskInHouseTableProps = {
  hotelId: string;
  rooms: HotelRoomSummary[];
  renderedAtIso: string;
  canViewBilling: boolean;
  canCheckoutBilling: boolean;
  canManageStays: boolean;
  canCheckOutStay: boolean;
  canCheckInStay: boolean;
  canViewRequests: boolean;
  canViewKbtt: boolean;
  canManageKbtt: boolean;
  canConfigureKbtt: boolean;
};

type InHouseColumnMeta = {
  headerClassName: string;
  cellClassName: string;
};

type FrontDeskInHouseTableMeta = {
  onOpenRoom: (room: HotelRoomSummary, trigger: HTMLElement) => void;
  hotelId: string;
  canManageKbtt: boolean;
  bcaData?: (KbttDeclarationListItem[] & { delivery?: { state: string } });
  bcaPending: boolean;
  bcaError: boolean;
  onRefreshBca: () => void;
  renderedAtTime: number;
  expandedBcaStayIds: Record<string, boolean>;
  onToggleBcaExpand: (rowKey: string) => void;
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

function GuestCell({ row, table }: CellContext<HotelRoomSummary, unknown>) {
  const room = row.original;
  const meta = table.options.meta as FrontDeskInHouseTableMeta | undefined;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button type="button"
        className="min-h-11 text-left text-base font-semibold text-blue-800 hover:underline focus-visible:outline-2 focus-visible:outline-blue-700"
        onClick={(event) => meta?.onOpenRoom(room, event.currentTarget)}>
        {room.activeStay?.guestDisplayName || "Khách lưu trú"}
      </button>
      <BookingSourceBadge bookingChannel={room.activeStay?.bookingChannel} />
    </div>
  );
}

function RoomCell({ row, table }: CellContext<HotelRoomSummary, unknown>) {
  const meta = table.options.meta as FrontDeskInHouseTableMeta | undefined;
  const room = row.original;
  const stay = room.activeStay;
  const roomNumber = room.roomNumber || "Chưa rõ";
  const renderedAtTime = meta?.renderedAtTime ?? 0;
  const isOverdue = Boolean(
    stay?.plannedCheckOutAt &&
      new Date(stay.plannedCheckOutAt).getTime() < renderedAtTime,
  );
  return (
    <div className="inline-flex items-center gap-2">
      <span className="font-bold text-slate-800 text-base group-hover:text-blue-900 transition-colors">
        Phòng {roomNumber}
      </span>
      {isOverdue ? (
        <span className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-xs font-bold text-rose-700 whitespace-nowrap">
          <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-pulse" />
          <span>Quá hạn</span>
        </span>
      ) : null}
    </div>
  );
}

function CheckedInCell({ row }: CellContext<HotelRoomSummary, unknown>) {
  const stay = row.original.activeStay;
  return (
    <span className="text-sm font-medium text-slate-700 tabular-nums">
      {formatDateTime(stay?.checkedInAt ?? stay?.plannedCheckInAt)}
    </span>
  );
}

function PlannedCheckOutCell({ row, table }: CellContext<HotelRoomSummary, unknown>) {
  const meta = table.options.meta as FrontDeskInHouseTableMeta | undefined;
  const stay = row.original.activeStay;
  const renderedAtTime = meta?.renderedAtTime ?? 0;
  const isOverdue = Boolean(
    stay?.plannedCheckOutAt &&
      new Date(stay.plannedCheckOutAt).getTime() < renderedAtTime,
  );
  return (
    <span className={`text-sm ${isOverdue ? "font-bold text-rose-600" : "font-medium text-slate-700"}`}>
      {formatDateTime(stay?.plannedCheckOutAt)}
    </span>
  );
}

function BcaCell({ row, table }: CellContext<HotelRoomSummary, unknown>) {
  const meta = table.options.meta as FrontDeskInHouseTableMeta | undefined;
  const stayId = row.original.activeStay?.id;
  const hotelId = meta?.hotelId ?? "";
  const bcaData = meta?.bcaData;
  const bcaRows = useMemo(
    () => (bcaData ?? []).filter((item) => Boolean(stayId && item.stayId === stayId)),
    [bcaData, stayId],
  );
  const rowKey = stayId || row.original.id;
  const isExpanded = Boolean(meta?.expandedBcaStayIds[rowKey]);

  return (
    <InHouseBcaStatus
      hotelId={hotelId}
      stayId={stayId}
      rows={bcaRows}
      loading={meta?.bcaPending ?? false}
      failed={meta?.bcaError ?? false}
      canManage={meta?.canManageKbtt ?? false}
      connectionIssue={
        bcaData?.delivery?.state === "RUNNING"
          ? null
          : bcaData?.delivery?.state === "NOT_CONFIGURED"
            ? "Cần kết nối BCA trước khi gửi."
            : "Gửi BCA đang tạm dừng."
      }
      isOpen={isExpanded}
      onToggle={() => {
        meta?.onToggleBcaExpand(rowKey);
      }}
      onRefresh={() => {
        meta?.onRefreshBca();
      }}
    />
  );
}

const IN_HOUSE_COLUMNS: ColumnDef<HotelRoomSummary>[] = [
  {
    id: "guest",
    header: "Khách hàng",
    meta: {
      headerClassName: "px-2 py-3 sm:px-4",
      cellClassName: "px-2 py-3 sm:px-4 align-middle",
    } satisfies InHouseColumnMeta,
    cell: GuestCell,
  },
  {
    id: "room",
    header: "Phòng",
    meta: {
      headerClassName: "px-2 py-3 sm:px-4 whitespace-nowrap",
      cellClassName: "px-2 py-3 sm:px-4 align-middle whitespace-nowrap",
    } satisfies InHouseColumnMeta,
    cell: RoomCell,
  },
  {
    id: "checkedIn",
    header: "Nhận phòng",
    meta: {
      headerClassName: "px-2 py-3 sm:px-4 whitespace-nowrap",
      cellClassName: "px-2 py-3 sm:px-4 align-middle whitespace-nowrap",
    } satisfies InHouseColumnMeta,
    cell: CheckedInCell,
  },
  {
    id: "plannedCheckOut",
    header: "Dự kiến trả",
    meta: {
      headerClassName: "px-2 py-3 sm:px-4 whitespace-nowrap",
      cellClassName: "px-2 py-3 sm:px-4 align-middle whitespace-nowrap",
    } satisfies InHouseColumnMeta,
    cell: PlannedCheckOutCell,
  },
  {
    id: "bca",
    header: "Trạng thái BCA",
    meta: { headerClassName: "px-2 py-3 sm:px-4", cellClassName: "px-2 py-3 sm:px-4 align-middle" } satisfies InHouseColumnMeta,
    cell: BcaCell,
  },
];

export function FrontDeskInHouseTable({
  hotelId,
  rooms,
  renderedAtIso,
  canViewBilling,
  canCheckoutBilling,
  canManageStays,
  canCheckOutStay,
  canCheckInStay,
  canViewKbtt,
  canManageKbtt,
  canConfigureKbtt,
}: FrontDeskInHouseTableProps) {
  const [selectedRoomSnapshot, setSelectedRoom] = useState<HotelRoomSummary | null>(null);
  const selectedRoom = selectedRoomSnapshot
    ? (rooms.find((r) => r.id === selectedRoomSnapshot.id) ?? selectedRoomSnapshot)
    : null;
  const [expandedBcaStayIds, setExpandedBcaStayIds] = useState<Record<string, boolean>>({});
  const lastFocusedTriggerRef = useRef<HTMLElement | null>(null);
  const renderedAtTime = new Date(renderedAtIso).getTime();

  const stayIds = useMemo(
    () => rooms.flatMap((room) => (room.activeStay?.id ? [room.activeStay.id] : [])),
    [rooms],
  );
  const bca = useInHouseBca(hotelId, stayIds, canViewKbtt);

  const handleToggleBcaExpand = useCallback((rowKey: string) => {
    setExpandedBcaStayIds((prev) => ({
      ...prev,
      [rowKey]: !prev[rowKey],
    }));
  }, []);

  const handleRefreshBca = useCallback(() => {
    void bca.refetch();
  }, [bca]);

  const meta: FrontDeskInHouseTableMeta = useMemo(
    () => ({
      onOpenRoom: (room, trigger) => {
        lastFocusedTriggerRef.current = trigger;
        setSelectedRoom(room);
      },
      hotelId,
      canManageKbtt,
      bcaData: bca.data,
      bcaPending: bca.isPending,
      bcaError: bca.isError,
      onRefreshBca: handleRefreshBca,
      renderedAtTime,
      expandedBcaStayIds,
      onToggleBcaExpand: handleToggleBcaExpand,
    }),
    [
      hotelId,
      canManageKbtt,
      bca.data,
      bca.isPending,
      bca.isError,
      handleRefreshBca,
      renderedAtTime,
      expandedBcaStayIds,
      handleToggleBcaExpand,
    ],
  );

  const table = useReactTable({
    data: rooms,
    columns: IN_HOUSE_COLUMNS,
    getRowId: (row) => row.id,
    getCoreRowModel: getCoreRowModel(),
    state: { columnVisibility: { bca: canViewKbtt } },
    meta,
  });

  return (
    <>
      {canViewKbtt ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          {bca.data?.delivery ? (
            <p role="status" className="text-base text-slate-700">
              {bca.data.delivery.state === "RUNNING"
                ? "Gửi BCA đang hoạt động"
                : bca.data.delivery.state === "PAUSED"
                  ? "Gửi BCA đang tạm dừng"
                  : "Chưa kết nối BCA"}
            </p>
          ) : null}
          {canConfigureKbtt ? <InHouseBcaControls hotelId={hotelId} /> : null}
        </div>
      ) : null}
      {canViewKbtt && bca.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-base text-amber-900">
          <span>Không tải được trạng thái BCA.</span>
          <button
            type="button"
            disabled={bca.isFetching}
            onClick={() => void bca.refetch()}
            className="min-h-11 rounded-lg px-3 font-semibold underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
          >
            Thử lại
          </button>
        </div>
      ) : null}
      <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              {table.getHeaderGroups().map((headerGroup) => (
                <tr
                  key={headerGroup.id}
                  className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wider text-slate-500"
                >
                  {headerGroup.headers.map((header) => {
                    const columnMeta = header.column.columnDef.meta as InHouseColumnMeta | undefined;
                    return (
                      <th
                        key={header.id}
                        scope="col"
                        className={columnMeta?.headerClassName ?? "px-2 py-3 sm:px-4"}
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
                    tabIndex={0}
                    onClick={(e) => {
                      const target = e.target as HTMLElement | null;
                      if (target?.closest("button, a, input, select, textarea, [data-interactive='true']")) {
                        return;
                      }
                      lastFocusedTriggerRef.current = e.currentTarget;
                      setSelectedRoom(row.original);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        const target = e.target as HTMLElement | null;
                        if (target?.closest("button, a, input, select, textarea, [data-interactive='true']")) {
                          return;
                        }
                        e.preventDefault();
                        lastFocusedTriggerRef.current = e.currentTarget;
                        setSelectedRoom(row.original);
                      }
                    }}
                    className="cursor-pointer transition-colors hover:bg-slate-50/90 focus-visible:outline-2 focus-visible:outline-blue-700"
                  >
                    {row.getVisibleCells().map((cell) => {
                      const cellMeta = cell.column.columnDef.meta as InHouseColumnMeta | undefined;
                      return (
                        <td
                          key={cell.id}
                          className={cellMeta?.cellClassName ?? "px-2 py-3 sm:px-4 align-middle"}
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

      <FrontDeskRoomDetailPanel
        isOpen={Boolean(selectedRoom)}
        onClose={() => setSelectedRoom(null)}
        hotelId={hotelId}
        room={selectedRoom}
        canViewBilling={canViewBilling}
        canCheckoutBilling={canCheckoutBilling}
        canManageStays={canManageStays}
        canCheckOutStay={canCheckOutStay}
        canCheckInStay={canCheckInStay}
        triggerElementRef={lastFocusedTriggerRef}
      />
    </>
  );
}
