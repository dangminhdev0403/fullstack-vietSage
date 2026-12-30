"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createPortal } from "react-dom";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import {
  extractErrorMessage,
  formatBatchResultHtml,
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
  showWarningAlert,
  trustedAlertHtml,
} from "@/libs/swal";
import {
  useHotelBreakfastMutations,
  useHotelBreakfastSchedule,
} from "../hooks/use-hotel-breakfast";
import type {
  BreakfastOrder,
  BreakfastScheduleResponse,
  BreakfastUnorderedStay,
  UpdateBreakfastOrderStatusInput,
} from "../types/breakfast-contract";
import {
  BREAKFAST_DELIVERY_LABELS,
  BREAKFAST_STATUS_LABELS,
  BREAKFAST_STATUS_TONES,
  formatBreakfastPrice,
  formatYmdDisplay,
} from "../utils/breakfast-display";
import { BreakfastOrderModal, type BreakfastOrderTarget } from "./breakfast-order-modals";

type ScheduleRow =
  | { kind: "ORDER"; key: string; order: BreakfastOrder }
  | { kind: "UNORDERED"; key: string; stay: BreakfastUnorderedStay };

type Props = {
  hotelId: string;
  hotelName?: string;
  serviceDate?: string;
  canManage: boolean;
  onScheduleLoaded: (data: BreakfastScheduleResponse) => void;
  externalOpenOrderForStayId: string | null;
  onConsumeExternalOrderRequest: () => void;
};

const filters = [
  ["ALL", "Tất cả"],
  ["UNORDERED", "Chưa đặt"],
  ["SUBMITTED", "Chờ xác nhận"],
  ["CONFIRMED", "Đã duyệt"],
  ["SERVED", "Hoàn tất"],
  ["UNSUCCESSFUL", "Không thành công"],
] as const;
type Filter = (typeof filters)[number][0];

const primary =
  "min-h-11 whitespace-nowrap rounded-xl bg-emerald-600 px-3 text-base font-semibold text-white shadow-xs shadow-emerald-600/20 hover:bg-emerald-500 disabled:opacity-60";
const secondary =
  "min-h-11 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-3 text-base font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60";

function BreakfastPrepSummary({
  data,
  slot,
  hotelName,
}: {
  data: BreakfastScheduleResponse;
  slot: string;
  hotelName?: string;
}) {
  const [open, setOpen] = useState(false);
  const items = data.kitchenPrepSummary;
  const confirmed = data.orders.filter((order) => order.status === "CONFIRMED");
  const title = `Tổng hợp món · ${formatYmdDisplay(data.serviceDate)} · ${slot || "Tất cả khung giờ"}`;
  const sheet = open && (
    <>
      <h2 className="text-balance text-lg font-bold text-emerald-900">
        {hotelName ? `${hotelName} · ` : ""}
        {title}
      </h2>
      <p className="mt-1 text-pretty text-sm text-slate-700">
        {confirmed.length} đơn đã duyệt còn chờ phục vụ
      </p>
      <ul className="my-3 grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-2">
        {items.map((item) => (
          <li
            key={item.key}
            className="flex break-inside-avoid justify-between gap-2 border-b border-slate-200 py-2"
          >
            <span className="break-words">{item.itemName}</span>
            <strong className="shrink-0">{item.totalQuantity} suất</strong>
          </li>
        ))}
      </ul>
      {confirmed.map((order) => (
        <div key={order.id} className="break-inside-avoid py-1.5">
          <strong>
            Phòng {order.roomNumber} · {order.servingSlot} ·{" "}
            {BREAKFAST_DELIVERY_LABELS[order.deliveryMode]}
          </strong>
          <p className="text-pretty break-words">
            {order.items
              .map(
                (item) =>
                  `${item.quantity} × ${item.itemName}${item.itemNote ? ` (${item.itemNote})` : ""}`,
              )
              .join(", ")}
          </p>
          {order.guestNote && (
            <p className="text-pretty break-words font-semibold">
              Ghi chú của khách · {order.guestNote}
            </p>
          )}
        </div>
      ))}
    </>
  );

  return (
    <section>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={secondary}
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls="breakfast-prep"
        >
          {open ? "Thu gọn" : `Tổng hợp món (${items.length})`}
        </button>
        {open && items.length > 0 && (
          <button type="button" className={primary} onClick={() => window.print()}>
            <VsIcon name="print" className="mr-2 inline-block text-lg" />
            In tổng hợp
          </button>
        )}
      </div>
      <div
        id="breakfast-prep"
        hidden={!open}
        className="mt-3 rounded-2xl border border-slate-200 bg-white p-4 text-base text-slate-900"
      >
        {sheet}
      </div>
      {open &&
        items.length > 0 &&
        createPortal(
          <div className="breakfast-print hidden print:block">
            <style>{`@media print {
            body:has(> .breakfast-print) > :not(.breakfast-print) { display: none !important; }
            body:has(> .breakfast-print) { overflow: visible !important; height: auto !important; }
          }`}</style>
            {sheet}
          </div>,
          document.body,
        )}
    </section>
  );
}

