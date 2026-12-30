"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";

export interface StorefrontSelectOption {
  value: string;
  label: string;
  subtitle?: string;
}

interface StorefrontSelectProps {
  id?: string;
  value: string;
  options: ReadonlyArray<StorefrontSelectOption>;
  onChange: (nextValue: string) => void;
  leadingIcon?: ReactNode;
  ariaLabel?: string;
  align?: "left" | "right";
  className?: string;
}

export function StorefrontSelect({
  id,
  value,
  options,
  onChange,
  leadingIcon,
  ariaLabel,
  align = "left",
  className = "",
}: StorefrontSelectProps) {
  const fallbackId = useId();
  const triggerId = id ?? fallbackId;
  const listboxId = `${triggerId}-listbox`;
  const rootRef = useRef<HTMLDivElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const selectedIndex = Math.max(
    0,
    options.findIndex((opt) => opt.value === value),
  );
  const [activeIndex, setActiveIndex] = useState(-1);

  const currentOption = options[selectedIndex] ?? options[0];

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [isOpen]);

  const commitOption = (option: StorefrontSelectOption) => {
    onChange(option.value);
    setIsOpen(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (options.length === 0) return;

    if (!isOpen) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        setActiveIndex(selectedIndex);
        setIsOpen(true);
      }
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      setIsOpen(false);
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % options.length);
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + options.length) % options.length);
      return;
    }

    if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
      return;
    }

    if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(options.length - 1);
      return;
    }

    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const target = options[activeIndex];
      if (target) commitOption(target);
    }
  };

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        id={triggerId}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        onClick={() => {
          if (!isOpen) setActiveIndex(selectedIndex);
          setIsOpen((prev) => !prev);
        }}
        onKeyDown={handleKeyDown}
        className={`flex h-11 w-full items-center justify-between gap-2.5 rounded-xl border px-3.5 text-sm font-medium text-on-surface transition-all cursor-pointer focus-visible:outline-none ${
          isOpen
            ? "border-primary bg-surface ring-2 ring-primary/15"
            : "border-outline-variant bg-surface-container-low hover:border-outline hover:bg-surface focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/15"
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          {leadingIcon ? <span className="shrink-0 text-primary">{leadingIcon}</span> : null}
          <span className="truncate">{currentOption?.label ?? ""}</span>
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-on-surface-variant transition-transform duration-200 ${
            isOpen ? "rotate-180 text-primary" : ""
          }`}
        />
      </button>

      {isOpen ? (
        <div
          id={listboxId}
          role="listbox"
          aria-labelledby={triggerId}
          className={`absolute z-40 mt-1.5 max-h-64 min-w-full overflow-y-auto rounded-2xl border border-outline-variant bg-surface p-1.5 shadow-xl ring-1 ring-black/5 ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {options.map((option, idx) => {
            const isSelected = option.value === value;
            const isHighlighted = idx === activeIndex;

            return (
              <button
                key={option.value || "__empty__"}
                type="button"
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => commitOption(option)}
                className={`flex min-h-10 w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-primary-container font-semibold text-on-primary-container"
                    : isHighlighted
                      ? "bg-surface-container-low text-on-surface"
                      : "text-on-surface hover:bg-surface-container-low"
                }`}
              >
                <span className="min-w-0">
                  <span className="block truncate">{option.label}</span>
                  {option.subtitle ? (
                    <span className="block truncate text-xs font-normal text-on-surface-variant">
                      {option.subtitle}
                    </span>
                  ) : null}
                </span>
                {isSelected ? <Check className="h-4 w-4 shrink-0 text-primary" /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
