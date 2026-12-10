#!/usr/bin/env node
/**
 * Safe Local DB Regression Fixture Tool for VietSage.
 *
 * Hard-locked to the local Docker Postgres database ONLY
 * (`localhost:5433/vietsage_auth` or `127.0.0.1:5433/vietsage_auth`).
 *
 * Commands:
 *   node scripts/regression-fixtures.mjs list [--json]
 *   node scripts/regression-fixtures.mjs status [--hotel-id <id>] [--json]
 *   node scripts/regression-fixtures.mjs seed --scenario <csv|all> [--hotel-id <id>] [--dry-run] [--json]
 *   node scripts/regression-fixtures.mjs clean [--hotel-id <id>] [--dry-run] [--json]
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const DEFAULT_REPO_ROOT = path.resolve(__dirname, "..");

export const FIXTURE_ID_PREFIX = "reg_test_";
export const FIXTURE_CODE_PREFIX = "REG_TEST_";
const FIXTURE_ID_LIKE_ESCAPED = "reg\\_test\\_%";
const FIXTURE_CODE_LIKE_ESCAPED = "REG\\_TEST\\_%";
const STATE_FILE_NAME = "vietsage-regression-fixtures-state.json";

const ALLOWED_PROTOCOLS = new Set(["postgres:", "postgresql:"]);
const ALLOWED_HOSTNAMES = new Set(["localhost", "127.0.0.1"]);
const REQUIRED_PORT = "5433";
const REQUIRED_DATABASE = "vietsage_auth";
const FORBIDDEN_SSLMODES = new Set(["require", "verify-ca", "verify-full"]);
const FORBIDDEN_QUERY_PARAMS = new Set(["host", "hostaddr", "service", "target_session_attrs"]);

export const SCENARIO_DEFINITIONS = Object.freeze([
  Object.freeze({
    name: "reserved_today",
    cases: Object.freeze(["REG-RM-003", "REG-RM-004", "REG-RM-009"]),
    description:
      "Free AVAILABLE room (preferring 401) with CONFIRMED Reservation today 14:00 ICT -> +2d 12:00 ICT.",
    fixedIds: Object.freeze({
      reservations: Object.freeze(["reg_test_res_today"]),
      stays: Object.freeze([]),
      folios: Object.freeze([]),
      folioItems: Object.freeze([]),
      bookingPayments: Object.freeze([]),
    }),
  }),
  Object.freeze({
    name: "overdue_conflict",
    cases: Object.freeze(["REG-RM-002", "REG-RM-003", "REG-RM-007"]),
    description:
      "Existing OCCUPIED room with overdue stay (or fallback synthetic overdue stay) + conflicting CONFIRMED Reservation today 14:00 ICT -> tomorrow 12:00 ICT.",
    fixedIds: Object.freeze({
      reservations: Object.freeze(["reg_test_res_conflict"]),
      stays: Object.freeze(["reg_test_stay_overdue"]),
      folios: Object.freeze(["reg_test_folio_overdue"]),
      folioItems: Object.freeze(["reg_test_item_overdue"]),
      bookingPayments: Object.freeze([]),
    }),
  }),
  Object.freeze({
    name: "unassigned_booking",
    cases: Object.freeze(["REG-RM-003"]),
    description:
      "Unassigned DIRECT_WEB CONFIRMED Reservation (roomId=NULL) on an active RoomType for tomorrow 14:00 ICT -> +2d 12:00 ICT.",
    fixedIds: Object.freeze({
      reservations: Object.freeze(["reg_test_res_unassigned"]),
      stays: Object.freeze([]),
      folios: Object.freeze([]),
      folioItems: Object.freeze([]),
      bookingPayments: Object.freeze([]),
    }),
  }),
  Object.freeze({
    name: "checkout_prepaid_refund",
    cases: Object.freeze(["REG-CHK-001", "REG-CHK-003", "REG-CHK-007"]),
    description:
      "OCCUPIED room with 500,000 VND ROOM_CHARGE Folio + 800,000 VND COMPLETED DEPOSIT BookingPayment (300,000 VND refund due).",
    fixedIds: Object.freeze({
      reservations: Object.freeze(["reg_test_res_prepaid"]),
      stays: Object.freeze(["reg_test_stay_prepaid"]),
      folios: Object.freeze(["reg_test_folio_prepaid"]),
      folioItems: Object.freeze(["reg_test_item_prepaid"]),
      bookingPayments: Object.freeze(["reg_test_pay_prepaid"]),
    }),
  }),
  Object.freeze({
    name: "checkout_unpaid_debt",
    cases: Object.freeze(["REG-CHK-001", "REG-CHK-002"]),
    description:
      "OCCUPIED room with 600,000 VND ROOM_CHARGE Folio + 100,000 VND COMPLETED DEPOSIT BookingPayment (500,000 VND balance due).",
    fixedIds: Object.freeze({
      reservations: Object.freeze(["reg_test_res_debt"]),
      stays: Object.freeze(["reg_test_stay_debt"]),
      folios: Object.freeze(["reg_test_folio_debt"]),
      folioItems: Object.freeze(["reg_test_item_debt"]),
      bookingPayments: Object.freeze(["reg_test_pay_debt"]),
    }),
  }),
  Object.freeze({
    name: "hourly_stay",
    cases: Object.freeze(["REG-CHK-004", "REG-RM-001"]),
    description:
      "OCCUPIED room with HOURLY GuestStay (2h package checked in 3h ago, overdue 1h) + OPEN 200,000 VND Folio.",
    fixedIds: Object.freeze({
      reservations: Object.freeze([]),
      stays: Object.freeze(["reg_test_stay_hourly"]),
      folios: Object.freeze(["reg_test_folio_hourly"]),
      folioItems: Object.freeze(["reg_test_item_hourly"]),
      bookingPayments: Object.freeze([]),
    }),
  }),
  Object.freeze({
    name: "orphaned_occupied",
    cases: Object.freeze(["REG-RM-006"]),
    description:
      "Room flipped to OCCUPIED with NO active GuestStay to test orphaned-occupied detection and recovery.",
    fixedIds: Object.freeze({
      reservations: Object.freeze([]),
      stays: Object.freeze([]),
      folios: Object.freeze([]),
      folioItems: Object.freeze([]),
      bookingPayments: Object.freeze([]),
    }),
  }),
]);

export const SCENARIO_MAP = new Map(SCENARIO_DEFINITIONS.map((def) => [def.name, def]));
export const SCENARIO_NAMES = Object.freeze(SCENARIO_DEFINITIONS.map((def) => def.name));

/**
 * Redacts credentials from a database URL so passwords are never printed.
 */
export function redactDatabaseUrl(urlString) {
  if (typeof urlString !== "string" || urlString.trim().length === 0) {
    return "<empty>";
  }
  try {
    const parsed = new URL(urlString.trim());
    const authPart = parsed.username || parsed.password ? "***@" : "";
    const hostPart = parsed.port ? `${parsed.hostname}:${parsed.port}` : parsed.hostname;
    const queryKeys = Array.from(parsed.searchParams.keys());
    const querySuffix =
      queryKeys.length > 0
        ? `?${queryKeys
            .map((key) => {
              const lower = key.toLowerCase();
              const val =
                lower.includes("pass") || lower.includes("token") || lower.includes("secret")
                  ? "***"
                  : parsed.searchParams.get(key);
              return `${key}=${val}`;
            })
            .join("&")}`
        : "";
    return `${parsed.protocol}//${authPart}${hostPart}${parsed.pathname}${querySuffix}`;
  } catch {
    return "[unparseable database URL]";
  }
}

/**
 * Hard-fail-closed validator ensuring the target database URL points STRICTLY
 * to the local dev Postgres database (`localhost:5433/vietsage_auth` or
 * `127.0.0.1:5433/vietsage_auth`).
 *
 * Throws an Error with redacted diagnostics before any connection attempt.
 */
export function assertSafeLocalDatabaseUrl(urlString) {
  if (typeof urlString !== "string" || urlString.trim().length === 0) {
    throw new Error(
      "SAFETY BLOCK: DATABASE_URL is missing or empty. Refusing to connect without an explicit local dev URL (localhost:5433/vietsage_auth).",
    );
  }

  const trimmed = urlString.trim();
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      "SAFETY BLOCK: DATABASE_URL is not a valid URL. Refusing to connect.",
    );
  }

  const redacted = redactDatabaseUrl(trimmed);
  const protocol = parsed.protocol.toLowerCase();
  const hostname = parsed.hostname.toLowerCase();
  const port = parsed.port;
  const pathname = parsed.pathname;
  const database = pathname.startsWith("/") ? pathname.slice(1) : pathname;

  if (!ALLOWED_PROTOCOLS.has(protocol)) {
    throw new Error(
      `SAFETY BLOCK: Refusing non-PostgreSQL protocol "${protocol}" in ${redacted}. Only postgres: or postgresql: is allowed.`,
    );
  }

  if (!ALLOWED_HOSTNAMES.has(hostname)) {
    throw new Error(
      `SAFETY BLOCK: Refusing non-local database host "${hostname}" in ${redacted}. Only localhost or 127.0.0.1 is allowed.`,
    );
  }

  if (port !== REQUIRED_PORT) {
    throw new Error(
      `SAFETY BLOCK: Refusing database port "${port || "<default/omitted>"}" in ${redacted}. Local dev Postgres port MUST be strictly ${REQUIRED_PORT}.`,
    );
  }

  if (pathname !== `/${REQUIRED_DATABASE}` || database !== REQUIRED_DATABASE) {
    throw new Error(
      `SAFETY BLOCK: Refusing database name "${database || "<empty>"}" in ${redacted}. Target database MUST be strictly "${REQUIRED_DATABASE}".`,
    );
  }

  for (const [rawKey, rawValue] of parsed.searchParams.entries()) {
    const key = rawKey.toLowerCase();
    const val = String(rawValue || "").toLowerCase();
    if (FORBIDDEN_QUERY_PARAMS.has(key)) {
      throw new Error(
        `SAFETY BLOCK: Refusing connection override parameter "${rawKey}" in ${redacted}.`,
      );
    }
    if (key === "sslmode" && FORBIDDEN_SSLMODES.has(val)) {
      throw new Error(
        `SAFETY BLOCK: Refusing sslmode="${rawValue}" in ${redacted}. Remote/TLS-enforced endpoints are blocked for local fixture seeding.`,
      );
    }
  }

  return {
    protocol,
    hostname,
    port,
    database,
    redactedUrl: redacted,
  };
}

/**
 * Computes an exact UTC Date corresponding to a wall-clock date/time in
 * Vietnam timezone (Asia/Ho_Chi_Minh, UTC+7, no DST).
 */
export function ictDateTime(dayOffset, hour, minute = 0, now = new Date()) {
  const ICT_OFFSET_MS = 7 * 60 * 60 * 1000;
  const shifted = new Date(now.getTime() + ICT_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth();
  const day = shifted.getUTCDate() + dayOffset;
  return new Date(Date.UTC(year, month, day, hour - 7, minute, 0, 0));
}

/**
 * Formats a Date as an ISO UTC string suitable for `$n::timestamptz AT TIME ZONE 'UTC'`.
 */
export function toUtcIso(date) {
  return (date instanceof Date ? date : new Date(date)).toISOString();
}

/**
 * Parses and validates `--scenario <csv|all>`.
 */
export function parseScenarioList(rawValue) {
  if (typeof rawValue !== "string" || rawValue.trim().length === 0) {
    throw new Error(
      `Missing --scenario value. Pass "all" or a comma-separated list from: ${SCENARIO_NAMES.join(", ")}`,
    );
  }

  const tokens = rawValue
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

  if (tokens.length === 0) {
    throw new Error(
      `Empty --scenario value. Pass "all" or a comma-separated list from: ${SCENARIO_NAMES.join(", ")}`,
    );
  }

  if (tokens.includes("all")) {
    return [...SCENARIO_NAMES];
  }

  const resolved = [];
  const seen = new Set();
  for (const token of tokens) {
    if (!SCENARIO_MAP.has(token)) {
      throw new Error(
        `Unknown scenario "${token}". Valid scenarios: all, ${SCENARIO_NAMES.join(", ")}`,
      );
    }
    if (!seen.has(token)) {
      seen.add(token);
      resolved.push(token);
    }
  }
  return resolved;
}

/**
 * Parses CLI arguments for list / status / seed / clean.
 */
export function parseCliArgs(argv) {
  const args = Array.isArray(argv) ? argv : [];
  let command = null;
  let scenario = null;
  let hotelId = null;
  let databaseUrl = null;
  let dryRun = false;
  let json = false;
  let help = false;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "-h" || arg === "--help") {
      help = true;
      continue;
    }
    if (arg === "--dry-run") {
      dryRun = true;
      continue;
    }
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg === "--scenario") {
      scenario = args[i + 1] ?? "";
      i += 1;
      continue;
    }
    if (arg.startsWith("--scenario=")) {
      scenario = arg.slice("--scenario=".length);
      continue;
    }
    if (arg === "--hotel-id") {
      hotelId = args[i + 1] ?? "";
      i += 1;
      continue;
    }
    if (arg.startsWith("--hotel-id=")) {
      hotelId = arg.slice("--hotel-id=".length);
      continue;
    }
    if (arg === "--database-url") {
      databaseUrl = args[i + 1] ?? "";
      i += 1;
      continue;
    }
    if (arg.startsWith("--database-url=")) {
      databaseUrl = arg.slice("--database-url=".length);
      continue;
    }
    if (arg.startsWith("-")) {
      throw new Error(`Unknown flag "${arg}". Run with --help for usage.`);
    }
    if (!command) {
      command = arg;
    } else {
      throw new Error(`Unexpected positional argument "${arg}". Run with --help for usage.`);
    }
  }

  if (help) {
    return { command: "help", help: true, scenario, hotelId, databaseUrl, dryRun, json };
  }

  const validCommands = new Set(["list", "status", "seed", "clean"]);
  if (!command || !validCommands.has(command)) {
    throw new Error(
      `Invalid or missing subcommand "${command ?? ""}". Expected one of: list, status, seed, clean.`,
    );
  }

  if (command === "seed") {
    const scenarios = parseScenarioList(scenario);
    return { command, help: false, scenarios, hotelId, databaseUrl, dryRun, json };
  }

  return { command, help: false, scenarios: [], hotelId, databaseUrl, dryRun, json };
}

