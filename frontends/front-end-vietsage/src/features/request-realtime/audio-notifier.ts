"use client";

type AudioWindow = Window &
  typeof globalThis & {
    webkitAudioContext?: typeof AudioContext;
  };

const STATION_CACHE_TTL_MS = 15_000;
const DEDUP_TTL_MS = 10_000;

let sharedAudioContext: AudioContext | null = null;
let unlockAttempted = false;
const stationDelegationCache = new Map<string, { online: boolean; expiresAt: number }>();
const stationInFlightChecks = new Map<string, Promise<boolean>>();
const claimedAlertAudioKeys = new Map<string, number>();
let audioDedupChannel: BroadcastChannel | null = null;

function ensureDedupChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    return null;
  }
  if (!audioDedupChannel) {
    audioDedupChannel = new BroadcastChannel("vietsage-request-alert-audio");
    audioDedupChannel.onmessage = (event: MessageEvent<{ key?: string; at?: number }>) => {
      const key = event.data?.key;
      if (typeof key === "string" && key) {
        claimedAlertAudioKeys.set(key, Date.now() + DEDUP_TTL_MS);
      }
    };
  }
  return audioDedupChannel;
}

function claimAlertAudioKey(dedupKey: string): boolean {
  const now = Date.now();
  for (const [key, expiresAt] of claimedAlertAudioKeys) {
    if (expiresAt <= now) claimedAlertAudioKeys.delete(key);
  }
  const existing = claimedAlertAudioKeys.get(dedupKey);
  if (existing && existing > now) {
    return false;
  }
  claimedAlertAudioKeys.set(dedupKey, now + DEDUP_TTL_MS);
  try {
    ensureDedupChannel()?.postMessage({ key: dedupKey, at: now });
  } catch {
    // Ignore BroadcastChannel errors
  }
  return true;
}

export function setStationAudioDelegated(hotelId: string, online: boolean): void {
  if (!hotelId) return;
  stationDelegationCache.set(hotelId, {
    online,
    expiresAt: Date.now() + STATION_CACHE_TTL_MS,
  });
}

export function isStationAudioDelegated(hotelId: string): boolean {
  const entry = stationDelegationCache.get(hotelId);
  if (!entry) return false;
  return entry.online;
}

export async function refreshStationAudioDelegation(hotelId: string): Promise<boolean> {
  if (typeof window === "undefined" || !hotelId) return false;
  const now = Date.now();
  const cached = stationDelegationCache.get(hotelId);
  if (cached && cached.expiresAt > now) {
    return cached.online;
  }
  const existing = stationInFlightChecks.get(hotelId);
  if (existing) {
    return existing;
  }

  const checkPromise = fetch(
    `/api/biometric-workstations/hotels/${encodeURIComponent(hotelId)}/pairing`,
    { cache: "no-store" },
  )
    .then(async (res) => {
      if (!res.ok) return false;
      const body = (await res.json().catch(() => null)) as {
        bound?: boolean;
        online?: boolean;
      } | null;
      const online = Boolean(body?.bound && body?.online);
      setStationAudioDelegated(hotelId, online);
      return online;
    })
    .catch(() => false)
    .finally(() => {
      stationInFlightChecks.delete(hotelId);
    });

  stationInFlightChecks.set(hotelId, checkPromise);
  return checkPromise;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;

  if (!sharedAudioContext) {
    const audioWindow = window as AudioWindow;
    const AudioContextCtor = audioWindow.AudioContext ?? audioWindow.webkitAudioContext;
    if (!AudioContextCtor) return null;
    sharedAudioContext = new AudioContextCtor();
  }

  if (!unlockAttempted) {
    unlockAttempted = true;
    const unlock = () => {
      if (sharedAudioContext && sharedAudioContext.state === "suspended") {
        void sharedAudioContext.resume();
      }
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock, { passive: true });
  }

  if (sharedAudioContext.state === "suspended") {
    void sharedAudioContext.resume();
  }

  return sharedAudioContext;
}

export type RequestAlertSoundOptions = {
  hotelId?: string;
  dedupKey?: string;
};

export function playRequestAlertSound(
  isUrgent = false,
  options?: RequestAlertSoundOptions,
) {
  if (options?.hotelId) {
    if (isStationAudioDelegated(options.hotelId)) {
      return;
    }
    void refreshStationAudioDelegation(options.hotelId);
  }
  if (options?.dedupKey && !claimAlertAudioKey(options.dedupKey)) {
    return;
  }

  const context = getAudioContext();
  if (!context) return;

  const startAt = context.currentTime;
  const pattern = isUrgent
    ? [880, 1108.73, 1318.51, 880, 1108.73, 1318.51]
    : [523.25, 659.25, 783.99];

  pattern.forEach((frequency, index) => {
    const offset = index * (isUrgent ? 0.16 : 0.16);
    const oscillator = context.createOscillator();
    const gain = context.createGain();

    oscillator.type = isUrgent ? "triangle" : "sine";
    oscillator.frequency.setValueAtTime(frequency, startAt + offset);

    gain.gain.setValueAtTime(0.0001, startAt + offset);
    gain.gain.exponentialRampToValueAtTime(isUrgent ? 0.16 : 0.12, startAt + offset + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + offset + (isUrgent ? 0.22 : 0.18));

    oscillator.connect(gain);
    gain.connect(context.destination);

    oscillator.start(startAt + offset);
    oscillator.stop(startAt + offset + (isUrgent ? 0.24 : 0.19));
  });
}

export function playMessageAlertSound() {
  const context = getAudioContext();
  if (!context) return;

  const startAt = context.currentTime;
  const pattern = [587.33, 880]; // D5 -> A5 pleasant pop/ding

  pattern.forEach((frequency, index) => {
    const offset = index * 0.12;
    const oscillator = context.createOscillator();
    const gain = context.createGain();

    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(frequency, startAt + offset);

    gain.gain.setValueAtTime(0.0001, startAt + offset);
    gain.gain.exponentialRampToValueAtTime(0.14, startAt + offset + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + offset + 0.10);

    oscillator.connect(gain);
    gain.connect(context.destination);

    oscillator.start(startAt + offset);
    oscillator.stop(startAt + offset + 0.11);
  });
}
