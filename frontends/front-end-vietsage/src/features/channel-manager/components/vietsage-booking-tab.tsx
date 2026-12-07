"use client";

import { useEffect, useMemo, useState } from "react";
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
  useDirectBookingOrders,
  useDirectBookingRoomTypes,
  useUpdateDirectBookingConfig,
  useUpdateDirectBookingRoomType,
} from "../hooks/use-channel-manager";
import type {
  DirectBookingRoomTypeItem,
  HotelConfirmationTemplate,
  UpdateDirectBookingConfigInput,
} from "../types/channel-manager.types";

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

const roomTypeColumnHelper = createColumnHelper<DirectBookingRoomTypeItem>();

export function VietSageBookingTab({
  hotelId,
  hotelName,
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

  const [copied, setCopied] = useState(false);

  // Showcase & confirmation template form state
  const [slug, setSlug] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [city, setCity] = useState("");
  const [address, setAddress] = useState("");
  const [starRating, setStarRating] = useState(4);
  const [hotlinePhone, setHotlinePhone] = useState("");
  const [maxRoomsPerBooking, setMaxRoomsPerBooking] = useState(3);
  const [description, setDescription] = useState("");
  const [thumbnailUrl, setThumbnailUrl] = useState("");
  const [galleryImagesText, setGalleryImagesText] = useState("");
  const [cancellationPolicy, setCancellationPolicy] = useState("");
  const [template, setTemplate] = useState<HotelConfirmationTemplate>({
    title: "PHIẾU XÁC NHẬN ĐẶT PHÒNG",
    subtitle: "",
    contactInfo: "",
    checkInPolicy: "",
    checkOutPolicy: "",
    paymentTerms: "Thanh toán 100% tại quầy lễ tân khi nhận phòng.",
    footerNotes: "",
    showLogo: true,
    showPriceBreakdown: true,
  });

  // RoomType edit modal state
  const [editingRoomType, setEditingRoomType] =
    useState<DirectBookingRoomTypeItem | null>(null);
  const [rtListedOnline, setRtListedOnline] = useState(false);
  const [rtDescription, setRtDescription] = useState("");
  const [rtAreaSqm, setRtAreaSqm] = useState("");
  const [rtBedType, setRtBedType] = useState("");
  const [rtBedCount, setRtBedCount] = useState("1");
  const [rtHasSeaView, setRtHasSeaView] = useState(false);
  const [rtAmenitiesText, setRtAmenitiesText] = useState("");
  const [rtImagesText, setRtImagesText] = useState("");

  useEffect(() => {
    if (!configData) return;
    const { config, confirmationTemplate } = configData;
    setSlug(config.slug ?? "");
    setDisplayName(config.displayName ?? hotelName ?? "");
    setCity(config.city ?? "");
    setAddress(config.address ?? "");
    setStarRating(config.starRating ?? 4);
    setHotlinePhone(config.hotlinePhone ?? "");
    setMaxRoomsPerBooking(config.maxRoomsPerBooking ?? 3);
    setDescription(config.description ?? "");
    setThumbnailUrl(config.thumbnailUrl ?? "");
    setGalleryImagesText((config.galleryImages ?? []).join("\n"));
    setCancellationPolicy(config.cancellationPolicy ?? "");
    setTemplate({
      title: confirmationTemplate?.title ?? "PHIẾU XÁC NHẬN ĐẶT PHÒNG",
      subtitle: confirmationTemplate?.subtitle ?? "",
      contactInfo: confirmationTemplate?.contactInfo ?? "",
      checkInPolicy: confirmationTemplate?.checkInPolicy ?? "",
      checkOutPolicy: confirmationTemplate?.checkOutPolicy ?? "",
      paymentTerms:
        confirmationTemplate?.paymentTerms ??
        "Thanh toán 100% tại quầy lễ tân khi nhận phòng.",
      footerNotes: confirmationTemplate?.footerNotes ?? "",
      showLogo: confirmationTemplate?.showLogo ?? true,
      showPriceBreakdown: confirmationTemplate?.showPriceBreakdown ?? true,
    });
  }, [configData, hotelName]);

  const publicUrl = useMemo(() => {
    if (configData?.publicBookingUrl) return configData.publicBookingUrl;
    const activeSlug = configData?.config.slug || slug;
    return `${DEFAULT_BOOKING_WEB_ORIGIN.replace(/\/$/, "")}/hotels/${activeSlug}`;
  }, [configData, slug]);

  const isPublished = Boolean(configData?.config.isPublished);
  const autoAssignRoom = Boolean(configData?.config.autoAssignRoom);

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
      if (!confirmed) return;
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
    if (!confirmed) return;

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

  const handleSaveShowcase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;

    const galleryImages = galleryImagesText
      .split(/[\n,]+/)
      .map((item) => item.trim())
      .filter(Boolean);

    const payload: UpdateDirectBookingConfigInput = {
      slug: slug.trim().toLowerCase(),
      displayName: displayName.trim(),
      city: city.trim(),
      address: address.trim(),
      starRating: Number(starRating),
      hotlinePhone: hotlinePhone.trim() || null,
      maxRoomsPerBooking: Number(maxRoomsPerBooking),
      description: description.trim() || null,
      thumbnailUrl: thumbnailUrl.trim() || null,
      galleryImages,
      cancellationPolicy: cancellationPolicy.trim() || null,
      confirmationTemplate: {
        title: template.title.trim() || "PHIẾU XÁC NHẬN ĐẶT PHÒNG",
        subtitle: template.subtitle?.trim() || null,
        contactInfo: template.contactInfo?.trim() || null,
        checkInPolicy: template.checkInPolicy?.trim() || null,
        checkOutPolicy: template.checkOutPolicy?.trim() || null,
        paymentTerms: template.paymentTerms?.trim() || null,
        footerNotes: template.footerNotes?.trim() || null,
        showLogo: template.showLogo,
        showPriceBreakdown: template.showPriceBreakdown,
      },
    };

    try {
      await updateConfig(payload);
      await showSuccessAlert(
        "Lưu thành công",
        "Đã lưu hồ sơ hiển thị & mẫu phiếu xác nhận.",
      );
    } catch (err) {
      await showErrorAlert(
        extractErrorMessage(err, "Không thể lưu cấu hình Web Đặt Phòng."),
      );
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
    setRtListedOnline(roomType.isListedOnline);
    setRtDescription(roomType.description ?? "");
    setRtAreaSqm(roomType.areaSqm != null ? String(roomType.areaSqm) : "");
    setRtBedType(roomType.bedType ?? "");
    setRtBedCount(roomType.bedCount != null ? String(roomType.bedCount) : "1");
    setRtHasSeaView(Boolean(roomType.hasSeaView));
    setRtAmenitiesText((roomType.amenities ?? []).join(", "));
    setRtImagesText((roomType.images ?? []).join("\n"));
  };

  const handleSaveRoomTypeModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRoomType || !canManage) return;

    const amenities = rtAmenitiesText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const images = rtImagesText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      await updateRoomType(editingRoomType.id, {
        isListedOnline: rtListedOnline,
        description: rtDescription.trim() || null,
        areaSqm: rtAreaSqm.trim() ? Number(rtAreaSqm) : null,
        bedType: rtBedType.trim() || null,
        bedCount: rtBedCount.trim() ? Number(rtBedCount) : null,
        hasSeaView: rtHasSeaView,
        amenities,
        images,
      });
      setEditingRoomType(null);
      await showSuccessAlert(
        "Cập nhật thành công",
        "Đã cập nhật thông tin hạng phòng trực tuyến.",
      );
    } catch (err) {
      await showErrorAlert(
        extractErrorMessage(err, "Không thể lưu thông tin hạng phòng."),
      );
    }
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
            {info.getValue()} khách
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
                  Thanh toán tại quầy (0% cọc)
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

      {/* 3. Hotel Showcase & Confirmation Template Form */}
      <form
        onSubmit={handleSaveShowcase}
        className="rounded-2xl border border-[#e5dcd0] bg-white p-6 shadow-xs space-y-6"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-[#efe8dc] pb-4">
          <div>
            <h3 className="text-lg font-bold text-[#17201b] text-balance">
              Hồ sơ hiển thị & Mẫu phiếu xác nhận đặt phòng
            </h3>
            <p className="text-xs text-[#69726b] text-pretty">
              Thông tin hiển thị công khai trên trang giới thiệu khách sạn và nội dung in trên Phiếu Xác Nhận Đặt Phòng gửi khách.
            </p>
          </div>
          {canManage && (
            <button
              type="submit"
              disabled={isSavingConfig}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#24473d] px-5 py-2.5 text-sm font-bold text-white shadow-xs hover:bg-[#1b362e] transition whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <VsIcon name="save" className="text-base" />
              <span>{isSavingConfig ? "Đang lưu..." : "Lưu cấu hình"}</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          <label className="space-y-1.5 text-sm">
            <span className="block text-xs font-bold text-[#24473d]">
              Đường dẫn (Slug)
            </span>
            <input
              type="text"
              value={slug}
              disabled={!canManage}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="VD: grand-saigon-hotel"
              className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none disabled:bg-slate-50"
            />
          </label>

          <label className="space-y-1.5 text-sm">
            <span className="block text-xs font-bold text-[#24473d]">
              Tên hiển thị trực tuyến
            </span>
            <input
              type="text"
              value={displayName}
              disabled={!canManage}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="VD: Grand Saigon Hotel"
              className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none disabled:bg-slate-50"
            />
          </label>

          <label className="space-y-1.5 text-sm">
            <span className="block text-xs font-bold text-[#24473d]">
              Thành phố / Tỉnh
            </span>
            <input
              type="text"
              value={city}
              disabled={!canManage}
              onChange={(e) => setCity(e.target.value)}
              placeholder="VD: TP. Hồ Chí Minh"
              className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none disabled:bg-slate-50"
            />
          </label>

          <label className="space-y-1.5 text-sm md:col-span-2">
            <span className="block text-xs font-bold text-[#24473d]">
              Địa chỉ hiển thị
            </span>
            <input
              type="text"
              value={address}
              disabled={!canManage}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="VD: 08 Đồng Khởi, Quận 1, TP. Hồ Chí Minh"
              className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none disabled:bg-slate-50"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1.5 text-sm">
              <span className="block text-xs font-bold text-[#24473d]">
                Hạng sao (1–5)
              </span>
              <input
                type="number"
                min={1}
                max={5}
                step={0.5}
                value={starRating}
                disabled={!canManage}
                onChange={(e) => setStarRating(Number(e.target.value))}
                className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none disabled:bg-slate-50"
              />
            </label>

            <label className="space-y-1.5 text-sm">
              <span className="block text-xs font-bold text-[#24473d]">
                Số phòng tối đa / đơn
              </span>
              <input
                type="number"
                min={1}
                max={10}
                value={maxRoomsPerBooking}
                disabled={!canManage}
                onChange={(e) => setMaxRoomsPerBooking(Number(e.target.value))}
                className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none disabled:bg-slate-50"
              />
            </label>
          </div>

          <label className="space-y-1.5 text-sm">
            <span className="block text-xs font-bold text-[#24473d]">
              Hotline lễ tân
            </span>
            <input
              type="text"
              value={hotlinePhone}
              disabled={!canManage}
              onChange={(e) => setHotlinePhone(e.target.value)}
              placeholder="VD: 028 3823 4567"
              className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none disabled:bg-slate-50"
            />
          </label>

          <label className="space-y-1.5 text-sm md:col-span-2">
            <span className="block text-xs font-bold text-[#24473d]">
              URL ảnh đại diện khách sạn
            </span>
            <input
              type="url"
              value={thumbnailUrl}
              disabled={!canManage}
              onChange={(e) => setThumbnailUrl(e.target.value)}
              placeholder="https://..."
              className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none disabled:bg-slate-50"
            />
          </label>

          <label className="space-y-1.5 text-sm md:col-span-2">
            <span className="block text-xs font-bold text-[#24473d]">
              Giới thiệu khách sạn
            </span>
            <textarea
              rows={3}
              value={description}
              disabled={!canManage}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Mô tả không gian, vị trí, điểm nổi bật của khách sạn..."
              className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none disabled:bg-slate-50"
            />
          </label>

          <label className="space-y-1.5 text-sm">
            <span className="block text-xs font-bold text-[#24473d]">
              Thư viện ảnh (mỗi dòng 1 URL)
            </span>
            <textarea
              rows={3}
              value={galleryImagesText}
              disabled={!canManage}
              onChange={(e) => setGalleryImagesText(e.target.value)}
              placeholder="https://..."
              className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none disabled:bg-slate-50"
            />
          </label>

          <label className="space-y-1.5 text-sm md:col-span-3">
            <span className="block text-xs font-bold text-[#24473d]">
              Chính sách hủy phòng
            </span>
            <input
              type="text"
              value={cancellationPolicy}
              disabled={!canManage}
              onChange={(e) => setCancellationPolicy(e.target.value)}
              placeholder="VD: Miễn phí hủy phòng trước ngày nhận phòng."
              className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none disabled:bg-slate-50"
            />
          </label>
        </div>

        {/* Confirmation Template Section */}
        <div className="border-t border-[#efe8dc] pt-5 space-y-4">
          <h4 className="text-base font-bold text-[#17201b] text-balance">
            Nội dung Phiếu Xác Nhận Đặt Phòng
          </h4>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <label className="space-y-1.5 text-sm">
              <span className="block text-xs font-bold text-[#24473d]">
                Tiêu đề phiếu
              </span>
              <input
                type="text"
                value={template.title}
                disabled={!canManage}
                onChange={(e) =>
                  setTemplate((prev) => ({ ...prev, title: e.target.value }))
                }
                className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none disabled:bg-slate-50"
              />
            </label>

            <label className="space-y-1.5 text-sm">
              <span className="block text-xs font-bold text-[#24473d]">
                Phụ đề / Slogan
              </span>
              <input
                type="text"
                value={template.subtitle ?? ""}
                disabled={!canManage}
                onChange={(e) =>
                  setTemplate((prev) => ({ ...prev, subtitle: e.target.value }))
                }
                placeholder="VD: Hân hạnh được đón tiếp quý khách"
                className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none disabled:bg-slate-50"
              />
            </label>

            <label className="space-y-1.5 text-sm">
              <span className="block text-xs font-bold text-[#24473d]">
                Chính sách nhận phòng (Check-in)
              </span>
              <input
                type="text"
                value={template.checkInPolicy ?? ""}
                disabled={!canManage}
                onChange={(e) =>
                  setTemplate((prev) => ({
                    ...prev,
                    checkInPolicy: e.target.value,
                  }))
                }
                placeholder="VD: Nhận phòng từ 14:00, mang theo CCCD/Hộ chiếu"
                className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none disabled:bg-slate-50"
              />
            </label>

            <label className="space-y-1.5 text-sm">
              <span className="block text-xs font-bold text-[#24473d]">
                Chính sách trả phòng (Check-out)
              </span>
              <input
                type="text"
                value={template.checkOutPolicy ?? ""}
                disabled={!canManage}
                onChange={(e) =>
                  setTemplate((prev) => ({
                    ...prev,
                    checkOutPolicy: e.target.value,
                  }))
                }
                placeholder="VD: Trả phòng trước 12:00 trưa"
                className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none disabled:bg-slate-50"
              />
            </label>

            <label className="space-y-1.5 text-sm">
              <span className="block text-xs font-bold text-[#24473d]">
                Điều khoản thanh toán
              </span>
              <input
                type="text"
                value={template.paymentTerms ?? ""}
                disabled={!canManage}
                onChange={(e) =>
                  setTemplate((prev) => ({
                    ...prev,
                    paymentTerms: e.target.value,
                  }))
                }
                className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none disabled:bg-slate-50"
              />
            </label>

            <label className="space-y-1.5 text-sm">
              <span className="block text-xs font-bold text-[#24473d]">
                Thông tin liên hệ hỗ trợ
              </span>
              <input
                type="text"
                value={template.contactInfo ?? ""}
                disabled={!canManage}
                onChange={(e) =>
                  setTemplate((prev) => ({
                    ...prev,
                    contactInfo: e.target.value,
                  }))
                }
                placeholder="VD: Lễ tân 24/7 — 028 3823 4567"
                className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none disabled:bg-slate-50"
              />
            </label>

            <label className="space-y-1.5 text-sm md:col-span-2">
              <span className="block text-xs font-bold text-[#24473d]">
                Ghi chú chân phiếu
              </span>
              <textarea
                rows={2}
                value={template.footerNotes ?? ""}
                disabled={!canManage}
                onChange={(e) =>
                  setTemplate((prev) => ({
                    ...prev,
                    footerNotes: e.target.value,
                  }))
                }
                placeholder="Lưu ý thêm cho khách hàng khi đến nhận phòng..."
                className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none disabled:bg-slate-50"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-6 pt-1">
            <label className="inline-flex items-center gap-2 text-sm font-medium text-[#17201b] cursor-pointer">
              <input
                type="checkbox"
                checked={template.showLogo}
                disabled={!canManage}
                onChange={(e) =>
                  setTemplate((prev) => ({
                    ...prev,
                    showLogo: e.target.checked,
                  }))
                }
                className="h-4 w-4 rounded border-[#d8cbb6] text-[#24473d]"
              />
              <span>Hiển thị biểu trưng khách sạn trên phiếu</span>
            </label>

            <label className="inline-flex items-center gap-2 text-sm font-medium text-[#17201b] cursor-pointer">
              <input
                type="checkbox"
                checked={template.showPriceBreakdown}
                disabled={!canManage}
                onChange={(e) =>
                  setTemplate((prev) => ({
                    ...prev,
                    showPriceBreakdown: e.target.checked,
                  }))
                }
                className="h-4 w-4 rounded border-[#d8cbb6] text-[#24473d]"
              />
              <span>Hiển thị bảng giá chi tiết từng đêm</span>
            </label>
          </div>
        </div>
      </form>

      {/* 4. Direct Booking Orders Mini-List */}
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
                      {order.bookingCode}
                    </td>
                    <td className="px-4 py-3 font-semibold text-[#17201b]">
                      {order.guestName}
                    </td>
                    <td className="px-4 py-3 text-[#4a554e]">
                      {order.roomType || "—"}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#4a554e] whitespace-nowrap">
                      {formatDate(order.checkInDate)} →{" "}
                      {formatDate(order.checkOutDate)}
                    </td>
                    <td className="px-4 py-3 font-bold text-[#7d603a] whitespace-nowrap">
                      {formatVnd(order.totalAmount)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="inline-flex items-center rounded-full border border-[#e4c497] bg-[#f5ebe0] px-2.5 py-0.5 text-xs font-bold text-[#473318] whitespace-nowrap">
                        {order.status}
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
      {editingRoomType && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-rt-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-5 md:p-6 backdrop-blur-xs overflow-y-auto"
        >
          <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-[#efe8dc] pb-4">
              <div>
                <h3
                  id="edit-rt-modal-title"
                  className="text-xl font-bold text-[#17201b] text-balance"
                >
                  Cấu hình hiển thị trực tuyến: {editingRoomType.name}
                </h3>
                <p className="mt-1 text-xs text-[#69726b] text-pretty">
                  Thông tin mô tả, tiện nghi và hình ảnh hiển thị cho hạng phòng này trên VietSage Booking.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRoomType(null)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                aria-label="Đóng hộp thoại"
              >
                <VsIcon name="close" className="text-lg" />
              </button>
            </div>

            <form onSubmit={handleSaveRoomTypeModal} className="space-y-4">
              <div className="flex flex-wrap items-center gap-6 rounded-xl border border-[#e5dcd0] bg-[#fbf8f2] p-4">
                <label className="inline-flex items-center gap-2 text-sm font-bold text-[#17201b] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rtListedOnline}
                    disabled={!canManage}
                    onChange={(e) => setRtListedOnline(e.target.checked)}
                    className="h-4 w-4 rounded border-[#d8cbb6] text-[#24473d]"
                  />
                  <span>Mở bán hạng phòng này trên Web Đặt Phòng</span>
                </label>

                <label className="inline-flex items-center gap-2 text-sm font-medium text-[#17201b] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rtHasSeaView}
                    disabled={!canManage}
                    onChange={(e) => setRtHasSeaView(e.target.checked)}
                    className="h-4 w-4 rounded border-[#d8cbb6] text-[#24473d]"
                  />
                  <span>Có hướng biển / tầm nhìn đẹp</span>
                </label>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <label className="space-y-1.5 text-sm">
                  <span className="block text-xs font-bold text-[#24473d]">
                    Diện tích (m²)
                  </span>
                  <input
                    type="number"
                    min={1}
                    value={rtAreaSqm}
                    disabled={!canManage}
                    onChange={(e) => setRtAreaSqm(e.target.value)}
                    placeholder="VD: 32"
                    className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none"
                  />
                </label>

                <label className="space-y-1.5 text-sm">
                  <span className="block text-xs font-bold text-[#24473d]">
                    Loại giường
                  </span>
                  <input
                    type="text"
                    value={rtBedType}
                    disabled={!canManage}
                    onChange={(e) => setRtBedType(e.target.value)}
                    placeholder="VD: 1 Giường King"
                    className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none"
                  />
                </label>

                <label className="space-y-1.5 text-sm">
                  <span className="block text-xs font-bold text-[#24473d]">
                    Số lượng giường
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={rtBedCount}
                    disabled={!canManage}
                    onChange={(e) => setRtBedCount(e.target.value)}
                    className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none"
                  />
                </label>
              </div>

              <label className="block space-y-1.5 text-sm">
                <span className="block text-xs font-bold text-[#24473d]">
                  Mô tả hạng phòng
                </span>
                <textarea
                  rows={3}
                  value={rtDescription}
                  disabled={!canManage}
                  onChange={(e) => setRtDescription(e.target.value)}
                  placeholder="Mô tả không gian, ban công, nội thất..."
                  className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5 text-sm">
                <span className="block text-xs font-bold text-[#24473d]">
                  Tiện nghi nổi bật (phân cách bằng dấu phẩy)
                </span>
                <input
                  type="text"
                  value={rtAmenitiesText}
                  disabled={!canManage}
                  onChange={(e) => setRtAmenitiesText(e.target.value)}
                  placeholder="VD: Wi-Fi tốc độ cao, Bồn tắm, Ban công riêng, TV 55 inch"
                  className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5 text-sm">
                <span className="block text-xs font-bold text-[#24473d]">
                  Danh sách URL hình ảnh (mỗi dòng 1 URL)
                </span>
                <textarea
                  rows={3}
                  value={rtImagesText}
                  disabled={!canManage}
                  onChange={(e) => setRtImagesText(e.target.value)}
                  placeholder="https://..."
                  className="w-full rounded-xl border border-[#d8cbb6] bg-white px-3.5 py-2.5 text-sm text-[#17201b] focus:border-[#24473d] focus:outline-none"
                />
              </label>

              <div className="flex items-center justify-end gap-3 border-t border-[#efe8dc] pt-4">
                <button
                  type="button"
                  onClick={() => setEditingRoomType(null)}
                  className="inline-flex min-h-11 items-center rounded-xl border border-slate-200 bg-slate-50 px-5 text-sm font-bold text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                >
                  Đóng
                </button>
                {canManage && (
                  <button
                    type="submit"
                    disabled={isSavingRoomType}
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#24473d] px-6 text-sm font-bold text-white hover:bg-[#1b362e] transition cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    <VsIcon name="save" className="text-base" />
                    <span>
                      {isSavingRoomType ? "Đang lưu..." : "Lưu hạng phòng"}
                    </span>
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
