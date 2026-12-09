"use client";

import { useCallback, useMemo, useState, type FormEvent } from "react";
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import { showConfirmDialog, showErrorAlert, showSuccessAlert } from "@/libs/swal";
import { ViDateInput } from "@/components/ui/vi-date-input";
import { useKbttCccdExceptions } from "../hooks/use-kbtt-submission-config";
import {
  BCA_APPROVAL_STATUS_META,
  BCA_EXEMPTION_CATEGORY_LABELS,
  type BcaCccdExceptionItem,
  type BcaExceptionApprovalStatus,
  type BcaExemptionCategory,
} from "../types/bca-submission-contract";
import { errorText, formatDateTime } from "./kbtt-connection-format";

type Props = {
  hotelId: string;
  canManage: boolean;
};

const APPROVAL_FILTERS: Array<{ value: BcaExceptionApprovalStatus | "ALL"; label: string }> = [
  { value: "ALL", label: "Tất cả" },
  { value: "APPROVED", label: "Đang áp dụng" },
  { value: "PENDING_APPROVAL", label: "Chờ phê duyệt" },
  { value: "REJECTED", label: "Đã từ chối" },
  { value: "REVOKED", label: "Đã thu hồi" },
];

export function KbttCccdExceptionsSection({ hotelId, canManage }: Props) {
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<BcaExceptionApprovalStatus | "ALL">("ALL");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [detailRow, setDetailRow] = useState<BcaCccdExceptionItem | null>(null);

  const [cccd, setCccd] = useState("");
  const [category, setCategory] = useState<BcaExemptionCategory>("LEGAL_EXEMPTION");
  const [reason, setReason] = useState("");
  const [expiresDate, setExpiresDate] = useState("");
  const [autoApprove, setAutoApprove] = useState(false);

  const params = useMemo(
    () => ({
      page,
      limit: 10,
      approvalStatus: statusFilter === "ALL" ? undefined : statusFilter,
    }),
    [page, statusFilter],
  );

  const { list, creating, updatingApproval, revoking, createException, updateApproval, revokeException } =
    useKbttCccdExceptions(hotelId, params);

  function resetCreateForm() {
    setCccd("");
    setCategory("LEGAL_EXEMPTION");
    setReason("");
    setExpiresDate("");
    setAutoApprove(false);
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = cccd.trim().replace(/[\s._-]+/g, "");
    if (!/^\d{12}$/.test(normalized)) {
      await showErrorAlert("CCCD chưa hợp lệ", "Vui lòng nhập đúng 12 chữ số CCCD / Căn cước.");
      return;
    }
    if (reason.trim().length < 5) {
      await showErrorAlert(
        "Thiếu cơ sở miễn trừ",
        "Vui lòng nhập rõ lý do miễn khai báo (tối thiểu 5 ký tự).",
      );
      return;
    }

    const expiresAt = expiresDate ? `${expiresDate}T23:59:59+07:00` : null;
    try {
      await createException({
        cccd: normalized,
        exemptionCategory: category,
        reason: reason.trim(),
        expiresAt,
        autoApprove,
      });
      resetCreateForm();
      setShowCreateModal(false);
      await showSuccessAlert(
        "Ngoại lệ CCCD",
        autoApprove
          ? "Đã lưu và phê duyệt ngoại lệ CCCD (chỉ lưu mã băm bảo mật)."
          : "Đã tạo yêu cầu ngoại lệ CCCD ở trạng thái chờ phê duyệt.",
      );
    } catch (error) {
      await showErrorAlert("Không thể thêm ngoại lệ CCCD", errorText(error));
    }
  }

  const handleApproval = useCallback(
    async (item: BcaCccdExceptionItem, decision: "APPROVED" | "REJECTED") => {
      const confirm = await showConfirmDialog({
        title: decision === "APPROVED" ? "Phê duyệt ngoại lệ CCCD?" : "Từ chối ngoại lệ CCCD?",
        text:
          decision === "APPROVED"
            ? `Xác nhận miễn gửi khai báo BCA cho CCCD ${item.maskedCccd}? Mọi lượt bỏ qua sẽ được lưu vết kiểm toán.`
            : `Từ chối yêu cầu miễn khai báo cho CCCD ${item.maskedCccd}?`,
        confirmText: decision === "APPROVED" ? "Phê duyệt" : "Từ chối",
        cancelText: "Hủy bỏ",
        reverseButtons: false,
      });
      if (!confirm.isConfirmed) return;
      try {
        await updateApproval({ id: item.id, approvalStatus: decision });
        setDetailRow((current) => (current?.id === item.id ? null : current));
        await showSuccessAlert(
          "Cập nhật thành công",
          decision === "APPROVED" ? "Đã phê duyệt ngoại lệ CCCD." : "Đã từ chối ngoại lệ CCCD.",
        );
      } catch (error) {
        await showErrorAlert("Không thể cập nhật trạng thái", errorText(error));
      }
    },
    [updateApproval],
  );

  const handleRevoke = useCallback(
    async (item: BcaCccdExceptionItem) => {
      const confirm = await showConfirmDialog({
        title: "Thu hồi ngoại lệ CCCD?",
        text: `CCCD ${item.maskedCccd} sẽ không còn được bỏ qua ở các lượt lưu trú tiếp theo. Lịch sử kiểm toán trước đó vẫn được giữ nguyên.`,
        confirmText: "Thu hồi",
        cancelText: "Hủy bỏ",
        reverseButtons: false,
      });
      if (!confirm.isConfirmed) return;
      try {
        await revokeException({ id: item.id });
        setDetailRow((current) => (current?.id === item.id ? null : current));
        await showSuccessAlert("Đã thu hồi ngoại lệ", `Đã thu hồi ngoại lệ cho ${item.maskedCccd}.`);
      } catch (error) {
        await showErrorAlert("Không thể thu hồi ngoại lệ", errorText(error));
      }
    },
    [revokeException],
  );

  const columns = useMemo<ColumnDef<BcaCccdExceptionItem>[]>(
    () => [
      {
        id: "maskedCccd",
        header: "Số CCCD (ẩn)",
        cell: ({ row }) => (
          <span className="whitespace-nowrap font-mono text-sm font-bold text-slate-900">
            {row.original.maskedCccd}
          </span>
        ),
      },
      {
        id: "category",
        header: "Nhóm miễn trừ",
        cell: ({ row }) => (
          <span className="text-sm text-slate-800">
            {BCA_EXEMPTION_CATEGORY_LABELS[row.original.exemptionCategory]}
          </span>
        ),
      },
      {
        id: "status",
        header: "Trạng thái duyệt",
        cell: ({ row }) => {
          const meta = BCA_APPROVAL_STATUS_META[row.original.approvalStatus];
          return (
            <span
              className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-bold ${meta.badgeClass}`}
            >
              {meta.label}
            </span>
          );
        },
      },
      {
        id: "skippedCount",
        header: "Lượt đã bỏ qua",
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs font-semibold text-slate-700 tabular-nums">
            {row.original.skippedCount}
          </span>
        ),
      },
      {
        id: "createdAt",
        header: "Ngày tạo",
        cell: ({ row }) => (
          <span className="whitespace-nowrap font-mono text-xs text-slate-600 tabular-nums">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
      },
      {
        id: "actions",
        header: "Thao tác",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setDetailRow(item);
                }}
                className="min-h-9 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Chi tiết
              </button>
              {canManage && item.approvalStatus === "PENDING_APPROVAL" ? (
                <button
                  type="button"
                  disabled={updatingApproval}
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleApproval(item, "APPROVED");
                  }}
                  className="min-h-9 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                >
                  Duyệt
                </button>
              ) : null}
              {canManage &&
              (item.approvalStatus === "APPROVED" || item.approvalStatus === "PENDING_APPROVAL") ? (
                <button
                  type="button"
                  disabled={revoking}
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleRevoke(item);
                  }}
                  className="min-h-9 whitespace-nowrap rounded-lg border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                >
                  Thu hồi
                </button>
              ) : null}
            </div>
          );
        },
      },
    ],
    [canManage, handleApproval, handleRevoke, revoking, updatingApproval],
  );

  const items = list.data?.items ?? [];
  const table = useReactTable({
    data: items,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  const total = list.data?.total ?? 0;
  const totalPages = list.data?.totalPages ?? 1;

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h2 className="text-balance text-base font-bold text-slate-900">
            Danh sách ngoại lệ theo CCCD
          </h2>
          <p className="mt-1 text-sm text-slate-600 text-pretty">
            Chỉ áp dụng cho trường hợp được miễn khai báo theo quy định hoặc đã xác minh không phải gửi. Hệ thống chỉ lưu mã băm bảo mật HMAC (không lưu CCCD dạng rõ) và ghi nhật ký mọi lượt bỏ qua.
          </p>
        </div>
        {canManage ? (
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="min-h-11 whitespace-nowrap rounded-xl bg-[#0f6756] px-4 text-sm font-semibold text-white shadow-2xs hover:bg-[#0c5245]"
          >
            Thêm ngoại lệ CCCD
          </button>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lọc trạng thái ngoại lệ CCCD">
        {APPROVAL_FILTERS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            onClick={() => {
              setStatusFilter(opt.value);
              setPage(1);
            }}
            className={`min-h-9 whitespace-nowrap rounded-lg border px-3 text-xs font-semibold transition-colors ${
              statusFilter === opt.value
                ? "border-[#0f6756] bg-[#0f6756] text-white"
                : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {list.isPending ? (
        <p className="py-5 text-center text-sm text-slate-500" role="status">
          Đang tải danh sách ngoại lệ…
        </p>
      ) : list.isError ? (
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800" role="alert">
          {errorText(list.error)}
        </p>
      ) : items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-200 py-7 text-center text-sm text-slate-500">
          Chưa có bản ghi ngoại lệ CCCD nào.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-left text-sm text-slate-700">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-600">
              {table.getHeaderGroups().map((hg) => (
                <tr key={hg.id}>
                  {hg.headers.map((header) => (
                    <th
                      key={header.id}
                      className={`whitespace-nowrap px-4 py-3 ${
                        header.id === "actions" ? "text-right" : "text-left"
                      }`}
                    >
                      {header.isPlaceholder
                        ? null
                        : flexRender(header.column.columnDef.header, header.getContext())}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-slate-100">
              {table.getRowModel().rows.map((row) => (
                <tr
                  key={row.id}
                  onClick={() => setDetailRow(row.original)}
                  className="cursor-pointer transition-colors hover:bg-slate-50/80"
                >
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="px-4 py-3">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {total > 10 ? (
        <div className="flex items-center justify-between text-xs text-slate-600">
          <span>
            Tổng <strong className="text-slate-900 tabular-nums">{total}</strong> bản ghi
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="min-h-9 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 font-semibold text-slate-700 disabled:opacity-40"
            >
              Trước
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="min-h-9 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 font-semibold text-slate-700 disabled:opacity-40"
            >
              Sau
            </button>
          </div>
        </div>
      ) : null}

      {showCreateModal ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bca-create-exception-title"
          onClick={() => setShowCreateModal(false)}
        >
          <form
            onSubmit={(e) => void handleCreate(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4"
            autoComplete="off"
          >
            <div className="flex items-center justify-between gap-3">
              <h3
                id="bca-create-exception-title"
                className="text-balance text-lg font-bold text-slate-900"
              >
                Thêm ngoại lệ CCCD
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="min-h-9 whitespace-nowrap rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Đóng
              </button>
            </div>

            <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 text-pretty">
              Không loại trừ các lượt lưu trú thuộc diện bắt buộc khai báo. Số CCCD sẽ được chuẩn hóa và chuyển thành mã băm HMAC ngay khi lưu; hệ thống không lưu số CCCD gốc.
            </p>

            <div>
              <label htmlFor="bca-exc-cccd" className="mb-1.5 block text-sm font-semibold text-slate-700">
                Số CCCD / Căn cước (12 chữ số)
              </label>
              <input
                id="bca-exc-cccd"
                value={cccd}
                onChange={(e) => setCccd(e.target.value)}
                required
                maxLength={24}
                inputMode="numeric"
                placeholder="VD: 079201001234"
                className="min-h-11 w-full rounded-xl border border-slate-200 px-3.5 text-base text-slate-900 focus:border-[#0f6756] focus:outline-none focus:ring-1 focus:ring-[#0f6756]"
              />
            </div>

            <div>
              <label htmlFor="bca-exc-cat" className="mb-1.5 block text-sm font-semibold text-slate-700">
                Phân loại miễn trừ
              </label>
              <select
                id="bca-exc-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as BcaExemptionCategory)}
                className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 focus:border-[#0f6756] focus:outline-none focus:ring-1 focus:ring-[#0f6756]"
              >
                {(Object.entries(BCA_EXEMPTION_CATEGORY_LABELS) as Array<[BcaExemptionCategory, string]>).map(
                  ([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ),
                )}
              </select>
            </div>

            <div>
              <label htmlFor="bca-exc-reason" className="mb-1.5 block text-sm font-semibold text-slate-700">
                Lý do &amp; căn cứ xác minh
              </label>
              <textarea
                id="bca-exc-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
                rows={3}
                maxLength={500}
                placeholder="VD: Nhân sự quản lý đã đăng ký thường trú tại địa chỉ cơ sở theo hồ sơ nội bộ."
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#0f6756] focus:outline-none focus:ring-1 focus:ring-[#0f6756]"
              />
            </div>

            <div>
              <label htmlFor="bca-exc-exp" className="mb-1.5 block text-sm font-semibold text-slate-700">
                Ngày hết hạn (không bắt buộc)
              </label>
              <ViDateInput
                id="bca-exc-exp"
                ariaLabel="Ngày hết hạn"
                value={expiresDate}
                onChange={setExpiresDate}
                className="min-h-11 w-full rounded-xl border border-slate-200 px-3.5 text-sm text-slate-900 focus-within:border-[#0f6756] focus-within:outline-none focus-within:ring-1 focus-within:ring-[#0f6756]"
              />
            </div>

            <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={autoApprove}
                onChange={(e) => setAutoApprove(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-[#0f6756]"
              />
              <span className="text-pretty">
                Phê duyệt áp dụng ngay (mặc định tạo ở trạng thái chờ phê duyệt).
              </span>
            </label>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="min-h-11 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Hủy bỏ
              </button>
              <button
                type="submit"
                disabled={creating}
                className="min-h-11 whitespace-nowrap rounded-xl bg-[#0f6756] px-5 text-sm font-semibold text-white hover:bg-[#0c5245] disabled:opacity-50"
              >
                {creating ? "Đang lưu…" : "Lưu ngoại lệ"}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {detailRow ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bca-exc-detail-title"
          onClick={() => setDetailRow(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <h3 id="bca-exc-detail-title" className="text-balance text-lg font-bold text-slate-900">
                Chi tiết ngoại lệ CCCD {detailRow.maskedCccd}
              </h3>
              <button
                type="button"
                onClick={() => setDetailRow(null)}
                className="min-h-9 whitespace-nowrap rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Đóng
              </button>
            </div>
            <dl className="grid gap-3 sm:grid-cols-2 text-sm">
              <div>
                <dt className="text-xs text-slate-500">Trạng thái</dt>
                <dd className="mt-1 font-bold text-slate-900">
                  {BCA_APPROVAL_STATUS_META[detailRow.approvalStatus].label}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Nhóm miễn trừ</dt>
                <dd className="mt-1 font-semibold text-slate-900">
                  {BCA_EXEMPTION_CATEGORY_LABELS[detailRow.exemptionCategory]}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Người tạo / Thời gian</dt>
                <dd className="mt-1 text-slate-800">
                  {detailRow.createdByName ?? "—"} · {formatDateTime(detailRow.createdAt)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Người duyệt / Hết hạn</dt>
                <dd className="mt-1 text-slate-800">
                  {detailRow.approvedByName ?? "Chưa duyệt"}
                  {detailRow.expiresAt ? ` · Hết hạn ${formatDateTime(detailRow.expiresAt)}` : ""}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-slate-500">Lý do &amp; căn cứ</dt>
                <dd className="mt-1 rounded-xl border border-slate-200 bg-slate-50 p-3 text-pretty text-slate-800">
                  {detailRow.reason}
                </dd>
              </div>
              {detailRow.revokeReason ? (
                <div className="sm:col-span-2">
                  <dt className="text-xs text-slate-500">Ghi chú từ chối / thu hồi</dt>
                  <dd className="mt-1 text-pretty text-rose-700">{detailRow.revokeReason}</dd>
                </div>
              ) : null}
            </dl>
            {canManage ? (
              <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-3">
                {detailRow.approvalStatus === "PENDING_APPROVAL" ? (
                  <>
                    <button
                      type="button"
                      disabled={updatingApproval}
                      onClick={() => void handleApproval(detailRow, "REJECTED")}
                      className="min-h-10 whitespace-nowrap rounded-xl border border-rose-200 bg-white px-4 text-sm font-semibold text-rose-700 hover:bg-rose-50"
                    >
                      Từ chối
                    </button>
                    <button
                      type="button"
                      disabled={updatingApproval}
                      onClick={() => void handleApproval(detailRow, "APPROVED")}
                      className="min-h-10 whitespace-nowrap rounded-xl bg-[#0f6756] px-4 text-sm font-semibold text-white hover:bg-[#0c5245]"
                    >
                      Phê duyệt
                    </button>
                  </>
                ) : detailRow.approvalStatus === "APPROVED" ? (
                  <button
                    type="button"
                    disabled={revoking}
                    onClick={() => void handleRevoke(detailRow)}
                    className="min-h-10 whitespace-nowrap rounded-xl border border-rose-200 bg-white px-4 text-sm font-semibold text-rose-700 hover:bg-rose-50"
                  >
                    Thu hồi ngoại lệ
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
