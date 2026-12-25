"use client";

import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { HttpError } from "@/core/http/http-error";
import { RevenueBookDialog } from "@/features/hotel-reports/components/revenue-book-dialog";
import {
  extractErrorMessage,
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
  showWarningAlert,
} from "@/libs/swal";
import { reservationExcelResource } from "../resources/reservation-excel-resource";
import type { Hotel } from "../types/admin-contract";
import type { ReservationExcelPreview, ReservationExcelResult } from "../types/reservation-excel-contract";
import { downloadExcelFile, readExcelFileAsBase64 } from "../utils/excel-file";

const maxFileBytes = 1024 * 1024;
const secondaryButton =
  "inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-50";
const primaryButton =
  "inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white shadow-xs shadow-emerald-600/20 transition-colors hover:bg-emerald-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-50";

const actionLabels = { create: "Tạo mới", update: "Cập nhật" } as const;

function formatDateWindow(row: ReservationExcelPreview["rows"][number], formatter: Intl.DateTimeFormat) {
  if (!row.checkIn || !row.checkOut) return undefined;
  return `${formatter.format(new Date(row.checkIn))} – ${formatter.format(new Date(row.checkOut))}`;
}

export function ReservationExcelDialog({
  hotel,
  onClose,
}: {
  hotel: Pick<Hotel, "id" | "name" | "timezone">;
  onClose: () => void;
}) {
  const resource = useMemo(() => reservationExcelResource.bind({ hotelId: hotel.id }), [hotel.id]);
  const dateFormat = useMemo(() => new Intl.DateTimeFormat("vi-VN", {
    timeZone: hotel.timezone === "Asia/Saigon" ? "Asia/Ho_Chi_Minh" : hotel.timezone ?? "Asia/Ho_Chi_Minh",
    dateStyle: "short",
    timeStyle: "short",
  }), [hotel.timezone]);
  const templateMutation = useMutation(resource.mutations.template.options());
  const previewMutation = useMutation(resource.mutations.preview.options());
  const commitMutation = useMutation(resource.mutations.commit.options());
  const [file, setFile] = useState<File | null>(null);
  const [review, setReview] = useState<{ fileBase64: string; data: ReservationExcelPreview } | null>(null);
  const [result, setResult] = useState<ReservationExcelResult | null>(null);
  const [error, setError] = useState<string>();
  const [reading, setReading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const busy = reading || confirming || templateMutation.isPending || previewMutation.isPending || commitMutation.isPending;
  const reviewData = review?.data;
  const invalidCount = reviewData?.rows.filter((row) => row.error).length ?? 0;
  const completed = result ?? reviewData?.alreadyImported;

  async function download() {
    setError(undefined);
    try {
      const tpl = await templateMutation.mutateAsync();
      downloadExcelFile(tpl);
      await showSuccessAlert(
        "Tải file mẫu thành công",
        "Đã tải file Excel mẫu đặt phòng (.xlsx). Vui lòng nhập dữ liệu từ dòng 3 trở đi.",
      );
    } catch (cause) {
      const message = extractErrorMessage(cause, "Không tải được file mẫu.");
      setError(message);
      await showErrorAlert("Không tải được file mẫu", cause);
    }
  }

  function selectFile(selected: File | null) {
    setFile(null);
    setReview(null);
    setResult(null);
    setError(undefined);
    if (!selected) return;
    if (!selected.name.toLowerCase().endsWith(".xlsx") || selected.size > maxFileBytes || !selected.size) {
      const message = "Vui lòng chọn file .xlsx có dữ liệu, dung lượng tối đa 1 MB.";
      setError(message);
      void showErrorAlert("File Excel chưa hợp lệ", message);
      return;
    }
    setFile(selected);
  }

  async function preview() {
    if (!file || busy) return;
    setReview(null);
    setResult(null);
    setError(undefined);
    setReading(true);
    try {
      const fileBase64 = await readExcelFileAsBase64(file);
      const data = await previewMutation.mutateAsync({ fileBase64 });
      setReview({ fileBase64, data });
      const previewInvalidCount = data.rows.filter((row) => row.error).length;
      if (previewInvalidCount > 0) {
        await showWarningAlert(
          "Phát hiện dòng dữ liệu lỗi",
          `Đã kiểm tra ${data.rows.length} dòng: ${data.created} tạo mới, ${data.updated} cập nhật và ${previewInvalidCount} dòng lỗi cần chỉnh sửa.`,
        );
      } else if (data.alreadyImported) {
        await showWarningAlert(
          "File đã được nhập trước đó",
          "Toàn bộ dữ liệu trong file Excel này đã được ghi nhận vào hệ thống.",
        );
      } else {
        await showSuccessAlert(
          "Kiểm tra file hợp lệ",
          `Sẵn sàng tạo mới ${data.created} và cập nhật ${data.updated} đặt phòng cho ${hotel.name}.`,
        );
      }
    } catch (cause) {
      const message = extractErrorMessage(cause, "Không thể đọc file đặt phòng.");
      setError(message);
      await showErrorAlert("Không thể đọc file đặt phòng", cause);
    } finally {
      setReading(false);
    }
  }

  async function commit() {
    if (busy || !review?.data.previewVersion) return;
    setConfirming(true);
    setError(undefined);
    try {
      const decision = await showConfirmDialog({
        title: "Xác nhận ghi đặt phòng từ Excel",
        details: [
          { label: "Khách sạn", value: hotel.name },
          { label: "Tạo mới", value: review.data.created },
          { label: "Cập nhật", value: review.data.updated },
        ],
        confirmText: "Ghi đặt phòng",
        cancelText: "Quay lại",
        reverseButtons: false,
      });
      if (!decision.isConfirmed) return;
      const committed = await commitMutation.mutateAsync({
        fileBase64: review.fileBase64,
        previewVersion: review.data.previewVersion,
      });
      setResult(committed);
      await showSuccessAlert(
        "Ghi đặt phòng từ Excel thành công",
        `Đã tạo mới ${committed.created} và cập nhật ${committed.updated} đặt phòng cho ${hotel.name}.`,
      );
    } catch (cause) {
      if (cause instanceof HttpError && (cause.status === 409 || cause.status === 400)) setReview(null);
      const message = extractErrorMessage(cause, "Không thể ghi đặt phòng.");
      setError(message);
      await showErrorAlert("Không thể ghi đặt phòng", cause);
    } finally {
      setConfirming(false);
    }
  }

  return (
    <RevenueBookDialog title="Nhập Excel đặt phòng" busy={busy} onClose={onClose}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
          <div>
            <p className="text-xs font-semibold text-slate-500">Khách sạn đang thao tác</p>
            <p className="break-words text-base font-bold text-slate-900">{hotel.name}</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 whitespace-nowrap">
            <VsIcon name="table_view" className="text-base" />
            Tối đa 50 dòng · 1 MB
          </span>
        </div>

        <div className="flex flex-wrap items-end gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-4">
          <label className="min-w-0 grow space-y-1.5">
            <span className="block text-sm font-semibold text-slate-800">File Excel đặt phòng (.xlsx)</span>
            <input
              type="file"
              accept=".xlsx"
              aria-label="Chọn file Excel đặt phòng"
              disabled={busy}
              onChange={(event) => {
                selectFile(event.currentTarget.files?.[0] ?? null);
                event.currentTarget.value = "";
              }}
              className="peer sr-only"
            />
            <span className="flex min-h-11 cursor-pointer items-center gap-2 break-all rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-emerald-500 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-emerald-600 peer-disabled:cursor-not-allowed peer-disabled:opacity-50">
              <VsIcon name="upload_file" className="shrink-0 text-lg text-emerald-600" />
              <span className="truncate">{file?.name ?? "Nhấn để chọn file .xlsx từ máy tính..."}</span>
            </span>
          </label>
          <button type="button" disabled={busy} onClick={() => void download()} className={secondaryButton}>
            <VsIcon name="download" className="text-lg" />
            <span>{templateMutation.isPending ? "Đang tải…" : "Tải mẫu Excel"}</span>
          </button>
          <button type="button" disabled={busy || !file} onClick={() => void preview()} className={primaryButton}>
            <VsIcon name="fact_check" className="text-lg" />
            <span>{reading ? "Đang kiểm tra…" : "Xem trước"}</span>
          </button>
        </div>

        <p className="text-pretty text-sm text-slate-600">
          Nhập dữ liệu từ dòng 3 (hoặc ghi đè dòng mẫu). Chọn phòng và kênh đặt trong danh sách của file mẫu.
        </p>

        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
          >
            <VsIcon name="error" className="mt-0.5 shrink-0 text-lg text-rose-600" />
            <p className="text-pretty">{error}</p>
          </div>
        ) : null}

        {completed ? (
          <div className="space-y-3" role="status">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
              <div className="flex items-center gap-2 text-emerald-900">
                <VsIcon name="check_circle" className="text-xl text-emerald-600" />
                <p className="text-sm font-bold">
                  {reviewData?.alreadyImported ? "File này đã được nhập trước đó." : "Đã ghi nhận đặt phòng thành công."}
                </p>
              </div>
              <span className="text-xs font-semibold text-emerald-800 whitespace-nowrap">
                {completed.created} tạo mới · {completed.updated} cập nhật
              </span>
            </div>
            <ul className="max-h-48 divide-y divide-slate-200 overflow-y-auto rounded-xl border border-slate-200 bg-white">
              {completed.rows.map((row) => (
                <li className="flex flex-wrap items-center justify-between gap-x-3 px-4 py-2.5 text-sm" key={row.row}>
                  <span className="text-slate-700">
                    Dòng {row.row} ·{" "}
                    <span className="inline-flex rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800 whitespace-nowrap">
                      {actionLabels[row.action]}
                    </span>
                  </span>
                  <span className="font-semibold text-slate-900">{row.reservationCode}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : reviewData ? (
          <div className="space-y-3">
            <div role="status" className="grid grid-cols-3 gap-2.5">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-2.5">
                <p className="text-xs font-semibold text-emerald-700">Tạo mới</p>
                <p className="mt-0.5 text-xl font-bold text-emerald-900">{reviewData.created}</p>
              </div>
              <div className="rounded-xl border border-sky-200 bg-sky-50/80 px-3.5 py-2.5">
                <p className="text-xs font-semibold text-sky-700">Cập nhật</p>
                <p className="mt-0.5 text-xl font-bold text-sky-900">{reviewData.updated}</p>
              </div>
              <div className={`rounded-xl border px-3.5 py-2.5 ${invalidCount ? "border-rose-200 bg-rose-50/80" : "border-slate-200 bg-slate-50"}`}>
                <p className={`text-xs font-semibold ${invalidCount ? "text-rose-700" : "text-slate-600"}`}>Dòng lỗi</p>
                <p className={`mt-0.5 text-xl font-bold ${invalidCount ? "text-rose-900" : "text-slate-900"}`}>{invalidCount}</p>
              </div>
            </div>

            <ul className="max-h-80 divide-y divide-slate-200 overflow-y-auto rounded-xl border border-slate-200 bg-white">
              {reviewData.rows.map((row) => {
                const dates = formatDateWindow(row, dateFormat);
                return (
                  <li key={row.row} className="space-y-1.5 px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="break-all text-sm font-bold text-slate-900">
                        {row.guestName ?? row.reservationCode ?? `Dòng ${row.row}`}
                      </p>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-slate-500 whitespace-nowrap">Dòng {row.row}</span>
                        {row.error ? (
                          <span className="inline-flex rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-800 whitespace-nowrap">
                            Lỗi
                          </span>
                        ) : (
                          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${
                            row.action === "create"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-sky-100 text-sky-800"
                          }`}>
                            {actionLabels[row.action]}
                          </span>
                        )}
                      </div>
                    </div>
                    {row.error ? (
                      <p className="text-sm font-medium text-rose-700">{row.error}</p>
                    ) : (
                      <>
                        <p className="text-sm text-slate-600">
                          {[row.reservationCode, row.roomNumber && `Phòng ${row.roomNumber}`, row.bookingSourceLabel, dates].filter(Boolean).join(" · ")}
                        </p>
                        {row.changes.length ? (
                          <details className="rounded-lg bg-slate-50 px-3 py-1.5">
                            <summary className="cursor-pointer py-1 text-xs font-semibold text-emerald-700">
                              Xem chi tiết thay đổi ({row.changes.length})
                            </summary>
                            <dl className="grid gap-2 break-words pt-1.5 pb-1 text-sm sm:grid-cols-2">
                              {row.changes.map(({ label, value }) => (
                                <div key={label}>
                                  <dt className="text-xs font-semibold text-slate-500">{label}</dt>
                                  <dd className="text-slate-900">{value}</dd>
                                </div>
                              ))}
                            </dl>
                          </details>
                        ) : null}
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
            {invalidCount ? (
              <p className="text-sm font-medium text-rose-700">
                Vui lòng sửa các dòng lỗi trong file Excel rồi bấm “Xem trước” lại.
              </p>
            ) : null}
          </div>
        ) : null}

        <footer className="flex flex-wrap justify-end gap-3 border-t border-slate-200 pt-4">
          {reviewData?.previewVersion && !completed ? (
            <button type="button" disabled={busy} onClick={() => void commit()} className={primaryButton}>
              <VsIcon name="check_circle" className="text-lg" />
              <span>{commitMutation.isPending ? "Đang ghi…" : "Ghi đặt phòng"}</span>
            </button>
          ) : null}
          <button type="button" disabled={busy} onClick={onClose} className={secondaryButton}>Đóng</button>
        </footer>
      </div>
    </RevenueBookDialog>
  );
}
