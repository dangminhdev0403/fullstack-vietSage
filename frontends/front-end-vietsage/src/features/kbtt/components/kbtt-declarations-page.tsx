"use client";

import { usePathname } from "next/navigation";
import { useUrlTabState } from "@/core/navigation/use-url-tab-state";

const KBTT_SECTIONS = ["declarations", "arrivals", "departures"] as const;
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";

import {
  formatAlertErrorMessage,
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
} from "@/libs/swal";

import { useKbttPreferencesStore } from "../store/kbtt-preferences-store";
import {
  inferProvinceCodeFromCccd,
  validateCccdNumber,
  validateVietnameseFullName,
} from "@/features/local-biometric/utils/cccd-validator";
import { kbttResource } from "../resources/kbtt-resource";
import { ViDateInput } from "@/components/ui/vi-date-input";
import { getKbttConnectionStatusInfo, useKbttConnection } from "../hooks/use-kbtt-connection";
import { KbttDailyMovementsPanel } from "./kbtt-daily-movements-panel";
import { KbttDeliveryStatus } from "./kbtt-delivery-status";
import { KbttAutoSubmitSwitch } from "./kbtt-auto-submit-switch";
import { KbttExcelExportModal } from "./kbtt-excel-export-modal";
import {
  canSelectKbttDeclaration,
  getKbttDeclarationDisplayStatus,
  getKbttSubmissionIssue,
  getVietnamCalendarDate,
  isArrivalDayWithinBcaWindow,
  kbttPaginationQuerySchema,
  formatKbttDraftForDisplay,
  formatKbttDraftForProvider,
  parseKbttErrorDetails,
  kbttErrorCode,
  sanitizeErrorMessage,
  sanitizeProviderDetail,
  type CitizenshipKind,
  type KbttCatalogItem,
  type KbttDeclarationListItem,
  type KbttPaginationQuery,
} from "../types/kbtt-contract";

const inputClass =
  "min-h-12 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-base text-slate-900 outline-none transition-all focus:border-[#064e3b] focus:outline-none focus:ring-2 focus:ring-[#064e3b]/15 focus-visible:outline-none disabled:bg-slate-50 disabled:text-slate-400 placeholder:text-slate-400";

const selectClass =
  "min-h-12 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-base text-slate-900 outline-none transition-all focus:border-[#064e3b] focus:outline-none focus:ring-2 focus:ring-[#064e3b]/15 focus-visible:outline-none disabled:bg-slate-50 disabled:text-slate-400";

function normalizeCatalogText(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .toUpperCase();
}

function uniqueCatalogMatch(
  items: readonly KbttCatalogItem[],
  rawValue: string | null | undefined,
): string | undefined {
  const value = normalizeCatalogText(rawValue);
  if (!value) return undefined;
  const exact = items.filter((item) =>
    [item.code, item.nameVi, item.nameEn].some(
      (candidate) => normalizeCatalogText(candidate) === value,
    ),
  );
  if (exact.length === 1) return exact[0].code;

  const strippedVal = value.replace(/^(CH|CHLB|CHDCND|CONG HOA|LIEN BANG|VUONG QUOC)\s+/g, "").trim();
  const strippedExact = items.filter((item) => {
    if (item.code.toUpperCase() === value || item.code.toUpperCase() === strippedVal) return true;
    const vi = normalizeCatalogText(item.nameVi);
    const viStripped = vi.replace(/^(CH|CHLB|CHDCND|CONG HOA|LIEN BANG|VUONG QUOC)\s+/g, "").trim();
    return vi === value || vi === strippedVal || viStripped === value || viStripped === strippedVal;
  });
  if (strippedExact.length === 1) return strippedExact[0].code;

  const padded = ` ${value} `;
  const contained = items.filter((item) => {
    const name = normalizeCatalogText(item.nameVi);
    const nameStripped = name.replace(/^(CH|CHLB|CHDCND|CONG HOA|LIEN BANG|VUONG QUOC)\s+/g, "").trim();
    return (
      (name.length >= 3 && padded.includes(` ${name} `)) ||
      (nameStripped.length >= 3 && ` ${strippedVal} `.includes(` ${nameStripped} `)) ||
      (strippedVal.length >= 3 && ` ${nameStripped} `.includes(` ${strippedVal} `))
    );
  });
  const longest = Math.max(
    0,
    ...contained.map((item) => normalizeCatalogText(item.nameVi).length),
  );
  const best = contained.filter(
    (item) => normalizeCatalogText(item.nameVi).length === longest,
  );
  return best.length === 1 ? best[0].code : undefined;
}

function inferDocumentTypeCode(
  items: readonly KbttCatalogItem[],
  identityNumber: string | null | undefined,
): string | undefined {
  const identity = (identityNumber ?? "").trim();
  const marker = /^\d{12}$/.test(identity)
    ? /\bCCCD\b|CAN CUOC/
    : /^\d{9}$/.test(identity)
      ? /\bCMND\b|CHUNG MINH/
      : null;
  if (!marker) return undefined;
  const matches = items.filter((item) =>
    marker.test(normalizeCatalogText(item.nameVi)),
  );
  const cccdExact = matches.filter((item) =>
    /\bCCCD\b/.test(normalizeCatalogText(item.nameVi)),
  );
  if (/^\d{12}$/.test(identity) && cccdExact.length === 1)
    return cccdExact[0].code;
  return matches.length === 1 ? matches[0].code : undefined;
}

function validateKbttFieldsBeforeBcaSubmit(input: {
  citizenshipKind: CitizenshipKind | null;
  hoTen?: string | null;
  soGiayTo?: string | null;
  loaiGiayTo?: number | null;
  ngayThangNamSinhStr?: string | null;
  gioiTinh?: string | null;
}): { hoTen?: string; soGiayTo?: string } {
  const errors: { hoTen?: string; soGiayTo?: string } = {};
  if (input.citizenshipKind !== "VIETNAMESE") return errors;
  const nameCheck = validateVietnameseFullName(input.hoTen);
  if (!nameCheck.valid) {
    errors.hoTen = nameCheck.reason;
  }
  const docNum = (input.soGiayTo ?? "").trim();
  const docType = input.loaiGiayTo;
  if (docType === 1 || docType === 8 || (!docType && /^\d{12}$/.test(docNum))) {
    const cccdCheck = validateCccdNumber(docNum, {
      dateOfBirth: input.ngayThangNamSinhStr,
      gender: input.gioiTinh,
    });
    if (!cccdCheck.valid) {
      errors.soGiayTo = cccdCheck.reason;
    }
  }
  return errors;
}

function isVietnameseNationalityToken(raw: string | null | undefined): boolean {
  const norm = (raw ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "D")
    .trim()
    .toUpperCase();
  return (
    norm === "VN" ||
    norm === "VNM" ||
    norm === "VIET NAM" ||
    norm === "VIETNAM" ||
    norm === "VIETNAMESE" ||
    norm === "CHXHCN VIET NAM" ||
    norm === "CONG HOA XA HOI CHU NGHIA VIET NAM"
  );
}

function errorText(error: unknown): string {
  // 1. If error has .data (HttpError or duck-typed API error payload)
  if (error && typeof error === "object" && "data" in error) {
    const errorData = (error as { data?: unknown }).data;
    const providerDetail = sanitizeProviderDetail(errorData);
    if (providerDetail) return providerDetail;

    if (typeof errorData === "string" && errorData.trim()) {
      return errorData.trim();
    }

    if (errorData && typeof errorData === "object") {
      const dataObj = errorData as Record<string, unknown>;
      if (typeof dataObj.message === "string" && dataObj.message.trim()) {
        return sanitizeErrorMessage(dataObj.message);
      }
      if (Array.isArray(dataObj.message) && dataObj.message.length > 0) {
        return dataObj.message.map(String).join("; ");
      }
      if (typeof dataObj.error === "string" && dataObj.error.trim()) {
        return sanitizeErrorMessage(dataObj.error);
      }
      if (typeof dataObj.detail === "string" && dataObj.detail.trim()) {
        return dataObj.detail.trim();
      }
    }

    const code = kbttErrorCode(errorData);
    if (code) return sanitizeErrorMessage(code);
  }

  // 2. If error has .message (HttpError or standard Error)
  if (error && typeof error === "object" && "message" in error) {
    const rawMsg = (error as { message?: unknown }).message;
    if (typeof rawMsg === "string" && rawMsg.trim()) {
      return sanitizeErrorMessage(rawMsg);
    }
  }

  // 3. Status code human-readable descriptions
  if (error && typeof error === "object" && "status" in error) {
    const status = (error as { status?: unknown }).status;
    if (status === 400)
      return "Dữ liệu khai báo không hợp lệ. Vui lòng kiểm tra lại các trường thông tin bắt buộc.";
    if (status === 401)
      return "Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.";
    if (status === 403)
      return "Bạn không có quyền thực hiện thao tác này.";
    if (status === 404)
      return "Không tìm thấy hồ sơ khách lưu trú.";
    if (status === 408 || status === 504)
      return "Hệ thống phản hồi quá lâu. Vui lòng thử lại sau giây lát.";
    if (status === 409)
      return "Hồ sơ của khách lưu trú đã được gửi hoặc thông tin bị xung đột.";
    if (status === 422)
      return "Bộ Công an từ chối hồ sơ khai báo. Vui lòng kiểm tra lại thông tin khách lưu trú.";
    if (status === 502 || status === 503)
      return "Không thể kết nối đến hệ thống Bộ Công an hoặc máy chủ. Vui lòng thử lại sau.";
  }

  if (error instanceof Error) {
    return sanitizeErrorMessage(error.message);
  }

  return sanitizeErrorMessage(null);
}

const COMMON_NATIONALITIES: Record<string, string> = {
  VNM: "Việt Nam",
  KOR: "Hàn Quốc",
  CHN: "Trung Quốc",
  JPN: "Nhật Bản",
  USA: "Hoa Kỳ",
  GBR: "Anh",
  FRA: "Pháp",
  DEU: "Đức",
  RUS: "Nga",
  AUS: "Úc",
  THA: "Thái Lan",
  SGP: "Singapore",
  MYS: "Malaysia",
  IDN: "Indonesia",
  IND: "Ấn Độ",
  TWN: "Đài Loan",
};

const DEFAULT_DOCUMENT_TYPES: readonly { code: string; nameVi: string }[] = [
  { code: "1", nameVi: "Thẻ CCCD" },
  { code: "2", nameVi: "Thẻ CMND" },
  { code: "8", nameVi: "Thẻ Căn Cước" },
  { code: "4", nameVi: "Hộ chiếu" },
  { code: "3", nameVi: "Giấy phép lái xe" },
  { code: "5", nameVi: "Giấy khai sinh" },
  { code: "6", nameVi: "Thẻ BHYT" },
  { code: "7", nameVi: "Thông báo số định danh cá nhân" },
];

const DEFAULT_NATIONALITIES: readonly { code: string; nameVi: string }[] = [
  { code: "VNM", nameVi: "Việt Nam" },
  { code: "KOR", nameVi: "Hàn Quốc" },
  { code: "CHN", nameVi: "Trung Quốc" },
  { code: "TWN", nameVi: "Trung Quốc (Đài Loan)" },
  { code: "JPN", nameVi: "Nhật Bản" },
  { code: "USA", nameVi: "Hoa Kỳ" },
  { code: "GBR", nameVi: "Vương quốc Anh" },
  { code: "FRA", nameVi: "Pháp" },
  { code: "DEU", nameVi: "Đức" },
  { code: "RUS", nameVi: "Nga" },
  { code: "AUS", nameVi: "Úc" },
  { code: "THA", nameVi: "Thái Lan" },
  { code: "SGP", nameVi: "Singapore" },
  { code: "MYS", nameVi: "Malaysia" },
  { code: "IDN", nameVi: "Indonesia" },
  { code: "IND", nameVi: "Ấn Độ" },
  { code: "PHL", nameVi: "Philippines" },
  { code: "KHM", nameVi: "Campuchia" },
  { code: "LAO", nameVi: "Lào" },
  { code: "MMR", nameVi: "Myanmar" },
  { code: "CAN", nameVi: "Canada" },
  { code: "ITA", nameVi: "Ý" },
  { code: "ESP", nameVi: "Tây Ban Nha" },
];

function formatStayDateTimeForForm(
  dateStr: string | null | undefined,
): string | undefined {
  if (!dateStr) return undefined;
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return undefined;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );
  return `${values.day}/${values.month}/${values.year}`;
}

function formatNationality(row: KbttDeclarationListItem): string {
  if (row.citizenshipKind === "VIETNAMESE" || row.nationality === "VNM") {
    return "VNM (Việt Nam)";
  }
  const nat = (row.nationality ?? "").toUpperCase().trim();
  if (COMMON_NATIONALITIES[nat]) {
    return `${nat} (${COMMON_NATIONALITIES[nat]})`;
  }
  if (nat) {
    return nat;
  }
  if (row.citizenshipKind === "FOREIGN") {
    return "Nước ngoài";
  }
  return "Chưa xác định";
}

export function formatKbttCatchUpTime(value: string | null | undefined): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(parsed);
}

