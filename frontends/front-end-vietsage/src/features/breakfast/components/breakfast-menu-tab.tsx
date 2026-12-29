"use client";

import { type ChangeEvent, type FormEvent, useMemo, useRef, useState } from "react";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import {
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
} from "@/libs/swal";
import {
  useHotelBreakfastMenu,
  useHotelBreakfastMutations,
} from "../hooks/use-hotel-breakfast";
import type {
  BreakfastMenuItem,
  BreakfastTranslationLocale,
} from "../types/breakfast-contract";
import { formatBreakfastPrice } from "../utils/breakfast-display";
import { BreakfastGoogleSheetsModal } from "./breakfast-google-sheets-modal";

type Props = {
  hotelId: string;
  canManage: boolean;
};

const TRANSLATION_LOCALES: Array<{ key: BreakfastTranslationLocale; label: string }> = [
  { key: "en", label: "English" },
  { key: "zh", label: "中文" },
  { key: "ko", label: "한국어" },
  { key: "ru", label: "Русский" },
  { key: "hi", label: "हिन्दी" },
];

type TranslationFormMap = Record<
  BreakfastTranslationLocale,
  { name: string; description: string }
>;

function createEmptyTranslations(): TranslationFormMap {
  return {
    en: { name: "", description: "" },
    zh: { name: "", description: "" },
    ko: { name: "", description: "" },
    ru: { name: "", description: "" },
    hi: { name: "", description: "" },
  };
}

type MenuItemModalState = {
  mode: "create" | "edit";
  itemId?: string;
  name: string;
  description: string;
  imageUrl: string;
  price: string;
  dietaryTagsInput: string;
  maxQuantityPerOrder: string;
  sortOrder: string;
  isAvailableToday: boolean;
  status: "ACTIVE" | "INACTIVE";
  activeLocale: "vi" | BreakfastTranslationLocale;
  translations: TranslationFormMap;
};

function createEmptyModal(): MenuItemModalState {
  return {
    mode: "create",
    name: "",
    description: "",
    imageUrl: "",
    price: "0",
    dietaryTagsInput: "",
    maxQuantityPerOrder: "10",
    sortOrder: "0",
    isAvailableToday: true,
    status: "ACTIVE",
    activeLocale: "vi",
    translations: createEmptyTranslations(),
  };
}

function fromExistingItem(item: BreakfastMenuItem): MenuItemModalState {
  const translations = createEmptyTranslations();
  for (const tr of item.translations) {
    const key = tr.locale as BreakfastTranslationLocale;
    if (key in translations) {
      translations[key] = {
        name: tr.name,
        description: tr.description ?? "",
      };
    }
  }
  return {
    mode: "edit",
    itemId: item.id,
    name: item.baseName || item.name,
    description: item.baseDescription ?? item.description ?? "",
    imageUrl: item.imageUrl ?? "",
    price: String(item.price ?? 0),
    dietaryTagsInput: (item.dietaryTags ?? []).join(", "),
    maxQuantityPerOrder: String(item.maxQuantityPerOrder ?? 10),
    sortOrder: String(item.sortOrder ?? 0),
    isAvailableToday: item.isAvailableToday,
    status: item.status,
    activeLocale: "vi",
    translations,
  };
}