/**
 * Reads a `.env` file and extracts `DATABASE_URL` without mutating process.env
 * or printing any secret values.
 */
export function readDatabaseUrlFromEnvFile(envFilePath) {
  if (!fs.existsSync(envFilePath)) {
    return null;
  }
  const content = fs.readFileSync(envFilePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^(?:export\s+)?DATABASE_URL\s*=\s*(.*)$/);
    if (!match) continue;
    let value = match[1].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    } else {
      const commentIndex = value.indexOf(" #");
      if (commentIndex !== -1) {
        value = value.slice(0, commentIndex).trim();
      }
    }
    if (value.length > 0) {
      return value;
    }
  }
  return null;
}

/**
 * Reads `account.json` (read-only) for default `hotelId` (`scope.hotel.id`)
 * and fallback local `database` URL. Never returns or logs credentials/accounts.
 */
export function readAccountDefaults(repoRoot = DEFAULT_REPO_ROOT) {
  const accountPath = path.join(repoRoot, "account.json");
  if (!fs.existsSync(accountPath)) {
    return { hotelId: null, databaseUrl: null };
  }
  try {
    const raw = fs.readFileSync(accountPath, "utf8");
    const parsed = JSON.parse(raw);
    const hotelId =
      typeof parsed?.scope?.hotel?.id === "string" && parsed.scope.hotel.id.trim().length > 0
        ? parsed.scope.hotel.id.trim()
        : null;
    const databaseUrl =
      typeof parsed?.database === "string" && parsed.database.trim().length > 0
        ? parsed.database.trim()
        : null;
    return { hotelId, databaseUrl };
  } catch {
    return { hotelId: null, databaseUrl: null };
  }
}

export function resolveHotelId({ cliHotelId = null, repoRoot = DEFAULT_REPO_ROOT } = {}) {
  if (typeof cliHotelId === "string" && cliHotelId.trim().length > 0) {
    return cliHotelId.trim();
  }
  const defaults = readAccountDefaults(repoRoot);
  if (defaults.hotelId) {
    return defaults.hotelId;
  }
  throw new Error(
    "Unable to resolve target hotelId: pass --hotel-id <id> or provide scope.hotel.id in root account.json.",
  );
}

/**
 * Resolves and validates DATABASE_URL strictly against the local dev DB lock.
 * Precedence:
 *   1. --database-url CLI flag
 *   2. process.env.DATABASE_URL (always checked first so an active remote env fails closed!)
 *   3. services/auth-service/.env DATABASE_URL
 *   4. root account.json `database`
 */
export function resolveDatabaseUrl({
  cliDatabaseUrl = null,
  env = process.env,
  repoRoot = DEFAULT_REPO_ROOT,
} = {}) {
  let candidate = null;
  let source = null;

  if (typeof cliDatabaseUrl === "string" && cliDatabaseUrl.trim().length > 0) {
    candidate = cliDatabaseUrl.trim();
    source = "--database-url";
  } else if (typeof env?.DATABASE_URL === "string" && env.DATABASE_URL.trim().length > 0) {
    candidate = env.DATABASE_URL.trim();
    source = "env:DATABASE_URL";
  } else {
    const envFileUrl = readDatabaseUrlFromEnvFile(
      path.join(repoRoot, "services", "auth-service", ".env"),
    );
    if (envFileUrl) {
      candidate = envFileUrl;
      source = "services/auth-service/.env";
    } else {
      const accountDefaults = readAccountDefaults(repoRoot);
      if (accountDefaults.databaseUrl) {
        candidate = accountDefaults.databaseUrl;
        source = "account.json";
      }
    }
  }

  const verified = assertSafeLocalDatabaseUrl(candidate);
  return {
    connectionString: candidate,
    source,
    ...verified,
  };
}

/**
 * Resolves `.git/vietsage-regression-fixtures-state.json` via git common dir
 * so state stays outside the working tree and never dirties git status.
 */
