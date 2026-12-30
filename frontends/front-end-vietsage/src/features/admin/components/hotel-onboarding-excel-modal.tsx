"use client";

import { useMemo, useRef, useState, type ChangeEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import {
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
  showWarningAlert,
} from "@/libs/swal";
import { hotelOnboardingExcelResource } from "../resources/hotel-onboarding-excel-resource";
import {
  ONBOARDING_PROPERTY_TYPES,
  type OnboardingAccountRole,
  type OnboardingEditablePayload,
  type OnboardingExcelCommitResponse,
  type OnboardingExcelPreviewResponse,
  type OnboardingExcelTemplateResponse,
} from "../types/hotel-onboarding-excel-contract";

const MAX_FILE_BYTES = 5 * 1024 * 1024;

function triggerBase64Download(template: OnboardingExcelTemplateResponse) {
  const binary = atob(template.base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: template.mimeType }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = template.fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const base64 = result.includes(",") ? result.slice(result.indexOf(",") + 1) : result;
      if (!base64) {
        reject(new Error("Không thể đọc nội dung file Excel."));
        return;
      }
      resolve(base64);
    };
    reader.onerror = () => reject(new Error("Lỗi khi đọc file Excel từ máy tính."));
    reader.readAsDataURL(file);
  });
}

type PreviewTab = "hotel" | "accounts" | "rooms" | "bookings" | "issues";

const bookingColumns = [
  ["roomNumber", "Phòng"],
  ["guestDisplayName", "Tên khách"],
  ["guestPhone", "Điện thoại"],
  ["checkIn", "Nhận phòng"],
  ["checkOut", "Trả phòng"],
  ["guestCount", "Số khách"],
  ["nightlyRate", "Giá mỗi đêm (đ)"],
  ["notes", "Ghi chú"],
] as const;

interface HotelOnboardingExcelModalProps {
  open: boolean;
  onClose: () => void;
  onCompleted: () => void;
}

