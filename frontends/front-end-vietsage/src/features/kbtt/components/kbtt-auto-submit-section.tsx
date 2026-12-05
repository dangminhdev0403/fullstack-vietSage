"use client";

import { useEffect, useRef, useState } from "react";
import {
  escapeHtml,
  showConfirmDialog,
  showErrorAlert,
  showInfoAlert,
  showWarningAlert,
  trustedAlertHtml,
} from "@/libs/swal";
import { useKbttAutoSubmit } from "../hooks/use-kbtt-auto-submit";
import { KbttAutoSubmitSwitch } from "./kbtt-auto-submit-switch";
import {
  computeNextVietnamDailySlot,
  KBTT_FIXED_SCHEDULE_SLOTS,
  type KbttAutoSubmitRunSummary,
} from "../types/kbtt-contract";
import { errorText, formatDateTime } from "./kbtt-connection-format";

function showRunCompletionAlert(run: {
  status: string;
  dryRun?: boolean | null;
  scheduledFor: string;
  successCount: number;
  totalEligible?: number | null;
  totalCount?: number | null;
  failureCount?: number | null;
  failedCount?: number | null;
  unknownCount?: number | null;
  errorMessage?: string | null;
}) {
  const failures = run.failureCount ?? run.failedCount ?? 0;
  const unknown = run.unknownCount ?? 0;
  const isFailed = run.status === "FAILED" || failures > 0;
  const isCancelled = run.status === "CANCELLED";
  const isSkipped = run.status === "SKIPPED";

  const title = isCancelled
    ? "Đã hủy phiên gửi BCA"
    : isSkipped
    ? "Bỏ qua phiên gửi BCA"
    : run.status === "FAILED"
    ? "Gửi BCA thất bại"
    : failures > 0
    ? "Đã gửi BCA (có lỗi)"
    : unknown > 0
    ? "Đã gửi BCA (chưa rõ kết quả)"
    : run.dryRun
    ? "Đã chạy thử gửi BCA"
    : "Đã gửi BCA";

  const statusLabel = isCancelled
    ? "Đã hủy"
    : isSkipped
    ? "Bỏ qua"
    : run.status === "FAILED"
    ? "Thất bại"
    : failures > 0
    ? "Đã gửi (Có lỗi)"
    : unknown > 0
    ? "Đã gửi (Chưa rõ)"
    : run.dryRun
    ? "Đã chạy thử"
    : "Đã gửi";

  const html = `
    <div class="space-y-4 text-left pt-1">
      <div class="grid grid-cols-3 gap-2.5 text-center">
        <div class="rounded-xl border border-emerald-200/90 bg-emerald-50/70 p-3 shadow-2xs">
          <div class="text-sm font-semibold text-emerald-800">Thành công</div>
          <div class="mt-1 text-lg sm:text-xl font-bold text-emerald-700 tabular-nums">${run.successCount}</div>
        </div>
        <div class="rounded-xl border ${failures > 0 ? "border-rose-300 bg-rose-50" : "border-slate-200 bg-slate-50/80"} p-3 shadow-2xs">
          <div class="text-sm font-semibold ${failures > 0 ? "text-rose-800" : "text-slate-500"}">Lỗi</div>
          <div class="mt-1 text-lg sm:text-xl font-bold ${failures > 0 ? "text-rose-700" : "text-slate-400"} tabular-nums">${failures}</div>
        </div>
        <div class="rounded-xl border ${unknown > 0 ? "border-amber-300 bg-amber-50" : "border-slate-200 bg-slate-50/80"} p-3 shadow-2xs">
          <div class="text-sm font-semibold ${unknown > 0 ? "text-amber-800" : "text-slate-500"}">Chưa rõ</div>
          <div class="mt-1 text-lg sm:text-xl font-bold ${unknown > 0 ? "text-amber-700" : "text-slate-400"} tabular-nums">${unknown}</div>
        </div>
      </div>
      <div class="rounded-2xl border border-slate-200/90 bg-slate-50/80 p-4 sm:p-5 text-sm sm:text-base text-slate-700 space-y-3.5 shadow-2xs">
        <div class="flex items-center justify-between gap-3">
          <span class="font-medium text-slate-600">Chế độ gửi:</span>
          <span class="font-bold text-slate-900">${run.dryRun ? "Chạy thử" : "Gửi thật lên BCA"}</span>
        </div>
        <div class="flex items-center justify-between gap-3">
          <span class="font-medium text-slate-600">Trạng thái:</span>
          <span class="inline-flex items-center px-3 py-1 rounded-lg text-xs sm:text-sm font-bold whitespace-nowrap shadow-2xs ${
            isFailed ? "bg-rose-100 text-rose-800 border border-rose-200" : isSkipped ? "bg-amber-100 text-amber-800 border border-amber-200" : isCancelled ? "bg-slate-200 text-slate-700 border border-slate-300" : "bg-emerald-100 text-emerald-800 border border-emerald-200"
          }">${statusLabel}</span>
        </div>
        <div class="flex items-center justify-between gap-3">
          <span class="font-medium text-slate-600">Thời gian thực hiện:</span>
          <span class="font-mono font-bold text-slate-900">${formatDateTime(run.scheduledFor)}</span>
        </div>
        <div class="flex items-center justify-between gap-3">
          <span class="font-medium text-slate-600">Tổng hồ sơ:</span>
          <span class="font-extrabold text-slate-900">${run.totalEligible ?? run.totalCount ?? run.successCount} hồ sơ</span>
        </div>
      </div>
      ${run.errorMessage ? `
        <div class="rounded-2xl border border-rose-200 bg-rose-50/90 p-3.5 text-sm text-rose-800 leading-relaxed font-medium">
          <span class="font-bold text-rose-900">Chi tiết lỗi: </span>${escapeHtml(run.errorMessage)}
        </div>
      ` : ""}
    </div>
  `;

  if (isFailed) {
    return showErrorAlert(title, trustedAlertHtml(html));
  }
  if (isSkipped || isCancelled || unknown > 0) {
    return showWarningAlert(title, trustedAlertHtml(html), { timer: false });
  }
  return showInfoAlert(title, trustedAlertHtml(html), { timer: false });
}

