"use client";

import { useState, type FormEvent } from "react";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { showConfirmDialog, showErrorAlert, showSuccessAlert } from "@/libs/swal";
import type {
  CreateInventoryCategoryInput,
  CreateInventoryItemInput,
  InventoryCategorySummary,
  InventoryItemSummary,
  UpdateInventoryCategoryInput,
  UpdateInventoryItemInput,
  UpsertInventoryOpeningBalanceInput,
} from "../types/inventory-ledger-contract";
import { FormattedNumberInput } from "./formatted-number-input";

const inputClass =
  "w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white";

type InventoryItemDialogProps = {
  open: boolean;
  onClose: () => void;
  categories: InventoryCategorySummary[];
  items: InventoryItemSummary[];
  periodMonth: string;
  canLockPeriod: boolean;
  busy: boolean;
  onCreateCategory: (body: CreateInventoryCategoryInput) => Promise<unknown>;
  onUpdateCategory: (
    categoryId: string,
    body: UpdateInventoryCategoryInput,
  ) => Promise<unknown>;
  onDeleteCategory: (categoryId: string) => Promise<unknown>;
  onCreateItem: (body: CreateInventoryItemInput) => Promise<unknown>;
  onUpdateItem: (itemId: string, body: UpdateInventoryItemInput) => Promise<unknown>;
  onDeleteItem: (itemId: string) => Promise<unknown>;
  onSaveOpeningBalance: (body: UpsertInventoryOpeningBalanceInput) => Promise<unknown>;
};

