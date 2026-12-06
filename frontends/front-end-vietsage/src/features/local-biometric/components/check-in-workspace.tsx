"use client";

import { useQuery } from "@tanstack/react-query";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { showConfirmDialog, showErrorAlert, SwalVietSage } from "@/libs/swal";
import { parseHotelDatetimeToIso, toVietnamDatetimeLocal } from "@/libs/vietnam-temporal";
import { filterExtraOccupants } from "@/features/hotel-ops/utils/hotel-ops-display";
import { kbttResource } from "@/features/kbtt/resources/kbtt-resource";
import { FRONTDESK_HN2N_CCCD_SCANNER, hasHotelFeature } from "@/features/hotel-features/hotel-features";
import { intakeGuestV2Schema } from "../intake/intake-contract";
import { checkInBirthDateError, normalizeCheckInBirthDate, toIsoDate } from "../utils/check-in-validation";
import { matchBcaNationalityCode } from "../utils/identity-document-ocr";
import {
  resolveScannedIdentityForInsert,
  shouldValidateAsCccd,
  validateCccdNumber,
  validateVietnameseFullName,
} from "../utils/cccd-validator";
import type {
  CheckInWorkspaceProps,
  CheckInStayFields,
} from "../types/check-in-workspace";
import { CccdCheckInPanel, type CccdCheckInCapture } from "./cccd-check-in-panel";
import { MobileCccdScan } from "./mobile-cccd-scan";
import { DesktopDocumentOcrUpload } from "./desktop-document-ocr-upload";
import { DeviceConnectionModal } from "./device-connection-modal";

export { toIsoDate } from "../utils/check-in-validation";

const cellInputClass =
  "h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm sm:text-base font-semibold text-slate-900 shadow-2xs outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-100 placeholder:text-slate-400 placeholder:font-normal placeholder:text-xs sm:placeholder:text-sm";
const cellSelectClass =
  "h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm sm:text-base font-semibold text-slate-900 shadow-2xs outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-100";

