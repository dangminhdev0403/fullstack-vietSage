"use client";
/* eslint-disable react-hooks/exhaustive-deps -- room availability is evaluated against the active modal snapshot. */

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { ViDateTimeInput } from "@/components/ui/vi-date-input";
import {
  CccdCheckInPanel,
  type CccdCheckInCapture,
} from "@/features/local-biometric/components/cccd-check-in-panel";
import { useIdentityDocumentUpload } from "@/features/local-biometric/components/desktop-document-ocr-upload";
import { DeviceConnectionModal } from "@/features/local-biometric/components/device-connection-modal";
import { useMobileIntake } from "@/features/local-biometric/hooks/use-mobile-intake";
import {
  isSameGuestIdentity,
  normalizeIncomingCapture,
  validateGuestForBca,
  type BcaNationalityOption,
} from "@/features/local-biometric/utils/bca-capture-validation";
import {
  formatVnDateInput,
  toDisplayVnDate,
  toIsoDate,
} from "@/features/local-biometric/components/check-in-workspace";
import { matchBcaNationalityCode } from "@/features/local-biometric/utils/identity-document-ocr";
import {
  shouldValidateAsCccd,
  validateCccdNumber,
  validateVietnameseFullName,
} from "@/features/local-biometric/utils/cccd-validator";
import { kbttResource } from "@/features/kbtt/resources/kbtt-resource";
import { staffRoomsResource } from "@/features/hotel-ops/resources/staff-rooms-resource";
import { staffRoomsRepository } from "@/features/hotel-ops/repositories/staff-rooms-repository";
import { invalidateHotelRealtimeQueries } from "@/features/hotel-ops/utils/invalidate-hotel-realtime-queries";
import { checkInRecovery, formatFriendlyCheckInError, isEarlyCheckInError, isLateCheckInError } from "@/features/hotel-ops/utils/check-in-error";
import { RoomCheckoutSettlementModal } from "./room-checkout-settlement-modal";
import {
  parseHotelDatetimeToIso,
  toVietnamDatetimeLocal,
  toVietnamYmd,
} from "@/libs/vietnam-temporal";
import type { HotelRoomSummary } from "@/features/hotel-ops/types/hotel-ops-contract";
import {
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
  showWarningAlert,
  extractErrorRequestId,
} from "@/libs/swal";
import { formatSupportLookupCode } from "@/core/http/request-id";

const TECHNICAL_ERROR_PATTERN =
  /(\b[45]\d\d\b|internal server|failed to fetch|network|timeout|prisma|zod|invalid_|expected |undefined|null|stack|exception|\bat [\w.]+ \()/i;

function resolveFrontDeskCheckInReason(err: unknown): string {
  const friendly = formatFriendlyCheckInError(err).trim();
  if (!friendly || TECHNICAL_ERROR_PATTERN.test(friendly)) {
    return "Lỗi hệ thống khi nhận phòng. Vui lòng thử lại hoặc báo bộ phận kỹ thuật.";
  }
  return friendly;
}
import {
  buildGroupRoomItems,
  type BatchOperationResult,
  type GroupRoomItem,
} from "./group-operations-drawer";

async function checkInGroupRoom(
  hotelId: string,
  room: Pick<GroupRoomItem, "reservationId" | "roomNumber" | "plannedCheckInAt">,
  payload: Parameters<typeof staffRoomsRepository.checkInReservation>[2],
  guestName: string,
) {
  const checkIn = () => staffRoomsRepository.checkInReservation(hotelId, room.reservationId, payload);
  let result;
  try {
    result = await checkIn();
  } catch (error) {
    const early = isEarlyCheckInError(error);
    if (!early && !isLateCheckInError(error)) throw error;
    const confirmation = await showConfirmDialog({
      icon: "warning",
      title: early ? "Nhận phòng sớm?" : "Nhận phòng muộn?",
      text: `Phòng ${room.roomNumber} · ${guestName} · Ngày đến dự kiến: ${toDisplayVnDate(toVietnamYmd(room.plannedCheckInAt) || "")}.`,
      confirmText: early ? "Nhận phòng sớm" : "Nhận phòng muộn",
      cancelText: "Chưa nhận phòng",
    });
    if (!confirmation.isConfirmed) throw error;
    result = await staffRoomsRepository.checkInReservation(hotelId, room.reservationId, {
      ...payload,
      ...(early
        ? { allowEarlyCheckIn: true, confirmEarlyCheckIn: true }
        : { allowLateCheckIn: true, confirmLateCheckIn: true }),
    });
  }
  return result;
}

const cellInputClass =
  "h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs sm:text-sm font-semibold text-slate-900 shadow-2xs outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-100 placeholder:text-slate-400 placeholder:font-normal";
const cellSelectClass =
  "h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:text-sm font-semibold text-slate-900 shadow-2xs outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-100";

function VnDateInput({
  id,
  value,
  onChange,
  className,
  placeholder = "ngày/tháng/năm",
  required,
  allowYearOnly = false,
  ariaInvalid,
}: {
  id?: string;
  value: string;
  onChange: (val: string) => void;
  className?: string;
  placeholder?: string;
  required?: boolean;
  allowYearOnly?: boolean;
  ariaInvalid?: boolean;
}) {
  const isRawYearOnly = /^\d{4}$/.test(value.trim());
  const textVal = isRawYearOnly ? value.trim() : toDisplayVnDate(value);
  const dateInputRef = useRef<HTMLInputElement>(null);

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const trimmed = raw.trim();
    if (!trimmed) {
      onChange("");
      return;
    }
    if (allowYearOnly && /^\d{1,4}$/.test(trimmed) && !raw.includes("/")) {
      const prefix = trimmed.slice(0, 2);
      if (
        (trimmed.length === 4 && Number(trimmed) >= 1900 && Number(trimmed) <= new Date().getFullYear()) ||
        (trimmed.length >= 2 && (prefix === "19" || prefix === "20"))
      ) {
        onChange(trimmed);
        return;
      }
    }
    const formatted = formatVnDateInput(raw, textVal);
    const iso = toIsoDate(formatted);
    if (iso) {
      onChange(iso);
    } else if (!formatted.trim()) {
      onChange("");
    } else {
      onChange(formatted);
    }
  };

  const handleBlur = () => {
    const trimmed = textVal.trim();
    if (!trimmed) {
      onChange("");
      return;
    }
    if (allowYearOnly && /^\d{4}$/.test(trimmed)) {
      const year = Number(trimmed);
      if (year >= 1900 && year <= new Date().getFullYear()) {
        onChange(trimmed);
        return;
      }
    }
    const iso = toIsoDate(trimmed);
    if (iso) {
      onChange(iso);
    }
  };

  const handlePickerChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const iso = e.target.value;
    if (iso) {
      onChange(iso);
    }
  };

  return (
    <div className="relative flex items-center w-full">
      <input
        id={id}
        type="text"
        inputMode="numeric"
        maxLength={10}
        required={required}
        aria-invalid={ariaInvalid}
        value={textVal}
        onChange={handleTextChange}
        onBlur={handleBlur}
        placeholder={placeholder}
        className={`${className || ""} pr-8`}
      />
      <input
        ref={dateInputRef}
        type="date"
        tabIndex={-1}
        value={toIsoDate(value)}
        onChange={handlePickerChange}
        className="sr-only"
        aria-hidden="true"
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label="Chọn ngày từ lịch"
        onClick={() => {
          try {
            dateInputRef.current?.showPicker();
          } catch {
            dateInputRef.current?.focus();
          }
        }}
        className="absolute right-2 text-slate-400 hover:text-slate-600 transition-colors p-1"
      >
        <VsIcon name="calendar_today" className="text-sm" />
      </button>
    </div>
  );
}

export type GroupGuestItem = {
  fullName: string;
  phone?: string;
  identityNumber?: string;
  dateOfBirth?: string;
  gender?: string;
  nationality?: string;
  residencePlace?: string;
  isPrimary?: boolean;
};

const HOURLY_QUICK_PRESETS = [2, 3, 4] as const;
const NIGHTLY_QUICK_PRESETS = [1, 2, 3] as const;

function formatHourlyPriceInput(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  const num = Number.parseInt(digits, 10);
  if (!Number.isFinite(num)) return "";
  return new Intl.NumberFormat("vi-VN").format(num);
}

function parseHourlyPriceInput(raw?: string): number | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (!digits) return null;
  const num = Number.parseInt(digits, 10);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function computeHourlyCheckOutIso(hours: number): string {
  const safeHours = Math.max(1, Math.min(72, Math.round(hours || 2)));
  return new Date(Date.now() + safeHours * 60 * 60 * 1000).toISOString();
}

