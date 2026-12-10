import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  FIXTURE_CODE_PREFIX,
  FIXTURE_ID_PREFIX,
  SCENARIO_DEFINITIONS,
  SCENARIO_NAMES,
  assertSafeLocalDatabaseUrl,
  createEmptyState,
  ictDateTime,
  mergeRoomRestorationState,
  parseCliArgs,
  parseScenarioList,
  readRoomStateFile,
  redactDatabaseUrl,
  removeRoomsFromState,
  resolveDatabaseUrl,
  resolveHotelId,
  writeRoomStateFile,
} from "./regression-fixtures.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCRIPT_PATH = path.join(__dirname, "regression-fixtures.mjs");

test("assertSafeLocalDatabaseUrl accepts strictly local localhost/127.0.0.1:5433/vietsage_auth URLs", () => {
  const validUrls = [
    "postgresql://postgres:postgres@localhost:5433/vietsage_auth",
    "postgres://postgres:localpass@127.0.0.1:5433/vietsage_auth",
    "postgresql://postgres@localhost:5433/vietsage_auth?schema=public",
    "postgresql://postgres:postgres@127.0.0.1:5433/vietsage_auth?sslmode=disable",
    "postgresql://LOCALHOST:5433/vietsage_auth",
  ];

  for (const url of validUrls) {
    const result = assertSafeLocalDatabaseUrl(url);
    assert.equal(result.port, "5433");
    assert.equal(result.database, "vietsage_auth");
    assert.ok(result.hostname === "localhost" || result.hostname === "127.0.0.1");
    assert.doesNotMatch(result.redactedUrl, /localpass|postgres:postgres/);
  }
});

test("assertSafeLocalDatabaseUrl hard-rejects remote hosts, VPS domains, wrong ports, wrong DB names, sslmode=require, and query overrides", () => {
  const secret = "UltraSecretProdPass_98765";
  const dangerousUrls = [
    // Empty / invalid
    "",
    "   ",
    null,
    undefined,
    "not-a-url",
    // Wrong protocol
    `http://postgres:${secret}@localhost:5433/vietsage_auth`,
    `mysql://postgres:${secret}@localhost:5433/vietsage_auth`,
    // Remote IP / VPS / Docker / lookalike hosts
    `postgresql://postgres:${secret}@103.45.67.89:5433/vietsage_auth`,
    `postgresql://postgres:${secret}@192.168.1.25:5433/vietsage_auth`,
    `postgresql://postgres:${secret}@10.0.0.5:5433/vietsage_auth`,
    `postgresql://postgres:${secret}@db.vietsage.vn:5433/vietsage_auth`,
    `postgresql://postgres:${secret}@postgres:5433/vietsage_auth`,
    `postgresql://postgres:${secret}@localhost.evil.com:5433/vietsage_auth`,
    `postgresql://postgres:${secret}@127.0.0.1.nip.io:5433/vietsage_auth`,
    `postgresql://postgres:${secret}@0.0.0.0:5433/vietsage_auth`,
    `postgresql://postgres:${secret}@[::1]:5433/vietsage_auth`,
    // Wrong port or omitted port
    `postgresql://postgres:${secret}@localhost:5432/vietsage_auth`,
    `postgresql://postgres:${secret}@127.0.0.1:5434/vietsage_auth`,
    `postgresql://postgres:${secret}@localhost/vietsage_auth`,
    // Wrong database name / trailing slash / extra path
    `postgresql://postgres:${secret}@localhost:5433/vietsage_prod`,
    `postgresql://postgres:${secret}@localhost:5433/postgres`,
    `postgresql://postgres:${secret}@localhost:5433/vietsage_auth_staging`,
    `postgresql://postgres:${secret}@localhost:5433/`,
    `postgresql://postgres:${secret}@localhost:5433/vietsage_auth/`,
    `postgresql://postgres:${secret}@localhost:5433/vietsage_auth/extra`,
    // Remote TLS / libpq host override params
    `postgresql://postgres:${secret}@localhost:5433/vietsage_auth?sslmode=require`,
    `postgresql://postgres:${secret}@localhost:5433/vietsage_auth?sslmode=verify-ca`,
    `postgresql://postgres:${secret}@localhost:5433/vietsage_auth?sslmode=verify-full`,
    `postgresql://postgres:${secret}@localhost:5433/vietsage_auth?host=prod.vietsage.vn`,
    `postgresql://postgres:${secret}@localhost:5433/vietsage_auth?hostaddr=103.1.2.3`,
    `postgresql://postgres:${secret}@localhost:5433/vietsage_auth?service=production`,
  ];

  for (const url of dangerousUrls) {
    assert.throws(
      () => assertSafeLocalDatabaseUrl(url),
      (err) => {
        assert.ok(err instanceof Error);
        assert.match(err.message, /SAFETY BLOCK/);
        assert.equal(
          err.message.includes(secret),
          false,
          `Error message must NEVER leak password for URL case`,
        );
        return true;
      },
      `Expected assertSafeLocalDatabaseUrl to reject: ${redactDatabaseUrl(String(url))}`,
    );
  }
});

