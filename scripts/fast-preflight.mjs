#!/usr/bin/env node
/**
 * Fast native scoped preflight (<30s, zero Docker).
 * Replaces heavy Docker local-ci-preflight in pre-push hooks and Telegram auto-fix.
 *
 * Usage:
 *   node scripts/fast-preflight.mjs [--base <ref>]
 *   node scripts/fast-preflight.mjs --pre-push   (reads git pre-push stdin)
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const args = process.argv.slice(2);
const prePush = args.includes("--pre-push");
const requestedScope = args.includes("--scope")
  ? args[args.indexOf("--scope") + 1]
  : "auto";
const baseIdx = args.indexOf("--base");
const explicitBase = baseIdx >= 0 ? args[baseIdx + 1] : "";

if (!["auto", "all", "frontend", "backend"].includes(requestedScope)) {
  console.error("[fast-preflight] --scope must be auto, all, frontend, or backend.");
  process.exit(2);
}

if (process.env.SKIP_FAST_PREFLIGHT === "1") {
  console.log("[fast-preflight] Skipped (SKIP_FAST_PREFLIGHT=1).");
  process.exit(0);
}

const isWin = process.platform === "win32";

function runCapture(cmd, cmdArgs, cwd = process.cwd()) {
  const res = spawnSync(cmd, cmdArgs, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    shell: isWin && /\.(cmd|bat)$/i.test(cmd),
  });
  return {
    ok: !res.error && res.status === 0,
    status: res.status ?? 1,
    stdout: (res.stdout || "").trim(),
    stderr: (res.stderr || "").trim(),
    error: res.error,
  };
}

function runStep(label, cmd, cmdArgs, cwd) {
  const started = Date.now();
  console.log(`[fast-preflight] ▶ ${label}...`);
  const useShell = isWin && ["npm", "npx", "pnpm"].includes(cmd);
  const res = spawnSync(cmd, cmdArgs, {
    cwd,
    stdio: "inherit",
    shell: useShell,
  });
  const sec = ((Date.now() - started) / 1000).toFixed(1);
  if (res.error || res.status !== 0) {
    console.error(`[fast-preflight] ✖ FAILED: ${label} (${sec}s)`);
    return { ok: false, label };
  }
  console.log(`[fast-preflight] ✔ PASS: ${label} (${sec}s)`);
  return { ok: true, label };
}

function getRepoRoot() {
  const res = runCapture("git", ["rev-parse", "--show-toplevel"]);
  if (!res.ok) throw new Error("Not inside a git repository.");
  return res.stdout;
}

function collectPrePushShas() {
  const raw = fs.readFileSync(0, "utf8").trim();
  if (!raw) return [];
  const shas = new Set();
  for (const line of raw.split(/\r?\n/)) {
    const [, localSha, remoteRef] = line.trim().split(/\s+/);
    if (
      remoteRef?.startsWith("refs/heads/") &&
      /^[0-9a-f]{40}$/.test(localSha || "") &&
      !/^0+$/.test(localSha)
    ) {
      shas.add(localSha);
    }
  }
  return [...shas];
}

function resolveChangedFiles(root, targetSha) {
  const candidates = explicitBase
    ? [explicitBase]
    : ["origin/master", "origin/main", "master", "main"];
  for (const base of candidates) {
    const check = runCapture("git", ["rev-parse", "--verify", "--quiet", base], root);
    if (!check.ok) continue;
    const diff = runCapture("git", ["diff", "--name-only", `${base}...${targetSha}`], root);
    if (diff.ok) {
      return diff.stdout.split(/\r?\n/).filter(Boolean);
    }
  }
  const fallback = runCapture("git", ["diff-tree", "--no-commit-id", "--name-only", "-r", targetSha], root);
  return fallback.ok ? fallback.stdout.split(/\r?\n/).filter(Boolean) : [];
}

function resolveWorkingTreeFiles(root) {
  const tracked = runCapture("git", ["diff", "--name-only", "HEAD"], root);
  const untracked = runCapture(
    "git",
    ["ls-files", "--others", "--exclude-standard"],
    root,
  );
  return [tracked.stdout, untracked.stdout]
    .flatMap((output) => output.split(/\r?\n/))
    .map((file) => file.trim())
    .filter(Boolean);
}

function main() {
  const startedAll = Date.now();
  const root = getRepoRoot();
  const shas = prePush ? collectPrePushShas() : [runCapture("git", ["rev-parse", "HEAD"], root).stdout];
  if (shas.length === 0) {
    console.log("[fast-preflight] No branch commits to validate.");
    process.exit(0);
  }

  const changedSet = new Set();
  for (const sha of shas) {
    for (const file of resolveChangedFiles(root, sha)) {
      changedSet.add(file.replace(/\\/g, "/"));
    }
  }
  for (const file of resolveWorkingTreeFiles(root)) {
    changedSet.add(file.replace(/\\/g, "/"));
  }
  const scopeFiles =
    requestedScope === "frontend"
      ? ["frontends/front-end-vietsage/__local_scope__.tsx"]
      : requestedScope === "backend"
        ? ["services/auth-service/__local_scope__.ts"]
        : requestedScope === "all"
          ? [
              "frontends/front-end-vietsage/__local_scope__.tsx",
              "services/auth-service/__local_scope__.ts",
            ]
          : [];
  for (const file of scopeFiles) changedSet.add(file);

  if (changedSet.size === 0) {
    console.log("[fast-preflight] No changed files vs base; skipping.");
    process.exit(0);
  }
  const changed = [...changedSet];

  const steps = [];
  const feFiles = changed.filter(
    (f) => f.startsWith("frontends/front-end-vietsage/") && !/\/docs\/|\.md$/i.test(f)
  );
  const beFiles = changed.filter(
    (f) => f.startsWith("services/auth-service/") && !/\/docs\/|\.md$/i.test(f)
  );
  const telegramFiles = changed.filter((f) => /^scripts\/telegram-.*\.mjs$/.test(f));

  const feDir = path.join(root, "frontends", "front-end-vietsage");
  const beDir = path.join(root, "services", "auth-service");

  if (feFiles.length > 0 && fs.existsSync(path.join(root, "scripts", "verify-ui-rules.cjs"))) {
    steps.push({
      label: "Frontend UI rules (verify-ui-rules)",
      cmd: process.execPath,
      args: [path.join(root, "scripts", "verify-ui-rules.cjs")],
      cwd: root,
    });
  }
  const feTsFiles = feFiles
    .filter((f) => /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(f))
    .map((f) => f.slice("frontends/front-end-vietsage/".length))
    .filter((rel) => fs.existsSync(path.join(feDir, rel)));

  if (feTsFiles.length > 0 && fs.existsSync(path.join(feDir, "node_modules"))) {
    steps.push({
      label: `Frontend ESLint (${feTsFiles.length} changed file(s))`,
      cmd: "pnpm",
      args: ["-C", "frontends/front-end-vietsage", "exec", "eslint", "--max-warnings=0", ...feTsFiles],
      cwd: root,
    });
  }

  if (
    beFiles.some((f) => f.endsWith("prisma/schema.prisma")) &&
    fs.existsSync(path.join(beDir, "node_modules"))
  ) {
    steps.push({
      label: "Backend Prisma schema validate",
      cmd: "npx",
      args: ["prisma", "validate"],
      cwd: beDir,
    });
  }
  if (
    beFiles.some((f) => /\.(ts|mts|cts)$/.test(f)) &&
    fs.existsSync(path.join(beDir, "node_modules"))
  ) {
    steps.push({
      label: "Backend TypeScript check (tsc --noEmit)",
      cmd: "npx",
      args: ["tsc", "--noEmit"],
      cwd: beDir,
    });
  }

  if (telegramFiles.length > 0) {
    const testFiles = fs
      .readdirSync(path.join(root, "scripts"))
      .filter((f) => /^telegram-.*\.test\.mjs$/.test(f))
      .map((f) => path.join("scripts", f));
    if (testFiles.length > 0) {
      steps.push({
        label: "Telegram bridge unit tests",
        cmd: process.execPath,
        args: ["--test", ...testFiles],
        cwd: root,
      });
    }
  }

  if (steps.length === 0) {
    console.log(`[fast-preflight] ✔ No heavy native checks required for ${changed.length} changed file(s).`);
    process.exit(0);
  }

  const failed = [];
  for (const step of steps) {
    const res = runStep(step.label, step.cmd, step.args, step.cwd);
    if (!res.ok) failed.push(res.label);
  }

  const totalSec = ((Date.now() - startedAll) / 1000).toFixed(1);
  if (failed.length > 0) {
    console.error(`[fast-preflight] ✖ Blocked (${totalSec}s). Failed: ${failed.join(", ")}`);
    process.exit(1);
  }
  console.log(`[fast-preflight] ✔ All ${steps.length} scoped check(s) passed in ${totalSec}s.`);
}

main();
