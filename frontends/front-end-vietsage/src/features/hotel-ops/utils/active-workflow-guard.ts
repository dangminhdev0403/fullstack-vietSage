"use client";

import { showConfirmDialog } from "@/libs/swal";

let isNavigationGuardPromptOpen = false;

const IGNORED_FILTER_INPUT_NAMES = new Set([
  "q",
  "search",
  "query",
  "from",
  "to",
  "status",
  "priority",
  "page",
  "limit",
]);

function isElementVisiblyOpen(element: HTMLElement): boolean {
  if (element.getAttribute("aria-hidden") === "true") return false;
  if (element.getClientRects().length === 0) return false;
  const computed = window.getComputedStyle(element);
  return computed.display !== "none" && computed.visibility !== "hidden";
}

function normalizeLabel(raw: string | null | undefined): string | null {
  const cleaned = raw?.replace(/\s+/g, " ").trim();
  return cleaned ? cleaned : null;
}

function resolveDialogWorkflowTitle(dialog: HTMLElement): string {
  const labelledBy = dialog.getAttribute("aria-labelledby");
  if (labelledBy) {
    const resolved = labelledBy
      .split(/\s+/)
      .map((id) => (id ? document.getElementById(id)?.textContent : null))
      .map((text) => normalizeLabel(text))
      .filter((text): text is string => Boolean(text))
      .join(" · ");
    if (resolved) return resolved;
  }

  const ariaLabel = normalizeLabel(dialog.getAttribute("aria-label"));
  if (ariaLabel) return ariaLabel;

  const heading = dialog.querySelector<HTMLElement>("h1, h2, h3");
  const headingText = normalizeLabel(heading?.textContent);
  if (headingText) return headingText;

  return "Thao tác trên hộp thoại hiện tại";
}

function isSearchOrFilterControl(control: HTMLInputElement | HTMLTextAreaElement): boolean {
  if (control.dataset.navigationGuardIgnore === "true") return true;
  if (control instanceof HTMLInputElement) {
    const inputType = (control.type || "text").toLowerCase();
    if (
      inputType === "hidden" ||
      inputType === "search" ||
      inputType === "checkbox" ||
      inputType === "radio" ||
      inputType === "button" ||
      inputType === "submit" ||
      inputType === "reset"
    ) {
      return true;
    }
  }

  const fieldKey = (control.name || control.id || "").trim().toLowerCase();
  if (fieldKey && IGNORED_FILTER_INPUT_NAMES.has(fieldKey)) return true;

  const hint = `${control.placeholder || ""} ${control.getAttribute("aria-label") || ""}`.trim();
  if (/^(tìm\b|lọc\b|dd\/mm\/yyyy)/i.test(hint)) return true;

  return false;
}

/**
 * Detects whether the receptionist/operator currently has an active modal workflow
 * (such as Check-in, Walk-in, Group Check-in, Checkout Settlement, Reservation form)
 * or an unsaved in-progress form on another route.
 */
export function detectActiveOperationalWorkflow(targetHref: string): string | null {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return null;
  }

  const openDialogs = Array.from(
    document.querySelectorAll<HTMLElement>('[aria-modal="true"], [role="dialog"]'),
  ).filter((dialog) => {
    if (dialog.closest("[data-sonner-toaster], [data-sonner-toast]")) return false;
    if (dialog.classList.contains("vs-nav-guard-popup")) return false;
    if (dialog.closest(".swal2-container")) {
      return !dialog.classList.contains("swal2-hide") && isElementVisiblyOpen(dialog);
    }
    return isElementVisiblyOpen(dialog);
  });

  if (openDialogs.length > 0) {
    const topmostDialog = openDialogs[openDialogs.length - 1];
    return resolveDialogWorkflowTitle(topmostDialog);
  }

  let targetPathname = targetHref;
  try {
    targetPathname = new URL(targetHref, window.location.origin).pathname;
  } catch {
    targetPathname = targetHref.split("?")[0] || targetHref;
  }

  if (window.location.pathname === targetPathname) {
    return null;
  }

  const controls = Array.from(
    document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      "main form input, main form textarea, main [data-operational-form='true'] input, main [data-operational-form='true'] textarea",
    ),
  );

  for (const control of controls) {
    if (control.disabled || control.readOnly) continue;
    if (!isElementVisiblyOpen(control)) continue;
    if (isSearchOrFilterControl(control)) continue;

    const currentValue = control.value.trim();
    const defaultValue = (control.defaultValue ?? "").trim();
    const hasUnsavedText = currentValue.length > 0 && currentValue !== defaultValue;
    const isActivelyTyping = document.activeElement === control && currentValue.length > 0;

    if (hasUnsavedText || isActivelyTyping) {
      const containerHeading = control
        .closest("form, section, article, main")
        ?.querySelector<HTMLElement>("h1, h2, h3");
      return normalizeLabel(containerHeading?.textContent) ?? "Biểu mẫu đang nhập thông tin";
    }
  }

  return null;
}

/**
 * Prompts a warning confirmation when an active workflow (e.g. Check-in) is in progress
 * before navigating away from a realtime notification action.
 */
export async function confirmRealtimeNavigationIfBusy(
  targetHref: string,
  activeWorkflowOverride?: string | null,
): Promise<boolean> {
  const activeWorkflow =
    activeWorkflowOverride !== undefined
      ? activeWorkflowOverride
      : detectActiveOperationalWorkflow(targetHref);

  if (!activeWorkflow) {
    return true;
  }

  if (isNavigationGuardPromptOpen) {
    return false;
  }

  isNavigationGuardPromptOpen = true;
  try {
    const confirmation = await showConfirmDialog({
      icon: "warning",
      title: "Đang có thao tác chưa hoàn tất",
      details: [{ label: "Thao tác hiện tại", value: activeWorkflow }],
      text: "Chuyển sang trang xử lý lúc này sẽ đóng màn hình hiện tại và có thể làm mất thông tin đang nhập dở. Bạn có muốn chuyển trang không?",
      confirmText: "Chuyển sang xử lý",
      cancelText: "Ở lại hoàn tất",
    });
    return Boolean(confirmation.isConfirmed);
  } finally {
    isNavigationGuardPromptOpen = false;
  }
}
