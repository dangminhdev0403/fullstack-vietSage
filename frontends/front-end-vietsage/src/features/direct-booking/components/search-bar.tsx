"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Building2,
  Check,
  ChevronDown,
  Compass,
  MapPin,
  Search,
  Star,
  X,
} from "lucide-react";
import { usePublicHotels } from "../resources/direct-booking-resource";
import { useBookingStore } from "../store/booking-store";
import type { PublicHotelSummary } from "../types/direct-booking-contract";
import { formatVnd } from "../utils/formatters";

export interface SearchSubmitDraft {
  city: string;
  keyword: string;
}

interface SearchBarProps {
  cities?: string[];
  hotels?: PublicHotelSummary[];
  onSubmitSearch?: (nextDraft: SearchSubmitDraft) => void;
  compact?: boolean;
}

const DESTINATION_SUBTITLES: Record<string, string> = {
  "ha noi": "Di sản & phố cổ",
  "lao cai": "Sương mờ Tây Bắc & nghỉ dưỡng núi",
  "sa pa": "Sương mờ Tây Bắc & nghỉ dưỡng núi",
  "da nang": "Biển xanh & resort ven biển",
  "da lat": "Thông reo & biệt thự đồi",
  "nha trang": "Vịnh biển nhiệt đới",
  "phu quoc": "Đảo ngọc hoàng hôn",
  "quang ninh": "Kỳ quan vịnh di sản",
  "ninh binh": "Non nước cố đô",
  "hue": "Kinh thành & di sản cố đô",
  "hoi an": "Phố hội đèn lồng",
  "ho chi minh": "Nhịp sống đô thị & lưu trú cao cấp",
  "tp. ho chi minh": "Nhịp sống đô thị & lưu trú cao cấp",
  "tp ho chi minh": "Nhịp sống đô thị & lưu trú cao cấp",
};

const DEFAULT_QUICK_CITIES = ["Hà Nội", "Lào Cai", "Đà Nẵng", "Đà Lạt", "Phú Quốc"];

function normalizeVi(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .trim();
}

function getDestinationSubtitle(city: string, hotelCount: number): string {
  const base = DESTINATION_SUBTITLES[normalizeVi(city)] ?? "Điểm đến có khách sạn đối tác";
  if (hotelCount > 0) {
    return `${base} • ${hotelCount} cơ sở lưu trú`;
  }
  return base;
}

type SuggestionOption =
  | { kind: "city"; key: string; city: string; subtitle: string }
  | { kind: "hotel"; key: string; hotel: PublicHotelSummary }
  | { kind: "keyword"; key: string; keyword: string };

