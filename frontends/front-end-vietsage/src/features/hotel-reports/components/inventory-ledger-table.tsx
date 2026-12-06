"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import type {
  InventoryRowSnapshot,
  InventorySaveCheckpoint,
} from "../store/inventory-ledger-rollback-store";
import type {
  InventoryItemSummary,
  InventoryLedgerResponse,
  InventoryLedgerRow,
} from "../types/inventory-ledger-contract";
import {
  formatJsNumberForEdit,
  formatNumberInputVi,
  parseNumberInputVi,
} from "../utils/number-input-vi";

function fmtNum(value: number | null | undefined): string {
  if (value === null || value === undefined) return "";
  return new Intl.NumberFormat("vi-VN", {
    maximumFractionDigits: 2,
  }).format(value);
}

function fmtVnd(value: number | null | undefined): string {
  if (value === null || value === undefined) return "";
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(value));
}

function fmtDateVi(ymd?: string | null): string {
  if (!ymd) return "—";
  const parts = ymd.split("-");
  if (parts.length !== 3) return ymd;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function fmtTimeVi(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

type InlineEditableCellProps = {
  value: string;
  displayValue: string;
  editable: boolean;
  isDirty?: boolean;
  inputType?: "text" | "number" | "date";
  align?: "left" | "right" | "center";
  placeholder?: string;
  textClassName?: string;
  onDraftChange: (nextValue: string) => void;
  onLivePreview?: (nextValue: string | null) => void;
  onFlushNow: () => void;
  onEditingChange?: (editing: boolean) => void;
};

function InlineEditableCell({
  value,
  displayValue,
  editable,
  isDirty = false,
  inputType = "text",
  align = "left",
  placeholder = "—",
  textClassName = "",
  onDraftChange,
  onLivePreview,
  onFlushNow,
  onEditingChange,
}: InlineEditableCellProps) {
  const [editing, setEditing] = useState(false);
  const [draftValue, setDraftValue] = useState(value);
  const skipBlurRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const alignClass =
    align === "right"
      ? "text-right"
      : align === "center"
        ? "text-center"
        : "text-left";

  if (!editable) {
    return (
      <span className={`block ${alignClass} ${textClassName}`}>
        {displayValue || placeholder}
      </span>
    );
  }

  function startEditing() {
    skipBlurRef.current = false;
    setDraftValue(
      inputType === "number" ? formatJsNumberForEdit(value) : value,
    );
    setEditing(true);
    onEditingChange?.(true);
  }

  function finishEditing(commit: boolean, flushImmediately = false) {
    setEditing(false);
    onLivePreview?.(null);
    const normalizedNext =
      inputType === "number" ? parseNumberInputVi(draftValue) : draftValue;
    const hasChanged =
      inputType === "number"
        ? normalizedNext !== value &&
          (normalizedNext === "" ||
            value === "" ||
            Number(normalizedNext) !== Number(value))
        : normalizedNext !== value;

    if (commit && hasChanged) {
      onDraftChange(normalizedNext);
    } else if (!commit) {
      setDraftValue(
        inputType === "number" ? formatJsNumberForEdit(value) : value,
      );
    }
    onEditingChange?.(false);
    if (commit && flushImmediately) {
      onFlushNow();
    }
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        type={inputType === "number" ? "text" : inputType}
        inputMode={inputType === "number" ? "decimal" : undefined}
        autoFocus
        value={draftValue}
        onChange={(e) => {
          if (inputType !== "number") {
            const nextVal = e.target.value;
            setDraftValue(nextVal);
            onLivePreview?.(nextVal);
            return;
          }
          const rawVal = e.target.value;
          const cursorPos = e.target.selectionStart ?? rawVal.length;
          const tokensBeforeCursor = rawVal
            .slice(0, cursorPos)
            .replace(/\./g, "")
            .replace(/[^\d,]/g, "").length;
          const formatted = formatNumberInputVi(rawVal);
          setDraftValue(formatted);
          onLivePreview?.(parseNumberInputVi(formatted));
          requestAnimationFrame(() => {
            const input = inputRef.current;
            if (!input) return;
            let seen = 0;
            let nextPos = formatted.length;
            for (let i = 0; i < formatted.length; i++) {
              if (formatted[i] !== ".") seen++;
              if (seen >= tokensBeforeCursor) {
                nextPos = i + 1;
                break;
              }
            }
            if (tokensBeforeCursor === 0) nextPos = 0;
            input.setSelectionRange(nextPos, nextPos);
          });
        }}
        onBlur={() => {
          if (skipBlurRef.current) {
            skipBlurRef.current = false;
            return;
          }
          finishEditing(true, false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            skipBlurRef.current = true;
            finishEditing(true, true);
          } else if (e.key === "Escape") {
            e.preventDefault();
            skipBlurRef.current = true;
            finishEditing(false, false);
          }
        }}
        className={`w-full min-w-[4.5rem] rounded border border-emerald-600 bg-white px-1.5 py-1 text-xs tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 dark:bg-slate-950 dark:text-white ${alignClass}`}
      />
    );
  }

  return (
    <button
      type="button"
      onClick={startEditing}
      title="Nhấn để sửa (tự động lưu khi rời dòng hoặc nhấn Enter)"
      className={`w-full rounded px-1.5 py-1 transition-colors hover:bg-emerald-50/80 dark:hover:bg-emerald-950/40 ${
        isDirty
          ? "bg-amber-50/90 ring-1 ring-amber-400/70 dark:bg-amber-950/30"
          : ""
      } ${alignClass} ${textClassName}`}
    >
      {displayValue ? (
        displayValue
      ) : (
        <span className="text-slate-400 dark:text-slate-500">{placeholder}</span>
      )}
    </button>
  );
}

type S2dLedgerTableProps = {
  data: InventoryLedgerResponse;
  canEdit: boolean;
  busy?: boolean;
  getLatestCheckpoint: (txId: string) => InventorySaveCheckpoint | null;
  onAutoSaveRow: (
    row: InventoryLedgerRow,
    patch: Partial<InventoryRowSnapshot>,
  ) => Promise<void>;
  onRollbackRow: (row: InventoryLedgerRow) => Promise<void>;
};

const AUTO_SAVE_DELAY_MS = 800;

export function S2dLedgerTable({
  data,
  canEdit,
  busy = false,
  getLatestCheckpoint,
  onAutoSaveRow,
  onRollbackRow,
}: S2dLedgerTableProps) {
  const ledger = data.ledger;
  const selectedItem = useMemo(
    () => data.items.find((item) => item.id === ledger?.itemId) ?? null,
    [data.items, ledger?.itemId],
  );
  const [showVoided, setShowVoided] = useState(false);
  const [drafts, setDrafts] = useState<
    Record<string, Partial<InventoryRowSnapshot>>
  >({});
  const [livePreviews, setLivePreviews] = useState<
    Record<string, Partial<InventoryRowSnapshot>>
  >({});
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;

  const timersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const activeEditCountRef = useRef<Record<string, number>>({});
  const [saveStatus, setSaveStatus] = useState<{
    state: "idle" | "pending" | "saving" | "saved" | "error";
    lastSavedAt?: string;
  }>({ state: "idle" });

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      Object.values(timers).forEach(clearTimeout);
    };
  }, []);

  const clearRowDraft = useCallback((txId: string) => {
    const timer = timersRef.current[txId];
    if (timer) {
      clearTimeout(timer);
      delete timersRef.current[txId];
    }
    setDrafts((prev) => {
      if (!prev[txId]) return prev;
      const next = { ...prev };
      delete next[txId];
      if (Object.keys(next).length === 0) {
        setSaveStatus((curr) =>
          curr.state === "pending" ? { ...curr, state: "idle" } : curr,
        );
      }
      return next;
    });
  }, []);

  const flushRowSave = useCallback(
    async (row: InventoryLedgerRow) => {
      const timer = timersRef.current[row.id];
      if (timer) {
        clearTimeout(timer);
        delete timersRef.current[row.id];
      }
      const patch = draftsRef.current[row.id];
      if (!patch || Object.keys(patch).length === 0) return;

      setSaveStatus({ state: "saving" });
      try {
        await onAutoSaveRow(row, patch);
        setDrafts((prev) => {
          const next = { ...prev };
          delete next[row.id];
          return next;
        });
        setSaveStatus({
          state: "saved",
          lastSavedAt: fmtTimeVi(new Date().toISOString()),
        });
      } catch {
        setDrafts((prev) => {
          const next = { ...prev };
          delete next[row.id];
          return next;
        });
        setSaveStatus({ state: "error" });
      }
    },
    [onAutoSaveRow],
  );

  const scheduleRowDraft = useCallback(
    (row: InventoryLedgerRow, patch: Partial<InventoryRowSnapshot>) => {
      setDrafts((prev) => {
        const nextRowDraft = { ...(prev[row.id] ?? {}), ...patch };
        const next = { ...prev, [row.id]: nextRowDraft };
        draftsRef.current = next;
        return next;
      });
      setSaveStatus((prev) => ({ ...prev, state: "pending" }));

      const existingTimer = timersRef.current[row.id];
      if (existingTimer) clearTimeout(existingTimer);
      if ((activeEditCountRef.current[row.id] ?? 0) === 0) {
        timersRef.current[row.id] = setTimeout(() => {
          void flushRowSave(row);
        }, AUTO_SAVE_DELAY_MS);
      }
    },
    [flushRowSave],
  );

  const handleRowEditingChange = useCallback(
    (row: InventoryLedgerRow, isEditing: boolean) => {
      const current = activeEditCountRef.current[row.id] ?? 0;
      const next = isEditing ? current + 1 : Math.max(0, current - 1);
      activeEditCountRef.current[row.id] = next;

      const existingTimer = timersRef.current[row.id];
      if (existingTimer) {
        clearTimeout(existingTimer);
        delete timersRef.current[row.id];
      }

      if (next === 0) {
        const patch = draftsRef.current[row.id];
        if (patch && Object.keys(patch).length > 0) {
          timersRef.current[row.id] = setTimeout(() => {
            void flushRowSave(row);
          }, AUTO_SAVE_DELAY_MS);
        }
      }
    },
    [flushRowSave],
  );

  const visibleRows = useMemo(() => {
    if (!ledger) return [];
    return showVoided
      ? ledger.rows
      : ledger.rows.filter((r) => !r.voidedAt);
  }, [ledger, showVoided]);

  const updateLivePreview = useCallback(
    (rowId: string, patch: Partial<InventoryRowSnapshot> | null) => {
      setLivePreviews((prev) => {
        if (!patch) {
          if (!prev[rowId]) return prev;
          const next = { ...prev };
          delete next[rowId];
          return next;
        }
        return { ...prev, [rowId]: { ...(prev[rowId] ?? {}), ...patch } };
      });
    },
    [],
  );

  const realtimeMetrics = useMemo(() => {
    if (!ledger) {
      return {
        rowBalances: {} as Record<string, { balanceQty: number; balanceAmount: number }>,
        periodImportQty: 0,
        periodImportAmount: 0,
        periodExportQty: 0,
        periodExportAmount: 0,
        closingQty: 0,
        closingAmount: 0,
      };
    }

    let cumQtyDelta = 0;
    let cumAmountDelta = 0;
    let importQtyDelta = 0;
    let importAmountDelta = 0;
    let exportQtyDelta = 0;
    let exportAmountDelta = 0;
    const rowBalances: Record<string, { balanceQty: number; balanceAmount: number }> = {};

    for (const r of ledger.rows) {
      if (r.voidedAt) {
        rowBalances[r.id] = {
          balanceQty: r.balanceQty + cumQtyDelta,
          balanceAmount: r.balanceAmount + cumAmountDelta,
        };
        continue;
      }

      const draft = drafts[r.id];
      const preview = livePreviews[r.id];
      if (draft || preview) {
        const origIsImport = r.type === "IMPORT";
        const origImportQty = origIsImport ? (r.importQty ?? 0) : 0;
        const origImportAmt = origIsImport ? (r.importAmount ?? 0) : 0;
        const origExportQty = !origIsImport ? (r.exportQty ?? 0) : 0;
        const origExportAmt = !origIsImport ? (r.exportAmount ?? 0) : 0;

        const effType = preview?.type ?? draft?.type ?? r.type;
        const effIsImport = effType === "IMPORT";
        const effQty =
          preview?.quantity ??
          draft?.quantity ??
          (effIsImport ? (r.importQty ?? 0) : (r.exportQty ?? 0));
        const effPrice =
          effType === "EXPORT_FREE"
            ? 0
            : (preview?.unitPrice ??
              draft?.unitPrice ??
              (effIsImport ? (r.importUnitPrice ?? 0) : (r.exportUnitPrice ?? 0)));
        const effAmt = Math.round(effQty * effPrice);

        const newImportQty = effIsImport ? effQty : 0;
        const newImportAmt = effIsImport ? effAmt : 0;
        const newExportQty = !effIsImport ? effQty : 0;
        const newExportAmt = !effIsImport ? effAmt : 0;

        const dImpQty = newImportQty - origImportQty;
        const dImpAmt = newImportAmt - origImportAmt;
        const dExpQty = newExportQty - origExportQty;
        const dExpAmt = newExportAmt - origExportAmt;

        importQtyDelta += dImpQty;
        importAmountDelta += dImpAmt;
        exportQtyDelta += dExpQty;
        exportAmountDelta += dExpAmt;
        cumQtyDelta += dImpQty - dExpQty;
        cumAmountDelta += dImpAmt - dExpAmt;
      }

      rowBalances[r.id] = {
        balanceQty: r.balanceQty + cumQtyDelta,
        balanceAmount: r.balanceAmount + cumAmountDelta,
      };
    }

    return {
      rowBalances,
      periodImportQty: ledger.periodImportQty + importQtyDelta,
      periodImportAmount: ledger.periodImportAmount + importAmountDelta,
      periodExportQty: ledger.periodExportQty + exportQtyDelta,
      periodExportAmount: ledger.periodExportAmount + exportAmountDelta,
      closingQty: ledger.closingQty + cumQtyDelta,
      closingAmount: ledger.closingAmount + cumAmountDelta,
    };
  }, [ledger, drafts, livePreviews]);

  const canEditRow = useCallback(
    (row: InventoryLedgerRow) => canEdit && !row.voidedAt,
    [canEdit],
  );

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
        cell: ({ row }) => {
          const draft = drafts[row.original.id];
          const val = draft?.recordDate ?? row.original.recordDate;
          return (
            <InlineEditableCell
              value={val}
              displayValue={fmtDateVi(val)}
              editable={canEditRow(row.original)}
              isDirty={draft?.recordDate !== undefined}
              inputType="date"
              textClassName="whitespace-nowrap tabular-nums text-slate-800 dark:text-slate-200"
              onDraftChange={(next) =>
                scheduleRowDraft(row.original, { recordDate: next })
              }
              onFlushNow={() => {
                void flushRowSave(row.original);
              }}
              onEditingChange={(editing) =>
                handleRowEditingChange(row.original, editing)
              }
            />
          );
        },
      },
      {
        id: "voucherGroup",
        header: "Chứng từ",
        columns: [
          {
            id: "importVoucherNo",
            header: "SH Nhập",
            cell: ({ row }) => {
              const draft = drafts[row.original.id];
              const val =
                draft?.voucherNo !== undefined
                  ? (draft.voucherNo ?? "")
                  : (row.original.importVoucherNo ?? "");
              return (
                <InlineEditableCell
                  value={val}
                  displayValue={val}
                  editable={
                    canEditRow(row.original) && row.original.type === "IMPORT"
                  }
                  isDirty={
                    row.original.type === "IMPORT" &&
                    draft?.voucherNo !== undefined
                  }
                  placeholder=""
                  textClassName="whitespace-nowrap text-slate-700 dark:text-slate-300"
                  onDraftChange={(next) =>
                    scheduleRowDraft(row.original, { voucherNo: next || null })
                  }
                  onFlushNow={() => {
                    void flushRowSave(row.original);
                  }}
                  onEditingChange={(editing) =>
                    handleRowEditingChange(row.original, editing)
                  }
                />
              );
            },
          },
          {
            id: "exportVoucherNo",
            header: "SH Xuất",
            cell: ({ row }) => {
              const draft = drafts[row.original.id];
              const val =
                draft?.voucherNo !== undefined
                  ? (draft.voucherNo ?? "")
                  : (row.original.exportVoucherNo ?? "");
              return (
                <InlineEditableCell
                  value={val}
                  displayValue={val}
                  editable={
                    canEditRow(row.original) && row.original.type !== "IMPORT"
                  }
                  isDirty={
                    row.original.type !== "IMPORT" &&
                    draft?.voucherNo !== undefined
                  }
                  placeholder=""
                  textClassName="whitespace-nowrap text-slate-700 dark:text-slate-300"
                  onDraftChange={(next) =>
                    scheduleRowDraft(row.original, { voucherNo: next || null })
                  }
                  onFlushNow={() => {
                    void flushRowSave(row.original);
                  }}
                  onEditingChange={(editing) =>
                    handleRowEditingChange(row.original, editing)
                  }
                />
              );
            },
          },
          {
            id: "voucherDate",
            header: "Ngày CT",
            cell: ({ row }) => {
              const draft = drafts[row.original.id];
              const val =
                draft?.voucherDate !== undefined
                  ? (draft.voucherDate ?? "")
                  : (row.original.voucherDate ?? "");
              return (
                <InlineEditableCell
                  value={val}
                  displayValue={val ? fmtDateVi(val) : ""}
                  editable={canEditRow(row.original)}
                  isDirty={draft?.voucherDate !== undefined}
                  inputType="date"
                  placeholder=""
                  textClassName="whitespace-nowrap tabular-nums text-slate-700 dark:text-slate-300"
                  onDraftChange={(next) =>
                    scheduleRowDraft(row.original, { voucherDate: next || null })
                  }
                  onFlushNow={() => {
                    void flushRowSave(row.original);
                  }}
                  onEditingChange={(editing) =>
                    handleRowEditingChange(row.original, editing)
                  }
                />
              );
            },
          },
        ],
      },
      {
        id: "description",
        header: "Diễn giải",
        cell: ({ row }) => {
          const draft = drafts[row.original.id];
          const val = draft?.description ?? row.original.description;
          return (
            <div className="min-w-48">
              <InlineEditableCell
                value={val}
                displayValue={val}
                editable={canEditRow(row.original)}
                isDirty={draft?.description !== undefined}
                textClassName={
                  row.original.voidedAt
                    ? "line-through text-slate-400"
                    : "font-medium text-slate-900 dark:text-white"
                }
                onDraftChange={(next) =>
                  scheduleRowDraft(row.original, { description: next })
                }
                onFlushNow={() => {
                  void flushRowSave(row.original);
                }}
                onEditingChange={(editing) =>
                  handleRowEditingChange(row.original, editing)
                }
              />
              {row.original.voidReason && (
                <p className="px-1.5 text-xs text-rose-600 dark:text-rose-400">
                  Lý do hủy: {row.original.voidReason}
                </p>
              )}
            </div>
          );
        },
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
            cell: ({ row }) => {
              const draft = drafts[row.original.id];
              const preview = livePreviews[row.original.id];
              const effectiveType =
                preview?.type ?? draft?.type ?? row.original.type;
              const isImport = effectiveType === "IMPORT";
              const qty = isImport
                ? (preview?.quantity ??
                  draft?.quantity ??
                  row.original.importQty ??
                  0)
                : 0;
              return (
                <InlineEditableCell
                  value={String(qty)}
                  displayValue={fmtNum(qty)}
                  editable={canEditRow(row.original)}
                  isDirty={
                    isImport &&
                    (draft?.quantity !== undefined || draft?.type !== undefined)
                  }
                  inputType="number"
                  align="right"
                  placeholder="0"
                  textClassName={
                    qty > 0
                      ? "font-semibold tabular-nums text-emerald-800 dark:text-emerald-400"
                      : "tabular-nums text-slate-400 dark:text-slate-500"
                  }
                  onLivePreview={(next) => {
                    if (next === null) {
                      updateLivePreview(row.original.id, null);
                      return;
                    }
                    const num = next === "" ? 0 : Number(next) || 0;
                    if (!isImport && num > 0) {
                      updateLivePreview(row.original.id, {
                        type: "IMPORT",
                        quantity: num,
                        unitPrice:
                          draft?.unitPrice ??
                          selectedItem?.defaultImportPrice ??
                          0,
                      });
                    } else if (isImport) {
                      updateLivePreview(row.original.id, { quantity: num });
                    }
                  }}
                  onDraftChange={(next) => {
                    const num = next === "" ? 0 : Number(next) || 0;
                    if (!isImport && num > 0) {
                      scheduleRowDraft(row.original, {
                        type: "IMPORT",
                        quantity: num,
                        unitPrice:
                          draft?.unitPrice ??
                          selectedItem?.defaultImportPrice ??
                          0,
                      });
                    } else if (isImport) {
                      scheduleRowDraft(row.original, { quantity: num });
                    }
                  }}
                  onFlushNow={() => {
                    void flushRowSave(row.original);
                  }}
                  onEditingChange={(editing) =>
                    handleRowEditingChange(row.original, editing)
                  }
                />
              );
            },
          },
          {
            id: "importUnitPrice",
            header: "Đơn giá",
            cell: ({ row }) => {
              const draft = drafts[row.original.id];
              const preview = livePreviews[row.original.id];
              const effectiveType =
                preview?.type ?? draft?.type ?? row.original.type;
              const isImport = effectiveType === "IMPORT";
              const price = isImport
                ? (preview?.unitPrice ??
                  draft?.unitPrice ??
                  row.original.importUnitPrice ??
                  0)
                : null;
              return (
                <InlineEditableCell
                  value={price !== null ? String(price) : ""}
                  displayValue={fmtVnd(price)}
                  editable={canEditRow(row.original) && isImport}
                  isDirty={isImport && draft?.unitPrice !== undefined}
                  inputType="number"
                  align="right"
                  placeholder=""
                  textClassName="tabular-nums text-slate-700 dark:text-slate-300"
                  onLivePreview={(next) => {
                    if (next === null) {
                      updateLivePreview(row.original.id, null);
                      return;
                    }
                    updateLivePreview(row.original.id, {
                      unitPrice: next === "" ? 0 : Number(next) || 0,
                    });
                  }}
                  onDraftChange={(next) =>
                    scheduleRowDraft(row.original, {
                      unitPrice: next === "" ? 0 : Number(next) || 0,
                    })
                  }
                  onFlushNow={() => {
                    void flushRowSave(row.original);
                  }}
                  onEditingChange={(editing) =>
                    handleRowEditingChange(row.original, editing)
                  }
                />
              );
            },
          },
          {
            id: "importAmount",
            header: "Thành tiền",
            cell: ({ row }) => {
              const draft = drafts[row.original.id];
              const preview = livePreviews[row.original.id];
              const effectiveType =
                preview?.type ?? draft?.type ?? row.original.type;
              const isImport = effectiveType === "IMPORT";
              const hasEdit =
                preview?.quantity !== undefined ||
                preview?.unitPrice !== undefined ||
                preview?.type !== undefined ||
                draft?.quantity !== undefined ||
                draft?.unitPrice !== undefined ||
                draft?.type !== undefined;
              const amount = isImport
                ? hasEdit
                  ? (preview?.quantity ??
                      draft?.quantity ??
                      row.original.importQty ??
                      0) *
                    (preview?.unitPrice ??
                      draft?.unitPrice ??
                      row.original.importUnitPrice ??
                      0)
                  : row.original.importAmount
                : null;
              return (
                <span className="block text-right font-semibold tabular-nums text-emerald-800 dark:text-emerald-400">
                  {fmtVnd(amount)}
                </span>
              );
            },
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
            cell: ({ row }) => {
              const draft = drafts[row.original.id];
              const preview = livePreviews[row.original.id];
              const effectiveType =
                preview?.type ?? draft?.type ?? row.original.type;
              const isExport = effectiveType !== "IMPORT";
              const qty = isExport
                ? (preview?.quantity ??
                  draft?.quantity ??
                  row.original.exportQty ??
                  0)
                : 0;
              return (
                <InlineEditableCell
                  value={String(qty)}
                  displayValue={fmtNum(qty)}
                  editable={canEditRow(row.original)}
                  isDirty={
                    isExport &&
                    (draft?.quantity !== undefined || draft?.type !== undefined)
                  }
                  inputType="number"
                  align="right"
                  placeholder="0"
                  textClassName={
                    qty > 0
                      ? "font-semibold tabular-nums text-amber-800 dark:text-amber-400"
                      : "tabular-nums text-slate-400 dark:text-slate-500"
                  }
                  onLivePreview={(next) => {
                    if (next === null) {
                      updateLivePreview(row.original.id, null);
                      return;
                    }
                    const num = next === "" ? 0 : Number(next) || 0;
                    if (!isExport && num > 0) {
                      updateLivePreview(row.original.id, {
                        type: "EXPORT_SALE",
                        quantity: num,
                        unitPrice:
                          draft?.unitPrice ??
                          selectedItem?.defaultExportPrice ??
                          0,
                      });
                    } else if (isExport) {
                      updateLivePreview(row.original.id, { quantity: num });
                    }
                  }}
                  onDraftChange={(next) => {
                    const num = next === "" ? 0 : Number(next) || 0;
                    if (!isExport && num > 0) {
                      scheduleRowDraft(row.original, {
                        type: "EXPORT_SALE",
                        quantity: num,
                        unitPrice:
                          draft?.unitPrice ??
                          selectedItem?.defaultExportPrice ??
                          0,
                      });
                    } else if (isExport) {
                      scheduleRowDraft(row.original, { quantity: num });
                    }
                  }}
                  onFlushNow={() => {
                    void flushRowSave(row.original);
                  }}
                  onEditingChange={(editing) =>
                    handleRowEditingChange(row.original, editing)
                  }
                />
              );
            },
          },
          {
            id: "exportUnitPrice",
            header: "Đơn giá",
            cell: ({ row }) => {
              const draft = drafts[row.original.id];
              const preview = livePreviews[row.original.id];
              const effectiveType =
                preview?.type ?? draft?.type ?? row.original.type;
              const isExport = effectiveType !== "IMPORT";
              const price = isExport
                ? (preview?.unitPrice ??
                  draft?.unitPrice ??
                  row.original.exportUnitPrice ??
                  0)
                : null;
              return (
                <InlineEditableCell
                  value={price !== null ? String(price) : ""}
                  displayValue={fmtVnd(price)}
                  editable={
                    canEditRow(row.original) &&
                    isExport &&
                    effectiveType !== "EXPORT_FREE"
                  }
                  isDirty={isExport && draft?.unitPrice !== undefined}
                  inputType="number"
                  align="right"
                  placeholder=""
                  textClassName="tabular-nums text-slate-700 dark:text-slate-300"
                  onLivePreview={(next) => {
                    if (next === null) {
                      updateLivePreview(row.original.id, null);
                      return;
                    }
                    updateLivePreview(row.original.id, {
                      unitPrice: next === "" ? 0 : Number(next) || 0,
                    });
                  }}
                  onDraftChange={(next) =>
                    scheduleRowDraft(row.original, {
                      unitPrice: next === "" ? 0 : Number(next) || 0,
                    })
                  }
                  onFlushNow={() => {
                    void flushRowSave(row.original);
                  }}
                  onEditingChange={(editing) =>
                    handleRowEditingChange(row.original, editing)
                  }
                />
              );
            },
          },
          {
            id: "exportAmount",
            header: "Thành tiền",
            cell: ({ row }) => {
              const draft = drafts[row.original.id];
              const preview = livePreviews[row.original.id];
              const effectiveType =
                preview?.type ?? draft?.type ?? row.original.type;
              const isExport = effectiveType !== "IMPORT";
              const hasEdit =
                preview?.quantity !== undefined ||
                preview?.unitPrice !== undefined ||
                preview?.type !== undefined ||
                draft?.quantity !== undefined ||
                draft?.unitPrice !== undefined ||
                draft?.type !== undefined;
              const amount = isExport
                ? hasEdit
                  ? effectiveType === "EXPORT_FREE"
                    ? 0
                    : (preview?.quantity ??
                        draft?.quantity ??
                        row.original.exportQty ??
                        0) *
                      (preview?.unitPrice ??
                        draft?.unitPrice ??
                        row.original.exportUnitPrice ??
                        0)
                  : row.original.exportAmount
                : null;
              return (
                <span className="block text-right font-semibold tabular-nums text-amber-800 dark:text-amber-400">
                  {fmtVnd(amount)}
                </span>
              );
            },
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
            cell: ({ row }) => {
              const bal =
                realtimeMetrics.rowBalances[row.original.id]?.balanceQty ??
                row.original.balanceQty;
              return (
                <span
                  className={`block text-right font-bold tabular-nums ${
                    bal < 0
                      ? "text-rose-700 dark:text-rose-400"
                      : "text-slate-900 dark:text-white"
                  }`}
                >
                  {fmtNum(bal)}
                </span>
              );
            },
          },
          {
            id: "balanceAmount",
            header: "Thành tiền",
            cell: ({ row }) => {
              const balAmt =
                realtimeMetrics.rowBalances[row.original.id]?.balanceAmount ??
                row.original.balanceAmount;
              return (
                <span className="block text-right font-bold tabular-nums text-slate-900 dark:text-white">
                  {fmtVnd(balAmt)}
                </span>
              );
            },
          },
        ],
      },
      ...(canEdit
        ? [
            {
              id: "actions",
              header: "Thao tác",
              cell: ({ row }: { row: { original: InventoryLedgerRow } }) => {
                const isVoided = Boolean(row.original.voidedAt);
                const hasUnsavedDraft = Boolean(drafts[row.original.id]);
                const latestCheckpoint = getLatestCheckpoint(row.original.id);
                const title = isVoided
                  ? "Khôi phục bút toán đã hủy"
                  : hasUnsavedDraft
                    ? "Hủy các thay đổi chưa lưu của dòng này"
                    : latestCheckpoint
                      ? `Hoàn tác về trước đợt lưu ${fmtTimeVi(latestCheckpoint.savedAt)}`
                      : "Hoàn tác (hủy) bút toán này";

                return (
                  <div className="flex items-center justify-end">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (hasUnsavedDraft) {
                          clearRowDraft(row.original.id);
                          return;
                        }
                        void onRollbackRow(row.original);
                      }}
                      title={title}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition-colors disabled:opacity-50 ${
                        isVoided
                          ? "text-emerald-800 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950"
                          : hasUnsavedDraft || latestCheckpoint
                            ? "text-amber-800 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-950"
                            : "text-rose-700 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950"
                      }`}
                    >
                      <VsIcon name="undo" className="text-sm" />
                      <span>Hoàn tác</span>
                    </button>
                  </div>
                );
              },
            } satisfies ColumnDef<InventoryLedgerRow>,
          ]
        : []),
    ],
    [
      busy,
      canEdit,
      canEditRow,
      clearRowDraft,
      drafts,
      flushRowSave,
      getLatestCheckpoint,
      onRollbackRow,
      scheduleRowDraft,
      selectedItem?.defaultExportPrice,
      selectedItem?.defaultImportPrice,
    ],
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

        <div className="flex flex-wrap items-center gap-3">
          {saveStatus.state === "pending" && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900 whitespace-nowrap dark:bg-amber-950 dark:text-amber-300">
              <VsIcon name="edit_note" className="text-sm" />
              <span>Chờ tự động lưu...</span>
            </span>
          )}
          {saveStatus.state === "saving" && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700 whitespace-nowrap dark:bg-slate-800 dark:text-slate-300">
              <VsIcon name="sync" className="text-sm" />
              <span>Đang tự động lưu...</span>
            </span>
          )}
          {saveStatus.state === "saved" && saveStatus.lastSavedAt && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-900 whitespace-nowrap dark:bg-emerald-950 dark:text-emerald-300">
              <VsIcon name="cloud_done" className="text-sm" />
              <span>Đã tự động lưu lúc {saveStatus.lastSavedAt}</span>
            </span>
          )}
          {saveStatus.state === "error" && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-100 px-3 py-1 text-xs font-semibold text-rose-800 whitespace-nowrap dark:bg-rose-950 dark:text-rose-300">
              <VsIcon name="error_outline" className="text-sm" />
              <span>Chưa thể tự động lưu</span>
            </span>
          )}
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
                {fmtVnd(ledger.openingAmount)}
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
                {fmtNum(realtimeMetrics.periodImportQty)}
              </td>
              <td className="border border-slate-200 px-2.5 py-2.5 dark:border-slate-700" />
              <td className="border border-slate-200 px-2.5 py-2.5 text-right tabular-nums text-emerald-800 dark:border-slate-700 dark:text-emerald-400">
                {fmtVnd(realtimeMetrics.periodImportAmount)}
              </td>
              <td className="border border-slate-200 px-2.5 py-2.5 text-right tabular-nums text-amber-800 dark:border-slate-700 dark:text-amber-400">
                {fmtNum(realtimeMetrics.periodExportQty)}
              </td>
              <td className="border border-slate-200 px-2.5 py-2.5 dark:border-slate-700" />
              <td className="border border-slate-200 px-2.5 py-2.5 text-right tabular-nums text-amber-800 dark:border-slate-700 dark:text-amber-400">
                {fmtVnd(realtimeMetrics.periodExportAmount)}
              </td>
              <td className="border border-slate-200 px-2.5 py-2.5 text-right tabular-nums text-slate-900 dark:border-slate-700 dark:text-white">
                {fmtNum(realtimeMetrics.closingQty)}
              </td>
              <td className="border border-slate-200 px-2.5 py-2.5 text-right tabular-nums text-slate-900 dark:border-slate-700 dark:text-white">
                {fmtVnd(realtimeMetrics.closingAmount)}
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
                    {fmtVnd(item.closingAmount)}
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
