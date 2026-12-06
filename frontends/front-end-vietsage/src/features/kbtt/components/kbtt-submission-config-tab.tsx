"use client";

import { useState, type FormEvent } from "react";
import { showConfirmDialog, showErrorAlert, showSuccessAlert } from "@/libs/swal";
import { useKbttSubmissionConfig } from "../hooks/use-kbtt-submission-config";
import type {
  BcaDateNormalizationPolicy,
  BcaSubmissionQueueStatus,
} from "../types/bca-submission-contract";
import { errorText, formatDateTime } from "./kbtt-connection-format";
import { KbttCccdExceptionsSection } from "./kbtt-cccd-exceptions-section";
import { KbttSubmissionHistoryTable } from "./kbtt-submission-history-table";

type Props = {
  hotelId: string;
  canManage: boolean;
  isConnected: boolean;
};

export function KbttSubmissionConfigTab({ hotelId, canManage, isConnected }: Props) {
  const { config, statistics, saving, updateConfig } = useKbttSubmissionConfig(hotelId);
  const cfg = config.data;
  const stats = statistics.data;

  type ConfigDraft = {
    limitMode: "unlimited" | "limited";
    dailyLimitText: string;
    backlogEnabled: boolean;
    datePolicy: BcaDateNormalizationPolicy;
    batchSizeText: string;
    rateLimitText: string;
    maxRetryText: string;
    retryBaseText: string;
  };
  const [draft, setDraft] = useState<ConfigDraft | null>(null);

  const [historyStatus, setHistoryStatus] = useState<BcaSubmissionQueueStatus | "ALL">("ALL");
  const [historyExpiredOnly, setHistoryExpiredOnly] = useState(false);

  const formState: ConfigDraft = draft ?? {
    limitMode: cfg?.dailySubmissionLimit === null || cfg?.dailySubmissionLimit === undefined ? "unlimited" : "limited",
    dailyLimitText: cfg?.dailySubmissionLimit != null ? String(cfg.dailySubmissionLimit) : "50",
    backlogEnabled: cfg?.backlogProcessingEnabled ?? true,
    datePolicy: cfg?.dateNormalizationPolicy ?? "STRICT_WINDOW",
    batchSizeText: String(cfg?.batchSize ?? 50),
    rateLimitText: String(cfg?.rateLimitPerMinute ?? 30),
    maxRetryText: String(cfg?.maxRetryAttempts ?? 5),
    retryBaseText: String(cfg?.retryBaseDelaySeconds ?? 60),
  };
  const updateDraft = (patch: Partial<ConfigDraft>) => {
    setDraft((prev) => ({ ...(prev ?? formState), ...patch }));
  };
  const {
    limitMode,
    dailyLimitText,
    backlogEnabled,
    datePolicy,
    batchSizeText,
    rateLimitText,
    maxRetryText,
    retryBaseText,
  } = formState;

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage || saving) return;

    let dailySubmissionLimit: number | null = null;
    if (limitMode === "limited") {
      const parsedLimit = Number(dailyLimitText.trim());
      if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100_000) {
        await showErrorAlert(
          "Giới hạn ngày chưa hợp lệ",
          "Vui lòng nhập số nguyên dương từ 1 đến 100.000 hồ sơ mỗi ngày.",
        );
        return;
      }
      dailySubmissionLimit = parsedLimit;
    }

    const batchSize = Number(batchSizeText);
    const rateLimitPerMinute = Number(rateLimitText);
    const maxRetryAttempts = Number(maxRetryText);
    const retryBaseDelaySeconds = Number(retryBaseText);

    if (
      !Number.isInteger(batchSize) ||
      batchSize < 1 ||
      batchSize > 200 ||
      !Number.isInteger(rateLimitPerMinute) ||
      rateLimitPerMinute < 1 ||
      rateLimitPerMinute > 120 ||
      !Number.isInteger(maxRetryAttempts) ||
      maxRetryAttempts < 1 ||
      maxRetryAttempts > 10 ||
      !Number.isInteger(retryBaseDelaySeconds) ||
      retryBaseDelaySeconds < 5 ||
      retryBaseDelaySeconds > 3600
    ) {
      await showErrorAlert(
        "Thông số nâng cao chưa hợp lệ",
        "Kiểm tra lại kích thước lô (1–200), tốc độ gửi (1–120/phút), số lần thử (1–10) và thời gian chờ cơ bản (5–3600 giây).",
      );
      return;
    }

    const confirm = await showConfirmDialog({
      title: "Lưu cấu hình gửi BCA?",
      text:
        dailySubmissionLimit === null
          ? "Áp dụng chế độ gửi không giới hạn số hồ sơ mỗi ngày cho cơ sở này?"
          : `Áp dụng giới hạn tối đa ${dailySubmissionLimit} hồ sơ/ngày. Các hồ sơ vượt mức sẽ được giữ trong hàng đợi FIFO cho ngày tiếp theo.`,
      confirmText: "Lưu cấu hình",
      cancelText: "Hủy bỏ",
      reverseButtons: false,
    });
    if (!confirm.isConfirmed) return;

    try {
      await updateConfig({
        dailySubmissionLimit,
        backlogProcessingEnabled: backlogEnabled,
        dateNormalizationPolicy: datePolicy,
        batchSize,
        rateLimitPerMinute,
        maxRetryAttempts,
        retryBaseDelaySeconds,
      });
      setDraft(null);
      await showSuccessAlert("Cấu hình gửi BCA", "Đã lưu cấu hình gửi BCA cho cơ sở.");
    } catch (error) {
      await showErrorAlert("Không thể lưu cấu hình", errorText(error));
    }
  }

  const usedToday = stats?.usedToday ?? cfg?.usageToday.submittedCount ?? 0;
  const inFlightToday = stats?.inFlightToday ?? cfg?.usageToday.inFlightCount ?? 0;
  const activeLimit = stats?.dailyLimit ?? cfg?.dailySubmissionLimit ?? null;
  const usagePercent =
    activeLimit && activeLimit > 0
      ? Math.min(100, Math.round(((usedToday + inFlightToday) / activeLimit) * 100))
      : 0;
  const warningTotal = (stats?.failedCount ?? 0) + (stats?.manualReviewCount ?? 0);
  const expiredCount = stats?.expiredWindowCount ?? 0;
  const autoActive = Boolean(
    isConnected && (stats?.autoSubmitEnabled ?? cfg?.autoSubmitEnabled) && (stats?.backlogProcessingEnabled ?? cfg?.backlogProcessingEnabled),
  );

  return (
    <div className="space-y-5">
      {config.isPending ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600" role="status">
          Đang tải cấu hình gửi BCA…
        </div>
      ) : config.isError ? (
        <div className="space-y-3 rounded-2xl border border-rose-200 bg-rose-50 p-5" role="alert">
          <p className="text-sm font-medium text-rose-800 text-pretty">{errorText(config.error)}</p>
          <button
            type="button"
            onClick={() => void config.refetch()}
            className="min-h-10 whitespace-nowrap rounded-xl border border-rose-300 bg-white px-4 text-sm font-semibold text-rose-800"
          >
            Tải lại
          </button>
        </div>
      ) : (
        <>
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <dt className="text-xs font-semibold text-slate-600">
                Đã gửi hôm nay ({stats?.dayYmd ?? cfg?.usageToday.dayYmd})
              </dt>
              <dd className="mt-1.5 flex items-baseline gap-1.5 text-xl font-bold text-slate-900 tabular-nums">
                <span>{usedToday}</span>
                <span className="text-sm font-medium text-slate-500">
                  / {activeLimit === null ? "Không giới hạn" : activeLimit}
                </span>
              </dd>
              {activeLimit !== null ? (
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-all ${
                      stats?.quotaReached ? "bg-amber-500" : "bg-[#0f6756]"
                    }`}
                    style={{ width: `${usagePercent}%` }}
                  />
                </div>
              ) : (
                <p className="mt-1.5 text-xs text-slate-500">
                  {inFlightToday > 0 ? `${inFlightToday} đang gửi` : "Theo múi giờ Việt Nam (UTC+7)"}
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <dt className="text-xs font-semibold text-slate-600">Hàng đợi tồn đọng (FIFO)</dt>
              <dd className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
                {stats?.backlogCount ?? 0}
              </dd>
              <p className="mt-1.5 text-xs text-slate-500">
                {stats?.pendingCount ?? 0} chờ gửi · {stats?.retryWaitCount ?? 0} chờ thử lại
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <dt className="text-xs font-semibold text-slate-600">Lỗi &amp; cần đối soát</dt>
              <dd
                className={`mt-1.5 text-xl font-bold tabular-nums ${
                  warningTotal > 0 ? "text-rose-700" : "text-slate-900"
                }`}
              >
                {warningTotal}
              </dd>
              <p className="mt-1.5 text-xs text-slate-500">
                {expiredCount > 0 ? `${expiredCount} ngoài khung ngày BCA` : "Không có hồ sơ quá hạn"}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <dt className="text-xs font-semibold text-slate-600">Xử lý tự động</dt>
              <dd className="mt-1.5">
                <span
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                    autoActive
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-amber-200 bg-amber-50 text-amber-800"
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      autoActive ? "bg-emerald-500" : "bg-amber-500"
                    }`}
                  />
                  {autoActive ? "Đang hoạt động" : !isConnected ? "Chờ kết nối BCA" : "Đang tạm dừng"}
                </span>
              </dd>
              <p className="mt-1.5 text-xs text-slate-500">
                {stats?.nextRetryAt
                  ? `Thử lại: ${formatDateTime(stats.nextRetryAt)}`
                  : stats?.lastSubmittedAt
                    ? `Gần nhất: ${formatDateTime(stats.lastSubmittedAt)}`
                    : "Chưa có lượt gửi từ hàng đợi"}
              </p>
            </div>
          </dl>

          {warningTotal > 0 || expiredCount > 0 ? (
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange-200 bg-orange-50/90 px-4 py-3.5 text-sm text-orange-950"
              role="alert"
            >
              <div className="min-w-0">
                <p className="font-bold">Cảnh báo hồ sơ chưa thể gửi tự động</p>
                <p className="mt-0.5 text-xs text-orange-900 text-pretty">
                  {expiredCount > 0
                    ? `Có ${expiredCount} hồ sơ vượt khung ngày chấp nhận [hôm qua, hôm nay] của BCA và được giữ nguyên thời gian gốc để đối soát thủ công. `
                    : ""}
                  {warningTotal > 0
                    ? `Tổng ${stats?.failedCount ?? 0} hồ sơ lỗi và ${stats?.manualReviewCount ?? 0} hồ sơ cần đối soát.`
                    : ""}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {expiredCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setHistoryStatus("ALL");
                      setHistoryExpiredOnly(true);
                    }}
                    className="min-h-9 whitespace-nowrap rounded-lg border border-orange-300 bg-white px-3 text-xs font-bold text-orange-900 hover:bg-orange-100"
                  >
                    Xem hồ sơ quá hạn
                  </button>
                ) : null}
                {(stats?.failedCount ?? 0) > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setHistoryExpiredOnly(false);
                      setHistoryStatus("FAILED");
                    }}
                    className="min-h-9 whitespace-nowrap rounded-lg border border-rose-300 bg-white px-3 text-xs font-bold text-rose-800 hover:bg-rose-50"
                  >
                    Xem hồ sơ lỗi
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          <form
            onSubmit={(e) => void handleSave(e)}
            className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-balance text-base font-bold text-slate-900">
                  Hạn mức gửi theo ngày &amp; xử lý tồn đọng
                </h2>
                <p className="mt-0.5 text-sm text-slate-600 text-pretty">
                  Áp dụng cho khai báo nhận phòng ban đầu; cập nhật gia hạn và trả phòng luôn được ưu tiên đồng bộ.
                </p>
              </div>
              {cfg?.updatedAt ? (
                <span className="whitespace-nowrap text-xs text-slate-500">
                  Cập nhật: {formatDateTime(cfg.updatedAt)}
                </span>
              ) : null}
            </div>

            <fieldset disabled={!canManage || saving} className="space-y-5">
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="space-y-3">
                  <span className="block text-sm font-semibold text-slate-800">
                    Giới hạn hồ sơ gửi mỗi ngày
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => updateDraft({ limitMode: "unlimited" })}
                      className={`min-h-11 whitespace-nowrap rounded-xl border px-4 text-sm font-semibold transition-colors ${
                        limitMode === "unlimited"
                          ? "border-[#0f6756] bg-emerald-50 text-[#0f6756]"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      Không giới hạn (mặc định)
                    </button>
                    <button
                      type="button"
                      onClick={() => updateDraft({ limitMode: "limited" })}
                      className={`min-h-11 whitespace-nowrap rounded-xl border px-4 text-sm font-semibold transition-colors ${
                        limitMode === "limited"
                          ? "border-[#0f6756] bg-emerald-50 text-[#0f6756]"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      Giới hạn số lượng/ngày
                    </button>
                  </div>
                  {limitMode === "limited" ? (
                    <div className="max-w-xs">
                      <label
                        htmlFor="bca-daily-limit"
                        className="mb-1 block text-xs font-semibold text-slate-600"
                      >
                        Số hồ sơ tối đa mỗi ngày (00:00 – 23:59 UTC+7)
                      </label>
                      <input
                        id="bca-daily-limit"
                        type="number"
                        min={1}
                        max={100000}
                        step={1}
                        value={dailyLimitText}
                        onChange={(e) => updateDraft({ dailyLimitText: e.target.value })}
                        className="min-h-11 w-full rounded-xl border border-slate-200 px-3.5 text-base font-semibold text-slate-900 tabular-nums focus:border-[#0f6756] focus:outline-none focus:ring-1 focus:ring-[#0f6756]"
                      />
                    </div>
                  ) : null}
                </div>

                <div className="space-y-3">
                  <label
                    htmlFor="bca-date-policy"
                    className="block text-sm font-semibold text-slate-800"
                  >
                    Chính sách kiểm tra khung ngày BCA
                  </label>
                  <select
                    id="bca-date-policy"
                    value={datePolicy}
                    onChange={(e) => updateDraft({ datePolicy: e.target.value as BcaDateNormalizationPolicy })}
                    className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 focus:border-[#0f6756] focus:outline-none focus:ring-1 focus:ring-[#0f6756]"
                  >
                    <option value="STRICT_WINDOW">
                      Nghiêm ngặt — giữ nguyên ngày gốc, cảnh báo khi ngoài khung [hôm qua, hôm nay]
                    </option>
                    <option value="CLAMP_OUTBOUND_TO_WINDOW">
                      Chuẩn hóa bản tin gửi đi về hôm qua (giữ nguyên ngày lưu trú gốc)
                    </option>
                  </select>
                  <p className="text-xs text-slate-500 text-pretty">
                    Thời gian nhận/trả phòng thực tế của khách luôn bất biến trong hệ thống.
                  </p>
                </div>
              </div>

              <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-sm text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={backlogEnabled}
                  onChange={(e) => updateDraft({ backlogEnabled: e.target.checked })}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0f6756]"
                />
                <span>
                  <strong className="font-semibold text-slate-900">
                    Tự động xử lý hàng đợi tồn đọng (FIFO)
                  </strong>
                  <span className="mt-0.5 block text-xs text-slate-600 text-pretty">
                    Ưu tiên gửi các hồ sơ hợp lệ cũ nhất trước và tự động thử lại lỗi tạm thời theo độ trễ tăng dần.
                  </span>
                </span>
              </label>

              <details className="rounded-xl border border-slate-200 px-4 py-3">
                <summary className="cursor-pointer text-sm font-semibold text-slate-700 hover:text-slate-900">
                  Thông số nâng cao của tiến trình gửi
                </summary>
                <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label htmlFor="bca-batch-size" className="mb-1 block text-xs font-medium text-slate-600">
                      Kích thước lô (1–200)
                    </label>
                    <input
                      id="bca-batch-size"
                      type="number"
                      min={1}
                      max={200}
                      value={batchSizeText}
                      onChange={(e) => updateDraft({ batchSizeText: e.target.value })}
                      className="min-h-10 w-full rounded-xl border border-slate-200 px-3 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="bca-rate-limit" className="mb-1 block text-xs font-medium text-slate-600">
                      Tốc độ tối đa / phút (1–120)
                    </label>
                    <input
                      id="bca-rate-limit"
                      type="number"
                      min={1}
                      max={120}
                      value={rateLimitText}
                      onChange={(e) => updateDraft({ rateLimitText: e.target.value })}
                      className="min-h-10 w-full rounded-xl border border-slate-200 px-3 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="bca-max-retry" className="mb-1 block text-xs font-medium text-slate-600">
                      Số lần thử lại (1–10)
                    </label>
                    <input
                      id="bca-max-retry"
                      type="number"
                      min={1}
                      max={10}
                      value={maxRetryText}
                      onChange={(e) => updateDraft({ maxRetryText: e.target.value })}
                      className="min-h-10 w-full rounded-xl border border-slate-200 px-3 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="bca-retry-base" className="mb-1 block text-xs font-medium text-slate-600">
                      Chờ cơ bản (5–3600 giây)
                    </label>
                    <input
                      id="bca-retry-base"
                      type="number"
                      min={5}
                      max={3600}
                      value={retryBaseText}
                      onChange={(e) => updateDraft({ retryBaseText: e.target.value })}
                      className="min-h-10 w-full rounded-xl border border-slate-200 px-3 text-sm tabular-nums"
                    />
                  </div>
                </div>
              </details>

              {canManage ? (
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={saving}
                    className="min-h-11 whitespace-nowrap rounded-xl bg-[#0f6756] px-5 text-sm font-semibold text-white shadow-2xs transition-colors hover:bg-[#0c5245] disabled:opacity-50"
                  >
                    {saving ? "Đang lưu…" : "Lưu cấu hình"}
                  </button>
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  Liên hệ chủ cơ sở để thay đổi cấu hình gửi BCA.
                </p>
              )}
            </fieldset>
          </form>

          <KbttSubmissionHistoryTable
            hotelId={hotelId}
            canManage={canManage}
            quotaReached={Boolean(stats?.quotaReached)}
            statusFilter={historyStatus}
            expiredOnly={historyExpiredOnly}
            onStatusFilterChange={setHistoryStatus}
            onExpiredOnlyChange={setHistoryExpiredOnly}
          />

          <KbttCccdExceptionsSection hotelId={hotelId} canManage={canManage} />
        </>
      )}
    </div>
  );
}
