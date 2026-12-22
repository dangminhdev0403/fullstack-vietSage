"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useUrlTabState } from "@/core/navigation/use-url-tab-state";

const SERVICE_CATALOG_TABS = ["categories", "items"] as const;
import { showConfirmDialog, showErrorAlert, showSuccessAlert } from "@/libs/swal";

import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { useServiceCatalog } from "@/features/hotel-ops/hooks/use-service-catalog";
import { serviceCatalogResource } from "@/features/hotel-ops/resources/service-catalog-resource";
import type {
  HotelServiceCategory,
  HotelServiceItem,
  HotelServiceStatus,
} from "@/features/hotel-ops/types/hotel-ops-contract";
import { hotelServiceStatuses } from "@/features/hotel-ops/types/hotel-ops-contract";
import {
  formatMoney,
  serviceStatusLabelMap,
  serviceStatusTone,
} from "@/features/hotel-ops/utils/hotel-ops-display";

type ServiceCatalogClientProps = {
  hotelId: string;
  canManage?: boolean;
  initialCategories: HotelServiceCategory[];
  initialItems: HotelServiceItem[];
};

type CategoryFormState = {
  id?: string;
  name: string;
  description: string;
  id_group?: string;
  sortOrder: string;
  status: HotelServiceStatus;
};

type ItemFormState = {
  id?: string;
  categoryId: string;
  name: string;
  description: string;
  price: string;

  sortOrder: string;
  status: HotelServiceStatus;
};

