"use client";

import { useState, type FormEvent } from "react";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { showErrorAlert, showSuccessAlert } from "@/libs/swal";
import type {
  CreateInventoryBatchInput,
  InventoryItemSummary,
  InventoryLedgerRow,
  InventoryTransactionType,
  UpdateInventoryTransactionInput,
} from "../types/inventory-ledger-contract";

const TX_TYPE_OPTIONS: ReadonlyArray<{
  value: InventoryTransactionType;
  label: string;
}> = [
  { value: "EXPORT_SALE", label: "Xuất bán (Minibar / Khách lẻ)" },
  { value: "EXPORT_FREE", label: "Xuất miễn phí / Nội bộ" },
  { value: "IMPORT", label: "Nhập kho từ đại lý" },
  { value: "ADJUSTMENT", label: "Điều chỉnh kiểm kê" },
];

const inputClass =
  "w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white";

type LineDraft = {
  itemId: string;
  type: InventoryTransactionType;
  quantity: string;
  unitPrice: string;
  description: string;
  notes: string;
};

type InventoryTxDialogProps = {
  open: boolean;
  onClose: () => void;
  defaultType: InventoryTransactionType;
  defaultItemId?: string | null;
  today: string;
  items: InventoryItemSummary[];
  rooms: Array<{ id: string; number: string }>;
  editingRow?: InventoryLedgerRow | null;
  busy: boolean;
  onCreateBatch: (body: CreateInventoryBatchInput) => Promise<unknown>;
  onUpdateTx: (txId: string, body: UpdateInventoryTransactionInput) => Promise<unknown>;
};

function buildDefaultDescription(
  type: InventoryTransactionType,
  itemName: string,
  roomNumber?: string,
): string {
  const roomSuffix = roomNumber ? ` P.${roomNumber}` : "";
  if (type === "IMPORT") return `Nhập kho ${itemName} từ đại lý`;
  if (type === "EXPORT_FREE") return `Xuất ${itemName} Free${roomSuffix}`;
  if (type === "ADJUSTMENT") return `Điều chỉnh kiểm kê ${itemName}`;
  return `Xuất ${itemName}${roomSuffix}`;
}

