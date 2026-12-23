"use client";

import { useRef, useState, type ReactNode } from "react";
import { Bold, Italic, List, ListOrdered, Eye, Pencil } from "lucide-react";

/**
 * Renders a safe subset of inline Markdown (**bold**, *italic*) as React nodes.
 * Zero dangerouslySetInnerHTML, zero external dependencies.
 */
function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let partIndex = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${partIndex}`} className="font-semibold text-on-surface">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("*") && token.endsWith("*") && token.length > 2) {
      nodes.push(
        <em key={`${keyPrefix}-i-${partIndex}`} className="italic">
          {token.slice(1, -1)}
        </em>,
      );
    } else {
      nodes.push(token);
    }
    lastIndex = pattern.lastIndex;
    partIndex += 1;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

type DescriptionBlock =
  | { type: "paragraph"; lines: string[] }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] };

function parseBlocks(text: string): DescriptionBlock[] {
  const rawLines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: DescriptionBlock[] = [];
  let currentUl: string[] | null = null;
  let currentOl: string[] | null = null;
  let currentParagraph: string[] | null = null;

  const flushAll = () => {
    if (currentUl) {
      blocks.push({ type: "ul", items: currentUl });
      currentUl = null;
    }
    if (currentOl) {
      blocks.push({ type: "ol", items: currentOl });
      currentOl = null;
    }
    if (currentParagraph) {
      blocks.push({ type: "paragraph", lines: currentParagraph });
      currentParagraph = null;
    }
  };

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushAll();
      continue;
    }

    const ulMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    if (ulMatch) {
      if (currentOl || currentParagraph) flushAll();
      if (!currentUl) currentUl = [];
      currentUl.push(ulMatch[1]);
      continue;
    }

    const olMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (olMatch) {
      if (currentUl || currentParagraph) flushAll();
      if (!currentOl) currentOl = [];
      currentOl.push(olMatch[1]);
      continue;
    }

    if (currentUl || currentOl) flushAll();
    if (!currentParagraph) currentParagraph = [];
    currentParagraph.push(trimmed);
  }

  flushAll();
  return blocks;
}

interface FormattedDescriptionProps {
  text: string;
  className?: string;
}

export function FormattedDescription({ text, className = "" }: FormattedDescriptionProps) {
  const blocks = parseBlocks(text);
  if (blocks.length === 0) return null;

  return (
    <div className={`space-y-1.5 text-sm leading-relaxed text-on-surface-variant text-pretty ${className}`}>
      {blocks.map((block, blockIdx) => {
        if (block.type === "ul") {
          return (
            <ul key={`ul-${blockIdx}`} className="list-disc space-y-1 pl-5">
              {block.items.map((item, itemIdx) => (
                <li key={`ul-${blockIdx}-${itemIdx}`}>
                  {renderInline(item, `ul-${blockIdx}-${itemIdx}`)}
                </li>
              ))}
            </ul>
          );
        }
        if (block.type === "ol") {
          return (
            <ol key={`ol-${blockIdx}`} className="list-decimal space-y-1 pl-5">
              {block.items.map((item, itemIdx) => (
                <li key={`ol-${blockIdx}-${itemIdx}`}>
                  {renderInline(item, `ol-${blockIdx}-${itemIdx}`)}
                </li>
              ))}
            </ol>
          );
        }
        return (
          <p key={`p-${blockIdx}`} className="text-pretty">
            {block.lines.map((line, lineIdx) => (
              <span key={`p-${blockIdx}-${lineIdx}`}>
                {lineIdx > 0 ? <br /> : null}
                {renderInline(line, `p-${blockIdx}-${lineIdx}`)}
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
}

interface FormattedDescriptionEditorProps {
  id?: string;
  label: string;
  value: string;
  onChange: (nextValue: string) => void;
  disabled?: boolean;
  placeholder?: string;
  rows?: number;
  maxLength?: number;
}

export function FormattedDescriptionEditor({
  id,
  label,
  value,
  onChange,
  disabled = false,
  placeholder,
  rows = 4,
  maxLength = 3000,
}: FormattedDescriptionEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [mode, setMode] = useState<"edit" | "preview">("edit");

  const applyWrap = (prefix: string, suffix: string, fallbackText: string) => {
    const el = textareaRef.current;
    if (!el || disabled) return;
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const selected = value.slice(start, end) || fallbackText;
    const next = `${value.slice(0, start)}${prefix}${selected}${suffix}${value.slice(end)}`;
    if (next.length > maxLength) return;
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + prefix.length, start + prefix.length + selected.length);
    });
  };

  const applyLinePrefix = (kind: "ul" | "ol") => {
    const el = textareaRef.current;
    if (!el || disabled) return;
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const lineStart = value.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
    const lineEndIdx = value.indexOf("\n", end);
    const lineEnd = lineEndIdx === -1 ? value.length : lineEndIdx;
    const segment = value.slice(lineStart, lineEnd);
    const lines = segment ? segment.split("\n") : [""];
    const formatted = lines
      .map((line, index) => {
        const cleaned = line.replace(/^\s*(?:[-*•]|\d+\.)\s+/, "");
        if (kind === "ul") return `- ${cleaned}`;
        return `${index + 1}. ${cleaned}`;
      })
      .join("\n");
    const next = `${value.slice(0, lineStart)}${formatted}${value.slice(lineEnd)}`;
    if (next.length > maxLength) return;
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(lineStart, lineStart + formatted.length);
    });
  };

  return (
    <div className="space-y-1.5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="block text-xs font-bold text-[#24473d]">
          {label}
        </label>
        <div className="inline-flex items-center rounded-lg border border-[#d8cbb6] bg-[#fbf8f2] p-0.5">
          <button
            type="button"
            onClick={() => setMode("edit")}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
              mode === "edit"
                ? "bg-white text-[#24473d] shadow-xs"
                : "text-[#69726b] hover:text-[#17201b]"
            }`}
          >
            <Pencil className="h-3.5 w-3.5" />
            <span>Soạn thảo</span>
          </button>
          <button
            type="button"
            onClick={() => setMode("preview")}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
              mode === "preview"
                ? "bg-white text-[#24473d] shadow-xs"
                : "text-[#69726b] hover:text-[#17201b]"
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            <span>Xem trước</span>
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-[#d8cbb6] bg-white focus-within:border-[#24473d] focus-within:ring-2 focus-within:ring-[#24473d]/10">
        {mode === "edit" && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#efe8dc] bg-[#fbf8f2] px-2.5 py-1.5">
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={disabled}
                onClick={() => applyWrap("**", "**", "văn bản in đậm")}
                title="In đậm (**văn bản**)"
                aria-label="In đậm"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#24473d] hover:bg-[#efe8dc] disabled:opacity-40 cursor-pointer transition"
              >
                <Bold className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => applyWrap("*", "*", "văn bản in nghiêng")}
                title="In nghiêng (*văn bản*)"
                aria-label="In nghiêng"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#24473d] hover:bg-[#efe8dc] disabled:opacity-40 cursor-pointer transition"
              >
                <Italic className="h-4 w-4" />
              </button>
              <span className="mx-1 h-4 w-px bg-[#d8cbb6]" aria-hidden="true" />
              <button
                type="button"
                disabled={disabled}
                onClick={() => applyLinePrefix("ul")}
                title="Danh sách gạch đầu dòng (- mục)"
                aria-label="Danh sách gạch đầu dòng"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#24473d] hover:bg-[#efe8dc] disabled:opacity-40 cursor-pointer transition"
              >
                <List className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => applyLinePrefix("ol")}
                title="Danh sách đánh số (1. mục)"
                aria-label="Danh sách đánh số"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#24473d] hover:bg-[#efe8dc] disabled:opacity-40 cursor-pointer transition"
              >
                <ListOrdered className="h-4 w-4" />
              </button>
            </div>
            <span className="text-xs text-[#69726b] tabular-nums">
              {value.length}/{maxLength}
            </span>
          </div>
        )}

        {mode === "edit" ? (
          <textarea
            id={id}
            ref={textareaRef}
            rows={rows}
            maxLength={maxLength}
            value={value}
            disabled={disabled}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            className="w-full resize-y bg-white px-3.5 py-2.5 text-sm leading-relaxed text-[#17201b] focus:outline-none disabled:opacity-60"
          />
        ) : (
          <div className="min-h-[104px] bg-[#fcfaf6] px-3.5 py-2.5">
            {value.trim() ? (
              <FormattedDescription text={value} className="text-[#4a524d]" />
            ) : (
              <p className="text-sm italic text-[#8a908c]">Chưa có nội dung mô tả để xem trước.</p>
            )}
          </div>
        )}
      </div>

      <p className="text-xs text-[#69726b] text-pretty">
        Hỗ trợ **in đậm**, *in nghiêng*, gạch đầu dòng (- ...) và xuống dòng.
      </p>
    </div>
  );
}