export function BreakfastScheduleTab({
  hotelId,
  hotelName,
  serviceDate,
  canManage,
  onScheduleLoaded,
  externalOpenOrderForStayId,
  onConsumeExternalOrderRequest,
}: Props) {
  const [filter, setFilter] = useState<Filter>("ALL");
  const [slot, setSlot] = useState("");
  const initialRoom = useSearchParams().get("room");
  const [search, setSearch] = useState(initialRoom ?? "");
  const [target, setTarget] = useState<BreakfastOrderTarget | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const query = useMemo(
    () => ({ serviceDate, servingSlot: slot || undefined }),
    [serviceDate, slot],
  );
  const { data, isLoading, isError, error, refetch } = useHotelBreakfastSchedule(hotelId, query);
  const { updateOrderStatus, updateOrderStatusBatch, isUpdatingOrderStatus } =
    useHotelBreakfastMutations(hotelId);

  useEffect(() => {
    if (data) onScheduleLoaded(data);
  }, [data, onScheduleLoaded]);

  const activeTarget =
    target ??
    (externalOpenOrderForStayId != null && canManage
      ? { kind: "CREATE" as const, stayId: externalOpenOrderForStayId }
      : null);
  function closeModal() {
    setTarget(null);
    onConsumeExternalOrderRequest();
  }

  // The printout and the room picker share this single day's schedule with the list.
  const { rows, counts } = useMemo(() => {
    const rows: ScheduleRow[] = [];
    const counts: Record<Filter, number> = {
      ALL: 0,
      SUBMITTED: 0,
      CONFIRMED: 0,
      SERVED: 0,
      UNSUCCESSFUL: 0,
      UNORDERED: 0,
    };
    const term = search.trim().toLocaleLowerCase("vi");
    function add(row: ScheduleRow, group: Filter) {
      const room = row.kind === "ORDER" ? row.order : row.stay;
      if (
        term &&
        ![room.roomNumber, room.guestName, room.reservationCode].some((value) =>
          value.toLocaleLowerCase("vi").includes(term),
        )
      )
        return;
      counts.ALL++;
      counts[group]++;
      if (filter === "ALL" || filter === group) rows.push(row);
    }

    for (const order of data?.orders ?? []) {
      const group =
        order.status === "CANCELLED" || order.status === "NO_SHOW" ? "UNSUCCESSFUL" : order.status;
      // An edit, re-order or decision must unselect the old version in a batch.
      add({ kind: "ORDER", key: `${order.id}/${order.updatedAt}`, order }, group);
    }
    for (const stay of data?.unorderedStays ?? []) {
      if (!slot) add({ kind: "UNORDERED", key: stay.stayId, stay }, "UNORDERED");
    }
    return { rows, counts };
  }, [data, filter, search, slot]);

  const changedByGuest =
    data?.orders.filter(
      (order) =>
        order.status === "SUBMITTED" &&
        order.source === "GUEST_QR" &&
        order.updatedAt !== order.createdAt,
    ).length ?? 0;
  const lockedPending =
    data?.orders.filter((order) => order.status === "SUBMITTED" && order.isLocked).length ?? 0;
  const canComplete = !!data && data.serviceDate <= data.todayDate;
  const canPlace = canManage && !!data && data.serviceDate >= data.todayDate;
  const busy = isUpdatingOrderStatus || isError;
  const selectable =
    canManage && (filter === "SUBMITTED" || (filter === "CONFIRMED" && canComplete));
  const selectedSet = new Set(selected);
  const selectedRows = rows.filter((row) => selectedSet.has(row.key));
  const allSelected = rows.length > 0 && selectedRows.length === rows.length;

  async function decide(
    orders: BreakfastOrder[],
    status: UpdateBreakfastOrderStatusInput["status"],
    cancelReason?: string,
  ): Promise<boolean> {
    if (!canManage || busy || !orders.length) return false;
    const first = orders[0];
    const single = orders.length === 1;
    const completing = status === "SERVED";
    const action = completing
      ? "Hoàn tất"
      : status === "CONFIRMED"
        ? "Duyệt"
        : status === "CANCELLED"
          ? "Từ chối"
          : "Ghi nhận thất bại";
    if (orders.some((order) => order.currency !== first.currency)) {
      await showWarningAlert(
        "Không thể xử lý cùng lúc",
        "Hãy chọn các đơn có cùng đơn vị tiền tệ.",
      );
      return false;
    }
    const amount = orders.reduce((sum, order) => sum + order.totalAmount, 0);
    const { isConfirmed } = await showConfirmDialog({
      title: single
        ? `${action} bữa sáng phòng ${first.roomNumber}?`
        : `${action} ${orders.length} đơn ăn sáng?`,
      details: [
        { label: "Ngày dùng bữa", value: formatYmdDisplay(first.serviceDate) },
        ...(single
          ? [
              { label: "Khung giờ", value: first.servingSlot },
              {
                label: "Món",
                value: first.items.map((item) => `${item.quantity} × ${item.itemName}`).join(", "),
              },
            ]
          : [{ label: "Phòng", value: orders.map((order) => order.roomNumber).join(", ") }]),
        ...(cancelReason
          ? [{ label: "Lý do gửi khách", value: cancelReason }]
          : [
              {
                label: completing ? "Phụ thu vào phòng" : "Phụ thu dự kiến",
                value: formatBreakfastPrice(amount, first.currency, "0đ"),
              },
            ]),
      ],
      confirmText: action,
      cancelText: "Quay lại",
      confirmVariant: cancelReason ? "danger" : "primary",
      icon: cancelReason ? "warning" : "question",
    });
    if (!isConfirmed) return false;

    const requests = orders.map((order) => ({
      orderId: order.id,
      data: { status, expectedUpdatedAt: order.updatedAt, cancelReason },
    }));
    try {
      if (single) {
        await updateOrderStatus(first.id, requests[0].data);
      } else {
        const results = await updateOrderStatusBatch(requests);
        const rooms = new Map(orders.map((order) => [order.id, order.roomNumber]));
        const errors = results.flatMap((result) =>
          result.error == null
            ? []
            : [
                {
                  room: rooms.get(result.orderId),
                  message: extractErrorMessage(result.error),
                },
              ],
        );
        if (errors.length) {
          await showWarningAlert(
            "Một số đơn chưa cập nhật",
            trustedAlertHtml(
              formatBatchResultHtml({
                success: results.length - errors.length,
                errors,
                itemTypeLabel: "đơn",
                guidance: "Kiểm tra các phòng chưa cập nhật trước khi thử lại.",
              }),
            ),
          );
          return false;
        }
      }
      await showSuccessAlert(
        BREAKFAST_STATUS_LABELS[status],
        single
          ? `Phòng ${first.roomNumber} · ${formatYmdDisplay(first.serviceDate)}`
          : `Đã cập nhật ${orders.length} đơn.`,
      );
      return true;
    } catch (err) {
      await refetch();
      await showErrorAlert("Không thể cập nhật đơn", err);
      return false;
    } finally {
      setSelected([]);
    }
  }

  function openRow(row: ScheduleRow) {
    if (isUpdatingOrderStatus) return;
    if (row.kind === "ORDER") setTarget({ kind: "DETAIL", order: row.order });
    else if (canPlace) setTarget({ kind: "CREATE", stayId: row.stay.stayId });
  }

  const columns: DataTableColumn<ScheduleRow>[] = [
    {
      id: "room",
      header: "Phòng",
      width: "w-[7%]",
      cell: (row) => (
        <strong>{row.kind === "ORDER" ? row.order.roomNumber : row.stay.roomNumber}</strong>
      ),
    },
    {
      id: "guest",
      header: "Khách",
      width: "w-[12%]",
      cell: (row) => (
        <span className="block truncate">
          {row.kind === "ORDER" ? row.order.guestName : row.stay.guestName}
        </span>
      ),
    },
    {
      id: "slot",
      header: "Khung giờ",
      width: "w-[13%]",
      cell: (row) =>
        row.kind === "UNORDERED" ? (
          "—"
        ) : (
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            {row.order.servingSlot}
            {row.order.isLocked && ["SUBMITTED", "CONFIRMED"].includes(row.order.status) && (
              <VsIcon
                name="lock"
                title="Khách đã hết hạn chỉnh sửa"
                className="text-base text-amber-800"
              />
            )}
          </span>
        ),
    },
    {
      id: "delivery",
      header: "Hình thức",
      width: "w-[12%]",
      cell: (row) =>
        row.kind === "UNORDERED" ? "—" : BREAKFAST_DELIVERY_LABELS[row.order.deliveryMode],
    },
    {
      id: "items",
      header: "Thực đơn",
      width: "w-[14%]",
      cell: (row) => {
        if (row.kind === "UNORDERED") return "—";
        const text = row.order.items
          .map((item) => `${item.quantity} × ${item.itemName}`)
          .join(", ");
        return (
          <span className="block truncate" title={text}>
            {text}
          </span>
        );
      },
    },
    {
      id: "amount",
      header: "Phụ thu",
      width: "w-[10%]",
      align: "right",
      cell: (row) => {
        if (row.kind === "UNORDERED" || ["CANCELLED", "NO_SHOW"].includes(row.order.status))
          return "—";
        if (row.order.billingPostStatus === "VOIDED") return "Đã đảo tiền";
        return formatBreakfastPrice(row.order.totalAmount, row.order.currency, "0đ");
      },
    },
    {
      id: "status",
      header: "Trạng thái",
      width: "w-[14%]",
      align: "center",
      cell: (row) => {
        const key = row.kind === "ORDER" ? row.order.status : "UNORDERED";
        return (
          <span
            className={`whitespace-nowrap rounded-full border px-2 py-1 text-sm font-semibold ${BREAKFAST_STATUS_TONES[key]}`}
          >
            {BREAKFAST_STATUS_LABELS[key]}
          </span>
        );
      },
    },
    {
      id: "actions",
      header: "Thao tác",
      width: "w-[18%]",
      align: "center",
      cell: (row) => {
        if (row.kind === "UNORDERED") {
          return canPlace ? (
            <button
              type="button"
              className={secondary}
              disabled={busy}
              onClick={() => openRow(row)}
            >
              Đặt hộ
            </button>
          ) : (
            "—"
          );
        }
        const order = row.order;
        const pending = order.status === "SUBMITTED";
        if (canManage && (pending || order.status === "CONFIRMED")) {
          return (
            <div className="flex flex-wrap justify-center gap-1.5">
              <button
                type="button"
                className={primary}
                disabled={busy || (!pending && !canComplete)}
                title={!pending && !canComplete ? "Chỉ hoàn tất từ ngày dùng bữa" : undefined}
                onClick={() => void decide([order], pending ? "CONFIRMED" : "SERVED")}
              >
                {pending ? "Duyệt" : "Hoàn tất"}
              </button>
              <button
                type="button"
                className={secondary}
                disabled={busy}
                onClick={() => setTarget({ kind: "REASON", order })}
              >
                {pending ? "Từ chối" : "Thất bại"}
              </button>
            </div>
          );
        }
        return (
          <button type="button" className={secondary} onClick={() => openRow(row)}>
            Chi tiết
          </button>
        );
      },
    },
  ];

  return (
    <div className="space-y-4">
      <div
        role="status"
        aria-live="polite"
        className={lockedPending || changedByGuest ? "" : "sr-only"}
      >
        {data && !isError && (
          <span className="sr-only">Có {data.summary.submitted} đơn chờ xác nhận.</span>
        )}
        {(lockedPending > 0 || changedByGuest > 0) && (
          <button
            type="button"
            className="min-h-11 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-base font-semibold text-amber-900 hover:bg-amber-100"
            onClick={() => {
              setFilter("SUBMITTED");
              setSearch("");
              setSelected([]);
            }}
          >
            {[
              lockedPending && `Đã chốt giờ (${lockedPending})`,
              changedByGuest && `Khách đã cập nhật (${changedByGuest})`,
              "Xem đơn chờ xác nhận",
            ]
              .filter(Boolean)
              .join(" · ")}
          </button>
        )}
      </div>
      <DataTable<ScheduleRow>
        columns={columns}
        data={rows}
        getRowKey={(row) => row.key}
        minWidth="1260px"
        density="compact"
        onRowClick={openRow}
        selection={
          selectable
            ? {
                selectedIds: selectedRows.map((row) => row.key),
                isAllSelected: allSelected,
                onSelectAll: () => setSelected(allSelected ? [] : rows.map((row) => row.key)),
                onSelectRow: (key) =>
                  setSelected((prev) =>
                    prev.includes(key) ? prev.filter((id) => id !== key) : [...prev, key],
                  ),
                bulkActions: (
                  <button
                    type="button"
                    className={primary}
                    disabled={busy || !selectedRows.length}
                    onClick={() =>
                      void decide(
                        selectedRows.flatMap((row) => (row.kind === "ORDER" ? [row.order] : [])),
                        filter === "SUBMITTED" ? "CONFIRMED" : "SERVED",
                      )
                    }
                  >
                    {filter === "SUBMITTED" ? "Duyệt" : "Hoàn tất"} ({selectedRows.length})
                  </button>
                ),
              }
            : undefined
        }
        loading={isLoading}
        error={isError ? extractErrorMessage(error, "Không thể tải đơn ăn sáng") : null}
        onRetry={() => void refetch()}
        emptyState={{
          title: "Chưa có đơn phù hợp",
          description: "Chọn ngày khác hoặc thay đổi bộ lọc.",
          icon: <VsIcon name="restaurant" className="text-3xl text-emerald-700" />,
        }}
        toolbar={
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {filters.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={filter === key}
                  title={
                    canManage && key === "SUBMITTED"
                      ? "Chọn nhiều đơn để duyệt"
                      : canManage && key === "CONFIRMED" && canComplete
                        ? "Chọn nhiều đơn để hoàn tất"
                        : undefined
                  }
                  onClick={() => {
                    setFilter(key);
                    setSelected([]);
                    if (key === "UNORDERED") setSlot("");
                  }}
                  className={`min-h-11 whitespace-nowrap rounded-xl px-3 text-base font-semibold ${
                    filter === key
                      ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200"
                      : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {label} (
                  {isLoading || isError || (slot && key === "UNORDERED") ? "—" : counts[key]})
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-3">
              <input
                type="search"
                value={search}
                aria-label="Tìm phòng, tên khách hoặc mã đặt phòng"
                onChange={(e) => {
                  setSearch(e.target.value);
                  setSelected([]);
                }}
                placeholder="Tìm phòng, tên khách, mã đặt phòng"
                className="min-h-11 w-full max-w-sm rounded-xl border border-slate-300 px-3 text-base text-slate-900"
              />
              <select
                value={slot}
                onChange={(e) => {
                  setSlot(e.target.value);
                  if (filter === "UNORDERED") setFilter("ALL");
                  setSelected([]);
                }}
                aria-label="Lọc theo khung giờ phục vụ"
                className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-700"
              >
                <option value="">Tất cả khung giờ</option>
                {(data?.config.timeSlots ?? []).map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </div>
            {data && !isError && (
              <BreakfastPrepSummary data={data} slot={slot} hotelName={hotelName} />
            )}
          </div>
        }
      />
      {data && activeTarget && (
        <BreakfastOrderModal
          key={data.serviceDate}
          selectedSlot={slot}
          hotelId={hotelId}
          target={activeTarget}
          data={data}
          canManage={canManage}
          busy={busy}
          onDecision={decide}
          onReload={() => void refetch()}
          onClose={closeModal}
        />
      )}
    </div>
  );
}
