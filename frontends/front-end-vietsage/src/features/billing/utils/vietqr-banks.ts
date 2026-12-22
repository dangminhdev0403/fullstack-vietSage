export interface VietQrBankOption {
  code: string;
  bin: string;
  shortName: string;
}

/**
 * Fallback subset used only while loading / if api.vietqr.io/v3/banks is temporarily unreachable.
 * Primary source is live https://api.vietqr.io/v3/banks via /api/vietqr/banks.
 */
export const FALLBACK_VIETQR_BANKS: readonly VietQrBankOption[] = [
  { bin: "970436", code: "VCB", shortName: "Vietcombank" },
  { bin: "970407", code: "TCB", shortName: "Techcombank" },
  { bin: "970422", code: "MB", shortName: "MBBank" },
  { bin: "970418", code: "BIDV", shortName: "BIDV" },
  { bin: "970415", code: "ICB", shortName: "VietinBank" },
  { bin: "970416", code: "ACB", shortName: "ACB" },
  { bin: "970432", code: "VPB", shortName: "VPBank" },
  { bin: "970423", code: "TPB", shortName: "TPBank" },
  { bin: "970403", code: "STB", shortName: "Sacombank" },
  { bin: "970437", code: "HDB", shortName: "HDBank" },
  { bin: "970441", code: "VIB", shortName: "VIB" },
  { bin: "970443", code: "SHB", shortName: "SHB" },
  { bin: "970426", code: "MSB", shortName: "MSB" },
  { bin: "970448", code: "OCB", shortName: "OCB" },
  { bin: "970449", code: "LPB", shortName: "LPBank" },
  { bin: "970405", code: "VBA", shortName: "Agribank" },
  { bin: "970431", code: "EIB", shortName: "Eximbank" },
  { bin: "970428", code: "NAB", shortName: "NamABank" },
  { bin: "970429", code: "SCB", shortName: "SCB" },
  { bin: "970440", code: "SEAB", shortName: "SeABank" },
  { bin: "546034", code: "CAKE", shortName: "CAKE" },
  { bin: "963388", code: "TIMO", shortName: "Timo" },
] as const;

export function getVietQrBankLabel(
  code: string | null | undefined,
  banks: readonly VietQrBankOption[] = FALLBACK_VIETQR_BANKS,
): string {
  if (!code) return "—";
  const upper = code.trim().toUpperCase();
  const found =
    banks.find((b) => b.code.toUpperCase() === upper || b.bin === upper) ??
    FALLBACK_VIETQR_BANKS.find((b) => b.code.toUpperCase() === upper || b.bin === upper);
  return found ? found.shortName : upper;
}

export function buildVietQrUrl(params: {
  bankCode: string | null | undefined;
  accountNumber: string | null | undefined;
  accountName?: string | null | undefined;
  amount: number;
  description: string;
}): string | null {
  const bankCode = params.bankCode?.trim().toUpperCase() ?? "";
  const accountNumber = params.accountNumber?.trim() ?? "";
  const amount = Math.round(Number(params.amount));
  if (!bankCode || !accountNumber || !Number.isFinite(amount) || amount <= 0) {
    return null;
  }
  const search = new URLSearchParams({
    amount: String(amount),
    addInfo: params.description.trim().slice(0, 50),
  });
  const accountName = params.accountName?.trim();
  if (accountName) {
    search.set("accountName", accountName);
  }
  return `https://img.vietqr.io/image/${encodeURIComponent(bankCode)}-${encodeURIComponent(accountNumber)}-compact2.png?${search.toString()}`;
}
