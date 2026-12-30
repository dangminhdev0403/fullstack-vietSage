"use client";

import { type FormEvent, useMemo, useState } from "react";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import {
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
} from "@/libs/swal";
import {
  useHotelBreakfastMenu,
  useHotelBreakfastMutations,
} from "../hooks/use-hotel-breakfast";
import type {
  BreakfastConfig,
  BreakfastDeliveryMode,
  BreakfastOrder,
} from "../types/breakfast-contract";
import {
  BREAKFAST_DELIVERY_LABELS,
  BREAKFAST_STATUS_LABELS,
  BREAKFAST_STATUS_TONES,
  formatBreakfastPrice,
  formatYmdDisplay,
} from "../utils/breakfast-display";

type OrderDetailModalProps = {
  hotelId: string;
  order: BreakfastOrder;
  config: BreakfastConfig;
  canManage: boolean;
  onClose: () => void;
};

export function BreakfastOrderDetailModal({
  hotelId,
  order,
  config,
  canManage,
  onClose,
}: OrderDetailModalProps) {
  const { data: menuData } = useHotelBreakfastMenu(hotelId, { status: "ACTIVE" });
  const {
    upsertOrder,
    updateOrderStatus,
    isUpsertingOrder,
    isUpdatingOrderStatus,
  } = useHotelBreakfastMutations(hotelId);

  const isTerminal =
    order.status === "SERVED" || order.status === "CANCELLED" || order.status === "NO_SHOW";
  const canEditFields = canManage && !isTerminal;

  const [servingSlot, setServingSlot] = useState(order.servingSlot);
  const [deliveryMode, setDeliveryMode] = useState<BreakfastDeliveryMode>(order.deliveryMode);
  const [guestNote, setGuestNote] = useState(order.guestNote ?? "");
  const [staffNote, setStaffNote] = useState(order.staffNote ?? "");
  const [quantities, setQuantities] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const item of order.items) {
      if (item.menuItemId) {
        map[item.menuItemId] = (map[item.menuItemId] ?? 0) + item.quantity;
      }
    }
    return map;
  });

  const activeMenuItems = useMemo(() => menuData?.items ?? [], [menuData?.items]);

  const totals = useMemo(() => {
    if (!canEditFields || activeMenuItems.length === 0) {
      return { portions: order.totalPortions, amount: order.totalAmount };
    }
    let portions = 0;
    let amount = 0;
    for (const item of activeMenuItems) {
      const qty = quantities[item.id] ?? 0;
      if (qty > 0) {
        portions += qty;
        amount += qty * item.price;
      }
    }
    return { portions, amount };
  }, [canEditFields, activeMenuItems, quantities, order.totalPortions, order.totalAmount]);

  const adjustQuantity = (menuItemId: string, delta: number, maxQty: number) => {
    if (!canEditFields) return;
    setQuantities((prev) => {
      const next = Math.max(0, Math.min(maxQty, (prev[menuItemId] ?? 0) + delta));
      if (next === 0) {
        const clone = { ...prev };
        delete clone[menuItemId];
        return clone;
      }
      return { ...prev, [menuItemId]: next };
    });
  };

  const persistEditsIfChanged = async (): Promise<boolean> => {
    if (!canEditFields || activeMenuItems.length === 0) return true;
    const items = Object.entries(quantities)
      .filter(([, qty]) => qty > 0)
      .map(([menuItemId, quantity]) => ({ menuItemId, quantity }));

    if (items.length === 0) {
      await showErrorAlert("Chưa chọn món", new Error("Đơn bữa sáng phải có ít nhất 1 món."));
      return false;
    }

    await upsertOrder({
      stayId: order.stayId,
      serviceDate: order.serviceDate,
      servingSlot,
      deliveryMode,
      guestNote: guestNote.trim() || null,
      staffNote: staffNote.trim() || null,
      items,
    });
    return true;
  };

  const handleSaveAndAdvance = async (nextStatus?: "CONFIRMED" | "SERVED") => {
    try {
      const ok = await persistEditsIfChanged();
      if (!ok) return;

      if (nextStatus && nextStatus !== order.status) {
        await updateOrderStatus(order.id, {
          status: nextStatus,
          staffNote: staffNote.trim() || null,
        });
      }

      const title =
        nextStatus === "CONFIRMED"
          ? "Đã duyệt đơn"
          : nextStatus === "SERVED"
            ? "Đã phục vụ"
            : "Đã lưu thay đổi";
      await showSuccessAlert(title, `Phòng ${order.roomNumber} · ${formatYmdDisplay(order.serviceDate)}`);
      onClose();
    } catch (err) {
      await showErrorAlert("Không thể cập nhật đơn bữa sáng", err);
    }
  };

  const handleCancelOrder = async () => {
    const { isConfirmed } = await showConfirmDialog({
      title: "Hủy đơn bữa sáng?",
      text: `Phòng ${order.roomNumber} · ${formatYmdDisplay(order.serviceDate)}`,
      confirmText: "Hủy đơn",
      cancelText: "Quay lại",
    });
    if (!isConfirmed) return;

    try {
      await updateOrderStatus(order.id, {
        status: "CANCELLED",
        staffNote: staffNote.trim() || null,
        cancelReason: staffNote.trim() || "Hủy bởi lễ tân",
      });
      await showSuccessAlert("Đã hủy đơn", `Đơn bữa sáng Phòng ${order.roomNumber} đã được hủy.`);
      onClose();
    } catch (err) {
      await showErrorAlert("Không thể hủy đơn", err);
    }
  };

  const isBusy = isUpsertingOrder || isUpdatingOrderStatus;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="breakfast-detail-modal-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h3
                id="breakfast-detail-modal-title"
                className="text-balance text-xl font-bold text-[#25483f]"
              >
                Phòng {order.roomNumber} · {formatYmdDisplay(order.serviceDate)}
              </h3>
              <span
                className={`whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold ${BREAKFAST_STATUS_TONES[order.status]}`}
              >
                {BREAKFAST_STATUS_LABELS[order.status]}
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-600">{order.guestName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
          >
            <VsIcon name="close" className="text-xl" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Slot / Delivery / Totals */}
          <div className="grid gap-4 sm:grid-cols-4">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-500">Khung giờ</span>
              {canEditFields ? (
                <select
                  value={servingSlot}
                  onChange={(e) => setServingSlot(e.target.value)}
                  className="min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900"
                >
                  {config.timeSlots.map((slot) => (
                    <option key={slot} value={slot}>
                      {slot}
                    </option>
                  ))}
                </select>
              ) : (
                <p className="pt-1 text-sm font-bold text-slate-900">{order.servingSlot}</p>
              )}
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-500">Hình thức</span>
              {canEditFields ? (
                <select
                  value={deliveryMode}
                  onChange={(e) => setDeliveryMode(e.target.value as BreakfastDeliveryMode)}
                  className="min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900"
                >
                  {config.allowRestaurantDineIn ? (
                    <option value="RESTAURANT">Tại nhà hàng</option>
                  ) : null}
                  {config.allowRoomDelivery ? (
                    <option value="ROOM_DELIVERY">Giao tận phòng</option>
                  ) : null}
                </select>
              ) : (
                <p className="pt-1 text-sm font-bold text-slate-900">
                  {BREAKFAST_DELIVERY_LABELS[order.deliveryMode]}
                </p>
              )}
            </label>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
              <span className="block text-xs font-semibold text-slate-500">Tổng suất</span>
              <strong className="mt-0.5 block text-sm font-bold text-slate-900">
                {totals.portions} món
              </strong>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
              <span className="block text-xs font-semibold text-slate-500">Phí bữa sáng</span>
              <strong className="mt-0.5 block text-sm font-bold text-emerald-700">
                {formatBreakfastPrice(totals.amount, order.currency, "Miễn phí")}
              </strong>
            </div>
          </div>

          {/* Inline Editable Dish List (when active) OR Read-only Table (when terminal) */}
          {canEditFields && activeMenuItems.length > 0 ? (
            <div className="space-y-2">
              <span className="block text-sm font-semibold text-slate-800">Món ăn sáng</span>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {activeMenuItems.map((item) => {
                  const qty = quantities[item.id] ?? 0;
                  return (
                    <div
                      key={item.id}
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3 transition-colors ${
                        qty > 0 ? "border-emerald-300 bg-emerald-50/50" : "border-slate-200 bg-white"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900">{item.name}</p>
                        <p className="text-xs text-slate-500">
                          {formatBreakfastPrice(item.price, item.currency)}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => adjustQuantity(item.id, -1, item.maxQuantityPerOrder)}
                          disabled={qty <= 0}
                          aria-label={`Giảm ${item.name}`}
                          className="flex size-8 items-center justify-center rounded-lg border border-slate-300 bg-white text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                        >
                          −
                        </button>
                        <span className="w-5 text-center text-sm font-bold text-slate-900">
                          {qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => adjustQuantity(item.id, 1, item.maxQuantityPerOrder)}
                          disabled={qty >= item.maxQuantityPerOrder}
                          aria-label={`Tăng ${item.name}`}
                          className="flex size-8 items-center justify-center rounded-lg bg-emerald-600 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-40"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-slate-200">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
                    <th className="px-4 py-3">Món đã chọn</th>
                    <th className="px-4 py-3 text-center">SL</th>
                    <th className="px-4 py-3 text-right">Thành tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {order.items.map((item) => (
                    <tr key={item.id}>
                      <td className="px-4 py-3 font-semibold text-slate-900">{item.itemName}</td>
                      <td className="px-4 py-3 text-center font-bold text-slate-900">
                        ×{item.quantity}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-900">
                        {formatBreakfastPrice(item.lineTotal, order.currency, "0đ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Notes */}
          <div className="grid gap-4 md:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-sm font-semibold text-slate-700">Ghi chú của khách</span>
              <input
                type="text"
                maxLength={500}
                disabled={!canEditFields}
                value={guestNote}
                onChange={(e) => setGuestNote(e.target.value)}
                placeholder="Không có"
                className="min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 disabled:bg-slate-50"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-semibold text-slate-700">Ghi chú nội bộ</span>
              <input
                type="text"
                maxLength={500}
                disabled={!canEditFields}
                value={staffNote}
                onChange={(e) => setStaffNote(e.target.value)}
                placeholder="Ghi chú cho bếp..."
                className="min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 disabled:bg-slate-50"
              />
            </label>
          </div>
        </div>

        {/* Single-Row Clean Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-6 py-4">
          <div>
            {canEditFields ? (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleCancelOrder()}
                className="min-h-10 whitespace-nowrap rounded-xl border border-rose-200 bg-white px-4 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
              >
                Hủy đơn
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="min-h-10 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Đóng
            </button>
            {canEditFields ? (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleSaveAndAdvance(undefined)}
                className="min-h-10 whitespace-nowrap rounded-xl border border-emerald-200 bg-emerald-50 px-4 text-sm font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-60"
              >
                Lưu
              </button>
            ) : null}
            {canEditFields && order.status === "SUBMITTED" ? (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleSaveAndAdvance("CONFIRMED")}
                className="min-h-10 whitespace-nowrap rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white shadow-xs shadow-emerald-600/20 hover:bg-emerald-500 disabled:opacity-60"
              >
                {isBusy ? "Đang duyệt..." : "Duyệt đơn"}
              </button>
            ) : null}
            {canEditFields && (order.status === "CONFIRMED" || order.status === "PREPARING") ? (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleSaveAndAdvance("SERVED")}
                className="min-h-10 whitespace-nowrap rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white shadow-xs shadow-emerald-600/20 hover:bg-emerald-500 disabled:opacity-60"
              >
                {isBusy ? "Đang lưu..." : "Đã phục vụ"}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

// ==================== STAFF PLACE ORDER MODAL (+ ĐẶT HỘ PHÒNG) ====================

type StaffOrderModalProps = {
  hotelId: string;
  serviceDate: string;
  config: BreakfastConfig;
  eligibleRooms: Array<{
    stayId: string;
    roomNumber: string;
    guestName: string;
    guestCount: number;
  }>;
  initialStayId?: string;
  existingOrder?: BreakfastOrder | null;
  onClose: () => void;
};

export function StaffUpsertBreakfastOrderModal({
  hotelId,
  serviceDate,
  config,
  eligibleRooms,
  initialStayId,
  onClose,
}: StaffOrderModalProps) {
  const { data: menuData, isLoading: isMenuLoading } = useHotelBreakfastMenu(hotelId, {
    status: "ACTIVE",
  });
  const { upsertOrder, isUpsertingOrder } = useHotelBreakfastMutations(hotelId);

  const defaultDeliveryMode: BreakfastDeliveryMode = config.allowRestaurantDineIn
    ? "RESTAURANT"
    : "ROOM_DELIVERY";

  const [selectedStayId, setSelectedStayId] = useState(
    initialStayId ?? eligibleRooms[0]?.stayId ?? "",
  );
  const [servingSlot, setServingSlot] = useState(config.timeSlots[0] ?? "07:30-08:30");
  const [deliveryMode, setDeliveryMode] = useState<BreakfastDeliveryMode>(defaultDeliveryMode);
  const [guestNote, setGuestNote] = useState("");
  const [staffNote, setStaffNote] = useState("");
  const [quantities, setQuantities] = useState<Record<string, number>>({});

  const activeMenuItems = useMemo(() => menuData?.items ?? [], [menuData?.items]);

  const totals = useMemo(() => {
    let portions = 0;
    let amount = 0;
    for (const item of activeMenuItems) {
      const qty = quantities[item.id] ?? 0;
      if (qty > 0) {
        portions += qty;
        amount += qty * item.price;
      }
    }
    return { portions, amount };
  }, [activeMenuItems, quantities]);

  const adjustQuantity = (menuItemId: string, delta: number, maxQty: number) => {
    setQuantities((prev) => {
      const next = Math.max(0, Math.min(maxQty, (prev[menuItemId] ?? 0) + delta));
      if (next === 0) {
        const clone = { ...prev };
        delete clone[menuItemId];
        return clone;
      }
      return { ...prev, [menuItemId]: next };
    });
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedStayId) {
      await showErrorAlert("Chưa chọn phòng", new Error("Vui lòng chọn phòng đang lưu trú."));
      return;
    }

    const items = Object.entries(quantities)
      .filter(([, qty]) => qty > 0)
      .map(([menuItemId, quantity]) => ({ menuItemId, quantity }));

    if (items.length === 0) {
      await showErrorAlert("Chưa chọn món", new Error("Vui lòng chọn ít nhất 1 món ăn sáng."));
      return;
    }

    try {
      await upsertOrder({
        stayId: selectedStayId,
        serviceDate,
        servingSlot,
        deliveryMode,
        guestNote: guestNote.trim() || null,
        staffNote: staffNote.trim() || null,
        items,
      });
      await showSuccessAlert(
        "Đã đặt bữa sáng",
        `Đã lưu và duyệt thực đơn ngày ${formatYmdDisplay(serviceDate)}.`,
      );
      onClose();
    } catch (err) {
      await showErrorAlert("Không thể lưu đơn bữa sáng", err);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="staff-breakfast-order-modal-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h3
            id="staff-breakfast-order-modal-title"
            className="text-balance text-xl font-bold text-[#25483f]"
          >
            Đặt hộ · {formatYmdDisplay(serviceDate)}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="flex size-10 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
          >
            <VsIcon name="close" className="text-xl" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            <div className="grid gap-4 md:grid-cols-3">
              <label className="block space-y-1.5">
                <span className="text-sm font-semibold text-slate-700">Phòng *</span>
                <select
                  value={selectedStayId}
                  onChange={(e) => setSelectedStayId(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900"
                >
                  {eligibleRooms.length === 0 ? (
                    <option value="">Không có phòng đang lưu trú</option>
                  ) : null}
                  {eligibleRooms.map((room) => (
                    <option key={room.stayId} value={room.stayId}>
                      Phòng {room.roomNumber}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-sm font-semibold text-slate-700">Khung giờ *</span>
                <select
                  value={servingSlot}
                  onChange={(e) => setServingSlot(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900"
                >
                  {config.timeSlots.map((slot) => (
                    <option key={slot} value={slot}>
                      {slot}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-sm font-semibold text-slate-700">Hình thức *</span>
                <select
                  value={deliveryMode}
                  onChange={(e) => setDeliveryMode(e.target.value as BreakfastDeliveryMode)}
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900"
                >
                  {config.allowRestaurantDineIn ? (
                    <option value="RESTAURANT">Tại nhà hàng</option>
                  ) : null}
                  {config.allowRoomDelivery ? (
                    <option value="ROOM_DELIVERY">Giao tận phòng</option>
                  ) : null}
                </select>
              </label>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-800">Chọn món</span>
                <span className="text-xs font-semibold text-emerald-700">
                  {totals.portions} suất · {formatBreakfastPrice(totals.amount, "VND", "Miễn phí")}
                </span>
              </div>

              {isMenuLoading ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="h-20 animate-pulse rounded-xl bg-slate-100" />
                  <div className="h-20 animate-pulse rounded-xl bg-slate-100" />
                </div>
              ) : activeMenuItems.length === 0 ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                  Chưa có món trong thực đơn sáng.
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {activeMenuItems.map((item) => {
                    const qty = quantities[item.id] ?? 0;
                    return (
                      <div
                        key={item.id}
                        className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
                          qty > 0 ? "border-emerald-300 bg-emerald-50/50" : "border-slate-200 bg-white"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900">{item.name}</p>
                          <p className="mt-0.5 text-xs font-medium text-slate-600">
                            {formatBreakfastPrice(item.price, item.currency)}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            onClick={() => adjustQuantity(item.id, -1, item.maxQuantityPerOrder)}
                            disabled={qty <= 0}
                            aria-label={`Giảm ${item.name}`}
                            className="flex size-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-base font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                          >
                            −
                          </button>
                          <span className="w-6 text-center text-sm font-bold text-slate-900">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => adjustQuantity(item.id, 1, item.maxQuantityPerOrder)}
                            disabled={qty >= item.maxQuantityPerOrder}
                            aria-label={`Tăng ${item.name}`}
                            className="flex size-9 items-center justify-center rounded-lg bg-emerald-600 text-base font-bold text-white hover:bg-emerald-500 disabled:opacity-40"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <label className="block space-y-1.5">
                <span className="text-sm font-semibold text-slate-700">Ghi chú của khách</span>
                <input
                  type="text"
                  maxLength={500}
                  value={guestNote}
                  onChange={(e) => setGuestNote(e.target.value)}
                  placeholder="Ghi chú của khách..."
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 text-sm text-slate-900"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-sm font-semibold text-slate-700">Ghi chú nội bộ</span>
                <input
                  type="text"
                  maxLength={500}
                  value={staffNote}
                  onChange={(e) => setStaffNote(e.target.value)}
                  placeholder="Ghi chú cho bếp..."
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 text-sm text-slate-900"
                />
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-6 py-4">
            <div className="text-sm text-slate-700">
              Tổng cộng: <strong className="font-bold text-slate-900">{totals.portions} món</strong>{" "}
              ·{" "}
              <strong className="font-bold text-emerald-700">
                {formatBreakfastPrice(totals.amount, "VND", "Miễn phí")}
              </strong>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onClose}
                className="min-h-11 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={isUpsertingOrder || totals.portions === 0 || !selectedStayId}
                className="min-h-11 whitespace-nowrap rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white shadow-xs shadow-emerald-600/20 hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isUpsertingOrder ? "Đang lưu..." : "Duyệt & Lưu đơn"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
