"use client";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { useHotelFeatures } from "@/features/admin/hooks/use-hotel-features";
import { SwalVietSage, showErrorAlert, showSuccessAlert } from "@/libs/swal";

export function HotelFeaturesSection({
  hotelId,
  hotelName,
  embeddedInTab = false,
}: {
  hotelId: string;
  hotelName: string;
  embeddedInTab?: boolean;
}) {
  const {
    features,
    isLoading,
    isError,
    error,
    refetch,
    updateStatus,
    isUpdating,
    updatingVariables,
  } = useHotelFeatures({ hotelId });

  const enabledCount = features.filter(
    (feature) => feature.status === "ENABLED",
  ).length;

  return (
    <section
      className={
        embeddedInTab
          ? ""
          : "border-t border-slate-100 pt-5 dark:border-slate-800"
      }
      aria-labelledby="hotel-features-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3
            id="hotel-features-title"
            className="flex items-center gap-2 text-balance text-base font-bold text-slate-900 dark:text-white"
          >
            <VsIcon name="tune" className="text-lg text-[#24473d] dark:text-emerald-400" />
            Tính năng đã mở khoá
          </h3>
          <p className="mt-1 text-pretty text-sm text-slate-500 dark:text-slate-400">
            Tính năng sản phẩm của khách sạn, độc lập với quyền người dùng.
          </p>
        </div>
        {!isLoading && !isError && features.length > 0 ? (
          <span className="whitespace-nowrap rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
            {enabledCount}/{features.length} đang bật
          </span>
        ) : null}
      </div>

      {isLoading ? (
        <div className="mt-4 space-y-3" aria-busy="true">
          <div className="h-20 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" />
          <div className="h-20 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" />
          <div className="h-20 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" />
        </div>
      ) : isError ? (
        <div
          role="alert"
          className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
        >
          <p className="font-semibold">Không thể tải trạng thái tính năng.</p>
          <p className="mt-1 text-pretty text-sm">
            {error instanceof Error ? error.message : "Vui lòng thử lại."}
          </p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="mt-3 min-h-11 whitespace-nowrap rounded-xl border border-rose-300 bg-white px-4 text-sm font-semibold hover:bg-rose-100 dark:border-rose-800 dark:bg-slate-900 dark:hover:bg-rose-950"
          >
            Thử lại
          </button>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {features.map((feature) => {
            const enabled = feature.status === "ENABLED";
            const pending =
              isUpdating && updatingVariables?.featureKey === feature.key;
            const nextStatus = enabled ? "DISABLED" : "ENABLED";
            return (
              <article
                key={feature.key}
                className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-800/60"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-base font-semibold text-slate-900 dark:text-white">
                      {feature.label}
                    </strong>
                    <span
                      className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${enabled ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300" : "bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300"}`}
                    >
                      {enabled ? "Đang bật" : "Đang tắt"}
                    </span>
                  </div>
                  <p className="mt-1 text-pretty text-sm text-slate-600 dark:text-slate-400">
                    {feature.description}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={pending}
                  aria-label={`${enabled ? "Tắt" : "Bật"} ${feature.label} cho ${hotelName}`}
                  onClick={async () => {
                    const confirmation = await SwalVietSage.fire({
                      icon: "question",
                      title: enabled ? "Tắt tính năng?" : "Bật tính năng?",
                      text: `${enabled ? "Tắt" : "Bật"} “${feature.label}” cho “${hotelName}”?`,
                      showCancelButton: true,
                      reverseButtons: false,
                      confirmButtonText: enabled ? "Đồng ý tắt" : "Đồng ý bật",
                      cancelButtonText: "Hủy",
                    });
                    if (!confirmation.isConfirmed) return;
                    try {
                      await updateStatus(feature.key, nextStatus);
                      await showSuccessAlert(
                        "Cập nhật thành công",
                        `Đã ${nextStatus === "ENABLED" ? "bật" : "tắt"} tính năng “${feature.label}” cho khách sạn “${hotelName}”.`,
                      );
                    } catch (mutationError) {
                      await showErrorAlert(
                        "Không thể cập nhật tính năng",
                        mutationError,
                      );
                    }
                  }}
                  className={`min-h-11 shrink-0 whitespace-nowrap rounded-xl px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/30 disabled:cursor-not-allowed disabled:opacity-50 ${enabled ? "border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-950" : "bg-emerald-600 text-white hover:bg-emerald-700"}`}
                >
                  {pending
                    ? "Đang xử lý..."
                    : enabled
                      ? "Tắt tính năng"
                      : "Bật tính năng"}
                </button>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
