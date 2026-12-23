import Swal from "sweetalert2";

/**
 * Prevents typographic orphans (isolated words on trailing lines)
 * by joining the last two words of each sentence or line with a non-breaking space (\u00A0).
 */
export function preventOrphans(text: string): string {
  if (!text || typeof text !== "string") return text;
  // Preserve HTML markup as-is
  if (/<[a-z][\s\S]*>/i.test(text)) return text;
  return text
    .split("\n")
    .map((line) => {
      const trimmed = line.trimEnd();
      if (!trimmed.includes(" ")) return line;
      return trimmed.replace(/\s+([^\s]+)$/, "\u00A0$1");
    })
    .join("\n");
}

/* =====================================================================
   SHARED SWEETALERT2 STYLING TOKENS (HOSPITALITY LUXURY STANDARD)
   ===================================================================== */
export const SWAL_BASE_POPUP_CLASS =
  "relative rounded-[28px] sm:rounded-[32px] bg-white p-6 sm:p-8 md:p-9 shadow-[0_25px_60px_-15px_rgba(0,0,0,0.18)] border border-[#ebd9b8]/60 max-h-[90vh] flex flex-col my-auto overflow-hidden";

export const SWAL_POPUP_STANDARD =
  `${SWAL_BASE_POPUP_CLASS} w-[94vw] sm:w-[90vw] max-w-[480px]`;

export const SWAL_POPUP_MEDIUM =
  `${SWAL_BASE_POPUP_CLASS} w-[94vw] sm:w-[90vw] max-w-xl`;

export const SWAL_POPUP_LARGE =
  `${SWAL_BASE_POPUP_CLASS} w-[94vw] sm:w-[90vw] md:max-w-2xl`;

export const SWAL_TITLE_CLASS =
  "text-xl sm:text-2xl md:text-[26px] font-black text-gray-900 text-center mb-2 mt-0.5 tracking-tight shrink-0 text-balance leading-snug max-w-[36ch] mx-auto";

export const SWAL_HTML_CONTAINER_CLASS =
  "text-sm sm:text-base font-normal text-gray-600 text-center leading-relaxed max-h-[58vh] overflow-y-auto pr-1 focus:outline-none custom-scrollbar w-full max-w-[52ch] mx-auto !m-0 !mt-1.5 !mb-1 text-pretty [text-wrap:pretty]";

export const SWAL_HTML_CONTAINER_LEFT_CLASS =
  "text-sm sm:text-base font-normal text-gray-600 !text-left leading-relaxed max-h-[58vh] overflow-y-auto pr-1 focus:outline-none custom-scrollbar w-full max-w-none !m-0 !mt-2.5 !mb-1 text-pretty [text-wrap:pretty]";

export const SWAL_CONFIRM_BTN_CLASS =
  "inline-flex h-11 min-h-[44px] sm:h-12 sm:min-h-[48px] items-center justify-center gap-2 rounded-xl sm:rounded-2xl bg-gradient-to-r from-emerald-600 via-emerald-600 to-teal-700 hover:from-emerald-500 hover:to-teal-600 active:scale-[0.98] px-7 sm:px-8 text-sm sm:text-base font-black text-white shadow-md shadow-emerald-700/25 transition-all duration-150 cursor-pointer mx-1.5 min-w-[120px] select-none focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0";

export const SWAL_DANGER_BTN_CLASS =
  "inline-flex h-11 min-h-[44px] sm:h-12 sm:min-h-[48px] items-center justify-center gap-2 rounded-xl sm:rounded-2xl bg-gradient-to-r from-red-600 to-rose-700 hover:from-red-500 hover:to-rose-600 active:scale-[0.98] px-7 sm:px-8 text-sm sm:text-base font-black text-white shadow-md shadow-red-500/25 transition-all duration-150 cursor-pointer mx-1.5 min-w-[120px] select-none focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0";

export const SWAL_CANCEL_BTN_CLASS =
  "inline-flex h-11 min-h-[44px] sm:h-12 sm:min-h-[48px] items-center justify-center gap-2 rounded-xl sm:rounded-2xl border border-gray-200 bg-gray-50/90 hover:bg-gray-100 hover:border-gray-300 active:scale-[0.98] px-6 sm:px-7 text-sm sm:text-base font-bold text-gray-700 hover:text-gray-900 shadow-2xs transition-all duration-150 cursor-pointer mx-1.5 min-w-[100px] select-none focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0";

export const SWAL_ACTIONS_CLASS =
  "flex flex-wrap sm:flex-nowrap items-center justify-center gap-3 pt-4 sm:pt-5 shrink-0 border-t border-gray-100 w-full mt-4";

export const SwalVietSage = Swal.mixin({
  customClass: {
    popup: SWAL_POPUP_STANDARD,
    title: SWAL_TITLE_CLASS,
    htmlContainer: SWAL_HTML_CONTAINER_CLASS,
    confirmButton: SWAL_CONFIRM_BTN_CLASS,
    cancelButton: SWAL_CANCEL_BTN_CLASS,
    actions: SWAL_ACTIONS_CLASS,
  },
  buttonsStyling: false,
  reverseButtons: false,
  focusConfirm: false,
  focusCancel: false,
  focusDeny: false,
  backdrop: "rgba(15, 26, 23, 0.28)",
  willOpen: () => {
    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  },
  didOpen: () => {
    if (typeof document !== "undefined") {
      const activeEl = document.activeElement as HTMLElement | null;
      if (
        activeEl &&
        (activeEl.classList.contains("swal2-confirm") ||
          activeEl.classList.contains("swal2-cancel") ||
          activeEl.tagName === "BUTTON")
      ) {
        activeEl.blur();
      }
    }
  },
});

const TRUSTED_ALERT_HTML = Symbol("trustedAlertHtml");

export type TrustedAlertHtml = {
  readonly html: string;
  readonly [TRUSTED_ALERT_HTML]: true;
};

export function trustedAlertHtml(html: string): TrustedAlertHtml {
  return { html, [TRUSTED_ALERT_HTML]: true };
}

function isTrustedAlertHtml(value: unknown): value is TrustedAlertHtml {
  return (
    typeof value === "object" &&
    value !== null &&
    TRUSTED_ALERT_HTML in value &&
    (value as TrustedAlertHtml)[TRUSTED_ALERT_HTML] === true
  );
}

const VALID_SUPPORT_REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