export function getStateFilePath(repoRoot = DEFAULT_REPO_ROOT) {
  const gitCommonDir = execFileSync(
    "git",
    ["rev-parse", "--path-format=absolute", "--git-common-dir"],
    { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  ).trim();
  return path.join(gitCommonDir, STATE_FILE_NAME);
}

export function createEmptyState() {
  return {
    version: 1,
    updatedAt: null,
    rooms: {},
  };
}

export function readRoomStateFile(stateFilePath) {
  if (!fs.existsSync(stateFilePath)) {
    return createEmptyState();
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(stateFilePath, "utf8"));
    const rooms = parsed && typeof parsed.rooms === "object" && parsed.rooms !== null ? parsed.rooms : {};
    return {
      version: 1,
      updatedAt: typeof parsed?.updatedAt === "string" ? parsed.updatedAt : null,
      rooms: { ...rooms },
    };
  } catch (error) {
    throw new Error(
      `Failed to parse room state file at ${stateFilePath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * Pure helper to merge recorded room flips into state.
 * CRITICAL: If a room is already recorded (re-seeding), preserve its ORIGINAL
 * `previousStatus` instead of overwriting it with `OCCUPIED`!
 */
export function mergeRoomRestorationState(existingState, additions, now = new Date()) {
  const base = existingState && typeof existingState === "object" ? existingState : createEmptyState();
  const rooms = { ...(base.rooms || {}) };
  const nowIso = toUtcIso(now);

  for (const entry of additions) {
    const existing = rooms[entry.roomId];
    const incomingScenarios = Array.isArray(entry.scenarios)
      ? entry.scenarios
      : entry.scenario
        ? [entry.scenario]
        : [];
    if (existing) {
      const mergedScenarios = Array.from(
        new Set([...(Array.isArray(existing.scenarios) ? existing.scenarios : []), ...incomingScenarios]),
      );
      rooms[entry.roomId] = {
        roomId: existing.roomId,
        hotelId: existing.hotelId ?? entry.hotelId,
        roomNumber: entry.roomNumber ?? existing.roomNumber,
        previousStatus: existing.previousStatus,
        scenarios: mergedScenarios,
        recordedAt: existing.recordedAt ?? nowIso,
      };
    } else {
      rooms[entry.roomId] = {
        roomId: entry.roomId,
        hotelId: entry.hotelId,
        roomNumber: entry.roomNumber,
        previousStatus: entry.previousStatus,
        scenarios: Array.from(new Set(incomingScenarios)),
        recordedAt: nowIso,
      };
    }
  }

  return {
    version: 1,
    updatedAt: nowIso,
    rooms,
  };
}

export function removeRoomsFromState(existingState, roomIds, now = new Date()) {
  const base = existingState && typeof existingState === "object" ? existingState : createEmptyState();
  const removeSet = new Set(roomIds);
  const remaining = {};
  for (const [roomId, entry] of Object.entries(base.rooms || {})) {
    if (!removeSet.has(roomId)) {
      remaining[roomId] = entry;
    }
  }
  return {
    version: 1,
    updatedAt: toUtcIso(now),
    rooms: remaining,
  };
}

export function writeRoomStateFile(stateFilePath, state) {
  const roomEntries = Object.keys(state?.rooms || {});
  if (roomEntries.length === 0) {
    if (fs.existsSync(stateFilePath)) {
      fs.unlinkSync(stateFilePath);
    }
    return;
  }
  const tmpPath = `${stateFilePath}.tmp-${process.pid}`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  fs.renameSync(tmpPath, stateFilePath);
}

function loadPg(repoRoot = DEFAULT_REPO_ROOT) {
  const requireFromAuthService = createRequire(
    path.join(repoRoot, "services", "auth-service", "package.json"),
  );
  return requireFromAuthService("pg");
}

async function withSafeDbClient({ cliDatabaseUrl, repoRoot }, callback) {
  const dbInfo = resolveDatabaseUrl({ cliDatabaseUrl, repoRoot });
  const pg = loadPg(repoRoot);
  const client = new pg.Client({ connectionString: dbInfo.connectionString });
  await client.connect();
  try {
    await client.query("SET TIME ZONE 'UTC'");
    return await callback(client, dbInfo);
  } finally {
    await client.end().catch(() => {});
  }
}

async function fetchHotelContext(client, hotelId) {
  const res = await client.query(
    `SELECT id, "tenantId", code, name, status FROM "Hotel" WHERE id = $1`,
    [hotelId],
  );
  if (res.rowCount === 0) {
    throw new Error(`Hotel not found in local DB: ${hotelId}`);
  }
  return res.rows[0];
}

async function fetchHotelRooms(client, hotelId) {
  const res = await client.query(
    `
      SELECT
        r.id,
        r."hotelId",
        r."roomNumber",
        r.status,
        r.price,
        r."roomTypeId",
        rt.name AS "roomTypeName",
        rt."basePrice" AS "roomTypeBasePrice"
      FROM "Room" r
      LEFT JOIN "RoomType" rt ON rt.id = r."roomTypeId"
      WHERE r."hotelId" = $1
      ORDER BY r."roomNumber" ASC
    `,
    [hotelId],
  );
  return res.rows;
}

async function fetchHotelRoomTypes(client, hotelId) {
  const res = await client.query(
    `
      SELECT id, name, "basePrice", "isListedOnline"
      FROM "RoomType"
      WHERE "hotelId" = $1
      ORDER BY "isListedOnline" DESC, name ASC
    `,
    [hotelId],
  );
  return res.rows;
}

/**
 * Deletes rows belonging to a specific set of fixture seed IDs (and any child rows
 * created by interacting with them in the UI) in strict child-to-parent FK order.
 */
async function deleteFixtureGraph(client, { hotelId, tenantId, seedIds = null, cleanAllForHotel = false }) {
  const wherePrefixRes = cleanAllForHotel
    ? `(id LIKE $2 ESCAPE '\\' OR "reservationCode" LIKE $3 ESCAPE '\\')`
    : `id = ANY($2::text[])`;
  const resParams = cleanAllForHotel
    ? [hotelId, FIXTURE_ID_LIKE_ESCAPED, FIXTURE_CODE_LIKE_ESCAPED]
    : [hotelId, seedIds?.reservations ?? []];
  const reservationIds = (
    await client.query(
      `SELECT id FROM "Reservation" WHERE "hotelId" = $1 AND ${wherePrefixRes}`,
      resParams,
    )
  ).rows.map((r) => r.id);

  const stayQuery = cleanAllForHotel
    ? {
        sql: `
          SELECT id FROM "GuestStay"
          WHERE "hotelId" = $1
            AND (
              id LIKE $2 ESCAPE '\\'
              OR "reservationCode" LIKE $3 ESCAPE '\\'
              OR "reservationId" = ANY($4::text[])
            )
        `,
        params: [hotelId, FIXTURE_ID_LIKE_ESCAPED, FIXTURE_CODE_LIKE_ESCAPED, reservationIds],
      }
    : {
        sql: `
          SELECT id FROM "GuestStay"
          WHERE "hotelId" = $1
            AND (
              id = ANY($2::text[])
              OR "reservationId" = ANY($3::text[])
            )
        `,
        params: [hotelId, seedIds?.stays ?? [], reservationIds],
      };
  const stayIds = (await client.query(stayQuery.sql, stayQuery.params)).rows.map((r) => r.id);

  const folioQuery = cleanAllForHotel
    ? {
        sql: `
          SELECT id FROM "Folio"
          WHERE "hotelId" = $1
            AND (
              id LIKE $2 ESCAPE '\\'
              OR "folioNumber" LIKE $3 ESCAPE '\\'
              OR "stayId" = ANY($4::text[])
            )
        `,
        params: [hotelId, FIXTURE_ID_LIKE_ESCAPED, FIXTURE_CODE_LIKE_ESCAPED, stayIds],
      }
    : {
        sql: `
          SELECT id FROM "Folio"
          WHERE "hotelId" = $1
            AND (
              id = ANY($2::text[])
              OR "stayId" = ANY($3::text[])
            )
        `,
        params: [hotelId, seedIds?.folios ?? [], stayIds],
      };
  const folioIds = (await client.query(folioQuery.sql, folioQuery.params)).rows.map((r) => r.id);

  const bpQuery = cleanAllForHotel
    ? {
        sql: `
          SELECT id FROM "BookingPayment"
          WHERE "hotelId" = $1
            AND (
              id LIKE $2 ESCAPE '\\'
              OR "idempotencyKey" LIKE $2 ESCAPE '\\'
              OR "reservationId" = ANY($3::text[])
            )
        `,
        params: [hotelId, FIXTURE_ID_LIKE_ESCAPED, reservationIds],
      }
    : {
        sql: `
          SELECT id FROM "BookingPayment"
          WHERE "hotelId" = $1
            AND (
              id = ANY($2::text[])
              OR "reservationId" = ANY($3::text[])
            )
        `,
        params: [hotelId, seedIds?.bookingPayments ?? [], reservationIds],
      };
  const bookingPaymentIds = (await client.query(bpQuery.sql, bpQuery.params)).rows.map((r) => r.id);

  const invoiceIds = (
    await client.query(
      `
        SELECT id FROM "Invoice"
        WHERE "hotelId" = $1
          AND (
            ($2::boolean AND id LIKE $3 ESCAPE '\\')
            OR "folioId" = ANY($4::text[])
            OR "stayId" = ANY($5::text[])
          )
      `,
      [hotelId, cleanAllForHotel, FIXTURE_ID_LIKE_ESCAPED, folioIds, stayIds],
    )
  ).rows.map((r) => r.id);

  const paymentIds = (
    await client.query(
      `
        SELECT id FROM "Payment"
        WHERE "hotelId" = $1
          AND (
            ($2::boolean AND id LIKE $3 ESCAPE '\\')
            OR "invoiceId" = ANY($4::text[])
            OR "folioId" = ANY($5::text[])
            OR "stayId" = ANY($6::text[])
          )
      `,
      [hotelId, cleanAllForHotel, FIXTURE_ID_LIKE_ESCAPED, invoiceIds, folioIds, stayIds],
    )
  ).rows.map((r) => r.id);

  const receivableIds = (
    await client.query(
      `
        SELECT id FROM "HotelReceivable"
        WHERE "hotelId" = $1
          AND (
            ($2::boolean AND id LIKE $3 ESCAPE '\\')
            OR "stayId" = ANY($4::text[])
            OR "folioId" = ANY($5::text[])
            OR "invoiceId" = ANY($6::text[])
          )
      `,
      [hotelId, cleanAllForHotel, FIXTURE_ID_LIKE_ESCAPED, stayIds, folioIds, invoiceIds],
    )
  ).rows.map((r) => r.id);

  const housekeepingTaskIds = (
    await client.query(
      `
        SELECT id FROM "HousekeepingTask"
        WHERE "hotelId" = $1
          AND (
            ($2::boolean AND id LIKE $3 ESCAPE '\\')
            OR "stayId" = ANY($4::text[])
          )
      `,
      [hotelId, cleanAllForHotel, FIXTURE_ID_LIKE_ESCAPED, stayIds],
    )
  ).rows.map((r) => r.id);

  const revenueEntryIds = cleanAllForHotel
    ? (
        await client.query(
          `
            SELECT id FROM "HotelRevenueEntry"
            WHERE "hotelId" = $1
              AND (
                id LIKE $2 ESCAPE '\\'
                OR "idempotencyKey" LIKE $2 ESCAPE '\\'
                OR "documentNumber" LIKE $3 ESCAPE '\\'
                OR "notes" LIKE $4 ESCAPE '\\'
                OR "description" LIKE $5 ESCAPE '\\'
              )
          `,
          [
            hotelId,
            FIXTURE_ID_LIKE_ESCAPED,
            FIXTURE_CODE_LIKE_ESCAPED,
            `%${FIXTURE_ID_LIKE_ESCAPED}`,
            `%${FIXTURE_CODE_LIKE_ESCAPED}`,
          ],
        )
      ).rows.map((r) => r.id)
    : [];

  const kbttDeclarationIds =
    stayIds.length > 0
      ? (
          await client.query(
            `SELECT id FROM "KbttGuestDeclaration" WHERE "hotelId" = $1 AND "stayId" = ANY($2::text[])`,
            [hotelId, stayIds],
          )
        ).rows.map((r) => r.id)
      : [];

  const bcaQueueIds =
    stayIds.length > 0
      ? (
          await client.query(
            `SELECT id FROM "bca_submission_queues" WHERE "hotelId" = $1 AND "sourceStayId" = ANY($2::text[])`,
            [hotelId, stayIds],
          )
        ).rows.map((r) => r.id)
      : [];

  const marketplaceOrderIds =
    stayIds.length > 0
      ? (
          await client.query(
            `SELECT id FROM "MarketplaceOrder" WHERE "hotelId" = $1 AND "stayId" = ANY($2::text[])`,
            [hotelId, stayIds],
          )
        ).rows.map((r) => r.id)
      : [];

  const allEntityIds = Array.from(
    new Set([
      ...reservationIds,
      ...stayIds,
      ...folioIds,
      ...bookingPaymentIds,
      ...invoiceIds,
      ...paymentIds,
      ...receivableIds,
      ...housekeepingTaskIds,
      ...revenueEntryIds,
    ]),
  );

  const domainEventIds = (
    await client.query(
      `
        SELECT id FROM "DomainEvent"
        WHERE "hotelId" = $1
          AND (
            ($2::boolean AND "aggregateId" LIKE $3 ESCAPE '\\')
            OR "aggregateId" = ANY($4::text[])
          )
      `,
      [hotelId, cleanAllForHotel, FIXTURE_ID_LIKE_ESCAPED, allEntityIds],
    )
  ).rows.map((r) => r.id);

  const deleted = {};
  const del = async (label, sql, params) => {
    const result = await client.query(sql, params);
    if (result.rowCount > 0) {
      deleted[label] = (deleted[label] || 0) + result.rowCount;
    }
    return result.rowCount;
  };

  if (domainEventIds.length > 0) {
    await del(
      "KbttStayEventReceipt",
      `DELETE FROM "KbttStayEventReceipt" WHERE "eventId" = ANY($1::text[])`,
      [domainEventIds],
    );
    await del("DomainEvent", `DELETE FROM "DomainEvent" WHERE id = ANY($1::text[])`, [
      domainEventIds,
    ]);
  }

  if (bcaQueueIds.length > 0 || stayIds.length > 0) {
    await del(
      "BcaSubmissionAuditLog",
      `DELETE FROM "bca_submission_audit_logs" WHERE "hotelId" = $1 AND ("queueItemId" = ANY($2::text[]) OR "sourceStayId" = ANY($3::text[]))`,
      [hotelId, bcaQueueIds, stayIds],
    );
  }
  if (bcaQueueIds.length > 0) {
    await del(
      "BcaSubmissionQueue",
      `DELETE FROM "bca_submission_queues" WHERE id = ANY($1::text[])`,
      [bcaQueueIds],
    );
  }
  if (kbttDeclarationIds.length > 0 || stayIds.length > 0) {
    await del(
      "KbttStayOperation",
      `DELETE FROM "KbttStayOperation" WHERE "hotelId" = $1 AND ("stayId" = ANY($2::text[]) OR "declarationId" = ANY($3::text[]))`,
      [hotelId, stayIds, kbttDeclarationIds],
    );
  }
  if (kbttDeclarationIds.length > 0) {
    await del(
      "KbttGuestDeclaration",
      `DELETE FROM "KbttGuestDeclaration" WHERE id = ANY($1::text[])`,
      [kbttDeclarationIds],
    );
  }

  if (marketplaceOrderIds.length > 0) {
    const mpPaymentIds = (
      await client.query(
        `SELECT id FROM "MarketplaceOrderPayment" WHERE "orderId" = ANY($1::text[])`,
        [marketplaceOrderIds],
      )
    ).rows.map((r) => r.id);
    if (mpPaymentIds.length > 0) {
      await del(
        "MarketplacePaymentProviderEvent",
        `DELETE FROM "MarketplacePaymentProviderEvent" WHERE "paymentId" = ANY($1::text[])`,
        [mpPaymentIds],
      );
      await del(
        "MarketplaceOrderPayment",
        `DELETE FROM "MarketplaceOrderPayment" WHERE id = ANY($1::text[])`,
        [mpPaymentIds],
      );
    }
    await del(
      "MarketplaceSettlement",
      `DELETE FROM "MarketplaceSettlement" WHERE "orderId" = ANY($1::text[])`,
      [marketplaceOrderIds],
    );
    await del(
      "ServiceVoucher",
      `DELETE FROM "ServiceVoucher" WHERE "orderId" = ANY($1::text[])`,
      [marketplaceOrderIds],
    );
    await del(
      "MarketplaceRevenueEntry",
      `DELETE FROM "MarketplaceRevenueEntry" WHERE "orderId" = ANY($1::text[])`,
      [marketplaceOrderIds],
    );
    await del(
      "MarketplaceOrder",
      `DELETE FROM "MarketplaceOrder" WHERE id = ANY($1::text[])`,
      [marketplaceOrderIds],
    );
  }

  if (receivableIds.length > 0) {
    await del(
      "ReceivableCollection",
      `DELETE FROM "ReceivableCollection" WHERE "receivableId" = ANY($1::text[])`,
      [receivableIds],
    );
    await del(
      "HotelReceivable",
      `DELETE FROM "HotelReceivable" WHERE id = ANY($1::text[])`,
      [receivableIds],
    );
  }

  await del(
    "BookingPaymentAllocation",
    `
      DELETE FROM "BookingPaymentAllocation"
      WHERE "hotelId" = $1
        AND (
          ($2::boolean AND id LIKE $3 ESCAPE '\\')
          OR "bookingPaymentId" = ANY($4::text[])
          OR "reservationId" = ANY($5::text[])
          OR "folioId" = ANY($6::text[])
          OR "invoiceId" = ANY($7::text[])
        )
    `,
    [
      hotelId,
      cleanAllForHotel,
      FIXTURE_ID_LIKE_ESCAPED,
      bookingPaymentIds,
      reservationIds,
      folioIds,
      invoiceIds,
    ],
  );

  if (bookingPaymentIds.length > 0) {
    await del(
      "BookingPayment",
      `DELETE FROM "BookingPayment" WHERE id = ANY($1::text[])`,
      [bookingPaymentIds],
    );
  }

  if (paymentIds.length > 0 || invoiceIds.length > 0) {
    await del(
      "PaymentTransaction",
      `DELETE FROM "PaymentTransaction" WHERE "paymentId" = ANY($1::text[]) OR "invoiceId" = ANY($2::text[])`,
      [paymentIds, invoiceIds],
    );
  }
  if (paymentIds.length > 0) {
    await del("Payment", `DELETE FROM "Payment" WHERE id = ANY($1::text[])`, [paymentIds]);
  }
  if (invoiceIds.length > 0) {
    await del("Invoice", `DELETE FROM "Invoice" WHERE id = ANY($1::text[])`, [invoiceIds]);
  }

  if (cleanAllForHotel || revenueEntryIds.length > 0) {
    await del(
      "HotelRevenueCollection",
      `
        DELETE FROM "HotelRevenueCollection"
        WHERE "hotelId" = $1
          AND (
            ($2::boolean AND (id LIKE $3 ESCAPE '\\' OR "idempotencyKey" LIKE $3 ESCAPE '\\'))
            OR "entryId" = ANY($4::text[])
          )
      `,
      [hotelId, cleanAllForHotel, FIXTURE_ID_LIKE_ESCAPED, revenueEntryIds],
    );
  }
  if (revenueEntryIds.length > 0) {
    await del(
      "HotelRevenueEntry",
      `DELETE FROM "HotelRevenueEntry" WHERE id = ANY($1::text[])`,
      [revenueEntryIds],
    );
  }

  if (housekeepingTaskIds.length > 0) {
    await del(
      "HousekeepingNotification",
      `DELETE FROM "HousekeepingNotification" WHERE "taskId" = ANY($1::text[])`,
      [housekeepingTaskIds],
    );
    await del(
      "HousekeepingTaskHistory",
      `DELETE FROM "HousekeepingTaskHistory" WHERE "taskId" = ANY($1::text[])`,
      [housekeepingTaskIds],
    );
    await del(
      "HousekeepingTask",
      `DELETE FROM "HousekeepingTask" WHERE id = ANY($1::text[])`,
      [housekeepingTaskIds],
    );
  }

  if (stayIds.length > 0) {
    await del(
      "GuestRequest",
      `DELETE FROM "GuestRequest" WHERE "stayId" = ANY($1::text[])`,
      [stayIds],
    );
    await del(
      "GuestMessageThread",
      `DELETE FROM "GuestMessageThread" WHERE "stayId" = ANY($1::text[])`,
      [stayIds],
    );
    await del(
      "GuestCart",
      `DELETE FROM "GuestCart" WHERE "stayId" = ANY($1::text[])`,
      [stayIds],
    );
    await del(
      "GuestSession",
      `DELETE FROM "GuestSession" WHERE "stayId" = ANY($1::text[])`,
      [stayIds],
    );
  }

  const extraFolioItemIds = seedIds?.folioItems ?? [];
  await del(
    "FolioItem",
    `
      DELETE FROM "FolioItem"
      WHERE "hotelId" = $1
        AND (
          ($2::boolean AND id LIKE $3 ESCAPE '\\')
          OR id = ANY($4::text[])
          OR "folioId" = ANY($5::text[])
          OR "stayId" = ANY($6::text[])
        )
    `,
    [hotelId, cleanAllForHotel, FIXTURE_ID_LIKE_ESCAPED, extraFolioItemIds, folioIds, stayIds],
  );

  if (folioIds.length > 0) {
    await del("Folio", `DELETE FROM "Folio" WHERE id = ANY($1::text[])`, [folioIds]);
  }

  if (stayIds.length > 0) {
    await del(
      "GuestStayOccupant",
      `DELETE FROM "GuestStayOccupant" WHERE "stayId" = ANY($1::text[])`,
      [stayIds],
    );
  }

  await del(
    "PlatformUsage",
    `
      DELETE FROM "PlatformUsage"
      WHERE "hotelId" = $1
        AND (
          ($2::boolean AND "sourceId" LIKE $3 ESCAPE '\\')
          OR "sourceId" = ANY($4::text[])
        )
    `,
    [hotelId, cleanAllForHotel, FIXTURE_ID_LIKE_ESCAPED, stayIds],
  );

  if (stayIds.length > 0) {
    await del("GuestStay", `DELETE FROM "GuestStay" WHERE id = ANY($1::text[])`, [stayIds]);
  }

  if (reservationIds.length > 0) {
    await del(
      "ReservationChargeLine",
      `DELETE FROM "ReservationChargeLine" WHERE "reservationId" = ANY($1::text[])`,
      [reservationIds],
    );
    await del(
      "Reservation",
      `DELETE FROM "Reservation" WHERE id = ANY($1::text[])`,
      [reservationIds],
    );
  }

  if (tenantId && (cleanAllForHotel || allEntityIds.length > 0)) {
    await del(
      "AuditLog",
      `
        DELETE FROM "AuditLog"
        WHERE "tenantId" = $1
          AND (
            ($2::boolean AND "entityId" LIKE $3 ESCAPE '\\')
            OR "entityId" = ANY($4::text[])
          )
      `,
      [tenantId, cleanAllForHotel, FIXTURE_ID_LIKE_ESCAPED, allEntityIds],
    );
  }

  return deleted;
}

/**
 * Queries current fixture state (read-only) for `status` and `clean --dry-run`.
 */
async function inspectFixtureStatus(client, { hotel, state }) {
  const hotelId = hotel.id;

  const reservations = (
    await client.query(
      `
        SELECT r.id, r."reservationCode", r.status, r."roomId", rm."roomNumber", r."guestDisplayName",
               r."plannedCheckInAt", r."plannedCheckOutAt"
        FROM "Reservation" r
        LEFT JOIN "Room" rm ON rm.id = r."roomId"
        WHERE r."hotelId" = $1
          AND (r.id LIKE $2 ESCAPE '\\' OR r."reservationCode" LIKE $3 ESCAPE '\\')
        ORDER BY r.id ASC
      `,
      [hotelId, FIXTURE_ID_LIKE_ESCAPED, FIXTURE_CODE_LIKE_ESCAPED],
    )
  ).rows;
  const reservationIds = reservations.map((r) => r.id);

  const stays = (
    await client.query(
      `
        SELECT s.id, s."reservationId", s."reservationCode", s.status, s."billingMode",
               s."roomId", rm."roomNumber", s."guestDisplayName",
               s."plannedCheckInAt", s."plannedCheckOutAt"
        FROM "GuestStay" s
        LEFT JOIN "Room" rm ON rm.id = s."roomId"
        WHERE s."hotelId" = $1
          AND (
            s.id LIKE $2 ESCAPE '\\'
            OR s."reservationCode" LIKE $3 ESCAPE '\\'
            OR s."reservationId" = ANY($4::text[])
          )
        ORDER BY s.id ASC
      `,
      [hotelId, FIXTURE_ID_LIKE_ESCAPED, FIXTURE_CODE_LIKE_ESCAPED, reservationIds],
    )
  ).rows;
  const stayIds = stays.map((s) => s.id);

  const folios = (
    await client.query(
      `
        SELECT f.id, f."folioNumber", f.status, f."stayId", f."roomId", rm."roomNumber", f."totalAmount"
        FROM "Folio" f
        LEFT JOIN "Room" rm ON rm.id = f."roomId"
        WHERE f."hotelId" = $1
          AND (
            f.id LIKE $2 ESCAPE '\\'
            OR f."folioNumber" LIKE $3 ESCAPE '\\'
            OR f."stayId" = ANY($4::text[])
          )
        ORDER BY f.id ASC
      `,
      [hotelId, FIXTURE_ID_LIKE_ESCAPED, FIXTURE_CODE_LIKE_ESCAPED, stayIds],
    )
  ).rows;
  const folioIds = folios.map((f) => f.id);

  const folioItemCount = Number(
    (
      await client.query(
        `
          SELECT COUNT(*)::int AS cnt FROM "FolioItem"
          WHERE "hotelId" = $1
            AND (id LIKE $2 ESCAPE '\\' OR "folioId" = ANY($3::text[]) OR "stayId" = ANY($4::text[]))
        `,
        [hotelId, FIXTURE_ID_LIKE_ESCAPED, folioIds, stayIds],
      )
    ).rows[0].cnt,
  );

  const bookingPayments = (
    await client.query(
      `
        SELECT id, "reservationId", intent, status, "receivedAmount", "paymentMethod"
        FROM "BookingPayment"
        WHERE "hotelId" = $1
          AND (
            id LIKE $2 ESCAPE '\\'
            OR "idempotencyKey" LIKE $2 ESCAPE '\\'
            OR "reservationId" = ANY($3::text[])
          )
        ORDER BY id ASC
      `,
      [hotelId, FIXTURE_ID_LIKE_ESCAPED, reservationIds],
    )
  ).rows;
  const bookingPaymentIds = bookingPayments.map((bp) => bp.id);

  const invoiceIds = (
    await client.query(
      `
        SELECT id FROM "Invoice"
        WHERE "hotelId" = $1
          AND (id LIKE $2 ESCAPE '\\' OR "folioId" = ANY($3::text[]) OR "stayId" = ANY($4::text[]))
      `,
      [hotelId, FIXTURE_ID_LIKE_ESCAPED, folioIds, stayIds],
    )
  ).rows.map((r) => r.id);

  const paymentCount = Number(
    (
      await client.query(
        `
          SELECT COUNT(*)::int AS cnt FROM "Payment"
          WHERE "hotelId" = $1
            AND (id LIKE $2 ESCAPE '\\' OR "invoiceId" = ANY($3::text[]) OR "folioId" = ANY($4::text[]) OR "stayId" = ANY($5::text[]))
        `,
        [hotelId, FIXTURE_ID_LIKE_ESCAPED, invoiceIds, folioIds, stayIds],
      )
    ).rows[0].cnt,
  );

  const allocationCount = Number(
    (
      await client.query(
        `
          SELECT COUNT(*)::int AS cnt FROM "BookingPaymentAllocation"
          WHERE "hotelId" = $1
            AND (
              id LIKE $2 ESCAPE '\\'
              OR "bookingPaymentId" = ANY($3::text[])
              OR "reservationId" = ANY($4::text[])
              OR "folioId" = ANY($5::text[])
              OR "invoiceId" = ANY($6::text[])
            )
        `,
        [hotelId, FIXTURE_ID_LIKE_ESCAPED, bookingPaymentIds, reservationIds, folioIds, invoiceIds],
      )
    ).rows[0].cnt,
  );

  const receivableCount = Number(
    (
      await client.query(
        `
          SELECT COUNT(*)::int AS cnt FROM "HotelReceivable"
          WHERE "hotelId" = $1
            AND (id LIKE $2 ESCAPE '\\' OR "stayId" = ANY($3::text[]) OR "folioId" = ANY($4::text[]) OR "invoiceId" = ANY($5::text[]))
        `,
        [hotelId, FIXTURE_ID_LIKE_ESCAPED, stayIds, folioIds, invoiceIds],
      )
    ).rows[0].cnt,
  );

  const housekeepingTaskCount = Number(
    (
      await client.query(
        `
          SELECT COUNT(*)::int AS cnt FROM "HousekeepingTask"
          WHERE "hotelId" = $1
            AND (id LIKE $2 ESCAPE '\\' OR "stayId" = ANY($3::text[]))
        `,
        [hotelId, FIXTURE_ID_LIKE_ESCAPED, stayIds],
      )
    ).rows[0].cnt,
  );

  const revenueEntryCount = Number(
    (
      await client.query(
        `
          SELECT COUNT(*)::int AS cnt FROM "HotelRevenueEntry"
          WHERE "hotelId" = $1
            AND (
              id LIKE $2 ESCAPE '\\'
              OR "idempotencyKey" LIKE $2 ESCAPE '\\'
              OR "documentNumber" LIKE $3 ESCAPE '\\'
              OR "notes" LIKE $4 ESCAPE '\\'
              OR "description" LIKE $5 ESCAPE '\\'
            )
        `,
        [
          hotelId,
          FIXTURE_ID_LIKE_ESCAPED,
          FIXTURE_CODE_LIKE_ESCAPED,
          `%${FIXTURE_ID_LIKE_ESCAPED}`,
          `%${FIXTURE_CODE_LIKE_ESCAPED}`,
        ],
      )
    ).rows[0].cnt,
  );

  const platformUsageCount = Number(
    (
      await client.query(
        `
          SELECT COUNT(*)::int AS cnt FROM "PlatformUsage"
          WHERE "hotelId" = $1
            AND ("sourceId" LIKE $2 ESCAPE '\\' OR "sourceId" = ANY($3::text[]))
        `,
        [hotelId, FIXTURE_ID_LIKE_ESCAPED, stayIds],
      )
    ).rows[0].cnt,
  );

  const savedRoomEntries = Object.values(state.rooms || {}).filter(
    (entry) => !entry.hotelId || entry.hotelId === hotelId,
  );
  const savedRoomIds = savedRoomEntries.map((entry) => entry.roomId);
  const currentRoomMap = new Map();
  if (savedRoomIds.length > 0) {
    const roomRows = (
      await client.query(
        `SELECT id, "roomNumber", status FROM "Room" WHERE "hotelId" = $1 AND id = ANY($2::text[])`,
        [hotelId, savedRoomIds],
      )
    ).rows;
    for (const row of roomRows) {
      currentRoomMap.set(row.id, row);
    }
  }

  const trackedRooms = savedRoomEntries.map((entry) => {
    const live = currentRoomMap.get(entry.roomId);
    return {
      roomId: entry.roomId,
      roomNumber: live?.roomNumber ?? entry.roomNumber,
      previousStatus: entry.previousStatus,
      currentStatus: live?.status ?? null,
      scenarios: entry.scenarios ?? [],
    };
  });

  const counts = {
    Reservation: reservations.length,
    GuestStay: stays.length,
    Folio: folios.length,
    FolioItem: folioItemCount,
    BookingPayment: bookingPayments.length,
    BookingPaymentAllocation: allocationCount,
    Invoice: invoiceIds.length,
    Payment: paymentCount,
    HotelReceivable: receivableCount,
    HousekeepingTask: housekeepingTaskCount,
    HotelRevenueEntry: revenueEntryCount,
    PlatformUsage: platformUsageCount,
  };

  const totalRows = Object.values(counts).reduce((sum, n) => sum + n, 0);

  return {
    hotel: { id: hotel.id, code: hotel.code, name: hotel.name },
    counts,
    totalRows,
    reservations,
    stays,
    folios,
    bookingPayments,
    trackedRooms,
  };
}

/**
 * Resolves room selections and scenario plans cleanly before applying SQL writes.
 */
async function buildSeedPlan(client, { hotel, scenarios, state, now }) {
  const hotelId = hotel.id;
  const allRooms = await fetchHotelRooms(client, hotelId);
  const roomById = new Map(allRooms.map((r) => [r.id, r]));
  const roomTypes = await fetchHotelRoomTypes(client, hotelId);

  const todayStartIct = ictDateTime(0, 0, 0, now);

  // Identify rooms with non-fixture active stays, today/future non-fixture reservations, or active room blocks.
  const activeNonFixtureStays = (
    await client.query(
      `
        SELECT
          s.id,
          s."roomId",
          s.status,
          s."plannedCheckOutAt",
          (s."plannedCheckOutAt" < (NOW() AT TIME ZONE 'UTC')) AS "isOverdue",
          s."guestDisplayName"
        FROM "GuestStay" s
        WHERE s."hotelId" = $1
          AND s.status IN ('RESERVED', 'CHECKED_IN', 'ACTIVE', 'CHECKOUT_PENDING')
          AND s.id NOT LIKE $2 ESCAPE '\\'
          AND s."reservationCode" NOT LIKE $3 ESCAPE '\\'
      `,
      [hotelId, FIXTURE_ID_LIKE_ESCAPED, FIXTURE_CODE_LIKE_ESCAPED],
    )
  ).rows;

  const upcomingNonFixtureReservations = (
    await client.query(
      `
        SELECT id, "roomId", status, "plannedCheckInAt", "plannedCheckOutAt"
        FROM "Reservation"
        WHERE "hotelId" = $1
          AND "roomId" IS NOT NULL
          AND status IN ('CONFIRMED', 'ARRIVAL_READY', 'CHECKED_IN')
          AND "plannedCheckOutAt" >= ($2::timestamptz AT TIME ZONE 'UTC')
          AND id NOT LIKE $3 ESCAPE '\\'
          AND "reservationCode" NOT LIKE $4 ESCAPE '\\'
      `,
      [hotelId, toUtcIso(todayStartIct), FIXTURE_ID_LIKE_ESCAPED, FIXTURE_CODE_LIKE_ESCAPED],
    )
  ).rows;

  const activeRoomBlocks = (
    await client.query(
      `
        SELECT "roomId"
        FROM "RoomBlock"
        WHERE "hotelId" = $1
          AND "releasedAt" IS NULL
          AND "endAt" >= (NOW() AT TIME ZONE 'UTC')
      `,
      [hotelId],
    )
  ).rows;

  // Existing fixture assignments in DB + state file (to support deterministic idempotent re-seeding
  // AND avoid colliding with already-seeded scenarios that are NOT in the current subset!).
  const existingFixtureRes = (
    await client.query(
      `SELECT id, "roomId" FROM "Reservation" WHERE "hotelId" = $1 AND id LIKE $2 ESCAPE '\\'`,
      [hotelId, FIXTURE_ID_LIKE_ESCAPED],
    )
  ).rows;
  const existingFixtureStays = (
    await client.query(
      `SELECT id, "roomId" FROM "GuestStay" WHERE "hotelId" = $1 AND id LIKE $2 ESCAPE '\\'`,
      [hotelId, FIXTURE_ID_LIKE_ESCAPED],
    )
  ).rows;

  const existingResRoom = new Map(existingFixtureRes.map((r) => [r.id, r.roomId]));
  const existingStayRoom = new Map(existingFixtureStays.map((s) => [s.id, s.roomId]));

  // Map each scenario to its previously assigned room (if any).
  const existingRoomByScenario = new Map();
  if (existingResRoom.get("reg_test_res_today")) {
    existingRoomByScenario.set("reserved_today", existingResRoom.get("reg_test_res_today"));
  }
  if (existingResRoom.get("reg_test_res_conflict")) {
    existingRoomByScenario.set("overdue_conflict", existingResRoom.get("reg_test_res_conflict"));
  } else if (existingStayRoom.get("reg_test_stay_overdue")) {
    existingRoomByScenario.set("overdue_conflict", existingStayRoom.get("reg_test_stay_overdue"));
  }
  if (existingStayRoom.get("reg_test_stay_prepaid")) {
    existingRoomByScenario.set("checkout_prepaid_refund", existingStayRoom.get("reg_test_stay_prepaid"));
  }
  if (existingStayRoom.get("reg_test_stay_debt")) {
    existingRoomByScenario.set("checkout_unpaid_debt", existingStayRoom.get("reg_test_stay_debt"));
  }
  if (existingStayRoom.get("reg_test_stay_hourly")) {
    existingRoomByScenario.set("hourly_stay", existingStayRoom.get("reg_test_stay_hourly"));
  }
  for (const entry of Object.values(state.rooms || {})) {
    if (entry.hotelId && entry.hotelId !== hotelId) continue;
    for (const sc of entry.scenarios || []) {
      if (!existingRoomByScenario.has(sc)) {
        existingRoomByScenario.set(sc, entry.roomId);
      }
    }
  }

  const busyStayRoomIds = new Set(activeNonFixtureStays.map((s) => s.roomId));
  const busyResRoomIds = new Set(upcomingNonFixtureReservations.map((r) => r.roomId));
  const blockedRoomIds = new Set(activeRoomBlocks.map((b) => b.roomId));

  // Lock rooms belonging to already-seeded scenarios that are NOT being re-seeded in this run.
  const selectedScenarioSet = new Set(scenarios);
  const claimedRoomIds = new Set();
  for (const [sc, rId] of existingRoomByScenario.entries()) {
    if (!selectedScenarioSet.has(sc) && rId) {
      claimedRoomIds.add(rId);
    }
  }

  const isCleanFreeRoom = (room, { allowPreviouslyOwnedByScenario = null } = {}) => {
    if (!room) return false;
    if (room.roomNumber === "101") return false;
    if (claimedRoomIds.has(room.id)) return false;
    if (busyStayRoomIds.has(room.id)) return false;
    if (busyResRoomIds.has(room.id)) return false;
    if (blockedRoomIds.has(room.id)) return false;
    if (room.status === "AVAILABLE") return true;
    // On re-seed, a room previously flipped by this exact scenario is eligible to be reused.
    if (allowPreviouslyOwnedByScenario) {
      const tracked = state.rooms?.[room.id];
      const prevRoomId = existingRoomByScenario.get(allowPreviouslyOwnedByScenario);
      if (
        prevRoomId === room.id &&
        tracked &&
        tracked.previousStatus === "AVAILABLE" &&
        (tracked.scenarios || []).includes(allowPreviouslyOwnedByScenario)
      ) {
        return true;
      }
    }
    return false;
  };

  const pickFreeRoom = (scenarioName, { preferRoomNumber = null } = {}) => {
    // 1. Reuse previous room for idempotent re-seeding if still clean.
    const existingRoomId = existingRoomByScenario.get(scenarioName);
    if (existingRoomId) {
      const existingRoom = roomById.get(existingRoomId);
      if (isCleanFreeRoom(existingRoom, { allowPreviouslyOwnedByScenario: scenarioName })) {
        claimedRoomIds.add(existingRoom.id);
        return existingRoom;
      }
    }

    // 2. Prefer specific roomNumber (e.g. "401" for reserved_today) if clean & free.
    if (preferRoomNumber) {
      const preferred = allRooms.find(
        (r) => r.roomNumber === preferRoomNumber && isCleanFreeRoom(r),
      );
      if (preferred) {
        claimedRoomIds.add(preferred.id);
        return preferred;
      }
    }

    // 3. Pick first clean free room (excluding 101).
    const candidate = allRooms.find((r) => isCleanFreeRoom(r));
    if (!candidate) {
      throw new Error(
        `No clean AVAILABLE room left in hotel ${hotel.code} (${hotel.id}) for scenario "${scenarioName}". Run "clean" first or free a room.`,
      );
    }
    claimedRoomIds.add(candidate.id);
    return candidate;
  };

  const pickOverdueOccupiedRoom = () => {
    // Active non-fixture stays that are overdue (plannedCheckOutAt < NOW in UTC) on OCCUPIED rooms (excluding 101).
    const overdueByRoom = new Map();
    for (const stay of activeNonFixtureStays) {
      if (stay.status !== "CHECKED_IN" && stay.status !== "ACTIVE") continue;
      if (!stay.isOverdue) continue;
      const room = roomById.get(stay.roomId);
      if (!room || room.roomNumber === "101" || room.status !== "OCCUPIED") continue;
      if (claimedRoomIds.has(room.id)) continue;
      if (!overdueByRoom.has(room.id)) {
        overdueByRoom.set(room.id, { room, stay });
      }
    }

    // Reuse previous room if it's still an existing overdue occupied room.
    const existingRoomId = existingRoomByScenario.get("overdue_conflict");
    if (existingRoomId && overdueByRoom.has(existingRoomId) && !existingStayRoom.has("reg_test_stay_overdue")) {
      const match = overdueByRoom.get(existingRoomId);
      claimedRoomIds.add(match.room.id);
      return match;
    }

    // Prefer an overdue OCCUPIED room without any non-fixture upcoming reservation.
    const candidates = Array.from(overdueByRoom.values()).sort((a, b) =>
      a.room.roomNumber.localeCompare(b.room.roomNumber),
    );
    const preferred = candidates.find((c) => !busyResRoomIds.has(c.room.id)) ?? candidates[0] ?? null;
    if (preferred) {
      claimedRoomIds.add(preferred.room.id);
      return preferred;
    }
    return null;
  };

  const planItems = [];
  const stateAdditions = [];

  for (const scenarioName of scenarios) {
    const def = SCENARIO_MAP.get(scenarioName);

    if (scenarioName === "reserved_today") {
      const room = pickFreeRoom("reserved_today", { preferRoomNumber: "401" });
      const checkIn = ictDateTime(0, 14, 0, now);
      const checkOut = ictDateTime(2, 12, 0, now);
      const rate = Number(room.price ?? room.roomTypeBasePrice ?? 500000);
      stateAdditions.push({
        roomId: room.id,
        hotelId,
        roomNumber: room.roomNumber,
        previousStatus: room.status,
        scenario: scenarioName,
      });
      planItems.push({
        scenario: scenarioName,
        cases: [...def.cases],
        room,
        flipRoomTo: null,
        reservation: {
          id: "reg_test_res_today",
          reservationCode: "REG_TEST_TODAY",
          status: "CONFIRMED",
          guestDisplayName: "Khách Test Đặt Trước",
          guestPhone: "0900000101",
          bookingChannel: "DIRECT",
          plannedCheckInAt: checkIn,
          plannedCheckOutAt: checkOut,
          nightlyRate: rate,
          notes: "REG_TEST fixture: reserved_today",
        },
        summary: `Room ${room.roomNumber} (${room.status}) + Reservation REG_TEST_TODAY (CONFIRMED, today 14:00 -> +2d 12:00 ICT)`,
      });
    } else if (scenarioName === "overdue_conflict") {
      const existingOverdue = pickOverdueOccupiedRoom();
      const conflictIn = ictDateTime(0, 14, 0, now);
      const conflictOut = ictDateTime(1, 12, 0, now);

      if (existingOverdue) {
        const { room, stay } = existingOverdue;
        const rate = Number(room.price ?? room.roomTypeBasePrice ?? 500000);
        planItems.push({
          scenario: scenarioName,
          cases: [...def.cases],
          room,
          flipRoomTo: null,
          reusedExistingOverdueStayId: stay.id,
          reservation: {
            id: "reg_test_res_conflict",
            reservationCode: "REG_TEST_CONFLICT",
            status: "CONFIRMED",
            guestDisplayName: "Khách Test Xung Đột",
            guestPhone: "0900000103",
            bookingChannel: "DIRECT",
            plannedCheckInAt: conflictIn,
            plannedCheckOutAt: conflictOut,
            nightlyRate: rate,
            notes: "REG_TEST fixture: overdue_conflict (on existing overdue occupied room)",
          },
          summary: `Room ${room.roomNumber} (reused existing overdue stay ${stay.id}) + conflicting Reservation REG_TEST_CONFLICT (today 14:00 -> tomorrow 12:00 ICT)`,
        });
      } else {
        const room = pickFreeRoom("overdue_conflict");
        const overdueIn = ictDateTime(-3, 14, 0, now);
        const overdueOut = ictDateTime(-1, 12, 0, now);
        const rate = Number(room.price ?? room.roomTypeBasePrice ?? 500000);
        stateAdditions.push({
          roomId: room.id,
          hotelId,
          roomNumber: room.roomNumber,
          previousStatus: room.status,
          scenario: scenarioName,
        });
        planItems.push({
          scenario: scenarioName,
          cases: [...def.cases],
          room,
          flipRoomTo: "OCCUPIED",
          reusedExistingOverdueStayId: null,
          syntheticOverdueStay: {
            id: "reg_test_stay_overdue",
            reservationCode: "REG_TEST_OVERDUE",
            guestDisplayName: "Khách Test Quá Hạn",
            guestPhone: "0900000102",
            plannedCheckInAt: overdueIn,
            plannedCheckOutAt: overdueOut,
            checkedInAt: overdueIn,
            nightlyRate: rate,
            folioId: "reg_test_folio_overdue",
            folioNumber: "REG_TEST_FOLIO_OVERDUE",
            folioItemId: "reg_test_item_overdue",
            totalAmount: rate * 2,
          },
          reservation: {
            id: "reg_test_res_conflict",
            reservationCode: "REG_TEST_CONFLICT",
            status: "CONFIRMED",
            guestDisplayName: "Khách Test Xung Đột",
            guestPhone: "0900000103",
            bookingChannel: "DIRECT",
            plannedCheckInAt: conflictIn,
            plannedCheckOutAt: conflictOut,
            nightlyRate: rate,
            notes: "REG_TEST fixture: overdue_conflict (with synthetic overdue stay)",
          },
          summary: `Room ${room.roomNumber} (flipped to OCCUPIED + synthetic overdue stay reg_test_stay_overdue) + conflicting Reservation REG_TEST_CONFLICT`,
        });
      }
    } else if (scenarioName === "unassigned_booking") {
      if (roomTypes.length === 0) {
        throw new Error(
          `No RoomType found for hotel ${hotel.code} (${hotel.id}) for scenario "unassigned_booking".`,
        );
      }
      const roomType = roomTypes[0];
      const checkIn = ictDateTime(1, 14, 0, now);
      const checkOut = ictDateTime(2, 12, 0, now);
      const rate = Number(roomType.basePrice ?? 600000);
      planItems.push({
        scenario: scenarioName,
        cases: [...def.cases],
        room: null,
        roomType,
        flipRoomTo: null,
        reservation: {
          id: "reg_test_res_unassigned",
          reservationCode: "REG_TEST_WEB",
          status: "CONFIRMED",
          guestDisplayName: "Khách Test Booking Web",
          guestPhone: "0900000104",
          bookingChannel: "DIRECT_WEB",
          plannedCheckInAt: checkIn,
          plannedCheckOutAt: checkOut,
          nightlyRate: rate,
          notes: "REG_TEST fixture: unassigned_booking",
        },
        summary: `Unassigned DIRECT_WEB Reservation REG_TEST_WEB (roomId=NULL, roomType="${roomType.name}", tomorrow 14:00 -> +2d 12:00 ICT)`,
      });
    } else if (scenarioName === "checkout_prepaid_refund") {
      const room = pickFreeRoom("checkout_prepaid_refund");
      const checkIn = ictDateTime(-1, 14, 0, now);
      const checkOut = ictDateTime(0, 12, 0, now);
      stateAdditions.push({
        roomId: room.id,
        hotelId,
        roomNumber: room.roomNumber,
        previousStatus: room.status,
        scenario: scenarioName,
      });
      planItems.push({
        scenario: scenarioName,
        cases: [...def.cases],
        room,
        flipRoomTo: "OCCUPIED",
        reservation: {
          id: "reg_test_res_prepaid",
          reservationCode: "REG_TEST_PREPAID",
          status: "CHECKED_IN",
          guestDisplayName: "Khách Test Hoàn Cọc",
          guestPhone: "0900000105",
          bookingChannel: "DIRECT",
          plannedCheckInAt: checkIn,
          plannedCheckOutAt: checkOut,
          checkedInAt: checkIn,
          nightlyRate: 500000,
          notes: "REG_TEST fixture: checkout_prepaid_refund",
        },
        stay: {
          id: "reg_test_stay_prepaid",
          reservationId: "reg_test_res_prepaid",
          reservationCode: "REG_TEST_PREPAID",
          guestDisplayName: "Khách Test Hoàn Cọc",
          guestPhone: "0900000105",
          status: "CHECKED_IN",
          billingMode: "NIGHTLY",
          hourlyDurationHours: null,
          plannedCheckInAt: checkIn,
          plannedCheckOutAt: checkOut,
          checkedInAt: checkIn,
          nightlyRate: 500000,
        },
        folio: {
          id: "reg_test_folio_prepaid",
          folioNumber: "REG_TEST_FOLIO_PREPAID",
          subtotalAmount: 500000,
          totalAmount: 500000,
          openedAt: checkIn,
        },
        folioItem: {
          id: "reg_test_item_prepaid",
          nameSnapshot: `Room charge - ${room.roomNumber}`,
          quantity: 1,
          unitPrice: 500000,
          totalAmount: 500000,
          billingMode: "NIGHTLY",
          hourlyDurationHours: null,
          chargeStart: checkIn,
          chargeEnd: checkOut,
        },
        bookingPayment: {
          id: "reg_test_pay_prepaid",
          reservationId: "reg_test_res_prepaid",
          intent: "DEPOSIT",
          inputMode: "AMOUNT",
          requestedAmount: 800000,
          receivedAmount: 800000,
          paymentMethod: "BANK_TRANSFER",
          status: "COMPLETED",
          idempotencyKey: "reg_test_idem_prepaid",
          notes: "REG_TEST deposit 800,000 VND vs 500,000 VND total (300,000 VND refund)",
          receivedAt: checkIn,
        },
        summary: `Room ${room.roomNumber} (OCCUPIED) + REG_TEST_PREPAID: Folio 500,000 VND vs Deposit 800,000 VND -> 300,000 VND refund`,
      });
    } else if (scenarioName === "checkout_unpaid_debt") {
      const room = pickFreeRoom("checkout_unpaid_debt");
      const checkIn = ictDateTime(-1, 14, 0, now);
      const checkOut = ictDateTime(0, 12, 0, now);
      stateAdditions.push({
        roomId: room.id,
        hotelId,
        roomNumber: room.roomNumber,
        previousStatus: room.status,
        scenario: scenarioName,
      });
      planItems.push({
        scenario: scenarioName,
        cases: [...def.cases],
        room,
        flipRoomTo: "OCCUPIED",
        reservation: {
          id: "reg_test_res_debt",
          reservationCode: "REG_TEST_DEBT",
          status: "CHECKED_IN",
          guestDisplayName: "Khách Test Công Nợ",
          guestPhone: "0900000106",
          bookingChannel: "DIRECT",
          plannedCheckInAt: checkIn,
          plannedCheckOutAt: checkOut,
          checkedInAt: checkIn,
          nightlyRate: 600000,
          notes: "REG_TEST fixture: checkout_unpaid_debt",
        },
        stay: {
          id: "reg_test_stay_debt",
          reservationId: "reg_test_res_debt",
          reservationCode: "REG_TEST_DEBT",
          guestDisplayName: "Khách Test Công Nợ",
          guestPhone: "0900000106",
          status: "CHECKED_IN",
          billingMode: "NIGHTLY",
          hourlyDurationHours: null,
          plannedCheckInAt: checkIn,
          plannedCheckOutAt: checkOut,
          checkedInAt: checkIn,
          nightlyRate: 600000,
        },
        folio: {
          id: "reg_test_folio_debt",
          folioNumber: "REG_TEST_FOLIO_DEBT",
          subtotalAmount: 600000,
          totalAmount: 600000,
          openedAt: checkIn,
        },
        folioItem: {
          id: "reg_test_item_debt",
          nameSnapshot: `Room charge - ${room.roomNumber}`,
          quantity: 1,
          unitPrice: 600000,
          totalAmount: 600000,
          billingMode: "NIGHTLY",
          hourlyDurationHours: null,
          chargeStart: checkIn,
          chargeEnd: checkOut,
        },
        bookingPayment: {
          id: "reg_test_pay_debt",
          reservationId: "reg_test_res_debt",
          intent: "DEPOSIT",
          inputMode: "AMOUNT",
          requestedAmount: 100000,
          receivedAmount: 100000,
          paymentMethod: "CASH",
          status: "COMPLETED",
          idempotencyKey: "reg_test_idem_debt",
          notes: "REG_TEST partial deposit 100,000 VND vs 600,000 VND total (500,000 VND unpaid balance)",
          receivedAt: checkIn,
        },
        summary: `Room ${room.roomNumber} (OCCUPIED) + REG_TEST_DEBT: Folio 600,000 VND vs Deposit 100,000 VND -> 500,000 VND unpaid balance`,
      });
    } else if (scenarioName === "hourly_stay") {
      const room = pickFreeRoom("hourly_stay");
      const threeHoursAgo = new Date(now.getTime() - 3 * 60 * 60 * 1000);
      const oneHourAgo = new Date(now.getTime() - 1 * 60 * 60 * 1000);
      stateAdditions.push({
        roomId: room.id,
        hotelId,
        roomNumber: room.roomNumber,
        previousStatus: room.status,
        scenario: scenarioName,
      });
      planItems.push({
        scenario: scenarioName,
        cases: [...def.cases],
        room,
        flipRoomTo: "OCCUPIED",
        stay: {
          id: "reg_test_stay_hourly",
          reservationId: null,
          reservationCode: "REG_TEST_HOURLY",
          guestDisplayName: "Khách Test Theo Giờ",
          guestPhone: "0900000107",
          status: "CHECKED_IN",
          billingMode: "HOURLY",
          hourlyDurationHours: 2,
          plannedCheckInAt: threeHoursAgo,
          plannedCheckOutAt: oneHourAgo,
          checkedInAt: threeHoursAgo,
          nightlyRate: 200000,
        },
        folio: {
          id: "reg_test_folio_hourly",
          folioNumber: "REG_TEST_FOLIO_HOURLY",
          subtotalAmount: 200000,
          totalAmount: 200000,
          openedAt: threeHoursAgo,
        },
        folioItem: {
          id: "reg_test_item_hourly",
          nameSnapshot: `Tiền phòng theo giờ (2 giờ) - ${room.roomNumber}`,
          quantity: 1,
          unitPrice: 200000,
          totalAmount: 200000,
          billingMode: "HOURLY",
          hourlyDurationHours: 2,
          chargeStart: threeHoursAgo,
          chargeEnd: oneHourAgo,
        },
        summary: `Room ${room.roomNumber} (OCCUPIED) + REG_TEST_HOURLY: HOURLY 2h stay (checked in 3h ago, overdue 1h), Folio 200,000 VND`,
      });
    } else if (scenarioName === "orphaned_occupied") {
      const room = pickFreeRoom("orphaned_occupied");
      stateAdditions.push({
        roomId: room.id,
        hotelId,
        roomNumber: room.roomNumber,
        previousStatus: room.status,
        scenario: scenarioName,
      });
      planItems.push({
        scenario: scenarioName,
        cases: [...def.cases],
        room,
        flipRoomTo: "OCCUPIED",
        summary: `Room ${room.roomNumber} flipped to OCCUPIED with NO active GuestStay`,
      });
    }
  }

  return { planItems, stateAdditions };
}

async function insertReservation(client, { hotelId, room, roomType, reservation, nowIso }) {
  await client.query(
    `
      INSERT INTO "Reservation" (
        id, "hotelId", "roomId", "roomTypeId", "roomTypeSnapshot",
        "reservationCode", "guestDisplayName", "guestPhone", "bookingChannel",
        "sourceCategory", status, "plannedCheckInAt", "plannedCheckOutAt",
        "baseNightlyRateSnapshot", "nightlyRateSnapshot", "guestCount",
        notes, "assignedAt", "checkedInAt", "createdAt", "updatedAt"
      )
      VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9,
        'DIRECT'::"BookingSourceCategory", $10::"ReservationStatus",
        ($11::timestamptz AT TIME ZONE 'UTC'),
        ($12::timestamptz AT TIME ZONE 'UTC'),
        $13, $14, 2,
        $15,
        CASE WHEN $3::text IS NOT NULL THEN ($16::timestamptz AT TIME ZONE 'UTC') ELSE NULL END,
        CASE WHEN $17::text IS NOT NULL THEN ($17::timestamptz AT TIME ZONE 'UTC') ELSE NULL END,
        ($18::timestamptz AT TIME ZONE 'UTC'),
        ($18::timestamptz AT TIME ZONE 'UTC')
      )
    `,
    [
      reservation.id,
      hotelId,
      room ? room.id : null,
      room ? room.roomTypeId : roomType?.id ?? null,
      room ? room.roomTypeName : roomType?.name ?? null,
      reservation.reservationCode,
      reservation.guestDisplayName,
      reservation.guestPhone ?? null,
      reservation.bookingChannel ?? "DIRECT",
      reservation.status,
      toUtcIso(reservation.plannedCheckInAt),
      toUtcIso(reservation.plannedCheckOutAt),
      reservation.nightlyRate,
      reservation.nightlyRate,
      reservation.notes ?? null,
      toUtcIso(reservation.checkedInAt ?? new Date(nowIso)),
      reservation.checkedInAt ? toUtcIso(reservation.checkedInAt) : null,
      nowIso,
    ],
  );
}

async function insertStay(client, { hotelId, room, stay, nowIso }) {
  await client.query(
    `
      INSERT INTO "GuestStay" (
        id, "reservationId", "hotelId", "roomId",
        "reservationCode", "guestDisplayName", "guestPhone",
        status, "billingMode", "hourlyDurationHours",
        "plannedCheckInAt", "plannedCheckOutAt",
        "baseNightlyRateSnapshot", "nightlyRateSnapshot",
        "checkedInAt", "activatedAt", "createdAt", "updatedAt"
      )
      VALUES (
        $1, $2, $3, $4,
        $5, $6, $7,
        $8::"GuestStayStatus", $9::"StayBillingMode", $10,
        ($11::timestamptz AT TIME ZONE 'UTC'),
        ($12::timestamptz AT TIME ZONE 'UTC'),
        $13, $14,
        ($15::timestamptz AT TIME ZONE 'UTC'),
        ($15::timestamptz AT TIME ZONE 'UTC'),
        ($16::timestamptz AT TIME ZONE 'UTC'),
        ($16::timestamptz AT TIME ZONE 'UTC')
      )
    `,
    [
      stay.id,
      stay.reservationId ?? null,
      hotelId,
      room.id,
      stay.reservationCode,
      stay.guestDisplayName,
      stay.guestPhone ?? null,
      stay.status,
      stay.billingMode,
      stay.hourlyDurationHours ?? null,
      toUtcIso(stay.plannedCheckInAt),
      toUtcIso(stay.plannedCheckOutAt),
      stay.nightlyRate,
      stay.nightlyRate,
      toUtcIso(stay.checkedInAt),
      nowIso,
    ],
  );
}

async function insertFolio(client, { hotelId, room, stayId, folio, nowIso }) {
  await client.query(
    `
      INSERT INTO "Folio" (
        id, "hotelId", "stayId", "roomId", "folioNumber",
        status, currency, "subtotalAmount", "taxAmount", "discountAmount", "totalAmount",
        "openedAt", "createdAt", "updatedAt"
      )
      VALUES (
        $1, $2, $3, $4, $5,
        'OPEN'::"FolioStatus", 'VND', $6, 0, 0, $7,
        ($8::timestamptz AT TIME ZONE 'UTC'),
        ($9::timestamptz AT TIME ZONE 'UTC'),
        ($9::timestamptz AT TIME ZONE 'UTC')
      )
    `,
    [
      folio.id,
      hotelId,
      stayId,
      room.id,
      folio.folioNumber,
      folio.subtotalAmount,
      folio.totalAmount,
      toUtcIso(folio.openedAt),
      nowIso,
    ],
  );
}

async function insertRoomChargeFolioItem(client, { hotelId, room, stayId, folioId, item, nowIso }) {
  const snapshot = {
    stayId,
    roomId: room.id,
    roomNumber: room.roomNumber,
    billingMode: item.billingMode,
    hourlyDurationHours: item.hourlyDurationHours ?? null,
    baseNightlyRate: item.unitPrice,
    nightlyRate: item.unitPrice,
    chargeStart: toUtcIso(item.chargeStart),
    chargeEnd: toUtcIso(item.chargeEnd),
    nights: item.quantity,
    isEarlyDeparture: false,
    fixturePrefix: FIXTURE_CODE_PREFIX,
  };

  await client.query(
    `
      INSERT INTO "FolioItem" (
        id, "hotelId", "folioId", "stayId",
        "itemType", "sourceType", "sourceId", "roomId",
        "codeSnapshot", "nameSnapshot", quantity,
        "unitPriceSnapshot", "taxRateSnapshot", "taxAmountSnapshot",
        "discountAmountSnapshot", "subtotalSnapshot", "totalSnapshot",
        currency, "billingSourceSnapshot", "postedAt", "createdAt", "updatedAt"
      )
      VALUES (
        $1, $2, $3, $4,
        'ROOM_CHARGE'::"FolioItemType", 'STAY'::"FolioItemSourceType", $5, $6,
        $7, $8, $9,
        $10, 0, 0,
        0, $11, $12,
        'VND', $13::jsonb,
        ($14::timestamptz AT TIME ZONE 'UTC'),
        ($15::timestamptz AT TIME ZONE 'UTC'),
        ($15::timestamptz AT TIME ZONE 'UTC')
      )
    `,
    [
      item.id,
      hotelId,
      folioId,
      stayId,
      stayId,
      room.id,
      room.roomNumber,
      item.nameSnapshot,
      item.quantity,
      item.unitPrice,
      item.totalAmount,
      item.totalAmount,
      JSON.stringify(snapshot),
      toUtcIso(item.chargeStart),
      nowIso,
    ],
  );
}

async function insertBookingPayment(client, { hotelId, bookingPayment, nowIso }) {
  await client.query(
    `
      INSERT INTO "BookingPayment" (
        id, "hotelId", "reservationId",
        intent, "inputMode", "requestedAmount", "receivedAmount",
        "paymentMethod", status, notes, "idempotencyKey",
        "receivedAt", "createdAt", "updatedAt"
      )
      VALUES (
        $1, $2, $3,
        $4::"BookingPaymentIntent", $5::"BookingPaymentMode", $6, $7,
        $8::"PaymentMethod", $9::"BookingPaymentStatus", $10, $11,
        ($12::timestamptz AT TIME ZONE 'UTC'),
        ($13::timestamptz AT TIME ZONE 'UTC'),
        ($13::timestamptz AT TIME ZONE 'UTC')
      )
    `,
    [
      bookingPayment.id,
      hotelId,
      bookingPayment.reservationId,
      bookingPayment.intent,
      bookingPayment.inputMode,
      bookingPayment.requestedAmount,
      bookingPayment.receivedAmount,
      bookingPayment.paymentMethod,
      bookingPayment.status,
      bookingPayment.notes ?? null,
      bookingPayment.idempotencyKey,
      toUtcIso(bookingPayment.receivedAt),
      nowIso,
    ],
  );
}

async function flipRoomStatus(client, { hotelId, roomId, status, nowIso }) {
  await client.query(
    `
      UPDATE "Room"
      SET status = $1::"RoomStatus", "updatedAt" = ($2::timestamptz AT TIME ZONE 'UTC')
      WHERE id = $3 AND "hotelId" = $4
    `,
    [status, nowIso, roomId, hotelId],
  );
}

export async function runSeed({
  scenarios,
  hotelId: cliHotelId = null,
  databaseUrl: cliDatabaseUrl = null,
  dryRun = false,
  repoRoot = DEFAULT_REPO_ROOT,
} = {}) {
  const hotelId = resolveHotelId({ cliHotelId, repoRoot });
  const stateFilePath = getStateFilePath(repoRoot);
  const existingState = readRoomStateFile(stateFilePath);
  const now = new Date();
  const nowIso = toUtcIso(now);

  return withSafeDbClient({ cliDatabaseUrl, repoRoot }, async (client, dbInfo) => {
    const hotel = await fetchHotelContext(client, hotelId);
    const { planItems, stateAdditions } = await buildSeedPlan(client, {
      hotel,
      scenarios,
      state: existingState,
      now,
    });

    if (!dryRun) {
      // Collect deterministic IDs for the selected scenarios so re-seeding resets them cleanly.
      const seedIds = {
        reservations: [],
        stays: [],
        folios: [],
        folioItems: [],
        bookingPayments: [],
      };
      for (const sc of scenarios) {
        const def = SCENARIO_MAP.get(sc);
        seedIds.reservations.push(...def.fixedIds.reservations);
        seedIds.stays.push(...def.fixedIds.stays);
        seedIds.folios.push(...def.fixedIds.folios);
        seedIds.folioItems.push(...def.fixedIds.folioItems);
        seedIds.bookingPayments.push(...def.fixedIds.bookingPayments);
      }

      await client.query("BEGIN");
      try {
        await deleteFixtureGraph(client, {
          hotelId: hotel.id,
          tenantId: hotel.tenantId,
          seedIds,
          cleanAllForHotel: false,
        });

        for (const item of planItems) {
          if (item.flipRoomTo && item.room) {
            await flipRoomStatus(client, {
              hotelId: hotel.id,
              roomId: item.room.id,
              status: item.flipRoomTo,
              nowIso,
            });
          } else if (item.scenario === "reserved_today" && item.room && item.room.status !== "AVAILABLE") {
            // Re-seeding reserved_today after a QA check-in test restores room back to AVAILABLE.
            await flipRoomStatus(client, {
              hotelId: hotel.id,
              roomId: item.room.id,
              status: "AVAILABLE",
              nowIso,
            });
          }

          if (item.syntheticOverdueStay) {
            const s = item.syntheticOverdueStay;
            await insertStay(client, {
              hotelId: hotel.id,
              room: item.room,
              stay: {
                id: s.id,
                reservationId: null,
                reservationCode: s.reservationCode,
                guestDisplayName: s.guestDisplayName,
                guestPhone: s.guestPhone,
                status: "CHECKED_IN",
                billingMode: "NIGHTLY",
                hourlyDurationHours: null,
                plannedCheckInAt: s.plannedCheckInAt,
                plannedCheckOutAt: s.plannedCheckOutAt,
                checkedInAt: s.checkedInAt,
                nightlyRate: s.nightlyRate,
              },
              nowIso,
            });
            await insertFolio(client, {
              hotelId: hotel.id,
              room: item.room,
              stayId: s.id,
              folio: {
                id: s.folioId,
                folioNumber: s.folioNumber,
                subtotalAmount: s.totalAmount,
                totalAmount: s.totalAmount,
                openedAt: s.checkedInAt,
              },
              nowIso,
            });
            await insertRoomChargeFolioItem(client, {
              hotelId: hotel.id,
              room: item.room,
              stayId: s.id,
              folioId: s.folioId,
              item: {
                id: s.folioItemId,
                nameSnapshot: `Room charge - ${item.room.roomNumber}`,
                quantity: 2,
                unitPrice: s.nightlyRate,
                totalAmount: s.totalAmount,
                billingMode: "NIGHTLY",
                hourlyDurationHours: null,
                chargeStart: s.plannedCheckInAt,
                chargeEnd: s.plannedCheckOutAt,
              },
              nowIso,
            });
          }

          if (item.reservation) {
            await insertReservation(client, {
              hotelId: hotel.id,
              room: item.room,
              roomType: item.roomType ?? null,
              reservation: item.reservation,
              nowIso,
            });
          }

          if (item.stay) {
            await insertStay(client, {
              hotelId: hotel.id,
              room: item.room,
              stay: item.stay,
              nowIso,
            });
          }

          if (item.folio && item.stay) {
            await insertFolio(client, {
              hotelId: hotel.id,
              room: item.room,
              stayId: item.stay.id,
              folio: item.folio,
              nowIso,
            });
          }

          if (item.folioItem && item.folio && item.stay) {
            await insertRoomChargeFolioItem(client, {
              hotelId: hotel.id,
              room: item.room,
              stayId: item.stay.id,
              folioId: item.folio.id,
              item: item.folioItem,
              nowIso,
            });
          }

          if (item.bookingPayment) {
            await insertBookingPayment(client, {
              hotelId: hotel.id,
              bookingPayment: item.bookingPayment,
              nowIso,
            });
          }
        }

        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
      }

      const nextState = mergeRoomRestorationState(existingState, stateAdditions, now);
      writeRoomStateFile(stateFilePath, nextState);
    }

    const nextStatePreview = mergeRoomRestorationState(existingState, stateAdditions, now);
    return {
      ok: true,
      command: "seed",
      dryRun,
      database: dbInfo.redactedUrl,
      hotel: { id: hotel.id, code: hotel.code, name: hotel.name },
      stateFilePath,
      seeded: planItems.map((item) => ({
        scenario: item.scenario,
        cases: item.cases,
        roomId: item.room?.id ?? null,
        roomNumber: item.room?.roomNumber ?? null,
        roomFlippedTo: item.flipRoomTo,
        previousRoomStatus: item.room
          ? nextStatePreview.rooms[item.room.id]?.previousStatus ?? item.room.status
          : null,
        reservationId: item.reservation?.id ?? null,
        reservationCode: item.reservation?.reservationCode ?? null,
        stayId: item.stay?.id ?? item.syntheticOverdueStay?.id ?? item.reusedExistingOverdueStayId ?? null,
        folioId: item.folio?.id ?? item.syntheticOverdueStay?.folioId ?? null,
        folioNumber: item.folio?.folioNumber ?? item.syntheticOverdueStay?.folioNumber ?? null,
        bookingPaymentId: item.bookingPayment?.id ?? null,
        summary: item.summary,
      })),
    };
  });
}

export async function runStatus({
  hotelId: cliHotelId = null,
  databaseUrl: cliDatabaseUrl = null,
  repoRoot = DEFAULT_REPO_ROOT,
} = {}) {
  const hotelId = resolveHotelId({ cliHotelId, repoRoot });
  const stateFilePath = getStateFilePath(repoRoot);
  const state = readRoomStateFile(stateFilePath);

  return withSafeDbClient({ cliDatabaseUrl, repoRoot }, async (client, dbInfo) => {
    const hotel = await fetchHotelContext(client, hotelId);
    const snapshot = await inspectFixtureStatus(client, { hotel, state });
    return {
      ok: true,
      command: "status",
      database: dbInfo.redactedUrl,
      stateFileExists: fs.existsSync(stateFilePath),
      stateFilePath,
      ...snapshot,
    };
  });
}

export async function runClean({
  hotelId: cliHotelId = null,
  databaseUrl: cliDatabaseUrl = null,
  dryRun = false,
  repoRoot = DEFAULT_REPO_ROOT,
} = {}) {
  const hotelId = resolveHotelId({ cliHotelId, repoRoot });
  const stateFilePath = getStateFilePath(repoRoot);
  const state = readRoomStateFile(stateFilePath);
  const now = new Date();
  const nowIso = toUtcIso(now);

  return withSafeDbClient({ cliDatabaseUrl, repoRoot }, async (client, dbInfo) => {
    const hotel = await fetchHotelContext(client, hotelId);
    const hotelTrackedRooms = Object.values(state.rooms || {}).filter(
      (entry) => !entry.hotelId || entry.hotelId === hotel.id,
    );

    if (dryRun) {
      const snapshot = await inspectFixtureStatus(client, { hotel, state });
      return {
        ok: true,
        command: "clean",
        dryRun: true,
        database: dbInfo.redactedUrl,
        hotel: snapshot.hotel,
        stateFilePath,
        wouldDelete: snapshot.counts,
        wouldRestoreRooms: snapshot.trackedRooms,
      };
    }

    let deleted = {};
    const restoredRooms = [];

    await client.query("BEGIN");
    try {
      deleted = await deleteFixtureGraph(client, {
        hotelId: hotel.id,
        tenantId: hotel.tenantId,
        cleanAllForHotel: true,
      });

      for (const entry of hotelTrackedRooms) {
        const res = await client.query(
          `SELECT id, "roomNumber", status FROM "Room" WHERE id = $1 AND "hotelId" = $2`,
          [entry.roomId, hotel.id],
        );
        if (res.rowCount === 0) continue;
        const liveRoom = res.rows[0];
        await flipRoomStatus(client, {
          hotelId: hotel.id,
          roomId: liveRoom.id,
          status: entry.previousStatus,
          nowIso,
        });
        restoredRooms.push({
          roomId: liveRoom.id,
          roomNumber: liveRoom.roomNumber,
          fromStatus: liveRoom.status,
          restoredStatus: entry.previousStatus,
          scenarios: entry.scenarios ?? [],
        });
      }

      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    }

    const nextState = removeRoomsFromState(
      state,
      hotelTrackedRooms.map((entry) => entry.roomId),
      now,
    );
    writeRoomStateFile(stateFilePath, nextState);

    return {
      ok: true,
      command: "clean",
      dryRun: false,
      database: dbInfo.redactedUrl,
      hotel: { id: hotel.id, code: hotel.code, name: hotel.name },
      stateFilePath,
      stateFileRemoved: !fs.existsSync(stateFilePath),
      deleted,
      restoredRooms,
    };
  });
}

function printHelp() {
  console.log(`VietSage Local DB Regression Fixture Tool (SAFE LOCAL-ONLY)

Usage:
  node scripts/regression-fixtures.mjs list [--json]
  node scripts/regression-fixtures.mjs status [--hotel-id <id>] [--json]
  node scripts/regression-fixtures.mjs seed --scenario <csv|all> [--hotel-id <id>] [--dry-run] [--json]
  node scripts/regression-fixtures.mjs clean [--hotel-id <id>] [--dry-run] [--json]

Safety lock:
  Refuses any DB URL except localhost:5433/vietsage_auth or 127.0.0.1:5433/vietsage_auth.
  All synthetic IDs start with "${FIXTURE_ID_PREFIX}" and codes start with "${FIXTURE_CODE_PREFIX}".
  Room state restoration is stored in <git-common-dir>/${STATE_FILE_NAME}.`);
}

function formatListHuman() {
  console.log("Available regression fixture scenarios:\n");
  for (const def of SCENARIO_DEFINITIONS) {
    console.log(`- ${def.name} [${def.cases.join(", ")}]`);
    console.log(`    ${def.description}`);
  }
}

function formatStatusHuman(result) {
  console.log(`Target DB : ${result.database}`);
  console.log(`Hotel     : ${result.hotel.name} (${result.hotel.code} / ${result.hotel.id})`);
  console.log(`Fixture rows total: ${result.totalRows}`);
  const nonZero = Object.entries(result.counts).filter(([, n]) => n > 0);
  if (nonZero.length > 0) {
    for (const [table, count] of nonZero) {
      console.log(`  - ${table}: ${count}`);
    }
  } else {
    console.log("  - (clean: 0 reg_test_* rows found)");
  }
  if (result.reservations.length > 0) {
    console.log("\nReservations:");
    for (const r of result.reservations) {
      console.log(
        `  - ${r.id} | ${r.reservationCode} | room=${r.roomNumber ?? "UNASSIGNED"} | status=${r.status} | ${r.guestDisplayName}`,
      );
    }
  }
  if (result.stays.length > 0) {
    console.log("\nStays:");
    for (const s of result.stays) {
      console.log(
        `  - ${s.id} | ${s.reservationCode} | room=${s.roomNumber ?? "?"} | status=${s.status} (${s.billingMode}) | ${s.guestDisplayName}`,
      );
    }
  }
  if (result.trackedRooms.length > 0) {
    console.log("\nTracked room restoration state:");
    for (const rm of result.trackedRooms) {
      console.log(
        `  - Room ${rm.roomNumber} (${rm.roomId}): current=${rm.currentStatus} -> restore=${rm.previousStatus} [${rm.scenarios.join(", ")}]`,
      );
    }
  } else {
    console.log(
      `\nRoom state file: ${result.stateFileExists ? "present (0 rooms for this hotel)" : "absent (clean)"}`,
    );
  }
}

function formatSeedHuman(result) {
  console.log(
    `${result.dryRun ? "[DRY-RUN] " : ""}Seeded ${result.seeded.length} scenario(s) on ${result.database}`,
  );
  console.log(`Hotel: ${result.hotel.name} (${result.hotel.code} / ${result.hotel.id})\n`);
  for (const item of result.seeded) {
    console.log(`- ${item.scenario} [${item.cases.join(", ")}]`);
    console.log(`    ${item.summary}`);
    if (item.roomNumber) {
      console.log(
        `    roomNumber=${item.roomNumber} (roomId=${item.roomId}, previousStatus=${item.previousRoomStatus})`,
      );
    }
    const refs = [
      item.reservationCode ? `code=${item.reservationCode}` : null,
      item.stayId ? `stayId=${item.stayId}` : null,
      item.folioNumber ? `folio=${item.folioNumber}` : null,
      item.bookingPaymentId ? `paymentId=${item.bookingPaymentId}` : null,
    ].filter(Boolean);
    if (refs.length > 0) {
      console.log(`    ${refs.join(" | ")}`);
    }
  }
}

function formatCleanHuman(result) {
  if (result.dryRun) {
    console.log(`[DRY-RUN] Would clean fixtures on ${result.database}`);
    console.log(`Hotel: ${result.hotel.name} (${result.hotel.code} / ${result.hotel.id})`);
    const nonZero = Object.entries(result.wouldDelete).filter(([, n]) => n > 0);
    if (nonZero.length === 0) {
      console.log("  - 0 rows would be deleted.");
    } else {
      for (const [table, count] of nonZero) {
        console.log(`  - Would delete ${table}: ${count}`);
      }
    }
    if (result.wouldRestoreRooms.length > 0) {
      console.log("  - Would restore rooms:");
      for (const rm of result.wouldRestoreRooms) {
        console.log(`      Room ${rm.roomNumber}: ${rm.currentStatus} -> ${rm.previousStatus}`);
      }
    }
    return;
  }

  console.log(`Cleaned regression fixtures on ${result.database}`);
  console.log(`Hotel: ${result.hotel.name} (${result.hotel.code} / ${result.hotel.id})`);
  const entries = Object.entries(result.deleted);
  if (entries.length === 0) {
    console.log("  - Deleted: 0 rows (already clean)");
  } else {
    for (const [table, count] of entries) {
      console.log(`  - Deleted ${table}: ${count}`);
    }
  }
  if (result.restoredRooms.length > 0) {
    console.log("  - Restored rooms:");
    for (const rm of result.restoredRooms) {
      console.log(`      Room ${rm.roomNumber}: ${rm.fromStatus} -> ${rm.restoredStatus}`);
    }
  }
  console.log(
    `  - State file: ${result.stateFileRemoved ? "removed" : "updated (remaining entries for other hotels)"}`,
  );
}

export async function main(argv = process.argv.slice(2)) {
  const parsed = parseCliArgs(argv);

  if (parsed.help) {
    printHelp();
    return 0;
  }

  if (parsed.command === "list") {
    if (parsed.json) {
      console.log(JSON.stringify({ ok: true, scenarios: SCENARIO_DEFINITIONS }, null, 2));
    } else {
      formatListHuman();
    }
    return 0;
  }

  if (parsed.command === "status") {
    const result = await runStatus({
      hotelId: parsed.hotelId,
      databaseUrl: parsed.databaseUrl,
    });
    if (parsed.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      formatStatusHuman(result);
    }
    return 0;
  }

  if (parsed.command === "seed") {
    const result = await runSeed({
      scenarios: parsed.scenarios,
      hotelId: parsed.hotelId,
      databaseUrl: parsed.databaseUrl,
      dryRun: parsed.dryRun,
    });
    if (parsed.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      formatSeedHuman(result);
    }
    return 0;
  }

  if (parsed.command === "clean") {
    const result = await runClean({
      hotelId: parsed.hotelId,
      databaseUrl: parsed.databaseUrl,
      dryRun: parsed.dryRun,
    });
    if (parsed.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      formatCleanHuman(result);
    }
    return 0;
  }

  return 1;
}

function isDirectExecution() {
  if (!process.argv[1]) return false;
  try {
    return (
      fs.realpathSync(path.resolve(process.argv[1])).toLowerCase() ===
      fs.realpathSync(path.resolve(__filename)).toLowerCase()
    );
  } catch {
    return (
      path.resolve(process.argv[1]).toLowerCase() === path.resolve(__filename).toLowerCase()
    );
  }
}

if (isDirectExecution()) {
  main()
    .then((code) => {
      process.exitCode = code ?? 0;
    })
    .catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`ERROR: ${message}`);
      process.exitCode = 1;
    });
}