export function SearchBar({
  cities = [],
  hotels = [],
  onSubmitSearch,
  compact = false,
}: SearchBarProps) {
  const router = useRouter();
  const searchDraft = useBookingStore((state) => state.searchDraft);
  const setSearchDraft = useBookingStore((state) => state.setSearchDraft);

  const comboboxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [debouncedKeyword, setDebouncedKeyword] = useState("");

  const displayValue = searchDraft.keyword || searchDraft.city;

  useEffect(() => {
    const trimmed = searchDraft.keyword.trim();
    const timer = window.setTimeout(() => {
      setDebouncedKeyword(trimmed.length >= 2 ? trimmed : "");
    }, trimmed.length >= 2 ? 220 : 0);
    return () => window.clearTimeout(timer);
  }, [searchDraft.keyword]);

  const { data: liveSearchData } = usePublicHotels(
    {
      keyword: debouncedKeyword,
      page: 1,
      limit: 5,
      sortBy: "rating_desc",
    },
    {
      enabled: isOpen && debouncedKeyword.length >= 2,
    },
  );

  useEffect(() => {
    if (!isOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (!comboboxRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [isOpen]);

  const mergedHotels = useMemo(() => {
    const map = new Map<string, PublicHotelSummary>();
    for (const item of hotels) {
      map.set(item.id, item);
    }
    for (const item of liveSearchData?.items ?? []) {
      map.set(item.id, item);
    }
    return Array.from(map.values());
  }, [hotels, liveSearchData?.items]);

  const allCities = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    const pushUnique = (raw: string | null | undefined) => {
      const clean = raw?.trim();
      if (!clean) return;
      const key = normalizeVi(clean);
      if (seen.has(key)) return;
      seen.add(key);
      list.push(clean);
    };
    for (const c of cities) pushUnique(c);
    for (const c of liveSearchData?.cities ?? []) pushUnique(c);
    for (const h of mergedHotels) pushUnique(h.city);
    return list;
  }, [cities, liveSearchData?.cities, mergedHotels]);

  const hotelCountByCity = useMemo(() => {
    const counts = new Map<string, number>();
    for (const h of mergedHotels) {
      const key = normalizeVi(h.city || "");
      if (!key) continue;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [mergedHotels]);

  const normalizedQuery = normalizeVi(searchDraft.keyword);

  const matchedCities = useMemo(() => {
    const source = allCities.length > 0 ? allCities : DEFAULT_QUICK_CITIES;
    return source
      .filter((city) => {
        if (!normalizedQuery) return true;
        const subtitle = DESTINATION_SUBTITLES[normalizeVi(city)] ?? "";
        return (
          normalizeVi(city).includes(normalizedQuery) ||
          normalizeVi(subtitle).includes(normalizedQuery)
        );
      })
      .slice(0, 6);
  }, [allCities, normalizedQuery]);

  const matchedHotels = useMemo(() => {
    return mergedHotels
      .filter((hotel) => {
        if (!normalizedQuery) {
          return searchDraft.city
            ? normalizeVi(hotel.city) === normalizeVi(searchDraft.city)
            : true;
        }
        return (
          normalizeVi(hotel.displayName).includes(normalizedQuery) ||
          normalizeVi(hotel.city).includes(normalizedQuery) ||
          normalizeVi(hotel.address).includes(normalizedQuery)
        );
      })
      .slice(0, 5);
  }, [mergedHotels, normalizedQuery, searchDraft.city]);

  const flatOptions = useMemo<SuggestionOption[]>(() => {
    const items: SuggestionOption[] = [];
    for (const city of matchedCities) {
      const count = hotelCountByCity.get(normalizeVi(city)) ?? 0;
      items.push({
        kind: "city",
        key: `city-${city}`,
        city,
        subtitle: getDestinationSubtitle(city, count),
      });
    }
    for (const hotel of matchedHotels) {
      items.push({
        kind: "hotel",
        key: `hotel-${hotel.id}`,
        hotel,
      });
    }
    const trimmedKeyword = searchDraft.keyword.trim();
    if (trimmedKeyword) {
      items.push({
        kind: "keyword",
        key: `kw-${trimmedKeyword}`,
        keyword: trimmedKeyword,
      });
    }
    return items;
  }, [hotelCountByCity, matchedCities, matchedHotels, searchDraft.keyword]);

  const quickChips = useMemo(() => {
    const base = allCities.length > 0 ? allCities : DEFAULT_QUICK_CITIES;
    return base.slice(0, 6);
  }, [allCities]);

  const executeSearch = (nextDraft: SearchSubmitDraft) => {
    setSearchDraft(nextDraft);
    setIsOpen(false);
    setActiveIndex(-1);

    if (onSubmitSearch) {
      onSubmitSearch(nextDraft);
      return;
    }

    const params = new URLSearchParams();
    if (nextDraft.city) params.set("city", nextDraft.city);
    if (nextDraft.keyword) params.set("keyword", nextDraft.keyword);
    const qs = params.toString();
    router.push(qs ? `/hotels?${qs}` : "/hotels");
  };

  const navigateToHotel = (hotel: PublicHotelSummary) => {
    setIsOpen(false);
    setActiveIndex(-1);
    const params = new URLSearchParams();
    if (searchDraft.checkInDate) params.set("checkInDate", searchDraft.checkInDate);
    if (searchDraft.checkOutDate) params.set("checkOutDate", searchDraft.checkOutDate);
    if (searchDraft.guests) params.set("guests", String(searchDraft.guests));
    const qs = params.toString();
    router.push(`/hotels/${encodeURIComponent(hotel.slug)}${qs ? `?${qs}` : ""}`);
  };

  const resolveFreeTextDraft = (): SearchSubmitDraft => {
    if (searchDraft.city && !searchDraft.keyword) {
      return { city: searchDraft.city, keyword: "" };
    }
    const trimmed = searchDraft.keyword.trim();
    if (!trimmed) {
      return { city: "", keyword: "" };
    }
    const exactCity = allCities.find((c) => normalizeVi(c) === normalizeVi(trimmed));
    if (exactCity) {
      return { city: exactCity, keyword: "" };
    }
    return { city: "", keyword: trimmed };
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    executeSearch(resolveFreeTextDraft());
  };

  const handleOptionSelect = (option: SuggestionOption) => {
    if (option.kind === "city") {
      if (onSubmitSearch) {
        executeSearch({ city: option.city, keyword: "" });
      } else {
        setSearchDraft({ city: option.city, keyword: "" });
        setIsOpen(false);
        setActiveIndex(-1);
      }
      return;
    }
    if (option.kind === "hotel") {
      navigateToHotel(option.hotel);
      return;
    }
    executeSearch(resolveFreeTextDraft());
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setIsOpen(false);
      setActiveIndex(-1);
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setActiveIndex(flatOptions.length > 0 ? 0 : -1);
        return;
      }
      if (flatOptions.length > 0) {
        setActiveIndex((prev) => (prev + 1) % flatOptions.length);
      }
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setActiveIndex(flatOptions.length > 0 ? flatOptions.length - 1 : -1);
        return;
      }
      if (flatOptions.length > 0) {
        setActiveIndex((prev) => (prev <= 0 ? flatOptions.length - 1 : prev - 1));
      }
      return;
    }

    if (event.key === "Enter" && isOpen && activeIndex >= 0 && flatOptions[activeIndex]) {
      event.preventDefault();
      handleOptionSelect(flatOptions[activeIndex]);
    }
  };

  const handleClear = () => {
    setSearchDraft({ city: "", keyword: "" });
    setActiveIndex(-1);
    if (onSubmitSearch) {
      onSubmitSearch({ city: "", keyword: "" });
    } else {
      setIsOpen(true);
    }
    inputRef.current?.focus();
  };

  const handleQuickChipClick = (city: string) => {
    const isSameCity =
      Boolean(searchDraft.city) &&
      !searchDraft.keyword &&
      normalizeVi(searchDraft.city) === normalizeVi(city);

    if (isSameCity && onSubmitSearch) {
      executeSearch({ city: "", keyword: "" });
      return;
    }
    executeSearch({ city, keyword: "" });
  };

  const cityStartIndex = 0;
  const hotelStartIndex = matchedCities.length;
  const keywordOptionIndex = matchedCities.length + matchedHotels.length;

  return (
    <form
      onSubmit={handleSubmit}
      className={`rounded-2xl border border-outline-variant bg-surface p-3.5 sm:p-4 shadow-lg text-on-surface ${
        compact ? "" : "backdrop-blur-md"
      }`}
    >
      <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
        <div ref={comboboxRef} className="relative md:col-span-9">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label
              htmlFor="booking-search-input"
              className="flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant"
            >
              <MapPin className="h-3.5 w-3.5 shrink-0 text-primary" />
              <span>Tỉnh / Thành phố hoặc tên khách sạn</span>
            </label>
            {searchDraft.city && !searchDraft.keyword ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-primary-container px-2.5 py-0.5 text-xs font-semibold text-on-primary-container whitespace-nowrap">
                <span>Điểm đến: {searchDraft.city}</span>
              </span>
            ) : null}
          </div>

          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-primary" />
            <input
              ref={inputRef}
              id="booking-search-input"
              type="text"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={isOpen}
              aria-controls="booking-search-listbox"
              autoComplete="off"
              value={displayValue}
              onFocus={() => setIsOpen(true)}
              onChange={(event) => {
                setSearchDraft({ keyword: event.target.value, city: "" });
                setIsOpen(true);
                setActiveIndex(-1);
              }}
              onKeyDown={handleInputKeyDown}
              placeholder="VD: Lào Cai, Hà Nội, hoặc tên khách sạn..."
              className="h-11 w-full rounded-xl border border-outline-variant bg-surface-container-low pl-10 pr-20 text-base text-on-surface placeholder:text-outline transition-all focus:border-primary focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary/15"
            />

            <div className="absolute right-1.5 flex items-center gap-0.5">
              {displayValue ? (
                <button
                  type="button"
                  onClick={handleClear}
                  aria-label="Xóa nội dung tìm kiếm"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-outline hover:bg-surface-container hover:text-on-surface transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setIsOpen((prev) => !prev);
                  if (!isOpen) inputRef.current?.focus();
                }}
                aria-label={isOpen ? "Đóng gợi ý điểm đến" : "Mở gợi ý điểm đến"}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-colors cursor-pointer"
              >
                <ChevronDown
                  className={`h-4 w-4 transition-transform duration-200 ${
                    isOpen ? "rotate-180 text-primary" : ""
                  }`}
                />
              </button>
            </div>
          </div>

          {isOpen ? (
            <div
              id="booking-search-listbox"
              role="listbox"
              className="absolute left-0 right-0 top-full z-40 mt-2 overflow-hidden rounded-2xl border border-outline-variant bg-surface p-2 shadow-2xl ring-1 ring-black/5"
            >
              <div className="max-h-80 overflow-y-auto space-y-2 pr-0.5">
                {matchedCities.length > 0 ? (
                  <div>
                    <p className="px-2.5 py-1 text-xs font-semibold uppercase tracking-wider text-outline">
                      Điểm đến
                    </p>
                    <div className="space-y-0.5">
                      {matchedCities.map((city, idx) => {
                        const optionIndex = cityStartIndex + idx;
                        const option = flatOptions[optionIndex];
                        const isSelected =
                          Boolean(searchDraft.city) &&
                          !searchDraft.keyword &&
                          normalizeVi(searchDraft.city) === normalizeVi(city);
                        const isHighlighted = activeIndex === optionIndex;
                        const count = hotelCountByCity.get(normalizeVi(city)) ?? 0;

                        return (
                          <button
                            key={city}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onMouseEnter={() => setActiveIndex(optionIndex)}
                            onClick={() => option && handleOptionSelect(option)}
                            className={`flex w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer ${
                              isSelected
                                ? "bg-primary-container text-on-primary-container"
                                : isHighlighted
                                  ? "bg-surface-container-low text-on-surface"
                                  : "text-on-surface hover:bg-surface-container-low"
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2.5">
                              <span
                                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors ${
                                  isSelected
                                    ? "bg-primary text-on-primary"
                                    : "bg-primary-container/80 text-primary"
                                }`}
                              >
                                <MapPin className="h-4 w-4" />
                              </span>
                              <span className="min-w-0">
                                <span className="block truncate text-sm font-semibold">
                                  {city}
                                </span>
                                <span className="block truncate text-xs text-on-surface-variant">
                                  {getDestinationSubtitle(city, count)}
                                </span>
                              </span>
                            </span>

                            {isSelected ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-0.5 text-xs font-semibold text-on-primary whitespace-nowrap">
                                <Check className="h-3.5 w-3.5" />
                                <span>Đang chọn</span>
                              </span>
                            ) : (
                              <span className="text-xs font-medium text-outline whitespace-nowrap">
                                Chọn điểm đến
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {matchedHotels.length > 0 ? (
                  <div className={matchedCities.length > 0 ? "border-t border-outline-variant/60 pt-2" : ""}>
                    <p className="px-2.5 py-1 text-xs font-semibold uppercase tracking-wider text-outline">
                      Khách sạn đang mở đặt phòng
                    </p>
                    <div className="space-y-0.5">
                      {matchedHotels.map((hotel, idx) => {
                        const optionIndex = hotelStartIndex + idx;
                        const option = flatOptions[optionIndex];
                        const isHighlighted = activeIndex === optionIndex;

                        return (
                          <button
                            key={hotel.id}
                            type="button"
                            role="option"
                            aria-selected={isHighlighted}
                            onMouseEnter={() => setActiveIndex(optionIndex)}
                            onClick={() => option && handleOptionSelect(option)}
                            className={`flex w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer ${
                              isHighlighted
                                ? "bg-surface-container-low text-on-surface"
                                : "text-on-surface hover:bg-surface-container-low"
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2.5">
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-tertiary-container text-on-tertiary-container">
                                <Building2 className="h-4 w-4" />
                              </span>
                              <span className="min-w-0">
                                <span className="block truncate text-sm font-semibold text-on-surface">
                                  {hotel.displayName}
                                </span>
                                <span className="flex items-center gap-1.5 text-xs text-on-surface-variant">
                                  <span className="truncate">{hotel.city}</span>
                                  <span>•</span>
                                  <span className="inline-flex items-center gap-0.5 font-medium text-on-surface whitespace-nowrap">
                                    <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                                    <span>{hotel.starRating.toFixed(1)}</span>
                                  </span>
                                </span>
                              </span>
                            </span>

                            <span className="shrink-0 text-right whitespace-nowrap">
                              <span className="block text-xs font-semibold text-primary">
                                {hotel.minNightlyRate !== null
                                  ? `Từ ${formatVnd(hotel.minNightlyRate)}`
                                  : "Xem phòng"}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {searchDraft.keyword.trim() ? (
                  <div
                    className={
                      matchedCities.length > 0 || matchedHotels.length > 0
                        ? "border-t border-outline-variant/60 pt-1.5"
                        : ""
                    }
                  >
                    <button
                      type="button"
                      role="option"
                      aria-selected={activeIndex === keywordOptionIndex}
                      onMouseEnter={() => setActiveIndex(keywordOptionIndex)}
                      onClick={() => executeSearch(resolveFreeTextDraft())}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm font-semibold text-primary transition-colors cursor-pointer ${
                        activeIndex === keywordOptionIndex
                          ? "bg-primary-container/60"
                          : "hover:bg-primary-container/40"
                      }`}
                    >
                      <span className="truncate">
                        Tìm tất cả kết quả cho &ldquo;{searchDraft.keyword.trim()}&rdquo;
                      </span>
                      <ArrowRight className="h-4 w-4 shrink-0" />
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        <div className="md:col-span-3">
          <button
            type="submit"
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-base font-semibold text-on-primary hover:bg-primary/90 transition-colors cursor-pointer whitespace-nowrap shadow-xs"
          >
            <Search className="h-4 w-4" />
            <span>Tìm khách sạn</span>
          </button>
        </div>
      </div>

      {/* Quick Destination Chips Row */}
      {quickChips.length > 0 ? (
        <div className="mt-3 flex items-center gap-2 overflow-x-auto border-t border-outline-variant/60 pt-2.5 pb-0.5">
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-on-surface-variant whitespace-nowrap">
            <Compass className="h-3.5 w-3.5 text-primary" />
            <span>Chọn nhanh:</span>
          </span>

          {onSubmitSearch && (searchDraft.city || searchDraft.keyword) ? (
            <button
              type="button"
              onClick={() => executeSearch({ city: "", keyword: "" })}
              className="inline-flex h-7 shrink-0 items-center rounded-full border border-outline-variant bg-surface-container-low px-3 text-xs font-medium text-on-surface-variant hover:border-primary/50 hover:text-on-surface transition-colors cursor-pointer whitespace-nowrap"
            >
              Tất cả điểm đến
            </button>
          ) : null}

          {quickChips.map((chipCity) => {
            const isChipActive =
              Boolean(searchDraft.city) &&
              !searchDraft.keyword &&
              normalizeVi(searchDraft.city) === normalizeVi(chipCity);

            return (
              <button
                key={chipCity}
                type="button"
                onClick={() => handleQuickChipClick(chipCity)}
                className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-3 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  isChipActive
                    ? "border-primary bg-primary text-on-primary shadow-xs"
                    : "border-outline-variant bg-surface-container-low text-on-surface hover:border-primary/60 hover:bg-primary-container/50 hover:text-on-primary-container"
                }`}
              >
                <span>{chipCity}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </form>
  );
}
