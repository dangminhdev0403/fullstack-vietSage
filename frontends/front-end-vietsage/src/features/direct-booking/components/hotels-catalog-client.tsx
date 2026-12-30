"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowUpDown, MapPin, RotateCcw, SlidersHorizontal, Star } from "lucide-react";
import { StorefrontHeader } from "./storefront-header";
import { StorefrontFooter } from "./storefront-footer";
import { SearchBar } from "./search-bar";
import { StorefrontSelect, type StorefrontSelectOption } from "./storefront-select";
import { HotelCard } from "./hotel-card";
import { usePublicHotels } from "../resources/direct-booking-resource";
import { useBookingStore } from "../store/booking-store";
import type { PublicHotelsSortBy } from "../types/direct-booking-contract";

export function HotelsCatalogClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchDraft = useBookingStore((state) => state.searchDraft);
  const setSearchDraft = useBookingStore((state) => state.setSearchDraft);

  const [city, setCity] = useState(searchParams.get("city") ?? "");
  const [keyword, setKeyword] = useState(searchParams.get("keyword") ?? "");
  const [minPrice, setMinPrice] = useState(searchParams.get("minPrice") ?? "");
  const [maxPrice, setMaxPrice] = useState(searchParams.get("maxPrice") ?? "");
  const [starRating, setStarRating] = useState(searchParams.get("starRating") ?? "");
  const [sortBy, setSortBy] = useState<PublicHotelsSortBy>(
    (searchParams.get("sortBy") as PublicHotelsSortBy) || "rating_desc",
  );
  const [page, setPage] = useState(Number(searchParams.get("page") || "1"));

  useEffect(() => {
    const paramCity = searchParams.get("city") ?? "";
    const paramKeyword = searchParams.get("keyword") ?? "";
    const paramCheckIn = searchParams.get("checkInDate");
    const paramCheckOut = searchParams.get("checkOutDate");
    const paramGuests = searchParams.get("guests");
    if (paramCheckIn || paramCheckOut || paramGuests || paramCity || paramKeyword) {
      setSearchDraft({
        ...(paramCity ? { city: paramCity } : {}),
        ...(paramKeyword ? { keyword: paramKeyword } : {}),
        ...(paramCheckIn ? { checkInDate: paramCheckIn } : {}),
        ...(paramCheckOut ? { checkOutDate: paramCheckOut } : {}),
        ...(paramGuests ? { guests: Number(paramGuests) || 2 } : {}),
      });
    }
  }, [searchParams, setSearchDraft]);

  const activeKeyword = keyword || searchDraft.keyword;
  const activeCity = city || searchDraft.city;

  const { data, isLoading, isFetching } = usePublicHotels({
    city: activeCity || undefined,
    keyword: activeKeyword || undefined,
    minPrice: minPrice ? Number(minPrice) : undefined,
    maxPrice: maxPrice ? Number(maxPrice) : undefined,
    starRating: starRating ? Number(starRating) : undefined,
    sortBy,
    page,
    limit: 12,
  });

  const handleResetFilters = () => {
    setCity("");
    setKeyword("");
    setMinPrice("");
    setMaxPrice("");
    setStarRating("");
    setSortBy("rating_desc");
    setPage(1);
    setSearchDraft({ city: "", keyword: "" });
    router.replace("/hotels");
  };

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  const cityFilterOptions = useMemo<StorefrontSelectOption[]>(
    () => [
      { value: "", label: "Tất cả điểm đến" },
      ...(data?.cities ?? []).map((c) => ({ value: c, label: c })),
    ],
    [data?.cities],
  );

  const starFilterOptions: ReadonlyArray<StorefrontSelectOption> = [
    { value: "", label: "Mọi hạng sao" },
    { value: "5", label: "5 sao tiêu chuẩn" },
    { value: "4", label: "Từ 4 sao trở lên" },
    { value: "3", label: "Từ 3 sao trở lên" },
  ];

  const sortOptions: ReadonlyArray<StorefrontSelectOption> = [
    { value: "rating_desc", label: "Đánh giá cao nhất" },
    { value: "price_asc", label: "Giá thấp đến cao" },
    { value: "price_desc", label: "Giá cao đến thấp" },
    { value: "newest", label: "Mới cập nhật" },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <StorefrontHeader />

      <main className="flex-1 mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-8">
        <div className="space-y-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">
              Danh mục khách sạn
            </p>
            <h1 className="mt-1 text-2xl sm:text-3xl font-bold text-on-surface text-balance">
              Tìm điểm lưu trú phù hợp cho kỳ nghỉ của bạn
            </h1>
          </div>

          <SearchBar
            compact
            cities={data?.cities ?? []}
            hotels={data?.items ?? []}
            onSubmitSearch={(nextDraft) => {
              setCity(nextDraft.city);
              setKeyword(nextDraft.keyword);
              setPage(1);
            }}
          />
        </div>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Filters Sidebar */}
          <aside className="lg:col-span-3 space-y-5">
            <div className="rounded-2xl border border-outline-variant bg-surface p-5 space-y-5">
              <div className="flex items-center justify-between border-b border-outline-variant/60 pb-3">
                <h2 className="text-base font-bold text-on-surface flex items-center gap-2 text-balance">
                  <SlidersHorizontal className="h-4 w-4 text-primary" />
                  <span>Bộ lọc</span>
                </h2>
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Đặt lại</span>
                </button>
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="catalog-city-select"
                  className="block text-xs font-semibold text-on-surface-variant"
                >
                  Tỉnh / Thành phố
                </label>
                <StorefrontSelect
                  id="catalog-city-select"
                  value={activeCity}
                  options={cityFilterOptions}
                  leadingIcon={<MapPin className="h-4 w-4" />}
                  onChange={(val) => {
                    setCity(val);
                    setSearchDraft({ city: val });
                    setPage(1);
                  }}
                />
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="catalog-star-select"
                  className="block text-xs font-semibold text-on-surface-variant"
                >
                  Hạng sao tối thiểu
                </label>
                <StorefrontSelect
                  id="catalog-star-select"
                  value={starRating}
                  options={starFilterOptions}
                  leadingIcon={<Star className="h-4 w-4" />}
                  onChange={(val) => {
                    setStarRating(val);
                    setPage(1);
                  }}
                />
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-on-surface-variant">
                  Khoảng giá mỗi đêm (VND)
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min={0}
                    step={100000}
                    placeholder="Từ"
                    value={minPrice}
                    onChange={(e) => {
                      setMinPrice(e.target.value);
                      setPage(1);
                    }}
                    className="h-10 w-full rounded-xl border border-outline-variant bg-surface-container-low px-3 text-sm text-on-surface focus:border-primary focus:outline-none"
                  />
                  <input
                    type="number"
                    min={0}
                    step={100000}
                    placeholder="Đến"
                    value={maxPrice}
                    onChange={(e) => {
                      setMaxPrice(e.target.value);
                      setPage(1);
                    }}
                    className="h-10 w-full rounded-xl border border-outline-variant bg-surface-container-low px-3 text-sm text-on-surface focus:border-primary focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </aside>

          {/* Results Grid */}
          <section className="lg:col-span-9 space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-on-surface-variant">
                {isLoading
                  ? "Đang tải danh sách khách sạn..."
                  : `Tìm thấy ${data?.total ?? 0} khách sạn phù hợp`}
                {isFetching && !isLoading ? " • Đang cập nhật..." : ""}
              </p>

              <div className="flex items-center gap-2.5">
                <label
                  htmlFor="catalog-sort-select"
                  className="text-xs font-semibold text-on-surface-variant whitespace-nowrap"
                >
                  Sắp xếp:
                </label>
                <StorefrontSelect
                  id="catalog-sort-select"
                  value={sortBy}
                  options={sortOptions}
                  align="right"
                  leadingIcon={<ArrowUpDown className="h-4 w-4" />}
                  className="min-w-[200px]"
                  onChange={(val) => {
                    setSortBy(val as PublicHotelsSortBy);
                    setPage(1);
                  }}
                />
              </div>
            </div>

            {isLoading ? (
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                {[1, 2, 3, 4].map((idx) => (
                  <div
                    key={idx}
                    className="h-80 animate-pulse rounded-2xl border border-outline-variant bg-surface"
                  />
                ))}
              </div>
            ) : data && data.items.length > 0 ? (
              <>
                <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                  {data.items.map((hotel) => (
                    <HotelCard
                      key={hotel.id}
                      hotel={hotel}
                      checkInDate={searchDraft.checkInDate}
                      checkOutDate={searchDraft.checkOutDate}
                      guests={searchDraft.guests}
                    />
                  ))}
                </div>

                {totalPages > 1 ? (
                  <div className="flex items-center justify-center gap-2 pt-4">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="rounded-xl border border-outline-variant bg-surface px-4 py-2 text-sm font-semibold text-on-surface hover:bg-surface-container disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      Trang trước
                    </button>
                    <span className="px-3 text-sm font-medium text-on-surface-variant whitespace-nowrap">
                      Trang {page} / {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="rounded-xl border border-outline-variant bg-surface px-4 py-2 text-sm font-semibold text-on-surface hover:bg-surface-container disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      Trang sau
                    </button>
                  </div>
                ) : null}
              </>
            ) : (
              <div className="rounded-2xl border border-outline-variant bg-surface p-10 text-center space-y-3">
                <p className="text-base font-bold text-on-surface text-balance">
                  Không tìm thấy khách sạn phù hợp
                </p>
                <p className="text-sm text-on-surface-variant text-pretty">
                  Hãy thử mở rộng khoảng giá hoặc chọn điểm đến khác.
                </p>
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-on-primary cursor-pointer whitespace-nowrap"
                >
                  Xóa toàn bộ bộ lọc
                </button>
              </div>
            )}
          </section>
        </div>
      </main>

      <StorefrontFooter />
    </div>
  );
}
