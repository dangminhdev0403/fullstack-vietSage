import { Logger } from "@nestjs/common";
import { config } from "dotenv";
import type { StringValue } from "ms";
import { randomInt } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

const envPath = path.resolve(".env");
if (fs.existsSync(envPath)) {
  config({ path: envPath });
}

const ConfigSchema = z.object({
  DATABASE_URL: z.string().min(1),
  DATABASE_POOL_MAX: z.string().optional(),
  DATABASE_CONNECTION_TIMEOUT_MS: z.string().optional(),
  DATABASE_IDLE_TIMEOUT_MS: z.string().optional(),
  DATABASE_LOCK_TIMEOUT_MS: z.string().optional(),
  DATABASE_STATEMENT_TIMEOUT_MS: z.string().optional(),
  DATABASE_QUERY_TIMEOUT_MS: z.string().optional(),
  DATABASE_TRANSACTION_TIMEOUT_MS: z.string().optional(),
  HTTP_REQUEST_TIMEOUT_MS: z.string().optional(),
  HTTP_HEADERS_TIMEOUT_MS: z.string().optional(),
  HTTP_KEEP_ALIVE_TIMEOUT_MS: z.string().optional(),
  NODE_ENV: z.string().min(1),
  PORT: z.string().regex(/^\d+$/, "PORT must be a numeric string"),
  JWT_ACCESS_SECRET: z.string().min(1),
  JWT_REFRESH_SECRET: z.string().min(1),
  JWT_ACCESS_TTL: z.string().min(1),
  JWT_REFRESH_TTL: z.string().min(1),
  JWT_ISSUER: z.string().optional(),
  JWT_AUDIENCE: z.string().optional(),
  AUTH_SESSION_IDLE_TTL: z.string().optional(),
  AUTH_SESSION_ABSOLUTE_TTL: z.string().optional(),
  SCANNER_SESSION_IDLE_TTL: z.string().optional(),
  SCANNER_SESSION_ABSOLUTE_TTL: z.string().optional(),
  AUTH_REFRESH_IDEMPOTENCY_TTL_SECONDS: z.string().optional(),
  AUTH_IDEMPOTENCY_ENCRYPTION_KEY: z.string().optional(),
  AUTH_LEGACY_REFRESH_ACCEPT_UNTIL: z.string().optional(),
  AUTHZ_ENFORCEMENT_ENABLED: z.string().optional(),

  AUTHZ_STRICT_MODE: z.string().optional(),
  AUTH_ADMIN_EMAIL: z.string().optional(),
  AUTH_ADMIN_NAME: z.string().optional(),
  AUTH_ADMIN_PASSWORD: z.string().optional(),
  CORS_ORIGINS: z.string().optional(),
  SWAGGER_ENABLED: z.string().optional(),
  AUTH_LOGIN_RATE_LIMIT_TTL_SECONDS: z.string().optional(),
  AUTH_LOGIN_RATE_LIMIT_LIMIT: z.string().optional(),
  AUTH_REFRESH_RATE_LIMIT_TTL_SECONDS: z.string().optional(),
  AUTH_REFRESH_RATE_LIMIT_LIMIT: z.string().optional(),
  LOCALMATE_KNOWLEDGE_RATE_LIMIT_TTL_SECONDS: z.string().optional(),
  LOCALMATE_KNOWLEDGE_RATE_LIMIT_LIMIT: z.string().optional(),
  AUTH_TRUSTED_PROXIES: z.string().optional(),
  GOOGLE_APPLICATION_CREDENTIALS: z.string().optional(),
  GOOGLE_SERVICE_CATEGORY_RANGE: z.string().optional(),
  GOOGLE_SERVICE_ITEM_RANGE: z.string().optional(),
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_WEBHOOK_SECRET: z.string().optional(),
  TELEGRAM_KBTT_AGGREGATE_CHAT_ID: z.string().optional(),
  TELEGRAM_KBTT_ENABLE_SINGLE_NOTIFICATIONS: z.string().optional(),
  PAYMENT_WEBHOOK_SECRET: z.string().optional(),
  REQUEST_REALTIME_ENABLED: z.string().optional(),
  REQUEST_REALTIME_TICKET_SECRET: z.string().optional(),
  REQUEST_REALTIME_TICKET_TTL_SECONDS: z.string().optional(),
  KBTT_BASE_URL: z
    .url("KBTT_BASE_URL must be a valid URL")
    .refine((value) => new URL(value).protocol === "https:", "KBTT_BASE_URL must use HTTPS")
    .optional(),
  KBTT_CCCD_HMAC_KEY: z.string().min(4).max(4096).optional(),
  KBTT_CCCD_HMAC_KEY_VERSION: z.coerce.number().int().min(1).max(1000).optional(),
  LOCALMATE_KNOWLEDGE_API_KEY: z.string().optional(),
  CHANNEX_STAGING_VND_TO_GBP_RATE: z.string().optional(),
  STRIPE_CHECKOUT_ENABLED: z.string().optional(),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_CHECKOUT_RETURN_BASE_URL: z.string().optional(),
  DIRECT_BOOKING_STRIPE_ENABLED: z.string().optional(),
  MEDIA_STORAGE_DRIVER: z.enum(["local", "cloud"]).optional(),
  MEDIA_LOCAL_DIR: z.string().optional(),
  MEDIA_PUBLIC_BASE_URL: z.string().optional(),
  RELEASE_SHA: z.string().optional(),
  OPS_TELEMETRY_ENABLED: z.string().optional(),
  OPS_ALERT_TELEGRAM_BOT_TOKEN: z.string().optional(),
  OPS_ALERT_TELEGRAM_CHAT_ID: z.string().optional(),
  OPS_WATCHDOG_OCCUPIED_ENABLED: z.string().optional(),
  OPS_WATCHDOG_OCCUPIED_GRACE_MS: z.string().optional(),
  OPS_WATCHDOG_OCCUPIED_MAX_HOTELS: z.string().optional(),
  OPS_WATCHDOG_OCCUPIED_MAX_ROOMS: z.string().optional(),
  OPS_WATCHDOG_OCCUPIED_BUDGET_MS: z.string().optional(),
});

