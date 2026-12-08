"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { servicePortalResource } from "../resource";
import { toast } from "sonner";
import { SwalVietSage } from "@/libs/swal";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import {
  DataTable,
  type DataTableColumn,
  type DataTableSortDirection,
} from "@/components/ui/data-table";
import {
  calculateOrderFinancials,
  getPartnerAuthorizedOrderItems,
  getServicePricingUnit,
  isTerminalOrderStatus,
} from "@/features/marketplace/utils/marketplace-unit";
import { useServicePortal } from "../use-service-portal";
import type { MarketplaceOrder, ServiceProfile } from "../types";

function getStatusBadge(status: string): { label: string; className: string } {
  switch (status) {
    case "PENDING":
      return {
        label: "Chờ tiếp nhận",
        className: "bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60",
      };
    case "ACKNOWLEDGED":
    case "CONFIRMED":
    case "PROCESSING":
    case "ACCEPTED":
    case "PREPARING":
    case "DELIVERING":
    case "READY":
      return {
        label: "Đã tiếp nhận",
        className: "bg-blue-50 text-blue-900 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60",
      };
    case "COMPLETED":
      return {
        label: "Hoàn thành",
        className: "bg-emerald-50 text-emerald-900 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60",
      };
    case "REJECTED":
      return {
        label: "Từ chối",
        className: "bg-rose-50 text-rose-900 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60",
      };
    case "CANCELLED":
      return {
        label: "Đã hủy",
        className: "bg-zinc-100 text-zinc-800 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700",
      };
    default:
      return {
        label: status,
        className: "bg-slate-50 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
      };
  }
}

function getNextStatus(order: MarketplaceOrder): { label: string; status: MarketplaceOrder["status"]; icon: string } | null {
  if (isTerminalOrderStatus(order.status)) return null;
  if (order.status === "PENDING") {
    return { label: "Tiếp nhận", status: "ACKNOWLEDGED", icon: "check" };
  }
  if (order.status === "ACKNOWLEDGED") {
    return { label: "Hoàn thành", status: "COMPLETED", icon: "task_alt" };
  }
  return null;
}

function formatOrderDateTime(isoString: string): string {
  try {
    return new Date(isoString).toLocaleString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  } catch {
    return isoString;
  }
}

function getVoucherStatusLabel(status?: string | null): string {
  switch (status) {
    case "ISSUED":
    case "ACTIVE":
      return "Đã phát hành";
    case "REDEEMED":
    case "USED":
      return "Đã sử dụng";
    case "EXPIRED":
      return "Hết hạn";
    case "CANCELLED":
    case "VOID":
      return "Đã hủy";
    default:
      return "Hợp lệ";
  }
}

