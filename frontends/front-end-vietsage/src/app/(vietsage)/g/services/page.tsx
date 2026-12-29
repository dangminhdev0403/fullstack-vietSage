"use client";

import {
  type FormEvent,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useUrlTabState } from "@/core/navigation/use-url-tab-state";
import { toast } from "sonner";
import { extractErrorRequestId, SwalVietSage } from "@/libs/swal";
import { formatSupportLookupCode } from "@/core/http/request-id";

import { VsBottomNav } from "../../_components/vs-bottom-nav";
import { VsIcon } from "../../_components/vs-icon";
import { VsTopBar } from "../../_components/vs-top-bar";
import { GuestReveal } from "@/features/guest-os/components/motion/guest-reveal";
import { GuestAccessRequiredState } from "@/features/guest-os/components/shared/guest-access-required-state";
import {
  GuestCategoryChips,
  type CategoryChipItem,
} from "@/features/guest-os/components/services/guest-category-chips";
import {
  GuestDiscoveryTabs,
  type GuestDiscoveryTabKey,
} from "@/features/guest-os/components/services/guest-discovery-tabs";
import { GuestDiscoverySearch } from "@/features/guest-os/components/services/guest-discovery-search";
import { GuestRequestSheet } from "@/features/guest-os/components/services/guest-request-sheet";
import { GuestServiceEmptyState } from "@/features/guest-os/components/services/guest-service-empty-state";
import { GuestServiceErrorState } from "@/features/guest-os/components/services/guest-service-error-state";
import { GuestServiceList } from "@/features/guest-os/components/services/guest-service-list";
import { GuestServiceSkeleton } from "@/features/guest-os/components/services/guest-service-skeleton";
import { GuestServicesHeader } from "@/features/guest-os/components/services/guest-services-header";
import { useGuestI18n } from "@/features/guest-os/i18n/use-guest-i18n";
import { guestOsService } from "@/features/guest-os/service/guest-os-service-instance";
import {
  useGuestStore,
  useGuestStoreHydrated,
} from "@/features/guest-os/store/guest-store";
import {
  HOTEL_BREAKFAST_ORDERING,
  hasHotelFeature,
} from "@/features/hotel-features/hotel-features";
import type {
  CreateGuestRequestInput,
  GuestPortalRequestPriority,
  GuestServiceCategory,
  GuestServiceItem,
} from "@/features/guest-os/types/guest-os-contract";
import { GuestCatalogRequestGuard } from "@/features/guest-os/utils/guest-catalog-request-guard";
import { adaptGuestServiceCatalog } from "@/features/guest-os/utils/guest-service-catalog";
import { getGuestFriendlyErrorMessage } from "@/features/guest-os/utils/guest-os-errors";
import { GUEST_REQUEST_REALTIME_BROWSER_EVENT } from "@/features/request-realtime/guest-request-realtime-notifier";
import { GuestMarketplace } from "@/features/marketplace/components/guest-marketplace";

type GuestTranslator = ReturnType<typeof useGuestI18n>["t"];

const GUEST_DISCOVERY_TAB_VALUES = ["hotel", "external"] as const satisfies readonly GuestDiscoveryTabKey[];

function getServicePrice(
  service: GuestServiceItem,
  t: GuestTranslator,
  intlLocale: string,
): string {
  if (
    service.price === null ||
    service.price === undefined ||
    service.price === ""
  )
    return t("services.priceContact");
  const numericPrice =
    typeof service.price === "number" ? service.price : Number(service.price);
  const formattedPrice = Number.isFinite(numericPrice)
    ? numericPrice.toLocaleString(intlLocale)
    : String(service.price);
  return service.currency
    ? `${formattedPrice} ${service.currency}`
    : formattedPrice;
}

