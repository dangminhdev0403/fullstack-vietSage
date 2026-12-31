"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { VsBottomNav } from "../../_components/vs-bottom-nav";
import { VsIcon } from "../../_components/vs-icon";
import { VsTopBar } from "../../_components/vs-top-bar";
import { quoteBreakfast } from "@/features/breakfast/utils/breakfast-quote";
import { useGuestBreakfast } from "@/features/breakfast/hooks/use-guest-breakfast";
import type {
  BreakfastDeliveryMode,
  BreakfastOrderStatus,
} from "@/features/breakfast/types/breakfast-contract";
import { formatYmdDisplay, formatYmdShort } from "@/features/breakfast/utils/breakfast-display";
import { GuestAccessRequiredState } from "@/features/guest-os/components/shared/guest-access-required-state";
import { useGuestI18n } from "@/features/guest-os/i18n/use-guest-i18n";
import { useGuestStore, useGuestStoreHydrated } from "@/features/guest-os/store/guest-store";
import {
  HOTEL_BREAKFAST_ORDERING,
  hasHotelFeature,
} from "@/features/hotel-features/hotel-features";
import { showConfirmDialog, showErrorAlert, showSuccessAlert } from "@/libs/swal";

function formatCutoffClock(iso: string, intlLocale: string, timeZone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(intlLocale, {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
  });
}

function getGuestStatusKey(status: BreakfastOrderStatus): string {
  switch (status) {
    case "SUBMITTED":
      return "breakfast.statusSubmitted";
    case "CONFIRMED":
      return "breakfast.statusConfirmed";
    case "SERVED":
      return "breakfast.statusServed";
    case "CANCELLED":
      return "breakfast.statusCancelled";
    case "NO_SHOW":
      return "breakfast.statusNoShow";
  }
}

