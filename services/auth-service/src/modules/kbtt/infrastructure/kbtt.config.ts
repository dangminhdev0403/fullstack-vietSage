import { ServiceUnavailableException } from "@nestjs/common";
import { z } from "zod";

const base64 = z
  .string()
  .min(4)
  .max(4096)
  .refine((value) => Buffer.from(value, "base64").toString("base64") === value);
const configSchema = z
  .object({
    KBTT_BASE_URL: z
      .url()
      .refine((value) => new URL(value).protocol === "https:")
      .transform((value) => value.replace(/\/+$/, ""))
      .optional(),
    KBTT_LOGIN_BASIC_AUTH_VALUE: base64.optional(),
    KBTT_TOKEN_BASIC_AUTH_VALUE: base64.optional(),
    KBTT_CREDENTIAL_ENCRYPTION_KEY: base64
      .refine((value) => Buffer.from(value, "base64").length === 32)
      .optional(),
    KBTT_CCCD_HMAC_KEY: base64
      .refine((value) => Buffer.from(value, "base64").length === 32)
      .optional(),
    KBTT_CCCD_HMAC_KEY_VERSION: z.coerce.number().int().min(1).max(1000).optional(),
  })
  .refine((config) => {
    const values = [
      config.KBTT_BASE_URL,
      config.KBTT_LOGIN_BASIC_AUTH_VALUE,
      config.KBTT_TOKEN_BASIC_AUTH_VALUE,
      config.KBTT_CREDENTIAL_ENCRYPTION_KEY,
    ];
    return values.filter(Boolean).length === 0 || values.every(Boolean);
  });

export function loadKbttConfig(env: NodeJS.ProcessEnv = process.env) {
  const parsed = configSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(
      "Invalid KBTT configuration: configure the HTTPS base URL, both Basic auth values and the 32-byte encryption key",
    );
  }
  return parsed.data;
}

export function kbttUnavailable() {
  return new ServiceUnavailableException({
    code: "KBTT_UNAVAILABLE",
    message: "Kết nối KBTT chưa sẵn sàng. Vui lòng liên hệ quản trị viên.",
  });
}
