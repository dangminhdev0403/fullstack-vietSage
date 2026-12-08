"use client";

import { useEffect, useRef, useState } from "react";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";

function formatYmdToDmy(ymd: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!match) return "";
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function parseDmyToYmd(dmy: string): string | null {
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

export type ViDateInputProps = {
  id: string;
  value: string;
  onChange: (ymd: string) => void;
  required?: boolean;
  ariaLabel?: string;
};

/**
 * Date input that always displays and accepts Vietnamese DD/MM/YYYY format
 * while keeping a native date picker trigger for calendar selection.
 */
export function ViDateInput({
  id,
  value,
  onChange,
  required,
  ariaLabel,
}: ViDateInputProps) {
  const [draft, setDraft] = useState(() => formatYmdToDmy(value));
  const [focused, setFocused] = useState(false);
  const pickerRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!focused) {
      setDraft(formatYmdToDmy(value));
    }
  }, [value, focused]);

  function handleTextChange(raw: string) {
    setDraft(raw);
    const parsed = parseDmyToYmd(raw);
    if (parsed) {
      onChange(parsed);
    }
  }

  function handleBlur() {
    setFocused(false);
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

  function openPicker() {
    const picker = pickerRef.current;
    if (!picker) return;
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

  return (
    <div className="relative inline-flex min-h-11 items-center rounded-xl border border-slate-300 bg-white pr-1.5 text-sm font-medium text-slate-900 transition-colors focus-within:border-emerald-600 focus-within:ring-2 focus-within:ring-emerald-600/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white">
      <input
        id={id}
        type="text"
        inputMode="numeric"
        required={required}
        aria-label={ariaLabel}
        placeholder="dd/mm/yyyy"
        value={draft}
        onFocus={() => setFocused(true)}
        onBlur={handleBlur}
        onChange={(e) => handleTextChange(e.target.value)}
        className="w-[7.25rem] bg-transparent py-2 pl-3 pr-1 text-sm font-medium tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white"
      />
      <input
        ref={pickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        value={value}
        onChange={(e) => {
          if (e.target.value) {
            setDraft(formatYmdToDmy(e.target.value));
            onChange(e.target.value);
          }
        }}
        className="pointer-events-none absolute right-2 top-1/2 h-0 w-0 -translate-y-1/2 opacity-0"
      />
      <button
        type="button"
        onClick={openPicker}
        aria-label="Chọn ngày trên lịch"
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-700 dark:text-slate-300 dark:hover:bg-slate-700"
      >
        <VsIcon name="calendar_today" className="text-base" />
      </button>
    </div>
  );
}
