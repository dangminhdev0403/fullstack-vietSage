"use client";

import { useMemo, useState } from "react";
import {
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import type {
  InventoryItemSummary,
  InventoryLedgerResponse,
  InventoryLedgerRow,
} from "../types/inventory-ledger-contract";

function fmtNum(value: number | null | undefined): string {
  if (value === null || value === undefined) return "";
  return new Intl.NumberFormat("vi-VN", {
    maximumFractionDigits: 2,
  }).format(value);
}

function fmtDateVi(ymd?: string | null): string {
  if (!ymd) return "—";
  const parts = ymd.split("-");
  if (parts.length !== 3) return ymd;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

type S2dLedgerTableProps = {
  data: InventoryLedgerResponse;
  canEdit: boolean;
  onEditRow: (row: InventoryLedgerRow) => void;
  onVoidRow: (row: InventoryLedgerRow) => void;
};

export function S2dLedgerTable({
  data,
  canEdit,
  onEditRow,
  onVoidRow,
}: S2dLedgerTableProps) {
  const ledger = data.ledger;
  const [showVoided, setShowVoided] = useState(false);

  const visibleRows = useMemo(() => {
    if (!ledger) return [];
    return showVoided
      ? ledger.rows
      : ledger.rows.filter((r) => !r.voidedAt);
  }, [ledger, showVoided]);

  const columns = useMemo<ColumnDef<InventoryLedgerRow>[]>(
    () => [
      {
        id: "stt",
        header: "STT",
        cell: ({ row }) => (
          <span className="tabular-nums text-slate-600 dark:text-slate-400">
            {row.original.voidedAt ? "Hủy" : row.original.stt}
          </span>
        ),
      },
      {
        id: "recordDate",
        header: "Ngày ghi sổ",
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular-nums text-slate-800 dark:text-slate-200">
            {fmtDateVi(row.original.recordDate)}
          </span>
        ),
      },
      {
        id: "voucherGroup",
        header: "Chứng từ",
        columns: [
          {
            id: "importVoucherNo",
            header: "SH Nhập",
            cell: ({ row }) => row.original.importVoucherNo || "",
          },
          {
            id: "exportVoucherNo",
            header: "SH Xuất",
            cell: ({ row }) => row.original.exportVoucherNo || "",
          },
          {
            id: "voucherDate",
            header: "Ngày CT",
            cell: ({ row }) =>
              row.original.voucherDate ? fmtDateVi(row.original.voucherDate) : "",
          },
        ],
      },
      {
        id: "description",
        header: "Diễn giải",
        cell: ({ row }) => (
          <div className="min-w-48">
            <span
              className={
                row.original.voidedAt
                  ? "line-through text-slate-400"
                  : "font-medium text-slate-900 dark:text-white"
              }
            >
              {row.original.description}
            </span>
            {row.original.voidReason && (
              <p className="text-xs text-rose-600 dark:text-rose-400">
                Lý do hủy: {row.original.voidReason}
              </p>
            )}
          </div>
        ),
      },
      {
        id: "unit",
        header: "ĐVT",
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-slate-600 dark:text-slate-300">
            {row.original.unit}
          </span>
        ),
      },
      {
        id: "importGroup",
        header: "Nhập",
        columns: [
          {
            id: "importQty",
            header: "SL",
            cell: ({ row }) => (
              <span className="block text-right font-semibold tabular-nums text-emerald-800 dark:text-emerald-400">
                {fmtNum(row.original.importQty)}
              </span>
            ),
          },
          {
            id: "importUnitPrice",
            header: "Đơn giá",
            cell: ({ row }) => (
              <span className="block text-right tabular-nums text-slate-700 dark:text-slate-300">
                {fmtNum(row.original.importUnitPrice)}
              </span>
            ),
          },
          {
            id: "importAmount",
            header: "Thành tiền",
            cell: ({ row }) => (
              <span className="block text-right font-semibold tabular-nums text-emerald-800 dark:text-emerald-400">
                {fmtNum(row.original.importAmount)}
              </span>
            ),
          },
        ],
      },
      {
        id: "exportGroup",
        header: "Xuất",
        columns: [
          {
            id: "exportQty",
            header: "SL",
            cell: ({ row }) => (
              <span className="block text-right font-semibold tabular-nums text-amber-800 dark:text-amber-400">
                {fmtNum(row.original.exportQty)}
              </span>
            ),
          },
          {
            id: "exportUnitPrice",
            header: "Đơn giá",
            cell: ({ row }) => (
              <span className="block text-right tabular-nums text-slate-700 dark:text-slate-300">
                {fmtNum(row.original.exportUnitPrice)}
              </span>
            ),
          },
          {
            id: "exportAmount",
            header: "Thành tiền",
            cell: ({ row }) => (
              <span className="block text-right font-semibold tabular-nums text-amber-800 dark:text-amber-400">
                {fmtNum(row.original.exportAmount)}
              </span>
            ),
          },
        ],
      },
      {
        id: "balanceGroup",
        header: "Tồn",
        columns: [
          {
            id: "balanceQty",
            header: "SL",
            cell: ({ row }) => (
              <span
                className={`block text-right font-bold tabular-nums ${
                  row.original.balanceQty < 0
                    ? "text-rose-700 dark:text-rose-400"
                    : "text-slate-900 dark:text-white"
                }`}
              >
                {fmtNum(row.original.balanceQty)}
              </span>
            ),
          },
          {
            id: "balanceAmount",
            header: "Thành tiền",
            cell: ({ row }) => (
              <span className="block text-right font-bold tabular-nums text-slate-900 dark:text-white">
                {fmtNum(row.original.balanceAmount)}
              </span>
            ),
          },
        ],
      },
      ...(canEdit
        ? [
            {
              id: "actions",
              header: "Thao tác",
              cell: ({ row }: { row: { original: InventoryLedgerRow } }) =>
                row.original.voidedAt ? null : (
                  <div className="flex items-center justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => onEditRow(row.original)}
                      className="rounded-lg px-2 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 whitespace-nowrap dark:text-emerald-400 dark:hover:bg-emerald-950"
                    >
                      Sửa
                    </button>
                    <button
                      type="button"
                      onClick={() => onVoidRow(row.original)}
                      className="rounded-lg px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 whitespace-nowrap dark:text-rose-400 dark:hover:bg-rose-950"
                    >
                      Hủy
                    </button>
                  </div>
                ),
            } satisfies ColumnDef<InventoryLedgerRow>,
          ]
        : []),
    ],
    [canEdit, onEditRow, onVoidRow],
  );

  const table = useReactTable({
    data: visibleRows,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: {
      pagination: { pageSize: 50 },
    },
  });

  if (!ledger) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
        Chưa có mặt hàng nào được chọn. Hãy thêm mặt hàng trong mục Danh mục hàng hóa.
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
        <div>
          <h2 className="text-base font-bold text-slate-900 text-balance dark:text-white">
            Mẫu S2d-HKD — {ledger.itemName} ({ledger.unit})
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Theo dõi vật liệu, dụng cụ, sản phẩm, hàng hóa theo từng phát sinh nhập – xuất – tồn.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {ledger.isLocked && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900 whitespace-nowrap dark:bg-amber-950 dark:text-amber-300">
              <VsIcon name="lock" className="text-sm" />
              <span>Kỳ sổ đã khóa</span>
            </span>
          )}
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={showVoided}
              onChange={(e) => setShowVoided(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
            />
            <span>Hiện dòng đã hủy</span>
          </label>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <th
                    key={header.id}
                    colSpan={header.colSpan}
                    className="border border-slate-200 px-2.5 py-2 text-center font-bold whitespace-nowrap dark:border-slate-700"
                  >
                    {header.isPlaceholder
                      ? null
                      : flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )}
                  </th>
                ))}
              </tr>
            ))}
          </thead>

          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            <tr className="bg-emerald-50/60 font-semibold dark:bg-emerald-950/20">
              <td className="border border-slate-200 px-2.5 py-2 text-center dark:border-slate-800" />
              <td className="border border-slate-200 px-2.5 py-2 dark:border-slate-800" />
              <td className="border border-slate-200 px-2.5 py-2 dark:border-slate-800" />
              <td className="border border-slate-200 px-2.5 py-2 dark:border-slate-800" />
              <td className="border border-slate-200 px-2.5 py-2 dark:border-slate-800" />
              <td className="border border-slate-200 px-2.5 py-2 text-slate-900 dark:border-slate-800 dark:text-white">
                Số dư đầu kỳ
              </td>
              <td className="border border-slate-200 px-2.5 py-2 dark:border-slate-800">
                {ledger.unit}
              </td>
              <td className="border border-slate-200 px-2.5 py-2 dark:border-slate-800" />
              <td className="border border-slate-200 px-2.5 py-2 dark:border-slate-800" />
              <td className="border border-slate-200 px-2.5 py-2 dark:border-slate-800" />
              <td className="border border-slate-200 px-2.5 py-2 dark:border-slate-800" />
              <td className="border border-slate-200 px-2.5 py-2 dark:border-slate-800" />
              <td className="border border-slate-200 px-2.5 py-2 dark:border-slate-800" />
              <td className="border border-slate-200 px-2.5 py-2 text-right font-bold tabular-nums text-slate-900 dark:border-slate-800 dark:text-white">
                {fmtNum(ledger.openingQty)}
              </td>
              <td className="border border-slate-200 px-2.5 py-2 text-right font-bold tabular-nums text-slate-900 dark:border-slate-800 dark:text-white">
                {fmtNum(ledger.openingAmount)}
              </td>
              {canEdit && (
                <td className="border border-slate-200 px-2.5 py-2 dark:border-slate-800" />
              )}
            </tr>

            {table.getRowModel().rows.length === 0 ? (
              <tr>
                <td
                  colSpan={canEdit ? 16 : 15}
                  className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400"
                >
                  Chưa có phát sinh nhập/xuất nào trong kỳ này.
                </td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row) => (
                <tr
                  key={row.id}
                  className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                >
                  {row.getVisibleCells().map((cell) => (
                    <td
                      key={cell.id}
                      className="border border-slate-200 px-2.5 py-2 dark:border-slate-800"
                    >
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext(),
                      )}
                    </td>
                  ))}
                </tr>
              ))
            )}

            <tr className="bg-slate-100/90 font-bold dark:bg-slate-800/80">
              <td
                colSpan={6}
                className="border border-slate-200 px-2.5 py-2.5 text-right text-slate-900 dark:border-slate-700 dark:text-white"
              >
                Cộng phát sinh &amp; Tồn cuối kỳ:
              </td>
              <td className="border border-slate-200 px-2.5 py-2.5 dark:border-slate-700">
                {ledger.unit}
              </td>
              <td className="border border-slate-200 px-2.5 py-2.5 text-right tabular-nums text-emerald-800 dark:border-slate-700 dark:text-emerald-400">
                {fmtNum(ledger.periodImportQty)}
              </td>
              <td className="border border-slate-200 px-2.5 py-2.5 dark:border-slate-700" />
              <td className="border border-slate-200 px-2.5 py-2.5 text-right tabular-nums text-emerald-800 dark:border-slate-700 dark:text-emerald-400">
                {fmtNum(ledger.periodImportAmount)}
              </td>
              <td className="border border-slate-200 px-2.5 py-2.5 text-right tabular-nums text-amber-800 dark:border-slate-700 dark:text-amber-400">
                {fmtNum(ledger.periodExportQty)}
              </td>
              <td className="border border-slate-200 px-2.5 py-2.5 dark:border-slate-700" />
              <td className="border border-slate-200 px-2.5 py-2.5 text-right tabular-nums text-amber-800 dark:border-slate-700 dark:text-amber-400">
                {fmtNum(ledger.periodExportAmount)}
              </td>
              <td className="border border-slate-200 px-2.5 py-2.5 text-right tabular-nums text-slate-900 dark:border-slate-700 dark:text-white">
                {fmtNum(ledger.closingQty)}
              </td>
              <td className="border border-slate-200 px-2.5 py-2.5 text-right tabular-nums text-slate-900 dark:border-slate-700 dark:text-white">
                {fmtNum(ledger.closingAmount)}
              </td>
              {canEdit && (
                <td className="border border-slate-200 px-2.5 py-2.5 dark:border-slate-700" />
              )}
            </tr>
          </tbody>
        </table>
      </div>

      {table.getPageCount() > 1 && (
        <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 text-xs dark:border-slate-800">
          <span className="text-slate-600 dark:text-slate-400">
            Trang {table.getState().pagination.pageIndex + 1} /{" "}
            {table.getPageCount()} ({visibleRows.length} dòng)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!table.getCanPreviousPage()}
              onClick={() => table.previousPage()}
              className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40 dark:border-slate-700"
            >
              Trước
            </button>
            <button
              type="button"
              disabled={!table.getCanNextPage()}
              onClick={() => table.nextPage()}
              className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40 dark:border-slate-700"
            >
              Sau
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function InventorySummaryTable({
  items,
  selectedItemId,
  onSelectItem,
}: {
  items: InventoryItemSummary[];
  selectedItemId: string | null;
  onSelectItem: (itemId: string) => void;
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
        <h2 className="text-base font-bold text-slate-900 text-balance dark:text-white">
          Tổng hợp Nhập – Xuất – Tồn theo mặt hàng
        </h2>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-100 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
            <tr>
              <th className="px-4 py-2.5">Mặt hàng</th>
              <th className="px-4 py-2.5">ĐVT</th>
              <th className="px-4 py-2.5 text-right">Đầu kỳ</th>
              <th className="px-4 py-2.5 text-right">Nhập kỳ</th>
              <th className="px-4 py-2.5 text-right">Xuất kỳ</th>
              <th className="px-4 py-2.5 text-right">Tồn cuối</th>
              <th className="px-4 py-2.5 text-right">Giá trị tồn</th>
              <th className="px-4 py-2.5">Trạng thái</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {items.map((item) => {
              const isSelected = item.id === selectedItemId;
              return (
                <tr
                  key={item.id}
                  onClick={() => onSelectItem(item.id)}
                  className={`cursor-pointer transition-colors ${
                    isSelected
                      ? "bg-emerald-50/80 dark:bg-emerald-950/30"
                      : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  }`}
                >
                  <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">
                    {item.name}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                    {item.unit}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {fmtNum(item.openingQty)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-emerald-800 dark:text-emerald-400">
                    {fmtNum(item.periodImportQty)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-amber-800 dark:text-amber-400">
                    {fmtNum(item.periodExportQty)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-bold tabular-nums text-slate-900 dark:text-white">
                    {fmtNum(item.closingQty)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-slate-700 dark:text-slate-300">
                    {fmtNum(item.closingAmount)}
                  </td>
                  <td className="px-4 py-2.5">
                    {item.isLowStock ? (
                      <span className="inline-flex items-center rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-bold text-rose-800 whitespace-nowrap dark:bg-rose-950 dark:text-rose-300">
                        Sắp hết
                      </span>
                    ) : (
                      <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800 whitespace-nowrap dark:bg-emerald-950 dark:text-emerald-300">
                        Đủ hàng
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
