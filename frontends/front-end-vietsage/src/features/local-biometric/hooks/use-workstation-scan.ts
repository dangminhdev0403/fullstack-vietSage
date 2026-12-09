"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import { setStationAudioDelegated } from "@/features/request-realtime/audio-notifier";
import { workstationRepository } from "../repositories/workstation-repository";
import type { IntakePayloadV2 } from "../intake/intake-contract";

export type WorkstationScanState = 
  | { phase: 'checking' }
  | { phase: 'offline' }
  | { phase: 'ready' }
  | { phase: 'requested'; scanRequestId: string; expiresAt: number }
  | { phase: 'receiving' }
  | { phase: 'received'; payload: IntakePayloadV2; capturedTransferId: string }
  | { phase: 'expired' }
  | { phase: 'error'; message: string };

export type UseWorkstationScanOptions = {
  autoRearm?: boolean;
  continuous?: boolean;
  rearmDelayMs?: number;
  duplicateSuppressMs?: number;
};

const DEFAULT_REARM_DELAY_MS = 1_500;
const DEFAULT_DUPLICATE_SUPPRESS_MS = 5_000;

export function useWorkstationScan(
  hotelId: string,
  options?: boolean | UseWorkstationScanOptions,
) {
  const autoRearm =
    typeof options === "boolean"
      ? options
      : Boolean(options?.autoRearm ?? options?.continuous ?? false);
  const rearmDelayMs =
    typeof options === "object" && options?.rearmDelayMs !== undefined
      ? options.rearmDelayMs
      : DEFAULT_REARM_DELAY_MS;
  const duplicateSuppressMs =
    typeof options === "object" && options?.duplicateSuppressMs !== undefined
      ? options.duplicateSuppressMs
      : DEFAULT_DUPLICATE_SUPPRESS_MS;

  const [state, setState] = useState<WorkstationScanState>({ phase: "checking" });
  const [workstationStatus, setWorkstationStatus] = useState<{
    hotelId: string;
    bound: boolean;
    online: boolean;
    linkedBy?: { email: string; roleName: string };
  } | null>(null);
  
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const scanTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rearmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  
  const currentScanIdRef = useRef<string | null>(null);
  const pollingRef = useRef(false);
  const mountedRef = useRef(true);
  const scanEpochRef = useRef(0);
  const autoRearmRef = useRef(autoRearm);
  const rearmDelayMsRef = useRef(rearmDelayMs);
  const duplicateSuppressMsRef = useRef(duplicateSuppressMs);
  const lastEmittedCardRef = useRef<{ identityNumber: string; emittedAt: number } | null>(null);
  const startScanRef = useRef<(isAutoRearm: boolean) => Promise<void>>(async () => {});

  useEffect(() => {
    autoRearmRef.current = autoRearm;
    rearmDelayMsRef.current = rearmDelayMs;
    duplicateSuppressMsRef.current = duplicateSuppressMs;
    if (!autoRearm && rearmTimerRef.current) {
      clearTimeout(rearmTimerRef.current);
      rearmTimerRef.current = null;
    }
  }, [autoRearm, duplicateSuppressMs, rearmDelayMs]);
  
  const clearTimers = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (scanTimerRef.current) {
      clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (rearmTimerRef.current) {
      clearTimeout(rearmTimerRef.current);
      rearmTimerRef.current = null;
    }
  }, []);

  const checkStatus = useCallback(async () => {
    try {
      const res = await workstationRepository.getPairingStatus(hotelId);
      setStationAudioDelegated(hotelId, Boolean((res.bound || res.online) && res.online));
      setWorkstationStatus({
        hotelId,
        bound: res.bound || res.online,
        online: res.online,
        linkedBy: res.linkedBy,
      });
      if (res.online) {
        setState((prev) => (prev.phase === 'checking' || prev.phase === 'offline' || prev.phase === 'error' ? { phase: 'ready' } : prev));
      } else {
        setState((prev) => (prev.phase === 'checking' || prev.phase === 'ready' || prev.phase === 'error' ? { phase: 'offline' } : prev));
      }
    } catch {
      setState((prev) => prev.phase === "checking"
        ? { phase: "error", message: "Chưa kiểm tra được trạng thái máy quét" }
        : prev);
    }
  }, [hotelId]);

  useEffect(() => {
    const initialCheck = setTimeout(() => void checkStatus(), 0);
    return () => clearTimeout(initialCheck);
  }, [checkStatus]);

  useEffect(() => {
    const interval = state.phase === "offline" ? 3_000 : 30_000;
    timerRef.current = setInterval(checkStatus, interval);
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [checkStatus, state.phase]);

  const startScan = useCallback(async (isAutoRearm: boolean) => {
    const epoch = ++scanEpochRef.current;
    try {
      const previousScanId = currentScanIdRef.current;
      currentScanIdRef.current = null;
      if (scanTimerRef.current) {
        clearInterval(scanTimerRef.current);
        scanTimerRef.current = null;
      }
      if (rearmTimerRef.current) {
        clearTimeout(rearmTimerRef.current);
        rearmTimerRef.current = null;
      }
      if (!isAutoRearm) {
        lastEmittedCardRef.current = null;
        setState({ phase: 'checking' });
      }
      if (previousScanId) {
        await workstationRepository.discardScan(previousScanId, hotelId);
      }
      if (!mountedRef.current || scanEpochRef.current !== epoch) {
        return;
      }
      const res = await workstationRepository.requestScan(hotelId);
      if (!mountedRef.current || scanEpochRef.current !== epoch) {
        // Component unmounted or scan was cancelled while POST /scans was in flight
        void workstationRepository.discardScan(res.scanRequestId, hotelId);
        return;
      }
      currentScanIdRef.current = res.scanRequestId;
      setState({ phase: 'requested', scanRequestId: res.scanRequestId, expiresAt: res.expiresAt });
      
      if (scanTimerRef.current) {
        clearInterval(scanTimerRef.current);
        scanTimerRef.current = null;
      }
      scanTimerRef.current = setInterval(async () => {
        if (currentScanIdRef.current !== res.scanRequestId || pollingRef.current) return;
        const expireScan = () => {
          setState({ phase: "expired" });
          currentScanIdRef.current = null;
          if (scanTimerRef.current) {
            clearInterval(scanTimerRef.current);
            scanTimerRef.current = null;
          }
        };
        if (Date.now() >= res.expiresAt) {
          expireScan();
          return;
        }
        pollingRef.current = true;
        try {
          const scan = await workstationRepository.readScan(res.scanRequestId, hotelId);
          if (currentScanIdRef.current !== res.scanRequestId) return;
          if (scan.status === "received" && scan.payload) {
            const completedScanId = scan.scanRequestId;
            currentScanIdRef.current = null;
            if (scanTimerRef.current) {
              clearInterval(scanTimerRef.current);
              scanTimerRef.current = null;
            }

            const incomingId = scan.payload.guest.identityNumber.trim().toUpperCase();
            const now = Date.now();
            const lastCard = lastEmittedCardRef.current;
            const isDuplicateRestingCard =
              autoRearmRef.current &&
              Boolean(incomingId) &&
              lastCard !== null &&
              lastCard.identityNumber === incomingId &&
              now - lastCard.emittedAt < duplicateSuppressMsRef.current;

            if (!isDuplicateRestingCard) {
              if (incomingId) {
                lastEmittedCardRef.current = { identityNumber: incomingId, emittedAt: now };
              }
              setState({ phase: 'received', payload: scan.payload, capturedTransferId: scan.payload.transferId });
            }

            await workstationRepository.acknowledgeScan(completedScanId, hotelId);

            if (autoRearmRef.current && mountedRef.current && scanEpochRef.current === epoch) {
              if (rearmTimerRef.current) {
                clearTimeout(rearmTimerRef.current);
              }
              rearmTimerRef.current = setTimeout(() => {
                rearmTimerRef.current = null;
                if (!mountedRef.current || !autoRearmRef.current || scanEpochRef.current !== epoch) {
                  return;
                }
                void startScanRef.current(true);
              }, rearmDelayMsRef.current);
            }
          } else if (Date.now() >= scan.expiresAt) {
            expireScan();
          }
        } catch (error: unknown) {
          if (
            currentScanIdRef.current === res.scanRequestId &&
            (Date.now() >= res.expiresAt || (error as { status?: number } | null)?.status === 404)
          ) {
            expireScan();
          }
        } finally {
          pollingRef.current = false;
        }
      }, 750);
    } catch (error) {
      if (!mountedRef.current || scanEpochRef.current !== epoch) return;
      setState({
        phase: "error",
        message: error instanceof Error ? error.message : "Không thể bắt đầu quét CCCD",
      });
    }
  }, [hotelId]);

  useEffect(() => {
    startScanRef.current = startScan;
  }, [startScan]);

  const requestScan = useCallback(async () => {
    await startScan(false);
  }, [startScan]);

  const disconnect = useCallback(async () => {
    scanEpochRef.current += 1;
    lastEmittedCardRef.current = null;
    if (rearmTimerRef.current) {
      clearTimeout(rearmTimerRef.current);
      rearmTimerRef.current = null;
    }
    await workstationRepository.disconnect(hotelId);
    setWorkstationStatus({ hotelId, bound: false, online: false });
    setState({ phase: "offline" });
  }, [hotelId]);

  const cancelScan = useCallback(async () => {
    scanEpochRef.current += 1;
    lastEmittedCardRef.current = null;
    const activeScanId = currentScanIdRef.current;
    currentScanIdRef.current = null;
    if (scanTimerRef.current) {
      clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (rearmTimerRef.current) {
      clearTimeout(rearmTimerRef.current);
      rearmTimerRef.current = null;
    }
    if (activeScanId) {
      await workstationRepository.discardScan(activeScanId, hotelId);
    }
    if (!mountedRef.current) return;
    setState((prev) =>
      prev.phase === "requested" || prev.phase === "receiving" || prev.phase === "expired"
        ? { phase: "ready" }
        : prev,
    );
  }, [hotelId]);

  const reset = useCallback(() => {
    scanEpochRef.current += 1;
    lastEmittedCardRef.current = null;
    if (currentScanIdRef.current) {
      workstationRepository.discardScan(currentScanIdRef.current, hotelId).catch(() => {});
      currentScanIdRef.current = null;
    }
    if (scanTimerRef.current) {
      clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (rearmTimerRef.current) {
      clearTimeout(rearmTimerRef.current);
      rearmTimerRef.current = null;
    }
    setState({ phase: 'checking' });
    checkStatus();
  }, [hotelId, checkStatus]);

  useEffect(() => {
    mountedRef.current = true;
    const handlePageExit = () => {
      scanEpochRef.current += 1;
      const activeScanId = currentScanIdRef.current;
      if (activeScanId) {
        currentScanIdRef.current = null;
        void workstationRepository.discardScan(activeScanId, hotelId);
      }
    };
    window.addEventListener("pagehide", handlePageExit);
    return () => {
      mountedRef.current = false;
      window.removeEventListener("pagehide", handlePageExit);
      clearTimers();
      handlePageExit();
    };
  }, [clearTimers, hotelId]);

  return {
    state, requestScan, cancelScan, disconnect, reset,
    workstationStatus: workstationStatus?.hotelId === hotelId ? workstationStatus : null,
  };
}
