"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation } from "@tanstack/react-query";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { inventoryLedgerResource } from "../resources/inventory-ledger-resource";
import { revenueBookResource } from "../resources/revenue-book-resource";
import { ReportExcelImportDialog } from "./report-excel-import-dialog";

export interface AdminExcelHotelOption {
  id: string;
  name: string;
  code?: string | null;
}

export type AdminExcelImportTarget = "revenue" | "inventory";

interface AdminHotelExcelImportModalProps {
  open: boolean;
  onClose: () => void;
  hotels: readonly AdminExcelHotelOption[];
  initialHotelId?: string | null;
  initialMode?: AdminExcelImportTarget;
}

export function AdminHotelExcelImportModal({
  open,
  onClose,
  hotels,
  initialHotelId,
  initialMode = "revenue",
}: AdminHotelExcelImportModalProps) {
  const [selectedHotelId, setSelectedHotelId] = useState<string>(
    () => initialHotelId || hotels[0]?.id || "",
  );
  const [mode, setMode] = useState<AdminExcelImportTarget>(initialMode);

  const effectiveHotelId = selectedHotelId || hotels[0]?.id || "";

  const invResource = useMemo(
    () => inventoryLedgerResource.bind({ hotelId: effectiveHotelId }),
    [effectiveHotelId],
  );
  const revResource = useMemo(
    () => revenueBookResource.bind({ hotelId: effectiveHotelId }),
    [effectiveHotelId],
  );

  const invTemplate = useMutation(invResource.mutations.downloadImportTemplate.options());
  const invPreview = useMutation(invResource.mutations.previewExcelImport.options());
  const invCommit = useMutation(invResource.mutations.commitExcelImport.options());

  const revTemplate = useMutation(revResource.mutations.downloadImportTemplate.options());
  const revPreview = useMutation(revResource.mutations.previewExcelImport.options());
  const revCommit = useMutation(revResource.mutations.commitExcelImport.options());

  if (!open || !effectiveHotelId) return null;

  const reportHref =
    mode === "revenue"
      ? `/hotels/${encodeURIComponent(effectiveHotelId)}/reports?tab=book`
      : `/hotels/${encodeURIComponent(effectiveHotelId)}/reports?tab=inventory`;

  const headerSlot = (
    <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-12 sm:items-end dark:border-slate-800 dark:bg-slate-950/40">
      <label className="space-y-1.5 sm:col-span-5">
        <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
          Khách sạn đích
        </span>
        <select
          value={effectiveHotelId}
          onChange={(event) => setSelectedHotelId(event.target.value)}
          className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 outline-none focus:border-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-700/20 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
        >
          {hotels.map((hotel) => (
            <option key={hotel.id} value={hotel.id}>
              {hotel.name}
              {hotel.code ? ` (${hotel.code})` : ""}
            </option>
          ))}
        </select>
      </label>

      <div className="space-y-1.5 sm:col-span-4">
        <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
          Loại sổ đồng bộ
        </span>
        <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setMode("revenue")}
            className={`min-h-9 rounded-lg px-3 py-1.5 text-sm font-semibold whitespace-nowrap transition-colors ${
              mode === "revenue"
                ? "bg-emerald-800 text-white shadow-xs"
                : "text-slate-700 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
            }`}
          >
            Sổ doanh thu
          </button>
          <button
            type="button"
            onClick={() => setMode("inventory")}
            className={`min-h-9 rounded-lg px-3 py-1.5 text-sm font-semibold whitespace-nowrap transition-colors ${
              mode === "inventory"
                ? "bg-emerald-800 text-white shadow-xs"
                : "text-slate-700 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
            }`}
          >
            Sổ kho hàng
          </button>
        </div>
      </div>

      <div className="sm:col-span-3 sm:flex sm:justify-end">
        <Link
          href={reportHref}
          className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-emerald-900 transition-colors hover:bg-emerald-50 sm:w-auto dark:border-slate-700 dark:bg-slate-900 dark:text-emerald-300 dark:hover:bg-slate-800"
        >
          <span>{mode === "revenue" ? "Mở Sổ doanh thu" : "Mở Sổ kho"}</span>
          <VsIcon name="north_east" className="text-base" />
        </Link>
      </div>
    </div>
  );

  if (mode === "inventory") {
    return (
      <ReportExcelImportDialog
        key={`inv:${effectiveHotelId}`}
        mode="inventory"
        open={open}
        onClose={onClose}
        headerSlot={headerSlot}
        onDownloadTemplate={(periodMonth) => invTemplate.mutateAsync(periodMonth)}
        onPreview={(input) => invPreview.mutateAsync(input)}
        onCommit={(input) => invCommit.mutateAsync(input)}
      />
    );
  }

  return (
    <ReportExcelImportDialog
      key={`rev:${effectiveHotelId}`}
      mode="revenue"
      open={open}
      onClose={onClose}
      headerSlot={headerSlot}
      onDownloadTemplate={() => revTemplate.mutateAsync(undefined)}
      onPreview={(input) => revPreview.mutateAsync(input)}
      onCommit={(input) => revCommit.mutateAsync(input)}
    />
  );
}
