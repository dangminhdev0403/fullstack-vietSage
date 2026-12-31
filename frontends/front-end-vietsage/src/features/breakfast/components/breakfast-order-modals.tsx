"use client";

import { useState } from "react";

import {
  extractErrorMessage,
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
} from "@/libs/swal";
import { useHotelBreakfastMenu, useHotelBreakfastMutations } from "../hooks/use-hotel-breakfast";
import type {
  BreakfastDeliveryMode,
  BreakfastOrder,
  BreakfastScheduleResponse,
  UpdateBreakfastOrderStatusInput,
} from "../types/breakfast-contract";
import {
  BREAKFAST_DELIVERY_LABELS,
  BREAKFAST_STATUS_LABELS,
  BREAKFAST_STATUS_TONES,
  formatBreakfastPrice,
  formatYmdDisplay,
} from "../utils/breakfast-display";
import { quoteBreakfast } from "../utils/breakfast-quote";

export type BreakfastOrderTarget =
  { kind: "DETAIL" | "REASON"; order: BreakfastOrder } | { kind: "CREATE"; stayId: string };

type Props = {
  hotelId: string;
  selectedSlot: string;
  target: BreakfastOrderTarget;
  data: BreakfastScheduleResponse;
  canManage: boolean;
  busy: boolean;
  onDecision: (
    orders: BreakfastOrder[],
    status: UpdateBreakfastOrderStatusInput["status"],
    cancelReason?: string,
  ) => Promise<boolean>;
  onReload: () => void;
  onClose: () => void;
};

const rejectReasons = [
  "Món đã hết",
  "Hết thời gian nhận đơn",
  "Vượt khả năng phục vụ",
  "Đơn đặt không hợp lệ",
];
const failureReasons = [
  "Khách không dùng bữa",
  "Khách yêu cầu hủy",
  "Khách trả phòng sớm",
  "Không thể phục vụ",
];

const field =
  "mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-normal text-slate-900 focus-visible:ring-2 focus-visible:ring-emerald-700";
const button =
  "min-h-11 whitespace-nowrap rounded-xl px-4 text-base font-semibold disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-emerald-700";
const secondary = `${button} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`;
const primary = `${button} bg-emerald-600 text-white shadow-xs shadow-emerald-600/20 hover:bg-emerald-500`;
const negative = `${button} border border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100`;

function SavedOrder({ order }: { order: BreakfastOrder }) {
  const unsuccessful = order.status === "NO_SHOW" || order.status === "CANCELLED";
  const voided = order.billingPostStatus === "VOIDED";
  return (
    <>
      <div className="flex flex-wrap justify-between gap-3">
        <strong>
          {order.servingSlot} · {BREAKFAST_DELIVERY_LABELS[order.deliveryMode]}
        </strong>
        <span>
          {order.guestName} · {order.guestCount} khách
        </span>
      </div>
      <ul className="divide-y divide-slate-200">
        {order.items.map((item) => (
          <li className="flex items-start justify-between gap-3 py-2" key={item.id}>
            <div className="min-w-0 break-words">
              {item.quantity} × {item.itemName}
              {item.itemNote && (
                <p className="text-pretty text-sm text-slate-700">{item.itemNote}</p>
              )}
            </div>
            <span className="whitespace-nowrap">
              {formatBreakfastPrice(item.lineTotal, order.currency, "0đ")}
            </span>
          </li>
        ))}
      </ul>
      {order.includedPortions > 0 && (
        <p className="text-pretty">
          Đã bao gồm {order.includedPortions} suất ·{" "}
          {formatBreakfastPrice(order.includedAmount, order.currency, "0đ")}
        </p>
      )}
      <strong className="block text-emerald-800">
        {unsuccessful ? (
          "Không phát sinh phụ thu"
        ) : voided ? (
          "Đã đảo tiền"
        ) : (
          <>
            Phụ thu {order.status === "SERVED" ? "vào phòng" : "dự kiến"} ·{" "}
            {formatBreakfastPrice(order.totalAmount, order.currency, "0đ")}
          </>
        )}
      </strong>
      {order.cancelReason && (
        <p className="text-pretty break-words text-rose-800">Lý do · {order.cancelReason}</p>
      )}
      {order.guestNote && (
        <p className="text-pretty break-words">Ghi chú của khách · {order.guestNote}</p>
      )}
      {order.staffNote && (
        <p className="text-pretty break-words text-slate-700">Ghi chú nội bộ · {order.staffNote}</p>
      )}
    </>
  );
}