function toNumber(value: string): number | undefined {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function formatPriceInput(value: string): string {
  const digits = value.replace(/\D/g, "");
  return digits ? new Intl.NumberFormat("vi-VN").format(Number(digits)) : "";
}

function rawPrice(value: string): string {
  return value.replace(/\D/g, "");
}

export function ServiceCatalogClient({
  hotelId,
  canManage = false,
  initialCategories,
  initialItems,
}: ServiceCatalogClientProps) {
  const [tab, setTab] = useUrlTabState<"categories" | "items">({
    values: SERVICE_CATALOG_TABS,
    defaultValue: "categories",
  });
  const catalog = useServiceCatalog({ hotelId, surface: "hotel-ops" }, initialCategories, initialItems);
  const { categories, items } = catalog;
  const saveCategoryMutation = catalog.saveCategory.mutateAsync;
  const saveItemMutation = catalog.saveItem.mutateAsync;
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [categoryPage, setCategoryPage] = useState(1);
  const [itemPage, setItemPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [categoryForm, setCategoryForm] = useState<CategoryFormState | null>(null);
  const [itemForm, setItemForm] = useState<ItemFormState | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const catalogResource = useMemo(
    () => serviceCatalogResource.bind({ hotelId, surface: "hotel-ops" }),
    [hotelId],
  );
  const trimmedQuery = query.trim();
  const effectiveStatus: HotelServiceStatus | "ALL" =
    statusFilter === "ACTIVE" || statusFilter === "DISABLED" ? statusFilter : "ALL";

  const categoriesPageQuery = useQuery({
    ...catalogResource.queries.categoriesPage.options({
      page: categoryPage,
      limit: pageSize,
      status: effectiveStatus,
      q: trimmedQuery || undefined,
    }),
    placeholderData: keepPreviousData,
  });

  const itemsPageQuery = useQuery({
    ...catalogResource.queries.itemsPage.options({
      page: itemPage,
      limit: pageSize,
      status: effectiveStatus,
      categoryId: categoryFilter || undefined,
      q: trimmedQuery || undefined,
    }),
    placeholderData: keepPreviousData,
  });

  const categoryById = useMemo(() => new Map(categories.map((category) => [category.id, category])), [categories]);

  const displayedCategories = categoriesPageQuery.data?.items ?? categories.slice(0, pageSize);
  const categoriesTotal = categoriesPageQuery.data?.total ?? categories.length;
  const displayedItems = itemsPageQuery.data?.items ?? items.slice(0, pageSize);
  const itemsTotal = itemsPageQuery.data?.total ?? items.length;

  useEffect(() => {
    const totalPages = Math.max(1, Math.ceil(categoriesTotal / pageSize));
    if (categoriesPageQuery.data && !categoriesPageQuery.isFetching && categoryPage > totalPages) {
      queueMicrotask(() => setCategoryPage(totalPages));
    }
  }, [categoriesPageQuery.data, categoriesPageQuery.isFetching, categoryPage, categoriesTotal, pageSize]);

  useEffect(() => {
    const totalPages = Math.max(1, Math.ceil(itemsTotal / pageSize));
    if (itemsPageQuery.data && !itemsPageQuery.isFetching && itemPage > totalPages) {
      queueMicrotask(() => setItemPage(totalPages));
    }
  }, [itemsPageQuery.data, itemsPageQuery.isFetching, itemPage, itemsTotal, pageSize]);

  async function saveCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage || !categoryForm) {
      return;
    }

    const isEdit = Boolean(categoryForm.id);
    const confirmResult = await showConfirmDialog({
      title: isEdit ? "Xác nhận cập nhật nhóm dịch vụ?" : "Xác nhận thêm nhóm dịch vụ?",
      text: isEdit
        ? `Bạn có chắc chắn muốn lưu các thay đổi cho nhóm dịch vụ "${categoryForm.name}"?`
        : `Bạn có chắc chắn muốn tạo nhóm dịch vụ mới "${categoryForm.name}"?`,
      confirmText: isEdit ? "Cập nhật" : "Tạo nhóm dịch vụ",
      cancelText: "Hủy bỏ",
      reverseButtons: false,
    });
    if (!confirmResult.isConfirmed) return;

    setIsSaving(true);
    setError(null);
    try {
      const payload = {
        name: categoryForm.name.trim(),
        description: categoryForm.description.trim() || undefined,
        id_group: categoryForm.id_group?.trim() || null,
        defaultPrice: 0,
        currency: "VND",
        sortOrder: toNumber(categoryForm.sortOrder) ?? 0,
        status: categoryForm.status,
      };
      const saved = await saveCategoryMutation({ id: categoryForm.id, input: payload });
      setCategoryForm(null);
      await showSuccessAlert(
        isEdit ? "Cập nhật thành công!" : "Tạo nhóm dịch vụ thành công!",
        `Nhóm dịch vụ "${saved.name}" đã được lưu.`
      );
    } catch {
      setError("Không thể lưu nhóm dịch vụ. Vui lòng thử lại.");
      await showErrorAlert("Lưu thất bại", "Không thể lưu nhóm dịch vụ. Vui lòng thử lại sau.");
    } finally {
      setIsSaving(false);
    }
  }

  async function saveItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage || !itemForm) {
      return;
    }

    const isEdit = Boolean(itemForm.id);
    const confirmResult = await showConfirmDialog({
      title: isEdit ? "Xác nhận cập nhật dịch vụ?" : "Xác nhận thêm dịch vụ?",
      text: isEdit
        ? `Bạn có chắc chắn muốn lưu các thay đổi cho dịch vụ "${itemForm.name}"?`
        : `Bạn có chắc chắn muốn tạo dịch vụ mới "${itemForm.name}"?`,
      confirmText: isEdit ? "Cập nhật" : "Tạo dịch vụ",
      cancelText: "Hủy bỏ",
      reverseButtons: false,
    });
    if (!confirmResult.isConfirmed) return;

    setIsSaving(true);
    setError(null);
    try {
      const price = itemForm.price.trim() ? Number(itemForm.price) : undefined;
      const payload = {
        categoryId: itemForm.categoryId,
        name: itemForm.name.trim(),
        description: itemForm.description.trim() || undefined,
        priceOverride: Number.isFinite(price) ? price : null,
        sortOrder: toNumber(itemForm.sortOrder) ?? 0,
        status: itemForm.status,
      };
      const saved = await saveItemMutation({ id: itemForm.id, input: payload });
      setItemForm(null);
      await showSuccessAlert(
        isEdit ? "Cập nhật thành công!" : "Tạo dịch vụ thành công!",
        `Dịch vụ "${saved.name}" đã được lưu.`
      );
    } catch {
      setError("Không thể lưu dịch vụ. Vui lòng thử lại.");
      await showErrorAlert("Lưu thất bại", "Không thể lưu dịch vụ. Vui lòng thử lại sau.");
    } finally {
      setIsSaving(false);
    }
  }

  const toggleCategory = useCallback(
    async (category: HotelServiceCategory) => {
      if (!canManage) {
        return;
      }

      const isDeactivating = category.status === "ACTIVE";
      const actionText = isDeactivating ? "vô hiệu hóa" : "kích hoạt";
      const actionTitle = isDeactivating ? "Vô hiệu hóa nhóm dịch vụ?" : "Kích hoạt nhóm dịch vụ?";

      const result = await showConfirmDialog({
        title: actionTitle,
        text: `Bạn có chắc chắn muốn ${actionText} nhóm dịch vụ "${category.name}" không?`,
        icon: "warning",
        confirmText: isDeactivating ? "Vô hiệu hóa" : "Kích hoạt",
        cancelText: "Hủy bỏ",
        reverseButtons: false,
      });

      if (!result.isConfirmed) return;

      try {
        const nextStatus: HotelServiceStatus = isDeactivating ? "DISABLED" : "ACTIVE";
        await saveCategoryMutation({ id: category.id, input: { status: nextStatus } });
        await showSuccessAlert(
          `Đã ${actionText} nhóm dịch vụ!`,
          `Nhóm dịch vụ "${category.name}" đã được ${actionText}.`,
        );
      } catch (error) {
        await showErrorAlert("Không thể cập nhật trạng thái", error);
      }
    },
    [canManage, saveCategoryMutation],
  );

  const toggleItem = useCallback(
    async (item: HotelServiceItem) => {
      if (!canManage) {
        return;
      }

      const isDeactivating = item.status === "ACTIVE";
      const actionText = isDeactivating ? "vô hiệu hóa" : "kích hoạt";
      const actionTitle = isDeactivating ? "Vô hiệu hóa dịch vụ?" : "Kích hoạt dịch vụ?";

      const result = await showConfirmDialog({
        title: actionTitle,
        text: `Bạn có chắc chắn muốn ${actionText} dịch vụ "${item.name}" không?`,
        icon: "warning",
        confirmText: isDeactivating ? "Vô hiệu hóa" : "Kích hoạt",
        cancelText: "Hủy bỏ",
        reverseButtons: false,
      });

      if (!result.isConfirmed) return;

      try {
        const nextStatus: HotelServiceStatus = isDeactivating ? "DISABLED" : "ACTIVE";
        await saveItemMutation({ id: item.id, input: { status: nextStatus } });
        await showSuccessAlert(
          `Đã ${actionText} dịch vụ!`,
          `Dịch vụ "${item.name}" đã được ${actionText}.`,
        );
      } catch (error) {
        await showErrorAlert("Không thể cập nhật trạng thái", error);
      }
    },
    [canManage, saveItemMutation],
  );

  const categoryColumns = useMemo<DataTableColumn<HotelServiceCategory>[]>(() => {
    const base: DataTableColumn<HotelServiceCategory>[] = [
      {
        key: "name",
        header: "Tên nhóm",
        cell: (category) =>
          canManage ? (
            <button
              type="button"
              onClick={() =>
                setCategoryForm({
                  id: category.id,
                  name: category.name,
                  description: category.description ?? "",
                  id_group: category.id_group ?? "",
                  sortOrder: String(category.sortOrder ?? 0),
                  status: category.status,
                })
              }
              className="min-h-11 break-words rounded-md text-left text-base font-semibold text-[var(--primary)] hover:underline focus-visible:outline-2"
            >
              {category.name}
            </button>
          ) : (
            <span className="text-base font-semibold text-[var(--primary)]">{category.name}</span>
          ),
      },
      {
        key: "status",
        header: "Trạng thái",
        headerClassName: "text-center",
        className: "text-center whitespace-nowrap",
        cell: (category) => (
          <span className={`inline-flex items-center justify-center whitespace-nowrap rounded-full px-3 py-1 text-xs font-bold ${serviceStatusTone(category.status)}`}>
            {serviceStatusLabelMap[category.status]}
          </span>
        ),
      },
    ];

    if (canManage) {
      base.push({
        key: "actions",
        header: "Thao tác",
        headerClassName: "text-right",
        className: "text-right whitespace-nowrap",
        cell: (category) => (
          <button
            type="button"
            onClick={() => void toggleCategory(category)}
            className={`min-h-9 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              category.status === "ACTIVE"
                ? "border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                : "border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
            }`}
          >
            {category.status === "ACTIVE" ? "Vô hiệu hóa" : "Kích hoạt"}
          </button>
        ),
      });
    }

    return base;
  }, [canManage, toggleCategory]);

  const itemColumns = useMemo<DataTableColumn<HotelServiceItem>[]>(() => {
    const base: DataTableColumn<HotelServiceItem>[] = [
      {
        key: "item",
        header: "Tên dịch vụ",
        cell: (item) =>
          canManage ? (
            <button
              type="button"
              onClick={() =>
                setItemForm({
                  id: item.id,
                  categoryId: item.categoryId,
                  name: item.name,
                  description: item.description ?? "",
                  price: item.priceOverride != null ? String(item.priceOverride) : "",
                  sortOrder: String(item.sortOrder ?? 0),
                  status: item.status,
                })
              }
              className="min-h-11 break-words rounded-md text-left text-base font-semibold text-[var(--primary)] hover:underline focus-visible:outline-2"
            >
              {item.name}
            </button>
          ) : (
            <span className="text-base font-semibold text-[var(--primary)]">{item.name}</span>
          ),
      },
      {
        key: "category",
        header: "Nhóm dịch vụ",
        cell: (item) => <span className="text-sm font-medium text-[var(--on-surface)]">{categoryById.get(item.categoryId)?.name ?? item.categoryId}</span>,
      },
      {
        key: "price",
        header: "Giá tiền",
        headerClassName: "text-right",
        className: "text-right whitespace-nowrap tabular-nums",
        cell: (item) => <span className="text-sm font-semibold text-[var(--primary)]">{formatMoney(item)}</span>,
      },
      {
        key: "status",
        header: "Trạng thái",
        headerClassName: "text-center",
        className: "text-center whitespace-nowrap",
        cell: (item) => (
          <span className={`inline-block whitespace-nowrap rounded-full px-3 py-1 text-xs font-bold ${serviceStatusTone(item.status)}`}>
            {serviceStatusLabelMap[item.status]}
          </span>
        ),
      },
    ];

    if (canManage) {
      base.push({
        key: "actions",
        header: "Thao tác",
        headerClassName: "text-right",
        className: "text-right whitespace-nowrap",
        cell: (item) => (
          <button
            type="button"
            onClick={() => void toggleItem(item)}
            className={`min-h-9 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              item.status === "ACTIVE"
                ? "border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                : "border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
            }`}
          >
            {item.status === "ACTIVE" ? "Vô hiệu hóa" : "Kích hoạt"}
          </button>
        ),
      });
    }

    return base;
  }, [categoryById, canManage, toggleItem]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-xl border border-[color:rgba(198,197,213,0.24)] bg-white p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex shrink-0 rounded-lg bg-[var(--surface-container-low)] p-1 md:hidden">
          <button type="button" onClick={() => setTab("categories")} className={`rounded-md px-5 py-2 text-base font-semibold ${tab === "categories" ? "bg-white text-[var(--primary)] shadow-sm" : "text-[var(--on-surface-variant)]"}`}>Nhóm dịch vụ</button>
          <button type="button" onClick={() => setTab("items")} className={`rounded-md px-5 py-2 text-base font-semibold ${tab === "items" ? "bg-white text-[var(--primary)] shadow-sm" : "text-[var(--on-surface-variant)]"}`}>Dịch vụ</button>
        </div>

        <div className="flex flex-1 flex-wrap items-center gap-2 lg:max-w-4xl">
          <input value={query} onChange={(event) => { setQuery(event.target.value); setCategoryPage(1); setItemPage(1); }} placeholder="Tìm kiếm dịch vụ..." className="min-h-11 min-w-[200px] flex-1 rounded-lg border border-[color:rgba(198,197,213,0.55)] px-4 text-base outline-none focus:border-[var(--primary)]" />
          {tab === "items" ? (
            <select value={categoryFilter} onChange={(event) => { setCategoryFilter(event.target.value); setItemPage(1); }} className="min-h-11 min-w-[150px] shrink-0 rounded-lg border border-[color:rgba(198,197,213,0.55)] px-4 text-base">
              <option value="">Tất cả nhóm</option>
              {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
          ) : null}
          <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setCategoryPage(1); setItemPage(1); }} className="min-h-11 min-w-[160px] shrink-0 rounded-lg border border-[color:rgba(198,197,213,0.55)] px-4 text-base">
            <option value="">Tất cả trạng thái</option>
            {hotelServiceStatuses.map((status) => <option key={status} value={status}>{serviceStatusLabelMap[status]}</option>)}
          </select>
          {canManage ? (
            tab === "categories" ? (
              <button
                type="button"
                onClick={() =>
                  setCategoryForm({
                    name: "",
                    description: "",
                    sortOrder: "0",
                    status: "ACTIVE",
                  })
                }
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--on-primary)] shadow-sm transition hover:opacity-95"
              >
                + Thêm nhóm dịch vụ
              </button>
            ) : (
              <button
                type="button"
                onClick={() =>
                  setItemForm({
                    categoryId: categories[0]?.id ?? "",
                    name: "",
                    description: "",
                    price: "",
  
                    sortOrder: "0",
                    status: "ACTIVE",
                  })
                }
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--on-primary)] shadow-sm transition hover:opacity-95"
              >
                + Thêm dịch vụ
              </button>
            )
          ) : null}
        </div>
      </div>

      {error ? <div className="rounded-lg border border-[var(--error)] bg-[var(--error-container)] p-3 text-sm font-semibold text-[var(--on-error-container)]">{error}</div> : null}

      {tab === "categories" ? (
        <DataTable
          columns={categoryColumns}
          data={displayedCategories}
          getRowKey={(category) => category.id}
          emptyMessage="Không tìm thấy nhóm dịch vụ nào khớp với bộ lọc."
          minWidth="320px"
          rowClassName={(category) => category.status === "DISABLED" ? "bg-zinc-50 text-zinc-500" : ""}
          pagination={{
            page: categoryPage,
            pageSize,
            totalItems: categoriesTotal,
            onPageChange: setCategoryPage,
            onPageSizeChange: (nextSize) => {
              setPageSize(nextSize);
              setCategoryPage(1);
              setItemPage(1);
            },
          }}
        />
      ) : (
        <DataTable
          columns={itemColumns}
          data={displayedItems}
          getRowKey={(item) => item.id}
          emptyMessage="Không tìm thấy dịch vụ nào khớp với bộ lọc."
          minWidth="390px"
          rowClassName={(item) => item.status === "DISABLED" ? "bg-zinc-50 text-zinc-500" : ""}
          pagination={{
            page: itemPage,
            pageSize,
            totalItems: itemsTotal,
            onPageChange: setItemPage,
            onPageSizeChange: (nextSize) => {
              setPageSize(nextSize);
              setCategoryPage(1);
              setItemPage(1);
            },
          }}
        />
      )}

      {canManage && categoryForm ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
          <form onSubmit={saveCategory} className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-2xl">
            <h2 className="vs-display mb-5 text-2xl font-semibold text-[var(--primary)] text-balance">{categoryForm.id ? "Sửa nhóm dịch vụ" : "Thêm nhóm dịch vụ"}</h2>
            <div className="space-y-4">
              <div>
                <label htmlFor="category-name-input" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700">Tên nhóm dịch vụ <span className="text-rose-500">*</span></label>
                <input id="category-name-input" required value={categoryForm.name} onChange={(event) => setCategoryForm({ ...categoryForm, name: event.target.value })} placeholder="Tên nhóm dịch vụ" className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[var(--primary)]" />
              </div>
              <div>
                <label htmlFor="category-desc-input" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700">Mô tả</label>
                <textarea id="category-desc-input" value={categoryForm.description} onChange={(event) => setCategoryForm({ ...categoryForm, description: event.target.value })} placeholder="Mô tả nhóm dịch vụ" className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[var(--primary)]" />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="category-sort-input" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700">Thứ tự sắp xếp</label>
                  <input id="category-sort-input" type="number" value={categoryForm.sortOrder} onChange={(event) => setCategoryForm({ ...categoryForm, sortOrder: event.target.value })} placeholder="0" className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[var(--primary)]" />
                </div>
                <div>
                  <label htmlFor="category-status-input" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700">Trạng thái</label>
                  <select id="category-status-input" value={categoryForm.status} onChange={(event) => setCategoryForm({ ...categoryForm, status: event.target.value as HotelServiceStatus })} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[var(--primary)]">
                    {hotelServiceStatuses.map((status) => <option key={status} value={status}>{serviceStatusLabelMap[status]}</option>)}
                  </select>
                </div>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2.5">
              <button type="button" onClick={() => setCategoryForm(null)} className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors">Hủy</button>
              <button disabled={isSaving} className="rounded-xl bg-[var(--primary)] px-6 py-2.5 text-sm font-semibold text-[var(--on-primary)] transition-opacity hover:opacity-95 disabled:opacity-50">Lưu</button>
            </div>
          </form>
        </div>
      ) : null}

      {canManage && itemForm ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
          <form onSubmit={saveItem} className="w-full max-w-3xl rounded-2xl bg-white p-6 shadow-2xl">
            <h2 className="vs-display mb-5 text-2xl font-semibold text-[var(--primary)] text-balance">{itemForm.id ? "Sửa dịch vụ" : "Thêm dịch vụ"}</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="item-name-input" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700">Tên dịch vụ <span className="text-rose-500">*</span></label>
                <input id="item-name-input" required value={itemForm.name} onChange={(event) => setItemForm({ ...itemForm, name: event.target.value })} placeholder="Tên dịch vụ" className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[var(--primary)]" />
              </div>
              <div>
                <label htmlFor="item-category-input" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700">Nhóm dịch vụ <span className="text-rose-500">*</span></label>
                <select id="item-category-input" required value={itemForm.categoryId} onChange={(event) => setItemForm({ ...itemForm, categoryId: event.target.value })} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[var(--primary)]">
                  <option value="">Chọn nhóm dịch vụ</option>
                  {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="item-price-input" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700">Giá dịch vụ (VND)</label>
                <input id="item-price-input" type="text" inputMode="numeric" value={formatPriceInput(itemForm.price)} onChange={(event) => setItemForm({ ...itemForm, price: rawPrice(event.target.value) })} placeholder="Theo giá nhóm dịch vụ" className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[var(--primary)]" />
              </div>
              <div>
                <label htmlFor="item-status-input" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700">Trạng thái</label>
                <select id="item-status-input" value={itemForm.status} onChange={(event) => setItemForm({ ...itemForm, status: event.target.value as HotelServiceStatus })} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[var(--primary)]">
                  {hotelServiceStatuses.map((status) => <option key={status} value={status}>{serviceStatusLabelMap[status]}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="item-sort-input" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700">Thứ tự</label>
                <input id="item-sort-input" type="number" value={itemForm.sortOrder} onChange={(event) => setItemForm({ ...itemForm, sortOrder: event.target.value })} placeholder="0" className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[var(--primary)]" />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="item-desc-input" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700">Mô tả</label>
                <textarea id="item-desc-input" value={itemForm.description} onChange={(event) => setItemForm({ ...itemForm, description: event.target.value })} placeholder="Mô tả dịch vụ" className="min-h-24 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[var(--primary)]" />
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2.5">
              <button type="button" onClick={() => setItemForm(null)} className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors">Hủy</button>
              <button disabled={isSaving} className="rounded-xl bg-[var(--primary)] px-6 py-2.5 text-sm font-semibold text-[var(--on-primary)] transition-opacity hover:opacity-95 disabled:opacity-50">Lưu</button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
