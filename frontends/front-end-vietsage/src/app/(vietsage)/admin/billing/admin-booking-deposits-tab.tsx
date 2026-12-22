"use client";

import { type FormEvent, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { showConfirmDialog, showErrorAlert, showSuccessAlert } from "@/libs/swal";
import {
  type HotelDepositBalanceRow,
  type HotelDepositHoldRow,
  type SePayReviewEventRow,
} from "@/features/billing/repositories/admin-booking-deposits-repository";
import { adminBookingDepositsResource } from "@/features/billing/resources/admin-booking-deposits-resource";

const depositsResource = adminBookingDepositsResource.bind({});

function formatVnd(amount: number | string | null | undefined): string {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return "0 ₫";
  return `${Math.round(num).toLocaleString("vi-VN")} ₫`;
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

export function AdminBookingDepositsTab() {
  const [subTab, setSubTab] = useState<"hotels" | "review">("hotels");
  const [page, setPage] = useState(1);

  // Selected hotel for Centered Horizontal Modal (payout detail & settlement)
  const [selectedHotel, setSelectedHotel] = useState<HotelDepositBalanceRow | null>(null);
  const [modalTab, setModalTab] = useState<"pending" | "settled">("pending");
  const [modalPage, setModalPage] = useState(1);
  const [selectedCodes, setSelectedCodes] = useState<Record<string, number>>({});
  const [settlementRef, setSettlementRef] = useState("");
  const [bulkSettlementRef, setBulkSettlementRef] = useState("");

  // Policy form draft
  const [isPolicyOpen, setIsPolicyOpen] = useState(false);
  const [policyDraft, setPolicyDraft] = useState<{
    bankCode: string;
    accountNumber: string;
    accountName: string;
    depositPercent: 30 | 50 | 100;
    holdMinutes: number;
  } | null>(null);

  const mainQuery = useQuery(depositsResource.queries.list.options({ tab: subTab, page }));

  const modalQuery = useQuery({
    ...depositsResource.queries.list.options({
      tab: modalTab,
      page: modalPage,
      hotelId: selectedHotel?.hotelId,
    }),
    enabled: Boolean(selectedHotel?.hotelId),
  });

  const configureMutation = useMutation(depositsResource.mutations.configurePolicy.options());
  const settleMutation = useMutation(depositsResource.mutations.settle.options());

  const policy = mainQuery.data?.policy ?? null;
  const ready = Boolean(mainQuery.data?.ready);

  const hotelRows = useMemo(
    () => (subTab === "hotels" ? ((mainQuery.data?.rows ?? []) as HotelDepositBalanceRow[]) : []),
    [subTab, mainQuery.data?.rows],
  );

  const reviewRows = useMemo(
    () => (subTab === "review" ? ((mainQuery.data?.rows ?? []) as SePayReviewEventRow[]) : []),
    [subTab, mainQuery.data?.rows],
  );

  const holdRows = useMemo(
    () => ((modalQuery.data?.rows ?? []) as HotelDepositHoldRow[]),
    [modalQuery.data?.rows],
  );

  const totalOutstandingOnPage = useMemo(
    () => hotelRows.reduce((sum, row) => sum + Number(row.outstanding ?? 0), 0),
    [hotelRows],
  );
  const totalSettledOnPage = useMemo(
    () => hotelRows.reduce((sum, row) => sum + Number(row.settled ?? 0), 0),
    [hotelRows],
  );

  const activePolicyForm = policyDraft ?? {
    bankCode: policy?.bankCode ?? "",
    accountNumber: policy?.accountNumber ?? "",
    accountName: policy?.accountName ?? "",
    depositPercent: (policy?.depositPercent ?? 30) as 30 | 50 | 100,
    holdMinutes: policy?.holdMinutes ?? 10,
  };

  const selectedItems = useMemo(
    () =>
      Object.entries(selectedCodes).map(([code, amount]) => ({
        code,
        amount,
      })),
    [selectedCodes],
  );
  const selectedTotalAmount = useMemo(
    () => selectedItems.reduce((sum, item) => sum + item.amount, 0),
    [selectedItems],
  );

  const activeSelectedHotel = useMemo(
    () =>
      selectedHotel
        ? (hotelRows.find((h) => h.hotelId === selectedHotel.hotelId) ?? selectedHotel)
        : null,
    [hotelRows, selectedHotel],
  );

  const openHotelModal = (hotel: HotelDepositBalanceRow) => {
    setSelectedHotel(hotel);
    setModalTab("pending");
    setModalPage(1);
    setSelectedCodes({});
    setSettlementRef("");
  };

  const closeHotelModal = () => {
    setSelectedHotel(null);
    setSelectedCodes({});
    setSettlementRef("");
  };

  const toggleSelectHold = (hold: HotelDepositHoldRow) => {
    setSelectedCodes((prev) => {
      const next = { ...prev };
      if (next[hold.code] !== undefined) {
        delete next[hold.code];
      } else {
        next[hold.code] = hold.depositAmount;
      }
      return next;
    });
  };

  const allPendingSelected =
    modalTab === "pending" &&
    holdRows.length > 0 &&
    holdRows.every((row) => selectedCodes[row.code] !== undefined);

  const toggleSelectAllPending = () => {
    if (allPendingSelected) {
      setSelectedCodes({});
      return;
    }
    const next: Record<string, number> = {};
    for (const row of holdRows) {
      next[row.code] = row.depositAmount;
    }
    setSelectedCodes(next);
  };

  const handleSavePolicy = async (e: FormEvent) => {
    e.preventDefault();
    if (!policy) return;
    try {
      await configureMutation.mutateAsync({
        bankCode: activePolicyForm.bankCode.trim().toUpperCase(),
        accountNumber: activePolicyForm.accountNumber.trim(),
        accountName: activePolicyForm.accountName.trim(),
        depositPercent: activePolicyForm.depositPercent,
        holdMinutes: Number(activePolicyForm.holdMinutes),
        environment: policy.environment,
        updatedAt: policy.updatedAt,
      });
      setPolicyDraft(null);
      setIsPolicyOpen(false);
      await showSuccessAlert("Lưu thành công", "Đã lưu cấu hình thu hộ SePay VietSage.");
    } catch (err) {
      await showErrorAlert("Không thể lưu cấu hình", extractError(err, "Không thể lưu cấu hình thu hộ SePay."));
    }
  };

  const handleConfirmSettle = async () => {
    if (!selectedHotel || !policy || selectedItems.length === 0) return;
    const cleanRef = settlementRef.trim().toUpperCase();
    if (cleanRef.length < 3) {
      await showErrorAlert(
        "Thiếu mã giao dịch",
        "Vui lòng nhập mã giao dịch chuyển khoản tối thiểu 3 ký tự (VD: FT261222001).",
      );
      return;
    }

    const confirmed = await showConfirmDialog({
      title: "Xác nhận đã chi trả cho khách sạn?",
      text: `Chuyển trạng thái ${selectedItems.length} đơn (${formatVnd(selectedTotalAmount)}) của ${selectedHotel.hotelName} sang Đã chi trả với mã tham chiếu ${cleanRef}.`,
      confirmText: "Xác nhận đã chi trả",
      cancelText: "Hủy",
    });
    if (!confirmed.isConfirmed) return;

    try {
      await settleMutation.mutateAsync({
        hotelId: selectedHotel.hotelId,
        environment: policy.environment,
        reference: cleanRef,
        items: selectedItems,
      });
      setSelectedCodes({});
      setSettlementRef("");
      await showSuccessAlert(
        "Đã ghi nhận chi trả",
        `Đã chuyển ${selectedItems.length} đơn thu hộ sang trạng thái Đã chi trả.`,
      );
    } catch (err) {
      await showErrorAlert("Không thể ghi nhận chi trả", extractError(err, "Không thể ghi nhận chi trả."));
    }
  };

  const handleConfirmSettleAll = async () => {
    const cleanRef = bulkSettlementRef.trim().toUpperCase();
    if (cleanRef.length < 3) {
      await showErrorAlert("Thiếu mã giao dịch", "Vui lòng nhập mã giao dịch chuyển khoản tối thiểu 3 ký tự.");
      return;
    }
    const confirmed = await showConfirmDialog({
      title: "Tất toán toàn bộ khoản đang chờ?",
      text: `Tất cả khoản thu hộ đang chờ của mọi khách sạn sẽ chuyển sang Đã chi trả với mã ${cleanRef}.`,
      confirmText: "Xác nhận tất toán",
      cancelText: "Hủy",
    });
    if (!confirmed.isConfirmed || !policy) return;
    try {
      const result = await settleMutation.mutateAsync({ all: true, environment: policy.environment, reference: cleanRef });
      setBulkSettlementRef("");
      await mainQuery.refetch();
      await showSuccessAlert("Đã ghi nhận chi trả", `Đã tất toán ${result.count ?? 0} khoản thu hộ đang chờ.`);
    } catch (err) {
      await showErrorAlert("Không thể tất toán", extractError(err, "Không thể tất toán các khoản thu hộ."));
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Summary & SePay VietSage Policy Bar */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white text-balance">
                Thu hộ SePay VietSage &amp; Chi trả khách sạn
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${
                  ready
                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                    : "bg-amber-50 text-amber-800 border border-amber-200"
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${ready ? "bg-emerald-600" : "bg-amber-500"}`} />
                {ready ? "Sẵn sàng thu hộ" : "Chưa cấu hình SePay"}
              </span>
              {policy ? (
                <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-semibold text-slate-700 whitespace-nowrap">
                  Môi trường: {policy.environment === "production" ? "Production" : "Sandbox"}
                </span>
              ) : null}
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 text-pretty">
              Mọi khoản thanh toán trực tuyến (30% / 100%) của khách đều về tài khoản SePay VietSage, tự động ghi công nợ chờ chi trả cho từng khách sạn. Chỉ Quản trị nền tảng mới đổi trạng thái sang Đã chi trả.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setPolicyDraft(null);
                setIsPolicyOpen((prev) => !prev);
              }}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap cursor-pointer"
            >
              <VsIcon name="tune" className="text-base" />
              <span>{isPolicyOpen ? "Đóng cấu hình SePay" : "Cấu hình SePay VietSage"}</span>
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-3.5 dark:border-amber-900/50 dark:bg-amber-950/20">
            <p className="text-xs font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300">
              Chờ VietSage chi trả (trang hiện tại)
            </p>
            <p className="mt-1 text-lg font-extrabold tabular-nums text-amber-700 dark:text-amber-400">
              {formatVnd(totalOutstandingOnPage)}
            </p>
          </div>
          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-3.5 dark:border-emerald-900/50 dark:bg-emerald-950/20">
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
              Đã chi trả khách sạn (trang hiện tại)
            </p>
            <p className="mt-1 text-lg font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
              {formatVnd(totalSettledOnPage)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Mốc thanh toán mặc định
            </p>
            <p className="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
              {policy ? (policy.depositPercent < 100 ? `${policy.depositPercent}% & 100%` : "100%") : "—"}
            </p>
          </div>
        </div>

        {/* Collapsible Policy Form */}
        {isPolicyOpen && policy ? (
          <form
            onSubmit={handleSavePolicy}
            className="mt-4 grid gap-4 border-t border-slate-200 pt-4 dark:border-slate-800 sm:grid-cols-2 lg:grid-cols-5"
          >
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Mã ngân hàng (SePay)
              </label>
              <input
                type="text"
                required
                value={activePolicyForm.bankCode}
                onChange={(e) =>
                  setPolicyDraft({ ...activePolicyForm, bankCode: e.target.value })
                }
                placeholder="VD: MBBANK, VCB"
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Số tài khoản VietSage
              </label>
              <input
                type="text"
                required
                value={activePolicyForm.accountNumber}
                onChange={(e) =>
                  setPolicyDraft({ ...activePolicyForm, accountNumber: e.target.value })
                }
                placeholder="VD: 0123456789"
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Tên chủ tài khoản
              </label>
              <input
                type="text"
                required
                value={activePolicyForm.accountName}
                onChange={(e) =>
                  setPolicyDraft({ ...activePolicyForm, accountName: e.target.value })
                }
                placeholder="VD: CONG TY VIETSAGE"
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Mốc cọc mặc định
              </label>
              <select
                value={activePolicyForm.depositPercent}
                onChange={(e) =>
                  setPolicyDraft({
                    ...activePolicyForm,
                    depositPercent: Number(e.target.value) as 30 | 50 | 100,
                  })
                }
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value={30}>30% (khách chọn 30% hoặc 100%)</option>
                <option value={50}>50% (khách chọn 50% hoặc 100%)</option>
                <option value={100}>100% (trả trước toàn bộ)</option>
              </select>
            </div>
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Giữ phòng (phút)
                </label>
                <input
                  type="number"
                  min={5}
                  max={30}
                  required
                  value={activePolicyForm.holdMinutes}
                  onChange={(e) =>
                    setPolicyDraft({
                      ...activePolicyForm,
                      holdMinutes: Number(e.target.value),
                    })
                  }
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
              <button
                type="submit"
                disabled={configureMutation.isPending}
                className="min-h-11 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {configureMutation.isPending ? "Đang lưu..." : "Lưu"}
              </button>
            </div>
          </form>
        ) : null}
      </section>

      {/* Sub-tabs: Hotels Payable vs Unmatched SePay Review */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => {
              setSubTab("hotels");
              setPage(1);
            }}
            className={`min-h-10 rounded-lg px-4 text-sm font-bold transition whitespace-nowrap cursor-pointer ${
              subTab === "hotels"
                ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
            }`}
          >
            Công nợ theo khách sạn
          </button>
          <button
            type="button"
            onClick={() => {
              setSubTab("review");
              setPage(1);
            }}
            className={`min-h-10 rounded-lg px-4 text-sm font-bold transition whitespace-nowrap cursor-pointer ${
              subTab === "review"
                ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
            }`}
          >
            Giao dịch SePay lệch
          </button>
        </div>

        {subTab === "hotels" ? (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={bulkSettlementRef}
              onChange={(e) => setBulkSettlementRef(e.target.value)}
              placeholder="Mã giao dịch tất toán toàn bộ"
              aria-label="Mã giao dịch tất toán toàn bộ"
              className="min-h-10 w-56 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
            <button
              type="button"
              disabled={bulkSettlementRef.trim().length < 3 || settleMutation.isPending || !ready}
              onClick={() => void handleConfirmSettleAll()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <VsIcon name="check_circle" className="text-base" />
              <span>Tất toán tất cả</span>
            </button>
          </div>
        ) : null}
        <button
          type="button"
          onClick={() => void mainQuery.refetch()}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap cursor-pointer"
        >
          <VsIcon name="refresh" className="text-base" />
          <span>Tải lại</span>
        </button>
      </div>

      {/* Main Table Card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
        {mainQuery.isLoading ? (
          <div className="p-8 text-center text-sm text-slate-500">Đang tải dữ liệu thu hộ...</div>
        ) : mainQuery.isError ? (
          <div role="alert" className="p-6 text-center text-sm text-rose-600">
            {extractError(mainQuery.error, "Không thể tải danh sách thu hộ SePay.")}
          </div>
        ) : subTab === "hotels" ? (
          hotelRows.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Chưa có khoản thu hộ SePay nào được ghi nhận.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-bold uppercase tracking-wide text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-3">Khách sạn</th>
                    <th className="px-4 py-3 text-right">Đơn chờ chi trả</th>
                    <th className="px-4 py-3 text-right">Chờ VietSage chi trả</th>
                    <th className="px-4 py-3 text-right">Đã chi trả</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {hotelRows.map((row) => {
                    const outstanding = Number(row.outstanding ?? 0);
                    return (
                      <tr
                        key={row.hotelId}
                        onClick={() => openHotelModal(row)}
                        className="cursor-pointer hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                      >
                        <td className="px-4 py-3.5">
                          <p className="font-bold text-slate-900 dark:text-white">{row.hotelName}</p>
                          <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {row.hotelCode}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                          {Number(row.pendingCount ?? 0)}
                        </td>
                        <td className="px-4 py-3.5 text-right font-bold tabular-nums text-amber-700 dark:text-amber-400 whitespace-nowrap">
                          {formatVnd(outstanding)}
                        </td>
                        <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                          {formatVnd(row.settled)}
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openHotelModal(row);
                            }}
                            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap cursor-pointer"
                          >
                            <span>Chi tiết &amp; Chi trả</span>
                            <VsIcon name="chevron_right" className="text-base" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : reviewRows.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Không có giao dịch SePay lệch nào cần rà soát.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <div className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
              Giao dịch trong danh sách này chưa được tự động xác nhận. Nếu là giao dịch sau hạn, hãy đối soát thủ công trước khi quyết định xử lý booking.
            </div>
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-bold uppercase tracking-wide text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-3">Mã giao dịch</th>
                  <th className="px-4 py-3">Mã thanh toán</th>
                  <th className="px-4 py-3">Kết quả kiểm tra</th>
                  <th className="px-4 py-3 text-right">Số tiền</th>
                  <th className="px-4 py-3">Thời gian</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {reviewRows.map((ev) => (
                  <tr key={ev.id}>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {ev.reference || ev.id}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                      {ev.code || "—"}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex rounded-full border px-2 py-1 text-xs font-bold whitespace-nowrap ${
                        ev.reviewReason === "PAYMENT_AFTER_EXPIRY"
                          ? "border-rose-200 bg-rose-50 text-rose-800"
                          : "border-amber-200 bg-amber-50 text-amber-800"
                      }`}>
                        {ev.reviewReason === "PAYMENT_AFTER_EXPIRY"
                          ? "Chuyển sau hạn"
                          : ev.reviewReason === "AMOUNT_MISMATCH"
                            ? "Sai số tiền"
                            : ev.reviewReason === "UNKNOWN_BOOKING"
                              ? "Không khớp booking"
                              : "Cần đối soát"}
                      </span>
                      {ev.guestName ? (
                        <p className="mt-1 text-xs text-slate-500">{ev.guestName}{ev.guestPhone ? ` · ${ev.guestPhone}` : ""}</p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums text-rose-700 whitespace-nowrap">
                      {formatVnd(ev.amount)}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {formatDateTime(ev.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Footer */}
        {(page > 1 || mainQuery.data?.hasMore) && (
          <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-4 py-3 text-sm dark:border-slate-800">
            <span className="text-xs font-semibold text-slate-500">Trang {page}</span>
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="min-h-10 rounded-lg border border-slate-300 px-3 text-xs font-bold disabled:opacity-40 cursor-pointer"
            >
              Trước
            </button>
            <button
              type="button"
              disabled={!mainQuery.data?.hasMore}
              onClick={() => setPage((p) => p + 1)}
              className="min-h-10 rounded-lg border border-slate-300 px-3 text-xs font-bold disabled:opacity-40 cursor-pointer"
            >
              Sau
            </button>
          </div>
        )}
      </div>

      {/* Centered Horizontal Modal — Hotel Payout Detail & Settlement */}
      {activeSelectedHotel ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Chi tiết thu hộ ${activeSelectedHotel.hotelName}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={closeHotelModal}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <div>
                <h3 className="text-xl font-extrabold text-slate-900 dark:text-white text-balance">
                  {activeSelectedHotel.hotelName}
                </h3>
                <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
                  Mã: <strong className="text-slate-800 dark:text-slate-200">{activeSelectedHotel.hotelCode}</strong>
                  {" · "}Chờ chi trả:{" "}
                  <strong className="text-amber-700">{formatVnd(activeSelectedHotel.outstanding)}</strong>
                  {" · "}Đã chi trả:{" "}
                  <strong className="text-emerald-700">{formatVnd(activeSelectedHotel.settled)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={closeHotelModal}
                aria-label="Đóng"
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
              >
                <VsIcon name="close" className="text-xl" />
              </button>
            </div>

            {/* Modal Sub-tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-6 py-3 dark:border-slate-800 dark:bg-slate-900/50">
              <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setModalTab("pending");
                    setModalPage(1);
                    setSelectedCodes({});
                  }}
                  className={`min-h-10 rounded-lg px-4 text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                    modalTab === "pending"
                      ? "bg-amber-100 text-amber-900"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-300"
                  }`}
                >
                  Chờ VietSage chi trả
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setModalTab("settled");
                    setModalPage(1);
                    setSelectedCodes({});
                  }}
                  className={`min-h-10 rounded-lg px-4 text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                    modalTab === "settled"
                      ? "bg-emerald-100 text-emerald-900"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-300"
                  }`}
                >
                  Đã chi trả
                </button>
              </div>
              <span className="text-xs font-medium text-slate-500">
                {modalTab === "pending"
                  ? "Tick chọn 1 hoặc nhiều đơn để chốt chuyển trả trong 1 lần"
                  : "Lịch sử các khoản VietSage đã chuyển trả khách sạn"}
              </span>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto px-6 py-4">
              {modalQuery.isLoading ? (
                <div className="py-10 text-center text-sm text-slate-500">Đang tải danh sách đơn...</div>
              ) : modalQuery.isError ? (
                <div role="alert" className="py-8 text-center text-sm text-rose-600">
                  {extractError(modalQuery.error, "Không thể tải chi tiết đơn thu hộ.")}
                </div>
              ) : holdRows.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  {modalTab === "pending"
                    ? "Không còn đơn nào chờ chi trả cho khách sạn này."
                    : "Chưa có lịch sử chi trả cho khách sạn này."}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 text-xs font-bold uppercase tracking-wide text-slate-500 dark:border-slate-800">
                      <tr>
                        {modalTab === "pending" ? (
                          <th className="w-10 px-3 py-2.5">
                            <input
                              type="checkbox"
                              aria-label="Chọn tất cả"
                              checked={allPendingSelected}
                              onChange={toggleSelectAllPending}
                              className="h-4 w-4 rounded border-slate-300 cursor-pointer"
                            />
                          </th>
                        ) : null}
                        <th className="px-3 py-2.5">Mã đặt phòng</th>
                        <th className="px-3 py-2.5">Mốc thanh toán</th>
                        <th className="px-3 py-2.5 text-right">VietSage thu hộ</th>
                        <th className="px-3 py-2.5">Trạng thái</th>
                        <th className="px-3 py-2.5">Ngày Thu</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {holdRows.map((hold) => {
                        const checked = selectedCodes[hold.code] !== undefined;
                        return (
                          <tr
                            key={hold.code}
                            onClick={() => {
                              if (modalTab === "pending") toggleSelectHold(hold);
                            }}
                            className={
                              modalTab === "pending"
                                ? "cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                                : ""
                            }
                          >
                            {modalTab === "pending" ? (
                              <td className="px-3 py-3">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleSelectHold(hold)}
                                  onClick={(e) => e.stopPropagation()}
                                  aria-label={`Chọn đơn ${hold.code}`}
                                  className="h-4 w-4 rounded border-slate-300 cursor-pointer"
                                />
                              </td>
                            ) : null}
                            <td className="px-3 py-3">
                              <p className="font-bold text-slate-900 dark:text-white">{hold.code}</p>
                              {hold.guestName ? (
                                <p className="text-xs text-slate-500">{hold.guestName}</p>
                              ) : null}
                            </td>
                            <td className="px-3 py-3">
                              <span
                                className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${
                                  hold.depositPercent === 100
                                    ? "bg-indigo-50 text-indigo-700 border border-indigo-200"
                                    : "bg-slate-100 text-slate-700 border border-slate-200"
                                }`}
                              >
                                {hold.depositPercent}%
                              </span>
                            </td>
                            <td className="px-3 py-3 text-right font-bold tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                              {formatVnd(hold.depositAmount)}
                            </td>
                            <td className="px-3 py-3">
                              <span
                                className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${
                                  hold.payoutStatus === "SETTLED"
                                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                    : "bg-amber-50 text-amber-800 border border-amber-200"
                                }`}
                              >
                                {hold.payoutStatus === "SETTLED"
                                  ? "Đã chi trả"
                                  : "Chờ VietSage chi trả"}
                              </span>
                            </td>
                            <td className="px-3 py-3 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                              {formatDateTime(hold.paidAt)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {(modalPage > 1 || modalQuery.data?.hasMore) ? (
                <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-200 pt-3 text-sm dark:border-slate-800">
                  <span className="text-xs font-semibold text-slate-500">Trang {modalPage}</span>
                  <button
                    type="button"
                    disabled={modalPage <= 1}
                    onClick={() => {
                      setSelectedCodes({});
                      setModalPage((p) => Math.max(1, p - 1));
                    }}
                    className="min-h-10 rounded-lg border border-slate-300 px-3 text-xs font-bold disabled:opacity-40 cursor-pointer"
                  >
                    Trước
                  </button>
                  <button
                    type="button"
                    disabled={!modalQuery.data?.hasMore}
                    onClick={() => {
                      setSelectedCodes({});
                      setModalPage((p) => p + 1);
                    }}
                    className="min-h-10 rounded-lg border border-slate-300 px-3 text-xs font-bold disabled:opacity-40 cursor-pointer"
                  >
                    Sau
                  </button>
                </div>
              ) : null}
            </div>

            {/* Modal Footer — Settlement Action Bar (pending tab only) */}
            {modalTab === "pending" ? (
              <div className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4 dark:border-slate-800 dark:bg-slate-900/80 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-sm">
                  <span className="text-slate-600 dark:text-slate-400">Đã chọn </span>
                  <strong className="text-slate-900 dark:text-white">{selectedItems.length} đơn</strong>
                  <span className="text-slate-600 dark:text-slate-400"> · Tổng chi trả: </span>
                  <strong className="text-emerald-700 whitespace-nowrap">
                    {formatVnd(selectedTotalAmount)}
                  </strong>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={settlementRef}
                    onChange={(e) => setSettlementRef(e.target.value)}
                    placeholder="Mã giao dịch chuyển khoản (VD: FT261222001)"
                    className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 sm:w-72 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  <button
                    type="button"
                    disabled={
                      selectedItems.length === 0 ||
                      settlementRef.trim().length < 3 ||
                      settleMutation.isPending
                    }
                    onClick={handleConfirmSettle}
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    <VsIcon name="check_circle" className="text-base" />
                    <span>
                      {settleMutation.isPending ? "Đang cập nhật..." : "Đánh dấu Đã chi trả"}
                    </span>
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
