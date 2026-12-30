"use client";

import { useState } from "react";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import {
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
} from "@/libs/swal";
import { useHotelBreakfastMutations } from "../hooks/use-hotel-breakfast";
import { useBreakfastSheetStore } from "../store/use-breakfast-sheet-store";
import type {
  BreakfastGoogleSheetMode,
  BreakfastGoogleSheetPreviewResponse,
} from "../types/breakfast-contract";
import { formatBreakfastPrice } from "../utils/breakfast-display";

type Props = {
  hotelId: string;
  defaultGoogleSheetId?: string | null;
  onClose: () => void;
};

const ACTION_BADGE: Record<
  "create" | "update" | "delete",
  { label: string; className: string }
> = {
  create: {
    label: "Tạo mới",
    className: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  update: {
    label: "Cập nhật",
    className: "border-sky-200 bg-sky-50 text-sky-700",
  },
  delete: {
    label: "Xóa",
    className: "border-rose-200 bg-rose-50 text-rose-700",
  },
};

export function BreakfastGoogleSheetsModal({
  hotelId,
  defaultGoogleSheetId,
  onClose,
}: Props) {
  const savedUrl = useBreakfastSheetStore((s) => s.urlsByHotel[hotelId] ?? "");
  const setHotelSheetUrl = useBreakfastSheetStore((s) => s.setHotelSheetUrl);

  const dbSheetUrl = defaultGoogleSheetId
    ? `https://docs.google.com/spreadsheets/d/${defaultGoogleSheetId}`
    : "";

  const [spreadsheetUrl, setSpreadsheetUrl] = useState(savedUrl || dbSheetUrl);
  const [mode, setMode] = useState<BreakfastGoogleSheetMode>("upsert");
  const [preview, setPreview] = useState<BreakfastGoogleSheetPreviewResponse | null>(
    null,
  );

  const {
    previewGoogleSheet,
    commitGoogleSheet,
    isPreviewingGoogleSheet,
    isCommittingGoogleSheet,
  } = useHotelBreakfastMutations(hotelId);

  const handlePreview = async () => {
    const trimmedUrl = spreadsheetUrl.trim();
    if (trimmedUrl) {
      setHotelSheetUrl(hotelId, trimmedUrl);
    }

    try {
      const result = await previewGoogleSheet({
        spreadsheetUrl: trimmedUrl || undefined,
        mode,
      });
      setPreview(result);
    } catch (err) {
      setPreview(null);
      await showErrorAlert("Không thể đọc Google Sheets", err);
    }
  };

  const handleCommit = async () => {
    if (!preview || preview.errors.length > 0) return;

    const creates = preview.summary.creates ?? preview.summary.create ?? 0;
    const updates = preview.summary.updates ?? preview.summary.update ?? 0;
    const deletes = preview.summary.deletes ?? preview.summary.delete ?? 0;

    const { isConfirmed } = await showConfirmDialog({
      icon: "question",
      title: "Xác nhận đồng bộ thực đơn?",
      text: `${creates} tạo mới · ${updates} cập nhật · ${deletes} xóa từ sheet "${preview.sheetTitle}".`,
      confirmText: "Đồng bộ ngay",
      cancelText: "Hủy",
    });
    if (!isConfirmed) return;

    try {
      const res = await commitGoogleSheet({
        spreadsheetUrl: spreadsheetUrl.trim() || undefined,
        expectedHash: preview.workbookHash,
        mode,
      });
      const doneCreates = res.summary.creates ?? res.summary.create ?? 0;
      const doneUpdates = res.summary.updates ?? res.summary.update ?? 0;
      const doneDeletes = res.summary.deletes ?? res.summary.delete ?? 0;
      onClose();
      await showSuccessAlert(
        "Đồng bộ thành công",
        `${doneCreates} tạo mới · ${doneUpdates} cập nhật · ${doneDeletes} xóa.`,
      );
    } catch (err) {
      await showErrorAlert("Không thể đồng bộ Google Sheets", err);
    }
  };

  const creates = preview?.summary.creates ?? preview?.summary.create ?? 0;
  const updates = preview?.summary.updates ?? preview?.summary.update ?? 0;
  const deletes = preview?.summary.deletes ?? preview?.summary.delete ?? 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="breakfast-gsheet-modal-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h3
            id="breakfast-gsheet-modal-title"
            className="text-balance text-xl font-bold text-[#25483f]"
          >
            Đồng bộ thực đơn qua Excel Cloud (Google Sheets)
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="flex size-10 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
          >
            <VsIcon name="close" className="text-xl" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* URL & Mode */}
          <div className="grid gap-4 md:grid-cols-3">
            <label className="block space-y-1.5 md:col-span-2">
              <span className="text-sm font-semibold text-slate-700">
                Link Google Sheets · tab 3: &quot;Danh sách món ăn&quot;
              </span>
              <input
                type="url"
                value={spreadsheetUrl}
                onChange={(e) => {
                  setSpreadsheetUrl(e.target.value);
                  setPreview(null);
                }}
                placeholder="https://docs.google.com/spreadsheets/d/..."
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-sm font-semibold text-slate-700">Chế độ đồng bộ</span>
              <select
                value={mode}
                onChange={(e) => {
                  setMode(e.target.value as BreakfastGoogleSheetMode);
                  setPreview(null);
                }}
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900"
              >
                <option value="upsert">Thêm &amp; cập nhật</option>
                <option value="replace">Thay thế toàn bộ</option>
              </select>
            </label>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={isPreviewingGoogleSheet}
              onClick={() => void handlePreview()}
              className="inline-flex min-h-10 items-center gap-2 whitespace-nowrap rounded-xl border border-emerald-200 bg-emerald-50 px-4 text-sm font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-60"
            >
              <VsIcon name="preview" className="text-lg" />
              {isPreviewingGoogleSheet ? "Đang đọc sheet..." : "Xem trước thay đổi"}
            </button>
          </div>

          {/* Preview Result */}
          {preview ? (
            <div className="space-y-4 border-t border-slate-200 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-700">
                  Sheet: <strong className="text-slate-900">{preview.sheetTitle}</strong>
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                    {creates} tạo mới
                  </span>
                  <span className="rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-700">
                    {updates} cập nhật
                  </span>
                  {deletes > 0 ? (
                    <span className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">
                      {deletes} xóa
                    </span>
                  ) : null}
                </div>
              </div>

              {preview.errors.length > 0 ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
                  <p className="font-semibold">Lỗi dữ liệu cần sửa trên Google Sheets:</p>
                  <ul className="mt-1.5 list-disc space-y-1 pl-5">
                    {preview.errors.map((err, idx) => (
                      <li key={idx}>{err}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {preview.warnings.length > 0 ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800">
                  {preview.warnings.map((w, idx) => (
                    <p key={idx}>{w}</p>
                  ))}
                </div>
              ) : null}

              {preview.diff.length > 0 ? (
                <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-200">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                      <tr>
                        <th className="px-4 py-2.5">Thao tác</th>
                        <th className="px-4 py-2.5">Tên món</th>
                        <th className="px-4 py-2.5 text-center">Giá</th>
                        <th className="px-4 py-2.5 text-center">QR khách</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {preview.diff.map((row, idx) => {
                        const badge = ACTION_BADGE[row.action];
                        return (
                          <tr key={`${row.action}-${row.name}-${idx}`}>
                            <td className="px-4 py-2.5">
                              <span
                                className={`inline-flex whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badge.className}`}
                              >
                                {badge.label}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 font-semibold text-slate-900">
                              {row.name}
                            </td>
                            <td className="px-4 py-2.5 text-center text-slate-700">
                              {formatBreakfastPrice(row.price)}
                            </td>
                            <td className="px-4 py-2.5 text-center text-xs font-medium text-slate-600">
                              {row.isAvailableToday ? "Mở bán" : "Đang ẩn"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex justify-end gap-3 border-t border-slate-200 bg-slate-50/70 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Đóng
          </button>
          {preview && preview.errors.length === 0 ? (
            <button
              type="button"
              disabled={isCommittingGoogleSheet}
              onClick={() => void handleCommit()}
              className="min-h-11 whitespace-nowrap rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white shadow-xs shadow-emerald-600/20 hover:bg-emerald-500 disabled:opacity-60"
            >
              {isCommittingGoogleSheet ? "Đang đồng bộ..." : "Áp dụng đồng bộ"}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