test("redactDatabaseUrl masks credentials and hides unparseable raw strings", () => {
  assert.equal(
    redactDatabaseUrl("postgresql://myuser:MySecret99@localhost:5433/vietsage_auth?token=abc123&schema=public"),
    "postgresql://***@localhost:5433/vietsage_auth?token=***&schema=public",
  );
  assert.equal(redactDatabaseUrl("broken://:secret@bad host"), "[unparseable database URL]");
});

test("resolveDatabaseUrl fails closed when env.DATABASE_URL points to a non-local DB", () => {
  const sandbox = mkdtempSync(path.join(os.tmpdir(), "vietsage-reg-env-"));
  try {
    fs.writeFileSync(
      path.join(sandbox, "account.json"),
      JSON.stringify({
        database: "postgresql://postgres:postgres@localhost:5433/vietsage_auth",
        scope: { hotel: { id: "hotel_test_1" } },
      }),
    );

    assert.throws(
      () =>
        resolveDatabaseUrl({
          env: { DATABASE_URL: "postgresql://admin:ProdSecret@103.50.10.1:5432/vietsage_prod" },
          repoRoot: sandbox,
        }),
      (err) => {
        assert.match(err.message, /SAFETY BLOCK/);
        assert.equal(err.message.includes("ProdSecret"), false);
        return true;
      },
    );

    // Without env.DATABASE_URL, falls back cleanly to account.json local URL.
    const resolved = resolveDatabaseUrl({ env: {}, repoRoot: sandbox });
    assert.equal(resolved.source, "account.json");
    assert.equal(resolved.database, "vietsage_auth");
    assert.equal(resolveHotelId({ repoRoot: sandbox }), "hotel_test_1");
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});

test("SCENARIO_DEFINITIONS defines all 7 required scenarios with strict reg_test_ ID prefixes", () => {
  assert.deepEqual(SCENARIO_NAMES, [
    "reserved_today",
    "overdue_conflict",
    "unassigned_booking",
    "checkout_prepaid_refund",
    "checkout_unpaid_debt",
    "hourly_stay",
    "orphaned_occupied",
  ]);
  assert.equal(FIXTURE_ID_PREFIX, "reg_test_");
  assert.equal(FIXTURE_CODE_PREFIX, "REG_TEST_");

  for (const def of SCENARIO_DEFINITIONS) {
    assert.ok(def.cases.length > 0, `Scenario ${def.name} must map to REG-* cases`);
    for (const regCase of def.cases) {
      assert.match(regCase, /^REG-/);
    }
    for (const idList of Object.values(def.fixedIds)) {
      for (const id of idList) {
        assert.ok(
          id.startsWith(FIXTURE_ID_PREFIX),
          `Fixed ID "${id}" in scenario ${def.name} must start with "${FIXTURE_ID_PREFIX}"`,
        );
      }
    }
  }
});

test("parseScenarioList and parseCliArgs validate commands, flags, CSV lists, and dry-run", () => {
  assert.deepEqual(parseScenarioList("all"), [...SCENARIO_NAMES]);
  assert.deepEqual(parseScenarioList("reserved_today, hourly_stay, reserved_today"), [
    "reserved_today",
    "hourly_stay",
  ]);
  assert.throws(() => parseScenarioList(""), /Missing --scenario/);
  assert.throws(() => parseScenarioList("nonexistent_case"), /Unknown scenario/);

  const seedArgs = parseCliArgs([
    "seed",
    "--scenario=checkout_prepaid_refund,orphaned_occupied",
    "--hotel-id",
    "hotel_abc",
    "--dry-run",
    "--json",
  ]);
  assert.equal(seedArgs.command, "seed");
  assert.deepEqual(seedArgs.scenarios, ["checkout_prepaid_refund", "orphaned_occupied"]);
  assert.equal(seedArgs.hotelId, "hotel_abc");
  assert.equal(seedArgs.dryRun, true);
  assert.equal(seedArgs.json, true);

  const cleanArgs = parseCliArgs(["clean", "--dry-run"]);
  assert.equal(cleanArgs.command, "clean");
  assert.equal(cleanArgs.dryRun, true);

  assert.throws(() => parseCliArgs(["seed"]), /Missing --scenario/);
  assert.throws(() => parseCliArgs(["dropdb"]), /Invalid or missing subcommand/);
  assert.throws(() => parseCliArgs(["status", "--unknown"]), /Unknown flag/);
});

test("room restoration state preserves original previousStatus across re-seeding and removes file on empty clean", () => {
  const sandbox = mkdtempSync(path.join(os.tmpdir(), "vietsage-reg-state-"));
  const statePath = path.join(sandbox, "vietsage-regression-fixtures-state.json");
  try {
    const initial = mergeRoomRestorationState(createEmptyState(), [
      {
        roomId: "room_402",
        hotelId: "hotel_1",
        roomNumber: "402",
        previousStatus: "AVAILABLE",
        scenario: "checkout_prepaid_refund",
      },
    ]);
    writeRoomStateFile(statePath, initial);
    assert.equal(fs.existsSync(statePath), true);

    // Re-seeding sees room_402 currently OCCUPIED, but MUST preserve original AVAILABLE!
    const reloaded = readRoomStateFile(statePath);
    const reseeded = mergeRoomRestorationState(reloaded, [
      {
        roomId: "room_402",
        hotelId: "hotel_1",
        roomNumber: "402",
        previousStatus: "OCCUPIED",
        scenario: "checkout_prepaid_refund",
      },
      {
        roomId: "room_405",
        hotelId: "hotel_1",
        roomNumber: "405",
        previousStatus: "AVAILABLE",
        scenario: "orphaned_occupied",
      },
    ]);
    assert.equal(reseeded.rooms.room_402.previousStatus, "AVAILABLE");
    assert.deepEqual(reseeded.rooms.room_402.scenarios, ["checkout_prepaid_refund"]);
    assert.equal(reseeded.rooms.room_405.previousStatus, "AVAILABLE");
    writeRoomStateFile(statePath, reseeded);

    // Cleaning all rooms removes the state file cleanly.
    const emptied = removeRoomsFromState(readRoomStateFile(statePath), ["room_402", "room_405"]);
    writeRoomStateFile(statePath, emptied);
    assert.equal(fs.existsSync(statePath), false);
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});

test("ictDateTime converts Asia/Ho_Chi_Minh (+07:00) wall-clock dates cleanly across UTC midnight", () => {
  // 2026-12-10T20:00:00Z is 2026-12-11 03:00:00 ICT (+07:00).
  const lateUtc = new Date("2026-12-10T20:00:00.000Z");
  // "today 14:00 ICT" = 2026-12-11 14:00 ICT = 2026-12-11T07:00:00.000Z
  assert.equal(ictDateTime(0, 14, 0, lateUtc).toISOString(), "2026-12-11T07:00:00.000Z");
  // "+2 days 12:00 ICT" = 2026-12-13 12:00 ICT = 2026-12-13T05:00:00.000Z
  assert.equal(ictDateTime(2, 12, 0, lateUtc).toISOString(), "2026-12-13T05:00:00.000Z");
});

test("CLI list --json succeeds and CLI rejects remote/production DB URLs with exit code 1 before connecting", () => {
  const listRes = spawnSync(process.execPath, [SCRIPT_PATH, "list", "--json"], {
    encoding: "utf8",
  });
  assert.equal(listRes.status, 0);
  const parsedList = JSON.parse(listRes.stdout);
  assert.equal(parsedList.ok, true);
  assert.equal(parsedList.scenarios.length, 7);

  const prodSecret = "NeverLogThisProdSecret_777";
  const blockedRes = spawnSync(
    process.execPath,
    [
      SCRIPT_PATH,
      "seed",
      "--scenario",
      "all",
      "--dry-run",
      "--database-url",
      `postgresql://postgres:${prodSecret}@103.99.88.77:5432/vietsage_prod`,
    ],
    { encoding: "utf8" },
  );
  assert.equal(blockedRes.status, 1);
  assert.match(blockedRes.stderr, /SAFETY BLOCK/);
  assert.equal(blockedRes.stderr.includes(prodSecret), false);
  assert.equal(blockedRes.stdout.includes(prodSecret), false);

  const envBlockedRes = spawnSync(process.execPath, [SCRIPT_PATH, "status"], {
    encoding: "utf8",
    env: {
      ...process.env,
      DATABASE_URL: `postgresql://postgres:${prodSecret}@localhost:5433/vietsage_auth?sslmode=require`,
    },
  });
  assert.equal(envBlockedRes.status, 1);
  assert.match(envBlockedRes.stderr, /SAFETY BLOCK/);
  assert.equal(envBlockedRes.stderr.includes(prodSecret), false);
});
