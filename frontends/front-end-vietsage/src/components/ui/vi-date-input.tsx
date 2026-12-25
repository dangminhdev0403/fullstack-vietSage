"use client";

import { useEffect, useRef, useState } from "react";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";

export function formatVnDateInput(raw: string, prev: string = ""): string {
  if (!raw) return "";

  if (prev.length - raw.length === 1 && prev.endsWith("/") && raw === prev.slice(0, -1)) {
    return raw.slice(0, -1);
  }

  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(raw.trim());
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${d.padStart(2, "0")}/${m.padStart(2, "0")}/${y}`;
  }

  const normalized = raw.replace(/[.\-]/g, "/");

  if (normalized.includes("/")) {
    const parts = normalized.split("/");
    let [d = "", m = "", y = ""] = parts;

    d = d.replace(/\D/g, "");
    m = m.replace(/\D/g, "");
    y = y.replace(/\D/g, "").slice(0, 4);

    if (parts.length === 2 && d.length === 1 && normalized === d + "/") {
      d = "0" + d;
    }
    if (parts.length === 3 && m.length === 1 && normalized === d + "/" + m + "/") {
      m = "0" + m;
    }

    if (d.length > 2) d = d.slice(0, 2);
    if (m.length > 2) m = m.slice(0, 2);

    if (parts.length === 2 && m.length === 2 && normalized === d + "/" + m) {
      return `${d}/${m}/`;
    }

    if (parts.length === 1) return d;
    if (parts.length === 2) return `${d}/${m}`;
    return `${d}/${m}/${y}`;
  }

  const digits = normalized.replace(/\D/g, "").slice(0, 8);
  if (!digits) return "";

  if (digits.length === 1) {
    const d1 = Number(digits);
    if (d1 >= 4) return `0${digits}/`;
    return digits;
  }

  if (digits.length === 2) {
    return `${digits}/`;
  }

  if (digits.length === 3) {
    const day = digits.slice(0, 2);
    const m1 = Number(digits[2]);
    if (m1 >= 2) return `${day}/0${m1}/`;
    return `${day}/${digits[2]}`;
  }

  if (digits.length === 4) {
    const day = digits.slice(0, 2);
    const month = digits.slice(2, 4);
    return `${day}/${month}/`;
  }

  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

export function formatVnDateTimeInput(raw: string, prev: string = ""): string {
  if (!raw) return "";

  if (
    prev.length - raw.length === 1 &&
    (prev.endsWith("/") || prev.endsWith(" ") || prev.endsWith(":")) &&
    raw === prev.slice(0, -1)
  ) {
    return raw.slice(0, -1);
  }

  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})[T\s](\d{1,2}):(\d{2})/.exec(raw.trim());
  if (isoMatch) {
    const [, y, m, d, hh, mm] = isoMatch;
    return `${d.padStart(2, "0")}/${m.padStart(2, "0")}/${y} ${hh.padStart(2, "0")}:${mm}`;
  }

  const trimmedStart = raw.replace(/^\s+/, "");
  const spaceIdx = trimmedStart.indexOf(" ");

  if (spaceIdx === -1) {
    const allDigits = trimmedStart.replace(/\D/g, "");
    if (allDigits.length <= 8) {
      const formattedDate = formatVnDateInput(trimmedStart, prev);
      if (formattedDate.length === 10 && prev.length < 10) {
        return `${formattedDate} `;
      }
      return formattedDate;
    }
    const dateDigits = allDigits.slice(0, 8);
    const timeDigits = allDigits.slice(8, 12);
    const formattedDate = `${dateDigits.slice(0, 2)}/${dateDigits.slice(2, 4)}/${dateDigits.slice(4, 8)}`;
    return `${formattedDate} ${formatVnTimeDigits(timeDigits, trimmedStart)}`;
  }

  const rawDatePart = trimmedStart.slice(0, spaceIdx);
  const rawTimePart = trimmedStart.slice(spaceIdx + 1);
  const prevSpaceIdx = prev.indexOf(" ");
  const prevDatePart = prevSpaceIdx === -1 ? prev : prev.slice(0, prevSpaceIdx);
  const prevTimePart = prevSpaceIdx === -1 ? "" : prev.slice(prevSpaceIdx + 1);

  const formattedDate = formatVnDateInput(rawDatePart, prevDatePart);
  if (!rawTimePart) {
    return `${formattedDate} `;
  }

  return `${formattedDate} ${formatVnTimeInput(rawTimePart, prevTimePart)}`;
}

function formatVnTimeDigits(digits: string, rawTime: string = ""): string {
  const clean = digits.replace(/\D/g, "").slice(0, 4);
  if (!clean) return "";
  if (clean.length === 1) {
    const h1 = Number(clean);
    if (h1 >= 3) return `0${clean}:`;
    return clean;
  }
  if (clean.length === 2) {
    return rawTime.endsWith(":") || rawTime.length >= 2 ? `${clean}:` : clean;
  }
  return `${clean.slice(0, 2)}:${clean.slice(2, 4)}`;
}

function formatVnTimeInput(rawTime: string, prevTime: string = ""): string {
  if (!rawTime) return "";
  if (prevTime.length - rawTime.length === 1 && prevTime.endsWith(":") && rawTime === prevTime.slice(0, -1)) {
    return rawTime.slice(0, -1);
  }
  if (rawTime.includes(":")) {
    const parts = rawTime.split(":");
    let h = (parts[0] ?? "").replace(/\D/g, "").slice(0, 2);
    const m = (parts[1] ?? "").replace(/\D/g, "").slice(0, 2);
    if (h.length === 1 && rawTime === `${h}:`) {
      h = `0${h}`;
    }
    return `${h}:${m}`;
  }
  return formatVnTimeDigits(rawTime, rawTime);
}

export function formatYmdToDmy(ymd: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd.trim());
  if (!match) return "";
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function parseDmyToYmd(dmy: string): string | null {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(dmy.trim());
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() + 1 !== month ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function formatYmdHmToDmyHm(ymdHm: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(ymdHm.trim());
  if (!match) return "";
  return `${match[3]}/${match[2]}/${match[1]} ${match[4]}:${match[5]}`;
}

export function parseDmyHmToYmdHm(dmyHm: string): string | null {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})$/.exec(dmyHm.trim());
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() + 1 !== month ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function triggerNativePicker(picker: HTMLInputElement | null) {
  if (!picker || picker.disabled) return;
  if (typeof picker.showPicker === "function") {
    try {
      picker.showPicker();
      return;
    } catch {
      // Fallback to focus/click if showPicker is blocked
    }
  }
  picker.focus();
  picker.click();
}

export type ViDateInputProps = {
  id?: string;
  name?: string;
  value: string;
  onChange: (ymd: string) => void;
  min?: string;
  max?: string;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  "aria-label"?: string;
  title?: string;
  className?: string;
};

const DEFAULT_DATE_WRAPPER_CLASS =
  "min-h-11 rounded-xl border border-slate-300 bg-white pr-1.5 text-sm font-medium text-slate-900 transition-colors focus-within:border-emerald-600 focus-within:ring-2 focus-within:ring-emerald-600/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white";

/**
 * Date input that always displays and accepts Vietnamese DD/MM/YYYY format
 * while keeping internal value/onChange in ISO YYYY-MM-DD and a native calendar picker.
 */
export function ViDateInput({
  id,
  name,
  value,
  onChange,
  min,
  max,
  required,
  disabled,
  readOnly,
  placeholder = "dd/mm/yyyy",
  ariaLabel,
  "aria-label": ariaLabelAttr,
  title,
  className,
}: ViDateInputProps) {
  const [draft, setDraft] = useState(() => formatYmdToDmy(value));
  const [focused, setFocused] = useState(false);
  const pickerRef = useRef<HTMLInputElement>(null);
  const textInputRef = useRef<HTMLInputElement>(null);
  const cursorRef = useRef<number | null>(null);

  useEffect(() => {
    if (cursorRef.current !== null && textInputRef.current) {
      const pos = cursorRef.current;
      textInputRef.current.setSelectionRange(pos, pos);
      cursorRef.current = null;
    }
  }, [draft]);

  const resolvedAriaLabel = ariaLabelAttr ?? ariaLabel;
  const wrapperStyleClass = className ?? DEFAULT_DATE_WRAPPER_CLASS;

  function handleTextChange(raw: string, curPos: number | null) {
    const formatted = formatVnDateInput(raw, draft);
    if (curPos !== null) {
      cursorRef.current = Math.max(0, curPos + (formatted.length - raw.length));
    }
    setDraft(formatted);
    if (!formatted.trim() && !required) {
      onChange("");
      return;
    }
    const parsed = parseDmyToYmd(formatted);
    if (parsed) {
      onChange(parsed);
    }
  }

  function handleBlur() {
    setFocused(false);
    if (!draft.trim() && !required) {
      if (value !== "") onChange("");
      return;
    }
    const parsed = parseDmyToYmd(draft);
    if (parsed) {
      setDraft(formatYmdToDmy(parsed));
      if (parsed !== value) {
        onChange(parsed);
      }
    } else {
      setDraft(formatYmdToDmy(value));
    }
  }

  return (
    <div
      className={`relative inline-flex items-center justify-between gap-1 ${wrapperStyleClass}`}
      title={title}
    >
      <input
        ref={textInputRef}
        id={id}
        name={name}
        type="text"
        inputMode="numeric"
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        aria-label={resolvedAriaLabel}
        placeholder={placeholder}
        maxLength={10}
        value={focused ? draft : formatYmdToDmy(value)}
        onFocus={() => {
          setDraft(formatYmdToDmy(value));
          setFocused(true);
        }}
        onBlur={handleBlur}
        onChange={(e) => handleTextChange(e.target.value, e.target.selectionStart)}
        className={
          className
            ? "min-w-0 flex-1 bg-transparent text-inherit font-inherit tabular-nums placeholder:text-slate-400 focus:outline-none disabled:cursor-not-allowed"
            : "w-[7.25rem] bg-transparent py-2 pl-3 pr-1 text-sm font-medium tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white"
        }
      />
      <input
        ref={pickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        disabled={disabled || readOnly}
        min={min}
        max={max}
        value={/^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : ""}
        onChange={(e) => {
          const next = e.target.value;
          if (next) {
            setDraft(formatYmdToDmy(next));
            onChange(next);
          } else if (!required) {
            setDraft("");
            onChange("");
          }
        }}
        className="pointer-events-none absolute right-2 top-1/2 h-0 w-0 -translate-y-1/2 opacity-0"
      />
      <button
        type="button"
        disabled={disabled || readOnly}
        onClick={() => triggerNativePicker(pickerRef.current)}
        aria-label="Chọn ngày trên lịch"
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-700 dark:text-slate-300 dark:hover:bg-slate-700"
      >
        <VsIcon name="calendar_today" className="text-base" />
      </button>
    </div>
  );
}

export type ViDateTimeInputProps = {
  id?: string;
  name?: string;
  value: string;
  onChange: (ymdHm: string) => void;
  min?: string;
  max?: string;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  "aria-label"?: string;
  title?: string;
  className?: string;
};

/**
 * Datetime input that always displays and accepts Vietnamese DD/MM/YYYY HH:mm (24h)
 * while keeping internal value/onChange in ISO YYYY-MM-DDTHH:mm and a native picker.
 */
export function ViDateTimeInput({
  id,
  name,
  value,
  onChange,
  min,
  max,
  required,
  disabled,
  readOnly,
  placeholder = "dd/mm/yyyy hh:mm",
  ariaLabel,
  "aria-label": ariaLabelAttr,
  title,
  className,
}: ViDateTimeInputProps) {
  const [draft, setDraft] = useState(() => formatYmdHmToDmyHm(value));
  const [focused, setFocused] = useState(false);
  const pickerRef = useRef<HTMLInputElement>(null);
  const textInputRef = useRef<HTMLInputElement>(null);
  const cursorRef = useRef<number | null>(null);

  useEffect(() => {
    if (cursorRef.current !== null && textInputRef.current) {
      const pos = cursorRef.current;
      textInputRef.current.setSelectionRange(pos, pos);
      cursorRef.current = null;
    }
  }, [draft]);

  const resolvedAriaLabel = ariaLabelAttr ?? ariaLabel;
  const wrapperStyleClass = className ?? DEFAULT_DATE_WRAPPER_CLASS;

  function handleTextChange(raw: string, curPos: number | null) {
    const formatted = formatVnDateTimeInput(raw, draft);
    if (curPos !== null) {
      cursorRef.current = Math.max(0, curPos + (formatted.length - raw.length));
    }
    setDraft(formatted);
    if (!formatted.trim() && !required) {
      onChange("");
      return;
    }
    const parsed = parseDmyHmToYmdHm(formatted);
    if (parsed) {
      onChange(parsed);
    }
  }

  function handleBlur() {
    setFocused(false);
    if (!draft.trim() && !required) {
      if (value !== "") onChange("");
      return;
    }
    const parsed = parseDmyHmToYmdHm(draft);
    if (parsed) {
      setDraft(formatYmdHmToDmyHm(parsed));
      if (parsed !== value) {
        onChange(parsed);
      }
    } else {
      setDraft(formatYmdHmToDmyHm(value));
    }
  }

  return (
    <div
      className={`relative inline-flex items-center justify-between gap-1 ${wrapperStyleClass}`}
      title={title}
    >
      <input
        ref={textInputRef}
        id={id}
        name={name}
        type="text"
        inputMode="numeric"
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        aria-label={resolvedAriaLabel}
        placeholder={placeholder}
        maxLength={16}
        value={focused ? draft : formatYmdHmToDmyHm(value)}
        onFocus={() => {
          setDraft(formatYmdHmToDmyHm(value));
          setFocused(true);
        }}
        onBlur={handleBlur}
        onChange={(e) => handleTextChange(e.target.value, e.target.selectionStart)}
        className={
          className
            ? "min-w-0 flex-1 bg-transparent text-inherit font-inherit tabular-nums placeholder:text-slate-400 focus:outline-none disabled:cursor-not-allowed"
            : "w-[10.5rem] bg-transparent py-2 pl-3 pr-1 text-sm font-medium tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white"
        }
      />
      <input
        ref={pickerRef}
        type="datetime-local"
        tabIndex={-1}
        aria-hidden="true"
        disabled={disabled || readOnly}
        min={min}
        max={max}
        value={/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) ? value.slice(0, 16) : ""}
        onChange={(e) => {
          const next = e.target.value;
          if (next) {
            setDraft(formatYmdHmToDmyHm(next));
            onChange(next);
          } else if (!required) {
            setDraft("");
            onChange("");
          }
        }}
        className="pointer-events-none absolute right-2 top-1/2 h-0 w-0 -translate-y-1/2 opacity-0"
      />
      <button
        type="button"
        disabled={disabled || readOnly}
        onClick={() => triggerNativePicker(pickerRef.current)}
        aria-label="Chọn ngày giờ trên lịch"
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-700 dark:text-slate-300 dark:hover:bg-slate-700"
      >
        <VsIcon name="calendar_today" className="text-base" />
      </button>
    </div>
  );
}