export function getDeclarationStatus(row: KbttDeclarationListItem) {
  const key = getKbttDeclarationDisplayStatus(row);
  const declaration = row.declaration;
  const providerCode = declaration?.providerCode ?? null;
  const eligibilityState = declaration?.eligibilityState ?? null;
  const catchUpTime = formatKbttCatchUpTime(declaration?.nextCatchUpAt);

  if (key === "SUBMITTED" || declaration?.status === "SUBMITTED" || eligibilityState === "SUBMITTED") {
    return {
      key: "SUBMITTED" as const,
      stateCode: "SUBMITTED" as const,
      label: "Đã gửi BCA",
      detail: "Đã xác nhận gửi hồ sơ lên hệ thống Bộ Công an.",
      dotColor: "bg-emerald-500",
      badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-800",
    };
  }

  if (
    key === "UNKNOWN" ||
    declaration?.status === "UNKNOWN" ||
    eligibilityState === "RECONCILIATION_REQUIRED" ||
    providerCode === "RECONCILIATION_REQUIRED"
  ) {
    return {
      key: "UNKNOWN" as const,
      stateCode: "RECONCILIATION_REQUIRED" as const,
      label: "Cần đối soát",
      detail: "Chưa xác định kết quả gửi BCA — cần đối soát, không tự động gửi lại.",
      dotColor: "bg-amber-500",
      badgeClass: "border-amber-200 bg-amber-50 text-amber-900",
    };
  }

  if (key === "CANCELLED" || declaration?.status === "CANCELLED") {
    return {
      key: "CANCELLED" as const,
      stateCode: "CANCELLED" as const,
      label: "Đã hủy",
      detail: "Hồ sơ đã hủy, chưa gửi BCA.",
      dotColor: "bg-amber-500",
      badgeClass: "border-amber-200 bg-amber-50 text-amber-900",
    };
  }

  if (
    eligibilityState === "OUT_OF_DATE_WINDOW" ||
    eligibilityState === "PRIOR_DAY_MANUAL" ||
    providerCode === "OUT_OF_DATE_WINDOW" ||
    providerCode === "PRIOR_DAY_MANUAL_REQUIRED"
  ) {
    return {
      key,
      stateCode: "OUT_OF_DATE_WINDOW" as const,
      label: "Quá ngày — gửi thủ công",
      detail: "Khách nhận phòng ngoài khung ngày cho phép — cần kiểm tra và gửi thủ công.",
      dotColor: "bg-amber-500",
      badgeClass: "border-amber-200 bg-amber-50 text-amber-900",
    };
  }

  const arrivalDay = getVietnamCalendarDate(row.checkedInAt ?? row.plannedCheckInAt);
  if (arrivalDay && !isArrivalDayWithinBcaWindow(arrivalDay)) {
    return {
      key,
      stateCode: "OUT_OF_DATE_WINDOW" as const,
      label: "Quá ngày — gửi thủ công",
      detail: "Khách nhận phòng ngoài khung ngày cho phép — cần kiểm tra và gửi thủ công.",
      dotColor: "bg-amber-500",
      badgeClass: "border-amber-200 bg-amber-50 text-amber-900",
    };
  }

  if (providerCode === "KBTT_AUTH_FAILED" || providerCode === "KBTT_SESSION_ENDED") {
    return {
      key,
      stateCode: "LOGIN_REQUIRED" as const,
      label: "Cần đăng nhập lại BCA",
      detail: "Cần đăng nhập lại BCA để tiếp tục đồng bộ hồ sơ.",
      dotColor: "bg-rose-500",
      badgeClass: "border-rose-200 bg-rose-50 text-rose-800",
    };
  }

  if (
    providerCode === "KBTT_TEMP_DISCONNECTED" ||
    providerCode === "KBTT_PROVIDER_UNAVAILABLE" ||
    providerCode === "KBTT_RETRY_PENDING"
  ) {
    return {
      key,
      stateCode: "WAITING_CONNECTION" as const,
      label: providerCode === "KBTT_RETRY_PENDING" ? "Đang thử kết nối lại" : "Chờ kết nối BCA",
      detail: catchUpTime
        ? `Tạm ngắt kết nối BCA — đang chờ kết nối lại (hẹn gửi bù ${catchUpTime}).`
        : "Tạm ngắt kết nối BCA — đang chờ kết nối lại.",
      dotColor: "bg-amber-500",
      badgeClass: "border-amber-200 bg-amber-50 text-amber-900",
    };
  }

  if (key === "REJECTED") {
    return {
      key: "REJECTED" as const,
      stateCode: "REJECTED" as const,
      label: "Bị từ chối",
      detail: "Cổng dịch vụ công Bộ Công an từ chối tiếp nhận — cần kiểm tra và sửa dữ liệu.",
      dotColor: "bg-rose-500",
      badgeClass: "border-rose-200 bg-rose-50 text-rose-800",
    };
  }

  if (eligibilityState === "NEEDS_CORRECTION" || providerCode === "LOCAL_VALIDATION") {
    return {
      key,
      stateCode: "NEEDS_CORRECTION" as const,
      label: "Cần sửa dữ liệu",
      detail: "Thiếu hoặc sai dữ liệu bắt buộc — cần sửa trước khi gửi BCA.",
      dotColor: "bg-amber-500",
      badgeClass: "border-amber-200 bg-amber-50 text-amber-900",
    };
  }

  if (catchUpTime || eligibilityState === "ELIGIBLE_SAME_DAY") {
    return {
      key,
      stateCode: "ELIGIBLE_SAME_DAY" as const,
      label: catchUpTime ? `Hẹn gửi bù ${catchUpTime}` : "Chờ gửi bù trong ngày",
      detail: catchUpTime
        ? `Đã xếp lịch gửi bù trong ngày lúc ${catchUpTime} (Asia/Ho_Chi_Minh).`
        : "Đủ điều kiện gửi bù trong ngày theo khung giờ hệ thống.",
      dotColor: "bg-teal-500",
      badgeClass: "border-teal-200 bg-teal-50 text-teal-900",
    };
  }

  if (key === "LOCAL_ERROR") {
    return {
      key: "LOCAL_ERROR" as const,
      stateCode: "LOCAL_ERROR" as const,
      label: "Cần kiểm tra",
      detail: "Cần kiểm tra lại hồ sơ trước khi gửi BCA.",
      dotColor: "bg-amber-500",
      badgeClass: "border-amber-200 bg-amber-50 text-amber-900",
    };
  }

  return {
    key: "UNSENT" as const,
    stateCode: "UNSENT" as const,
    label: "Chưa gửi",
    detail: "Chưa gửi lên hệ thống Bộ Công an.",
    dotColor: "bg-slate-400",
    badgeClass: "border-slate-200 bg-slate-50 text-slate-700",
  };
}

function SearchIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z"
      />
    </svg>
  );
}

function RefreshIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99"
      />
    </svg>
  );
}

function PencilIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L6.832 19.82a4.5 4.5 0 0 1-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 0 1 1.13-1.897L16.863 4.487Zm0 0L19.5 7.125"
      />
    </svg>
  );
}

function CloudUploadIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 16.5V9.75m0 0 3 3m-3-3-3 3M6.75 19.5a4.5 4.5 0 0 1-1.41-8.775 5.25 5.25 0 0 1 10.233-2.33 3 3 0 0 1 3.758 3.848A3.752 3.752 0 0 1 18 19.5H6.75Z"
      />
    </svg>
  );
}

function ChevronDownIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="m19.5 8.25-7.5 7.5-7.5-7.5"
      />
    </svg>
  );
}

function AlertCircleIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 9v3.75m9-.75a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 3.75h.008v.008H12v-.008Z"
      />
    </svg>
  );
}

function WrenchIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M11.42 15.17 17.25 21A2.652 2.652 0 0 0 21 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 1 1-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.05a4.5 4.5 0 0 0 4.486-6.32l-3.27 3.27-2.652-2.652 3.27-3.27a4.5 4.5 0 0 0-6.32 4.486c.138.58.114 1.193-.05 1.743"
      />
    </svg>
  );
}

function SparklesIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M9.813 15.904 9 18.75l-.813-2.846a4.5 4.5 0 0 0-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 0 0 3.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 0 0 3.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 0 0-3.09 3.09ZM18.259 8.715 18 9.75l-.259-1.035a3.375 3.375 0 0 0-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 0 0 2.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 0 0 2.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 0 0-2.456 2.456ZM16.894 20.567 16.5 21.75l-.394-1.183a2.25 2.25 0 0 0-1.423-1.423L13.5 18.75l1.183-.394a2.25 2.25 0 0 0 1.423-1.423l.394-1.183.394 1.183a2.25 2.25 0 0 0 1.423 1.423l1.183.394-1.183.394a2.25 2.25 0 0 0-1.423 1.423Z"
      />
    </svg>
  );
}

function RowActionMenu({
  statusInfo,
  canEdit,
  onSave,
  onSubmit,
  onViewError,
  dirty,
  disabled,
  isDevMode: _isDevMode,
  onDevResetSingle: _onDevResetSingle,
}: {
  statusInfo: { key: string; label: string };
  canEdit: boolean;
  onSave: () => void;
  onSubmit: () => void;
  onViewError: () => void;
  dirty: boolean;
  disabled?: boolean;
  isDevMode?: boolean;
  onDevResetSingle?: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5">
      {dirty && canEdit ? (
        <button
          type="button"
          disabled={disabled}
          onClick={onSave}
          title="Lưu thay đổi"
          className="inline-flex min-h-9 items-center rounded-lg border border-emerald-600 bg-white px-2.5 py-1 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-40 transition-colors"
        >
          Lưu
        </button>
      ) : null}

      {/* Gửi BCA */}
      {canEdit && (
        <button
          type="button"
          disabled={disabled}
          onClick={onSubmit}
          title="Gửi hồ sơ BCA"
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#064e3b] px-2.5 py-1 text-sm font-semibold text-white shadow-2xs hover:bg-[#043327] disabled:opacity-40 transition-colors"
        >
          <CloudUploadIcon className="h-3.5 w-3.5 text-emerald-200" />
          <span>Gửi BCA</span>
        </button>
      )}

      {/* Xem lý do từ chối (nếu bị từ chối) */}
      {(statusInfo.key === "REJECTED" || statusInfo.key === "LOCAL_ERROR" || statusInfo.key === "UNKNOWN") && (
        <button
          type="button"
          disabled={disabled}
          onClick={onViewError}
          title="Xem lỗi hồ sơ"
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-sm font-semibold text-rose-700 shadow-2xs hover:bg-rose-100 disabled:opacity-40 transition-colors"
        >
          <AlertCircleIcon className="h-3.5 w-3.5 text-rose-500" />
          <span>Lý do</span>
        </button>
      )}
    </div>
  );
}

function getPageNumbers(
  currentPage: number,
  totalPages: number,
): (number | string)[] {
  if (totalPages <= 1) {
    return [1];
  }
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  if (currentPage <= 4) {
    return [1, 2, 3, 4, 5, "...", totalPages];
  }
  if (currentPage >= totalPages - 3) {
    return [
      1,
      "...",
      totalPages - 4,
      totalPages - 3,
      totalPages - 2,
      totalPages - 1,
      totalPages,
    ];
  }
  return [
    1,
    "...",
    currentPage - 1,
    currentPage,
    currentPage + 1,
    "...",
    totalPages,
  ];
}

