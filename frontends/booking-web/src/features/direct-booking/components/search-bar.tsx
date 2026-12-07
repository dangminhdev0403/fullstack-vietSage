"use client";

import { useRouter } from "next/navigation";
import { Calendar, MapPin, Search, Users } from "lucide-react";
import { useBookingStore } from "../store/booking-store";
import { getTodayYmd } from "../utils/formatters";

interface SearchBarProps {
  cities?: string[];
  onSubmitSearch?: () => void;
  compact?: boolean;
}

export function SearchBar({ cities = [], onSubmitSearch, compact = false }: SearchBarProps) {
  const router = useRouter();
  const searchDraft = useBookingStore((state) => state.searchDraft);
  const setSearchDraft = useBookingStore((state) => state.setSearchDraft);
  const today = getTodayYmd();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (onSubmitSearch) {
      onSubmitSearch();
      return;
    }
    const params = new URLSearchParams();
    if (searchDraft.city) params.set("city", searchDraft.city);
    if (searchDraft.keyword) params.set("keyword", searchDraft.keyword);
    if (searchDraft.checkInDate) params.set("checkInDate", searchDraft.checkInDate);
    if (searchDraft.checkOutDate) params.set("checkOutDate", searchDraft.checkOutDate);
    if (searchDraft.guests) params.set("guests", String(searchDraft.guests));
    router.push(`/hotels?${params.toString()}`);
  };

  return (
    <form
      onSubmit={handleSubmit}
      className={`rounded-2xl border border-outline-variant bg-surface p-3 sm:p-4 shadow-lg ${
        compact ? "" : "backdrop-blur-md"
      }`}
    >
      <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
        <div className="md:col-span-3">
          <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant">
            <MapPin className="h-3.5 w-3.5 text-primary" />
            <span>Điểm đến / Từ khóa</span>
          </label>
          <input
            type="text"
            list="vietsage-cities"
            value={searchDraft.keyword || searchDraft.city}
            onChange={(e) => setSearchDraft({ keyword: e.target.value, city: "" })}
            placeholder="VD: Đà Nẵng, Hà Nội, Phú Quốc..."
            className="h-11 w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 text-sm text-on-surface placeholder:text-outline focus:border-primary focus:outline-none"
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
          <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant">
            <Calendar className="h-3.5 w-3.5 text-primary" />
            <span>Nhận phòng</span>
          </label>
          <input
            type="date"
            min={today}
            value={searchDraft.checkInDate}
            onChange={(e) => {
              const nextCheckIn = e.target.value;
              const patch: { checkInDate: string; checkOutDate?: string } = {
                checkInDate: nextCheckIn,
              };
              if (nextCheckIn && searchDraft.checkOutDate <= nextCheckIn) {
                const nextDay = new Date(`${nextCheckIn}T00:00:00Z`);
                nextDay.setUTCDate(nextDay.getUTCDate() + 1);
                patch.checkOutDate = nextDay.toISOString().slice(0, 10);
              }
              setSearchDraft(patch);
            }}
            className="h-11 w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 text-sm text-on-surface focus:border-primary focus:outline-none"
          />
        </div>

        <div className="md:col-span-3">
          <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant">
            <Calendar className="h-3.5 w-3.5 text-primary" />
            <span>Trả phòng</span>
          </label>
          <input
            type="date"
            min={searchDraft.checkInDate || today}
            value={searchDraft.checkOutDate}
            onChange={(e) => setSearchDraft({ checkOutDate: e.target.value })}
            className="h-11 w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 text-sm text-on-surface focus:border-primary focus:outline-none"
          />
        </div>

        <div className="md:col-span-1">
          <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant">
            <Users className="h-3.5 w-3.5 text-primary" />
            <span>Khách</span>
          </label>
          <select
            value={searchDraft.guests}
            onChange={(e) => setSearchDraft({ guests: Number(e.target.value) })}
            className="h-11 w-full rounded-xl border border-outline-variant bg-surface-container-low px-2.5 text-sm text-on-surface focus:border-primary focus:outline-none"
          >
            {[1, 2, 3, 4, 5, 6, 8, 10].map((num) => (
              <option key={num} value={num}>
                {num}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2">
          <button
            type="submit"
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-on-primary hover:bg-primary/90 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Search className="h-4 w-4" />
            <span>Tìm phòng</span>
          </button>
        </div>
      </div>
    </form>
  );
}