export function extractErrorRequestId(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const rec = value as Record<string, unknown>;
  const direct = rec.requestId;
  if (typeof direct === "string" && VALID_SUPPORT_REQUEST_ID_PATTERN.test(direct.trim())) {
    return direct.trim();
  }
  const headers = rec.headers as { get?: (key: string) => string | null } | undefined;
  const fromHeader = typeof headers?.get === "function" ? headers.get("x-request-id") : null;
  if (typeof fromHeader === "string" && VALID_SUPPORT_REQUEST_ID_PATTERN.test(fromHeader.trim())) {
    return fromHeader.trim();
  }
  const data = rec.data;
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const dataRec = data as Record<string, unknown>;
    if (
      typeof dataRec.requestId === "string" &&
      VALID_SUPPORT_REQUEST_ID_PATTERN.test(dataRec.requestId.trim())
    ) {
      return dataRec.requestId.trim();
    }
    const nested = dataRec.data;
    if (nested && typeof nested === "object" && !Array.isArray(nested)) {
      const nestedId = (nested as Record<string, unknown>).requestId;
      if (
        typeof nestedId === "string" &&
        VALID_SUPPORT_REQUEST_ID_PATTERN.test(nestedId.trim())
      ) {
        return nestedId.trim();
      }
    }
  }
  return null;
}

export function formatErrorLookupCode(requestId: string | null): string | null {
  if (!requestId || !VALID_SUPPORT_REQUEST_ID_PATTERN.test(requestId)) return null;
  const compact = requestId.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return compact.length >= 6 ? `VS-${compact.slice(0, 8)}` : null;
}

export function resolveAlertContent(
  value: unknown,
  formatAsError = false,
): { text?: string; html?: string } {
  if (isTrustedAlertHtml(value)) return { html: value.html };
  const text = extractErrorMessage(value);
  const orphanSafe = preventOrphans(text);
  if (!formatAsError) return { text: orphanSafe };
  const formatted = formatAlertErrorMessage(orphanSafe);
  const lookupCode = formatErrorLookupCode(extractErrorRequestId(value));
  if (!lookupCode) return { html: formatted };
  return {
    html: `${formatted}<div class="mt-3 flex justify-center"><span class="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1 font-mono text-xs font-semibold text-gray-600 whitespace-nowrap">Mã tra cứu: ${escapeHtml(lookupCode)}</span></div>`,
  };
}

export interface AlertOptions {
  timer?: number | false;
  confirmButtonText?: string;
  showCancelButton?: boolean;
  cancelButtonText?: string;
  reverseButtons?: boolean;
  customClass?: {
    popup?: string;
    title?: string;
    htmlContainer?: string;
    confirmButton?: string;
    cancelButton?: string;
    actions?: string;
  };
}

export function showSuccessAlert(
  title: string,
  messageOrHtml: string | TrustedAlertHtml,
  options?: AlertOptions,
) {
  const content = resolveAlertContent(messageOrHtml);
  const isHtml = "html" in content;
  const timer =
    options?.timer === false
      ? undefined
      : options?.timer !== undefined
        ? options.timer
        : isHtml
          ? 3500
          : 2000;
  const timerProgressBar = timer !== undefined;
  return SwalVietSage.fire({
    titleText: preventOrphans(title),
    ...content,
    icon: "success",
    timer,
    timerProgressBar,
    showConfirmButton: true,
    confirmButtonText: options?.confirmButtonText ?? "OK",
    showCancelButton: options?.showCancelButton ?? false,
    cancelButtonText: options?.cancelButtonText ?? "Hủy bỏ",
    reverseButtons: options?.reverseButtons ?? false,
    customClass: {
      popup: options?.customClass?.popup ?? (isHtml ? SWAL_POPUP_MEDIUM : SWAL_POPUP_STANDARD),
      title: options?.customClass?.title ?? SWAL_TITLE_CLASS,
      htmlContainer:
        options?.customClass?.htmlContainer ??
        (isHtml ? SWAL_HTML_CONTAINER_LEFT_CLASS : SWAL_HTML_CONTAINER_CLASS),
      confirmButton: options?.customClass?.confirmButton ?? SWAL_CONFIRM_BTN_CLASS,
      cancelButton: options?.customClass?.cancelButton ?? SWAL_CANCEL_BTN_CLASS,
      actions: options?.customClass?.actions ?? SWAL_ACTIONS_CLASS,
    },
  });
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function formatTextContent(raw: string): string {
  if (!raw) return "";
  // 1. Mark quoted substrings
  let marked = raw.replace(/['"']([^'"']+)['"']/g, (_match, inner) => {
    return `___HL_QUOTE___${inner}___HL_END___`;
  });

  // 2. Mark date ranges or dates (YYYY-MM-DD or DD/MM/YYYY)
  marked = marked.replace(/\b(\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4})\b/g, (_match, date) => {
    return `___HL_DATE___${date}___HL_END___`;
  });

  // 3. Mark uppercase codes like [DEU], [ERR_123], DEU
  marked = marked.replace(/\b([A-Z]{3,4}_\w+|[A-Z]{3,4})\b/g, (match) => {
    if (
      ["DEU", "VNM", "USA", "CHN", "KOR", "JPN", "RUS", "IND", "GBR", "FRA", "AUS", "SGP"].includes(
        match,
      ) ||
      match.startsWith("ERR_")
    ) {
      return `___HL_CODE___${match}___HL_END___`;
    }
    return match;
  });

  // 4. Escape HTML
  let escaped = escapeHtml(marked);

  // 5. Restore highlights with styled tags
  escaped = escaped.replace(/___HL_QUOTE___(.*?)___HL_END___/g, (_m, content) => {
    return `<span class="inline-block px-2 py-0.5 mx-0.5 rounded-lg font-bold text-gray-800 bg-gray-50 border border-gray-200 shadow-2xs text-sm sm:text-base">${content}</span>`;
  });

  escaped = escaped.replace(/___HL_DATE___(.*?)___HL_END___/g, (_m, date) => {
    return `<span class="inline-block px-2 py-0.5 mx-0.5 rounded-lg font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 text-sm sm:text-base">${date}</span>`;
  });

  escaped = escaped.replace(/___HL_CODE___(.*?)___HL_END___/g, (_m, code) => {
    return `<span class="inline-block px-2 py-0.5 mx-0.5 rounded font-mono text-xs sm:text-sm font-bold text-rose-700 bg-rose-50 border border-rose-200">${code}</span>`;
  });

  return escaped;
}

export interface BatchResultErrorItem {
  room?: string;
  name?: string;
  label?: string;
  message: string;
}

