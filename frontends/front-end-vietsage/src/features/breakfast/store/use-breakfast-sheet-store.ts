"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { safeStorage } from "@/core/storage/safe-storage";

type BreakfastSheetStore = {
  urlsByHotel: Record<string, string>;
  setHotelSheetUrl: (hotelId: string, url: string) => void;
};

export const useBreakfastSheetStore = create<BreakfastSheetStore>()(
  persist(
    (set) => ({
      urlsByHotel: {},
      setHotelSheetUrl: (hotelId, url) =>
        set((state) => ({
          urlsByHotel: {
            ...state.urlsByHotel,
            [hotelId]: url,
          },
        })),
    }),
    {
      name: "vietsage.breakfast-sheet.v1",
      storage: createJSONStorage(() => safeStorage),
    },
  ),
);
