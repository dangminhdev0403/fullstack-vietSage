"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { DataTable, DateCell, MoneyCell, type DataTableColumnDef } from "@/components/ui/data-table";
import { useOwnerOtaBookings } from "@/features/channel-manager/hooks/use-ota-bookings";
import type { SimulatedBookingItem } from "@/features/channel-manager/types/channel-manager.types";
import { bookingStatus } from "@/features/channel-manager/utils/ota-booking-status";
import { ReportsPrimaryMobileNav } from "./reports-navigation-bars";

const PAGE_SIZE = 20;
const FILTER_CLASS = "min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-900 focus-visible:outline-2 focus-visible:outline-emerald-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";

const columns: DataTableColumnDef<SimulatedBookingItem>[] = [
  {
    id: "booking",
    header: "Đặt phòng",
    type: "text",
    cell: (booking) => (
      <div className="text-base font-semibold">
        {booking.otaReservationCode || booking.reservationCode}
        <div className="text-sm font-normal text-slate-600 dark:text-slate-300">
          {booking.guestName}
        </div>
      </div>
    ),
  },
  {
    id: "channel",
    header: "Kênh OTA",
    type: "text",
    cell: (booking) => booking.otaName,
  },
  {
    id: "checkout",
    header: "Trả phòng dự kiến",
    type: "date",
    cell: (booking) => {
      const latestCheckout = booking.segments?.reduce((latest, segment) => {
        const checkout = segment.checkOutDate ?? "";
        return checkout > latest ? checkout : latest;
      }, booking.checkOutDate ?? "");
      return <DateCell date={latestCheckout || booking.checkOutDate} className="text-base dark:text-slate-200" />;
    },
  },
  {
    id: "amount",
    header: "Giá trị đặt phòng",
    type: "money",
    align: "right",
    cell: (booking) => booking.amount == null || !Number.isFinite(booking.amount)
      ? "—"
      : <MoneyCell value={booking.amount} currency={booking.currency ?? "VND"} className="text-base dark:text-slate-100" />,
  },
  {
    id: "status",
    header: "Trạng thái đặt phòng",
    type: "text",
    cell: bookingStatus,
  },
];

export function OtaReceivablesWorkspace({ hotelId }: { hotelId: string }) {
  const pathname = usePathname();
  const [search, setSearch] = useState("");
  const [queryText, setQueryText] = useState("");
  const [channel, setChannel] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQueryText(search.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const bookings = useOwnerOtaBookings(hotelId, {
    page,
    limit: PAGE_SIZE,
    q: queryText || undefined,
    channel: channel || undefined,
    paymentCollect: "OTA",
  });
  const data = bookings.data;
  const lastPage = data && !bookings.isPlaceholderData
    ? Math.max(1, Math.ceil(data.total / PAGE_SIZE))
    : page;
  if (page > lastPage) setPage(lastPage);

  return (
    <div className="space-y-5">
      <ReportsPrimaryMobileNav activeTab="ota-receivables" pathname={pathname} />
      <section aria-labelledby="ota-receivables-heading" className="space-y-4">
        <div className="space-y-1">
          <h2 id="ota-receivables-heading" className="text-balance text-xl font-bold text-slate-900 dark:text-slate-100">
            Đặt phòng OTA thu hộ
          </h2>
          <p className="text-pretty text-sm text-slate-600 dark:text-slate-300">
            Giá trị đặt phòng theo Channex. Tiền thực nhận chưa được đối soát.
          </p>
        </div>

        <DataTable
          columns={columns}
          data={data?.items ?? []}
          getRowKey={(booking) => booking.bookingId}
          minWidth="47rem"
          loading={bookings.isPending || bookings.isPlaceholderData}
          error={bookings.isError ? "Không tải được danh sách đặt phòng OTA thu hộ." : null}
          onRetry={() => void bookings.refetch()}
          emptyMessage={queryText || channel ? "Không có đặt phòng khớp bộ lọc." : "Chưa có đặt phòng OTA thu hộ."}
          toolbar={
            <div className="flex flex-wrap gap-3">
              <input
                type="search"
                aria-label="Tìm mã đặt phòng hoặc tên khách"
                placeholder="Mã đặt phòng hoặc tên khách"
                className={`${FILTER_CLASS} sm:w-72`}
                maxLength={120}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <select
                aria-label="Kênh OTA"
                className={`${FILTER_CLASS} sm:w-48`}
                value={channel}
                onChange={(event) => {
                  setChannel(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">Tất cả kênh OTA</option>
                {data?.channels.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </div>
          }
          pagination={{
            page,
            pageSize: PAGE_SIZE,
            totalItems: data?.total ?? 0,
            serverSide: true,
            onPageChange: setPage,
          }}
        />
      </section>
    </div>
  );
}
