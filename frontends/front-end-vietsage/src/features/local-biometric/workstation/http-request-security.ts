export function sameOrigin(request: Request): boolean {
  const supplied = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;

  const validOrigins = new Set<string>();

  try {
    validOrigins.add(new URL(request.url).origin);
  } catch {}

  const rawHost = request.headers.get("host");
  if (rawHost) {
    const host = rawHost.split(",")[0].trim();
    validOrigins.add(`http://${host}`);
    validOrigins.add(`https://${host}`);
  }

  const forwardedHost = request.headers.get("x-forwarded-host");
  if (forwardedHost) {
    const host = forwardedHost.split(",")[0].trim();
    validOrigins.add(`http://${host}`);
    validOrigins.add(`https://${host}`);
  }

  const envAppUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL;
  if (envAppUrl) {
    try {
      validOrigins.add(new URL(envAppUrl).origin);
    } catch {}
  }

  return request.method === "GET"
    ? !supplied || validOrigins.has(supplied)
    : !!supplied && validOrigins.has(supplied);
}

export async function limitedBytes(
  request: Request,
  max = 15 * 1024 * 1024,
): Promise<Uint8Array> {
  const length = request.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > max)) {
    throw new RangeError("BODY_LIMIT");
  }
  const reader = request.body?.getReader();
  if (!reader) throw new Error("INVALID_BODY");
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel();
        throw new RangeError("BODY_LIMIT");
      }
      chunks.push(value);
    }
    if (!size) throw new Error("INVALID_BODY");
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    return bytes;
  } finally {
    reader.releaseLock();
  }
}