export function formatBatchResultHtml(options: {
  total?: number;
  success: number;
  failed?: number;
  errors: Array<BatchResultErrorItem | string>;
  guidance?: string;
  itemTypeLabel?: string;
}): string {
  const {
    success = 0,
    errors = [],
    guidance,
    itemTypeLabel = "khách",
  } = options;

  const failedCount = options.failed ?? errors.length;
  const totalCount = options.total ?? (success + failedCount);

  const parsedItems: BatchResultErrorItem[] = errors.map((err) => {
    if (typeof err !== "string") return err;
    const str = err.trim();
    const roomMatch = str.match(
      /^(?:[-*•\d+.]\s*)?Phòng\s+([^\s(:—]+)(?:\s*\(([^)]+)\))?\s*:\s*(.*)$/i,
    );
    if (roomMatch) {
      return {
        room: roomMatch[1].trim(),
        name: roomMatch[2]?.trim(),
        message: roomMatch[3].trim(),
      };
    }
    const labelMatch = str.match(
      /^(?:[-*•\d+.]\s*)?((?:Bản khai báo|Dòng|Mục|Hồ sơ|Khách|Lỗi)\s+[^:]+)\s*:\s*(.*)$/i,
    );
    if (labelMatch) {
      return {
        label: labelMatch[1].trim(),
        message: labelMatch[2].trim(),
      };
    }
    const genericMatch = str.match(/^(?:[-*•\d+.]\s*)?([^:]{2,30})\s*:\s*(.*)$/);
    if (genericMatch) {
      return {
        label: genericMatch[1].trim(),
        message: genericMatch[2].trim(),
      };
    }
    return {
      message: str.replace(/^[-*•\d+.]\s*/, ""),
    };
  });

  let html = `<div class="w-full text-left space-y-3.5 font-sans">`;

  // 1. Metric summary cards
  html += `  <div class="grid grid-cols-3 gap-2.5 sm:gap-3.5 text-center select-none">`;
  html += `    <div class="flex flex-col items-center justify-center p-3 sm:p-4 rounded-2xl bg-emerald-50/90 border border-emerald-200/90 shadow-2xs">`;
  html += `      <span class="text-xs sm:text-sm font-bold uppercase tracking-wider text-emerald-800">Thành công</span>`;
  html += `      <span class="text-2xl sm:text-3xl font-black text-emerald-900 mt-1">${success}</span>`;
  html += `    </div>`;
  html += `    <div class="flex flex-col items-center justify-center p-3 sm:p-4 rounded-2xl bg-rose-50/90 border border-rose-200/90 shadow-2xs">`;
  html += `      <span class="text-xs sm:text-sm font-bold uppercase tracking-wider text-rose-800">Lỗi / Từ chối</span>`;
  html += `      <span class="text-2xl sm:text-3xl font-black text-rose-900 mt-1">${failedCount}</span>`;
  html += `    </div>`;
  html += `    <div class="flex flex-col items-center justify-center p-3 sm:p-4 rounded-2xl bg-slate-50/90 border border-slate-200/90 shadow-2xs">`;
  html += `      <span class="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-700">Tổng cộng</span>`;
  html += `      <span class="text-2xl sm:text-3xl font-black text-slate-900 mt-1">${totalCount} <span class="text-xs sm:text-sm font-medium text-slate-600">${itemTypeLabel}</span></span>`;
  html += `    </div>`;
  html += `  </div>`;

  // 2. Error list header & container
  if (parsedItems.length > 0) {
    html += `  <div class="space-y-2.5 pt-1">`;
    html += `    <div class="flex items-center justify-between px-1">`;
    html += `      <div class="flex items-center gap-2 text-sm sm:text-base font-bold text-slate-900">`;
    html += `        <span class="inline-flex h-2.5 w-2.5 rounded-full bg-rose-500"></span>`;
    html += `        <span>Chi tiết lỗi (${parsedItems.length} ${itemTypeLabel}):</span>`;
    html += `      </div>`;
    if (parsedItems.length > 3) {
      html += `      <span class="text-xs sm:text-sm font-medium text-gray-600 bg-gray-50 px-2.5 py-0.5 rounded-full">Cuộn để xem hết</span>`;
    }
    html += `    </div>`;

    // Scrollable error items
    html += `    <div class="max-h-[42vh] overflow-y-auto space-y-2.5 pr-1 custom-scrollbar">`;

    for (let idx = 0; idx < parsedItems.length; idx++) {
      const item = parsedItems[idx];
      html += `      <div class="rounded-2xl border border-rose-200/90 bg-rose-50/60 p-3.5 sm:p-4 hover:bg-rose-50/90 transition-colors shadow-2xs space-y-1.5">`;

      if (item.room || item.name || item.label) {
        html += `        <div class="flex items-center gap-2 flex-wrap mb-1">`;
        if (item.room) {
          html += `          <span class="inline-flex items-center px-3 py-1 rounded-lg text-xs sm:text-sm font-black bg-rose-100 text-rose-700 border border-rose-200">`;
          html += `            Phòng ${escapeHtml(item.room)}`;
          html += `          </span>`;
        }
        if (item.label && !item.room) {
          html += `          <span class="inline-flex items-center px-3 py-1 rounded-lg text-xs sm:text-sm font-black bg-gray-100 text-gray-800 border border-gray-300">`;
          html += `            ${escapeHtml(item.label)}`;
          html += `          </span>`;
        }
        if (item.name) {
          html += `          <span class="font-bold text-gray-800 text-sm sm:text-base">`;
          html += `            ${escapeHtml(item.name)}`;
          html += `          </span>`;
        }
        html += `        </div>`;
      }

      html += `        <p class="text-sm sm:text-base text-gray-600 leading-relaxed font-normal pl-0.5">`;
      html += `          ${formatTextContent(item.message)}`;
      html += `        </p>`;
      html += `      </div>`;
    }

    html += `    </div>`;
    html += `  </div>`;
  }

  // 3. Guidance footer
  if (guidance) {
    html += `  <div class="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 p-3.5 sm:p-4 text-amber-900 shadow-2xs">`;
    html += `    <span class="text-lg shrink-0 select-none mt-0.5">💡</span>`;
    html += `    <div class="text-sm sm:text-base font-medium leading-relaxed">`;
    html += `      <span class="font-bold text-amber-800">Hướng dẫn: </span>`;
    html += `      <span>${escapeHtml(guidance)}</span>`;
    html += `    </div>`;
    html += `  </div>`;
  }

  html += `</div>`;
  return html;
}

function isRawServerHtmlString(text: string): boolean {
  const lower = text.toLowerCase().trim();
  return (
    lower.startsWith("<") &&
    (lower.includes("<!doctype") ||
      lower.includes("<html") ||
      lower.includes("<head") ||
      lower.includes("<body") ||
      lower.includes("class=\"be_vietnam_pro_") ||
      lower.includes("/_next/static/"))
  );
}

