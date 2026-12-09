"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ownerRequestRealtimeManager } from "@/features/request-realtime/owner-request-realtime-manager";
import { requestRealtimeEnabled } from "@/features/request-realtime/request-realtime-config";
import type { CccdCheckInCapture } from "../components/cccd-check-in-panel";
import { intakePayloadV2Schema, type IntakePayloadV2 } from "../intake/intake-contract";
import { normalizeCheckInBirthDate } from "../utils/check-in-validation";

export type MobileIntakeGuestItem = {
  displayName?: string;
  identityNumber?: string;
  dateOfBirth?: string;
  gender?: string;
  nationality?: string;
  residencePlace?: string;
  identityIssueDate?: string;
  identityExpiryDate?: string;
  race?: string;
  documentKind?: "passport" | "visa" | "cccd" | string;
  missingBcaFields?: string[];
};

export type MobileIntakeReceivedEvent = {
  eventId?: string;
  transferId?: string;
  hotelId?: string;
  capturedAt?: string;
  deviceName?: string | null;
  source?: string;
  targetContext?: string | null;
  targetLabel?: string | null;
  guestCount?: number;
  guests: MobileIntakeGuestItem[];
};

export type MobileIntakeLastReceived = {
  at: number;
  guestNames: string[];
  deviceName?: string | null;
  count: number;
  transferId?: string;
};

export type UseMobileIntakeOptions = {
  hotelId: string;
  active: boolean;
  targetContext: string;
  targetLabel: string;
  onCaptures: (captures: CccdCheckInCapture[], event: MobileIntakeReceivedEvent) => void;
};

const DEDUPE_TTL_MS = 30_000;

