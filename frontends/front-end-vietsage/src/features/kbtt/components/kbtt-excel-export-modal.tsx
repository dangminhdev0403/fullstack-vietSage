"use client";

import { useCallback, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { showErrorAlert, showSuccessAlert } from "@/libs/swal";
import { kbttRepository } from "../repositories/kbtt-repository";
import { kbttResource } from "../resources/kbtt-resource";
import type {
  CitizenshipKind,
  KbttExcelExportQuery,
  KbttExcelPreviewInvalidItem,
  KbttExcelPreviewValidItem,
} from "../types/kbtt-contract";

type KbttExcelExportModalProps = {
  hotelId: string;
  filters: Pick<
    KbttExcelExportQuery,
    "q" | "status" | "nationality" | "checkInDate"
  >;
  onClose: () => void;
  onEditOccupant?: (occupantId: string) => void;
};

type ActiveTab = "invalid" | "vietnamese" | "foreign";

function triggerBrowserDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function KbttExcelExportModal({
  hotelId,
  filters,
  onClose,
  onEditOccupant,
}: KbttExcelExportModalProps) {
  const [rebaseOutOfWindowToToday, setRebaseOutOfWindowToToday] =
    useState(false);
  const [includeSubmitted, setIncludeSubmitted] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>("invalid");
  const [downloadingKind, setDownloadingKind] = useState<
    CitizenshipKind | "BOTH" | null
  >(null);

  const boundResource = useMemo(
    () => kbttResource.bind({ hotelId }),
    [hotelId],
  );

  const exportQueryParams = useMemo<KbttExcelExportQuery>(
    () => ({
      q: filters.q?.trim() || undefined,
      status: filters.status,
      nationality: filters.nationality,
      checkInDate: filters.checkInDate || undefined,
      includeSubmitted,
      rebaseOutOfWindowToToday,
    }),
    [
      filters.q,
      filters.status,
      filters.nationality,
      filters.checkInDate,
      includeSubmitted,
      rebaseOutOfWindowToToday,
    ],
  );

  const previewQuery = useQuery(
    useMemo(
      () => boundResource.queries.exportExcelPreview.options(exportQueryParams),
      [boundResource, exportQueryParams],
    ),
  );

  const preview = previewQuery.data;
  const summary = preview?.summary;
  const vnCount = summary?.vietnameseValidCount ?? 0;
  const foreignCount = summary?.foreignValidCount ?? 0;
  const invalidCount = summary?.invalidCount ?? 0;
  const outOfWindowBlockedCount = summary?.outOfWindowBlockedCount ?? 0;
  const rebasedCount = summary?.rebasedCount ?? 0;

  const resolvedTab: ActiveTab = useMemo(() => {
    if (!preview) return activeTab;
    if (activeTab === "invalid" && invalidCount === 0) {
      if (vnCount > 0) return "vietnamese";
      if (foreignCount > 0) return "foreign";
    }
    return activeTab;
  }, [activeTab, preview, invalidCount, vnCount, foreignCount]);

  const handleDownload = useCallback(
    async (kind: CitizenshipKind) => {
      setDownloadingKind(kind);
      try {
        const { blob, filename } = await kbttRepository.downloadExportExcel(
          hotelId,
          kind,
          exportQueryParams,
        );
        triggerBrowserDownload(blob, filename);
        const label =
          kind === "VIETNAMESE"
            ? `Công dân Việt Nam (${vnCount} hồ sơ hợp lệ)`
            : `Người nước ngoài (${foreignCount} hồ sơ hợp lệ)`;
        await showSuccessAlert(
          "Đã xuất file Excel chuẩn BCA",
          `Đã tải xuống tệp ${label}. Bạn có thể nhập trực tiếp lên cổng BCA.`,
        );
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Không thể tải file Excel BCA.";
        await showErrorAlert("Xuất Excel thất bại", message);
      } finally {
        setDownloadingKind(null);
      }
    },
    [hotelId, exportQueryParams, vnCount, foreignCount],
  );

  const handleDownloadBoth = useCallback(async () => {
    setDownloadingKind("BOTH");
    try {
      const [vnFile, foreignFile] = await Promise.all([
        kbttRepository.downloadExportExcel(
          hotelId,
          "VIETNAMESE",
          exportQueryParams,
        ),
        kbttRepository.downloadExportExcel(
          hotelId,
          "FOREIGN",
          exportQueryParams,
        ),
      ]);
      triggerBrowserDownload(vnFile.blob, vnFile.filename);
      setTimeout(() => {
        triggerBrowserDownload(foreignFile.blob, foreignFile.filename);
      }, 250);
      await showSuccessAlert(
        "Đã xuất đủ 2 tệp Excel BCA",
        `Đã tải tệp Công dân Việt Nam (${vnCount} hồ sơ) và tệp Người nước ngoài (${foreignCount} hồ sơ).`,
      );
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Không thể tải file Excel BCA.";
      await showErrorAlert("Xuất Excel thất bại", message);
    } finally {
      setDownloadingKind(null);
    }
  }, [hotelId, exportQueryParams, vnCount, foreignCount]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="kbtt-excel-export-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-800">
              XUẤT EXCEL NHẬP THỦ CÔNG CỔNG BCA
            </p>
            <h2
              id="kbtt-excel-export-title"
              className="mt-1 text-xl font-semibold text-slate-900 text-balance"
            >
              Kiểm duyệt & xuất tệp Excel chuẩn BCA (.xlsx)
            </h2>
            <p className="mt-1 text-sm text-slate-600 text-pretty">
              Chỉ xuất dữ liệu thực hợp lệ theo đúng mẫu riêng của Công dân Việt
              Nam và Người nước ngoài. Hồ sơ lỗi sẽ bị loại khỏi tệp để đảm bảo
              nhập thành công trên cổng BCA.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
            aria-label="Đóng hộp thoại xuất Excel"
          >
            <svg
              className="h-5 w-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        {/* Options Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-6 py-3">
          <div className="flex flex-wrap items-center gap-5">
            <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-800">
              <input
                type="checkbox"
                checked={rebaseOutOfWindowToToday}
                onChange={(e) => setRebaseOutOfWindowToToday(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
              />
              <span>
                Đổi ngày đến quá hạn về hôm nay (tự tính ngày lưu trú từ hôm nay)
              </span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-700">
              <input
                type="checkbox"
                checked={includeSubmitted}
                onChange={(e) => setIncludeSubmitted(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
              />
              <span>Bao gồm hồ sơ đã gửi BCA</span>
            </label>
          </div>

          <button
            type="button"
            onClick={() => previewQuery.refetch()}
            disabled={previewQuery.isFetching}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-100 disabled:opacity-50"
          >
            <span>
              {previewQuery.isFetching ? "Đang kiểm duyệt..." : "Kiểm duyệt lại"}
            </span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {previewQuery.isPending ? (
            <div className="flex min-h-48 items-center justify-center text-sm text-slate-600">
              Đang kiểm duyệt dữ liệu hồ sơ theo quy chuẩn BCA...
            </div>
          ) : previewQuery.isError ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
              Không thể kiểm duyệt dữ liệu xuất Excel. Vui lòng thử lại.
            </div>
          ) : (
            <>
              {/* Summary Strip + Download Cards */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {/* VN Card */}
                <div className="flex flex-col justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wide text-emerald-900">
                        Công dân Việt Nam (TBLT)
                      </span>
                      <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-900 whitespace-nowrap">
                        {vnCount} hợp lệ
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-slate-600 text-pretty">
                      Mẫu 19 cột kèm danh mục tỉnh/xã và loại giấy tờ chuẩn BCA.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={vnCount === 0 || downloadingKind !== null}
                    onClick={() => handleDownload("VIETNAMESE")}
                    className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl bg-emerald-800 px-3.5 py-2 text-sm font-semibold text-white whitespace-nowrap transition-colors hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {downloadingKind === "VIETNAMESE"
                      ? "Đang tạo tệp..."
                      : `Tải Excel Việt Nam (${vnCount})`}
                  </button>
                </div>

                {/* Foreign Card */}
                <div className="flex flex-col justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/60 p-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wide text-blue-900">
                        Người nước ngoài (KBTT)
                      </span>
                      <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-900 whitespace-nowrap">
                        {foreignCount} hợp lệ
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-slate-600 text-pretty">
                      Mẫu 12 cột chuẩn hộ chiếu, mã quốc tịch và thời hạn tạm trú.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={foreignCount === 0 || downloadingKind !== null}
                    onClick={() => handleDownload("FOREIGN")}
                    className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-3.5 py-2 text-sm font-semibold text-white whitespace-nowrap transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {downloadingKind === "FOREIGN"
                      ? "Đang tạo tệp..."
                      : `Tải Excel Nước ngoài (${foreignCount})`}
                  </button>
                </div>

                {/* Invalid Summary Card */}
                <div className="flex flex-col justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wide text-amber-900">
                        Hồ sơ không hợp lệ
                      </span>
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900 whitespace-nowrap">
                        {invalidCount} bị loại
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-slate-700 text-pretty">
                      {invalidCount === 0
                        ? "Tất cả hồ sơ đang xét đều đạt chuẩn để đẩy lên BCA."
                        : outOfWindowBlockedCount > 0 && !rebaseOutOfWindowToToday
                          ? `Có ${outOfWindowBlockedCount} hồ sơ quá khung ngày đến hôm nay/hôm qua. Bật tuỳ chọn đổi ngày về hôm nay nếu cần xuất.`
                          : "Các hồ sơ lỗi đã được loại khỏi tệp Excel. Hãy sửa thông tin rồi kiểm duyệt lại."}
                    </p>
                  </div>
                  {vnCount > 0 && foreignCount > 0 ? (
                    <button
                      type="button"
                      disabled={downloadingKind !== null}
                      onClick={handleDownloadBoth}
                      className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-800 whitespace-nowrap transition-colors hover:bg-slate-100 disabled:opacity-45"
                    >
                      {downloadingKind === "BOTH"
                        ? "Đang tải 2 tệp..."
                        : `Tải cả 2 tệp (${vnCount + foreignCount})`}
                    </button>
                  ) : (
                    <div className="text-xs text-slate-600">
                      Đã bỏ qua {summary?.skippedSubmittedCount ?? 0} hồ sơ đã
                      gửi BCA.
                    </div>
                  )}
                </div>
              </div>

              {rebasedCount > 0 ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900 text-pretty">
                  Đã tự động chuyển ngày đến về hôm nay ({preview?.todayYmd}) và
                  tính lại ngày lưu trú cho <strong>{rebasedCount}</strong> hồ
                  sơ quá khung ngày cũ (chỉ áp dụng cho tệp Excel xuất ra, không
                  ghi đè ngày check-in gốc của lượt lưu trú).
                </div>
              ) : null}

              {/* Tabs */}
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
                <button
                  type="button"
                  onClick={() => setActiveTab("invalid")}
                  className={`rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                    resolvedTab === "invalid"
                      ? "bg-amber-100 text-amber-950"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  Hồ sơ lỗi / bị loại ({invalidCount})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("vietnamese")}
                  className={`rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                    resolvedTab === "vietnamese"
                      ? "bg-emerald-100 text-emerald-950"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  Việt Nam hợp lệ ({vnCount})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("foreign")}
                  className={`rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                    resolvedTab === "foreign"
                      ? "bg-blue-100 text-blue-950"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  Nước ngoài hợp lệ ({foreignCount})
                </button>
              </div>

              {/* Tab Content */}
              {resolvedTab === "invalid" ? (
                <InvalidItemsTable
                  items={preview?.invalidItems ?? []}
                  onEditOccupant={onEditOccupant}
                />
              ) : resolvedTab === "vietnamese" ? (
                <ValidItemsTable
                  items={preview?.vietnameseValid ?? []}
                  emptyMessage="Không có hồ sơ Công dân Việt Nam nào hợp lệ trong bộ lọc hiện tại."
                />
              ) : (
                <ValidItemsTable
                  items={preview?.foreignValid ?? []}
                  emptyMessage="Không có hồ sơ Người nước ngoài nào hợp lệ trong bộ lọc hiện tại."
                />
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3">
          <p className="text-xs text-slate-600 text-pretty">
            Tổng quét: <strong>{summary?.totalScanned ?? 0}</strong> hồ sơ · Khung
            ngày BCA: <strong>{preview?.yesterdayYmd ?? "—"}</strong> đến{" "}
            <strong>{preview?.todayYmd ?? "—"}</strong>
          </p>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-100"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}

function InvalidItemsTable({
  items,
  onEditOccupant,
}: {
  items: KbttExcelPreviewInvalidItem[];
  onEditOccupant?: (occupantId: string) => void;
}) {
  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-6 text-center text-sm text-emerald-900">
        Không có hồ sơ lỗi. Toàn bộ danh sách hợp lệ đã sẵn sàng xuất tệp Excel.
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200">
      <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
        <thead className="bg-slate-50 text-slate-700">
          <tr>
            <th className="px-3.5 py-2.5 font-semibold whitespace-nowrap">Phòng</th>
            <th className="px-3.5 py-2.5 font-semibold whitespace-nowrap">Khách lưu trú</th>
            <th className="px-3.5 py-2.5 font-semibold whitespace-nowrap">Phân loại</th>
            <th className="px-3.5 py-2.5 font-semibold">Nguyên nhân bị loại</th>
            {onEditOccupant ? (
              <th className="px-3.5 py-2.5 text-right font-semibold whitespace-nowrap">
                Thao tác
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 bg-white">
          {items.map((item) => (
            <tr key={item.occupantId} className="hover:bg-slate-50/70">
              <td className="px-3.5 py-3 font-semibold text-slate-900 whitespace-nowrap">
                {item.roomNumber}
              </td>
              <td className="px-3.5 py-3 font-medium text-slate-900">
                {item.fullName}
              </td>
              <td className="px-3.5 py-3 whitespace-nowrap">
                <span
                  className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${
                    item.citizenshipKind === "VIETNAMESE"
                      ? "bg-emerald-50 text-emerald-800"
                      : "bg-blue-50 text-blue-800"
                  }`}
                >
                  {item.citizenshipKind === "VIETNAMESE"
                    ? "Việt Nam"
                    : "Nước ngoài"}
                </span>
              </td>
              <td className="px-3.5 py-3 text-rose-800">
                <ul className="list-disc space-y-1 pl-4">
                  {item.reasons.map((reason, idx) => (
                    <li key={idx} className="text-pretty">
                      {reason}
                    </li>
                  ))}
                </ul>
              </td>
              {onEditOccupant ? (
                <td className="px-3.5 py-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => onEditOccupant(item.occupantId)}
                    className="inline-flex min-h-8 items-center rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-100"
                  >
                    Sửa hồ sơ
                  </button>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ValidItemsTable({
  items,
  emptyMessage,
}: {
  items: KbttExcelPreviewValidItem[];
  emptyMessage: string;
}) {
  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-sm text-slate-600">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200">
      <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
        <thead className="bg-slate-50 text-slate-700">
          <tr>
            <th className="px-3.5 py-2.5 font-semibold whitespace-nowrap">STT</th>
            <th className="px-3.5 py-2.5 font-semibold whitespace-nowrap">Phòng</th>
            <th className="px-3.5 py-2.5 font-semibold whitespace-nowrap">Họ tên</th>
            <th className="px-3.5 py-2.5 font-semibold whitespace-nowrap">Số giấy tờ</th>
            <th className="px-3.5 py-2.5 font-semibold whitespace-nowrap">Quốc tịch</th>
            <th className="px-3.5 py-2.5 font-semibold whitespace-nowrap">Ngày đến</th>
            <th className="px-3.5 py-2.5 font-semibold whitespace-nowrap">Ngày đi dự kiến</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 bg-white">
          {items.map((item, idx) => (
            <tr key={item.occupantId} className="hover:bg-slate-50/70">
              <td className="px-3.5 py-2.5 text-slate-500 whitespace-nowrap">
                {idx + 1}
              </td>
              <td className="px-3.5 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                {item.roomNumber}
              </td>
              <td className="px-3.5 py-2.5 font-medium text-slate-900">
                {item.fullName}
              </td>
              <td className="px-3.5 py-2.5 font-mono text-slate-800 whitespace-nowrap">
                {item.identityNumber}
              </td>
              <td className="px-3.5 py-2.5 text-slate-700 whitespace-nowrap">
                {item.nationalityDisplay}
              </td>
              <td className="px-3.5 py-2.5 whitespace-nowrap">
                <div className="flex items-center gap-1.5">
                  <span className="font-medium text-slate-900">
                    {item.arrivalDate}
                  </span>
                  {item.rebasedToToday ? (
                    <span
                      className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800 whitespace-nowrap"
                      title={
                        item.originalArrivalDate
                          ? `Ngày đến gốc: ${item.originalArrivalDate}`
                          : undefined
                      }
                    >
                      Đổi hôm nay
                    </span>
                  ) : null}
                </div>
              </td>
              <td className="px-3.5 py-2.5 text-slate-800 whitespace-nowrap">
                {item.departureDate}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
