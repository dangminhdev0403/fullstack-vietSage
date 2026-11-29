"use client";
import { useState, useEffect, useCallback, useRef } from "react";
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

export function useWorkstationScan(hotelId: string) {
  const [state, setState] = useState<WorkstationScanState>({ phase: "checking" });
  const [pairCode, setPairCode] = useState<string | null>(null);
  const [workstationStatus, setWorkstationStatus] = useState<{ hotelId: string; bound: boolean; online: boolean } | null>(null);
  
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const scanTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  
  const currentScanIdRef = useRef<string | null>(null);
  const pollingRef = useRef(false);
  const mountedRef = useRef(true);
  const scanEpochRef = useRef(0);
  
  const clearTimers = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (scanTimerRef.current) {
      clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
  }, []);

  const checkStatus = useCallback(async () => {
    try {
      const res = await workstationRepository.getPairingStatus(hotelId);
      setWorkstationStatus({ hotelId, bound: res.bound || res.online, online: res.online });
      if (res.online) {
        setState((prev) => (prev.phase === 'checking' || prev.phase === 'offline' || prev.phase === 'error' ? { phase: 'ready' } : prev));
        setPairCode(null);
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
    const interval = state.phase === "offline" || pairCode ? 3_000 : 30_000;
    timerRef.current = setInterval(checkStatus, interval);
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [checkStatus, state.phase, pairCode]);

  const requestScan = useCallback(async () => {
    const epoch = ++scanEpochRef.current;
    try {
      const previousScanId = currentScanIdRef.current;
      currentScanIdRef.current = null;
      if (scanTimerRef.current) {
        clearInterval(scanTimerRef.current);
        scanTimerRef.current = null;
      }
      setState({ phase: 'checking' });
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
            setState({ phase: 'received', payload: scan.payload, capturedTransferId: scan.payload.transferId });
            const completedScanId = scan.scanRequestId;
            currentScanIdRef.current = null;
            if (scanTimerRef.current) {
              clearInterval(scanTimerRef.current);
              scanTimerRef.current = null;
            }
            await workstationRepository.acknowledgeScan(completedScanId, hotelId);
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

  const createPairing = useCallback(async () => {
    const res = await workstationRepository.createPairing(hotelId);
    setPairCode(res.code);
  }, [hotelId]);

  const disconnect = useCallback(async () => {
    await workstationRepository.disconnect(hotelId);
    setPairCode(null);
    setWorkstationStatus({ hotelId, bound: false, online: false });
    setState({ phase: "offline" });
  }, [hotelId]);

  const cancelScan = useCallback(async () => {
    scanEpochRef.current += 1;
    const activeScanId = currentScanIdRef.current;
    currentScanIdRef.current = null;
    if (scanTimerRef.current) {
      clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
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
    if (currentScanIdRef.current) {
      workstationRepository.discardScan(currentScanIdRef.current, hotelId).catch(() => {});
      currentScanIdRef.current = null;
    }
    if (scanTimerRef.current) {
      clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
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
    state, pairCode, requestScan, cancelScan, createPairing, disconnect, reset,
    workstationStatus: workstationStatus?.hotelId === hotelId ? workstationStatus : null,
  };
}
