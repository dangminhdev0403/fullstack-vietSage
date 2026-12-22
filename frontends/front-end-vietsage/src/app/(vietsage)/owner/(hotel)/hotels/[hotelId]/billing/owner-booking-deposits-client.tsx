"use client";

import { useEffect, useState } from "react";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { useDirectBookingDeposits } from "@/features/channel-manager/hooks/use-channel-manager";
import type { DirectBookingDepositItem } from "@/features/channel-manager/types/channel-manager.types";

const PAGE_SIZE = 20;

function formatVnd(amount: number | null | undefined): string {
  if (amount == null || !Number.isFinite(amount)) return "0 ₫";
  return `${Math.round(amount).toLocaleString("vi-VN")} ₫`;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function OwnerBookingDepositsClient({ hotelId }: { hotelId: string }) {
  const [statusFilter, setStatusFilter] = useState<"ALL" | "PENDING_PAYOUT" | "SETTLED">("ALL");
  const [searchDraft, setSearchDraft] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selectedItem, setSelectedItem] = useState<DirectBookingDepositItem | null>(null);
  const [copiedKey, setCopiedKey] = useState<"ref" | null>(null);

  const handleCopy = (key: "ref", value: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchDraft.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchDraft]);

  const { depositsPage, isLoading, isError, refetch } = useDirectBookingDeposits({
    hotelId,
    roleScope: "owner",
    query: {
      page,
      limit: PAGE_SIZE,
      status: statusFilter,
      q: debouncedSearch || undefined,
    },
  });

  const items = depositsPage?.items ?? [];
  const summary = depositsPage?.summary;
  const total = depositsPage?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid gap-3.5 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Tổng VietSage đã thu hộ
          </p>
          <p className="mt-1.5 text-xl font-extrabold text-slate-900 tabular-nums">
            {summary ? formatVnd(summary.totalCollected) : "—"}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {(summary?.pendingCount ?? 0) + (summary?.settledCount ?? 0)} giao dịch đặt cọc thành công
          </p>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 shadow-2xs">
          <p className="text-xs font-bold uppercase tracking-wider text-amber-800">
            Chờ VietSage chi trả ({summary?.pendingCount ?? 0} đơn)
          </p>
          <p className="mt-1.5 text-xl font-extrabold text-amber-700 tabular-nums">
            {summary ? formatVnd(summary.pendingPayout) : "—"}
          </p>
          <p className="mt-1 text-xs text-amber-800">
            Đang chờ Quản trị nền tảng đối soát &amp; chuyển khoản
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-2xs">
          <p className="text-xs font-bold uppercase tracking-wider text-emerald-800">
            Đã nhận từ VietSage ({summary?.settledCount ?? 0} đơn)
          </p>
          <p className="mt-1.5 text-xl font-extrabold text-emerald-700 tabular-nums">
            {summary ? formatVnd(summary.settledAmount) : "—"}
          </p>
          <p className="mt-1 text-xs text-emerald-800">
            Đã tất toán và tự động ghi nhận vào Sổ doanh thu
          </p>
        </div>
      </div>

      {/* Main Reconciliation Table */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
        <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50/60 p-4 md:flex-row md:items-center md:justify-between">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
            {(
              [
                { value: "ALL", label: "Tất cả" },
                { value: "PENDING_PAYOUT", label: "Chờ VietSage chi trả" },
                { value: "SETTLED", label: "Đã chi trả" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setStatusFilter(opt.value);
                  setPage(1);
                }}
                className={`min-h-10 rounded-lg px-3.5 text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                  statusFilter === opt.value
                    ? "bg-[#24473d] text-white shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex w-full items-center gap-2 md:w-auto">
            <input
              type="search"
              value={searchDraft}
              onChange={(e) => setSearchDraft(e.target.value)}
              placeholder="Tìm mã đơn, SĐT khách, mã GD..."
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-[#24473d] focus:outline-none md:w-72"
            />
            <button
              type="button"
              onClick={() => void refetch()}
              aria-label="Làm mới"
              title="Làm mới"
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition whitespace-nowrap cursor-pointer"
            >
              <VsIcon name="refresh" className="text-base" />
              <span className="hidden sm:inline">Làm mới</span>
            </button>
          </div>
        </div>

        {isLoading ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Đang tải dữ liệu đối soát thu hộ VietSage...
          </div>
        ) : isError ? (
          <div role="alert" className="p-8 text-center text-sm text-rose-600">
            Không thể tải danh sách đối soát thu hộ. Vui lòng thử lại.
          </div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Chưa có khoản thu hộ SePay nào phù hợp bộ lọc.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <colgroup>
                <col className="w-[18%]" />
                <col className="w-[22%]" />
                <col className="w-[18%]" />
                <col className="w-[10%]" />
                <col className="w-[15%]" />
                <col className="w-[17%]" />
              </colgroup>
              <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-bold uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="px-5 py-3.5 whitespace-nowrap">Mã đơn</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Khách hàng</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Ngày thu</th>
                  <th className="px-4 py-3.5 text-center whitespace-nowrap">Mốc</th>
                  <th className="px-4 py-3.5 text-right whitespace-nowrap">VietSage thu hộ</th>
                  <th className="px-5 py-3.5 text-right whitespace-nowrap">Trạng thái chi trả</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((item) => (
                  <tr
                    key={item.code}
                    onClick={() => setSelectedItem(item)}
                    className="cursor-pointer transition-colors hover:bg-slate-50/80"
                  >
                    <td className="px-5 py-3.5 font-mono text-sm font-bold text-[#24473d] whitespace-nowrap">
                      {item.code}
                    </td>
                    <td className="px-4 py-3.5 text-sm font-semibold text-slate-900">
                      {item.guestName || "Khách đặt trực tuyến"}
                    </td>
                    <td className="px-4 py-3.5 text-sm text-slate-600 tabular-nums whitespace-nowrap">
                      {formatDateTime(item.paidAt)}
                    </td>
                    <td className="px-4 py-3.5 text-center whitespace-nowrap">
                      <span className="inline-flex rounded-full border border-[#e4c497] bg-[#f5ebe0] px-2.5 py-0.5 text-xs font-bold text-[#473318] whitespace-nowrap">
                        {item.depositPercent}%
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right text-sm font-extrabold text-[#7d603a] tabular-nums whitespace-nowrap">
                      {formatVnd(item.depositAmount)}
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${
                          item.payoutStatus === "SETTLED"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : "border-amber-200 bg-amber-50 text-amber-800"
                        }`}
                      >
                        {item.payoutStatus === "SETTLED"
                          ? "Đã chi trả"
                          : "Chờ VietSage chi trả"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {(page > 1 || page < totalPages) && (
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-sm">
            <span className="text-xs font-semibold text-slate-500">
              {total} giao dịch · Trang {page}/{totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="min-h-10 rounded-lg border border-slate-300 px-3 text-xs font-bold text-slate-700 disabled:opacity-40 cursor-pointer"
              >
                Trước
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="min-h-10 rounded-lg border border-slate-300 px-3 text-xs font-bold text-slate-700 disabled:opacity-40 cursor-pointer"
              >
                Sau
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Centered Horizontal Detail Modal (Read-only) */}
      {selectedItem ? (
        (() => {
          const isSettled = selectedItem.payoutStatus === "SETTLED";
          const totalAmount = Number(selectedItem.totalAmount ?? 0);
          const depositAmount = Number(selectedItem.depositAmount ?? 0);
          const remainingAtHotel = Math.max(0, totalAmount - depositAmount);

          return (
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Chi tiết đối soát ${selectedItem.code}`}
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
              onClick={() => setSelectedItem(null)}
            >
              <div
                className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Modal Header */}
                <div className="flex items-start justify-between gap-4 border-b border-[#e8dfd1] bg-[#fbf8f2] px-6 py-4">
                  <div className="min-w-0 space-y-1">
                    <p className="text-xs font-bold uppercase tracking-wider text-[#7d603a]">
                      Phiếu đối soát thu hộ VietSage
                    </p>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h3 className="font-mono text-xl font-extrabold tracking-tight text-[#24473d] text-balance">
                        {selectedItem.code}
                      </h3>
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${
                          isSettled
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : "border-amber-200 bg-amber-50 text-amber-800"
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            isSettled ? "bg-emerald-600" : "bg-amber-500"
                          }`}
                        />
                        {isSettled ? "Đã chi trả" : "Chờ VietSage chi trả"}
                      </span>
                      <span className="inline-flex rounded-full border border-[#e4c497] bg-white px-2.5 py-0.5 text-xs font-bold text-[#473318] whitespace-nowrap">
                        Mốc {selectedItem.depositPercent}%
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedItem(null)}
                    aria-label="Đóng"
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#d8cbb6] bg-white text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                  >
                    <VsIcon name="close" className="text-xl" />
                  </button>
                </div>

                {/* Modal Body — Horizontal 2-Column Layout */}
                <div className="grid flex-1 gap-6 overflow-y-auto px-6 py-5 md:grid-cols-12">
                  {/* Left Column (7 cols): Progress & Booking/Transaction Metadata */}
                  <div className="space-y-5 md:col-span-7">
                    {/* 2-Step Settlement Timeline */}
                    <div className="space-y-3">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Tiến trình dòng tiền
                      </h4>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="flex items-start gap-3 rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3.5">
                          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                            <VsIcon name="check_circle" className="text-sm" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-emerald-900">
                              1. Khách đã chuyển SePay
                            </p>
                            <p className="mt-0.5 text-xs text-emerald-800">
                              {formatDateTime(selectedItem.paidAt)}
                            </p>
                          </div>
                        </div>

                        <div
                          className={`flex items-start gap-3 rounded-xl border p-3.5 ${
                            isSettled
                              ? "border-emerald-200/80 bg-emerald-50/40"
                              : "border-amber-200/80 bg-amber-50/50"
                          }`}
                        >
                          <span
                            className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white ${
                              isSettled ? "bg-emerald-600" : "bg-amber-500"
                            }`}
                          >
                            <VsIcon
                              name={isSettled ? "check_circle" : "schedule"}
                              className="text-sm"
                            />
                          </span>
                          <div className="min-w-0">
                            <p
                              className={`text-xs font-bold ${
                                isSettled ? "text-emerald-900" : "text-amber-900"
                              }`}
                            >
                              {isSettled
                                ? "2. VietSage đã chi trả"
                                : "2. Chờ VietSage chi trả"}
                            </p>
                            <p
                              className={`mt-0.5 text-xs ${
                                isSettled ? "text-emerald-800" : "text-amber-800"
                              }`}
                            >
                              {isSettled
                                ? formatDateTime(selectedItem.settledAt)
                                : "Đang chờ đối soát & chuyển khoản"}
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Structured Info List */}
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/90 bg-white">
                      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                        <span className="text-xs font-semibold text-slate-500">Khách hàng</span>
                        <div className="text-right">
                          <p className="font-bold text-slate-900">
                            {selectedItem.guestName || "Khách đặt trực tuyến"}
                          </p>
                          {selectedItem.guestPhone ? (
                            <p className="text-xs text-slate-500">{selectedItem.guestPhone}</p>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                        <span className="text-xs font-semibold text-slate-500">
                          Lưu trú dự kiến
                        </span>
                        <span className="font-semibold text-slate-900 tabular-nums">
                          {formatDate(selectedItem.checkInAt)} → {formatDate(selectedItem.checkOutAt)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                        <span className="text-xs font-semibold text-slate-500">
                          Mã giao dịch SePay
                        </span>
                        {selectedItem.reference ? (
                          <div className="inline-flex items-center gap-2">
                            <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-xs font-bold text-slate-800">
                              {selectedItem.reference}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopy("ref", selectedItem.reference!)}
                              className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                            >
                              <span>{copiedKey === "ref" ? "Đã chép" : "Chép"}</span>
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </div>

                    </div>
                  </div>

                  {/* Right Column (5 cols): Financial Breakdown Panel */}
                  <div className="flex flex-col justify-between rounded-2xl border border-[#e4c497]/80 bg-[#fbf8f2] p-5 md:col-span-5">
                    <div className="space-y-4">
                      <div>
                        <p className="text-xs font-bold uppercase tracking-wider text-[#7d603a]">
                          VietSage thu hộ ({selectedItem.depositPercent}%)
                        </p>
                        <p className="mt-1 text-3xl font-extrabold tracking-tight text-[#24473d] tabular-nums">
                          {formatVnd(depositAmount)}
                        </p>
                      </div>

                      <div className="divide-y divide-[#e8dfd1] border-t border-[#e8dfd1] pt-1 text-sm">
                        <div className="flex items-center justify-between py-2.5">
                          <span className="text-xs font-semibold text-slate-600">
                            Tổng giá trị đơn
                          </span>
                          <span className="font-bold text-slate-900 tabular-nums">
                            {formatVnd(totalAmount)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between py-2.5">
                          <span className="text-xs font-semibold text-slate-600">
                            VietSage đã thu hộ
                          </span>
                          <span className="font-bold text-[#7d603a] tabular-nums">
                            {formatVnd(depositAmount)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between py-2.5">
                          <span className="text-xs font-semibold text-slate-600">
                            Còn thu tại quầy
                          </span>
                          <span className="font-extrabold text-slate-900 tabular-nums">
                            {formatVnd(remainingAtHotel)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div
                      className={`mt-5 rounded-xl border px-3.5 py-2.5 text-xs font-medium text-pretty ${
                        isSettled
                          ? "border-emerald-200 bg-emerald-50/80 text-emerald-800"
                          : "border-amber-200 bg-amber-50/80 text-amber-900"
                      }`}
                    >
                      {isSettled
                        ? "Khoản thu hộ này đã được VietSage chuyển trả và ghi nhận vào Sổ doanh thu."
                        : "Khoản cọc đang nằm trên tài khoản thu hộ VietSage và sẽ được đối soát chuyển trả theo kỳ."}
                    </div>
                  </div>
                </div>

                {/* Modal Footer */}
                <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-6 py-3.5">
                  <span className="text-xs font-medium text-slate-500">
                    Đơn đặt phòng: <strong className="font-mono text-slate-700">{selectedItem.code}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedItem(null)}
                    className="inline-flex min-h-10 items-center justify-center rounded-xl bg-[#24473d] px-5 text-sm font-bold text-white hover:bg-[#1b362e] transition whitespace-nowrap cursor-pointer"
                  >
                    Đóng
                  </button>
                </div>
              </div>
            </div>
          );
        })()
      ) : null}
    </div>
  );
}