export function KbttDeclarationsPage({
  hotelId,
  canManage,
  canManageConnection = canManage,
  canConfigure = false,
  initialTab = "declarations",
}: {
  hotelId: string;
  canManage: boolean;
  canManageConnection?: boolean;
  canConfigure?: boolean;
  initialTab?: "declarations" | "connection";
}) {
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const isOwnerWorkspace = pathname ? pathname.startsWith("/owner") : false;
  const { connection: connectionQuery } = useKbttConnection(hotelId);
  const connectionData = connectionQuery.data;
  const isConnected = connectionQuery.isSuccess && connectionData?.status === "CONNECTED";
  const connectionStatusInfo = getKbttConnectionStatusInfo(connectionData);
  const connectionIssue = isConnected ? null
    : connectionQuery.isPending ? "Đang tải trạng thái kết nối BCA. Vui lòng chờ."
      : connectionQuery.isError || !connectionData
        ? "Chưa đọc được trạng thái kết nối BCA. Vui lòng làm mới để kiểm tra lại."
        : connectionStatusInfo.isRetryPending
          ? "Đang thử kết nối lại sau 10 giây."
          : connectionStatusInfo.isTemporaryDisconnect
            ? "Tạm ngắt kết nối BCA — đang chờ kết nối lại."
            : connectionStatusInfo.isFacilityConflict
              ? connectionStatusInfo.message
              : connectionStatusInfo.isLoginRequired
                ? "Cần đăng nhập lại BCA."
                : "Khách sạn chưa kết nối thành công với Cổng BCA. Vui lòng kết nối tài khoản trước khi gửi hồ sơ.";

  const [activeSection, setActiveSection] = useUrlTabState<
    "declarations" | "arrivals" | "departures"
  >({
    param: "section",
    values: KBTT_SECTIONS,
    defaultValue: "declarations",
  });

  const [page, setPage] = useState(1);
  const limit = useKbttPreferencesStore((state) => state.pageSize);
  const setPageSize = useKbttPreferencesStore((state) => state.setPageSize);
  const [showBackToTop, setShowBackToTop] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setShowBackToTop(window.scrollY > 300);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const scrollToTop = useCallback(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const handlePageSizeChange = useCallback(
    (newLimit: number) => {
      setPageSize(newLimit);
      setPage(1);
    },
    [setPageSize],
  );

  // Filter states
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<NonNullable<KbttPaginationQuery["status"]> | "ALL">("ALL");
  const [nationalityFilter, setNationalityFilter] = useState<NonNullable<KbttPaginationQuery["nationality"]> | "ALL">("ALL");
  const [checkInDateFilter, setCheckInDateFilter] = useState<string>("");
  const [skipMissingIdentity, setSkipMissingIdentity] = useState(false);

  const [isSubmittingBatch, setIsSubmittingBatch] = useState(false);
  const [submissionIssues, setSubmissionIssues] = useState<string[]>([]);
  const [submissionNotice, setSubmissionNotice] = useState<string | null>(null);

  // Modal edit state
  const [selectedOccupant, setSelectedOccupant] =
    useState<KbttDeclarationListItem | null>(null);
  const [isExcelExportOpen, setIsExcelExportOpen] = useState(false);

  const boundResource = useMemo(
    () => kbttResource.bind({ hotelId }),
    [hotelId],
  );

  const declarationsQuery = useQuery(
    useMemo(
      () => ({
        ...boundResource.queries.declarations.options({
           page, limit, q: searchQuery.trim() || undefined,
           status: statusFilter === "ALL" ? undefined : statusFilter,
           nationality: nationalityFilter === "ALL" ? undefined : nationalityFilter,
           checkInDate: checkInDateFilter || undefined,
           skipMissingIdentity: skipMissingIdentity || undefined,
         }),
        refetchInterval: activeSection === "declarations" ? 10_000 : (false as const),
        refetchIntervalInBackground: false,
      }),
      [boundResource, page, limit, activeSection, searchQuery, statusFilter, nationalityFilter, checkInDateFilter, skipMissingIdentity],
    ),
  );

  const saveMutation = useMutation(boundResource.mutations.saveDraft.options());
  const submitMutation = useMutation(boundResource.mutations.submit.options());
  const clearMutation = useMutation(boundResource.mutations.clearDeclaration.options());
  const devResetMutation = useMutation(
    boundResource.mutations.devResetDeclarations.options(),
  );
  const devUpdateOccupantsMutation = useMutation(
    boundResource.mutations.devUpdateOccupants.options(),
  );

  const [isDevModalOpen, setIsDevModalOpen] = useState(false);
  const [isDevMode, setIsDevMode] = useState(() => {
    if (typeof window === "undefined") return false;
    if (process.env.NODE_ENV === "production") return false;
    try {
      const searchParams = new URLSearchParams(window.location.search);
      return searchParams.get("dev") === "true";
    } catch {
      return false;
    }
  });
  const [devModalEdits, setDevModalEdits] = useState<Record<string, string>>({});
  const [isDevLoading, setIsDevLoading] = useState(false);

  const nationalitiesQuery = useQuery(
    boundResource.queries.catalog.options({ kind: "NATIONALITY" }),
  );
  const documentTypesQuery = useQuery(
    boundResource.queries.catalog.options({ kind: "DOCUMENT_TYPE" }),
  );
  const nationalities = useMemo(() => {
    if (nationalitiesQuery.data && nationalitiesQuery.data.length > 0) {
      return nationalitiesQuery.data;
    }
    return DEFAULT_NATIONALITIES;
  }, [nationalitiesQuery.data]);

  const documentTypes = useMemo(() => {
    if (documentTypesQuery.data && documentTypesQuery.data.length > 0) {
      return documentTypesQuery.data;
    }
    return DEFAULT_DOCUMENT_TYPES;
  }, [documentTypesQuery.data]);
  const [inlineEdits, setInlineEdits] = useState<
    Record<
      string,
      {
        fullName?: string;
        identityNumber?: string;
        nationality?: string;
        gender?: string;
        dateOfBirth?: string;
        documentType?: string;
      }
    >
  >({});

  const allRows = useMemo(
    () => declarationsQuery.data ?? [],
    [declarationsQuery.data],
  );
  const isListReady = declarationsQuery.isSuccess && !declarationsQuery.isFetching;

  const totalPages = useMemo(() => {
    const data = declarationsQuery.data;
    if (data && typeof data.totalPages === "number" && data.totalPages > 0) {
      return data.totalPages;
    }
    return allRows.length < limit ? Math.max(1, page) : page + 1;
  }, [declarationsQuery.data, allRows.length, limit, page]);

  const totalOccupants = useMemo(() => {
    const data = declarationsQuery.data;
    if (data && typeof data.total === "number" && data.total > 0) {
      return data.total;
    }
    return allRows.length;
  }, [declarationsQuery.data, allRows.length]);

  const pageNumbers = useMemo(
    () => getPageNumbers(page, totalPages),
    [page, totalPages],
  );

  const filteredRows = allRows;

  const autoSubmitStateQuery = useQuery({
    ...boundResource.queries.autoSubmitEnabled.options(undefined),
    enabled: Boolean(hotelId),
    retry: false,
  });
  const isAutoSubmitOff =
    autoSubmitStateQuery.isSuccess && !autoSubmitStateQuery.data.autoSubmitEnabled;
  const [selectedOccupantIds, setSelectedOccupantIds] = useState<string[]>([]);

  const selectableRows = useMemo(
    () => canManage && declarationsQuery.isSuccess ? filteredRows.filter(canSelectKbttDeclaration) : [],
    [canManage, filteredRows, declarationsQuery.isSuccess],
  );
  const selectableIdSet = useMemo(
    () => new Set(selectableRows.map((row) => row.occupantId)),
    [selectableRows],
  );
  const effectiveSelectedIds = useMemo(
    () => selectedOccupantIds.filter((id) => selectableIdSet.has(id)),
    [selectedOccupantIds, selectableIdSet],
  );
  const effectiveSelectedSet = useMemo(
    () => new Set(effectiveSelectedIds),
    [effectiveSelectedIds],
  );
  const allSelectableChecked =
    selectableRows.length > 0 && effectiveSelectedIds.length === selectableRows.length;
  const someSelectableChecked =
    effectiveSelectedIds.length > 0 && !allSelectableChecked;
  const unsubmittedCount = selectableRows.length;

  const toggleSelectRow = useCallback((occupantId: string) => {
    setSelectedOccupantIds((prev) =>
      prev.includes(occupantId) ? prev.filter((id) => id !== occupantId) : [...prev, occupantId],
    );
  }, []);

  const toggleSelectAllRows = useCallback(() => {
    if (allSelectableChecked) {
      setSelectedOccupantIds([]);
    } else {
      setSelectedOccupantIds(selectableRows.map((row) => row.occupantId));
    }
  }, [allSelectableChecked, selectableRows]);

  const handleRefresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: boundResource.key });
    void connectionQuery.refetch();
  }, [boundResource, connectionQuery, queryClient]);

  const updateInlineField = useCallback(
    (
      occupantId: string,
      key:
        | "fullName"
        | "identityNumber"
        | "nationality"
        | "gender"
        | "dateOfBirth"
        | "documentType",
      value: string,
    ) => {
      setInlineEdits((current) => ({
        ...current,
        [occupantId]: { ...current[occupantId], [key]: value },
      }));
    },
    [],
  );

  const saveInlineRow = useCallback(
    async (row: KbttDeclarationListItem) => {
      const edits = inlineEdits[row.occupantId];
      if (!isListReady || !canSelectKbttDeclaration(row)) {
        throw new Error("Hồ sơ chưa sẵn sàng để chỉnh sửa. Vui lòng làm mới và kiểm tra trạng thái.");
      }
      if (!edits) return;
      const identityNumber = (
        edits.identityNumber ??
        row.identityNumber ??
        ""
      ).trim();
      const nationality = (
        edits.nationality ??
        row.nationality ??
        (row.citizenshipKind === "VIETNAMESE" || /^\d{9,12}$/.test(identityNumber)
          ? "VNM"
          : "")
      ).trim();
      if (!nationality) throw new Error("Quốc tịch là bắt buộc.");
      const citizenshipKind: CitizenshipKind =
        isVietnameseNationalityToken(nationality) ? "VIETNAMESE" : "FOREIGN";
      const inferredDocumentType = /^\d{12}$/.test(identityNumber)
        ? 1
        : /^\d{9}$/.test(identityNumber)
          ? 2
          : /^(?=.*[A-Za-z])[A-Za-z0-9]{1,10}$/.test(identityNumber)
            ? 4
            : 0;
      const explicitDocType = edits.documentType ? Number(edits.documentType) : null;
      const existingDocType = row.documentType ? Number(row.documentType) : null;
      const existingDocTypeIncompatible =
        !explicitDocType &&
        existingDocType !== null &&
        ((existingDocType === 4 && /^\d{12}$/.test(identityNumber)) ||
          ((existingDocType === 1 || existingDocType === 8) && !/^\d{12}$/.test(identityNumber)) ||
          (existingDocType === 2 && !/^(?:\d{9}|\d{12})$/.test(identityNumber)));
      const resolvedDocType =
        explicitDocType ??
        (existingDocTypeIncompatible ? inferredDocumentType : existingDocType ?? inferredDocumentType);
      const birthDate = (edits.dateOfBirth ?? row.dateOfBirth ?? "").trim();
      const isYearOnly = /^\d{4}$/.test(birthDate);
      const data: Record<string, unknown> = {
        hoTen: (edits.fullName ?? row.fullName).trim(),
        gioiTinh: (edits.gender ?? row.gender ?? "").trim(),
        ngayThangNamSinhStr: citizenshipKind === "FOREIGN" && isYearOnly ? birthDate + "-01-01" : birthDate,
        ...(citizenshipKind === "VIETNAMESE"
          ? {
              soGiayTo: identityNumber,
              loaiGiayTo: resolvedDocType,
            }
          : {
              soHoChieu: identityNumber,
              quocTich: nationality,
              ...(isYearOnly ? { loaiNgayThangNamSinh: "Y" }
                : edits.dateOfBirth !== undefined ? { loaiNgayThangNamSinh: "D" } : {}),
            }),
      };
      await saveMutation.mutateAsync({
        occupantId: row.occupantId,
        body: { citizenshipKind, data, allowSubmittedEdit: true },
      });
      setInlineEdits((current) => {
        const next = { ...current };
        delete next[row.occupantId];
        return next;
      });
    },
    [inlineEdits, saveMutation, isListReady],
  );

  const handleSaveInlineRow = useCallback(
    async (row: KbttDeclarationListItem) => {
      try {
        await saveInlineRow(row);
        handleRefresh();
      } catch (error) {
        await showErrorAlert("Không thể lưu hồ sơ", errorText(error));
      }
    },
    [handleRefresh, saveInlineRow],
  );

  const handleDevResetAll = useCallback(
    async (generateNewIdentityNumbers = false) => {
      const confirm = await showConfirmDialog({
        title: generateNewIdentityNumbers
          ? "Tạo số giấy tờ mới?"
          : "Đặt lại toàn bộ hồ sơ?",
        text: generateNewIdentityNumbers
          ? "Thay số giấy tờ của tất cả khách và đưa toàn bộ hồ sơ về Chưa gửi."
          : "Đưa toàn bộ hồ sơ đã gửi về Chưa gửi. Gửi lại có thể tạo khai báo trùng.",
        confirmText: generateNewIdentityNumbers
          ? "Tạo mới & Đặt lại"
          : "Chuyển về Chưa gửi",
        cancelText: "Hủy bỏ",
        reverseButtons: false,
      });
      if (!confirm.isConfirmed) return;

      try {
        setIsDevLoading(true);
        const res = await devResetMutation.mutateAsync({
          generateNewIdentityNumbers,
        });
        setInlineEdits({});
        setDevModalEdits({});
        handleRefresh();
        await showSuccessAlert(
          "Thành công",
          res.message || "Đã cập nhật trạng thái trong cơ sở dữ liệu.",
        );
      } catch (err) {
        await showErrorAlert("Lỗi thao tác", errorText(err));
      } finally {
        setIsDevLoading(false);
      }
    },
    [devResetMutation, handleRefresh],
  );

  const handleDevResetSingle = useCallback(
    async (row: KbttDeclarationListItem) => {
      const confirm = await showConfirmDialog({
        title: "Đặt lại hồ sơ khách về Chưa gửi",
        text: `Đổi trạng thái hồ sơ của khách ${row.fullName} (Phòng ${row.roomNumber ?? "—"}) về Chưa gửi để gửi lại?`,
        confirmText: "Đặt lại về Chưa gửi",
        cancelText: "Hủy bỏ",
        reverseButtons: false,
      });
      if (!confirm.isConfirmed) return;

      try {
        setIsDevLoading(true);
        await devUpdateOccupantsMutation.mutateAsync({
          occupants: [{ occupantId: row.occupantId, resetToDraft: true }],
        });
        handleRefresh();
        await showSuccessAlert(
          "Thành công",
          `Đã chuyển hồ sơ khách ${row.fullName} về Chưa gửi.`,
        );
      } catch (err) {
        await showErrorAlert("Lỗi thao tác", errorText(err));
      } finally {
        setIsDevLoading(false);
      }
    },
    [devUpdateOccupantsMutation, handleRefresh],
  );

  const handleSaveDevModalRow = useCallback(
    async (row: KbttDeclarationListItem, customIdentity?: string) => {
      const newIdentity = (
        customIdentity ??
        devModalEdits[row.occupantId] ??
        row.identityNumber ??
        ""
      ).trim();
      if (!newIdentity) {
        await showErrorAlert("Lỗi", "Số giấy tờ không được để trống.");
        return;
      }

      try {
        setIsDevLoading(true);
        await devUpdateOccupantsMutation.mutateAsync({
          occupants: [
            {
              occupantId: row.occupantId,
              identityNumber: newIdentity,
              resetToDraft: true,
            },
          ],
        });
        setDevModalEdits((prev) => {
          const next = { ...prev };
          delete next[row.occupantId];
          return next;
        });
        handleRefresh();
        await showSuccessAlert(
          "Đã lưu thông tin",
          `Đã cập nhật Số giấy tờ "${newIdentity}" cho khách ${row.fullName} và đổi trạng thái về Chưa gửi.`,
        );
      } catch (err) {
        await showErrorAlert("Lỗi thao tác", errorText(err));
      } finally {
        setIsDevLoading(false);
      }
    },
    [devModalEdits, devUpdateOccupantsMutation, handleRefresh],
  );

  const handleSaveAllDevModalRows = useCallback(async () => {
    const entries = Object.entries(devModalEdits);
    if (entries.length === 0) {
      await showSuccessAlert("Thông báo", "Chưa có thay đổi nào cần lưu.");
      return;
    }

    try {
      setIsDevLoading(true);
      const occupantsToUpdate = entries.map(([occupantId, identityNumber]) => ({
        occupantId,
        identityNumber: identityNumber.trim(),
        resetToDraft: true,
      }));
      const res = await devUpdateOccupantsMutation.mutateAsync({
        occupants: occupantsToUpdate,
      });
      setDevModalEdits({});
      handleRefresh();
      await showSuccessAlert(
        "Đã lưu thông tin",
        res.message || "Đã cập nhật Số giấy tờ cho các khách được chọn.",
      );
    } catch (err) {
      await showErrorAlert("Lỗi thao tác", errorText(err));
    } finally {
      setIsDevLoading(false);
    }
  }, [devModalEdits, devUpdateOccupantsMutation, handleRefresh]);

  const validateRowBeforeBcaSubmit = useCallback(
    (row: KbttDeclarationListItem) => {
      const edits = inlineEdits[row.occupantId];
      const identityNumber = (edits?.identityNumber ?? row.identityNumber ?? "").trim();
      const nationality = (
        edits?.nationality ??
        row.nationality ??
        (row.citizenshipKind === "VIETNAMESE" || /^\d{9,12}$/.test(identityNumber)
          ? "VNM"
          : "")
      ).trim();
      const citizenshipKind: CitizenshipKind | null =
        isVietnameseNationalityToken(nationality)
          ? "VIETNAMESE"
          : nationality
            ? "FOREIGN"
            : row.citizenshipKind;
      const inferredDocumentType = /^\d{12}$/.test(identityNumber)
        ? 1
        : /^\d{9}$/.test(identityNumber)
          ? 2
          : undefined;
      const errors = validateKbttFieldsBeforeBcaSubmit({
        citizenshipKind,
        hoTen: (edits?.fullName ?? row.fullName).trim(),
        soGiayTo: identityNumber,
        loaiGiayTo: Number(edits?.documentType ?? row.documentType ?? inferredDocumentType) || undefined,
        ngayThangNamSinhStr: (edits?.dateOfBirth ?? row.dateOfBirth ?? "").trim(),
        gioiTinh: (edits?.gender ?? row.gender ?? "").trim(),
      });
      if (errors.hoTen) throw new Error(`Họ và tên: ${errors.hoTen}`);
      if (errors.soGiayTo) throw new Error(`Số CCCD: ${errors.soGiayTo}`);
    },
    [inlineEdits],
  );

  const handleSubmitAll = useCallback(async () => {
    if (!canManage || !isListReady || isSubmittingBatch || submitMutation.isPending || !isConnected) return;
    const rows =
      effectiveSelectedIds.length > 0
        ? selectableRows.filter((row) => effectiveSelectedSet.has(row.occupantId))
        : selectableRows;
    if (rows.length === 0) return;
    setSubmissionIssues([]);
    setSubmissionNotice(null);
    setIsSubmittingBatch(true);
    try {
      const results = await Promise.allSettled(rows.map(async (row) => {
        validateRowBeforeBcaSubmit(row);
        await saveInlineRow(row);
        const record = await submitMutation.mutateAsync({ occupantId: row.occupantId });
        const issue = getKbttSubmissionIssue(record);
        if (issue) throw new Error(issue);
        setSubmissionNotice(`Đã gửi BCA cho ${row.fullName}. Hệ thống đang đồng bộ trạng thái ngầm.`);
        return row.occupantId;
      }));
      const succeededIds = results.flatMap((result) =>
        result.status === "fulfilled" ? [result.value] : [],
      );
      if (succeededIds.length > 0) {
        const done = new Set(succeededIds);
        setSelectedOccupantIds((prev) => prev.filter((id) => !done.has(id)));
        setSubmissionNotice(`Đã gửi BCA (${succeededIds.length} hồ sơ). Hệ thống đang đồng bộ trạng thái ngầm.`);
      }
      setSubmissionIssues(results.flatMap((result, index) => result.status === "rejected"
        ? [`Phòng ${rows[index].roomNumber ?? "—"} · ${rows[index].fullName}: ${errorText(result.reason)}`] : []));
    } finally {
      setIsSubmittingBatch(false);
      handleRefresh();
    }
  }, [
    canManage,
    isConnected,
    selectableRows,
    effectiveSelectedIds.length,
    effectiveSelectedSet,
    validateRowBeforeBcaSubmit,
    saveInlineRow,
    submitMutation,
    handleRefresh,
    isListReady,
    isSubmittingBatch,
  ]);

  const handleSubmitSingle = useCallback(
    async (row: KbttDeclarationListItem) => {
      if (!canManage || !isListReady || isSubmittingBatch || submitMutation.isPending || !canSelectKbttDeclaration(row)) return;
      setSubmissionIssues([]);
      setSubmissionNotice(null);
      if (connectionIssue) {
        setSubmissionIssues([connectionIssue]);
        return;
      }
      try {
        validateRowBeforeBcaSubmit(row);
        await saveInlineRow(row);
        const record = await submitMutation.mutateAsync({ occupantId: row.occupantId });
        const issue = getKbttSubmissionIssue(record);
        if (issue) throw new Error(issue);
        setSubmissionNotice(`Đã gửi BCA cho ${row.fullName}. Hệ thống đang đồng bộ trạng thái ngầm.`);
      } catch (err) {
        setSubmissionIssues([`${row.fullName}: ${errorText(err)}`]);
      } finally {
        handleRefresh();
      }
    },
    [canManage, connectionIssue, validateRowBeforeBcaSubmit, saveInlineRow, submitMutation, handleRefresh, isListReady, isSubmittingBatch],
  );

  const handleViewError = useCallback(async (row: KbttDeclarationListItem) => {
    const rawMessage =
      row.declaration?.providerMessage ||
      "Chưa có thông tin chi tiết về phản hồi từ Cổng dịch vụ công Bộ Công an.";
    const message = sanitizeErrorMessage(rawMessage);
    const status = getDeclarationStatus(row);
    await showErrorAlert(
      `${status.label} - Phòng ${row.roomNumber ?? "—"}`,
      message,
    );
  }, []);

  return (
    <div
      className="w-full space-y-6 pb-16 pt-1 text-slate-900"
      aria-labelledby="declarations-title"
    >
      {/* Section Switch: Hồ sơ BCA / Khách đến / Khách rời */}
      <nav
        className="inline-flex flex-wrap gap-1.5 rounded-2xl border border-slate-200 bg-slate-100/80 p-1 shadow-2xs"
        aria-label="Phân hệ lưu trú và khai báo"
      >
        <button
          type="button"
          onClick={() => setActiveSection("declarations")}
          aria-current={activeSection === "declarations" ? "page" : undefined}
          className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-bold transition-all ${
            activeSection === "declarations"
              ? "border border-slate-200 bg-white text-emerald-800 shadow-xs"
              : "text-slate-600 hover:bg-white/60 hover:text-slate-900"
          }`}
        >
          <span>Hồ sơ BCA</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveSection("arrivals")}
          aria-current={activeSection === "arrivals" ? "page" : undefined}
          className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-bold transition-all ${
            activeSection === "arrivals"
              ? "border border-slate-200 bg-white text-emerald-800 shadow-xs"
              : "text-slate-600 hover:bg-white/60 hover:text-slate-900"
          }`}
        >
          <span>Khách đến</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveSection("departures")}
          aria-current={activeSection === "departures" ? "page" : undefined}
          className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-bold transition-all ${
            activeSection === "departures"
              ? "border border-slate-200 bg-white text-emerald-800 shadow-xs"
              : "text-slate-600 hover:bg-white/60 hover:text-slate-900"
          }`}
        >
          <span>Khách rời</span>
        </button>
      </nav>

      {activeSection === "arrivals" ? (
        <KbttDailyMovementsPanel
          hotelId={hotelId}
          kind="ARRIVAL"
          onSwitchToDeclarations={() => setActiveSection("declarations")}
        />
      ) : activeSection === "departures" ? (
        <KbttDailyMovementsPanel
          hotelId={hotelId}
          kind="DEPARTURE"
          onSwitchToDeclarations={() => setActiveSection("declarations")}
        />
      ) : (
        <>
          {/* Header */}
          <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1
            id="declarations-title"
            className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl text-balance"
          >
            Hồ sơ BCA
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setIsExcelExportOpen(true)}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-emerald-700/30 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-900 whitespace-nowrap shadow-2xs transition-colors hover:bg-emerald-100"
          >
            <svg
              className="h-4 w-4 text-emerald-700"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
              />
            </svg>
            <span>Xuất Excel BCA</span>
          </button>
          <KbttAutoSubmitSwitch hotelId={hotelId} canManage={canManage} isConnected={isConnected} />
        </div>
      </header>

      {/* Filter Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        {/* Search */}
        <div className="relative flex-1 min-w-[260px]">
          <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            placeholder="Tìm theo số phòng, tên khách hoặc giấy tờ..."
            value={searchQuery}
            onChange={(event) => { setSearchQuery(event.target.value); setPage(1); }}
            maxLength={200}
            className="min-h-11 w-full rounded-xl border border-slate-200 bg-white pl-11 pr-4 py-2.5 text-base text-slate-900 outline-none transition-all focus:border-[#064e3b] focus:ring-2 focus:ring-[#064e3b]/15"
          />
        </div>

        {/* Status Dropdown */}
        <div className="w-full sm:w-auto">
          <select
            value={statusFilter}
            onChange={(e) => {
              const value = e.target.value;
              const status = kbttPaginationQuerySchema.shape.status.safeParse(value);
              setStatusFilter(status.success && status.data ? status.data : "ALL");
              setPage(1);
            }}
            className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-base text-slate-700 outline-none transition-all focus:border-[#064e3b] focus:ring-2 focus:ring-[#064e3b]/15"
          >
            <option value="ALL">Tất cả trạng thái</option>
            <option value="UNSENT">Chưa gửi</option>
            <option value="SUBMITTED">Đã gửi BCA</option>
            <option value="LOCAL_ERROR">Cần kiểm tra</option>
            <option value="REJECTED">Bị từ chối</option>
            <option value="UNKNOWN">Cần đối soát</option>
            <option value="CANCELLED">Đã hủy</option>
          </select>
        </div>

        {/* Nationality Dropdown */}
        <div className="w-full sm:w-auto">
          <select
            value={nationalityFilter}
            onChange={(e) => {
              const value = e.target.value;
              setNationalityFilter(value === "VNM" || value === "FOREIGN" ? value : "ALL");
              setPage(1);
            }}
            className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-base text-slate-700 outline-none transition-all focus:border-[#064e3b] focus:ring-2 focus:ring-[#064e3b]/15"
          >
            <option value="ALL">Tất cả quốc tịch</option>
            <option value="VNM">Việt Nam</option>
            <option value="FOREIGN">Nước ngoài</option>
          </select>
        </div>

        {/* Check-in Date Filter */}
        <div className="w-full sm:w-auto">
          <ViDateInput
            value={checkInDateFilter}
            onChange={(next) => { setCheckInDateFilter(next); setPage(1); }}
            title="Lọc theo ngày check-in"
            ariaLabel="Lọc theo ngày check-in"
            className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-base text-slate-700 outline-none transition-all focus-within:border-[#064e3b] focus-within:ring-2 focus-within:ring-[#064e3b]/15"
          />
        </div>

        {/* Skip missing identity filter */}
        <label className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors">
          <input
            type="checkbox"
            checked={skipMissingIdentity}
            onChange={(e) => {
              setSkipMissingIdentity(e.target.checked);
              setPage(1);
            }}
            className="h-4 w-4 rounded border-slate-300 text-[#064e3b] focus:ring-[#064e3b]/20"
          />
          <span className="whitespace-nowrap">Bỏ qua chưa có CCCD</span>
        </label>

        {/* Refresh Button */}
        <button
          type="button"
          onClick={handleRefresh}
          disabled={declarationsQuery.isFetching}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-base font-semibold text-slate-700 shadow-xs hover:bg-slate-50 disabled:opacity-60 transition-colors"
        >
          <RefreshIcon
            className={`h-4 w-4 ${declarationsQuery.isFetching ? "animate-spin" : ""}`}
          />
          Làm mới
        </button>
      </div>

      <KbttDeliveryStatus
        delivery={declarationsQuery.data?.delivery}
        connection={connectionData}
        isLoading={declarationsQuery.isPending}
        hasError={declarationsQuery.isError}
      />
      {connectionQuery.isError && (
        <p role="alert" className="text-base text-amber-900">{connectionIssue}</p>
      )}
      {submissionNotice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-900"
        >
          {submissionNotice}
        </div>
      )}
      {submissionIssues.length > 0 && (
        <ul role="alert" className="space-y-1 text-base text-amber-900">
          {submissionIssues.map((issue, index) => <li key={index} className="break-words">{issue}</li>)}
        </ul>
      )}
      {isConnected && isAutoSubmitOff && (
        <div
          role="status"
          className="rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-sm text-amber-950"
        >
          <p className="font-bold">Chế độ gửi BCA thủ công đang bật (Tự động gửi BCA đang tắt)</p>
          <p className="mt-0.5 text-xs text-amber-900 text-pretty">
            Tích chọn khách trong danh sách bên dưới và bấm <strong>Gửi BCA</strong> để khai báo. Cơ sở chịu trách nhiệm pháp lý đối với hồ sơ chưa chủ động gửi.
          </p>
        </div>
      )}
      {canManage && unsubmittedCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold text-slate-800 tabular-nums">
              Đã chọn {effectiveSelectedIds.length} / {unsubmittedCount} hồ sơ chưa gửi
            </span>
            <button
              type="button"
              onClick={toggleSelectAllRows}
              disabled={!isListReady || isSubmittingBatch}
              className="min-h-9 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {allSelectableChecked ? "Bỏ chọn tất cả" : `Chọn tất cả (${unsubmittedCount})`}
            </button>
          </div>
          <button
            type="button"
            onClick={() => void handleSubmitAll()}
            disabled={!isConnected || !isListReady || isSubmittingBatch || submitMutation.isPending}
            title={connectionIssue ?? undefined}
            className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl bg-emerald-900 px-4 py-2 text-base font-semibold text-white hover:bg-emerald-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800 disabled:opacity-40"
          >
            <CloudUploadIcon className="h-4 w-4" />
            {isSubmittingBatch
              ? "Đang gửi…"
              : effectiveSelectedIds.length > 0
                ? `Gửi BCA đã chọn (${effectiveSelectedIds.length})`
                : `Gửi BCA (${unsubmittedCount})`}
          </button>
        </div>
      )}

      {/* Table Data View */}
      {declarationsQuery.isPending ? (
        <div className="rounded-2xl border border-slate-100 bg-white py-16 text-center text-slate-500 shadow-xs">
          Đang tải danh sách khách lưu trú…
        </div>
      ) : declarationsQuery.isError ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-red-900">
          <p className="font-semibold">
            Không thể tải danh sách khai báo tạm trú
          </p>
          <p className="mt-2">{errorText(declarationsQuery.error)}</p>
          <button
            type="button"
            onClick={handleRefresh}
            className="mt-4 min-h-11 rounded-xl bg-red-600 px-5 text-white"
          >
            Thử lại
          </button>
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-16 text-center text-slate-500">
          {searchQuery ||
          statusFilter !== "ALL" ||
          nationalityFilter !== "ALL" ||
          checkInDateFilter
            ? "Không tìm thấy khách lưu trú phù hợp với bộ lọc."
            : "Chưa có khách đang check-in."}
        </div>
      ) : (
        <div className="w-full overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur-xs">
              <tr className="border-b border-slate-200 text-sm font-semibold text-slate-700">
                {canManage ? (
                  <th scope="col" className="w-12 px-2 py-3 text-center sm:px-3">
                    <input
                      type="checkbox"
                      aria-label="Chọn tất cả hồ sơ đủ điều kiện gửi BCA"
                      checked={allSelectableChecked}
                      ref={(el) => {
                        if (el) el.indeterminate = someSelectableChecked;
                      }}
                      disabled={selectableRows.length === 0 || isSubmittingBatch}
                      onChange={toggleSelectAllRows}
                      className="h-4 w-4 cursor-pointer rounded border-slate-300 text-emerald-900 focus:ring-emerald-800 disabled:cursor-not-allowed disabled:opacity-40"
                    />
                  </th>
                ) : null}
                <th scope="col" className="px-2 py-3 sm:px-3">Khách</th>
                <th
                  scope="col"
                  className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur-xs w-36 px-3 py-3.5 text-center whitespace-nowrap"
                >
                  Trạng thái
                </th>
                <th
                  scope="col"
                  className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur-xs px-2 py-3 text-center sm:px-3"
                >
                  Thao tác
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-base">
              {filteredRows.map((row) => {
                const statusInfo = getDeclarationStatus(row);
                const isSelectable = canManage && isListReady && canSelectKbttDeclaration(row);
                const isRowChecked = effectiveSelectedSet.has(row.occupantId);

                return (
                  <tr
                    key={row.occupantId}
                    tabIndex={0}
                    onClick={(e) => {
                      const target = e.target as HTMLElement | null;
                      if (target?.closest("button, a, input, select, textarea, [data-interactive='true']")) {
                        return;
                      }
                      setSelectedOccupant(row);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        const target = e.target as HTMLElement | null;
                        if (target?.closest("button, a, input, select, textarea, [data-interactive='true']")) {
                          return;
                        }
                        e.preventDefault();
                        setSelectedOccupant(row);
                      }
                    }}
                    className={`cursor-pointer align-middle transition-colors focus-visible:outline-2 focus-visible:outline-emerald-700 ${isRowChecked ? "bg-emerald-50/50 hover:bg-emerald-50/80" : "hover:bg-slate-50/80"}`}
                  >
                    {canManage ? (
                      <td className="px-2 py-2 text-center sm:px-3" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Chọn gửi BCA cho ${row.fullName}`}
                          checked={isRowChecked}
                          disabled={!isSelectable || isSubmittingBatch}
                          onChange={() => toggleSelectRow(row.occupantId)}
                          className="h-4 w-4 cursor-pointer rounded border-slate-300 text-emerald-900 focus:ring-emerald-800 disabled:cursor-not-allowed disabled:opacity-35"
                        />
                      </td>
                    ) : null}
                    <td className="px-2 py-2 sm:px-3">
                      <button
                        type="button"
                        onClick={() => setSelectedOccupant(row)}
                        className="flex min-h-11 w-full flex-col justify-center rounded-md text-left text-sm font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
                      >
                        <span className="break-words">{row.fullName.toLocaleUpperCase("vi")}</span>
                        {row.roomNumber ? <span className="font-normal text-slate-600">Phòng {row.roomNumber}</span> : null}
                      </button>
                    </td>

                    {/* Trạng thái */}
                    <td className="px-3 py-3 text-center whitespace-nowrap">
                      <span
                        className={`inline-flex whitespace-nowrap items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-semibold shadow-2xs ${statusInfo.badgeClass}`}
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${statusInfo.dotColor}`}
                        />
                        {statusInfo.label}
                      </span>
                    </td>

                    {/* Thao tác */}
                    <td
                      className="px-2 py-2 text-center sm:px-3"
                    >
                      <RowActionMenu
                        statusInfo={statusInfo}
                        canEdit={isSelectable}
                        onSave={() => void handleSaveInlineRow(row)}
                        onSubmit={() => handleSubmitSingle(row)}
                        onViewError={() => handleViewError(row)}
                        dirty={Boolean(inlineEdits[row.occupantId])}
                        disabled={!isListReady || isSubmittingBatch || isDevLoading || submitMutation.isPending}
                        isDevMode={isDevMode}
                        onDevResetSingle={() => void handleDevResetSingle(row)}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Footer */}
      <footer className="sticky bottom-0 z-20 flex flex-col gap-4 border-t border-slate-200 bg-white/95 px-5 py-3.5 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] backdrop-blur-md sm:flex-row sm:items-center sm:justify-between rounded-2xl">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm font-semibold text-slate-700">
            Hiển thị <span className="font-bold text-slate-900">{filteredRows.length}</span> / {totalOccupants} khách
          </p>
          <div className="h-4 w-px bg-slate-300 hidden sm:block" aria-hidden="true" />
          <div className="flex items-center gap-2 text-sm text-slate-600">
            <label htmlFor="kbtt-page-size" className="text-slate-500 whitespace-nowrap">
              Số khách / trang:
            </label>
            <select
              id="kbtt-page-size"
              value={limit}
              onChange={(e) => handlePageSizeChange(Number(e.target.value))}
              className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-bold text-slate-800 shadow-2xs focus:border-[#064e3b] focus:outline-none"
            >
              {[10, 20, 50, 100].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </div>
        </div>

        <nav aria-label="Phân trang" className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-slate-500 mr-1 hidden sm:inline">
            Trang {page} / {totalPages}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1 || declarationsQuery.isFetching}
              onClick={() => setPage((value) => Math.max(1, value - 1))}
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-xs hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              aria-label="Trang trước"
            >
              &lt;
            </button>

            {pageNumbers.map((p, idx) => {
              if (p === "...") {
                return (
                  <span
                    key={`ellipsis-${idx}`}
                    className="flex h-11 w-8 items-center justify-center text-sm font-semibold text-slate-400 select-none"
                    aria-hidden="true"
                  >
                    ...
                  </span>
                );
              }
              const pageNum = p as number;
              const isActive = pageNum === page;
              return (
                <button
                  key={`page-${pageNum}`}
                  type="button"
                  disabled={declarationsQuery.isFetching}
                  onClick={() => setPage(pageNum)}
                  className={`flex h-11 min-w-11 px-3 items-center justify-center rounded-xl text-sm font-bold transition-colors ${
                    isActive
                      ? "bg-[var(--primary)] text-white shadow-xs"
                      : "border border-slate-200 bg-white text-slate-700 shadow-xs hover:bg-slate-50 disabled:opacity-40"
                  }`}
                  aria-current={isActive ? "page" : undefined}
                  aria-label={`Trang ${pageNum}`}
                >
                  {pageNum}
                </button>
              );
            })}

            <button
              type="button"
              disabled={page >= totalPages || declarationsQuery.isFetching}
              onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-xs hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              aria-label="Trang sau"
            >
              &gt;
            </button>
          </div>
        </nav>
      </footer>

      {/* Back to Top floating button */}
      {showBackToTop && (
        <button
          type="button"
          onClick={scrollToTop}
          className="fixed bottom-24 right-6 z-30 flex h-12 w-12 items-center justify-center rounded-full bg-[#064e3b] text-white shadow-lg transition-all duration-200 hover:bg-[#043327] hover:scale-105 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#064e3b] focus-visible:ring-offset-2"
          aria-label="Cuộn lên đầu trang"
          title="Cuộn lên đầu trang"
        >
          <svg
            className="h-6 w-6 stroke-[2.5]"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 15.75l7.5-7.5 7.5 7.5" />
          </svg>
        </button>
      )}

      {/* BCA Excel Export Modal */}
      {isExcelExportOpen && (
        <KbttExcelExportModal
          hotelId={hotelId}
          filters={{
            q: searchQuery.trim() || undefined,
            status: statusFilter === "ALL" ? undefined : statusFilter,
            nationality: nationalityFilter === "ALL" ? undefined : nationalityFilter,
            checkInDate: checkInDateFilter || undefined,
          }}
          onClose={() => setIsExcelExportOpen(false)}
          onEditOccupant={(occupantId) => {
            const found = allRows.find((r) => r.occupantId === occupantId);
            if (found) {
              setSelectedOccupant(found);
            }
          }}
        />
      )}

      {/* Detail Edit Modal */}
      {selectedOccupant && (
        <DeclarationModal
          hotelId={hotelId}
          occupantId={selectedOccupant.occupantId}
          occupantSummary={selectedOccupant}
          canManage={canManage}
          connectionIssue={connectionIssue}
          isDevMode={isDevMode}
          onClose={() => setSelectedOccupant(null)}
          onUpdated={handleRefresh}
          onSubmittedNotice={() =>
            setSubmissionNotice(`Đã gửi BCA cho ${selectedOccupant.fullName}. Hệ thống đang đồng bộ trạng thái ngầm.`)
          }
        />
      )}

      {/* Dev Intervention Modal */}
      {isDevModalOpen && (
        <KbttDevInterventionModal
          hotelId={hotelId}
          allRows={allRows}
          isDevMode={isDevMode}
          onToggleDevMode={(val) => setIsDevMode(val)}
          devModalEdits={devModalEdits}
          onUpdateDevModalEdit={(occupantId, value) =>
            setDevModalEdits((prev) => ({ ...prev, [occupantId]: value }))
          }
          onSaveDevModalRow={handleSaveDevModalRow}
          onSaveAllDevModalRows={handleSaveAllDevModalRows}
          onDevResetAll={handleDevResetAll}
          onClose={() => setIsDevModalOpen(false)}
          onOpenDetail={(row) => setSelectedOccupant(row)}
          isDevLoading={isDevLoading}
        />
      )}
        </>
      )}
    </div>
  );
}

function shiftDisplayDateTimeByOneDay(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim().replace(/\s+/g, " ");
  if (!s) return null;
  let y: number, m: number, d: number;
  let hh: string | null = null;
  let mm: string | null = null;
  let ss: string | null = null;
  const hmsDmy = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s+(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  const isoDateTime = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
  const dmyOnly = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  const isoOnly = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (hmsDmy) {
    [, hh, mm, ss = "00"] = hmsDmy;
    d = Number(hmsDmy[4]);
    m = Number(hmsDmy[5]);
    y = Number(hmsDmy[6]);
  } else if (isoDateTime) {
    y = Number(isoDateTime[1]);
    m = Number(isoDateTime[2]);
    d = Number(isoDateTime[3]);
    [, , , , hh, mm, ss = "00"] = isoDateTime;
  } else if (dmyOnly) {
    d = Number(dmyOnly[1]);
    m = Number(dmyOnly[2]);
    y = Number(dmyOnly[3]);
  } else if (isoOnly) {
    y = Number(isoOnly[1]);
    m = Number(isoOnly[2]);
    d = Number(isoOnly[3]);
  } else {
    return null;
  }
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  if (Number.isNaN(next.getTime())) return null;
  const dd = String(next.getUTCDate()).padStart(2, "0");
  const mmStr = String(next.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = String(next.getUTCFullYear());
  if (hh !== null && mm !== null && ss !== null) {
    return `${hh.padStart(2, "0")}:${mm}:${ss} ${dd}/${mmStr}/${yyyy}`;
  }
  return `${dd}/${mmStr}/${yyyy}`;
}

export function DeclarationModal({
  hotelId,
  occupantId,
  occupantSummary,
  canManage,
  connectionIssue,
  isDevMode: _isDevMode = false,
  retryFailedOnly = false,
  sendBlockedReason = null,
  verifyBeforeSubmit,
  onClose,
  onUpdated,
  onSubmittedNotice,
}: {
  hotelId: string;
  occupantId: string;
  occupantSummary: KbttDeclarationListItem;
  canManage: boolean;
  connectionIssue: string | null;
  isDevMode?: boolean;
  retryFailedOnly?: boolean;
  sendBlockedReason?: string | null;
  verifyBeforeSubmit?: () => Promise<void>;
  onClose: () => void;
  onUpdated: () => void;
  onSubmittedNotice?: () => void;
}) {
  const boundResource = useMemo(
    () => kbttResource.bind({ hotelId }),
    [hotelId],
  );
  const detailResource = useMemo(
    () => boundResource.queries.declarationDetail.options({ occupantId }),
    [boundResource, occupantId],
  );
  const detailQuery = useQuery(detailResource);

  const saveMutation = useMutation(boundResource.mutations.saveDraft.options());
  const submitMutation = useMutation(boundResource.mutations.submit.options());
  const clearMutation = useMutation(boundResource.mutations.clearDeclaration.options());

  const initialKind =
    detailQuery.data?.declaration?.declarationKind ??
    detailQuery.data?.occupant.citizenshipKind ??
    occupantSummary.citizenshipKind ??
    null;
  const [citizenshipOverride, setCitizenshipOverride] =
    useState<CitizenshipKind | null>(null);
  const [manualClassification, setManualClassification] = useState(false);
  const citizenshipKind = citizenshipOverride ?? initialKind;
  const initialFormData = useMemo(() => {
    if (!detailQuery.data) return {};
    const occupant = detailQuery.data.occupant;
    const initial: Record<string, unknown> = {
      ...((detailQuery.data.declaration?.draftPayload ?? {}) as Record<
        string,
        unknown
      >),
    };
    if (!initial.hoTen && occupant.fullName) initial.hoTen = occupant.fullName.trim().replace(/\s+/g, " ").toLocaleUpperCase("vi");
    if (!initial.soPhong && occupantSummary.roomNumber)
      initial.soPhong = occupantSummary.roomNumber.trim().slice(0, 32);
    if (!initial.ngayDenCsltStr) {
      initial.ngayDenCsltStr = formatStayDateTimeForForm(
        occupantSummary.checkedInAt ?? occupantSummary.plannedCheckInAt,
      );
    }
    if (!initial.ngayDiDuKienStr) {
      initial.ngayDiDuKienStr = formatStayDateTimeForForm(
        occupantSummary.plannedCheckOutAt,
      );
    }
    if (!initial.ngayThangNamSinhStr && occupant.dateOfBirth) {
      const birthDate = occupant.dateOfBirth.trim();
      if (initialKind === "FOREIGN" && /^\d{4}$/.test(birthDate) &&
          (!initial.loaiNgayThangNamSinh || initial.loaiNgayThangNamSinh === "Y")) {
        initial.ngayThangNamSinhStr = birthDate + "-01-01";
        initial.loaiNgayThangNamSinh = "Y";
      } else if (!/^\d{4}$/.test(birthDate)) {
        initial.ngayThangNamSinhStr = birthDate;
      }
    }
    if (!initial.gioiTinh && occupant.gender) {
      const gender = occupant.gender
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim()
        .toUpperCase();
      if (["M", "MALE", "NAM", "MALE [M]"].includes(gender)) initial.gioiTinh = "M";
      if (["F", "FEMALE", "NU", "FEMALE [F]"].includes(gender)) initial.gioiTinh = "F";
    }
    if (
      initialKind === "VIETNAMESE" &&
      !initial.soGiayTo &&
      occupant.identityNumber
    ) {
      initial.soGiayTo = occupant.identityNumber;
    }
    if (initialKind === "VIETNAMESE" && !initial.diaChi && occupant.residencePlace) {
      initial.diaChi = occupant.residencePlace.trim().slice(0, 255);
    }
    if (initialKind === "VIETNAMESE" && !initial.soDienThoai && occupant.phone) {
      initial.soDienThoai = occupant.phone;
    }
    if (initialKind === "FOREIGN") {
      if (!initial.soHoChieu && occupant.identityNumber)
        initial.soHoChieu = occupant.identityNumber;
      if (!initial.loaiNgayThangNamSinh) initial.loaiNgayThangNamSinh = "D";
      if (!initial.thoiHanTamTruStr && initial.ngayDiDuKienStr) {
        initial.thoiHanTamTruStr = initial.ngayDiDuKienStr;
      }
      if (!initial.quocTich && occupant.nationality && /^[A-Z0-9_-]{1,10}$/.test(occupant.nationality.trim())) {
        initial.quocTich = occupant.nationality.trim();
      }
    }
    return formatKbttDraftForDisplay(initial, { dateOnly: true });
  }, [
    detailQuery.data,
    initialKind,
    occupantSummary.checkedInAt,
    occupantSummary.plannedCheckInAt,
    occupantSummary.plannedCheckOutAt,
    occupantSummary.roomNumber,
  ]);
  const [formEdits, setFormEdits] = useState<Record<string, unknown>>({});
  const baseFormData = useMemo(
    () => ({
      ...(citizenshipOverride && citizenshipOverride !== initialKind
        ? {}
        : initialFormData),
      ...formEdits,
    }),
    [citizenshipOverride, formEdits, initialFormData, initialKind],
  );
  const documentTypesQuery = useQuery({
    ...boundResource.queries.catalog.options({ kind: "DOCUMENT_TYPE" }),
    enabled: citizenshipKind === "VIETNAMESE",
  });
  const stayReasonsQuery = useQuery({
    ...boundResource.queries.catalog.options({ kind: "STAY_REASON" }),
    enabled: citizenshipKind === "VIETNAMESE",
  });
  const provincesQuery = useQuery({
    ...boundResource.queries.catalog.options({ kind: "PROVINCE" }),
    enabled: citizenshipKind === "VIETNAMESE",
  });
  const currentSoGiayToForProvince = String(
    baseFormData.soGiayTo ?? detailQuery.data?.occupant.identityNumber ?? "",
  ).trim();
  const inferredProvinceCode =
    inferProvinceCodeFromCccd(
      currentSoGiayToForProvince,
      provincesQuery.data ?? [],
    ) ??
    uniqueCatalogMatch(
      provincesQuery.data ?? [],
      detailQuery.data?.occupant.residencePlace,
    );
  const provinceCode =
    baseFormData.maTT !== undefined &&
    baseFormData.maTT !== null &&
    String(baseFormData.maTT).trim() !== ""
      ? String(baseFormData.maTT).trim()
      : inferredProvinceCode;
  const wardsQuery = useQuery({
    ...boundResource.queries.catalog.options({
      kind: "WARD",
      parentCode: provinceCode,
    }),
    enabled: citizenshipKind === "VIETNAMESE" && Boolean(provinceCode),
  });
  const residencePlacesQuery = useQuery({
    ...boundResource.queries.catalog.options({ kind: "RESIDENCE_PLACE" }),
    enabled: citizenshipKind === "VIETNAMESE",
  });
  const nationalitiesQuery = useQuery({
    ...boundResource.queries.catalog.options({ kind: "NATIONALITY" }),
    enabled: citizenshipKind === "FOREIGN",
  });
  const inferredDocumentType = inferDocumentTypeCode(
    documentTypesQuery.data ?? [],
    detailQuery.data?.occupant.identityNumber,
  );
  const inferredStayReasonCode = uniqueCatalogMatch(
    stayReasonsQuery.data ?? [],
    "Du lịch",
  );
  const inferredStayReason =
    inferredStayReasonCode && /^\d+$/.test(inferredStayReasonCode)
      ? Number(inferredStayReasonCode)
      : undefined;
  const inferredWardCode = uniqueCatalogMatch(
    wardsQuery.data ?? [],
    detailQuery.data?.occupant.residencePlace,
  );
  const inferredResidencePlace = uniqueCatalogMatch(
    residencePlacesQuery.data ?? [],
    "Tạm trú",
  );
  const inferredNationalityCode = uniqueCatalogMatch(
    nationalitiesQuery.data ?? [],
    detailQuery.data?.occupant.nationality,
  );
  const formData = useMemo<Record<string, unknown>>(
    () => ({
      ...baseFormData,
      ...(citizenshipKind === "VIETNAMESE" && baseFormData.loaiGiayTo === undefined && inferredDocumentType
        ? { loaiGiayTo: Number(inferredDocumentType) }
        : {}),
      ...(citizenshipKind === "VIETNAMESE" && baseFormData.lyDoCuTru === undefined && inferredStayReason
        ? { lyDoCuTru: Number(inferredStayReason) }
        : {}),
      ...(citizenshipKind === "VIETNAMESE" && baseFormData.maTT === undefined && inferredProvinceCode
        ? { maTT: inferredProvinceCode }
        : {}),
      ...(citizenshipKind === "VIETNAMESE" && baseFormData.maPX === undefined && inferredWardCode
        ? { maPX: inferredWardCode }
        : {}),
      ...(citizenshipKind === "VIETNAMESE" && baseFormData.noiCuTru === undefined && inferredResidencePlace
        ? { noiCuTru: Number(inferredResidencePlace) }
        : {}),
      ...(citizenshipKind === "FOREIGN" && baseFormData.quocTich === undefined && inferredNationalityCode
        ? { quocTich: inferredNationalityCode }
        : {}),
      ...(citizenshipKind === "FOREIGN" && (baseFormData.quocTich === "" || baseFormData.quocTich === null) && inferredNationalityCode
        ? { quocTich: inferredNationalityCode }
        : {}),
    }),
    [
      baseFormData,
      citizenshipKind,
      inferredDocumentType,
      inferredStayReason,
      inferredNationalityCode,
      inferredProvinceCode,
      inferredResidencePlace,
      inferredWardCode,
    ],
  );

  // Handle ESC key to close modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [editedFields, setEditedFields] = useState<Record<string, boolean>>({});

  const updateField = (key: string, value: unknown) => {
    setEditedFields((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setFormEdits((prev) => ({ ...prev, [key]: value }));
  };

  const isActuallySubmitted =
    detailQuery.data?.declaration?.status === "SUBMITTED";
  const arrivalCalendarDay = getVietnamCalendarDate(
    occupantSummary.checkedInAt ?? occupantSummary.plannedCheckInAt,
  );
  const isOutOfDateWindow = Boolean(
    !isActuallySubmitted &&
      (occupantSummary.declaration?.eligibilityState === "OUT_OF_DATE_WINDOW" ||
        detailQuery.data?.declaration?.providerCode === "OUT_OF_DATE_WINDOW" ||
        (arrivalCalendarDay ? !isArrivalDayWithinBcaWindow(arrivalCalendarDay) : false)),
  );
  const isReadOnly = !detailQuery.isSuccess || detailQuery.isFetching || !canSelectKbttDeclaration({
    derivedStatus: detailQuery.data?.derivedStatus ?? occupantSummary.derivedStatus,
    declaration: detailQuery.data?.declaration ?? occupantSummary.declaration,
  });
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [submissionError, setSubmissionError] = useState<string | null>(null);

  const handleShiftNextDay = () => {
    const base =
      (typeof formData.ngayDiDuKienStr === "string" && formData.ngayDiDuKienStr.trim()) ||
      (typeof formData.ngayDenCsltStr === "string" && formData.ngayDenCsltStr.trim()) ||
      "";
    const shifted = shiftDisplayDateTimeByOneDay(base);
    if (!shifted) return;
    updateField("ngayDiDuKienStr", shifted);
    if (citizenshipKind === "FOREIGN") {
      updateField("thoiHanTamTruStr", shifted);
    }
  };

  const handleDismissOverdue = async () => {
    if (!canManage || clearMutation.isPending) return;
    const confirmed = await showConfirmDialog({
      icon: "warning",
      title: "Xóa hồ sơ quá ngày lưu trú?",
      text: `Khách ${occupantSummary.fullName.toLocaleUpperCase("vi")} đã quá khung ngày BCA cho phép (chỉ gửi được khách đến hôm qua hoặc hôm nay). Xóa khỏi danh sách chờ gửi để làm sạch bảng?`,
      confirmText: "Xóa khỏi danh sách",
      cancelText: "Hủy",
      reverseButtons: false,
    });
    if (!confirmed.isConfirmed) return;
    try {
      await clearMutation.mutateAsync({ occupantId, action: "DISMISS" });
      await showSuccessAlert(
        "Đã xóa hồ sơ quá hạn",
        `Đã bỏ qua và dọn sạch hồ sơ của khách ${occupantSummary.fullName.toLocaleUpperCase("vi")} khỏi danh sách chờ gửi BCA.`,
      );
      onUpdated();
      onClose();
    } catch (error) {
      await showErrorAlert("Không thể xóa hồ sơ", errorText(error));
    }
  };

  const handleSaveDraft = async () => {
    if (!canManage) return;
    if (isReadOnly) return;
    if (!citizenshipKind) {
      await showErrorAlert(
        "Chưa xác định quốc tịch",
        "Vui lòng chọn loại quốc tịch trước khi lưu.",
      );
      return;
    }
    try {
      setIsSavingDraft(true);
      await saveMutation.mutateAsync({
        occupantId,
        body: {
          citizenshipKind,
          data: formatKbttDraftForProvider(formData, citizenshipKind),
          allowSubmittedEdit: true,
        },
      });
      await showSuccessAlert(
        "Đã lưu thông tin",
        "Đã lưu thông tin chi tiết hồ sơ thành công.",
      );
      onUpdated();
      onSubmittedNotice?.();
      onClose();
    } catch (error) {
      if (retryFailedOnly) setSubmissionError(errorText(error));
      else await showErrorAlert("Không thể lưu thông tin hồ sơ", errorText(error));
    } finally {
      setIsSavingDraft(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (retryFailedOnly && detailQuery.data?.declaration?.status !== "FAILED") return;
    if (!canManage || isReadOnly || saveMutation.isPending || submitMutation.isPending || isSavingDraft) return;
    if (sendBlockedReason) { setSubmissionError(sendBlockedReason); return; }
    setSubmissionError(null);
    if (connectionIssue) {
      setSubmissionError(connectionIssue);
      return;
    }
    if (!citizenshipKind) {
      setSubmissionError("Giấy tờ chưa đủ dữ liệu để tự phân loại. Vui lòng chọn loại quốc tịch.");
      return;
    }
    const nextFieldErrors = validateKbttFieldsBeforeBcaSubmit({
      citizenshipKind,
      hoTen: typeof formData.hoTen === "string" ? formData.hoTen : "",
      soGiayTo: typeof formData.soGiayTo === "string" ? formData.soGiayTo : "",
      loaiGiayTo:
        typeof formData.loaiGiayTo === "number"
          ? formData.loaiGiayTo
          : Number(formData.loaiGiayTo) || undefined,
      ngayThangNamSinhStr:
        typeof formData.ngayThangNamSinhStr === "string"
          ? formData.ngayThangNamSinhStr
          : undefined,
      gioiTinh:
        typeof formData.gioiTinh === "string" ? formData.gioiTinh : undefined,
    });
    if (nextFieldErrors.hoTen || nextFieldErrors.soGiayTo) {
      setFieldErrors(nextFieldErrors);
      setSubmissionError(
        nextFieldErrors.hoTen ??
          nextFieldErrors.soGiayTo ??
          "Dữ liệu chưa hợp lệ.",
      );
      const focusId = nextFieldErrors.hoTen ? "hoTen" : "soGiayTo";
      requestAnimationFrame(() => document.getElementById(focusId)?.focus());
      return;
    }

    try {
      await saveMutation.mutateAsync({
        occupantId,
        body: {
          citizenshipKind,
          data: formatKbttDraftForProvider(formData, citizenshipKind),
          allowSubmittedEdit: true,
        },
      });
      await verifyBeforeSubmit?.();
      const record = await submitMutation.mutateAsync({ occupantId });
      const issue = getKbttSubmissionIssue(record);
      if (issue) {
        setSubmissionError(issue);
        onUpdated();
        return;
      }
      onUpdated();
      onSubmittedNotice?.();
      onClose();
    } catch (error) {
      setSubmissionError(errorText(error));
      onUpdated();
    }
  };

  const isBusy =
    saveMutation.isPending || submitMutation.isPending || isSavingDraft;

  const parsedProviderErrors = useMemo(
    () =>
      parseKbttErrorDetails(
        detailQuery.data?.declaration &&
          ["DRAFT", "FAILED"].includes(detailQuery.data.declaration.status)
          ? detailQuery.data.declaration.providerMessage
          : null,
      ),
    [detailQuery.data],
  );
  const parsedSubmissionErrors = useMemo(
    () => parseKbttErrorDetails(submissionError),
    [submissionError],
  );

  const activeFieldErrors = useMemo(() => {
    const merged: Record<string, { message: string; guidance?: string; example?: string }> = {};
    for (const [k, v] of Object.entries(parsedProviderErrors.fieldErrors)) {
      if (!editedFields[k]) merged[k] = v;
    }
    for (const [k, v] of Object.entries(parsedSubmissionErrors.fieldErrors)) {
      merged[k] = v;
    }
    for (const [k, msg] of Object.entries(fieldErrors)) {
      if (msg) {
        const fallback = parseKbttErrorDetails(msg).fieldErrors[k];
        merged[k] = {
          message: msg,
          guidance: fallback?.guidance,
          example: fallback?.example,
        };
      }
    }
    return merged;
  }, [editedFields, fieldErrors, parsedProviderErrors.fieldErrors, parsedSubmissionErrors.fieldErrors]);

  const fieldControlClass = (base: string, field: string) =>
    activeFieldErrors[field]
      ? `${base} !border-red-500 !bg-red-50/80 text-red-900 ring-1 ring-red-200 focus:!border-red-600 focus:!ring-red-200`
      : base;

  const renderFieldError = (field: string) => {
    const err = activeFieldErrors[field];
    if (!err) return null;
    return (
      <div role="alert" className="mt-1 space-y-0.5 text-xs text-red-700">
        <p className="font-semibold text-pretty">{err.message}</p>
        {err.example ? <p className="text-red-600 text-pretty">{err.example}</p> : null}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-decl-title"
    >
      <div className="relative flex max-h-[92vh] w-full max-w-5xl xl:max-w-6xl flex-col rounded-2xl bg-white shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-100 px-6 py-5 sm:px-8 shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-sm font-bold text-emerald-800 whitespace-nowrap">
                {occupantSummary.roomNumber
                  ? `Phòng ${occupantSummary.roomNumber}`
                  : "Chưa xếp phòng"}
              </span>
            </div>
            <h2
              id="modal-decl-title"
              className="mt-1.5 text-2xl font-bold text-slate-900 text-balance"
            >
              Hồ sơ khai báo: {occupantSummary.fullName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại"
            className="rounded-full p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#064e3b]"
          >
            <svg
              className="h-6 w-6"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        {/* Loading state */}
        {detailQuery.isPending && (
          <div
            className="flex flex-1 flex-col items-center justify-center gap-3 p-8 py-16 text-slate-500"
            role="status"
          >
            <svg
              className="h-8 w-8 animate-spin text-[#064e3b]"
              fill="none"
              viewBox="0 0 24 24"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
              />
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"
              />
            </svg>
            <p className="text-base font-medium">
              Đang tải chi tiết hồ sơ khai báo…
            </p>
          </div>
        )}

        {/* Error state */}
        {detailQuery.isError && (
          <div className="flex-1 overflow-y-auto p-6 sm:p-8">
            <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-red-900">
              <p className="font-semibold">{errorText(detailQuery.error)}</p>
              <button
                type="button"
                onClick={() => detailQuery.refetch()}
                className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-red-600 px-4 py-2 text-base font-semibold text-white hover:bg-red-700"
              >
                Tải lại
              </button>
            </div>
          </div>
        )}

        {/* Form Body */}
        {!detailQuery.isPending && !detailQuery.isError && (
          <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto px-6 py-5 sm:px-8 space-y-5">
              {isOutOfDateWindow && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-300 bg-rose-50/90 p-4 text-rose-950"
                >
                  <div className="space-y-0.5">
                    <p className="text-sm font-bold text-rose-900">
                      Không thể gửi lên BCA do đã quá ngày lưu trú
                    </p>
                    <p className="text-xs text-rose-800 text-pretty">
                      Cổng BCA chỉ tiếp nhận hồ sơ có ngày đến là hôm qua hoặc hôm nay. Bạn có thể xóa hồ sơ này khỏi danh sách chờ gửi cho sạch.
                    </p>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      disabled={clearMutation.isPending}
                      onClick={() => void handleDismissOverdue()}
                      className="inline-flex min-h-10 items-center justify-center rounded-xl border border-rose-300 bg-white px-4 py-2 text-xs font-bold text-rose-700 shadow-2xs transition hover:bg-rose-100 disabled:opacity-50 whitespace-nowrap"
                    >
                      {clearMutation.isPending ? "Đang xóa…" : "Xóa quá hạn"}
                    </button>
                  )}
                </div>
              )}
              {submissionError && (
                <div
                  role="alert"
                  className="rounded-2xl border border-red-300 bg-red-50/80 p-4 shadow-2xs space-y-2.5"
                >
                  <div className="flex items-center gap-2 font-bold text-red-900 text-sm sm:text-base">
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-red-200 text-red-800 text-xs font-black">
                      !
                    </span>
                    <span>Không thể gửi BCA — vui lòng kiểm tra lại các trường báo đỏ</span>
                  </div>
                  {parsedSubmissionErrors.items.length > 0 ? (
                    <ul className="space-y-2 text-sm text-red-900">
                      {parsedSubmissionErrors.items.map((item, idx) => (
                        <li
                          key={idx}
                          className="rounded-xl border border-red-200/80 bg-white/90 px-3 py-2 space-y-0.5"
                        >
                          <p className="font-semibold text-red-800 text-pretty">• {item.message}</p>
                          {item.guidance ? (
                            <p className="text-xs text-slate-700 text-pretty">Hướng dẫn: {item.guidance}</p>
                          ) : null}
                          {item.example ? (
                            <p className="text-xs font-medium text-emerald-800 text-pretty">{item.example}</p>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="break-words text-pretty text-sm font-medium text-red-900">
                      {submissionError}
                    </p>
                  )}
                </div>
              )}
              {(() => {
                const modalStatus = getDeclarationStatus(occupantSummary);
                if (modalStatus.stateCode === "UNSENT") return null;
                return (
                  <div
                    role="status"
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium ${modalStatus.badgeClass}`}
                  >
                    <span className="inline-flex items-center gap-2 whitespace-nowrap font-bold">
                      <span className={`h-2 w-2 rounded-full ${modalStatus.dotColor}`} />
                      {modalStatus.label}
                    </span>
                    <span className="text-pretty">{modalStatus.detail}</span>
                  </div>
                );
              })()}
              {detailQuery.data?.declaration &&
                ["DRAFT", "FAILED"].includes(detailQuery.data.declaration.status) &&
                parsedProviderErrors.items.length > 0 && (
                  <div className="rounded-2xl border border-red-200/90 bg-red-50/70 p-4 shadow-2xs space-y-2.5">
                    <div className="flex items-center gap-2 font-bold text-red-900 text-sm sm:text-base">
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-red-200 text-red-800 text-xs font-black">
                        !
                      </span>
                      <span>{detailQuery.data.declaration.providerCode === "LOCAL_VALIDATION"
                        ? "Cần sửa dữ liệu trước khi gửi" : "Hồ sơ có lỗi cần kiểm tra"}</span>
                    </div>
                    <ul className="space-y-2 text-sm text-red-900">
                      {parsedProviderErrors.items.map((item, idx) => (
                        <li key={idx} className="rounded-xl border border-red-200/80 bg-white/80 px-3 py-2 space-y-0.5">
                          <p className="font-semibold text-red-800 text-pretty">• {item.message}</p>
                          {item.guidance ? (
                            <p className="text-xs text-slate-700 text-pretty">Hướng dẫn: {item.guidance}</p>
                          ) : null}
                          {item.example ? (
                            <p className="text-xs font-medium text-emerald-800 text-pretty">{item.example}</p>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

              {citizenshipKind && !manualClassification ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 sm:px-5 sm:py-3">
                  <div>
                    <p className="text-sm font-semibold text-emerald-900">
                      Đã tự xác định từ dữ liệu check-in
                    </p>
                    <p className="mt-0.5 text-sm text-emerald-800">
                      {citizenshipKind === "VIETNAMESE"
                        ? "Báo cáo lưu trú công dân Việt Nam"
                        : "Báo cáo tạm trú người nước ngoài"}
                    </p>
                  </div>
                  {canManage && !isReadOnly ? (
                    <button
                      type="button"
                      onClick={() => setManualClassification(true)}
                      className="min-h-10 rounded-xl border border-emerald-300 bg-white px-3.5 py-1.5 text-sm font-semibold text-emerald-900 hover:bg-emerald-100"
                    >
                      Phân loại sai? Chọn lại
                    </button>
                  ) : null}
                </div>
              ) : (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                  <label
                    htmlFor="citizenship-kind-select"
                    className="block text-sm font-semibold text-amber-900 mb-1"
                  >
                    Giấy tờ chưa đủ dữ liệu — chọn loại quốc tịch
                  </label>
                  <select
                    id="citizenship-kind-select"
                    value={citizenshipKind ?? ""}
                    disabled={!canManage || isReadOnly}
                    onChange={(e) => {
                      setCitizenshipOverride(e.target.value as CitizenshipKind);
                      setFormEdits({});
                    }}
                    className={selectClass}
                  >
                    <option value="">-- Chọn thủ công --</option>
                    <option value="VIETNAMESE">
                      Báo cáo lưu trú công dân Việt Nam
                    </option>
                    <option value="FOREIGN">
                      Báo cáo tạm trú người nước ngoài
                    </option>
                  </select>
                </div>
              )}

              {/* Vietnamese Form */}
              {citizenshipKind === "VIETNAMESE" ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <label
                        htmlFor="hoTen"
                        className="block text-sm font-semibold text-slate-700 mb-1"
                      >
                        Họ và tên <span className="text-red-500">*</span>
                      </label>
                      <input
                        id="hoTen"
                        type="text"
                        required
                        aria-invalid={Boolean(activeFieldErrors.hoTen)}
                        value={String(formData.hoTen ?? "")}
                        disabled={!canManage || isReadOnly}
                        onChange={(e) => updateField("hoTen", e.target.value)}
                        onBlur={(e) => {
                          if (e.target.value.trim()) {
                            updateField("hoTen", e.target.value.trim().replace(/\s+/g, " ").toLocaleUpperCase("vi"));
                          }
                        }}
                        className={`${fieldControlClass(inputClass, "hoTen")} uppercase`}
                        placeholder="NGUYỄN VĂN AN"
                      />
                      {renderFieldError("hoTen")}
                    </div>

                    <div>
                      <label
                        htmlFor="gioiTinh"
                        className="block text-sm font-semibold text-slate-700 mb-1"
                      >
                        Giới tính <span className="text-red-500">*</span>
                      </label>
                      <select
                        id="gioiTinh"
                        required
                        value={String(formData.gioiTinh ?? "")}
                        disabled={!canManage || isReadOnly}
                        onChange={(e) => updateField("gioiTinh", e.target.value)}
                        className={selectClass}
                      >
                        <option value="">Chọn giới tính</option>
                        <option value="M">Nam</option>
                        <option value="F">Nữ</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="ngayThangNamSinhStr"
                        className="block text-sm font-semibold text-slate-700 mb-1"
                      >
                        Ngày sinh (ngày/tháng/năm){" "}
                        <span className="text-red-500">*</span>
                      </label>
                      <input
                        id="ngayThangNamSinhStr"
                        type="text"
                        required
                        aria-invalid={Boolean(activeFieldErrors.ngayThangNamSinhStr)}
                        placeholder="15/01/1990"
                        value={String(formData.ngayThangNamSinhStr ?? "")}
                        disabled={!canManage || isReadOnly}
                        onChange={(e) =>
                          updateField("ngayThangNamSinhStr", e.target.value)
                        }
                        className={fieldControlClass(inputClass, "ngayThangNamSinhStr")}
                      />
                      {renderFieldError("ngayThangNamSinhStr")}
                    </div>

                    <div>
                      <label
                        htmlFor="soDienThoai"
                        className="block text-sm font-semibold text-slate-700 mb-1"
                      >
                        Số điện thoại
                      </label>
                      <input
                        id="soDienThoai"
                        type="tel"
                        value={String(formData.soDienThoai ?? "")}
                        disabled={!canManage || isReadOnly}
                        onChange={(e) =>
                          updateField("soDienThoai", e.target.value || null)
                        }
                        className={inputClass}
                        placeholder="0912345678"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="loaiGiayTo"
                        className="block text-sm font-semibold text-slate-700 mb-1"
                      >
                        Loại giấy tờ <span className="text-red-500">*</span>
                      </label>
                      <select
                        id="loaiGiayTo"
                        required
                        value={
                          formData.loaiGiayTo === undefined
                            ? ""
                            : String(formData.loaiGiayTo)
                        }
                        disabled={!canManage || isReadOnly}
                        onChange={(e) =>
                          updateField(
                            "loaiGiayTo",
                            e.target.value ? Number(e.target.value) : undefined,
                          )
                        }
                        className={selectClass}
                      >
                        <option value="">Chọn loại giấy tờ</option>
                        {(documentTypesQuery.data && documentTypesQuery.data.length > 0
                          ? documentTypesQuery.data
                          : DEFAULT_DOCUMENT_TYPES
                        ).map((item) => (
                          <option key={item.code} value={item.code}>
                            {item.nameVi}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="soGiayTo"
                        className="block text-sm font-semibold text-slate-700 mb-1"
                      >
                        Số giấy tờ <span className="text-red-500">*</span>
                      </label>
                      <input
                        id="soGiayTo"
                        type="text"
                        required
                        aria-invalid={Boolean(activeFieldErrors.soGiayTo)}
                        value={String(formData.soGiayTo ?? "")}
                        disabled={!canManage || isReadOnly}
                        onChange={(e) => {
                          const cleaned = e.target.value.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
                          updateField("soGiayTo", cleaned);
                          const curDocType = Number(formData.loaiGiayTo) || null;
                          if (/^\d{12}$/.test(cleaned) && curDocType === 4) {
                            updateField("loaiGiayTo", 1);
                          } else if (/^(?=.*[A-Za-z])[A-Za-z0-9]{1,10}$/.test(cleaned) && (curDocType === 1 || curDocType === 2 || curDocType === 8)) {
                            updateField("loaiGiayTo", 4);
                          }
                          const matchedProvince = inferProvinceCodeFromCccd(
                            cleaned,
                            provincesQuery.data ?? [],
                          );
                          if (matchedProvince && matchedProvince !== String(formData.maTT ?? "")) {
                            updateField("maTT", matchedProvince);
                            updateField("maPX", null);
                          }
                        }}
                        className={fieldControlClass(inputClass, "soGiayTo")}
                        placeholder="001200012345"
                      />
                      {renderFieldError("soGiayTo")}
                    </div>

                    <div>
                      <label
                        htmlFor="lyDoCuTru"
                        className="block text-sm font-semibold text-slate-700 mb-1"
                      >
                        Lý do cư trú{" "}
                        <span className="text-red-500">*</span>
                      </label>
                      <select
                        id="lyDoCuTru"
                        required
                        value={
                          formData.lyDoCuTru === undefined
                            ? ""
                            : String(formData.lyDoCuTru)
                        }
                        disabled={!canManage || isReadOnly}
                        onChange={(e) =>
                          updateField(
                            "lyDoCuTru",
                            e.target.value ? Number(e.target.value) : undefined,
                          )
                        }
                        className={selectClass}
                      >
                        <option value="">Chọn lý do cư trú</option>
                        {(stayReasonsQuery.data && stayReasonsQuery.data.length > 0
                          ? stayReasonsQuery.data
                          : [{ id: "default-stay-reason-1", code: "1", nameVi: "Du lịch / Nghỉ dưỡng" }]
                        ).map((item) => (
                          <option key={item.id} value={item.code}>
                            {item.nameVi}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="lyDoChiTiet"
                        className="block text-sm font-semibold text-slate-700 mb-1"
                      >
                        Lý do chi tiết
                      </label>
                      <input
                        id="lyDoChiTiet"
                        type="text"
                        aria-invalid={Boolean(activeFieldErrors.lyDoChiTiet)}
                        value={String(formData.lyDoChiTiet ?? "")}
                        disabled={!canManage || isReadOnly}
                        onChange={(e) =>
                          updateField("lyDoChiTiet", e.target.value || null)
                        }
                        className={fieldControlClass(inputClass, "lyDoChiTiet")}
                        placeholder="Nêu rõ mục đích cư trú"
                      />
                      {renderFieldError("lyDoChiTiet")}
                    </div>

                    <div>
                      <label
                        htmlFor="soPhong"
                        className="block text-sm font-semibold text-slate-700 mb-1"
                      >
                        Số phòng <span className="text-red-500">*</span>
                      </label>
                      <input
                        id="soPhong"
                        type="text"
                        required
                        aria-invalid={Boolean(activeFieldErrors.soPhong)}
                        value={String(formData.soPhong ?? "")}
                        disabled={!canManage || isReadOnly}
                        onChange={(e) => updateField("soPhong", e.target.value)}
                        className={fieldControlClass(inputClass, "soPhong")}
                        placeholder="101"
                      />
                      {renderFieldError("soPhong")}
                    </div>

                    <div>
                      <label
                        htmlFor="ngayDenCsltStr"
                        className="block text-sm font-semibold text-slate-700 mb-1"
                      >
                        Ngày đến <span className="text-red-500">*</span>
                      </label>
                      <input
                        id="ngayDenCsltStr"
                        type="text"
                        required
                        aria-invalid={Boolean(activeFieldErrors.ngayDenCsltStr)}
                        placeholder="05/12/2026"
                        value={String(formData.ngayDenCsltStr ?? "")}
                        disabled={!canManage || isReadOnly}
                        onChange={(e) =>
                          updateField("ngayDenCsltStr", e.target.value)
                        }
                        className={fieldControlClass(inputClass, "ngayDenCsltStr")}
                      />
                      {renderFieldError("ngayDenCsltStr")}
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <label
                          htmlFor="ngayDiDuKienStr"
                          className="block text-sm font-semibold text-slate-700"
                        >
                          Ngày đi dự kiến <span className="text-red-500">*</span>
                        </label>
                        {canManage && !isReadOnly && !isOutOfDateWindow && (
                          <button
                            type="button"
                            onClick={handleShiftNextDay}
                            className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100 whitespace-nowrap"
                          >
                            +1 ngày
                          </button>
                        )}
                      </div>
                      <input
                        id="ngayDiDuKienStr"
                        type="text"
                        required
                        aria-invalid={Boolean(activeFieldErrors.ngayDiDuKienStr)}
                        placeholder="06/12/2026"
                        value={String(formData.ngayDiDuKienStr ?? "")}
                        disabled={!canManage || isReadOnly}
                        onChange={(e) =>
                          updateField("ngayDiDuKienStr", e.target.value)
                        }
                        className={fieldControlClass(inputClass, "ngayDiDuKienStr")}
                      />
                      {renderFieldError("ngayDiDuKienStr")}
                    </div>

                    <div>
                      <label
                        htmlFor="noiCuTru"
                        className="block text-sm font-semibold text-slate-700 mb-1"
                      >
                        Nơi cư trú
                      </label>
                      <select
                        id="noiCuTru"
                        value={
                          formData.noiCuTru === undefined ||
                          formData.noiCuTru === null
                            ? ""
                            : String(formData.noiCuTru)
                        }
                        disabled={!canManage || isReadOnly}
                        onChange={(e) =>
                          updateField(
                            "noiCuTru",
                            e.target.value ? Number(e.target.value) : null,
                          )
                        }
                        className={selectClass}
                      >
                        <option value="">Chọn nơi cư trú</option>
                        {(residencePlacesQuery.data ?? []).map((item) => (
                          <option key={item.id} value={item.code}>
                            {item.nameVi}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="maTT"
                        className="block text-sm font-semibold text-slate-700 mb-1"
                      >
                        Tỉnh / Thành phố
                      </label>
                      <select
                        id="maTT"
                        value={String(formData.maTT ?? "")}
                        disabled={!canManage || isReadOnly}
                        onChange={(e) => {
                          updateField("maTT", e.target.value || null);
                          updateField("maPX", null);
                        }}
                        className={selectClass}
                      >
                        <option value="">
                          {provincesQuery.isPending
                            ? "Đang tải Tỉnh/TP..."
                            : "Chọn tỉnh/thành phố"}
                        </option>
                        {Boolean(formData.maTT) &&
                          !(provincesQuery.data ?? []).some(
                            (item) => item.code === String(formData.maTT),
                          ) && (
                            <option value={String(formData.maTT)}>
                              {String(formData.maTT)}
                            </option>
                          )}
                        {(provincesQuery.data ?? []).map((item) => (
                          <option key={item.id} value={item.code}>
                            {item.code} - {item.nameVi}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="maPX"
                        className="block text-sm font-semibold text-slate-700 mb-1"
                      >
                        Phường / Xã
                      </label>
                      <select
                        id="maPX"
                        value={String(formData.maPX ?? "")}
                        disabled={
                          !canManage || isReadOnly || !provinceCode
                        }
                        onChange={(e) =>
                          updateField("maPX", e.target.value || null)
                        }
                        className={selectClass}
                      >
                        <option value="">
                          {!provinceCode
                            ? "Chọn Tỉnh/TP trước"
                            : wardsQuery.isPending
                              ? "Đang tải phường/xã..."
                              : "Chọn phường/xã"}
                        </option>
                        {Boolean(formData.maPX) &&
                          !(wardsQuery.data ?? []).some(
                            (item) => item.code === String(formData.maPX),
                          ) && (
                            <option value={String(formData.maPX)}>
                              {String(formData.maPX)}
                            </option>
                          )}
                        {(wardsQuery.data ?? []).map((item) => (
                          <option key={item.id} value={item.code}>
                            {item.code} - {item.nameVi}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-2 lg:col-span-2">
                      <label
                        htmlFor="diaChi"
                        className="block text-sm font-semibold text-slate-700 mb-1"
                      >
                        Địa chỉ chi tiết
                      </label>
                      <input
                        id="diaChi"
                        type="text"
                        value={String(formData.diaChi ?? "")}
                        disabled={!canManage || isReadOnly}
                        onChange={(e) =>
                          updateField("diaChi", e.target.value || null)
                        }
                        className={inputClass}
                        placeholder="Số nhà, đường phố..."
                      />
                    </div>

                    <div className="col-span-full">
                      <label
                        htmlFor="ghiChu"
                        className="block text-sm font-semibold text-slate-700 mb-1"
                      >
                        Ghi chú
                      </label>
                      <textarea
                        id="ghiChu"
                        rows={2}
                        value={String(formData.ghiChu ?? "")}
                        disabled={!canManage || isReadOnly}
                        onChange={(e) =>
                          updateField("ghiChu", e.target.value || null)
                        }
                        className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-base text-slate-900 outline-none transition-all focus:border-[#064e3b] focus:ring-2 focus:ring-[#064e3b]/15"
                        placeholder="Ghi chú thêm về khách lưu trú"
                      />
                    </div>
                  </div>
                </div>
              ) : citizenshipKind === "FOREIGN" ? (
                /* Foreign Form */
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <label
                        htmlFor="f-hoTen"
                        className="block text-sm font-semibold text-slate-700 mb-1"
                      >
                        Họ và tên <span className="text-red-500">*</span>
                      </label>
                      <input
                        id="f-hoTen"
                        type="text"
                        required
                        aria-invalid={Boolean(activeFieldErrors.hoTen)}
                        value={String(formData.hoTen ?? "")}
                        disabled={!canManage || isReadOnly}
                        onChange={(e) => updateField("hoTen", e.target.value)}
                        onBlur={(e) => {
                          if (e.target.value.trim()) {
                            updateField("hoTen", e.target.value.trim().replace(/\s+/g, " ").toLocaleUpperCase("vi"));
                          }
                        }}
                        className={`${fieldControlClass(inputClass, "hoTen")} uppercase`}
                        placeholder="JOHN DOE"
                      />
                      {renderFieldError("hoTen")}
                    </div>

                    <div>
                      <label
                        htmlFor="quocTich"
                        className="block text-sm font-semibold text-slate-700 mb-1"
                      >
                        Quốc tịch <span className="text-red-500">*</span>
                      </label>
                      <select
                        id="quocTich"
                        required
                        aria-invalid={Boolean(activeFieldErrors.quocTich)}
                        value={String(formData.quocTich ?? "")}
                        disabled={!canManage || isReadOnly}
                        onChange={(e) => updateField("quocTich", e.target.value)}
                        className={fieldControlClass(selectClass, "quocTich")}
                      >
                        <option value="">Chọn quốc tịch</option>
                        {(nationalitiesQuery.data && nationalitiesQuery.data.length > 0
                          ? nationalitiesQuery.data
                          : DEFAULT_NATIONALITIES
                        ).map((item) => (
                          <option key={item.code} value={item.code}>
                            {item.nameVi}
                          </option>
                        ))}
                      </select>
                      {renderFieldError("quocTich")}
                    </div>

                    <div>
                      <label
                        htmlFor="soHoChieu"
                        className="block text-sm font-semibold text-slate-700 mb-1"
                      >
                        Số hộ chiếu <span className="text-red-500">*</span>
                      </label>
                      <input
                        id="soHoChieu"
                        type="text"
                        required
                        aria-invalid={Boolean(activeFieldErrors.soHoChieu)}
                        value={String(formData.soHoChieu ?? "")}
                        disabled={!canManage || isReadOnly}
                        onChange={(e) =>
                          updateField(
                            "soHoChieu",
                            e.target.value.replace(/[^A-Za-z0-9]/g, ""),
                          )
                        }
                        className={fieldControlClass(inputClass, "soHoChieu")}
                        placeholder="EG3688804"
                      />
                      {renderFieldError("soHoChieu")}
                    </div>

                    <div>
                      <label
                        htmlFor="f-gioiTinh"
                        className="block text-sm font-semibold text-slate-700 mb-1"
                      >
                        Giới tính <span className="text-red-500">*</span>
                      </label>
                      <select
                        id="f-gioiTinh"
                        required
                        value={String(formData.gioiTinh ?? "")}
                        disabled={!canManage || isReadOnly}
                        onChange={(e) => updateField("gioiTinh", e.target.value)}
                        className={selectClass}
                      >
                        <option value="">Chọn giới tính</option>
                        <option value="M">Nam</option>
                        <option value="F">Nữ</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="loaiNgayThangNamSinh"
                        className="block text-sm font-semibold text-slate-700 mb-1"
                      >
                        Loại ngày sinh <span className="text-red-500">*</span>
                      </label>
                      <select
                        id="loaiNgayThangNamSinh"
                        value={String(formData.loaiNgayThangNamSinh ?? "D")}
                        disabled={!canManage || isReadOnly}
                        onChange={(e) =>
                          updateField("loaiNgayThangNamSinh", e.target.value)
                        }
                        className={selectClass}
                      >
                        <option value="D">Đầy đủ ngày/tháng/năm</option>
                        <option value="Y">
                          Chỉ có năm sinh (01/01/YYYY)
                        </option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="f-ngayThangNamSinhStr"
                        className="block text-sm font-semibold text-slate-700 mb-1"
                      >
                        Ngày sinh (ngày/tháng/năm){" "}
                        <span className="text-red-500">*</span>
                      </label>
                      <input
                        id="f-ngayThangNamSinhStr"
                        type="text"
                        required
                        aria-invalid={Boolean(activeFieldErrors.ngayThangNamSinhStr)}
                        placeholder={
                          formData.loaiNgayThangNamSinh === "Y"
                            ? "01/01/1985"
                            : "20/06/1985"
                        }
                        value={String(formData.ngayThangNamSinhStr ?? "")}
                        disabled={!canManage || isReadOnly}
                        onChange={(e) =>
                          updateField("ngayThangNamSinhStr", e.target.value)
                        }
                        className={fieldControlClass(inputClass, "ngayThangNamSinhStr")}
                      />
                      {renderFieldError("ngayThangNamSinhStr")}
                    </div>

                    <div>
                      <label
                        htmlFor="f-soPhong"
                        className="block text-sm font-semibold text-slate-700 mb-1"
                      >
                        Số phòng <span className="text-red-500">*</span>
                      </label>
                      <input
                        id="f-soPhong"
                        type="text"
                        required
                        aria-invalid={Boolean(activeFieldErrors.soPhong)}
                        value={String(formData.soPhong ?? "")}
                        disabled={!canManage || isReadOnly}
                        onChange={(e) => updateField("soPhong", e.target.value)}
                        className={fieldControlClass(inputClass, "soPhong")}
                        placeholder="201"
                      />
                      {renderFieldError("soPhong")}
                    </div>

                    <div>
                      <label
                        htmlFor="thoiHanTamTruStr"
                        className="block text-sm font-semibold text-slate-700 mb-1"
                      >
                        Thời hạn tạm trú <span className="text-red-500">*</span>
                      </label>
                      <input
                        id="thoiHanTamTruStr"
                        type="text"
                        required
                        aria-invalid={Boolean(activeFieldErrors.thoiHanTamTruStr)}
                        placeholder="06/12/2026"
                        value={String(formData.thoiHanTamTruStr ?? "")}
                        disabled={!canManage || isReadOnly}
                        onChange={(e) =>
                          updateField("thoiHanTamTruStr", e.target.value)
                        }
                        className={fieldControlClass(inputClass, "thoiHanTamTruStr")}
                      />
                      {renderFieldError("thoiHanTamTruStr")}
                    </div>

                    <div className="sm:col-span-1 lg:col-span-2">
                      <label
                        htmlFor="f-ngayDenCsltStr"
                        className="block text-sm font-semibold text-slate-700 mb-1"
                      >
                        Ngày đến <span className="text-red-500">*</span>
                      </label>
                      <input
                        id="f-ngayDenCsltStr"
                        type="text"
                        required
                        aria-invalid={Boolean(activeFieldErrors.ngayDenCsltStr)}
                        placeholder="05/12/2026"
                        value={String(formData.ngayDenCsltStr ?? "")}
                        disabled={!canManage || isReadOnly}
                        onChange={(e) =>
                          updateField("ngayDenCsltStr", e.target.value)
                        }
                        className={fieldControlClass(inputClass, "ngayDenCsltStr")}
                      />
                      {renderFieldError("ngayDenCsltStr")}
                    </div>

                    <div className="sm:col-span-1 lg:col-span-2">
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <label
                          htmlFor="f-ngayDiDuKienStr"
                          className="block text-sm font-semibold text-slate-700"
                        >
                          Ngày đi dự kiến <span className="text-red-500">*</span>
                        </label>
                        {canManage && !isReadOnly && !isOutOfDateWindow && (
                          <button
                            type="button"
                            onClick={handleShiftNextDay}
                            className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100 whitespace-nowrap"
                          >
                            +1 ngày
                          </button>
                        )}
                      </div>
                      <input
                        id="f-ngayDiDuKienStr"
                        type="text"
                        required
                        aria-invalid={Boolean(activeFieldErrors.ngayDiDuKienStr)}
                        placeholder="06/12/2026"
                        value={String(formData.ngayDiDuKienStr ?? "")}
                        disabled={!canManage || isReadOnly}
                        onChange={(e) =>
                          updateField("ngayDiDuKienStr", e.target.value)
                        }
                        className={fieldControlClass(inputClass, "ngayDiDuKienStr")}
                      />
                      {renderFieldError("ngayDiDuKienStr")}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>

            {/* Pinned Footer */}
            <div className="flex flex-col-reverse gap-3 border-t border-slate-100 bg-slate-50/60 px-6 py-4 sm:px-8 sm:flex-row sm:items-center sm:justify-between shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-12 items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-3 text-base font-semibold text-slate-700 shadow-xs transition-all hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#064e3b]"
              >
                Đóng
              </button>

              <div className="flex flex-wrap items-center gap-3">
                {canManage && !isReadOnly && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleSaveDraft()}
                    className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-emerald-600 bg-white px-5 py-3 text-base font-bold text-emerald-800 shadow-xs transition-all hover:bg-emerald-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:opacity-50"
                  >
                    {isSavingDraft ? "Đang lưu thông tin…" : "Lưu thông tin"}
                  </button>
                )}

                {canManage && !isReadOnly && (!retryFailedOnly || detailQuery.data?.declaration?.status === "FAILED") ? (
                  <button
                    type="submit"
                    disabled={isBusy || Boolean(sendBlockedReason)}
                    className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#064e3b] px-6 py-3 text-base font-bold text-white shadow-md transition-all hover:bg-[#043327] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#064e3b] disabled:opacity-50"
                  >
                    {submitMutation.isPending ? "Đang gửi…" : detailQuery.data?.declaration?.status === "FAILED" ? "Gửi lại BCA" : "Gửi BCA"}
                  </button>
                ) : isActuallySubmitted ? (
                  <span className="inline-flex min-h-12 items-center rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-3 text-base font-semibold text-emerald-800 whitespace-nowrap">
                    Hồ sơ của lần lưu trú này đã gửi BCA
                  </span>
                ) : isReadOnly && detailQuery.isSuccess ? (
                  <span role="status" className="text-base text-amber-900 text-pretty">
                    Hồ sơ đang gửi, cần đối soát hoặc đã hủy. Chỉ xem; không sửa hay gửi lại.
                  </span>
                ) : null}
              </div>
            </div>
            {canManage && !isReadOnly && sendBlockedReason ? <p role="status" className="px-8 pb-4 text-base text-amber-900">{sendBlockedReason}</p> : null}
          </form>
        )}
      </div>
    </div>
  );
}

function KbttDevInterventionModal({
  hotelId: _hotelId,
  allRows,
  isDevMode,
  onToggleDevMode,
  devModalEdits,
  onUpdateDevModalEdit,
  onSaveDevModalRow,
  onSaveAllDevModalRows,
  onDevResetAll,
  onClose,
  onOpenDetail,
  isDevLoading,
}: {
  hotelId: string;
  allRows: KbttDeclarationListItem[];
  isDevMode: boolean;
  onToggleDevMode: (val: boolean) => void;
  devModalEdits: Record<string, string>;
  onUpdateDevModalEdit: (occupantId: string, value: string) => void;
  onSaveDevModalRow: (
    row: KbttDeclarationListItem,
    customIdentity?: string,
  ) => Promise<void>;
  onSaveAllDevModalRows: () => Promise<void>;
  onDevResetAll: (generateRandomIdentity?: boolean) => Promise<void>;
  onClose: () => void;
  onOpenDetail?: (row: KbttDeclarationListItem) => void;
  isDevLoading: boolean;
}) {
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allRows;
    return allRows.filter(
      (r) =>
        (r.fullName ?? "").toLowerCase().includes(q) ||
        (r.roomNumber ?? "").toLowerCase().includes(q) ||
        (r.identityNumber ?? "").toLowerCase().includes(q),
    );
  }, [allRows, search]);

  const generateRandomForOccupant = (row: KbttDeclarationListItem) => {
    const isVn =
      row.citizenshipKind === "VIETNAMESE" ||
      row.nationality === "VNM" ||
      !row.nationality;
    let generated = "";
    if (isVn) {
      const provinces = [
        "001",
        "079",
        "031",
        "048",
        "092",
        "038",
        "036",
        "024",
      ];
      const province = provinces[Math.floor(Math.random() * provinces.length)];
      const centuryGender = Math.floor(Math.random() * 4).toString();
      const year = Math.floor(Math.random() * 20 + 80)
        .toString()
        .slice(-2);
      const randomSuffix = Math.floor(Math.random() * 1000000)
        .toString()
        .padStart(6, "0");
      generated = `${province}${centuryGender}${year}${randomSuffix}`;
    } else {
      const letters = ["B", "C", "E", "G", "K", "N", "P"];
      const letter = letters[Math.floor(Math.random() * letters.length)];
      const digits = Math.floor(Math.random() * 100000000)
        .toString()
        .padStart(8, "0");
      generated = `${letter}${digits}`;
    }
    onUpdateDevModalEdit(row.occupantId, generated);
  };

  const pendingCount = Object.keys(devModalEdits).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="dev-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
    >
      <div className="relative flex max-h-[92vh] w-full max-w-5xl flex-col rounded-3xl bg-white shadow-2xl overflow-hidden border border-amber-200">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-amber-200 bg-amber-50/70 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-900">
              <WrenchIcon className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="dev-modal-title"
                className="text-lg font-semibold text-slate-900"
              >
                Công cụ chỉnh số giấy tờ & Đặt lại hồ sơ
              </h2>
              <p className="text-xs text-slate-600">
                Sửa số giấy tờ và đặt lại trạng thái hồ sơ về Chưa gửi để gửi lại lên Cổng BCA.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-amber-800 hover:bg-amber-200/50 hover:text-amber-950 transition-colors"
            aria-label="Đóng bảng công cụ"
          >
            ✕
          </button>
        </div>

        {/* Quick Actions Panel */}
        <div className="grid grid-cols-1 gap-3 border-b border-slate-100 bg-slate-50/50 p-6 md:grid-cols-2">
          {/* Card 1: Reset all to DRAFT */}
          <div className="flex flex-col justify-between rounded-2xl border border-amber-200/80 bg-white p-4 shadow-2xs">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-lg">🔄</span>
                <h3 className="font-bold text-slate-900">
                  Đặt lại toàn bộ về Chưa gửi
                </h3>
              </div>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                Đổi trạng thái toàn bộ hồ sơ đang Đã gửi / Thất bại về <span className="font-semibold text-amber-800">Chưa gửi</span> để sẵn sàng gửi lại cổng khai báo.
              </p>
            </div>
            <div className="mt-3.5 pt-2 border-t border-slate-100 flex items-center justify-end">
              <button
                type="button"
                disabled={isDevLoading}
                onClick={() => void onDevResetAll(false)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-2xs hover:bg-amber-700 disabled:opacity-50 transition-colors"
              >
                <RefreshIcon className={`h-3.5 w-3.5 ${isDevLoading ? "animate-spin" : ""}`} />
                <span>Đặt lại tất cả về Chưa gửi</span>
              </button>
            </div>
          </div>

          {/* Card 2: Generate random CCCD/Passport + Reset */}
          <div className="flex flex-col justify-between rounded-2xl border border-emerald-200/80 bg-white p-4 shadow-2xs">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-lg">🎲</span>
                <h3 className="font-bold text-slate-900">
                  Tạo số giấy tờ hợp lệ &amp; Đặt lại
                </h3>
              </div>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                Tự động tạo CCCD 12 số hợp lệ cho khách Việt Nam hoặc Hộ chiếu cho khách quốc tế cho <span className="font-semibold text-emerald-800">toàn bộ khách</span>, lưu thông tin và đặt lại hồ sơ về Chưa gửi.
              </p>
            </div>
            <div className="mt-3.5 pt-2 border-t border-slate-100 flex items-center justify-end">
              <button
                type="button"
                disabled={isDevLoading}
                onClick={() => void onDevResetAll(true)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[#064e3b] px-3.5 py-1.5 text-xs font-bold text-white shadow-2xs hover:bg-[#043327] disabled:opacity-50 transition-colors"
              >
                <SparklesIcon className="h-3.5 w-3.5" />
                <span>Tạo giấy tờ &amp; Đặt lại toàn bộ</span>
              </button>
            </div>
          </div>
        </div>

        {/* Cho phép chỉnh sửa & toolbar tìm kiếm */}
        <div className="flex flex-col gap-3 border-b border-slate-100 bg-white px-6 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              role="switch"
              aria-checked={isDevMode}
              onClick={() => onToggleDevMode(!isDevMode)}
              className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                isDevMode ? "bg-amber-600" : "bg-slate-300"
              }`}
            >
              <span
                aria-hidden="true"
                className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs ring-0 transition duration-200 ease-in-out ${
                  isDevMode ? "translate-x-4" : "translate-x-0"
                }`}
              />
            </button>
            <span
              onClick={() => onToggleDevMode(!isDevMode)}
              className="text-xs font-semibold text-slate-800 cursor-pointer select-none"
            >
              Bật chế độ sửa nhanh Số giấy tờ trên bảng chính (cho phép gõ trực tiếp khi hồ sơ đã gửi)
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative min-w-[220px]">
              <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                placeholder="Tìm khách / phòng..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-8.5 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8.5 pr-3 text-xs text-slate-800 outline-none focus:border-amber-500 focus:bg-white"
              />
            </div>
          </div>
        </div>

        {/* Occupant list table */}
        <div className="flex-1 overflow-y-auto p-6">
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200 sticky top-0 z-10">
                <tr>
                  <th className="px-3.5 py-2.5 w-24">Phòng</th>
                  <th className="px-3.5 py-2.5">Họ tên & Quốc tịch</th>
                  <th className="px-3.5 py-2.5 w-32">Trạng thái</th>
                  <th className="px-3.5 py-2.5 w-36">Số giấy tờ</th>
                  <th className="px-3.5 py-2.5">Sửa đổi Số giấy tờ mới</th>
                  <th className="px-3.5 py-2.5 text-right w-44">Hành động</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filtered.map((row) => {
                  const status = getDeclarationStatus(row);
                  const currentIdentity = row.identityNumber ?? "—";
                  const editedIdentity = devModalEdits[row.occupantId] ?? "";
                  const hasEdit = Boolean(devModalEdits[row.occupantId]);

                  return (
                    <tr
                      key={row.occupantId}
                      className={`hover:bg-slate-50/80 transition-colors ${
                        hasEdit ? "bg-amber-50/30" : ""
                      }`}
                    >
                      <td className="px-3.5 py-2.5 font-bold text-slate-800">
                        Phòng {row.roomNumber ?? "—"}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="font-semibold text-slate-900">
                          {row.fullName}
                        </div>
                        <div className="text-xs text-slate-500">
                          {row.nationality === "VNM" || row.citizenshipKind === "VIETNAMESE"
                            ? "🇻🇳 Việt Nam"
                            : `🌐 ${row.nationality || "Quốc tế"}`}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold ${status.badgeClass}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${status.dotColor}`} />
                          {status.label}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-slate-700">
                        {currentIdentity}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            placeholder={row.identityNumber || "Nhập số giấy tờ mới"}
                            value={hasEdit ? editedIdentity : ""}
                            onChange={(e) =>
                              onUpdateDevModalEdit(
                                row.occupantId,
                                e.target.value,
                              )
                            }
                            className={`h-8 w-full max-w-[180px] rounded-lg border px-2.5 font-mono text-xs outline-none transition-colors ${
                              hasEdit
                                ? "border-amber-400 bg-amber-50/50 font-bold text-amber-950"
                                : "border-slate-200 bg-white text-slate-800 focus:border-amber-500"
                            }`}
                          />
                          <button
                            type="button"
                            title="Tạo số giấy tờ ngẫu nhiên hợp lệ"
                            onClick={() => generateRandomForOccupant(row)}
                            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:border-slate-300"
                          >
                            <SparklesIcon className="h-3 w-3 text-amber-600" />
                            <span>Tạo ngẫu nhiên</span>
                          </button>
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {onOpenDetail && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenDetail(row);
                              }}
                              title="Mở box chỉnh chi tiết hồ sơ (Tỉnh, Phường/Xã, địa chỉ...)"
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 shadow-2xs hover:border-[#064e3b] hover:bg-slate-50 transition-colors"
                            >
                              <PencilIcon className="h-3 w-3 text-slate-500" />
                              <span>Sửa chi tiết</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isDevLoading || !hasEdit}
                            onClick={() => void onSaveDevModalRow(row)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-amber-600 px-3 text-xs font-bold text-white shadow-2xs hover:bg-amber-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                          >
                            <span>Lưu</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <div className="text-xs text-slate-500">
            {filtered.length} khách lưu trú • Khi lưu, số giấy tờ được cập nhật vào hồ sơ khách và trạng thái chuyển về Chưa gửi.
          </div>
          <div className="flex items-center gap-2.5">
            {pendingCount > 0 && (
              <button
                type="button"
                disabled={isDevLoading}
                onClick={() => void onSaveAllDevModalRows()}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white shadow-2xs hover:bg-emerald-700 disabled:opacity-50 transition-colors"
              >
                Lưu tất cả ({pendingCount})
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-9 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-100 transition-colors"
            >
              Đóng
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