export type EnvConfig = z.infer<typeof ConfigSchema>;

function validateEnv(env: NodeJS.ProcessEnv): EnvConfig {
  const parsed = ConfigSchema.safeParse(env);

  if (!parsed.success) {
    Logger.error("Invalid environment variables", parsed.error.flatten());
    throw new Error("Invalid environment variables");
  }

  return parsed.data;
}

export const envConfig = validateEnv(process.env);

export interface AuthConfig {
  jwtAccessSecret: string;
  jwtRefreshSecret: string;
  jwtAccessTtl: StringValue;
  jwtRefreshTtl: StringValue;
  jwtIssuer: string;
  jwtAudience: string;
  sessionIdleTtl: StringValue;
  sessionAbsoluteTtl: StringValue;
  scannerSessionIdleTtl: StringValue;
  scannerSessionAbsoluteTtl: StringValue;
  refreshIdempotencyTtlSeconds: number;
  idempotencyEncryptionKey: string;
  legacyRefreshAcceptUntil: Date | null;
}

export interface AuthzConfig {
  strictMode: boolean;
  enforcementEnabled: boolean;
}

export interface AuthAdminConfig {
  email: string | null;
  name: string | null;
  password: string | null;
}

export interface RateLimitConfig {
  ttlSeconds: number;
  limit: number;
}

export interface DatabaseConfig {
  poolMax: number;
  connectionTimeoutMs: number;
  idleTimeoutMs: number;
  lockTimeoutMs: number;
  statementTimeoutMs: number;
  queryTimeoutMs: number;
  transactionTimeoutMs: number;
}

export interface HttpConfig {
  requestTimeoutMs: number;
  headersTimeoutMs: number;
  keepAliveTimeoutMs: number;
}

export interface LocalMateConfig {
  knowledgeApiKey: string | null;
}

export interface StripeConfig {
  checkoutEnabled: boolean;
  secretKey: string | null;
  webhookSecret: string | null;
  checkoutReturnBaseUrl: string | null;
}

