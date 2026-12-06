"use client";

import { useEffect, useState } from "react";
import { showConfirmDialog, showErrorAlert, showSuccessAlert } from "@/libs/swal";
import { useKbttSubmissionDetail } from "../hooks/use-kbtt-submission-config";
import {
  BCA_AUDIT_EVENT_LABELS,
  BCA_EXEMPTION_CATEGORY_LABELS,
  BCA_QUEUE_STATUS_META,
} from "../types/bca-submission-contract";
import { errorText, formatDateTime } from "./kbtt-connection-format";

type Props = {
  hotelId: string;
  submissionId: string | null;
  canManage: boolean;
  quotaReached: boolean;
  onClose: () => void;
  onRetry: (params: {
    id: string;
    bypassDailyLimit?: boolean;
    confirmReconciledNotOnBca?: boolean;
    reason?: string;
  }) => Promise<{ message: string }>;
  onReconcile: (params: {
    id: string;
    action: "MARK_SUBMITTED" | "DISMISS";
    note: string;
  }) => Promise<unknown>;
  retrying: boolean;
  reconciling: boolean;
};

export function KbttSubmissionDetailModal({
  hotelId,
  submissionId,
  canManage,
  quotaReached,
  onClose,
  onRetry,
  onReconcile,
  retrying,
  reconciling,
}: Props) {
  const detail = useKbttSubmissionDetail(hotelId, submissionId);
  const [confirmNotOnBca, setConfirmNotOnBca] = useState(false);
  const [bypassLimit, setBypassLimit] = useState(false);
  const [reconcileNote, setReconcileNote] = useState("");
  const [reconcileAction, setReconcileAction] = useState<"MARK_SUBMITTED" | "DISMISS">(
    "MARK_SUBMITTED",
  );

  useEffect(() => {
    if (!submissionId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [submissionId, onClose]);

  if (!submissionId) return null;

  const data = detail.data;
  const statusMeta = data ? BCA_QUEUE_STATUS_META[data.submissionStatus] : null;
  const needsAmbiguousCheck = Boolean(
    data &&
      data.submissionStatus === "MANUAL_REVIEW" &&
      data.eligibilityWarningCode === "RECONCILIATION_REQUIRED",
  );
  const canRetryRecord = Boolean(
    canManage &&
      data &&
      (data.submissionStatus === "FAILED" ||
        data.submissionStatus === "RETRY_WAIT" ||
        data.submissionStatus === "MANUAL_REVIEW"),
  );
  const canReconcileRecord = Boolean(
    canManage &&
      data &&
      data.submissionStatus !== "PROCESSING" &&
      data.submissionStatus !== "SUCCESS",
  );

  async function handleRetry() {
    if (!data) return;
    if (needsAmbiguousCheck && !confirmNotOnBca) {
      await showErrorAlert(
        "Cần xác nhận đối soát",
        "Vui lòng kiểm tra trên cổng BCA và tick xác nhận chưa có hồ sơ trước khi gửi lại.",
      );
      return;
    }
    const confirm = await showConfirmDialog({
      title: "Xếp hàng gửi lại hồ sơ BCA?",
      text: bypassLimit
        ? "Hệ thống sẽ gửi lại ngay hồ sơ này (vượt hạn mức ngày theo xác nhận quản lý)."
        : "Hồ sơ sẽ được đưa trở lại hàng đợi FIFO để xử lý tự động.",
      confirmText: "Xác nhận gửi lại",
      cancelText: "Hủy bỏ",
      reverseButtons: false,
    });
    if (!confirm.isConfirmed) return;
    try {
      const res = await onRetry({
        id: data.id,
        bypassDailyLimit: bypassLimit,
        confirmReconciledNotOnBca: confirmNotOnBca,
      });
      await showSuccessAlert("Gửi lại hồ sơ BCA", res.message);
      void detail.refetch();
    } catch (error) {
      await showErrorAlert("Không thể gửi lại hồ sơ", errorText(error));
    }
  }

  async function handleReconcile() {
    if (!data) return;
    const trimmed = reconcileNote.trim();
    if (trimmed.length < 3) {
      await showErrorAlert("Thiếu ghi chú", "Vui lòng nhập ghi chú đối soát tối thiểu 3 ký tự.");
      return;
    }
    const label =
      reconcileAction === "MARK_SUBMITTED"
        ? "đánh dấu đã gửi trên BCA"
        : "bỏ qua khai báo có lý do";
    const confirm = await showConfirmDialog({
      title: "Xác nhận đối soát thủ công?",
      text: `Bạn sắp ${label} cho khách ${data.guestName} (Phòng ${data.roomNumber}). Thao tác này được lưu vết kiểm toán.`,
      confirmText: "Lưu đối soát",
      cancelText: "Hủy bỏ",
      reverseButtons: false,
    });
    if (!confirm.isConfirmed) return;
    try {
      await onReconcile({ id: data.id, action: reconcileAction, note: trimmed });
      setReconcileNote("");
      await showSuccessAlert("Đối soát thành công", "Đã cập nhật trạng thái hồ sơ và ghi nhật ký.");
      void detail.refetch();
    } catch (error) {
      await showErrorAlert("Không thể đối soát thủ công", errorText(error));
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bca-submission-detail-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-6 py-4">
          <div className="min-w-0">
            <h2
              id="bca-submission-detail-title"
              className="text-balance text-lg font-bold text-slate-900"
            >
              Chi tiết hồ sơ gửi BCA
            </h2>
            {data ? (
              <p className="mt-0.5 text-sm text-slate-600 text-pretty">
                Phòng {data.roomNumber} · {data.guestName} · Mã đặt phòng {data.reservationCode}
              </p>
            ) : null}
          </div>
          <div className="flex items-center gap-2.5">
            {statusMeta ? (
              <span
                className={`inline-flex items-center whitespace-nowrap rounded-full border px-3 py-1 text-xs font-bold ${statusMeta.badgeClass}`}
              >
                {statusMeta.label}
              </span>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              className="min-h-10 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              Đóng
            </button>
          </div>
        </header>

        <div className="space-y-6 px-6 py-5">
          {detail.isPending ? (
            <p className="text-pretty text-sm text-slate-600" role="status">
              Đang tải chi tiết hồ sơ…
            </p>
          ) : detail.isError || !data ? (
            <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50 p-4" role="alert">
              <p className="text-pretty text-sm font-medium text-rose-800">
                {detail.isError ? errorText(detail.error) : "Không tìm thấy hồ sơ."}
              </p>
              <button
                type="button"
                onClick={() => void detail.refetch()}
                className="min-h-10 whitespace-nowrap rounded-xl border border-rose-300 bg-white px-4 text-sm font-semibold text-rose-800 hover:bg-rose-50"
              >
                Thử lại
              </button>
            </div>
          ) : (
            <>
              {(data.eligibilityWarningMessage || data.lastError) &&
              data.submissionStatus !== "SUCCESS" ? (
                <div
                  className={`rounded-xl border p-4 text-sm ${
                    data.submissionStatus === "SKIPPED_EXEMPT"
                      ? "border-teal-200 bg-teal-50 text-teal-900"
                      : data.eligibilityWarningCode === "OUT_OF_DATE_WINDOW"
                        ? "border-orange-200 bg-orange-50 text-orange-900"
                        : "border-rose-200 bg-rose-50 text-rose-900"
                  }`}
                  role="status"
                >
                  <p className="font-bold">
                    {data.eligibilityWarningCode === "OUT_OF_DATE_WINDOW"
                      ? "Hồ sơ ngoài khung ngày chấp nhận của BCA"
                      : data.submissionStatus === "SKIPPED_EXEMPT"
                        ? "Hồ sơ được miễn khai báo theo ngoại lệ đã duyệt"
                        : "Thông tin cần xử lý"}
                  </p>
                  <p className="mt-1 text-pretty">
                    {data.eligibilityWarningMessage || data.lastError}
                  </p>
                </div>
              ) : null}

              <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
                  <dt className="text-xs font-medium text-slate-600">Nhận phòng gốc (bất biến)</dt>
                  <dd className="mt-1 text-sm font-bold text-slate-900 tabular-nums">
                    {formatDateTime(data.originalCheckInAt)}
                  </dd>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
                  <dt className="text-xs font-medium text-slate-600">Trả phòng dự kiến gốc</dt>
                  <dd className="mt-1 text-sm font-bold text-slate-900 tabular-nums">
                    {formatDateTime(data.originalCheckOutAt)}
                  </dd>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
                  <dt className="text-xs font-medium text-slate-600">Khung ngày BCA hiện tại</dt>
                  <dd className="mt-1 text-sm font-bold text-slate-900">
                    {data.withinBcaWindow ? (
                      <span className="text-emerald-700">Trong khung hợp lệ</span>
                    ) : (
                      <span className="text-orange-700">Quá hạn khung ngày</span>
                    )}
                  </dd>
                  <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                    {data.acceptedWindow.join(" – ")}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
                  <dt className="text-xs font-medium text-slate-600">Số lần thử / Hẹn thử lại</dt>
                  <dd className="mt-1 text-sm font-bold text-slate-900 tabular-nums">
                    {data.attemptCount} / {data.maxAttempts} lần
                  </dd>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {data.nextRetryAt
                      ? `Hẹn: ${formatDateTime(data.nextRetryAt)}`
                      : data.submittedAt
                        ? `Gửi lúc: ${formatDateTime(data.submittedAt)}`
                        : "Chưa hẹn"}
                  </p>
                </div>
              </dl>

              {data.outboundPayloadPreview ? (
                <section className="space-y-2">
                  <h3 className="text-balance text-sm font-bold text-slate-900">
                    Bản chụp dữ liệu gửi đi gần nhất (đã ẩn số giấy tờ)
                  </h3>
                  <dl className="grid gap-2.5 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-3 text-sm">
                    <div>
                      <dt className="text-xs text-slate-500">Họ tên gửi BCA</dt>
                      <dd className="font-semibold text-slate-900">
                        {String(data.outboundPayloadPreview.hoTen ?? "—")}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Giấy tờ (ẩn)</dt>
                      <dd className="font-mono font-semibold text-slate-900">
                        {String(
                          data.outboundPayloadPreview.soGiayTo ??
                            data.outboundPayloadPreview.soHoChieu ??
                            "—",
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Phòng</dt>
                      <dd className="font-semibold text-slate-900">
                        {String(data.outboundPayloadPreview.soPhong ?? data.roomNumber)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Ngày đến (gửi đi)</dt>
                      <dd className="font-mono text-xs font-semibold text-slate-800">
                        {String(data.outboundPayloadPreview.ngayDenCsltStr ?? "—")}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Ngày đi dự kiến (gửi đi)</dt>
                      <dd className="font-mono text-xs font-semibold text-slate-800">
                        {String(data.outboundPayloadPreview.ngayDiDuKienStr ?? "—")}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Loại khai báo</dt>
                      <dd className="font-semibold text-slate-900">
                        {data.declarationKind === "FOREIGN" ? "Khách nước ngoài" : "Công dân Việt Nam"}
                      </dd>
                    </div>
                  </dl>
                </section>
              ) : null}

              {data.exception ? (
                <section className="rounded-xl border border-teal-200 bg-teal-50/60 p-4 text-sm text-teal-950">
                  <h3 className="text-balance font-bold">Ngoại lệ CCCD áp dụng</h3>
                  <p className="mt-1 text-pretty">
                    CCCD {data.exception.maskedCccd} ·{" "}
                    {BCA_EXEMPTION_CATEGORY_LABELS[data.exception.exemptionCategory]}
                    {data.exception.reason ? ` — ${data.exception.reason}` : ""}
                  </p>
                </section>
              ) : null}

              {data.reconciledAt ? (
                <section className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-800">
                  <p className="font-bold text-slate-900">
                    Đã đối soát thủ công lúc {formatDateTime(data.reconciledAt)}
                    {data.reconciledByName ? ` bởi ${data.reconciledByName}` : ""}
                  </p>
                  {data.reconciliationNote ? (
                    <p className="mt-1 text-pretty text-slate-700">{data.reconciliationNote}</p>
                  ) : null}
                </section>
              ) : null}

              {canRetryRecord || canReconcileRecord ? (
                <section className="grid gap-4 border-t border-slate-200 pt-5 lg:grid-cols-2">
                  {canRetryRecord ? (
                    <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                      <h3 className="text-balance text-sm font-bold text-slate-900">
                        Thử gửi lại hồ sơ
                      </h3>
                      {needsAmbiguousCheck ? (
                        <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={confirmNotOnBca}
                            onChange={(e) => setConfirmNotOnBca(e.target.checked)}
                            className="mt-1 h-4 w-4 rounded border-slate-300 text-[#0f6756]"
                          />
                          <span className="text-pretty">
                            Tôi đã kiểm tra cổng BCA và xác nhận hồ sơ này chưa tồn tại để tránh gửi trùng.
                          </span>
                        </label>
                      ) : null}
                      {quotaReached ? (
                        <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={bypassLimit}
                            onChange={(e) => setBypassLimit(e.target.checked)}
                            className="mt-1 h-4 w-4 rounded border-slate-300 text-[#0f6756]"
                          />
                          <span className="text-pretty">
                            Gửi ngay (vượt giới hạn ngày hôm nay, có ghi nhật ký kiểm toán).
                          </span>
                        </label>
                      ) : null}
                      <button
                        type="button"
                        disabled={retrying || (needsAmbiguousCheck && !confirmNotOnBca)}
                        onClick={() => void handleRetry()}
                        className="min-h-11 whitespace-nowrap rounded-xl bg-[#0f6756] px-4 text-sm font-semibold text-white shadow-2xs hover:bg-[#0c5245] disabled:opacity-50"
                      >
                        {retrying ? "Đang xử lý…" : "Xếp hàng gửi lại"}
                      </button>
                    </div>
                  ) : null}

                  {canReconcileRecord ? (
                    <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                      <h3 className="text-balance text-sm font-bold text-slate-900">
                        Đối soát thủ công
                      </h3>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setReconcileAction("MARK_SUBMITTED")}
                          className={`min-h-9 whitespace-nowrap rounded-lg border px-3 text-xs font-bold ${
                            reconcileAction === "MARK_SUBMITTED"
                              ? "border-[#0f6756] bg-emerald-50 text-[#0f6756]"
                              : "border-slate-200 bg-white text-slate-700"
                          }`}
                        >
                          Đã khai báo trên BCA
                        </button>
                        <button
                          type="button"
                          onClick={() => setReconcileAction("DISMISS")}
                          className={`min-h-9 whitespace-nowrap rounded-lg border px-3 text-xs font-bold ${
                            reconcileAction === "DISMISS"
                              ? "border-amber-600 bg-amber-50 text-amber-900"
                              : "border-slate-200 bg-white text-slate-700"
                          }`}
                        >
                          Bỏ qua có lý do
                        </button>
                      </div>
                      <textarea
                        value={reconcileNote}
                        onChange={(e) => setReconcileNote(e.target.value)}
                        rows={2}
                        maxLength={500}
                        placeholder="VD: Đã nhập trực tiếp trên cổng dịch vụ công BCA, mã hồ sơ #..."
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#0f6756] focus:outline-none focus:ring-1 focus:ring-[#0f6756]"
                      />
                      <button
                        type="button"
                        disabled={reconciling || reconcileNote.trim().length < 3}
                        onClick={() => void handleReconcile()}
                        className="min-h-11 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                      >
                        {reconciling ? "Đang lưu…" : "Lưu kết quả đối soát"}
                      </button>
                    </div>
                  ) : null}
                </section>
              ) : null}

              <section className="space-y-3 border-t border-slate-200 pt-5">
                <h3 className="text-balance text-sm font-bold text-slate-900">
                  Nhật ký xử lý ({data.auditLogs.length})
                </h3>
                {data.auditLogs.length === 0 ? (
                  <p className="text-sm text-slate-500">Chưa có lịch sử xử lý.</p>
                ) : (
                  <ol className="space-y-2">
                    {data.auditLogs.map((log) => (
                      <li
                        key={log.id}
                        className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-sm"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="font-semibold text-slate-900">
                            {BCA_AUDIT_EVENT_LABELS[log.eventType] ?? log.eventType}
                            {log.actorName ? (
                              <span className="ml-2 text-xs font-normal text-slate-600">
                                · {log.actorName}
                              </span>
                            ) : (
                              <span className="ml-2 text-xs font-normal text-slate-500">
                                · Hệ thống tự động
                              </span>
                            )}
                          </p>
                          {log.message ? (
                            <p className="text-xs text-slate-600 text-pretty">{log.message}</p>
                          ) : null}
                        </div>
                        <time className="whitespace-nowrap font-mono text-xs text-slate-500 tabular-nums">
                          {formatDateTime(log.createdAt)}
                        </time>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
