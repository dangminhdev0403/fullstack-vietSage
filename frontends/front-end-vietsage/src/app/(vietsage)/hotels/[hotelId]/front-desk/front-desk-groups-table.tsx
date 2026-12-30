"use client";

import { useMemo, useRef, useState } from "react";
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from "@tanstack/react-table";

import { GroupOperationsDrawer } from "@/features/hotel-ops/components/group-operations-drawer";
import type { HotelArrivalGroup } from "@/features/hotel-ops/types/hotel-ops-contract";

type Props = {
  hotelId: string;
  groups: HotelArrivalGroup[];
  todayYmd: string;
  canOperateArrivals: boolean;
  canCheckInStay: boolean;
  canCheckOutStay: boolean;
};

const dateFormatter = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  dateStyle: "short",
});

function stayDates(group: HotelArrivalGroup) {
  return [group.earliestCheckInAt, group.latestCheckOutAt]
    .map((date) => dateFormatter.format(new Date(date)))
    .join(" – ");
}

function groupStatus(group: HotelArrivalGroup) {
  if (group.checkedInRooms === group.totalRooms) return "Đang lưu trú";
  if (group.checkedInRooms > 0 && group.arrivingRooms > 0) return "Đang nhận phòng";
  if (group.checkedInRooms > 0) return "Đang lưu trú";
  if (group.arrivingRooms > 0) return "Chờ nhận phòng";
  return "Đã kết thúc";
}

export function FrontDeskGroupsTable({
  hotelId, groups, todayYmd, canOperateArrivals, canCheckInStay, canCheckOutStay,
}: Props) {
  const [activeGroupCode, setActiveGroupCode] = useState<string | null>(null);
  const lastFocusedTriggerRef = useRef<HTMLElement | null>(null);
  const columns = useMemo<ColumnDef<HotelArrivalGroup>[]>(() => [
    {
      id: "group",
      header: "Đoàn khách",
      cell: ({ row }) => (
        <div>
          <button
            type="button"
            className="block min-h-11 text-left text-base font-semibold text-blue-800 hover:underline focus-visible:outline-2 focus-visible:outline-blue-700"
            onClick={(event) => {
              lastFocusedTriggerRef.current = event.currentTarget;
              setActiveGroupCode(row.original.groupCode);
            }}
          >
            {row.original.leadGuestName}
            <span className="ml-1.5 text-sm font-medium text-slate-600">#{row.original.groupCode}</span>
          </button>
          <span className="text-sm text-slate-600 sm:hidden">{stayDates(row.original)}</span>
        </div>
      ),
    },
    {
      id: "rooms",
      header: "Phòng",
      cell: ({ row }) => (
        <>
          <span>{row.original.totalRooms}</span>
          {row.original.unassignedRoomCount > 0 ? (
            <span className="block text-sm font-semibold text-amber-800">
              {row.original.unassignedRoomCount} chưa gán
            </span>
          ) : null}
        </>
      ),
    },
    {
      id: "dates",
      header: "Lịch lưu trú",
      cell: ({ row }) => stayDates(row.original),
    },
    {
      id: "status",
      header: "Trạng thái",
      cell: ({ row }) => groupStatus(row.original),
    },
  ], []);

  const table = useReactTable({ data: groups, columns, getRowId: (row) => row.groupCode, getCoreRowModel: getCoreRowModel() });

  return (
    <>
      <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full border-collapse text-left">
          <thead className="bg-slate-50 text-sm text-slate-700">
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                {group.headers.map((header) => (
                  <th key={header.id} scope="col" className={header.id === "dates"
                    ? "hidden px-4 py-3 sm:table-cell" : "px-2 py-3 sm:px-4"}>
                    {flexRender(header.column.columnDef.header, header.getContext())}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-slate-200">
            {table.getRowModel().rows.map((row) => (
              <tr
                key={row.id}
                tabIndex={0}
                onClick={(e) => {
                  const target = e.target as HTMLElement | null;
                  if (target?.closest("button, a, input, select, textarea, [data-interactive='true']")) {
                    return;
                  }
                  lastFocusedTriggerRef.current = e.currentTarget;
                  setActiveGroupCode(row.original.groupCode);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    const target = e.target as HTMLElement | null;
                    if (target?.closest("button, a, input, select, textarea, [data-interactive='true']")) {
                      return;
                    }
                    e.preventDefault();
                    lastFocusedTriggerRef.current = e.currentTarget;
                    setActiveGroupCode(row.original.groupCode);
                  }
                }}
                className="cursor-pointer transition-colors hover:bg-slate-50/90 focus-visible:outline-2 focus-visible:outline-blue-700"
              >
                {row.getVisibleCells().map((cell) => (
                  <td key={cell.id} className={cell.column.id === "dates"
                    ? "hidden px-4 py-2 align-middle sm:table-cell" : "px-2 py-2 align-middle sm:px-4"}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <GroupOperationsDrawer
        isOpen={activeGroupCode !== null}
        onClose={() => setActiveGroupCode(null)}
        hotelId={hotelId}
        groupCode={activeGroupCode}
        todayYmd={todayYmd}
        canOperateArrivals={canOperateArrivals}
        canCheckInStay={canCheckInStay}
        canCheckOutStay={canCheckOutStay}
        triggerElementRef={lastFocusedTriggerRef}
      />
    </>
  );
}