export function BreakfastOrderModal({
  hotelId,
  selectedSlot,
  target,
  data,
  canManage,
  busy,
  onDecision,
  onReload,
  onClose,
}: Props) {
  const { config, serviceDate, unorderedStays } = data;
  const order = target.kind === "CREATE" ? null : target.order;
  const [mode, setMode] = useState<BreakfastOrderTarget["kind"] | "EDIT">(target.kind);
  const editing = mode === "EDIT" || mode === "CREATE";
  const [stayId, setStayId] = useState(
    target.kind === "CREATE" ? target.stayId : target.order.stayId,
  );
  const stay = unorderedStays.find((room) => room.stayId === stayId);
  const availableSlots = order?.availableSlots ?? stay?.availableSlots ?? [];
  const defaultSlot = (slots: string[]) =>
    slots.includes(selectedSlot)
      ? selectedSlot
      : (slots.find(
          (value) =>
            Date.parse(data.serverNow) < Date.parse(data.slotCutoffs[value] ?? data.cutoffAt),
        ) ??
        slots[0] ??
        "");
  const [slot, setSlot] = useState(() => order?.servingSlot ?? defaultSlot(availableSlots));
  const [delivery, setDelivery] = useState<BreakfastDeliveryMode>(
    order?.deliveryMode ?? (config.allowRestaurantDineIn ? "RESTAURANT" : "ROOM_DELIVERY"),
  );
  const [guestNote, setGuestNote] = useState(order?.guestNote ?? "");
  const [staffNote, setStaffNote] = useState(order?.staffNote ?? "");
  const [overrideReason, setOverrideReason] = useState("");
  const [reason, setReason] = useState("");
  const [otherReason, setOtherReason] = useState("");
  const [quantities, setQuantities] = useState<Record<string, number>>(() =>
    Object.fromEntries(
      order?.items.flatMap((item) =>
        item.menuItemId ? [[item.menuItemId, item.quantity] as const] : [],
      ) ?? [],
    ),
  );
  const menu = useHotelBreakfastMenu(hotelId, { status: "ACTIVE" }, canManage && editing);
  const { upsertOrder, isUpsertingOrder } = useHotelBreakfastMutations(hotelId);
  const locked = busy || isUpsertingOrder;
  const current = order ? data.orders.find((row) => row.id === order.id) : null;
  const stale = order ? current?.updatedAt !== order.updatedAt : !!stayId && !stay;
  const pending = order?.status === "SUBMITTED";
  const actionable = canManage && !stale && (pending || order?.status === "CONFIRMED");
  const canComplete = serviceDate <= data.todayDate;
  const reasonText = reason === "Lý do khác" ? otherReason.trim() : reason;
  const reasonAction = pending ? "Từ chối" : "Thất bại";
  const menuItems = (menu.data?.items ?? []).filter((item) => item.isAvailableToday);
  const missing =
    order?.items.filter((item) => !menuItems.some((option) => option.id === item.menuItemId)) ?? [];
  const selected = menuItems.filter((item) => quantities[item.id] > 0);
  const quote = quoteBreakfast(
    menuItems,
    quantities,
    order?.allowance ?? stay?.allowance ?? 0,
    config.includedValue,
  );
  const currency = order?.currency ?? selected[0]?.currency ?? "VND";
  const changed =
    !order ||
    order.servingSlot !== slot ||
    order.deliveryMode !== delivery ||
    (order.guestNote ?? "") !== guestNote.trim() ||
    (order.staffNote ?? "") !== staffNote.trim() ||
    order.items.length !== selected.length ||
    order.items.some((item) => !item.menuItemId || quantities[item.menuItemId] !== item.quantity);
  const slotDeadline = data.slotCutoffs[slot] ?? data.cutoffAt;
  const afterCutoff =
    current?.isLocked || !config.isActive || Date.parse(data.serverNow) >= Date.parse(slotDeadline);
  const valid =
    canManage &&
    !locked &&
    !stale &&
    changed &&
    !menu.isError &&
    !menu.isLoading &&
    serviceDate >= data.todayDate &&
    !!stayId &&
    availableSlots.includes(slot) &&
    selected.length > 0 &&
    (delivery === "RESTAURANT" ? config.allowRestaurantDineIn : config.allowRoomDelivery) &&
    (!afterCutoff || !!overrideReason.trim());

  function adjust(id: string, delta: number, limit: number) {
    setQuantities((prev) => ({
      ...prev,
      [id]: Math.max(0, Math.min(limit, (prev[id] ?? 0) + delta)),
    }));
  }

  async function save(confirm: boolean) {
    if (!valid) return;
    const roomNumber = order?.roomNumber ?? stay?.roomNumber;
    const { isConfirmed } = await showConfirmDialog({
      title: confirm ? "Lưu và duyệt đơn ăn sáng?" : "Lưu thay đổi đơn ăn sáng?",
      details: [
        { label: "Phòng", value: roomNumber },
        { label: "Ngày dùng bữa", value: `${formatYmdDisplay(serviceDate)} · ${slot}` },
        {
          label: "Món",
          value: selected.map((item) => `${quantities[item.id]} × ${item.name}`).join(", "),
        },
        { label: "Món bị loại", value: missing.map((item) => item.itemName).join(", ") },
        { label: "Phụ thu dự kiến", value: formatBreakfastPrice(quote.amount, currency, "0đ") },
      ],
      text:
        order && quote.amount !== order.totalAmount
          ? `Phụ thu trước khi sửa là ${formatBreakfastPrice(order.totalAmount, currency, "0đ")}.`
          : undefined,
      icon: "question",
      confirmText: confirm ? "Lưu và duyệt" : "Lưu",
      cancelText: "Quay lại",
    });
    if (!isConfirmed) return;
    try {
      await upsertOrder({
        stayId,
        serviceDate,
        servingSlot: slot,
        deliveryMode: delivery,
        expectedUpdatedAt: order?.updatedAt ?? stay?.expectedUpdatedAt ?? null,
        expectedTotalAmount: quote.amount,
        confirm,
        ...(afterCutoff ? { overrideReason: overrideReason.trim() } : {}),
        guestNote: guestNote.trim() || null,
        staffNote: staffNote.trim() || null,
        items: selected.map((item) => ({
          menuItemId: item.id,
          quantity: quantities[item.id],
          itemNote: order?.items.find((original) => original.menuItemId === item.id)?.itemNote,
        })),
      });
      onClose();
      await showSuccessAlert(
        confirm ? "Đã duyệt đơn ăn sáng" : "Đã lưu thay đổi",
        `Phòng ${roomNumber} · ${formatYmdDisplay(serviceDate)}`,
      );
    } catch (err) {
      onReload();
      await showErrorAlert("Không thể lưu đơn ăn sáng", err);
    }
  }

  async function decide(negativeOutcome: boolean) {
    if (!order || !actionable || locked) return;
    const status = negativeOutcome
      ? pending
        ? "CANCELLED"
        : "NO_SHOW"
      : pending
        ? "CONFIRMED"
        : "SERVED";
    if (await onDecision([order], status, negativeOutcome ? reasonText : undefined)) onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/60 p-3 backdrop-blur-xs sm:p-5 md:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="breakfast-dialog-title"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !isUpsertingOrder && !busy) onClose();
        if (event.key !== "Tab") return;
        const fields = event.currentTarget.querySelectorAll<HTMLElement>(
          "button:enabled, input:enabled, select:enabled, textarea:enabled",
        );
        const first = fields[0];
        const last = fields[fields.length - 1];
        if (
          (event.shiftKey && event.target === first) ||
          (!event.shiftKey && event.target === last)
        ) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-base text-slate-900 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4 md:px-6">
          <h2 id="breakfast-dialog-title" className="text-balance text-xl font-bold text-[#25483f]">
            {order ? `Phòng ${order.roomNumber}` : "Đặt hộ phòng"} · {formatYmdDisplay(serviceDate)}
          </h2>
          {order && (
            <span
              className={`whitespace-nowrap rounded-full border px-3 py-1 text-sm font-semibold ${BREAKFAST_STATUS_TONES[order.status]}`}
            >
              {BREAKFAST_STATUS_LABELS[order.status]}
            </span>
          )}
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 md:p-6">
          {stale ? (
            <p role="alert" className="text-pretty text-amber-900">
              Thông tin phòng hoặc đơn đã thay đổi. Hãy đóng và mở lại để xem dữ liệu mới.
            </p>
          ) : editing ? (
            <>
              <div className="grid gap-4 sm:grid-cols-3">
                {order ? (
                  <div>
                    <span className="font-semibold">Khách lưu trú</span>
                    <p className="mt-2 text-pretty">{order.guestName}</p>
                  </div>
                ) : (
                  <label className="font-semibold">
                    Phòng
                    <select
                      value={stayId}
                      onChange={(e) => {
                        const room = unorderedStays.find(
                          (option) => option.stayId === e.target.value,
                        );
                        setStayId(e.target.value);
                        setSlot(defaultSlot(room?.availableSlots ?? []));
                        setOverrideReason("");
                      }}
                      className={field}
                    >
                      <option value="">
                        {unorderedStays.length ? "Chọn phòng" : "Không còn phòng chưa đặt"}
                      </option>
                      {unorderedStays.map((room) => (
                        <option key={room.stayId} value={room.stayId}>
                          {room.roomNumber} · {room.guestName} · {room.guestCount} khách
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="font-semibold">
                  Khung giờ
                  <select
                    value={slot}
                    disabled={!stayId}
                    onChange={(e) => setSlot(e.target.value)}
                    className={field}
                  >
                    {!availableSlots.includes(slot) && (
                      <option disabled value={slot}>
                        {!stayId
                          ? "Chọn phòng trước"
                          : availableSlots.length
                            ? "Chọn lại khung giờ"
                            : "Không có giờ phù hợp"}
                      </option>
                    )}
                    {availableSlots.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="font-semibold">
                  Hình thức
                  <select
                    value={delivery}
                    onChange={(e) =>
                      setDelivery(e.target.value === "RESTAURANT" ? "RESTAURANT" : "ROOM_DELIVERY")
                    }
                    className={field}
                  >
                    <option disabled={!config.allowRestaurantDineIn} value="RESTAURANT">
                      Tại nhà hàng
                    </option>
                    <option disabled={!config.allowRoomDelivery} value="ROOM_DELIVERY">
                      Giao tận phòng
                    </option>
                  </select>
                </label>
              </div>
              {stayId && slot && !afterCutoff && slotDeadline && (
                <p className="text-pretty text-slate-700">
                  Khách được sửa trước{" "}
                  {new Date(slotDeadline).toLocaleString("vi-VN", {
                    hour: "2-digit",
                    minute: "2-digit",
                    day: "2-digit",
                    month: "2-digit",
                    timeZone: data.timezone,
                  })}{" "}
                  theo giờ khách sạn.
                </p>
              )}
              {stayId && slot && afterCutoff && (
                <label className="block font-semibold text-amber-900">
                  Đã khóa đơn của khách · Nhập lý do ngoại lệ
                  <input
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    required
                    maxLength={300}
                    className={field}
                  />
                </label>
              )}
              {menu.isLoading ? (
                <div className="h-24 animate-pulse rounded-xl bg-slate-100" aria-busy="true" />
              ) : menu.isError ? (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 text-rose-800"
                >
                  {extractErrorMessage(menu.error, "Không tải được thực đơn.")}
                  <button type="button" onClick={() => void menu.refetch()} className={secondary}>
                    Thử lại
                  </button>
                </div>
              ) : !menuItems.length ? (
                <p className="text-pretty text-amber-900">
                  Chưa có món đang mở bán. Kiểm tra lại thẻ Thực đơn.
                </p>
              ) : (
                <>
                  {order && (
                    <p className="text-pretty text-slate-700">
                      Khi lưu thay đổi, đơn sẽ tính theo thực đơn hiện tại. Phụ thu cũ ·{" "}
                      {formatBreakfastPrice(order.totalAmount, order.currency, "0đ")}.
                    </p>
                  )}
                  {missing.length > 0 && (
                    <p className="text-pretty text-amber-900">
                      Món ngừng bán sẽ được bỏ khi lưu ·{" "}
                      {missing.map((item) => item.itemName).join(", ")}.
                    </p>
                  )}
                  <ul className="grid gap-x-6 sm:grid-cols-2">
                    {menuItems.map((item) => {
                      const qty = quantities[item.id] ?? 0;
                      return (
                        <li
                          key={item.id}
                          className="flex items-center justify-between gap-2 border-b border-slate-200 py-3"
                        >
                          <div className="min-w-0 break-words">
                            <p className="text-pretty font-semibold">{item.name}</p>
                            <p className="text-sm text-slate-700">
                              {formatBreakfastPrice(item.price, item.currency, "0đ")}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <button
                              type="button"
                              className={secondary}
                              disabled={!qty}
                              onClick={() => adjust(item.id, -1, item.maxQuantityPerOrder)}
                              aria-label={`Giảm ${item.name}`}
                            >
                              −
                            </button>
                            <span className="w-6 text-center font-bold">{qty}</span>
                            <button
                              type="button"
                              className={primary}
                              disabled={qty >= item.maxQuantityPerOrder}
                              onClick={() => adjust(item.id, 1, item.maxQuantityPerOrder)}
                              aria-label={`Tăng ${item.name}`}
                            >
                              +
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
              <div className="grid gap-4 md:grid-cols-2">
                <label className="font-semibold">
                  Ghi chú của khách
                  <textarea
                    rows={2}
                    value={guestNote}
                    onChange={(e) => setGuestNote(e.target.value)}
                    maxLength={500}
                    className={field}
                  />
                </label>
                <label className="font-semibold">
                  Ghi chú nội bộ
                  <textarea
                    rows={2}
                    value={staffNote}
                    onChange={(e) => setStaffNote(e.target.value)}
                    maxLength={500}
                    className={field}
                  />
                </label>
              </div>
            </>
          ) : order ? (
            <>
              <SavedOrder order={order} />
              {mode === "REASON" && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="font-semibold">
                    Lý do gửi khách
                    <select
                      className={field}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      required
                    >
                      <option value="">Chọn lý do</option>
                      {[...(pending ? rejectReasons : failureReasons), "Lý do khác"].map(
                        (option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                  {reason === "Lý do khác" && (
                    <label className="font-semibold">
                      Nội dung gửi khách
                      <input
                        className={field}
                        value={otherReason}
                        onChange={(e) => setOtherReason(e.target.value)}
                        maxLength={500}
                        required
                      />
                    </label>
                  )}
                </div>
              )}
              {mode === "DETAIL" && actionable && current?.isLocked && (
                <p className="text-pretty text-amber-900">
                  Khách đã hết hạn chỉnh sửa. Lễ tân cần ghi lý do khi sửa đơn.
                </p>
              )}
              {mode === "DETAIL" && actionable && !pending && !canComplete && (
                <p className="text-pretty text-slate-700">Có thể hoàn tất từ ngày dùng bữa.</p>
              )}
            </>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 p-4 md:px-6">
          {editing && !stale ? (
            <div aria-live="polite" className="text-pretty">
              {quote.portions} món · Đã bao gồm {quote.includedPortions} suất
              <strong className="block text-emerald-800">
                Phụ thu dự kiến · {formatBreakfastPrice(quote.amount, currency, "0đ")}
              </strong>
            </div>
          ) : null}
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              autoFocus
              className={secondary}
              onClick={onClose}
              disabled={isUpsertingOrder}
            >
              Đóng
            </button>
            {!stale && editing && canManage && (
              <>
                {order && (
                  <button
                    type="button"
                    className={pending ? secondary : primary}
                    disabled={!valid}
                    onClick={() => void save(false)}
                  >
                    Lưu
                  </button>
                )}
                {(!order || pending) && (
                  <button
                    type="button"
                    className={primary}
                    disabled={!valid}
                    onClick={() => void save(true)}
                  >
                    Lưu và duyệt
                  </button>
                )}
              </>
            )}
            {actionable && mode === "DETAIL" && (
              <>
                {serviceDate >= data.todayDate && availableSlots.length > 0 && (
                  <button
                    type="button"
                    className={secondary}
                    disabled={locked}
                    onClick={() => setMode("EDIT")}
                  >
                    Sửa đơn
                  </button>
                )}
                <button
                  type="button"
                  className={negative}
                  disabled={locked}
                  onClick={() => setMode("REASON")}
                >
                  {reasonAction}
                </button>
                <button
                  type="button"
                  className={primary}
                  disabled={locked || (!pending && !canComplete)}
                  onClick={() => void decide(false)}
                >
                  {pending ? "Duyệt" : "Hoàn tất"}
                </button>
              </>
            )}
            {actionable && mode === "REASON" && (
              <button
                type="button"
                className={negative}
                disabled={locked || !reasonText}
                onClick={() => void decide(true)}
              >
                {pending ? "Từ chối" : "Ghi nhận thất bại"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
