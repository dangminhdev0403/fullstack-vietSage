import { Injectable, Logger } from "@nestjs/common";
import { randomBytes } from "node:crypto";

export interface BcaSpanContext {
  traceId: string;
  spanId: string;
  spanName: string;
}

const REDACTED_KEYS = new Set([
  "password",
  "token",
  "accesstoken",
  "refreshtoken",
  "authorization",
  "cccd",
  "sogiayto",
  "sohochieu",
  "identitynumber",
  "secret",
  "ciphertext",
]);

function sanitizeAttributes(
  attrs: Record<string, unknown>,
): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(attrs)) {
    if (REDACTED_KEYS.has(key.toLowerCase())) {
      out[key] = "[REDACTED]";
      continue;
    }
    if (
      value === null ||
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      out[key] = value;
    } else if (value instanceof Date) {
      out[key] = value.toISOString();
    } else if (typeof value === "bigint" || typeof value === "symbol") {
      out[key] = value.toString();
    } else if (value !== undefined) {
      out[key] = JSON.stringify(value) ?? null;
    }
  }
  return out;
}

/**
 * Zero-dependency W3C trace/span structured logging seam.
 * Drop-in replacement point if @opentelemetry/api is installed later.
 */
@Injectable()
export class BcaTelemetryService {
  private readonly logger = new Logger("BcaSubmissionTelemetry");

  newTraceId(): string {
    return randomBytes(16).toString("hex");
  }

  private newSpanId(): string {
    return randomBytes(8).toString("hex");
  }

  async withSpan<T>(
    spanName: string,
    attributes: Record<string, unknown>,
    fn: (ctx: BcaSpanContext) => Promise<T>,
    parentTraceId?: string,
  ): Promise<T> {
    const traceId = parentTraceId && parentTraceId.length <= 64 ? parentTraceId : this.newTraceId();
    const spanId = this.newSpanId();
    const startedAt = Date.now();
    const safeAttrs = sanitizeAttributes(attributes);
    try {
      const result = await fn({ traceId, spanId, spanName });
      this.logger.log(
        JSON.stringify({
          event: "bca.span.ok",
          spanName,
          traceId,
          spanId,
          durationMs: Date.now() - startedAt,
          ...safeAttrs,
        }),
      );
      return result;
    } catch (error: unknown) {
      const rawCode =
        error && typeof error === "object" && "code" in error
          ? (error as { code?: unknown }).code
          : undefined;
      const code =
        typeof rawCode === "string" || typeof rawCode === "number"
          ? String(rawCode)
          : error instanceof Error
            ? error.name
            : "ERROR";
      this.logger.warn(
        JSON.stringify({
          event: "bca.span.error",
          spanName,
          traceId,
          spanId,
          durationMs: Date.now() - startedAt,
          errorCode: code,
          ...safeAttrs,
        }),
      );
      throw error;
    }
  }

  recordEvent(
    eventName: string,
    attributes: Record<string, unknown>,
    level: "log" | "warn" | "error" = "log",
  ) {
    const payload = JSON.stringify({
      event: eventName,
      ts: new Date().toISOString(),
      ...sanitizeAttributes(attributes),
    });
    if (level === "error") this.logger.error(payload);
    else if (level === "warn") this.logger.warn(payload);
    else this.logger.log(payload);
  }
}