export function toCccdCheckInCapture(
  item: MobileIntakeGuestItem,
  meta?: { transferId?: string; capturedAt?: string },
): CccdCheckInCapture {
  const guestDisplayName = (item.displayName ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleUpperCase("vi");
  const guestIdentityNumber = (item.identityNumber ?? "")
    .trim()
    .replace(/\s+/g, "")
    .toUpperCase();
  const rawDob = item.dateOfBirth?.trim();
  const normalizedDob = rawDob ? normalizeCheckInBirthDate(rawDob) || rawDob : undefined;
  const guestGender = item.gender?.trim() || undefined;
  const guestNationality = item.nationality?.trim() || undefined;
  const guestResidencePlace = item.residencePlace?.trim() || undefined;
  const documentKind =
    item.documentKind === "passport" || item.documentKind === "visa"
      ? item.documentKind
      : undefined;

  let payload: IntakePayloadV2 | undefined;
  if (guestDisplayName && guestIdentityNumber && meta?.transferId) {
    const isoDateOfBirth =
      normalizedDob && /^\d{4}-\d{2}-\d{2}$/.test(normalizedDob)
        ? normalizedDob
        : undefined;
    const isoIssueDate =
      item.identityIssueDate && /^\d{4}-\d{2}-\d{2}$/.test(item.identityIssueDate.trim())
        ? item.identityIssueDate.trim()
        : undefined;
    const isoExpiryDate =
      item.identityExpiryDate && /^\d{4}-\d{2}-\d{2}$/.test(item.identityExpiryDate.trim())
        ? item.identityExpiryDate.trim()
        : undefined;

    const candidate = {
      schemaVersion: 2 as const,
      transferId: meta.transferId,
      capturedAt: meta.capturedAt ?? new Date().toISOString(),
      guest: {
        displayName: guestDisplayName,
        identityNumber: guestIdentityNumber,
        ...(isoDateOfBirth ? { dateOfBirth: isoDateOfBirth } : {}),
        ...(guestGender ? { gender: guestGender } : {}),
        ...(guestNationality ? { nationality: guestNationality } : {}),
        ...(isoIssueDate ? { identityIssueDate: isoIssueDate } : {}),
        ...(isoExpiryDate ? { identityExpiryDate: isoExpiryDate } : {}),
        ...(item.race?.trim() ? { race: item.race.trim() } : {}),
        ...(guestResidencePlace ? { residencePlace: guestResidencePlace } : {}),
      },
    };
    const parsed = intakePayloadV2Schema.safeParse(candidate);
    if (parsed.success) {
      payload = parsed.data;
    }
  }

  return {
    guestDisplayName,
    guestIdentityNumber,
    ...(normalizedDob ? { guestDateOfBirth: normalizedDob } : {}),
    ...(guestGender ? { guestGender } : {}),
    ...(guestNationality ? { guestNationality } : {}),
    ...(guestResidencePlace ? { guestResidencePlace } : {}),
    ...(documentKind ? { documentKind } : {}),
    ...(payload ? { payload } : {}),
  };
}

function isMobileIntakeReceivedEvent(value: unknown): value is MobileIntakeReceivedEvent {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as { guests?: unknown };
  return Array.isArray(candidate.guests) && candidate.guests.length > 0;
}

export function useMobileIntake({
  hotelId,
  active,
  targetContext,
  targetLabel,
  onCaptures,
}: UseMobileIntakeOptions) {
  const [socketReady, setSocketReady] = useState(false);
  const [lastReceived, setLastReceived] = useState<MobileIntakeLastReceived | null>(null);

  const onCapturesRef = useRef(onCaptures);
  const targetRef = useRef({ targetLabel, targetContext });
  const enteredRef = useRef(false);
  const seenTransfersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    onCapturesRef.current = onCaptures;
  }, [onCaptures]);

  useEffect(() => {
    const timers = seenTransfersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  useEffect(() => {
    targetRef.current = { targetLabel, targetContext };
    if (active && hotelId && requestRealtimeEnabled && enteredRef.current) {
      ownerRequestRealtimeManager.touchMobileIntake(hotelId, {
        targetLabel,
        targetContext,
      });
    }
  }, [active, hotelId, targetContext, targetLabel]);

  useEffect(() => {
    if (!active || !hotelId || !requestRealtimeEnabled) {
      enteredRef.current = false;
      return;
    }

    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        setSocketReady(ownerRequestRealtimeManager.isReady(hotelId));
      }
    });

    const unsubscribe = ownerRequestRealtimeManager.subscribe(hotelId, {
      onReady: () => {
        if (!cancelled) setSocketReady(true);
      },
      onDisconnect: () => {
        if (!cancelled) setSocketReady(false);
      },
      onMobileIntakeReceived: (rawEvent: unknown) => {
        if (cancelled || !isMobileIntakeReceivedEvent(rawEvent)) return;

        const dedupeKey =
          (typeof rawEvent.transferId === "string" && rawEvent.transferId.trim()) ||
          (typeof rawEvent.eventId === "string" && rawEvent.eventId.trim()) ||
          null;
        if (dedupeKey) {
          if (seenTransfersRef.current.has(dedupeKey)) return;
          const timer = setTimeout(() => {
            seenTransfersRef.current.delete(dedupeKey);
          }, DEDUPE_TTL_MS);
          seenTransfersRef.current.set(dedupeKey, timer);
        }

        const captures = rawEvent.guests
          .filter((item): item is MobileIntakeGuestItem => Boolean(item && typeof item === "object"))
          .map((item) =>
            toCccdCheckInCapture(item, {
              transferId: rawEvent.transferId,
              capturedAt: rawEvent.capturedAt,
            }),
          );
        if (!captures.length) return;

        const guestNames = captures
          .map((capture) => capture.guestDisplayName || capture.guestIdentityNumber)
          .filter(Boolean);

        setLastReceived({
          at: Date.now(),
          guestNames,
          deviceName: rawEvent.deviceName ?? null,
          count: captures.length,
          transferId: rawEvent.transferId,
        });
        onCapturesRef.current(captures, rawEvent);
      },
    });

    const leave = ownerRequestRealtimeManager.enterMobileIntake(hotelId, targetRef.current);
    enteredRef.current = true;

    const handleFocus = () => {
      ownerRequestRealtimeManager.touchMobileIntake(hotelId, targetRef.current);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        ownerRequestRealtimeManager.touchMobileIntake(hotelId, targetRef.current);
      }
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      cancelled = true;
      enteredRef.current = false;
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      leave();
      unsubscribe();
    };
  }, [active, hotelId]);

  const clearLastReceived = useCallback(() => {
    setLastReceived(null);
  }, []);

  return {
    connected: Boolean(active && hotelId && requestRealtimeEnabled && socketReady),
    lastReceived,
    clearLastReceived,
  };
}
