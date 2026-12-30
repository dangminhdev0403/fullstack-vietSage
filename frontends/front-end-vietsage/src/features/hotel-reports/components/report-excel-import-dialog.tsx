"use client";

import { useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import {
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
  showWarningAlert,
} from "@/libs/swal";
import type {
  ExcelImportFileInput,
  InventoryExcelCommitResponse,
  InventoryExcelPreviewResponse,
  ReportExcelIssue,
  ReportExcelTemplateResponse,
} from "../types/inventory-ledger-contract";
import type {
  RevenueExcelCommitResponse,
  RevenueExcelPreviewResponse,
} from "../types/revenue-book-contract";

const MAX_FILE_BYTES = 5 * 1024 * 1024;

function formatVnd(amount: number | null | undefined): string {
  if (amount === null || amount === undefined) return "—";
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
}

function triggerBase64Download(template: ReportExcelTemplateResponse) {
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

type InventoryImportDialogProps = {
  mode: "inventory";
  open: boolean;
  onClose: () => void;
  periodMonth?: string;
  headerSlot?: ReactNode;
  onDownloadTemplate: (periodMonth?: string) => Promise<ReportExcelTemplateResponse>;
  onPreview: (input: ExcelImportFileInput) => Promise<InventoryExcelPreviewResponse>;
  onCommit: (input: ExcelImportFileInput) => Promise<InventoryExcelCommitResponse>;
};

type RevenueImportDialogProps = {
  mode: "revenue";
  open: boolean;
  onClose: () => void;
  headerSlot?: ReactNode;
  onDownloadTemplate: () => Promise<ReportExcelTemplateResponse>;
  onPreview: (input: ExcelImportFileInput) => Promise<RevenueExcelPreviewResponse>;
  onCommit: (input: ExcelImportFileInput) => Promise<RevenueExcelCommitResponse>;
};

export type ReportExcelImportDialogProps =
  | InventoryImportDialogProps
  | RevenueImportDialogProps;

export function ReportExcelImportDialog(props: ReportExcelImportDialogProps) {
  const { open, onClose, mode } = props;
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedFile, setSelectedFile] = useState<ExcelImportFileInput | null>(null);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [activeView, setActiveView] = useState<"rows" | "issues">("rows");
  const [inventoryPreview, setInventoryPreview] =
    useState<InventoryExcelPreviewResponse | null>(null);
  const [revenuePreview, setRevenuePreview] =
    useState<RevenueExcelPreviewResponse | null>(null);

  if (!open) return null;

  const isInventory = mode === "inventory";
  const preview = isInventory ? inventoryPreview : revenuePreview;
  const issues: ReportExcelIssue[] = preview?.issues ?? [];
  const createCount = preview?.summary?.create ?? 0;
  const updateCount = preview?.summary?.update ?? 0;
  const skippedCount = preview?.summary?.skipped ?? 0;
  const errorCount = preview?.summary?.errors ?? 0;
  const warningCount = preview?.summary?.warnings ?? 0;
  const actionableCount = createCount + updateCount;

  const detectedFormatLabel =
    preview?.detectedFormat === "TEMPLATE"
      ? "File mẫu nhập liệu chuẩn"
      : preview?.detectedFormat === "VIETSAGE_S2D_EXPORT"
        ? "File xuất Sổ kho (S2d-HKD)"
        : preview?.detectedFormat === "VIETSAGE_REVENUE_EXPORT"
          ? "File xuất Sổ doanh thu"
          : "";

  const isBusy = downloadingTemplate || previewing || committing;

  async function handleDownloadTemplate() {
    if (isBusy) return;
    setDownloadingTemplate(true);
    try {
      const template =
        props.mode === "inventory"
          ? await props.onDownloadTemplate(props.periodMonth)
          : await props.onDownloadTemplate();
      triggerBase64Download(template);
      await showSuccessAlert(
        "Tải file mẫu thành công",
        `Đã tải xuống file "${template.fileName}".`,
      );
    } catch (err) {
      await showErrorAlert(
        "Không thể tải file mẫu",
        err instanceof Error ? err.message : "Vui lòng thử lại sau.",
      );
    } finally {
      setDownloadingTemplate(false);
    }
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (!file.name.toLowerCase().endsWith(".xlsx")) {
      await showErrorAlert(
        "Định dạng chưa hỗ trợ",
        "Vui lòng chọn file Excel có đuôi .xlsx.",
      );
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      await showErrorAlert(
        "Dung lượng quá lớn",
        "File Excel vượt quá giới hạn 5MB. Vui lòng tách nhỏ theo tháng trước khi nhập.",
      );
      return;
    }

    setPreviewing(true);
    setInventoryPreview(null);
    setRevenuePreview(null);

    try {
      const fileBase64 = await readFileAsBase64(file);
      const payload: ExcelImportFileInput = { fileName: file.name, fileBase64 };
      setSelectedFile(payload);

      if (props.mode === "inventory") {
        const result = await props.onPreview(payload);
        setInventoryPreview(result);
        setActiveView(result.summary.errors > 0 ? "issues" : "rows");
        const invActionable = (result.summary.create ?? 0) + (result.summary.update ?? 0);
        if (result.summary.errors > 0 || result.summary.warnings > 0) {
          await showWarningAlert(
            "Phát hiện lỗi / cảnh báo trong file",
            `Có ${result.summary.errors} lỗi và ${result.summary.warnings} cảnh báo (${result.summary.create ?? 0} thêm mới, ${result.summary.update ?? 0} cập nhật, ${result.summary.skipped ?? 0} bỏ qua).`,
          );
        } else if (invActionable === 0) {
          await showWarningAlert(
            "Không có dữ liệu mới",
            `Tất cả ${result.summary.skipped ?? 0} dòng trong file đã tồn tại hoặc bị bỏ qua.`,
          );
        } else {
          await showSuccessAlert(
            "Kiểm tra file Excel sổ kho hợp lệ",
            `Sẵn sàng thêm mới ${result.summary.create ?? 0} mục, cập nhật ${result.summary.update ?? 0} mục (bỏ qua ${result.summary.skipped ?? 0} dòng trùng).`,
          );
        }
      } else {
        const result = await props.onPreview(payload);
        setRevenuePreview(result);
        setActiveView(result.summary.errors > 0 ? "issues" : "rows");
        const revActionable = (result.summary.create ?? 0) + (result.summary.update ?? 0);
        if (result.summary.errors > 0 || result.summary.warnings > 0) {
          await showWarningAlert(
            "Phát hiện lỗi / cảnh báo trong file",
            `Có ${result.summary.errors} lỗi và ${result.summary.warnings} cảnh báo (${result.summary.create ?? 0} thêm mới, ${result.summary.skipped ?? 0} bỏ qua).`,
          );
        } else if (revActionable === 0) {
          await showWarningAlert(
            "Không có khoản phát sinh mới",
            `Tất cả ${result.summary.skipped ?? 0} dòng trong file đã tồn tại hoặc bị bỏ qua.`,
          );
        } else {
          await showSuccessAlert(
            "Kiểm tra file Excel sổ doanh thu hợp lệ",
            `Sẵn sàng ghi nhận ${result.summary.create ?? 0} khoản phát sinh (bỏ qua ${result.summary.skipped ?? 0} dòng trùng).`,
          );
        }
      }
    } catch (err) {
      setSelectedFile(null);
      await showErrorAlert(
        "Không thể đọc file Excel",
        err instanceof Error ? err.message : "Vui lòng kiểm tra cấu trúc file và thử lại.",
      );
    } finally {
      setPreviewing(false);
    }
  }

  async function handleCommit() {
    if (!selectedFile || isBusy || errorCount > 0 || actionableCount === 0) return;
    const decision = await showConfirmDialog({
      title: isInventory
        ? "Xác nhận nhập Excel sổ kho"
        : "Xác nhận nhập Excel sổ doanh thu",
      details: [
        { label: "File dữ liệu", value: selectedFile.fileName },
        { label: "Thêm mới", value: createCount },
        { label: "Cập nhật", value: updateCount },
        { label: "Bỏ qua trùng", value: skippedCount },
      ],
      confirmText: "Xác nhận nhập",
      cancelText: "Quay lại",
      reverseButtons: false,
    });
    if (!decision.isConfirmed) return;

    setCommitting(true);
    try {
      if (props.mode === "inventory") {
        const res = await props.onCommit(selectedFile);
        const created = res.summary.create ?? 0;
        const updated = res.summary.update ?? 0;
        const skipped = res.summary.skipped ?? 0;
        await showSuccessAlert(
          "Nhập Excel sổ kho thành công",
          `Đã tạo mới ${created} mục, cập nhật ${updated} mục và bỏ qua ${skipped} dòng trùng.`,
        );
      } else {
        const res = await props.onCommit(selectedFile);
        const created = res.summary.create ?? 0;
        const skipped = res.summary.skipped ?? 0;
        await showSuccessAlert(
          "Nhập Excel sổ doanh thu thành công",
          `Đã ghi nhận ${created} khoản phát sinh (${formatVnd(res.summary.totalRevenueToAdd)}) và bỏ qua ${skipped} dòng trùng.`,
        );
      }
      onClose();
    } catch (err) {
      await showErrorAlert(
        "Nhập Excel thất bại",
        err instanceof Error ? err.message : "Không thể hoàn tất nhập dữ liệu.",
      );
    } finally {
      setCommitting(false);
    }
  }

  function handleResetSelection() {
    setSelectedFile(null);
    setInventoryPreview(null);
    setRevenuePreview(null);
    setActiveView("rows");
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-excel-import-title"
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/60 p-3 backdrop-blur-xs sm:p-5 md:p-6"
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <h2
              id="report-excel-import-title"
              className="text-balance text-xl font-bold text-slate-900 dark:text-white"
            >
              {isInventory
                ? "Nhập Excel sổ xuất nhập kho"
                : "Nhập Excel sổ doanh thu"}
            </h2>
            <p className="mt-1 text-pretty text-sm text-slate-600 dark:text-slate-300">
              {isInventory
                ? "Tải file mẫu để nhập danh mục, tồn đầu kỳ và phiếu kho, hoặc chọn lại file đã xuất từ Sổ xuất nhập kho."
                : "Đồng bộ khoản phát sinh bổ sung từ file mẫu hoặc file đã xuất từ Sổ doanh thu mà không ảnh hưởng luồng nhận/trả phòng."}
            </p>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            aria-label="Đóng hộp thoại nhập Excel"
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <VsIcon name="close" className="text-xl" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {props.headerSlot}
          {/* Action bar: Download template + Choose file */}
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-950/60">
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                {selectedFile ? selectedFile.fileName : "Chọn file Excel (.xlsx, tối đa 5MB)"}
              </p>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                {detectedFormatLabel ? (
                  <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold text-emerald-800 whitespace-nowrap dark:bg-emerald-950/60 dark:text-emerald-300">
                    {detectedFormatLabel}
                  </span>
                ) : (
                  <span className="text-pretty">
                    Hỗ trợ file mẫu chuẩn và file xuất Excel của hệ thống. Dòng trùng lặp sẽ tự động bỏ qua.
                  </span>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleDownloadTemplate()}
                className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <VsIcon name="download" className="text-lg" />
                <span>{downloadingTemplate ? "Đang tạo mẫu..." : "Tải file mẫu"}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(event) => void handleFileChange(event)}
                className="sr-only"
              />
              <button
                type="button"
                disabled={isBusy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl bg-emerald-800 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-50"
              >
                <VsIcon name="upload_file" className="text-lg" />
                <span>
                  {previewing
                    ? "Đang kiểm tra..."
                    : selectedFile
                      ? "Chọn file khác"
                      : "Chọn file Excel"}
                </span>
              </button>
            </div>
          </div>

          {/* Preview Summary */}
          {preview && (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-3 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                  <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                    Thêm mới
                  </p>
                  <p className="mt-0.5 text-2xl font-bold tabular-nums text-emerald-900 dark:text-emerald-200">
                    {createCount}
                  </p>
                </div>
                <div className="rounded-xl border border-sky-200 bg-sky-50/60 px-4 py-3 dark:border-sky-900/60 dark:bg-sky-950/30">
                  <p className="text-xs font-semibold text-sky-800 dark:text-sky-300">
                    Cập nhật
                  </p>
                  <p className="mt-0.5 text-2xl font-bold tabular-nums text-sky-900 dark:text-sky-200">
                    {updateCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/40">
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Bỏ qua trùng
                  </p>
                  <p className="mt-0.5 text-2xl font-bold tabular-nums text-slate-800 dark:text-slate-100">
                    {skippedCount}
                  </p>
                </div>
                <div
                  className={`rounded-xl border px-4 py-3 ${
                    errorCount > 0
                      ? "border-rose-200 bg-rose-50/70 dark:border-rose-900/60 dark:bg-rose-950/30"
                      : warningCount > 0
                        ? "border-amber-200 bg-amber-50/70 dark:border-amber-900/60 dark:bg-amber-950/30"
                        : "border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/40"
                  }`}
                >
                  <p
                    className={`text-xs font-semibold ${
                      errorCount > 0
                        ? "text-rose-800 dark:text-rose-300"
                        : warningCount > 0
                          ? "text-amber-800 dark:text-amber-300"
                          : "text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    Lỗi / Cảnh báo
                  </p>
                  <p
                    className={`mt-0.5 text-2xl font-bold tabular-nums ${
                      errorCount > 0
                        ? "text-rose-900 dark:text-rose-200"
                        : warningCount > 0
                          ? "text-amber-900 dark:text-amber-200"
                          : "text-slate-800 dark:text-slate-100"
                    }`}
                  >
                    {errorCount} / {warningCount}
                  </p>
                </div>
              </div>

              {/* Revenue financial impact strip */}
              {!isInventory && revenuePreview && (
                <div className="grid grid-cols-1 gap-3 rounded-xl border border-amber-200 bg-amber-50/60 p-4 sm:grid-cols-3 dark:border-amber-900/50 dark:bg-amber-950/20">
                  <div>
                    <p className="text-xs font-semibold text-amber-900 dark:text-amber-300">
                      Doanh thu cộng thêm
                    </p>
                    <p className="mt-0.5 text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                      {formatVnd(revenuePreview.summary.totalRevenueToAdd)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                      Tiền thực thu cộng thêm
                    </p>
                    <p className="mt-0.5 text-lg font-bold tabular-nums text-emerald-800 dark:text-emerald-300">
                      {formatVnd(revenuePreview.summary.totalCollectedToAdd)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Công nợ còn lại cộng thêm
                    </p>
                    <p className="mt-0.5 text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                      {formatVnd(revenuePreview.summary.totalUnpaidToAdd)}
                    </p>
                  </div>
                </div>
              )}

              {/* Tabs: Preview rows vs Issues */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveView("rows")}
                    className={`inline-flex min-h-10 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-sm font-semibold transition-colors ${
                      activeView === "rows"
                        ? "bg-emerald-800 text-white"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                    }`}
                  >
                    <span>Dữ liệu xem trước</span>
                    <span className="rounded-md bg-black/15 px-1.5 py-0.5 text-xs tabular-nums">
                      {preview.totalPreviewRows}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveView("issues")}
                    className={`inline-flex min-h-10 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-sm font-semibold transition-colors ${
                      activeView === "issues"
                        ? "bg-rose-700 text-white"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                    }`}
                  >
                    <span>Lỗi &amp; Cảnh báo</span>
                    <span className="rounded-md bg-black/15 px-1.5 py-0.5 text-xs tabular-nums">
                      {issues.length}
                    </span>
                  </button>
                </div>
                {preview.totalPreviewRows > preview.previewRows.length &&
                  activeView === "rows" && (
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      Hiển thị {preview.previewRows.length} / {preview.totalPreviewRows} dòng đầu tiên
                    </span>
                  )}
              </div>

              {/* Issues list */}
              {activeView === "issues" ? (
                issues.length === 0 ? (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-6 text-center text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
                    Không phát hiện lỗi hoặc cảnh báo nào trong file Excel.
                  </div>
                ) : (
                  <div className="max-h-80 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-left text-sm">
                      <thead className="sticky top-0 bg-slate-100 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        <tr>
                          <th className="px-3 py-2.5 whitespace-nowrap">Mức độ</th>
                          <th className="px-3 py-2.5 whitespace-nowrap">Vị trí</th>
                          <th className="px-3 py-2.5">Nội dung</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {issues.map((issue, idx) => (
                          <tr key={`${issue.code}-${idx}`} className="bg-white dark:bg-slate-900">
                            <td className="px-3 py-2.5 align-top">
                              <span
                                className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${
                                  issue.severity === "error"
                                    ? "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                                    : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                                }`}
                              >
                                {issue.severity === "error" ? "Lỗi chặn" : "Cảnh báo"}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 align-top text-xs text-slate-600 whitespace-nowrap dark:text-slate-400">
                              {issue.sheet}
                              {issue.row ? ` · Dòng ${issue.row}` : ""}
                            </td>
                            <td className="px-3 py-2.5 align-top text-pretty text-slate-800 dark:text-slate-200">
                              {issue.message}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              ) : isInventory && inventoryPreview ? (
                <div className="max-h-80 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-left text-sm">
                    <thead className="sticky top-0 bg-slate-100 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      <tr>
                        <th className="px-3 py-2.5 whitespace-nowrap">Dòng</th>
                        <th className="px-3 py-2.5 whitespace-nowrap">Hạng mục</th>
                        <th className="px-3 py-2.5">Mặt hàng</th>
                        <th className="px-3 py-2.5 whitespace-nowrap">Ngày / Kỳ</th>
                        <th className="px-3 py-2.5 text-right whitespace-nowrap">SL</th>
                        <th className="px-3 py-2.5 text-right whitespace-nowrap">Giá trị</th>
                        <th className="px-3 py-2.5 whitespace-nowrap">Trạng thái</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {inventoryPreview.previewRows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={7}
                            className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400"
                          >
                            Chưa có dòng dữ liệu hợp lệ nào để hiển thị.
                          </td>
                        </tr>
                      ) : (
                        inventoryPreview.previewRows.map((row, idx) => (
                          <tr
                            key={`${row.sheet}-${row.rowNumber}-${row.kind}-${idx}`}
                            className="bg-white dark:bg-slate-900"
                          >
                            <td className="px-3 py-2.5 tabular-nums text-xs text-slate-500 whitespace-nowrap">
                              {row.rowNumber}
                            </td>
                            <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap dark:text-slate-300">
                              {row.typeLabel}
                            </td>
                            <td className="px-3 py-2.5 font-medium text-slate-900 dark:text-white">
                              {row.itemName}
                            </td>
                            <td className="px-3 py-2.5 tabular-nums text-slate-600 whitespace-nowrap dark:text-slate-300">
                              {row.dateOrPeriod}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-slate-800 whitespace-nowrap dark:text-slate-200">
                              {row.quantity !== null ? row.quantity : "—"}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums font-medium text-slate-900 whitespace-nowrap dark:text-white">
                              {formatVnd(row.amount)}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <ActionBadge action={row.action} />
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              ) : revenuePreview ? (
                <div className="max-h-80 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-left text-sm">
                    <thead className="sticky top-0 bg-slate-100 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      <tr>
                        <th className="px-3 py-2.5 whitespace-nowrap">Ngày</th>
                        <th className="px-3 py-2.5 whitespace-nowrap">Phòng</th>
                        <th className="px-3 py-2.5 whitespace-nowrap">Nhóm</th>
                        <th className="px-3 py-2.5">Diễn giải</th>
                        <th className="px-3 py-2.5 text-right whitespace-nowrap">Phát sinh</th>
                        <th className="px-3 py-2.5 text-right whitespace-nowrap">Đã thu</th>
                        <th className="px-3 py-2.5 whitespace-nowrap">Trạng thái</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {revenuePreview.previewRows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={7}
                            className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400"
                          >
                            Chưa có dòng doanh thu hợp lệ nào để hiển thị.
                          </td>
                        </tr>
                      ) : (
                        revenuePreview.previewRows.map((row, idx) => (
                          <tr
                            key={`${row.sheet}-${row.rowNumber}-${idx}`}
                            className="bg-white dark:bg-slate-900"
                          >
                            <td className="px-3 py-2.5 tabular-nums text-slate-700 whitespace-nowrap dark:text-slate-300">
                              {row.date}
                            </td>
                            <td className="px-3 py-2.5 font-medium text-slate-800 whitespace-nowrap dark:text-slate-200">
                              {row.roomNumber || "—"}
                            </td>
                            <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap dark:text-slate-300">
                              {row.categoryLabel}
                            </td>
                            <td className="max-w-xs truncate px-3 py-2.5 text-slate-900 dark:text-white">
                              {row.description}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums font-medium text-slate-900 whitespace-nowrap dark:text-white">
                              {formatVnd(row.amount)}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700 whitespace-nowrap dark:text-emerald-300">
                              {formatVnd(row.collectedAmount)}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <ActionBadge action={row.action} />
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-6 py-4 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="text-sm text-slate-600 dark:text-slate-300">
            {preview ? (
              errorCount > 0 ? (
                <span className="font-semibold text-rose-700 dark:text-rose-400">
                  Cần xử lý {errorCount} lỗi trong file trước khi xác nhận nhập.
                </span>
              ) : actionableCount === 0 ? (
                <span>Tất cả dữ liệu trong file đã tồn tại, không có thay đổi mới.</span>
              ) : (
                <span>
                  Sẵn sàng ghi nhận{" "}
                  <strong className="text-slate-900 dark:text-white">
                    {actionableCount}
                  </strong>{" "}
                  mục vào hệ thống.
                </span>
              )
            ) : (
              <span>Tải file mẫu hoặc chọn file Excel (.xlsx) để kiểm tra trước khi nhập.</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {selectedFile && (
              <button
                type="button"
                disabled={isBusy}
                onClick={handleResetSelection}
                className="inline-flex min-h-11 items-center whitespace-nowrap rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Làm lại
              </button>
            )}
            <button
              type="button"
              disabled={isBusy}
              onClick={onClose}
              className="inline-flex min-h-11 items-center whitespace-nowrap rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              Đóng
            </button>
            <button
              type="button"
              disabled={isBusy || !preview || errorCount > 0 || actionableCount === 0}
              onClick={() => void handleCommit()}
              className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white shadow-xs shadow-emerald-600/20 transition-colors hover:bg-emerald-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <VsIcon name="check_circle" className="text-lg" />
              <span>{committing ? "Đang nhập dữ liệu..." : "Xác nhận nhập"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ActionBadge({ action }: { action: "create" | "update" | "skipped" }) {
  if (action === "create") {
    return (
      <span className="inline-flex rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 whitespace-nowrap dark:bg-emerald-950/60 dark:text-emerald-300">
        Thêm mới
      </span>
    );
  }
  if (action === "update") {
    return (
      <span className="inline-flex rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-semibold text-sky-800 whitespace-nowrap dark:bg-sky-950/60 dark:text-sky-300">
        Cập nhật
      </span>
    );
  }
  return (
    <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600 whitespace-nowrap dark:bg-slate-800 dark:text-slate-300">
      Bỏ qua
    </span>
  );
}
