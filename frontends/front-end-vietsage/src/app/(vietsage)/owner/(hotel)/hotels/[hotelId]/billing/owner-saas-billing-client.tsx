"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { DebtStatementModal } from "@/app/(vietsage)/_components/debt-statement-modal";
import { useOwnerSaasBilling } from "@/features/billing/hooks/use-owner-saas-billing";

const MONTH_PARAM = /^\d{4}-\d{2}$/;

function currentMonthKey(): string {
  return new Date().toISOString().slice(0, 7);
}

const formatVnd = (value: number | undefined) =>
  Number(value ?? 0).toLocaleString("vi-VN");

export function OwnerSaasBillingClient({ hotelId }: { hotelId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const periodPageParam = parseInt(searchParams.get("periodPage") || "1", 10);
  const periodPage =
    Number.isInteger(periodPageParam) && periodPageParam > 0
      ? periodPageParam
      : 1;

  const monthParam = searchParams.get("month") || "";
  const month = MONTH_PARAM.test(monthParam) ? monthParam : currentMonthKey();

  const [roomQuery, setRoomQuery] = useState("");
  const [isRoomModalOpen, setIsRoomModalOpen] = useState(false);
  const [statementPeriodId, setStatementPeriodId] = useState<string | null>(
    null,
  );

  const { data, loading, error, refetch } = useOwnerSaasBilling({
    hotelId,
    query: {
      periodPage,
      periodLimit: 10,
      monthDate: `${month}-01`,
    },
  });

  const updateQueryParams = (entries: Record<string, string>) => {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(entries)) params.set(key, value);
    params.set("tab", "saas");
    router.push(`${pathname}?${params.toString()}`, { scroll: false });
  };

  const roomRows = useMemo(
    () => data?.roomUsageSummary ?? [],
    [data?.roomUsageSummary],
  );
  const filteredRoomRows = useMemo(() => {
    const q = roomQuery.trim().toLowerCase();
    if (!q) return roomRows;
    return roomRows.filter((r) => r.roomNumber.toLowerCase().includes(q));
  }, [roomRows, roomQuery]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-12 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="inline-flex h-12 w-12 animate-spin items-center justify-center rounded-full border-4 border-emerald-500 border-t-transparent text-emerald-500" />
        <p className="mt-4 text-base font-semibold text-slate-600 dark:text-slate-400 text-pretty">
          Đang đối soát dữ liệu phí VietSage SaaS &amp; Bảo vệ doanh thu...
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-red-200 bg-red-50/80 p-8 text-center dark:border-red-900/50 dark:bg-red-950/30">
        <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-300">
          <VsIcon name="error" className="text-2xl" />
        </div>
        <p className="mt-3 text-sm font-bold text-red-800 dark:text-red-200 text-balance">
          {error}
        </p>
        <button
          type="button"
          onClick={() => void refetch()}
          className="mt-4 inline-flex items-center justify-center rounded-xl bg-red-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-red-700 whitespace-nowrap cursor-pointer"
        >
          Thử lại
        </button>
      </div>
    );
  }

  if (!data?.hasContract) {
    return (
      <div className="rounded-2xl border-2 border-dashed border-amber-300 bg-amber-50/60 p-10 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
        <div className="flex flex-col items-center text-center">
          <div className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-600">
            <VsIcon name="info" className="text-3xl" />
          </div>
          <h3 className="mt-4 text-xl font-bold text-balance">
            Khách sạn chưa kích hoạt hợp đồng VietSage SaaS
          </h3>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-amber-700 dark:text-amber-400 text-pretty">
            Vui lòng liên hệ Đội ngũ Quản trị viên VietSage Platform để chốt hợp
            đồng và kích hoạt tính năng bảo vệ doanh thu tự động.
          </p>
        </div>
      </div>
    );
  }

  const periodsList = data.periodsPage?.items || data.periods || [];
  const pTotalItems = data.periodsPage?.total ?? periodsList.length;
  const pLimit = data.periodsPage?.limit ?? 10;
  const pTotalPages = Math.max(1, Math.ceil(pTotalItems / pLimit));

  const reminder = data.reminder;
  const hasOverdue = (reminder?.overdueCount ?? 0) > 0;
  const hasDueSoon = !hasOverdue && (reminder?.dueSoonCount ?? 0) > 0;

  const totalDebt = Number(
    data.debtSummary?.totalOutstandingAmount ??
      reminder?.totalOutstandingAmount ??
      0,
  );
  const totalSettled = Number(data.debtSummary?.totalSettledAmount ?? 0);

  return (
    <div className="space-y-6">
      {/* Compact Top Info Bar */}
      <div className="rounded-2xl border border-[#e4c497] bg-[#fbf8f2] p-4 sm:p-5 dark:border-emerald-900/40 dark:bg-slate-900">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-2">
            <h2 className="text-lg font-bold text-[#17201b] text-balance dark:text-white">
              Đối soát Phí VietSage SaaS
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white shadow-2xs whitespace-nowrap">
                <span className="h-1.5 w-1.5 rounded-full bg-white" />
                Hợp đồng đang hoạt động
              </span>
              <span className="inline-flex items-center rounded-full border border-[#d8cbb6] bg-white px-3 py-1 text-xs font-bold text-[#24473d] tabular-nums whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-emerald-300">
                Đơn giá hợp đồng: {formatVnd(data.unitPrice)} VND / lượt
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsRoomModalOpen(true)}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#24473d] px-4 text-sm font-bold text-white shadow-2xs transition hover:bg-[#1b362e] whitespace-nowrap cursor-pointer dark:bg-emerald-700 dark:hover:bg-emerald-600"
            >
              <VsIcon name="meeting_room" className="text-base" />
              <span>Đối chiếu theo phòng</span>
            </button>
            <button
              type="button"
              onClick={() => void refetch()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#d8cbb6] bg-white px-4 text-sm font-bold text-[#24473d] transition hover:bg-[#f5ebe0] whitespace-nowrap cursor-pointer dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <VsIcon name="refresh" className="text-base" />
              <span>Làm mới</span>
            </button>
          </div>
        </div>
      </div>

      {hasOverdue && (
        <div className="rounded-xl border border-red-200 bg-red-50/90 p-3.5 sm:p-4 shadow-xs dark:border-red-900/50 dark:bg-red-950/40">
          <div className="flex items-start gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300">
              <VsIcon name="warning" className="text-lg" />
            </div>
            <div className="space-y-0.5">
              <h4 className="text-sm font-bold text-red-900 text-balance dark:text-red-200">
                Quá hạn thanh toán — Có {reminder?.overdueCount} kỳ hóa đơn quá hạn
              </h4>
              <p className="text-xs text-red-700 text-pretty dark:text-red-300">
                Tổng dư nợ quá hạn:{" "}
                <strong className="font-extrabold tabular-nums">
                  {formatVnd(reminder?.overdueOutstandingAmount)} VND
                </strong>
                .{reminder?.nearestDueAt && (
                  <span className="ml-1">
                    Hạn chót gần nhất:{" "}
                    {new Date(reminder.nearestDueAt).toLocaleDateString("vi-VN")}.
                  </span>
                )}
              </p>
            </div>
          </div>
        </div>
      )}

      {hasDueSoon && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/90 p-3.5 sm:p-4 shadow-xs dark:border-amber-900/50 dark:bg-amber-950/40">
          <div className="flex items-start gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300">
              <VsIcon name="schedule" className="text-lg" />
            </div>
            <div className="space-y-0.5">
              <h4 className="text-sm font-bold text-amber-900 text-balance dark:text-amber-200">
                Sắp đến hạn trong 7 ngày — Có {reminder?.dueSoonCount} kỳ hóa đơn sắp đến hạn
              </h4>
              <p className="text-xs text-amber-700 text-pretty dark:text-amber-300">
                Tổng số tiền cần thanh toán:{" "}
                <strong className="font-extrabold tabular-nums">
                  {formatVnd(reminder?.dueSoonOutstandingAmount)} VND
                </strong>
                .{reminder?.nearestDueAt && (
                  <span className="ml-1">
                    Hạn thanh toán:{" "}
                    {new Date(reminder.nearestDueAt).toLocaleDateString("vi-VN")}.
                  </span>
                )}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 3 Streamlined KPI Cards */}
      <div className="grid gap-3.5 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Phí VietSage SaaS tháng này
          </p>
          <p className="mt-1.5 text-xl font-extrabold text-slate-900 tabular-nums dark:text-white">
            {formatVnd(data.estimatedFee)} VND
          </p>
          <p className="mt-1 text-xs text-slate-500 text-pretty dark:text-slate-400">
            {data.billableDaysCount ?? 0} lượt tính phí · {data.usageCount ?? 0} lượt lưu trú
          </p>
        </div>

        <div
          className={`rounded-2xl border p-4 shadow-2xs ${
            hasOverdue
              ? "border-red-200 bg-red-50/70 dark:border-red-900/50 dark:bg-red-950/30"
              : "border-amber-200 bg-amber-50/70 dark:border-amber-900/50 dark:bg-amber-950/30"
          }`}
        >
          <p
            className={`text-xs font-bold uppercase tracking-wider ${
              hasOverdue
                ? "text-red-800 dark:text-red-300"
                : "text-amber-800 dark:text-amber-300"
            }`}
          >
            Còn phải trả
          </p>
          <p
            className={`mt-1.5 text-xl font-extrabold tabular-nums ${
              hasOverdue
                ? "text-red-700 dark:text-red-400"
                : "text-amber-700 dark:text-amber-400"
            }`}
          >
            {formatVnd(totalDebt)} VND
          </p>
          <p
            className={`mt-1 text-xs text-pretty ${
              hasOverdue
                ? "text-red-800 dark:text-red-300"
                : "text-amber-800 dark:text-amber-300"
            }`}
          >
            {pTotalItems} kỳ hóa đơn đã chốt
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-2xs dark:border-emerald-900/50 dark:bg-emerald-950/30">
          <p className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
            Đã thanh toán
          </p>
          <p className="mt-1.5 text-xl font-extrabold text-emerald-700 tabular-nums dark:text-emerald-400">
            {formatVnd(totalSettled)} VND
          </p>
          <p className="mt-1 text-xs text-emerald-800 text-pretty dark:text-emerald-300">
            Đã đối soát với VietSage
          </p>
        </div>
      </div>

      {/* Main Table: Finalized SaaS Billing Periods */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/60 px-4 py-3.5 dark:border-slate-800 dark:bg-slate-800/40">
          <h3 className="text-base font-bold text-slate-900 text-balance dark:text-white">
            Lịch sử Hóa đơn VietSage SaaS đã chốt
          </h3>
          <span className="text-xs font-semibold text-slate-500 whitespace-nowrap dark:text-slate-400">
            {pTotalItems} kỳ
          </span>
        </div>

        {periodsList.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 text-pretty dark:text-slate-400">
            Chưa có kỳ hóa đơn VietSage SaaS nào được chốt.
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-left text-sm text-slate-600 dark:text-slate-300">
                <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-bold uppercase tracking-wide text-slate-600 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-300">
                  <tr>
                    <th scope="col" className="px-4 py-3 whitespace-nowrap">
                      Chu kỳ chốt sổ
                    </th>
                    <th scope="col" className="px-4 py-3 text-center whitespace-nowrap">
                      Trạng thái thanh toán
                    </th>
                    <th scope="col" className="px-4 py-3 text-right whitespace-nowrap">
                      Hạn thanh toán
                    </th>
                    <th scope="col" className="px-4 py-3 text-right whitespace-nowrap">
                      Tổng tiền
                    </th>
                    <th scope="col" className="px-4 py-3 text-right whitespace-nowrap">
                      Còn phải trả
                    </th>
                    <th scope="col" className="px-4 py-3 text-right whitespace-nowrap">
                      Đối soát
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {periodsList.map((p) => {
                    const isFullyPaid =
                      p.paymentState === "PAID" ||
                      (p.outstandingAmount ?? 0) <= 0;
                    const settledAmount = Number(p.settledAmount ?? 0);

                    return (
                      <tr
                        key={p.id}
                        onClick={() => setStatementPeriodId(p.id)}
                        className="cursor-pointer transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/50"
                      >
                        <td className="px-4 py-3.5 font-bold text-slate-900 whitespace-nowrap dark:text-white">
                          {new Date(p.periodStart).toLocaleDateString("vi-VN")}{" "}
                          — {new Date(p.periodEnd).toLocaleDateString("vi-VN")}
                        </td>
                        <td className="px-4 py-3.5 text-center">
                          <div className="flex flex-wrap items-center justify-center gap-1.5">
                            <span
                              title={
                                settledAmount > 0
                                  ? `Đã thanh toán ${formatVnd(settledAmount)} VND`
                                  : undefined
                              }
                              className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${
                                p.paymentState === "PAID"
                                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                                  : p.paymentState === "PARTIALLY_PAID"
                                    ? "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300"
                                    : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                              }`}
                            >
                              {p.paymentState === "PAID"
                                ? "Đã thanh toán"
                                : p.paymentState === "PARTIALLY_PAID"
                                  ? "Một phần"
                                  : "Chưa thanh toán"}
                            </span>
                            {p.isOverdue && (
                              <span className="inline-flex rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-extrabold text-red-800 whitespace-nowrap dark:bg-red-950 dark:text-red-300">
                                Quá hạn
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-right text-xs font-semibold text-slate-700 whitespace-nowrap dark:text-slate-300">
                          {p.dueAt
                            ? new Date(p.dueAt).toLocaleDateString("vi-VN")
                            : "Hàng tháng"}
                        </td>
                        <td className="px-4 py-3.5 text-right font-extrabold text-slate-900 tabular-nums whitespace-nowrap dark:text-white">
                          {formatVnd(p.total)}{" "}
                          <span className="text-xs font-semibold text-slate-400">
                            VND
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-right font-extrabold tabular-nums whitespace-nowrap text-amber-600 dark:text-amber-400">
                          {!isFullyPaid && p.outstandingAmount !== undefined ? (
                            <>
                              {formatVnd(p.outstandingAmount)}{" "}
                              <span className="text-xs font-semibold text-slate-400">
                                VND
                              </span>
                            </>
                          ) : (
                            <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                              0 VND
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setStatementPeriodId(p.id);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 shadow-2xs transition hover:bg-slate-50 whitespace-nowrap cursor-pointer dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                          >
                            <VsIcon
                              name="receipt_long"
                              className="text-base text-emerald-600 dark:text-emerald-400"
                            />
                            <span>Xem bảng đối soát</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
              <div>
                Trang{" "}
                <span className="font-bold text-slate-900 dark:text-white">
                  {periodPage}
                </span>{" "}
                /{" "}
                <span className="font-bold text-slate-900 dark:text-white">
                  {pTotalPages}
                </span>{" "}
                ({pTotalItems} kỳ)
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={periodPage <= 1}
                  onClick={() =>
                    updateQueryParams({ periodPage: String(periodPage - 1) })
                  }
                  className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 shadow-2xs transition hover:bg-slate-50 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Trang trước
                </button>
                <button
                  type="button"
                  disabled={periodPage >= pTotalPages}
                  onClick={() =>
                    updateQueryParams({ periodPage: String(periodPage + 1) })
                  }
                  className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 shadow-2xs transition hover:bg-slate-50 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Trang sau
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Centered Horizontal Modal: Monthly Room Usage Breakdown */}
      {isRoomModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          onClick={() => setIsRoomModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="room-usage-modal-title"
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:border dark:border-slate-800 dark:bg-slate-900"
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div className="space-y-1">
                <h3
                  id="room-usage-modal-title"
                  className="text-lg font-extrabold tracking-tight text-slate-900 text-balance dark:text-white"
                >
                  Thống kê phòng theo tháng
                </h3>
                <p className="text-xs sm:text-sm text-slate-500 text-pretty dark:text-slate-400">
                  Lượt tính phí là số lượt check-in thành công phát sinh trong tháng đã chọn.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsRoomModalOpen(false)}
                aria-label="Đóng cửa sổ đối chiếu theo phòng"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap cursor-pointer dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                <VsIcon name="close" className="text-lg" />
              </button>
            </div>

            {/* Modal Filters */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="relative flex items-center rounded-xl border border-slate-200 bg-white px-3.5 py-2 shadow-2xs transition-all focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900">
                <VsIcon name="search" className="mr-2 text-base text-slate-400" />
                <input
                  type="text"
                  value={roomQuery}
                  onChange={(e) => setRoomQuery(e.target.value)}
                  placeholder="Tìm số phòng..."
                  aria-label="Tìm phòng"
                  className="w-44 bg-transparent text-sm font-semibold text-slate-900 outline-none placeholder:text-slate-400 sm:w-64 dark:text-white"
                />
                {roomQuery && (
                  <button
                    type="button"
                    onClick={() => setRoomQuery("")}
                    aria-label="Xóa từ khóa tìm phòng"
                    className="ml-1.5 text-sm font-bold text-slate-400 hover:text-slate-600 whitespace-nowrap cursor-pointer dark:hover:text-slate-200"
                  >
                    ✕
                  </button>
                )}
              </div>

              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-emerald-200/90 bg-emerald-50/90 px-4 py-2 text-sm font-bold text-emerald-800 shadow-2xs transition-all hover:bg-emerald-100/80 whitespace-nowrap dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-300">
                <VsIcon
                  name="calendar_month"
                  className="text-base text-emerald-600 dark:text-emerald-400"
                />
                <span className="sr-only">Tháng đối soát</span>
                <input
                  type="month"
                  value={month}
                  max={currentMonthKey()}
                  onChange={(e) => {
                    const next = e.target.value;
                    if (MONTH_PARAM.test(next))
                      updateQueryParams({ month: next, periodPage: "1" });
                  }}
                  className="cursor-pointer bg-transparent text-sm font-bold text-emerald-800 outline-none dark:text-emerald-300"
                />
              </label>
            </div>

            {/* Modal Table Body */}
            <div className="flex-1 overflow-y-auto">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-300">
                    <tr>
                      <th scope="col" className="px-5 py-3.5 whitespace-nowrap">
                        Phòng
                      </th>
                      <th scope="col" className="px-5 py-3.5 text-center whitespace-nowrap">
                        Lượt lưu trú
                      </th>
                      <th scope="col" className="px-5 py-3.5 text-center whitespace-nowrap">
                        Lượt tính phí
                      </th>
                      <th scope="col" className="px-5 py-3.5 text-right whitespace-nowrap">
                        Phí VietSage SaaS
                      </th>
                      <th scope="col" className="px-5 py-3.5 text-center whitespace-nowrap">
                        Trạng thái
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredRoomRows.map((item) => {
                      const carriedOver =
                        item.usageCount === 0 && item.billableDaysCount > 0;
                      const isBillable = item.billableDaysCount > 0;

                      return (
                        <tr
                          key={item.roomNumber}
                          className="transition-colors hover:bg-emerald-50/40 dark:hover:bg-slate-800/50"
                        >
                          <td className="px-5 py-3.5">
                            <span className="inline-flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-1 text-sm font-bold text-emerald-800 whitespace-nowrap dark:bg-slate-800 dark:text-slate-200">
                              <VsIcon
                                name="meeting_room"
                                className="text-base text-emerald-600"
                              />
                              Phòng {item.roomNumber}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-center font-bold tabular-nums text-slate-900 dark:text-white">
                            {item.usageCount}
                          </td>
                          <td className="px-5 py-3.5 text-center font-bold tabular-nums text-slate-900 dark:text-white">
                            {item.billableDaysCount}
                          </td>
                          <td className="px-5 py-3.5 text-right font-extrabold tabular-nums text-slate-900 whitespace-nowrap dark:text-white">
                            <span title="Phí tương ứng">
                              {formatVnd(item.billedAmount)}
                            </span>{" "}
                            <span className="text-xs font-semibold text-slate-400">
                              {item.currency || "VND"}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-center">
                            <div className="flex items-center justify-center">
                              {carriedOver ? (
                                <span
                                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-cyan-200/80 bg-cyan-50 px-3 py-1 text-xs font-bold text-cyan-800 dark:border-cyan-900/60 dark:bg-cyan-950/60 dark:text-cyan-300"
                                  title="Khách nhận phòng từ tháng trước và tiếp tục lưu trú trong tháng này"
                                >
                                  <span className="h-1.5 w-1.5 rounded-full bg-cyan-600" />
                                  Dữ liệu phí lịch sử
                                </span>
                              ) : isBillable ? (
                                <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-emerald-200/80 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-300">
                                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
                                  Có phát sinh phí
                                </span>
                              ) : (
                                <span className="inline-flex items-center whitespace-nowrap rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                                  Chưa phát sinh
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  {filteredRoomRows.length > 0 && (
                    <tfoot className="border-t-2 border-slate-200 bg-slate-50/90 text-sm font-extrabold text-slate-900 dark:border-slate-800 dark:bg-slate-800/80 dark:text-white">
                      <tr>
                        <td className="px-5 py-3.5 text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                          Tổng tháng {month}
                        </td>
                        <td className="px-5 py-3.5 text-center tabular-nums">
                          {data.usageCount ?? 0}
                        </td>
                        <td className="px-5 py-3.5 text-center tabular-nums">
                          {data.billableDaysCount ?? 0}
                        </td>
                        <td className="px-5 py-3.5 text-right tabular-nums whitespace-nowrap">
                          {formatVnd(data.estimatedFee)}{" "}
                          <span className="text-xs font-semibold text-slate-400">
                            VND
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-center" />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>

              {filteredRoomRows.length === 0 && (
                <div className="p-10 text-center text-sm font-medium text-slate-500 text-pretty">
                  {roomRows.length === 0
                    ? "Chưa có phòng nào phát sinh lượt lưu trú hoặc phí trong tháng này."
                    : `Không tìm thấy phòng phù hợp với từ khóa “${roomQuery}”`}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {statementPeriodId && (
        <DebtStatementModal
          key={statementPeriodId}
          periodId={statementPeriodId}
          isOpen={Boolean(statementPeriodId)}
          onClose={() => setStatementPeriodId(null)}
          apiPathPrefix="owner"
        />
      )}
    </div>
  );
}