export function InventoryItemDialog({
  open,
  onClose,
  categories,
  items,
  periodMonth,
  canLockPeriod,
  busy,
  onCreateCategory,
  onUpdateCategory,
  onDeleteCategory,
  onCreateItem,
  onUpdateItem,
  onDeleteItem,
  onSaveOpeningBalance,
}: InventoryItemDialogProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("lon");
  const [categoryId, setCategoryId] = useState("");
  const [defaultImportPrice, setDefaultImportPrice] = useState("0");
  const [defaultExportPrice, setDefaultExportPrice] = useState("0");
  const [minStockAlert, setMinStockAlert] = useState("10");
  const [openingQty, setOpeningQty] = useState("0");
  const [openingAmount, setOpeningAmount] = useState("0");

  const [manageCategoriesOpen, setManageCategoriesOpen] = useState(false);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [categoryNameInput, setCategoryNameInput] = useState("");

  if (!open) return null;

  function resetForm() {
    setEditingId(null);
    setCode("");
    setName("");
    setUnit("lon");
    setCategoryId("");
    setDefaultImportPrice("0");
    setDefaultExportPrice("0");
    setMinStockAlert("10");
    setOpeningQty("0");
    setOpeningAmount("0");
  }

  function startEdit(item: InventoryItemSummary) {
    setEditingId(item.id);
    setCode(item.code);
    setName(item.name);
    setUnit(item.unit);
    setCategoryId(item.categoryId ?? "");
    setDefaultImportPrice(String(item.defaultImportPrice));
    setDefaultExportPrice(String(item.defaultExportPrice));
    setMinStockAlert(String(item.minStockAlert));
    setOpeningQty(String(item.openingQty));
    setOpeningAmount(String(item.openingAmount));
  }

  async function handleSaveCategory() {
    const trimmed = categoryNameInput.trim();
    if (!trimmed) {
      await showErrorAlert("Thiếu tên nhóm", "Vui lòng nhập tên nhóm hàng.");
      return;
    }
    try {
      if (editingCategoryId) {
        await onUpdateCategory(editingCategoryId, { name: trimmed });
        await showSuccessAlert("Thành công", "Đã cập nhật nhóm hàng.");
      } else {
        await onCreateCategory({ name: trimmed });
        await showSuccessAlert("Thành công", "Đã thêm nhóm hàng mới.");
      }
      setEditingCategoryId(null);
      setCategoryNameInput("");
    } catch (error) {
      await showErrorAlert(
        "Không thể lưu nhóm hàng",
        error instanceof Error ? error.message : "Vui lòng thử lại.",
      );
    }
  }

  async function handleDeleteCategory(cat: InventoryCategorySummary) {
    const confirmed = await showConfirmDialog({
      title: `Xóa nhóm hàng "${cat.name}"?`,
      text: "Các mặt hàng thuộc nhóm này sẽ chuyển sang chưa phân nhóm.",
      confirmText: "Xóa nhóm",
      cancelText: "Hủy",
    });
    if (!confirmed) return;
    try {
      await onDeleteCategory(cat.id);
      if (categoryId === cat.id) setCategoryId("");
      if (editingCategoryId === cat.id) {
        setEditingCategoryId(null);
        setCategoryNameInput("");
      }
      await showSuccessAlert("Đã xóa", `Đã xóa nhóm hàng "${cat.name}".`);
    } catch (error) {
      await showErrorAlert(
        "Không thể xóa nhóm hàng",
        error instanceof Error ? error.message : "Vui lòng thử lại.",
      );
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || !unit.trim()) {
      await showErrorAlert(
        "Thiếu thông tin",
        "Vui lòng nhập tên mặt hàng và đơn vị tính.",
      );
      return;
    }

    const payload: CreateInventoryItemInput = {
      ...(code.trim() ? { code: code.trim().toUpperCase() } : {}),
      name: name.trim(),
      unit: unit.trim(),
      categoryId: categoryId || null,
      defaultImportPrice: Number(defaultImportPrice) || 0,
      defaultExportPrice: Number(defaultExportPrice) || 0,
      minStockAlert: Math.max(0, Math.round(Number(minStockAlert) || 0)),
    };

    try {
      if (editingId) {
        await onUpdateItem(editingId, payload);
        await onSaveOpeningBalance({
          itemId: editingId,
          periodMonth,
          openingQty: Math.max(0, Number(openingQty) || 0),
          openingAmount: Math.max(0, Number(openingAmount) || 0),
        });
        await showSuccessAlert(
          "Thành công",
          "Đã cập nhật mặt hàng và số dư đầu kỳ.",
        );
      } else {
        await onCreateItem(payload);
        await showSuccessAlert("Thành công", "Đã thêm mặt hàng mới vào kho.");
      }
      resetForm();
    } catch (error) {
      await showErrorAlert(
        "Không thể lưu mặt hàng",
        error instanceof Error ? error.message : "Vui lòng thử lại.",
      );
    }
  }

  async function handleDelete(item: InventoryItemSummary) {
    const confirmed = await showConfirmDialog({
      title: `Xóa mặt hàng "${item.name}"?`,
      text: "Nếu mặt hàng đã có phát sinh xuất nhập, hệ thống sẽ chuyển sang trạng thái ngưng sử dụng để bảo toàn sổ kế toán.",
      confirmText: "Xác nhận xóa",
      cancelText: "Hủy",
    });
    if (!confirmed) return;
    try {
      await onDeleteItem(item.id);
      if (editingId === item.id) resetForm();
      await showSuccessAlert(
        "Đã xử lý",
        `Đã xóa hoặc ngưng sử dụng mặt hàng "${item.name}".`,
      );
    } catch (error) {
      await showErrorAlert(
        "Không thể xóa",
        error instanceof Error ? error.message : "Vui lòng thử lại.",
      );
    }
  }

  async function handleToggleLock(item: InventoryItemSummary) {
    try {
      await onSaveOpeningBalance({
        itemId: item.id,
        periodMonth,
        openingQty: item.openingQty,
        openingAmount: item.openingAmount,
        isLocked: !item.isLocked,
      });
      await showSuccessAlert(
        "Thành công",
        !item.isLocked
          ? `Đã khóa kỳ ${periodMonth} cho ${item.name}.`
          : `Đã mở khóa kỳ ${periodMonth} cho ${item.name}.`,
      );
    } catch (error) {
      await showErrorAlert(
        "Không thể đổi trạng thái khóa",
        error instanceof Error ? error.message : "Vui lòng thử lại.",
      );
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="inventory-item-dialog-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div>
            <h2
              id="inventory-item-dialog-title"
              className="text-xl font-bold text-slate-900 text-balance dark:text-white"
            >
              Danh mục hàng hóa &amp; Số dư đầu kỳ ({periodMonth})
            </h2>
            <p className="mt-0.5 text-sm text-slate-600 text-pretty dark:text-slate-400">
              Quản lý nhóm hàng, mặt hàng theo thực tế khách sạn và thiết lập tồn đầu kỳ.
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

        <div className="grid flex-1 gap-6 overflow-y-auto p-6 lg:grid-cols-12">
          <form
            onSubmit={handleSubmit}
            className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/80 p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-950/40"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 text-balance dark:text-white">
                {editingId ? "Cập nhật mặt hàng" : "Thêm mặt hàng mới"}
              </h3>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs font-semibold text-emerald-700 hover:underline whitespace-nowrap dark:text-emerald-400"
                >
                  + Tạo mới
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Tên mặt hàng
                </label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="VD: Coca, Nước Lavie"
                  className={inputClass}
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Đơn vị tính
                </label>
                <input
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  placeholder="lon, chai, gói..."
                  className={inputClass}
                  required
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Mã hàng (tùy chọn)
              </label>
              <input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Tự động tạo từ tên nếu để trống"
                className={inputClass}
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Nhóm hàng
                </label>
                <button
                  type="button"
                  onClick={() => setManageCategoriesOpen((v) => !v)}
                  className="text-xs font-semibold text-emerald-700 hover:underline whitespace-nowrap dark:text-emerald-400"
                >
                  {manageCategoriesOpen ? "Đóng quản lý nhóm" : "Quản lý nhóm hàng"}
                </button>
              </div>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className={inputClass}
              >
                <option value="">-- Chưa phân nhóm --</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>

              {manageCategoriesOpen && (
                <div className="mt-2 space-y-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex gap-2">
                    <input
                      value={categoryNameInput}
                      onChange={(e) => setCategoryNameInput(e.target.value)}
                      placeholder="Tên nhóm hàng (VD: Nước ngọt, Bia...)"
                      className={inputClass}
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleSaveCategory}
                      className="rounded-xl bg-emerald-800 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-900 whitespace-nowrap disabled:opacity-60"
                    >
                      {editingCategoryId ? "Lưu" : "Thêm"}
                    </button>
                  </div>
                  {categories.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {categories.map((cat) => (
                        <span
                          key={cat.id}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          <span>{cat.name}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCategoryId(cat.id);
                              setCategoryNameInput(cat.name);
                            }}
                            className="text-emerald-700 hover:underline dark:text-emerald-400"
                            aria-label={`Sửa ${cat.name}`}
                          >
                            Sửa
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCategory(cat)}
                            className="text-rose-700 hover:underline dark:text-rose-400"
                            aria-label={`Xóa ${cat.name}`}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Giá nhập mặc định
                </label>
                <FormattedNumberInput
                  value={defaultImportPrice}
                  onValueChange={setDefaultImportPrice}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Giá bán mặc định
                </label>
                <FormattedNumberInput
                  value={defaultExportPrice}
                  onValueChange={setDefaultExportPrice}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Cảnh báo tồn thấp
                </label>
                <input
                  type="number"
                  min="0"
                  value={minStockAlert}
                  onChange={(e) => setMinStockAlert(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            {editingId && (
              <div className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Số lượng đầu kỳ ({periodMonth})
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={openingQty}
                    onChange={(e) => setOpeningQty(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Thành tiền đầu kỳ
                  </label>
                  <FormattedNumberInput
                    value={openingAmount}
                    onValueChange={setOpeningAmount}
                    className={inputClass}
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-emerald-800 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-900 disabled:opacity-60"
            >
              <VsIcon name={editingId ? "save" : "add"} className="text-lg" />
              <span>{editingId ? "Lưu cập nhật" : "Thêm mặt hàng"}</span>
            </button>
          </form>

          <div className="lg:col-span-7">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900 text-balance dark:text-white">
                Danh sách mặt hàng hiện có ({items.length})
              </h3>
              {items.length > 0 && (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Nhấn vào dòng để sửa
                </span>
              )}
            </div>
            {items.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-600 dark:border-slate-700 dark:text-slate-400">
                Chưa có mặt hàng nào. Hãy thêm mặt hàng đầu tiên (ví dụ: Coca, Bò húc, Nước Lavie).
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-100 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2.5">Mặt hàng</th>
                      <th className="px-3 py-2.5">Nhóm</th>
                      <th className="px-3 py-2.5">ĐVT</th>
                      <th className="px-3 py-2.5 text-right">Đầu kỳ</th>
                      <th className="px-3 py-2.5 text-right">Tồn cuối</th>
                      <th className="px-3 py-2.5 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {items.map((item) => {
                      const isEditing = editingId === item.id;
                      return (
                        <tr
                          key={item.id}
                          onClick={() => startEdit(item)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              startEdit(item);
                            }
                          }}
                          tabIndex={0}
                          title="Nhấn vào dòng để chỉnh sửa"
                          className={`cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700 ${
                            isEditing
                              ? "bg-emerald-50/80 dark:bg-emerald-950/30"
                              : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                          }`}
                        >
                          <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-white">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span>{item.name}</span>
                              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600 whitespace-nowrap dark:bg-slate-800 dark:text-slate-300">
                                {item.code}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                            {item.category || "—"}
                          </td>
                          <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap dark:text-slate-300">
                            {item.unit}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-slate-700 dark:text-slate-300">
                            {item.openingQty}
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold tabular-nums text-slate-900 dark:text-white">
                            {item.closingQty}
                          </td>
                          <td
                            className="px-3 py-2.5"
                            onClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => e.stopPropagation()}
                          >
                            <div className="flex items-center justify-end gap-1">
                              {canLockPeriod && (
                                <button
                                  type="button"
                                  onClick={() => handleToggleLock(item)}
                                  className="inline-flex min-h-9 items-center rounded-lg px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:text-slate-300 dark:hover:bg-slate-800"
                                >
                                  {item.isLocked ? "Mở khóa" : "Khóa kỳ"}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDelete(item)}
                                className="inline-flex min-h-9 items-center rounded-lg px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 whitespace-nowrap dark:text-rose-400 dark:hover:bg-rose-950"
                              >
                                Xóa
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
