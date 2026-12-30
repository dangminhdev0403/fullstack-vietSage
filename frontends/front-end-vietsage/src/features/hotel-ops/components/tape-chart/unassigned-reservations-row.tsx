"use client";

import { memo, useMemo } from "react";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import type { RoomPlanBlock } from "@/features/hotel-ops/types/hotel-ops-contract";
import { matchesBlockQuery } from "@/features/hotel-ops/utils/tape-chart-filter-helpers";

const LANE_HEIGHT = 24;
const LANE_GAP = 2;
const VERTICAL_PADDING = 3;

function cleanGuestName(name: string): string {
  if (!name) return "";
  const cleaned = name
    .replace(/\s*\(?\s*đã thanh toán[^)]*\)?/gi, "")
    .replace(/\s*\(?\s*chưa thanh toán[^)]*\)?/gi, "")
    .replace(/\s*\(?\s*thanh toán tại khách sạn[^)]*\)?/gi, "")
    .trim();
  return cleaned || name;
}

function resolveChannelLabel(block: RoomPlanBlock): string {
  if (block.bookingChannel === "VIETSAGE_BOOKING") return "VietSage Booking";
  if (block.sourcePartnerName) return block.sourcePartnerName;
  if (block.channelName) return block.channelName;
  if (block.channel) return block.channel;
  if (block.bookingChannel) return block.bookingChannel;
  return "Trực tiếp";
}

interface PackedBlock {
  block: RoomPlanBlock;
  lane: number;
  leftPct: number;
  widthPct: number;
  isSpilloverFromPast: boolean;
  isSpilloverToNext: boolean;
}

export interface UnassignedReservationsRowProps {
  blocks: RoomPlanBlock[];
  daysList: Array<{
    ymd: string;
    dayLabel: string;
    dateNum: string;
    isToday: boolean;
    isWeekend: boolean;
  }>;
  readOnly?: boolean;
  isSearchActive?: boolean;
  searchQuery?: string;
  showRoomTypeChip?: boolean;
  label?: string;
  onDragStartBlock: (e: React.DragEvent, block: RoomPlanBlock) => void;
  onDragEndBlock?: () => void;
  onSelectBlock: (block: RoomPlanBlock) => void;
}