export interface DirectBookingConfig {
  stripeEnabled: boolean;
}

export interface MediaStorageConfig {
  driver: "local" | "cloud";
  localDir: string;
  publicBaseUrl: string;
}

export interface OpsAlertConfig {
  telemetryEnabled: boolean;
  releaseSha: string;
  telegramBotToken: string | null;
  telegramChatId: string | null;
}

export interface OpsWatchdogConfig {
  occupiedEnabled: boolean;
  occupiedGraceMs: number;
  occupiedMaxHotels: number;
  occupiedMaxRooms: number;
  occupiedBudgetMs: number;
}

export interface AppConfig {
  nodeEnv: string;
  port: number;
  databaseUrl: string;
  database: DatabaseConfig;
  http: HttpConfig;
  auth: AuthConfig;
  authz: AuthzConfig;
  authAdmin: AuthAdminConfig;
  corsOrigins: string[];
  swaggerEnabled: boolean;
  trustedProxies: string[];
  requestRealtime: RequestRealtimeConfig;
  localMate: LocalMateConfig;
  stripe: StripeConfig;
  directBooking: DirectBookingConfig;
  media: MediaStorageConfig;
  opsAlert: OpsAlertConfig;
  opsWatchdog: OpsWatchdogConfig;
  rateLimits: {
    login: RateLimitConfig;
    refresh: RateLimitConfig;
    knowledge: RateLimitConfig;
  };
}

export interface RequestRealtimeConfig {
  enabled: boolean;
  ticketSecret: string | null;
  ticketTtlSeconds: number;
  audience: "request-realtime";
}

function parsePort(rawPort: string): number {
  const parsed = Number.parseInt(rawPort, 10);
  if (Number.isNaN(parsed) || parsed <= 0) {
    throw new Error("Invalid PORT environment variable. PORT must be a positive integer.");
  }

  return parsed;
}

function parseBooleanEnv(
  rawValue: string | undefined,
  defaultValue: boolean,
  envName: string,
): boolean {
  if (rawValue === undefined) {
    return defaultValue;
  }

  const normalized = rawValue.trim().toLowerCase();
  if (normalized === "true" || normalized === "1") {
    return true;
  }

  if (normalized === "false" || normalized === "0") {
    return false;
  }

  throw new Error(`Invalid ${envName} environment variable. Expected true/false or 1/0.`);
}

function parsePositiveIntegerEnv(
  rawValue: string | undefined,
  defaultValue: number,
  envName: string,
): number {
  if (rawValue === undefined || rawValue.trim() === "") {
    return defaultValue;
  }

  const parsed = Number.parseInt(rawValue, 10);
  if (!Number.isInteger(parsed) || parsed <= 0 || String(parsed) !== rawValue.trim()) {
    throw new Error(`Invalid ${envName} environment variable. Expected a positive integer.`);
  }

  return parsed;
}

function normalizeOptionalEnvText(rawValue: string | undefined): string | null {
  if (rawValue === undefined) {
    return null;
  }

  const trimmed = rawValue.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseOptionalDateEnv(rawValue: string | undefined, envName: string): Date | null {
  const normalized = normalizeOptionalEnvText(rawValue);
  if (!normalized) {
    return null;
  }

  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    throw new TypeError(`Invalid ${envName} environment variable. Expected an ISO date.`);
  }

  return parsed;
}

export function parseCorsOrigins(rawValue: string | undefined): string[] {
  if (rawValue === undefined || rawValue.trim() === "") {
    return [];
  }

  return Array.from(
    new Set(
      rawValue
        .split(",")
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    ),
  );
}

export function shouldEnableSwagger(
  _nodeEnv: string,
  rawSwaggerEnabled: string | undefined,
): boolean {
  return parseBooleanEnv(rawSwaggerEnabled, false, "SWAGGER_ENABLED");
}

function validateJwtSecret(rawValue: string, envName: string, nodeEnv: string): string {
  const value = rawValue.trim();
  const normalized = value.toLowerCase();
  if (
    (nodeEnv === "production" && value.length < 32) ||
    (nodeEnv !== "test" &&
      (normalized.startsWith("replace-with") || normalized.startsWith("change-me")))
  ) {
    throw new Error(
      `Invalid ${envName} environment variable. Expected at least 32 non-placeholder characters.`,
    );
  }

  return value;
}

