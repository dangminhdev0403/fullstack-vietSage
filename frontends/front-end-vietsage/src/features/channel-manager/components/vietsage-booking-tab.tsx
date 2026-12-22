"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import {
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
} from "@/libs/swal";
import {
  useDirectBookingConfig,
  useDirectBookingDeposits,
  useDirectBookingOrders,
  useDirectBookingRoomTypes,
  useUpdateDirectBookingConfig,
  useUpdateDirectBookingRoomType,
} from "../hooks/use-channel-manager";
import type {
  DirectBookingRoomTypeItem,
} from "../types/channel-manager.types";
import { RoomTypeShowcaseModal } from "./room-type-showcase-modal";

interface VietSageBookingTabProps {
  hotelId: string;
  hotelName?: string;
  hotelCode?: string;
  tenantName?: string;
  roleScope?: "owner" | "admin";
  canManage?: boolean;
  baseRoutePrefix?: string;
}

const DEFAULT_BOOKING_WEB_ORIGIN =
  process.env.NEXT_PUBLIC_BOOKING_WEB_URL || "https://booking.vietsage.com";

function formatVnd(amount: number | null | undefined): string {
  if (amount == null || !Number.isFinite(amount)) return "—";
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

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "object" && err !== null && "message" in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === "string" && msg.trim()) return msg;
  }
  return fallback;
}

function formatOrderStatus(status: string): string {
  switch (status) {
    case "CONFIRMED":
      return "Đã xác nhận";
    case "ARRIVAL_READY":
      return "Sẵn sàng nhận phòng";
    case "CHECKED_IN":
      return "Đang lưu trú";
    case "CHECKED_OUT":
      return "Đã trả phòng";
    case "CANCELLED":
      return "Đã hủy";
    case "NO_SHOW":
      return "Không đến";
    default:
      return status;
  }
}

const roomTypeColumnHelper = createColumnHelper<DirectBookingRoomTypeItem>();

