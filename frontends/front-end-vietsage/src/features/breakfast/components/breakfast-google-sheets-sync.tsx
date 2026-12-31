"use client";

import { useState } from "react";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import {
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
} from "@/libs/swal";
import { useHotelBreakfastMutations } from "../hooks/use-hotel-breakfast";
import type { BreakfastGoogleSheetPreviewResponse } from "../types/breakfast-contract";
import { formatBreakfastPrice } from "../utils/breakfast-display";

type Props = {
  hotelId: string;
  defaultGoogleSheetId?: string | null;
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

export function BreakfastGoogleSheetsSync({
  hotelId,
  defaultGoogleSheetId,
}: Props) {
  const [preview, setPreview] =
    useState<BreakfastGoogleSheetPreviewResponse | null>(null);

  const {
    previewGoogleSheet,
    commitGoogleSheet,
    isPreviewingGoogleSheet,
    isCommittingGoogleSheet,
  } = useHotelBreakfastMutations(hotelId);

  const handlePreview = async () => {
    if (
      !defaultGoogleSheetId ||
      isPreviewingGoogleSheet ||
      isCommittingGoogleSheet
    )
      return;
    setPreview(null);

    try {
      const result = await previewGoogleSheet({
        mode: "replace",
      });
      setPreview(result);
    } catch (err) {
      setPreview(null);
      await showErrorAlert("Không thể đọc Google Sheets", err);
    }
  };

  const handleCommit = async () => {
    if (
      !preview ||
      preview.errors.length > 0 ||
      isCommittingGoogleSheet ||
      isPreviewingGoogleSheet
    )
      return;

    const hasDeletes =
      (preview.summary.deletes ?? preview.summary.delete ?? 0) > 0;
    const { isConfirmed } = await showConfirmDialog({
      icon: "question",
      popupSize: "medium",
      title: "Áp dụng đồng bộ thực đơn?",
      text: hasDeletes
        ? "Thực đơn hiện tại sẽ được cập nhật theo Google Sheets và xóa các món không còn trong sheet."
        : "Thực đơn hiện tại sẽ được cập nhật theo dữ liệu từ Google Sheets.",
      confirmText: "Đồng bộ ngay",
      cancelText: "Hủy bỏ",
    });
    if (!isConfirmed) return;

    try {
      const res = await commitGoogleSheet({
        expectedHash: preview.workbookHash,
        mode: preview.mode,
      });
      const doneCreates = res.summary.creates ?? res.summary.create ?? 0;
      const doneUpdates = res.summary.updates ?? res.summary.update ?? 0;
      const doneDeletes = res.summary.deletes ?? res.summary.delete ?? 0;
      setPreview(null);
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
    <section
      className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs"
      aria-labelledby="breakfast-gsheet-sync-title"
      aria-busy={isPreviewingGoogleSheet || isCommittingGoogleSheet}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3
          id="breakfast-gsheet-sync-title"
          className="text-balance text-lg font-bold text-[#25483f]"
        >
          Đồng bộ thực đơn qua Google Sheets
        </h3>
        <button
          type="button"
          disabled={
            !defaultGoogleSheetId ||
            isPreviewingGoogleSheet ||
            isCommittingGoogleSheet
          }
          onClick={() => void handlePreview()}
          className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl border border-emerald-200 bg-emerald-50 px-4 text-base font-semibold text-emerald-700 hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <VsIcon name="preview" className="text-lg" />
          {isPreviewingGoogleSheet ? "Đang đọc sheet..." : "Xem trước thay đổi"}
        </button>
      </div>
      {!defaultGoogleSheetId ? (
        <p role="status" className="text-pretty text-base text-amber-800">
          Chưa cấu hình Google Sheets cho khách sạn. Vui lòng liên hệ quản trị
          nền tảng để cập nhật liên kết.
        </p>
      ) : null}

      {/* Preview Result */}
      {preview ? (
        <div className="space-y-4 border-t border-slate-200 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-base font-semibold text-slate-700">
              Sheet:{" "}
              <strong className="text-slate-900">{preview.sheetTitle}</strong>
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-sm font-semibold text-emerald-700">
                {creates} tạo mới
              </span>
              <span className="rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-sm font-semibold text-sky-700">
                {updates} cập nhật
              </span>
              {deletes > 0 ? (
                <span className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-sm font-semibold text-rose-700">
                  {deletes} xóa
                </span>
              ) : null}
            </div>
          </div>

          {preview.errors.length > 0 ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-base text-rose-800">
              <p className="font-semibold">
                Lỗi dữ liệu cần sửa trên Google Sheets:
              </p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5">
                {preview.errors.map((err, idx) => (
                  <li key={idx}>{err}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {preview.warnings.length > 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-800">
              {preview.warnings.map((w, idx) => (
                <p key={idx}>{w}</p>
              ))}
            </div>
          ) : null}

          {preview.diff.length > 0 ? (
            <div className="max-h-64 overflow-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[640px] table-fixed border-collapse text-left text-base">
                <colgroup>
                  <col className="w-[15%]" />
                  <col className="w-[45%]" />
                  <col className="w-[20%]" />
                  <col className="w-[20%]" />
                </colgroup>
                <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-base font-semibold uppercase text-slate-600">
                  <tr>
                    <th scope="col" className="px-4 py-3 text-center">
                      Thao tác
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Tên món
                    </th>
                    <th scope="col" className="px-4 py-3 text-center">
                      Giá
                    </th>
                    <th scope="col" className="px-4 py-3 text-center">
                      QR khách
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {preview.diff.map((row, idx) => {
                    const badge = ACTION_BADGE[row.action];
                    return (
                      <tr
                        key={`${row.action}-${row.name}-${idx}`}
                        className="transition-colors hover:bg-emerald-50/70"
                      >
                        <td className="px-4 py-3 text-center align-middle">
                          <span
                            className={`inline-flex whitespace-nowrap rounded-full border px-2.5 py-0.5 text-base font-semibold ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                        </td>
                        <td className="break-words px-4 py-3 align-middle font-semibold text-slate-900">
                          {row.name}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-center align-middle tabular-nums text-slate-700">
                          {formatBreakfastPrice(row.price)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-center align-middle text-base font-medium text-slate-600">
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
      {preview ? (
        <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={() => setPreview(null)}
            disabled={isCommittingGoogleSheet}
            className="min-h-11 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-5 text-base font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            Hủy bỏ
          </button>
          {preview && preview.errors.length === 0 ? (
            <button
              type="button"
              disabled={isCommittingGoogleSheet || isPreviewingGoogleSheet}
              onClick={() => void handleCommit()}
              className="min-h-11 whitespace-nowrap rounded-xl bg-emerald-600 px-6 text-base font-semibold text-white shadow-xs shadow-emerald-600/20 hover:bg-emerald-500 disabled:opacity-60"
            >
              {isCommittingGoogleSheet ? "Đang đồng bộ..." : "Áp dụng đồng bộ"}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