export function InventoryTxDialog({
  open,
  onClose,
  defaultType,
  defaultItemId,
  today,
  items,
  rooms,
  editingRow,
  busy,
  onCreateBatch,
  onUpdateTx,
}: InventoryTxDialogProps) {
  const initialItem =
    items.find((i) => i.id === (editingRow?.itemId ?? defaultItemId)) ?? items[0];

  const [recordDate, setRecordDate] = useState(
    editingRow?.recordDate ?? today,
  );
  const [voucherNo, setVoucherNo] = useState(
    editingRow?.importVoucherNo ?? editingRow?.exportVoucherNo ?? "",
  );
  const [voucherDate, setVoucherDate] = useState(
    editingRow?.voucherDate ?? today,
  );
  const [roomId, setRoomId] = useState(editingRow?.roomId ?? "");

  const [lines, setLines] = useState<LineDraft[]>(() => {
    if (editingRow) {
      return [
        {
          itemId: editingRow.itemId,
          type: editingRow.type,
          quantity: String(
            editingRow.importQty ?? editingRow.exportQty ?? 1,
          ),
          unitPrice: String(
            editingRow.importUnitPrice ?? editingRow.exportUnitPrice ?? 0,
          ),
          description: editingRow.description,
          notes: editingRow.notes ?? "",
        },
      ];
    }
    const price =
      defaultType === "IMPORT"
        ? (initialItem?.defaultImportPrice ?? 0)
        : defaultType === "EXPORT_SALE"
          ? (initialItem?.defaultExportPrice ?? 0)
          : 0;
    return [
      {
        itemId: initialItem?.id ?? "",
        type: defaultType,
        quantity: "1",
        unitPrice: String(price),
        description: initialItem
          ? buildDefaultDescription(defaultType, initialItem.name)
          : "",
        notes: "",
      },
    ];
  });

  if (!open) return null;

  const selectedRoomNumber = rooms.find((r) => r.id === roomId)?.number;

  function updateLine(index: number, patch: Partial<LineDraft>) {
    setLines((prev) =>
      prev.map((line, idx) => {
        if (idx !== index) return line;
        const next = { ...line, ...patch };
        if (patch.itemId !== undefined || patch.type !== undefined) {
          const item = items.find((i) => i.id === next.itemId);
          if (item) {
            if (patch.type === "IMPORT" || (patch.itemId && next.type === "IMPORT")) {
              next.unitPrice = String(item.defaultImportPrice);
            } else if (
              patch.type === "EXPORT_SALE" ||
              (patch.itemId && next.type === "EXPORT_SALE")
            ) {
              next.unitPrice = String(item.defaultExportPrice);
            } else if (next.type === "EXPORT_FREE") {
              next.unitPrice = "0";
            }
            next.description = buildDefaultDescription(
              next.type,
              item.name,
              selectedRoomNumber,
            );
          }
        }
        return next;
      }),
    );
  }

  function handleRoomChange(nextRoomId: string) {
    setRoomId(nextRoomId);
    const roomNum = rooms.find((r) => r.id === nextRoomId)?.number;
    if (!editingRow) {
      setLines((prev) =>
        prev.map((line) => {
          const item = items.find((i) => i.id === line.itemId);
          if (!item) return line;
          return {
            ...line,
            description: buildDefaultDescription(line.type, item.name, roomNum),
          };
        }),
      );
    }
  }

  function addLine() {
    const first = items[0];
    if (!first) return;
    const price =
      defaultType === "IMPORT"
        ? first.defaultImportPrice
        : defaultType === "EXPORT_SALE"
          ? first.defaultExportPrice
          : 0;
    setLines((prev) => [
      ...prev,
      {
        itemId: first.id,
        type: defaultType,
        quantity: "1",
        unitPrice: String(price),
        description: buildDefaultDescription(
          defaultType,
          first.name,
          selectedRoomNumber,
        ),
        notes: "",
      },
    ]);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (lines.some((l) => !l.itemId || !(Number(l.quantity) > 0) || !l.description.trim())) {
      await showErrorAlert(
        "Dữ liệu chưa hợp lệ",
        "Vui lòng chọn mặt hàng, nhập số lượng > 0 và diễn giải cho tất cả các dòng.",
      );
      return;
    }

    try {
      if (editingRow) {
        const line = lines[0]!;
        await onUpdateTx(editingRow.id, {
          type: line.type,
          recordDate,
          voucherNo: voucherNo.trim() || null,
          voucherDate: voucherDate || null,
          roomId: roomId || null,
          description: line.description.trim(),
          quantity: Number(line.quantity),
          unitPrice: line.type === "EXPORT_FREE" ? 0 : Number(line.unitPrice) || 0,
          notes: line.notes.trim() || null,
          version: editingRow.version,
        });
        await showSuccessAlert("Thành công", "Đã cập nhật bút toán kho.");
      } else {
        await onCreateBatch({
          recordDate,
          voucherNo: voucherNo.trim() || null,
          voucherDate: voucherDate || null,
          roomId: roomId || null,
          idempotencyKey:
            typeof crypto !== "undefined" && crypto.randomUUID
              ? crypto.randomUUID()
              : `inv-${Date.now()}-${Math.random().toString(36).slice(2)}`,
          lines: lines.map((l) => ({
            itemId: l.itemId,
            type: l.type,
            description: l.description.trim(),
            quantity: Number(l.quantity),
            unitPrice: l.type === "EXPORT_FREE" ? 0 : Number(l.unitPrice) || 0,
            notes: l.notes.trim() || null,
          })),
        });
        await showSuccessAlert("Đã ghi sổ", "Đã ghi nhận phát sinh vào Sổ xuất nhập kho.");
      }
      onClose();
    } catch (error) {
      await showErrorAlert(
        "Không thể ghi sổ",
        error instanceof Error ? error.message : "Vui lòng thử lại.",
      );
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="inventory-tx-dialog-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div>
            <h2
              id="inventory-tx-dialog-title"
              className="text-xl font-bold text-slate-900 text-balance dark:text-white"
            >
              {editingRow ? "Chỉnh sửa bút toán kho" : "Ghi phiếu Nhập / Xuất kho"}
            </h2>
            <p className="mt-0.5 text-sm text-slate-600 text-pretty dark:text-slate-400">
              Điền thông tin chứng từ và danh sách hàng hóa phát sinh để cập nhật sổ S2d-HKD.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
            aria-label="Đóng hộp thoại"
          >
            <VsIcon name="close" className="text-xl" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-5 overflow-y-auto p-6">
          <div className="grid gap-4 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Ngày ghi sổ
              </label>
              <input
                type="date"
                value={recordDate}
                onChange={(e) => setRecordDate(e.target.value)}
                className={inputClass}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Số hiệu chứng từ
              </label>
              <input
                value={voucherNo}
                onChange={(e) => setVoucherNo(e.target.value)}
                placeholder="VD: 01, PN-02"
                className={inputClass}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Ngày chứng từ
              </label>
              <input
                type="date"
                value={voucherDate}
                onChange={(e) => setVoucherDate(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Phòng (nếu xuất phòng)
              </label>
              <select
                value={roomId}
                onChange={(e) => handleRoomChange(e.target.value)}
                className={inputClass}
              >
                <option value="">-- Không chọn phòng --</option>
                {rooms.map((room) => (
                  <option key={room.id} value={room.id}>
                    Phòng {room.number}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 text-balance dark:text-white">
                Chi tiết hàng hóa ({lines.length} dòng)
              </h3>
              {!editingRow && (
                <button
                  type="button"
                  onClick={addLine}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-emerald-700 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-50 whitespace-nowrap dark:border-emerald-500 dark:text-emerald-300 dark:hover:bg-emerald-950"
                >
                  <VsIcon name="add" className="text-base" />
                  <span>Thêm dòng hàng</span>
                </button>
              )}
            </div>

            {lines.map((line, index) => {
              const item = items.find((i) => i.id === line.itemId);
              const total =
                line.type === "EXPORT_FREE"
                  ? 0
                  : (Number(line.quantity) || 0) * (Number(line.unitPrice) || 0);
              return (
                <div
                  key={index}
                  className="grid gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-12 dark:border-slate-800 dark:bg-slate-950/40"
                >
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Mặt hàng
                    </label>
                    <select
                      value={line.itemId}
                      onChange={(e) => updateLine(index, { itemId: e.target.value })}
                      disabled={Boolean(editingRow)}
                      className={inputClass}
                    >
                      {items.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.name} ({it.unit} · Tồn: {it.closingQty})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Loại nghiệp vụ
                    </label>
                    <select
                      value={line.type}
                      onChange={(e) =>
                        updateLine(index, {
                          type: e.target.value as InventoryTransactionType,
                        })
                      }
                      className={inputClass}
                    >
                      {TX_TYPE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Số lượng ({item?.unit ?? "—"})
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0.01"
                      value={line.quantity}
                      onChange={(e) => updateLine(index, { quantity: e.target.value })}
                      className={inputClass}
                      required
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Đơn giá
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={line.type === "EXPORT_FREE" ? "0" : line.unitPrice}
                      disabled={line.type === "EXPORT_FREE"}
                      onChange={(e) => updateLine(index, { unitPrice: e.target.value })}
                      className={inputClass}
                    />
                  </div>

                  <div className="flex flex-col justify-between sm:col-span-2">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Thành tiền
                    </span>
                    <div className="flex items-center justify-between gap-2 py-2">
                      <span className="font-bold tabular-nums text-slate-900 dark:text-white">
                        {total.toLocaleString("vi-VN")}
                      </span>
                      {!editingRow && lines.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setLines((prev) => prev.filter((_, i) => i !== index))
                          }
                          className="text-xs font-semibold text-rose-700 hover:underline whitespace-nowrap dark:text-rose-400"
                        >
                          Bỏ
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="sm:col-span-12">
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Diễn giải (cột G trên S2d-HKD)
                    </label>
                    <input
                      value={line.description}
                      onChange={(e) =>
                        updateLine(index, { description: e.target.value })
                      }
                      placeholder="VD: Xuất coca P.403 hoặc Nhập kho coca từ đại lý"
                      className={inputClass}
                      required
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-11 items-center rounded-xl border border-slate-300 bg-white px-5 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-800 px-6 py-2 text-sm font-bold text-white hover:bg-emerald-900 disabled:opacity-60 whitespace-nowrap"
            >
              <VsIcon name="check" className="text-lg" />
              <span>{editingRow ? "Lưu thay đổi" : "Ghi vào sổ kho"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
