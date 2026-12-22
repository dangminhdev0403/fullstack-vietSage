"use client";

import { type FormEvent, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { showConfirmDialog, showErrorAlert, showSuccessAlert } from "@/libs/swal";
import {
  type AdminPayoutBatchRow,
  type HotelDepositBalanceRow,
  type HotelDepositHoldRow,
  type SePayReviewEventRow,
} from "@/features/billing/repositories/admin-booking-deposits-repository";
import { adminBookingDepositsResource } from "@/features/billing/resources/admin-booking-deposits-resource";
import { useVietQrBanks } from "@/features/billing/hooks/use-vietqr-banks";
import { buildVietQrUrl } from "@/features/billing/utils/vietqr-banks";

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

function reviewReasonLabel(reason: SePayReviewEventRow["reviewReason"]): string {
  switch (reason) {
    case "PAYMENT_AFTER_EXPIRY":
      return "Chuyển khoản sau khi hết hạn giữ chỗ";
    case "AMOUNT_MISMATCH":
      return "Sai lệch số tiền chuyển khoản";
    case "UNKNOWN_BOOKING":
      return "Không khớp mã đặt phòng";
    default:
      return "Cần kiểm tra thủ công";
  }
}

export function AdminBookingDepositsTab() {
  const [subTab, setSubTab] = useState<"requests" | "hotels" | "batches" | "review">("hotels");
  const [page, setPage] = useState(1);
  const [monthFilter, setMonthFilter] = useState("");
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

  // Modal A: VietQR 1-tap Payout Modal (either a REQUESTED batch or direct-pay for a hotel)
  const [activeBatchId, setActiveBatchId] = useState<string | null>(null);
  const [directPayHotel, setDirectPayHotel] = useState<HotelDepositBalanceRow | null>(null);
  const [payoutRefInput, setPayoutRefInput] = useState("");
  const [payoutNoteInput, setPayoutNoteInput] = useState("");
  const [isEditingBank, setIsEditingBank] = useState(false);
  const [hotelBankDraft, setHotelBankDraft] = useState({
    bankCode: "",
    accountNumber: "",
    accountName: "",
  });
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const { banks, getBankShortName } = useVietQrBanks();

  // Modal B: Per-hotel order inspection modal (secondary view for granular checks)
  const [selectedHotelOrders, setSelectedHotelOrders] = useState<HotelDepositBalanceRow | null>(null);
  const [ordersModalTab, setOrdersModalTab] = useState<"pending" | "settled">("pending");
  const [ordersModalPage, setOrdersModalPage] = useState(1);
  const [selectedCodes, setSelectedCodes] = useState<Record<string, number>>({});
  const [manualSettlementRef, setManualSettlementRef] = useState("");

  const mainQuery = useQuery(
    depositsResource.queries.list.options({
      tab: subTab,
      page,
      month: subTab === "hotels" || subTab === "batches" ? monthFilter || undefined : undefined,
    }),
  );

  const batchDetailQuery = useQuery({
    ...depositsResource.queries.batchDetail.options({ batchId: activeBatchId ?? "" }),
    enabled: Boolean(activeBatchId),
  });

  const directPayHoldsQuery = useQuery({
    ...depositsResource.queries.list.options({
      tab: "pending",
      page: 1,
      hotelId: directPayHotel?.hotelId,
      month: monthFilter || undefined,
    }),
    enabled: Boolean(directPayHotel?.hotelId),
  });

  const ordersModalQuery = useQuery({
    ...depositsResource.queries.list.options({
      tab: ordersModalTab,
      page: ordersModalPage,
      hotelId: selectedHotelOrders?.hotelId,
      month: monthFilter || undefined,
    }),
    enabled: Boolean(selectedHotelOrders?.hotelId),
  });

  const configureMutation = useMutation(depositsResource.mutations.configurePolicy.options());
  const settleMutation = useMutation(depositsResource.mutations.settle.options());
  const payBatchMutation = useMutation(depositsResource.mutations.payPayoutBatch.options());
  const cancelBatchMutation = useMutation(depositsResource.mutations.cancelPayoutBatch.options());
  const directPayMutation = useMutation(depositsResource.mutations.directPayHotel.options());
  const updateHotelBankMutation = useMutation(
    depositsResource.mutations.updateHotelPayoutAccount.options(),
  );

  const policy = mainQuery.data?.policy ?? null;
  const ready = Boolean(mainQuery.data?.ready);
  const requestedBatchCount = Number(mainQuery.data?.requestedBatchCount ?? 0);

  const requestRows = useMemo(
    () => (subTab === "requests" ? ((mainQuery.data?.rows ?? []) as AdminPayoutBatchRow[]) : []),
    [subTab, mainQuery.data?.rows],
  );

  const hotelRows = useMemo(
    () => (subTab === "hotels" ? ((mainQuery.data?.rows ?? []) as HotelDepositBalanceRow[]) : []),
    [subTab, mainQuery.data?.rows],
  );

  const batchRows = useMemo(
    () => (subTab === "batches" ? ((mainQuery.data?.rows ?? []) as AdminPayoutBatchRow[]) : []),
    [subTab, mainQuery.data?.rows],
  );

  const reviewRows = useMemo(
    () => (subTab === "review" ? ((mainQuery.data?.rows ?? []) as SePayReviewEventRow[]) : []),
    [subTab, mainQuery.data?.rows],
  );

  const orderModalHoldRows = useMemo(
    () => ((ordersModalQuery.data?.rows ?? []) as HotelDepositHoldRow[]),
    [ordersModalQuery.data?.rows],
  );

  const directPayEligibleHolds = useMemo(
    () =>
      ((directPayHoldsQuery.data?.rows ?? []) as HotelDepositHoldRow[]).filter(
        (h) => h.payoutStatus === "PENDING_PAYOUT",
      ),
    [directPayHoldsQuery.data?.rows],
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

  const activeDirectPayHotel = useMemo(
    () =>
      directPayHotel
        ? (hotelRows.find((h) => h.hotelId === directPayHotel.hotelId) ?? directPayHotel)
        : null,
    [hotelRows, directPayHotel],
  );

  const activeSelectedHotelOrders = useMemo(
    () =>
      selectedHotelOrders
        ? (hotelRows.find((h) => h.hotelId === selectedHotelOrders.hotelId) ?? selectedHotelOrders)
        : null,
    [hotelRows, selectedHotelOrders],
  );

  const selectedItems = useMemo(
    () => Object.entries(selectedCodes).map(([code, amount]) => ({ code, amount })),
    [selectedCodes],
  );
  const selectedTotalAmount = useMemo(
    () => selectedItems.reduce((sum, item) => sum + item.amount, 0),
    [selectedItems],
  );

  const eligibleOrderModalRows = useMemo(
    () => orderModalHoldRows.filter((row) => row.payoutStatus === "PENDING_PAYOUT"),
    [orderModalHoldRows],
  );

  const allPendingSelected =
    ordersModalTab === "pending" &&
    eligibleOrderModalRows.length > 0 &&
    eligibleOrderModalRows.every((row) => selectedCodes[row.code] !== undefined);

  const handleCopy = (key: string, value: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(value);
      setCopiedField(key);
      setTimeout(() => setCopiedField((prev) => (prev === key ? null : prev)), 1500);
    }
  };

  const openBatchQrModal = (batchId: string) => {
    setDirectPayHotel(null);
    setActiveBatchId(batchId);
    setPayoutRefInput("");
    setPayoutNoteInput("");
    setIsEditingBank(false);
  };

  const openDirectPayModal = (hotel: HotelDepositBalanceRow) => {
    setActiveBatchId(null);
    setDirectPayHotel(hotel);
    setPayoutRefInput("");
    setPayoutNoteInput("");
    setIsEditingBank(false);
    setHotelBankDraft({
      bankCode: hotel.payoutBankCode || "",
      accountNumber: hotel.payoutAccountNumber || "",
      accountName: hotel.payoutAccountName || "",
    });
  };

  const closeQrModal = () => {
    setActiveBatchId(null);
    setDirectPayHotel(null);
    setPayoutRefInput("");
    setPayoutNoteInput("");
    setIsEditingBank(false);
  };

  const openHotelOrdersModal = (hotel: HotelDepositBalanceRow) => {
    setSelectedHotelOrders(hotel);
    setOrdersModalTab("pending");
    setOrdersModalPage(1);
    setSelectedCodes({});
    setManualSettlementRef("");
  };

  const closeHotelOrdersModal = () => {
    setSelectedHotelOrders(null);
    setSelectedCodes({});
    setManualSettlementRef("");
  };

  const toggleSelectHold = (hold: HotelDepositHoldRow) => {
    if (hold.payoutStatus !== "PENDING_PAYOUT") return;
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

  const toggleSelectAllPending = () => {
    if (allPendingSelected) {
      setSelectedCodes({});
      return;
    }
    const next: Record<string, number> = {};
    for (const row of eligibleOrderModalRows) {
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
      await showErrorAlert(
        "Không thể lưu cấu hình",
        extractError(err, "Không thể lưu cấu hình thu hộ SePay."),
      );
    }
  };

  const handleSaveHotelBankInModal = async (e: FormEvent, hotelId: string) => {
    e.preventDefault();
    try {
      await updateHotelBankMutation.mutateAsync({
        hotelId,
        bankCode: hotelBankDraft.bankCode.trim().toUpperCase(),
        accountNumber: hotelBankDraft.accountNumber.trim(),
        accountName: hotelBankDraft.accountName.trim().toUpperCase(),
      });
      setIsEditingBank(false);
      await mainQuery.refetch();
      if (activeBatchId) await batchDetailQuery.refetch();
      await showSuccessAlert(
        "Đã cập nhật tài khoản",
        "Mã VietQR đã được tạo theo thông tin tài khoản mới.",
      );
    } catch (err) {
      await showErrorAlert(
        "Không thể lưu tài khoản",
        extractError(err, "Vui lòng kiểm tra lại số tài khoản và ngân hàng."),
      );
    }
  };

  const handleConfirmPayBatch = async (batch: AdminPayoutBatchRow) => {
    if (!policy) return;
    const cleanRef = payoutRefInput.trim().toUpperCase();
    const confirmed = await showConfirmDialog({
      title: "Xác nhận đã chuyển khoản đợt tất toán?",
      text: `Xác nhận đã chi trả ${formatVnd(batch.totalAmount)} (${batch.holdCount} đơn) cho ${batch.hotelName}${cleanRef ? ` với mã ${cleanRef}` : ` (mã đợt ${batch.code})`}.`,
      confirmText: "Xác nhận đã chuyển",
      cancelText: "Hủy",
    });
    if (!confirmed.isConfirmed) return;
    try {
      const res = await payBatchMutation.mutateAsync({
        batchId: batch.id,
        environment: policy.environment,
        bankReference: cleanRef || undefined,
        note: payoutNoteInput.trim() || undefined,
      });
      closeQrModal();
      await showSuccessAlert(
        "Đã hoàn tất chi trả",
        `Đợt ${res.batchCode} (${res.count} đơn · ${formatVnd(res.totalAmount)}) đã chuyển sang Đã chuyển khoản.`,
      );
    } catch (err) {
      await showErrorAlert(
        "Không thể xác nhận chi trả",
        extractError(err, "Không thể xác nhận chi trả cho đợt này."),
      );
    }
  };

  const handleCancelBatch = async (batch: AdminPayoutBatchRow) => {
    if (!policy) return;
    const confirmed = await showConfirmDialog({
      title: "Từ chối / Hủy đợt yêu cầu tất toán?",
      text: `Hủy đợt ${batch.code} của ${batch.hotelName}. Toàn bộ ${batch.holdCount} đơn sẽ quay về trạng thái chờ chi trả.`,
      confirmText: "Hủy đợt này",
      cancelText: "Đóng",
    });
    if (!confirmed.isConfirmed) return;
    try {
      await cancelBatchMutation.mutateAsync({
        batchId: batch.id,
        environment: policy.environment,
        reason: payoutNoteInput.trim() || "Quản trị nền tảng hủy đợt yêu cầu",
      });
      closeQrModal();
      await showSuccessAlert("Đã hủy đợt yêu cầu", `Đợt ${batch.code} đã được hủy.`);
    } catch (err) {
      await showErrorAlert(
        "Không thể hủy đợt",
        extractError(err, "Không thể hủy đợt yêu cầu này."),
      );
    }
  };

  const handleConfirmDirectPayHotel = async (hotel: HotelDepositBalanceRow) => {
    if (!policy) return;
    const availableAmount = Number(hotel.availableAmount ?? hotel.outstanding ?? 0);
    const availableCount = Number(hotel.availableCount ?? hotel.pendingCount ?? 0);
    const cleanRef = payoutRefInput.trim().toUpperCase();
    const confirmed = await showConfirmDialog({
      title: "Xác nhận đã chuyển khoản gộp đợt?",
      text: `Gom và chuyển trạng thái ${availableCount} đơn khả dụng (${formatVnd(availableAmount)}) của ${hotel.hotelName}${monthFilter ? ` trong tháng ${monthFilter}` : ""} sang Đã chi trả.`,
      confirmText: "Xác nhận đã chuyển",
      cancelText: "Hủy",
    });
    if (!confirmed.isConfirmed) return;
    try {
      const res = await directPayMutation.mutateAsync({
        hotelId: hotel.hotelId,
        environment: policy.environment,
        month: monthFilter || undefined,
        bankReference: cleanRef || undefined,
        note: payoutNoteInput.trim() || undefined,
      });
      closeQrModal();
      await showSuccessAlert(
        "Đã ghi nhận chi trả",
        `Đã chốt đợt ${res.batchCode} gồm ${res.count} đơn (${formatVnd(res.totalAmount)}) cho ${hotel.hotelName}.`,
      );
    } catch (err) {
      await showErrorAlert(
        "Không thể ghi nhận chi trả",
        extractError(err, "Không thể tạo đợt chi trả cho khách sạn này."),
      );
    }
  };

  const handleConfirmSettleAll = async () => {
    if (!policy) return;
    const cleanRef = bulkSettlementRef.trim().toUpperCase();
    const confirmed = await showConfirmDialog({
      title: "Tất toán toàn bộ khoản đang chờ?",
      text: `Tất cả khoản thu hộ đang chờ của mọi khách sạn sẽ chuyển sang Đã chi trả${cleanRef ? ` với mã ${cleanRef}` : " (hệ thống tự sinh mã đợt theo từng khách sạn)"}.`,
      confirmText: "Xác nhận tất toán",
      cancelText: "Hủy",
    });
    if (!confirmed.isConfirmed) return;
    try {
      const result = await settleMutation.mutateAsync({
        all: true,
        environment: policy.environment,
        reference: cleanRef || undefined,
      });
      setBulkSettlementRef("");
      await mainQuery.refetch();
      await showSuccessAlert(
        "Đã hoàn tất tất toán",
        `Đã tất toán ${result.count ?? 0} khoản thu hộ đang chờ.`,
      );
    } catch (err) {
      await showErrorAlert(
        "Không thể tất toán",
        extractError(err, "Không thể tất toán các khoản thu hộ."),
      );
    }
  };

  const handleConfirmManualSelectedSettle = async () => {
    if (!selectedHotelOrders || !policy || selectedItems.length === 0) return;
    const cleanRef = manualSettlementRef.trim().toUpperCase();
    const confirmed = await showConfirmDialog({
      title: "Xác nhận đã chi trả cho khách sạn?",
      text: `Chuyển ${selectedItems.length} đơn (${formatVnd(selectedTotalAmount)}) của ${selectedHotelOrders.hotelName} sang Đã chi trả${cleanRef ? ` với mã ${cleanRef}` : " (tự sinh mã đợt)"}.`,
      confirmText: "Xác nhận đã chi trả",
      cancelText: "Hủy",
    });
    if (!confirmed.isConfirmed) return;
    try {
      await settleMutation.mutateAsync({
        hotelId: selectedHotelOrders.hotelId,
        environment: policy.environment,
        reference: cleanRef || undefined,
        items: selectedItems,
      });
      setSelectedCodes({});
      setManualSettlementRef("");
      await showSuccessAlert(
        "Đã ghi nhận chi trả",
        `Đã chuyển ${selectedItems.length} đơn thu hộ sang trạng thái Đã chi trả.`,
      );
    } catch (err) {
      await showErrorAlert(
        "Không thể ghi nhận chi trả",
        extractError(err, "Không thể ghi nhận chi trả."),
      );
    }
  };

  // Compute live modal data for VietQR 1-tap modal
  const activeBatchDetail = batchDetailQuery.data;
  const isBatchModal = Boolean(activeBatchId);
  const modalBatch = isBatchModal ? activeBatchDetail?.batch ?? null : null;
  const modalHotelId = isBatchModal ? modalBatch?.hotelId ?? "" : activeDirectPayHotel?.hotelId ?? "";
  const modalHotelName = isBatchModal
    ? modalBatch?.hotelName ?? ""
    : activeDirectPayHotel?.hotelName ?? "";
  const modalHotelCode = isBatchModal
    ? modalBatch?.hotelCode ?? ""
    : activeDirectPayHotel?.hotelCode ?? "";
  const modalBankCode = isBatchModal
    ? modalBatch?.payoutBankCode ?? null
    : activeDirectPayHotel?.payoutBankCode ?? null;
  const modalAccountNumber = isBatchModal
    ? modalBatch?.payoutAccountNumber ?? null
    : activeDirectPayHotel?.payoutAccountNumber ?? null;
  const modalAccountName = isBatchModal
    ? modalBatch?.payoutAccountName ?? null
    : activeDirectPayHotel?.payoutAccountName ?? null;
  const modalAmount = isBatchModal
    ? Number(modalBatch?.totalAmount ?? 0)
    : Number(activeDirectPayHotel?.availableAmount ?? activeDirectPayHotel?.outstanding ?? 0);
  const modalHoldCount = isBatchModal
    ? Number(modalBatch?.holdCount ?? 0)
    : Number(activeDirectPayHotel?.availableCount ?? activeDirectPayHotel?.pendingCount ?? 0);
  const modalMemo = isBatchModal
    ? modalBatch?.code ?? ""
    : `VSPAY ${modalHotelCode}${monthFilter ? ` ${monthFilter.replace("-", "")}` : ""}`;
  const modalQrUrl = isBatchModal
    ? modalBatch?.qrUrl ??
      buildVietQrUrl({
        bankCode: modalBankCode,
        accountNumber: modalAccountNumber,
        accountName: modalAccountName,
        amount: modalAmount,
        description: modalMemo,
      })
    : buildVietQrUrl({
        bankCode: modalBankCode,
        accountNumber: modalAccountNumber,
        accountName: modalAccountName,
        amount: modalAmount,
        description: modalMemo,
      });

  const modalIsReadOnly = Boolean(modalBatch && modalBatch.status !== "REQUESTED");
  const isBusyPayout =
    payBatchMutation.isPending ||
    cancelBatchMutation.isPending ||
    directPayMutation.isPending;

  return (
    <div className="space-y-5">
      {/* Top Summary & SePay VietSage Policy Bar */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white text-balance">
                Đối soát đặt phòng &amp; Chi trả khách sạn
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${
                  ready
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-amber-200 bg-amber-50 text-amber-800"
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
              Gom công nợ theo đợt hoặc duyệt yêu cầu tất toán từ khách sạn, quét VietQR chuyển đúng tổng tiền trong 1 lần và chốt trạng thái tức thì.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setPolicyDraft(null);
                setIsPolicyOpen((prev) => !prev);
              }}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap cursor-pointer"
            >
              <VsIcon name="tune" className="text-base" />
              <span>Cấu hình SePay VietSage</span>
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-3.5 dark:border-amber-900/40 dark:bg-amber-950/20">
            <p className="text-xs font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
              Yêu cầu tất toán chờ duyệt
            </p>
            <p className="mt-1 text-xl font-extrabold tabular-nums text-amber-700 dark:text-amber-400">
              {requestedBatchCount} đợt
            </p>
          </div>
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Chờ chi trả
            </p>
            <p className="mt-1 text-xl font-extrabold tabular-nums text-slate-900 dark:text-white">
              {formatVnd(totalOutstandingOnPage)}
            </p>
          </div>
          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-3.5 dark:border-emerald-900/40 dark:bg-emerald-950/20">
            <p className="text-xs font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
              Đã chi trả
            </p>
            <p className="mt-1 text-xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
              {formatVnd(totalSettledOnPage)}
            </p>
          </div>
        </div>

        {/* Collapsible SePay Policy Form */}
        {isPolicyOpen ? (
          <form
            onSubmit={handleSavePolicy}
            className="mt-4 grid gap-3 border-t border-slate-200 pt-4 sm:grid-cols-2 lg:grid-cols-5 dark:border-slate-800"
          >
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Mã ngân hàng
              </label>
              <input
                type="text"
                required
                value={activePolicyForm.bankCode}
                onChange={(e) =>
                  setPolicyDraft({ ...activePolicyForm, bankCode: e.target.value.toUpperCase() })
                }
                placeholder="VD: ACB, MBBANK, VCB"
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Số tài khoản thu hộ
              </label>
              <input
                type="text"
                required
                value={activePolicyForm.accountNumber}
                onChange={(e) =>
                  setPolicyDraft({ ...activePolicyForm, accountNumber: e.target.value })
                }
                placeholder="VD: 8747311"
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Chủ tài khoản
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
                <option value={30}>30% hoặc 100%</option>
                <option value={50}>50% hoặc 100%</option>
                <option value={100}>100% trả trước</option>
              </select>
            </div>
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Thời gian giữ phòng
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

      {/* Toolbar: Sub-tabs + Month Filter + Optional Bulk Settle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => {
              setSubTab("requests");
              setPage(1);
            }}
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3.5 text-sm font-bold transition whitespace-nowrap cursor-pointer ${
              subTab === "requests"
                ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
            }`}
          >
            <span>Yêu cầu tất toán</span>
            {requestedBatchCount > 0 ? (
              <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-amber-500 px-1.5 py-0.5 text-xs font-extrabold text-white">
                {requestedBatchCount}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            onClick={() => {
              setSubTab("hotels");
              setPage(1);
            }}
            className={`min-h-10 rounded-lg px-3.5 text-sm font-bold transition whitespace-nowrap cursor-pointer ${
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
              setSubTab("batches");
              setPage(1);
            }}
            className={`min-h-10 rounded-lg px-3.5 text-sm font-bold transition whitespace-nowrap cursor-pointer ${
              subTab === "batches"
                ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
            }`}
          >
            Lịch sử đợt chi trả
          </button>
          <button
            type="button"
            onClick={() => {
              setSubTab("review");
              setPage(1);
            }}
            className={`min-h-10 rounded-lg px-3.5 text-sm font-bold transition whitespace-nowrap cursor-pointer ${
              subTab === "review"
                ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
            }`}
          >
            Giao dịch SePay lệch
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {subTab === "hotels" || subTab === "batches" ? (
            <div className="flex items-center gap-1.5">
              <input
                type="month"
                aria-label="Lọc theo tháng"
                value={monthFilter}
                onChange={(e) => {
                  setMonthFilter(e.target.value);
                  setPage(1);
                }}
                className="min-h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
              {monthFilter ? (
                <button
                  type="button"
                  onClick={() => {
                    setMonthFilter("");
                    setPage(1);
                  }}
                  className="min-h-10 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                >
                  Tất cả
                </button>
              ) : null}
            </div>
          ) : null}

          {subTab === "hotels" ? (
            <>
              <input
                type="text"
                value={bulkSettlementRef}
                onChange={(e) => setBulkSettlementRef(e.target.value)}
                placeholder="Mã giao dịch tham chiếu"
                aria-label="Mã giao dịch tất toán toàn bộ"
                className="min-h-10 w-44 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
              <button
                type="button"
                disabled={settleMutation.isPending || !ready}
                onClick={() => void handleConfirmSettleAll()}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <VsIcon name="check_circle" className="text-base" />
                <span>Tất toán tất cả</span>
              </button>
            </>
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
      </div>

      {/* Main Table Card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
        {mainQuery.isLoading ? (
          <div className="p-8 text-center text-sm text-slate-500">Đang tải dữ liệu đối soát...</div>
        ) : mainQuery.isError ? (
          <div role="alert" className="p-6 text-center text-sm text-rose-600">
            {extractError(mainQuery.error, "Không thể tải danh sách đối soát đặt phòng.")}
          </div>
        ) : subTab === "requests" ? (
          requestRows.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Hiện chưa có yêu cầu tất toán nào từ khách sạn đang chờ duyệt.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-bold uppercase tracking-wide text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-3">Mã đợt</th>
                    <th className="px-4 py-3">Khách sạn</th>
                    <th className="px-4 py-3">Tài khoản nhận</th>
                    <th className="px-4 py-3 text-right">Số đơn</th>
                    <th className="px-4 py-3 text-right">Tổng chi trả</th>
                    <th className="px-4 py-3">Ngày gửi</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {requestRows.map((batch) => (
                    <tr
                      key={batch.id}
                      onClick={() => openBatchQrModal(batch.id)}
                      className="cursor-pointer hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-4 py-3.5 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                        {batch.code}
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-bold text-slate-900 dark:text-white">{batch.hotelName}</p>
                        <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {batch.hotelCode}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        {batch.payoutBankCode && batch.payoutAccountNumber ? (
                          <span className="font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                            {getBankShortName(batch.payoutBankCode)} · {batch.payoutAccountNumber}
                          </span>
                        ) : (
                          <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 font-bold text-amber-800 whitespace-nowrap">
                            Chưa có STK
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                        {batch.holdCount}
                      </td>
                      <td className="px-4 py-3.5 text-right font-extrabold tabular-nums text-amber-700 dark:text-amber-400 whitespace-nowrap">
                        {formatVnd(batch.totalAmount)}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {formatDateTime(batch.requestedAt)}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openBatchQrModal(batch.id);
                          }}
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-bold text-white hover:bg-emerald-500 whitespace-nowrap cursor-pointer"
                        >
                          <VsIcon name="qr_code_2" className="text-base" />
                          <span>Quét QR &amp; Chi trả</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : subTab === "hotels" ? (
          hotelRows.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Chưa có khoản thu hộ đặt phòng nào trong kỳ này.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-bold uppercase tracking-wide text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-3">Khách sạn</th>
                    <th className="px-4 py-3">Tài khoản nhận</th>
                    <th className="px-4 py-3 text-right">Đơn chờ</th>
                    <th className="px-4 py-3 text-right">Chờ chi trả</th>
                    <th className="px-4 py-3 text-right">Đã chi trả</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {hotelRows.map((row) => {
                    const availableAmount = Number(row.availableAmount ?? row.outstanding ?? 0);
                    const availableCount = Number(row.availableCount ?? row.pendingCount ?? 0);
                    const openRequests = Number(row.openRequestCount ?? 0);
                    return (
                      <tr
                        key={row.hotelId}
                        onClick={() => openHotelOrdersModal(row)}
                        className="cursor-pointer hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                      >
                        <td className="px-4 py-3.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-bold text-slate-900 dark:text-white">{row.hotelName}</p>
                            {openRequests > 0 ? (
                              <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-800 whitespace-nowrap">
                                {openRequests} yêu cầu rút
                              </span>
                            ) : null}
                          </div>
                          <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {row.hotelCode}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-xs">
                          {row.payoutBankCode && row.payoutAccountNumber ? (
                            <span className="font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                              {getBankShortName(row.payoutBankCode)} · {row.payoutAccountNumber}
                            </span>
                          ) : (
                            <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 font-bold text-amber-800 whitespace-nowrap">
                              Chưa có STK
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                          {Number(row.pendingCount ?? 0)}
                        </td>
                        <td className="px-4 py-3.5 text-right font-bold tabular-nums text-amber-700 dark:text-amber-400 whitespace-nowrap">
                          {formatVnd(row.outstanding)}
                        </td>
                        <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                          {formatVnd(row.settled)}
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <div className="inline-flex items-center justify-end gap-2">
                            {availableAmount > 0 && availableCount > 0 ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openDirectPayModal(row);
                                }}
                                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-500 whitespace-nowrap cursor-pointer"
                              >
                                <VsIcon name="qr_code_2" className="text-base" />
                                <span>Quét QR &amp; Chi trả</span>
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openHotelOrdersModal(row);
                              }}
                              className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap cursor-pointer"
                            >
                              <span>Xem đơn</span>
                              <VsIcon name="chevron_right" className="text-base" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : subTab === "batches" ? (
          batchRows.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Chưa có lịch sử đợt chi trả nào trong kỳ này.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-bold uppercase tracking-wide text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-3">Mã đợt</th>
                    <th className="px-4 py-3">Khách sạn</th>
                    <th className="px-4 py-3">Nguồn tạo</th>
                    <th className="px-4 py-3 text-right">Số đơn</th>
                    <th className="px-4 py-3 text-right">Tổng chi trả</th>
                    <th className="px-4 py-3">Ngày hoàn tất</th>
                    <th className="px-4 py-3 text-right">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {batchRows.map((batch) => (
                    <tr
                      key={batch.id}
                      onClick={() => openBatchQrModal(batch.id)}
                      className="cursor-pointer hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-4 py-3.5 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                        {batch.code}
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-bold text-slate-900 dark:text-white">{batch.hotelName}</p>
                        <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {batch.hotelCode}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-xs font-semibold text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {batch.source === "HOTEL_REQUEST" ? "Khách sạn yêu cầu" : "Admin chốt đợt"}
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                        {batch.holdCount}
                      </td>
                      <td className="px-4 py-3.5 text-right font-bold tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                        {formatVnd(batch.totalAmount)}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {formatDateTime(batch.paidAt ?? batch.requestedAt)}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${
                            batch.status === "PAID"
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-slate-200 bg-slate-100 text-slate-600"
                          }`}
                        >
                          {batch.status === "PAID" ? "Đã chuyển khoản" : "Đã hủy"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : reviewRows.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Không có giao dịch SePay lệch nào cần kiểm tra.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-bold uppercase tracking-wide text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-3">Mã đặt phòng</th>
                  <th className="px-4 py-3">Nguyên nhân</th>
                  <th className="px-4 py-3 text-right">Số tiền nhận</th>
                  <th className="px-4 py-3">Mã tham chiếu</th>
                  <th className="px-4 py-3">Thời gian</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {reviewRows.map((ev) => (
                  <tr key={ev.id}>
                    <td className="px-4 py-3.5 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                      {ev.code || "—"}
                    </td>
                    <td className="px-4 py-3.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                      {reviewReasonLabel(ev.reviewReason)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-bold tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                      {formatVnd(ev.amount)}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-slate-600 dark:text-slate-400">
                      {ev.reference || "—"}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {formatDateTime(ev.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Main Pager */}
        {page > 1 || mainQuery.data?.hasMore ? (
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
        ) : null}
      </div>

      {/* Centered Horizontal Modal A: 1-Tap VietQR Batch Payout / Detail */}
      {activeBatchId || activeDirectPayHotel ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Chi trả VietQR ${modalHotelName}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={closeQrModal}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-xl font-extrabold text-slate-900 dark:text-white text-balance">
                    {isBatchModal
                      ? `Đợt chi trả ${modalBatch?.code ?? "..."}`
                      : `Quét VietQR & Chi trả gộp — ${modalHotelName}`}
                  </h3>
                  {modalBatch ? (
                    <span
                      className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${
                        modalBatch.status === "PAID"
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : modalBatch.status === "CANCELLED"
                            ? "border-slate-200 bg-slate-100 text-slate-600"
                            : "border-amber-200 bg-amber-50 text-amber-800"
                      }`}
                    >
                      {modalBatch.status === "PAID"
                        ? "Đã chuyển khoản"
                        : modalBatch.status === "CANCELLED"
                          ? "Đã hủy"
                          : "Chờ chuyển khoản"}
                    </span>
                  ) : null}
                </div>
                <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
                  {modalHotelName} · {modalHotelCode} · <strong>{modalHoldCount} đơn</strong> · Tổng
                  tiền: <strong className="text-emerald-700">{formatVnd(modalAmount)}</strong>
                </p>
              </div>
              <button
                type="button"
                aria-label="Đóng"
                onClick={closeQrModal}
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
              >
                <VsIcon name="close" className="text-xl" />
              </button>
            </div>

            {/* Body: 2-column horizontal layout */}
            <div className="flex-1 overflow-y-auto p-6">
              {isBatchModal && batchDetailQuery.isLoading ? (
                <div className="py-12 text-center text-sm text-slate-500">
                  Đang tải thông tin đợt chi trả...
                </div>
              ) : (
                <div className="grid gap-6 lg:grid-cols-12">
                  {/* Left Column: VietQR Card / Inline Bank Setup */}
                  <div className="space-y-4 lg:col-span-5">
                    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-sm font-bold text-slate-900 dark:text-white text-balance">
                          Chuyển khoản VietQR
                        </h4>
                        {!modalIsReadOnly && modalHotelId ? (
                          <button
                            type="button"
                            onClick={() => {
                              setHotelBankDraft({
                                bankCode: modalBankCode || "",
                                accountNumber: modalAccountNumber || "",
                                accountName: modalAccountName || "",
                              });
                              setIsEditingBank((prev) => !prev);
                            }}
                            className="text-xs font-bold text-emerald-700 hover:underline whitespace-nowrap cursor-pointer"
                          >
                            {isEditingBank ? "Hủy sửa" : modalAccountNumber ? "Sửa STK" : "Nhập STK"}
                          </button>
                        ) : null}
                      </div>

                      {isEditingBank || (!modalIsReadOnly && (!modalBankCode || !modalAccountNumber)) ? (
                        <form
                          onSubmit={(e) => void handleSaveHotelBankInModal(e, modalHotelId)}
                          className="mt-3 space-y-3"
                        >
                          <p className="text-xs text-amber-800 text-pretty">
                            Khách sạn chưa cấu hình tài khoản nhận tiền. Nhập nhanh bên dưới để tạo mã VietQR ngay.
                          </p>
                          <select
                            required
                            value={hotelBankDraft.bankCode}
                            onChange={(e) =>
                              setHotelBankDraft({ ...hotelBankDraft, bankCode: e.target.value })
                            }
                            className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900"
                          >
                            <option value="">Chọn ngân hàng...</option>
                            {banks.map((bank) => (
                              <option key={bank.code} value={bank.code}>
                                {bank.shortName}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            required
                            value={hotelBankDraft.accountNumber}
                            onChange={(e) =>
                              setHotelBankDraft({
                                ...hotelBankDraft,
                                accountNumber: e.target.value,
                              })
                            }
                            placeholder="Số tài khoản nhận tiền"
                            className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900"
                          />
                          <input
                            type="text"
                            required
                            value={hotelBankDraft.accountName}
                            onChange={(e) =>
                              setHotelBankDraft({
                                ...hotelBankDraft,
                                accountName: e.target.value.toUpperCase(),
                              })
                            }
                            placeholder="Tên chủ tài khoản"
                            className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm uppercase text-slate-900"
                          />
                          <button
                            type="submit"
                            disabled={updateHotelBankMutation.isPending}
                            className="min-h-11 w-full rounded-xl bg-slate-900 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                          >
                            {updateHotelBankMutation.isPending
                              ? "Đang lưu & tạo QR..."
                              : "Lưu STK & Tạo mã VietQR"}
                          </button>
                        </form>
                      ) : (
                        <div className="mt-3 space-y-3">
                          {modalQrUrl && !modalIsReadOnly ? (
                            <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-white p-3">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={modalQrUrl}
                                alt={`Mã VietQR chuyển ${formatVnd(modalAmount)} cho ${modalHotelName}`}
                                className="h-60 w-60 object-contain"
                              />
                              <p className="mt-2 text-center text-xs text-slate-600 text-pretty">
                                Mở app ngân hàng quét mã để tự điền đúng STK, số tiền và nội dung.
                              </p>
                            </div>
                          ) : null}

                          <dl className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <dt className="text-slate-500">Ngân hàng</dt>
                              <dd className="font-bold text-slate-900">
                                {getBankShortName(modalBankCode)}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <dt className="text-slate-500">Số tài khoản</dt>
                              <dd className="flex items-center gap-1.5 font-mono font-bold text-slate-900">
                                <span>{modalAccountNumber || "—"}</span>
                                {modalAccountNumber ? (
                                  <button
                                    type="button"
                                    onClick={() => handleCopy("acc", modalAccountNumber)}
                                    className="rounded border border-slate-200 px-1.5 py-0.5 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                                  >
                                    {copiedField === "acc" ? "Đã chép" : "Chép"}
                                  </button>
                                ) : null}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <dt className="text-slate-500">Chủ tài khoản</dt>
                              <dd className="font-bold text-slate-900">{modalAccountName || "—"}</dd>
                            </div>
                            <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
                              <dt className="text-slate-500">Số tiền</dt>
                              <dd className="text-sm font-extrabold tabular-nums text-emerald-700">
                                {formatVnd(modalAmount)}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <dt className="text-slate-500">Nội dung CK</dt>
                              <dd className="flex items-center gap-1.5 font-mono font-bold text-slate-900">
                                <span>{modalMemo}</span>
                                <button
                                  type="button"
                                  onClick={() => handleCopy("memo", modalMemo)}
                                  className="rounded border border-slate-200 px-1.5 py-0.5 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                                >
                                  {copiedField === "memo" ? "Đã chép" : "Chép"}
                                </button>
                              </dd>
                            </div>
                          </dl>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right Column: Bundled Holds & 1-Tap Confirmation */}
                  <div className="flex flex-col justify-between gap-4 lg:col-span-7">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-bold text-slate-900 dark:text-white text-balance">
                          Danh sách đơn gộp trong đợt · {modalHoldCount} đơn
                        </h4>
                        {monthFilter && !isBatchModal ? (
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700 whitespace-nowrap">
                            Kỳ tháng {monthFilter}
                          </span>
                        ) : null}
                      </div>

                      {modalBatch?.note ? (
                        <p className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-xs text-amber-900">
                          <strong>Ghi chú:</strong> {modalBatch.note}
                        </p>
                      ) : null}

                      <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800">
                        <table className="w-full text-left text-xs">
                          <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 font-bold uppercase text-slate-600">
                            <tr>
                              <th className="px-3 py-2.5">Mã đơn</th>
                              <th className="px-3 py-2.5">Khách</th>
                              <th className="px-3 py-2.5 text-center">Mốc</th>
                              <th className="px-3 py-2.5 text-right">Số tiền</th>
                              <th className="px-3 py-2.5">Ngày thu</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {(isBatchModal
                              ? activeBatchDetail?.holds ?? []
                              : directPayEligibleHolds
                            ).map((hold) => (
                              <tr key={hold.code}>
                                <td className="px-3 py-2.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                                  {hold.code}
                                </td>
                                <td className="px-3 py-2.5 text-slate-700">
                                  {hold.guestName || hold.guestPhone || "—"}
                                </td>
                                <td className="px-3 py-2.5 text-center font-bold text-slate-700">
                                  {hold.depositPercent}%
                                </td>
                                <td className="px-3 py-2.5 text-right font-bold tabular-nums text-slate-900 whitespace-nowrap">
                                  {formatVnd(hold.depositAmount)}
                                </td>
                                <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">
                                  {formatDateTime(hold.paidAt)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Action Area */}
                    {modalIsReadOnly ? (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 space-y-1">
                        <p>
                          <strong>Ngày xử lý:</strong>{" "}
                          {formatDateTime(modalBatch?.paidAt ?? modalBatch?.cancelledAt)}
                        </p>
                        {modalBatch?.bankReference ? (
                          <p>
                            <strong>Mã giao dịch ngân hàng:</strong>{" "}
                            <span className="font-mono font-bold">{modalBatch.bankReference}</span>
                          </p>
                        ) : null}
                        {modalBatch?.cancelReason ? (
                          <p>
                            <strong>Lý do hủy:</strong> {modalBatch.cancelReason}
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-xs font-bold text-slate-700">
                              Mã giao dịch / UNC
                            </label>
                            <input
                              type="text"
                              value={payoutRefInput}
                              onChange={(e) => setPayoutRefInput(e.target.value)}
                              placeholder="Để trống sẽ tự dùng mã đợt"
                              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-bold text-slate-700">
                              Ghi chú
                            </label>
                            <input
                              type="text"
                              value={payoutNoteInput}
                              onChange={(e) => setPayoutNoteInput(e.target.value)}
                              placeholder="VD: Đã chuyển khoản qua MB"
                              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          {isBatchModal && modalBatch ? (
                            <button
                              type="button"
                              disabled={isBusyPayout}
                              onClick={() => void handleCancelBatch(modalBatch)}
                              className="min-h-11 rounded-xl border border-rose-300 bg-white px-4 text-sm font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                            >
                              Từ chối / Hủy đợt
                            </button>
                          ) : (
                            <div />
                          )}
                          <button
                            type="button"
                            disabled={isBusyPayout || modalAmount <= 0}
                            onClick={() => {
                              if (isBatchModal && modalBatch) {
                                void handleConfirmPayBatch(modalBatch);
                              } else if (activeDirectPayHotel) {
                                void handleConfirmDirectPayHotel(activeDirectPayHotel);
                              }
                            }}
                            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                          >
                            <VsIcon name="check_circle" className="text-base" />
                            <span>
                              {isBusyPayout
                                ? "Đang xác nhận..."
                                : `Xác nhận đã chuyển khoản · ${formatVnd(modalAmount)}`}
                            </span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Centered Horizontal Modal B: Granular Hotel Orders Inspection & Optional Manual Settle */}
      {activeSelectedHotelOrders ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Danh sách đơn ${activeSelectedHotelOrders.hotelName}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={closeHotelOrdersModal}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <div>
                <h3 className="text-xl font-extrabold text-slate-900 dark:text-white text-balance">
                  {activeSelectedHotelOrders.hotelName}
                </h3>
                <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
                  Mã: <strong>{activeSelectedHotelOrders.hotelCode}</strong> · Chờ chi trả:{" "}
                  <strong className="text-amber-700">
                    {formatVnd(activeSelectedHotelOrders.outstanding)}
                  </strong>{" "}
                  · Đã chi trả:{" "}
                  <strong className="text-emerald-700">
                    {formatVnd(activeSelectedHotelOrders.settled)}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                aria-label="Đóng"
                onClick={closeHotelOrdersModal}
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
              >
                <VsIcon name="close" className="text-xl" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-6 py-3 dark:border-slate-800 dark:bg-slate-900/50">
              <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setOrdersModalTab("pending");
                    setOrdersModalPage(1);
                    setSelectedCodes({});
                  }}
                  className={`min-h-10 rounded-lg px-4 text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                    ordersModalTab === "pending"
                      ? "bg-amber-100 text-amber-900"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-300"
                  }`}
                >
                  Chờ chi trả
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOrdersModalTab("settled");
                    setOrdersModalPage(1);
                    setSelectedCodes({});
                  }}
                  className={`min-h-10 rounded-lg px-4 text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                    ordersModalTab === "settled"
                      ? "bg-emerald-100 text-emerald-900"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-300"
                  }`}
                >
                  Đã chi trả
                </button>
              </div>
              {Number(activeSelectedHotelOrders.availableAmount ?? 0) > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    const hotel = activeSelectedHotelOrders;
                    closeHotelOrdersModal();
                    openDirectPayModal(hotel);
                  }}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-bold text-white hover:bg-emerald-500 whitespace-nowrap cursor-pointer"
                >
                  <VsIcon name="qr_code_2" className="text-base" />
                  <span>Gom đợt &amp; Quét VietQR</span>
                </button>
              ) : null}
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-4">
              {ordersModalQuery.isLoading ? (
                <div className="py-10 text-center text-sm text-slate-500">Đang tải danh sách đơn...</div>
              ) : orderModalHoldRows.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  {ordersModalTab === "pending"
                    ? "Không còn đơn nào chờ chi trả."
                    : "Chưa có lịch sử chi trả."}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 text-xs font-bold uppercase tracking-wide text-slate-500 dark:border-slate-800">
                      <tr>
                        {ordersModalTab === "pending" ? (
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
                        <th className="px-3 py-2.5">Mốc</th>
                        <th className="px-3 py-2.5 text-right">VietSage thu hộ</th>
                        <th className="px-3 py-2.5">Trạng thái</th>
                        <th className="px-3 py-2.5">Ngày thu</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {orderModalHoldRows.map((hold) => {
                        const checked = selectedCodes[hold.code] !== undefined;
                        const canSelect = hold.payoutStatus === "PENDING_PAYOUT";
                        return (
                          <tr
                            key={hold.code}
                            onClick={() => {
                              if (ordersModalTab === "pending" && canSelect) toggleSelectHold(hold);
                            }}
                            className={
                              ordersModalTab === "pending" && canSelect
                                ? "cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                                : ""
                            }
                          >
                            {ordersModalTab === "pending" ? (
                              <td className="px-3 py-3">
                                <input
                                  type="checkbox"
                                  disabled={!canSelect}
                                  checked={checked}
                                  onChange={() => toggleSelectHold(hold)}
                                  onClick={(e) => e.stopPropagation()}
                                  aria-label={`Chọn đơn ${hold.code}`}
                                  className="h-4 w-4 rounded border-slate-300 disabled:opacity-40 cursor-pointer"
                                />
                              </td>
                            ) : null}
                            <td className="px-3 py-3">
                              <p className="font-mono font-bold text-slate-900 dark:text-white">
                                {hold.code}
                              </p>
                              {hold.guestName ? (
                                <p className="text-xs text-slate-500">{hold.guestName}</p>
                              ) : null}
                            </td>
                            <td className="px-3 py-3">
                              <span className="inline-flex rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700 whitespace-nowrap">
                                {hold.depositPercent}%
                              </span>
                            </td>
                            <td className="px-3 py-3 text-right font-bold tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                              {formatVnd(hold.depositAmount)}
                            </td>
                            <td className="px-3 py-3">
                              <span
                                className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${
                                  hold.payoutStatus === "SETTLED"
                                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                    : hold.payoutStatus === "IN_BATCH"
                                      ? "border-sky-200 bg-sky-50 text-sky-700"
                                      : "border-amber-200 bg-amber-50 text-amber-800"
                                }`}
                              >
                                {hold.payoutStatus === "SETTLED"
                                  ? "Đã chi trả"
                                  : hold.payoutStatus === "IN_BATCH"
                                    ? `Trong đợt ${hold.payoutBatchCode ?? ""}`
                                    : "Chờ chi trả"}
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

              {ordersModalPage > 1 || ordersModalQuery.data?.hasMore ? (
                <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-200 pt-3 text-sm dark:border-slate-800">
                  <span className="text-xs font-semibold text-slate-500">
                    Trang {ordersModalPage}
                  </span>
                  <button
                    type="button"
                    disabled={ordersModalPage <= 1}
                    onClick={() => {
                      setSelectedCodes({});
                      setOrdersModalPage((p) => Math.max(1, p - 1));
                    }}
                    className="min-h-10 rounded-lg border border-slate-300 px-3 text-xs font-bold disabled:opacity-40 cursor-pointer"
                  >
                    Trước
                  </button>
                  <button
                    type="button"
                    disabled={!ordersModalQuery.data?.hasMore}
                    onClick={() => {
                      setSelectedCodes({});
                      setOrdersModalPage((p) => p + 1);
                    }}
                    className="min-h-10 rounded-lg border border-slate-300 px-3 text-xs font-bold disabled:opacity-40 cursor-pointer"
                  >
                    Sau
                  </button>
                </div>
              ) : null}
            </div>

            {ordersModalTab === "pending" ? (
              <div className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4 dark:border-slate-800 dark:bg-slate-900/80 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-sm">
                  <span className="text-slate-600 dark:text-slate-400">Đã chọn </span>
                  <strong className="text-slate-900 dark:text-white">
                    {selectedItems.length} đơn
                  </strong>
                  <span className="text-slate-600 dark:text-slate-400"> · Tổng chi trả: </span>
                  <strong className="text-emerald-700 whitespace-nowrap">
                    {formatVnd(selectedTotalAmount)}
                  </strong>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={manualSettlementRef}
                    onChange={(e) => setManualSettlementRef(e.target.value)}
                    placeholder="Mã giao dịch / UNC"
                    className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 sm:w-64 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  <button
                    type="button"
                    disabled={selectedItems.length === 0 || settleMutation.isPending}
                    onClick={() => void handleConfirmManualSelectedSettle()}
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