function getQuantityHint(
  service: GuestServiceItem,
  t: GuestTranslator,
): string | null {
  if (!service.quantityEnabled) return null;
  return service.maxQuantity === null
    ? t("services.quantityMinimum", { min: service.minQuantity })
    : `${service.minQuantity}-${service.maxQuantity}`;
}

function buildGuestRequestPayload({
  service,
  quantity,
  note,
  urgent = false,
}: {
  service: GuestServiceItem;
  quantity?: number;
  note?: string;
  urgent?: boolean;
}): CreateGuestRequestInput {
  return {
    serviceItemId: service.id,
    ...(service.quantityEnabled ? { quantity } : {}),
    ...(note?.trim() ? { description: note.trim() } : {}),
    priority: urgent ? "URGENT" : "NORMAL",
  };
}

function validateQuantity(
  service: GuestServiceItem,
  t: GuestTranslator,
  quantity?: number,
): true | string {
  if (!service.quantityEnabled) return true;
  if (quantity === undefined) return t("services.quantityRequired");
  if (quantity < service.minQuantity)
    return t("services.minQuantity", { min: service.minQuantity });
  if (service.maxQuantity !== null && quantity > service.maxQuantity)
    return t("services.maxQuantity", { max: service.maxQuantity });
  return true;
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>'"]/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[
        character
      ] ?? character,
  );
}

function buildConfirmHtml(
  service: GuestServiceItem,
  note: string,
  t: GuestTranslator,
  quantity: number,
  intlLocale: string,
): string {
  const numericPrice =
    service.price === null || service.price === undefined || service.price === ""
      ? null
      : Number(service.price);
  const quantityLine = service.quantityEnabled
    ? `<section class="vs-service-confirm-item"><span class="vs-service-confirm-bullet">&bull;</span><span class="vs-service-confirm-label">${escapeHtml(t("services.quantityLabel"))}</span><p class="vs-service-confirm-copy">${quantity}</p></section>`
    : "";
  const totalLine =
    numericPrice !== null && Number.isFinite(numericPrice) && service.quantityEnabled
      ? ` · ${t("services.totalPrice")}: ${(numericPrice * quantity).toLocaleString(intlLocale)}${service.currency ? ` ${service.currency}` : ""}`
      : "";
  const priceLine = `<section class="vs-service-confirm-item"><span class="vs-service-confirm-bullet">&bull;</span><span class="vs-service-confirm-label">${escapeHtml(t("services.priceLabel"))}</span><p class="vs-service-confirm-copy">${escapeHtml(getServicePrice(service, t, intlLocale))}${escapeHtml(totalLine)}</p></section>`;
  const noteLine = note.trim()
    ? `<section class="vs-service-confirm-item"><span class="vs-service-confirm-bullet">&bull;</span><span class="vs-service-confirm-label">${escapeHtml(t("services.noteLabel"))}</span><p class="vs-service-confirm-copy">${escapeHtml(note.trim())}</p></section>`
    : "";
  return `<div class="vs-service-confirm-content"><section class="vs-service-confirm-item"><span class="vs-service-confirm-bullet">&bull;</span><span class="vs-service-confirm-label">${escapeHtml(t("services.serviceLabel"))}</span><p class="vs-service-confirm-service">${escapeHtml(service.name)}</p></section>${quantityLine}${priceLine}${noteLine}</div>`;
}

