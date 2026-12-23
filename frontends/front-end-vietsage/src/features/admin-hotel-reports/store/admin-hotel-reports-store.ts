import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { safeStorage } from "@/core/storage/safe-storage";
import type {
  AdminHotelReportDetailRange,
  AdminHotelReportsActivityFilter,
  AdminHotelReportsRange,
  AdminHotelReportsSortBy,
  AdminHotelReportsSortDir,
} from "../types/admin-hotel-reports-contract";

interface AdminHotelReportsStoreState {
  range: AdminHotelReportsRange;
  activityLevel: AdminHotelReportsActivityFilter;
  sortBy: AdminHotelReportsSortBy;
  sortDir: AdminHotelReportsSortDir;
  detailRange: AdminHotelReportDetailRange;
  setRange: (range: AdminHotelReportsRange) => void;
  setActivityLevel: (level: AdminHotelReportsActivityFilter) => void;
  setSort: (sortBy: AdminHotelReportsSortBy, sortDir?: AdminHotelReportsSortDir) => void;
  setDetailRange: (range: AdminHotelReportDetailRange) => void;
  resetFilters: () => void;
}

export const useAdminHotelReportsStore = create<AdminHotelReportsStoreState>()(
  persist(
    (set) => ({
      range: "today",
      activityLevel: "all",
      sortBy: "occupancy",
      sortDir: "desc",
      detailRange: "14d",
      setRange: (range) => set({ range }),
      setActivityLevel: (activityLevel) => set({ activityLevel }),
      setSort: (sortBy, sortDir) =>
        set((state) => ({
          sortBy,
          sortDir:
            sortDir ??
            (state.sortBy === sortBy
              ? state.sortDir === "desc"
                ? "asc"
                : "desc"
              : "desc"),
        })),
      setDetailRange: (detailRange) => set({ detailRange }),
      resetFilters: () =>
        set({
          range: "today",
          activityLevel: "all",
          sortBy: "occupancy",
          sortDir: "desc",
        }),
    }),
    {
      name: "vietsage-admin-hotel-reports-filters",
      storage: createJSONStorage(() => safeStorage),
      partialize: (state) => ({
        range: state.range,
        sortBy: state.sortBy,
        sortDir: state.sortDir,
        detailRange: state.detailRange,
      }),
    },
  ),
);