export function formatVnDateInput(raw: string, prev: string = ""): string {
  if (!raw) return "";

  // 1. Single character backspace over trailing slash (e.g. prev was "22/" and raw is "22")
  // Automatically remove preceding digit so user never gets trapped in slash re-addition
  if (prev.length - raw.length === 1 && prev.endsWith("/") && raw === prev.slice(0, -1)) {
    return raw.slice(0, -1);
  }

  // 2. If user pasted or typed ISO date (YYYY-MM-DD)
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw.trim());
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${d.padStart(2, "0")}/${m.padStart(2, "0")}/${y}`;
  }

  // 3. Normalize separators (. or - to /)
  const normalized = raw.replace(/[.\-]/g, "/");

  // 4. Structured slash handling: preserve day/month/year segments independently without digit-shifting
  if (normalized.includes("/")) {
    const parts = normalized.split("/");
    let [d = "", m = "", y = ""] = parts;

    // Keep only digits in each part
    d = d.replace(/\D/g, "");
    m = m.replace(/\D/g, "");
    y = y.replace(/\D/g, "").slice(0, 4);

    // If user explicitly typed a trailing slash after a 1-digit day (e.g. '5/' -> '05/')
    if (parts.length === 2 && d.length === 1 && normalized === d + "/") {
      d = "0" + d;
    }
    // If user explicitly typed a trailing slash after a 1-digit month (e.g. '20/5/' -> '20/05/')
    if (parts.length === 3 && m.length === 1 && normalized === d + "/" + m + "/") {
      m = "0" + m;
    }

    // Limit day and month to 2 digits without shifting across boundaries
    if (d.length > 2) d = d.slice(0, 2);
    if (m.length > 2) m = m.slice(0, 2);

    // Auto-append slash after 2-digit month ONLY if user was typing forward at the end
    if (parts.length === 2 && m.length === 2 && normalized === d + "/" + m) {
      return `${d}/${m}/`;
    }

    if (parts.length === 1) return d;
    if (parts.length === 2) return `${d}/${m}`;
    return `${d}/${m}/${y}`;
  }

  // 5. No slashes yet: user typing raw digits from scratch
  const digits = normalized.replace(/\D/g, "").slice(0, 8);
  if (!digits) return "";

  // Single digit: if >= 4 (cannot be first digit of a 31-day month day), auto-prefix 0
  if (digits.length === 1) {
    const d1 = Number(digits);
    if (d1 >= 4) return `0${digits}/`;
    return digits;
  }

  // Exactly 2 digits: auto-append slash for day
  if (digits.length === 2) {
    return `${digits}/`;
  }

  // 3 digits: check if 3rd digit is month first digit
  if (digits.length === 3) {
    const day = digits.slice(0, 2);
    const m1 = Number(digits[2]);
    // Month cannot start with 2..9 (max 12), so auto-prefix 0 for month
    if (m1 >= 2) return `${day}/0${m1}/`;
    return `${day}/${digits[2]}`;
  }

  // 4 digits: day + month -> auto-append slash
  if (digits.length === 4) {
    const day = digits.slice(0, 2);
    const month = digits.slice(2, 4);
    return `${day}/${month}/`;
  }

  // 5 to 8 digits (day + month + year)
  const day = digits.slice(0, 2);
  const month = digits.slice(2, 4);
  const year = digits.slice(4, 8);
  return `${day}/${month}/${year}`;
}

export function toDisplayVnDate(str?: string): string {
  if (!str) return "";
  const t = str.trim();
  if (!t) return "";
  const iso = toIsoDate(t);
  if (iso) {
    const [y, m, d] = iso.split("-");
    return `${d}/${m}/${y}`;
  }
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(t)) return t;
  return t;
}

function VnDateInput({
  id,
  value,
  onChange,
  className,
  placeholder = "ngày/tháng/năm",
  required,
  error,
  allowYearOnly = false,
}: {
  id?: string;
  value: string;
  onChange: (val: string) => void;
  className?: string;
  placeholder?: string;
  required?: boolean;
  error?: string;
  allowYearOnly?: boolean;
}) {
  const [textVal, setTextVal] = useState(() => toDisplayVnDate(value));
  const dateInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Browser input text mirrors controlled OCR/manual updates after render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTextVal(toDisplayVnDate(value));
  }, [value]);

  const handleTextChange = (raw: string) => {
    const formatted = allowYearOnly && /^\d{0,4}$/.test(raw.trim())
      ? raw.trim()
      : formatVnDateInput(raw, textVal);
    setTextVal(formatted);

    const iso = allowYearOnly ? normalizeCheckInBirthDate(formatted) : toIsoDate(formatted);
    if (iso) {
      onChange(iso);
    } else if (!formatted.trim()) {
      onChange("");
    } else {
      onChange(formatted);
    }
  };

  const handleBlur = () => {
    const normalized = allowYearOnly ? normalizeCheckInBirthDate(textVal) : toIsoDate(textVal);
    if (normalized) {
      setTextVal(toDisplayVnDate(normalized));
      onChange(normalized);
    } else if (!textVal.trim()) {
      setTextVal("");
      onChange("");
    }
  };

  const handleNativePickerChange = (isoVal: string) => {
    if (isoVal) {
      const iso = toIsoDate(isoVal) || isoVal;
      onChange(iso);
      setTextVal(toDisplayVnDate(iso));
    }
  };

  const openPicker = () => {
    if (dateInputRef.current) {
      if (typeof dateInputRef.current.showPicker === "function") {
        dateInputRef.current.showPicker();
      } else {
        dateInputRef.current.focus();
      }
    }
  };

  const isoForNative = toIsoDate(value);

  return (
    <div className="relative flex items-center w-full">
      <input
        id={id}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        type="text"
        inputMode="numeric"
        required={required}
        value={textVal}
        onChange={(e) => handleTextChange(e.target.value)}
        onBlur={handleBlur}
        placeholder={placeholder}
        className={`${className || ""} pr-8`}
        maxLength={10}
      />
      <input
        ref={dateInputRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        value={isoForNative}
        onChange={(e) => handleNativePickerChange(e.target.value)}
        className="sr-only absolute pointer-events-none"
      />
      <button
        type="button"
        tabIndex={-1}
        onClick={openPicker}
        title="Chọn ngày trên lịch"
        className="absolute right-2 text-slate-400 hover:text-blue-600 transition-colors p-0.5"
      >
        <svg
          className="w-4 h-4"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      </button>
    </div>
  );
}

export function CheckInWorkspace(props: CheckInWorkspaceProps) {
  const {
    open,
    mode = "check-in",
    hotelId,
    room,
    canManageStays,
    enabledFeatures,
    initialStayFields,
    submitState,
    submitError,
    onSubmit,
    onClose,
  } = props;
  const isScannerEnabled = hasHotelFeature(enabledFeatures, FRONTDESK_HN2N_CCCD_SCANNER);
  const kbtt = useMemo(() => kbttResource.bind({ hotelId }), [hotelId]);
  const nationalitiesQuery = useQuery({
    ...kbtt.queries.catalog.options({ kind: "NATIONALITY" }),
    enabled: open,
  });
  const nationalities = nationalitiesQuery.data ?? [];
  const [fields, setFields] = useState<CheckInStayFields>({
    guestDisplayName: (initialStayFields?.guestDisplayName || "").trim().replace(/\s+/g, " ").toLocaleUpperCase("vi"),
    guestPhone: initialStayFields?.guestPhone || "",
    plannedCheckOutAt: initialStayFields?.plannedCheckOutAt || "",
    guestIdentityNumber: initialStayFields?.guestIdentityNumber || "",
    guestDateOfBirth: initialStayFields?.guestDateOfBirth || "",
    guestGender: initialStayFields?.guestGender || "Nam",
    guestNationality: initialStayFields?.guestNationality || "Việt Nam",
    guestResidencePlace: initialStayFields?.guestResidencePlace || "",
  });
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [capturesByGuest, setCapturesByGuest] = useState<
    Record<number, CccdCheckInCapture>
  >({});
  const [occupants, setOccupants] = useState<
    Array<{
      fullName: string;
      phone?: string;
      identityNumber?: string;
      dateOfBirth?: string;
      gender?: string;
      nationality?: string;
      residencePlace?: string;
    }>
  >([]);
  const [activeGuestIndex, setActiveGuestIndex] = useState<number>(0);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedOccupants, setSelectedOccupants] = useState<Set<number>>(
    new Set(),
  );
  const [intakeMethod, setIntakeMethod] = useState<
    "upload" | "mobile" | "scanner"
  >(isScannerEnabled ? "scanner" : "mobile");
  const [deviceSetupOpen, setDeviceSetupOpen] = useState(false);
  const [deviceSetupTab, setDeviceSetupTab] = useState<"scanner" | "mobile">("scanner");
  const headingRef = useRef<HTMLHeadingElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const [checkoutDate, checkoutTime] = useMemo(() => {
    if (!fields.plannedCheckOutAt) return ["", "12:00"];
    const vnLocal = toVietnamDatetimeLocal(fields.plannedCheckOutAt);
    if (vnLocal && vnLocal.includes("T")) {
      const [d, t] = vnLocal.split("T");
      return [d, t ? t.slice(0, 5) : "12:00"];
    }
    if (fields.plannedCheckOutAt.includes("T")) {
      const [d, t] = fields.plannedCheckOutAt.split("T");
      return [d, t ? t.slice(0, 5) : "12:00"];
    }
    return [fields.plannedCheckOutAt.slice(0, 10), "12:00"];
  }, [fields.plannedCheckOutAt]);

  const handleAddOccupant = useCallback(() => {
    setOccupants((prev) => [
      ...prev,
      {
        fullName: "",
        phone: "",
        identityNumber: "",
        nationality: "Việt Nam",
        gender: "Nam",
      },
    ]);
  }, []);

  const handleRemoveOccupant = useCallback((index: number) => {
    setOccupants((prev) => prev.filter((_, i) => i !== index));
    setSelectedOccupants((prev) => {
      const next = new Set<number>();
      prev.forEach((i) => {
        if (i < index) next.add(i);
        else if (i > index) next.add(i - 1);
      });
      return next;
    });
    setActiveGuestIndex((curr) =>
      curr > index + 1 ? curr - 1 : curr === index + 1 ? 0 : curr,
    );
  }, []);

  const handleOccupantChange = useCallback(
    (
      index: number,
      key:
        | "fullName"
        | "phone"
        | "identityNumber"
        | "dateOfBirth"
        | "gender"
        | "nationality"
        | "residencePlace",
      value: string,
    ) => {
      setOccupants((prev) => {
        const next = [...prev];
        next[index] = { ...next[index], [key]: value };
        return next;
      });
    },
    [],
  );

  const hasAnyCapture = Object.keys(capturesByGuest).length > 0;

  const handleClose = useCallback(async () => {
    const hasNonEmptyOccupant = occupants.some((occ) =>
      Boolean(
        occ.fullName?.trim() ||
        occ.identityNumber?.trim() ||
        occ.phone?.trim() ||
        occ.dateOfBirth?.trim() ||
        (occ.gender && occ.gender !== "Nam") ||
        (occ.nationality && occ.nationality !== "Việt Nam") ||
        occ.residencePlace?.trim(),
      ),
    );
    const isNewCheckIn = !initialStayFields?.guestDisplayName && !initialStayFields?.guestIdentityNumber;
    const dirty = Boolean(
      hasAnyCapture ||
      fields.guestDisplayName !== (initialStayFields?.guestDisplayName || "") ||
      fields.guestPhone !== (initialStayFields?.guestPhone || "") ||
      fields.plannedCheckOutAt !==
        (initialStayFields?.plannedCheckOutAt || "") ||
      fields.guestIdentityNumber !==
        (initialStayFields?.guestIdentityNumber || "") ||
      fields.guestDateOfBirth !== (initialStayFields?.guestDateOfBirth || "") ||
      (isNewCheckIn
        ? (fields.guestGender !== "Nam" && fields.guestGender !== (initialStayFields?.guestGender || ""))
        : fields.guestGender !== (initialStayFields?.guestGender || "")) ||
      (isNewCheckIn
        ? (fields.guestNationality !== "Việt Nam" && fields.guestNationality !== (initialStayFields?.guestNationality || ""))
        : fields.guestNationality !== (initialStayFields?.guestNationality || "")) ||
      fields.guestResidencePlace !==
        (initialStayFields?.guestResidencePlace || "") ||
      hasNonEmptyOccupant,
    );
    if (dirty) {
      const confirmed = await showConfirmDialog({
        icon: "warning",
        title: "Xác nhận hủy check-in?",
        text: "Hủy check-in và bỏ thông tin đang nhập?",
        confirmText: "Đồng ý hủy",
        cancelText: "Hủy bỏ",
        reverseButtons: false,
      });
      if (!confirmed.isConfirmed) return;
    }
    onClose();
  }, [hasAnyCapture, fields, initialStayFields, occupants, onClose]);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => headingRef.current?.focus(), 50);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        handleClose();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [handleClose, open]);

  const isSameIdentity = (
    capture: CccdCheckInCapture,
    idNumber?: string,
    name?: string,
    dob?: string,
  ): boolean => {
    const capId = capture.guestIdentityNumber?.trim().toLowerCase();
    const tgtId = idNumber?.trim().toLowerCase();
    if (capId && tgtId && capId === tgtId) return true;

    const capName = capture.guestDisplayName?.trim().toLowerCase();
    const tgtName = name?.trim().toLowerCase();
    if (capName && tgtName && capName === tgtName) {
      if (capture.guestDateOfBirth && dob) {
        return capture.guestDateOfBirth === dob;
      }
      return true;
    }
    return false;
  };

  const handleCapture = useCallback(
    (rawCapture: CccdCheckInCapture | null) => {
      if (!rawCapture) return;
      const normalizedCaptureName = rawCapture.guestDisplayName
        ?.trim()
        .replace(/\s+/g, " ")
        .toLocaleUpperCase("vi");
      const nextCapture: CccdCheckInCapture = normalizedCaptureName
        ? { ...rawCapture, guestDisplayName: normalizedCaptureName }
        : rawCapture;

      // Check if duplicate of primary guest
      const matchesPrimary = isSameIdentity(
        nextCapture,
        fields.guestIdentityNumber,
        fields.guestDisplayName,
        fields.guestDateOfBirth,
      );

      // Check if duplicate of an existing occupant
      const matchOccIdx = occupants.findIndex((occ) =>
        isSameIdentity(
          nextCapture,
          occ.identityNumber,
          occ.fullName,
          occ.dateOfBirth,
        ),
      );

      let targetSlot = activeGuestIndex;
      const isPrimaryEmpty =
        !fields.guestDisplayName?.trim() && !fields.guestIdentityNumber?.trim();

      if (matchesPrimary) {
        targetSlot = 0;
      } else if (matchOccIdx !== -1) {
        targetSlot = matchOccIdx + 1;
      } else if (isPrimaryEmpty) {
        targetSlot = 0;
      } else {
        // Primary has data and capture is new ("không trùng"): auto add to new or empty occupant
        const blankOccIdx = occupants.findIndex(
          (occ) => !occ.fullName?.trim() && !occ.identityNumber?.trim(),
        );
        if (blankOccIdx !== -1) {
          targetSlot = blankOccIdx + 1;
        } else {
          // Auto-add new occupant
          targetSlot = 1 + occupants.length;
        }
      }

      setCapturesByGuest((prev) => ({ ...prev, [targetSlot]: nextCapture }));

      const { identityNumberToInsert, cccdError } =
        resolveScannedIdentityForInsert(nextCapture);
      const idFieldKey = targetSlot === 0 ? "ciw-id" : `occ-id-${targetSlot}`;
      setValidationErrors((prev) => {
        const next = { ...prev };
        if (cccdError) {
          next[idFieldKey] = cccdError;
        } else {
          delete next[idFieldKey];
        }
        return next;
      });

      if (targetSlot === 0) {
        setFields((current) => ({
          ...current,
          guestDisplayName:
            nextCapture.guestDisplayName?.trim() || current.guestDisplayName,
          guestIdentityNumber:
            identityNumberToInsert || current.guestIdentityNumber,
          guestDateOfBirth:
            nextCapture.guestDateOfBirth?.trim() || current.guestDateOfBirth,
          guestGender: nextCapture.guestGender?.trim() || current.guestGender,
          guestNationality:
            nextCapture.guestNationality?.trim() || current.guestNationality,
          guestResidencePlace:
            nextCapture.guestResidencePlace?.trim() ||
            current.guestResidencePlace,
        }));
      } else {
        const occupantIdx = targetSlot - 1;
        setOccupants((prev) => {
          const next = [...prev];
          while (next.length <= occupantIdx) {
            next.push({ fullName: "", phone: "", identityNumber: "" });
          }
          const existing = next[occupantIdx] || {
            fullName: "",
            phone: "",
            identityNumber: "",
          };
          next[occupantIdx] = {
            ...existing,
            fullName: nextCapture.guestDisplayName?.trim() || existing.fullName,
            identityNumber: identityNumberToInsert || existing.identityNumber,
            dateOfBirth:
              nextCapture.guestDateOfBirth?.trim() || existing.dateOfBirth,
            gender: nextCapture.guestGender?.trim() || existing.gender,
            nationality:
              nextCapture.guestNationality?.trim() || existing.nationality,
            residencePlace:
              nextCapture.guestResidencePlace?.trim() ||
              existing.residencePlace,
          };
          return next;
        });
      }

      setActiveGuestIndex(targetSlot);
    },
    [activeGuestIndex, fields, occupants],
  );

  const handleDocumentCaptures = useCallback(
    (rawCaptures: CccdCheckInCapture[]) => {
      if (!rawCaptures.length) return;
      const captures = rawCaptures.map((cap) => {
        const normalizedName = cap.guestDisplayName
          ?.trim()
          .replace(/\s+/g, " ")
          .toLocaleUpperCase("vi");
        return normalizedName ? { ...cap, guestDisplayName: normalizedName } : cap;
      });

      const primaryEmpty =
        !fields.guestDisplayName?.trim() && !fields.guestIdentityNumber?.trim();
      let lastTargetIndex = activeGuestIndex;

      // Check if any incoming capture matches the primary guest
      const primaryMatchIdx = captures.findIndex(
        (cap) =>
          !primaryEmpty &&
          isSameIdentity(
            cap,
            fields.guestIdentityNumber,
            fields.guestDisplayName,
            fields.guestDateOfBirth,
          ),
      );

      let primaryCapture: CccdCheckInCapture | null = null;
      let primaryCaptureIndex = -1;

      if (primaryMatchIdx !== -1) {
        primaryCapture = captures[primaryMatchIdx];
        primaryCaptureIndex = primaryMatchIdx;
      } else if (primaryEmpty) {
        // First passport uploaded into empty form belongs to Primary Guest
        primaryCapture = captures[0];
        primaryCaptureIndex = 0;
      }

      if (primaryCapture) {
        const cap = primaryCapture;
        const { identityNumberToInsert, cccdError } =
          resolveScannedIdentityForInsert(cap);
        setValidationErrors((prev) => {
          const next = { ...prev };
          if (cccdError) next["ciw-id"] = cccdError;
          else delete next["ciw-id"];
          return next;
        });
        setFields((current) => ({
          ...current,
          guestDisplayName:
            cap.guestDisplayName?.trim() || current.guestDisplayName,
          guestIdentityNumber:
            identityNumberToInsert || current.guestIdentityNumber,
          guestDateOfBirth:
            cap.guestDateOfBirth?.trim() || current.guestDateOfBirth,
          guestGender: cap.guestGender?.trim() || current.guestGender,
          guestNationality:
            cap.guestNationality?.trim() || current.guestNationality,
          guestResidencePlace:
            cap.guestResidencePlace?.trim() || current.guestResidencePlace,
        }));
        setCapturesByGuest((prev) => ({ ...prev, [0]: cap }));
        lastTargetIndex = 0;
      }

      // Populate occupants only with non-primary captures
      setOccupants((current) => {
        const next = [...current];

        captures.forEach((capture, offset) => {
          // CRITICAL FIX: Never add the primary guest's capture to occupants (prevents duplicate on first upload)
          if (offset === primaryCaptureIndex) {
            return;
          }

          // Also never duplicate primary guest
          if (
            !primaryEmpty &&
            isSameIdentity(
              capture,
              fields.guestIdentityNumber,
              fields.guestDisplayName,
              fields.guestDateOfBirth,
            )
          ) {
            return;
          }

          // Deduplicate against existing occupants
          const occMatchIdx = next.findIndex((occ) =>
            isSameIdentity(
              capture,
              occ.identityNumber,
              occ.fullName,
              occ.dateOfBirth,
            ),
          );

          let occupantIndex: number;
          if (occMatchIdx !== -1) {
            occupantIndex = occMatchIdx;
          } else {
            // Find first empty occupant or auto-append new occupant
            const emptyIdx = next.findIndex(
              (occ) => !occ.fullName?.trim() && !occ.identityNumber?.trim(),
            );
            if (emptyIdx !== -1) {
              occupantIndex = emptyIdx;
            } else {
              occupantIndex = next.length;
            }
          }

          while (next.length <= occupantIndex) {
            next.push({ fullName: "", phone: "", identityNumber: "" });
          }
          const existing = next[occupantIndex];
          const { identityNumberToInsert, cccdError } =
            resolveScannedIdentityForInsert(capture);
          const occIdKey = `occ-id-${occupantIndex + 1}`;
          setValidationErrors((prev) => {
            const nextErrs = { ...prev };
            if (cccdError) nextErrs[occIdKey] = cccdError;
            else delete nextErrs[occIdKey];
            return nextErrs;
          });
          next[occupantIndex] = {
            ...existing,
            fullName: capture.guestDisplayName?.trim() || existing.fullName,
            identityNumber: identityNumberToInsert || existing.identityNumber,
            dateOfBirth:
              capture.guestDateOfBirth?.trim() || existing.dateOfBirth,
            gender: capture.guestGender?.trim() || existing.gender,
            nationality:
              capture.guestNationality?.trim() || existing.nationality,
            residencePlace:
              capture.guestResidencePlace?.trim() || existing.residencePlace,
          };

          const targetSlot = occupantIndex + 1;
          setCapturesByGuest((prev) => ({ ...prev, [targetSlot]: capture }));
          lastTargetIndex = targetSlot;
        });

        return next;
      });

      setActiveGuestIndex(lastTargetIndex);
    },
    [activeGuestIndex, fields],
  );

  const handleToggleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedOccupants(new Set(occupants.map((_, i) => i)));
    } else {
      setSelectedOccupants(new Set());
    }
  };

  const handleToggleSelectOne = (index: number) => {
    setSelectedOccupants((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const handleDeleteSelected = () => {
    if (selectedOccupants.size === 0) return;
    setOccupants((prev) => prev.filter((_, i) => !selectedOccupants.has(i)));
    setSelectedOccupants(new Set());
    setActiveGuestIndex(0);
  };

  if (!open) return null;

  const roomStatusLabels: Record<string, string> = {
    ready: "Phòng sẵn sàng",
    available: "Sẵn sàng đón khách",
    occupied: "Đang có khách",
    overdue: "Quá hạn trả phòng",
    processing: "Chờ dọn buồng",
    maintenance: "Bảo trì",
    blocked: "Đã khóa",
  };
  const roomStatus = roomStatusLabels[String(room.status ?? "").toLowerCase()] ?? "Sẵn sàng đón khách";

  const totalGuests = 1 + occupants.length;
  const query = searchQuery.trim().toLowerCase();
  const showPrimary =
    !query ||
    fields.guestDisplayName.toLowerCase().includes(query) ||
    (fields.guestIdentityNumber || "").toLowerCase().includes(query) ||
    (fields.guestResidencePlace || "").toLowerCase().includes(query);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-0 sm:p-3 md:p-6 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ciw-heading"
    >
      <div
        ref={dialogRef}
        className="flex h-[100dvh] w-full flex-col overflow-hidden bg-slate-50 shadow-2xl md:h-auto md:max-h-[calc(100dvh-48px)] md:w-[calc(100vw-32px)] md:max-w-[1400px] md:rounded-2xl md:border md:border-white/70"
      >
        {/* TOP HEADER: Clean Title + Status Badge (No room duplication!) */}
        <header className="z-10 shrink-0 border-b border-slate-200 bg-white px-4 py-3 sm:px-6 sm:py-3.5">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="hidden sm:grid h-9 w-9 place-items-center rounded-xl bg-blue-50 text-blue-600 border border-blue-100 shrink-0">
                <svg
                  className="h-5 w-5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"
                  />
                </svg>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2
                  id="ciw-heading"
                  ref={headingRef}
                  tabIndex={-1}
                  className="text-xl sm:text-2xl font-black tracking-tight text-slate-950 outline-none"
                >
                  {mode === "draft" ? "Thông tin khách phòng" : "Check-in phòng"} {room.roomNumber}
                  {room.type ? ` · ${room.type}` : ""}
                </h2>
                <span className="rounded-full bg-emerald-50 px-3 py-0.5 text-xs sm:text-sm font-bold text-emerald-800 border border-emerald-200">
                  {roomStatus}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-3">
              {/* Accessible step contract */}
              <ol
                data-ui="check-in-progress"
                aria-label="Tiến trình check-in"
                className="sr-only"
              >
                <li>1. Quét giấy tờ</li>
                <li>2. Kiểm tra</li>
                <li>3. Hoàn tất</li>
              </ol>

              <button
                type="button"
                onClick={handleClose}
                className="grid min-h-[38px] min-w-[38px] place-items-center rounded-xl text-2xl leading-none text-slate-400 transition hover:bg-slate-100 hover:text-slate-800 focus:outline-none"
                aria-label="Đóng"
              >
                <span aria-hidden="true">×</span>
              </button>
            </div>
          </div>
        </header>

        {/* MAIN SCROLLABLE CONTENT */}
        <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3.5 sm:p-4 md:p-5 space-y-3.5">
          {/* SLIM STAY SETTINGS BAR (No duplicate room name!) */}
          <section
            data-ui="room-summary"
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-3 sm:px-4 sm:py-2.5 shadow-2xs"
          >
            {/* Identity & Header */}
            <div className="flex items-center gap-3 shrink-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 ring-1 ring-blue-500/10">
                <svg
                  className="h-4.5 w-4.5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
                  />
                </svg>
              </div>
              <div>
                <span className="text-sm sm:text-base font-bold text-slate-900 block leading-tight">
                  Liên hệ & Hạn trả phòng
                </span>
                <span className="text-xs text-slate-500 hidden md:block">
                  Thông tin liên lạc và thời hạn lưu trú
                </span>
              </div>
            </div>

            {/* Input Pills */}
            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
              {/* SĐT khách */}
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-1.5 transition-all focus-within:border-blue-600 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-100">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white text-slate-400 shadow-2xs">
                  <svg
                    className="h-3.5 w-3.5"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z"
                    />
                  </svg>
                </div>
                <div className="flex flex-col">
                  <label
                    htmlFor="ciw-phone"
                    className="text-xs font-bold uppercase tracking-wider text-slate-500 leading-none"
                  >
                    SĐT khách
                  </label>
                  <input
                    id="ciw-phone"
                    type="tel"
                    inputMode="tel"
                    value={fields.guestPhone}
                    onChange={(event) =>
                      setFields({ ...fields, guestPhone: event.target.value })
                    }
                    placeholder="0901 234 567"
                    className="w-28 sm:w-36 bg-transparent text-sm sm:text-base font-bold text-slate-900 placeholder:text-slate-400 placeholder:font-normal outline-none"
                  />
                </div>
              </div>

              {/* Dự kiến trả phòng */}
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-1.5 transition-all focus-within:border-blue-600 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-100">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white text-slate-400 shadow-2xs">
                  <svg
                    className="h-3.5 w-3.5"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z"
                    />
                  </svg>
                </div>
                <div className="flex flex-col">
                  <label
                    htmlFor="ciw-checkout"
                    className="text-xs font-bold uppercase tracking-wider text-slate-500 leading-none"
                  >
                    Hạn trả phòng <span className="text-red-500">*</span>
                  </label>
                  <div className="w-32 sm:w-36">
                    <VnDateInput
                      id="ciw-checkout"
                      required
                      value={checkoutDate}
                      onChange={(newDateIso) => {
                        if (newDateIso) {
                          const combined = `${newDateIso}T${checkoutTime || "12:00"}`;
                          setFields({
                            ...fields,
                            plannedCheckOutAt: parseHotelDatetimeToIso(combined) || combined,
                          });
                        } else {
                          setFields({ ...fields, plannedCheckOutAt: "" });
                        }
                      }}
                      className="w-full bg-transparent text-sm sm:text-base font-bold text-slate-900 placeholder:text-slate-400 placeholder:font-normal outline-none"
                      placeholder="ngày/tháng/năm"
                    />
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* UNIFIED IDENTITY DOCUMENT INTAKE PANEL */}
          <div className="w-full rounded-2xl border border-slate-200/90 bg-slate-50/70 p-3 space-y-2.5 lg:grid-cols-[minmax(0,3fr)_minmax(340px,2.2fr)] shadow-2xs">
            <span className="sr-only">Dữ liệu giấy tờ chỉ xử lý tạm thời</span>

            {/* Control Bar: Guest Slot Selector (Left) + Mode Switch (Right) */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              {/* Left: Guest Slot Selector */}
              <div className="flex flex-wrap items-center gap-1.5 text-xs sm:text-sm font-bold">
                <span
                  id="identity-heading"
                  className="flex items-center gap-1.5 text-slate-800 font-bold px-1"
                >
                  <span
                    className="h-2 w-2 rounded-full bg-blue-600"
                    aria-hidden="true"
                  />
                  CCCD / hộ chiếu — Vị trí quét:
                </span>
                <button
                  type="button"
                  onClick={() => setActiveGuestIndex(0)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs sm:text-sm font-bold transition-all ${
                    activeGuestIndex === 0
                      ? "bg-blue-600 text-white shadow-xs"
                      : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-100/80"
                  }`}
                  aria-pressed={activeGuestIndex === 0}
                >
                  <span>Khách 1</span>
                  {fields.guestDisplayName ? (
                    <span
                      className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-white text-xs font-black text-emerald-600 shadow-2xs"
                      title="Đã có thông tin"
                    >
                      ✓
                    </span>
                  ) : null}
                </button>
                {occupants.map((occ, idx) => {
                  const slotIdx = idx + 1;
                  const active = activeGuestIndex === slotIdx;
                  const hasInfo = Boolean(
                    occ.fullName?.trim() || occ.identityNumber?.trim(),
                  );
                  return (
                    <button
                      key={slotIdx}
                      type="button"
                      onClick={() => setActiveGuestIndex(slotIdx)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs sm:text-sm font-bold transition-all ${
                        active
                          ? "bg-blue-600 text-white shadow-xs"
                          : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-100/80"
                      }`}
                      aria-pressed={active}
                    >
                      <span>Khách {slotIdx + 1}</span>
                      {hasInfo ? (
                        <span
                          className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-emerald-100 text-xs font-black text-emerald-700"
                          title="Đã có thông tin"
                        >
                          ✓
                        </span>
                      ) : null}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    handleAddOccupant();
                    setActiveGuestIndex(occupants.length + 1);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-dashed border-blue-400 bg-blue-50/80 px-2.5 py-1.5 text-xs sm:text-sm font-bold text-blue-700 hover:bg-blue-100 transition-all"
                >
                  <span className="text-base leading-none">+</span>
                  <span>Thêm khách</span>
                </button>
              </div>

              {/* Right: Segmented Mode Switch */}
              <div className="flex items-center gap-2">
                {/* Segmented Mode Switch */}
                <div className="inline-flex items-center rounded-xl bg-slate-200/80 p-1 text-xs sm:text-sm font-bold shadow-2xs">
                  {isScannerEnabled ? <button
                    type="button"
                    onClick={() => setIntakeMethod("scanner")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition-all ${
                      intakeMethod === "scanner"
                        ? "bg-white text-blue-700 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                    aria-pressed={intakeMethod === "scanner"}
                  >
                    <svg
                      className="h-4 w-4"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z"
                      />
                    </svg>
                    <span>Máy quét CCCD</span>
                  </button> : null}
                  <button
                    type="button"
                    onClick={() => setIntakeMethod("mobile")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition-all ${
                      intakeMethod === "mobile"
                        ? "bg-white text-blue-700 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                    aria-pressed={intakeMethod === "mobile"}
                  >
                    <svg
                      className="h-4 w-4"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                    >
                      <rect
                        x="5"
                        y="2"
                        width="14"
                        height="20"
                        rx="3"
                        strokeWidth={2}
                      />
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M12 18h.01"
                      />
                    </svg>
                    <span>Quét bằng điện thoại</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIntakeMethod("upload")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition-all ${
                      intakeMethod === "upload"
                        ? "bg-white text-blue-700 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                    aria-pressed={intakeMethod === "upload"}
                  >
                    <svg
                      className="h-4 w-4"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"
                      />
                    </svg>
                    <span>Chọn file</span>
                  </button>

                  <div className="h-4 w-[1px] bg-slate-200 mx-1 hidden sm:block" />
                  <button
                    type="button"
                    onClick={() => {
                      setDeviceSetupTab(intakeMethod === "mobile" ? "mobile" : "scanner");
                      setDeviceSetupOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer shadow-2xs"
                    title="Thiết lập kết nối máy quét hoặc điện thoại"
                  >
                    <svg className="h-4 w-4 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
                    </svg>
                    <span className="whitespace-nowrap">Thiết lập thiết bị</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Active intake action banner */}
            <div className="w-full">
              {isScannerEnabled ? <div className={intakeMethod === "scanner" ? "block" : "hidden"}>
                <CccdCheckInPanel
                  hotelId={hotelId}
                  active={open && intakeMethod === "scanner"}
                  onCapture={handleCapture}
                  activeGuestLabel={`Phòng ${room.roomNumber} — Khách ${activeGuestIndex + 1}`}
                  autoRequestScanKey={activeGuestIndex}
                  onOpenDeviceSetup={() => {
                    setDeviceSetupTab("scanner");
                    setDeviceSetupOpen(true);
                  }}
                />
              </div> : null}

              <div className={intakeMethod === "mobile" ? "block" : "hidden"}>
                <section
                  className="min-w-0"
                  aria-label="Điện thoại quét QR CCCD"
                >
                  <MobileCccdScan
                    hotelId={hotelId}
                    onCapture={handleCapture}
                    targetContext={`${room.id}:${activeGuestIndex}`}
                    targetLabel={`Phòng ${room.roomNumber} — Khách ${activeGuestIndex + 1}`}
                    onOpenSetup={() => {
                      setDeviceSetupTab("mobile");
                      setDeviceSetupOpen(true);
                    }}
                  />
                </section>
              </div>

              <div className={intakeMethod === "upload" ? "block" : "hidden"}>
                <DesktopDocumentOcrUpload
                  hotelId={hotelId}
                  onCaptures={handleDocumentCaptures}
                />
              </div>
            </div>
          </div>

          {/* MULTI-GUEST INLINE EDITABLE GRID (No Status Column, Larger Font) */}
          <form
            data-ui="stay-form"
            id="ciw-form"
            onInputCapture={(event) => {
              const id = event.target instanceof HTMLInputElement ? event.target.id : "";
              if (validationErrors[id]) setValidationErrors((current) => {
                const next = { ...current };
                delete next[id];
                return next;
              });
            }}
            onSubmit={async (event) => {
              event.preventDefault();

              const errors: Record<string, string> = {};
              const validateGuest = (
                fullName: string | undefined,
                identity: string | undefined,
                birthDate: string | undefined,
                nationality: string | undefined,
                gender: string | undefined,
                nameId: string,
                id: string,
                dobId: string,
                isActiveGuest: boolean,
              ) => {
                const natCode = matchBcaNationalityCode(nationality || "Việt Nam", nationalities);
                const isForeign = Boolean(natCode && natCode !== "VNM");
                const cleanName = (fullName ?? "").trim().replace(/\s+/g, " ");
                if (cleanName) {
                  if (!isForeign) {
                    const nameCheck = validateVietnameseFullName(cleanName);
                    if (!nameCheck.valid) {
                      errors[nameId] = `${nameCheck.reason} (VD: NGUYỄN VĂN AN)`;
                    }
                  } else if (!/^[\p{L}]+(?:[\s'-]+[\p{L}]+)*$/u.test(cleanName)) {
                    errors[nameId] = "Họ tên khách nước ngoài chỉ gồm chữ cái, khoảng trắng hoặc dấu gạch nối (VD: HAO JIAZHONG).";
                  }
                } else if (isActiveGuest && mode !== "draft") {
                  errors[nameId] = "Họ và tên khách là bắt buộc để check-in và khai báo BCA.";
                }
                const number = identity?.trim().replace(/[\s.-]+/g, "").toUpperCase();
                if (isActiveGuest && mode !== "draft" && !number) {
                  errors[id] = isForeign
                    ? "Khách nước ngoài bắt buộc nhập số hộ chiếu để khai báo BCA (VD: EG3688804)."
                    : "Bắt buộc nhập số CCCD (12 số), CMND (9 số) hoặc hộ chiếu để khai báo BCA.";
                } else if (number && !intakeGuestV2Schema.shape.identityNumber.safeParse(number).success) {
                  errors[id] = "Số giấy tờ chỉ gồm chữ và số, tối đa 32 ký tự.";
                } else if (!isForeign && number && shouldValidateAsCccd(number, nationality)) {
                  const cccdCheck = validateCccdNumber(number, {
                    dateOfBirth: birthDate,
                    gender,
                  });
                  if (!cccdCheck.valid) {
                    errors[id] = cccdCheck.reason;
                  }
                } else if (!isForeign && number && !/^\d{9}$|^\d{12}$|^[A-Za-z0-9]{1,20}$/.test(number)) {
                  errors[id] = "Số giấy tờ Việt Nam không đúng định dạng BCA (CCCD 12 số, CMND 9 số hoặc hộ chiếu tối đa 10 ký tự).";
                }
                const requireDob = Boolean(number) || (isActiveGuest && mode !== "draft");
                const dobError = checkInBirthDateError(birthDate || "", requireDob);
                if (dobError) {
                  errors[dobId] = dobError;
                } else if (!isForeign && birthDate?.trim() && normalizeCheckInBirthDate(birthDate).length === 4) {
                  errors[dobId] = "Khách Việt Nam cần nhập đầy đủ ngày/tháng/năm sinh (VD: 15/01/1990).";
                }
              };
              validateGuest(
                fields.guestDisplayName,
                fields.guestIdentityNumber,
                fields.guestDateOfBirth,
                fields.guestNationality,
                fields.guestGender,
                "ciw-name",
                "ciw-id",
                "ciw-dob",
                true,
              );
              occupants.forEach((occupant, index) => {
                const hasAnyData = Boolean(
                  occupant.fullName?.trim() ||
                    occupant.identityNumber?.trim() ||
                    occupant.dateOfBirth?.trim() ||
                    occupant.phone?.trim(),
                );
                if (!hasAnyData) return;
                validateGuest(
                  occupant.fullName,
                  occupant.identityNumber,
                  occupant.dateOfBirth,
                  occupant.nationality,
                  occupant.gender,
                  `occ-name-${index + 1}`,
                  `occ-id-${index + 1}`,
                  `occ-dob-${index + 1}`,
                  true,
                );
              });
              setValidationErrors(errors);
              if (Object.keys(errors).length) {
                setSearchQuery("");
                requestAnimationFrame(() => document.getElementById(Object.keys(errors)[0])?.focus());
                return;
              }

              const normalizedPrimaryDob = normalizeCheckInBirthDate(fields.guestDateOfBirth);
              const guestNationality = matchBcaNationalityCode(fields.guestNationality, nationalities);
              const cleanPrimaryId = fields.guestIdentityNumber?.trim().replace(/[\s.-]+/g, "").toUpperCase() || undefined;
              const resolvedPrimaryGender =
                fields.guestGender?.trim() ||
                (cleanPrimaryId && /^\d{12}$/.test(cleanPrimaryId)
                  ? Number(cleanPrimaryId[3]) % 2 === 0
                    ? "Nam"
                    : "Nữ"
                  : undefined);
              const normalizedOccupants = filterExtraOccupants(occupants, fields).map((occupant) => {
                const cleanOccId = occupant.identityNumber?.trim().replace(/[\s.-]+/g, "").toUpperCase() || undefined;
                const resolvedOccGender =
                  occupant.gender?.trim() ||
                  (cleanOccId && /^\d{12}$/.test(cleanOccId)
                    ? Number(cleanOccId[3]) % 2 === 0
                      ? "Nam"
                      : "Nữ"
                    : undefined);
                return {
                  ...occupant,
                  fullName: occupant.fullName.trim().replace(/\s+/g, " ").toLocaleUpperCase("vi"),
                  identityNumber: cleanOccId,
                  dateOfBirth: normalizeCheckInBirthDate(occupant.dateOfBirth) || undefined,
                  gender: resolvedOccGender,
                  nationality: matchBcaNationalityCode(occupant.nationality, nationalities),
                };
              });
              const missingNationality = normalizedOccupants.findIndex((occupant) => !occupant.nationality);
              if (!guestNationality || missingNationality >= 0) {
                void showErrorAlert(
                  "Chưa xác định quốc tịch",
                  !guestNationality
                    ? "Vui lòng chọn quốc tịch BCA cho khách 1."
                    : `Vui lòng chọn quốc tịch BCA cho khách ${missingNationality + 2}.`,
                );
                return;
              }
              if (mode !== "draft") {
                if (!resolvedPrimaryGender) {
                  void showErrorAlert("Thiếu giới tính", "Vui lòng chọn giới tính (Nam/Nữ) cho khách 1 để khai báo BCA.");
                  return;
                }
                const missingGenderIdx = normalizedOccupants.findIndex((occ) => !occ.gender);
                if (missingGenderIdx >= 0) {
                  void showErrorAlert("Thiếu giới tính", `Vui lòng chọn giới tính (Nam/Nữ) cho khách ${missingGenderIdx + 2} để khai báo BCA.`);
                  return;
                }
              }

              const confirmed = mode === "draft" ? { isConfirmed: true } : await showConfirmDialog({
                title: "Nhận phòng?",
                icon: "question",
                details: (() => {
                  const partyCount = 1 + normalizedOccupants.length;
                  const inSchedule = initialStayFields?.plannedCheckInAt
                    ? toDisplayVnDate(initialStayFields.plannedCheckInAt)
                    : "Hôm nay";
                  const outSchedule = fields.plannedCheckOutAt
                    ? toDisplayVnDate(fields.plannedCheckOutAt)
                    : "Theo quy định";
                  return [
                    { label: "Khách đại diện", value: fields.guestDisplayName },
                    { label: "Phòng", value: room.roomNumber },
                    { label: "Lưu trú", value: `${inSchedule} – ${outSchedule}` },
                    { label: "Số khách", value: `${partyCount} khách` },
                  ];
                })(),
                confirmText: "Nhận phòng",
                cancelText: "Hủy bỏ",
                reverseButtons: false,
              });
              if (!confirmed.isConfirmed) return;

              onSubmit({
                ...fields,
                guestDisplayName: fields.guestDisplayName.trim().replace(/\s+/g, " ").toLocaleUpperCase("vi"),
                guestIdentityNumber: cleanPrimaryId,
                guestDateOfBirth: normalizedPrimaryDob || undefined,
                guestGender: resolvedPrimaryGender ?? fields.guestGender,
                guestNationality,
                occupants: normalizedOccupants,
              });
            }}
            className="space-y-2.5"
          >
            {submitError ? (
              <div
                className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800"
                role="alert"
                aria-live="assertive"
              >
                {submitError}
              </div>
            ) : null}

            {/* Table Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 bg-white p-3.5 rounded-xl border border-slate-200/80 shadow-2xs">
              <div className="flex items-center gap-2.5">
                <h3 className="text-base sm:text-lg font-black text-slate-900">
                  Danh sách khách
                </h3>
                <span className="rounded-full bg-blue-50 px-3 py-0.5 text-sm font-bold text-blue-700 border border-blue-100">
                  {totalGuests} khách
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm theo tên, số CCCD / Hộ chiếu..."
                  className="h-10 min-w-[260px] w-64 sm:w-80 md:w-96 rounded-lg border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900 placeholder-slate-400 outline-none focus:bg-white focus:border-blue-500 font-medium"
                />
                <button
                  type="button"
                  onClick={() => {
                    handleAddOccupant();
                    setActiveGuestIndex(occupants.length + 1);
                  }}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-blue-600 bg-white px-3.5 text-sm sm:text-base font-bold text-blue-700 hover:bg-blue-50 transition-colors shadow-2xs"
                >
                  <span>+ Thêm khách</span>
                </button>
                {selectedOccupants.size > 0 ? (
                  <button
                    type="button"
                    onClick={handleDeleteSelected}
                    className="inline-flex h-10 items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 text-sm sm:text-base font-bold text-red-700 hover:bg-red-100 transition-colors"
                  >
                    <span>Xóa ({selectedOccupants.size})</span>
                  </button>
                ) : null}
              </div>
            </div>

            {/* Grid Table: Clean, readable, spacious layout without overflowing or truncating */}
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-2xs">
              <table className="w-full min-w-[880px] text-left text-sm sm:text-base text-slate-900">
                <thead className="border-b border-slate-200 bg-slate-100/90 font-bold text-slate-800 text-sm sm:text-base whitespace-nowrap">
                  <tr>
                    <th className="w-10 px-2 py-3 text-center">
                      {occupants.length > 0 ? (
                        <input
                          type="checkbox"
                          title="Chọn tất cả khách đi cùng"
                          checked={
                            occupants.length > 0 &&
                            selectedOccupants.size === occupants.length
                          }
                          onChange={(e) =>
                            handleToggleSelectAll(e.target.checked)
                          }
                          className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                        />
                      ) : (
                        <span className="text-xs font-bold text-slate-400">#</span>
                      )}
                    </th>
                    <th className="min-w-[170px] px-2.5 py-3 font-bold text-slate-900">
                      Họ và tên <span className="text-red-600">*</span>
                    </th>
                    <th className="min-w-[240px] px-2.5 py-3 font-bold text-slate-900">
                      CCCD & Quốc tịch
                    </th>
                    <th className="min-w-[180px] px-2.5 py-3 font-bold text-slate-900">
                      Quê quán / Địa chỉ
                    </th>
                    <th className="min-w-[140px] px-2.5 py-3 font-bold text-slate-900">
                      Ngày sinh
                    </th>
                    <th className="min-w-[95px] px-2.5 py-3 font-bold text-slate-900">
                      Giới tính
                    </th>
                    <th className="w-12 px-2 py-3 text-center font-bold text-slate-900">
                      Xóa
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {/* Row 1: Primary Guest */}
                  {showPrimary ? (
                    <tr className="hover:bg-blue-50/20 transition-colors bg-white">
                      <td className="px-2 py-2 text-center">
                        <span
                          className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-blue-100 text-blue-800 text-xs font-bold"
                          title="Khách đại diện (Khách 1)"
                        >
                          1
                        </span>
                      </td>
                      <td className="px-2 py-2">
                        <input
                          id="ciw-name"
                          aria-invalid={Boolean(validationErrors["ciw-name"])}
                          aria-describedby={validationErrors["ciw-name"] ? "ciw-name-error" : undefined}
                          type="text"
                          required
                          value={fields.guestDisplayName}
                          onChange={(e) =>
                            setFields({
                              ...fields,
                              guestDisplayName: e.target.value,
                            })
                          }
                          onBlur={() => {
                            if (fields.guestDisplayName.trim()) {
                              setFields((f) => ({
                                ...f,
                                guestDisplayName: f.guestDisplayName.trim().replace(/\s+/g, " ").toUpperCase(),
                              }));
                            }
                          }}
                          className={`${cellInputClass} ${
                            validationErrors["ciw-name"]
                              ? "border-red-500 bg-red-50 text-red-900 focus:border-red-600 focus:ring-red-200"
                              : ""
                          } uppercase`}
                          placeholder="NGUYỄN VĂN A"
                        />
                        {validationErrors["ciw-name"] ? (
                          <p id="ciw-name-error" role="alert" className="mt-1 text-xs font-medium text-red-700">
                            {validationErrors["ciw-name"]}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-2 py-2">
                        <div className="flex flex-col sm:flex-row gap-1.5">
                          <input
                            id="ciw-id"
                            aria-invalid={Boolean(validationErrors["ciw-id"])}
                            aria-describedby={validationErrors["ciw-id"] ? "ciw-id-error" : undefined}
                            type="text"
                            value={fields.guestIdentityNumber || ""}
                            onChange={(e) =>
                              setFields({
                                ...fields,
                                guestIdentityNumber: e.target.value,
                              })
                            }
                            className={`${cellInputClass} ${
                              validationErrors["ciw-id"]
                                ? "border-red-500 bg-red-50 text-red-900 focus:border-red-600 focus:ring-red-200"
                                : ""
                            } flex-1 font-mono uppercase tracking-wide placeholder:normal-case placeholder:font-sans placeholder:text-xs sm:placeholder:text-sm`}
                            placeholder="Số CCCD / Hộ chiếu"
                          />
                          <select
                            id="ciw-nationality"
                            required
                            value={matchBcaNationalityCode(
                              fields.guestNationality || "Việt Nam",
                              nationalities,
                            )}
                            onChange={(e) =>
                              setFields({
                                ...fields,
                                guestNationality: e.target.value,
                              })
                            }
                            className={`${cellSelectClass} w-auto sm:w-36 shrink-0`}
                            disabled={nationalitiesQuery.isPending}
                          >
                            <option value="">
                              {nationalitiesQuery.isError
                                ? "Lỗi tải"
                                : nationalitiesQuery.isPending
                                  ? "Đang tải..."
                                  : "Quốc tịch BCA"}
                            </option>
                            {nationalities.map((item) => (
                              <option key={item.code} value={item.code}>
                                {item.nameVi}
                              </option>
                            ))}
                          </select>
                        </div>
                        {validationErrors["ciw-id"] ? <p id="ciw-id-error" role="alert" className="mt-1 text-sm text-red-700">{validationErrors["ciw-id"]}</p> : null}
                      </td>
                      <td className="px-2 py-2">
                        <input
                          id="ciw-residence"
                          type="text"
                          value={fields.guestResidencePlace || ""}
                          onChange={(e) =>
                            setFields({
                              ...fields,
                              guestResidencePlace: e.target.value,
                            })
                          }
                          className={cellInputClass}
                          placeholder="Quê quán / Địa chỉ"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <VnDateInput
                          id="ciw-dob"
                          allowYearOnly
                          error={validationErrors["ciw-dob"]}
                          value={fields.guestDateOfBirth || ""}
                          onChange={(val) =>
                            setFields((f) => ({ ...f, guestDateOfBirth: val }))
                          }
                          className={cellInputClass}
                          placeholder="ngày/tháng/năm"
                        />
                        {validationErrors["ciw-dob"] ? <p id="ciw-dob-error" role="alert" className="mt-1 text-sm text-red-700">{validationErrors["ciw-dob"]}</p> : null}
                      </td>
                      <td className="px-2 py-2">
                        <select
                          id="ciw-gender"
                          value={fields.guestGender || "Nam"}
                          onChange={(e) =>
                            setFields({
                              ...fields,
                              guestGender: e.target.value,
                            })
                          }
                          className={cellSelectClass}
                        >
                          <option value="Nam">Nam</option>
                          <option value="Nữ">Nữ</option>
                          <option value="Khác">Khác</option>
                        </select>
                      </td>
                      <td className="px-2 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => {
                            if (occupants.length > 0) {
                              const [firstOcc, ...restOccs] = occupants;
                              setFields((f) => ({
                                ...f,
                                guestDisplayName: firstOcc.fullName || "",
                                guestIdentityNumber:
                                  firstOcc.identityNumber || "",
                                guestNationality:
                                  firstOcc.nationality || f.guestNationality || "Việt Nam",
                                guestResidencePlace:
                                  firstOcc.residencePlace ||
                                  f.guestResidencePlace,
                                guestDateOfBirth:
                                  firstOcc.dateOfBirth || f.guestDateOfBirth,
                                guestGender: firstOcc.gender || f.guestGender || "Nam",
                              }));
                              setOccupants(restOccs);
                              setCapturesByGuest((prev) => {
                                const next = { ...prev };
                                if (next[1]) next[0] = next[1];
                                else delete next[0];
                                for (let i = 1; i < occupants.length; i++) {
                                  if (next[i + 1]) next[i] = next[i + 1];
                                  else delete next[i];
                                }
                                delete next[occupants.length];
                                return next;
                              });
                            } else {
                              setFields((f) => ({
                                ...f,
                                guestDisplayName: "",
                                guestIdentityNumber: "",
                                guestDateOfBirth: "",
                                guestGender: "Nam",
                                guestNationality: "Việt Nam",
                                guestResidencePlace: "",
                              }));
                            }
                          }}
                          className="grid h-8 w-8 place-items-center mx-auto rounded-md text-red-700 transition hover:bg-red-50 hover:text-red-800"
                          title="Xóa khách 1"
                        >
                          <svg
                            className="h-4 w-4"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            strokeWidth={2}
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                            />
                          </svg>
                        </button>
                      </td>
                    </tr>
                  ) : null}

                  {/* Rows 2..N: Occupants */}
                  {occupants.map((occ, occIdx) => {
                    const slotIdx = occIdx + 1;
                    const matchOcc =
                      !query ||
                      (occ.fullName || "").toLowerCase().includes(query) ||
                      (occ.identityNumber || "")
                        .toLowerCase()
                        .includes(query) ||
                      (occ.residencePlace || "").toLowerCase().includes(query);
                    if (!matchOcc) return null;
                    const isChecked = selectedOccupants.has(occIdx);

                    return (
                      <tr
                        key={slotIdx}
                        className={`hover:bg-slate-50/60 transition-colors ${isChecked ? "bg-blue-50/40" : ""}`}
                      >
                        <td className="px-2 py-2 text-center">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => handleToggleSelectOne(occIdx)}
                            title={`Chọn khách ${slotIdx + 1}`}
                            className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            id={`occ-name-${slotIdx}`}
                            aria-invalid={Boolean(validationErrors[`occ-name-${slotIdx}`])}
                            aria-describedby={validationErrors[`occ-name-${slotIdx}`] ? `occ-name-${slotIdx}-error` : undefined}
                            type="text"
                            required
                            value={occ.fullName || ""}
                            onChange={(e) =>
                              handleOccupantChange(
                                occIdx,
                                "fullName",
                                e.target.value,
                              )
                            }
                            onBlur={() => {
                              if (occ.fullName?.trim()) {
                                handleOccupantChange(
                                  occIdx,
                                  "fullName",
                                  occ.fullName.trim().replace(/\s+/g, " ").toUpperCase(),
                                );
                              }
                            }}
                            className={`${cellInputClass} ${
                              validationErrors[`occ-name-${slotIdx}`]
                                ? "border-red-500 bg-red-50 text-red-900 focus:border-red-600 focus:ring-red-200"
                                : ""
                            } uppercase`}
                            placeholder={`TRẦN THỊ ${String.fromCharCode(66 + (occIdx % 25))}`}
                          />
                          {validationErrors[`occ-name-${slotIdx}`] ? (
                            <p id={`occ-name-${slotIdx}-error`} role="alert" className="mt-1 text-xs font-medium text-red-700">
                              {validationErrors[`occ-name-${slotIdx}`]}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-2 py-2">
                          <div className="flex flex-col sm:flex-row gap-1.5">
                            <input
                              id={`occ-id-${slotIdx}`}
                              aria-invalid={Boolean(validationErrors[`occ-id-${slotIdx}`])}
                              aria-describedby={validationErrors[`occ-id-${slotIdx}`] ? `occ-id-${slotIdx}-error` : undefined}
                              type="text"
                              value={occ.identityNumber || ""}
                              onChange={(e) =>
                                handleOccupantChange(
                                  occIdx,
                                  "identityNumber",
                                  e.target.value,
                                )
                              }
                              className={`${cellInputClass} ${
                                validationErrors[`occ-id-${slotIdx}`]
                                  ? "border-red-500 bg-red-50 text-red-900 focus:border-red-600 focus:ring-red-200"
                                  : ""
                              } flex-1 font-mono uppercase tracking-wide placeholder:normal-case placeholder:font-sans placeholder:text-xs sm:placeholder:text-sm`}
                              placeholder="Số CCCD / Hộ chiếu"
                            />
                            <select
                              id={`occ-nationality-${slotIdx}`}
                              required
                              value={matchBcaNationalityCode(
                                occ.nationality || "Việt Nam",
                                nationalities,
                              )}
                              onChange={(e) =>
                                handleOccupantChange(
                                  occIdx,
                                  "nationality",
                                  e.target.value,
                                )
                              }
                              className={`${cellSelectClass} w-auto sm:w-36 shrink-0`}
                              disabled={nationalitiesQuery.isPending}
                            >
                              <option value="">
                                {nationalitiesQuery.isError
                                  ? "Lỗi tải"
                                  : nationalitiesQuery.isPending
                                    ? "Đang tải..."
                                    : "Quốc tịch"}
                              </option>
                              {nationalities.map((item) => (
                                <option key={item.code} value={item.code}>
                                  {item.nameVi}
                                </option>
                              ))}
                            </select>
                          </div>
                          {validationErrors[`occ-id-${slotIdx}`] ? <p id={`occ-id-${slotIdx}-error`} role="alert" className="mt-1 text-sm text-red-700">{validationErrors[`occ-id-${slotIdx}`]}</p> : null}
                        </td>
                        <td className="px-2 py-2">
                          <input
                            id={`occ-residence-${slotIdx}`}
                            type="text"
                            value={occ.residencePlace || ""}
                            onChange={(e) =>
                              handleOccupantChange(
                                occIdx,
                                "residencePlace",
                                e.target.value,
                              )
                            }
                            className={cellInputClass}
                            placeholder="Quê quán / Địa chỉ"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <VnDateInput
                            id={`occ-dob-${slotIdx}`}
                            allowYearOnly
                            error={validationErrors[`occ-dob-${slotIdx}`]}
                            value={occ.dateOfBirth || ""}
                            onChange={(val) =>
                              handleOccupantChange(occIdx, "dateOfBirth", val)
                            }
                            className={cellInputClass}
                            placeholder="ngày/tháng/năm"
                          />
                          {validationErrors[`occ-dob-${slotIdx}`] ? <p id={`occ-dob-${slotIdx}-error`} role="alert" className="mt-1 text-sm text-red-700">{validationErrors[`occ-dob-${slotIdx}`]}</p> : null}
                        </td>
                        <td className="px-2 py-2">
                          <select
                            id={`occ-gender-${slotIdx}`}
                            value={occ.gender || "Nam"}
                            onChange={(e) =>
                              handleOccupantChange(
                                occIdx,
                                "gender",
                                e.target.value,
                              )
                            }
                            className={cellSelectClass}
                          >
                            <option value="Nam">Nam</option>
                            <option value="Nữ">Nữ</option>
                            <option value="Khác">Khác</option>
                          </select>
                        </td>
                        <td className="px-2 py-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveOccupant(occIdx)}
                            className="grid h-8 w-8 place-items-center mx-auto rounded-md text-red-700 transition hover:bg-red-50 hover:text-red-800"
                            title={`Xóa khách ${slotIdx + 1}`}
                          >
                            <svg
                              className="h-4 w-4"
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                              strokeWidth={2}
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                              />
                            </svg>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </form>
        </main>

        {/* FOOTER: Summary & Clean Action Buttons */}
        <footer
          data-ui="sticky-actions"
          className="flex shrink-0 flex-col-reverse gap-3 border-t border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between md:px-6"
        >
          <div className="flex items-center gap-2">
            <span className="text-base sm:text-lg font-black text-slate-900">
              Hiển thị <strong>{totalGuests} khách</strong>
            </span>
            <span className="sr-only">
              Dữ liệu giấy tờ chỉ xử lý tạm thời. Không lưu trên VPS.
            </span>
          </div>

          <div className="flex flex-col-reverse gap-2.5 sm:flex-row">
            <button
              type="button"
              onClick={handleClose}
              className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-6 py-2.5 text-base font-bold text-slate-700 transition hover:bg-slate-50 focus:outline-none sm:w-auto"
            >
              Hủy
            </button>
            <button
              type="submit"
              form="ciw-form"
              disabled={
                !canManageStays ||
                submitState === "submitting" ||
                nationalitiesQuery.isPending ||
                nationalitiesQuery.isError
              }
              className="min-h-[46px] w-full rounded-xl bg-blue-700 px-7 py-2.5 text-base font-bold text-white shadow-sm transition hover:bg-blue-800 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
            >
              {submitState === "submitting"
                ? "Đang xử lý..."
                : mode === "draft" ? `Lưu ${totalGuests} khách` : `Hoàn tất check-in (${totalGuests} khách)`}
            </button>
          </div>
        </footer>
      </div>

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