export function loadAppConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const validated = validateEnv(env);
  const jwtAccessSecret = validateJwtSecret(
    validated.JWT_ACCESS_SECRET,
    "JWT_ACCESS_SECRET",
    validated.NODE_ENV,
  );
  const jwtRefreshSecret = validateJwtSecret(
    validated.JWT_REFRESH_SECRET,
    "JWT_REFRESH_SECRET",
    validated.NODE_ENV,
  );
  const authzStrictMode = parseBooleanEnv(validated.AUTHZ_STRICT_MODE, true, "AUTHZ_STRICT_MODE");
  const authzEnforcementEnabled = parseBooleanEnv(
    validated.AUTHZ_ENFORCEMENT_ENABLED,
    true,
    "AUTHZ_ENFORCEMENT_ENABLED",
  );
  const database: DatabaseConfig = {
    poolMax: parsePositiveIntegerEnv(validated.DATABASE_POOL_MAX, 10, "DATABASE_POOL_MAX"),
    connectionTimeoutMs: parsePositiveIntegerEnv(
      validated.DATABASE_CONNECTION_TIMEOUT_MS,
      2_000,
      "DATABASE_CONNECTION_TIMEOUT_MS",
    ),
    idleTimeoutMs: parsePositiveIntegerEnv(
      validated.DATABASE_IDLE_TIMEOUT_MS,
      10_000,
      "DATABASE_IDLE_TIMEOUT_MS",
    ),
    lockTimeoutMs: parsePositiveIntegerEnv(
      validated.DATABASE_LOCK_TIMEOUT_MS,
      3_000,
      "DATABASE_LOCK_TIMEOUT_MS",
    ),
    statementTimeoutMs: parsePositiveIntegerEnv(
      validated.DATABASE_STATEMENT_TIMEOUT_MS,
      8_000,
      "DATABASE_STATEMENT_TIMEOUT_MS",
    ),
    queryTimeoutMs: parsePositiveIntegerEnv(
      validated.DATABASE_QUERY_TIMEOUT_MS,
      9_000,
      "DATABASE_QUERY_TIMEOUT_MS",
    ),
    transactionTimeoutMs: parsePositiveIntegerEnv(
      validated.DATABASE_TRANSACTION_TIMEOUT_MS,
      10_000,
      "DATABASE_TRANSACTION_TIMEOUT_MS",
    ),
  };
  const http: HttpConfig = {
    requestTimeoutMs: parsePositiveIntegerEnv(
      validated.HTTP_REQUEST_TIMEOUT_MS,
      12_000,
      "HTTP_REQUEST_TIMEOUT_MS",
    ),
    headersTimeoutMs: parsePositiveIntegerEnv(
      validated.HTTP_HEADERS_TIMEOUT_MS,
      10_000,
      "HTTP_HEADERS_TIMEOUT_MS",
    ),
    keepAliveTimeoutMs: parsePositiveIntegerEnv(
      validated.HTTP_KEEP_ALIVE_TIMEOUT_MS,
      5_000,
      "HTTP_KEEP_ALIVE_TIMEOUT_MS",
    ),
  };
  const invalidDeadline = [
    [
      database.connectionTimeoutMs,
      database.statementTimeoutMs,
      "DATABASE_CONNECTION_TIMEOUT_MS must be less than DATABASE_STATEMENT_TIMEOUT_MS",
    ],
    [
      database.lockTimeoutMs,
      database.statementTimeoutMs,
      "DATABASE_LOCK_TIMEOUT_MS must be less than DATABASE_STATEMENT_TIMEOUT_MS",
    ],
    [
      database.statementTimeoutMs,
      database.queryTimeoutMs,
      "DATABASE_STATEMENT_TIMEOUT_MS must be less than DATABASE_QUERY_TIMEOUT_MS",
    ],
    [
      database.queryTimeoutMs,
      database.transactionTimeoutMs,
      "DATABASE_QUERY_TIMEOUT_MS must be less than DATABASE_TRANSACTION_TIMEOUT_MS",
    ],
    [
      database.transactionTimeoutMs,
      http.requestTimeoutMs,
      "DATABASE_TRANSACTION_TIMEOUT_MS must be less than HTTP_REQUEST_TIMEOUT_MS",
    ],
    [
      http.headersTimeoutMs,
      http.requestTimeoutMs,
      "HTTP_HEADERS_TIMEOUT_MS must be less than HTTP_REQUEST_TIMEOUT_MS",
    ],
  ].find(([lower, upper]) => Number(lower) >= Number(upper));
  if (invalidDeadline) {
    throw new Error(String(invalidDeadline[2]));
  }
  if (validated.NODE_ENV === "production" && !authzStrictMode) {
    throw new Error("Invalid AUTHZ_STRICT_MODE environment variable. Production requires true.");
  }
  if (validated.NODE_ENV === "production" && !authzEnforcementEnabled) {
    throw new Error(
      "Invalid AUTHZ_ENFORCEMENT_ENABLED environment variable. Production requires true.",
    );
  }
  const requestRealtimeEnabled = parseBooleanEnv(
    validated.REQUEST_REALTIME_ENABLED,
    false,
    "REQUEST_REALTIME_ENABLED",
  );
  const requestRealtimeTicketSecret = normalizeOptionalEnvText(
    validated.REQUEST_REALTIME_TICKET_SECRET,
  );
  if (
    requestRealtimeEnabled &&
    (!requestRealtimeTicketSecret || requestRealtimeTicketSecret.length < 32)
  ) {
    throw new Error(
      "Invalid REQUEST_REALTIME_TICKET_SECRET environment variable. Expected at least 32 non-blank characters when request realtime is enabled.",
    );
  }
  const localMateKnowledgeApiKey = normalizeOptionalEnvText(validated.LOCALMATE_KNOWLEDGE_API_KEY);
  if (
    validated.NODE_ENV === "production" &&
    (!localMateKnowledgeApiKey || localMateKnowledgeApiKey.length < 32)
  ) {
    throw new Error(
      "Invalid LOCALMATE_KNOWLEDGE_API_KEY environment variable. Production requires at least 32 characters.",
    );
  }

  const stripeCheckoutEnabled = parseBooleanEnv(
    validated.STRIPE_CHECKOUT_ENABLED,
    false,
    "STRIPE_CHECKOUT_ENABLED",
  );
  const stripeSecretKey = normalizeOptionalEnvText(validated.STRIPE_SECRET_KEY);
  const stripeWebhookSecret = normalizeOptionalEnvText(validated.STRIPE_WEBHOOK_SECRET);
  const stripeCheckoutReturnBaseUrl = normalizeOptionalEnvText(
    validated.STRIPE_CHECKOUT_RETURN_BASE_URL,
  );

  if (stripeCheckoutEnabled) {
    if (!stripeSecretKey) {
      throw new Error(
        "Invalid STRIPE_SECRET_KEY environment variable. Required when STRIPE_CHECKOUT_ENABLED is true.",
      );
    }
    if (!stripeWebhookSecret) {
      throw new Error(
        "Invalid STRIPE_WEBHOOK_SECRET environment variable. Required when STRIPE_CHECKOUT_ENABLED is true.",
      );
    }
    if (!stripeCheckoutReturnBaseUrl) {
      throw new Error(
        "Invalid STRIPE_CHECKOUT_RETURN_BASE_URL environment variable. Required when STRIPE_CHECKOUT_ENABLED is true.",
      );
    }
  }

  if (stripeCheckoutReturnBaseUrl) {
    try {
      const parsedUrl = new URL(stripeCheckoutReturnBaseUrl);
      if (validated.NODE_ENV === "production" && parsedUrl.protocol !== "https:") {
        throw new Error("STRIPE_CHECKOUT_RETURN_BASE_URL must use HTTPS in production");
      }
    } catch (e: any) {
      if (e.message?.includes("HTTPS in production")) throw e;
      throw new Error("STRIPE_CHECKOUT_RETURN_BASE_URL must be a valid URL");
    }
  }

  if (
    validated.NODE_ENV === "production" &&
    stripeCheckoutEnabled &&
    (stripeSecretKey?.toLowerCase().includes("placeholder") ||
      stripeWebhookSecret?.toLowerCase().includes("placeholder"))
  ) {
    throw new Error("Stripe secrets cannot be placeholder values in production");
  }

  return {
    nodeEnv: validated.NODE_ENV,
    port: parsePort(validated.PORT),
    databaseUrl: validated.DATABASE_URL,
    database,
    http,
    auth: {
      jwtAccessSecret,
      jwtRefreshSecret,
      jwtAccessTtl: validated.JWT_ACCESS_TTL as StringValue,
      jwtRefreshTtl: validated.JWT_REFRESH_TTL as StringValue,
      jwtIssuer: normalizeOptionalEnvText(validated.JWT_ISSUER) ?? "vietsage-auth",
      jwtAudience: normalizeOptionalEnvText(validated.JWT_AUDIENCE) ?? "vietsage-web",
      sessionIdleTtl: (normalizeOptionalEnvText(validated.AUTH_SESSION_IDLE_TTL) ??
        "30d") as StringValue,
      sessionAbsoluteTtl: (normalizeOptionalEnvText(validated.AUTH_SESSION_ABSOLUTE_TTL) ??
        "90d") as StringValue,
      scannerSessionIdleTtl: (normalizeOptionalEnvText(validated.SCANNER_SESSION_IDLE_TTL) ??
        "30d") as StringValue,
      scannerSessionAbsoluteTtl: (normalizeOptionalEnvText(
        validated.SCANNER_SESSION_ABSOLUTE_TTL,
      ) ?? "365d") as StringValue,
      refreshIdempotencyTtlSeconds: parsePositiveIntegerEnv(
        validated.AUTH_REFRESH_IDEMPOTENCY_TTL_SECONDS,
        300,
        "AUTH_REFRESH_IDEMPOTENCY_TTL_SECONDS",
      ),
      idempotencyEncryptionKey:
        normalizeOptionalEnvText(validated.AUTH_IDEMPOTENCY_ENCRYPTION_KEY) ?? jwtRefreshSecret,
      legacyRefreshAcceptUntil: parseOptionalDateEnv(
        validated.AUTH_LEGACY_REFRESH_ACCEPT_UNTIL,
        "AUTH_LEGACY_REFRESH_ACCEPT_UNTIL",
      ),
    },
    authz: {
      strictMode: authzStrictMode,
      enforcementEnabled: authzEnforcementEnabled,
    },
    authAdmin: {
      email: normalizeOptionalEnvText(validated.AUTH_ADMIN_EMAIL),
      name: normalizeOptionalEnvText(validated.AUTH_ADMIN_NAME),
      password: normalizeOptionalEnvText(validated.AUTH_ADMIN_PASSWORD),
    },
    corsOrigins: parseCorsOrigins(validated.CORS_ORIGINS),
    swaggerEnabled: shouldEnableSwagger(validated.NODE_ENV, validated.SWAGGER_ENABLED),
    trustedProxies: parseCorsOrigins(validated.AUTH_TRUSTED_PROXIES),
    requestRealtime: {
      enabled: requestRealtimeEnabled,
      ticketSecret: requestRealtimeTicketSecret,
      ticketTtlSeconds: parsePositiveIntegerEnv(
        validated.REQUEST_REALTIME_TICKET_TTL_SECONDS,
        60,
        "REQUEST_REALTIME_TICKET_TTL_SECONDS",
      ),
      audience: "request-realtime",
    },
    localMate: {
      knowledgeApiKey: localMateKnowledgeApiKey,
    },
    stripe: {
      checkoutEnabled: stripeCheckoutEnabled,
      secretKey: stripeSecretKey,
      webhookSecret: stripeWebhookSecret,
      checkoutReturnBaseUrl: stripeCheckoutReturnBaseUrl,
    },
    directBooking: {
      stripeEnabled: parseBooleanEnv(
        validated.DIRECT_BOOKING_STRIPE_ENABLED,
        false,
        "DIRECT_BOOKING_STRIPE_ENABLED",
      ),
    },
    media: {
      driver: validated.MEDIA_STORAGE_DRIVER ?? "local",
      localDir:
        normalizeOptionalEnvText(validated.MEDIA_LOCAL_DIR) ??
        path.resolve(process.cwd(), "uploads"),
      publicBaseUrl: (normalizeOptionalEnvText(validated.MEDIA_PUBLIC_BASE_URL) ?? "").replace(
        /\/+$/,
        "",
      ),
    },
    opsAlert: {
      telemetryEnabled: parseBooleanEnv(
        validated.OPS_TELEMETRY_ENABLED,
        validated.NODE_ENV !== "test",
        "OPS_TELEMETRY_ENABLED",
      ),
      releaseSha: normalizeOptionalEnvText(validated.RELEASE_SHA) ?? "local-dev",
      telegramBotToken: normalizeOptionalEnvText(validated.OPS_ALERT_TELEGRAM_BOT_TOKEN),
      telegramChatId: normalizeOptionalEnvText(validated.OPS_ALERT_TELEGRAM_CHAT_ID),
    },
    opsWatchdog: {
      occupiedEnabled: parseBooleanEnv(
        validated.OPS_WATCHDOG_OCCUPIED_ENABLED,
        false,
        "OPS_WATCHDOG_OCCUPIED_ENABLED",
      ),
      occupiedGraceMs: parsePositiveIntegerEnv(
        validated.OPS_WATCHDOG_OCCUPIED_GRACE_MS,
        120_000,
        "OPS_WATCHDOG_OCCUPIED_GRACE_MS",
      ),
      occupiedMaxHotels: parsePositiveIntegerEnv(
        validated.OPS_WATCHDOG_OCCUPIED_MAX_HOTELS,
        50,
        "OPS_WATCHDOG_OCCUPIED_MAX_HOTELS",
      ),
      occupiedMaxRooms: parsePositiveIntegerEnv(
        validated.OPS_WATCHDOG_OCCUPIED_MAX_ROOMS,
        500,
        "OPS_WATCHDOG_OCCUPIED_MAX_ROOMS",
      ),
      occupiedBudgetMs: parsePositiveIntegerEnv(
        validated.OPS_WATCHDOG_OCCUPIED_BUDGET_MS,
        3_000,
        "OPS_WATCHDOG_OCCUPIED_BUDGET_MS",
      ),
    },
    rateLimits: {
      login: {
        ttlSeconds: parsePositiveIntegerEnv(
          validated.AUTH_LOGIN_RATE_LIMIT_TTL_SECONDS,
          60,
          "AUTH_LOGIN_RATE_LIMIT_TTL_SECONDS",
        ),
        limit: parsePositiveIntegerEnv(
          validated.AUTH_LOGIN_RATE_LIMIT_LIMIT,
          10,
          "AUTH_LOGIN_RATE_LIMIT_LIMIT",
        ),
      },
      refresh: {
        ttlSeconds: parsePositiveIntegerEnv(
          validated.AUTH_REFRESH_RATE_LIMIT_TTL_SECONDS,
          60,
          "AUTH_REFRESH_RATE_LIMIT_TTL_SECONDS",
        ),
        limit: parsePositiveIntegerEnv(
          validated.AUTH_REFRESH_RATE_LIMIT_LIMIT,
          30,
          "AUTH_REFRESH_RATE_LIMIT_LIMIT",
        ),
      },
      knowledge: {
        ttlSeconds: parsePositiveIntegerEnv(
          validated.LOCALMATE_KNOWLEDGE_RATE_LIMIT_TTL_SECONDS,
          60,
          "LOCALMATE_KNOWLEDGE_RATE_LIMIT_TTL_SECONDS",
        ),
        limit: parsePositiveIntegerEnv(
          validated.LOCALMATE_KNOWLEDGE_RATE_LIMIT_LIMIT,
          120,
          "LOCALMATE_KNOWLEDGE_RATE_LIMIT_LIMIT",
        ),
      },
    },
  };
}

export const generateOTP = () => randomInt(100000, 1000000).toString();
