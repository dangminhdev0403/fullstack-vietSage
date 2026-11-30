"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { safeStorage } from "@/core/storage/safe-storage";

const STORAGE_KEY = "vietsage:scanner-connect-guard:v1";
const SESSION_RETENTION_MS = 24 * 60 * 60 * 1_000;
const MAX_STORED_SESSIONS = 40;

export const SCANNER_CONNECT_TIMEOUT_SECONDS = 120;

export interface ScannerConnectSessionRecord {
  startedAt: number;
  consumedAt?: number;
  hotelName?: string;
}

interface ScannerConnectGuardState {
  sessions: Record<string, ScannerConnectSessionRecord>;
  registerSession: (sessionKey: string, now?: number) => ScannerConnectSessionRecord;
  markConsumed: (sessionKey: string, hotelName?: string, now?: number) => void;
}

function pruneSessions(
  sessions: Record<string, ScannerConnectSessionRecord>,
  now: number,
): Record<string, ScannerConnectSessionRecord> {
  const entries = Object.entries(sessions)
    .filter(([, record]) => now - record.startedAt < SESSION_RETENTION_MS)
    .sort(([, a], [, b]) => b.startedAt - a.startedAt)
    .slice(0, MAX_STORED_SESSIONS);

  return Object.fromEntries(entries);
}

export const useScannerConnectGuardStore = create<ScannerConnectGuardState>()(
  persist(
    (set, get) => ({
      sessions: {},
      registerSession: (sessionKey, now = Date.now()) => {
        const current = get().sessions;
        const existing = current[sessionKey];
        if (existing) {
          return existing;
        }
        const record: ScannerConnectSessionRecord = { startedAt: now };
        const pruned = pruneSessions(current, now);
        set({
          sessions: {
            ...pruned,
            [sessionKey]: record,
          },
        });
        return record;
      },
      markConsumed: (sessionKey, hotelName, now = Date.now()) => {
        const current = get().sessions;
        const existing = current[sessionKey];
        const pruned = pruneSessions(current, now);
        set({
          sessions: {
            ...pruned,
            [sessionKey]: {
              startedAt: existing?.startedAt ?? now,
              consumedAt: existing?.consumedAt ?? now,
              hotelName: hotelName ?? existing?.hotelName,
            },
          },
        });
      },
    }),
    {
      name: STORAGE_KEY,
      storage: createJSONStorage(() => safeStorage("localStorage")),
      partialize: (state) => ({ sessions: state.sessions }),
    },
  ),
);