export function formatAlertErrorMessage(raw: string): string {
  if (!raw || typeof raw !== "string") {
    return `<p class="text-center text-gray-600">Đã xảy ra lỗi không xác định.</p>`;
  }

  let text = raw.trim();
  if (isRawServerHtmlString(text)) {
    text = "Máy chủ gặp sự cố xử lý yêu cầu hoặc đường dẫn không khả dụng. Vui lòng thử lại sau.";
  }
  if (!text) {
    return `<p class="text-center text-gray-600">Đã xảy ra lỗi không xác định.</p>`;
  }

  // 1. Extract guidance / advice at the end
  let guidance: string | undefined = undefined;
  const guidanceMatch = text.match(
    /(?:^|[.;,\n]\s*)(?:(?:\b(?:Vui lòng|Xin vui lòng|Lưu ý|Gợi ý|Hướng dẫn)\b[:\s]*))(.*)$/i,
  );
  if (guidanceMatch) {
    const fullGuidance = guidanceMatch[0].replace(/^[.;,\n]\s*/, "").trim();
    const remaining = text
      .slice(0, guidanceMatch.index)
      .trim()
      .replace(/[,;.]\s*$/, "");
    if (remaining.length > 0) {
      guidance = fullGuidance;
      text = remaining;
    }
  }

  // 2. Batch summary pattern (e.g. "Thành công: 0/17 khách.\n\nLỗi:\nPhòng 1054...")
  const batchMatch = text.match(
    /(?:^|\n)\s*(?:Thành công|Đã gửi thành công)\s*:\s*(\d+)(?:\s*\/\s*(\d+))?\s*(?:khách|mục|hồ sơ|bản ghi)?/i,
  );
  if (batchMatch) {
    const successCount = parseInt(batchMatch[1], 10);
    const totalCount = batchMatch[2] ? parseInt(batchMatch[2], 10) : undefined;
    const errorSection = text
      .slice(batchMatch.index! + batchMatch[0].length)
      .replace(/^[\s.:\n]*Lỗi:?[\s\n]*/i, "")
      .trim();
    const errorLines = errorSection
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !/^(?:Lỗi|Thất bại):?$/i.test(l));

    return formatBatchResultHtml({
      total: totalCount,
      success: successCount,
      errors: errorLines,
      guidance,
      itemTypeLabel: "khách",
    });
  }

  // 3. Grouped error patterns: "Bản khai báo X:", "Hồ sơ X:", "Dòng X:", "Lỗi X:", "Mục X:" at line starts
  const prefixGroupPattern =
    /(?:^|\n)\s*(?:Bản khai báo|Hồ sơ|Dòng|Lỗi|Mục)\s+(\d+|[A-Za-z0-9_-]+)\s*:/i;
  if (prefixGroupPattern.test(text)) {
    const chunks = text
      .split(
        /(?:,\s*|\.\s+|\n+|;\s*)(?=(?:Bản khai báo|Hồ sơ|Dòng|Lỗi|Mục)\s*(?:\d+|[A-Za-z0-9_-]+)\s*:)/i,
      )
      .map((c) => c.trim())
      .filter(Boolean);

    const groups = new Map<string, string[]>();
    for (const chunk of chunks) {
      const match = chunk.match(
        /^((?:Bản khai báo|Hồ sơ|Dòng|Lỗi|Mục)\s*(?:\d+|[A-Za-z0-9_-]+))\s*:\s*([\s\S]*)$/i,
      );
      if (match) {
        const groupLabel = match[1].trim();
        const itemMsg = match[2]
          .trim()
          .replace(/^[,;.]\s*/, "")
          .replace(/[,;.]\s*$/, "");
        if (!groups.has(groupLabel)) groups.set(groupLabel, []);
        if (itemMsg) groups.get(groupLabel)!.push(itemMsg);
      } else {
        const defaultKey =
          groups.size > 0 ? Array.from(groups.keys()).pop()! : "Chi tiết lỗi";
        if (!groups.has(defaultKey)) groups.set(defaultKey, []);
        groups.get(defaultKey)!.push(chunk);
      }
    }

    let html = `<div class="space-y-3.5 text-left text-base sm:text-lg leading-relaxed text-gray-600 max-h-[52vh] overflow-y-auto pr-1 custom-scrollbar">`;

    for (const [groupLabel, items] of groups.entries()) {
      html += `<div class="rounded-2xl border border-rose-200/90 bg-rose-50/60 p-4 sm:p-5 space-y-3 shadow-2xs">`;
      html += `  <div class="flex items-center gap-2.5 font-bold text-rose-800 text-base sm:text-lg">`;
      html += `    <span class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-700 text-xs sm:text-sm font-black">!</span>`;
      html += `    <span>${escapeHtml(groupLabel)}</span>`;
      html += `  </div>`;

      if (items.length === 1) {
        html += `  <p class="text-rose-900 pl-8 text-base sm:text-[17px] leading-relaxed">${formatTextContent(items[0])}</p>`;
      } else {
        html += `  <ul class="space-y-2.5 pl-3.5">`;
        for (const item of items) {
          html += `    <li class="flex items-start gap-3 text-rose-900 text-base sm:text-[17px]">`;
          html += `      <span class="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500"></span>`;
          html += `      <span class="leading-relaxed">${formatTextContent(item)}</span>`;
          html += `    </li>`;
        }
        html += `  </ul>`;
      }
      html += `</div>`;
    }

    if (guidance) {
      html += `<div class="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 p-3.5 sm:p-4 text-amber-900 shadow-2xs">`;
      html += `  <span class="text-lg shrink-0 select-none mt-0.5">💡</span>`;
      html += `  <div class="text-sm sm:text-base font-medium leading-relaxed">`;
      html += `    <span class="font-bold text-amber-800">Hướng dẫn: </span>`;
      html += `    <span>${escapeHtml(guidance)}</span>`;
      html += `  </div>`;
      html += `</div>`;
    }

    html += `</div>`;
    return html;
  }

  // 4. Bullet points or line-breaks
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const isBulletList =
    lines.length > 1 && lines.some((l) => /^[-*•\d+.]\s+/.test(l));

  if (isBulletList) {
    let title: string | null = null;
    let itemLines = lines;
    if (!/^[-*•]|\d+[.)]/.test(lines[0])) {
      title = lines[0].replace(/:\s*$/, "");
      itemLines = lines.slice(1);
    }

    let html = `<div class="space-y-3.5 text-left text-base sm:text-lg leading-relaxed text-gray-600 max-h-[52vh] overflow-y-auto pr-1 custom-scrollbar">`;
    html += `<div class="rounded-2xl border border-rose-200/90 bg-rose-50/60 p-4 sm:p-5 space-y-3 shadow-2xs">`;
    if (title) {
      html += `  <div class="flex items-center gap-2.5 font-bold text-rose-800 text-base sm:text-lg">`;
      html += `    <span class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-700 text-xs sm:text-sm font-black">!</span>`;
      html += `    <span>${escapeHtml(title)}</span>`;
      html += `  </div>`;
    }
    html += `<ul class="space-y-2.5 ${title ? "pl-3.5" : ""}">`;
    for (const line of itemLines) {
      const cleaned = line.replace(/^[-*•]\s+/, "").replace(/^\d+[.)]\s+/, "");
      html += `  <li class="flex items-start gap-3 text-rose-900 text-base sm:text-[17px]">`;
      html += `    <span class="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500"></span>`;
      html += `    <span>${formatTextContent(cleaned)}</span>`;
      html += `  </li>`;
    }
    html += `</ul></div>`;
    if (guidance) {
      html += `<div class="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 p-3.5 sm:p-4 text-amber-900 shadow-2xs">`;
      html += `  <span class="text-lg shrink-0 select-none mt-0.5">💡</span>`;
      html += `  <div class="text-sm sm:text-base font-medium leading-relaxed">`;
      html += `    <span class="font-bold text-amber-800">Hướng dẫn: </span>`;
      html += `    <span>${escapeHtml(guidance)}</span>`;
      html += `  </div></div>`;
    }
    html += `</div>`;
    return html;
  }

  // 5. Multiple lines without bullets (e.g. error lines)
  if (lines.length > 1) {
    let html = `<div class="space-y-2.5 text-left text-base sm:text-lg leading-relaxed text-gray-600 max-h-[52vh] overflow-y-auto pr-1 custom-scrollbar">`;
    for (const line of lines) {
      html += `<div class="rounded-2xl border border-rose-200/90 bg-rose-50/60 p-3.5 sm:p-4 text-rose-900 text-base sm:text-[17px] leading-relaxed shadow-2xs">`;
      html += `  <span>${formatTextContent(line)}</span>`;
      html += `</div>`;
    }
    if (guidance) {
      html += `<div class="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 p-3.5 sm:p-4 text-amber-900 shadow-2xs">`;
      html += `  <span class="text-lg shrink-0 select-none mt-0.5">💡</span>`;
      html += `  <div class="text-sm sm:text-base font-medium leading-relaxed">`;
      html += `    <span class="font-bold text-amber-800">Hướng dẫn: </span>`;
      html += `    <span>${escapeHtml(guidance)}</span>`;
      html += `  </div></div>`;
    }
    html += `</div>`;
    return html;
  }

  // 6. Semicolon-separated multiple items
  const semiItems = text.split(/;\s+/).map((s) => s.trim()).filter(Boolean);
  if (semiItems.length >= 2) {
    let html = `<div class="space-y-3.5 text-left text-base sm:text-lg leading-relaxed text-gray-600 max-h-[52vh] overflow-y-auto pr-1 custom-scrollbar">`;
    html += `<div class="rounded-2xl border border-rose-200/90 bg-rose-50/60 p-4 sm:p-5 space-y-2.5 shadow-2xs">`;
    html += `<ul class="space-y-2.5">`;
    for (const item of semiItems) {
      html += `  <li class="flex items-start gap-3 text-rose-900 text-base sm:text-[17px]">`;
      html += `    <span class="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500"></span>`;
      html += `    <span>${formatTextContent(item)}</span>`;
      html += `  </li>`;
    }
    html += `</ul></div>`;
    if (guidance) {
      html += `<div class="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 p-3.5 sm:p-4 text-amber-900 shadow-2xs">`;
      html += `  <span class="text-lg shrink-0 select-none mt-0.5">💡</span>`;
      html += `  <div class="text-sm sm:text-base font-medium leading-relaxed">`;
      html += `    <span class="font-bold text-amber-800">Hướng dẫn: </span>`;
      html += `    <span>${escapeHtml(guidance)}</span>`;
      html += `  </div></div>`;
    }
    html += `</div>`;
    return html;
  }

  // 7. Single / Simple message with guidance
  if (guidance) {
    let html = `<div class="space-y-3.5 text-left text-base sm:text-lg leading-relaxed text-gray-600">`;
    html += `<p class="text-center font-medium text-gray-800 text-base sm:text-lg max-w-[56ch] mx-auto text-pretty">${formatTextContent(text)}</p>`;
    html += `<div class="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 p-3.5 sm:p-4 text-amber-900 shadow-2xs">`;
    html += `  <span class="text-lg shrink-0 select-none mt-0.5">💡</span>`;
    html += `  <div class="text-sm sm:text-base font-medium leading-relaxed">`;
    html += `    <span class="font-bold text-amber-800">Hướng dẫn: </span>`;
    html += `    <span>${escapeHtml(guidance)}</span>`;
    html += `  </div></div></div>`;
    return html;
  }

  // 8. Pure single text
  return `<p class="text-center text-base sm:text-lg font-normal text-gray-600 leading-relaxed max-w-[56ch] mx-auto text-pretty">${formatTextContent(text)}</p>`;
}

