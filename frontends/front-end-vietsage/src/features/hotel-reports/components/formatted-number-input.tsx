"use client";

import { useRef, type InputHTMLAttributes } from "react";
import {
  formatJsNumberForEdit,
  formatNumberInputVi,
  parseNumberInputVi,
} from "../utils/number-input-vi";

type FormattedNumberInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "value" | "onChange"
> & {
  value: string;
  onValueChange: (nextJsNumericString: string) => void;
};

export function FormattedNumberInput({
  value,
  onValueChange,
  className = "",
  ...rest
}: FormattedNumberInputProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const displayValue = formatJsNumberForEdit(value);

  return (
    <input
      ref={inputRef}
      type="text"
      inputMode="decimal"
      value={displayValue}
      onChange={(e) => {
        const rawVal = e.target.value;
        const cursorPos = e.target.selectionStart ?? rawVal.length;
        const tokensBeforeCursor = rawVal
          .slice(0, cursorPos)
          .replace(/\./g, "")
          .replace(/[^\d,]/g, "").length;
        const formatted = formatNumberInputVi(rawVal);
        onValueChange(parseNumberInputVi(formatted));
        requestAnimationFrame(() => {
          const input = inputRef.current;
          if (!input) return;
          let seen = 0;
          let nextPos = formatted.length;
          for (let i = 0; i < formatted.length; i++) {
            if (formatted[i] !== ".") seen++;
            if (seen >= tokensBeforeCursor) {
              nextPos = i + 1;
              break;
            }
          }
          if (tokensBeforeCursor === 0) nextPos = 0;
          input.setSelectionRange(nextPos, nextPos);
        });
      }}
      className={`tabular-nums ${className}`}
      {...rest}
    />
  );
}
