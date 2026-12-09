"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { staffRoomsResource } from "@/features/hotel-ops/resources/staff-rooms-resource";
import { Temporal } from "@js-temporal/polyfill";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { staffRoomsRepository, type ReceivableItem } from "@/features/hotel-ops/repositories/staff-rooms-repository";
import { useBillingReceivables } from "@/features/billing/hooks/use-billing-receivables";
import { formatDateTime, formatMoney } from "@/features/billing/utils/money";
import { invalidateHotelRealtimeQueries } from "@/features/hotel-ops/utils/invalidate-hotel-realtime-queries";
import { PaymentMethodSplitInput } from "@/features/billing/components/payment-method-split-input";
import {
  createPaymentSplitState,
  resolvePaymentSplit,
  type PaymentSplitState,
} from "@/features/billing/utils/payment-split";
import { generateReceivableCollectionIdempotencyKey } from "@/features/billing/utils/idempotency";
import { showErrorAlert, showSuccessAlert, showWarningAlert } from "@/libs/swal";
import { ViDateInput } from "@/components/ui/vi-date-input";

type BillingReceivablesTableClientProps = {
  hotelId: string;
};

const statusLabels: Record<string, { label: string; tone: string }> = {
  OPEN: { label: "Đang nợ", tone: "bg-amber-50 text-amber-800 border-amber-200" },
  PARTIALLY_COLLECTED: { label: "Thu một phần", tone: "bg-blue-50 text-blue-800 border-blue-200" },
  PARTIALLY_PAID: { label: "Thu một phần", tone: "bg-blue-50 text-blue-800 border-blue-200" },
  SETTLED: { label: "Đã tất toán", tone: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  WRITTEN_OFF: { label: "Đã xóa sổ", tone: "bg-slate-100 text-slate-600 border-slate-200" },
};

const debtorTypeLabels: Record<string, string> = {
  GUEST: "👤 Khách lẻ",
  INDIVIDUAL: "👤 Khách lẻ",
  PARTNER: "🏢 Đối tác / Đại lý",
  AGENT: "🏢 Đối tác / Đại lý",
  COMPANY: "🏬 Doanh nghiệp",
  GROUP: "👥 Đoàn khách",
};

function outstanding(receivable: ReceivableItem) {
  return Number(receivable.outstandingAmount ?? receivable.balanceAmount
    ?? Number(receivable.originalAmount ?? receivable.amount ?? 0) - Number(receivable.paidAmount ?? 0));
}

function canCollect(receivable: ReceivableItem) {
  return ["OPEN", "PARTIALLY_COLLECTED", "PARTIALLY_PAID"].includes(receivable.status) && outstanding(receivable) > 0;
}

const dateFormatter = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short" });
function shortDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : dateFormatter.format(date);
}