const GENERIC_TECHNICAL_ERROR_CODES = new Set([
  "BAD_REQUEST",
  "Bad Request",
  "VALIDATION_ERROR",
  "UNAUTHORIZED",
  "Unauthorized",
  "FORBIDDEN",
  "Forbidden",
  "NOT_FOUND",
  "Not Found",
  "RECORD_NOT_FOUND",
  "CONFLICT",
  "Conflict",
  "BUSINESS_CONFLICT",
  "TOO_MANY_REQUESTS",
  "Too Many Requests",
  "INTERNAL_SERVER_ERROR",
  "Internal Server Error",
  "REQUEST_FAILED",
  "Request failed",
  "Backend unavailable",
  "Access token is required",
  "Unknown refresh error",
]);

function mapHttpStatusToVietnamese(status: number): string {
  if (status === 400 || status === 422) {
    return "Thông tin gửi lên chưa hợp lệ. Vui lòng kiểm tra lại.";
  }
  if (status === 401) {
    return "Phiên đăng nhập đã hết hạn hoặc chưa được xác thực. Vui lòng đăng nhập lại.";
  }
  if (status === 403) {
    return "Bạn không có quyền thực hiện thao tác này.";
  }
  if (status === 404) {
    return "Không tìm thấy dữ liệu hoặc tài nguyên yêu cầu.";
  }
  if (status === 408) {
    return "Kết nối tới máy chủ bị quá thời gian. Vui lòng thử lại.";
  }
  if (status === 409) {
    return "Dữ liệu đang bị xung đột hoặc vừa được cập nhật. Vui lòng tải lại và thử lại.";
  }
  if (status === 429) {
    return "Bạn thao tác quá nhanh. Vui lòng chờ giây lát rồi thử lại.";
  }
  return "Hệ thống đang gặp sự cố tạm thời. Vui lòng thử lại sau.";
}

export function isTechnicalErrorText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (isRawServerHtmlString(trimmed)) return true;
  if (GENERIC_TECHNICAL_ERROR_CODES.has(trimmed)) return true;
  if (/^[A-Z][A-Z0-9_]{2,}$/.test(trimmed)) return true;
  if (/^Request failed with status \d+$/i.test(trimmed)) return true;
  if (/^(Request timed out|Network request failed|Failed to fetch|Load failed|fetch failed|NetworkError)/i.test(trimmed)) {
    return true;
  }
  if (
    /PRISMA_|Prisma|Record to update not found|Foreign key constraint|Unique constraint|Invalid database request|Database (authentication|initialization|request) failed|A required database field is missing|Request validation failed|^(TypeError|ReferenceError|SyntaxError|RangeError|Error):|ECONNREFUSED|ENOTFOUND|ETIMEDOUT/i.test(
      trimmed,
    )
  ) {
    return true;
  }
  return false;
}

