"use client";

import Link from "next/link";
import { useState } from "react";
import { useKbttAutoSubmitEnabled } from "../hooks/use-kbtt-auto-submit-enabled";
import { useKbttSubmissionConfig } from "../hooks/use-kbtt-submission-config";
import type { BcaSubmissionQueueStatus } from "../types/bca-submission-contract";
import { KbttAutoSubmitSwitch } from "./kbtt-auto-submit-switch";
import { errorText, formatDateTime } from "./kbtt-connection-format";
import { KbttSubmissionHistoryTable } from "./kbtt-submission-history-table";

type Props = {
  hotelId: string;
  canManage: boolean;
  isConnected: boolean;
};

export function KbttSubmissionConfigTab({ hotelId, canManage, isConnected }: Props) {
  const { config, statistics } = useKbttSubmissionConfig(hotelId);
  const { enabled: autoSubmitQuery } = useKbttAutoSubmitEnabled(hotelId);
  const cfg = config.data;
  const stats = statistics.data;

  const [historyStatus, setHistoryStatus] = useState<BcaSubmissionQueueStatus | "ALL">("ALL");
  const [historyExpiredOnly, setHistoryExpiredOnly] = useState(false);

  const isAutoSubmitEnabled =
    autoSubmitQuery.data?.autoSubmitEnabled ??
    stats?.autoSubmitEnabled ??
    cfg?.autoSubmitEnabled ??
    false;

  const usedToday = stats?.usedToday ?? cfg?.usageToday.submittedCount ?? 0;
  const inFlightToday = stats?.inFlightToday ?? cfg?.usageToday.inFlightCount ?? 0;
  const warningTotal = (stats?.failedCount ?? 0) + (stats?.manualReviewCount ?? 0);
  const expiredCount = stats?.expiredWindowCount ?? 0;
  const autoActive = Boolean(isConnected && isAutoSubmitEnabled);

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
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="min-w-0">
                <h2 className="text-balance text-base font-bold text-slate-900">
                  Chế độ gửi khai báo lưu trú BCA
                </h2>
                <p className="mt-1 text-sm text-slate-600 text-pretty">
                  Cơ sở chủ động lựa chọn gửi tự động hoặc chọn từng khách để gửi thủ công theo quy định lưu trú.
                </p>
              </div>
              <KbttAutoSubmitSwitch
                hotelId={hotelId}
                canManage={canManage}
                isConnected={isConnected}
              />
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div
                className={`rounded-xl border p-4 transition-colors ${
                  isAutoSubmitEnabled
                    ? "border-emerald-300 bg-emerald-50/70"
                    : "border-slate-200 bg-slate-50/50"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-balance text-sm font-bold text-slate-900">
                    Khi BẬT tự động gửi BCA
                  </h3>
                  <span
                    className={`whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                      isAutoSubmitEnabled
                        ? "border-emerald-300 bg-emerald-100 text-emerald-900"
                        : "border-slate-200 bg-white text-slate-600"
                    }`}
                  >
                    {isAutoSubmitEnabled ? "Đang áp dụng" : "Khuyến nghị"}
                  </span>
                </div>
                <ul className="mt-2.5 space-y-1.5 text-xs text-slate-700 text-pretty">
                  <li>• Gửi ngay lên cổng BCA ngay khi lễ tân hoàn tất check-in.</li>
                  <li>• Tự động quét bổ sung lúc 12:00 và 21:00 (giờ Việt Nam) và gửi bù mỗi 10 phút khi BCA gián đoạn.</li>
                  <li>• Tự động chuẩn hóa định dạng ngày đi dự kiến, thời hạn tạm trú và mã quốc tịch hợp lệ (trong khung hôm qua – hôm nay).</li>
                </ul>
              </div>

              <div
                className={`rounded-xl border p-4 transition-colors ${
                  !isAutoSubmitEnabled
                    ? "border-amber-300 bg-amber-50/80"
                    : "border-slate-200 bg-slate-50/50"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-balance text-sm font-bold text-slate-900">
                    Khi TẮT tự động gửi BCA (Gửi thủ công)
                  </h3>
                  <span
                    className={`whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                      !isAutoSubmitEnabled
                        ? "border-amber-300 bg-amber-100 text-amber-950"
                        : "border-slate-200 bg-white text-slate-600"
                    }`}
                  >
                    {!isAutoSubmitEnabled ? "Đang áp dụng" : "Chủ động chọn gửi"}
                  </span>
                </div>
                <ul className="mt-2.5 space-y-1.5 text-xs text-slate-700 text-pretty">
                  <li>• Hệ thống chỉ lưu sẵn hồ sơ hợp lệ sau check-in, không tự động gửi lên cổng BCA.</li>
                  <li>• Nhân sự tích chọn khách trong màn hình <strong>Khách đang lưu trú</strong> và bấm <strong>Gửi BCA</strong>.</li>
                  <li>• Cơ sở tự chịu trách nhiệm pháp lý đối với các lượt lưu trú không được chủ động gửi khai báo.</li>
                </ul>
              </div>
            </div>

            {!isAutoSubmitEnabled ? (
              <div
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-sm text-amber-950"
                role="status"
              >
                <p className="text-xs font-medium text-amber-900 text-pretty">
                  Tự động gửi BCA đang tắt. Mở danh sách khách đang lưu trú để tích chọn và bấm Gửi BCA thủ công.
                </p>
                <Link
                  href={`/hotels/${encodeURIComponent(hotelId)}/front-desk?tab=in-house`}
                  className="inline-flex min-h-10 items-center whitespace-nowrap rounded-xl bg-[#0f6756] px-4 text-xs font-bold text-white shadow-2xs transition-colors hover:bg-[#0c5245]"
                >
                  Mở Khách đang lưu trú
                </Link>
              </div>
            ) : null}
          </section>

          <dl className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <dt className="text-xs font-semibold text-slate-600">
                Đã gửi hôm nay ({stats?.dayYmd ?? cfg?.usageToday.dayYmd})
              </dt>
              <dd className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
                {usedToday}
              </dd>
              <p className="mt-1.5 text-xs text-slate-500">
                {inFlightToday > 0 ? `${inFlightToday} đang gửi · ` : ""}Theo múi giờ Việt Nam (UTC+7)
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <dt className="text-xs font-semibold text-slate-600">Đang chờ gửi bù</dt>
              <dd className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
                {stats?.backlogCount ?? 0}
              </dd>
              <p className="mt-1.5 text-xs text-slate-500">
                {stats?.pendingCount ?? 0} chờ gửi · {stats?.retryWaitCount ?? 0} chờ thử lại
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <dt className="text-xs font-semibold text-slate-600">Trạng thái luồng gửi</dt>
              <dd className="mt-1.5 flex flex-wrap items-center gap-2">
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
                  {autoActive
                    ? "Tự động đang bật"
                    : !isConnected
                      ? "Chờ kết nối BCA"
                      : "Gửi thủ công"}
                </span>
              </dd>
              <p className="mt-1.5 text-xs text-slate-500">
                {stats?.nextRetryAt
                  ? `Thử lại: ${formatDateTime(stats.nextRetryAt)}`
                  : stats?.lastSubmittedAt
                    ? `Gần nhất: ${formatDateTime(stats.lastSubmittedAt)}`
                    : warningTotal > 0
                      ? `${warningTotal} hồ sơ cần kiểm tra`
                      : "Không có hồ sơ quá hạn"}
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

          <KbttSubmissionHistoryTable
            hotelId={hotelId}
            canManage={canManage}
            quotaReached={false}
            statusFilter={historyStatus}
            expiredOnly={historyExpiredOnly}
            onStatusFilterChange={setHistoryStatus}
            onExpiredOnlyChange={setHistoryExpiredOnly}
          />
        </>
      )}
    </div>
  );
}
