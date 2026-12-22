"use client";

import Link from "next/link";
import { type FormEvent, useEffect, useState } from "react";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { showConfirmDialog, showErrorAlert, showSuccessAlert } from "@/libs/swal";
import { useVietQrBanks } from "@/features/billing/hooks/use-vietqr-banks";
import {
  useDirectBookingDeposits,
  useHotelPayoutBatchDetail,
  useHotelPayoutBatches,
} from "@/features/channel-manager/hooks/use-channel-manager";
import type {
  DirectBookingDepositItem,
  HotelPayoutBatchItem,
} from "@/features/channel-manager/types/channel-manager.types";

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

function extractError(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "object" && err !== null && "message" in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === "string" && msg.trim()) return msg;
  }
  return fallback;
}

function batchStatusBadge(status: HotelPayoutBatchItem["status"]) {
  if (status === "PAID") {
    return {
      label: "Đã chuyển khoản",
      className: "border-emerald-200 bg-emerald-50 text-emerald-700",
    };
  }
  if (status === "CANCELLED") {
    return {
      label: "Đã hủy",
      className: "border-slate-200 bg-slate-100 text-slate-600",
    };
  }
  return {
    label: "Chờ VietSage chuyển",
    className: "border-amber-200 bg-amber-50 text-amber-800",
  };
}

function depositStatusBadge(status: DirectBookingDepositItem["payoutStatus"]) {
  if (status === "SETTLED") {
    return {
      label: "Đã nhận tiền",
      className: "border-emerald-200 bg-emerald-50 text-emerald-700",
    };
  }
  if (status === "IN_BATCH") {
    return {
      label: "Đang chờ chuyển đợt",
      className: "border-sky-200 bg-sky-50 text-sky-700",
    };
  }
  return {
    label: "Khả dụng tất toán",
    className: "border-amber-200 bg-amber-50 text-amber-800",
  };
}

