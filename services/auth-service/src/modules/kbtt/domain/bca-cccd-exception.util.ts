import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
import { kbttUnavailable } from "../infrastructure/kbtt.config";

const CCCD_HMAC_SALT = Buffer.from("vietsage:kbtt:cccd-exception-hmac", "utf8");

export function normalizeCccd(raw: string): string {
  return raw
    .trim()
    .replace(/[\s._-]+/g, "")
    .toUpperCase();
}

export function maskCccd(normalized: string): string {
  const clean = normalizeCccd(normalized);
  if (clean.length <= 4) {
    return "*".repeat(Math.max(4, clean.length));
  }
  return `${"*".repeat(clean.length - 4)}${clean.slice(-4)}`;
}

function decodeStrict32ByteBase64(value: string | undefined): Buffer | null {
  if (!value || typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const buf = Buffer.from(trimmed, "base64");
  if (buf.length !== 32 || buf.toString("base64") !== trimmed) {
    return null;
  }
  return buf;
}

export function resolveCccdHmacKey(env: NodeJS.ProcessEnv = process.env): {
  key: Buffer;
  keyVersion: number;
} {
  const rawVersion = env.KBTT_CCCD_HMAC_KEY_VERSION;
  const parsedVersion = rawVersion ? Number(rawVersion) : 1;
  const keyVersion =
    Number.isInteger(parsedVersion) && parsedVersion >= 1 && parsedVersion <= 1000
      ? parsedVersion
      : 1;

  const dedicated = decodeStrict32ByteBase64(env.KBTT_CCCD_HMAC_KEY);
  if (dedicated) {
    return { key: dedicated, keyVersion };
  }

  const master = decodeStrict32ByteBase64(env.KBTT_CREDENTIAL_ENCRYPTION_KEY);
  if (master) {
    const derived = Buffer.from(
      hkdfSync("sha256", master, CCCD_HMAC_SALT, Buffer.from(`v${keyVersion}`, "utf8"), 32),
    );
    return { key: derived, keyVersion };
  }

  throw kbttUnavailable();
}

export function computeCccdHmac(
  rawCccd: string,
  tenantId: string,
  env: NodeJS.ProcessEnv = process.env,
): { hmac: string; keyVersion: number; maskedCccd: string; normalizedCccd: string } {
  const normalizedCccd = normalizeCccd(rawCccd);
  const { key, keyVersion } = resolveCccdHmacKey(env);
  // Tenant-domain separation prevents cross-tenant correlation of hashes.
  const payload = JSON.stringify([tenantId.trim(), normalizedCccd]);
  const hmac = createHmac("sha256", key).update(payload, "utf8").digest("hex");
  return {
    hmac,
    keyVersion,
    maskedCccd: maskCccd(normalizedCccd),
    normalizedCccd,
  };
}

export function verifyCccdHmac(
  rawCccd: string,
  tenantId: string,
  expectedHex: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (!/^[0-9a-f]{64}$/i.test(expectedHex)) return false;
  const { hmac } = computeCccdHmac(rawCccd, tenantId, env);
  const actualBuf = Buffer.from(hmac, "hex");
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), "hex");
  if (actualBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(actualBuf, expectedBuf);
}

export function extractCandidateVietnameseCccd(params: {
  declarationKind: "VIETNAMESE" | "FOREIGN";
  draft?: Record<string, unknown> | null;
  occupantIdentityNumber?: string | null;
}): string | null {
  if (params.declarationKind !== "VIETNAMESE") return null;
  const draft = params.draft ?? {};
  const loaiGiayTo =
    typeof draft.loaiGiayTo === "number"
      ? draft.loaiGiayTo
      : typeof draft.loaiGiayTo === "string" && /^\d+$/.test(draft.loaiGiayTo)
        ? Number(draft.loaiGiayTo)
        : null;
  if (loaiGiayTo !== null && loaiGiayTo !== 1 && loaiGiayTo !== 8) {
    return null;
  }
  const rawNumber =
    typeof draft.soGiayTo === "string" && draft.soGiayTo.trim()
      ? draft.soGiayTo
      : (params.occupantIdentityNumber ?? "");
  const normalized = normalizeCccd(rawNumber);
  return /^\d{12}$/.test(normalized) ? normalized : null;
}