export function KbttAutoSubmitSection({
  hotelId,
  canManage,
  isConnected,
  connectionNextCatchUpAt = null,
  toolsOnly = false,
}: {
  hotelId: string;
  canManage: boolean;
  isConnected: boolean;
  connectionNextCatchUpAt?: string | null;
  toolsOnly?: boolean;
}) {
  const {
    autoSubmit,
    updating,
    testing,
    scheduleAutoSubmit,
    cancelScheduledAutoSubmit,
    scheduling,
    cancellingSchedule,
  } = useKbttAutoSubmit(hotelId);
  const data = autoSubmit.data;
  const [now, setNow] = useState(() => Date.now());
  const [optimisticPending, setOptimisticPending] = useState<KbttAutoSubmitRunSummary | null>(null);
  const [waitingForRunResult, setWaitingForRunResult] = useState(false);
  const scheduledRunAtRef = useRef<number | null>(null);
  const scheduledRunIdRef = useRef<string | null>(null);
  const lastAlertedRunIdRef = useRef<string | null>(null);
  const refetchRef = useRef(autoSubmit.refetch);
  refetchRef.current = autoSubmit.refetch;

  const pendingSchedule = data?.pendingSchedule ?? optimisticPending ?? null;
  const activeRun = data?.activeRun ?? null;
  const hasRunningRecentRun = Boolean(
    Array.isArray(data?.recentRuns) && data.recentRuns.some((r) => r.status === "RUNNING"),
  );
  const pendingSeconds = pendingSchedule
    ? Math.max(0, Math.ceil((new Date(pendingSchedule.scheduledFor).getTime() - now) / 1000))
    : 0;
  const showCountdown = Boolean(pendingSchedule && pendingSeconds > 0 && !activeRun);
  const isTransitioningToRun = Boolean(pendingSchedule && pendingSeconds === 0);
  const isRunning = Boolean(
    activeRun ||
      hasRunningRecentRun ||
      isTransitioningToRun ||
      (waitingForRunResult && !pendingSchedule),
  );
  const hasOngoingAction = Boolean(showCountdown || isRunning);
  const isSaving = updating || testing || autoSubmit.isLoading;

  // Tick every 200ms during active 5s countdown so 5 -> 4 -> 3 -> 2 -> 1 never skips;
  // otherwise tick every 30s for scheduled slot display without causing needless re-renders.
  useEffect(() => {
    const intervalMs = showCountdown ? 200 : 30_000;
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [showCountdown]);

  async function scheduleRun(mode: "dry-run" | "live") {
    if (!canManage || isSaving || scheduling || hasOngoingAction) return;
    if (mode === "live") {
      const confirmed = await showConfirmDialog({
        title: "Hẹn gửi BCA thật?",
        text: "Sau 5 giây hệ thống sẽ gửi các hồ sơ đủ điều kiện của khách sạn này tới BCA.",
        confirmText: "Hẹn gửi BCA",
        cancelText: "Hủy bỏ",
        icon: "warning",
        reverseButtons: false,
      });
      if (!confirmed.isConfirmed) return;
    }
    try {
      scheduledRunAtRef.current = Date.now();
      scheduledRunIdRef.current = null;
      setWaitingForRunResult(true);
      const createdRun = await scheduleAutoSubmit(mode);
      if (createdRun && typeof createdRun === "object" && "id" in createdRun) {
        scheduledRunIdRef.current = createdRun.id;
        setOptimisticPending(createdRun);
        setNow(Date.now());
      }
      void refetchRef.current();
    } catch (error) {
      setWaitingForRunResult(false);
      setOptimisticPending(null);
      scheduledRunAtRef.current = null;
      scheduledRunIdRef.current = null;
      await showErrorAlert("Không thể hẹn gửi BCA", errorText(error));
    }
  }

  async function cancelScheduledRun() {
    if (cancellingSchedule) return;
    try {
      setWaitingForRunResult(false);
      setOptimisticPending(null);
      scheduledRunAtRef.current = null;
      scheduledRunIdRef.current = null;
      await cancelScheduledAutoSubmit();
      await refetchRef.current();
    } catch (error) {
      await showErrorAlert("Không thể hủy phiên KBTT", errorText(error));
    }
  }

  // Clear optimistic pending once server state catches up
  useEffect(() => {
    if (!optimisticPending) return;
    if (data?.pendingSchedule || data?.activeRun) {
      setOptimisticPending(null);
      return;
    }
    const matched = data?.recentRuns?.find((r) => r.id === optimisticPending.id);
    if (matched && matched.status !== "RUNNING") {
      setOptimisticPending(null);
    }
  }, [optimisticPending, data?.pendingSchedule, data?.activeRun, data?.recentRuns]);

  // Poll cleanly while waiting for run result (stable dependency on waitingForRunResult only)
  useEffect(() => {
    if (!waitingForRunResult) return;
    const interval = window.setInterval(() => {
      void refetchRef.current();
    }, 1500);
    return () => window.clearInterval(interval);
  }, [waitingForRunResult]);

  // Detect run completion and show "Đã gửi BCA" alert
  useEffect(() => {
    if (!waitingForRunResult || activeRun || showCountdown) return;
    const runs = data?.recentRuns ?? [];
    const matchedRun = scheduledRunIdRef.current
      ? runs.find((r) => r.id === scheduledRunIdRef.current)
      : runs[0] && scheduledRunAtRef.current &&
          new Date(runs[0].scheduledFor).getTime() >= scheduledRunAtRef.current - 60_000
        ? runs[0]
        : null;

    if (matchedRun && matchedRun.status !== "RUNNING") {
      setWaitingForRunResult(false);
      setOptimisticPending(null);
      scheduledRunAtRef.current = null;
      scheduledRunIdRef.current = null;
      if (matchedRun.id !== lastAlertedRunIdRef.current) {
        lastAlertedRunIdRef.current = matchedRun.id;
        void showRunCompletionAlert(matchedRun);
      }
    }
  }, [waitingForRunResult, activeRun, showCountdown, data?.recentRuns]);

  // Trigger an immediate refetch when countdown hits 0
  useEffect(() => {
    if (!pendingSchedule || pendingSeconds > 0) return;
    const timer = window.setTimeout(() => void refetchRef.current(), 500);
    return () => window.clearTimeout(timer);
  }, [pendingSchedule, pendingSeconds]);

  const nextScheduledSlotAt =
    data?.nextScheduledSlotAt ?? computeNextVietnamDailySlot(new Date(now)).scheduledAt;
  const nextCatchUpAt = data?.nextCatchUpAt ?? connectionNextCatchUpAt ?? null;

  return (
    <div className={toolsOnly ? "space-y-3" : "rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3.5 sm:p-4 space-y-3"}>
      {!toolsOnly ? <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <KbttAutoSubmitSwitch hotelId={hotelId} canManage={canManage} isConnected={isConnected} />
        {!isConnected ? (
          <span className="inline-flex items-center whitespace-nowrap rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-sm font-semibold text-amber-800">
            Kết nối BCA để gửi hồ sơ tự động
          </span>
        ) : null}
      </div>
      {autoSubmit.isError ? <p className="text-pretty text-sm font-medium text-red-700" role="alert">{errorText(autoSubmit.error)}</p> : null}
      <dl className="grid gap-2.5 sm:gap-3 sm:grid-cols-3">
        <div className="min-w-0 rounded-xl border border-slate-200/80 bg-white p-3 shadow-2xs">
          <dt className="text-sm font-semibold text-slate-600">Khung giờ gửi tự động cố định</dt>
          <dd className="mt-1 text-base sm:text-lg font-bold text-slate-900">
            {KBTT_FIXED_SCHEDULE_SLOTS.join(" và ")}
          </dd>
        </div>
        <div className="min-w-0 rounded-xl border border-slate-200/80 bg-white p-3 shadow-2xs">
          <dt className="text-sm font-semibold text-slate-600">Phiên định kỳ tiếp theo</dt>
          <dd className="mt-1 text-base sm:text-lg font-bold text-slate-900">
            {formatDateTime(nextScheduledSlotAt)}
          </dd>
        </div>
        <div className="min-w-0 rounded-xl border border-slate-200/80 bg-white p-3 shadow-2xs">
          <dt className="text-sm font-semibold text-slate-600">Gửi bù 10 phút tiếp theo</dt>
          <dd className="mt-1 text-base sm:text-lg font-bold text-slate-900">
            {nextCatchUpAt ? formatDateTime(nextCatchUpAt) : "Không có hồ sơ chờ gửi bù"}
          </dd>
        </div>
      </dl>
      </> : null}
      {toolsOnly && autoSubmit.isError ? <p className="text-pretty text-sm font-medium text-red-700" role="alert">{errorText(autoSubmit.error)}</p> : null}
      {toolsOnly ? (
        <>
              {canManage ? (
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={!isConnected || isSaving || scheduling || hasOngoingAction} onClick={() => void scheduleRun("live")} className="min-h-11 whitespace-nowrap rounded-xl border border-amber-300 bg-amber-50/70 px-3.5 text-base font-medium text-amber-900 shadow-2xs hover:bg-amber-100/70 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50">Gửi BCA thật sau 5 giây</button>
                </div>
              ) : null}
          {canManage && !isConnected ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50/90 p-3 text-sm font-medium text-amber-900 shadow-2xs flex items-center gap-2" role="status">
              <span className="text-base" aria-hidden="true">⚠️</span>
              <span>Kết nối BCA để gửi hồ sơ tự động.</span>
            </div>
          ) : null}
          {isRunning ? (
            <div className="rounded-xl border border-blue-200 bg-blue-50/90 p-3.5 shadow-2xs flex items-center gap-3 text-blue-900" role="status">
              <span className="relative flex h-3 w-3 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-3 w-3 bg-blue-600" />
              </span>
              <p className="text-sm font-bold text-blue-900">
                Đang {activeRun?.dryRun ? "chạy thử" : "gửi BCA"}… Vui lòng đợi trong giây lát.
              </p>
            </div>
          ) : null}
          {showCountdown && pendingSchedule ? (
            <div className="rounded-xl border border-teal-200 bg-teal-50/90 p-3.5 shadow-2xs flex flex-wrap items-center justify-between gap-3" role="status">
              <div className="flex items-center gap-3">
                <div
                  className="flex h-12 min-w-12 shrink-0 items-center justify-center rounded-xl border border-teal-300 bg-white px-2.5 text-2xl font-black text-teal-800 tabular-nums shadow-2xs"
                  aria-live="polite"
                  aria-atomic="true"
                >
                  {pendingSeconds}
                </div>
                <div>
                  <p className="text-sm sm:text-base font-bold text-teal-950">
                    {pendingSchedule.dryRun ? "Đếm ngược chạy thử" : "Đếm ngược gửi BCA"}: còn {pendingSeconds} giây
                  </p>
                  <p className="text-xs text-teal-800 text-pretty">
                    Hệ thống sẽ tự động quét và gửi các hồ sơ đủ điều kiện lên BCA khi hết thời gian đếm ngược.
                  </p>
                </div>
              </div>
              {canManage ? (
                <button
                  type="button"
                  disabled={cancellingSchedule}
                  onClick={() => void cancelScheduledRun()}
                  className="min-h-11 whitespace-nowrap rounded-xl border border-red-200 bg-white px-4 text-sm font-semibold text-red-700 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50 shadow-2xs"
                >
                  {cancellingSchedule ? "Đang hủy…" : "Hủy hẹn"}
                </button>
              ) : null}
            </div>
          ) : null}
          {!hasOngoingAction && data?.recentRuns?.[0] ? (() => {
            const run = data.recentRuns[0];
            const failures = run.failureCount ?? run.failedCount ?? 0;
            const unknown = run.unknownCount ?? 0;
            const isCompleted = run.status === "COMPLETED";
            const isFailed = run.status === "FAILED" || failures > 0;
            const isSkipped = run.status === "SKIPPED";
            const isCancelled = run.status === "CANCELLED";

            const containerTheme = isFailed
              ? "border-rose-200 bg-rose-50/80 text-rose-950"
              : isSkipped
              ? "border-amber-200 bg-amber-50/80 text-amber-950"
              : isCancelled
              ? "border-slate-200 bg-slate-50/90 text-slate-900"
              : "border-emerald-200 bg-emerald-50/80 text-emerald-950";

            const statusTitle = run.dryRun ? "Chạy thử" : "Gửi BCA";
            const statusLabel = isCancelled
              ? "Đã hủy"
              : isSkipped
              ? "Bỏ qua"
              : run.status === "FAILED"
              ? "Thất bại"
              : failures > 0
              ? "Đã gửi (có lỗi)"
              : unknown > 0
              ? "Đã gửi (chưa rõ)"
              : run.dryRun
              ? "Đã chạy thử"
              : "Đã gửi";

            return (
              <div
                tabIndex={0}
                role="status"
                onClick={() => void showRunCompletionAlert(run)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    void showRunCompletionAlert(run);
                  }
                }}
                className={`group/alert cursor-pointer rounded-xl border p-3 sm:p-3.5 shadow-2xs transition-all hover:border-[#003B2A]/40 hover:shadow-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#003B2A] ${containerTheme}`}
                title="Nhấn để xem thông báo chi tiết (SweetAlert2)"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                        isFailed
                          ? "bg-rose-100 text-rose-700"
                          : isSkipped
                          ? "bg-amber-100 text-amber-700"
                          : isCancelled
                          ? "bg-slate-200 text-slate-700"
                          : "bg-emerald-100 text-emerald-800"
                      }`}
                      aria-hidden="true"
                    >
                      {isFailed ? (
                        <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                          <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.28 7.22a.75.75 0 00-1.06 1.06L8.94 10l-1.72 1.72a.75.75 0 101.06 1.06L10 11.06l1.72 1.72a.75.75 0 101.06-1.06L11.06 10l1.72-1.72a.75.75 0 00-1.06-1.06L10 8.94 8.28 7.22z" clipRule="evenodd" />
                        </svg>
                      ) : isSkipped || isCancelled ? (
                        <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                          <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a.75.75 0 000 1.5h.253a.25.25 0 01.244.304l-.459 2.066A1.75 1.75 0 0010.747 15H11a.75.75 0 000-1.5h-.253a.25.25 0 01-.244-.304l.459-2.066A1.75 1.75 0 009.253 9H9z" clipRule="evenodd" />
                        </svg>
                      ) : (
                        <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                          <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.857-9.809a.75.75 0 00-1.214-.882l-3.483 4.79-1.88-1.88a.75.75 0 10-1.06 1.061l2.5 2.5a.75.75 0 001.137-.089l4-5.5z" clipRule="evenodd" />
                        </svg>
                      )}
                    </span>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold tracking-tight text-slate-900">
                          {statusTitle}: {statusLabel}
                        </span>
                        {run.scheduledFor ? (
                          <span className="text-xs text-slate-700 font-mono">
                            ({formatDateTime(run.scheduledFor)})
                          </span>
                        ) : null}
                      </div>
                      {run.errorMessage ? (
                        <p className="mt-0.5 text-xs text-rose-700 font-medium">
                          {run.errorMessage}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-100/80 px-2.5 py-0.5 text-xs font-bold text-emerald-800 whitespace-nowrap shadow-2xs">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
                      {run.successCount} thành công
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap shadow-2xs ${
                        failures > 0
                          ? "border-rose-300 bg-rose-100 text-rose-800"
                          : "border-slate-200 bg-white/80 text-slate-700"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          failures > 0 ? "bg-rose-600" : "bg-slate-500"
                        }`}
                      />
                      {failures} lỗi
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap shadow-2xs ${
                        unknown > 0
                          ? "border-amber-300 bg-amber-100 text-amber-800"
                          : "border-slate-200 bg-white/80 text-slate-700"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          unknown > 0 ? "bg-amber-600" : "bg-slate-500"
                        }`}
                      />
                      {unknown} chưa rõ kết quả
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void showRunCompletionAlert(run);
                      }}
                      className="ml-1 inline-flex items-center gap-1 rounded-lg border border-slate-300/80 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-100 hover:text-slate-900 transition-colors"
                      title="Mở popup SweetAlert2"
                    >
                      <span>Xem thông báo</span>
                      <span aria-hidden="true">↗</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })() : null}
          <details className="border-t border-emerald-200/60 pt-2">
            <summary className="min-h-11 cursor-pointer py-1.5 text-sm font-semibold text-slate-700 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2">Kiểm tra và lịch sử gửi</summary>
            <div className="space-y-4 pt-3">
              {data?.recentRuns && data.recentRuns.length > 0 ? (
                <div className="overflow-x-auto rounded-xl border border-slate-200/80 bg-white">
                  <table className="w-full text-sm text-slate-700">
                    <thead className="border-b border-slate-200 bg-slate-50/80 text-sm font-semibold text-slate-600">
                      <tr>
                        <th className="px-3 py-2.5 text-center">Thời gian</th>
                        <th className="px-3 py-2.5 text-center">Trạng thái</th>
                        <th className="px-3 py-2.5 text-center">Tổng</th>
                        <th className="px-3 py-2.5 text-center">Thành công</th>
                        <th className="px-3 py-2.5 text-center">Lỗi / Chưa rõ</th>
                        <th className="px-3 py-2.5 text-left">Ghi chú</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.recentRuns.map((run) => (
                        <tr key={run.id} className="hover:bg-slate-50/50 transition-colors">
                          <td className="whitespace-nowrap px-3 py-2.5 text-center font-mono text-xs">{formatDateTime(run.scheduledFor)}</td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-center">
                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold whitespace-nowrap border ${
                              run.status === "COMPLETED" ? "bg-emerald-50 text-emerald-800 border-emerald-200" :
                              run.status === "RUNNING" ? "bg-blue-50 text-blue-800 border-blue-200 animate-pulse" :
                              run.status === "SKIPPED" ? "bg-amber-50 text-amber-800 border-amber-200" :
                              run.status === "CANCELLED" ? "bg-slate-100 text-slate-700 border-slate-200" :
                              "bg-rose-50 text-rose-800 border-rose-200"
                            }`}>
                              {run.status === "COMPLETED" ? "Hoàn tất" : run.status === "SKIPPED" ? "Bỏ qua" : run.status === "RUNNING" ? "Đang gửi" : run.status === "CANCELLED" ? "Đã hủy" : "Lỗi"}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-center font-semibold text-slate-900">{run.totalEligible ?? run.totalCount ?? 0}</td>
                          <td className="px-3 py-2.5 text-center font-semibold text-emerald-700">{run.successCount}</td>
                          <td className="px-3 py-2.5 text-center font-semibold text-slate-600">
                            {(() => {
                              const count = (run.failureCount ?? run.failedCount ?? 0) + (run.unknownCount ?? 0);
                              return count > 0 ? <span className="text-rose-700 font-bold">{count}</span> : <span className="text-slate-400">0</span>;
                            })()}
                          </td>
                          <td className="min-w-48 break-words px-3 py-2.5 text-left text-xs text-slate-600">{run.errorMessage || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          </details>
        </>
      ) : null}
    </div>
  );
}