export function BillingReceivablesTableClient({ hotelId }: BillingReceivablesTableClientProps) {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [debtorTypeFilter, setDebtorTypeFilter] = useState("ALL");
  const [query, setQuery] = useState("");
  const [collectingReceivable, setCollectingReceivable] = useState<ReceivableItem | null>(null);

  const [page, setPage] = useState(1);
  const [detailId, setDetailId] = useState<string | null>(null);
  const { receivablesPage, isLoading, isFetching, isError, refetch } = useBillingReceivables({
    hotelId,
    query: {
      status: statusFilter !== "ALL" ? statusFilter : undefined,
      debtorType: debtorTypeFilter !== "ALL" ? debtorTypeFilter : undefined,
      q: query.trim() || undefined,
      page,
      limit: 20,
      includeCollections: false,
    },
  });

  const receivables = receivablesPage?.items ?? [];
  const totals = receivablesPage?.summary;
  const totalPages = Math.max(1, Math.ceil((receivablesPage?.total ?? 0) / 20));
  useEffect(() => {
    if (receivablesPage && !isFetching && page > totalPages) {
      queueMicrotask(() => setPage(totalPages));
    }
  }, [receivablesPage, isFetching, page, totalPages]);


  return (
    <div className="space-y-6">
      {/* Readonly Metrics Row Grouped Above Table */}
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-2xs">
          <div className="flex items-center justify-between text-sm font-semibold text-slate-600 uppercase tracking-wider">
            <span>Tổng công nợ gốc</span>
            <span className="inline-flex items-center rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-bold text-slate-600 whitespace-nowrap">
              Tổng phát sinh
            </span>
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-extrabold text-slate-900 tabular-nums tracking-tight">
            {totals ? formatMoney(totals.original, "VND") : "—"}
          </div>
          <span className="mt-1 text-xs text-slate-500 font-medium block text-pretty">
            Từ các lượt khách &amp; đối tác
          </span>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 sm:p-4 shadow-2xs">
          <div className="flex items-center justify-between text-sm font-semibold text-emerald-900 uppercase tracking-wider">
            <span>Đã thu hồi nợ</span>
            <span className="inline-flex items-center rounded-md bg-emerald-100 px-1.5 py-0.5 text-xs font-bold text-emerald-800 whitespace-nowrap">
              Đã ghi thu
            </span>
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-extrabold text-emerald-700 tabular-nums tracking-tight">
            {totals ? formatMoney(totals.paid, "VND") : "—"}
          </div>
          <span className="mt-1 text-xs text-emerald-700 font-medium block text-pretty">
            Kế toán đã ghi nhận thu
          </span>
        </div>

        <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-3.5 sm:p-4 shadow-2xs">
          <div className="flex items-center justify-between text-sm font-semibold text-amber-900 uppercase tracking-wider">
            <span>Còn phải thu (Dư nợ)</span>
            <span className="inline-flex items-center rounded-md bg-amber-100 px-1.5 py-0.5 text-xs font-bold text-amber-900 whitespace-nowrap">
              Cần thu
            </span>
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-extrabold text-amber-800 tabular-nums tracking-tight">
            {totals ? formatMoney(totals.outstanding, "VND") : "—"}
          </div>
          <span className="mt-1 text-xs text-amber-800 font-semibold block text-pretty">
            {totals?.openCount ?? "—"} khoản đang theo dõi thu hồi
          </span>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-2xs">
          <div className="flex items-center justify-between text-sm font-semibold text-slate-600 uppercase tracking-wider">
            <span>Khoản nợ đang mở</span>
            <span className="inline-flex items-center rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-bold text-slate-600 whitespace-nowrap">
              Hồ sơ
            </span>
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-extrabold text-slate-900 tabular-nums tracking-tight">
            {totals?.openCount ?? "—"} khoản
          </div>
          <span className="mt-1 text-xs text-slate-500 font-medium block text-pretty">
            Chưa tất toán công nợ
          </span>
        </div>
      </div>

      {/* Main Ledger Section */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
        {/* Controls Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/60 p-4">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <input
                type="text"
                value={query}
                onChange={(e) => { setQuery(e.target.value); setPage(1); }}
                aria-label="Tìm công nợ"
                maxLength={160}
                placeholder="Tìm tên, phòng, mã chứng từ"
                className="w-full sm:w-72 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:border-blue-600 focus:outline-hidden"
              />
            </div>

            <div>
              <select
                value={statusFilter}
                onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
                aria-label="Trạng thái công nợ"
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-blue-600 focus:outline-hidden cursor-pointer"
              >
                <option value="ALL">Tất cả trạng thái</option>
                <option value="OPEN">Đang nợ</option>
                <option value="PARTIALLY_COLLECTED">Thu một phần</option>
                <option value="SETTLED">Đã tất toán</option>
              </select>
            </div>

            <div>
              <select
                value={debtorTypeFilter}
                onChange={(e) => { setDebtorTypeFilter(e.target.value); setPage(1); }}
                aria-label="Đối tượng nợ"
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-blue-600 focus:outline-hidden cursor-pointer"
              >
                <option value="ALL">Tất cả đối tượng</option>
                <option value="GUEST">Khách lẻ</option>
                <option value="PARTNER">Đối tác / Đại lý</option>
                <option value="COMPANY">Doanh nghiệp</option>
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void refetch()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 transition cursor-pointer"
            >
              <VsIcon name="refresh" className="text-sm" />
              <span>Làm mới</span>
            </button>
          </div>
        </div>


        <table className="w-full text-left text-sm text-slate-800">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th scope="col" className="px-3 py-3 sm:px-4">Đối tượng nợ</th>
              <th scope="col" className="px-3 py-3 text-right sm:px-4">Còn phải thu</th>
              <th scope="col" className="px-3 py-3 sm:px-4">Trạng thái</th>
              <th scope="col" className="hidden px-4 py-3 text-right sm:table-cell"><span className="sr-only">Thao tác</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {receivables.map((rec) => {
              const out = outstanding(rec);
              const info = statusLabels[rec.status];
              const booking = rec.roomNumber ? `Phòng ${rec.roomNumber}` : rec.bookingCode;
              const collectable = canCollect(rec);
              return (
                <tr key={rec.id} className="align-middle hover:bg-slate-50">
                  <td className="px-3 py-2 sm:px-4">
                    <button type="button" onClick={() => setDetailId(rec.id)} className="min-h-11 text-left font-semibold text-emerald-900 wrap-anywhere hover:underline focus-visible:outline-2">
                      <span className="block">{rec.debtorName}</span>
                      {booking ? <span className="block font-normal text-slate-600">{booking}</span> : null}
                    </button>
                  </td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums sm:px-4">{formatMoney(out, "VND")}</td>
                  <td className="px-3 py-2 sm:px-4">
                    <span className={`inline-block rounded-md border px-1.5 py-0.5 ${info?.tone ?? "border-slate-200"}`}>{info?.label ?? rec.status}</span>
                    {collectable && rec.dueDate ? (
                      <span className="mt-1 block text-slate-600">Hạn {shortDate(rec.dueDate)}</span>
                    ) : null}
                  </td>
                  <td className="hidden px-4 py-2 text-right sm:table-cell">
                    {collectable ? <button type="button" onClick={() => setCollectingReceivable(rec)} className="min-h-11 whitespace-nowrap rounded-lg bg-emerald-900 px-3 font-semibold text-white hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2">Thu nợ</button> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {isLoading || isError || receivables.length === 0 ? (
          <p role={isError ? "alert" : "status"} className="p-6 text-center text-sm text-slate-600">
            {isLoading ? "Đang tải công nợ…" : isError ? "Không tải được công nợ. Hãy thử làm mới." : "Không tìm thấy khoản công nợ phù hợp."}
          </p>
        ) : null}
        {page > 1 || totalPages > 1 ? (
          <nav aria-label="Phân trang công nợ" className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-2 text-sm">
            <p>Trang {page}/{totalPages} · {receivablesPage?.total ?? 0} khoản</p>
            <div className="flex gap-3">
              <button type="button" disabled={page <= 1 || isFetching} onClick={() => setPage(page - 1)} className="min-h-11 px-2 font-semibold text-emerald-900 disabled:text-slate-500">Trang trước</button>
              <button type="button" disabled={page >= totalPages || isFetching} onClick={() => setPage(page + 1)} className="min-h-11 px-2 font-semibold text-emerald-900 disabled:text-slate-500">Trang sau</button>
            </div>
          </nav>
        ) : null}
      </section>

      {detailId ? (
        <ReceivableDetails
          key={detailId}
          hotelId={hotelId}
          receivableId={detailId}
          onClose={() => setDetailId(null)}
          onCollect={(record) => { setDetailId(null); setCollectingReceivable(record); }}
        />
      ) : null}

      {/* Accountant Collect Receivable Modal */}
      {collectingReceivable && (
        <CollectReceivableModal
          hotelId={hotelId}
          receivable={collectingReceivable}
          onClose={() => setCollectingReceivable(null)}
          onSuccess={async () => {
            setCollectingReceivable(null);
            await refetch();
            await invalidateHotelRealtimeQueries(queryClient, hotelId);
          }}
        />
      )}
    </div>
  );
}


function ReceivableDetails({ hotelId, receivableId, onClose, onCollect }: {
  hotelId: string;
  receivableId: string;
  onClose: () => void;
  onCollect: (receivable: ReceivableItem) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const detail = useQuery(staffRoomsResource.bind({ hotelId }).queries.receivable.options(receivableId));
  useEffect(() => { dialog.current?.showModal(); }, []);
  const rec = detail.data;
  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="receivable-detail-title" className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl overflow-auto rounded-2xl bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-900/50">
      <header className="flex items-start justify-between gap-3">
        <h2 id="receivable-detail-title" className="text-lg font-semibold">{rec?.debtorName ?? "Chi tiết công nợ"}</h2>
        <button autoFocus type="button" onClick={() => dialog.current?.close()} className="min-h-11 rounded-lg px-2 text-sm font-semibold hover:bg-slate-100">Đóng</button>
      </header>
      {detail.isPending ? <p role="status" className="py-4 text-sm">Đang tải hồ sơ…</p> : null}
      {detail.isError ? (
        <p role="alert" className="py-4 text-sm text-rose-800">Không tải được hồ sơ. <button type="button" className="min-h-11 font-semibold underline" onClick={() => void detail.refetch()}>Thử lại</button></p>
      ) : null}
      {rec ? (
        <>
          <dl className="grid gap-3 py-4 text-sm sm:grid-cols-2">
            {([
              ["Đối tượng", debtorTypeLabels[rec.debtorType ?? ""] ?? rec.debtorType],
              ["Đối tác", rec.debtorPartnerName],
              ["Phòng", rec.roomNumber],
              ["Mã đặt phòng", rec.bookingCode],
              ["Hóa đơn", rec.invoiceNumber ?? rec.folioNumber],
              ["Nhận phòng", rec.stayDates?.checkIn ? formatDateTime(rec.stayDates.checkIn) : null],
              ["Trả phòng", rec.stayDates?.checkOut ? formatDateTime(rec.stayDates.checkOut) : null],
              ["Nợ gốc", formatMoney(Number(rec.originalAmount ?? rec.amount ?? 0), "VND")],
              ["Đã thu", formatMoney(Number(rec.paidAmount ?? 0), "VND")],
              ["Còn phải thu", formatMoney(outstanding(rec), "VND")],
              ["Trạng thái", statusLabels[rec.status]?.label ?? rec.status],
              ["Hạn thanh toán", rec.dueDate ? shortDate(rec.dueDate) : null],
              ["Ghi chú", rec.notes],
            ] as const).filter(([, value]) => Boolean(value)).map(([label, value]) => (
              <div key={label} className="wrap-anywhere"><dt className="text-slate-600">{label}</dt><dd className="font-semibold">{value}</dd></div>
            ))}
          </dl>
          {rec.collections?.length ? (
            <section className="border-t border-slate-200 pt-3 text-sm">
              <h3 className="font-semibold">Lịch sử thu nợ</h3>
              <ul className="divide-y divide-slate-100">
                {rec.collections.map((item) => (
                  <li key={item.id} className="py-2">
                    <div className="flex flex-wrap justify-between gap-x-3">
                      <time dateTime={item.collectedAt}>{formatDateTime(item.collectedAt)}</time>
                      <strong>{formatMoney(item.collectedAmount, "VND")}</strong>
                    </div>
                    {item.destinationAccount || item.reference || item.notes ? <p className="text-slate-600 wrap-anywhere">{[item.destinationAccount, item.reference, item.notes].filter(Boolean).join(" · ")}</p> : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {canCollect(rec) ? <button type="button" onClick={() => { dialog.current?.close(); onCollect(rec); }} className="mt-4 min-h-11 rounded-lg bg-emerald-900 px-4 text-sm font-semibold text-white">Thu nợ</button> : null}
        </>
      ) : null}
    </dialog>
  );
}

// Centered Horizontal Box Ngang Modal for Accountant Debt Collection
function CollectReceivableModal({
  hotelId,
  receivable,
  onClose,
  onSuccess,
}: {
  hotelId: string;
  receivable: ReceivableItem;
  onClose: () => void;
  onSuccess: () => Promise<void>;
}) {
  const orig = Number(receivable.originalAmount ?? receivable.amount ?? 0);
  const paid = Number(receivable.paidAmount ?? 0);
  const outstanding = Number(receivable.outstandingAmount ?? receivable.balanceAmount ?? (orig - paid));

  const todayStr = useMemo(() => {
    try {
      return Temporal.Now.plainDateISO("Asia/Ho_Chi_Minh").toString();
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  }, []);

  const [collectedAmount, setCollectedAmount] = useState<string>(String(outstanding));
  const [collectionDate, setCollectionDate] = useState<string>(todayStr);
  const [destinationAccount, setDestinationAccount] = useState<string>("");
  const [isUnknownAccount, setIsUnknownAccount] = useState<boolean>(false);
  const [splitCashAccount, setSplitCashAccount] = useState<string>("Két tiền mặt lễ tân");
  const [splitCashUnknown, setSplitCashUnknown] = useState<boolean>(false);
  const [splitBankAccount, setSplitBankAccount] = useState<string>("");
  const [splitBankUnknown, setSplitBankUnknown] = useState<boolean>(false);
  const [paymentSplit, setPaymentSplit] = useState<PaymentSplitState>(() =>
    createPaymentSplitState("BANK_TRANSFER"),
  );
  const [notes, setNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [idempotencySalt, setIdempotencySalt] = useState<string>("");
  const [submissionError, setSubmissionError] = useState<string | null>(null);

  const num = Number(collectedAmount) || 0;
  const splitCheck = resolvePaymentSplit(paymentSplit, num, "VND");

  // Stable per-operation idempotency key directly tied to actual payload and dates
  const idempotencyKey = useMemo(() => {
    const effectiveMethod = splitCheck.ok
      ? splitCheck.isMixed
        ? "MIXED"
        : splitCheck.method
      : "MANUAL";
    const effectiveAccount = isUnknownAccount ? null : destinationAccount.trim() || null;
    const effectiveSplits =
      splitCheck.ok && splitCheck.splits
        ? splitCheck.splits.map((s) => ({
            method: s.method,
            amount: s.amount,
            receivingAccount:
              s.method === "CASH"
                ? splitCashUnknown
                  ? null
                  : splitCashAccount.trim() || null
                : splitBankUnknown
                  ? null
                  : splitBankAccount.trim() || null,
          }))
        : null;

    return generateReceivableCollectionIdempotencyKey({
      receivableId: receivable.id,
      amount: num,
      collectedAtDate: collectionDate,
      method: effectiveMethod,
      destinationAccount: effectiveAccount,
      splits: effectiveSplits,
      salt: idempotencySalt || undefined,
    });
  }, [
    receivable.id,
    num,
    collectionDate,
    splitCheck,
    destinationAccount,
    isUnknownAccount,
    splitCashAccount,
    splitCashUnknown,
    splitBankAccount,
    splitBankUnknown,
    idempotencySalt,
  ]);

  async function handleSubmit(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setSubmissionError(null);

    if (!num || num <= 0) {
      await showWarningAlert("Thiếu số tiền", "Vui lòng nhập số tiền thu nợ hợp lệ lớn hơn 0.");
      return;
    }
    if (num > outstanding) {
      await showWarningAlert("Số tiền vượt quá", "Số tiền thu không được lớn hơn số tiền nợ còn lại.");
      return;
    }
    if (!collectionDate || !/^\d{4}-\d{2}-\d{2}$/.test(collectionDate)) {
      await showWarningAlert("Ngày thu nợ chưa hợp lệ", "Vui lòng chọn ngày thu tiền hợp lệ định dạng dd/mm/yyyy.");
      return;
    }
    if (!splitCheck.ok) {
      await showWarningAlert("Kiểm tra phân bổ thanh toán", splitCheck.error);
      return;
    }

    // Require either explicit account, or explicit unknown checkbox if bank transfer is selected
    if (splitCheck.method === "BANK_TRANSFER" && !splitCheck.isMixed && !isUnknownAccount && !destinationAccount.trim()) {
      await showWarningAlert(
        "Chưa chọn tài khoản nhận",
        "Vui lòng nhập tài khoản ngân hàng nhận tiền hoặc chọn 'Chưa xác định tài khoản' để đối soát sau.",
      );
      return;
    }

    if (splitCheck.isMixed && !splitBankUnknown && !splitBankAccount.trim()) {
      await showWarningAlert(
        "Chưa chọn tài khoản ngân hàng",
        "Thanh toán kết hợp có phần Chuyển khoản. Vui lòng nhập tài khoản nhận tiền hoặc chọn 'Chưa xác định tài khoản ngân hàng'.",
      );
      return;
    }

    const effectiveDestinationAccount = isUnknownAccount
      ? undefined
      : destinationAccount.trim() || undefined;

    const resolvedSplits = splitCheck.isMixed && splitCheck.splits
      ? splitCheck.splits.map((s) => {
          const legAccount =
            s.method === "CASH"
              ? splitCashUnknown
                ? undefined
                : splitCashAccount.trim() || undefined
              : splitBankUnknown
                ? undefined
                : splitBankAccount.trim() || undefined;
          return {
            method: s.method,
            amount: s.amount,
            ...(legAccount ? { destinationAccount: legAccount } : {}),
          };
        })
      : undefined;

    setIsSubmitting(true);
    try {
      await staffRoomsRepository.collectReceivable(hotelId, receivable.id, {
        amount: num,
        collectedAmount: num,
        collectedAt: `${collectionDate}T12:00:00+07:00`,
        paymentMethod: splitCheck.method === "OTHER" ? "MANUAL" : splitCheck.method,
        ...(resolvedSplits && resolvedSplits.length > 1
          ? { splits: resolvedSplits }
          : {
              ...(effectiveDestinationAccount ? { destinationAccount: effectiveDestinationAccount } : {}),
              ...(resolvedSplits ? { splits: resolvedSplits } : {}),
            }),
        idempotencyKey,
        notes: notes.trim() || undefined,
      });

      const accountLabel = isUnknownAccount
        ? "Chưa xác định tài khoản (Chờ đối soát)"
        : effectiveDestinationAccount || "Quỹ tiền mặt / Mặc định";

      await showSuccessAlert(
        "Thu công nợ thành công",
        `Đã ghi nhận thu ${formatMoney(num, "VND")} (${splitCheck.summaryLabel}) ngày ${collectionDate} vào ${accountLabel} từ ${receivable.debtorName}.`,
      );
      await onSuccess();
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : "Đã có lỗi xảy ra khi ghi nhận thu nợ.";
      setSubmissionError(errMsg);
      await showErrorAlert("Không thể thu công nợ", errMsg);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-900/60 backdrop-blur-xs p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
    >
      <div className="my-auto flex flex-col w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-slate-200 text-slate-900 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        <header className="flex items-center justify-between border-b border-slate-200 px-6 py-4 bg-slate-50 shrink-0">
          <div>
            <h3 className="text-lg font-black tracking-tight text-slate-900 text-balance">
              Thu tiền công nợ · {receivable.debtorName}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 font-medium text-pretty">
              Kế toán ghi nhận thu tiền công nợ vào phần mềm và đối soát nguồn tiền
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-200 hover:text-slate-700 transition cursor-pointer"
          >
            <VsIcon name="close" className="text-lg" />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {/* Debt Summary Pill */}
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-sm font-semibold text-slate-700">Đối tượng nợ: </span>
              <strong className="text-sm font-bold text-slate-900">{receivable.debtorName}</strong>
            </div>
            <div className="text-right">
              <span className="text-xs font-semibold text-slate-600 uppercase tracking-wider block">Số tiền nợ còn lại:</span>
              <strong className="text-lg font-extrabold text-rose-700 tabular-nums tracking-tight">
                {formatMoney(outstanding, "VND")}
              </strong>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Amount input */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Số tiền thu đợt này (VND) <span className="text-rose-600">*</span>
              </label>
              <input
                type="number"
                required
                min={1}
                max={outstanding}
                value={collectedAmount}
                onChange={(e) => setCollectedAmount(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 focus:border-blue-700 focus:outline-hidden"
              />
              <div className="mt-1 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCollectedAmount(String(outstanding))}
                  className="text-xs text-blue-700 hover:underline font-bold cursor-pointer"
                >
                  Thu toàn bộ ({formatMoney(outstanding, "VND")})
                </button>
              </div>
            </div>

            {/* Collection Date input */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Ngày tiền về / Đối soát <span className="text-rose-600">*</span>
              </label>
              <ViDateInput
                required
                ariaLabel="Ngày tiền về / Đối soát"
                value={collectionDate}
                onChange={setCollectionDate}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 focus-within:border-blue-700 focus-within:outline-hidden"
              />
              <p className="mt-1 text-xs text-slate-400 font-medium">
                Khớp với ngày tiền thực tế vào tài khoản / két
              </p>
            </div>

            {/* Payment Method Split Input */}
            <div className="sm:col-span-2">
              <PaymentMethodSplitInput
                label="Nguồn tiền thu"
                required
                value={paymentSplit}
                onChange={setPaymentSplit}
                totalAmount={num}
                allowedMethods={["CASH", "BANK_TRANSFER"]}
                disabled={isSubmitting}
                idPrefix="collect-receivable-payment"
              />
            </div>

            {/* Account receiving section: Single method vs Mixed legs */}
            {!(splitCheck.ok && splitCheck.isMixed) ? (
              <div className="sm:col-span-2 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-slate-700">
                    Tài khoản / Nơi nhận tiền
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isUnknownAccount}
                      onChange={(e) => {
                        setIsUnknownAccount(e.target.checked);
                        if (e.target.checked) setDestinationAccount("");
                      }}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-800"
                    />
                    <span>Chưa xác định tài khoản (Chờ đối soát)</span>
                  </label>
                </div>

                {!isUnknownAccount ? (
                  <>
                    <input
                      type="text"
                      value={destinationAccount}
                      onChange={(e) => setDestinationAccount(e.target.value)}
                      placeholder={
                        paymentSplit.mode === "CASH"
                          ? "VD: Két tiền mặt lễ tân, Quỹ tiền mặt ca 1..."
                          : "VD: Vietcombank - 1012345678, Techcombank, ACB..."
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 focus:border-blue-700 focus:outline-hidden"
                    />
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs text-slate-400 font-medium">Gợi ý nhanh:</span>
                      {(paymentSplit.mode === "CASH"
                        ? ["Két tiền mặt lễ tân", "Quỹ tiền mặt quản lý"]
                        : ["Vietcombank", "Techcombank", "ACB", "BIDV"]
                      ).map((acc) => (
                        <button
                          key={acc}
                          type="button"
                          onClick={() => setDestinationAccount(acc)}
                          className={`rounded-md border px-2 py-0.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                            destinationAccount === acc
                              ? "bg-blue-50 border-blue-300 text-blue-800"
                              : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                          }`}
                        >
                          {acc}
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="rounded-xl border border-dashed border-amber-300 bg-amber-50/50 p-2.5 text-xs text-amber-800 flex items-center gap-2">
                    <VsIcon name="info" className="text-sm shrink-0 text-amber-600" />
                    <span>Khoản thu sẽ được ghi nhận với trạng thái tài khoản &ldquo;Chưa xác định&rdquo; để kế toán phân loại sau.</span>
                  </div>
                )}
              </div>
            ) : (
              /* Mixed Payment: Specific accounts per leg */
              <div className="sm:col-span-2 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="text-xs font-bold text-slate-800">
                  Tài khoản nhận theo từng phương thức kết hợp
                </div>

                {/* Cash leg */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">1. Phần Tiền mặt</span>
                    <label className="inline-flex items-center gap-1 text-slate-500 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={splitCashUnknown}
                        onChange={(e) => {
                          setSplitCashUnknown(e.target.checked);
                          if (e.target.checked) setSplitCashAccount("");
                        }}
                        className="h-3 w-3 rounded border-slate-300 text-blue-800"
                      />
                      <span>Chưa xác định két</span>
                    </label>
                  </div>
                  {!splitCashUnknown && (
                    <input
                      type="text"
                      value={splitCashAccount}
                      onChange={(e) => setSplitCashAccount(e.target.value)}
                      placeholder="VD: Két tiền mặt lễ tân"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-900"
                    />
                  )}
                </div>

                {/* Bank leg */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">2. Phần Chuyển khoản</span>
                    <label className="inline-flex items-center gap-1 text-slate-500 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={splitBankUnknown}
                        onChange={(e) => {
                          setSplitBankUnknown(e.target.checked);
                          if (e.target.checked) setSplitBankAccount("");
                        }}
                        className="h-3 w-3 rounded border-slate-300 text-blue-800"
                      />
                      <span>Chưa xác định tài khoản ngân hàng</span>
                    </label>
                  </div>
                  {!splitBankUnknown && (
                    <>
                      <input
                        type="text"
                        value={splitBankAccount}
                        onChange={(e) => setSplitBankAccount(e.target.value)}
                        placeholder="VD: Vietcombank, Techcombank..."
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-900"
                      />
                      <div className="flex flex-wrap items-center gap-1">
                        {["Vietcombank", "Techcombank", "ACB"].map((acc) => (
                          <button
                            key={acc}
                            type="button"
                            onClick={() => setSplitBankAccount(acc)}
                            className={`rounded border px-1.5 py-0.5 text-xs font-medium transition cursor-pointer whitespace-nowrap ${
                              splitBankAccount === acc
                                ? "bg-blue-50 border-blue-300 text-blue-800"
                                : "bg-white border-slate-200 text-slate-600 hover:bg-slate-100"
                            }`}
                          >
                            {acc}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Notes */}
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Ghi chú thu nợ
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="VD: Đối tác chuyển khoản đợt 1, thanh toán qua Agoda"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 focus:border-blue-700 focus:outline-hidden"
              />
            </div>
          </div>

          {/* Idempotency Key Indicator */}
          <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-1.5 flex items-center justify-between text-xs text-slate-500">
            <div className="flex items-center gap-1.5 truncate">
              <VsIcon name="lock" className="text-sm shrink-0 text-slate-400" />
              <span className="font-medium text-slate-600">Khóa chống trùng:</span>
              <code className="font-mono text-slate-700 truncate">{idempotencyKey}</code>
            </div>
            <button
              type="button"
              onClick={() => setIdempotencySalt(Math.random().toString(36).slice(2, 7))}
              title="Tạo mã muối mới cho giao dịch độc lập"
              className="text-blue-700 hover:underline font-bold whitespace-nowrap ml-2 cursor-pointer"
            >
              Làm mới
            </button>
          </div>

          {/* Error / Retry Controls Banner */}
          {submissionError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 space-y-2">
              <div className="flex items-center gap-2 font-bold">
                <VsIcon name="error" className="text-base text-rose-600 shrink-0" />
                <span>Không thể hoàn tất thu nợ: {submissionError}</span>
              </div>
              <p className="text-slate-600 text-pretty">
                Giao dịch chưa được ghi nhận hoặc gặp sự cố mạng. Bạn có thể thử lại an toàn với cùng khóa chống trùng lặp để tránh trùng phiếu, hoặc tạo mã mới.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleSubmit()}
                  disabled={isSubmitting}
                  className="rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-bold px-3 py-1.5 text-xs cursor-pointer disabled:opacity-50"
                >
                  Thử lại với cùng khóa chống trùng
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIdempotencySalt(Math.random().toString(36).slice(2, 7));
                    setSubmissionError(null);
                  }}
                  className="rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold px-3 py-1.5 text-xs cursor-pointer"
                >
                  Tạo mã giao dịch mới
                </button>
              </div>
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="inline-flex min-h-[38px] items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100 cursor-pointer disabled:opacity-50"
            >
              <span>Hủy</span>
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-blue-900 hover:bg-blue-800 px-5 py-2 text-xs font-bold text-white shadow-xs transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <VsIcon name="check" className="text-sm" />
              <span>{isSubmitting ? "Đang xử lý..." : "Xác nhận thu nợ"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