function computeNightlyCheckOutIso(nights: number, plannedCheckInAt?: string): string {
  const safeNights = Math.max(1, Math.min(90, Math.round(nights || 1)));
  const checkInYmd = (plannedCheckInAt ? toVietnamYmd(plannedCheckInAt) : "") || toVietnamYmd(new Date().toISOString()) || "";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(checkInYmd);
  if (!match) {
    return new Date(Date.now() + safeNights * 24 * 60 * 60 * 1000).toISOString();
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const target = new Date(Date.UTC(year, month - 1, day + safeNights));
  const yyyy = target.getUTCFullYear();
  const mm = String(target.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(target.getUTCDate()).padStart(2, "0");
  return parseHotelDatetimeToIso(`${yyyy}-${mm}-${dd}T12:00`) || target.toISOString();
}

function computeNightsBetween(plannedCheckInAt?: string, plannedCheckOutAt?: string): number | null {
  const inYmd = (plannedCheckInAt ? toVietnamYmd(plannedCheckInAt) : "") || toVietnamYmd(new Date().toISOString()) || "";
  const outYmd = (plannedCheckOutAt ? toVietnamYmd(plannedCheckOutAt) : "") || "";
  const inMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(inYmd);
  const outMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(outYmd);
  if (!inMatch || !outMatch) return null;
  const inUtc = Date.UTC(Number(inMatch[1]), Number(inMatch[2]) - 1, Number(inMatch[3]));
  const outUtc = Date.UTC(Number(outMatch[1]), Number(outMatch[2]) - 1, Number(outMatch[3]));
  const diffDays = Math.round((outUtc - inUtc) / (24 * 60 * 60 * 1000));
  return diffDays >= 1 ? diffDays : null;
}

export type GroupRoomCheckInState = {
  reservationId: string;
  reservationCode: string;
  roomId: string;
  roomNumber: string;
  roomType?: string;
  plannedCheckInAt: string;
  plannedCheckOutAt: string;
  billingMode?: "NIGHTLY" | "HOURLY";
  hourlyDurationHours?: number;
  hourlyPriceInput?: string;
  hourlyCheckOutManual?: boolean;
  nightlyCheckOutAtBackup?: string;
  nightlyRateInput?: string;
  initialNightlyRate?: number | null;
  updatedAt?: string | null;
  guests: GroupGuestItem[];
  capturesByGuest: Record<number, CccdCheckInCapture>;
  activeGuestIndex: number;
};

export type GroupCheckInModalProps = {
  isOpen: boolean;
  onClose: () => void;
  hotelId: string;
  groupCode?: string | null;
  isWalkIn?: boolean;
  rooms?: GroupRoomItem[];
  initialArrivals?: import("@/features/hotel-ops/types/hotel-ops-contract").HotelArrival[];
  enabledFeatures?: readonly string[];
  onBatchResults?: (results: Record<string, BatchOperationResult>) => void;
  onSuccess?: () => void | Promise<void>;
};

export function GroupCheckInModal(props: GroupCheckInModalProps) {
  return props.isOpen ? (
    <GroupCheckInForm
      key={`${props.hotelId}:${props.groupCode || (props.isWalkIn ? "walkin" : "")}`}
      {...props}
    />
  ) : null;
}

type ScanBcaCellErrors = {
  nameError?: string;
  idError?: string;
  dobError?: string;
};

type IntakeCaptureSource = "scanner" | "mobile" | "upload";

type IntakeCaptureMeta = {
  source?: IntakeCaptureSource;
  deviceName?: string | null;
};

type FilledSlotOutcome = {
  key: string;
  guestLabel: string;
  bcaError: ScanBcaCellErrors | null;
  missingSummary: string[];
};

type CaptureBatchOutcome = {
  id: number;
  source: IntakeCaptureSource;
  deviceName?: string | null;
  filledSlots: FilledSlotOutcome[];
};

function isGuestSlotBlank(guest?: GroupGuestItem): boolean {
  return (
    !guest?.fullName?.trim() &&
    !guest?.identityNumber?.trim() &&
    !guest?.dateOfBirth?.trim()
  );
}

function hasAnyCaptureData(capture: CccdCheckInCapture): boolean {
  return Boolean(
    capture.guestDisplayName ||
      capture.guestIdentityNumber ||
      capture.guestDateOfBirth ||
      capture.guestGender ||
      capture.guestNationality ||
      capture.guestResidencePlace,
  );
}

function applyCapturesToGroupRooms(
  prevRooms: GroupRoomCheckInState[],
  roomIdx: number,
  normalizedCaptures: CccdCheckInCapture[],
  nationalities: ReadonlyArray<BcaNationalityOption>,
): {
  nextRooms: GroupRoomCheckInState[];
  filledSlots: FilledSlotOutcome[];
} {
  const targetRoomIdx = Math.min(roomIdx, Math.max(0, prevRooms.length - 1));
  const existingRoom = prevRooms[targetRoomIdx];
  if (!existingRoom || normalizedCaptures.length === 0) {
    return { nextRooms: prevRooms, filledSlots: [] };
  }

  const nextRooms = [...prevRooms];
  const room: GroupRoomCheckInState = { ...existingRoom };
  const guests = [...room.guests];
  const capturesByGuest = { ...room.capturesByGuest };
  const filledSlotsByKey = new Map<string, FilledSlotOutcome>();
  let lastTargetSlot = room.activeGuestIndex;

  for (const cap of normalizedCaptures) {
    const primaryGuest = guests[0];
    const matchesPrimary = Boolean(
      primaryGuest && isSameGuestIdentity(cap, primaryGuest),
    );
    const occupantMatchIdx = guests
      .slice(1)
      .findIndex((occ) => isSameGuestIdentity(cap, occ));

    let targetSlot: number;
    if (matchesPrimary) {
      targetSlot = 0;
    } else if (occupantMatchIdx !== -1) {
      targetSlot = occupantMatchIdx + 1;
    } else if (isGuestSlotBlank(primaryGuest)) {
      targetSlot = 0;
    } else if (
      room.activeGuestIndex > 0 &&
      room.activeGuestIndex < guests.length &&
      isGuestSlotBlank(guests[room.activeGuestIndex])
    ) {
      targetSlot = room.activeGuestIndex;
    } else {
      const blankIdx = guests.findIndex(
        (g, idx) => idx > 0 && isGuestSlotBlank(g),
      );
      targetSlot = blankIdx !== -1 ? blankIdx : guests.length;
    }

    while (guests.length <= targetSlot) {
      guests.push({
        fullName: "",
        phone: "",
        identityNumber: "",
        dateOfBirth: "",
        gender: "Nam",
        nationality: "Việt Nam",
        residencePlace: "",
        isPrimary: false,
      });
    }

    const existing = guests[targetSlot];
    const mergedGuest: GroupGuestItem = {
      ...existing,
      fullName: cap.guestDisplayName || existing.fullName,
      identityNumber: cap.guestIdentityNumber || existing.identityNumber,
      dateOfBirth: cap.guestDateOfBirth || existing.dateOfBirth,
      gender: cap.guestGender || existing.gender,
      nationality: cap.guestNationality || existing.nationality,
      residencePlace: cap.guestResidencePlace || existing.residencePlace,
    };

    guests[targetSlot] = mergedGuest;
    capturesByGuest[targetSlot] = cap;
    lastTargetSlot = targetSlot;

    const bcaResult = validateGuestForBca({
      fullName: mergedGuest.fullName,
      identityNumber: mergedGuest.identityNumber,
      dateOfBirth: mergedGuest.dateOfBirth,
      nationality: mergedGuest.nationality,
      gender: mergedGuest.gender,
      documentKind: cap.documentKind,
      nationalities,
      requireAllForBca: room.billingMode !== "HOURLY",
    });

    const bcaError: ScanBcaCellErrors | null = bcaResult.hasErrors
      ? {
          ...(bcaResult.nameError ? { nameError: bcaResult.nameError } : {}),
          ...(bcaResult.idError ? { idError: bcaResult.idError } : {}),
          ...(bcaResult.dobError ? { dobError: bcaResult.dobError } : {}),
        }
      : null;

    const slotKey = `${targetRoomIdx}:${targetSlot}`;
    filledSlotsByKey.set(slotKey, {
      key: slotKey,
      guestLabel:
        mergedGuest.fullName?.trim() ||
        mergedGuest.identityNumber?.trim() ||
        `Khách ${targetSlot + 1}`,
      bcaError,
      missingSummary: bcaResult.missingSummary,
    });
  }

  room.guests = guests;
  room.capturesByGuest = capturesByGuest;
  room.activeGuestIndex = lastTargetSlot;
  nextRooms[targetRoomIdx] = room;

  return {
    nextRooms,
    filledSlots: Array.from(filledSlotsByKey.values()),
  };
}

function GroupCheckInForm({
  isOpen,
  onClose,
  hotelId,
  groupCode,
  isWalkIn = false,
  rooms,
  initialArrivals = [],
  onBatchResults,
  onSuccess,
}: GroupCheckInModalProps) {
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDivElement>(null);
  const submitLock = useRef(false);
  const titleId = useId();
  const descId = useId();

  const isDirectWalkIn = Boolean(
    isWalkIn ||
      groupCode?.startsWith("GRP-WI-") ||
      groupCode?.startsWith("WI-") ||
      (!groupCode && (!rooms || rooms.length === 0)),
  );

  const kbtt = useMemo(() => kbttResource.bind({ hotelId }), [hotelId]);
  const nationalitiesQuery = useQuery({
    ...kbtt.queries.catalog.options({ kind: "NATIONALITY" }),
    enabled: isOpen,
  });
  const nationalities = useMemo(
    () => nationalitiesQuery.data ?? [],
    [nationalitiesQuery.data],
  );

  const shouldFetchGroupArrivals = Boolean(
    isOpen &&
      !isDirectWalkIn &&
      groupCode?.trim() &&
      (!rooms || rooms.length === 0),
  );
  const { data: fetchedArrivals = [], isLoading: isLoadingArrivals } = useQuery({
    ...staffRoomsResource.bind({ hotelId }).queries.groupArrivals.options(groupCode || ""),
    enabled: shouldFetchGroupArrivals,
    staleTime: 5_000,
  });

  const availableRoomsQuery = useQuery({
    ...staffRoomsResource.bind({ hotelId }).queries.list.options({
      status: "AVAILABLE",
      limit: 100,
    }),
    enabled: isOpen,
    staleTime: 10_000,
  });
  const availableRooms = availableRoomsQuery.data?.items ?? [];

  const allRoomsQuery = useQuery({
    ...staffRoomsResource.bind({ hotelId }).queries.list.options({
      limit: 100,
    }),
    enabled: isOpen,
    staleTime: 5_000,
  });
  const allHotelRooms = allRoomsQuery.data?.items ?? [];

  // In-place settlement modal state for conflicting stays / unclosed folios
  const [settlementTarget, setSettlementTarget] = useState<{
    room: HotelRoomSummary;
    stay: NonNullable<HotelRoomSummary["activeStay"]>;
  } | null>(null);

  // Map of failed check-in errors per reservationId
  const [failedRoomMap, setFailedRoomMap] = useState<Record<string, string>>({});
  const [completedIds, setCompletedIds] = useState<Set<string>>(new Set());
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState("");
  const [isMarkingReady, setIsMarkingReady] = useState<boolean>(false);

  const effectiveRooms = useMemo(() => {
    if (rooms && rooms.length > 0) return rooms;
    if (!groupCode) return [];
    const built = buildGroupRoomItems({
      activeGroupCode: groupCode,
      initialArrivals,
      fetchedArrivals,
    });
    const ready = built.filter((r) => r.status === "ARRIVAL_READY" || r.status === "CONFIRMED");
    return ready.length > 0 ? ready : built;
  }, [rooms, groupCode, initialArrivals, fetchedArrivals]);

  // Separate active rooms with QR from unready/inactive rooms (OUT_OF_SERVICE, MAINTENANCE, BLOCKED, no QR)
  const { eligibleRooms, excludedRooms } = useMemo(() => {
    const list = effectiveRooms;
    const eligible: GroupRoomItem[] = [];
    const excluded: Array<{ room: GroupRoomItem; reason: string }> = [];

    for (const r of list) {
      if (!r.roomId) {
        excluded.push({ room: r, reason: "Chưa gán số phòng cụ thể" });
        continue;
      }
      const isInactive =
        r.roomStatus === "OUT_OF_SERVICE" ||
        r.roomStatus === "MAINTENANCE" ||
        r.roomStatus === "BLOCKED";

      const isMissingQr = r.hasQr === false || r.qrStatus === "REVOKED";

      if (isInactive) {
        const reasonText =
          r.roomStatus === "OUT_OF_SERVICE"
            ? "Phòng đang ngừng hoạt động"
            : r.roomStatus === "MAINTENANCE"
              ? "Phòng đang bảo trì"
              : "Phòng đang bị khóa";
        excluded.push({ room: r, reason: reasonText });
      } else if (isMissingQr) {
        excluded.push({ room: r, reason: "Phòng chưa có mã QR khả dụng" });
      } else {
        eligible.push(r);
      }
    }

    return { eligibleRooms: eligible, excludedRooms: excluded };
  }, [effectiveRooms]);

  const [activeRoomIndex, setActiveRoomIndex] = useState<number>(0);
  const [deviceSetupOpen, setDeviceSetupOpen] = useState(false);
  const [deviceSetupTab, setDeviceSetupTab] = useState<"scanner" | "mobile">("scanner");
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitProgress, setSubmitProgress] = useState<{ current: number; total: number } | null>(null);

  // Quick Room Swap Modal State
  const [reassigningItem, setReassigningItem] = useState<GroupRoomItem | null>(null);
  const [targetSwapRoomId, setTargetSwapRoomId] = useState<string>("");
  const [isSwappingRoom, setIsSwappingRoom] = useState<boolean>(false);

  // Add Room to Group Modal State
  const [isAddRoomModalOpen, setIsAddRoomModalOpen] = useState<boolean>(() => {
    return Boolean(isDirectWalkIn && (!rooms || rooms.length === 0));
  });
  const [selectedAddRoomIds, setSelectedAddRoomIds] = useState<Set<string>>(new Set());
  const [addRoomSearch, setAddRoomSearch] = useState<string>("");
  const [addRoomFloorFilter, setAddRoomFloorFilter] = useState<string>("all");
  const [addRoomTypeFilter, setAddRoomTypeFilter] = useState<string>("all");

  // Target room type info for the room currently being swapped (cùng loại, cùng hạng)
  const currentAssignedSwapRoom = reassigningItem?.roomId
    ? allHotelRooms.find((room) => room.id === reassigningItem.roomId) ?? null : null;

  const targetRoomTypeLabel = useMemo(() => {
    if (!reassigningItem) return "";
    return (
      reassigningItem.roomType ||
      currentAssignedSwapRoom?.roomTypeName ||
      currentAssignedSwapRoom?.type ||
      ""
    ).trim();
  }, [reassigningItem, currentAssignedSwapRoom]);

  const sameTypeAvailableRooms = useMemo(() => {
    if (!reassigningItem) return [];

    const targetTypeId = currentAssignedSwapRoom?.roomTypeId;
    const targetTypeNormalized = targetRoomTypeLabel.toLowerCase();

    return availableRooms.filter((candidate) => {
      // Exclude current room
      if (candidate.id === reassigningItem.roomId) return false;

      // 1. Direct roomTypeId match
      if (targetTypeId && candidate.roomTypeId && candidate.roomTypeId === targetTypeId) {
        return true;
      }

      // 2. Name / type comparison (case-insensitive)
      const candidateType = (candidate.type || "").trim().toLowerCase();
      const candidateTypeName = (candidate.roomTypeName || "").trim().toLowerCase();

      if (targetTypeNormalized) {
        if (candidateType && candidateType === targetTypeNormalized) return true;
        if (candidateTypeName && candidateTypeName === targetTypeNormalized) return true;
      }

      const assignedType = (currentAssignedSwapRoom?.type || "").trim().toLowerCase();
      if (assignedType) {
        if (candidateType && candidateType === assignedType) return true;
        if (candidateTypeName && candidateTypeName === assignedType) return true;
      }

      const assignedTypeName = (currentAssignedSwapRoom?.roomTypeName || "").trim().toLowerCase();
      if (assignedTypeName) {
        if (candidateType && candidateType === assignedTypeName) return true;
        if (candidateTypeName && candidateTypeName === assignedTypeName) return true;
      }

      // Fallback: If reservation has no room type info at all, allow all available rooms
      if (!targetTypeId && !targetTypeNormalized) {
        return true;
      }

      return false;
    });
  }, [reassigningItem, currentAssignedSwapRoom, targetRoomTypeLabel, availableRooms]);

  const differentTypeAvailableRooms = useMemo(() => {
    if (!reassigningItem) return [];
    const sameIds = new Set(sameTypeAvailableRooms.map((r) => r.id));
    return availableRooms.filter(
      (candidate) => candidate.id !== reassigningItem.roomId && !sameIds.has(candidate.id),
    );
  }, [reassigningItem, availableRooms, sameTypeAvailableRooms]);

  const [allowDifferentRoomType, setAllowDifferentRoomType] = useState<boolean>(false);

  useEffect(() => {
    if (reassigningItem) {
      const shouldAllowDifferent = sameTypeAvailableRooms.length === 0 && differentTypeAvailableRooms.length > 0;
      queueMicrotask(() => setAllowDifferentRoomType(shouldAllowDifferent));
    }
  }, [reassigningItem, sameTypeAvailableRooms.length, differentTypeAvailableRooms.length]);

  const chosenSwapRoom = useMemo(() => {
    if (!targetSwapRoomId) return null;
    return availableRooms.find((r) => r.id === targetSwapRoomId) ?? null;
  }, [targetSwapRoomId, availableRooms]);

  const isExceptionSwap = useMemo(() => {
    if (!chosenSwapRoom) return false;
    return differentTypeAvailableRooms.some((r) => r.id === chosenSwapRoom.id);
  }, [chosenSwapRoom, differentTypeAvailableRooms]);

  // Initialize room states strictly from eligibleRooms (active rooms with QR only)
  const [roomsState, setRoomsState] = useState<GroupRoomCheckInState[]>(() => {
    return eligibleRooms.map((r) => {
      const initialRateNum =
        r.rate != null && Number.isFinite(Number(r.rate)) ? Number(r.rate) : null;
      return {
        reservationId: r.reservationId,
        reservationCode: r.reservationCode,
        roomId: r.roomId || "",
        roomNumber: r.roomNumber || r.reservationCode,
        roomType: r.roomType || undefined,
        plannedCheckInAt: r.plannedCheckInAt || "",
        plannedCheckOutAt: r.plannedCheckOutAt || "",
        nightlyRateInput:
          initialRateNum !== null
            ? formatHourlyPriceInput(String(Math.round(initialRateNum)))
            : "",
        initialNightlyRate: initialRateNum,
        updatedAt: r.updatedAt || null,
        guests: [
          {
            fullName: r.guestDisplayName || "",
            phone: r.guestPhone || "",
            identityNumber: "",
            dateOfBirth: "",
            gender: "Nam",
            nationality: "Việt Nam",
            residencePlace: "",
            isPrimary: true,
          },
        ],
        capturesByGuest: {},
        activeGuestIndex: 0,
      };
    });
  });

  const assignedRoomIdSet = useMemo(() => new Set(roomsState.map((r) => r.roomId)), [roomsState]);

  const candidateRoomsToAdd = useMemo(() => {
    return availableRooms.filter((r) => {
      if (assignedRoomIdSet.has(r.id)) return false;
      if (addRoomFloorFilter !== "all" && String(r.floor || "") !== addRoomFloorFilter) return false;
      const rType = r.type || r.roomTypeName || "";
      if (addRoomTypeFilter !== "all" && rType !== addRoomTypeFilter) return false;
      if (addRoomSearch.trim()) {
        const q = addRoomSearch.trim().toLowerCase();
        const matchNum = String(r.roomNumber).toLowerCase().includes(q);
        const matchType = rType.toLowerCase().includes(q);
        if (!matchNum && !matchType) return false;
      }
      return true;
    });
  }, [availableRooms, assignedRoomIdSet, addRoomFloorFilter, addRoomTypeFilter, addRoomSearch]);

  const addRoomFloors = useMemo(() => {
    const set = new Set<string>();
    for (const r of availableRooms) {
      if (r.floor) set.add(String(r.floor));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [availableRooms]);

  const addRoomTypes = useMemo(() => {
    const set = new Set<string>();
    for (const r of availableRooms) {
      const t = r.type || r.roomTypeName;
      if (t) set.add(t);
    }
    return Array.from(set).sort();
  }, [availableRooms]);

  const handleConfirmAddRooms = () => {
    if (selectedAddRoomIds.size === 0) return;
    const now = Date.now();
    let counter = 0;
    const defaultCheckIn = roomsState[0]?.plannedCheckInAt || new Date().toISOString();
    const rawFirstCheckOut = roomsState[0]?.plannedCheckOutAt;
    const firstCheckOutMs = rawFirstCheckOut ? Date.parse(rawFirstCheckOut) : NaN;
    const defaultCheckOut =
      Number.isFinite(firstCheckOutMs) && firstCheckOutMs > now
        ? rawFirstCheckOut!
        : new Date(now + 24 * 60 * 60 * 1000).toISOString();

    const newItems: GroupRoomCheckInState[] = [];
    for (const roomId of selectedAddRoomIds) {
      const roomObj = availableRooms.find((r) => r.id === roomId);
      if (!roomObj) continue;
      counter++;
      const roomObjPrice =
        (roomObj as { price?: number | string | null }).price != null &&
        Number.isFinite(Number((roomObj as { price?: number | string | null }).price))
          ? Number((roomObj as { price?: number | string | null }).price)
          : null;
      newItems.push({
        reservationId: `walkin-${roomObj.id}-${now}-${counter}`,
        reservationCode: `WI-${roomObj.roomNumber}`,
        roomId: roomObj.id,
        roomNumber: String(roomObj.roomNumber),
        roomType: roomObj.type || roomObj.roomTypeName || undefined,
        plannedCheckInAt: defaultCheckIn,
        plannedCheckOutAt: defaultCheckOut,
        nightlyRateInput:
          roomObjPrice !== null
            ? formatHourlyPriceInput(String(Math.round(roomObjPrice)))
            : "",
        initialNightlyRate: roomObjPrice,
        updatedAt: null,
        guests: [
          {
            fullName: "",
            phone: "",
            identityNumber: "",
            dateOfBirth: "",
            gender: "Nam",
            nationality: "Việt Nam",
            residencePlace: "",
            isPrimary: true,
          },
        ],
        capturesByGuest: {},
        activeGuestIndex: 0,
      });
    }

    const nextIndex = roomsState.length === 0 ? 0 : roomsState.length;
    setRoomsState((prev) => [...prev, ...newItems]);
    setActiveRoomIndex(nextIndex);
    setSelectedAddRoomIds(new Set());
    setIsAddRoomModalOpen(false);
  };

  const renderAddRoomModal = () => (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-room-title"
      className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
    >
      <div className="relative w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h3 id="add-room-title" className="text-base font-bold text-slate-900 text-balance">
              Thêm phòng vào đợt nhận phòng đoàn
            </h3>
            <p className="text-xs text-slate-500 text-pretty mt-0.5">
              Chọn các phòng trống khả dụng từ danh sách bên dưới để bổ sung vào đoàn
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setIsAddRoomModalOpen(false);
              setSelectedAddRoomIds(new Set());
            }}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer min-h-[36px] min-w-[36px]"
          >
            <VsIcon name="close" className="text-lg" />
          </button>
        </div>

        {/* Filter controls */}
        <div className="px-6 py-3 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[160px]">
            <VsIcon name="search" className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
            <input
              type="text"
              placeholder="Tìm số phòng, loại phòng..."
              value={addRoomSearch}
              onChange={(e) => setAddRoomSearch(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white focus:border-purple-600 focus:ring-1 focus:ring-purple-600 outline-none"
            />
          </div>
          <select
            value={addRoomFloorFilter}
            onChange={(e) => setAddRoomFloorFilter(e.target.value)}
            className="py-1.5 px-2.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-700"
          >
            <option value="all">Tất cả tầng</option>
            {addRoomFloors.map((f) => (
              <option key={f} value={f}>
                Tầng {f}
              </option>
            ))}
          </select>
          <select
            value={addRoomTypeFilter}
            onChange={(e) => setAddRoomTypeFilter(e.target.value)}
            className="py-1.5 px-2.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-700"
          >
            <option value="all">Tất cả loại phòng</option>
            {addRoomTypes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        {/* Room list */}
        <div className="flex-1 overflow-y-auto p-6 min-h-[200px] max-h-[50vh]">
          {candidateRoomsToAdd.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-xs sm:text-sm">
              Không tìm thấy phòng trống nào phù hợp với bộ lọc hiện tại.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {candidateRoomsToAdd.map((room) => {
                const isSelected = selectedAddRoomIds.has(room.id);
                const roomTypeLabel = room.type || room.roomTypeName || "Tiêu chuẩn";
                return (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => {
                      setSelectedAddRoomIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(room.id)) {
                          next.delete(room.id);
                        } else {
                          next.add(room.id);
                        }
                        return next;
                      });
                    }}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer flex flex-col justify-between gap-1.5 ${
                      isSelected
                        ? "bg-purple-50/90 border-purple-500 ring-2 ring-purple-300 shadow-xs"
                        : "bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-extrabold text-sm text-slate-900">
                        Phòng {room.roomNumber}
                      </span>
                      <span
                        className={`w-4 h-4 rounded-md border flex items-center justify-center text-xs ${
                          isSelected
                            ? "bg-purple-600 border-purple-600 text-white"
                            : "border-slate-300 bg-white"
                        }`}
                      >
                        {isSelected && <VsIcon name="check" className="text-xs" />}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 space-y-0.5">
                      <p className="font-semibold text-purple-900 truncate">{roomTypeLabel}</p>
                      <p>Tầng {room.floor || "-"} · Sẵn sàng</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 px-6 py-3.5 bg-slate-50/60">
          <span className="text-xs font-bold text-slate-700">
            Đã chọn: <strong className="text-purple-700">{selectedAddRoomIds.size} phòng</strong>
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setIsAddRoomModalOpen(false);
                setSelectedAddRoomIds(new Set());
              }}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer min-h-[40px]"
            >
              Hủy bỏ
            </button>
            <button
              type="button"
              onClick={handleConfirmAddRooms}
              disabled={selectedAddRoomIds.size === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-purple-700 hover:bg-purple-800 px-5 py-2 text-xs sm:text-sm font-bold text-white shadow-xs transition cursor-pointer disabled:opacity-50 min-h-[40px]"
            >
              <VsIcon name="add" className="text-base" />
              <span>Xác nhận thêm {selectedAddRoomIds.size} phòng</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  const handleRemoveActiveRoom = async () => {
    if (!activeRoom || roomsState.length <= 1) return;
    const confirm = await showConfirmDialog({
      icon: "warning",
      title: `Bỏ phòng ${activeRoom.roomNumber}?`,
      text: "Phòng này sẽ được loại khỏi đợt nhận phòng đoàn hiện tại.",
      confirmText: "Xác nhận bỏ phòng",
      cancelText: "Giữ lại",
    });
    if (!confirm.isConfirmed) return;

    setRoomsState((prev) => prev.filter((_, idx) => idx !== activeRoomIndex));
    setScanBcaErrors((prev) => {
      const next: Record<string, ScanBcaCellErrors> = {};
      for (const [key, val] of Object.entries(prev)) {
        const [rStr, gStr] = key.split(":");
        const rIdx = Number(rStr);
        if (rIdx === activeRoomIndex) continue;
        const shiftedRoom = rIdx > activeRoomIndex ? rIdx - 1 : rIdx;
        next[`${shiftedRoom}:${gStr}`] = val;
      }
      return next;
    });
    setActiveRoomIndex((prev) => (prev > 0 ? prev - 1 : 0));
  };

  const roomSourceKey = eligibleRooms.map((room) => [room.reservationId, room.roomId, room.updatedAt].join(":" )).join("|");
  const [lastRoomSourceKey, setLastRoomSourceKey] = useState(roomSourceKey);
  const [scanBcaErrors, setScanBcaErrors] = useState<Record<string, ScanBcaCellErrors>>({});
  const [highlightedGuestKeys, setHighlightedGuestKeys] = useState<Set<string>>(new Set());
  const highlightTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const isMountedRef = useRef(true);
  const batchSeqRef = useRef(0);
  const processedBatchIdRef = useRef(0);
  const batchOutcomesRef = useRef<Map<number, CaptureBatchOutcome>>(new Map());
  const [lastIntakeBatchId, setLastIntakeBatchId] = useState(0);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const dragDepthRef = useRef(0);
  if (lastRoomSourceKey !== roomSourceKey) {
    setLastRoomSourceKey(roomSourceKey);
    setRoomsState((previous) => {
      const walkinRooms = previous.filter((r) => r.reservationId.startsWith("walkin-"));
      const mapped = eligibleRooms.filter((room) => !completedIds.has(room.reservationId)).map((room) => {
        const draft = previous.find((item) => item.reservationId === room.reservationId);
        return {
          reservationId: room.reservationId, reservationCode: room.reservationCode,
          roomId: room.roomId || "", roomNumber: room.roomNumber || room.reservationCode,
          roomType: room.roomType || undefined, plannedCheckOutAt: room.plannedCheckOutAt || "",
          plannedCheckInAt: room.plannedCheckInAt || "",
          updatedAt: room.updatedAt || null,
          guests: draft?.guests ?? [{ fullName: room.guestDisplayName || "", phone: room.guestPhone || "", gender: "Nam", nationality: "Việt Nam", isPrimary: true }],
          capturesByGuest: draft?.capturesByGuest ?? {}, activeGuestIndex: draft?.activeGuestIndex ?? 0,
        };
      });
      return [...mapped, ...walkinRooms];
    });
    setActiveRoomIndex(0);
  }

  const handleConfirmRoomSwap = async () => {
    if (!reassigningItem || !targetSwapRoomId) {
      void showWarningAlert("Chưa chọn phòng", "Vui lòng chọn một phòng khả dụng từ danh sách.");
      return;
    }
    const chosenRoom = availableRooms.find((r) => r.id === targetSwapRoomId);
    const roomName = chosenRoom ? `Phòng ${chosenRoom.roomNumber}` : "Phòng đã chọn";

    setIsSwappingRoom(true);
    try {
      let updatedUpdatedAt = reassigningItem.updatedAt;
      if (!reassigningItem.reservationId.startsWith("walkin-")) {
        const assigned = await staffRoomsRepository.assignReservationRoom(hotelId, reassigningItem.reservationId, {
          roomId: targetSwapRoomId,
          expectedRoomId: reassigningItem.roomId,
          ...(reassigningItem.updatedAt ? { expectedUpdatedAt: reassigningItem.updatedAt } : {}),
        });
        updatedUpdatedAt = assigned.updatedAt;
      }

      // Instantly update room in local roomsState while preserving all guest data & captures
      setRoomsState((prev) =>
        prev.map((r) =>
          r.reservationId === reassigningItem.reservationId
            ? {
                ...r,
                roomId: targetSwapRoomId,
                roomNumber: chosenRoom?.roomNumber || r.roomNumber,
                roomType: chosenRoom?.type || chosenRoom?.roomTypeName || r.roomType,
                updatedAt: updatedUpdatedAt,
              }
            : r,
        ),
      );

      // Clear any previous failure reason for this reservation
      setFailedRoomMap((prev) => {
        const next = { ...prev };
        delete next[reassigningItem.reservationId];
        return next;
      });

      const isDiffType =
        chosenRoom &&
        targetRoomTypeLabel &&
        (chosenRoom.type || chosenRoom.roomTypeName) &&
        (chosenRoom.type || chosenRoom.roomTypeName)?.trim().toLowerCase() !==
          targetRoomTypeLabel.toLowerCase();

      await showSuccessAlert(
        isDiffType ? "Đổi phòng ngoại lệ thành công" : "Đổi phòng thành công",
        isDiffType
          ? `Đã chuyển sang ${roomName} (${chosenRoom?.type || chosenRoom?.roomTypeName || "Khác loại"}) cho khách ${reassigningItem.guestDisplayName} theo diện ngoại lệ.`
          : `Đã chuyển sang ${roomName} cho khách ${reassigningItem.guestDisplayName}.`,
      );

      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      await allRoomsQuery.refetch();
      await availableRoomsQuery.refetch();
      setReassigningItem(null);
      setAllowDifferentRoomType(false);
      setTargetSwapRoomId("");
      await onSuccess?.();
    } catch (err: unknown) {
      await showErrorAlert(
        "Không thể đổi phòng",
        err instanceof Error ? err.message : "Đã có lỗi xảy ra khi đổi phòng.",
      );
    } finally {
      setIsSwappingRoom(false);
    }
  };

  const handleConfirmRoomCleanReady = async (room: HotelRoomSummary) => {
    const confirm = await showConfirmDialog({
      icon: "question",
      title: `Phòng ${room.roomNumber} đã sạch?`,
      confirmText: "Xác nhận sạch",
      cancelText: "Hủy",
    });
    if (!confirm.isConfirmed) return;

    setIsMarkingReady(true);
    try {
      await staffRoomsRepository.markRoomReady(hotelId, room.id, room.updatedAt);
      await showSuccessAlert(
        "Phòng đã sẵn sàng",
        `Phòng ${room.roomNumber} đã sẵn sàng đón khách.`,
      );
      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      await allRoomsQuery.refetch();
      await availableRoomsQuery.refetch();
      if (activeRoom?.reservationId) {
        setFailedRoomMap((prev) => {
          const next = { ...prev };
          delete next[activeRoom.reservationId];
          return next;
        });
      }
    } catch (err) {
      await showErrorAlert(
        "Không thể cập nhật",
        err instanceof Error ? err.message : "Đã có lỗi xảy ra khi xác nhận phòng sạch.",
      );
    } finally {
      setIsMarkingReady(false);
    }
  };

  const getRoomConflict = useCallback(
    (item: { roomId: string; roomNumber: string; reservationCode?: string; reservationId?: string }) => {
      const hr = allHotelRooms.find(
        (r) => r.id === item.roomId || (r.roomNumber && r.roomNumber === item.roomNumber),
      );

      const failedReason = item.reservationId ? failedRoomMap[item.reservationId] : null;

      // An authorization failure must not suggest checkout or a room swap.
      if (failedReason && checkInRecovery(failedReason).action === "permission") {
        return { type: "CHECK_IN_FAILED" as const, reason: failedReason, stay: null, room: hr ?? null };
      }

      if (!hr) {
        if (failedReason) {
          return {
            type: "CHECK_IN_FAILED" as const,
            reason: failedReason,
            stay: null,
            room: null,
          };
        }
        return null;
      }

      // Conflicting active stay
      if (hr.activeStay && hr.activeStay.reservationCode !== item.reservationCode) {
        return {
          type: "CONFLICTING_STAY" as const,
          reason: `Phòng ${item.roomNumber} đang có khách ${hr.activeStay.guestDisplayName || "lưu trú trước"}. Kiểm tra hóa đơn và hoàn tất trả phòng hoặc đổi sang phòng khác.`,
          stay: hr.activeStay,
          room: hr,
        };
      }

      // Room is occupied without matching reservation code
      if (hr.status === "OCCUPIED" && hr.activeStay?.reservationCode !== item.reservationCode) {
        return {
          type: "OCCUPIED" as const,
          reason: `Phòng ${item.roomNumber} đang có khách. Cần hoàn tất trả phòng trước khi nhận khách mới.`,
          stay: hr.activeStay ?? null,
          room: hr,
        };
      }

      // Room is dirty / processing
      if (hr.status === "PROCESSING" || hr.status === "DIRTY") {
        return {
          type: "PROCESSING" as const,
          reason: `Phòng ${item.roomNumber} đang chờ dọn buồng. Chỉ xác nhận sẵn sàng sau khi đã kiểm tra phòng sạch.`,
          stay: null,
          room: hr,
        };
      }

      // Check failed submission
      if (failedReason) {
        return {
          type: "CHECK_IN_FAILED" as const,
          reason: failedReason,
          stay: hr.activeStay ?? null,
          room: hr,
        };
      }

      return null;
    },
    [allHotelRooms, failedRoomMap],
  );

  const activeRoom = roomsState[activeRoomIndex] || roomsState[0];

  const handleRefreshStatus = async () => {
    if (isRefreshing || isSubmitting) return;
    setIsRefreshing(true);
    setRefreshError("");
    try {
      const latest = await queryClient.fetchQuery({
        ...staffRoomsResource.bind({ hotelId }).queries.groupArrivals.options(groupCode || ""),
        staleTime: 0,
      });
      const roomResult = await allRoomsQuery.refetch();
      if (roomResult.isError) throw roomResult.error;
      await availableRoomsQuery.refetch();
      setRoomsState((previous) => previous.map((draft) => {
        const current = latest.find((item) => item.id === draft.reservationId);
        if (!current) return draft;
        return { ...draft, roomId: current.roomId || draft.roomId,
          roomNumber: current.room?.roomNumber || draft.roomNumber,
          updatedAt: current.updatedAt, plannedCheckInAt: current.plannedCheckInAt || draft.plannedCheckInAt,
          plannedCheckOutAt: current.plannedCheckOutAt || draft.plannedCheckOutAt };
      }));
      // Keep unresolved errors visible; only the next successful attempt clears them.
    } catch (error) {
      setRefreshError(resolveFrontDeskCheckInReason(error));
    } finally {
      setIsRefreshing(false);
    }
  };

  const [isOpeningSettlement, setIsOpeningSettlement] = useState<boolean>(false);

  const handleOpenSettlement = async () => {
    if (!activeRoom) return;

    const targetRoom =
      activeRoomConflict?.room ||
      allHotelRooms.find(
        (r) => r.id === activeRoom.roomId || r.roomNumber === activeRoom.roomNumber,
      );

    if (!targetRoom) {
      void showWarningAlert("Không tìm thấy thông tin phòng", "Vui lòng chọn phòng cần xử lý.");
      return;
    }

    // 1. Direct active stay on room
    if (activeRoomConflict?.stay || targetRoom.activeStay) {
      setSettlementTarget({
        room: targetRoom,
        stay: (activeRoomConflict?.stay || targetRoom.activeStay)!,
      });
      return;
    }

    // 2. Room has no active stay (e.g. checked out previously or dangling open folio):
    // Search open folios for this room from billing
    setIsOpeningSettlement(true);
    try {
      const matchedFolio = await staffRoomsRepository.findOpenRoomFolio(hotelId, targetRoom.id);

      if (matchedFolio) {
        if (!matchedFolio.stay?.id && !matchedFolio.stayId) throw new Error("Missing stay context");
        const stayObj = {
          id: matchedFolio.stay?.id || matchedFolio.stayId || "",
          reservationCode: matchedFolio.stay?.reservationCode || "",
          guestDisplayName: matchedFolio.stay?.guestDisplayName || "Khách lưu trú trước",
          plannedCheckOutAt: matchedFolio.stay?.plannedCheckOutAt || "",
          nightlyRateSnapshot: matchedFolio.stay?.nightlyRateSnapshot != null ? Number(matchedFolio.stay.nightlyRateSnapshot) : 0,
          status: matchedFolio.stay?.status || "CHECKED_OUT",
        };
        setSettlementTarget({
          room: targetRoom,
          stay: stayObj,
        });
      } else {
        // No open folio exists, meaning the room is clean/ready or error can be cleared
        await showSuccessAlert(
          "Không có hóa đơn mở",
        `P.${targetRoom.roomNumber} · Kiểm tra lại trạng thái phòng.`,
        );
        if (activeRoom?.reservationId) {
          setFailedRoomMap((prev) => {
            const next = { ...prev };
            delete next[activeRoom.reservationId];
            return next;
          });
        }
        await invalidateHotelRealtimeQueries(queryClient, hotelId);
        await allRoomsQuery.refetch();
        await availableRoomsQuery.refetch();
      }
    } catch {
      await showErrorAlert("Không thể tải thông tin thanh toán", "Vui lòng thử lại hoặc mở Thu ngân để kiểm tra hồ sơ của phòng.");
    } finally {
      setIsOpeningSettlement(false);
    }
  };

  const handleOpenSwapModalForActiveRoom = () => {
    if (!activeRoom) return;
    const match = effectiveRooms.find((r) => r.reservationId === activeRoom.reservationId);
    const itemToSwap: GroupRoomItem = match
      ? {
          ...match,
          roomId: activeRoom.roomId || match.roomId,
          roomNumber: activeRoom.roomNumber || match.roomNumber,
          roomType: activeRoom.roomType || match.roomType || null,
          plannedCheckOutAt: activeRoom.plannedCheckOutAt || match.plannedCheckOutAt,
          updatedAt: activeRoom.updatedAt,
        }
      : {
          reservationId: activeRoom.reservationId,
          reservationCode: activeRoom.reservationCode,
          groupCode: groupCode || "",
          roomId: activeRoom.roomId,
          roomNumber: activeRoom.roomNumber,
          floor: null,
          roomType: activeRoom.roomType || null,
          guestDisplayName: activeRoom.guests[0]?.fullName || "Khách đoàn",
          guestPhone: null,
          plannedCheckInAt: activeRoom.plannedCheckInAt,
          plannedCheckOutAt: activeRoom.plannedCheckOutAt,
          rate: null,
          status: "CONFIRMED",
          stayId: null,
        };
    setReassigningItem(itemToSwap);
    setTargetSwapRoomId("");
  };

  useEffect(() => {
    isMountedRef.current = true;
    const timers = highlightTimersRef.current;
    return () => {
      isMountedRef.current = false;
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  // Atomic multi-guest capture intake (HN-212 continuous scanner, VietSage Mobile App, PC upload / drag-drop / Ctrl+V)
  const handleMultipleCaptures = useCallback(
    (rawCaptures: CccdCheckInCapture[], meta?: IntakeCaptureMeta) => {
      const normalized = rawCaptures
        .map((cap) => normalizeIncomingCapture(cap))
        .filter(hasAnyCaptureData);
      if (normalized.length === 0) return;

      const batchId = ++batchSeqRef.current;
      const source: IntakeCaptureSource = meta?.source ?? "upload";
      const deviceName = meta?.deviceName ?? null;

      setRoomsState((prev) => {
        const { nextRooms, filledSlots } = applyCapturesToGroupRooms(
          prev,
          activeRoomIndex,
          normalized,
          nationalities,
        );
        if (filledSlots.length > 0) {
          batchOutcomesRef.current.set(batchId, {
            id: batchId,
            source,
            deviceName,
            filledSlots,
          });
        }
        return nextRooms;
      });
      setLastIntakeBatchId(batchId);
    },
    [activeRoomIndex, nationalities],
  );

  useEffect(() => {
    if (!lastIntakeBatchId) return;
    const pendingBatches = Array.from(batchOutcomesRef.current.values())
      .filter((batch) => batch.id > processedBatchIdRef.current)
      .sort((a, b) => a.id - b.id);
    if (pendingBatches.length === 0) return;

    processedBatchIdRef.current = pendingBatches[pendingBatches.length - 1].id;
    for (const batch of pendingBatches) {
      batchOutcomesRef.current.delete(batch.id);
    }

    const keysToHighlight: string[] = [];
    for (const batch of pendingBatches) {
      for (const slot of batch.filledSlots) {
        keysToHighlight.push(slot.key);
      }
    }

    queueMicrotask(() => {
      if (!isMountedRef.current) return;
      setScanBcaErrors((prev) => {
        const next = { ...prev };
        for (const batch of pendingBatches) {
          for (const slot of batch.filledSlots) {
            if (slot.bcaError) {
              next[slot.key] = slot.bcaError;
            } else {
              delete next[slot.key];
            }
          }
        }
        return next;
      });

      if (keysToHighlight.length > 0) {
        setHighlightedGuestKeys((prev) => {
          const next = new Set(prev);
          for (const key of keysToHighlight) next.add(key);
          return next;
        });
        for (const key of keysToHighlight) {
          const existingTimer = highlightTimersRef.current.get(key);
          if (existingTimer) clearTimeout(existingTimer);
          const timer = setTimeout(() => {
            highlightTimersRef.current.delete(key);
            if (!isMountedRef.current) return;
            setHighlightedGuestKeys((prev) => {
              if (!prev.has(key)) return prev;
              const next = new Set(prev);
              next.delete(key);
              return next;
            });
          }, 1800);
          highlightTimersRef.current.set(key, timer);
        }
      }
    });

    for (const batch of pendingBatches) {
      const sourceLabel =
        batch.source === "mobile"
          ? batch.deviceName
            ? `ứng dụng (${batch.deviceName})`
            : "ứng dụng"
          : batch.source === "scanner"
            ? "máy quét"
            : "ảnh giấy tờ";

      const names = batch.filledSlots.map((slot) => slot.guestLabel);
      const guestSummary =
        names.length === 1
          ? names[0]
          : `${names.length} khách (${names.slice(0, 2).join(", ")}${names.length > 2 ? "..." : ""})`;

      const missingItems = Array.from(
        new Set(batch.filledSlots.flatMap((slot) => slot.missingSummary)),
      );

      if (missingItems.length > 0) {
        toast.info(
          `Đã nhận từ ${sourceLabel} (${guestSummary}) — vui lòng bổ sung: ${missingItems.join(", ")}`,
        );
      } else {
        toast.success(`Đã tự điền từ ${sourceLabel}: ${guestSummary}`);
      }
    }
  }, [lastIntakeBatchId]);

  const handleScannerCapture = useCallback(
    (cap: CccdCheckInCapture | null) => {
      if (!cap) return;
      handleMultipleCaptures([cap], { source: "scanner" });
    },
    [handleMultipleCaptures],
  );

  const handleUploadCaptures = useCallback(
    (captures: CccdCheckInCapture[]) => {
      handleMultipleCaptures(captures, { source: "upload" });
    },
    [handleMultipleCaptures],
  );

  useMobileIntake({
    hotelId,
    active: isOpen && Boolean(activeRoom),
    targetContext: activeRoom ? `group-room:${activeRoom.roomId}` : "",
    targetLabel: activeRoom ? `Đoàn · Phòng ${activeRoom.roomNumber}` : "Check-in đoàn",
    onCaptures: (captures, event) =>
      handleMultipleCaptures(captures, {
        source: "mobile",
        deviceName: event.deviceName,
      }),
  });

  const {
    isProcessing: isUploading,
    progress: uploadProgress,
    error: uploadError,
    clearError: clearUploadError,
    fileInputRef,
    processFiles,
    handleFileChange,
    handleClipboardPaste,
    openFilePicker,
  } = useIdentityDocumentUpload(hotelId, handleUploadCaptures, {
    disabled: isSubmitting,
  });

  // Global Ctrl+V clipboard image paste while modal is open
  useEffect(() => {
    if (!isOpen) return;
    const onPaste = (event: ClipboardEvent) => {
      void handleClipboardPaste(event);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [isOpen, handleClipboardPaste]);

  useEffect(() => {
    if (!isDraggingOver) return;
    const resetDrag = () => {
      dragDepthRef.current = 0;
      setIsDraggingOver(false);
    };
    window.addEventListener("dragend", resetDrag);
    window.addEventListener("drop", resetDrag);
    return () => {
      window.removeEventListener("dragend", resetDrag);
      window.removeEventListener("drop", resetDrag);
    };
  }, [isDraggingOver]);

  const handleModalDragEnter = (e: React.DragEvent) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    if (!isSubmitting && !isUploading) setIsDraggingOver(true);
  };

  const handleModalDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (!isSubmitting && !isUploading) setIsDraggingOver(true);
  };

  const handleModalDragLeave = (e: React.DragEvent) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDraggingOver(false);
  };

  const handleModalDrop = (e: React.DragEvent) => {
    if (!e.dataTransfer?.files?.length && !e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingOver(false);
    if (isSubmitting || isUploading) return;
    const dropped = Array.from(e.dataTransfer.files || []);
    if (dropped.length > 0) {
      void processFiles(dropped);
    }
  };

  const handleGuestFieldChange = (
    guestIndex: number,
    field: keyof GroupGuestItem,
    value: string,
  ) => {
    if (
      field === "fullName" ||
      field === "identityNumber" ||
      field === "dateOfBirth"
    ) {
      const errKey = `${activeRoomIndex}:${guestIndex}`;
      setScanBcaErrors((prev) => {
        const existingErr = prev[errKey];
        if (!existingErr) return prev;
        const nextEntry: ScanBcaCellErrors = { ...existingErr };
        if (field === "fullName") delete nextEntry.nameError;
        if (field === "identityNumber") delete nextEntry.idError;
        if (field === "dateOfBirth") delete nextEntry.dobError;
        const next = { ...prev };
        if (nextEntry.nameError || nextEntry.idError || nextEntry.dobError) {
          next[errKey] = nextEntry;
        } else {
          delete next[errKey];
        }
        return next;
      });
    }
    setRoomsState((prev) => {
      const next = [...prev];
      const room = { ...next[activeRoomIndex] };
      const guests = [...room.guests];
      if (!guests[guestIndex]) return prev;

      guests[guestIndex] = {
        ...guests[guestIndex],
        [field]: value,
      };
      room.guests = guests;
      next[activeRoomIndex] = room;
      return next;
    });
  };

  const handleAddGuest = () => {
    setRoomsState((prev) => {
      const next = [...prev];
      const room = { ...next[activeRoomIndex] };
      room.guests = [
        ...room.guests,
        {
          fullName: "",
          phone: "",
          identityNumber: "",
          dateOfBirth: "",
          gender: "Nam",
          nationality: "Việt Nam",
          residencePlace: "",
          isPrimary: false,
        },
      ];
      room.activeGuestIndex = room.guests.length - 1;
      next[activeRoomIndex] = room;
      return next;
    });
  };

  const handleRemoveGuest = (guestIndex: number) => {
    if (guestIndex === 0) return; // Cannot delete primary guest
    setRoomsState((prev) => {
      const next = [...prev];
      const room = { ...next[activeRoomIndex] };
      room.guests = room.guests.filter((_, idx) => idx !== guestIndex);
      if (room.activeGuestIndex >= room.guests.length) {
        room.activeGuestIndex = Math.max(0, room.guests.length - 1);
      }
      next[activeRoomIndex] = room;
      return next;
    });
    setScanBcaErrors((prev) => {
      const next: Record<string, ScanBcaCellErrors> = {};
      for (const [key, val] of Object.entries(prev)) {
        const [rStr, gStr] = key.split(":");
        const rIdx = Number(rStr);
        const gIdx = Number(gStr);
        if (rIdx === activeRoomIndex) {
          if (gIdx === guestIndex) continue;
          const shiftedGuest = gIdx > guestIndex ? gIdx - 1 : gIdx;
          next[`${rIdx}:${shiftedGuest}`] = val;
        } else {
          next[key] = val;
        }
      }
      return next;
    });
  };

  const handleSafeClose = useCallback(async () => {
    if (isSubmitting || isSwappingRoom || isMarkingReady || isRefreshing) return;
    const hasAnyCccd = roomsState.some((r) =>
      r.guests.some((g) => Boolean(g.identityNumber?.trim() || g.fullName.trim())),
    );
    if (hasAnyCccd) {
      const confirm = await showConfirmDialog({
        icon: "warning",
        title: roomsState.length > 1 ? "Thoát nhận phòng đoàn?" : "Thoát nhận phòng?",
        text: "Thông tin CCCD/hộ chiếu chưa được lưu.",
        confirmText: "Thoát",
        cancelText: "Nhập tiếp",
        reverseButtons: false,
      });
      if (!confirm.isConfirmed) return;
    }
    onClose();
  }, [isSubmitting, isSwappingRoom, isMarkingReady, isRefreshing, roomsState, onClose]);

  // Keyboard escape
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        handleSafeClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, handleSafeClose]);

  // Submit complete group check-in
  const handleSubmitGroupCheckIn = async () => {
    if (submitLock.current || isSubmitting || isRefreshing || isSwappingRoom || isMarkingReady) return;
    submitLock.current = true;
    try {
    // Validate: each room and guest must fulfill identity & BCA requirements
    for (let i = 0; i < roomsState.length; i++) {
      const r = roomsState[i];
      if (!r.guests || r.guests.length === 0) {
        setActiveRoomIndex(i);
        await showWarningAlert(
          "Thiếu thông tin khách",
          `Phòng ${r.roomNumber} chưa có thông tin khách nhận phòng.`,
        );
        return;
      }

      if (r.reservationId.startsWith("walkin-") && r.billingMode === "HOURLY") {
        const hours = Number(r.hourlyDurationHours ?? 0);
        if (!Number.isInteger(hours) || hours < 1 || hours > 72) {
          setActiveRoomIndex(i);
          await showWarningAlert(
            "Số giờ chưa hợp lệ",
            `Vui lòng nhập số giờ lưu trú từ 1 đến 72 giờ cho Phòng ${r.roomNumber}.`,
          );
          return;
        }
        const hourlyPrice = parseHourlyPriceInput(r.hourlyPriceInput);
        if (hourlyPrice !== null && hourlyPrice > 9_999_999_999.99) {
          setActiveRoomIndex(i);
          await showWarningAlert(
            "Giá phòng vượt giới hạn",
            `Giá phòng theo giờ của Phòng ${r.roomNumber} không được vượt quá 9.999.999.999 đ.`,
          );
          return;
        }
      } else if (r.nightlyRateInput?.trim()) {
        const nightlyPrice = parseHourlyPriceInput(r.nightlyRateInput);
        if (nightlyPrice !== null && nightlyPrice > 9_999_999_999.99) {
          setActiveRoomIndex(i);
          await showWarningAlert(
            "Giá phòng vượt giới hạn",
            `Đơn giá phòng theo đêm của Phòng ${r.roomNumber} không được vượt quá 9.999.999.999 đ.`,
          );
          return;
        }
      }

      if (r.reservationId.startsWith("walkin-")) {
        const isHourlyRoom = r.billingMode === "HOURLY";
        const candidateCheckOut = isHourlyRoom && !r.hourlyCheckOutManual
          ? computeHourlyCheckOutIso(r.hourlyDurationHours || 2)
          : parseHotelDatetimeToIso(r.plannedCheckOutAt) || r.plannedCheckOutAt;
        const candidateMs = candidateCheckOut ? Date.parse(candidateCheckOut) : NaN;
        if (!candidateCheckOut || !Number.isFinite(candidateMs)) {
          setActiveRoomIndex(i);
          await showWarningAlert(
            "Thiếu hạn trả phòng",
            `Vui lòng chọn thời gian trả phòng dự kiến cho Phòng ${r.roomNumber}.`,
          );
          return;
        }
        if (candidateMs <= Date.now()) {
          setActiveRoomIndex(i);
          await showWarningAlert(
            "Hạn trả phòng chưa hợp lệ",
            `Thời gian trả phòng dự kiến của Phòng ${r.roomNumber} phải sau thời điểm nhận phòng hiện tại.`,
          );
          return;
        }
      }

      for (let gIdx = 0; gIdx < r.guests.length; gIdx++) {
        const g = r.guests[gIdx];
        const guestLabel = gIdx === 0 ? "khách chính" : `khách đi cùng ${gIdx}`;

        if (!g.fullName.trim()) {
          setActiveRoomIndex(i);
          await showWarningAlert(
            "Thiếu họ tên khách",
            `Vui lòng nhập họ tên cho ${guestLabel} tại Phòng ${r.roomNumber}.`,
          );
          return;
        }

        const bcaCode = matchBcaNationalityCode(g.nationality || "Việt Nam", nationalities);
        const isForeign =
          bcaCode !== "VNM" &&
          (bcaCode !== "" ||
            (g.nationality && !["Việt Nam", "VN", "VNM"].includes(g.nationality.trim())) ||
            Boolean(g.identityNumber?.trim() && /^[A-Za-z]/.test(g.identityNumber.trim())));

        const isHourly = r.billingMode === "HOURLY";
        const cleanFullName = g.fullName.trim().replace(/\s+/g, " ");
        if (cleanFullName.length < 2 || cleanFullName.length > 120) {
          setActiveRoomIndex(i);
          await showWarningAlert(
            cleanFullName.length < 2 ? "Tên khách quá ngắn" : "Tên khách quá dài",
            `Họ tên của ${guestLabel} tại Phòng ${r.roomNumber} phải từ 2 đến 120 ký tự.`,
          );
          return;
        }
        if (isHourly) {
          // Đã kiểm tra độ dài 2..120 ở trên
        } else if (!isForeign) {
          const nameCheck = validateVietnameseFullName(cleanFullName);
          if (!nameCheck.valid) {
            setActiveRoomIndex(i);
            await showWarningAlert(
              "Họ tên khách chưa đúng chuẩn BCA",
              `${guestLabel} (Phòng ${r.roomNumber}): ${nameCheck.reason} (VD: NGUYỄN VĂN AN).`,
            );
            return;
          }
        } else if (!/^[\p{L}]+(?:[\s'-]+[\p{L}]+)*$/u.test(cleanFullName)) {
          setActiveRoomIndex(i);
          await showWarningAlert(
            "Họ tên khách nước ngoài chưa hợp lệ",
            `${guestLabel} (Phòng ${r.roomNumber}): Họ tên chỉ được chứa chữ cái, khoảng trắng hoặc dấu gạch nối (VD: HAO JIAZHONG).`,
          );
          return;
        }

        const cleanIdNum = (g.identityNumber || "").trim().replace(/[\s.-]+/g, "").toUpperCase();
        const rawDob = (g.dateOfBirth || "").trim();
        const isoDob = toIsoDate(rawDob);
        const todayVnYmd = toVietnamYmd(new Date().toISOString()) || "";
        const currentVnYear = Number(todayVnYmd.slice(0, 4)) || new Date().getFullYear();
        const isYearOnlyDob =
          /^\d{4}$/.test(rawDob) && Number(rawDob) >= 1900 && Number(rawDob) <= currentVnYear;
        if (rawDob && ((isoDob && todayVnYmd && isoDob > todayVnYmd) || (/^\d{4}$/.test(rawDob) && Number(rawDob) > currentVnYear))) {
          setActiveRoomIndex(i);
          await showWarningAlert(
            "Ngày sinh không hợp lệ",
            `Ngày sinh của ${guestLabel}: ${g.fullName} (Phòng ${r.roomNumber}) không được ở tương lai.`,
          );
          return;
        }
        const resolvedGender =
          g.gender?.trim() ||
          (!isForeign && /^\d{12}$/.test(cleanIdNum)
            ? Number(cleanIdNum[3]) % 2 === 0
              ? "Nam"
              : "Nữ"
            : "");
        const isBcaSupportedGender = /^(nam|nữ|nu|m|f|male|female)$/i.test(resolvedGender);

        if (isForeign) {
          if (!cleanIdNum && !isHourly) {
            setActiveRoomIndex(i);
            await showWarningAlert(
              "Thiếu số hộ chiếu khách nước ngoài",
              `Vui lòng nhập số hộ chiếu cho ${guestLabel}: ${g.fullName} (Phòng ${r.roomNumber}) để khai báo BCA.`,
            );
            return;
          }
          if (cleanIdNum && !/^[A-Za-z0-9]{1,32}$/.test(cleanIdNum)) {
            setActiveRoomIndex(i);
            await showWarningAlert(
              "Số hộ chiếu không hợp lệ",
              `Số hộ chiếu của ${guestLabel}: ${g.fullName} (Phòng ${r.roomNumber}) chỉ được chứa chữ cái và số (tối đa 32 ký tự).`,
            );
            return;
          }
          if (!isHourly) {
            if (!bcaCode || bcaCode === "VNM") {
              setActiveRoomIndex(i);
              await showWarningAlert(
                "Chưa chọn quốc tịch",
                `Vui lòng chọn quốc tịch nước ngoài hợp lệ cho ${guestLabel}: ${g.fullName} (Phòng ${r.roomNumber}).`,
              );
              return;
            }
            if (!isoDob && !isYearOnlyDob) {
              setActiveRoomIndex(i);
              await showWarningAlert(
                "Thiếu hoặc sai ngày sinh khách nước ngoài",
                `Vui lòng nhập ngày sinh hợp lệ (VD: 15/01/1990 hoặc 1990) cho ${guestLabel}: ${g.fullName} (Phòng ${r.roomNumber}) theo yêu cầu BCA.`,
              );
              return;
            }
            if (!resolvedGender || !isBcaSupportedGender) {
              setActiveRoomIndex(i);
              await showWarningAlert(
                "Giới tính chưa hợp lệ cho BCA",
                `Vui lòng chọn giới tính Nam hoặc Nữ cho ${guestLabel}: ${g.fullName} (Phòng ${r.roomNumber}) để khai báo BCA.`,
              );
              return;
            }
          }
        } else {
          if (!cleanIdNum && !isHourly) {
            setActiveRoomIndex(i);
            await showWarningAlert(
              "Thiếu số giấy tờ tùy thân",
              `Vui lòng nhập số CCCD (12 số), CMND (9 số) hoặc hộ chiếu cho ${guestLabel}: ${g.fullName} (Phòng ${r.roomNumber}) để khai báo BCA.`,
            );
            return;
          }
          if (cleanIdNum) {
            if (shouldValidateAsCccd(cleanIdNum, g.nationality)) {
              const cccdCheck = validateCccdNumber(cleanIdNum, {
                dateOfBirth: rawDob,
                gender: resolvedGender || g.gender,
              });
              if (!cccdCheck.valid) {
                setActiveRoomIndex(i);
                setScanBcaErrors((prev) => ({
                  ...prev,
                  [`${i}:${gIdx}`]: { ...prev[`${i}:${gIdx}`], idError: cccdCheck.reason },
                }));
                await showWarningAlert(
                  "Số CCCD không hợp lệ",
                  `${guestLabel}: ${g.fullName} (Phòng ${r.roomNumber}) — ${cccdCheck.reason}`,
                );
                return;
              }
            } else if (!/^\d{9}$|^\d{12}$|^[A-Za-z0-9]{1,20}$/.test(cleanIdNum)) {
              setActiveRoomIndex(i);
              await showWarningAlert(
                "Số giấy tờ không hợp lệ",
                `Số giấy tờ của ${guestLabel}: ${g.fullName} (Phòng ${r.roomNumber}) phải là CCCD 12 số, CMND 9 số hoặc hộ chiếu hợp lệ.`,
              );
              return;
            }
          }
          if (!isHourly) {
            if (!isoDob) {
              setActiveRoomIndex(i);
              await showWarningAlert(
                "Thiếu ngày sinh",
                `Vui lòng nhập đầy đủ ngày/tháng/năm sinh (VD: 15/01/1990) cho ${guestLabel}: ${g.fullName} (Phòng ${r.roomNumber}) để khai báo BCA.`,
              );
              return;
            }
            if (!resolvedGender || !isBcaSupportedGender) {
              setActiveRoomIndex(i);
              await showWarningAlert(
                "Giới tính chưa hợp lệ cho BCA",
                `Vui lòng chọn giới tính Nam hoặc Nữ cho ${guestLabel}: ${g.fullName} (Phòng ${r.roomNumber}) để khai báo BCA.`,
              );
              return;
            }
          }
        }
      }
    }

    const totalGuestsCount = roomsState.reduce((sum, r) => sum + r.guests.length, 0);
    const roomsWithCccd = roomsState.filter((r) =>
      r.guests.some((g) => Boolean(g.identityNumber?.trim())),
    ).length;
    const isSingleRoom =
      roomsState.length === 1 &&
      (!groupCode ||
        groupCode.startsWith("WI-") ||
        groupCode.startsWith("RES-"));

    const confirm = await showConfirmDialog({
      icon: "question",
      title: isSingleRoom
        ? `Nhận phòng ${roomsState[0]?.roomNumber || ""}?`
        : isDirectWalkIn
          ? `Nhận phòng đoàn (${roomsState.length} phòng)?`
          : "Nhận phòng đoàn?",
      details: isSingleRoom
        ? [
            { label: "Phòng", value: roomsState[0]?.roomNumber || "" },
            {
              label: "Khách chính",
              value: roomsState[0]?.guests[0]?.fullName || "Chưa nhập",
            },
            {
              label: "Số CCCD",
              value: roomsState[0]?.guests[0]?.identityNumber || "Chưa có",
            },
            ...(roomsState[0]?.billingMode === "HOURLY"
              ? [
                  {
                    label: "Lưu trú",
                    value: `Theo giờ · ${roomsState[0]?.hourlyDurationHours || 2} giờ · ${roomsState[0]?.hourlyPriceInput?.trim() ? `${roomsState[0].hourlyPriceInput.trim()} ₫` : "Giá mặc định"}`,
                  },
                ]
              : []),
          ]
        : [
            ...(isDirectWalkIn ? [] : [{ label: "Đoàn", value: groupCode || "" }]),
            {
              label: "Nhận phòng",
              value: `${roomsState.length} phòng · ${totalGuestsCount} khách`,
            },
            {
              label: "Đã có CCCD",
              value: `${roomsWithCccd}/${roomsState.length} phòng`,
            },
          ],
      confirmText: isSingleRoom
        ? "Nhận phòng ngay"
        : `Nhận phòng ${roomsState.length} phòng`,
      cancelText: "Kiểm tra lại",
      reverseButtons: false,
    });

    if (!confirm.isConfirmed) return;

    setIsSubmitting(true);
    setSubmitProgress({ current: 0, total: roomsState.length });

    const newResults: Record<string, BatchOperationResult> = {};
    let successCount = 0;
    let failCount = 0;
    const failedRooms: Array<{ reservationId: string; reason: string }> = [];

    const nowIso = new Date().toISOString();
    const vnYmd = toVietnamYmd(nowIso) || "";
    const dateStr = vnYmd.replace(/-/g, "").slice(2);
    const randomSuffix = Math.random().toString(36).substring(2, 6).toUpperCase();
    const generatedGroupCode = `GRP-WI-${dateStr}-${randomSuffix}`;
    const effectiveGroupCode = isSingleRoom
      ? undefined
      : groupCode?.trim() || generatedGroupCode;

    for (let i = 0; i < roomsState.length; i++) {
      const room = roomsState[i];
      setSubmitProgress({ current: i + 1, total: roomsState.length });

      const formatGroupDob = (raw?: string) => {
        const trimmed = raw?.trim() || "";
        if (!trimmed) return undefined;
        if (/^\d{4}$/.test(trimmed) && Number(trimmed) >= 1900) return trimmed;
        return toIsoDate(trimmed) || undefined;
      };
      const formatGroupId = (raw?: string) =>
        raw?.trim().replace(/[\s.-]+/g, "").toUpperCase() || undefined;
      const resolveGroupGender = (gender?: string, cleanId?: string) =>
        gender?.trim() ||
        (cleanId && /^\d{12}$/.test(cleanId)
          ? Number(cleanId[3]) % 2 === 0
            ? "Nam"
            : "Nữ"
          : undefined);

      const primary = room.guests[0];
      const primaryCleanId = formatGroupId(primary.identityNumber);
      const extraOccupants = room.guests.slice(1).map((occ) => {
        const cleanOccId = formatGroupId(occ.identityNumber);
        return {
          fullName: occ.fullName.trim().replace(/\s+/g, " "),
          phone: occ.phone?.trim().slice(0, 40) || undefined,
          identityNumber: cleanOccId,
          dateOfBirth: formatGroupDob(occ.dateOfBirth),
          gender: resolveGroupGender(occ.gender, cleanOccId),
          nationality: matchBcaNationalityCode(occ.nationality || "Việt Nam", nationalities) || occ.nationality?.trim() || undefined,
          residencePlace: occ.residencePlace?.trim().slice(0, 500) || undefined,
          isPrimary: false,
        };
      });

      if (room.reservationId.startsWith("walkin-")) {
        const isHourly = room.billingMode === "HOURLY";
        const parsedHourlyPrice = isHourly ? parseHourlyPriceInput(room.hourlyPriceInput) : null;
        const parsedNightlyPrice = !isHourly ? parseHourlyPriceInput(room.nightlyRateInput) : null;
        const submitCheckInIso = new Date().toISOString();
        const resolvedWalkInCheckOut =
          isHourly && !room.hourlyCheckOutManual
            ? computeHourlyCheckOutIso(room.hourlyDurationHours || 2)
            : parseHotelDatetimeToIso(room.plannedCheckOutAt) || room.plannedCheckOutAt;
        try {
          const stayData = await staffRoomsRepository.createAndCheckInStay(hotelId, {
            roomId: room.roomId,
            guestDisplayName: primary.fullName.trim().replace(/\s+/g, " "),
            guestPhone: primary.phone?.trim().slice(0, 40) || undefined,
            guestIdentityNumber: primaryCleanId,
            guestDateOfBirth: formatGroupDob(primary.dateOfBirth),
            guestGender: resolveGroupGender(primary.gender, primaryCleanId),
            guestNationality:
              matchBcaNationalityCode(primary.nationality || "Việt Nam", nationalities) ||
              primary.nationality?.trim() ||
              undefined,
            guestResidencePlace: primary.residencePlace?.trim().slice(0, 500) || undefined,
            plannedCheckInAt: submitCheckInIso,
            plannedCheckOutAt: resolvedWalkInCheckOut,
            billingMode: isHourly ? "HOURLY" : "NIGHTLY",
            hourlyDurationHours: isHourly ? Math.max(1, Math.round(room.hourlyDurationHours || 2)) : undefined,
            nightlyRateSnapshot: isHourly
              ? parsedHourlyPrice !== null
                ? parsedHourlyPrice
                : undefined
              : parsedNightlyPrice !== null
                ? parsedNightlyPrice
                : undefined,
            groupCode: effectiveGroupCode,
            groupLeadGuestName: effectiveGroupCode
              ? (roomsState[0]?.guests[0]?.fullName?.trim().replace(/\s+/g, " ") || undefined)
              : undefined,
            groupLeadGuestPhone: effectiveGroupCode ? (roomsState[0]?.guests[0]?.phone?.trim() || undefined) : undefined,
            occupants: extraOccupants.length > 0 ? extraOccupants : undefined,
          });

          successCount++;
          newResults[room.reservationId] = {
            reservationId: room.reservationId,
            success: true,
            message: `Nhận phòng thành công${stayData?.accessCode ? ` · Mã GuestOS: ${stayData.accessCode}` : ""}`,
            action: "CHECK_IN",
            timestamp: Date.now(),
          };
          setCompletedIds((previous) => new Set([...previous, room.reservationId]));
        } catch (err: unknown) {
          failCount++;
          const reason = resolveFrontDeskCheckInReason(err);
          const lookupCode = formatSupportLookupCode(extractErrorRequestId(err));
          const friendlyMsg = lookupCode ? `${reason} (${lookupCode})` : reason;
          failedRooms.push({ reservationId: room.reservationId, reason: friendlyMsg });

          newResults[room.reservationId] = {
            reservationId: room.reservationId,
            success: false,
            message: friendlyMsg,
            action: "CHECK_IN",
            timestamp: Date.now(),
          };
        }
      } else {
        const rawResOut = room.plannedCheckOutAt?.trim() || "";
        const normalizedResOut = !rawResOut
          ? undefined
          : /^\d{4}-\d{2}-\d{2}$/.test(rawResOut)
            ? parseHotelDatetimeToIso(`${rawResOut}T12:00`) || undefined
            : parseHotelDatetimeToIso(rawResOut) || rawResOut;
        const parsedResNightlyPrice = parseHourlyPriceInput(room.nightlyRateInput);
        const isResNightlyPriceChanged =
          parsedResNightlyPrice !== null &&
          (room.initialNightlyRate == null ||
            parsedResNightlyPrice !== Math.round(room.initialNightlyRate));
        const payload = {
          guestDisplayName: primary.fullName.trim().replace(/\s+/g, " "),
          guestPhone: primary.phone?.trim().slice(0, 40) || undefined,
          guestIdentityNumber: primaryCleanId,
          guestDateOfBirth: formatGroupDob(primary.dateOfBirth),
          guestGender: resolveGroupGender(primary.gender, primaryCleanId),
          guestNationality:
            matchBcaNationalityCode(primary.nationality || "Việt Nam", nationalities) ||
            primary.nationality?.trim() ||
            undefined,
          guestResidencePlace: primary.residencePlace?.trim().slice(0, 500) || undefined,
          ...(normalizedResOut ? { plannedCheckOutAt: normalizedResOut } : {}),
          ...(isResNightlyPriceChanged ? { nightlyRateSnapshot: parsedResNightlyPrice } : {}),
          occupants: extraOccupants.length > 0 ? extraOccupants : undefined,
          expectedRoomId: room.roomId?.trim() ? room.roomId.trim() : undefined,
          ...(room.updatedAt ? { expectedUpdatedAt: room.updatedAt } : {}),
        };

        try {
          const result = await checkInGroupRoom(hotelId, room, payload, primary.fullName.trim());

          successCount++;
          newResults[room.reservationId] = {
            reservationId: room.reservationId,
            success: true,
            message: `Nhận phòng thành công${result.accessCode ? ` · Mã GuestOS: ${result.accessCode}` : ""}`,
            action: "CHECK_IN",
            timestamp: Date.now(),
          };
          setCompletedIds((previous) => new Set([...previous, room.reservationId]));
        } catch (err: unknown) {
          failCount++;
          const friendlyMsg = resolveFrontDeskCheckInReason(err);
          failedRooms.push({ reservationId: room.reservationId, reason: friendlyMsg });

          newResults[room.reservationId] = {
            reservationId: room.reservationId,
            success: false,
            message: friendlyMsg,
            action: "CHECK_IN",
            timestamp: Date.now(),
          };
        }
      }
    }

    setIsSubmitting(false);
    setSubmitProgress(null);

    await invalidateHotelRealtimeQueries(queryClient, hotelId);
    await allRoomsQuery.refetch();
    await availableRoomsQuery.refetch();
    onBatchResults?.(newResults);

    if (failCount === 0) {
      const isSingleRoom =
        roomsState.length === 1 &&
        (!groupCode ||
          groupCode.startsWith("WI-") ||
          groupCode.startsWith("RES-"));
      onClose();
      await onSuccess?.();
      await showSuccessAlert(
        isSingleRoom ? "Đã nhận phòng" : "Đã nhận phòng đoàn",
        isSingleRoom
          ? `Phòng ${roomsState[0]?.roomNumber || ""} · ${roomsState[0]?.guests[0]?.fullName || "Khách lưu trú"}`
          : isDirectWalkIn
            ? `Đã nhận phòng thành công cho ${successCount} phòng trong đoàn.`
            : `${successCount} phòng · Đoàn #${groupCode}`,
        { timer: false },
      );
    } else {
      const newFailedMap: Record<string, string> = {};
      for (const f of failedRooms) {
        newFailedMap[f.reservationId] = f.reason;
      }
      setFailedRoomMap(newFailedMap);

      const firstFailedIdx = roomsState.findIndex(
        (r) => newResults[r.reservationId]?.success === false,
      );
      if (firstFailedIdx >= 0) {
        setActiveRoomIndex(firstFailedIdx);
      }

      if (successCount > 0) {
        setRoomsState((prev) =>
          prev.filter((r) => newResults[r.reservationId]?.success !== true),
        );
        setActiveRoomIndex(0);
        await onSuccess?.();
      }
      // Giữ hộp thoại mở để lễ tân không bị mất thông tin khách/CCCD đã nhập, có thể kiểm tra hoặc thử lại
    }
    } finally {
      submitLock.current = false;
      setIsSubmitting(false);
      setSubmitProgress(null);
    }
  };

  const activeRoomConflict = activeRoom ? getRoomConflict(activeRoom) : null;
  const recovery = activeRoomConflict ? checkInRecovery(activeRoomConflict.reason) : null;

  if (!isOpen) return null;

  if (isLoadingArrivals && roomsState.length === 0) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
      >
        <div className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-2xl border border-slate-200 space-y-4">
          <VsIcon name="refresh" className="h-8 w-8 animate-spin text-blue-600 mx-auto" />
          <h3 id={titleId} className="text-base font-bold text-slate-900 text-balance">
            Đang tải danh sách phòng đoàn...
          </h3>
          <p className="text-xs text-slate-500 text-pretty">
            Đang đồng bộ dữ liệu đoàn #{groupCode} để chuẩn bị làm thủ tục check-in.
          </p>
        </div>
      </div>
    );
  }

  if (roomsState.length === 0) {
    if (isDirectWalkIn) {
      return (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={descId}
          className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 md:p-6 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
        >
          <div
            ref={dialogRef}
            className="w-full max-w-2xl flex flex-col rounded-2xl bg-white shadow-2xl overflow-hidden border border-slate-200"
          >
            {/* Header */}
            <header className="flex items-center justify-between border-b border-slate-200 bg-slate-50/80 px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-100 text-purple-700">
                  <VsIcon name="groups" className="text-xl" />
                </div>
                <div>
                  <h2
                    id={titleId}
                    className="text-base sm:text-lg font-bold text-slate-900 text-balance"
                  >
                    Nhận phòng đoàn ngay
                  </h2>
                  <p id={descId} className="text-xs text-slate-600 text-pretty">
                    Làm thủ tục nhận phòng trực tiếp cho đoàn khách vừa đến (chưa đặt trước)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Đóng"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-200 hover:text-slate-700 transition cursor-pointer min-h-[36px] min-w-[36px]"
              >
                <VsIcon name="close" className="text-lg" />
              </button>
            </header>

            {/* Empty state content */}
            <div className="flex flex-col items-center justify-center py-12 px-6 text-center space-y-4">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-purple-100 text-purple-700 mx-auto">
                <VsIcon name="login" className="text-3xl" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-slate-900 text-balance">
                  Chưa có phòng nào trong đợt nhận phòng này
                </h3>
                <p className="text-xs text-slate-500 max-w-md text-pretty">
                  Bấm &quot;Chọn phòng nhận ngay&quot; để chọn các phòng trống khả dụng và tiến hành quét CCCD / nhận phòng cho đoàn.
                </p>
              </div>
              <div className="flex items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer min-h-[40px]"
                >
                  Hủy / Đóng
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAddRoomIds(new Set());
                    setAddRoomSearch("");
                    setAddRoomFloorFilter("all");
                    setAddRoomTypeFilter("all");
                    setIsAddRoomModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-purple-700 hover:bg-purple-800 px-5 py-2 text-xs sm:text-sm font-bold text-white shadow-xs transition cursor-pointer min-h-[40px]"
                >
                  <VsIcon name="add" className="text-base" />
                  <span>+ Chọn phòng nhận ngay</span>
                </button>
              </div>
            </div>

            {/* Render add-room modal if open */}
            {isAddRoomModalOpen && renderAddRoomModal()}
          </div>
        </div>
      );
    }

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
      >
        <div className="w-full max-w-md rounded-2xl bg-white p-6 text-center shadow-2xl border border-slate-200 space-y-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-100 text-amber-700 mx-auto">
            <VsIcon name="warning" className="text-2xl" />
          </div>
          <h3 id={titleId} className="text-base font-bold text-slate-900 text-balance">
            Không có phòng chờ nhận
          </h3>
          <p className="text-xs text-slate-500 text-pretty">
            Không tìm thấy phòng nào có trạng thái chờ nhận thuộc đoàn #{groupCode}. Có thể đoàn đã được nhận phòng trước đó.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-blue-700 px-5 py-2 text-xs font-bold text-white hover:bg-blue-800 transition cursor-pointer min-h-[44px]"
          >
            Đóng cửa sổ
          </button>
        </div>
      </div>
    );
  }

  const totalGuests = roomsState.reduce((sum, r) => sum + r.guests.length, 0);
  const _activeGuest = activeRoom.guests[activeRoom.activeGuestIndex] || activeRoom.guests[0];
  const activeGuestLabel =
    activeRoom.activeGuestIndex === 0
      ? "Khách 1 (Chính)"
      : `Khách ${activeRoom.activeGuestIndex + 1}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descId}
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 md:p-6 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
    >
      <div
        ref={dialogRef}
        onDragEnter={handleModalDragEnter}
        onDragOver={handleModalDragOver}
        onDragLeave={handleModalDragLeave}
        onDrop={handleModalDrop}
        className="relative w-full max-w-6xl xl:max-w-7xl 2xl:max-w-[1440px] max-h-[94vh] flex flex-col rounded-2xl bg-white shadow-2xl overflow-hidden border border-slate-200"
      >
        {isDraggingOver ? (
          <div
            aria-live="polite"
            className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed border-blue-500 bg-blue-950/15 p-6 backdrop-blur-[2px]"
          >
            <div className="max-w-md space-y-2 rounded-2xl border border-blue-200 bg-white/95 px-6 py-5 text-center shadow-xl">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
                <VsIcon name="upload_file" className="text-2xl" />
              </div>
              <p className="text-sm sm:text-base font-bold text-slate-900 text-balance">
                Thả ảnh hộ chiếu hoặc CCCD để tự điền vào phòng đang chọn
              </p>
              <p className="text-xs text-slate-600 text-pretty">
                Hỗ trợ chọn nhiều ảnh cùng lúc (JPG, PNG, WEBP)
              </p>
            </div>
          </div>
        ) : null}
        {/* HEADER */}
        <header className="flex items-center justify-between border-b border-slate-200 bg-slate-50/80 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
              <VsIcon name="badge" className="text-xl" />
            </div>
            <div>
              <h2
                id={titleId}
                className="text-base sm:text-lg font-bold text-slate-900 text-balance"
              >
                {roomsState.length === 1
                  ? `Check-in phòng ${activeRoom?.roomNumber || roomsState[0]?.roomNumber}${activeRoom?.roomType ? ` · ${activeRoom.roomType}` : ""}`
                  : isDirectWalkIn
                    ? `Nhận phòng đoàn trực tiếp (${roomsState.length} phòng)`
                    : `Check-in đoàn: #${groupCode}`}
              </h2>
              <p id={descId} className="text-xs text-slate-600 text-pretty">
                {roomsState.length === 1
                  ? "Xác thực căn cước / hộ chiếu khách lưu trú và hoàn tất nhận phòng"
                  : isDirectWalkIn
                    ? "Xác thực căn cước / hộ chiếu cho từng phòng trong đoàn khách vãng lai vừa đến"
                    : "Xác thực căn cước / hộ chiếu cho từng phòng trước khi hoàn tất nhận phòng"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSafeClose}
            aria-label="Đóng cửa sổ"
            disabled={isSubmitting}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-200 hover:text-slate-700 transition cursor-pointer disabled:opacity-50 min-h-[44px] min-w-[44px]"
          >
            <VsIcon name="close" className="text-lg" />
          </button>
        </header>

        {/* TOP ROOM SELECTOR BAR */}
        <section className="border-b border-slate-200 bg-slate-100/70 px-6 py-2.5 overflow-x-auto">
          <div className="flex items-center gap-2 min-w-max">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 mr-1 whitespace-nowrap">
              {roomsState.length > 1 ? "Phòng đoàn:" : "Phòng nhận:"}
            </span>
            {roomsState.map((r, idx) => {
              const isActive = idx === activeRoomIndex;
              const hasCccd = Boolean(r.guests[0]?.identityNumber?.trim());
              const conflict = getRoomConflict(r);
              const hasIssue = Boolean(conflict);

              return (
                <button
                  key={r.reservationId}
                  type="button"
                  onClick={() => setActiveRoomIndex(idx)}
                  disabled={isSubmitting || isRefreshing}
                  aria-pressed={isActive}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all cursor-pointer min-h-[40px] ${
                    isActive
                      ? "bg-blue-700 text-white shadow-xs ring-2 ring-blue-300"
                      : hasIssue
                        ? "bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100/80"
                        : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      hasIssue
                        ? "bg-amber-500 animate-pulse"
                        : hasCccd
                          ? "bg-emerald-400"
                          : "bg-amber-400"
                    }`}
                  />
                  <span>Phòng {r.roomNumber}</span>
                  {hasIssue && (
                    <span
                      className={`rounded-md px-1.5 py-0.2 text-xs font-black border ${
                        conflict?.type === "CONFLICTING_STAY" || conflict?.type === "OCCUPIED"
                          ? "bg-sky-100 text-sky-900 border-sky-300"
                          : conflict?.type === "PROCESSING"
                            ? "bg-amber-100 text-amber-950 border-amber-300"
                            : "bg-rose-100 text-rose-950 border-rose-300"
                      }`}
                    >
                      {conflict?.type === "PROCESSING" ? "Chờ dọn" : conflict?.type === "CONFLICTING_STAY" || conflict?.type === "OCCUPIED" ? "Đang có khách" : checkInRecovery(conflict?.reason || "").label}
                    </span>
                  )}
                  <span
                    className={`rounded-md px-1.5 py-0.2 text-xs ${
                      isActive
                        ? "bg-blue-800 text-blue-100"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {r.guests.length} khách
                  </span>
                </button>
              );
            })}

            {/* Nút + Thêm phòng */}
            <button
              type="button"
              onClick={() => {
                setSelectedAddRoomIds(new Set());
                setAddRoomSearch("");
                setAddRoomFloorFilter("all");
                setAddRoomTypeFilter("all");
                setIsAddRoomModalOpen(true);
              }}
              disabled={isSubmitting || isRefreshing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-purple-400 bg-purple-50/80 px-3 py-1.5 text-xs font-bold text-purple-900 hover:bg-purple-100 hover:border-purple-600 transition cursor-pointer min-h-[40px] whitespace-nowrap shadow-2xs shrink-0"
              title="Bổ sung thêm phòng khả dụng vào đợt nhận phòng đoàn này"
            >
              <VsIcon name="add" className="text-base text-purple-700" />
              <span>+ Thêm phòng</span>
            </button>
          </div>
        </section>

        {/* MODAL MAIN CONTENT */}
        <main inert={isSubmitting} className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {(completedIds.size > 0 || Object.keys(failedRoomMap).length > 0) && (
            <div role="status" aria-live="polite" className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 text-base text-slate-900">
              <p className="text-pretty">
                Đã nhận {completedIds.size} phòng · Còn {roomsState.length} phòng chưa nhận.
                {Object.keys(failedRoomMap).length > 0 && " Chọn phòng có lỗi để xử lý. Thông tin khách đã nhập vẫn được giữ."}
              </p>
              <button type="button" onClick={() => void handleRefreshStatus()} disabled={isRefreshing || isSubmitting}
                className="min-h-11 rounded-lg border border-slate-300 px-3 text-base font-semibold whitespace-nowrap focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-50">
                {isRefreshing ? "Đang cập nhật..." : "Cập nhật trạng thái"}
              </button>
            </div>
          )}
          {refreshError && <p role="alert" className="text-base text-rose-800 text-pretty">Không cập nhật được: {refreshError}</p>}
          {excludedRooms.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/90 p-3.5 text-xs text-amber-900 shadow-2xs">
              <div className="flex items-start gap-2.5">
                <VsIcon name="warning" className="text-base text-amber-600 shrink-0 mt-0.5" />
                <div className="flex-1 space-y-1.5">
                  <p className="font-bold text-pretty">
                    Có {excludedRooms.length} phòng trong đoàn chưa kích hoạt hoặc chưa có QR (đã ẩn khỏi tab nhận phòng để tránh lỗi):
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {excludedRooms.map(({ room, reason }) => (
                      <div
                        key={room.reservationId}
                        className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs text-slate-800 shadow-2xs"
                      >
                        <span className="font-bold">Phòng {room.roomNumber || room.reservationCode}</span>
                        <span className="text-amber-700">({reason})</span>
                        <button
                          type="button"
                          onClick={() => {
                            setReassigningItem(room);
                            setTargetSwapRoomId("");
                          }}
                          className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 text-xs font-bold text-blue-700 hover:bg-blue-100 transition cursor-pointer min-h-[28px]"
                        >
                          <VsIcon name="swap_horiz" className="text-xs" />
                          <span>Đổi phòng</span>
                        </button>
                      </div>
                    ))}
                  </div>
                  <p className="text-amber-700 font-medium text-pretty pt-0.5">
                    💡 Lễ tân có thể bấm &quot;Đổi phòng&quot; để gán sang phòng khả dụng khác có sẵn mã QR trước khi nhận phòng.
                  </p>
                </div>
              </div>
            </div>
          )}

          {!activeRoom ? (
            <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-purple-100 text-purple-700 mb-4">
                <VsIcon name="group_add" className="text-3xl" />
              </div>
              <h3 className="text-base font-bold text-slate-800 text-balance mb-2">
                {roomsState.length === 0
                  ? isDirectWalkIn
                    ? "Đợt nhận phòng đoàn trực tiếp"
                    : `Đợt nhận phòng đoàn ${groupCode ? `(#${groupCode})` : ""}`
                  : "Không có phòng nào đủ điều kiện nhận phòng ngay"}
              </h3>
              <p className="text-xs text-slate-600 max-w-md text-pretty mb-6">
                {roomsState.length === 0
                  ? "Chưa có phòng nào trong đợt nhận phòng này. Vui lòng bấm '+ Thêm phòng' để chọn các phòng trống làm thủ tục check-in."
                  : "Tất cả các phòng trong đoàn hiện chưa kích hoạt hoặc chưa có mã QR khả dụng. Vui lòng đổi sang phòng khả dụng khác từ danh sách phía trên."}
              </p>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAddRoomIds(new Set());
                    setAddRoomSearch("");
                    setAddRoomFloorFilter("all");
                    setAddRoomTypeFilter("all");
                    setIsAddRoomModalOpen(true);
                  }}
                  className="inline-flex items-center gap-2 rounded-xl bg-purple-700 hover:bg-purple-800 px-5 py-2.5 text-xs sm:text-sm font-bold text-white shadow-xs transition cursor-pointer min-h-[44px]"
                >
                  <VsIcon name="add" className="text-base" />
                  <span>+ Thêm phòng ngay</span>
                </button>
                <button
                  type="button"
                  onClick={handleSafeClose}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer min-h-[44px]"
                >
                  <VsIcon name="arrow_back" className="text-base" />
                  <span>Quay lại</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Active Room In-Place Resolution Banner */}
              {activeRoomConflict && (
                <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50/95 p-4 text-base shadow-2xs space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <VsIcon name="warning" className="text-xl text-amber-600 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p className="font-bold text-amber-950 text-base text-balance">
                          Phòng {activeRoom.roomNumber} · {activeRoomConflict.type === "PROCESSING" ? "Chờ dọn buồng" : activeRoomConflict.type === "CONFLICTING_STAY" || activeRoomConflict.type === "OCCUPIED" ? "Đang có khách" : recovery?.label}
                        </p>
                        {activeRoomConflict.type === "CHECK_IN_FAILED" && <p className="text-amber-900 text-pretty">{recovery?.guidance}</p>}
                        <p className="text-amber-800 font-medium text-pretty">
                          {activeRoomConflict.reason}
                        </p>
                        {activeRoomConflict.stay && (
                          <p className="text-xs text-amber-900 font-semibold pt-0.5">
                            Lưu trú hiện tại: <span className="font-bold text-slate-900">{activeRoomConflict.stay.guestDisplayName}</span>
                            {activeRoomConflict.stay.plannedCheckOutAt
                              ? ` · Trả phòng dự kiến: ${toDisplayVnDate(toVietnamYmd(activeRoomConflict.stay.plannedCheckOutAt) || "")}`
                              : ""}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {(activeRoomConflict.type === "CONFLICTING_STAY" || activeRoomConflict.type === "OCCUPIED" || recovery?.action === "settlement") && (
                        <button
                          type="button"
                          onClick={() => void handleOpenSettlement()}
                          disabled={isOpeningSettlement}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-base font-bold text-white shadow-xs hover:bg-emerald-800 transition cursor-pointer min-h-[44px] disabled:opacity-50 whitespace-nowrap"
                        >
                          <VsIcon
                            name={isOpeningSettlement ? "progress_activity" : "receipt_long"}
                            className={`text-base ${isOpeningSettlement ? "animate-spin" : ""}`}
                          />
                          <span>Rà soát hoá đơn</span>
                        </button>
                      )}
                      {activeRoomConflict.type === "PROCESSING" && activeRoomConflict.room && (
                        <button
                          type="button"
                          onClick={() => void handleConfirmRoomCleanReady(activeRoomConflict.room!)}
                          disabled={isMarkingReady}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-base font-bold text-white shadow-xs hover:bg-blue-700 transition cursor-pointer min-h-[44px] disabled:opacity-50 whitespace-nowrap"
                        >
                          <VsIcon name="check_circle" className="text-base" />
                          <span>Xác nhận phòng đã dọn sạch</span>
                        </button>
                      )}
                      {activeRoomConflict.type === "CHECK_IN_FAILED" && !["permission", "settlement", "swap"].includes(recovery?.action || "") && (
                        <button type="button" onClick={() => void handleRefreshStatus()} disabled={isRefreshing || isSubmitting}
                          className="min-h-11 rounded-xl border border-amber-400 bg-white px-3 text-base font-semibold text-amber-950 whitespace-nowrap focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-50">
                          {isRefreshing ? "Đang cập nhật..." : "Cập nhật đặt phòng"}
                        </button>
                      )}
                      {(activeRoomConflict.type !== "CHECK_IN_FAILED" || recovery?.action === "settlement" || recovery?.action === "swap") && <button
                        type="button"
                        onClick={handleOpenSwapModalForActiveRoom}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-base font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer min-h-[44px] whitespace-nowrap"
                      >
                        <VsIcon name="swap_horiz" className="text-base" />
                        <span>Đổi sang phòng khác</span>
                      </button>
                      }
                    </div>
                  </div>
                </div>
              )}

              {/* Active Room Sub-banner */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl bg-blue-50/60 border border-blue-200 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-black text-slate-900 text-sm sm:text-base">
                    Phòng {activeRoom.roomNumber}
                  </span>
                  {activeRoom.roomType && (
                    <span className="text-xs font-semibold text-slate-600">
                      · Hạng {activeRoom.roomType}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-xs font-bold text-blue-800 whitespace-nowrap">
                    <span>{activeRoom.guests.length} khách trong phòng</span>
                  </span>

                  {/* Nút Đổi phòng (Ngoại lệ) trực tiếp tại đây */}
                  <button
                    type="button"
                    onClick={handleOpenSwapModalForActiveRoom}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-purple-300 bg-purple-50/60 hover:bg-purple-100 hover:border-purple-400 px-3 py-1 text-xs font-bold text-purple-900 transition shadow-2xs cursor-pointer min-h-[32px] whitespace-nowrap"
                    title="Đổi sang phòng khác (hỗ trợ ngoại lệ chọn khác loại phòng)"
                  >
                    <VsIcon name="swap_horiz" className="text-sm text-purple-700" />
                    <span>Đổi phòng (Ngoại lệ)</span>
                  </button>

                  {/* Nút Bỏ phòng (khi đoàn có >= 2 phòng) */}
                  {roomsState.length > 1 && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveActiveRoom()}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 text-slate-600 px-2 py-1 text-xs font-semibold shadow-2xs transition cursor-pointer min-h-[30px] whitespace-nowrap"
                      title="Bỏ phòng này khỏi đợt nhận phòng đoàn"
                    >
                      <VsIcon name="delete" className="text-xs text-rose-500" />
                      <span>Bỏ phòng</span>
                    </button>
                  )}
                </div>

            {/* Quick Switch Slot Button */}
            <div className="flex items-center gap-1 overflow-x-auto">
              <span className="text-xs font-medium text-slate-500 whitespace-nowrap mr-1">
                Vị trí quét:
              </span>
              {activeRoom.guests.map((_, gIdx) => (
                <button
                  key={gIdx}
                  type="button"
                  onClick={() =>
                    setRoomsState((prev) => {
                      const next = [...prev];
                      next[activeRoomIndex] = {
                        ...next[activeRoomIndex],
                        activeGuestIndex: gIdx,
                      };
                      return next;
                    })
                  }
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer min-h-[32px] whitespace-nowrap ${
                    activeRoom.activeGuestIndex === gIdx
                      ? "bg-blue-600 text-white"
                      : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  {gIdx === 0 ? "Khách 1" : `Khách ${gIdx + 1}`}
                </button>
              ))}
              <button
                type="button"
                onClick={handleAddGuest}
                className="inline-flex items-center gap-1 rounded-lg border border-dashed border-blue-400 bg-white px-2.5 py-1 text-xs font-bold text-blue-700 hover:bg-blue-50 transition cursor-pointer min-h-[32px] whitespace-nowrap"
              >
                <VsIcon name="add" className="text-xs" />
                <span>Thêm khách</span>
              </button>
            </div>
          </div>

          {/* STAY CONTACT, BILLING MODE & CHECKOUT DATE BAR */}
          <section className="rounded-xl border border-slate-200 bg-white p-3 shadow-2xs space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              {activeRoom.reservationId.startsWith("walkin-") ? (
                <div
                  role="group"
                  aria-label="Hình thức lưu trú"
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 self-start sm:self-auto"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if ((activeRoom.billingMode ?? "NIGHTLY") === "NIGHTLY") return;
                      setRoomsState((prev) => {
                        const next = [...prev];
                        const r = next[activeRoomIndex];
                        next[activeRoomIndex] = {
                          ...r,
                          billingMode: "NIGHTLY",
                          plannedCheckOutAt: r.nightlyCheckOutAtBackup || r.plannedCheckOutAt,
                        };
                        return next;
                      });
                    }}
                    className={`min-h-[40px] rounded-lg px-4 py-2 text-sm font-bold transition cursor-pointer whitespace-nowrap ${
                      (activeRoom.billingMode ?? "NIGHTLY") === "NIGHTLY"
                        ? "bg-white text-slate-900 shadow-sm ring-1 ring-slate-200/80"
                        : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
                    }`}
                  >
                    Theo đêm
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (activeRoom.billingMode === "HOURLY") return;
                      const defaultHours = activeRoom.hourlyDurationHours || 2;
                      setRoomsState((prev) => {
                        const next = [...prev];
                        const r = next[activeRoomIndex];
                        next[activeRoomIndex] = {
                          ...r,
                          billingMode: "HOURLY",
                          hourlyDurationHours: defaultHours,
                          hourlyCheckOutManual: false,
                          hourlyPriceInput:
                            r.hourlyPriceInput && r.hourlyPriceInput.trim()
                              ? r.hourlyPriceInput
                              : r.nightlyRateInput || "",
                          nightlyCheckOutAtBackup: r.nightlyCheckOutAtBackup || r.plannedCheckOutAt,
                          plannedCheckOutAt: computeHourlyCheckOutIso(defaultHours),
                        };
                        return next;
                      });
                      setScanBcaErrors((prev) => {
                        const next: Record<string, ScanBcaCellErrors> = {};
                        for (const [key, val] of Object.entries(prev)) {
                          if (!key.startsWith(`${activeRoomIndex}:`)) {
                            next[key] = val;
                          }
                        }
                        return next;
                      });
                    }}
                    className={`min-h-[40px] rounded-lg px-4 py-2 text-sm font-bold transition cursor-pointer whitespace-nowrap ${
                      activeRoom.billingMode === "HOURLY"
                        ? "bg-blue-600 text-white shadow-sm"
                        : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
                    }`}
                  >
                    Theo giờ
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                    <VsIcon name="calendar_today" className="text-base" />
                  </div>
                  <span className="text-xs font-bold text-slate-800 whitespace-nowrap">
                    Liên hệ & Hạn trả phòng
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
                {/* SĐT khách */}
                <div className="flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-1.5 text-sm">
                  <span className="font-bold text-slate-600 uppercase tracking-wider text-sm whitespace-nowrap">SĐT:</span>
                  <input
                    type="tel"
                    placeholder="09xx..."
                    value={activeRoom.guests[0]?.phone || ""}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRoomsState((prev) => {
                        const next = [...prev];
                        const r = { ...next[activeRoomIndex] };
                        const guests = [...r.guests];
                        if (guests[0]) {
                          guests[0] = { ...guests[0], phone: val };
                        }
                        r.guests = guests;
                        next[activeRoomIndex] = r;
                        return next;
                      });
                    }}
                    className="w-32 sm:w-36 bg-transparent text-sm font-semibold tabular-nums text-slate-900 outline-none"
                  />
                </div>

                {/* Hạn trả phòng */}
                <div className="flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-1.5 text-sm">
                  <span className="font-bold text-slate-600 uppercase tracking-wider text-sm whitespace-nowrap">Hạn trả:</span>
                  <ViDateTimeInput
                    ariaLabel="Hạn trả phòng"
                    value={toVietnamDatetimeLocal(activeRoom.plannedCheckOutAt)}
                    onChange={(nextVal) => {
                      const val = parseHotelDatetimeToIso(nextVal) || "";
                      setRoomsState((prev) => {
                        const next = [...prev];
                        next[activeRoomIndex] = {
                          ...next[activeRoomIndex],
                          plannedCheckOutAt: val,
                          hourlyCheckOutManual: next[activeRoomIndex].billingMode === "HOURLY" ? Boolean(val) : false,
                        };
                        return next;
                      });
                    }}
                    className="bg-transparent text-sm font-semibold text-slate-900 outline-none cursor-pointer"
                  />
                </div>

                {/* Đơn giá / đêm cho lượt lưu trú này (không đổi giá mặc định của phòng) */}
                {activeRoom.billingMode !== "HOURLY" && (
                  <div
                    className="flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/40 px-2.5 py-1.5 text-xs"
                    title="Đổi giá phòng cho riêng lượt lưu trú này (không đổi giá mặc định)"
                  >
                    <span className="font-bold text-slate-600 uppercase tracking-wider text-xs whitespace-nowrap">
                      Giá/đêm:
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label="Đơn giá mỗi đêm cho lượt lưu trú này"
                      placeholder="Mặc định"
                      value={activeRoom.nightlyRateInput || ""}
                      onChange={(e) => {
                        const formatted = formatHourlyPriceInput(e.target.value);
                        setRoomsState((prev) => {
                          const next = [...prev];
                          next[activeRoomIndex] = {
                            ...next[activeRoomIndex],
                            nightlyRateInput: formatted,
                          };
                          return next;
                        });
                      }}
                      className="w-24 sm:w-28 bg-transparent text-right text-xs font-bold text-blue-700 tabular-nums outline-none placeholder:font-normal placeholder:text-slate-400"
                    />
                    <span className="text-xs font-bold text-slate-600 whitespace-nowrap">₫</span>
                  </div>
                )}

                {/* Nút áp dụng cho tất cả phòng nếu đoàn có > 1 phòng */}
                {roomsState.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const currentOut = activeRoom.plannedCheckOutAt;
                      if (!currentOut) return;
                      setRoomsState((prev) =>
                        prev.map((r) => ({
                          ...r,
                          plannedCheckOutAt: currentOut,
                          ...(r.reservationId.startsWith("walkin-") && activeRoom.reservationId.startsWith("walkin-")
                            ? {
                                billingMode: activeRoom.billingMode ?? "NIGHTLY",
                                hourlyDurationHours: activeRoom.hourlyDurationHours,
                                hourlyPriceInput: activeRoom.hourlyPriceInput,
                              }
                            : {}),
                        })),
                      );
                      void showSuccessAlert(
                        "Đã áp dụng",
                        `Đã đồng bộ thời hạn lưu trú cho tất cả ${roomsState.length} phòng trong đoàn.`,
                      );
                    }}
                    className="text-xs font-bold text-purple-700 hover:text-purple-900 bg-purple-50 hover:bg-purple-100 border border-purple-200 px-2.5 py-1.5 rounded-lg transition cursor-pointer whitespace-nowrap"
                    title="Đồng bộ thời hạn trả phòng này cho tất cả các phòng trong đoàn"
                  >
                    Áp dụng cho cả đoàn
                  </button>
                )}
              </div>
            </div>

            {/* NIGHTLY QUICK CONTROLS (INLINE, ZERO CLUTTER) */}
            {activeRoom.billingMode !== "HOURLY" && (() => {
              const currentNights = computeNightsBetween(
                activeRoom.plannedCheckInAt,
                activeRoom.plannedCheckOutAt,
              );
              return (
                <div className="flex flex-wrap items-center justify-start gap-2 border-t border-slate-100 pt-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-bold text-slate-600 whitespace-nowrap">Số đêm:</span>
                    {NIGHTLY_QUICK_PRESETS.map((preset) => {
                      const isSelected = currentNights === preset;
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            const nextOut = computeNightlyCheckOutIso(preset, activeRoom.plannedCheckInAt);
                            setRoomsState((prev) => {
                              const next = [...prev];
                              next[activeRoomIndex] = {
                                ...next[activeRoomIndex],
                                plannedCheckOutAt: nextOut,
                                nightlyCheckOutAtBackup: nextOut,
                              };
                              return next;
                            });
                          }}
                          className={`min-h-[36px] rounded-lg border px-3 py-1.5 text-sm font-bold tabular-nums transition cursor-pointer whitespace-nowrap ${
                            isSelected
                              ? "border-blue-600 bg-blue-600 text-white shadow-2xs"
                              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          {preset} đêm
                        </button>
                      );
                    })}
                    <div className="flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-sm">
                      <input
                        type="number"
                        min={1}
                        max={90}
                        inputMode="numeric"
                        aria-label="Số đêm tùy chỉnh"
                        value={currentNights ?? ""}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === "") return;
                          const parsed = Math.max(1, Math.min(90, Number.parseInt(raw, 10) || 1));
                          const nextOut = computeNightlyCheckOutIso(parsed, activeRoom.plannedCheckInAt);
                          setRoomsState((prev) => {
                            const next = [...prev];
                            next[activeRoomIndex] = {
                              ...next[activeRoomIndex],
                              plannedCheckOutAt: nextOut,
                              nightlyCheckOutAtBackup: nextOut,
                            };
                            return next;
                          });
                        }}
                        className="w-10 bg-transparent text-center text-sm font-bold text-slate-900 tabular-nums outline-none"
                      />
                      <span className="text-xs font-semibold text-slate-500 whitespace-nowrap">đêm</span>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* HOURLY QUICK CONTROLS (INLINE, ZERO CLUTTER) */}
            {activeRoom.reservationId.startsWith("walkin-") && activeRoom.billingMode === "HOURLY" && (
              <div className="flex flex-wrap items-center justify-start gap-3 sm:gap-5 border-t border-slate-100 pt-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-bold text-slate-600 whitespace-nowrap">Số giờ:</span>
                  {HOURLY_QUICK_PRESETS.map((preset) => {
                    const isSelected = (activeRoom.hourlyDurationHours || 2) === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setRoomsState((prev) => {
                            const next = [...prev];
                            next[activeRoomIndex] = {
                              ...next[activeRoomIndex],
                              hourlyDurationHours: preset,
                              plannedCheckOutAt: computeHourlyCheckOutIso(preset),
                            };
                            return next;
                          });
                        }}
                        className={`min-h-[36px] rounded-lg border px-3 py-1.5 text-sm font-bold tabular-nums transition cursor-pointer whitespace-nowrap ${
                          isSelected
                            ? "border-blue-600 bg-blue-600 text-white shadow-2xs"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        {preset}h
                      </button>
                    );
                  })}
                  <div className="flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-sm">
                    <input
                      type="number"
                      min={1}
                      max={72}
                      inputMode="numeric"
                      aria-label="Số giờ tùy chỉnh"
                      value={activeRoom.hourlyDurationHours ?? ""}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const parsed = raw === "" ? undefined : Math.max(1, Math.min(72, Number.parseInt(raw, 10) || 1));
                        setRoomsState((prev) => {
                          const next = [...prev];
                          next[activeRoomIndex] = {
                            ...next[activeRoomIndex],
                            hourlyDurationHours: parsed,
                            ...(parsed ? { plannedCheckOutAt: computeHourlyCheckOutIso(parsed) } : {}),
                          };
                          return next;
                        });
                      }}
                      className="w-10 bg-transparent text-center text-sm font-bold text-slate-900 tabular-nums outline-none"
                    />
                    <span className="text-xs font-semibold text-slate-500 whitespace-nowrap">giờ</span>
                  </div>
                </div>

                <div
                  className="flex min-h-[36px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/40 px-3 py-1.5 text-sm"
                  title="Đổi giá phòng cho riêng lượt theo giờ này (để trống sẽ lấy giá mặc định của phòng, không đổi giá mặc định)"
                >
                  <span className="text-xs font-bold text-slate-700 whitespace-nowrap">Giá theo giờ:</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    aria-label="Giá phòng theo giờ cho lượt lưu trú này"
                    placeholder="Mặc định"
                    value={activeRoom.hourlyPriceInput || ""}
                    onChange={(e) => {
                      const formatted = formatHourlyPriceInput(e.target.value);
                      setRoomsState((prev) => {
                        const next = [...prev];
                        next[activeRoomIndex] = {
                          ...next[activeRoomIndex],
                          hourlyPriceInput: formatted,
                        };
                        return next;
                      });
                    }}
                    className="w-28 bg-transparent text-right text-sm font-bold text-blue-700 tabular-nums outline-none placeholder:font-normal placeholder:text-slate-400"
                  />
                  <span className="text-xs font-bold text-slate-600 whitespace-nowrap">₫</span>
                </div>
                <span className="text-xs font-medium text-blue-700 text-pretty">
                  Khách theo giờ chỉ cần nhập tên để nhận phòng (không bắt buộc CCCD).
                </span>
              </div>
            )}
          </section>

          {/* UNIFIED ZERO-SWITCH INTAKE BAR */}
          <section
            aria-label="Công cụ tự động điền CCCD và hộ chiếu"
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-2xs space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <CccdCheckInPanel
                  hotelId={hotelId}
                  active={isOpen}
                  continuous
                  variant="compact-bar"
                  onCapture={handleScannerCapture}
                  activeGuestLabel={
                    activeRoom
                      ? `Phòng ${activeRoom.roomNumber} · ${activeGuestLabel}`
                      : undefined
                  }
                  onOpenDeviceSetup={() => {
                    setDeviceSetupTab("scanner");
                    setDeviceSetupOpen(true);
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="hidden lg:inline text-xs font-medium text-slate-500 text-pretty">
                  Kéo thả ảnh hoặc nhấn Ctrl+V để tự điền
                </span>

                <button
                  type="button"
                  onClick={openFilePicker}
                  disabled={isSubmitting || isUploading}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shadow-2xs"
                >
                  {isUploading ? (
                    <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
                  ) : (
                    <VsIcon name="upload_file" className="text-sm text-blue-600" />
                  )}
                  <span>{isUploading ? "Đang đọc ảnh..." : "Tải ảnh giấy tờ"}</span>
                </button>

                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp"
                  disabled={isSubmitting || isUploading}
                  onChange={handleFileChange}
                  className="sr-only"
                  tabIndex={-1}
                  aria-hidden="true"
                />

                <button
                  type="button"
                  onClick={() => {
                    setDeviceSetupTab("scanner");
                    setDeviceSetupOpen(true);
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer shadow-2xs whitespace-nowrap"
                  title="Thiết lập kết nối máy quét hoặc xem hướng dẫn ứng dụng điện thoại"
                >
                  <VsIcon name="settings_input_component" className="text-sm text-blue-600" />
                  <span className="whitespace-nowrap">Thiết lập thiết bị</span>
                </button>
              </div>
            </div>

            {isUploading && uploadProgress ? (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800"
              >
                <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
                <span>{uploadProgress}</span>
              </div>
            ) : null}

            {uploadError ? (
              <div
                role="alert"
                aria-live="assertive"
                className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-800"
              >
                <span className="text-pretty">{uploadError}</span>
                <button
                  type="button"
                  onClick={clearUploadError}
                  aria-label="Đóng thông báo lỗi tải ảnh"
                  className="shrink-0 rounded-md px-1.5 py-0.5 text-xs font-bold text-red-700 hover:bg-red-100 cursor-pointer whitespace-nowrap"
                >
                  Đóng
                </button>
              </div>
            ) : null}
          </section>

          {/* GUEST LIST TABLE FOR ACTIVE ROOM */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 text-balance">
                Danh sách khách Phòng {activeRoom.roomNumber} ({activeRoom.guests.length} khách)
              </h3>
              <button
                type="button"
                onClick={handleAddGuest}
                className="inline-flex items-center gap-1 rounded-lg border border-blue-600 bg-white px-3 py-1 text-xs font-bold text-blue-700 hover:bg-blue-50 transition cursor-pointer min-h-[36px] whitespace-nowrap"
              >
                <VsIcon name="person_add" className="text-sm" />
                <span>+ Thêm khách ở cùng</span>
              </button>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-2xs">
              <table className="w-full min-w-[760px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wider text-slate-500">
                    <th scope="col" className="w-10 px-3 py-2 text-center">#</th>
                    <th scope="col" className="px-3 py-2 min-w-[160px]">Họ và tên *</th>
                    <th scope="col" className="px-3 py-2 min-w-[140px]">Số CCCD / Hộ chiếu</th>
                    <th scope="col" className="px-3 py-2 min-w-[130px]">Quốc tịch</th>
                    <th scope="col" className="px-3 py-2 min-w-[140px]">Quê quán / Địa chỉ</th>
                    <th scope="col" className="px-3 py-2 min-w-[130px]">Ngày sinh</th>
                    <th scope="col" className="px-3 py-2 min-w-[90px]">Giới tính</th>
                    <th scope="col" className="w-12 px-3 py-2 text-center">Xóa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {activeRoom.guests.map((guest, gIdx) => {
                    const isPrimary = gIdx === 0;
                    const rowKey = `${activeRoomIndex}:${gIdx}`;
                    const cellErrors = scanBcaErrors[rowKey];
                    const isJustFilled = highlightedGuestKeys.has(rowKey);
                    const errorInputClass =
                      "border-red-500 bg-red-50 text-red-900 focus:border-red-600 focus:ring-red-200";

                    return (
                      <tr
                        key={gIdx}
                        className={`transition-colors duration-300 ${
                          isJustFilled
                            ? "bg-emerald-50/90"
                            : activeRoom.activeGuestIndex === gIdx
                              ? "bg-blue-50/30"
                              : "hover:bg-slate-50/60"
                        }`}
                      >
                        <td className="px-3 py-2 pt-4 text-center align-top text-xs font-bold text-slate-500">
                          {gIdx + 1}
                        </td>
                        <td className="px-3 py-2 align-top">
                          <input
                            type="text"
                            required={isPrimary}
                            aria-invalid={Boolean(cellErrors?.nameError)}
                            value={guest.fullName}
                            placeholder={isPrimary ? "Họ và tên khách chính *" : "Họ và tên khách"}
                            onChange={(e) =>
                              handleGuestFieldChange(gIdx, "fullName", e.target.value)
                            }
                            className={`${cellInputClass} ${
                              cellErrors?.nameError ? errorInputClass : ""
                            }`}
                          />
                          {cellErrors?.nameError ? (
                            <p role="alert" className="mt-1 text-xs font-medium text-red-700 text-pretty">
                              {cellErrors.nameError}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-3 py-2 align-top">
                          <input
                            type="text"
                            aria-invalid={Boolean(cellErrors?.idError)}
                            value={guest.identityNumber || ""}
                            placeholder="Số CCCD / Hộ chiếu"
                            onChange={(e) =>
                              handleGuestFieldChange(gIdx, "identityNumber", e.target.value)
                            }
                            className={`${cellInputClass} ${
                              cellErrors?.idError ? errorInputClass : ""
                            }`}
                          />
                          {cellErrors?.idError ? (
                            <p role="alert" className="mt-1 text-xs font-medium text-red-700 text-pretty">
                              {cellErrors.idError}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-3 py-2 align-top">
                          <select
                            value={matchBcaNationalityCode(
                              guest.nationality || "Việt Nam",
                              nationalities,
                            )}
                            onChange={(e) =>
                              handleGuestFieldChange(gIdx, "nationality", e.target.value)
                            }
                            className={cellSelectClass}
                          >
                            <option value="">
                              {nationalitiesQuery.isPending
                                ? "Đang tải..."
                                : "Chọn quốc tịch"}
                            </option>
                            {nationalities.map((item) => (
                              <option key={item.code} value={item.code}>
                                {item.nameVi}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-3 py-2 align-top">
                          <input
                            type="text"
                            value={guest.residencePlace || ""}
                            placeholder="Quê quán / Địa chỉ"
                            onChange={(e) =>
                              handleGuestFieldChange(gIdx, "residencePlace", e.target.value)
                            }
                            className={cellInputClass}
                          />
                        </td>
                        <td className="px-3 py-2 align-top">
                          <VnDateInput
                            value={guest.dateOfBirth || ""}
                            ariaInvalid={Boolean(cellErrors?.dobError)}
                            allowYearOnly={
                              matchBcaNationalityCode(guest.nationality || "Việt Nam", nationalities) !== "VNM"
                            }
                            onChange={(val) =>
                              handleGuestFieldChange(gIdx, "dateOfBirth", val)
                            }
                            className={`${cellInputClass} ${
                              cellErrors?.dobError ? errorInputClass : ""
                            }`}
                          />
                          {cellErrors?.dobError ? (
                            <p role="alert" className="mt-1 text-xs font-medium text-red-700 text-pretty">
                              {cellErrors.dobError}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-3 py-2 align-top">
                          <select
                            value={guest.gender || "Nam"}
                            onChange={(e) =>
                              handleGuestFieldChange(gIdx, "gender", e.target.value)
                            }
                            className={cellSelectClass}
                          >
                            <option value="Nam">Nam</option>
                            <option value="Nữ">Nữ</option>
                            <option value="Khác">Khác</option>
                          </select>
                        </td>
                        <td className="px-3 py-2 pt-4 text-center align-top">
                          {isPrimary ? (
                            <span className="text-xs font-semibold text-slate-400 whitespace-nowrap">
                              Chính
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleRemoveGuest(gIdx)}
                              aria-label={`Xóa khách ${gIdx + 1}`}
                              className="rounded-lg p-1 text-blue-700 hover:bg-rose-50 hover:text-rose-700 transition cursor-pointer"
                            >
                              <VsIcon name="delete" className="text-base" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </main>

        {/* PROGRESS BAR IF SUBMITTING */}
        {isSubmitting && submitProgress && (
          <div className="border-t border-blue-200 bg-blue-50 px-6 py-2">
            <div className="flex items-center justify-between text-xs font-bold text-blue-900 mb-1">
              <span>Đang nhận phòng & lưu hồ sơ khách lưu trú...</span>
              <span>
                {submitProgress.current} / {submitProgress.total} phòng
              </span>
            </div>
            <div className="w-full bg-blue-200 h-2 rounded-full overflow-hidden">
              <div
                className="bg-blue-600 h-full transition-all duration-200"
                style={{
                  width: `${Math.round((submitProgress.current / submitProgress.total) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* FOOTER */}
        <footer className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-200 bg-white px-6 py-3">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-700">
            <span>
              Tổng cộng: <strong>{roomsState.length} phòng</strong> · <strong>{totalGuests} khách</strong>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSafeClose}
              disabled={isSubmitting}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer disabled:opacity-50 min-h-[44px]"
            >
              Hủy bỏ
            </button>

            {activeRoomIndex > 0 && (
              <button
                type="button"
                onClick={() => setActiveRoomIndex((curr) => curr - 1)}
                disabled={isSubmitting}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer min-h-[44px]"
              >
                ← Phòng trước
              </button>
            )}

            {activeRoomIndex < roomsState.length - 1 && (
              <button
                type="button"
                onClick={() => setActiveRoomIndex((curr) => curr + 1)}
                disabled={isSubmitting}
                className="rounded-xl border border-blue-300 bg-blue-50 px-4 py-2 text-xs sm:text-sm font-bold text-blue-700 hover:bg-blue-100 transition cursor-pointer min-h-[44px]"
              >
                Tiếp tục phòng {roomsState[activeRoomIndex + 1]?.roomNumber} →
              </button>
            )}

            <button
              type="button"
              onClick={handleSubmitGroupCheckIn}
              disabled={isSubmitting || isRefreshing || isSwappingRoom || isMarkingReady || roomsState.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-5 py-2 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-blue-800 transition cursor-pointer disabled:opacity-50 min-h-[44px]"
            >
              <VsIcon name="login" className="text-base" />
              <span>
                {isSubmitting
                  ? "Đang xử lý..."
                  : roomsState.length === 1
                    ? `Hoàn tất nhận phòng ${roomsState[0]?.roomNumber}`
                    : `Nhận ${roomsState.length} phòng${completedIds.size > 0 ? " còn lại" : " trong đoàn"}`}
              </span>
            </button>
          </div>
        </footer>
      </div>

      {/* QUICK ROOM SWAP MODAL */}
      {reassigningItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="swap-room-title"
          className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
        >
          <div className="relative w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl border border-slate-200">
            <h3 id="swap-room-title" className="text-base font-bold text-slate-900 text-balance">
              Đổi phòng cho khách {reassigningItem.guestDisplayName}
            </h3>
            <p className="mt-1 text-xs text-slate-500 text-pretty">
              Mã đặt phòng: <span className="font-semibold text-slate-700">{reassigningItem.reservationCode}</span> · Phòng hiện tại:{" "}
              <span className="font-semibold text-slate-700">{reassigningItem.roomNumber || "Chưa gán"}</span>
              {targetRoomTypeLabel ? (
                <> · Hạng phòng: <span className="font-semibold text-blue-700">{targetRoomTypeLabel}</span></>
              ) : null}
            </p>

            <div className="mt-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label htmlFor="swap-target-room" className="block text-xs font-bold text-slate-700">
                  {allowDifferentRoomType
                    ? "Chọn phòng khả dụng (Bao gồm ngoại lệ khác loại)"
                    : `Chọn phòng khả dụng cùng loại${targetRoomTypeLabel ? ` (${targetRoomTypeLabel})` : ""}`}
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-xs font-bold text-purple-700 hover:text-purple-900 select-none">
                  <input
                    type="checkbox"
                    checked={allowDifferentRoomType}
                    onChange={(e) => {
                      setAllowDifferentRoomType(e.target.checked);
                      if (!e.target.checked && isExceptionSwap) {
                        setTargetSwapRoomId("");
                      }
                    }}
                    className="h-4 w-4 rounded border-slate-300 text-purple-600 focus:ring-purple-500 cursor-pointer"
                  />
                  <span>Chọn loại phòng khác (Ngoại lệ)</span>
                </label>
              </div>

              <select
                id="swap-target-room"
                value={targetSwapRoomId}
                onChange={(e) => setTargetSwapRoomId(e.target.value)}
                className={cellSelectClass}
              >
                <option value="">-- Vui lòng chọn phòng trống --</option>
                {sameTypeAvailableRooms.length > 0 && (
                  <optgroup label={`Cùng loại phòng (${targetRoomTypeLabel || "Tiêu chuẩn"}) · ${sameTypeAvailableRooms.length} phòng`}>
                    {sameTypeAvailableRooms.map((room) => (
                      <option key={room.id} value={room.id}>
                        Phòng {room.roomNumber} ({room.type || room.roomTypeName || targetRoomTypeLabel || "Tiêu chuẩn"}) · Tầng {room.floor || "-"}
                      </option>
                    ))}
                  </optgroup>
                )}
                {allowDifferentRoomType && differentTypeAvailableRooms.length > 0 && (
                  <optgroup label={`Loại phòng khác (Ngoại lệ) · ${differentTypeAvailableRooms.length} phòng`}>
                    {differentTypeAvailableRooms.map((room) => (
                      <option key={room.id} value={room.id}>
                        Phòng {room.roomNumber} ({room.type || room.roomTypeName || "Khác loại"}) · Tầng {room.floor || "-"} [Ngoại lệ]
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>

              {sameTypeAvailableRooms.length === 0 && !allowDifferentRoomType && (
                <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-3 text-xs text-amber-900 space-y-1.5">
                  <p className="font-semibold text-pretty">
                    {targetRoomTypeLabel
                      ? `Hiện không có phòng trống nào cùng loại (${targetRoomTypeLabel}) sẵn sàng để đổi.`
                      : "Hiện không có phòng trống nào cùng loại sẵn sàng để đổi."}
                  </p>
                  {differentTypeAvailableRooms.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setAllowDifferentRoomType(true)}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-purple-700 hover:text-purple-900 underline cursor-pointer"
                    >
                      <VsIcon name="tune" className="text-sm" />
                      <span>Bật ngoại lệ để chọn loại phòng khác ({differentTypeAvailableRooms.length} phòng khả dụng)</span>
                    </button>
                  )}
                </div>
              )}

              {isExceptionSwap && chosenSwapRoom && (
                <div className="rounded-xl border border-purple-300 bg-purple-50/90 p-3 text-xs text-purple-950 flex items-start gap-2.5 animate-in fade-in">
                  <VsIcon name="info" className="text-base text-purple-700 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-bold text-balance">
                      Ngoại lệ chọn khác loại phòng: {targetRoomTypeLabel || "Gốc"} ➔ {chosenSwapRoom.type || chosenSwapRoom.roomTypeName || "Khác loại"}
                    </p>
                    <p className="text-purple-800 text-pretty">
                      Phòng {chosenSwapRoom.roomNumber} thuộc loại phòng khác với đặt trước ban đầu của khách đoàn.
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setReassigningItem(null);
                  setAllowDifferentRoomType(false);
                  setTargetSwapRoomId("");
                }}
                disabled={isSwappingRoom}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer min-h-[44px]"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={handleConfirmRoomSwap}
                disabled={isSwappingRoom || !targetSwapRoomId}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2 text-xs sm:text-sm font-bold text-white shadow-xs hover:bg-blue-700 transition cursor-pointer disabled:opacity-50 min-h-[44px]"
              >
                {isSwappingRoom && <VsIcon name="progress_activity" className="animate-spin text-base" />}
                <span>{isExceptionSwap ? "Xác nhận đổi ngoại lệ" : "Xác nhận đổi phòng"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* In-place Checkout & Settle Folio Modal */}
      {settlementTarget && (
        <RoomCheckoutSettlementModal
          isOpen={Boolean(settlementTarget)}
          onClose={() => setSettlementTarget(null)}
          hotelId={hotelId}
          room={settlementTarget.room}
          stay={settlementTarget.stay}
          onCheckoutSuccess={async () => {
            setSettlementTarget(null);
            await invalidateHotelRealtimeQueries(queryClient, hotelId);
            await allRoomsQuery.refetch();
            await availableRoomsQuery.refetch();
            if (activeRoom?.reservationId) {
              setFailedRoomMap((prev) => {
                const next = { ...prev };
                delete next[activeRoom.reservationId];
                return next;
              });
            }
          }}
        />
      )}

      {/* ADD ROOM TO GROUP MODAL */}
      {isAddRoomModalOpen && renderAddRoomModal()}

      {deviceSetupOpen ? (
        <DeviceConnectionModal
          isOpen={deviceSetupOpen}
          onClose={() => setDeviceSetupOpen(false)}
          hotelId={hotelId}
          defaultTab={deviceSetupTab}
        />
      ) : null}
    </div>
  );
}
