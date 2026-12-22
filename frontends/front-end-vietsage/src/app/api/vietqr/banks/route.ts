import { NextResponse } from "next/server";
import { FALLBACK_VIETQR_BANKS, type VietQrBankOption } from "@/features/billing/utils/vietqr-banks";

export const revalidate = 86400;

interface VietQrV3BankRaw {
  bin?: unknown;
  code?: unknown;
  shortName?: unknown;
  transferSupported?: unknown;
}

interface VietQrV3Response {
  code?: unknown;
  data?: VietQrV3BankRaw[];
}

export async function GET() {
  try {
    const res = await fetch("https://api.vietqr.io/v3/banks", {
      headers: { Accept: "application/json" },
      next: { revalidate: 86400 },
      signal: AbortSignal.timeout(8000),
    });

    if (res.ok) {
      const json = (await res.json()) as VietQrV3Response;
      if (Array.isArray(json.data)) {
        const seen = new Set<string>();
        const items: VietQrBankOption[] = [];
        for (const raw of json.data) {
          if (raw.transferSupported !== true) continue;
          const code = typeof raw.code === "string" ? raw.code.trim().toUpperCase() : "";
          const bin = typeof raw.bin === "string" ? raw.bin.trim() : "";
          const shortName = typeof raw.shortName === "string" ? raw.shortName.trim() : "";
          if (!code || !shortName || seen.has(code)) continue;
          seen.add(code);
          items.push({ code, bin, shortName });
        }
        if (items.length > 0) {
          return NextResponse.json({
            success: true,
            data: { items },
          });
        }
      }
    }
  } catch {
    // Graceful fallback below if external VietQR API is unreachable.
  }

  return NextResponse.json({
    success: true,
    data: { items: [...FALLBACK_VIETQR_BANKS] },
  });
}
