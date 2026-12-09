"use client";

import { useRef, useState } from "react";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";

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

  const resolvedAriaLabel = ariaLabelAttr ?? ariaLabel;
  const wrapperStyleClass = className ?? DEFAULT_DATE_WRAPPER_CLASS;

  function handleTextChange(raw: string) {
    setDraft(raw);
    if (!raw.trim() && !required) {
      onChange("");
      return;
    }
    const parsed = parseDmyToYmd(raw);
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
        onChange={(e) => handleTextChange(e.target.value)}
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

  const resolvedAriaLabel = ariaLabelAttr ?? ariaLabel;
  const wrapperStyleClass = className ?? DEFAULT_DATE_WRAPPER_CLASS;

  function handleTextChange(raw: string) {
    setDraft(raw);
    if (!raw.trim() && !required) {
      onChange("");
      return;
    }
    const parsed = parseDmyHmToYmdHm(raw);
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
        onChange={(e) => handleTextChange(e.target.value)}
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
