import { randomBytes } from "node:crypto";

export interface VietQrParams {
  bankCode: string | null | undefined;
  accountNumber: string | null | undefined;
  accountName?: string | null | undefined;
  amount: number;
  description: string;
}

/**
 * Builds a standard VietQR QuickLink URL (NAPAS 247) so Super Admin can scan once
 * with any Vietnamese banking app and transfer the exact bundled payout amount.
 */
export function buildVietQrImageUrl(input: VietQrParams): string | null {
  const bankCode = input.bankCode?.trim().toUpperCase() ?? "";
  const accountNumber = input.accountNumber?.trim() ?? "";
  const amount = Math.round(Number(input.amount));
  if (!bankCode || !accountNumber || !Number.isFinite(amount) || amount <= 0) {
    return null;
  }

  const params = new URLSearchParams({
    amount: String(amount),
    addInfo: input.description.trim().slice(0, 50),
  });
  const accountName = input.accountName?.trim();
  if (accountName) {
    params.set("accountName", accountName);
  }

  return `https://img.vietqr.io/image/${encodeURIComponent(bankCode)}-${encodeURIComponent(accountNumber)}-compact2.png?${params.toString()}`;
}

/**
 * Generates a compact, bank-memo-safe unique payout batch code (e.g. VSPAY261223A7K2).
 */
export function generatePayoutBatchCode(now: Date = new Date()): string {
  const vnNow = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const yy = String(vnNow.getUTCFullYear()).slice(-2);
  const mm = String(vnNow.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(vnNow.getUTCDate()).padStart(2, "0");
  const suffix = randomBytes(3).toString("hex").slice(0, 4).toUpperCase();
  return `VSPAY${yy}${mm}${dd}${suffix}`;
}

/**
 * Converts a YYYY-MM string into [start, end) Date bounds in Asia/Ho_Chi_Minh (+07:00).
 */
export function resolveVietnamMonthRange(month?: string | null): { start: Date; end: Date } | null {
  if (!month) return null;
  const match = month.trim().match(/^(\d{4})-(0[1-9]|1[0-2])$/);
  if (!match) return null;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const nextYear = monthIndex === 11 ? year + 1 : year;
  const nextMonthIndex = monthIndex === 11 ? 0 : monthIndex + 1;

  // 00:00:00+07:00 equals UTC minus 7 hours.
  const start = new Date(Date.UTC(year, monthIndex, 1, -7, 0, 0, 0));
  const end = new Date(Date.UTC(nextYear, nextMonthIndex, 1, -7, 0, 0, 0));
  return { start, end };
}