function GuestServicesContent() {
  const { intlLocale, locale, t } = useGuestI18n();
  const router = useRouter();

  const sessionToken = useGuestStore((state) => state.sessionToken);
  const hotel = useGuestStore((state) => state.hotel);
  const room = useGuestStore((state) => state.room);
  const isHydrated = useGuestStoreHydrated();
  const showBreakfastCta = hasHotelFeature(
    hotel?.enabledFeatures,
    HOTEL_BREAKFAST_ORDERING,
  );

  // Active top-level tab: 'hotel' | 'external' (giữ qua URL `?tab=` để reload không về tab đầu)
  const [activeTab, setActiveTab] = useUrlTabState<GuestDiscoveryTabKey>({
    values: GUEST_DISCOVERY_TAB_VALUES,
    defaultValue: "hotel",
  });

  // Search input query
  const [searchQuery, setSearchQuery] = useState("");

  // Selected Category filter per tab
  const [selectedHotelCategoryId, setSelectedHotelCategoryId] = useState<
    string | null
  >(null);
  const [selectedExternalCategoryId, setSelectedExternalCategoryId] = useState<
    string | null
  >(null);

  // External marketplace categories (populated from GuestMarketplace)
  const [externalCategories, setExternalCategories] = useState<
    CategoryChipItem[]
  >([]);

  // Selected service for Hotel Request Sheet
  const [selectedService, setSelectedService] =
    useState<GuestServiceItem | null>(null);
  const [requestNote, setRequestNote] = useState("");
  const [requestQuantity, setRequestQuantity] = useState("1");
  const [requestPriority, setRequestPriority] =
    useState<GuestPortalRequestPriority>("NORMAL");
  const [isRequestSubmitting, setIsRequestSubmitting] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);

  // Hotel services catalog state
  const [categories, setCategories] = useState<GuestServiceCategory[]>([]);
  const [isServicesLoading, setIsServicesLoading] = useState(false);
  const [servicesError, setServicesError] = useState<string | null>(null);
  const catalogRequestGuardRef = useRef(new GuestCatalogRequestGuard());

  const roomLabel = room?.roomNumber
    ? t("common.roomNumber", { room: room.roomNumber })
    : t("home.roomFallback");

  const loadServices = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!sessionToken) return;
      const requestGeneration = catalogRequestGuardRef.current.begin();
      if (!options?.silent) {
        queueMicrotask(() => {
          setIsServicesLoading(true);
          setServicesError(null);
          setCategories([]);
        });
      }
      try {
        const catalog = adaptGuestServiceCatalog(
          await guestOsService.listServices(sessionToken, locale),
        );
        if (!catalogRequestGuardRef.current.isCurrent(requestGeneration))
          return;
        setCategories(catalog.categories);
        setServicesError(null);
      } catch (error) {
        if (!catalogRequestGuardRef.current.isCurrent(requestGeneration))
          return;
        if (!options?.silent) {
          setServicesError(
            getGuestFriendlyErrorMessage(error, t("services.loadError"), t),
          );
        }
      } finally {
        if (
          !options?.silent &&
          catalogRequestGuardRef.current.isCurrent(requestGeneration)
        ) {
          setIsServicesLoading(false);
        }
      }
    },
    [locale, sessionToken, t],
  );

  useEffect(() => {
    const handleRealtime = () => {
      loadServices({ silent: true });
    };
    window.addEventListener(GUEST_REQUEST_REALTIME_BROWSER_EVENT, handleRealtime);
    return () => {
      window.removeEventListener(GUEST_REQUEST_REALTIME_BROWSER_EVENT, handleRealtime);
    };
  }, [loadServices]);

  useEffect(() => {
    if (!isHydrated || !sessionToken) return;
    const requestGuard = catalogRequestGuardRef.current;
    queueMicrotask(() => {
      loadServices();
    });
    return () => {
      requestGuard.invalidate();
    };
  }, [isHydrated, sessionToken, loadServices]);

  useEffect(() => {
    if (!selectedService || !categories.length) return;
    const allItems = categories.flatMap((cat) => cat.items);
    const stillExists = allItems.some((item) => item.id === selectedService.id);
    if (!stillExists) {
      toast.error(t("services.selectedUnavailable"));
      const timer = setTimeout(() => setSelectedService(null), 0);
      return () => clearTimeout(timer);
    }
  }, [categories, selectedService, t]);

  const closeRequestSheet = useCallback(() => {
    if (isRequestSubmitting) return;
    setSelectedService(null);
    setRequestError(null);
  }, [isRequestSubmitting]);

  // Handle Tab Switch
  const handleTabChange = (tab: GuestDiscoveryTabKey) => {
    setActiveTab(tab);
    setSearchQuery("");
  };

  // Convert Hotel categories to chip list items (preserving backend sort order)
  const hotelCategoryChips = useMemo<CategoryChipItem[]>(() => {
    return categories.map((cat) => ({
      id: cat.id,
      name: cat.name,
    }));
  }, [categories]);

  // Filtered Hotel Categories & Items based on active category & debounced search query
  const filteredHotelCategories = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();

    return categories
      .filter((category) => {
        if (
          selectedHotelCategoryId &&
          category.id !== selectedHotelCategoryId
        ) {
          return false;
        }
        return true;
      })
      .map((category) => {
        if (!q) return category;

        const categoryNameMatch = category.name.toLowerCase().includes(q);
        const categoryDescMatch = category.description
          ?.toLowerCase()
          .includes(q);

        const matchingItems = category.items.filter((item) => {
          const nameMatch = item.name.toLowerCase().includes(q);
          const descMatch = item.description?.toLowerCase().includes(q);
          return (
            nameMatch || descMatch || categoryNameMatch || categoryDescMatch
          );
        });

        return {
          ...category,
          items:
            categoryNameMatch || categoryDescMatch
              ? category.items
              : matchingItems,
        };
      })
      .filter((category) => category.items.length > 0);
  }, [categories, selectedHotelCategoryId, searchQuery]);

  if (!isHydrated) return <div className="min-h-screen bg-background" />;
  if (!sessionToken)
    return (
      <GuestAccessRequiredState
        icon={<VsIcon name="qr_code" className="text-2xl" />}
      />
    );

  function openRequestSheet(service: GuestServiceItem) {
    setSelectedService(service);
    setRequestNote("");
    setRequestQuantity(
      String(service.quantityEnabled ? service.minQuantity || 1 : 1),
    );
    setRequestPriority("NORMAL");
    setRequestError(null);
  }

  function updateQuantityBy(delta: number) {
    if (!selectedService?.quantityEnabled) return;
    const current = Number(requestQuantity);
    const base = Number.isInteger(current)
      ? current
      : selectedService.minQuantity;
    const upperBound = selectedService.maxQuantity ?? Number.POSITIVE_INFINITY;
    setRequestQuantity(
      String(
        Math.min(
          upperBound,
          Math.max(selectedService.minQuantity, base + delta),
        ),
      ),
    );
  }

  async function submitGuestRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedService || !sessionToken) return;
    let quantity: number | undefined;
    if (selectedService.quantityEnabled) {
      const parsedQuantity = Number(requestQuantity);
      quantity = Number.isInteger(parsedQuantity) ? parsedQuantity : undefined;
      const result = validateQuantity(selectedService, t, quantity);
      if (result !== true) {
        setRequestError(result);
        return;
      }
    }
    const payload = buildGuestRequestPayload({
      service: selectedService,
      quantity,
      note: requestNote,
      urgent: requestPriority === "URGENT",
    });
    const confirmation = await SwalVietSage.fire({
      title:
        requestPriority === "URGENT"
          ? t("requests.urgent")
          : t("services.send"),
      html: buildConfirmHtml(selectedService, requestNote, t, quantity ?? 1, intlLocale),
      icon: requestPriority === "URGENT" ? "warning" : "question",
      showCancelButton: true,
      confirmButtonText: t("services.send"),
      cancelButtonText: t("common.chooseAgain"),
    });
    if (!confirmation.isConfirmed) return;
    setIsRequestSubmitting(true);
    setRequestError(null);
    void SwalVietSage.fire({
      title: t("common.wait"),
      text: t("services.submitText"),
      allowOutsideClick: false,
      allowEscapeKey: false,
      showConfirmButton: false,
      didOpen: () => SwalVietSage.showLoading(),
    });
    try {
      await guestOsService.createRequest(sessionToken, payload, locale);
      SwalVietSage.close();
      toast.success(
        payload.priority === "URGENT"
          ? t("services.urgentSent")
          : t("services.sent"),
        { duration: 3000 },
      );
      setSelectedService(null);
      router.push("/g/requests");
    } catch (error) {
      void loadServices();
      const userMsg = getGuestFriendlyErrorMessage(
        error,
        t("services.loadError"),
        t,
      );
      const lookupCode = formatSupportLookupCode(extractErrorRequestId(error));
      setRequestError(lookupCode ? `${userMsg} (${lookupCode})` : userMsg);
      toast.error(t("services.serviceDiscontinued"));
    } finally {
      SwalVietSage.close();
      setIsRequestSubmitting(false);
    }
  }

  const pageTitle = t("services.title");
  const pageSubtitle = t("services.subtitle");

  const searchPlaceholder =
    activeTab === "hotel"
      ? t("services.searchHotelPlaceholder")
      : t("services.searchExternalPlaceholder");

  return (
    <div className="vs-page-shell vs-guest-readable vs-safe-bottom vs-guest-comfort-surface min-h-screen overflow-x-hidden text-[#18211d]">
      <VsTopBar
        showLeftControl={false}
        rightMode="icons"
        rightLabel={roomLabel}
        languageBadge={locale}
      />
      <main className="vs-container pb-32 pt-24">
        {/* Page Header */}
        <GuestServicesHeader
          roomLabel={roomLabel}
          title={pageTitle}
          subtitle={pageSubtitle}
          requestsLabel={t("requests.title")}
        />

        {/* Conditional Breakfast Pre-Order Banner (Super Admin feature gated) */}
        {showBreakfastCta ? (
          <GuestReveal className="mb-6">
            <Link
              href="/g/breakfast"
              className="flex flex-col justify-between gap-4 rounded-[24px] border border-emerald-200 bg-[#fffdfa] p-5 shadow-[0_14px_34px_rgba(31,61,53,0.08)] transition-colors hover:border-emerald-300 sm:flex-row sm:items-center"
            >
              <div className="flex items-start gap-3.5">
                <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
                  <VsIcon name="restaurant" className="text-2xl" />
                </span>
                <div>
                  <h2 className="text-balance text-base font-bold text-[#18211d]">
                    {t("breakfast.ctaTitle")}
                  </h2>
                  <p className="mt-0.5 text-pretty text-sm text-[#5e6a62]">
                    {t("breakfast.ctaSubtitle")}
                  </p>
                </div>
              </div>
              <span className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-emerald-600 px-5 text-sm font-bold text-white shadow-xs shadow-emerald-600/20">
                {t("breakfast.ctaAction")}
                <VsIcon name="chevron_right" className="text-lg" />
              </span>
            </Link>
          </GuestReveal>
        ) : null}

        {/* Unified Service Discovery Controls (Tabs, Search, Categories) */}
        <GuestReveal className="mb-8 space-y-5">
          {/* Top-Level Tabs Switcher */}
          <GuestDiscoveryTabs
            activeTab={activeTab}
            onTabChange={handleTabChange}
            hotelLabel={t("services.discovery.hotel")}
            externalLabel={t("services.discovery.external")}
            hotelBadgeText={t("services.discovery.hotelBadge")}
            externalBadgeText={t("services.discovery.externalBadge")}
          />

          {/* Search Input Field for Active Tab */}
          <GuestDiscoverySearch
            placeholder={searchPlaceholder}
            onSearchChange={setSearchQuery}
            debounceMs={300}
            initialValue={searchQuery}
          />

          {/* Horizontal Category Chips Navigation */}
          <GuestCategoryChips
            categories={
              activeTab === "hotel" ? hotelCategoryChips : externalCategories
            }
            selectedCategoryId={
              activeTab === "hotel"
                ? selectedHotelCategoryId
                : selectedExternalCategoryId
            }
            onSelectCategory={(id) => {
              if (activeTab === "hotel") setSelectedHotelCategoryId(id);
              else setSelectedExternalCategoryId(id);
            }}
            allLabel={t("categories.all")}
          />
        </GuestReveal>

        {/* Active Tab Service List (Never renders both vertically) */}
        <GuestReveal key={activeTab}>
          <div id="guest-services-tabpanel" role="tabpanel">
            {activeTab === "hotel" ? (
              <section aria-labelledby="guest-hotel-services-title">
                <h2 id="guest-hotel-services-title" className="sr-only">
                  {t("services.service")}
                </h2>
                {isServicesLoading ? (
                  <GuestServiceSkeleton />
                ) : servicesError ? (
                  <GuestServiceErrorState
                    message={servicesError}
                    retryLabel={t("common.retry")}
                    onRetry={() => void loadServices()}
                  />
                ) : filteredHotelCategories.length ? (
                  <div className="space-y-10">
                    {filteredHotelCategories.map((category) => (
                      <section
                        key={category.id}
                        aria-labelledby={`guest-service-category-${category.id}`}
                      >
                        <div className="mb-5">
                          <p className="text-xs font-bold uppercase tracking-wider text-[#8a6a13]">
                            {t("services.discovery.hotel")}
                          </p>
                          <h3
                            id={`guest-service-category-${category.id}`}
                            className="vs-display mt-0.5 text-2xl font-semibold text-[#18211d] md:text-3xl"
                          >
                            {category.name}
                          </h3>
                          {category.description ? (
                            <p className="mt-1.5 text-sm text-[#5e6a62]">
                              {category.description}
                            </p>
                          ) : null}
                        </div>
                        <GuestServiceList
                          services={category.items}
                          getPrice={(service) =>
                            getServicePrice(service, t, intlLocale)
                          }
                          getQuantityHint={(service) =>
                            getQuantityHint(service, t)
                          }
                          quantityLabel={t("services.quantity")}
                          actionLabel={t("services.send")}
                          onSelect={openRequestSheet}
                        />
                      </section>
                    ))}
                  </div>
                ) : (
                  <GuestServiceEmptyState message={t("services.empty")} />
                )}
              </section>
            ) : (
              /* External Partners Marketplace View */
              <GuestMarketplace
                sessionToken={sessionToken}
                searchQuery={searchQuery}
                selectedCategoryId={selectedExternalCategoryId}
                onCategoriesLoaded={setExternalCategories}
                hideHeader={true}
              />
            )}
          </div>
        </GuestReveal>
      </main>

      {/* Hotel Service Request Sheet Modal */}
      {selectedService ? (
        <GuestRequestSheet
          service={selectedService}
          quantity={requestQuantity}
          priority={requestPriority}
          note={requestNote}
          error={requestError}
          isSubmitting={isRequestSubmitting}
          labels={{
            eyebrow: t("services.guestRequest"),
            close: t("common.close"),
            quantity: t("services.quantity"),
            quantityHint: getQuantityHint(selectedService, t) ?? "",
            decrease: t("services.quantityDecrease"),
            increase: t("services.quantityIncrease"),
            normal: t("requests.normal"),
            urgent: t("requests.urgent"),
            note: t("services.note"),
            notePlaceholder: t("services.notePlaceholder"),
            submit: t("services.send"),
            submitting: t("services.sending"),
          }}
          onClose={closeRequestSheet}
          onQuantityChange={setRequestQuantity}
          onQuantityStep={updateQuantityBy}
          onPriorityChange={setRequestPriority}
          onNoteChange={setRequestNote}
          onSubmit={submitGuestRequest}
        />
      ) : null}
      <VsBottomNav active="services" />
    </div>
  );
}

export default function GuestServicesPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background" />}>
      <GuestServicesContent />
    </Suspense>
  );
}
