"use client";

import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { HttpError } from "@/core/http/http-error";
import { RevenueBookDialog } from "@/features/hotel-reports/components/revenue-book-dialog";
import { extractErrorMessage, showConfirmDialog } from "@/libs/swal";
import { reservationExcelResource } from "../resources/reservation-excel-resource";
import type { Hotel } from "../types/admin-contract";
import type { ReservationExcelPreview, ReservationExcelResult } from "../types/reservation-excel-contract";
import { downloadExcelFile, readExcelFileAsBase64 } from "../utils/excel-file";

const maxFileBytes = 1024 * 1024;
const secondaryButton = "inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--outline-variant)] px-4 py-2 text-base font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] disabled:opacity-50";
const primaryButton = "inline-flex min-h-11 items-center justify-center rounded-xl bg-[var(--primary)] px-4 py-2 text-base font-semibold text-[var(--on-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] disabled:opacity-50";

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
      downloadExcelFile(await templateMutation.mutateAsync());
    } catch (cause) {
      setError(extractErrorMessage(cause, "Không tải được file mẫu."));
    }
  }

  function selectFile(selected: File | null) {
    setFile(null);
    setReview(null);
    setResult(null);
    setError(undefined);
    if (!selected) return;
    if (!selected.name.toLowerCase().endsWith(".xlsx") || selected.size > maxFileBytes || !selected.size) {
      setError("Chọn file .xlsx có dữ liệu, tối đa 1 MB.");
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
      setReview({ fileBase64, data: await previewMutation.mutateAsync({ fileBase64 }) });
    } catch (cause) {
      setError(extractErrorMessage(cause, "Không thể đọc file đặt phòng."));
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
        title: "Ghi đặt phòng từ Excel",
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
      setResult(await commitMutation.mutateAsync({
        fileBase64: review.fileBase64,
        previewVersion: review.data.previewVersion,
      }));
    } catch (cause) {
      if (cause instanceof HttpError && (cause.status === 409 || cause.status === 400)) setReview(null);
      setError(extractErrorMessage(cause, "Không thể ghi đặt phòng."));
    } finally {
      setConfirming(false);
    }
  }

  return (
    <RevenueBookDialog title="Nhập Excel đặt phòng" busy={busy} onClose={onClose}>
      <div className="space-y-5">
        <p className="break-words text-base font-semibold">{hotel.name}</p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-0 grow space-y-2">
            <span className="block text-base font-semibold">File .xlsx tối đa 50 dòng và 1 MB</span>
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
            <span className="flex min-h-11 cursor-pointer items-center break-all rounded-xl border border-[var(--outline-variant)] px-3 py-2 text-base peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--primary)] peer-disabled:cursor-not-allowed peer-disabled:opacity-50">
              {file?.name ?? "Chọn file"}
            </span>
          </label>
          <button type="button" disabled={busy} onClick={() => void download()} className={secondaryButton}>
            {templateMutation.isPending ? "Đang tải…" : "Tải mẫu Excel"}
          </button>
          <button type="button" disabled={busy || !file} onClick={() => void preview()} className={secondaryButton}>
            {reading ? "Đang kiểm tra…" : "Xem trước"}
          </button>
        </div>
        <p className="text-sm text-pretty">
          Nhập dữ liệu từ dòng 3 (hoặc ghi đè dòng mẫu). Chọn phòng và kênh đặt trong danh sách của file mẫu.
        </p>
        {error ? <p role="alert" className="text-base text-[var(--error)]">{error}</p> : null}
        {completed ? (
          <div className="space-y-3" role="status">
            <p className="font-semibold">
              {reviewData?.alreadyImported ? "File này đã được nhập." : "Đã ghi đặt phòng."}
              {" "}{completed.created} tạo mới · {completed.updated} cập nhật
            </p>
            <ul className="max-h-48 divide-y divide-[var(--outline-variant)] overflow-y-auto rounded-xl border border-[var(--outline-variant)]">
              {completed.rows.map((row) => (
                <li className="flex flex-wrap justify-between gap-x-3 px-4 py-2" key={row.row}>
                  <span>Dòng {row.row} · {actionLabels[row.action]}</span>
                  <span className="font-semibold">{row.reservationCode}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : reviewData ? (
          <div className="space-y-3">
            <p role="status" className="font-semibold">
              {reviewData.created} tạo mới · {reviewData.updated} cập nhật
              {invalidCount ? ` · ${invalidCount} dòng lỗi` : ""}
            </p>
            <ul className="max-h-80 divide-y divide-[var(--outline-variant)] overflow-y-auto rounded-xl border border-[var(--outline-variant)]">
              {reviewData.rows.map((row) => {
                const dates = formatDateWindow(row, dateFormat);
                return (
                  <li key={row.row} className="space-y-1.5 px-4 py-2.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                      <p className="break-all font-semibold">
                        {row.guestName ?? row.reservationCode ?? `Dòng ${row.row}`}
                      </p>
                      <p className="text-sm">Dòng {row.row} · {actionLabels[row.action]}</p>
                    </div>
                    {row.error ? <p className="text-base text-[var(--error)]">{row.error}</p> : (
                      <>
                        <p className="text-sm">
                          {[row.reservationCode, row.roomNumber && `Phòng ${row.roomNumber}`, row.bookingSourceLabel, dates].filter(Boolean).join(" · ")}
                        </p>
                        {row.changes.length ? (
                          <details>
                            <summary className="min-h-11 cursor-pointer py-2.5 text-base font-medium">Chi tiết</summary>
                            <dl className="grid gap-2 break-words pb-2 sm:grid-cols-2">
                              {row.changes.map(({ label, value }) => (
                                <div key={label}>
                                  <dt className="text-sm font-semibold">{label}</dt>
                                  <dd>{value}</dd>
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
            {invalidCount ? <p className="text-sm">Sửa các dòng lỗi trong Excel rồi xem trước lại.</p> : null}
          </div>
        ) : null}
        <footer className="flex flex-wrap justify-end gap-3 border-t border-[var(--outline-variant)] pt-4">
          {reviewData?.previewVersion && !completed ? (
            <button type="button" disabled={busy} onClick={() => void commit()} className={primaryButton}>
              {commitMutation.isPending ? "Đang ghi…" : "Ghi đặt phòng"}
            </button>
          ) : null}
          <button type="button" disabled={busy} onClick={onClose} className={secondaryButton}>Đóng</button>
        </footer>
      </div>
    </RevenueBookDialog>
  );
}
