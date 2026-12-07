"use client";

import { useEffect, useState } from "react";
import {
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
} from "@/libs/swal";
import { useHotelPartnerSettlements } from "../queries/use-hotel-partner-settlements";
import type { HotelPartnerSettlement as SettlementItem } from "../repositories/hotel-partner-settlements-repository";

import {
  CodeCell,
  DataTable,
  type DataTableColumnDef,
  MoneyCell,
  StatusBadge,
  TextCell,
} from "@/components/ui/data-table";
import { getCanonicalOrderItems } from "@/features/marketplace/utils/marketplace-unit";

function formatSettlementTotals(amounts: Iterable<readonly [string, number]>) {
  const totals = new Map<string, number>();
  for (const [currency, amount] of amounts) {
    totals.set(currency, (totals.get(currency) ?? 0) + amount);
  }
  return [...totals].map(([currency, amount]) => `${amount.toLocaleString("vi-VN")} ${currency}`).join(" · ") || "—";
}

export function HotelPartnerSettlementsTab({
  hotelId,
  canManage = true,
}: Readonly<{ hotelId: string; canManage?: boolean }>) {
  const [statusFilter, setStatusFilter] = useState<"ALL" | "UNSETTLED" | "SETTLED">("UNSETTLED");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const queries = useHotelPartnerSettlements(hotelId, {
    page, limit: pageSize, status: statusFilter === "ALL" ? undefined : statusFilter,
  });
  const settlements = queries.list.data?.items ?? [];
  const revenue = queries.revenue.isError ? null : (queries.revenue.data ?? null);
  const revenueLoading = queries.revenue.isFetching;
  const revenueError = queries.revenue.error?.message ?? null;
  const loading = queries.list.isPending;
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectionHotelId, setSelectionHotelId] = useState(hotelId);
  const [submitting, setSubmitting] = useState(false);

  if (selectionHotelId !== hotelId) {
    setSelectionHotelId(hotelId);
    setSelectedIds([]);
  }

  function changePage(next: number) {
    setSelectedIds([]);
    setPage(next);
  }

  const lastPage = Math.max(1, Math.ceil((queries.list.data?.total ?? 0) / pageSize));
  useEffect(() => {
    if (queries.list.data && page > lastPage) {
      queueMicrotask(() => {
        setSelectedIds([]);
        setPage(lastPage);
      });
    }
  }, [lastPage, page, queries.list.data]);

  const handleStatusFilterChange = (filter: "ALL" | "UNSETTLED" | "SETTLED") => {
    setStatusFilter(filter);
    changePage(1);
  };

  const byStatus = queries.list.data?.byStatus ?? [];
  const collected = formatSettlementTotals(
    (queries.list.data?.collected ?? []).map((item) => [item.currency, Number(item._sum.customerTotalAmount ?? 0)] as const),
  );
  const netPayable = formatSettlementTotals(
    byStatus.filter((item) => item.status !== "SETTLED").map((item) => [item.currency, Number(item._sum.netAmount ?? 0)] as const),
  );
  const countByStatus = (status?: string) => queries.list.data
    ? byStatus.reduce((count, item) => count + (!status || item.status === status ? item._count._all : 0), 0)
    : "—";
  const unsettledItems = settlements.filter((item) => item.status === "UNSETTLED");
  const displayedSettlements = settlements;

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id],
    );
  };

  const handleSelectAllUnsettled = () => {
    if (selectedIds.length === unsettledItems.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(unsettledItems.map((s) => s.id));
    }
  };

  const handleSettleSingle = async (item: SettlementItem) => {
    if (!canManage) return;
    const orderNum = item.order?.orderNumber ?? item.orderId;
    const netStr = Number(item.netAmount).toLocaleString("vi-VN");

    const confirm = await showConfirmDialog({
      icon: "question",
      title: "Xác nhận quyết toán đơn hàng?",
      text: `Quyết toán cho đơn hàng #${orderNum}, số tiền ${netStr} VND cho đối tác dịch vụ. Hành động này xác nhận Khách sạn đã chuyển tiền/thanh toán đầy đủ cho Đối tác.`,
      confirmText: "Xác nhận quyết toán",
      cancelText: "Quay lại",
    });

    if (!confirm.isConfirmed) return;

    setSubmitting(true);
    try {
      await queries.settle.mutateAsync(item.id);

      await showSuccessAlert(
        "Quyết toán thành công!",
        `Đã quyết toán thành công đơn hàng #${orderNum}.`,
      );

      setSelectedIds((prev) => prev.filter((id) => id !== item.id));
    } catch (err) {
      await showErrorAlert(
        "Thất bại",
        err instanceof Error ? err.message : "Quyết toán không thành công",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSettleBatch = async () => {
    if (!canManage || selectedIds.length === 0) return;
    const count = selectedIds.length;
    const selectedSettlements = settlements.filter((s) =>
      selectedIds.includes(s.id),
    );
    const totalBatchStr = formatSettlementTotals(
      selectedSettlements.map((item) => [item.currency, Number(item.netAmount ?? 0)] as const),
    );

    const confirm = await showConfirmDialog({
      icon: "warning",
      title: `Quyết toán ${count} đơn hàng chọn?`,
      text: `Tổng tiền thanh toán cho đối tác: ${totalBatchStr} (${count} giao dịch). Xác nhận khách sạn đã đối soát và chi trả toàn bộ số tiền này.`,
      confirmText: `Quyết toán ${count} đơn`,
      cancelText: "Quay lại",
    });

    if (!confirm.isConfirmed) return;

    setSubmitting(true);
    try {
      const res = await queries.settleBatch.mutateAsync(selectedIds);

      await showSuccessAlert(
        "Quyết toán hàng loạt thành công!",
        `Đã xử lý quyết toán cho ${res?.settledCount ?? count} đơn hàng chọn.`,
      );

      setSelectedIds([]);
    } catch (err) {
      await showErrorAlert(
        "Quyết toán thất bại",
        err instanceof Error
          ? err.message
          : "Không thể xử lý quyết toán hàng loạt",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const columns: DataTableColumnDef<SettlementItem>[] = [
    {
      id: "orderNumber",
      header: "Mã đơn hàng",
      type: "code",
      width: "w-32 min-w-[128px]",
      cell: (item) => (
        <CodeCell code={item.order?.orderNumber ?? item.orderId} />
      ),
    },
    {
      id: "service",
      header: "Dịch vụ & Đối tác",
      type: "text",
      width: "w-56 min-w-[190px]",
      cell: (item) => {
        const partnerName =
          item.order?.serviceTenant?.serviceProfile?.displayName;
        const canonicalItems = item.order ? getCanonicalOrderItems(item.order) : [];
        const serviceTitle =
          canonicalItems.length > 1
            ? `${canonicalItems[0].serviceName} (+${canonicalItems.length - 1} mục khác)`
            : (item.order?.serviceNameSnapshot ?? "Dịch vụ");
        return (
          <TextCell
            title={serviceTitle}
            subtext={partnerName ? `🤝 ${partnerName}` : undefined}
            truncate
          />
        );
      },
    },
    {
      id: "roomGuest",
      header: "Phòng & Khách hàng",
      type: "text",
      width: "w-44 min-w-[160px]",
      cell: (item) => {
        const roomNum = item.order?.stay?.room?.roomNumber;
        const guestName = item.order?.stay?.guestDisplayName;
        return (
          <div className="space-y-1 min-w-0 max-w-full">
            {roomNum ? (
              <span className="font-extrabold text-slate-900 bg-slate-100/90 px-2.5 py-0.5 rounded-md border border-slate-200/90 inline-block text-xs whitespace-nowrap">
                Phòng {roomNum}
              </span>
            ) : (
              <span className="font-medium text-slate-400 text-xs whitespace-nowrap">
                Phòng —
              </span>
            )}
            {guestName ? (
              <span title={guestName} className="block text-xs font-medium text-slate-600 truncate max-w-full">
                👤 {guestName}
              </span>
            ) : null}
          </div>
        );
      },
    },
    {
      id: "settlementAmount",
      header: "Giá trị quyết toán",
      type: "money",
      width: "w-40 min-w-[150px]",
      cell: (item) => <MoneyCell value={item.netAmount} highlight />,
    },
    {
      id: "status",
      header: "Trạng thái",
      type: "status",
      width: "w-40 min-w-[150px]",
      cell: (item) => <StatusBadge status={item.status} />,
    },
    ...(canManage
      ? [
          {
            id: "actions",
            header: "Thao tác",
            type: "actions",
            width: "w-32 min-w-[120px]",
            cell: (item: SettlementItem) => {
              const isSettled = item.status === "SETTLED";
              if (!isSettled) {
                return (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleSettleSingle(item)}
                    className="h-9 px-4 inline-flex items-center justify-center gap-1.5 text-xs font-extrabold text-white whitespace-nowrap shrink-0 rounded-xl bg-gradient-to-r from-emerald-600 to-emerald-700 hover:from-emerald-700 hover:to-emerald-800 shadow-xs hover:shadow-md hover:scale-[1.02] active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50"
                  >
                    Quyết toán
                  </button>
                );
              }
              return (
                <span className="text-xs font-semibold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200 inline-block whitespace-nowrap">
                  {item.settledAt
                    ? new Date(item.settledAt).toLocaleDateString("vi-VN")
                    : "Đã hoàn thành"}
                </span>
              );
            },
          } as DataTableColumnDef<SettlementItem>,
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      {/* Financial Metrics Header */}
      <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
        <div className="rounded-2xl border border-emerald-300 bg-emerald-50/50 p-6 shadow-xs space-y-2">
          <span className="text-xs font-bold text-emerald-800 uppercase tracking-wider">
            Doanh thu phí dịch vụ ngoài
          </span>
          <div className="text-3xl font-black text-emerald-900 tracking-tight">
            {revenueLoading ? (
              <span className="text-xl font-bold text-emerald-700 animate-pulse">
                Đang tải...
              </span>
            ) : revenueError ? (
              <span className="text-lg font-bold text-rose-600">
                Không thể tải
              </span>
            ) : revenue ? (
              <>
                {Number(revenue.grossAmount).toLocaleString("vi-VN")}{" "}
                <span className="text-base font-extrabold text-emerald-700">
                  VND
                </span>
              </>
            ) : (
              "—"
            )}
          </div>
          <p className="text-xs font-medium text-emerald-800/80">
            {revenueLoading
              ? "Đang tải dữ liệu doanh thu..."
              : revenueError
                ? revenueError
                : `Phần trăm khách sạn hưởng từ ${revenue?.orderCount ?? 0} đơn hoàn tất`}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs space-y-2 hover:shadow-md transition-all">
          <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
            Khách sạn đã thu hộ
          </span>
          <div className="text-3xl font-black text-slate-900 tracking-tight">
            {collected}
          </div>
          <p className="text-xs font-medium text-slate-500">
            Tổng tiền dịch vụ thu qua hóa đơn phòng
          </p>
        </div>

        <div className="rounded-2xl border border-amber-200/90 bg-amber-50/40 p-6 shadow-xs space-y-2 hover:shadow-md transition-all">
          <span className="text-xs font-bold text-amber-800 uppercase tracking-wider">
            Phải trả cho đối tác
          </span>
          <div className="text-3xl font-black text-amber-900 tracking-tight">
            {netPayable}
          </div>
          <p className="text-xs font-medium text-amber-800/80">
            Giá trị thực nhận của nhà cung cấp
          </p>
        </div>

        <div className="rounded-2xl border border-amber-300 bg-gradient-to-br from-amber-50 to-orange-50/70 p-6 shadow-xs space-y-2 hover:shadow-md transition-all">
          <span className="text-xs font-extrabold text-amber-900 uppercase tracking-wider flex items-center gap-1.5">
            <span>⌛</span> Chờ quyết toán
          </span>
          <div className="text-3xl font-black text-amber-900 tracking-tight">
            {countByStatus("UNSETTLED")}{" "}
            <span className="text-base font-semibold text-amber-800">đơn</span>
          </div>
          <p className="text-xs font-semibold text-amber-800/90">
            Cần đối soát & Chuyển khoản
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-300 bg-gradient-to-br from-emerald-50 to-teal-50/70 p-6 shadow-xs space-y-2 hover:shadow-md transition-all">
          <span className="text-xs font-semibold text-emerald-900 uppercase tracking-wider flex items-center gap-1.5">
            <span>✓</span> Đã quyết toán
          </span>
          <div className="text-3xl font-black text-emerald-900 tracking-tight">
            {countByStatus("SETTLED")}{" "}
            <span className="text-base font-extrabold text-emerald-800">
              đơn
            </span>
          </div>
          <p className="text-xs font-semibold text-emerald-800/90">
            Đã hoàn tất nghĩa vụ tài chính
          </p>
        </div>
      </div>

      {/* Filter Toolbar & Datatable */}
      <DataTable
        minWidth="650px"
        density="compact"
        title="Đối soát công nợ đối tác"
        columns={columns}
        data={displayedSettlements}
        getRowKey={(item) => item.id}
        loading={loading}
        error={queries.list.error}
        onRetry={() => void queries.list.refetch()}
        pagination={{
          page, pageSize, pageSizeOptions: [10, 20, 50],
          totalItems: queries.list.data?.total ?? 0,
          serverSide: true,
          onPageChange: changePage,
          onPageSizeChange: (size) => { setPageSize(size); changePage(1); },
        }}
        toolbar={
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => handleStatusFilterChange("UNSETTLED")}
                className={`h-11 px-5 text-sm font-extrabold rounded-xl transition-all duration-200 cursor-pointer flex items-center gap-2 ${
                  statusFilter === "UNSETTLED"
                    ? "bg-gradient-to-r from-amber-600 to-amber-700 text-white shadow-md shadow-amber-600/20 scale-[1.02]"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200 hover:scale-[1.01]"
                }`}
              >
                <span>⌛</span> Chờ quyết toán ({countByStatus("UNSETTLED")})
              </button>
              <button
                type="button"
                onClick={() => handleStatusFilterChange("SETTLED")}
                className={`h-11 px-5 text-sm font-extrabold rounded-xl transition-all duration-200 cursor-pointer flex items-center gap-2 ${
                  statusFilter === "SETTLED"
                    ? "bg-gradient-to-r from-emerald-600 to-emerald-700 text-white shadow-md shadow-emerald-600/20 scale-[1.02]"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200 hover:scale-[1.01]"
                }`}
              >
                <span>✓</span> Đã quyết toán ({countByStatus("SETTLED")})
              </button>
              <button
                type="button"
                onClick={() => handleStatusFilterChange("ALL")}
                className={`h-11 px-5 text-sm font-extrabold rounded-xl transition-all duration-200 cursor-pointer ${
                  statusFilter === "ALL"
                    ? "bg-blue-700 text-white shadow-md shadow-blue-700/20 scale-[1.02]"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200 hover:scale-[1.01]"
                }`}
              >
                Tất cả ({countByStatus()})
              </button>
            </div>
          </div>
        }
        selection={
          canManage && statusFilter === "UNSETTLED" && displayedSettlements.length > 0
            ? {
                selectedIds,
                onSelectAll: handleSelectAllUnsettled,
                onSelectRow: handleToggleSelect,
                isAllSelected:
                  selectedIds.length === displayedSettlements.length &&
                  displayedSettlements.length > 0,
                bulkActions: (
                  <button
                    type="button"
                    disabled={selectedIds.length === 0 || submitting}
                    onClick={() => void handleSettleBatch()}
                    className="h-9 px-4 inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 via-emerald-700 to-teal-700 text-xs font-extrabold text-white shadow-md hover:scale-[1.02] active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50"
                  >
                    ✓ Quyết toán ({selectedIds.length}) đơn chọn
                  </button>
                ),
              }
            : undefined
        }
        emptyState={{
          title: "Không có khoản quyết toán",
          description: "Không tìm thấy khoản quyết toán nào phù hợp với bộ lọc.",
        }}
      />
    </div>
  );
}
