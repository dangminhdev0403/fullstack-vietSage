"use client";

import { type FormEvent, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
  showWarningAlert,
} from "@/libs/swal";
import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { ViDateInput } from "@/components/ui/vi-date-input";
import { DebtStatementModal } from "@/app/(vietsage)/_components/debt-statement-modal";
import { localMateAdminRepository } from "@/features/localmate-admin/repository";
import { localMateAdminResource } from "@/features/localmate-admin/resource";
import {
  ADMIN_BILLING_PAGE_SIZE,
  type Contract,
  type Period,
} from "@/features/billing/repositories/admin-saas-billing-repository";
import { adminSaasBillingResource } from "@/features/billing/resources/admin-saas-billing-resource";
import { AdminBookingDepositsTab } from "./admin-booking-deposits-tab";

const billing = adminSaasBillingResource.bind({});
const localMatePricing = localMateAdminResource.bind({}).queries.pricingConfig;

type BillingTabParam =
  | "deposits"
  | "invoices"
  | "finalize"
  | "contracts"
  | "localmate";

function resolveTabParam(
  raw: string | null | undefined,
  fallback: BillingTabParam,
): BillingTabParam {
  if (
    raw === "deposits" ||
    raw === "invoices" ||
    raw === "finalize" ||
    raw === "contracts" ||
    raw === "localmate"
  ) {
    return raw;
  }
  return fallback;
}

function BillingPager({
  page,
  total,
  setPage,
}: {
  page: number;
  total: number;
  setPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / ADMIN_BILLING_PAGE_SIZE));
  if (pages === 1 && page === 1) return null;
  return (
    <nav
      aria-label="Phân trang"
      className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200/80 px-4 py-3 text-sm dark:border-slate-800"
    >
      <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
        {total} kết quả · Trang {page}/{pages}
      </span>
      <button
        type="button"
        className="min-h-10 rounded-lg border border-slate-300 px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 whitespace-nowrap cursor-pointer"
        disabled={page <= 1}
        onClick={() => setPage(page - 1)}
      >
        Trước
      </button>
      <button
        type="button"
        className="min-h-10 rounded-lg border border-slate-300 px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 whitespace-nowrap cursor-pointer"
        disabled={page >= pages}
        onClick={() => setPage(page + 1)}
      >
        Sau
      </button>
    </nav>
  );
}

function getMonthString(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function getMonthRange(monthStr: string): { periodStart: string; periodEnd: string } {
  const [yearStr, mStr] = monthStr.split("-");
  const year = Number(yearStr);
  const month = Number(mStr);
  const start = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0));
  const end = new Date(Date.UTC(year, month, 1, 0, 0, 0));
  return {
    periodStart: start.toISOString().substring(0, 10),
    periodEnd: end.toISOString().substring(0, 10),
  };
}

