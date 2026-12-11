"use client";

import { useAlertAudioStore } from "./store/alert-audio-store";

type AudioWindow = Window &
  typeof globalThis & {
    webkitAudioContext?: typeof AudioContext;
  };

export type AlertAudioState = "ready" | "locked" | "unsupported";

const STATION_CACHE_TTL_MS = 15_000;
const DEDUP_TTL_MS = 10_000;

let sharedAudioContext: AudioContext | null = null;
let unlockListenersAttached = false;
let currentAudioState: AlertAudioState = "locked";
const audioStateListeners = new Set<() => void>();

const stationDelegationCache = new Map<string, { online: boolean; expiresAt: number }>();
const stationInFlightChecks = new Map<string, Promise<boolean>>();
const claimedAlertAudioKeys = new Map<string, number>();
let audioDedupChannel: BroadcastChannel | null = null;

function emitAudioState(next: AlertAudioState) {
  if (currentAudioState === next) return;
  currentAudioState = next;
  audioStateListeners.forEach((listener) => listener());
}

export function getAlertAudioState(): AlertAudioState {
  if (typeof window === "undefined") return "locked";
  const audioWindow = window as AudioWindow;
  if (!(audioWindow.AudioContext ?? audioWindow.webkitAudioContext)) {
    return "unsupported";
  }
  if (sharedAudioContext?.state === "running") {
    return "ready";
  }
  return currentAudioState;
}

export function subscribeAlertAudioState(listener: () => void): () => void {
  audioStateListeners.add(listener);
  return () => {
    audioStateListeners.delete(listener);
  };
}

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

function createOrGetAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;

  if (!sharedAudioContext) {
    const audioWindow = window as AudioWindow;
    const AudioContextCtor = audioWindow.AudioContext ?? audioWindow.webkitAudioContext;
    if (!AudioContextCtor) {
      emitAudioState("unsupported");
      return null;
    }
    sharedAudioContext = new AudioContextCtor();
    sharedAudioContext.onstatechange = () => {
      if (!sharedAudioContext) return;
      emitAudioState(sharedAudioContext.state === "running" ? "ready" : "locked");
    };
  }

  emitAudioState(sharedAudioContext.state === "running" ? "ready" : "locked");
  return sharedAudioContext;
}

async function ensureRunningAudioContext(): Promise<AudioContext | null> {
  const context = createOrGetAudioContext();
  if (!context) return null;

  if (context.state === "suspended") {
    try {
      await context.resume();
    } catch {
      emitAudioState("locked");
      return null;
    }
  }

  const isRunning = context.state === "running";
  emitAudioState(isRunning ? "ready" : "locked");
  return isRunning ? context : null;
}

export function initAlertAudioUnlock(): void {
  if (typeof window === "undefined" || unlockListenersAttached) return;
  const audioWindow = window as AudioWindow;
  if (!(audioWindow.AudioContext ?? audioWindow.webkitAudioContext)) {
    emitAudioState("unsupported");
    return;
  }

  unlockListenersAttached = true;

  const detach = () => {
    window.removeEventListener("pointerdown", handleUnlock);
    window.removeEventListener("keydown", handleUnlock);
    window.removeEventListener("touchstart", handleUnlock);
    window.removeEventListener("click", handleUnlock);
  };

  const handleUnlock = () => {
    void ensureRunningAudioContext().then((ctx) => {
      if (ctx && ctx.state === "running") {
        detach();
      }
    });
  };

  window.addEventListener("pointerdown", handleUnlock, { passive: true });
  window.addEventListener("keydown", handleUnlock, { passive: true });
  window.addEventListener("touchstart", handleUnlock, { passive: true });
  window.addEventListener("click", handleUnlock, { passive: true });
}

type ToneStep = {
  frequency: number;
  offset: number;
  duration: number;
  peakGain: number;
  type: OscillatorType;
  harmonicRatio?: number;
};