export function VietSageBookingTab({
  hotelId,
  roleScope = "owner",
  canManage = true,
  baseRoutePrefix = "/owner/hotels",
}: VietSageBookingTabProps) {
  const { data: configData, isLoading: isConfigLoading, isError: isConfigError } =
    useDirectBookingConfig({ hotelId, roleScope });
  const { updateConfig, isUpdating: isSavingConfig } =
    useUpdateDirectBookingConfig({ hotelId, roleScope });

  const { roomTypes, isLoading: isRoomsLoading } = useDirectBookingRoomTypes({
    hotelId,
    roleScope,
  });
  const { updateRoomType, isUpdating: isSavingRoomType } =
    useUpdateDirectBookingRoomType({ hotelId, roleScope });

  const [orderSearch, setOrderSearch] = useState("");
  const [orderStatus, setOrderStatus] = useState("");
  const [depositFilter, setDepositFilter] = useState<"ALL" | "PENDING_PAYOUT" | "SETTLED">("ALL");
  const { ordersPage, isLoading: isOrdersLoading } = useDirectBookingOrders({
    hotelId,
    roleScope,
    query: {
      page: 1,
      limit: 10,
      q: orderSearch.trim() || undefined,
      status: orderStatus || undefined,
    },
  });
  const { depositsPage, isLoading: isDepositsLoading } = useDirectBookingDeposits({
    hotelId,
    roleScope,
    query: {
      page: 1,
      limit: 10,
      status: depositFilter,
    },
  });

  const [copied, setCopied] = useState(false);

  // RoomType edit modal state
  const [editingRoomType, setEditingRoomType] =
    useState<DirectBookingRoomTypeItem | null>(null);

  const publicUrl = useMemo(() => {
    if (configData?.publicBookingUrl) return configData.publicBookingUrl;
    const activeSlug = configData?.config.slug || "";
    return `${DEFAULT_BOOKING_WEB_ORIGIN.replace(/\/$/, "")}/hotels/${activeSlug}`;
  }, [configData]);

  const isPublished = Boolean(configData?.config.isPublished);
  const autoAssignRoom = Boolean(configData?.config.autoAssignRoom);
  const paymentMode = configData?.config.paymentMode ?? "PAY_AT_HOTEL";
  const isDepositMode = paymentMode === "BANK_DEPOSIT";
  const depositPercent = configData?.config.depositPercent ?? 30;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      await showErrorAlert("Không thể sao chép liên kết vào bộ nhớ tạm.");
    }
  };

  const handleTogglePublish = async () => {
    if (!canManage || !configData) return;
    const nextPublished = !isPublished;

    if (!nextPublished) {
      const confirmed = await showConfirmDialog({
        title: "Tạm ngưng mở bán trực tuyến?",
        text: "Khách hàng sẽ không thể tìm thấy hoặc đặt phòng mới qua VietSage Booking cho đến khi bạn bật mở bán lại.",
        confirmText: "Tạm ngưng mở bán",
        cancelText: "Giữ nguyên",
      });
      if (!confirmed.isConfirmed) return;
    }

    try {
      await updateConfig({ isPublished: nextPublished });
      await showSuccessAlert(
        "Cập nhật thành công",
        nextPublished
          ? "Đã mở bán khách sạn trên VietSage Booking."
          : "Đã tạm ngưng mở bán trên VietSage Booking.",
      );
    } catch (err) {
      await showErrorAlert(
        extractErrorMessage(err, "Không thể cập nhật trạng thái mở bán."),
      );
    }
  };

  const handleToggleAutoAssign = async () => {
    if (!canManage || !configData) return;
    const nextAutoAssign = !autoAssignRoom;

    const confirmed = await showConfirmDialog({
      title: nextAutoAssign
        ? "Bật tự động gán phòng khi đặt?"
        : "Chuyển sang gán phòng thủ công?",
      text: nextAutoAssign
        ? "Hệ thống sẽ tự động chọn phòng trống phù hợp và chuyển đơn sang Sẵn sàng đón khách ngay khi khách đặt thành công."
        : "Đơn đặt mới sẽ ở trạng thái Đã xác nhận (chờ lễ tân xếp phòng cụ thể khi khách đến).",
      confirmText: "Xác nhận",
      cancelText: "Hủy",
    });
    if (!confirmed.isConfirmed) return;

    try {
      await updateConfig({ autoAssignRoom: nextAutoAssign });
      await showSuccessAlert(
        "Cập nhật thành công",
        nextAutoAssign
          ? "Đã bật tự động gán phòng cho đơn VietSage Booking."
          : "Đã chuyển sang chế độ lễ tân xếp phòng thủ công.",
      );
    } catch (err) {
      await showErrorAlert(
        extractErrorMessage(err, "Không thể cập nhật chế độ gán phòng."),
      );
    }
  };

  const handleTogglePaymentMode = async () => {
    if (!canManage || !configData) return;
    const nextMode = isDepositMode ? "PAY_AT_HOTEL" : "BANK_DEPOSIT";
    if (!isDepositMode && !configData.config.paymentReady) {
      await showErrorAlert("VietSage chưa cấu hình xong tài khoản thu hộ.");
      return;
    }
    const confirmed = await showConfirmDialog({
      title: nextMode === "BANK_DEPOSIT" ? "Bật nhận cọc chuyển khoản?" : "Chuyển sang trả tại quầy?",
      text:
        nextMode === "BANK_DEPOSIT"
          ? `VietSage thu hộ ${depositPercent}% tiền phòng. Khách có ${configData.config.holdMinutes} phút để thanh toán trước khi hết hạn giữ phòng.`
          : "Khách sẽ đặt phòng trước và thanh toán tại quầy khi nhận phòng.",
      confirmText: "Xác nhận",
      cancelText: "Hủy",
    });
    if (!confirmed.isConfirmed) return;
    try {
      await updateConfig({ paymentMode: nextMode });
      await showSuccessAlert(
        "Cập nhật thành công",
        nextMode === "BANK_DEPOSIT"
          ? "Đã bật hình thức cọc chuyển khoản."
          : "Đã chuyển sang thanh toán tại quầy.",
      );
    } catch (err) {
      await showErrorAlert(extractErrorMessage(err, "Không thể cập nhật hình thức thanh toán."));
    }
  };

  const handleQuickToggleRoomListed = async (
    roomType: DirectBookingRoomTypeItem,
  ) => {
    if (!canManage) return;
    try {
      await updateRoomType(roomType.id, {
        isListedOnline: !roomType.isListedOnline,
      });
      await showSuccessAlert(
        "Cập nhật thành công",
        !roomType.isListedOnline
          ? `Đã mở bán hạng phòng "${roomType.name}" trên Web Đặt Phòng.`
          : `Đã ẩn hạng phòng "${roomType.name}" khỏi Web Đặt Phòng.`,
      );
    } catch (err) {
      await showErrorAlert(
        extractErrorMessage(err, "Không thể cập nhật trạng thái hạng phòng."),
      );
    }
  };

  const openRoomTypeModal = (roomType: DirectBookingRoomTypeItem) => {
    setEditingRoomType(roomType);
  };

  const roomTypeColumns = useMemo(
    () => [
      roomTypeColumnHelper.accessor("name", {
        header: "Hạng phòng",
        cell: (info) => (
          <span className="font-semibold text-[#17201b]">
            {info.getValue()}
          </span>
        ),
      }),
      roomTypeColumnHelper.accessor("basePrice", {
        header: "Giá cơ sở / đêm",
        cell: (info) => (
          <span className="font-semibold text-[#7d603a] whitespace-nowrap">
            {formatVnd(info.getValue())}
          </span>
        ),
      }),
      roomTypeColumnHelper.accessor("maxOccupancy", {
        header: "Sức chứa",
        cell: (info) => (
          <span className="text-sm text-[#4a554e] whitespace-nowrap">
            {info.getValue() ?? 2} khách
          </span>
        ),
      }),
      roomTypeColumnHelper.accessor("physicalRoomsCount", {
        header: "Số phòng vật lý",
        cell: (info) => (
          <span className="text-sm font-medium text-[#17201b] whitespace-nowrap">
            {info.getValue()} phòng
          </span>
        ),
      }),
      roomTypeColumnHelper.accessor("isListedOnline", {
        header: "Hiển thị trực tuyến",
        cell: (info) => {
          const row = info.row.original;
          return (
            <button
              type="button"
              disabled={!canManage || isSavingRoomType}
              onClick={() => handleQuickToggleRoomListed(row)}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                row.isListedOnline
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                  : "border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  row.isListedOnline ? "bg-emerald-600" : "bg-slate-400"
                }`}
              />
              {row.isListedOnline ? "Đang mở bán" : "Đang ẩn"}
            </button>
          );
        },
      }),
      roomTypeColumnHelper.display({
        id: "actions",
        header: "Thao tác",
        cell: (info) => (
          <button
            type="button"
            onClick={() => openRoomTypeModal(info.row.original)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[#d8cbb6] bg-white px-3 py-1.5 text-xs font-bold text-[#24473d] hover:bg-[#fbf8f2] transition whitespace-nowrap cursor-pointer"
          >
            <VsIcon name="edit" className="text-sm" />
            <span>Chi tiết & ảnh</span>
          </button>
        ),
      }),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canManage, isSavingRoomType],
  );

  // TanStack Table manages its own memoization.
  // eslint-disable-next-line react-hooks/incompatible-library
  const roomTypeTable = useReactTable({
    data: roomTypes,
    columns: roomTypeColumns,
    getCoreRowModel: getCoreRowModel(),
  });

  if (isConfigLoading) {
    return (
      <div className="rounded-2xl border border-[#e5dcd0] bg-white p-10 text-center">
        <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-[#24473d] border-t-transparent" />
        <p className="mt-3 text-sm font-medium text-[#69726b]">
          Đang tải cấu hình Web Đặt Phòng...
        </p>
      </div>
    );
  }

  if (isConfigError || !configData) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center">
        <p className="text-sm font-bold text-rose-900">
          Không thể tải cấu hình VietSage Booking cho khách sạn này.
        </p>
        <p className="mt-1 text-xs text-rose-700 text-pretty">
          Vui lòng kiểm tra kết nối máy chủ hoặc thử tải lại trang.
        </p>
      </div>
    );
  }

  const orders = ordersPage?.items ?? [];

  return (
    <div className="space-y-6">
      {/* 1. Storefront Status, Link, QR & Quick Toggles */}
      <section className="rounded-2xl border border-[#e5dcd0] bg-white p-6 shadow-xs">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#24473d] text-[#e8b363] shadow-xs">
              <VsIcon name="storefront" className="text-2xl" />
            </div>
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-bold tracking-tight text-[#17201b] text-balance">
                  Kênh đặt phòng trực tiếp VietSage Booking
                </h2>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${
                    isPublished
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-amber-200 bg-amber-50 text-amber-800"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isPublished ? "bg-emerald-600" : "bg-amber-600"
                    }`}
                  />
                  {isPublished ? "Đang mở bán công khai" : "Chưa mở bán"}
                </span>
                <span className="inline-flex items-center rounded-full border border-[#e4c497] bg-[#f5ebe0] px-2.5 py-0.5 text-xs font-bold text-[#473318] whitespace-nowrap">
                  {isDepositMode
                    ? configData?.config.paymentReady
                      ? depositPercent < 100
                        ? `VietSage thu hộ ${depositPercent}% / 100%`
                        : "VietSage thu hộ 100%"
                      : "Chưa sẵn sàng thu hộ"
                    : "Thanh toán tại quầy"}
                </span>
              </div>
              <p className="text-sm text-[#69726b] text-pretty">
                Đơn đặt phòng từ khách hàng trên trang công khai đồng bộ trực tiếp về quỹ phòng PMS và tự động cập nhật tồn phòng sang các sàn OTA.
              </p>

              {/* Copyable Public URL */}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-2 rounded-xl border border-[#e5dcd0] bg-[#fbf8f2] px-3 py-2 text-xs font-mono font-semibold text-[#17201b]">
                  <VsIcon name="link" className="text-base text-[#7d603a]" />
                  <span className="break-all">{publicUrl}</span>
                </div>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2 text-xs font-bold text-[#24473d] hover:bg-[#fbf8f2] transition whitespace-nowrap cursor-pointer"
                >
                  <VsIcon
                    name={copied ? "check" : "content_copy"}
                    className="text-sm"
                  />
                  <span>{copied ? "Đã sao chép" : "Sao chép liên kết"}</span>
                </button>
                <a
                  href={publicUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#24473d] px-4 py-2 text-xs font-bold text-white hover:bg-[#1b362e] transition whitespace-nowrap"
                >
                  <span>Xem trang đặt phòng</span>
                  <VsIcon name="open_in_new" className="text-sm" />
                </a>
              </div>
            </div>
          </div>

          {/* QR Code & Quick Switches */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5 shrink-0">
            <div className="flex flex-col items-center gap-1.5 rounded-2xl border border-[#e5dcd0] bg-[#fbf8f2] p-3">
              <QRCodeSVG value={publicUrl} size={96} level="M" />
              <span className="text-xs font-semibold text-[#4a554e] whitespace-nowrap">
                Mã QR đặt phòng
              </span>
            </div>

            {canManage && (
              <div className="flex flex-col gap-2.5 min-w-[220px]">
                <button
                  type="button"
                  disabled={isSavingConfig}
                  onClick={handleTogglePublish}
                  className={`inline-flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-bold transition cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                    isPublished
                      ? "border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100"
                      : "border-[#7d603a] bg-[#7d603a] text-white hover:bg-[#664e2e]"
                  }`}
                >
                  <span>
                    {isPublished ? "Đang mở bán trực tuyến" : "Bật mở bán trực tuyến"}
                  </span>
                  <VsIcon
                    name={isPublished ? "toggle_on" : "toggle_off"}
                    className="text-xl"
                  />
                </button>

                <button
                  type="button"
                  disabled={isSavingConfig}
                  onClick={handleTogglePaymentMode}
                  className={`inline-flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-bold transition cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                    isDepositMode
                      ? "border-[#24473d] bg-[#24473d]/10 text-[#24473d] hover:bg-[#24473d]/15"
                      : "border-[#d8cbb6] bg-white text-[#4a554e] hover:bg-[#fbf8f2]"
                  }`}
                >
                  <span>
                    {isDepositMode
                      ? depositPercent < 100
                        ? `Thu hộ SePay ${depositPercent}% / 100%`
                        : "Thu hộ SePay 100%"
                      : "Thanh toán tại quầy"}
                  </span>
                  <VsIcon name={isDepositMode ? "account_balance" : "payments"} className="text-base" />
                </button>

                <button
                  type="button"
                  disabled={isSavingConfig}
                  onClick={handleToggleAutoAssign}
                  className={`inline-flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-bold transition cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                    autoAssignRoom
                      ? "border-[#24473d] bg-[#24473d]/10 text-[#24473d] hover:bg-[#24473d]/15"
                      : "border-[#d8cbb6] bg-white text-[#4a554e] hover:bg-[#fbf8f2]"
                  }`}
                >
                  <span>
                    {autoAssignRoom
                      ? "Tự động gán phòng: BẬT"
                      : "Tự động gán phòng: TẮT"}
                  </span>
                  <VsIcon
                    name={autoAssignRoom ? "auto_fix_high" : "pan_tool_alt"}
                    className="text-base"
                  />
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 2. Online RoomType Listing Table (Lean Standard) */}
      <section className="rounded-2xl border border-[#e5dcd0] bg-white p-6 shadow-xs space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-lg font-bold text-[#17201b] text-balance">
              Danh sách hạng phòng mở bán trực tuyến
            </h3>
            <p className="text-xs text-[#69726b] text-pretty">
              Bật hoặc tắt hiển thị từng hạng phòng trên VietSage Booking và cập nhật mô tả, tiện nghi, hình ảnh chi tiết.
            </p>
          </div>
          <span className="inline-flex items-center rounded-full bg-[#f5ebe0] px-3 py-1 text-xs font-bold text-[#473318] whitespace-nowrap">
            {roomTypes.filter((rt) => rt.isListedOnline).length} /{" "}
            {roomTypes.length} hạng phòng đang mở bán
          </span>
        </div>

        {isRoomsLoading ? (
          <div className="py-8 text-center text-sm text-[#69726b]">
            Đang tải danh sách hạng phòng...
          </div>
        ) : roomTypes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#d8cbb6] bg-[#fbf8f2] p-6 text-center text-sm text-[#69726b]">
            Khách sạn chưa có hạng phòng nào. Vui lòng thiết lập hạng phòng trong mục Quản lý phòng trước.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#e5dcd0]">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="bg-[#fbf8f2] text-xs font-bold uppercase tracking-wider text-[#4a554e]">
                {roomTypeTable.getHeaderGroups().map((headerGroup) => (
                  <tr key={headerGroup.id} className="border-b border-[#e5dcd0]">
                    {headerGroup.headers.map((header) => (
                      <th key={header.id} className="px-4 py-3 whitespace-nowrap">
                        {header.isPlaceholder
                          ? null
                          : flexRender(
                              header.column.columnDef.header,
                              header.getContext(),
                            )}
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody className="divide-y divide-[#efe8dc]">
                {roomTypeTable.getRowModel().rows.map((row) => (
                  <tr
                    key={row.id}
                    className="hover:bg-[#fcfaf7] transition-colors"
                  >
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id} className="px-4 py-3">
                        {flexRender(
                          cell.column.columnDef.cell,
                          cell.getContext(),
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 3. Direct Booking Orders Mini-List */}
      <section className="rounded-2xl border border-[#e5dcd0] bg-white p-6 shadow-xs space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-lg font-bold text-[#17201b] text-balance">
              Đơn đặt từ VietSage Booking
            </h3>
            <p className="text-xs text-[#69726b] text-pretty">
              Theo dõi nhanh các đơn đặt trực tiếp mới nhất và chuyển sang Lễ tân để nhận phòng.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={orderSearch}
              onChange={(e) => setOrderSearch(e.target.value)}
              placeholder="Tìm mã đơn, tên khách..."
              className="min-h-10 rounded-xl border border-[#d8cbb6] bg-white px-3 py-1.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none"
            />
            <select
              value={orderStatus}
              onChange={(e) => setOrderStatus(e.target.value)}
              className="min-h-10 rounded-xl border border-[#d8cbb6] bg-white px-3 py-1.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none"
            >
              <option value="">Tất cả trạng thái</option>
              <option value="CONFIRMED">Đã xác nhận</option>
              <option value="ARRIVAL_READY">Sẵn sàng nhận phòng</option>
              <option value="CHECKED_IN">Đang lưu trú</option>
              <option value="CHECKED_OUT">Đã trả phòng</option>
              <option value="CANCELLED">Đã hủy</option>
            </select>
            <Link
              href={`${baseRoutePrefix}/${hotelId}/front-desk`}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[#d8cbb6] bg-[#fbf8f2] px-3.5 py-2 text-xs font-bold text-[#24473d] hover:bg-[#f3ece0] transition whitespace-nowrap"
            >
              <span>Mở Quầy lễ tân</span>
              <VsIcon name="arrow_forward" className="text-sm" />
            </Link>
          </div>
        </div>

        {isOrdersLoading ? (
          <div className="py-8 text-center text-sm text-[#69726b]">
            Đang tải danh sách đơn đặt phòng...
          </div>
        ) : orders.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#d8cbb6] bg-[#fbf8f2] p-6 text-center text-sm text-[#69726b]">
            Chưa có đơn đặt phòng trực tuyến nào phù hợp bộ lọc.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#e5dcd0]">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="bg-[#fbf8f2] text-xs font-bold uppercase tracking-wider text-[#4a554e]">
                <tr className="border-b border-[#e5dcd0]">
                  <th className="px-4 py-3 whitespace-nowrap">Mã đơn</th>
                  <th className="px-4 py-3 whitespace-nowrap">Khách hàng</th>
                  <th className="px-4 py-3 whitespace-nowrap">Hạng phòng</th>
                  <th className="px-4 py-3 whitespace-nowrap">Nhận / Trả</th>
                  <th className="px-4 py-3 whitespace-nowrap">Tổng tiền</th>
                  <th className="px-4 py-3 whitespace-nowrap">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efe8dc]">
                {orders.map((order) => (
                  <tr
                    key={order.id}
                    className="hover:bg-[#fcfaf7] transition-colors"
                  >
                    <td className="px-4 py-3 font-mono text-xs font-bold text-[#24473d] whitespace-nowrap">
                      {order.reservationCode ?? order.bookingCode ?? "—"}
                    </td>
                    <td className="px-4 py-3 font-semibold text-[#17201b]">
                      {order.guestDisplayName ?? order.guestName ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-[#4a554e]">
                      {order.roomTypeName ?? order.roomType ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#4a554e] whitespace-nowrap">
                      {formatDate(order.plannedCheckInAt ?? order.checkInDate)} →{" "}
                      {formatDate(order.plannedCheckOutAt ?? order.checkOutDate)}
                    </td>
                    <td className="px-4 py-3 font-bold text-[#7d603a] whitespace-nowrap">
                      {formatVnd(order.totalAmount)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="inline-flex items-center rounded-full border border-[#e4c497] bg-[#f5ebe0] px-2.5 py-0.5 text-xs font-bold text-[#473318] whitespace-nowrap">
                        {formatOrderStatus(order.status)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 4b. VietSage SePay Collection & Payout Ledger (Read-only for Hotel Owner) */}
      <section className="rounded-2xl border border-[#e5dcd0] bg-white p-6 shadow-xs space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-lg font-bold text-[#17201b] text-balance">
              Sổ theo dõi thu hộ VietSage
            </h3>
            <p className="text-sm text-[#69726b] text-pretty">
              Mọi khoản khách thanh toán trước (30% / 100%) đều về tài khoản SePay của VietSage và được VietSage chuyển trả sau cho khách sạn.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex rounded-xl border border-[#e5dcd0] bg-[#fbf8f2] p-1">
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
                  onClick={() => setDepositFilter(opt.value)}
                  className={`min-h-9 rounded-lg px-3 text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                    depositFilter === opt.value
                      ? "bg-white text-[#24473d] shadow-xs"
                      : "text-[#69726b] hover:text-[#17201b]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {roleScope === "owner" ? (
              <Link
                href={`/owner/hotels/${hotelId}/billing?tab=deposits`}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[#d8cbb6] bg-[#fbf8f2] px-3.5 py-2 text-xs font-bold text-[#24473d] hover:bg-[#f3ece0] transition whitespace-nowrap"
              >
                <span>Mở đối soát đầy đủ</span>
                <VsIcon name="arrow_forward" className="text-sm" />
              </Link>
            ) : null}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-[#e5dcd0] bg-[#fbf8f2] p-3.5">
            <p className="text-xs font-semibold text-[#69726b]">Tổng VietSage đã thu hộ</p>
            <p className="mt-1 text-lg font-extrabold text-[#17201b] tabular-nums">
              {formatVnd(depositsPage?.summary.totalCollected ?? 0)}
            </p>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
            <p className="text-xs font-semibold text-amber-800">
              Chờ VietSage chi trả ({depositsPage?.summary.pendingCount ?? 0} đơn)
            </p>
            <p className="mt-1 text-lg font-extrabold text-amber-700 tabular-nums">
              {formatVnd(depositsPage?.summary.pendingPayout ?? 0)}
            </p>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5">
            <p className="text-xs font-semibold text-emerald-800">
              Đã nhận từ VietSage ({depositsPage?.summary.settledCount ?? 0} đơn)
            </p>
            <p className="mt-1 text-lg font-extrabold text-emerald-700 tabular-nums">
              {formatVnd(depositsPage?.summary.settledAmount ?? 0)}
            </p>
          </div>
        </div>

        {isDepositsLoading ? (
          <div className="py-6 text-center text-sm text-[#69726b]">
            Đang tải sổ thu hộ VietSage...
          </div>
        ) : (depositsPage?.items.length ?? 0) === 0 ? (
          <div className="rounded-xl border border-dashed border-[#d8cbb6] bg-[#fbf8f2] p-6 text-center text-sm text-[#69726b]">
            Chưa có khoản thu hộ SePay nào phù hợp bộ lọc.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#e5dcd0]">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="bg-[#fbf8f2] text-xs font-bold uppercase tracking-wider text-[#4a554e]">
                <tr className="border-b border-[#e5dcd0]">
                  <th className="px-4 py-3 whitespace-nowrap">Mã đơn</th>
                  <th className="px-4 py-3 whitespace-nowrap">Ngày Thu</th>
                  <th className="px-4 py-3 whitespace-nowrap">Mốc</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">VietSage thu hộ</th>
                  <th className="px-4 py-3 whitespace-nowrap">Trạng thái chi trả</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efe8dc]">
                {(depositsPage?.items ?? []).map((item) => (
                  <tr key={item.code} className="hover:bg-[#fcfaf7] transition-colors">
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs font-bold text-[#24473d] whitespace-nowrap">
                        {item.code}
                      </p>
                      {item.guestName ? (
                        <p className="text-xs text-[#69726b]">{item.guestName}</p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#4a554e] whitespace-nowrap">
                      {formatDate(item.paidAt)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="inline-flex rounded-full border border-[#e4c497] bg-[#f5ebe0] px-2.5 py-0.5 text-xs font-bold text-[#473318] whitespace-nowrap">
                        {item.depositPercent}%
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-[#7d603a] tabular-nums whitespace-nowrap">
                      {formatVnd(item.depositAmount)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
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
      </section>

      {/* 5. Centered Horizontal Modal for RoomType Online Showcase */}
      <RoomTypeShowcaseModal
        hotelId={hotelId}
        roomType={editingRoomType}
        roleScope={roleScope}
        canManage={canManage}
        onClose={() => setEditingRoomType(null)}
      />
    </div>
  );
}