export function HotelOnboardingExcelModal({
  open,
  onClose,
  onCompleted,
}: HotelOnboardingExcelModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const resource = useMemo(() => hotelOnboardingExcelResource.bind({}), []);

  const templateMutation = useMutation(resource.mutations.downloadTemplate.options());
  const previewMutation = useMutation(resource.mutations.preview.options());
  const commitMutation = useMutation(resource.mutations.commit.options());

  const [preview, setPreview] = useState<OnboardingExcelPreviewResponse | null>(null);
  const [draft, setDraft] = useState<OnboardingEditablePayload | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [activeTab, setActiveTab] = useState<PreviewTab>("hotel");
  const [skipInvalidRoomRows, setSkipInvalidRoomRows] = useState(false);
  const [commitResult, setCommitResult] = useState<OnboardingExcelCommitResponse | null>(null);
  const [copiedCredentials, setCopiedCredentials] = useState(false);

  if (!open) return null;

  const isBusy =
    templateMutation.isPending || previewMutation.isPending || commitMutation.isPending;

  const handleReset = () => {
    setPreview(null);
    setDraft(null);
    setIsDirty(false);
    setActiveTab("hotel");
    setSkipInvalidRoomRows(false);
    setCommitResult(null);
    setCopiedCredentials(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleClose = () => {
    if (isBusy) return;
    handleReset();
    onClose();
  };

  const handleDownloadTemplate = async () => {
    try {
      const tpl = await templateMutation.mutateAsync(undefined);
      triggerBase64Download(tpl);
      await showSuccessAlert(
        "Tải file mẫu thành công",
        `Đã tải xuống file mẫu "${tpl.fileName}".`,
      );
    } catch (error) {
      await showErrorAlert(
        "Không thể tải file mẫu",
        error instanceof Error ? error.message : "Không thể tải file Excel mẫu.",
      );
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!file.name.toLowerCase().endsWith(".xlsx")) {
      await showErrorAlert("Định dạng chưa hỗ trợ", "Chỉ hỗ trợ file Excel định dạng .xlsx.");
      event.target.value = "";
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      await showErrorAlert("Dung lượng quá lớn", "Dung lượng file Excel vượt quá giới hạn 5MB.");
      event.target.value = "";
      return;
    }

    try {
      const fileBase64 = await readFileAsBase64(file);
      const result = await previewMutation.mutateAsync({
        fileName: file.name,
        fileBase64,
      });
      setPreview(result);
      setDraft(result.payload);
      setIsDirty(false);
      setSkipInvalidRoomRows(false);
      setCommitResult(null);
      setActiveTab(result.summary.errorCount > 0 ? "issues" : "hotel");
      const bookingCount = result.payload.bookingRows?.length ?? 0;
      if (result.summary.errorCount > 0 || result.summary.warningCount > 0) {
        await showWarningAlert(
          "Cần kiểm tra lại dữ liệu Excel",
          `Đã đọc ${result.payload.accounts.length} tài khoản, ${result.summary.totalRooms} phòng và ${bookingCount} lượt đặt phòng. Phát hiện ${result.summary.errorCount} lỗi và ${result.summary.warningCount} cảnh báo.`,
        );
      } else {
        await showSuccessAlert(
          "Đọc file onboarding thành công",
          `Sẵn sàng khởi tạo ${result.payload.hotel.name} với ${result.payload.accounts.length} tài khoản, ${result.summary.totalRooms} phòng và ${bookingCount} lượt đặt phòng.`,
        );
      }
    } catch (error) {
      await showErrorAlert(
        "Không thể đọc file Excel",
        error instanceof Error ? error.message : "Không thể phân tích file Excel onboarding.",
      );
    }
  };

  const handleRevalidateDraft = async () => {
    if (!draft) return;
    try {
      const result = await previewMutation.mutateAsync({ payload: draft });
      setPreview(result);
      setDraft(result.payload);
      setIsDirty(false);
      if (!result.summary.canCommitPartial) setSkipInvalidRoomRows(false);
      if (result.summary.errorCount > 0) {
        setActiveTab("issues");
        await showWarningAlert(
          "Vẫn còn lỗi cần xử lý",
          `Phát hiện ${result.summary.errorCount} lỗi và ${result.summary.warningCount} cảnh báo. Vui lòng xem chi tiết ở tab Lỗi & Cảnh báo.`,
        );
      } else {
        await showSuccessAlert(
          "Kiểm tra lại dữ liệu hợp lệ",
          "Dữ liệu khách sạn, tài khoản và phòng đã hợp lệ để khởi tạo.",
        );
      }
    } catch (error) {
      await showErrorAlert(
        "Không thể kiểm tra lại dữ liệu",
        error instanceof Error ? error.message : "Không thể kiểm tra lại dữ liệu.",
      );
    }
  };

  const handleCommit = async () => {
    if (!draft) return;
    const validRoomCount = skipInvalidRoomRows
      ? (preview?.summary.validRoomRowCount ?? draft.roomRows.length)
      : (preview?.summary.totalRooms ?? draft.roomRows.length);
    const decision = await showConfirmDialog({
      title: "Xác nhận khởi tạo khách sạn từ Excel",
      details: [
        { label: "Tên cơ sở", value: draft.hotel.name },
        { label: "Số tài khoản", value: draft.accounts.length },
        { label: "Số phòng", value: validRoomCount },
        { label: "Lượt đặt phòng", value: draft.bookingRows?.length ?? 0 },
      ],
      confirmText: "Khởi tạo ngay",
      cancelText: "Quay lại",
      reverseButtons: false,
    });
    if (!decision.isConfirmed) return;

    try {
      const result = await commitMutation.mutateAsync({
        payload: draft,
        skipInvalidRoomRows,
      });
      setCommitResult(result);
      onCompleted();
      await showSuccessAlert(
        "Khởi tạo khách sạn thành công",
        `Đã tạo cơ sở ${result.hotel.name} cùng ${result.summary.accountsCreated} tài khoản, ${result.summary.roomsCreated} phòng và ${result.createdBookingCount ?? 0} lượt đặt phòng.`,
      );
    } catch (error) {
      await showErrorAlert(
        "Khởi tạo khách sạn thất bại",
        error instanceof Error ? error.message : "Không thể khởi tạo khách sạn từ dữ liệu này.",
      );
    }
  };

  const handleCopyCredentials = async () => {
    if (!commitResult) return;
    const lines = [
      `THÔNG TIN BÀN GIAO VIETSAGE SMART PMS`,
      `Cơ sở lưu trú: ${commitResult.hotel.name}`,
      `Số phòng đã khởi tạo: ${commitResult.summary.roomsCreated} (${commitResult.summary.roomTypesCreated} loại phòng)`,
      `Số lượt đặt phòng đã nhập: ${commitResult.createdBookingCount ?? 0}`,
      ``,
      `TÀI KHOẢN ĐĂNG NHẬP:`,
      ...commitResult.createdAccounts.map(
        (acc, idx) =>
          `${idx + 1}. [${acc.roleLabel}] ${acc.fullName} | Email: ${acc.email} | Mật khẩu tạm: ${acc.temporaryPassword}`,
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedCredentials(true);
      setTimeout(() => setCopiedCredentials(false), 2500);
      await showSuccessAlert(
        "Đã sao chép thông tin bàn giao",
        "Thông tin đăng nhập và tóm tắt khởi tạo đã được sao chép vào bộ nhớ tạm.",
      );
    } catch {
      await showErrorAlert(
        "Không thể sao chép tự động",
        "Vui lòng bôi đen và copy thủ công thông tin bàn giao.",
      );
    }
  };

  const updateDraft = (updater: (prev: OnboardingEditablePayload) => OnboardingEditablePayload) => {
    setDraft((prev) => (prev ? updater(prev) : prev));
    setIsDirty(true);
  };

  const issueFieldSet = new Set(
    (preview?.issues ?? [])
      .filter((i) => i.severity === "error" && i.field)
      .map((i) => i.field as string),
  );

  const bookings = draft?.bookingRows ?? [];
  const bookingErrors = (preview?.issues ?? []).filter(
    (issue) => issue.sheet === "4_DatPhong" && issue.severity === "error",
  );
  const invalidBookings = new Set(bookingErrors.map((issue) => issue.row));
  const mustRevalidate = isDirty && (bookings.length > 0 || bookingErrors.length > 0);
  const canSubmit =
    Boolean(draft) &&
    !isBusy &&
    !mustRevalidate &&
    bookingErrors.length === 0 &&
    (isDirty ||
      Boolean(preview?.summary.canCommitAll) ||
      (skipInvalidRoomRows && Boolean(preview?.summary.canCommitPartial)));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-excel-modal-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-[#183e35] px-6 py-4 text-white">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#e8b363]">
              Onboarding nhanh từ Excel
            </p>
            <h2
              id="onboarding-excel-modal-title"
              className="mt-0.5 text-lg font-bold text-balance text-white"
            >
              Xuất phiếu mẫu &amp; Khởi tạo khách sạn trọn gói
            </h2>
            <p className="mt-0.5 text-xs text-pretty text-emerald-100/90">
              Khởi tạo cơ sở, tài khoản, sơ đồ phòng và nhập các đặt phòng sắp tới từ một file Excel (.xlsx).
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={isBusy}
            aria-label="Đóng hộp thoại"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-emerald-100 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50"
          >
            <VsIcon name="close" className="text-xl" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Step 3: Commit Result */}
          {commitResult ? (
            <div className="space-y-5">
              <div className="flex flex-col gap-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-800 px-3 py-1 text-xs font-semibold whitespace-nowrap text-white">
                    <VsIcon name="check_circle" className="text-sm" />
                    Khởi tạo hoàn tất
                  </span>
                  <h3 className="mt-2 text-lg font-bold text-balance text-slate-900">
                    {commitResult.hotel.name}
                  </h3>
                  {commitResult.hotel.province ? (
                    <p className="mt-1 text-sm text-pretty text-slate-700">
                      {commitResult.hotel.province}
                    </p>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={handleCopyCredentials}
                  className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#24473d] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1a352d]"
                >
                  <VsIcon name={copiedCredentials ? "check" : "content_copy"} className="text-base" />
                  {copiedCredentials ? "Đã sao chép" : "Sao chép thông tin bàn giao"}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-sm font-medium text-slate-600">Đặt phòng đã nhập</p>
                  <p className="mt-1 text-2xl font-bold text-emerald-800">
                    {commitResult.createdBookingCount ?? 0}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-xs font-medium text-slate-600">Tài khoản đã tạo</p>
                  <p className="mt-1 text-2xl font-bold text-slate-900">
                    {commitResult.summary.accountsCreated}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-xs font-medium text-slate-600">Loại phòng</p>
                  <p className="mt-1 text-2xl font-bold text-slate-900">
                    {commitResult.summary.roomTypesCreated}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-xs font-medium text-slate-600">Phòng đã khởi tạo</p>
                  <p className="mt-1 text-2xl font-bold text-emerald-800">
                    {commitResult.summary.roomsCreated}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-xs font-medium text-slate-600">Dòng phòng bỏ qua</p>
                  <p className="mt-1 text-2xl font-bold text-amber-700">
                    {commitResult.summary.skippedRoomRowsCount}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-balance text-slate-900">
                    Thông tin tài khoản bàn giao (hiển thị một lần)
                  </h4>
                  <span className="text-xs text-slate-600">
                    Gửi cho chủ cơ sở để đăng nhập và đổi mật khẩu
                  </span>
                </div>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                      <tr>
                        <th className="px-4 py-3">Vai trò</th>
                        <th className="px-4 py-3">Họ và tên</th>
                        <th className="px-4 py-3">Email đăng nhập</th>
                        <th className="px-4 py-3">Mật khẩu tạm</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {commitResult.createdAccounts.map((acc) => (
                        <tr key={acc.userId}>
                          <td className="px-4 py-3">
                            <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap text-emerald-900">
                              {acc.roleLabel}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-900">{acc.fullName}</td>
                          <td className="px-4 py-3 text-slate-700">{acc.email}</td>
                          <td className="px-4 py-3 font-mono font-semibold text-slate-900">
                            {acc.temporaryPassword}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {commitResult.skippedRoomRows.length > 0 ? (
                <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 p-4">
                  <h4 className="text-sm font-bold text-balance text-amber-950">
                    Các dòng phòng bị bỏ qua ({commitResult.skippedRoomRows.length})
                  </h4>
                  <ul className="space-y-1.5 text-xs text-pretty text-amber-900">
                    {commitResult.skippedRoomRows.map((row) => (
                      <li key={row.rowNumber}>
                        <span className="font-semibold">Dòng {row.rowNumber}:</span>{" "}
                        {row.roomTypeName || "(Thiếu loại phòng)"} — {row.roomNumbersRaw || "(Thiếu số phòng)"} —{" "}
                        {row.reasons.join("; ")}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : !preview || !draft ? (
            /* Step 1: Download Template & Upload File */
            <div className="grid gap-5 md:grid-cols-2">
              <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-5">
                <div className="space-y-3">
                  <span className="inline-flex rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold whitespace-nowrap text-emerald-900">
                    Bước 1 • Xuất file mẫu
                  </span>
                  <h3 className="text-base font-bold text-balance text-slate-900">
                    Tải Phiếu Onboarding Excel chuẩn VietSage
                  </h3>
                  <p className="text-sm text-pretty text-slate-600">
                    File mẫu có 4 trang tính. Có thể để trống trang cuối nếu chưa có đặt phòng.
                  </p>
                  <ul className="space-y-1.5 text-xs text-slate-700">
                    <li className="flex items-center gap-2">
                      <VsIcon name="check" className="text-sm text-emerald-700" />
                      <span><strong>1_CoSoLuuTru:</strong> Tên cơ sở, loại hình, địa chỉ, quy mô.</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <VsIcon name="check" className="text-sm text-emerald-700" />
                      <span><strong>2_TaiKhoan:</strong> Chủ sở hữu và lễ tân ban đầu.</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <VsIcon name="check" className="text-sm text-emerald-700" />
                      <span><strong>3_SoDoPhong:</strong> Loại phòng, tầng, số phòng (hỗ trợ 201-205), giá/đêm.</span>
                    </li>
                    <li className="flex items-center gap-2 text-base">
                      <VsIcon name="check" className="text-sm text-emerald-700" />
                      <span><strong>4_DatPhong</strong> — Mỗi dòng ghi một lượt đặt phòng sắp tới. Dùng số phòng ở trang 3 và nhập giờ nhận, trả theo giờ Việt Nam (dd/MM/yyyy HH:mm).</span>
                    </li>
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  disabled={isBusy}
                  className="mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-[#24473d] bg-white px-4 py-2.5 text-sm font-semibold text-[#24473d] transition-colors hover:bg-[#faf6ef] disabled:opacity-50"
                >
                  <VsIcon name="download" className="text-lg" />
                  {templateMutation.isPending ? "Đang tạo file mẫu..." : "Tải file Excel mẫu (.xlsx)"}
                </button>
              </div>

              <div className="flex flex-col justify-between rounded-xl border-2 border-dashed border-emerald-700/35 bg-emerald-50/30 p-5">
                <div className="space-y-3">
                  <span className="inline-flex rounded-full bg-[#24473d] px-3 py-1 text-xs font-semibold whitespace-nowrap text-white">
                    Bước 2 • Tải lên &amp; Xem trước
                  </span>
                  <h3 className="text-base font-bold text-balance text-slate-900">
                    Tải file Excel khách hàng đã điền
                  </h3>
                  <p className="text-sm text-pretty text-slate-600">
                    Hệ thống tự động kiểm tra từng ô dữ liệu. Nếu đủ chuẩn sẽ khởi tạo toàn bộ trong 1 lần bấm; nếu thiếu 1 vài ô/cột, bạn có thể gõ bổ sung trực tiếp ngay trên màn hình xem trước.
                  </p>
                </div>

                <div className="mt-5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isBusy}
                    className="inline-flex min-h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#24473d] px-4 py-2.5 text-sm font-semibold text-[#fff8e8] shadow-sm transition-colors hover:bg-[#1a352d] disabled:opacity-50"
                  >
                    <VsIcon name="upload_file" className="text-lg text-[#e8b363]" />
                    {previewMutation.isPending ? "Đang phân tích file Excel..." : "Chọn file Excel (.xlsx)"}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            /* Step 2: Interactive Preview & Inline Fix */
            <div className="space-y-4">
              {/* Top summary bar */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-medium text-slate-600">Cơ sở lưu trú</p>
                  <p className="mt-1 truncate text-sm font-bold text-slate-900">
                    {draft.hotel.name || "Chưa nhập tên"}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-medium text-slate-600">Tài khoản</p>
                  <p className="mt-1 text-sm font-bold text-slate-900">
                    {preview.summary.ownerCount} Chủ • {preview.summary.receptionistCount} Lễ tân
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-medium text-slate-600">Sơ đồ phòng</p>
                  <p className="mt-1 text-sm font-bold text-emerald-800">
                    {preview.summary.totalRooms} phòng ({preview.summary.roomTypeCount} loại)
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-medium text-slate-600">Cảnh báo nhẹ</p>
                  <p className="mt-1 text-sm font-bold text-amber-700">
                    {preview.summary.warningCount} mục
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-medium text-slate-600">Lỗi cần bổ sung</p>
                  <p
                    className={`mt-1 text-sm font-bold ${
                      preview.summary.errorCount > 0 ? "text-rose-700" : "text-emerald-700"
                    }`}
                  >
                    {preview.summary.errorCount} lỗi
                  </p>
                </div>
              </div>

              {/* Tabs & Re-validate */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: "hotel", label: "1. Cơ sở lưu trú" },
                      { id: "accounts", label: `2. Tài khoản (${draft.accounts.length})` },
                      { id: "rooms", label: `3. Sơ đồ phòng (${draft.roomRows.length} dòng)` },
                      { id: "bookings", label: `4. Đặt phòng (${bookings.length})` },
                      {
                        id: "issues",
                        label: `Lỗi & Cảnh báo (${preview.issues.length})`,
                      },
                    ] as Array<{ id: PreviewTab; label: string }>
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`min-h-11 rounded-lg px-3 py-1.5 text-base font-semibold whitespace-nowrap transition-colors ${
                        activeTab === tab.id
                          ? "bg-[#24473d] text-white"
                          : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  {isDirty ? (
                    <button
                      type="button"
                      onClick={handleRevalidateDraft}
                      disabled={isBusy}
                      className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-700 bg-emerald-50 px-3 py-1.5 text-base font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
                    >
                      <VsIcon name="refresh" className="text-sm" />
                      Kiểm tra lại dữ liệu
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={handleReset}
                    disabled={isBusy}
                    className="inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Chọn file khác
                  </button>
                </div>
              </div>

              {/* Tab 1: Hotel Info */}
              {activeTab === "hotel" ? (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <label className="space-y-1">
                    <span className="block text-xs font-semibold text-slate-700">
                      Tên cơ sở lưu trú <span className="text-rose-600">*</span>
                    </span>
                    <input
                      type="text"
                      value={draft.hotel.name}
                      onChange={(e) =>
                        updateDraft((prev) => ({
                          ...prev,
                          hotel: { ...prev.hotel, name: e.target.value },
                        }))
                      }
                      placeholder="VD: Khách sạn Grand Saigon"
                      className={`min-h-10 w-full rounded-lg border px-3 py-2 text-sm text-slate-900 outline-none focus:ring-2 ${
                        issueFieldSet.has("hotel.name")
                          ? "border-rose-500 bg-rose-50/40 focus:ring-rose-500/20"
                          : "border-slate-300 bg-white focus:border-emerald-700 focus:ring-emerald-700/20"
                      }`}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="block text-xs font-semibold text-slate-700">Loại hình</span>
                    <select
                      value={draft.hotel.propertyType}
                      onChange={(e) =>
                        updateDraft((prev) => ({
                          ...prev,
                          hotel: { ...prev.hotel, propertyType: e.target.value },
                        }))
                      }
                      className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/20"
                    >
                      <option value="">-- Chọn loại hình --</option>
                      {ONBOARDING_PROPERTY_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {type}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="block text-xs font-semibold text-slate-700">Tỉnh / Thành phố</span>
                    <input
                      type="text"
                      value={draft.hotel.province}
                      onChange={(e) =>
                        updateDraft((prev) => ({
                          ...prev,
                          hotel: { ...prev.hotel, province: e.target.value },
                        }))
                      }
                      placeholder="VD: TP. Hồ Chí Minh"
                      className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/20"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="block text-xs font-semibold text-slate-700">Phường / Xã</span>
                    <input
                      type="text"
                      value={draft.hotel.area}
                      onChange={(e) =>
                        updateDraft((prev) => ({
                          ...prev,
                          hotel: { ...prev.hotel, area: e.target.value },
                        }))
                      }
                      placeholder="VD: Phường Bến Nghé"
                      className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/20"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="block text-xs font-semibold text-slate-700">Địa chỉ</span>
                    <input
                      type="text"
                      value={draft.hotel.address}
                      onChange={(e) =>
                        updateDraft((prev) => ({
                          ...prev,
                          hotel: { ...prev.hotel, address: e.target.value },
                        }))
                      }
                      placeholder="Số nhà, tên đường"
                      className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/20"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="block text-xs font-semibold text-slate-700">Điện thoại / Hotline</span>
                    <input
                      type="text"
                      value={draft.hotel.hotlinePhone}
                      onChange={(e) =>
                        updateDraft((prev) => ({
                          ...prev,
                          hotel: { ...prev.hotel, hotlinePhone: e.target.value },
                        }))
                      }
                      placeholder="VD: 0901234567"
                      className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/20"
                    />
                  </label>
                </div>
              ) : null}

              {/* Tab 2: Accounts */}
              {activeTab === "accounts" ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-pretty text-slate-600">
                      Bổ sung hoặc chỉnh sửa trực tiếp các ô thiếu. Cần tối thiểu 1 Chủ sở hữu có Email hợp lệ.
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft((prev) => ({
                          ...prev,
                          accounts: [
                            ...prev.accounts,
                            {
                              rowNumber:
                                prev.accounts.reduce((m, r) => Math.max(m, r.rowNumber), 0) + 1,
                              role:
                                prev.accounts.some((a) => a.role === "TENANT_OWNER")
                                  ? "HOTEL_FRONTDESK"
                                  : "TENANT_OWNER",
                              fullName: "",
                              phone: "",
                              email: "",
                            },
                          ],
                        }))
                      }
                      className="inline-flex min-h-9 items-center gap-1 whitespace-nowrap rounded-lg border border-emerald-700 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
                    >
                      <VsIcon name="add" className="text-sm" />
                      Thêm tài khoản
                    </button>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                        <tr>
                          <th className="px-3 py-2.5">Vai trò</th>
                          <th className="px-3 py-2.5">Họ và tên</th>
                          <th className="px-3 py-2.5">Điện thoại</th>
                          <th className="px-3 py-2.5">Email đăng nhập</th>
                          <th className="w-12 px-3 py-2.5 text-center">Xóa</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {draft.accounts.map((acc, idx) => (
                          <tr key={acc.rowNumber}>
                            <td className="px-3 py-2">
                              <select
                                value={acc.role}
                                onChange={(e) =>
                                  updateDraft((prev) => ({
                                    ...prev,
                                    accounts: prev.accounts.map((item, i) =>
                                      i === idx
                                        ? { ...item, role: e.target.value as OnboardingAccountRole }
                                        : item,
                                    ),
                                  }))
                                }
                                className="min-h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                              >
                                <option value="TENANT_OWNER">Chủ sở hữu</option>
                                <option value="HOTEL_FRONTDESK">Lễ tân</option>
                              </select>
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="text"
                                value={acc.fullName}
                                onChange={(e) =>
                                  updateDraft((prev) => ({
                                    ...prev,
                                    accounts: prev.accounts.map((item, i) =>
                                      i === idx ? { ...item, fullName: e.target.value } : item,
                                    ),
                                  }))
                                }
                                placeholder="Nhập họ tên"
                                className={`min-h-9 w-full rounded-lg border px-2.5 py-1.5 text-xs ${
                                  issueFieldSet.has(`accounts.${acc.rowNumber}.fullName`)
                                    ? "border-rose-500 bg-rose-50/40"
                                    : "border-slate-300 bg-white"
                                }`}
                              />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="text"
                                value={acc.phone}
                                onChange={(e) =>
                                  updateDraft((prev) => ({
                                    ...prev,
                                    accounts: prev.accounts.map((item, i) =>
                                      i === idx ? { ...item, phone: e.target.value } : item,
                                    ),
                                  }))
                                }
                                placeholder="Số điện thoại"
                                className="min-h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="email"
                                value={acc.email}
                                onChange={(e) =>
                                  updateDraft((prev) => ({
                                    ...prev,
                                    accounts: prev.accounts.map((item, i) =>
                                      i === idx ? { ...item, email: e.target.value } : item,
                                    ),
                                  }))
                                }
                                placeholder="email@khachsan.vn"
                                className={`min-h-9 w-full rounded-lg border px-2.5 py-1.5 text-xs ${
                                  issueFieldSet.has(`accounts.${acc.rowNumber}.email`)
                                    ? "border-rose-500 bg-rose-50/40"
                                    : "border-slate-300 bg-white"
                                }`}
                              />
                            </td>
                            <td className="px-3 py-2 text-center">
                              <button
                                type="button"
                                onClick={() =>
                                  updateDraft((prev) => ({
                                    ...prev,
                                    accounts: prev.accounts.filter((_, i) => i !== idx),
                                  }))
                                }
                                aria-label="Xóa dòng tài khoản"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                              >
                                <VsIcon name="delete" className="text-base" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}

              {/* Tab 3: Room Rows */}
              {activeTab === "rooms" ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-pretty text-slate-600">
                      Cột Số hiệu hỗ trợ danh sách phẩy (201, 202) hoặc dải (301-305). Thiếu Giá/đêm hoặc Tầng vẫn khởi tạo được.
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft((prev) => ({
                          ...prev,
                          roomRows: [
                            ...prev.roomRows,
                            {
                              rowNumber:
                                prev.roomRows.reduce((m, r) => Math.max(m, r.rowNumber), 0) + 1,
                              roomTypeName: "",
                              floor: "",
                              roomNumbersRaw: "",
                              statedQuantity: null,
                              pricePerNight: null,
                              maxOccupancy: null,
                            },
                          ],
                        }))
                      }
                      className="inline-flex min-h-9 items-center gap-1 whitespace-nowrap rounded-lg border border-emerald-700 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
                    >
                      <VsIcon name="add" className="text-sm" />
                      Thêm dòng phòng
                    </button>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                        <tr>
                          <th className="px-3 py-2.5">Loại phòng</th>
                          <th className="w-24 px-3 py-2.5">Tầng</th>
                          <th className="px-3 py-2.5">Số hiệu các phòng</th>
                          <th className="w-36 px-3 py-2.5">Giá / đêm (VNĐ)</th>
                          <th className="w-24 px-3 py-2.5">Sức chứa</th>
                          <th className="w-12 px-3 py-2.5 text-center">Xóa</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {draft.roomRows.map((row, idx) => (
                          <tr key={row.rowNumber}>
                            <td className="px-3 py-2">
                              <input
                                type="text"
                                value={row.roomTypeName}
                                onChange={(e) =>
                                  updateDraft((prev) => ({
                                    ...prev,
                                    roomRows: prev.roomRows.map((item, i) =>
                                      i === idx ? { ...item, roomTypeName: e.target.value } : item,
                                    ),
                                  }))
                                }
                                placeholder="VD: Phòng đôi"
                                className={`min-h-9 w-full rounded-lg border px-2.5 py-1.5 text-xs ${
                                  issueFieldSet.has(`roomRows.${row.rowNumber}.roomTypeName`)
                                    ? "border-rose-500 bg-rose-50/40"
                                    : "border-slate-300 bg-white"
                                }`}
                              />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="text"
                                value={row.floor}
                                onChange={(e) =>
                                  updateDraft((prev) => ({
                                    ...prev,
                                    roomRows: prev.roomRows.map((item, i) =>
                                      i === idx ? { ...item, floor: e.target.value } : item,
                                    ),
                                  }))
                                }
                                placeholder="VD: 2"
                                className="min-h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="text"
                                value={row.roomNumbersRaw}
                                onChange={(e) =>
                                  updateDraft((prev) => ({
                                    ...prev,
                                    roomRows: prev.roomRows.map((item, i) =>
                                      i === idx ? { ...item, roomNumbersRaw: e.target.value } : item,
                                    ),
                                  }))
                                }
                                placeholder="VD: 201, 202, 203-205"
                                className={`min-h-9 w-full rounded-lg border px-2.5 py-1.5 text-xs ${
                                  issueFieldSet.has(`roomRows.${row.rowNumber}.roomNumbersRaw`)
                                    ? "border-rose-500 bg-rose-50/40"
                                    : "border-slate-300 bg-white"
                                }`}
                              />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="number"
                                min={0}
                                value={row.pricePerNight ?? ""}
                                onChange={(e) =>
                                  updateDraft((prev) => ({
                                    ...prev,
                                    roomRows: prev.roomRows.map((item, i) =>
                                      i === idx
                                        ? {
                                            ...item,
                                            pricePerNight:
                                              e.target.value === "" ? null : Number(e.target.value),
                                          }
                                        : item,
                                    ),
                                  }))
                                }
                                placeholder="450000"
                                className="min-h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="number"
                                min={1}
                                value={row.maxOccupancy ?? ""}
                                onChange={(e) =>
                                  updateDraft((prev) => ({
                                    ...prev,
                                    roomRows: prev.roomRows.map((item, i) =>
                                      i === idx
                                        ? {
                                            ...item,
                                            maxOccupancy:
                                              e.target.value === "" ? null : Number(e.target.value),
                                          }
                                        : item,
                                    ),
                                  }))
                                }
                                placeholder="2"
                                className="min-h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </td>
                            <td className="px-3 py-2 text-center">
                              <button
                                type="button"
                                onClick={() =>
                                  updateDraft((prev) => ({
                                    ...prev,
                                    roomRows: prev.roomRows.filter((_, i) => i !== idx),
                                  }))
                                }
                                aria-label="Xóa dòng phòng"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                              >
                                <VsIcon name="delete" className="text-base" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}

              {/* Tab 4: Issues & Warnings */}
              {activeTab === "bookings" ? (
                <section className="space-y-3 text-base text-slate-800">
                  {!bookings.length ? (
                    <p>Chưa có đặt phòng. Để nhập hàng loạt, điền trang 4_DatPhong rồi chọn lại file.</p>
                  ) : (
                    <>
                      <p>Đối chiếu số phòng với sơ đồ phòng. Giờ nhận và trả phòng theo giờ Việt Nam (dd/MM/yyyy HH:mm).</p>
                      <div className="overflow-x-auto rounded-xl border border-slate-200">
                        <table className="w-full text-left" aria-label="Đặt phòng sắp tới">
                          <thead className="bg-slate-50">
                            <tr>
                              <th scope="col" className="px-3 py-2">Dòng</th>
                              {bookingColumns.map(([key, label]) => (
                                <th scope="col" className="px-3 py-2" key={key}>{label}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {bookings.map((row, index) => (
                              <tr key={row.rowNumber} className={invalidBookings.has(row.rowNumber) ? "bg-rose-50" : ""}>
                                <th scope="row" className="px-3 py-2">
                                  {row.rowNumber}
                                  {invalidBookings.has(row.rowNumber) && <span className="block text-rose-800">Lỗi</span>}
                                </th>
                                {bookingColumns.map(([key, label]) => {
                                  const numeric = key === "guestCount" || key === "nightlyRate";
                                  return (
                                    <td key={key} className="p-1.5">
                                      <input
                                        aria-label={`${label} dòng ${row.rowNumber}`}
                                        className={`min-h-11 rounded-lg border border-slate-300 bg-white px-2 text-base focus-visible:ring-2 focus-visible:ring-emerald-700 ${key === "roomNumber" || key === "guestCount" ? "w-24" : "w-48"}`}
                                        disabled={isBusy}
                                        type={numeric ? "number" : "text"}
                                        value={row[key] ?? ""}
                                        onChange={(event) => {
                                          const raw = event.currentTarget.value;
                                          const value = numeric ? (raw ? Number(raw) : null) : raw;
                                          updateDraft((prev) => ({
                                            ...prev,
                                            bookingRows: prev.bookingRows?.map((item, i) =>
                                              index === i ? { ...item, [key]: value } : item,
                                            ),
                                          }));
                                        }}
                                      />
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </section>
              ) : null}

              {activeTab === "issues" ? (
                <div className="space-y-2.5">
                  {preview.issues.length === 0 ? (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-900">
                      Dữ liệu hoàn hảo, không có lỗi hay cảnh báo nào. Bạn có thể bấm Khởi tạo toàn bộ ngay.
                    </div>
                  ) : (
                    preview.issues.map((issue, idx) => (
                      <div
                        key={`${issue.code}-${idx}`}
                        className={`flex items-start gap-3 rounded-xl border p-3.5 text-xs ${
                          issue.severity === "error"
                            ? "border-rose-200 bg-rose-50/70 text-rose-950"
                            : "border-amber-200 bg-amber-50/70 text-amber-950"
                        }`}
                      >
                        <span
                          className={`mt-0.5 inline-flex rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${
                            issue.severity === "error"
                              ? "bg-rose-700 text-white"
                              : "bg-amber-600 text-white"
                          }`}
                        >
                          {issue.severity === "error" ? "Lỗi" : "Cảnh báo"}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-pretty">{issue.message}</p>
                          <p className="mt-0.5 text-slate-600">
                            Trang tính: {issue.sheet}
                            {issue.row ? ` • Dòng ${issue.row}` : ""}
                            {issue.column ? ` • Cột ${issue.column}` : ""}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          {commitResult ? (
            <>
              <p className="text-xs text-slate-600">
                Cơ sở mới đã xuất hiện trong danh sách quản trị khách sạn.
              </p>
              <button
                type="button"
                onClick={handleClose}
                className="inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-xl bg-[#24473d] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1a352d]"
              >
                Hoàn tất &amp; Đóng
              </button>
            </>
          ) : preview && draft ? (
            <>
              <div className="flex flex-col gap-1">
                {mustRevalidate ? (
                  <p className="text-base text-slate-700">Bấm “Kiểm tra lại dữ liệu” trước khi khởi tạo.</p>
                ) : bookingErrors.length > 0 ? (
                  <p className="text-base text-rose-800">Xem “Lỗi &amp; Cảnh báo” rồi sửa các dòng lỗi ở mục “Đặt phòng”.</p>
                ) : preview.summary.canCommitPartial ? (
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-amber-900">
                    <input
                      type="checkbox"
                      checked={skipInvalidRoomRows}
                      onChange={(e) => setSkipInvalidRoomRows(e.target.checked)}
                      className="h-4 w-4 rounded border-amber-500 text-[#24473d]"
                    />
                    <span>
                      Bỏ qua {preview.summary.invalidRoomRowCount} dòng phòng lỗi và khởi tạo phần hợp lệ
                    </span>
                  </label>
                ) : (
                  <p className="text-xs text-slate-600">
                    {isDirty
                      ? "Bạn vừa chỉnh sửa dữ liệu. Có thể kiểm tra lại hoặc bấm Khởi tạo ngay."
                      : preview.summary.canCommitAll
                        ? "Dữ liệu sẵn sàng khởi tạo trọn gói trong 1 giao dịch."
                        : "Vui lòng bổ sung các ô báo lỗi đỏ ở các tab trên để tiếp tục."}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={isBusy}
                  className="inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={handleCommit}
                  disabled={!canSubmit}
                  className="inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs shadow-emerald-600/20 transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <VsIcon name="rocket_launch" className="text-base" />
                  {commitMutation.isPending
                    ? "Đang khởi tạo..."
                    : skipInvalidRoomRows && preview.summary.canCommitPartial
                      ? "Khởi tạo phần hợp lệ"
                      : "Khởi tạo toàn bộ"}
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-xs text-slate-600">
                Hỗ trợ file Excel .xlsx tối đa 5MB.
              </p>
              <button
                type="button"
                onClick={handleClose}
                disabled={isBusy}
                className="inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100"
              >
                Đóng
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