export const UnassignedReservationsRow = memo(function UnassignedReservationsRow({
  blocks,
  daysList,
  readOnly = false,
  isSearchActive = false,
  searchQuery = "",
  showRoomTypeChip = false,
  label = "Chưa gán phòng",
  onDragStartBlock,
  onDragEndBlock,
  onSelectBlock,
}: UnassignedReservationsRowProps) {
  const { packedBlocks, laneCount } = useMemo(() => {
    if (daysList.length === 0 || blocks.length === 0) {
      return { packedBlocks: [] as PackedBlock[], laneCount: 0 };
    }

    const firstDay = daysList[0].ymd;
    const lastDay = daysList[daysList.length - 1].ymd;

    const visible = blocks
      .filter((b) => b.endDate > firstDay && b.startDate <= lastDay)
      .sort((a, b) => {
        if (a.startDate !== b.startDate) return a.startDate.localeCompare(b.startDate);
        if (a.endDate !== b.endDate) return a.endDate.localeCompare(b.endDate);
        return a.id.localeCompare(b.id);
      });

    const laneEnds: string[] = [];
    const packed: PackedBlock[] = [];

    for (const block of visible) {
      const isSpilloverFromPast = block.startDate < firstDay;
      const isSpilloverToNext = block.endDate > lastDay;

      const startIndex = isSpilloverFromPast
        ? 0
        : daysList.findIndex((d) => d.ymd >= block.startDate);
      const endIndex = isSpilloverToNext
        ? -1
        : daysList.findIndex((d) => d.ymd >= block.endDate);

      const leftPct =
        startIndex === -1 || isSpilloverFromPast
          ? 0
          : (startIndex / daysList.length) * 100;

      const rawWidthPct =
        endIndex === -1 || isSpilloverToNext
          ? ((daysList.length - Math.max(0, startIndex)) / daysList.length) * 100
          : Math.max(
              (1 / daysList.length) * 100,
              (Math.max(1, endIndex - Math.max(0, startIndex)) / daysList.length) * 100,
            );

      const widthPct = Math.min(rawWidthPct, Math.max(0, 100 - leftPct));

      let assignedLane = laneEnds.findIndex((endYmd) => endYmd <= block.startDate);
      if (assignedLane === -1) {
        assignedLane = laneEnds.length;
        laneEnds.push(block.endDate);
      } else {
        laneEnds[assignedLane] = block.endDate;
      }

      packed.push({
        block,
        lane: assignedLane,
        leftPct,
        widthPct,
        isSpilloverFromPast,
        isSpilloverToNext,
      });
    }

    return { packedBlocks: packed, laneCount: laneEnds.length };
  }, [blocks, daysList]);

  if (packedBlocks.length === 0) {
    return null;
  }

  const rowHeight = Math.max(
    30,
    laneCount * (LANE_HEIGHT + LANE_GAP) - LANE_GAP + VERTICAL_PADDING * 2,
  );

  return (
    <div
      data-unassigned-row="true"
      className="flex w-full border-t border-rose-200 bg-rose-50/20"
      style={{ minHeight: `${rowHeight}px` }}
    >
      {/* Left Sticky Label Column */}
      <div
        className="sticky left-0 z-10 w-56 min-w-[224px] max-w-[224px] shrink-0 border-r border-slate-200 border-l-4 border-l-rose-500 bg-rose-50/95 px-2.5 py-1 flex items-center justify-between gap-1.5 shadow-xs"
        title={readOnly ? label : `${label} — kéo thả lên phòng trống cùng hạng để gán phòng`}
      >
        <span className="text-xs font-bold text-rose-700 truncate whitespace-nowrap">
          {label}
        </span>
        <span className="px-1.5 py-0.25 rounded-full bg-rose-600 text-white text-xs font-black whitespace-nowrap shrink-0">
          {packedBlocks.length}
        </span>
      </div>

      {/* Right Timeline Grid + Compact Stacked Bars */}
      <div
        className="flex flex-1 min-w-0 relative"
        style={{ minHeight: `${rowHeight}px` }}
      >
        {daysList.map((day) => (
          <div
            key={`unassigned-col-${day.ymd}`}
            className={`flex-1 min-w-[100px] border-r border-rose-200/40 ${
              day.isToday
                ? "bg-sky-50/30"
                : day.isWeekend
                  ? "bg-amber-50/20"
                  : ""
            }`}
          />
        ))}

        {packedBlocks.map(
          ({
            block,
            lane,
            leftPct,
            widthPct,
            isSpilloverFromPast,
            isSpilloverToNext,
          }) => {
            const displayName = cleanGuestName(block.guestName);
            const channelLabel = resolveChannelLabel(block);
            const displayCode = block.externalBookingCode || block.reservationCode;
            const isMatchedBySearch = Boolean(
              searchQuery &&
                searchQuery.trim().length > 0 &&
                matchesBlockQuery(block, searchQuery),
            );
            const isDraggable = !readOnly && block.movable;

            return (
              <div
                key={block.id}
                role="button"
                tabIndex={0}
                data-unassigned-block-id={block.id}
                data-block-id={block.id}
                data-block-kind="UNASSIGNED_RESERVATION"
                draggable={isDraggable}
                onDragStart={(e) => {
                  if (!isDraggable) {
                    e.preventDefault();
                    return;
                  }
                  onDragStartBlock(e, block);
                }}
                onDragEnd={() => {
                  onDragEndBlock?.();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectBlock(block);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation();
                    onSelectBlock(block);
                  }
                }}
                style={{
                  left: `calc(${leftPct}% + 4px)`,
                  width: `calc(${widthPct}% - 8px)`,
                  top: `${VERTICAL_PADDING + lane * (LANE_HEIGHT + LANE_GAP)}px`,
                  height: `${LANE_HEIGHT}px`,
                }}
                className={`absolute z-10 flex items-center gap-1 px-1.5 rounded-r-full rounded-l-md border border-blue-800 bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition-all overflow-hidden select-none ${
                  isDraggable
                    ? "cursor-grab active:cursor-grabbing hover:ring-2 hover:ring-blue-300"
                    : "cursor-pointer hover:ring-2 hover:ring-slate-300"
                } ${
                  isMatchedBySearch
                    ? "ring-2 ring-amber-300 ring-offset-1 shadow-md"
                    : isSearchActive
                      ? "ring-1 ring-emerald-300"
                      : ""
                }`}
                title={`${displayName}${displayCode ? ` · ${channelLabel} [${displayCode}]` : ` · ${channelLabel}`}${block.roomTypeName ? ` · ${block.roomTypeName}` : ""} · ${block.startDate} → ${block.endDate}${isDraggable ? " · Kéo thả lên phòng trống để gán" : ""}`}
              >
                {isSpilloverFromPast && (
                  <span className="text-xs text-amber-200 font-bold shrink-0">⬅</span>
                )}
                {isDraggable && (
                  <VsIcon
                    name="drag_indicator"
                    className="text-xs text-blue-200 shrink-0"
                  />
                )}
                <span className="text-xs font-bold truncate text-white">
                  {displayName}
                </span>
                <span className="text-xs font-medium text-blue-100 truncate shrink-0 max-w-[45%]">
                  · {channelLabel}
                </span>
                {showRoomTypeChip && block.roomTypeName && (
                  <span className="px-1.5 rounded bg-white/20 text-xs font-semibold text-white whitespace-nowrap shrink-0">
                    {block.roomTypeName}
                  </span>
                )}
                {isSpilloverToNext && (
                  <span className="text-xs text-amber-200 font-bold shrink-0 ml-auto">
                    ➡
                  </span>
                )}
              </div>
            );
          },
        )}
      </div>
    </div>
  );
});
