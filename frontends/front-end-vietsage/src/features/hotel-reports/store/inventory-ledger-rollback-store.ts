import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { safeStorage } from "@/core/storage/safe-storage";
import type { UpdateInventoryTransactionInput } from "../types/inventory-ledger-contract";

export type InventoryRowSnapshot = Omit<UpdateInventoryTransactionInput, "version">;

export interface InventorySaveCheckpoint {
  savedAt: string;
  snapshot: InventoryRowSnapshot;
}

const MAX_CHECKPOINTS_PER_ROW = 20;

interface InventoryLedgerRollbackState {
  checkpointsByHotel: Record<string, Record<string, InventorySaveCheckpoint[]>>;
  pushCheckpoint: (
    hotelId: string,
    txId: string,
    snapshot: InventoryRowSnapshot,
  ) => void;
  popCheckpoint: (
    hotelId: string,
    txId: string,
  ) => InventorySaveCheckpoint | null;
  getLatestCheckpoint: (
    hotelId: string,
    txId: string,
  ) => InventorySaveCheckpoint | null;
  clearRowCheckpoints: (hotelId: string, txId: string) => void;
}

export const useInventoryLedgerRollbackStore =
  create<InventoryLedgerRollbackState>()(
    persist(
      (set, get) => ({
        checkpointsByHotel: {},

        pushCheckpoint: (hotelId, txId, snapshot) => {
          set((state) => {
            const hotelMap = state.checkpointsByHotel[hotelId] ?? {};
            const existing = hotelMap[txId] ?? [];
            const nextList = [
              ...existing,
              { savedAt: new Date().toISOString(), snapshot },
            ].slice(-MAX_CHECKPOINTS_PER_ROW);
            return {
              checkpointsByHotel: {
                ...state.checkpointsByHotel,
                [hotelId]: {
                  ...hotelMap,
                  [txId]: nextList,
                },
              },
            };
          });
        },

        popCheckpoint: (hotelId, txId) => {
          const hotelMap = get().checkpointsByHotel[hotelId];
          const existing = hotelMap?.[txId];
          if (!existing || existing.length === 0) return null;
          const latest = existing[existing.length - 1] ?? null;
          set((state) => {
            const currentHotelMap = state.checkpointsByHotel[hotelId] ?? {};
            const currentList = currentHotelMap[txId] ?? [];
            const nextList = currentList.slice(0, -1);
            const nextHotelMap = { ...currentHotelMap };
            if (nextList.length === 0) {
              delete nextHotelMap[txId];
            } else {
              nextHotelMap[txId] = nextList;
            }
            return {
              checkpointsByHotel: {
                ...state.checkpointsByHotel,
                [hotelId]: nextHotelMap,
              },
            };
          });
          return latest;
        },

        getLatestCheckpoint: (hotelId, txId) => {
          const existing = get().checkpointsByHotel[hotelId]?.[txId];
          if (!existing || existing.length === 0) return null;
          return existing[existing.length - 1] ?? null;
        },

        clearRowCheckpoints: (hotelId, txId) => {
          set((state) => {
            const currentHotelMap = state.checkpointsByHotel[hotelId];
            if (!currentHotelMap?.[txId]) return state;
            const nextHotelMap = { ...currentHotelMap };
            delete nextHotelMap[txId];
            return {
              checkpointsByHotel: {
                ...state.checkpointsByHotel,
                [hotelId]: nextHotelMap,
              },
            };
          });
        },
      }),
      {
        name: "vietsage-inventory-ledger-rollback",
        storage: createJSONStorage(() => safeStorage),
      },
    ),
  );
