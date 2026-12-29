"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { showErrorAlert, showSuccessAlert } from "@/libs/swal";
import {
  useHotelBreakfastMutations,
  useHotelBreakfastSchedule,
} from "../hooks/use-hotel-breakfast";
import type {
  BreakfastOrder,
  BreakfastOrderStatus,
  BreakfastScheduleResponse,
  BreakfastUnorderedStay,
} from "../types/breakfast-contract";
import {
  BREAKFAST_DELIVERY_LABELS,
  BREAKFAST_STATUS_LABELS,
  BREAKFAST_STATUS_TONES,
  formatBreakfastPrice,
} from "../utils/breakfast-display";
import {
  BreakfastOrderDetailModal,
  StaffUpsertBreakfastOrderModal,
} from "./breakfast-order-modals";

type ScheduleRow =
  | { kind: "ORDER"; key: string; order: BreakfastOrder }
  | { kind: "UNORDERED"; key: string; stay: BreakfastUnorderedStay };

type Props = {
  hotelId: string;
  serviceDate: string | undefined;
  canManage: boolean;
  onScheduleLoaded?: (data: BreakfastScheduleResponse) => void;
  externalOpenOrderForStayId?: string | null;
  onConsumeExternalOrderRequest?: () => void;
};

export function BreakfastScheduleTab({
  hotelId,
  serviceDate,
  canManage,
  onScheduleLoaded,
  externalOpenOrderForStayId,
  onConsumeExternalOrderRequest,
}: Props) {
  const [statusFilter, setStatusFilter] = useState<BreakfastOrderStatus | "UNORDERED" | "ALL">(
    "ALL",
  );
  const [servingSlotFilter, setServingSlotFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [detailOrder, setDetailOrder] = useState<BreakfastOrder | null>(null);
  const [orderModalTarget, setOrderModalTarget] = useState<{
    stayId?: string;
    existingOrder?: BreakfastOrder | null;
  } | null>(null);

  const query = useMemo(
    () => ({
      serviceDate,
      status: statusFilter === "ALL" ? undefined : statusFilter,
      servingSlot: servingSlotFilter || undefined,
      q: searchQuery.trim() || undefined,
    }),
    [serviceDate, statusFilter, servingSlotFilter, searchQuery],
  );

  const { data, isLoading, isError, error, refetch } = useHotelBreakfastSchedule(hotelId, query);
  const { updateOrderStatus, isUpdatingOrderStatus, updatingOrderId } =
    useHotelBreakfastMutations(hotelId);

  useEffect(() => {
    if (data && onScheduleLoaded) {
      onScheduleLoaded(data);
    }
  }, [data, onScheduleLoaded]);

  const effectiveOrderModal =
    orderModalTarget ??
    (externalOpenOrderForStayId !== undefined && externalOpenOrderForStayId !== null
      ? { stayId: externalOpenOrderForStayId || undefined, existingOrder: null }
      : null);

  const closeOrderModal = () => {
    setOrderModalTarget(null);
    onConsumeExternalOrderRequest?.();
  };

  const rows: ScheduleRow[] = useMemo(() => {
    if (!data) return [];
    const orderedRows: ScheduleRow[] = data.orders.map((order) => ({
      kind: "ORDER",
      key: `order-${order.id}`,
      order,
    }));
    const unorderedRows: ScheduleRow[] = data.unorderedStays.map((stay) => ({
      kind: "UNORDERED",
      key: `stay-${stay.stayId}`,
      stay,
    }));
    return [...orderedRows, ...unorderedRows];
  }, [data]);

  const allEligibleRooms = useMemo(() => {
    if (!data) return [];
    const map = new Map<
      string,
      { stayId: string; roomNumber: string; guestName: string; guestCount: number }
    >();
    for (const stay of data.unorderedStays) {
      map.set(stay.stayId, {
        stayId: stay.stayId,
        roomNumber: stay.roomNumber,
        guestName: stay.guestName,
        guestCount: stay.guestCount,
      });
    }
    for (const ord of data.orders) {
      if (!map.has(ord.stayId)) {
        map.set(ord.stayId, {
          stayId: ord.stayId,
          roomNumber: ord.roomNumber,
          guestName: ord.guestName,
          guestCount: ord.guestCount,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.roomNumber.localeCompare(b.roomNumber, "vi", { numeric: true }),
    );
  }, [data]);

  const handleQuickAdvance = useCallback(
    async (order: BreakfastOrder, nextStatus: "CONFIRMED" | "PREPARING" | "SERVED") => {
      try {
        await updateOrderStatus(order.id, { status: nextStatus });
        await showSuccessAlert(
          "Đã cập nhật",
          `Phòng ${order.roomNumber} đã chuyển sang “${BREAKFAST_STATUS_LABELS[nextStatus]}”.`,
        );
      } catch (err) {
        await showErrorAlert("Không thể cập nhật trạng thái", err);
      }
    },
    [updateOrderStatus],
  );

  const columns: DataTableColumn<ScheduleRow>[] = useMemo(
    () => [
      {
        id: "room",
        header: "Phòng",
        width: "w-[10%]",
        align: "center",
        cell: (row) => {
          const roomNumber = row.kind === "ORDER" ? row.order.roomNumber : row.stay.roomNumber;
          return (
            <span className="inline-flex whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-sm font-bold text-[#25483f]">
              P.{roomNumber}
            </span>
          );
        },
      },
      {
        id: "guest",
        header: "Khách lưu trú",
        width: "w-[22%]",
        align: "center",
        cell: (row) => {
          const name = row.kind === "ORDER" ? row.order.guestName : row.stay.guestName;
          return <span className="block truncate font-semibold text-slate-900">{name}</span>;
        },
      },
      {
        id: "slot",
        header: "Khung giờ",
        width: "w-[13%]",
        align: "center",
        cell: (row) =>
          row.kind === "UNORDERED" ? (
            <span className="text-sm text-slate-400">—</span>
          ) : (
            <span className="whitespace-nowrap font-medium text-slate-800">
              {row.order.servingSlot}
            </span>
          ),
      },
      {
        id: "delivery",
        header: "Hình thức",
        width: "w-[13%]",
        align: "center",
        cell: (row) =>
          row.kind === "UNORDERED" ? (
            <span className="text-sm text-slate-400">—</span>
          ) : (
            <span className="whitespace-nowrap rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-medium text-slate-700">
              {BREAKFAST_DELIVERY_LABELS[row.order.deliveryMode]}
            </span>
          ),
      },
      {
        id: "portions",
        header: "Số suất",
        width: "w-[10%]",
        align: "center",
        headerClassName: "whitespace-nowrap",
        cell: (row) =>
          row.kind === "UNORDERED" ? (
            <span className="text-sm text-slate-400">—</span>
          ) : (
            <span className="whitespace-nowrap font-semibold text-slate-900">
              {row.order.totalPortions} món
            </span>
          ),
      },
      {
        id: "fee",
        header: "Phí",
        width: "w-[10%]",
        align: "center",
        cell: (row) =>
          row.kind === "UNORDERED" ? (
            <span className="text-sm text-slate-400">—</span>
          ) : (
            <span
              className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                row.order.totalAmount > 0
                  ? "bg-amber-50 text-amber-800"
                  : "bg-emerald-50 text-emerald-700"
              }`}
            >
              {formatBreakfastPrice(row.order.totalAmount, row.order.currency, "Miễn phí")}
            </span>
          ),
      },
      {
        id: "status",
        header: "Trạng thái",
        type: "status",
        width: "w-[11%]",
        align: "center",
        cell: (row) => {
          const statusKey = row.kind === "ORDER" ? row.order.status : "UNORDERED";
          return (
            <span
              className={`inline-flex whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold ${BREAKFAST_STATUS_TONES[statusKey]}`}
            >
              {BREAKFAST_STATUS_LABELS[statusKey]}
            </span>
          );
        },
      },
      {
        id: "actions",
        header: "Thao tác",
        align: "center",
        width: "w-[11%]",
        cell: (row) => {
          if (row.kind === "UNORDERED") {
            return canManage ? (
              <button
                type="button"
                onClick={() =>
                  setOrderModalTarget({ stayId: row.stay.stayId, existingOrder: null })
                }
                className="min-h-9 whitespace-nowrap rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
              >
                + Đặt hộ
              </button>
            ) : (
              <span className="text-xs text-slate-400">—</span>
            );
          }

          const ord = row.order;
          const isBusy = isUpdatingOrderStatus && updatingOrderId === ord.id;
          if (canManage && ord.status === "SUBMITTED") {
            return (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleQuickAdvance(ord, "CONFIRMED")}
                className="min-h-9 whitespace-nowrap rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white shadow-xs shadow-emerald-600/20 hover:bg-emerald-500 disabled:opacity-60"
              >
                Duyệt
              </button>
            );
          }
          if (canManage && (ord.status === "CONFIRMED" || ord.status === "PREPARING")) {
            return (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleQuickAdvance(ord, "SERVED")}
                className="min-h-9 whitespace-nowrap rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white shadow-xs shadow-emerald-600/20 hover:bg-emerald-500 disabled:opacity-60"
              >
                Đã phục vụ
              </button>
            );
          }
          return (
            <button
              type="button"
              onClick={() => setDetailOrder(ord)}
              className="min-h-9 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Chi tiết
            </button>
          );
        },
      },
    ],
    [canManage, handleQuickAdvance, isUpdatingOrderStatus, updatingOrderId],
  );

  const summary = data?.summary;
  const prepItems = data?.kitchenPrepSummary ?? [];

  return (
    <div className="space-y-5">
      {/* Kitchen Prep Summary Strip */}
      <section aria-label="Tổng hợp chuẩn bị cho bếp">
        <div className="flex flex-wrap items-stretch gap-3">
          <div className="min-w-[240px] rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-2xs">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Đã đặt
            </span>
            <div className="mt-1.5 flex flex-wrap items-baseline gap-2.5">
              <strong className="text-2xl font-bold text-[#25483f]">
                {summary?.orderedRooms ?? 0} / {summary?.totalEligibleRooms ?? 0}
              </strong>
              {(summary?.unorderedRooms ?? 0) > 0 ? (
                <button
                  type="button"
                  onClick={() => setStatusFilter("UNORDERED")}
                  className="whitespace-nowrap rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                >
                  {summary?.unorderedRooms} phòng chưa chọn
                </button>
              ) : null}
            </div>
          </div>

          {prepItems.slice(0, 8).map((item) => (
            <div
              key={item.key}
              className="flex min-w-[160px] flex-col justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-2xs"
            >
              <span className="line-clamp-1 text-sm font-semibold text-slate-800">
                {item.itemName}
              </span>
              <div className="mt-1.5 flex items-baseline justify-between gap-2">
                <strong className="text-lg font-bold text-emerald-700">
                  {item.totalQuantity} suất
                </strong>
                <span className="whitespace-nowrap text-xs font-medium text-slate-500">
                  {item.orderCount} phòng
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Filters & Lean Table */}
      <DataTable<ScheduleRow>
        columns={columns}
        data={rows}
        getRowKey={(row) => row.key}
        minWidth="100%"
        onRowClick={(row) => {
          if (row.kind === "ORDER") {
            setDetailOrder(row.order);
          } else if (canManage) {
            setOrderModalTarget({ stayId: row.stay.stayId, existingOrder: null });
          }
        }}
        loading={isLoading}
        error={isError ? (error instanceof Error ? error : "Không thể tải lịch bữa sáng") : null}
        onRetry={() => void refetch()}
        emptyState={{
          title: "Không có dữ liệu phù hợp",
          icon: <VsIcon name="restaurant" className="text-3xl text-emerald-600" />,
        }}
        toolbar={
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  {
                    key: "ALL",
                    label: `Tất cả (${(summary?.orderedRooms ?? 0) + (summary?.unorderedRooms ?? 0)})`,
                  },
                  { key: "SUBMITTED", label: `Chờ duyệt (${summary?.submitted ?? 0})` },
                  { key: "CONFIRMED", label: `Đã duyệt (${summary?.confirmed ?? 0})` },
                  { key: "SERVED", label: `Đã phục vụ (${summary?.served ?? 0})` },
                  { key: "UNORDERED", label: `Chưa đặt (${summary?.unorderedRooms ?? 0})` },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setStatusFilter(pill.key)}
                  className={`min-h-9 whitespace-nowrap rounded-xl px-3 text-xs font-semibold transition-colors ${
                    statusFilter === pill.key
                      ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative min-w-[210px] flex-1 sm:flex-initial">
                <VsIcon
                  name="search"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg text-slate-400"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm số phòng, tên khách..."
                  className="min-h-10 w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>

              <select
                value={servingSlotFilter}
                onChange={(e) => setServingSlotFilter(e.target.value)}
                aria-label="Lọc theo khung giờ phục vụ"
                className="min-h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-700"
              >
                <option value="">Tất cả khung giờ</option>
                {(data?.config.timeSlots ?? []).map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
            </div>
          </div>
        }
      />

      {/* Unified Detail & Edit Box Ngang Modal */}
      {detailOrder && data ? (
        <BreakfastOrderDetailModal
          hotelId={hotelId}
          order={detailOrder}
          config={data.config}
          canManage={canManage}
          onClose={() => setDetailOrder(null)}
        />
      ) : null}

      {/* Staff Upsert / Đặt hộ Box Ngang Modal */}
      {effectiveOrderModal && data ? (
        <StaffUpsertBreakfastOrderModal
          hotelId={hotelId}
          serviceDate={data.serviceDate}
          config={data.config}
          eligibleRooms={allEligibleRooms}
          initialStayId={effectiveOrderModal.stayId}
          existingOrder={effectiveOrderModal.existingOrder}
          onClose={closeOrderModal}
        />
      ) : null}
    </div>
  );
}
