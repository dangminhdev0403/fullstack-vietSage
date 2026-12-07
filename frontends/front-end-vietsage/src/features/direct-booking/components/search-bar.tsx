"use client";

import { useRouter } from "next/navigation";
import { MapPin, Search } from "lucide-react";
import { useBookingStore } from "../store/booking-store";

interface SearchBarProps {
  cities?: string[];
  onSubmitSearch?: () => void;
  compact?: boolean;
}

export function SearchBar({ cities = [], onSubmitSearch, compact = false }: SearchBarProps) {
  const router = useRouter();
  const searchDraft = useBookingStore((state) => state.searchDraft);
  const setSearchDraft = useBookingStore((state) => state.setSearchDraft);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (onSubmitSearch) {
      onSubmitSearch();
      return;
    }
    const params = new URLSearchParams();
    if (searchDraft.city) params.set("city", searchDraft.city);
    if (searchDraft.keyword) params.set("keyword", searchDraft.keyword);
    const qs = params.toString();
    router.push(qs ? `/hotels?${qs}` : "/hotels");
  };

  return (
    <form
      onSubmit={handleSubmit}
      className={`rounded-2xl border border-outline-variant bg-surface p-3 sm:p-4 shadow-lg ${
        compact ? "" : "backdrop-blur-md"
      }`}
    >
      <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
        <div className="md:col-span-9">
          <label
            htmlFor="booking-search-input"
            className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant"
          >
            <MapPin className="h-3.5 w-3.5 text-primary" />
            <span>Tỉnh / Thành phố hoặc tên khách sạn</span>
          </label>
          <input
            id="booking-search-input"
            type="text"
            list="vietsage-cities"
            value={searchDraft.keyword || searchDraft.city}
            onChange={(e) => setSearchDraft({ keyword: e.target.value, city: "" })}
            placeholder="VD: Lào Cai, Hà Nội, hoặc tên khách sạn..."
            className="h-11 w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 text-base text-on-surface placeholder:text-outline focus:border-primary focus:outline-none"
          />
          {cities.length > 0 ? (
            <datalist id="vietsage-cities">
              {cities.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          ) : null}
        </div>

        <div className="md:col-span-3">
          <button
            type="submit"
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-base font-semibold text-on-primary hover:bg-primary/90 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Search className="h-4 w-4" />
            <span>Tìm khách sạn</span>
          </button>
        </div>
      </div>
    </form>
  );
}
