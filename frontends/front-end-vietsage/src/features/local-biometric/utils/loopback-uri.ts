export function validateEphemeralPort(port: unknown): number {
  const p = typeof port === "string" && /^\d{4,5}$/.test(port)
    ? Number(port)
    : port;
  if (typeof p !== "number" || !Number.isInteger(p) || p < 1024 || p > 65535) {
    throw new Error("Cổng loopback không hợp lệ (yêu cầu cổng tạm thời từ 1024 đến 65535)");
  }
  return p;
}

export function validateNonce(state: unknown): string {
  const s = String(state ?? "").trim();
  if (!s || !/^[A-Za-z0-9_-]+$/.test(s) || s.length > 256) {
    throw new Error("Tham số state không hợp lệ");
  }
  return s;
}

export function validateChallenge(challenge: unknown): string {
  const c = String(challenge ?? "").trim();
  if (!/^[A-Za-z0-9_-]{43}$/.test(c)) {
    throw new Error("Tham số challenge không hợp lệ");
  }
  return c;
}

export function buildScannerLoopbackUrl(
  port: number | string,
  code: string,
  state: string,
): string {
  const validatedPort = validateEphemeralPort(port);
  const validatedState = validateNonce(state);
  const cleanCode = String(code ?? "").trim();
  if (!cleanCode) {
    throw new Error("Mã kết nối không hợp lệ");
  }
  return `http://127.0.0.1:${validatedPort}/vietsage-scanner/connect?code=${encodeURIComponent(cleanCode)}&state=${encodeURIComponent(validatedState)}`;
}