export function ServiceOrdersView({ profile }: Readonly<{ profile: ServiceProfile }>) {
  const { transition, verifyVoucher, financialSummary } = useServicePortal({ queries: ["financialSummary"] });
  const financial = financialSummary.data;
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedOrder, setSelectedOrder] = useState<MarketplaceOrder | null>(null);
  const [sortState, setSortState] = useState<{
    key: string;
    direction: DataTableSortDirection;
  }>({ key: "created", direction: "desc" });

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [queryText, setQueryText] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => {
      setQueryText(searchQuery.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);
  const queries = servicePortalResource.bind({}).queries;
  const ordersQuery = useQuery(queries.ordersPage.options({
    page,
    limit: pageSize,
    q: queryText,
    status: statusFilter === "ALL" ? undefined : statusFilter === "CANCELLED" ? "CLOSED" : statusFilter,
    sortBy: sortState.key,
    sortDirection: sortState.direction,
  }));
  const orderDetail = useQuery({
    ...queries.orderDetail.options(selectedOrder?.id ?? ""),
    enabled: Boolean(selectedOrder),
  });
  const visibleOrderDetail = orderDetail.data?.id === selectedOrder?.id ? orderDetail.data ?? selectedOrder : selectedOrder;


  const handleTransition = async (
    order: MarketplaceOrder,
    targetStatus?: MarketplaceOrder["status"],
    customLabel?: string,
  ) => {
    if (isTerminalOrderStatus(order.status)) {
      toast.error("Đơn hàng đã ở trạng thái kết thúc, không thể thay đổi.");
      return;
    }
    const next = targetStatus ? { label: customLabel ?? targetStatus, status: targetStatus } : getNextStatus(order);
    if (!next) return;

    const isCancel = next.status === "CANCELLED" || next.status === "REJECTED";

    const res = await SwalVietSage.fire({
      icon: isCancel ? "warning" : "question",
      title: `${isCancel ? "Hủy" : "Cập nhật"} đơn #${order.orderNumber}?`,
      text: `Chuyển sang "${next.label}"`,
      showCancelButton: true,
      confirmButtonText: isCancel ? "Hủy đơn" : "Xác nhận",
      cancelButtonText: "Đóng",
    });

    if (!res.isConfirmed) return;

    transition.mutate(
      { orderId: order.id, toStatus: next.status },
      {
        onSuccess: () => {
          toast.success(`Đã cập nhật trạng thái đơn thành ${next.label}!`);
          if (selectedOrder?.id === order.id) {
            setSelectedOrder((prev) => (prev ? { ...prev, status: next.status } : null));
          }
          void ordersQuery.refetch();
        },
        onError: () => {
          toast.error("Không thể cập nhật trạng thái đơn hàng.");
        },
      },
    );
  };

  const columns: DataTableColumn<MarketplaceOrder>[] = [
    {
      key: "orderNumber",
      header: "Mã đơn",
      sortable: true,
      cell: (order) => {
        const shortCode =
          order.orderNumber.length > 14
            ? `#${order.orderNumber.slice(0, 4)}...${order.orderNumber.slice(-6)}`
            : `#${order.orderNumber}`;
        return (
          <div className="space-y-1 py-1" title={order.orderNumber}>
            <div className="font-mono font-extrabold text-slate-900 dark:text-white text-sm tracking-tight">
              {shortCode}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-slate-500 font-medium flex-wrap">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                {order.serviceModeSnapshot === "DELIVERY_TO_HOTEL" ? "🚚 Giao tận phòng" : "📍 Tại địa điểm"}
              </span>
              <span>·</span>
              <span>{formatOrderDateTime(order.createdAt)}</span>
            </div>
          </div>
        );
      },
    },
    {
      key: "service",
      header: "Dịch vụ / Khách",
      sortable: true,
      cell: (order) => {
        const authorizedItems = getPartnerAuthorizedOrderItems(order, profile);
        const firstItem = authorizedItems[0] ?? { serviceName: order.serviceNameSnapshot };
        return (
          <div className="min-w-0 max-w-[260px] space-y-1 py-1">
            <div className="truncate font-bold text-sm text-slate-900 dark:text-white leading-snug" title={firstItem.serviceName}>
              {firstItem.serviceName}
              {authorizedItems.length > 1 ? (
                <span className="ml-1.5 inline-flex items-center rounded-md bg-indigo-50 px-1.5 py-0.5 text-xs font-bold text-indigo-900 border border-indigo-200">
                  +{authorizedItems.length - 1} mục khác
                </span>
              ) : null}
            </div>
            <div className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
              <span className="truncate" title={order.stay?.guestDisplayName ?? "Khách lưu trú"}>
                {order.stay?.guestDisplayName ?? "Khách lưu trú"}
              </span>
              <span className="shrink-0 rounded-md border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-xs font-bold text-indigo-900 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200">
                {order.stay?.room?.roomNumber ? `Phòng ${order.stay.room.roomNumber}` : "Phòng -"}
              </span>
            </div>
          </div>
        );
      },
    },
    {
      key: "quantity",
      header: "SL",
      sortable: true,
      className: "text-right whitespace-nowrap",
      cell: (order) => {
        const authorizedItems = getPartnerAuthorizedOrderItems(order, profile);
        const totalQty = authorizedItems.reduce((s, it) => s + (Number(it.quantity) || 1), 0);
        const firstItem = authorizedItems[0];
        const unit = firstItem?.pricingUnit || getServicePricingUnit(order);
        return (
          <div className="text-right font-bold text-sm text-slate-900 dark:text-slate-100 py-1">
            {totalQty} {unit}
          </div>
        );
      },
    },
    {
      key: "amount",
      header: "Doanh thu đối tác",
      sortable: true,
      className: "text-right whitespace-nowrap",
      cell: (order) => {
        const authorizedItems = getPartnerAuthorizedOrderItems(order, profile);
        const financials = calculateOrderFinancials(order, authorizedItems);
        return (
          <div className="text-right py-1 space-y-0.5">
            <div className="font-black text-base text-emerald-700 dark:text-emerald-400">
              {financials.partnerSubtotal.toLocaleString("vi-VN")} {financials.currency}
            </div>
            <div className="text-xs text-slate-500 font-medium">
              {authorizedItems.length > 1 ? `${authorizedItems.length} hạng mục` : "Tạm tính đối tác"}
            </div>
          </div>
        );
      },
    },
    {
      key: "status",
      header: "Trạng thái",
      sortable: true,
      className: "text-center whitespace-nowrap",
      cell: (order) => {
        const badge = getStatusBadge(order.status);
        return (
          <span className={`inline-flex items-center justify-center whitespace-nowrap rounded-full px-3 py-1 text-xs font-black shrink-0 border ${badge.className}`}>
            {badge.label}
          </span>
        );
      },
    },
    {
      key: "actions",
      header: "Thao tác",
      sortable: false,
      className: "text-right whitespace-nowrap min-w-[170px]",
      cell: (order) => {
        const isFinished = isTerminalOrderStatus(order.status);
        if (isFinished) {
          return <span className="text-xs font-medium text-slate-400">-</span>;
        }

        const next = getNextStatus(order);
        return (
          <div className="flex items-center justify-end gap-1.5 whitespace-nowrap py-1">
            {next ? (
              <button
                type="button"
                disabled={transition.isPending}
                onClick={(e) => {
                  e.stopPropagation();
                  void handleTransition(order);
                }}
                className="inline-flex items-center justify-center gap-1 rounded-xl bg-primary px-3 py-1.5 text-xs font-bold text-on-primary transition-all shadow-2xs hover:bg-primary-container active:scale-[0.97] disabled:opacity-50"
              >
                <VsIcon name={next.icon} className="text-xs opacity-90" />
                <span>{next.label}</span>
              </button>
            ) : null}

            {order.status === "PENDING" ? (
              <button
                type="button"
                disabled={transition.isPending}
                onClick={(e) => {
                  e.stopPropagation();
                  void handleTransition(order, "REJECTED", "Từ chối");
                }}
                className="inline-flex items-center justify-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 transition-all hover:bg-rose-100 disabled:opacity-50"
              >
                <VsIcon name="block" className="text-xs opacity-90" />
                <span>Từ chối</span>
              </button>
            ) : null}
          </div>
        );
      },
    },
  ];


  return (
    <div className="space-y-4 max-w-[1600px] mx-auto p-2 sm:p-4">
      {/* Top Header Bar */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700 border border-slate-200">
              🌐 Dịch vụ bên ngoài
            </span>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Quản lý đơn dịch vụ đối tác
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => {
              void SwalVietSage.fire({
                title: "🔑 Kiểm tra mã dịch vụ",
                input: "text",
                inputPlaceholder: "Nhập mã dịch vụ...",
                showCancelButton: true,
                confirmButtonText: "Xác nhận",
                cancelButtonText: "Đóng",
                inputValidator: (value) => {
                  if (!value || !value.trim()) {
                    return "Vui lòng nhập mã dịch vụ!";
                  }
                  return null;
                },
              }).then(async (result) => {
                if (!result.isConfirmed || !result.value) return;
                const code = result.value.trim();
                try {
                  const body = await verifyVoucher.mutateAsync({ code });
                  const isValid = Boolean(body?.valid && body?.order);

                  if (!isValid || !body?.order) {
                    await SwalVietSage.fire({
                      icon: "error",
                      title: "Mã dịch vụ không hợp lệ",
                      text: body?.message || "Mã dịch vụ không tồn tại hoặc không thuộc quyền quản lý.",
                    });
                    return;
                  }

                  toast.success("Mã dịch vụ hợp lệ");
                  setSelectedOrder(body.order);
                } catch (error) {
                  const msg = error instanceof Error ? error.message : "Không thể xác minh mã dịch vụ. Vui lòng thử lại.";
                  toast.error(msg);
                }
              });
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-bold text-on-primary hover:bg-primary-container transition-all shadow-2xs active:scale-[0.98]"
          >
            <VsIcon name="key" className="text-sm" />
            <span>🔑 Kiểm tra mã dịch vụ</span>
          </button>

          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 border border-emerald-200 whitespace-nowrap">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            Đồng bộ trực tuyến
          </span>
        </div>
      </header>

      {/* Compact Financial & Settlement Summary */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
          <p className="text-xs font-semibold text-slate-500">Doanh số hoàn thành</p>
          <p className="mt-1 text-lg font-extrabold text-slate-900">
            {(financial?.grossSalesAmount ?? 0).toLocaleString("vi-VN")} VND
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
          <p className="text-xs font-semibold text-slate-500">Khách sạn thu hộ</p>
          <p className="mt-1 text-lg font-extrabold text-indigo-700">
            {(financial?.hotelCollectedAmount ?? 0).toLocaleString("vi-VN")} VND
          </p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 shadow-2xs">
          <p className="text-xs font-semibold text-amber-800">Chờ khách sạn đối soát</p>
          <p className="mt-1 text-lg font-extrabold text-amber-700">
            {(financial?.outstandingAmount ?? 0).toLocaleString("vi-VN")} VND
          </p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 shadow-2xs">
          <p className="text-xs font-semibold text-emerald-800">Đã quyết toán</p>
          <p className="mt-1 text-lg font-extrabold text-emerald-700">
            {(financial?.settledAmount ?? 0).toLocaleString("vi-VN")} VND
          </p>
        </div>
      </section>

      {/* Filter Tabs & Search Controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { key: "ALL", label: "Tất cả" },
            { key: "PENDING", label: "Chờ tiếp nhận" },
            { key: "ACKNOWLEDGED", label: "Đã tiếp nhận" },
            { key: "COMPLETED", label: "Hoàn tất" },
            { key: "CANCELLED", label: "Từ chối / Đã hủy" },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              aria-pressed={statusFilter === tab.key}
              onClick={() => { setStatusFilter(tab.key); setPage(1); }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                statusFilter === tab.key
                  ? "bg-primary text-on-primary shadow-2xs"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200"
              }`}
            >
              <span>{tab.label}</span>

            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <input
            type="search"
            aria-label="Tìm đơn dịch vụ"
            maxLength={160}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo mã đơn, dịch vụ, phòng..."
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-100 shadow-2xs"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 hover:text-slate-600"
            >
              ✕
            </button>
          ) : null}
        </div>
      </div>

      {/* Main DataTable View */}
      <div className="rounded-xl border border-slate-200 shadow-2xs overflow-x-auto bg-white">
        <DataTable
          minWidth="620px"
          columns={columns}
          data={ordersQuery.data?.items ?? []}
          loading={ordersQuery.isPending}
          error={ordersQuery.error}
          onRetry={() => void ordersQuery.refetch()}
          pagination={{
            page, pageSize, totalItems: ordersQuery.data?.total ?? 0, serverSide: true,
            onPageChange: setPage,
            onPageSizeChange: (size) => { setPageSize(size); setPage(1); },
          }}
          getRowKey={(order) => order.id}
          emptyMessage="Không tìm thấy đơn dịch vụ nào phù hợp với bộ lọc hiện tại."
          onRowClick={(order) => setSelectedOrder(order)}
          sort={{
            key: sortState.key,
            direction: sortState.direction,
            onSortChange: (key, direction) => { setSortState({ key, direction }); setPage(1); },
          }}
          header={
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5 bg-slate-50">
              <p className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                Danh sách đơn dịch vụ ({ordersQuery.data?.total ?? 0})
              </p>
            </div>
          }
        />
      </div>

      {/* Detail Modal / Drawer */}
      {visibleOrderDetail ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs animate-in fade-in">
          <div className="relative max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl space-y-5">
            {/* Modal Header */}
            <div className="flex items-start justify-between border-b border-slate-200 pb-3.5">
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="font-mono text-base font-bold text-[#00003c]">{visibleOrderDetail.orderNumber}</span>
                  <span
                    className={`inline-flex items-center rounded-md px-2.5 py-0.5 text-xs font-bold border ${
                      getStatusBadge(visibleOrderDetail.status).className
                    }`}
                  >
                    {getStatusBadge(visibleOrderDetail.status).label}
                  </span>
                </div>
                <p className="mt-1 text-xs font-medium text-slate-500">
                  Thời gian đặt: {formatOrderDateTime(visibleOrderDetail.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-200 hover:text-slate-900 transition-colors shadow-2xs"
                title="Đóng cửa sổ chi tiết"
              >
                <VsIcon name="close" className="text-sm" />
                <span>Đóng</span>
              </button>
            </div>

            {/* HERO MAIN CARD: Dịch vụ & Doanh thu đối tác */}
            {(() => {
              const authorizedItems = getPartnerAuthorizedOrderItems(visibleOrderDetail, profile);
              const financials = calculateOrderFinancials(visibleOrderDetail, authorizedItems);

              return (
                <div className="rounded-2xl border-2 border-emerald-600/30 bg-gradient-to-br from-emerald-50/70 via-white to-amber-50/30 p-5 shadow-xs space-y-4">
                  <div className="flex items-center justify-between gap-2 border-b border-emerald-900/10 pb-3">
                    <span className="font-mono text-xs font-bold text-slate-700">
                      Đơn #{visibleOrderDetail.orderNumber}
                    </span>
                  </div>

                  {/* List of authorized items */}
                  <div className="space-y-2">
                    <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                      Hạng mục ({authorizedItems.length})
                    </p>
                    <div className="border border-emerald-800/10 rounded-xl overflow-hidden bg-white/90">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-emerald-50/60 border-b border-emerald-800/10 font-bold text-slate-600">
                          <tr>
                            <th className="p-2.5">Tên dịch vụ</th>
                            <th className="p-2.5 text-center">Số lượng</th>
                            <th className="p-2.5 text-right">Đơn giá</th>
                            <th className="p-2.5 text-right">Thành tiền</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {authorizedItems.map((item, idx) => (
                            <tr key={item.id ?? idx}>
                              <td className="p-2.5 font-bold text-slate-900">{item.serviceName}</td>
                              <td className="p-2.5 text-center text-slate-700 font-semibold">{item.quantity} {item.pricingUnit ?? ""}</td>
                              <td className="p-2.5 text-right text-slate-700 font-mono">{Number(item.unitPrice).toLocaleString("vi-VN")} {financials.currency}</td>
                              <td className="p-2.5 text-right font-bold text-emerald-800 font-mono">{(Number(item.unitPrice) * Number(item.quantity)).toLocaleString("vi-VN")} {financials.currency}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Pricing & Financial Breakdown */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-white/90 p-4 border border-emerald-800/10 shadow-2xs">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Doanh thu đối tác</p>
                      <p className="text-xl font-black text-emerald-700 mt-0.5">{financials.partnerSubtotal.toLocaleString("vi-VN")} {financials.currency}</p>
                    </div>

                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Quyết toán</p>
                      <div className="mt-1">
                        {visibleOrderDetail.settlement?.status === "SETTLED" ? (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                            ✓ Đã quyết toán
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-700 bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200">
                            ⌛ Chờ quyết toán
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Guest Note block */}
                  {visibleOrderDetail.guestNote ? (
                    <div className="rounded-xl bg-amber-100/60 p-3.5 border border-amber-300/80 space-y-1">
                      <p className="text-xs font-extrabold uppercase tracking-wider text-amber-900 flex items-center gap-1">
                        <VsIcon name="edit_note" className="text-sm" />
                        <span>Ghi chú từ khách hàng</span>
                      </p>
                      <p className="text-xs font-semibold italic text-amber-950">&quot;{visibleOrderDetail.guestNote}&quot;</p>
                    </div>
                  ) : null}
                </div>
              );
            })()}

            {/* SECONDARY CARD: Khách hàng & Khách sạn */}
            <div className="rounded-xl bg-slate-50 p-4 border border-slate-200 space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Khách hàng & Phòng</p>

              <div className="grid gap-3 sm:grid-cols-2 text-xs">
                <div>
                  <span className="text-slate-500 font-medium">Khách hàng:</span>
                  <p className="text-sm font-bold text-slate-900 mt-0.5">
                    {visibleOrderDetail.stay?.guestDisplayName ?? "Khách lưu trú"}
                  </p>
                </div>

                <div>
                  <span className="text-slate-500 font-medium">Địa điểm phục vụ:</span>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="font-bold text-[#00003c] bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-200 text-xs">
                      {visibleOrderDetail.stay?.room?.roomNumber ? `Phòng ${visibleOrderDetail.stay.room.roomNumber}` : "Phòng -"}
                    </span>
                    {visibleOrderDetail.hotel?.name ? (
                      <span className="text-slate-600 font-medium truncate">
                        {visibleOrderDetail.hotel.name}
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>

            {/* Hotel Coordination & Voucher Details */}
            {visibleOrderDetail.hotelCoordinationStatus === "ACKNOWLEDGED" || visibleOrderDetail.hotelCoordinationStatus === "VOUCHER_ISSUED" || visibleOrderDetail.voucher ? (
              <div className="rounded-xl bg-teal-50 p-4 border border-teal-200 space-y-1">
                <p className="text-xs font-bold uppercase tracking-wider text-teal-900">🤝 Phối hợp từ Khách sạn</p>
                <div className="text-xs text-teal-950 font-medium space-y-0.5">
                  <p>
                    Trạng thái tiếp nhận: <span className="font-bold text-teal-950">✓ Khách sạn đã tiếp nhận thông tin đơn hàng</span>
                  </p>
                  {visibleOrderDetail.voucher ? (
                    <p>
                      Mã phiếu dịch vụ: <span className="font-bold text-indigo-950 font-mono">{visibleOrderDetail.voucher.voucherNumber}</span>
                      {visibleOrderDetail.voucher.status ? ` (${getVoucherStatusLabel(visibleOrderDetail.voucher.status)})` : ""}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}

            {/* Step Progression Timeline */}
            <div className="rounded-xl bg-slate-50 p-4 border border-slate-200 space-y-1.5">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-600">Tiến độ đơn hàng</p>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
                <span className={`px-2.5 py-1 rounded-lg border ${visibleOrderDetail.status === "PENDING" ? "bg-amber-100 text-amber-900 border-amber-300 font-bold" : "bg-white text-slate-500 border-slate-200"}`}>
                  1. Chờ tiếp nhận
                </span>
                <span className="text-slate-400 font-bold">→</span>
                <span className={`px-2.5 py-1 rounded-lg border ${visibleOrderDetail.status === "ACKNOWLEDGED" ? "bg-blue-100 text-blue-900 border-blue-300 font-bold" : "bg-white text-slate-500 border-slate-200"}`}>
                  2. Đã tiếp nhận
                </span>
                <span className="text-slate-400 font-bold">→</span>
                <span className={`px-2.5 py-1 rounded-lg border ${visibleOrderDetail.status === "COMPLETED" ? "bg-emerald-100 text-emerald-900 border-emerald-300 font-bold" : visibleOrderDetail.status === "CANCELLED" || visibleOrderDetail.status === "REJECTED" ? "bg-rose-100 text-rose-900 border-rose-300 font-bold" : "bg-white text-slate-500 border-slate-200"}`}>
                  {visibleOrderDetail.status === "REJECTED" ? "3. Từ chối" : visibleOrderDetail.status === "CANCELLED" ? "3. Đã hủy" : "3. Hoàn tất"}
                </span>
              </div>
            </div>

            {/* Action Buttons in Modal */}
            {!isTerminalOrderStatus(visibleOrderDetail.status) ? (
              <div className="space-y-2.5 rounded-xl border border-slate-300 bg-slate-50 p-4">
                <p className="text-xs font-bold text-slate-700 uppercase tracking-wider">Cập nhật tiến độ thực hiện</p>
                <div className="flex flex-wrap items-center gap-2">
                  {visibleOrderDetail.status === "PENDING" ? (
                    <>
                      <button
                        type="button"
                        disabled={transition.isPending}
                        onClick={() => void handleTransition(visibleOrderDetail, "ACKNOWLEDGED", "Tiếp nhận")}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50 shadow-2xs"
                      >
                        <VsIcon name="check" className="text-xs" />
                        <span>Tiếp nhận</span>
                      </button>

                      <button
                        type="button"
                        disabled={transition.isPending}
                        onClick={() => void handleTransition(visibleOrderDetail, "REJECTED", "Từ chối")}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2 text-xs font-bold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                      >
                        <VsIcon name="block" className="text-xs" />
                        <span>Từ chối</span>
                      </button>

                      <button
                        type="button"
                        disabled={transition.isPending}
                        onClick={() => void handleTransition(visibleOrderDetail, "CANCELLED", "Hủy")}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 bg-zinc-50 px-4 py-2 text-xs font-bold text-zinc-700 hover:bg-zinc-100 disabled:opacity-50"
                      >
                        <VsIcon name="close" className="text-xs" />
                        <span>Hủy</span>
                      </button>
                    </>
                  ) : null}

                  {visibleOrderDetail.status === "ACKNOWLEDGED" ? (
                    <>
                      <button
                        type="button"
                        disabled={transition.isPending}
                        onClick={() => void handleTransition(visibleOrderDetail, "COMPLETED", "Hoàn thành")}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50 shadow-2xs"
                      >
                        <VsIcon name="task_alt" className="text-xs" />
                        <span>Hoàn thành</span>
                      </button>

                      <button
                        type="button"
                        disabled={transition.isPending}
                        onClick={() => void handleTransition(visibleOrderDetail, "REJECTED", "Từ chối")}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2 text-xs font-bold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                      >
                        <VsIcon name="block" className="text-xs" />
                        <span>Từ chối</span>
                      </button>

                      <button
                        type="button"
                        disabled={transition.isPending}
                        onClick={() => void handleTransition(visibleOrderDetail, "CANCELLED", "Hủy")}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 bg-zinc-50 px-4 py-2 text-xs font-bold text-zinc-700 hover:bg-zinc-100 disabled:opacity-50"
                      >
                        <VsIcon name="close" className="text-xs" />
                        <span>Hủy</span>
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