export function sanitizeUserFacingErrorMessage(
  raw: string,
  status?: number,
  fallback = "Đã xảy ra lỗi không xác định. Vui lòng thử lại.",
): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return typeof status === "number" && status >= 400 ? mapHttpStatusToVietnamese(status) : fallback;
  }

  if (isRawServerHtmlString(trimmed)) {
    return "Máy chủ gặp sự cố xử lý yêu cầu hoặc đường dẫn không khả dụng. Vui lòng thử lại sau.";
  }

  const statusMatch = /^Request failed with status (\d+)$/i.exec(trimmed);
  if (statusMatch) {
    return mapHttpStatusToVietnamese(Number(statusMatch[1]));
  }

  if (/^(Request timed out|ETIMEDOUT)/i.test(trimmed)) {
    return "Kết nối tới máy chủ bị quá thời gian. Vui lòng thử lại.";
  }

  if (/^(Network request failed|Failed to fetch|Load failed|fetch failed|NetworkError|ECONNREFUSED|ENOTFOUND)/i.test(trimmed)) {
    return "Không thể kết nối đến máy chủ. Vui lòng kiểm tra đường truyền mạng và thử lại.";
  }

  if (/^(Access token is required|UNAUTHORIZED|Unauthorized|AUTH_SESSION_INVALID|AUTH_REFRESH_EXPIRED|AUTH_REFRESH_INVALID)$/i.test(trimmed)) {
    return "Phiên đăng nhập đã hết hạn hoặc chưa được xác thực. Vui lòng đăng nhập lại.";
  }

  if (/^(FORBIDDEN|Forbidden|Permission denied)$/i.test(trimmed)) {
    return "Bạn không có quyền thực hiện thao tác này.";
  }

  if (/^(NOT_FOUND|Not Found|RECORD_NOT_FOUND)$/i.test(trimmed)) {
    return "Không tìm thấy dữ liệu hoặc tài nguyên yêu cầu.";
  }

  if (/^(CONFLICT|Conflict|BUSINESS_CONFLICT)$/i.test(trimmed)) {
    return "Dữ liệu đang bị xung đột hoặc vừa được cập nhật. Vui lòng tải lại và thử lại.";
  }

  if (/^(TOO_MANY_REQUESTS|Too Many Requests)$/i.test(trimmed)) {
    return "Bạn thao tác quá nhanh. Vui lòng chờ giây lát rồi thử lại.";
  }

  if (/^(BAD_REQUEST|Bad Request|VALIDATION_ERROR|Request validation failed)$/i.test(trimmed)) {
    return "Thông tin gửi lên chưa hợp lệ. Vui lòng kiểm tra lại.";
  }

  if (isTechnicalErrorText(trimmed)) {
    return typeof status === "number" && status >= 400
      ? mapHttpStatusToVietnamese(status)
      : "Hệ thống đang gặp sự cố tạm thời. Vui lòng thử lại sau.";
  }

  return trimmed;
}

function pickNestedUserMessage(value: unknown): string | undefined {
  if (!value || typeof value !== "object") return undefined;
  if (Array.isArray(value)) {
    const items = value
      .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      .map((item) => item.trim())
      .filter((item) => !isTechnicalErrorText(item));
    return items.length > 0 ? items.join("; ") : undefined;
  }

  const rec = value as Record<string, unknown>;
  const nestedData = rec.data;
  if (nestedData !== undefined) {
    const fromData = pickNestedUserMessage(nestedData);
    if (fromData) return fromData;
  }

  const nestedError = rec.error;
  if (nestedError && typeof nestedError === "object") {
    const fromErrorObj = pickNestedUserMessage(nestedError);
    if (fromErrorObj) return fromErrorObj;
  }

  for (const candidate of [rec.detail, rec.message, rec.errorMessage, rec.error]) {
    if (typeof candidate === "string" && candidate.trim()) {
      const trimmed = candidate.trim();
      if (!isTechnicalErrorText(trimmed)) return trimmed;
    } else if (Array.isArray(candidate)) {
      const joined = pickNestedUserMessage(candidate);
      if (joined) return joined;
    }
  }

  return undefined;
}

export function extractErrorMessage(
  value: unknown,
  fallback = "Đã xảy ra lỗi không xác định. Vui lòng thử lại.",
): string {
  if (!value) return fallback;
  if (typeof value === "string") {
    return sanitizeUserFacingErrorMessage(value, undefined, fallback);
  }
  if (typeof value === "object") {
    const rec = value as Record<string, unknown>;
    const responseObj =
      rec.response && typeof rec.response === "object"
        ? (rec.response as Record<string, unknown>)
        : undefined;
    const status =
      typeof rec.status === "number"
        ? rec.status
        : typeof responseObj?.status === "number"
          ? responseObj.status
          : undefined;

    const nested =
      pickNestedUserMessage(rec.data) ??
      pickNestedUserMessage(responseObj?.data) ??
      pickNestedUserMessage(rec);
    if (nested) return nested;

    if (value instanceof Error) {
      return sanitizeUserFacingErrorMessage(value.message, status, fallback);
    }
    if (typeof rec.message === "string" && rec.message.trim()) {
      return sanitizeUserFacingErrorMessage(rec.message, status, fallback);
    }
    if (typeof rec.detail === "string" && rec.detail.trim()) {
      return sanitizeUserFacingErrorMessage(rec.detail, status, fallback);
    }
    if (typeof rec.error === "string" && rec.error.trim()) {
      return sanitizeUserFacingErrorMessage(rec.error, status, fallback);
    }
    if (typeof status === "number" && status >= 400) {
      return mapHttpStatusToVietnamese(status);
    }
  }
  const raw = String(value).trim();
  return sanitizeUserFacingErrorMessage(raw, undefined, fallback);
}

export function showErrorAlert(title: string, messageOrError?: unknown) {
  const { html: htmlContent = "" } = resolveAlertContent(messageOrError, true);
  const isLarge =
    htmlContent.includes("grid-cols-") ||
    htmlContent.includes("max-h-") ||
    htmlContent.length > 350;

  return SwalVietSage.fire({
    titleText: preventOrphans(title),
    html: htmlContent,
    icon: "error",
    showConfirmButton: true,
    confirmButtonText: "OK",
    customClass: {
      popup: isLarge ? SWAL_POPUP_LARGE : SWAL_POPUP_MEDIUM,
      title: SWAL_TITLE_CLASS,
      htmlContainer: SWAL_HTML_CONTAINER_LEFT_CLASS,
      confirmButton: SWAL_CONFIRM_BTN_CLASS,
      cancelButton: SWAL_CANCEL_BTN_CLASS,
      actions: SWAL_ACTIONS_CLASS,
    },
  });
}

