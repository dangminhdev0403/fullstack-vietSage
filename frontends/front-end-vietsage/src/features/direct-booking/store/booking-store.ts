import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { safeStorage } from "@/core/storage/safe-storage";
import type { PublicBookingView } from "@/features/direct-booking/types/direct-booking-contract";

export interface SearchDraft {
  city: string;
  keyword: string;
  checkInDate: string;
  checkOutDate: string;
  guests: number;
}

interface BookingStoreState {
  searchDraft: SearchDraft;
  lastBookingCode: string | null;
  lastLookupToken: string | null;
  lastLookupPhone: string | null;
  lastConfirmation: PublicBookingView | null;
  setSearchDraft: (patch: Partial<SearchDraft>) => void;
  setLastConfirmation: (booking: PublicBookingView) => void;
  clearLastConfirmation: () => void;
}

function getDefaultDates() {
  const now = new Date();
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const dayAfter = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);
  const toYmd = (date: Date) => date.toISOString().slice(0, 10);
  return {
    checkInDate: toYmd(tomorrow),
    checkOutDate: toYmd(dayAfter),
  };
}

const defaults = getDefaultDates();

function mergePersistedSearchDraft(persisted: unknown, current: SearchDraft): SearchDraft {
  const draft = (persisted ?? {}) as Partial<SearchDraft>;
  const checkInDate = draft.checkInDate ?? current.checkInDate;
  const checkOutDate = draft.checkOutDate ?? current.checkOutDate;

  // A persisted browser search must not silently turn into an invalid booking
  // after the calendar rolls over. Keep the user's city/guest choices, but
  // move stale or reversed dates back to the safe default window.
  const datesAreStale = checkInDate < defaults.checkInDate || checkOutDate <= checkInDate;

  return {
    ...current,
    ...draft,
    ...(datesAreStale
      ? {
          checkInDate: defaults.checkInDate,
          checkOutDate: defaults.checkOutDate,
        }
      : { checkInDate, checkOutDate }),
  };
}

export const useBookingStore = create<BookingStoreState>()(
  persist(
    (set) => ({
      searchDraft: {
        city: "",
        keyword: "",
        checkInDate: defaults.checkInDate,
        checkOutDate: defaults.checkOutDate,
        guests: 2,
      },
      lastBookingCode: null,
      lastLookupToken: null,
      lastLookupPhone: null,
      lastConfirmation: null,
      setSearchDraft: (patch) =>
        set((state) => ({
          searchDraft: { ...state.searchDraft, ...patch },
        })),
      setLastConfirmation: (booking) =>
        set({
          lastBookingCode: booking.bookingCode,
          lastLookupToken: booking.lookupToken ?? null,
          lastLookupPhone: booking.guestPhone || null,
          lastConfirmation: booking,
        }),
      clearLastConfirmation: () =>
        set({
          lastBookingCode: null,
          lastLookupToken: null,
          lastLookupPhone: null,
          lastConfirmation: null,
        }),
    }),
    {
      name: "vietsage-booking-web-store",
      storage: createJSONStorage(() => safeStorage("localStorage")),
      partialize: (state) => ({
        searchDraft: state.searchDraft,
        lastBookingCode: state.lastBookingCode,
        lastLookupToken: state.lastLookupToken,
        lastLookupPhone: state.lastLookupPhone,
        lastConfirmation: state.lastConfirmation,
      }),
      merge: (persisted, current) => {
        const state = persisted as Partial<BookingStoreState> | undefined;
        return {
          ...current,
          ...state,
          searchDraft: mergePersistedSearchDraft(state?.searchDraft, current.searchDraft),
        };
      },
    },
  ),
);