export function BreakfastMenuTab({ hotelId, canManage }: Props) {
  const [searchQuery, setSearchQuery] = useState("");
  const [visibilityFilter, setVisibilityFilter] = useState<"ALL" | "VISIBLE" | "HIDDEN">("ALL");
  const [modalState, setModalState] = useState<MenuItemModalState | null>(null);
  const [isSheetModalOpen, setIsSheetModalOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data, isLoading, isError, error, refetch } = useHotelBreakfastMenu(hotelId);
  const {
    createMenuItem,
    updateMenuItem,
    uploadMenuMedia,
    toggleAvailability,
    deleteMenuItem,
    isCreatingMenuItem,
    isUpdatingMenuItem,
    isUploadingMenuMedia,
    isTogglingAvailability,
    togglingItemId,
  } = useHotelBreakfastMutations(hotelId);

  const allItems = useMemo(() => data?.items ?? [], [data?.items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allItems.filter((item) => {
      if (visibilityFilter === "VISIBLE" && !item.isAvailableToday) return false;
      if (visibilityFilter === "HIDDEN" && item.isAvailableToday) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.description ?? "").toLowerCase().includes(q)
      );
    });
  }, [allItems, visibilityFilter, searchQuery]);

  const handleToggleToday = async (item: BreakfastMenuItem) => {
    try {
      await toggleAvailability(item.id, !item.isAvailableToday);
    } catch (err) {
      await showErrorAlert("Không thể cập nhật trạng thái món", err);
    }
  };

  const handleDelete = async (item: BreakfastMenuItem) => {
    const { isConfirmed } = await showConfirmDialog({
      title: "Xóa món ăn sáng?",
      text: `Xóa “${item.name}” khỏi thực đơn?`,
      confirmText: "Xóa",
      cancelText: "Hủy",
    });
    if (!isConfirmed) return;

    try {
      await deleteMenuItem(item.id);
      await showSuccessAlert("Đã xóa món ăn sáng", `Đã xóa “${item.name}” khỏi thực đơn.`);
    } catch (err) {
      await showErrorAlert("Không thể xóa món ăn sáng", err);
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !modalState) return;

    try {
      const uploaded = await uploadMenuMedia(file);
      setModalState((prev) => (prev ? { ...prev, imageUrl: uploaded.url } : null));
    } catch (err) {
      await showErrorAlert("Không thể tải ảnh lên", err);
    }
  };

  const handleSaveModal = async (event: FormEvent) => {
    event.preventDefault();
    if (!modalState) return;

    const trimmedName = modalState.name.trim();
    if (!trimmedName) {
      await showErrorAlert("Thiếu thông tin", new Error("Vui lòng nhập tên món ăn (Tiếng Việt)."));
      return;
    }

    const numericPrice = Number(modalState.price || "0");
    if (!Number.isFinite(numericPrice) || numericPrice < 0) {
      await showErrorAlert("Giá không hợp lệ", new Error("Giá món phải lớn hơn hoặc bằng 0."));
      return;
    }

    const dietaryTags = modalState.dietaryTagsInput
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);

    const translations = TRANSLATION_LOCALES.map(({ key }) => ({
      locale: key,
      name: modalState.translations[key].name.trim(),
      description: modalState.translations[key].description.trim() || null,
    })).filter((tr) => tr.name.length > 0);

    const payload = {
      categoryType: "MAIN" as const,
      name: trimmedName,
      description: modalState.description.trim() || null,
      imageUrl: modalState.imageUrl.trim() || null,
      price: numericPrice,
      currency: "VND",
      dietaryTags,
      maxQuantityPerOrder: Math.max(1, Number(modalState.maxQuantityPerOrder) || 10),
      sortOrder: Math.max(0, Number(modalState.sortOrder) || 0),
      isAvailableToday: modalState.isAvailableToday,
      status: modalState.status,
      translations,
    };

    try {
      if (modalState.mode === "create") {
        await createMenuItem(payload);
        setModalState(null);
        await showSuccessAlert("Đã thêm món ăn sáng", `Món “${trimmedName}” đã được thêm vào thực đơn.`);
      } else if (modalState.itemId) {
        await updateMenuItem(modalState.itemId, payload);
        setModalState(null);
        await showSuccessAlert("Đã cập nhật món ăn sáng", `Đã lưu thay đổi cho món “${trimmedName}”.`);
      }
    } catch (err) {
      await showErrorAlert("Không thể lưu món ăn sáng", err);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <div className="h-14 animate-pulse rounded-2xl bg-slate-100" />
        <div className="h-72 animate-pulse rounded-2xl bg-slate-100" />
      </div>
    );
  }

  if (isError) {
    return (
      <div
        role="alert"
        className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800"
      >
        <p className="font-semibold">Không thể tải danh sách thực đơn sáng.</p>
        <p className="mt-1 text-pretty">
          {error instanceof Error ? error.message : "Vui lòng thử lại."}
        </p>
        <button
          type="button"
          onClick={() => void refetch()}
          className="mt-4 min-h-11 whitespace-nowrap rounded-xl border border-rose-300 bg-white px-4 text-sm font-semibold text-rose-700 hover:bg-rose-100"
        >
          Thử lại
        </button>
      </div>
    );
  }

  const summary = data?.summary;

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setVisibilityFilter("ALL")}
            className={`min-h-10 whitespace-nowrap rounded-xl px-3.5 text-sm font-semibold transition-colors ${
              visibilityFilter === "ALL"
                ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            Tất cả ({summary?.total ?? allItems.length})
          </button>
          <button
            type="button"
            onClick={() => setVisibilityFilter("VISIBLE")}
            className={`min-h-10 whitespace-nowrap rounded-xl px-3.5 text-sm font-semibold transition-colors ${
              visibilityFilter === "VISIBLE"
                ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            Đang mở bán ({summary?.availableCount ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setVisibilityFilter("HIDDEN")}
            className={`min-h-10 whitespace-nowrap rounded-xl px-3.5 text-sm font-semibold transition-colors ${
              visibilityFilter === "HIDDEN"
                ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            Đang ẩn ({summary?.pausedCount ?? 0})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[220px] flex-1 sm:flex-initial">
            <VsIcon
              name="search"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg text-slate-400"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm món..."
              className="min-h-10 w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          {canManage ? (
            <>
              <button
                type="button"
                onClick={() => setIsSheetModalOpen(true)}
                className="inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-100"
              >
                <VsIcon name="table_view" className="text-lg" />
                Excel Cloud
              </button>
              <button
                type="button"
                onClick={() => setModalState(createEmptyModal())}
                className="inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white shadow-xs shadow-emerald-600/20 transition-colors hover:bg-emerald-500"
              >
                <VsIcon name="add" className="text-lg" />
                Thêm món
              </button>
            </>
          ) : null}
        </div>
      </div>

      {/* Menu Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
        {filteredItems.length === 0 ? (
          <div className="p-10 text-center">
            <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
              <VsIcon name="restaurant_menu" className="text-2xl" />
            </div>
            <h3 className="mt-3 text-balance text-base font-bold text-slate-900">
              Chưa có món ăn sáng
            </h3>
            {canManage ? (
              <button
                type="button"
                onClick={() => setModalState(createEmptyModal())}
                className="mt-4 inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white shadow-xs shadow-emerald-600/20 hover:bg-emerald-500"
              >
                <VsIcon name="add" className="text-lg" />
                Thêm món
              </button>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-600">
                  <th className="px-5 py-3.5">Món ăn</th>
                  <th className="px-4 py-3.5 text-center">Giá bán</th>
                  <th className="px-4 py-3.5 text-center">Ngôn ngữ</th>
                  <th className="px-4 py-3.5 text-center">Hiển thị QR khách</th>
                  <th className="px-5 py-3.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredItems.map((item) => {
                  const langCount = 1 + item.translations.length;
                  const isFree = item.price <= 0;
                  const isToggling = isTogglingAvailability && togglingItemId === item.id;
                  return (
                    <tr key={item.id} className="transition-colors hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-100 text-slate-400">
                            {item.imageUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={item.imageUrl}
                                alt={item.name}
                                className="size-full object-cover"
                              />
                            ) : (
                              <VsIcon name="restaurant" className="text-xl" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900">{item.name}</p>
                            {item.dietaryTags.length > 0 ? (
                              <span className="mt-1 inline-flex whitespace-nowrap rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
                                {item.dietaryTags[0]}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <span
                          className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${
                            isFree
                              ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border border-slate-200 bg-white text-slate-800"
                          }`}
                        >
                          {formatBreakfastPrice(item.price, item.currency)}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <span className="whitespace-nowrap text-sm font-medium text-slate-600">
                          {langCount}/6 ngôn ngữ
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <button
                          type="button"
                          disabled={!canManage || isToggling}
                          onClick={() => void handleToggleToday(item)}
                          className={`inline-flex min-h-9 items-center gap-2 whitespace-nowrap rounded-full px-3 text-xs font-semibold transition-colors disabled:opacity-60 ${
                            item.isAvailableToday
                              ? "border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                              : "border border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-200"
                          }`}
                        >
                          <span
                            className={`size-2 rounded-full ${
                              item.isAvailableToday ? "bg-emerald-600" : "bg-slate-400"
                            }`}
                          />
                          {item.isAvailableToday ? "Đang mở bán" : "Đang ẩn"}
                        </button>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-2">
                          {canManage ? (
                            <>
                              <button
                                type="button"
                                onClick={() => setModalState(fromExistingItem(item))}
                                className="min-h-9 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                Chỉnh sửa
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDelete(item)}
                                aria-label={`Xóa món ${item.name}`}
                                className="min-h-9 whitespace-nowrap rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                              >
                                Xóa
                              </button>
                            </>
                          ) : (
                            <span className="text-xs text-slate-400">Chỉ xem</span>
                          )}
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

      {/* Centered Horizontal Modal (Box Ngang) for Create / Edit Menu Item */}
      {modalState ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="breakfast-menu-modal-title"
        >
          <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h3
                id="breakfast-menu-modal-title"
                className="text-balance text-xl font-bold text-[#25483f]"
              >
                {modalState.mode === "create"
                  ? "Thêm món ăn sáng"
                  : "Chỉnh sửa món ăn sáng"}
              </h3>
              <button
                type="button"
                onClick={() => setModalState(null)}
                aria-label="Đóng hộp thoại"
                className="flex size-10 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              >
                <VsIcon name="close" className="text-xl" />
              </button>
            </div>

            <form
              onSubmit={handleSaveModal}
              className="flex-1 space-y-5 overflow-y-auto px-6 py-5"
            >
              {/* Language Switcher Tabs */}
              <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
                <button
                  type="button"
                  onClick={() => setModalState({ ...modalState, activeLocale: "vi" })}
                  className={`min-h-9 whitespace-nowrap rounded-lg px-3 text-sm font-semibold ${
                    modalState.activeLocale === "vi"
                      ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  Tiếng Việt (Chính)
                </button>
                {TRANSLATION_LOCALES.map(({ key, label }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setModalState({ ...modalState, activeLocale: key })}
                    className={`min-h-9 whitespace-nowrap rounded-lg px-3 text-sm font-semibold ${
                      modalState.activeLocale === key
                        ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                        : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {modalState.activeLocale === "vi" ? (
                <div className="grid gap-4 md:grid-cols-2">
                  <label className="block space-y-1.5 md:col-span-2">
                    <span className="text-sm font-semibold text-slate-700">
                      Tên món (Tiếng Việt) *
                    </span>
                    <input
                      type="text"
                      required
                      maxLength={160}
                      value={modalState.name}
                      onChange={(e) => setModalState({ ...modalState, name: e.target.value })}
                      placeholder="VD: Phở bò"
                      className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                    />
                  </label>
                  <label className="block space-y-1.5 md:col-span-2">
                    <span className="text-sm font-semibold text-slate-700">Mô tả ngắn</span>
                    <textarea
                      rows={2}
                      maxLength={600}
                      value={modalState.description}
                      onChange={(e) =>
                        setModalState({ ...modalState, description: e.target.value })
                      }
                      placeholder="Mô tả ngắn..."
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                    />
                  </label>
                </div>
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  <label className="block space-y-1.5 md:col-span-2">
                    <span className="text-sm font-semibold text-slate-700">
                      Tên món ({TRANSLATION_LOCALES.find((l) => l.key === modalState.activeLocale)?.label})
                    </span>
                    <input
                      type="text"
                      maxLength={160}
                      value={modalState.translations[modalState.activeLocale].name}
                      onChange={(e) =>
                        setModalState({
                          ...modalState,
                          translations: {
                            ...modalState.translations,
                            [modalState.activeLocale]: {
                              ...modalState.translations[
                                modalState.activeLocale as BreakfastTranslationLocale
                              ],
                              name: e.target.value,
                            },
                          },
                        })
                      }
                      placeholder="VD: Traditional Beef Pho"
                      className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                    />
                  </label>
                  <label className="block space-y-1.5 md:col-span-2">
                    <span className="text-sm font-semibold text-slate-700">Mô tả bản dịch</span>
                    <textarea
                      rows={2}
                      maxLength={600}
                      value={modalState.translations[modalState.activeLocale].description}
                      onChange={(e) =>
                        setModalState({
                          ...modalState,
                          translations: {
                            ...modalState.translations,
                            [modalState.activeLocale]: {
                              ...modalState.translations[
                                modalState.activeLocale as BreakfastTranslationLocale
                              ],
                              description: e.target.value,
                            },
                          },
                        })
                      }
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                    />
                  </label>
                </div>
              )}

              {/* Price, Max Qty, Sort Order */}
              <div className="grid gap-4 sm:grid-cols-3">
                <label className="block space-y-1.5">
                  <span className="text-sm font-semibold text-slate-700">
                    Giá (VND · 0 = Kèm phòng)
                  </span>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={modalState.price}
                    onChange={(e) => setModalState({ ...modalState, price: e.target.value })}
                    className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 text-sm text-slate-900"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-sm font-semibold text-slate-700">Tối đa suất / đơn</span>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={modalState.maxQuantityPerOrder}
                    onChange={(e) =>
                      setModalState({ ...modalState, maxQuantityPerOrder: e.target.value })
                    }
                    className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 text-sm text-slate-900"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-sm font-semibold text-slate-700">Thứ tự hiển thị</span>
                  <input
                    type="number"
                    min={0}
                    value={modalState.sortOrder}
                    onChange={(e) => setModalState({ ...modalState, sortOrder: e.target.value })}
                    className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 text-sm text-slate-900"
                  />
                </label>
              </div>

              {/* Image Upload + Dietary + Open for Guest QR */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <span className="block text-sm font-semibold text-slate-700">
                    Ảnh món ăn (tùy chọn)
                  </span>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <div className="flex items-center gap-3 rounded-xl border border-slate-300 bg-slate-50/70 p-2.5">
                    <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white text-slate-400">
                      {modalState.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={modalState.imageUrl}
                          alt={modalState.name || "Ảnh món ăn"}
                          className="size-full object-cover"
                        />
                      ) : (
                        <VsIcon name="image" className="text-2xl" />
                      )}
                    </div>
                    <div className="flex flex-1 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isUploadingMenuMedia}
                        onClick={() => fileInputRef.current?.click()}
                        className="min-h-9 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-60"
                      >
                        {isUploadingMenuMedia
                          ? "Đang tải lên..."
                          : modalState.imageUrl
                            ? "Đổi ảnh"
                            : "Tải ảnh lên"}
                      </button>
                      {modalState.imageUrl ? (
                        <button
                          type="button"
                          onClick={() => setModalState({ ...modalState, imageUrl: "" })}
                          className="min-h-9 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                        >
                          Xóa ảnh
                        </button>
                      ) : (
                        <span className="text-xs text-slate-500">JPG, PNG, WEBP</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-col justify-between gap-3">
                  <label className="block space-y-1.5">
                    <span className="text-sm font-semibold text-slate-700">
                      Nhãn chế độ ăn (tùy chọn)
                    </span>
                    <input
                      type="text"
                      value={modalState.dietaryTagsInput}
                      onChange={(e) =>
                        setModalState({ ...modalState, dietaryTagsInput: e.target.value })
                      }
                      placeholder="VD: Chay, Không cay"
                      className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 text-sm text-slate-900"
                    />
                  </label>

                  <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/50 px-3.5">
                    <input
                      type="checkbox"
                      checked={modalState.isAvailableToday}
                      onChange={(e) =>
                        setModalState({ ...modalState, isAvailableToday: e.target.checked })
                      }
                      className="size-4 accent-emerald-600"
                    />
                    <span className="text-sm font-semibold text-emerald-900">
                      Mở bán (hiển thị trên QR khách)
                    </span>
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setModalState(null)}
                  className="min-h-11 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  disabled={isCreatingMenuItem || isUpdatingMenuItem || isUploadingMenuMedia}
                  className="min-h-11 whitespace-nowrap rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white shadow-xs shadow-emerald-600/20 hover:bg-emerald-500 disabled:opacity-60"
                >
                  {isCreatingMenuItem || isUpdatingMenuItem ? "Đang lưu..." : "Lưu món ăn"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {isSheetModalOpen ? (
        <BreakfastGoogleSheetsModal
          hotelId={hotelId}
          defaultGoogleSheetId={data?.googleSheetId}
          onClose={() => setIsSheetModalOpen(false)}
        />
      ) : null}
    </div>
  );
}