export interface ConfirmDialogOptions {
  title: string;
  text?: string;
  details?: readonly ConfirmDetail[];
  html?: string | TrustedAlertHtml;
  confirmText?: string;
  cancelText?: string;
  icon?: "warning" | "question" | "error" | "info";
  reverseButtons?: boolean;
  confirmVariant?: "primary" | "danger";
  popupSize?: "standard" | "medium" | "large";
}

export interface ConfirmDetail {
  label: string;
  value: string | number | null | undefined;
}

export function formatConfirmDetailsHtml(
  details: readonly ConfirmDetail[],
  notice?: string,
): string {
  const rows = details
    .filter(({ value }) => value != null && String(value).trim() !== "")
    .map(({ label, value }) => `
      <div class="vs-confirm-row">
        <dt>${escapeHtml(label)}</dt>
        <dd>${escapeHtml(String(value))}</dd>
      </div>`)
    .join("");
  return `<div class="vs-confirm-summary">
    ${rows ? `<dl>${rows}</dl>` : ""}
    ${notice ? `<p class="vs-confirm-notice">${escapeHtml(notice)}</p>` : ""}
  </div>`;
}

/* =====================================================================
   HOSPITALITY OPS RICH CONFIRMATION TEMPLATES
   ===================================================================== */

export function parseGuestNameAndTag(rawName: string): { name: string; tag: string | null } {
  if (!rawName || typeof rawName !== "string") return { name: "", tag: null };
  const trimmed = rawName.trim();
  const match = trimmed.match(/^(.*?)\s*\(([^)]+)\)$/);
  if (match) {
    return {
      name: match[1].trim(),
      tag: match[2].trim(),
    };
  }
  return { name: trimmed, tag: null };
}

export interface RoomSwapConfirmParams {
  sourceGuest: string;
  sourceRoom: string;
  sourceDates?: string | null;
  sourceRoomType?: string | null;
  targetGuest: string;
  targetRoom: string;
  targetDates?: string | null;
  targetRoomType?: string | null;
  note?: string;
}

export function formatRoomSwapConfirmHtml(params: RoomSwapConfirmParams): string {
  return formatConfirmDetailsHtml([
    { label: params.sourceGuest, value: `P.${params.sourceRoom} → P.${params.targetRoom}` },
    { label: params.targetGuest, value: `P.${params.targetRoom} → P.${params.sourceRoom}` },
  ], params.note || "Ngày lưu trú và giá phòng giữ nguyên.");
}

export interface RoomMoveConfirmParams {
  guestName: string;
  fromRoom: string;
  toRoom: string;
  startDate: string;
  endDate: string;
  roomTypeName?: string | null;
  nights?: number | null;
  isDirtyOrCleaning?: boolean;
  dirtyStatusLabel?: string;
  note?: string;
}

export function formatRoomMoveConfirmHtml(params: RoomMoveConfirmParams): string {
  const warning = params.isDirtyOrCleaning
    ? `P.${params.toRoom} · ${params.dirtyStatusLabel || "Chờ dọn"}. Cần dọn phòng trước khi nhận khách.`
    : "";
  return formatConfirmDetailsHtml([
    { label: "Khách", value: params.guestName },
    { label: "Chuyển phòng", value: `P.${params.fromRoom} → P.${params.toRoom}` },
  ], [warning, params.note].filter(Boolean).join("\n"));
}

export interface ExtendStayConfirmParams {
  roomNumber: string;
  guestName: string;
  oldEndDate: string;
  newEndDate: string;
  diffNights: number;
  totalNights: number;
  nightlyRate?: number;
  additionalCost?: number;
  note?: string;
}

export function formatExtendStayConfirmHtml(params: ExtendStayConfirmParams): string {
  return formatConfirmDetailsHtml([
    { label: "Khách / Phòng", value: `${params.guestName} · P.${params.roomNumber}` },
    { label: "Hạn cũ", value: params.oldEndDate },
    { label: "Hạn mới", value: params.newEndDate },
    { label: "Thêm", value: params.diffNights > 0 ? `${params.diffNights} đêm` : null },
    { label: "Tiền phát sinh", value: params.additionalCost != null && params.additionalCost > 0
      ? new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(params.additionalCost)
      : null },
  ], params.note);
}

export interface AdjustReservationDatesConfirmParams {
  roomNumber: string;
  guestName: string;
  oldStartDate: string;
  newStartDate: string;
  oldEndDate: string;
  newEndDate: string;
  totalNights: number;
  diffNights: number;
  note?: string;
}

export function formatAdjustReservationDatesConfirmHtml(
  params: AdjustReservationDatesConfirmParams,
): string {
  return formatConfirmDetailsHtml([
    { label: "Khách / Phòng", value: `${params.guestName} · P.${params.roomNumber}` },
    { label: "Ngày nhận", value: params.oldStartDate !== params.newStartDate
      ? `${params.oldStartDate} → ${params.newStartDate}` : null },
    { label: "Ngày trả", value: params.oldEndDate !== params.newEndDate
      ? `${params.oldEndDate} → ${params.newEndDate}` : null },
    { label: "Lưu trú mới", value: `${params.totalNights} đêm` },
  ], params.note);
}

export interface CheckOutConfirmParams {
  roomNumber: string;
  guestName: string;
  startDate?: string | null;
  endDate?: string | null;
  roomTypeName?: string | null;
  note?: string;
}

export function formatCheckOutConfirmHtml(params: CheckOutConfirmParams): string {
  return formatConfirmDetailsHtml([
    { label: "Phòng", value: params.roomNumber },
    { label: "Khách", value: params.guestName },
  ], params.note);
}

export interface EarlyCheckInConfirmParams {
  guestName: string;
  roomNumber: string;
  scheduledDate: string;
  actualDate?: string;
  isEarly?: boolean;
  reservationCode?: string;
  note?: string;
}

export function formatEarlyCheckInConfirmHtml(params: EarlyCheckInConfirmParams): string {
  return formatConfirmDetailsHtml([
    { label: "Khách / Phòng", value: `${params.guestName} · P.${params.roomNumber}` },
    { label: "Dự kiến", value: params.scheduledDate },
    { label: params.isEarly === false ? "Nhận trễ" : "Nhận sớm", value: params.actualDate || "Hôm nay" },
  ], params.note);
}

export interface RoomDirtyWarningParams {
  roomNames: string | string[];
  note?: string;
}

export function formatRoomDirtyWarningHtml(params: RoomDirtyWarningParams): string {
  return formatConfirmDetailsHtml([
    { label: "Phòng", value: Array.isArray(params.roomNames) ? params.roomNames.join(", ") : params.roomNames },
    { label: "Trạng thái", value: "Chờ dọn" },
  ], params.note || "Chỉ xác nhận khi phòng đã sạch và sẵn sàng đón khách.");
}

