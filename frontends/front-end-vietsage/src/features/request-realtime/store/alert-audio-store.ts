"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { safeStorage } from "@/core/storage/safe-storage";

export type AlertAudioPrefsState = {
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
  toggleSoundEnabled: () => void;
};

export const useAlertAudioStore = create<AlertAudioPrefsState>()(
  persist(
    (set) => ({
      soundEnabled: true,
      setSoundEnabled: (soundEnabled: boolean) => set({ soundEnabled }),
      toggleSoundEnabled: () =>
        set((state) => ({ soundEnabled: !state.soundEnabled })),
    }),
    {
      name: "vietsage_alert_audio_prefs",
      storage: createJSONStorage(() => safeStorage),
      partialize: (state) => ({
        soundEnabled: state.soundEnabled,
      }),
    },
  ),
);