function scheduleToneSequence(context: AudioContext, steps: readonly ToneStep[]) {
  const startAt = context.currentTime + 0.01;

  for (const step of steps) {
    const noteStart = startAt + step.offset;
    const oscillator = context.createOscillator();
    const gain = context.createGain();

    oscillator.type = step.type;
    oscillator.frequency.setValueAtTime(step.frequency, noteStart);

    gain.gain.setValueAtTime(0.0001, noteStart);
    gain.gain.exponentialRampToValueAtTime(step.peakGain, noteStart + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, noteStart + step.duration);

    oscillator.connect(gain);
    gain.connect(context.destination);

    oscillator.start(noteStart);
    oscillator.stop(noteStart + step.duration + 0.02);

    if (step.harmonicRatio) {
      const harmonic = context.createOscillator();
      const harmonicGain = context.createGain();
      harmonic.type = "sine";
      harmonic.frequency.setValueAtTime(step.frequency * step.harmonicRatio, noteStart);
      harmonicGain.gain.setValueAtTime(0.0001, noteStart);
      harmonicGain.gain.exponentialRampToValueAtTime(step.peakGain * 0.35, noteStart + 0.012);
      harmonicGain.gain.exponentialRampToValueAtTime(0.0001, noteStart + step.duration * 0.75);
      harmonic.connect(harmonicGain);
      harmonicGain.connect(context.destination);
      harmonic.start(noteStart);
      harmonic.stop(noteStart + step.duration + 0.02);
    }
  }
}

export type RequestAlertSoundOptions = {
  hotelId?: string;
  dedupKey?: string;
  force?: boolean;
};

export function playRequestAlertSound(
  isUrgent = false,
  options?: RequestAlertSoundOptions,
) {
  if (!options?.force && !useAlertAudioStore.getState().soundEnabled) {
    return;
  }
  if (options?.hotelId) {
    if (isStationAudioDelegated(options.hotelId)) {
      return;
    }
    void refreshStationAudioDelegation(options.hotelId);
  }
  if (options?.dedupKey && !claimAlertAudioKey(options.dedupKey)) {
    return;
  }

  initAlertAudioUnlock();

  const steps: ToneStep[] = isUrgent
    ? [
        { frequency: 880, offset: 0, duration: 0.18, peakGain: 0.24, type: "triangle", harmonicRatio: 1.5 },
        { frequency: 1108.73, offset: 0.14, duration: 0.18, peakGain: 0.25, type: "triangle", harmonicRatio: 1.5 },
        { frequency: 1318.51, offset: 0.28, duration: 0.22, peakGain: 0.26, type: "triangle", harmonicRatio: 1.5 },
        { frequency: 880, offset: 0.56, duration: 0.18, peakGain: 0.24, type: "triangle", harmonicRatio: 1.5 },
        { frequency: 1108.73, offset: 0.70, duration: 0.18, peakGain: 0.25, type: "triangle", harmonicRatio: 1.5 },
        { frequency: 1318.51, offset: 0.84, duration: 0.26, peakGain: 0.26, type: "triangle", harmonicRatio: 1.5 },
      ]
    : [
        { frequency: 523.25, offset: 0, duration: 0.16, peakGain: 0.20, type: "sine", harmonicRatio: 2 },
        { frequency: 659.25, offset: 0.13, duration: 0.16, peakGain: 0.21, type: "sine", harmonicRatio: 2 },
        { frequency: 783.99, offset: 0.26, duration: 0.18, peakGain: 0.22, type: "sine", harmonicRatio: 2 },
        { frequency: 1046.5, offset: 0.39, duration: 0.28, peakGain: 0.22, type: "sine", harmonicRatio: 1.5 },
      ];

  void ensureRunningAudioContext().then((context) => {
    if (!context) return;
    scheduleToneSequence(context, steps);
  });
}

export type MessageAlertSoundOptions = {
  dedupKey?: string;
  force?: boolean;
};

export function playMessageAlertSound(options?: MessageAlertSoundOptions) {
  if (!options?.force && !useAlertAudioStore.getState().soundEnabled) {
    return;
  }
  if (options?.dedupKey && !claimAlertAudioKey(`msg:${options.dedupKey}`)) {
    return;
  }

  initAlertAudioUnlock();

  const steps: ToneStep[] = [
    { frequency: 587.33, offset: 0, duration: 0.12, peakGain: 0.20, type: "sine", harmonicRatio: 2 },
    { frequency: 880, offset: 0.11, duration: 0.18, peakGain: 0.22, type: "sine", harmonicRatio: 2 },
  ];

  void ensureRunningAudioContext().then((context) => {
    if (!context) return;
    scheduleToneSequence(context, steps);
  });
}

export async function unlockAndTestAlertAudio(): Promise<boolean> {
  const context = await ensureRunningAudioContext();
  if (!context) return false;

  scheduleToneSequence(context, [
    { frequency: 523.25, offset: 0, duration: 0.14, peakGain: 0.20, type: "sine", harmonicRatio: 2 },
    { frequency: 783.99, offset: 0.12, duration: 0.22, peakGain: 0.22, type: "sine", harmonicRatio: 2 },
  ]);
  return true;
}