export function OwnerBookingDepositsClient({ hotelId }: { hotelId: string }) {
  const [viewMode, setViewMode] = useState<"batches" | "orders">("batches");
  const [monthFilter, setMonthFilter] = useState<string>("");

  // Orders sub-tab state
  const [statusFilter, setStatusFilter] = useState<"ALL" | "PENDING_PAYOUT" | "IN_BATCH" | "SETTLED">("ALL");
  const [searchDraft, setSearchDraft] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [orderPage, setOrderPage] = useState(1);
  const [selectedOrder, setSelectedOrder] = useState<DirectBookingDepositItem | null>(null);

  // Batches sub-tab state
  const [batchStatusFilter, setBatchStatusFilter] = useState<"ALL" | "REQUESTED" | "PAID" | "CANCELLED">("ALL");
  const [batchPage, setBatchPage] = useState(1);
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);

  // Bank account setup modal
  const [isBankModalOpen, setIsBankModalOpen] = useState(false);
  const [bankDraft, setBankDraft] = useState<{
    bankCode: string;
    accountNumber: string;
    accountName: string;
  }>({ bankCode: "", accountNumber: "", accountName: "" });
  const { banks, getBankShortName } = useVietQrBanks();

  // Payout request modal
  const [isRequestModalOpen, setIsRequestModalOpen] = useState(false);
  const [requestNote, setRequestNote] = useState("");

  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = (key: string, value: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchDraft.trim());
      setOrderPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchDraft]);

  const {
    depositsPage,
    isLoading: isDepositsLoading,
    isError: isDepositsError,
    refetch: refetchDeposits,
  } = useDirectBookingDeposits({
    hotelId,
    roleScope: "owner",
    query: {
      page: orderPage,
      limit: PAGE_SIZE,
      status: statusFilter,
      month: monthFilter || undefined,
      q: debouncedSearch || undefined,
    },
  });

  const {
    batchesPage,
    isLoading: isBatchesLoading,
    isError: isBatchesError,
    refetch: refetchBatches,
    updatePayoutAccount,
    isUpdatingPayoutAccount,
    createPayoutBatch,
    isCreatingPayoutBatch,
    cancelPayoutBatch,
    isCancellingPayoutBatch,
  } = useHotelPayoutBatches({
    hotelId,
    roleScope: "owner",
    query: {
      page: batchPage,
      limit: PAGE_SIZE,
      status: batchStatusFilter,
      month: monthFilter || undefined,
    },
  });

  const { detail: batchDetail, isLoading: isBatchDetailLoading } = useHotelPayoutBatchDetail({
    hotelId,
    batchId: selectedBatchId,
    roleScope: "owner",
  });

  const summary = depositsPage?.summary;
  const batchSummary = depositsPage?.batchSummary;
  const payoutAccount = depositsPage?.payoutAccount;
  const availableAmount = batchSummary?.availableForRequest ?? summary?.pendingPayout ?? 0;
  const availableCount = batchSummary?.availableCount ?? summary?.pendingCount ?? 0;
  const requestedAmount = batchSummary?.requestedPayout ?? 0;
  const requestedCount = batchSummary?.requestedCount ?? 0;
  const openBatchCount = batchSummary?.openBatchCount ?? 0;

  const orderItems = depositsPage?.items ?? [];
  const orderTotal = depositsPage?.total ?? 0;
  const orderTotalPages = Math.max(1, Math.ceil(orderTotal / PAGE_SIZE));

  const batchItems = batchesPage?.items ?? [];
  const batchTotal = batchesPage?.total ?? 0;
  const batchTotalPages = Math.max(1, Math.ceil(batchTotal / PAGE_SIZE));

  const openBankModal = () => {
    setBankDraft({
      bankCode: payoutAccount?.bankCode || "",
      accountNumber: payoutAccount?.accountNumber || "",
      accountName: payoutAccount?.accountName || "",
    });
    setIsBankModalOpen(true);
  };

  const handleSaveBankAccount = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await updatePayoutAccount({
        bankCode: bankDraft.bankCode.trim().toUpperCase(),
        accountNumber: bankDraft.accountNumber.trim(),
        accountName: bankDraft.accountName.trim().toUpperCase(),
      });
      setIsBankModalOpen(false);
      await showSuccessAlert(
        "Đã lưu tài khoản nhận tiền",
        "Thông tin ngân hàng sẽ được dùng để tạo mã VietQR khi VietSage chuyển khoản chi trả.",
      );
    } catch (err) {
      await showErrorAlert(
        "Không thể lưu tài khoản",
        extractError(err, "Vui lòng kiểm tra lại thông tin tài khoản ngân hàng."),
      );
    }
  };

  const handleOpenRequestPayout = () => {
    if (!payoutAccount?.ready) {
      openBankModal();
      return;
    }
    setRequestNote("");
    setIsRequestModalOpen(true);
  };

  const handleSubmitPayoutRequest = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await createPayoutBatch({
        month: monthFilter || undefined,
        note: requestNote.trim() || undefined,
      });
      setIsRequestModalOpen(false);
      setViewMode("batches");
      await showSuccessAlert(
        "Đã gửi yêu cầu tất toán",
        `Đã tạo đợt ${res.batch.code} gồm ${res.batch.holdCount} đơn (${formatVnd(res.batch.totalAmount)}). VietSage sẽ kiểm tra và chuyển khoản qua VietQR.`,
      );
    } catch (err) {
      await showErrorAlert(
        "Không thể gửi yêu cầu tất toán",
        extractError(err, "Không thể tạo đợt yêu cầu tất toán."),
      );
    }
  };

  const handleCancelBatch = async (batch: HotelPayoutBatchItem) => {
    const confirmed = await showConfirmDialog({
      title: "Hủy yêu cầu tất toán?",
      text: `Hủy đợt ${batch.code} (${formatVnd(batch.totalAmount)}). Toàn bộ ${batch.holdCount} đơn trong đợt sẽ quay lại trạng thái khả dụng để yêu cầu sau.`,
      confirmText: "Hủy yêu cầu",
      cancelText: "Đóng",
    });
    if (!confirmed.isConfirmed) return;
    try {
      await cancelPayoutBatch({ batchId: batch.id });
      setSelectedBatchId(null);
      await showSuccessAlert("Đã hủy yêu cầu", `Đợt ${batch.code} đã được hủy.`);
    } catch (err) {
      await showErrorAlert(
        "Không thể hủy yêu cầu",
        extractError(err, "Không thể hủy đợt tất toán này."),
      );
    }
  };

  return (
    <div className="space-y-5">
      {/* Payout Bank Account Bar */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
              payoutAccount?.ready
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-amber-200 bg-amber-50 text-amber-700"
            }`}
          >
            <VsIcon name="account_balance" className="text-xl" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-slate-900 text-balance">
                Tài khoản nhận chi trả VietQR
              </h2>
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${
                  payoutAccount?.ready
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-amber-200 bg-amber-50 text-amber-800"
                }`}
              >
                {payoutAccount?.ready ? "Sẵn sàng nhận tiền" : "Chưa cấu hình"}
              </span>
            </div>
            {payoutAccount?.ready ? (
              <p className="text-sm text-slate-700 text-pretty">
                <strong>{getBankShortName(payoutAccount.bankCode)}</strong>
                {" · "}
                <span className="font-mono font-bold text-slate-900">
                  {payoutAccount.accountNumber}
                </span>
                {" · "}
                <span>{payoutAccount.accountName}</span>
              </p>
            ) : (
              <p className="text-sm text-amber-800 text-pretty">
                Chưa có tài khoản nhận tiền. Bấm <strong>Cấu hình STK</strong> bên cạnh hoặc cập nhật trong{" "}
                <Link
                  href={`/owner/hotels/${encodeURIComponent(hotelId)}`}
                  className="font-bold underline hover:text-amber-950"
                >
                  Thông tin khách sạn
                </Link>
                .
              </p>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openBankModal}
            className={`inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold transition whitespace-nowrap cursor-pointer ${
              payoutAccount?.ready
                ? "border border-[#d8d1c2] bg-[#faf8f4] text-[#1c5443] hover:bg-[#f2efe8]"
                : "border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
            }`}
          >
            <VsIcon name="edit" className="text-base" />
            <span>{payoutAccount?.ready ? "Chỉnh sửa STK" : "Cấu hình STK"}</span>
          </button>
        </div>
      </section>

      {/* KPI Strip */}
      <div className="grid gap-3.5 md:grid-cols-3">
        <div className="flex flex-col justify-between gap-3.5 rounded-2xl border border-[#e5dfd2] bg-[#fffcf7] p-4 shadow-2xs">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-amber-800">
              Khả dụng yêu cầu tất toán
            </p>
            <p className="mt-1.5 text-2xl font-extrabold text-[#b45309] tabular-nums">
              {formatVnd(availableAmount)}
            </p>
            <p className="mt-1 text-xs text-slate-600 text-pretty">
              {!payoutAccount?.ready
                ? `${availableCount} đơn khả dụng · Cấu hình STK ở trên để gửi yêu cầu`
                : `${availableCount} đơn đã thanh toán cọc sẵn sàng gộp đợt`}
            </p>
          </div>
          {payoutAccount?.ready ? (
            <button
              type="button"
              disabled={availableAmount <= 0 || isCreatingPayoutBatch}
              onClick={handleOpenRequestPayout}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#1c5443] px-4 text-sm font-bold text-white shadow-2xs transition hover:bg-[#153f33] disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap cursor-pointer"
            >
              <VsIcon name="send" className="text-base" />
              <span>
                {monthFilter ? `Yêu cầu tất toán tháng ${monthFilter}` : "Yêu cầu tất toán ngay"}
              </span>
            </button>
          ) : null}
        </div>

        <div className="rounded-2xl border border-[#e5dfd2] bg-white p-4 shadow-2xs">
          <p className="text-xs font-bold uppercase tracking-wider text-sky-800">
            Đang chờ VietSage chuyển
          </p>
          <p className="mt-1.5 text-2xl font-extrabold text-sky-700 tabular-nums">
            {formatVnd(requestedAmount)}
          </p>
          <p className="mt-1 text-xs text-slate-600 text-pretty">
            {openBatchCount} đợt · {requestedCount} đơn đang chờ chuyển khoản
          </p>
        </div>

        <div className="rounded-2xl border border-[#d6e7df] bg-[#f4faf7] p-4 shadow-2xs">
          <p className="text-xs font-bold uppercase tracking-wider text-[#1c5443]">
            Đã nhận từ VietSage
          </p>
          <p className="mt-1.5 text-2xl font-extrabold text-[#166534] tabular-nums">
            {summary ? formatVnd(summary.settledAmount) : "—"}
          </p>
          <p className="mt-1 text-xs text-[#2e5a49] text-pretty">
            {summary?.settledCount ?? 0} đơn đã tất toán · Tổng thu hộ: {summary ? formatVnd(summary.totalCollected) : "—"}
          </p>
        </div>
      </div>

      {/* Main Reconciliation Card */}
      <section className="overflow-hidden rounded-2xl border border-[#e5dfd2] bg-white shadow-2xs">
        <div className="flex flex-col gap-3 border-b border-slate-200/80 bg-[#faf8f4] p-4 lg:flex-row lg:items-center lg:justify-between">
          {/* Primary View Switcher */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex rounded-xl border border-[#e5dfd2] bg-[#efeae0]/80 p-1">
              <button
                type="button"
                onClick={() => setViewMode("batches")}
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-lg px-4 text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                  viewMode === "batches"
                    ? "bg-white text-[#1c5443] shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <span>Đợt tất toán</span>
                {openBatchCount > 0 ? (
                  <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-amber-500 px-1.5 py-0.5 text-xs font-extrabold text-white">
                    {openBatchCount}
                  </span>
                ) : null}
              </button>
              <button
                type="button"
                onClick={() => setViewMode("orders")}
                className={`min-h-10 rounded-lg px-4 text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                  viewMode === "orders"
                    ? "bg-white text-[#1c5443] shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Chi tiết từng đơn
              </button>
            </div>

            {viewMode === "batches" ? (
              <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200/80 bg-white p-1">
                {(
                  [
                    { value: "ALL", label: "Tất cả" },
                    { value: "REQUESTED", label: "Chờ chuyển" },
                    { value: "PAID", label: "Đã chuyển" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setBatchStatusFilter(opt.value);
                      setBatchPage(1);
                    }}
                    className={`min-h-10 rounded-lg px-3 text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                      batchStatusFilter === opt.value
                        ? "border border-[#c2dcd2] bg-[#e4ede9] text-[#153f33]"
                        : "border border-transparent text-slate-600 hover:bg-slate-100/80 hover:text-slate-900"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            ) : (
              <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200/80 bg-white p-1">
                {(
                  [
                    { value: "ALL", label: "Tất cả" },
                    { value: "PENDING_PAYOUT", label: "Khả dụng" },
                    { value: "IN_BATCH", label: "Trong đợt rút" },
                    { value: "SETTLED", label: "Đã nhận" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setStatusFilter(opt.value);
                      setOrderPage(1);
                    }}
                    className={`min-h-10 rounded-lg px-3 text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                      statusFilter === opt.value
                        ? "border border-[#c2dcd2] bg-[#e4ede9] text-[#153f33]"
                        : "border border-transparent text-slate-600 hover:bg-slate-100/80 hover:text-slate-900"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Month Filter + Search + Refresh */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <input
                type="month"
                aria-label="Lọc theo tháng"
                value={monthFilter}
                onChange={(e) => {
                  setMonthFilter(e.target.value);
                  setBatchPage(1);
                  setOrderPage(1);
                }}
                className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#24473d] focus:outline-none"
              />
              {monthFilter ? (
                <button
                  type="button"
                  onClick={() => {
                    setMonthFilter("");
                    setBatchPage(1);
                    setOrderPage(1);
                  }}
                  className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-600 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                >
                  Tất cả kỳ
                </button>
              ) : null}
            </div>

            {viewMode === "orders" ? (
              <input
                type="search"
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder="Tìm mã đơn, SĐT khách..."
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-[#24473d] focus:outline-none sm:w-56"
              />
            ) : null}

            <button
              type="button"
              onClick={() => {
                void refetchDeposits();
                void refetchBatches();
              }}
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              <VsIcon name="refresh" className="text-base" />
              <span>Làm mới</span>
            </button>
          </div>
        </div>

        {/* Sub-tab 1: Payout Batches */}
        {viewMode === "batches" ? (
          isBatchesLoading ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Đang tải danh sách đợt tất toán...
            </div>
          ) : isBatchesError ? (
            <div role="alert" className="p-8 text-center text-sm text-rose-600">
              Không thể tải danh sách đợt tất toán. Vui lòng thử lại.
            </div>
          ) : batchItems.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Chưa có đợt tất toán nào. Bấm{" "}
              <strong className="text-slate-700">Yêu cầu tất toán ngay</strong> khi có số dư khả dụng.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-bold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th className="px-5 py-3.5 whitespace-nowrap">Mã đợt</th>
                    <th className="px-4 py-3.5 whitespace-nowrap">Kỳ / Số đơn</th>
                    <th className="px-4 py-3.5 text-right whitespace-nowrap">Tổng tiền chi trả</th>
                    <th className="px-4 py-3.5 whitespace-nowrap">Tài khoản nhận</th>
                    <th className="px-4 py-3.5 whitespace-nowrap">Ngày tạo / Chuyển</th>
                    <th className="px-5 py-3.5 text-right whitespace-nowrap">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {batchItems.map((batch) => {
                    const badge = batchStatusBadge(batch.status);
                    return (
                      <tr
                        key={batch.id}
                        onClick={() => setSelectedBatchId(batch.id)}
                        className="cursor-pointer transition hover:bg-slate-50/80"
                      >
                        <td className="px-5 py-3.5">
                          <span className="font-mono font-bold text-slate-900">{batch.code}</span>
                        </td>
                        <td className="px-4 py-3.5 text-slate-700 whitespace-nowrap">
                          <span className="font-semibold">{batch.holdCount} đơn</span>
                          {batch.periodMonth ? (
                            <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-600">
                              Tháng {batch.periodMonth}
                            </span>
                          ) : null}
                        </td>
                        <td className="px-4 py-3.5 text-right font-extrabold tabular-nums text-slate-900 whitespace-nowrap">
                          {formatVnd(batch.totalAmount)}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                          {batch.payoutBankCode && batch.payoutAccountNumber
                            ? `${getBankShortName(batch.payoutBankCode)} · ${batch.payoutAccountNumber}`
                            : "Chưa lưu STK"}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                          {formatDateTime(batch.paidAt ?? batch.requestedAt)}
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          <span
                            className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {batchTotalPages > 1 ? (
                <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 text-xs text-slate-600">
                  <span>
                    Trang {batchPage}/{batchTotalPages} · {batchTotal} đợt
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={batchPage <= 1}
                      onClick={() => setBatchPage((p) => Math.max(1, p - 1))}
                      className="min-h-10 rounded-lg border border-slate-300 px-3 font-bold disabled:opacity-40 cursor-pointer"
                    >
                      Trước
                    </button>
                    <button
                      type="button"
                      disabled={batchPage >= batchTotalPages}
                      onClick={() => setBatchPage((p) => Math.min(batchTotalPages, p + 1))}
                      className="min-h-10 rounded-lg border border-slate-300 px-3 font-bold disabled:opacity-40 cursor-pointer"
                    >
                      Sau
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          )
        ) : /* Sub-tab 2: Per-order Deposit Breakdown */
        isDepositsLoading ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Đang tải danh sách đơn đối soát...
          </div>
        ) : isDepositsError ? (
          <div role="alert" className="p-8 text-center text-sm text-rose-600">
            Không thể tải danh sách đơn đặt cọc. Vui lòng thử lại.
          </div>
        ) : orderItems.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Chưa có giao dịch đặt cọc nào phù hợp bộ lọc.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-bold uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="px-5 py-3.5 whitespace-nowrap">Mã đơn</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Khách hàng</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Ngày thu</th>
                  <th className="px-4 py-3.5 text-center whitespace-nowrap">Mốc</th>
                  <th className="px-4 py-3.5 text-right whitespace-nowrap">VietSage thu hộ</th>
                  <th className="px-5 py-3.5 text-right whitespace-nowrap">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orderItems.map((item) => {
                  const badge = depositStatusBadge(item.payoutStatus);
                  return (
                    <tr
                      key={item.code}
                      onClick={() => setSelectedOrder(item)}
                      className="cursor-pointer transition hover:bg-slate-50/80"
                    >
                      <td className="px-5 py-3.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                        {item.code}
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-slate-800">
                        {item.guestName || item.guestPhone}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                        {formatDateTime(item.paidAt)}
                      </td>
                      <td className="px-4 py-3.5 text-center whitespace-nowrap">
                        <span className="inline-flex rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-bold text-slate-700">
                          {item.depositPercent}%
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right font-bold tabular-nums text-amber-800 whitespace-nowrap">
                        {formatVnd(item.depositAmount)}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {orderTotalPages > 1 ? (
              <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 text-xs text-slate-600">
                <span>
                  Trang {orderPage}/{orderTotalPages} · {orderTotal} đơn
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={orderPage <= 1}
                    onClick={() => setOrderPage((p) => Math.max(1, p - 1))}
                    className="min-h-10 rounded-lg border border-slate-300 px-3 font-bold disabled:opacity-40 cursor-pointer"
                  >
                    Trước
                  </button>
                  <button
                    type="button"
                    disabled={orderPage >= orderTotalPages}
                    onClick={() => setOrderPage((p) => Math.min(orderTotalPages, p + 1))}
                    className="min-h-10 rounded-lg border border-slate-300 px-3 font-bold disabled:opacity-40 cursor-pointer"
                  >
                    Sau
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </section>

      {/* Centered Horizontal Modal: Setup Payout Bank Account */}
      {isBankModalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Cấu hình tài khoản nhận tiền"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setIsBankModalOpen(false)}
        >
          <form
            onSubmit={handleSaveBankAccount}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900 text-balance">
                  Tài khoản ngân hàng nhận chi trả
                </h3>
                <p className="mt-0.5 text-sm text-slate-600 text-pretty">
                  VietSage sẽ tạo mã VietQR trực tiếp theo tài khoản này để chuyển tiền nhanh và chính xác.
                </p>
              </div>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setIsBankModalOpen(false)}
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <VsIcon name="close" className="text-xl" />
              </button>
            </div>

            <div className="grid gap-4 p-6 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs font-bold text-slate-700">
                  Ngân hàng nhận tiền
                </label>
                <select
                  required
                  value={bankDraft.bankCode}
                  onChange={(e) => setBankDraft({ ...bankDraft, bankCode: e.target.value })}
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-[#24473d] focus:outline-none"
                >
                  <option value="">Chọn ngân hàng...</option>
                  {banks.map((bank) => (
                    <option key={bank.code} value={bank.code}>
                      {bank.shortName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700">
                  Số tài khoản
                </label>
                <input
                  type="text"
                  required
                  value={bankDraft.accountNumber}
                  onChange={(e) => setBankDraft({ ...bankDraft, accountNumber: e.target.value })}
                  placeholder="VD: 190368686868"
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 text-sm font-mono text-slate-900 focus:border-[#24473d] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700">
                  Tên chủ tài khoản
                </label>
                <input
                  type="text"
                  required
                  value={bankDraft.accountName}
                  onChange={(e) =>
                    setBankDraft({ ...bankDraft, accountName: e.target.value.toUpperCase() })
                  }
                  placeholder="VD: CONG TY KHACH SAN GRAND SAIGON"
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 text-sm uppercase text-slate-900 focus:border-[#24473d] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-4">
              <button
                type="button"
                onClick={() => setIsBankModalOpen(false)}
                className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={isUpdatingPayoutAccount}
                className="min-h-11 rounded-xl bg-[#24473d] px-5 text-sm font-bold text-white hover:bg-[#1b372f] disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {isUpdatingPayoutAccount ? "Đang lưu..." : "Lưu tài khoản"}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Centered Horizontal Modal: Create Payout Request */}
      {isRequestModalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xác nhận gửi yêu cầu tất toán"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setIsRequestModalOpen(false)}
        >
          <form
            onSubmit={handleSubmitPayoutRequest}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900 text-balance">
                  Gửi yêu cầu tất toán theo đợt
                </h3>
                <p className="mt-0.5 text-sm text-slate-600 text-pretty">
                  Toàn bộ đơn khả dụng sẽ được gom thành 1 đợt duy nhất gửi tới Quản trị nền tảng.
                </p>
              </div>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setIsRequestModalOpen(false)}
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <VsIcon name="close" className="text-xl" />
              </button>
            </div>

            <div className="space-y-4 p-6">
              <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
                <div>
                  <p className="text-xs font-bold uppercase text-slate-500">Số tiền đề nghị rút</p>
                  <p className="mt-1 text-xl font-extrabold text-amber-700 tabular-nums">
                    {formatVnd(availableAmount)}
                  </p>
                  <p className="text-xs text-slate-600">
                    {availableCount} đơn khả dụng{monthFilter ? ` · Tháng ${monthFilter}` : ""}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-bold uppercase text-slate-500">Chuyển về tài khoản</p>
                  <p className="mt-1 text-sm font-bold text-slate-900">
                    {getBankShortName(payoutAccount?.bankCode)}
                  </p>
                  <p className="font-mono text-sm font-bold text-slate-800">
                    {payoutAccount?.accountNumber}
                  </p>
                  <p className="text-xs text-slate-600">{payoutAccount?.accountName}</p>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700">
                  Ghi chú
                </label>
                <input
                  type="text"
                  value={requestNote}
                  onChange={(e) => setRequestNote(e.target.value)}
                  placeholder="VD: Tất toán đợt cuối tháng 12"
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-[#24473d] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-4">
              <button
                type="button"
                onClick={() => setIsRequestModalOpen(false)}
                className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={isCreatingPayoutBatch}
                className="min-h-11 rounded-xl bg-[#24473d] px-5 text-sm font-bold text-white hover:bg-[#1b372f] disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {isCreatingPayoutBatch ? "Đang gửi yêu cầu..." : "Xác nhận gửi yêu cầu"}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Centered Horizontal Modal: Payout Batch Detail */}
      {selectedBatchId ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Chi tiết đợt tất toán"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setSelectedBatchId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-extrabold text-slate-900 text-balance">
                    Đợt tất toán {batchDetail?.batch.code ?? "..."}
                  </h3>
                  {batchDetail?.batch ? (
                    <span
                      className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${
                        batchStatusBadge(batchDetail.batch.status).className
                      }`}
                    >
                      {batchStatusBadge(batchDetail.batch.status).label}
                    </span>
                  ) : null}
                </div>
                {batchDetail?.batch ? (
                  <p className="mt-1 text-sm text-slate-600">
                    Tổng chi trả:{" "}
                    <strong className="text-slate-900">
                      {formatVnd(batchDetail.batch.totalAmount)}
                    </strong>
                    {" · "}
                    {batchDetail.batch.holdCount} đơn
                    {batchDetail.batch.bankReference
                      ? ` · Mã UNC: ${batchDetail.batch.bankReference}`
                      : ""}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setSelectedBatchId(null)}
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <VsIcon name="close" className="text-xl" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              {isBatchDetailLoading || !batchDetail ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  Đang tải chi tiết đợt tất toán...
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm sm:grid-cols-3">
                    <div>
                      <p className="text-xs font-bold uppercase text-slate-500">Tài khoản nhận</p>
                      <p className="mt-1 font-bold text-slate-900">
                        {getBankShortName(batchDetail.batch.payoutBankCode)}
                      </p>
                      <p className="font-mono text-xs text-slate-700">
                        {batchDetail.batch.payoutAccountNumber || "—"} ·{" "}
                        {batchDetail.batch.payoutAccountName || "—"}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-bold uppercase text-slate-500">Thời gian tạo</p>
                      <p className="mt-1 font-semibold text-slate-900">
                        {formatDateTime(batchDetail.batch.requestedAt)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-bold uppercase text-slate-500">
                        {batchDetail.batch.status === "CANCELLED" ? "Lý do hủy" : "Ngày chuyển khoản"}
                      </p>
                      <p className="mt-1 font-semibold text-slate-900">
                        {batchDetail.batch.status === "CANCELLED"
                          ? batchDetail.batch.cancelReason || "Đã hủy"
                          : formatDateTime(batchDetail.batch.paidAt)}
                      </p>
                    </div>
                  </div>

                  {batchDetail.batch.note ? (
                    <p className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-700">
                      <strong>Ghi chú:</strong> {batchDetail.batch.note}
                    </p>
                  ) : null}

                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase text-slate-600">
                        <tr>
                          <th className="px-4 py-2.5">Mã đơn</th>
                          <th className="px-4 py-2.5">Khách hàng</th>
                          <th className="px-4 py-2.5">Mốc</th>
                          <th className="px-4 py-2.5 text-right">Số tiền cọc</th>
                          <th className="px-4 py-2.5">Ngày thu</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {batchDetail.holds.map((hold) => (
                          <tr key={hold.code}>
                            <td className="px-4 py-2.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                              {hold.code}
                            </td>
                            <td className="px-4 py-2.5 text-slate-700">
                              {hold.guestName || hold.guestPhone}
                            </td>
                            <td className="px-4 py-2.5 text-xs font-bold text-slate-700 whitespace-nowrap">
                              {hold.depositPercent}%
                            </td>
                            <td className="px-4 py-2.5 text-right font-bold tabular-nums text-slate-900 whitespace-nowrap">
                              {formatVnd(hold.depositAmount)}
                            </td>
                            <td className="px-4 py-2.5 text-xs text-slate-600 whitespace-nowrap">
                              {formatDateTime(hold.paidAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-6 py-4">
              {batchDetail?.batch.status === "REQUESTED" ? (
                <button
                  type="button"
                  disabled={isCancellingPayoutBatch}
                  onClick={() => void handleCancelBatch(batchDetail.batch)}
                  className="min-h-11 rounded-xl border border-rose-300 bg-white px-4 text-sm font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  Hủy yêu cầu này
                </button>
              ) : (
                <div />
              )}
              <button
                type="button"
                onClick={() => setSelectedBatchId(null)}
                className="min-h-11 rounded-xl bg-slate-900 px-5 text-sm font-bold text-white hover:bg-slate-800 whitespace-nowrap cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Centered Horizontal Modal: Single Deposit Order Detail */}
      {selectedOrder ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Chi tiết đơn ${selectedOrder.code}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setSelectedOrder(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900 text-balance">
                  Chi tiết đơn {selectedOrder.code}
                </h3>
                <p className="mt-0.5 text-sm text-slate-600">
                  Khách: <strong>{selectedOrder.guestName || "—"}</strong> ·{" "}
                  {selectedOrder.guestPhone}
                </p>
              </div>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setSelectedOrder(null)}
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <VsIcon name="close" className="text-xl" />
              </button>
            </div>

            <div className="grid gap-4 p-6 text-sm sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-bold uppercase text-slate-500">VietSage đã thu hộ</p>
                <p className="mt-1 text-xl font-extrabold text-amber-700 tabular-nums">
                  {formatVnd(selectedOrder.depositAmount)}
                </p>
                <p className="mt-0.5 text-xs text-slate-600">
                  Mốc {selectedOrder.depositPercent}% trên tổng {formatVnd(selectedOrder.totalAmount)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-bold uppercase text-slate-500">Lưu trú</p>
                <p className="mt-1 font-bold text-slate-900">
                  {formatDate(selectedOrder.checkInAt)} → {formatDate(selectedOrder.checkOutAt)}
                </p>
                <p className="mt-0.5 text-xs text-slate-600">
                  Thu lúc: {formatDateTime(selectedOrder.paidAt)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-4 sm:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold uppercase text-slate-500">Mã đối soát chi trả</p>
                    <p className="mt-1 font-mono font-bold text-slate-900">
                      {selectedOrder.settlementRef || selectedOrder.payoutBatchCode || "Chưa gộp đợt"}
                    </p>
                  </div>
                  {selectedOrder.settlementRef ? (
                    <button
                      type="button"
                      onClick={() => handleCopy("order-ref", selectedOrder.settlementRef ?? "")}
                      className="min-h-10 rounded-lg border border-slate-300 px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                    >
                      {copiedKey === "order-ref" ? "Đã sao chép" : "Sao chép mã"}
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="flex justify-end border-t border-slate-200 bg-slate-50 px-6 py-4">
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="min-h-11 rounded-xl bg-slate-900 px-5 text-sm font-bold text-white hover:bg-slate-800 whitespace-nowrap cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
