"use client";

import { type FormEvent, useState } from "react";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { showErrorAlert, showSuccessAlert } from "@/libs/swal";
import { useHotelBreakfastConfig, useHotelBreakfastMutations } from "../hooks/use-hotel-breakfast";
import type { BreakfastCutoffMode } from "../types/breakfast-contract";

type Props = {
  hotelId: string;
  canManage: boolean;
};

export function BreakfastConfigTab({ hotelId, canManage }: Props) {
  const { data: config, isLoading, isError, error, refetch } = useHotelBreakfastConfig(hotelId);
  const { updateConfig, isUpdatingConfig } = useHotelBreakfastMutations(hotelId);

  const [isActive, setIsActive] = useState(true);
  const [serviceStartTime, setServiceStartTime] = useState("06:30");
  const [serviceEndTime, setServiceEndTime] = useState("09:30");
  const [timeSlots, setTimeSlots] = useState<string[]>([
    "06:30-07:30",
    "07:30-08:30",
    "08:30-09:30",
  ]);
  const [newSlotStart, setNewSlotStart] = useState("09:00");
  const [newSlotEnd, setNewSlotEnd] = useState("10:00");
  const [cutoffMode, setCutoffMode] = useState<BreakfastCutoffMode>("PREVIOUS_DAY");
  const [cutoffTime, setCutoffTime] = useState("21:00");
  const [allowRestaurantDineIn, setAllowRestaurantDineIn] = useState(true);
  const [allowRoomDelivery, setAllowRoomDelivery] = useState(false);
  const [defaultNotice, setDefaultNotice] = useState("");
  const [syncedConfig, setSyncedConfig] = useState<typeof config>(undefined);
  const [preparationMinutes, setPreparationMinutes] = useState(30);
  const [includedValue, setIncludedValue] = useState(0);
  const [includePerGuest, setIncludePerGuest] = useState(false);

  if (config && config !== syncedConfig) {
    setSyncedConfig(config);
    setIsActive(config.isActive);
    setServiceStartTime(config.serviceStartTime);
    setServiceEndTime(config.serviceEndTime);
    setTimeSlots(config.timeSlots);
    setCutoffMode(config.cutoffMode);
    setCutoffTime(config.cutoffTime);
    setPreparationMinutes(config.preparationMinutes);
    setIncludedValue(config.includedValue);
    setIncludePerGuest(config.includePerGuest);
    setAllowRestaurantDineIn(config.allowRestaurantDineIn);
    setAllowRoomDelivery(config.allowRoomDelivery);
    setDefaultNotice(config.defaultNotice ?? "");
  }

  const handleAddSlot = () => {
    const slot = `${newSlotStart}-${newSlotEnd}`;
    if (!/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/.test(slot)) return;
    if (timeSlots.includes(slot)) return;
    setTimeSlots((prev) => [...prev, slot].sort());
  };

  const handleRemoveSlot = (slot: string) => {
    if (timeSlots.length <= 1) return;
    setTimeSlots((prev) => prev.filter((item) => item !== slot));
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canManage) return;

    if (!allowRestaurantDineIn && !allowRoomDelivery) {
      await showErrorAlert(
        "Cấu hình chưa hợp lệ",
        new Error("Cần bật ít nhất một hình thức phục vụ (Tại nhà hàng hoặc Giao tận phòng)."),
      );
      return;
    }

    if (timeSlots.length === 0) {
      await showErrorAlert(
        "Cấu hình chưa hợp lệ",
        new Error("Cần ít nhất một khung giờ phục vụ bữa sáng."),
      );
      return;
    }

    try {
      await updateConfig({
        isActive,
        serviceStartTime,
        serviceEndTime,
        timeSlots,
        cutoffMode,
        cutoffTime,
        preparationMinutes,
        includedValue,
        includePerGuest,
        allowRestaurantDineIn,
        allowRoomDelivery,
        defaultNotice: defaultNotice.trim() || null,
      });
      await showSuccessAlert(
        "Đã lưu cài đặt phục vụ",
        "Khung giờ phục vụ và quy tắc chốt đơn bữa sáng đã được cập nhật.",
      );
    } catch (err) {
      await showErrorAlert("Không thể lưu cài đặt phục vụ", err);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <div className="h-28 animate-pulse rounded-2xl bg-slate-100" />
        <div className="h-56 animate-pulse rounded-2xl bg-slate-100" />
      </div>
    );
  }

  if (isError) {
    return (
      <div
        role="alert"
        className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800"
      >
        <p className="font-semibold">Không thể tải cài đặt phục vụ bữa sáng.</p>
        <p className="mt-1 text-pretty">
          {error instanceof Error ? error.message : "Vui lòng thử lại."}
        </p>
        <button
          type="button"
          onClick={() => void refetch()}
          className="mt-4 min-h-11 whitespace-nowrap rounded-xl border border-rose-300 bg-white px-4 text-sm font-semibold text-rose-700 hover:bg-rose-100"
        >
          Thử lại
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-balance text-lg font-bold text-[#25483f]">Nhận đơn qua QR</h2>
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2">
            <input
              type="checkbox"
              checked={isActive}
              disabled={!canManage}
              onChange={(e) => setIsActive(e.target.checked)}
              className="size-5 accent-emerald-600"
            />
            <span className="whitespace-nowrap text-sm font-semibold text-slate-800">
              {isActive ? "Đang mở" : "Tạm ngưng"}
            </span>
          </label>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs">
          <h2 className="flex items-center gap-2 text-balance text-lg font-bold text-[#25483f]">
            <VsIcon name="schedule" className="text-xl text-emerald-600" />
            Khung giờ & Chốt đơn
          </h2>

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-sm font-semibold text-slate-700">Giờ bắt đầu</span>
              <input
                type="time"
                value={serviceStartTime}
                disabled={!canManage}
                onChange={(e) => setServiceStartTime(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-semibold text-slate-700">Giờ kết thúc</span>
              <input
                type="time"
                value={serviceEndTime}
                disabled={!canManage}
                onChange={(e) => setServiceEndTime(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
            </label>
          </div>

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-sm font-semibold text-slate-700">Ngày chốt đơn</span>
              <select
                value={cutoffMode}
                disabled={!canManage}
                onChange={(e) => setCutoffMode(e.target.value as BreakfastCutoffMode)}
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              >
                <option value="PREVIOUS_DAY">Hôm trước</option>
                <option value="SAME_DAY">Cùng ngày</option>
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-semibold text-slate-700">Giờ chốt</span>
              <input
                type="time"
                value={cutoffTime}
                disabled={!canManage}
                onChange={(e) => setCutoffTime(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
            </label>
          </div>

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="space-y-1.5 text-base font-semibold text-slate-800">
              Chốt trước mỗi ca (phút)
              <input
                type="number"
                min={0}
                max={240}
                required
                value={preparationMinutes}
                disabled={!canManage}
                onChange={(event) => setPreparationMinutes(Number(event.target.value))}
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3 focus:ring-2 focus:ring-emerald-600"
              />
            </label>
            <label className="space-y-1.5 text-base font-semibold text-slate-800">
              Hạn mức mỗi suất (đ)
              <input
                type="number"
                min={0}
                max={100000000}
                required
                value={includedValue}
                disabled={!canManage}
                onChange={(event) => setIncludedValue(Number(event.target.value))}
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3 focus:ring-2 focus:ring-emerald-600"
              />
            </label>
          </div>
          <p className="mt-2 text-pretty text-sm text-slate-600">
            Khách chỉ được đặt và sửa trước cả giờ chốt chung và thời hạn của ca đã chọn.
          </p>
          <label className="mt-4 flex min-h-11 items-center gap-3 text-base font-semibold text-slate-800">
            <input
              type="checkbox"
              checked={includePerGuest}
              onChange={(event) => setIncludePerGuest(event.target.checked)}
              disabled={!canManage}
              className="size-5 accent-emerald-700"
            />
            Mọi phòng đều bao gồm một suất mỗi khách mỗi sáng
          </label>
          <p className="mt-1 text-pretty text-sm text-slate-600">
            Suất đã mua thêm được tính riêng. Mỗi suất áp dụng cho một món chính hoặc combo, ưu tiên
            món có giá cao nhất. Đặt hạn mức bằng 0 để bao gồm toàn bộ giá món.
          </p>
          <div className="mt-5 space-y-2.5">
            <span className="block text-sm font-semibold text-slate-700">Khung giờ phục vụ</span>
            <div className="flex flex-wrap gap-2">
              {timeSlots.map((slot) => (
                <span
                  key={slot}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm font-semibold text-emerald-800"
                >
                  {slot}
                  {canManage && timeSlots.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => handleRemoveSlot(slot)}
                      aria-label={`Xóa khung giờ ${slot}`}
                      className="rounded-full p-0.5 text-emerald-700 hover:bg-emerald-200/70"
                    >
                      <VsIcon name="close" className="text-sm" />
                    </button>
                  ) : null}
                </span>
              ))}
            </div>

            {canManage ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <input
                  type="time"
                  value={newSlotStart}
                  onChange={(e) => setNewSlotStart(e.target.value)}
                  aria-label="Giờ bắt đầu khung mới"
                  className="min-h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900"
                />
                <span className="text-sm font-semibold text-slate-500">đến</span>
                <input
                  type="time"
                  value={newSlotEnd}
                  onChange={(e) => setNewSlotEnd(e.target.value)}
                  aria-label="Giờ kết thúc khung mới"
                  className="min-h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900"
                />
                <button
                  type="button"
                  onClick={handleAddSlot}
                  className="min-h-10 whitespace-nowrap rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-sm font-semibold text-emerald-700 hover:bg-emerald-100"
                >
                  + Thêm khung giờ
                </button>
              </div>
            ) : null}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs">
          <h2 className="flex items-center gap-2 text-balance text-lg font-bold text-[#25483f]">
            <VsIcon name="restaurant" className="text-xl text-emerald-600" />
            Hình thức phục vụ
          </h2>

          <div className="mt-5 space-y-3">
            <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3.5">
              <input
                type="checkbox"
                checked={allowRestaurantDineIn}
                disabled={!canManage}
                onChange={(e) => setAllowRestaurantDineIn(e.target.checked)}
                className="size-5 accent-emerald-600"
              />
              <span className="text-sm font-semibold text-slate-900">Ăn tại nhà hàng</span>
            </label>

            <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3.5">
              <input
                type="checkbox"
                checked={allowRoomDelivery}
                disabled={!canManage}
                onChange={(e) => setAllowRoomDelivery(e.target.checked)}
                className="size-5 accent-emerald-600"
              />
              <span className="text-sm font-semibold text-slate-900">Giao tận phòng</span>
            </label>
          </div>

          <label className="mt-5 block space-y-1.5">
            <span className="text-sm font-semibold text-slate-700">Ghi chú hiển thị cho khách</span>
            <textarea
              rows={3}
              value={defaultNotice}
              disabled={!canManage}
              maxLength={500}
              onChange={(e) => setDefaultNotice(e.target.value)}
              placeholder="VD: Phục vụ tại nhà hàng tầng 2."
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </label>
        </section>
      </div>

      {canManage ? (
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={isUpdatingConfig}
            className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white shadow-xs shadow-emerald-600/20 transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <VsIcon name="save" className="text-lg" />
            {isUpdatingConfig ? "Đang lưu..." : "Lưu cài đặt"}
          </button>
        </div>
      ) : null}
    </form>
  );
}