export interface RoomAssignmentConfirmParams {
  guestDisplayName: string;
  reservationCode: string;
  roomName: string;
  roomTypeName?: string | null;
  note?: string;
}

export function formatRoomAssignmentConfirmHtml(params: RoomAssignmentConfirmParams): string {
  return formatConfirmDetailsHtml([
    { label: "Khách", value: params.guestDisplayName },
    { label: "Phòng gán", value: params.roomName },
  ], params.note);
}

export interface CancelReservationConfirmParams {
  guestName: string;
  reservationCode: string;
  roomNumber?: string | null;
  note?: string;
}

export function formatCancelReservationConfirmHtml(params: CancelReservationConfirmParams): string {
  return formatConfirmDetailsHtml([
    { label: "Khách", value: params.guestName },
    { label: "Đặt phòng", value: params.reservationCode },
    { label: "Phòng giải phóng", value: params.roomNumber },
  ], params.note || "Đặt phòng sẽ bị hủy và phòng đã gán được giải phóng.");
}

export interface NoShowConfirmParams {
  guestName: string;
  reservationCode: string;
  roomNumber?: string | null;
  note?: string;
}

export function formatNoShowConfirmHtml(params: NoShowConfirmParams): string {
  return formatConfirmDetailsHtml([
    { label: "Khách", value: params.guestName },
    { label: "Đặt phòng", value: params.reservationCode },
    { label: "Phòng giải phóng", value: params.roomNumber },
  ], params.note || "Ghi nhận khách không đến và giải phóng phòng đã gán.");
}

export function showConfirmDialog(options: ConfirmDialogOptions) {
  const isDanger =
    options.confirmVariant === "danger" ||
    (options.confirmVariant === undefined &&
      (options.icon === "warning" || options.icon === "error") &&
      /(?:xóa|hủy|ngắt|vô hiệu|thu hồi|đóng|xóa bỏ|delete|remove)/i.test(
        `${options.title} ${options.confirmText ?? ""}`,
      ));

  const resolvedHtml = options.html
    ? isTrustedAlertHtml(options.html)
      ? options.html.html
      : options.html
    : options.details
      ? formatConfirmDetailsHtml(options.details, options.text)
      : undefined;

  const popupClass =
    options.popupSize === "large"
      ? SWAL_POPUP_LARGE
      : options.popupSize === "medium"
        ? SWAL_POPUP_MEDIUM
        : options.popupSize === "standard"
          ? SWAL_POPUP_STANDARD
          : resolvedHtml
            ? SWAL_POPUP_MEDIUM
            : SWAL_POPUP_STANDARD;

  return SwalVietSage.fire({
    titleText: preventOrphans(options.title),
    text: resolvedHtml ? undefined : (options.text ? preventOrphans(options.text) : undefined),
    html: resolvedHtml,
    icon: options.icon ?? "warning",
    showCancelButton: true,
    confirmButtonText: options.confirmText ?? "Xác nhận",
    cancelButtonText: options.cancelText ?? "Hủy bỏ",
    reverseButtons: options.reverseButtons ?? false,
    customClass: {
      popup: `${popupClass} vs-confirm-popup`,
      title: SWAL_TITLE_CLASS,
      htmlContainer: `${resolvedHtml ? SWAL_HTML_CONTAINER_LEFT_CLASS : SWAL_HTML_CONTAINER_CLASS} whitespace-pre-line`,
      confirmButton: isDanger ? SWAL_DANGER_BTN_CLASS : SWAL_CONFIRM_BTN_CLASS,
      cancelButton: SWAL_CANCEL_BTN_CLASS,
      actions: SWAL_ACTIONS_CLASS,
    },
  });
}

export function showWarningAlert(
  title: string,
  messageOrHtml: string | TrustedAlertHtml,
  options?: AlertOptions,
) {
  const content = resolveAlertContent(messageOrHtml);
  const isHtml = "html" in content;
  const timer =
    options?.timer === false || options?.timer === undefined
      ? undefined
      : options.timer;
  const timerProgressBar = timer !== undefined;
  return SwalVietSage.fire({
    titleText: preventOrphans(title),
    ...content,
    icon: "warning",
    timer,
    timerProgressBar,
    showConfirmButton: true,
    confirmButtonText: options?.confirmButtonText ?? "OK",
    showCancelButton: options?.showCancelButton ?? false,
    cancelButtonText: options?.cancelButtonText ?? "Hủy bỏ",
    reverseButtons: options?.reverseButtons ?? false,
    customClass: {
      popup: options?.customClass?.popup ?? (isHtml ? SWAL_POPUP_MEDIUM : SWAL_POPUP_STANDARD),
      title: options?.customClass?.title ?? SWAL_TITLE_CLASS,
      htmlContainer:
        options?.customClass?.htmlContainer ??
        (isHtml ? SWAL_HTML_CONTAINER_LEFT_CLASS : SWAL_HTML_CONTAINER_CLASS),
      confirmButton: options?.customClass?.confirmButton ?? SWAL_CONFIRM_BTN_CLASS,
      cancelButton: options?.customClass?.cancelButton ?? SWAL_CANCEL_BTN_CLASS,
      actions: options?.customClass?.actions ?? SWAL_ACTIONS_CLASS,
    },
  });
}

export function showInfoAlert(
  title: string,
  messageOrHtml: string | TrustedAlertHtml,
  options?: AlertOptions,
) {
  const content = resolveAlertContent(messageOrHtml);
  const isHtml = "html" in content;
  const timer =
    options?.timer === false
      ? undefined
      : options?.timer !== undefined
        ? options.timer
        : isHtml
          ? 3500
          : 2000;
  const timerProgressBar = timer !== undefined;
  return SwalVietSage.fire({
    titleText: preventOrphans(title),
    ...content,
    icon: "info",
    timer,
    timerProgressBar,
    showConfirmButton: true,
    confirmButtonText: options?.confirmButtonText ?? "OK",
    showCancelButton: options?.showCancelButton ?? false,
    cancelButtonText: options?.cancelButtonText ?? "Hủy bỏ",
    reverseButtons: options?.reverseButtons ?? false,
    customClass: {
      popup: options?.customClass?.popup ?? (isHtml ? SWAL_POPUP_MEDIUM : SWAL_POPUP_STANDARD),
      title: options?.customClass?.title ?? SWAL_TITLE_CLASS,
      htmlContainer:
        options?.customClass?.htmlContainer ??
        (isHtml ? SWAL_HTML_CONTAINER_LEFT_CLASS : SWAL_HTML_CONTAINER_CLASS),
      confirmButton: options?.customClass?.confirmButton ?? SWAL_CONFIRM_BTN_CLASS,
      cancelButton: options?.customClass?.cancelButton ?? SWAL_CANCEL_BTN_CLASS,
      actions: options?.customClass?.actions ?? SWAL_ACTIONS_CLASS,
    },
  });
}
