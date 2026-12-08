"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useServicePortal } from "../use-service-portal";
import { servicePortalResource } from "../resource";
import {
  CodeCell,
  DataTable,
  type DataTableColumnDef,
  DateCell,
  MoneyCell,
  StatusBadge,
  TextCell,
} from "@/components/ui/data-table";
import { getCanonicalOrderItems } from "@/features/marketplace/utils/marketplace-unit";
import type {
  MarketplaceOrder,
  MarketplaceSettlement,
} from "@/features/marketplace/types/marketplace-contract";

type SettlementItem = MarketplaceSettlement & { order?: MarketplaceOrder };

export function ServiceSettlementsView() {
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const { financialSummary } = useServicePortal({ queries: ["financialSummary"] });
  const settlements = useQuery(servicePortalResource.bind({}).queries.settlementsPage.options({
    page, limit: pageSize, status: statusFilter === "ALL" ? undefined : statusFilter,
  }));

  function selectStatus(status: string) {
    setStatusFilter(status);
    setPage(1);
  }

  const financial = financialSummary.data;
  const list = settlements.data?.items ?? [];

  const columns: DataTableColumnDef<SettlementItem>[] = [
    {
      id: "orderNumber",
      header: "Mã đơn hàng",
      type: "code",
      width: "w-36 min-w-[144px]",
      cell: (item) => (
        <CodeCell code={item.order?.orderNumber ?? item.orderId} />
      ),
    },
    {
      id: "hotel",
      header: "Khách sạn",
      type: "text",
      width: "w-44 min-w-[165px]",
      cell: (item) => (
        <TextCell title={`🏨 ${item.order?.hotel?.name ?? "Khách sạn"}`} truncate />
      ),
    },
    {
      id: "serviceGuest",
      header: "Dịch vụ & Khách hàng",
      type: "text",
      width: "w-56 min-w-[200px]",
      cell: (item) => {
        const canonicalItems = item.order ? getCanonicalOrderItems(item.order) : [];
        const title =
          canonicalItems.length > 1
            ? `${canonicalItems[0].serviceName} (+${canonicalItems.length - 1} mục khác)`
            : (item.order?.serviceNameSnapshot ?? "Dịch vụ");
        return (
          <TextCell
            title={title}
            subtext={
              item.order?.stay?.guestDisplayName
                ? `👤 Khách: ${item.order.stay.guestDisplayName} (${
                    item.order.stay.room?.roomNumber
                      ? `Phòng ${item.order.stay.room.roomNumber}`
                      : "Phòng —"
                  })`
                : undefined
            }
            truncate
          />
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
      header: "Trạng thái quyết toán",
      type: "status",
      width: "w-40 min-w-[150px]",
      cell: (item) => <StatusBadge status={item.status} />,
    },
    {
      id: "settledAt",
      header: "Ngày quyết toán",
      type: "date",
      align: "right",
      width: "w-36 min-w-[130px]",
      cell: (item) => (
        <DateCell date={item.settledAt} format="date" />
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="rounded-2xl border border-[#e5ddcd] bg-[#fffcf7] p-6 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <h1 className="text-2xl font-extrabold text-[#17201b] text-balance">Đối soát công nợ</h1>
        <Link
          href="/service/orders"
          className="inline-flex h-10 items-center justify-center rounded-xl bg-primary px-4 text-xs font-bold text-on-primary hover:bg-primary-container shrink-0"
        >
          ← Về xử lý đơn hàng
        </Link>
      </section>

      {/* Financial Summary Cards */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-[#e5ddcd] bg-[#fffcf7] p-5 shadow-xs space-y-1">
          <span className="text-xs font-semibold text-[#5a6760]">Khách sạn thu hộ</span>
          <div className="text-2xl font-extrabold text-[#17201b]">
            {(financial?.hotelCollectedAmount ?? 0).toLocaleString("vi-VN")} VND
          </div>
        </div>

        <div className="rounded-2xl border border-[#e5ddcd] bg-[#fffcf7] p-5 shadow-xs space-y-1">
          <span className="text-xs font-semibold text-[#5a6760]">Tổng thực nhận</span>
          <div className="text-2xl font-extrabold text-[#8c6d29]">
            {(financial?.totalNetPayable ?? 0).toLocaleString("vi-VN")} VND
          </div>
        </div>

        <div className="rounded-2xl border border-[#e5ddcd] bg-[#fffcf7] p-5 shadow-xs space-y-1">
          <span className="text-xs font-semibold text-[#5a6760]">Chờ quyết toán</span>
          <div className="text-2xl font-extrabold text-[#b2720d]">
            {(financial?.outstandingAmount ?? 0).toLocaleString("vi-VN")} VND
          </div>
        </div>

        <div className="rounded-2xl border border-[#e5ddcd] bg-[#fffcf7] p-5 shadow-xs space-y-1">
          <span className="text-xs font-semibold text-[#5a6760]">Đã quyết toán</span>
          <div className="text-2xl font-extrabold text-[#16562c]">
            {(financial?.settledAmount ?? 0).toLocaleString("vi-VN")} VND
          </div>
        </div>
      </section>

      {/* Settlements Datatable */}
      <DataTable
        minWidth="620px"
        density="compact"
        title="Giao dịch quyết toán"
        columns={columns}
        data={list}
        getRowKey={(item) => item.id}
        loading={settlements.isPending}
        error={settlements.error}
        onRetry={() => void settlements.refetch()}
        pagination={{
          page,
          pageSize,
          pageSizeOptions: [10, 20, 50],
          totalItems: settlements.data?.total ?? 0,
          serverSide: true,
          onPageChange: setPage,
          onPageSizeChange: (size) => { setPageSize(size); setPage(1); },
        }}
        toolbar={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => selectStatus("ALL")}
              className={`h-11 px-5 text-sm font-extrabold rounded-xl transition-all cursor-pointer ${
                statusFilter === "ALL"
                  ? "bg-primary text-on-primary shadow-md shadow-primary/20 scale-[1.02]"
                  : "bg-[#f4efe6] text-[#5a6760] hover:bg-[#e8e2d4] hover:scale-[1.01]"
              }`}
            >
              Tất cả
            </button>
            <button
              type="button"
              onClick={() => selectStatus("UNSETTLED")}
              className={`h-11 px-5 text-sm font-extrabold rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${
                statusFilter === "UNSETTLED"
                  ? "bg-gradient-to-r from-[#b2720d] to-[#925f0e] text-white shadow-md shadow-[#b2720d]/20 scale-[1.02]"
                  : "bg-[#fff3db] text-[#925f0e] hover:bg-[#fce5b5] hover:scale-[1.01]"
              }`}
            >
              <span>⌛</span> Chờ quyết toán
            </button>
            <button
              type="button"
              onClick={() => selectStatus("SETTLED")}
              className={`h-11 px-5 text-sm font-extrabold rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${
                statusFilter === "SETTLED"
                  ? "bg-gradient-to-r from-[#16562c] to-[#0e3b1e] text-white shadow-md shadow-[#16562c]/20 scale-[1.02]"
                  : "bg-[#e7f4eb] text-[#16562c] hover:bg-[#cdecd6] hover:scale-[1.01]"
              }`}
            >
              <span>✓</span> Đã quyết toán
            </button>
          </div>
        }
        emptyState={{
          title: "Chưa có dữ liệu quyết toán",
        }}
      />
    </div>
  );
}