export function AdminBillingClient({
  activeView = "deposits",
}: {
  activeView?: BillingTabParam;
} = {}) {
  const searchParams = useSearchParams();
  const resolvedUrlTab = resolveTabParam(searchParams?.get("tab"), activeView);

  const [topView, setTopView] = useState<"deposits" | "saas">(
    resolvedUrlTab === "deposits" ? "deposits" : "saas",
  );
  const [saasSubTab, setSaasSubTab] = useState<"invoices" | "contracts">(
    resolvedUrlTab === "contracts" ? "contracts" : "invoices",
  );

  // Modals triggered from Header or legacy URL tabs
  const [showBatchFinalizeModal, setShowBatchFinalizeModal] = useState(
    resolvedUrlTab === "finalize",
  );
  const [showLocalMateModal, setShowLocalMateModal] = useState(
    resolvedUrlTab === "localmate",
  );

  const [prevResolvedTab, setPrevResolvedTab] = useState(resolvedUrlTab);
  if (prevResolvedTab !== resolvedUrlTab) {
    setPrevResolvedTab(resolvedUrlTab);
    if (resolvedUrlTab === "deposits") {
      setTopView("deposits");
    } else {
      setTopView("saas");
      if (resolvedUrlTab === "contracts") {
        setSaasSubTab("contracts");
      } else {
        setSaasSubTab("invoices");
      }
      if (resolvedUrlTab === "finalize") {
        setShowBatchFinalizeModal(true);
      }
      if (resolvedUrlTab === "localmate") {
        setShowLocalMateModal(true);
      }
    }
  }

  const handleTabChange = (tab: BillingTabParam) => {
    if (tab === "deposits") {
      setTopView("deposits");
    } else {
      setTopView("saas");
      if (tab === "contracts") {
        setSaasSubTab("contracts");
      } else {
        setSaasSubTab("invoices");
      }
      if (tab === "finalize") {
        setShowBatchFinalizeModal(true);
      }
      if (tab === "localmate") {
        setShowLocalMateModal(true);
      }
    }

    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (url.pathname.startsWith("/finance")) {
        const targetPath =
          tab === "invoices"
            ? "/finance/billing"
            : tab === "finalize"
              ? "/finance/finalize"
              : tab === "contracts"
                ? "/finance/contracts"
                : tab === "deposits"
                  ? "/admin/billing?tab=deposits"
                  : "/admin/billing?tab=localmate";
        window.history.replaceState(null, "", `${targetPath}${url.search}`);
      } else {
        if (tab === "deposits") {
          url.searchParams.set("tab", "deposits");
        } else if (tab === "contracts") {
          url.searchParams.set("tab", "contracts");
        } else {
          url.searchParams.set("tab", "invoices");
        }
        window.history.replaceState(null, "", `${url.pathname}${url.search}`);
      }
    }
  };

  useEffect(() => {
    const syncFromUrl = () => {
      const params = new URLSearchParams(window.location.search);
      const next = resolveTabParam(params.get("tab"), activeView);
      if (next === "deposits") {
        setTopView("deposits");
      } else {
        setTopView("saas");
        setSaasSubTab(next === "contracts" ? "contracts" : "invoices");
        if (next === "finalize") setShowBatchFinalizeModal(true);
        if (next === "localmate") setShowLocalMateModal(true);
      }
    };
    window.addEventListener("popstate", syncFromUrl);
    return () => window.removeEventListener("popstate", syncFromUrl);
  }, [activeView]);

  // Pagination
  const [invoicePage, setInvoicePage] = useState(1);
  const [finalizePage, setFinalizePage] = useState(1);
  const [contractPage, setContractPage] = useState(1);

  // Invoices Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "UNPAID" | "OVERDUE" | "PAID">("ALL");
  const [monthFilter, setMonthFilter] = useState<string>("ALL");

  // Multi-select Batch Settlement State
  const [selectedPeriodIds, setSelectedPeriodIds] = useState<Record<string, boolean>>({});
  const [batchSettlementMethod, setBatchSettlementMethod] = useState<"BANK_TRANSFER" | "CASH">(
    "BANK_TRANSFER",
  );
  const [isBatchSettling, setIsBatchSettling] = useState(false);

  // Batch Finalize Modal State
  const [finalizeMonth, setFinalizeMonth] = useState<string>(getMonthString());
  const [isBatchFinalizing, setIsBatchFinalizing] = useState(false);

  // LocalMate Platform Fee Configuration State
  const [localMateFeeDraft, setLocalMateFeeInput] = useState<number | null>(null);
  const [isSavingLocalMateFee, setIsSavingLocalMateFee] = useState(false);

  // Modal: Onboard Contract
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [submittingContract, setSubmittingContract] = useState(false);
  const [createForm, setCreateForm] = useState({
    hotelId: "",
    pricingModel: "FIXED" as "FIXED" | "PERCENTAGE",
    pricingValue: "10000",
    billingStartedAt: new Date().toISOString().substring(0, 10),
  });

  // Modal: Settlement (Single Period)
  const [showSettlementModal, setShowSettlementModal] = useState(false);
  const [selectedPeriod, setSelectedPeriod] = useState<Period | null>(null);
  const [settlementForm, setSettlementForm] = useState({
    amount: "",
    method: "BANK_TRANSFER",
  });
  const [settlementIdempotencyKey, setSettlementIdempotencyKey] = useState("");
  const [settlementError, setSettlementError] = useState<string | null>(null);

  // Modal: Revision (Edit pricing)
  const [showRevisionModal, setShowRevisionModal] = useState(false);
  const [revisionContract, setRevisionContract] = useState<Contract | null>(null);
  const [submittingRevision, setSubmittingRevision] = useState(false);
  const [revisionForm, setRevisionForm] = useState({
    pricingModel: "FIXED" as "FIXED" | "PERCENTAGE",
    pricingValue: "10000",
    effectiveFrom: new Date().toISOString().substring(0, 10),
  });

  // Modal: Debt Statement & Detail Period
  const [statementPeriodId, setStatementPeriodId] = useState<string | null>(null);
  const [selectedDetailId, setSelectedDetailId] = useState<string | null>(null);
  const [issuingNoticeId, setIssuingNoticeId] = useState<string | null>(null);

  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Clear batch selection whenever page or filters change
  const selectionScope = `${invoicePage}|${statusFilter}|${monthFilter}|${debouncedSearch}`;
  const [prevSelectionScope, setPrevSelectionScope] = useState(selectionScope);
  if (prevSelectionScope !== selectionScope) {
    setPrevSelectionScope(selectionScope);
    setSelectedPeriodIds({});
  }

  const isSaasView = topView === "saas";

  const summaryQuery = useQuery({
    ...billing.queries.summary.options(undefined as never),
    enabled: isSaasView,
  });

  const periodsQuery = useQuery({
    ...billing.queries.periods.options({
      page: invoicePage,
      search: debouncedSearch || undefined,
      ...(monthFilter === "ALL" ? {} : getMonthRange(monthFilter)),
      unpaidOnly: statusFilter === "UNPAID" || undefined,
      isOverdue: statusFilter === "OVERDUE" || undefined,
      paymentState: statusFilter === "PAID" ? "PAID" : undefined,
    }),
    enabled: isSaasView && saasSubTab === "invoices",
  });

  const contractListQuery = useQuery({
    ...billing.queries.contracts.options({ page: contractPage }),
    enabled: isSaasView && saasSubTab === "contracts",
  });

  const finalizeContractsQuery = useQuery({
    ...billing.queries.contracts.options({
      page: finalizePage,
      status: "ACTIVE",
      periodStart: `${finalizeMonth}-01`,
    }),
    enabled: isSaasView && showBatchFinalizeModal,
  });

  const localMatePricingQuery = useQuery({
    ...localMatePricing.options(undefined as never),
    enabled: isSaasView,
  });

  const periodDetailQuery = useQuery({
    ...billing.queries.period.options(selectedDetailId ?? ""),
    enabled: selectedDetailId !== null,
  });

  const hotelsQuery = useQuery({
    ...billing.queries.hotels.options(undefined as never),
    enabled: showCreateModal,
  });

  const contractHotelsQuery = useQuery({
    ...billing.queries.contractHotels.options(undefined as never),
    enabled: showCreateModal,
  });

  const summary = summaryQuery.data ?? null;
  const filteredPeriods = useMemo(() => periodsQuery.data?.items ?? [], [periodsQuery.data?.items]);
  const contracts = contractListQuery.data?.items ?? [];
  const finalizeContracts = finalizeContractsQuery.data?.items ?? [];
  const activeContractCount = summary?.activeContracts ?? 0;
  const selectedDetailPeriod = periodDetailQuery.data ?? null;
  const hotels = hotelsQuery.data?.items ?? [];
  const activeHotelIds = new Set((contractHotelsQuery.data ?? []).map(({ hotelId }) => hotelId));

  const localMateFeeRate = Number(localMatePricingQuery.data?.localMatePlatformFeeRate ?? 15);
  const localMateFeeInput = localMateFeeDraft ?? localMateFeeRate;

  const activeTableQuery = saasSubTab === "invoices" ? periodsQuery : contractListQuery;
  const listError = isSaasView && activeTableQuery.isError;
  const loadError =
    isSaasView && (summaryQuery.isError || listError)
      ? "Không tải được dữ liệu tài chính VietSage. Vui lòng thử lại."
      : null;

  const unpaidPeriodsOnPage = useMemo(
    () => filteredPeriods.filter((p) => p.paymentState !== "PAID"),
    [filteredPeriods],
  );

  const selectedUnpaidPeriods = useMemo(
    () => unpaidPeriodsOnPage.filter((p) => Boolean(selectedPeriodIds[p.id])),
    [unpaidPeriodsOnPage, selectedPeriodIds],
  );

  const selectedTotalOutstanding = useMemo(
    () =>
      selectedUnpaidPeriods.reduce(
        (sum, p) => sum + Number(p.outstandingAmount ?? p.total ?? 0),
        0,
      ),
    [selectedUnpaidPeriods],
  );

  const allUnpaidSelected =
    unpaidPeriodsOnPage.length > 0 &&
    unpaidPeriodsOnPage.every((p) => Boolean(selectedPeriodIds[p.id]));

  const toggleSelectPeriod = (periodId: string) => {
    setSelectedPeriodIds((prev) => {
      const next = { ...prev };
      if (next[periodId]) {
        delete next[periodId];
      } else {
        next[periodId] = true;
      }
      return next;
    });
  };

  const toggleSelectAllUnpaid = () => {
    if (allUnpaidSelected) {
      setSelectedPeriodIds({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const p of unpaidPeriodsOnPage) {
      next[p.id] = true;
    }
    setSelectedPeriodIds(next);
  };

  async function refreshData() {
    await Promise.all([
      ...(isSaasView ? [summaryQuery.refetch(), activeTableQuery.refetch(), localMatePricingQuery.refetch()] : []),
      ...(showBatchFinalizeModal ? [finalizeContractsQuery.refetch()] : []),
      ...(selectedDetailId ? [periodDetailQuery.refetch()] : []),
      ...(showCreateModal ? [hotelsQuery.refetch(), contractHotelsQuery.refetch()] : []),
    ]);
  }

  // LocalMate Fee Save
  const handleSaveLocalMateFee = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (localMateFeeInput < 0 || localMateFeeInput > 100) {
      await showWarningAlert(
        "Tỷ lệ không hợp lệ",
        "Mức phí VietSage thu LocalMate phải từ 0% đến 100%.",
      );
      return;
    }

    setIsSavingLocalMateFee(true);
    try {
      const updated = await localMateAdminRepository.updatePricingConfig(localMateFeeInput);
      await localMatePricingQuery.refetch();
      setLocalMateFeeInput(null);
      setShowLocalMateModal(false);
      await showSuccessAlert(
        "Cập nhật thành công",
        `Đã lưu mức phí VietSage thu LocalMate là ${updated.localMatePlatformFeeRate}%.`,
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Không thể cập nhật biểu phí LocalMate.";
      await showErrorAlert("Lỗi", msg);
    } finally {
      setIsSavingLocalMateFee(false);
    }
  };

  // Single Period Settlement Handlers
  const openSettlementModal = (period: Period) => {
    if (typeof crypto === "undefined" || typeof crypto.randomUUID !== "function") {
      setSettlementError(
        "Môi trường trình duyệt không hỗ trợ crypto.randomUUID để khởi tạo mã idempotency an toàn.",
      );
      return;
    }

    const outstanding = period.outstandingAmount ?? period.total ?? 0;
    const key = `settle_${period.id}_${crypto.randomUUID()}`;

    setSelectedPeriod(period);
    setSettlementForm({
      amount: String(outstanding),
      method: "BANK_TRANSFER",
    });
    setSettlementIdempotencyKey(key);
    setSettlementError(null);
    setShowSettlementModal(true);
  };

  const closeSettlementModal = () => {
    setShowSettlementModal(false);
    setSelectedPeriod(null);
    setSettlementIdempotencyKey("");
    setSettlementError(null);
  };

  const handleRecordSettlement = async (e: FormEvent) => {
    e.preventDefault();
    setSettlementError(null);

    const numAmount = Number(settlementForm.amount);
    const maxAmount = selectedPeriod?.outstandingAmount ?? selectedPeriod?.total ?? 0;

    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      setSettlementError("Số tiền thanh toán phải là số hợp lệ lớn hơn 0");
      return;
    }

    if (numAmount > maxAmount) {
      setSettlementError(
        `Số tiền thanh toán không được vượt quá số tiền còn lại phải thanh toán (${maxAmount.toLocaleString("vi-VN")} VND)`,
      );
      return;
    }

    const confirmResult = await showConfirmDialog({
      title: "Xác nhận quyết toán",
      text: `Xác nhận ghi nhận thanh toán số tiền ${numAmount.toLocaleString("vi-VN")} VND cho kỳ hóa đơn này?`,
      confirmText: "Ghi nhận thanh toán",
      cancelText: "Hủy bỏ",
      icon: "warning",
    });
    if (!confirmResult.isConfirmed) return;

    try {
      await requestInternalApiEnvelope(
        `/api/admin/platform-billing/periods/${selectedPeriod?.id}/settlement`,
        {
          method: "POST",
          body: {
            amount: numAmount,
            method: settlementForm.method,
            idempotencyKey: settlementIdempotencyKey,
          },
        },
      );
      await showSuccessAlert("Thành công", "Đã ghi nhận thanh toán hóa đơn thành công");
      closeSettlementModal();
      void refreshData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Không thể ghi nhận thanh toán";
      setSettlementError(msg);
    }
  };

  // Batch Settlement Handler
  const handleBatchSettle = async () => {
    if (selectedUnpaidPeriods.length === 0) return;
    if (typeof crypto === "undefined" || typeof crypto.randomUUID !== "function") {
      await showErrorAlert(
        "Lỗi trình duyệt",
        "Môi trường trình duyệt không hỗ trợ crypto.randomUUID để khởi tạo mã idempotency an toàn.",
      );
      return;
    }

    const methodLabel =
      batchSettlementMethod === "CASH" ? "Tiền mặt" : "Chuyển khoản ngân hàng";
    const confirmResult = await showConfirmDialog({
      title: `Tất toán ${selectedUnpaidPeriods.length} kỳ hóa đơn?`,
      text: `Xác nhận ghi nhận thanh toán toàn bộ dư nợ ${selectedTotalOutstanding.toLocaleString("vi-VN")} VND cho ${selectedUnpaidPeriods.length} kỳ đã chọn (${methodLabel}).`,
      confirmText: "Tất toán tất cả",
      cancelText: "Hủy bỏ",
      icon: "warning",
    });
    if (!confirmResult.isConfirmed) return;

    setIsBatchSettling(true);
    let succeededCount = 0;
    const failedItems: string[] = [];
    const settledIds = new Set<string>();

    try {
      for (const period of selectedUnpaidPeriods) {
        const amount = Number(period.outstandingAmount ?? period.total ?? 0);
        if (amount <= 0) continue;
        const key = `settle_${period.id}_${crypto.randomUUID()}`;
        try {
          await requestInternalApiEnvelope(
            `/api/admin/platform-billing/periods/${period.id}/settlement`,
            {
              method: "POST",
              body: {
                amount,
                method: batchSettlementMethod,
                idempotencyKey: key,
              },
            },
          );
          succeededCount += 1;
          settledIds.add(period.id);
        } catch (err: unknown) {
          const hotelName = period.contract?.hotel?.name || "Khách sạn";
          const msg = err instanceof Error ? err.message : "Không thể ghi nhận thanh toán";
          failedItems.push(`${hotelName}: ${msg}`);
        }
      }

      if (settledIds.size > 0) {
        setSelectedPeriodIds((prev) => {
          const next = { ...prev };
          for (const id of settledIds) {
            delete next[id];
          }
          return next;
        });
      }

      await refreshData();

      if (failedItems.length === 0) {
        await showSuccessAlert(
          "Tất toán thành công",
          `Đã ghi nhận thanh toán cho toàn bộ ${succeededCount} kỳ hóa đơn đã chọn.`,
        );
      } else if (succeededCount > 0) {
        await showWarningAlert(
          "Tất toán một phần",
          `Thành công ${succeededCount}/${selectedUnpaidPeriods.length} kỳ. Lỗi: ${failedItems.slice(0, 3).join("; ")}`,
        );
      } else {
        await showErrorAlert(
          "Tất toán thất bại",
          failedItems.slice(0, 3).join("; ") ||
            "Không thể ghi nhận thanh toán cho các kỳ đã chọn.",
        );
      }
    } finally {
      setIsBatchSettling(false);
    }
  };

  // Manual Debt Notice Handler
  const handleIssueDebtNotice = async (periodId: string) => {
    const result = await showConfirmDialog({
      title: "Ghi nhận đã nhắc nợ?",
      text: "Bạn có chắc muốn ghi nhận đã nhắc nợ cho kỳ hóa đơn này?",
      icon: "question",
      confirmText: "Ghi nhận đã nhắc nợ",
      cancelText: "Hủy",
    });
    if (!result.isConfirmed) return;

    setIssuingNoticeId(periodId);
    try {
      await requestInternalApiEnvelope(
        `/api/admin/platform-billing/periods/${periodId}/debt-notice`,
        {
          method: "POST",
          body: { channel: "MANUAL", note: "Ghi nhận đã nhắc nợ thủ công" },
        },
      );
      await showSuccessAlert("Thành công", "Đã ghi nhận nhắc nợ thành công");
      void refreshData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Không thể ghi nhận nhắc nợ";
      await showErrorAlert("Lỗi", msg);
    } finally {
      setIssuingNoticeId(null);
    }
  };

  // Batch Finalize Handlers
  const handleBatchFinalize = async () => {
    const { periodStart, periodEnd } = getMonthRange(finalizeMonth);
    const [y, m] = finalizeMonth.split("-");

    const result = await showConfirmDialog({
      title: `Chốt kỳ Tháng ${m}/${y}?`,
      text: `Hệ thống sẽ chốt doanh thu và tạo hóa đơn cho tất cả ${activeContractCount} khách sạn đang hoạt động trong kỳ từ ${periodStart} đến ${periodEnd}.`,
      icon: "question",
      confirmText: "Xác nhận chốt kỳ",
      cancelText: "Hủy",
    });
    if (!result.isConfirmed) return;

    setIsBatchFinalizing(true);
    try {
      const res = await requestInternalApiEnvelope<{
        finalizedCount: number;
        results?: Array<{ hotelName: string; total: number }>;
      }>("/api/admin/platform-billing/batch-finalize", {
        method: "POST",
        body: { periodStart, periodEnd },
      });

      const count = res.data?.finalizedCount ?? 0;
      await showSuccessAlert(
        "Chốt kỳ thành công",
        `Đã chốt hóa đơn kỳ Tháng ${m}/${y} cho ${count} khách sạn đối tác.`,
      );
      setShowBatchFinalizeModal(false);
      setSaasSubTab("invoices");
      void refreshData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Không thể chốt kỳ hóa đơn hàng loạt";
      await showErrorAlert("Lỗi", msg);
    } finally {
      setIsBatchFinalizing(false);
    }
  };

  const handleQuickFinalizeHotel = async (contractId: string, hotelName: string) => {
    const { periodStart, periodEnd } = getMonthRange(finalizeMonth);
    const [y, m] = finalizeMonth.split("-");

    const confirmResult = await showConfirmDialog({
      title: `Chốt kỳ Tháng ${m}/${y}?`,
      text: `Hệ thống sẽ chốt doanh thu và tạo hóa đơn cho khách sạn "${hotelName}" trong kỳ từ ${periodStart} đến ${periodEnd}.`,
      confirmText: "Xác nhận chốt kỳ",
      cancelText: "Hủy bỏ",
      icon: "warning",
    });
    if (!confirmResult.isConfirmed) return;

    try {
      await requestInternalApiEnvelope(
        `/api/admin/platform-billing/contracts/${contractId}/finalize`,
        {
          method: "POST",
          body: { periodStart, periodEnd },
        },
      );
      await showSuccessAlert(
        "Chốt kỳ thành công",
        `Đã chốt hóa đơn Tháng ${m}/${y} cho khách sạn ${hotelName}.`,
      );
      void refreshData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Không thể chốt hóa đơn";
      await showErrorAlert("Lỗi", msg);
    }
  };

  // Onboard Contract Handler
  const handleCreateContract = async (e: FormEvent) => {
    e.preventDefault();
    if (!createForm.hotelId) {
      await showErrorAlert("Lỗi", "Vui lòng chọn khách sạn áp dụng hợp đồng");
      return;
    }

    if (activeHotelIds.has(createForm.hotelId)) {
      await showWarningAlert(
        "Khách sạn đã có hợp đồng",
        "Khách sạn này đã có hợp đồng tính phí đang hoạt động. Vui lòng chọn khách sạn khác hoặc cập nhật biểu phí.",
      );
      return;
    }

    const numValue = Number(createForm.pricingValue);
    if (!Number.isFinite(numValue) || numValue <= 0) {
      await showErrorAlert("Lỗi", "Mức phí/tỷ lệ phí phải là số hợp lệ lớn hơn 0");
      return;
    }

    if (createForm.pricingModel === "PERCENTAGE" && numValue > 100) {
      await showErrorAlert("Lỗi", "Tỷ lệ phí phần trăm không được vượt quá 100%");
      return;
    }

    const confirmResult = await showConfirmDialog({
      title: "Xác nhận tạo hợp đồng",
      text: "Bạn có chắc chắn muốn khởi tạo hợp đồng tính phí SaaS cho khách sạn này?",
      confirmText: "Tạo hợp đồng",
      cancelText: "Hủy bỏ",
      icon: "question",
    });
    if (!confirmResult.isConfirmed) return;

    setSubmittingContract(true);
    try {
      await requestInternalApiEnvelope("/api/admin/platform-billing/contracts", {
        method: "POST",
        body: {
          hotelId: createForm.hotelId,
          pricingModel: createForm.pricingModel,
          pricingValue: numValue,
          billingStartedAt: createForm.billingStartedAt,
        },
      });
      await showSuccessAlert(
        "Khởi tạo thành công",
        "Đã hoàn tất onboard hợp đồng tính phí VietSage SaaS cho khách sạn.",
      );
      setShowCreateModal(false);
      setCreateForm({
        hotelId: "",
        pricingModel: "FIXED",
        pricingValue: "10000",
        billingStartedAt: new Date().toISOString().substring(0, 10),
      });
      void refreshData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Không thể tạo hợp đồng";
      await showErrorAlert("Lỗi", msg);
    } finally {
      setSubmittingContract(false);
    }
  };

  // Price Revision Handler
  const handleAddRevision = async (e: FormEvent) => {
    e.preventDefault();
    if (!revisionContract) return;

    const numValue = Number(revisionForm.pricingValue);
    if (!Number.isFinite(numValue) || numValue <= 0) {
      await showErrorAlert("Lỗi", "Mức phí phải là số hợp lệ lớn hơn 0");
      return;
    }

    const confirmResult = await showConfirmDialog({
      title: "Xác nhận cập nhật biểu phí",
      text: "Bạn có chắc chắn muốn thêm kỳ điều chỉnh biểu phí mới cho hợp đồng này?",
      confirmText: "Cập nhật biểu phí",
      cancelText: "Hủy bỏ",
      icon: "question",
    });
    if (!confirmResult.isConfirmed) return;

    setSubmittingRevision(true);
    try {
      await requestInternalApiEnvelope(
        `/api/admin/platform-billing/contracts/${revisionContract.id}/revisions`,
        {
          method: "POST",
          body: {
            effectiveFrom: revisionForm.effectiveFrom,
            pricingModel: revisionForm.pricingModel,
            pricingValue: numValue,
          },
        },
      );
      await showSuccessAlert("Thành công", "Đã cập nhật biểu phí hợp đồng thành công");
      setShowRevisionModal(false);
      void refreshData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Không thể cập nhật biểu phí";
      await showErrorAlert("Lỗi", msg);
    } finally {
      setSubmittingRevision(false);
    }
  };

  const handleToggleContractStatus = async (contract: Contract) => {
    const nextStatus = contract.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    const actionText = nextStatus === "ACTIVE" ? "Kích hoạt lại" : "Tạm dừng";

    const result = await showConfirmDialog({
      title: `${actionText} hợp đồng?`,
      text: `Bạn có chắc muốn ${actionText.toLowerCase()} hợp đồng tính phí của ${contract.hotel?.name}?`,
      icon: "warning",
      confirmText: actionText,
      cancelText: "Hủy",
    });
    if (!result.isConfirmed) return;

    try {
      await requestInternalApiEnvelope(
        `/api/admin/platform-billing/contracts/${contract.id}/status`,
        {
          method: "PATCH",
          body: { status: nextStatus },
        },
      );
      await showSuccessAlert("Thành công", `Đã ${actionText.toLowerCase()} hợp đồng.`);
      void refreshData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Không thể đổi trạng thái hợp đồng";
      await showErrorAlert("Lỗi", msg);
    }
  };

  return (
    <div className="w-full space-y-5 px-4 py-6 sm:px-6 lg:px-8">
      {/* Mobile-only 2-view switcher (desktop navigation lives in workspace sidebar) */}
      <nav
        aria-label="Chuyển mục tài chính"
        className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-100/80 p-1 md:hidden dark:border-slate-800 dark:bg-slate-900"
      >
        <button
          type="button"
          onClick={() => handleTabChange("deposits")}
          className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-bold transition whitespace-nowrap cursor-pointer ${
            topView === "deposits"
              ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
          }`}
        >
          <VsIcon name="account_balance" className="text-base" />
          <span>Đối soát đặt phòng</span>
        </button>
        <button
          type="button"
          onClick={() => handleTabChange("invoices")}
          className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-bold transition whitespace-nowrap cursor-pointer ${
            topView === "saas"
              ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
          }`}
        >
          <VsIcon name="receipt_long" className="text-base" />
          <span>Phí SaaS &amp; Công nợ</span>
        </button>
      </nav>

      {/* ========================================================================= */}
      {/* VIEW 1: THU HỘ BOOKING SEPAY (CLEAN — NO SAAS KPI / ONBOARD CHROME)       */}
      {/* ========================================================================= */}
      {topView === "deposits" && <AdminBookingDepositsTab />}

      {/* ========================================================================= */}
      {/* VIEW 2: PHÍ SAAS & CÔNG NỢ (LEAN FLAT RECONCILIATION WORKSPACE)           */}
      {/* ========================================================================= */}
      {topView === "saas" && (
        <>
          {/* Compact Header Bar + 3-KPI Strip */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-1">
                <h1 className="text-xl font-bold text-slate-900 dark:text-white text-balance">
                  Phí SaaS &amp; Công nợ
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400 text-pretty">
                  Quản lý kỳ cước SaaS khách sạn, đối soát tất toán hàng loạt và cấu hình biểu phí nền tảng.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowBatchFinalizeModal(true)}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 text-sm font-bold text-white shadow-xs hover:bg-indigo-500 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <VsIcon name="bolt" className="text-base" />
                  <span>Chốt kỳ tháng</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowCreateModal(true)}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-sm font-bold text-white shadow-xs hover:bg-emerald-500 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <VsIcon name="add_circle" className="text-base" />
                  <span>Onboard hợp đồng</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowLocalMateModal(true)}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <VsIcon name="handshake" className="text-base text-teal-600 dark:text-teal-400" />
                  <span>Biểu phí LocalMate ({localMateFeeRate}%)</span>
                </button>
              </div>
            </div>

            {/* 3 Clean Clickable KPI Cards */}
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => {
                  setSaasSubTab("invoices");
                  setInvoicePage(1);
                  setStatusFilter("UNPAID");
                }}
                className={`rounded-xl border p-3.5 text-left transition-all cursor-pointer ${
                  saasSubTab === "invoices" && statusFilter === "UNPAID"
                    ? "border-amber-400 bg-amber-50/80 ring-2 ring-amber-500/20 dark:border-amber-600 dark:bg-amber-950/30"
                    : "border-amber-200/80 bg-amber-50/40 hover:border-amber-300 dark:border-amber-900/50 dark:bg-amber-950/20"
                }`}
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                  Công nợ còn lại
                </p>
                <p className="mt-1 text-lg font-extrabold tabular-nums text-amber-700 dark:text-amber-400">
                  {Number(summary?.outstandingAmount ?? 0).toLocaleString("vi-VN")} ₫
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 text-pretty">
                  Phí đã chốt:{" "}
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {Number(summary?.finalizedAmount ?? 0).toLocaleString("vi-VN")} đ
                  </span>
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSaasSubTab("invoices");
                  setInvoicePage(1);
                  setStatusFilter("OVERDUE");
                }}
                className={`rounded-xl border p-3.5 text-left transition-all cursor-pointer ${
                  saasSubTab === "invoices" && statusFilter === "OVERDUE"
                    ? "border-red-400 bg-red-50/80 ring-2 ring-red-500/20 dark:border-red-600 dark:bg-red-950/30"
                    : "border-red-200/80 bg-red-50/40 hover:border-red-300 dark:border-red-900/50 dark:bg-red-950/20"
                }`}
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-red-800 dark:text-red-300">
                  Quá hạn thu hồi
                </p>
                <p className="mt-1 text-lg font-extrabold tabular-nums text-red-700 dark:text-red-400">
                  {Number(summary?.overdueAmount ?? 0).toLocaleString("vi-VN")} ₫
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 text-pretty">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {summary?.overduePeriodCount ?? 0} kỳ
                  </span>{" "}
                  cần ưu tiên
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSaasSubTab("invoices");
                  setInvoicePage(1);
                  setStatusFilter("PAID");
                }}
                className={`rounded-xl border p-3.5 text-left transition-all cursor-pointer ${
                  saasSubTab === "invoices" && statusFilter === "PAID"
                    ? "border-emerald-400 bg-emerald-50/80 ring-2 ring-emerald-500/20 dark:border-emerald-600 dark:bg-emerald-950/30"
                    : "border-emerald-200/80 bg-emerald-50/40 hover:border-emerald-300 dark:border-emerald-900/50 dark:bg-emerald-950/20"
                }`}
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                  Đã thu
                </p>
                <p className="mt-1 text-lg font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {Number(summary?.collectedAmount ?? 0).toLocaleString("vi-VN")} ₫
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 text-pretty">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {summary?.activeContracts ?? 0} hợp đồng
                  </span>{" "}
                  hoạt động
                </p>
              </button>
            </div>
          </section>

          {loadError && (
            <div
              role="alert"
              className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-pretty">{loadError}</span>
                <button
                  type="button"
                  onClick={() => void refreshData()}
                  className="min-h-10 rounded-xl bg-red-700 px-4 text-sm font-bold text-white whitespace-nowrap cursor-pointer"
                >
                  Thử lại
                </button>
              </div>
            </div>
          )}

          {/* 2 Crisp Inner Sub-tabs + Refresh */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => handleTabChange("invoices")}
                className={`min-h-10 rounded-lg px-4 text-sm font-bold transition whitespace-nowrap cursor-pointer ${
                  saasSubTab === "invoices"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
                }`}
              >
                Kỳ hóa đơn &amp; Tất toán
              </button>
              <button
                type="button"
                onClick={() => handleTabChange("contracts")}
                className={`min-h-10 rounded-lg px-4 text-sm font-bold transition whitespace-nowrap cursor-pointer ${
                  saasSubTab === "contracts"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
                }`}
              >
                Hợp đồng khách sạn
              </button>
            </div>

            <button
              type="button"
              onClick={() => void refreshData()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap cursor-pointer"
            >
              <VsIcon name="refresh" className="text-base" />
              <span>Làm mới</span>
            </button>
          </div>

          {/* ======================================================================= */}
          {/* SUB-TAB 1: KỲ HÓA ĐƠN & TẤT TOÁN (MULTI-SELECT BATCH SETTLEMENT)       */}
          {/* ======================================================================= */}
          {saasSubTab === "invoices" && (
            <div className="space-y-4">
              {/* Filter Toolbar */}
              <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900 lg:flex-row lg:items-center lg:justify-between">
                <div className="relative flex-1 max-w-md">
                  <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                    <VsIcon name="search" className="text-lg" />
                  </span>
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setInvoicePage(1);
                      setSearchQuery(e.target.value);
                    }}
                    placeholder="Tìm khách sạn theo tên hoặc mã..."
                    className="min-h-10 w-full rounded-xl border border-slate-300 pl-9 pr-8 text-sm font-medium text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setInvoicePage(1);
                        setSearchQuery("");
                      }}
                      aria-label="Xóa từ khóa tìm kiếm"
                      className="absolute inset-y-0 right-0 flex items-center pr-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <VsIcon name="cancel" className="text-base" />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { key: "ALL", label: "Tất cả" },
                      { key: "UNPAID", label: "Chưa thanh toán" },
                      { key: "OVERDUE", label: "Quá hạn" },
                      { key: "PAID", label: "Đã thu" },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        setInvoicePage(1);
                        setStatusFilter(item.key);
                      }}
                      className={`min-h-10 rounded-xl px-3 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                        statusFilter === item.key
                          ? item.key === "UNPAID"
                            ? "bg-amber-600 text-white"
                            : item.key === "OVERDUE"
                              ? "bg-red-600 text-white"
                              : item.key === "PAID"
                                ? "bg-emerald-600 text-white"
                                : "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}

                  <input
                    type="month"
                    aria-label="Lọc theo kỳ cước"
                    value={monthFilter === "ALL" ? "" : monthFilter}
                    onChange={(e) => {
                      setInvoicePage(1);
                      setMonthFilter(e.target.value || "ALL");
                    }}
                    className="min-h-10 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  />
                </div>
              </div>

              {/* Inline Batch Settlement Action Bar */}
              {selectedUnpaidPeriods.length > 0 && (
                <div className="flex flex-col gap-3 rounded-2xl border border-emerald-300 bg-emerald-50/90 px-4 py-3 shadow-xs dark:border-emerald-800 dark:bg-emerald-950/40 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-emerald-950 dark:text-emerald-100">
                    <span className="inline-flex items-center rounded-full bg-emerald-600 px-2.5 py-0.5 text-xs font-bold text-white whitespace-nowrap">
                      Đã chọn {selectedUnpaidPeriods.length} kỳ
                    </span>
                    <span className="tabular-nums">
                      Tổng {selectedTotalOutstanding.toLocaleString("vi-VN")} đ
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedPeriodIds({})}
                      className="text-xs font-semibold text-emerald-700 underline hover:text-emerald-900 dark:text-emerald-300 whitespace-nowrap cursor-pointer"
                    >
                      Bỏ chọn
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Phương thức tất toán hàng loạt"
                      value={batchSettlementMethod}
                      onChange={(e) =>
                        setBatchSettlementMethod(e.target.value as "BANK_TRANSFER" | "CASH")
                      }
                      className="min-h-10 rounded-xl border border-emerald-300 bg-white px-3 text-xs font-bold text-slate-800 dark:border-emerald-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="BANK_TRANSFER">Chuyển khoản ngân hàng</option>
                      <option value="CASH">Tiền mặt</option>
                    </select>

                    <button
                      type="button"
                      disabled={isBatchSettling}
                      onClick={() => void handleBatchSettle()}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white shadow-xs hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      <VsIcon
                        name={isBatchSettling ? "progress_activity" : "payments"}
                        className={`text-base ${isBatchSettling ? "animate-spin" : ""}`}
                      />
                      <span>
                        {isBatchSettling ? "Đang tất toán..." : "Tất toán tất cả đã chọn"}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {/* Lean Periods Table */}
              {periodsQuery.isPending ? (
                <div className="rounded-2xl border border-slate-200/80 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                  Đang tải danh sách kỳ hóa đơn &amp; công nợ...
                </div>
              ) : listError ? null : filteredPeriods.length === 0 && invoicePage === 1 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
                  <VsIcon name="search_off" className="mx-auto text-3xl text-slate-400" />
                  <h3 className="mt-2 text-base font-bold text-slate-900 dark:text-white text-balance">
                    Không tìm thấy kỳ hóa đơn nào
                  </h3>
                  <p className="mt-1 text-sm text-slate-500 text-pretty">
                    {searchQuery || statusFilter !== "ALL" || monthFilter !== "ALL"
                      ? "Thử thay đổi bộ lọc hoặc từ khóa tìm kiếm để xem các kỳ khác."
                      : "Chưa có kỳ hóa đơn nào được chốt trên hệ thống."}
                  </p>
                  {(searchQuery || statusFilter !== "ALL" || monthFilter !== "ALL") && (
                    <button
                      type="button"
                      onClick={() => {
                        setInvoicePage(1);
                        setSearchQuery("");
                        setStatusFilter("ALL");
                        setMonthFilter("ALL");
                      }}
                      className="mt-3 inline-flex min-h-10 items-center rounded-xl border border-slate-300 px-4 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 whitespace-nowrap cursor-pointer"
                    >
                      Xóa bộ lọc
                    </button>
                  )}
                </div>
              ) : (
                <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-bold uppercase tracking-wide text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                        <tr>
                          <th className="w-10 px-3.5 py-3 text-center">
                            <input
                              type="checkbox"
                              aria-label="Chọn tất cả kỳ chưa thanh toán"
                              checked={allUnpaidSelected}
                              disabled={unpaidPeriodsOnPage.length === 0}
                              onChange={toggleSelectAllUnpaid}
                              className="h-4 w-4 rounded border-slate-300 accent-emerald-600 cursor-pointer disabled:opacity-40"
                            />
                          </th>
                          <th className="px-3.5 py-3 whitespace-nowrap">Khách sạn</th>
                          <th className="px-3.5 py-3 whitespace-nowrap">Kỳ cước</th>
                          <th className="px-3.5 py-3 text-center whitespace-nowrap">Trạng thái</th>
                          <th className="px-3.5 py-3 text-right whitespace-nowrap">Tổng tiền</th>
                          <th className="px-3.5 py-3 text-right whitespace-nowrap">Còn nợ</th>
                          <th className="px-3.5 py-3 text-right whitespace-nowrap">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredPeriods.map((p) => {
                          const isFullyPaid = p.paymentState === "PAID";
                          const hotelName = p.contract?.hotel?.name || "Khách sạn";
                          const outstanding = p.outstandingAmount ?? p.total ?? 0;
                          const isChecked = Boolean(selectedPeriodIds[p.id]);

                          return (
                            <tr
                              key={p.id}
                              onClick={() => setSelectedDetailId(p.id)}
                              className={`cursor-pointer transition-colors ${
                                isChecked
                                  ? "bg-emerald-50/60 dark:bg-emerald-950/20"
                                  : "hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                              }`}
                            >
                              <td
                                className="w-10 px-3.5 py-3 text-center"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {!isFullyPaid ? (
                                  <input
                                    type="checkbox"
                                    aria-label={`Chọn kỳ cước của ${hotelName}`}
                                    checked={isChecked}
                                    onChange={() => toggleSelectPeriod(p.id)}
                                    className="h-4 w-4 rounded border-slate-300 accent-emerald-600 cursor-pointer"
                                  />
                                ) : (
                                  <span className="text-xs text-slate-300 dark:text-slate-700">—</span>
                                )}
                              </td>

                              <td className="px-3.5 py-3 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                                {hotelName}
                              </td>

                              <td className="px-3.5 py-3 font-mono text-xs font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                Kỳ T{new Date(p.periodStart).getMonth() + 1}/
                                {new Date(p.periodStart).getFullYear()}
                              </td>

                              <td className="px-3.5 py-3 text-center whitespace-nowrap">
                                <div className="inline-flex items-center justify-center gap-1.5 flex-nowrap">
                                  <span
                                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${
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
                                        ? "Thanh toán 1 phần"
                                        : "Chưa thanh toán"}
                                  </span>
                                  {p.isOverdue && (
                                    <span className="inline-flex items-center rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-800 dark:bg-red-950 dark:text-red-300 whitespace-nowrap">
                                      Quá hạn
                                    </span>
                                  )}
                                </div>
                              </td>

                              <td className="px-3.5 py-3 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                                {Number(p.total ?? 0).toLocaleString("vi-VN")} đ
                              </td>

                              <td className="px-3.5 py-3 text-right font-mono font-bold tabular-nums text-amber-700 dark:text-amber-400 whitespace-nowrap">
                                {Number(outstanding).toLocaleString("vi-VN")} đ
                              </td>

                              <td className="px-3.5 py-3 text-right whitespace-nowrap">
                                {!isFullyPaid ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openSettlementModal(p);
                                    }}
                                    className="inline-flex min-h-9 items-center gap-1 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white shadow-xs hover:bg-emerald-500 transition-colors whitespace-nowrap cursor-pointer"
                                  >
                                    <VsIcon name="payments" className="text-sm" />
                                    <span>Thanh toán</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedDetailId(p.id);
                                    }}
                                    className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 transition-colors whitespace-nowrap cursor-pointer"
                                  >
                                    <VsIcon name="visibility" className="text-sm" />
                                    <span>Chi tiết</span>
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <BillingPager
                    page={invoicePage}
                    total={periodsQuery.data?.total ?? 0}
                    setPage={setInvoicePage}
                  />
                </div>
              )}
            </div>
          )}

          {/* ======================================================================= */}
          {/* SUB-TAB 2: HỢP ĐỒNG KHÁCH SẠN (LEAN CONTRACTS TABLE)                   */}
          {/* ======================================================================= */}
          {saasSubTab === "contracts" && (
            <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
              {contractListQuery.isPending ? (
                <div className="p-10 text-center text-sm text-slate-500" role="status">
                  Đang tải danh sách hợp đồng khách sạn...
                </div>
              ) : listError ? null : contracts.length === 0 && contractPage === 1 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  Chưa có hợp đồng SaaS nào được khởi tạo.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-bold uppercase tracking-wide text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                      <tr>
                        <th className="px-4 py-3 whitespace-nowrap">Khách sạn</th>
                        <th className="px-4 py-3 whitespace-nowrap">Biểu phí SaaS</th>
                        <th className="px-4 py-3 text-center whitespace-nowrap">Ngày bắt đầu</th>
                        <th className="px-4 py-3 text-center whitespace-nowrap">Trạng thái</th>
                        <th className="px-4 py-3 text-center whitespace-nowrap">Số kỳ đã chốt</th>
                        <th className="px-4 py-3 text-right whitespace-nowrap">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {contracts.map((c) => {
                        const latestRev = c.revisions[0];
                        return (
                          <tr
                            key={c.id}
                            className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                          >
                            <td className="px-4 py-3.5 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                              {c.hotel?.name || c.hotelId}
                            </td>

                            <td className="px-4 py-3.5 whitespace-nowrap">
                              <span className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                {latestRev
                                  ? Number(latestRev.roomDayUnitPrice).toLocaleString("vi-VN")
                                  : 0}{" "}
                                {latestRev?.pricingModel === "PERCENTAGE"
                                  ? "% doanh thu"
                                  : "đ / lượt"}
                              </span>
                            </td>

                            <td className="px-4 py-3.5 text-center font-mono text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                              {new Date(c.billingStartedAt).toLocaleDateString("vi-VN")}
                            </td>

                            <td className="px-4 py-3.5 text-center whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${
                                  c.status === "ACTIVE"
                                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                                    : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                }`}
                              >
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${
                                    c.status === "ACTIVE" ? "bg-emerald-600" : "bg-slate-400"
                                  }`}
                                />
                                {c.status === "ACTIVE"
                                  ? "Đang hoạt động"
                                  : c.status === "SUSPENDED"
                                    ? "Tạm dừng"
                                    : c.status}
                              </span>
                            </td>

                            <td className="px-4 py-3.5 text-center font-bold tabular-nums text-slate-700 dark:text-slate-300">
                              {c.finalizedPeriodCount}
                            </td>

                            <td className="px-4 py-3.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRevisionContract(c);
                                    setRevisionForm({
                                      pricingModel: latestRev?.pricingModel || "FIXED",
                                      pricingValue: String(latestRev?.roomDayUnitPrice || 10000),
                                      effectiveFrom: new Date().toISOString().substring(0, 10),
                                    });
                                    setShowRevisionModal(true);
                                  }}
                                  className="min-h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 whitespace-nowrap cursor-pointer"
                                >
                                  Điều chỉnh giá
                                </button>

                                <button
                                  type="button"
                                  onClick={() => void handleToggleContractStatus(c)}
                                  className={`min-h-9 rounded-lg px-3 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                                    c.status === "ACTIVE"
                                      ? "border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-300"
                                      : "border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                                  }`}
                                >
                                  {c.status === "ACTIVE" ? "Tạm dừng" : "Kích hoạt"}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {!listError && (
                <BillingPager
                  page={contractPage}
                  total={contractListQuery.data?.total ?? 0}
                  setPage={setContractPage}
                />
              )}
            </div>
          )}
        </>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: CHỐT KỲ THÁNG (CENTERED HORIZONTAL MODAL max-w-4xl)              */}
      {/* ========================================================================= */}
      {showBatchFinalizeModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Chốt kỳ cước theo tháng"
        >
          <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200/80 bg-slate-50/70 px-6 py-4 dark:border-slate-800 dark:bg-slate-800/40 shrink-0">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white text-balance">
                  Chốt kỳ cước theo tháng
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 text-pretty">
                  Chọn tháng cần chốt sổ để tính phí check-in và phát hành kỳ hóa đơn cho các khách sạn đang hoạt động.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBatchFinalizeModal(false)}
                aria-label="Đóng hộp thoại chốt kỳ tháng"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 cursor-pointer"
              >
                <VsIcon name="close" className="text-xl" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-6 py-3.5 dark:border-slate-800 shrink-0">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="finalize-month-input"
                  className="text-xs font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap"
                >
                  Tháng chốt sổ:
                </label>
                <input
                  id="finalize-month-input"
                  type="month"
                  value={finalizeMonth}
                  onChange={(e) => {
                    if (e.target.value) {
                      setFinalizePage(1);
                      setFinalizeMonth(e.target.value);
                    }
                  }}
                  className="min-h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <button
                type="button"
                onClick={() => void handleBatchFinalize()}
                disabled={isBatchFinalizing || activeContractCount === 0}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-bold text-white shadow-xs hover:bg-indigo-500 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <VsIcon
                  name={isBatchFinalizing ? "progress_activity" : "bolt"}
                  className={`text-base ${isBatchFinalizing ? "animate-spin" : ""}`}
                />
                <span>
                  {isBatchFinalizing
                    ? "Đang chốt sổ..."
                    : `Chốt tất cả khách sạn (${activeContractCount})`}
                </span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto">
              {finalizeContractsQuery.isPending ? (
                <div className="p-8 text-center text-sm text-slate-500" role="status">
                  Đang tải danh sách hợp đồng hoạt động...
                </div>
              ) : finalizeContracts.length === 0 && finalizePage === 1 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  Không có hợp đồng nào đang hoạt động để chốt kỳ.
                </div>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase text-slate-600 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-300">
                    <tr>
                      <th className="px-6 py-3 whitespace-nowrap">Khách sạn</th>
                      <th className="px-4 py-3 whitespace-nowrap">Biểu phí SaaS</th>
                      <th className="px-4 py-3 whitespace-nowrap">Trạng thái kỳ ({finalizeMonth})</th>
                      <th className="px-6 py-3 text-right whitespace-nowrap">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {finalizeContracts.map((c) => {
                      const latestRev = c.revisions[0];
                      const existingPeriodId = c.selectedPeriodId;
                      return (
                        <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-6 py-3 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                            {c.hotel?.name}
                          </td>
                          <td className="px-4 py-3 text-xs font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {latestRev
                              ? Number(latestRev.roomDayUnitPrice).toLocaleString("vi-VN")
                              : 0}{" "}
                            {latestRev?.pricingModel === "PERCENTAGE" ? "%" : "VND / lượt"}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            {existingPeriodId ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 whitespace-nowrap">
                                Đã chốt hóa đơn
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-400 whitespace-nowrap">
                                Chưa chốt kỳ này
                              </span>
                            )}
                          </td>
                          <td className="px-6 py-3 text-right whitespace-nowrap">
                            {existingPeriodId ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setShowBatchFinalizeModal(false);
                                  setSelectedDetailId(existingPeriodId);
                                }}
                                className="min-h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 whitespace-nowrap cursor-pointer"
                              >
                                Xem hóa đơn
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleQuickFinalizeHotel(c.id, c.hotel?.name || "Khách sạn")
                                }
                                className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-indigo-600 px-3 text-xs font-bold text-white hover:bg-indigo-500 whitespace-nowrap cursor-pointer"
                              >
                                <VsIcon name="fact_check" className="text-sm" />
                                <span>Chốt kỳ ngay</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            <BillingPager
              page={finalizePage}
              total={finalizeContractsQuery.data?.total ?? 0}
              setPage={setFinalizePage}
            />
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: ONBOARD CONTRACT (CLEAN CENTERED MODAL max-w-xl, NO SIMULATOR)   */}
      {/* ========================================================================= */}
      {showCreateModal &&
        (() => {
          const availableHotels = hotels.filter((h) => !activeHotelIds.has(h.id));
          const activeHotels = hotels.filter((h) => activeHotelIds.has(h.id));
          const isSelectedActive = !!createForm.hotelId && activeHotelIds.has(createForm.hotelId);

          return (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
              role="dialog"
              aria-modal="true"
              aria-label="Onboard hợp đồng VietSage SaaS"
            >
              <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between border-b border-slate-200/80 bg-slate-50/70 px-6 py-4 dark:border-slate-800 dark:bg-slate-800/40 shrink-0">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white text-balance">
                      Onboard hợp đồng VietSage SaaS
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 text-pretty">
                      Thiết lập biểu phí nền tảng và ngày bắt đầu tính phí cho khách sạn đối tác.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    aria-label="Đóng biểu mẫu tạo hợp đồng"
                    className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <VsIcon name="close" className="text-xl" />
                  </button>
                </div>

                <form
                  onSubmit={handleCreateContract}
                  className="space-y-5 overflow-y-auto p-6"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="onboard-hotel-select"
                        className="text-sm font-bold text-slate-900 dark:text-slate-100"
                      >
                        Khách sạn áp dụng <span className="text-red-500">*</span>
                      </label>
                      <span className="text-xs text-slate-500">
                        {availableHotels.length} khả dụng / {hotels.length}
                      </span>
                    </div>

                    <select
                      id="onboard-hotel-select"
                      required
                      value={createForm.hotelId}
                      onChange={(e) => setCreateForm({ ...createForm, hotelId: e.target.value })}
                      className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    >
                      <option value="">-- Chọn khách sạn cần kích hoạt hợp đồng --</option>
                      {availableHotels.length > 0 && (
                        <optgroup label="Chưa có hợp đồng">
                          {availableHotels.map((h) => (
                            <option key={h.id} value={h.id}>
                              {h.name} {h.code ? `(${h.code})` : ""}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {activeHotels.length > 0 && (
                        <optgroup label="Đã có hợp đồng hoạt động">
                          {activeHotels.map((h) => (
                            <option key={h.id} value={h.id} disabled>
                              {h.name} {h.code ? `(${h.code})` : ""} — Đã có hợp đồng
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>

                    {isSelectedActive && (
                      <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200 text-pretty">
                        Khách sạn này đã có hợp đồng đang hoạt động. Vui lòng chọn khách sạn khác hoặc dùng chức năng Điều chỉnh giá.
                      </p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <span className="block text-sm font-bold text-slate-900 dark:text-slate-100">
                      Mô hình tính phí SaaS <span className="text-red-500">*</span>
                    </span>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() =>
                          setCreateForm({
                            ...createForm,
                            pricingModel: "FIXED",
                            pricingValue: "10000",
                          })
                        }
                        className={`rounded-xl border-2 p-3.5 text-left transition-colors cursor-pointer ${
                          createForm.pricingModel === "FIXED"
                            ? "border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/30"
                            : "border-slate-200 hover:border-slate-300 dark:border-slate-700"
                        }`}
                      >
                        <p className="text-sm font-bold text-slate-900 dark:text-white">
                          Phí cố định theo lượt
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 text-pretty">
                          Thu cố định theo mỗi lượt check-in.
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setCreateForm({
                            ...createForm,
                            pricingModel: "PERCENTAGE",
                            pricingValue: "2",
                          })
                        }
                        className={`rounded-xl border-2 p-3.5 text-left transition-colors cursor-pointer ${
                          createForm.pricingModel === "PERCENTAGE"
                            ? "border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/30"
                            : "border-slate-200 hover:border-slate-300 dark:border-slate-700"
                        }`}
                      >
                        <p className="text-sm font-bold text-slate-900 dark:text-white">
                          Tỷ lệ % doanh thu phòng
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 text-pretty">
                          Trích % theo doanh thu lưu trú.
                        </p>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label
                      htmlFor="onboard-unit-price"
                      className="block text-sm font-bold text-slate-900 dark:text-slate-100"
                    >
                      {createForm.pricingModel === "FIXED"
                        ? "Mức phí mỗi lượt nhận phòng (đ)"
                        : "Tỷ lệ phí trên doanh thu phòng (%)"}{" "}
                      <span className="text-red-500">*</span>
                    </label>

                    <div className="flex flex-wrap gap-1.5">
                      {(createForm.pricingModel === "FIXED"
                        ? [5000, 10000, 15000, 20000, 30000]
                        : [1, 1.5, 2, 3, 5]
                      ).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() =>
                            setCreateForm({ ...createForm, pricingValue: String(preset) })
                          }
                          className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                            createForm.pricingValue === String(preset)
                              ? "bg-emerald-600 text-white"
                              : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                          }`}
                        >
                          {createForm.pricingModel === "FIXED"
                            ? `${preset.toLocaleString("vi-VN")} đ`
                            : `${preset}%`}
                        </button>
                      ))}
                    </div>

                    <div className="relative">
                      <input
                        id="onboard-unit-price"
                        type="number"
                        required
                        min="0"
                        max={createForm.pricingModel === "PERCENTAGE" ? "100" : undefined}
                        step={createForm.pricingModel === "PERCENTAGE" ? "0.01" : "1"}
                        value={createForm.pricingValue}
                        onChange={(e) =>
                          setCreateForm({ ...createForm, pricingValue: e.target.value })
                        }
                        className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 pr-24 text-base font-bold text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      />
                      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-bold text-slate-500">
                        {createForm.pricingModel === "FIXED" ? "VND / lượt" : "% doanh thu"}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="onboard-start-date"
                      className="block text-sm font-bold text-slate-900 dark:text-slate-100"
                    >
                      Ngày bắt đầu tính phí <span className="text-red-500">*</span>
                    </label>
                    <ViDateInput
                      id="onboard-start-date"
                      ariaLabel="Ngày bắt đầu tính phí"
                      required
                      value={createForm.billingStartedAt}
                      onChange={(next) => setCreateForm({ ...createForm, billingStartedAt: next })}
                      className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2.5 border-t border-slate-200/80 pt-4 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setShowCreateModal(false)}
                      className="min-h-10 rounded-xl border border-slate-300 px-4 text-sm font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 whitespace-nowrap cursor-pointer"
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      disabled={submittingContract || isSelectedActive}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-5 text-sm font-bold text-white shadow-xs hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      <span>{submittingContract ? "Đang xử lý..." : "Khởi tạo hợp đồng"}</span>
                    </button>
                  </div>
                </form>
              </div>
            </div>
          );
        })()}

      {/* ========================================================================= */}
      {/* MODAL 3: BIỂU PHÍ LOCALMATE (COMPACT CENTERED MODAL max-w-md)             */}
      {/* ========================================================================= */}
      {showLocalMateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Cấu hình biểu phí LocalMate"
        >
          <div className="flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200/80 bg-slate-50/70 px-6 py-4 dark:border-slate-800 dark:bg-slate-800/40 shrink-0">
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white text-balance">
                  Biểu phí LocalMate
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 text-pretty">
                  Tỷ lệ hoa hồng nền tảng VietSage trích từ mỗi booking tour LocalMate.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setLocalMateFeeInput(null);
                  setShowLocalMateModal(false);
                }}
                aria-label="Đóng biểu phí LocalMate"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 cursor-pointer"
              >
                <VsIcon name="close" className="text-xl" />
              </button>
            </div>

            <form onSubmit={handleSaveLocalMateFee} className="space-y-5 overflow-y-auto p-6">
              <div className="space-y-2">
                <label
                  htmlFor="localmate-fee-input"
                  className="block text-sm font-bold text-slate-900 dark:text-white"
                >
                  Tỷ lệ VietSage thu (%)
                </label>

                <div className="relative">
                  <input
                    id="localmate-fee-input"
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    value={localMateFeeInput}
                    onChange={(e) =>
                      setLocalMateFeeInput(
                        Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                      )
                    }
                    className="min-h-11 w-full rounded-xl border border-slate-300 px-4 pr-10 text-base font-bold text-slate-900 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center font-bold text-slate-400">
                    %
                  </span>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  {[10, 15, 20, 25].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setLocalMateFeeInput(preset)}
                      className={`min-h-9 rounded-xl px-3 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                        localMateFeeInput === preset
                          ? "bg-teal-700 text-white"
                          : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      {preset}%
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <p className="text-pretty">
                  Hướng dẫn viên thực nhận:{" "}
                  <strong className="text-emerald-700 dark:text-emerald-400">
                    {100 - localMateFeeInput}%
                  </strong>{" "}
                  · Mức hiện tại:{" "}
                  <strong className="text-teal-700 dark:text-teal-400">{localMateFeeRate}%</strong>.
                  Áp dụng cho booking mới ngay sau khi lưu.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2.5 border-t border-slate-200/80 pt-4 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setLocalMateFeeInput(null);
                    setShowLocalMateModal(false);
                  }}
                  className="min-h-10 rounded-xl border border-slate-300 px-4 text-sm font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 whitespace-nowrap cursor-pointer"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  disabled={
                    isSavingLocalMateFee ||
                    !localMatePricingQuery.data ||
                    localMateFeeInput === localMateFeeRate
                  }
                  className="min-h-10 rounded-xl bg-teal-700 px-5 text-sm font-bold text-white shadow-xs hover:bg-teal-600 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {isSavingLocalMateFee ? "Đang lưu..." : "Lưu biểu phí"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 4: RECORD SETTLEMENT (PRESERVES IDEMPOTENCY KEY PER SESSION)        */}
      {/* ========================================================================= */}
      {showSettlementModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Ghi nhận thanh toán hóa đơn"
        >
          <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200/80 pb-4 dark:border-slate-800">
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white text-balance">
                  Ghi nhận thanh toán hóa đơn
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 text-pretty">
                  Dư nợ còn lại:{" "}
                  <strong className="font-bold text-amber-600">
                    {Number(
                      selectedPeriod?.outstandingAmount ?? selectedPeriod?.total ?? 0,
                    ).toLocaleString("vi-VN")}{" "}
                    VND
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={closeSettlementModal}
                aria-label="Đóng biểu mẫu ghi nhận thanh toán"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 cursor-pointer"
              >
                <VsIcon name="close" className="text-xl" />
              </button>
            </div>

            <form onSubmit={handleRecordSettlement} className="mt-5 space-y-4 overflow-y-auto">
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="settle-amount"
                    className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
                  >
                    Số tiền thanh toán (đ) <span className="text-red-500">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const maxAmount =
                        selectedPeriod?.outstandingAmount ?? selectedPeriod?.total ?? 0;
                      setSettlementForm({ ...settlementForm, amount: String(maxAmount) });
                    }}
                    className="text-xs font-bold text-emerald-600 hover:underline whitespace-nowrap cursor-pointer"
                  >
                    Trả hết dư nợ
                  </button>
                </div>
                <input
                  id="settle-amount"
                  type="number"
                  required
                  min="0"
                  value={settlementForm.amount}
                  onChange={(e) => {
                    setSettlementForm({
                      ...settlementForm,
                      amount: e.target.value,
                    });
                    if (settlementError) setSettlementError(null);
                  }}
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 text-base font-bold text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                {settlementError && (
                  <p className="mt-1.5 text-xs font-semibold text-red-600 dark:text-red-400 text-pretty">
                    {settlementError}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="settle-method"
                  className="mb-1.5 block text-sm font-semibold text-slate-800 dark:text-slate-200"
                >
                  Phương thức thanh toán <span className="text-red-500">*</span>
                </label>
                <select
                  id="settle-method"
                  value={settlementForm.method}
                  onChange={(e) =>
                    setSettlementForm({
                      ...settlementForm,
                      method: e.target.value,
                    })
                  }
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="BANK_TRANSFER">Chuyển khoản ngân hàng</option>
                  <option value="CASH">Tiền mặt</option>
                  <option value="CREDIT_CARD">Thẻ tín dụng</option>
                </select>
              </div>

              <div className="flex justify-end gap-2.5 border-t border-slate-200/80 pt-4 dark:border-slate-800">
                <button
                  type="button"
                  onClick={closeSettlementModal}
                  className="min-h-10 rounded-xl border border-slate-300 px-4 text-sm font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 whitespace-nowrap cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="min-h-10 rounded-xl bg-emerald-600 px-5 text-sm font-bold text-white shadow-xs hover:bg-emerald-500 whitespace-nowrap cursor-pointer"
                >
                  Ghi nhận thanh toán
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 5: EDIT PRICE REVISION                                              */}
      {/* ========================================================================= */}
      {showRevisionModal && revisionContract && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Điều chỉnh biểu phí hợp đồng"
        >
          <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200/80 pb-4 dark:border-slate-800">
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white text-balance">
                  Điều chỉnh biểu phí hợp đồng
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 text-pretty">
                  Khách sạn: <strong>{revisionContract.hotel?.name}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowRevisionModal(false)}
                aria-label="Đóng biểu mẫu điều chỉnh giá"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 cursor-pointer"
              >
                <VsIcon name="close" className="text-xl" />
              </button>
            </div>

            <form onSubmit={handleAddRevision} className="mt-5 space-y-4 overflow-y-auto">
              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Mô hình tính phí
                </label>
                <select
                  value={revisionForm.pricingModel}
                  onChange={(e) =>
                    setRevisionForm({
                      ...revisionForm,
                      pricingModel: e.target.value as "FIXED" | "PERCENTAGE",
                    })
                  }
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="FIXED">Cố định theo lượt nhận phòng</option>
                  <option value="PERCENTAGE">Tỷ lệ % doanh thu phòng</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-800 dark:text-slate-200">
                  {revisionForm.pricingModel === "FIXED"
                    ? "Mức phí mới (đ / lượt)"
                    : "Tỷ lệ phí mới (%)"}
                </label>
                <input
                  type="number"
                  required
                  min="0"
                  step={revisionForm.pricingModel === "PERCENTAGE" ? "0.01" : "1"}
                  value={revisionForm.pricingValue}
                  onChange={(e) =>
                    setRevisionForm({ ...revisionForm, pricingValue: e.target.value })
                  }
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 text-base font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Ngày có hiệu lực
                </label>
                <ViDateInput
                  ariaLabel="Ngày có hiệu lực"
                  required
                  value={revisionForm.effectiveFrom}
                  onChange={(next) => setRevisionForm({ ...revisionForm, effectiveFrom: next })}
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div className="flex justify-end gap-2.5 border-t border-slate-200/80 pt-4 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowRevisionModal(false)}
                  className="min-h-10 rounded-xl border border-slate-300 px-4 text-sm font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 whitespace-nowrap cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={submittingRevision}
                  className="min-h-10 rounded-xl bg-emerald-600 px-5 text-sm font-bold text-white shadow-xs hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {submittingRevision ? "Đang lưu..." : "Cập nhật biểu phí"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 6: DEBT STATEMENT MODAL                                             */}
      {/* ========================================================================= */}
      {statementPeriodId && (
        <DebtStatementModal
          key={statementPeriodId}
          periodId={statementPeriodId}
          isOpen={true}
          onClose={() => setStatementPeriodId(null)}
          apiPathPrefix="admin"
        />
      )}

      {/* ========================================================================= */}
      {/* MODAL 7: DETAIL PERIOD (CENTERED HORIZONTAL MODAL max-w-4xl)              */}
      {/* ========================================================================= */}
      {selectedDetailId && !selectedDetailPeriod && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Chi tiết kỳ cước"
            className="rounded-2xl bg-white p-5 text-slate-900 shadow-2xl dark:bg-slate-900 dark:text-white"
          >
            <p role="status" className="text-sm text-pretty">
              {periodDetailQuery.isError
                ? "Không tải được chi tiết kỳ cước."
                : "Đang tải chi tiết kỳ cước..."}
            </p>
            <button
              type="button"
              className="mt-3 min-h-10 rounded-xl border border-slate-300 px-4 text-xs font-bold whitespace-nowrap cursor-pointer"
              onClick={() => setSelectedDetailId(null)}
            >
              Đóng
            </button>
          </div>
        </div>
      )}

      {selectedDetailPeriod && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 sm:p-6 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Chi tiết kỳ cước"
        >
          <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200/80 bg-slate-50/70 px-6 py-4 dark:border-slate-800 dark:bg-slate-800/40 shrink-0">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white text-balance">
                    Chi tiết kỳ cước ·{" "}
                    {selectedDetailPeriod.contract?.hotel?.name || "Khách sạn đối tác"}
                  </h3>
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${
                      selectedDetailPeriod.paymentState === "PAID"
                        ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                        : selectedDetailPeriod.paymentState === "PARTIALLY_PAID"
                          ? "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300"
                          : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                    }`}
                  >
                    {selectedDetailPeriod.paymentState === "PAID"
                      ? "Đã thanh toán"
                      : selectedDetailPeriod.paymentState === "PARTIALLY_PAID"
                        ? "Thanh toán 1 phần"
                        : "Chưa thanh toán"}
                  </span>
                  {selectedDetailPeriod.isOverdue && (
                    <span className="inline-flex items-center rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-800 dark:bg-red-950 dark:text-red-300 whitespace-nowrap">
                      Quá hạn
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Kỳ T{new Date(selectedDetailPeriod.periodStart).getMonth() + 1}/
                  {new Date(selectedDetailPeriod.periodStart).getFullYear()} (
                  {new Date(selectedDetailPeriod.periodStart).toLocaleDateString("vi-VN")} →{" "}
                  {new Date(selectedDetailPeriod.periodEnd).toLocaleDateString("vi-VN")})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDetailId(null)}
                aria-label="Đóng chi tiết kỳ cước"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 cursor-pointer"
              >
                <VsIcon name="close" className="text-xl" />
              </button>
            </div>

            <div className="space-y-5 overflow-y-auto p-6">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-800/40">
                  <span className="block text-xs font-bold uppercase tracking-wide text-slate-500">
                    Tổng tiền kỳ cước
                  </span>
                  <span className="mt-1 block font-mono text-lg font-extrabold tabular-nums text-slate-900 dark:text-white">
                    {Number(selectedDetailPeriod.total ?? 0).toLocaleString("vi-VN")} đ
                  </span>
                </div>
                <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/20">
                  <span className="block text-xs font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                    Đã thanh toán
                  </span>
                  <span className="mt-1 block font-mono text-lg font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {Number(selectedDetailPeriod.settledAmount ?? 0).toLocaleString("vi-VN")} đ
                  </span>
                </div>
                <div className="rounded-xl border border-amber-300 bg-amber-50/50 p-4 dark:border-amber-700/60 dark:bg-amber-950/20">
                  <span className="block text-xs font-bold uppercase tracking-wide text-amber-900 dark:text-amber-300">
                    Còn nợ
                  </span>
                  <span className="mt-1 block font-mono text-lg font-extrabold tabular-nums text-amber-700 dark:text-amber-400">
                    {Number(
                      selectedDetailPeriod.outstandingAmount ?? selectedDetailPeriod.total ?? 0,
                    ).toLocaleString("vi-VN")}{" "}
                    đ
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <h4 className="border-b border-slate-100 pb-2 text-sm font-bold text-slate-900 dark:border-slate-800 dark:text-white text-balance">
                    Khách sạn &amp; Hợp đồng
                  </h4>
                  <dl className="space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-slate-500">Khách sạn:</dt>
                      <dd className="font-bold text-slate-900 dark:text-white">
                        {selectedDetailPeriod.contract?.hotel?.name || "Khách sạn đối tác"}
                      </dd>
                    </div>
                    {selectedDetailPeriod.contract?.hotel?.code && (
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-slate-500">Mã khách sạn:</dt>
                        <dd className="rounded bg-slate-100 px-2 py-0.5 font-mono font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {selectedDetailPeriod.contract.hotel.code}
                        </dd>
                      </div>
                    )}
                    {selectedDetailPeriod.contract?.revisions?.[0] && (
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-slate-500">Biểu phí áp dụng:</dt>
                        <dd className="font-semibold text-slate-800 dark:text-slate-200">
                          {selectedDetailPeriod.contract.revisions[0].pricingModel === "PERCENTAGE"
                            ? `${selectedDetailPeriod.contract.revisions[0].roomDayUnitPrice}% doanh thu phòng`
                            : `${selectedDetailPeriod.contract.revisions[0].roomDayUnitPrice.toLocaleString("vi-VN")} đ / lượt`}
                        </dd>
                      </div>
                    )}
                  </dl>
                </div>

                <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <h4 className="border-b border-slate-100 pb-2 text-sm font-bold text-slate-900 dark:border-slate-800 dark:text-white text-balance">
                    Kỳ cước &amp; Hạn nợ
                  </h4>
                  <dl className="space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-slate-500">Thời gian kỳ cước:</dt>
                      <dd className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {new Date(selectedDetailPeriod.periodStart).toLocaleDateString("vi-VN")} →{" "}
                        {new Date(selectedDetailPeriod.periodEnd).toLocaleDateString("vi-VN")}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-slate-500">Hạn thanh toán:</dt>
                      <dd
                        className={`font-semibold ${
                          selectedDetailPeriod.isOverdue
                            ? "font-bold text-red-600"
                            : "text-slate-800 dark:text-slate-200"
                        }`}
                      >
                        {selectedDetailPeriod.dueAt
                          ? new Date(selectedDetailPeriod.dueAt).toLocaleDateString("vi-VN")
                          : "Chưa đặt"}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-slate-500">Số lần đã nhắc nợ:</dt>
                      <dd className="font-bold text-slate-800 dark:text-slate-200">
                        {selectedDetailPeriod.debtNoticeCount ?? 0} lần
                      </dd>
                    </div>
                    {selectedDetailPeriod.debtNoticeSentAt && (
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-slate-500">Nhắc nợ gần nhất:</dt>
                        <dd className="text-slate-600 dark:text-slate-400">
                          {new Date(selectedDetailPeriod.debtNoticeSentAt).toLocaleDateString(
                            "vi-VN",
                          )}
                        </dd>
                      </div>
                    )}
                  </dl>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200/80 bg-slate-50/50 px-6 py-4 dark:border-slate-800 dark:bg-slate-800/30 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const p = selectedDetailPeriod;
                  setSelectedDetailId(null);
                  setStatementPeriodId(p.id);
                }}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 whitespace-nowrap cursor-pointer"
              >
                <VsIcon name="receipt" className="text-sm" />
                <span>Xem bảng đối soát</span>
              </button>

              {selectedDetailPeriod.paymentState !== "PAID" && (
                <button
                  type="button"
                  onClick={() => void handleIssueDebtNotice(selectedDetailPeriod.id)}
                  disabled={issuingNoticeId === selectedDetailPeriod.id}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-4 text-xs font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-300 whitespace-nowrap cursor-pointer"
                >
                  <VsIcon name="notifications" className="text-sm" />
                  <span>
                    {issuingNoticeId === selectedDetailPeriod.id
                      ? "Đang ghi..."
                      : "Ghi nhận đã nhắc nợ"}
                  </span>
                </button>
              )}

              {selectedDetailPeriod.paymentState !== "PAID" && (
                <button
                  type="button"
                  onClick={() => {
                    const p = selectedDetailPeriod;
                    setSelectedDetailId(null);
                    openSettlementModal(p);
                  }}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white shadow-xs hover:bg-emerald-500 whitespace-nowrap cursor-pointer"
                >
                  <VsIcon name="payments" className="text-sm" />
                  <span>Ghi nhận thanh toán</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setSelectedDetailId(null)}
                className="min-h-10 rounded-xl border border-slate-300 px-4 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 whitespace-nowrap cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