export default function GuestBreakfastPage() {
  const router = useRouter();
  const { locale, intlLocale, t } = useGuestI18n();
  const isHydrated = useGuestStoreHydrated();
  const sessionToken = useGuestStore((state) => state.sessionToken);
  const hotel = useGuestStore((state) => state.hotel);
  const room = useGuestStore((state) => state.room);

  const isFeatureEnabled = hasHotelFeature(hotel?.enabledFeatures, HOTEL_BREAKFAST_ORDERING);

  const [selectedServiceDate, setSelectedServiceDate] = useState<string | undefined>(undefined);
  const [servingSlot, setServingSlot] = useState("");
  const [deliveryMode, setDeliveryMode] = useState<BreakfastDeliveryMode>("RESTAURANT");
  const [guestNote, setGuestNote] = useState("");
  const [quantities, setQuantities] = useState<Record<string, number>>({});

  useEffect(() => {
    if (isHydrated && sessionToken && !isFeatureEnabled) {
      router.replace("/g/services");
    }
  }, [isHydrated, sessionToken, isFeatureEnabled, router]);

  const {
    data,
    dataUpdatedAt,
    isLoading,
    isError,
    error,
    refetch,
    submitOrder,
    isSubmitting,
    cancelOrder,
    isCancelling,
  } = useGuestBreakfast({
    sessionToken,
    locale,
    serviceDate: selectedServiceDate,
    enabled: Boolean(isHydrated && sessionToken && isFeatureEnabled),
  });

  const [syncedKey, setSyncedKey] = useState("");
  const [editingKey, setEditingKey] = useState("");
  const [clock, setClock] = useState(0);
  const current = data?.currentOrder;
  const formKey = data ? [data.selectedServiceDate, current?.id, current?.updatedAt].join("/") : "";
  const activeServiceDate = data?.selectedServiceDate ?? selectedServiceDate ?? "";
  const slots =
    data?.eligibleDates.find((opt) => opt.serviceDate === activeServiceDate)?.slots ?? [];
  const existingOrder =
    current && !current.withdrawn && current.status !== "CANCELLED" ? current : null;
  const serverNow = Math.max(Date.parse(data?.serverNow ?? "") || 0, clock);
  const menuItems = data?.menuItems ?? [];

  useEffect(() => {
    if (!data) return;
    const now = () => Date.parse(data.serverNow) + Math.max(0, Date.now() - dataUpdatedAt);
    const deadlines = [...Object.values(data.slotCutoffs), data.currentOrder?.lockAt]
      .filter((value): value is string => !!value)
      .map((value) => Date.parse(value))
      .sort((a, b) => a - b);
    let timeout: ReturnType<typeof setTimeout>;
    const check = () => {
      clearTimeout(timeout);
      const instant = now();
      setClock(instant);
      const next = deadlines.find((t) => t > instant);
      if (next) timeout = setTimeout(check, next - instant + 1);
    };
    timeout = setTimeout(check, 0);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange", check);
    };
  }, [data, dataUpdatedAt]);

  if (data && formKey !== syncedKey) {
    setSyncedKey(formKey);
    setEditingKey("");
    const firstOpen = slots.find((slot) => Date.parse(data.slotCutoffs[slot]) > serverNow);
    setServingSlot(existingOrder?.servingSlot ?? firstOpen ?? slots[0] ?? "");
    setDeliveryMode(
      existingOrder?.deliveryMode ??
        (data.config.allowRestaurantDineIn ? "RESTAURANT" : "ROOM_DELIVERY"),
    );
    setGuestNote(existingOrder?.guestNote ?? "");
    setQuantities(
      Object.fromEntries(
        (existingOrder?.items ?? []).flatMap((item) =>
          item.menuItemId && menuItems.some((menu) => menu.id === item.menuItemId)
            ? [[item.menuItemId, item.quantity]]
            : [],
        ),
      ),
    );
  }

  const visibleDates =
    data?.eligibleDates.filter(
      (opt) =>
        opt.canOrder ||
        data.orders.some((order) => order.serviceDate === opt.serviceDate && !order.withdrawn),
    ) ?? [];
  const slotOpen = (slot: string) =>
    !!data && slots.includes(slot) && Date.parse(data.slotCutoffs[slot]) > serverNow;
  const dateOpen = Boolean(data?.canOrderSelectedDate && slots.some(slotOpen));
  const orderOpen =
    !existingOrder || (existingOrder.canModify && Date.parse(existingOrder.lockAt) > serverNow);
  const canEdit = dateOpen && orderOpen && (!existingOrder || editingKey === formKey);
  const deadline = [existingOrder?.lockAt, data?.slotCutoffs[servingSlot] ?? data?.cutoffAt]
    .filter((time): time is string => !!time)
    .sort()[0];
  const totals = {
    ...quoteBreakfast(menuItems, quantities, data?.allowance ?? 0, data?.config.includedValue ?? 0),
    currency: "VND",
  };
  const orderChanged =
    !existingOrder ||
    existingOrder.servingSlot !== servingSlot ||
    existingOrder.deliveryMode !== deliveryMode ||
    (existingOrder.guestNote ?? "") !== guestNote.trim() ||
    existingOrder.totalPortions !== totals.portions ||
    existingOrder.items.some(
      (item) => !item.menuItemId || quantities[item.menuItemId] !== item.quantity,
    );
  const unavailable = existingOrder?.items.some(
    (item) => !menuItems.some((menu) => menu.id === item.menuItemId),
  );
  const previous = data?.orders
    .filter(
      (order) =>
        order.serviceDate < activeServiceDate &&
        !order.withdrawn &&
        ["CONFIRMED", "SERVED"].includes(order.status),
    )
    .at(-1);
  const canReuse = previous?.items.every((item) =>
    menuItems.some(
      (menu) => menu.id === item.menuItemId && menu.maxQuantityPerOrder >= item.quantity,
    ),
  );

  if (!isHydrated) {
    return <div className="min-h-screen bg-[#f8f4ea]" />;
  }

  if (!sessionToken) {
    return (
      <GuestAccessRequiredState icon={<VsIcon name="qr_code_scanner" className="text-3xl" />} />
    );
  }

  if (!isFeatureEnabled) {
    return <div className="min-h-screen bg-[#f8f4ea]" />;
  }

  const adjustQuantity = (menuItemId: string, delta: number, maxQty: number) => {
    if (!canEdit) return;
    setQuantities((prev) => {
      const next = Math.max(0, Math.min(maxQty, (prev[menuItemId] ?? 0) + delta));
      if (next === 0) {
        const clone = { ...prev };
        delete clone[menuItemId];
        return clone;
      }
      return { ...prev, [menuItemId]: next };
    });
  };

  const handleConfirm = async () => {
    if (!data || !canEdit || !slotOpen(servingSlot) || !orderChanged) return;
    const items = Object.entries(quantities)
      .filter(([id, qty]) => qty > 0 && menuItems.some((item) => item.id === id))
      .map(([menuItemId, quantity]) => ({
        menuItemId,
        quantity,
        itemNote: existingOrder?.items.find((item) => item.menuItemId === menuItemId)?.itemNote,
      }));

    if (items.length === 0) return;

    const totalText =
      totals.amount > 0
        ? `${totals.amount.toLocaleString(intlLocale)} ${totals.currency}`
        : t("breakfast.freeSummary");

    const { isConfirmed } = await showConfirmDialog({
      icon: "question",
      title: t("breakfast.submitConfirmTitle"),
      text: t("breakfast.submitConfirmMessage", {
        date: formatYmdDisplay(activeServiceDate),
        slot: servingSlot,
        count: totals.portions,
        total: totalText,
      }),
      confirmText: t("common.confirm"),
      cancelText: t("common.cancel"),
    });
    if (!isConfirmed) return;

    try {
      await submitOrder({
        expectedUpdatedAt: current?.updatedAt ?? null,
        expectedTotalAmount: totals.amount,
        serviceDate: activeServiceDate,
        servingSlot,
        deliveryMode,
        guestNote: guestNote.trim() || null,
        items,
      });
      setSelectedServiceDate(activeServiceDate);
      await showSuccessAlert(
        t("breakfast.savedTitle"),
        t("breakfast.savedMessage", { date: formatYmdDisplay(activeServiceDate) }),
      );
    } catch (err) {
      void refetch();
      await showErrorAlert(t("breakfast.loadError"), err);
    }
  };

  const handleCancelOrder = async () => {
    if (!existingOrder?.canCancel || !orderOpen) return;
    const { isConfirmed } = await showConfirmDialog({
      title: t("breakfast.cancelConfirmTitle"),
      text: t("breakfast.cancelConfirmMessage", {
        date: formatYmdDisplay(existingOrder.serviceDate),
      }),
      confirmText: t("common.confirm"),
      cancelText: t("common.close"),
    });
    if (!isConfirmed) return;

    try {
      await cancelOrder(existingOrder.id, existingOrder.updatedAt);
      await showSuccessAlert(t("breakfast.cancelledTitle"), t("breakfast.cancelledMessage"));
    } catch (err) {
      void refetch();
      await showErrorAlert(t("breakfast.loadError"), err);
    }
  };

  const roomLabel = room?.roomNumber
    ? t("common.roomNumber", { room: room.roomNumber })
    : t("home.roomFallback");

  return (
    <div className="vs-page-shell vs-guest-readable vs-safe-bottom min-h-screen overflow-x-hidden bg-[#f8f4ea] text-[#18211d]">
      <VsTopBar
        showLeftControl={false}
        rightMode="icons"
        rightLabel={roomLabel}
        languageBadge={locale}
      />

      <main className="mx-auto max-w-2xl space-y-5 px-4 pt-20 pb-44 md:pb-32">
        {/* Hero Header Card */}
        <header className="relative overflow-hidden rounded-[28px] border border-[#25483f]/10 bg-[#fffdfa] p-5 shadow-[0_20px_50px_rgba(31,61,53,0.08)] sm:p-6">
          <div className="absolute inset-x-0 top-0 h-1 bg-[linear-gradient(90deg,#25483f,#d7bd61,#25483f)]" />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="vs-display text-balance text-2xl font-semibold text-[#18211d] sm:text-3xl">
              {t("breakfast.title")}
            </h1>
            <span className="whitespace-nowrap rounded-full border border-[#25483f]/15 bg-[#f8f4ea] px-3 py-1 text-sm font-semibold text-[#25483f]">
              {roomLabel}
              {data ? ` · ${t("breakfast.guestsBadge", { count: data.stayGuestCount })}` : ""}
            </span>
          </div>

          {/* Date Selector Pills */}
          {visibleDates.length > 0 ? (
            <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
              {visibleDates.map((option) => {
                const isSelected = option.serviceDate === activeServiceDate;
                const hasOrder = Boolean(
                  data?.orders.some(
                    (o) => o.serviceDate === option.serviceDate && o.status !== "CANCELLED",
                  ),
                );
                return (
                  <button
                    key={option.serviceDate}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedServiceDate(option.serviceDate)}
                    className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-sm font-semibold transition-colors ${
                      isSelected
                        ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                        : "border-[#25483f]/15 bg-white text-[#4a554e] hover:border-[#25483f]/30"
                    }`}
                  >
                    <span>{formatYmdShort(option.serviceDate)}</span>
                    {hasOrder ? (
                      <VsIcon name="check_circle" className="text-base text-emerald-600" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          ) : null}

          {data &&
          deadline &&
          data.config.isActive &&
          (!existingOrder || ["SUBMITTED", "CONFIRMED"].includes(existingOrder.status)) ? (
            <div
              role="status"
              className="mt-4 flex items-center gap-2 text-pretty text-sm font-semibold text-amber-900"
            >
              <VsIcon name="schedule" className="text-base" />
              <span>
                {t(
                  dateOpen && orderOpen && slotOpen(servingSlot)
                    ? "breakfast.cutoffOpen"
                    : "breakfast.cutoffClosed",
                  {
                    time: formatCutoffClock(deadline, intlLocale, data.timezone),
                  },
                )}
              </span>
            </div>
          ) : null}

          {data?.config.defaultNotice ? (
            <p className="mt-3 rounded-xl bg-[#f8f4ea] px-3.5 py-2.5 text-pretty text-sm text-[#4a554e]">
              {data.config.defaultNotice}
            </p>
          ) : null}
        </header>

        {isLoading ? (
          <div className="space-y-3" aria-busy="true">
            <div className="h-32 animate-pulse rounded-3xl bg-white/70" />
            <div className="h-28 animate-pulse rounded-3xl bg-white/70" />
            <div className="h-28 animate-pulse rounded-3xl bg-white/70" />
          </div>
        ) : isError ? (
          <div
            role="alert"
            className="rounded-3xl border border-rose-200 bg-rose-50 p-6 text-center text-sm text-rose-800"
          >
            <p className="font-semibold">{t("breakfast.loadError")}</p>
            <p className="mt-1 text-pretty">{error instanceof Error ? error.message : ""}</p>
            <button
              type="button"
              onClick={() => void refetch()}
              className="mt-4 min-h-11 whitespace-nowrap rounded-full border border-rose-300 bg-white px-5 text-sm font-semibold text-rose-700"
            >
              {t("common.retry")}
            </button>
          </div>
        ) : data ? (
          <>
            {current && !current.withdrawn ? (
              <section
                className="space-y-3 rounded-2xl border border-emerald-200 bg-white p-4 text-base text-[#18211d]"
                aria-live="polite"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-balance font-semibold">
                    {t(getGuestStatusKey(current.status))}
                  </h2>
                  <span className="text-sm">
                    {formatYmdDisplay(current.serviceDate)} · {current.servingSlot}
                  </span>
                </div>
                <p className="text-sm">
                  {t(
                    current.deliveryMode === "RESTAURANT"
                      ? "breakfast.dineIn"
                      : "breakfast.roomDelivery",
                  )}
                </p>
                {current.items.map((item) => (
                  <div key={item.id} className="flex justify-between gap-3">
                    <span className="min-w-0 break-words">
                      {item.quantity} ×{" "}
                      {menuItems.find(
                        (menu) => menu.id === item.menuItemId && menu.baseName === item.itemName,
                      )?.name ?? item.itemName}
                    </span>
                    <span className="whitespace-nowrap tabular-nums">
                      {item.lineTotal.toLocaleString(intlLocale)} {current.currency}
                    </span>
                  </div>
                ))}
                {current.includedAmount > 0 && (
                  <p>
                    {t("breakfast.covered", { count: current.includedPortions })} · −
                    {current.includedAmount.toLocaleString(intlLocale)} {current.currency}
                  </p>
                )}
                {current.guestNote && (
                  <p className="break-words text-pretty text-sm">{current.guestNote}</p>
                )}
                {current.cancelReason && (
                  <p className="break-words text-pretty text-rose-800">{current.cancelReason}</p>
                )}
                {existingOrder && current.status !== "NO_SHOW" && (
                  <p className="border-t border-slate-200 pt-3 font-semibold">
                    {t("breakfast.roomCharge")} · {current.totalAmount.toLocaleString(intlLocale)}{" "}
                    {current.currency}
                  </p>
                )}
                {existingOrder && orderOpen && dateOpen && (
                  <div className="flex flex-wrap gap-2">
                    {!canEdit && (
                      <button
                        type="button"
                        disabled={isCancelling || isSubmitting}
                        onClick={() => setEditingKey(formKey)}
                        className="min-h-11 rounded-xl bg-emerald-800 px-4 font-semibold text-white"
                      >
                        {t("breakfast.updateAction")}
                      </button>
                    )}
                    {current.canCancel && (
                      <button
                        type="button"
                        disabled={isCancelling || isSubmitting}
                        onClick={() => void handleCancelOrder()}
                        className="min-h-11 rounded-xl border border-rose-200 px-4 font-semibold text-rose-800"
                      >
                        {t("breakfast.cancelOrder")}
                      </button>
                    )}
                  </div>
                )}
                {canEdit && current.status === "CONFIRMED" && (
                  <p className="text-pretty text-sm text-amber-900">{t("breakfast.reapprove")}</p>
                )}
                {canEdit && unavailable && (
                  <p role="alert" className="text-pretty text-sm text-amber-900">
                    {t("breakfast.unavailable")}
                  </p>
                )}
              </section>
            ) : null}
            {!data.config.isActive && <p className="text-pretty">{t("breakfast.pausedNotice")}</p>}
            {canEdit && (
              <>
                {data.allowance > 0 && (
                  <p className="text-pretty font-semibold text-emerald-900">
                    {t("breakfast.allowance", { count: data.allowance })}
                    {data.config.includedValue > 0 && (
                      <> · {data.config.includedValue.toLocaleString(intlLocale)} VND</>
                    )}
                  </p>
                )}
                {!existingOrder && previous && canReuse && (
                  <button
                    type="button"
                    className="min-h-11 rounded-xl border border-emerald-700 px-4 font-semibold text-emerald-900"
                    onClick={() => {
                      setQuantities(
                        Object.fromEntries(
                          previous.items.flatMap((item) =>
                            item.menuItemId ? [[item.menuItemId, item.quantity]] : [],
                          ),
                        ),
                      );
                      setGuestNote(previous.guestNote ?? "");
                    }}
                  >
                    {t("breakfast.reuse", { date: formatYmdShort(previous.serviceDate) })}
                  </button>
                )}
                {/* Serving Slot & Delivery Mode Card */}
                <section className="space-y-4 rounded-[24px] border border-[#25483f]/10 bg-[#fffdfa] p-5 shadow-2xs">
                  <div>
                    <h2 className="text-sm font-bold text-[#25483f]">
                      {t("breakfast.servingSlot")}
                    </h2>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {slots.map((slot) => {
                        const active = servingSlot === slot;
                        return (
                          <button
                            key={slot}
                            type="button"
                            disabled={!canEdit || !slotOpen(slot)}
                            aria-pressed={active}
                            onClick={() => setServingSlot(slot)}
                            className={`min-h-11 whitespace-nowrap rounded-xl border px-3.5 text-sm font-semibold transition-colors disabled:opacity-60 ${
                              active
                                ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                            }`}
                          >
                            {slot}
                            {!slotOpen(slot) && " 🔒"}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {data.config.allowRestaurantDineIn && data.config.allowRoomDelivery ? (
                    <div>
                      <h2 className="text-sm font-bold text-[#25483f]">
                        {t("breakfast.deliveryMode")}
                      </h2>
                      <div className="mt-2.5 grid grid-cols-2 gap-2 rounded-2xl bg-[#f1ece0] p-1">
                        {(
                          [
                            {
                              key: "RESTAURANT",
                              label: t("breakfast.dineIn"),
                              icon: "restaurant",
                            },
                            {
                              key: "ROOM_DELIVERY",
                              label: t("breakfast.roomDelivery"),
                              icon: "room_service",
                            },
                          ] as const
                        ).map((mode) => {
                          const active = deliveryMode === mode.key;
                          return (
                            <button
                              key={mode.key}
                              type="button"
                              disabled={!canEdit}
                              onClick={() => setDeliveryMode(mode.key)}
                              className={`inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-3 text-sm font-semibold transition-all disabled:opacity-60 ${
                                active
                                  ? "bg-white text-emerald-800 shadow-xs ring-1 ring-emerald-200"
                                  : "text-[#5e6a62]"
                              }`}
                            >
                              <VsIcon name={mode.icon} className="text-lg" />
                              <span>{mode.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                </section>

                {/* Menu Items List */}
                {menuItems.length === 0 ? (
                  <div className="rounded-3xl border border-[#25483f]/10 bg-[#fffdfa] p-8 text-center text-sm text-[#5e6a62]">
                    {t("breakfast.emptyMenu")}
                  </div>
                ) : (
                  <section className="space-y-3" aria-label={t("breakfast.title")}>
                    {menuItems.map((item) => {
                      const qty = quantities[item.id] ?? 0;
                      const isFree = item.price <= 0;
                      return (
                        <article
                          key={item.id}
                          className={`flex items-center gap-3.5 rounded-[22px] border bg-[#fffdfa] p-3.5 transition-all ${
                            qty > 0
                              ? "border-emerald-500/60 shadow-[0_10px_28px_rgba(5,150,105,0.10)]"
                              : "border-[#25483f]/10 shadow-2xs"
                          }`}
                        >
                          <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-[#f1ece0] text-[#7a887f]">
                            {item.imageUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={item.imageUrl}
                                alt={item.name}
                                className="size-full object-cover"
                              />
                            ) : (
                              <VsIcon name="restaurant" className="text-3xl" />
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <h3 className="text-balance text-base font-bold text-[#18211d]">
                              {item.name}
                            </h3>
                            {item.description ? (
                              <p className="mt-0.5 line-clamp-2 text-pretty text-sm leading-5 text-[#5e6a62]">
                                {item.description}
                              </p>
                            ) : null}
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <span
                                className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-sm font-semibold ${
                                  isFree
                                    ? "bg-emerald-50 text-emerald-700"
                                    : "bg-amber-50 text-amber-800"
                                }`}
                              >
                                {isFree
                                  ? t("breakfast.includedFree")
                                  : `+${item.price.toLocaleString(intlLocale)} ${item.currency}`}
                              </span>
                              {item.dietaryTags.slice(0, 1).map((tag) => (
                                <span
                                  key={tag}
                                  className="whitespace-nowrap rounded-full bg-[#f1ece0] px-2.5 py-0.5 text-sm font-medium text-[#5e6a62]"
                                >
                                  {tag}
                                </span>
                              ))}
                            </div>
                          </div>

                          <div className="shrink-0">
                            {qty > 0 ? (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={!canEdit}
                                  onClick={() =>
                                    adjustQuantity(item.id, -1, item.maxQuantityPerOrder)
                                  }
                                  aria-label={`${t("services.quantityDecrease")} ${item.name}`}
                                  className="flex size-11 items-center justify-center rounded-full border border-slate-300 bg-white text-base font-bold text-slate-700 disabled:opacity-40"
                                >
                                  −
                                </button>
                                <span className="w-5 text-center text-sm font-bold text-[#18211d]">
                                  {qty}
                                </span>
                                <button
                                  type="button"
                                  disabled={!canEdit || qty >= item.maxQuantityPerOrder}
                                  onClick={() =>
                                    adjustQuantity(item.id, 1, item.maxQuantityPerOrder)
                                  }
                                  aria-label={`${t("services.quantityIncrease")} ${item.name}`}
                                  className="flex size-11 items-center justify-center rounded-full bg-emerald-600 text-base font-bold text-white hover:bg-emerald-500 disabled:opacity-40"
                                >
                                  +
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={!canEdit}
                                onClick={() => adjustQuantity(item.id, 1, item.maxQuantityPerOrder)}
                                className="min-h-11 whitespace-nowrap rounded-full bg-emerald-600 px-4 text-sm font-semibold text-white shadow-xs shadow-emerald-600/20 hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                + {t("breakfast.selectItem")}
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </section>
                )}

                {/* Special Kitchen Note */}
                <section className="rounded-[24px] border border-[#25483f]/10 bg-[#fffdfa] p-5 shadow-2xs">
                  <label className="block space-y-2">
                    <span className="text-sm font-bold text-[#25483f]">
                      {t("breakfast.noteLabel")}
                    </span>
                    <textarea
                      rows={2}
                      maxLength={500}
                      disabled={!canEdit}
                      value={guestNote}
                      onChange={(e) => setGuestNote(e.target.value)}
                      placeholder={t("breakfast.notePlaceholder")}
                      className="w-full rounded-2xl border border-[#25483f]/15 bg-white px-4 py-3 text-sm text-[#18211d] placeholder:text-[#7a887f] focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 disabled:bg-slate-50"
                    />
                  </label>
                </section>
              </>
            )}
          </>
        ) : null}
      </main>

      {/* Sticky Confirm Bar above Bottom Nav */}
      {data && !isError && canEdit && totals.portions > 0 && orderChanged ? (
        <div className="fixed inset-x-0 bottom-[76px] z-30 px-4 md:bottom-6">
          <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-white/95 px-4 py-3 shadow-[0_16px_40px_rgba(31,61,53,0.16)] backdrop-blur-md">
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#18211d]">
                {t("breakfast.roomCharge")} ·{" "}
                {t("breakfast.selectedSummary", { count: totals.portions })}
              </p>
              {totals.includedPortions > 0 && (
                <p className="text-sm text-emerald-900">
                  {t("breakfast.covered", { count: totals.includedPortions })} · −
                  {totals.includedAmount.toLocaleString(intlLocale)} VND
                </p>
              )}
              <p className="text-base font-semibold text-emerald-800">
                {totals.amount > 0
                  ? `${totals.amount.toLocaleString(intlLocale)} ${totals.currency}`
                  : t("breakfast.freeSummary")}
              </p>
            </div>
            <button
              type="button"
              disabled={isSubmitting || isCancelling || !slotOpen(servingSlot)}
              onClick={() => void handleConfirm()}
              className="min-h-11 shrink-0 whitespace-nowrap rounded-full bg-emerald-600 px-6 text-sm font-bold text-white shadow-sm shadow-emerald-600/25 transition-colors hover:bg-emerald-500 disabled:opacity-60"
            >
              {isSubmitting
                ? t("breakfast.submitting")
                : existingOrder
                  ? t("breakfast.updateAction")
                  : t("breakfast.confirmAction")}
            </button>
          </div>
        </div>
      ) : null}

      <VsBottomNav active="breakfast" />
    </div>
  );
}
