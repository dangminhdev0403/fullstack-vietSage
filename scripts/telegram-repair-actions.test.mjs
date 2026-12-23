import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  canPublishRepair,
  formatRepairReportHtml,
  parseRepairAction,
  repairActions,
} from "./telegram-repair-actions.mjs";

const id = "9876543210abcdef";
const sha = "a".repeat(40);
const repo = "owner/project";
const session = { id, version: 3, runId: "42", attempt: 2, branch: "master", fixBranch: "fix/telegram-run-42" };
const actionsFor = (state) => repairActions({ ...session, ...state }, repo).inline_keyboard.flat()
  .flatMap((button) => {
    if (!button.callback_data) return [];
    const parsed = parseRepairAction(button.callback_data);
    return [parsed ? parsed.action : button.callback_data];
  });

test("actions reflect the current repair state", () => {
  assert.deepEqual(actionsFor({ status: "running" }), ["diff"]);
  assert.deepEqual(actionsFor({ status: "resolved" }), ["continue", "ops:runs", "ops:status"]);
  assert.deepEqual(actionsFor({ status: "unverified", dirty: true }), ["continue", "prepare", "pause", "diff"]);
  assert.deepEqual(actionsFor({ status: "unverified", dirty: false }), ["continue", "verify", "pause", "diff"]);
  assert.deepEqual(actionsFor({ status: "paused" }), ["continue", "diff"]);
  assert.deepEqual(actionsFor({ status: "ready" }), ["review", "verify", "pause", "diff"]);
  const published = repairActions({ ...session, status: "published" }, repo);
  assert.equal(published.inline_keyboard[0][0].url, "https://github.com/owner/project/compare/master...fix%2Ftelegram-run-42?expand=1");
  const publishedPr = repairActions({ ...session, status: "published", prUrl: "https://github.com/owner/project/pull/6" }, repo);
  assert.equal(publishedPr.inline_keyboard[0][0].url, "https://github.com/owner/project/pull/6");
});

test("automatic repairs expose one full-delivery authorization and no manual intermediate checks", () => {
  assert.deepEqual(actionsFor({ automatic: true, status: "ready", repairRound: 1 }), ["deliver", "diff"]);
  for (const status of ["blocked", "exhausted"]) {
    assert.deepEqual(actionsFor({ automatic: true, status, repairRound: 2 }), ["continue", "ops:runs", "diff"]);
  }
  for (const status of ["deployed", "resolved"]) {
    assert.deepEqual(actionsFor({ automatic: true, status, repairRound: 2 }), ["ops:runs", "diff"]);
  }
  assert.deepEqual(actionsFor({ automatic: true, status: "running" }), ["pause", "diff"]);
});

test("automatic repair persists continuous rounds across failed CI, verifies exact SHA and rejects stale results", async () => {
  const fixture = await mkdtemp(path.join(tmpdir(), "vietsage-auto-repair-"));
  const scripts = path.join(fixture, "scripts");
  const stateDir = path.join(fixture, "secrets", ".telegram-repairs");
  const stateFile = path.join(stateDir, `${id}.json`);
  const wt = path.join(fixture, "wt");
  const capture = path.join(fixture, "telegram.json");
  const git = (...args) => execFileSync("git", args, { cwd: wt, stdio: "pipe", encoding: "utf8" }).trim();
  try {
    await mkdir(scripts);
    await mkdir(stateDir, { recursive: true });
    await mkdir(path.join(wt, ".github", "workflows"), { recursive: true });
    for (const name of ["telegram-antigravity-bridge.mjs", "telegram-ci-repair.mjs", "telegram-repair-actions.mjs", "telegram-prod-incident.mjs"]) {
      await copyFile(new URL(name, import.meta.url), path.join(scripts, name));
    }
    await copyFile(new URL("../.github/workflows/ci-gate.yml", import.meta.url), path.join(wt, ".github", "workflows", "ci-gate.yml"));
    git("init", "-b", session.fixBranch);
    git("config", "user.name", "Fixture");
    git("config", "user.email", "fixture@example.invalid");
    git("add", ".");
    git("commit", "-m", "base");
    const baseSha = git("rev-parse", "HEAD");
    await writeFile(stateFile, JSON.stringify({ ...session, status: "running", automatic: true,
      repairRound: 0, runner: "antigravity", workspace: wt, baseSha }));
    const mocks = `
      import cp from "node:child_process";
      import { syncBuiltinESMExports } from "node:module";
      import { writeFileSync } from "node:fs";
      const original = cp.execFile;
      cp.execFile = (file, args, options, callback) => {
        if (file === process.execPath) {
          if (process.env.CI_OUTCOME === "fail") callback({ code: 1 }, "", "Local CI failed step compose: regression");
          else {
            if (process.env.CI_OUTCOME === "stop") writeFileSync(process.env.FIXTURE_STOP_PATH, JSON.stringify({ version: 4 }));
            callback(null, "PASS", "");
          }
          return;
        }
        if (file === "gh") throw new Error("No external publication is authorized in this fixture");
        return original(file, args, options, callback);
      };
      syncBuiltinESMExports();
      globalThis.fetch = async (url, options) => {
        if (!url.endsWith("/sendMessage")) throw new Error("Unexpected network");
        writeFileSync(process.env.FIXTURE_CAPTURE, options.body);
        return { ok: true, json: async () => ({ ok: true, result: { message_id: 1 } }) };
      };
    `;
    const invoke = (mode, outcome = "pass", report) => execFileSync(process.execPath, [
      "--import=data:text/javascript," + encodeURIComponent(mocks), path.join(scripts, "telegram-antigravity-bridge.mjs"),
      mode, id, "3", ...(report ? [report] : []),
    ], { cwd: fixture, encoding: "utf8", stdio: "pipe", env: { ...process.env,
      TELEGRAM_BOT_TOKEN: "fixture", TELEGRAM_ALLOWED_CHAT_ID: "-111", FIXTURE_CAPTURE: capture,
      FIXTURE_STOP_PATH: path.join(stateDir, `${id}.stop.json`), CI_OUTCOME: outcome } });
    assert.throws(() => invoke("--repair-check"), (error) => error.status === 1);
    assert.match(invoke("--repair-round"), /1\/∞/);
    await mkdir(path.join(wt, "scripts"));
    await writeFile(path.join(wt, "scripts", "telegram-ci-repair.mjs"), "first fix\n");
    assert.throws(() => invoke("--repair-check", "fail"), (error) => error.status === 1);
    let saved = JSON.parse(await readFile(stateFile, "utf8"));
    assert.equal(saved.repairRound, 1);
    assert.equal(saved.verifiedSha, null);
    assert.deepEqual(saved.failedSteps, ["Local CI failed step compose: regression"]);
    assert.throws(() => invoke("--repair-check"), (error) => error.status === 1);
    assert.match(invoke("--repair-round"), /2\/∞/);
    await writeFile(path.join(wt, "scripts", "telegram-ci-repair.mjs"), "second fix\n");
    assert.match(invoke("--repair-check"), /Local CI PASS/);
    saved = JSON.parse(await readFile(stateFile, "utf8"));
    assert.equal(saved.verifiedSha, git("rev-parse", "HEAD"));
    assert.deepEqual(saved.verifiedJobs, ["changes", "compose"]);
    invoke("--repair-report", "pass", 'Kết luận: Đã sửa.\nREPAIR_RESULT {"status":"ready"}');
    saved = JSON.parse(await readFile(stateFile, "utf8"));
    assert.equal(saved.status, "ready");
    assert.equal(saved.repairRound, 2);
    assert.throws(() => invoke("--repair-report", "pass", "duplicate"), (error) => error.status === 1);

    // An old PASS cannot certify a changed candidate, even when the agent claims ready.
    await writeFile(stateFile, JSON.stringify({ ...saved, status: "running", version: 3 }));
    await writeFile(path.join(wt, "scripts", "telegram-ci-repair.mjs"), "unverified change\n");
    invoke("--repair-report", "pass", 'Kết luận: Xong.\nREPAIR_RESULT {"status":"ready"}');
    saved = JSON.parse(await readFile(stateFile, "utf8"));
    assert.equal(saved.status, "blocked");
    assert.doesNotMatch(JSON.parse(await readFile(capture, "utf8")).text, /REPAIR_RESULT/);

    await writeFile(stateFile, JSON.stringify({ ...saved, status: "running", version: 3 }));
    invoke("--repair-report", "pass", 'Kết luận: Hết lượt.\nREPAIR_RESULT {"status":"exhausted"}');
    assert.equal(JSON.parse(await readFile(stateFile, "utf8")).status, "blocked");

    // A claimed deploy cannot pass without the operator's explicit delivery authorization.
    await writeFile(stateFile, JSON.stringify({ ...saved, status: "running", version: 3, deliveryAuthorized: false }));
    invoke("--repair-report", "pass", `Kết luận: Xong.\nREPAIR_RESULT {"status":"deployed","sha":"${sha}","pr":1,"runId":"42"}`);
    assert.equal(JSON.parse(await readFile(stateFile, "utf8")).status, "blocked");

    // Stop remains effective while a check holds the lock; its PASS must not certify a candidate.
    await writeFile(stateFile, JSON.stringify({ ...saved, status: "running", version: 3,
      repairRound: 1, checkedRound: 0, verifiedSha: null, deliveryAuthorized: false }));
    assert.throws(() => invoke("--repair-state"), (error) => error.status === 1);
    assert.throws(() => invoke("--repair-check", "stop"), (error) => error.status === 1);
    assert.equal(JSON.parse(await readFile(stateFile, "utf8")).verifiedSha, null);
    assert.throws(() => invoke("--repair-round"), (error) => error.status === 1);
    assert.throws(() => invoke("--repair-report", "pass", 'REPAIR_RESULT {"status":"ready"}'), (error) => error.status === 1);
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test("formatRepairReportHtml renders mobile sections safely and tucks details into expandable quote", () => {
  const html = formatRepairReportHtml(
    { ...session, runner: "antigravity", workspace: "C:\\worktree\\wt" },
    "✅ <b>Đã sửa cục bộ</b>",
    [
      "Kết luận: Đã sửa xong lỗi <script>alert(1)</script>",
      "Nguyên nhân: Thiếu `job_status` trong workflow",
      "Thay đổi: Sửa `.github/workflows/deploy-prod.yml`",
      "Kiểm tra: `python3 scripts/ci-alerts.test.py` PASS",
      "Chi tiết:",
      "- Commit `abc123` đã sẵn sàng",
    ].join("\n"),
  );
  assert.match(html, /<b>Antigravity · Run #42 · lần 2<\/b>/);
  assert.match(html, /📌 <b>Kết luận<\/b>\nĐã sửa xong lỗi &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /🎯 <b>Nguyên nhân<\/b>\nThiếu <code>job_status<\/code> trong workflow/);
  assert.match(html, /<blockquote expandable><b>📂 Chi tiết &amp; Worktree<\/b>/);
  assert.match(html, /📁 Worktree: <code>C:\\worktree\\wt<\/code>/);
  assert.doesNotMatch(html, /<script>/);
});

test("push needs the exact verified commit, matching branch and a clean checkout", () => {
  const ready = { ...session, status: "ready", verifiedSha: sha };
  const state = { sha, branch: session.fixBranch, clean: true, ahead: true };
  assert.equal(canPublishRepair(ready, state), true);
  for (const changed of [{ sha: "b".repeat(40) }, { clean: false }, { ahead: false }, { branch: "master" }]) {
    assert.equal(canPublishRepair(ready, { ...state, ...changed }), false);
  }
  assert.equal(canPublishRepair({ ...ready, status: "paused" }, state), false);
  assert.equal(parseRepairAction(`repair:${id}:0:push`), null);
  assert.equal(parseRepairAction(`repair:${id}:1:deploy`), null);
  assert.deepEqual(parseRepairAction(`repair:${id}:3:push`), { id, version: 3, action: "push" });
});

test("Antigravity report sends follow-up buttons to the bound topic and rejects a repeated report", async () => {
  const fixture = await mkdtemp(path.join(tmpdir(), "vietsage-repair-report-"));
  const scripts = path.join(fixture, "scripts");
  const stateDir = path.join(fixture, "secrets", ".telegram-repairs");
  const stateFile = path.join(stateDir, `${id}.json`);
  const capture = path.join(fixture, "telegram.json");
  const git = (...args) => execFileSync("git", args, { cwd: fixture, stdio: "pipe" });
  try {
    await mkdir(scripts);
    await mkdir(stateDir, { recursive: true });
    for (const name of ["telegram-antigravity-bridge.mjs", "telegram-ci-repair.mjs", "telegram-repair-actions.mjs", "telegram-prod-incident.mjs"]) {
      await copyFile(new URL(name, import.meta.url), path.join(scripts, name));
    }
    git("init", "-b", session.fixBranch);
    await writeFile(path.join(fixture, "change.txt"), "base\n");
    git("add", "change.txt");
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "base");
    await writeFile(path.join(fixture, "change.txt"), "fix\n");
    const baseSha = git("rev-parse", "HEAD").toString().trim();
    await writeFile(stateFile, JSON.stringify({
      ...session, status: "running", runner: "antigravity", workspace: fixture, baseSha, threadId: 27,
    }));
    const fakeNetwork = `
      import { writeFileSync } from "node:fs";
      globalThis.fetch = async (url, options) => {
        if (!url.endsWith("/sendMessage")) throw new Error("unexpected network request");
        writeFileSync(process.env.FIXTURE_CAPTURE, options.body);
        return { ok: true, json: async () => ({ ok: true, result: { message_id: 1 } }) };
      };
    `;
    const send = () => execFileSync(process.execPath, [
      "--import=data:text/javascript," + encodeURIComponent(fakeNetwork),
      path.join(scripts, "telegram-antigravity-bridge.mjs"), "--repair-report", id, "3", "Finished <local>",
    ], {
      cwd: fixture, stdio: "pipe",
      env: { ...process.env, TELEGRAM_BOT_TOKEN: "fixture", TELEGRAM_ALLOWED_CHAT_ID: "-111", FIXTURE_CAPTURE: capture },
    });
    send();
    const payload = JSON.parse(await readFile(capture, "utf8"));
    assert.equal(payload.message_thread_id, 27);
    assert.match(payload.text, /Finished &lt;local&gt;/);
    assert.ok(payload.reply_markup.inline_keyboard.flat().some(({ callback_data }) => callback_data === `repair:${id}:4:prepare`));
    assert.throws(send, (error) => error.status === 1);
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test("clean worktree with no new commit resolves cleanly via --file report with run/status buttons", async () => {
  const fixture = await mkdtemp(path.join(tmpdir(), "vietsage-repair-resolved-"));
  const scripts = path.join(fixture, "scripts");
  const stateDir = path.join(fixture, "secrets", ".telegram-repairs");
  const stateFile = path.join(stateDir, `${id}.json`);
  const wt = path.join(fixture, "wt");
  const reportFile = path.join(fixture, "report.txt");
  const capture = path.join(fixture, "telegram.json");
  const git = (...args) => execFileSync("git", args, { cwd: wt, stdio: "pipe" });
  try {
    await mkdir(scripts);
    await mkdir(stateDir, { recursive: true });
    await mkdir(wt);
    for (const name of ["telegram-antigravity-bridge.mjs", "telegram-ci-repair.mjs", "telegram-repair-actions.mjs", "telegram-prod-incident.mjs"]) {
      await copyFile(new URL(name, import.meta.url), path.join(scripts, name));
    }
    git("init", "-b", session.fixBranch);
    await writeFile(path.join(wt, "change.txt"), "base\n");
    git("add", "change.txt");
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "base");
    const baseSha = git("rev-parse", "HEAD").toString().trim();
    await writeFile(stateFile, JSON.stringify({
      ...session, status: "running", runner: "antigravity", workspace: wt, baseSha, threadId: 27,
    }));
    await writeFile(reportFile, "Kết luận: Nhánh master đã có sẵn bản sửa.\nNguyên nhân: Lỗi cũ đã gộp.\n");
    const fakeNetwork = `
      import { writeFileSync } from "node:fs";
      globalThis.fetch = async (url, options) => {
        if (!url.endsWith("/sendMessage")) throw new Error("unexpected network request");
        writeFileSync(process.env.FIXTURE_CAPTURE, options.body);
        return { ok: true, json: async () => ({ ok: true, result: { message_id: 1 } }) };
      };
    `;
    execFileSync(process.execPath, [
      "--import=data:text/javascript," + encodeURIComponent(fakeNetwork),
      path.join(scripts, "telegram-antigravity-bridge.mjs"), "--repair-report", id, "3", "--file", reportFile,
    ], {
      cwd: fixture, stdio: "pipe",
      env: { ...process.env, TELEGRAM_BOT_TOKEN: "fixture", TELEGRAM_ALLOWED_CHAT_ID: "-111", FIXTURE_CAPTURE: capture },
    });
    const payload = JSON.parse(await readFile(capture, "utf8"));
    const callbacks = payload.reply_markup.inline_keyboard.flat().map((b) => b.callback_data).filter(Boolean);
    assert.ok(callbacks.includes("ops:runs"));
    assert.ok(callbacks.includes("ops:status"));
    assert.ok(!callbacks.some((c) => c.endsWith(":verify") || c.endsWith(":prepare")));
    assert.match(payload.text, /📌 <b>Kết luận<\/b>\nNhánh master đã có sẵn bản sửa\./);
    const saved = JSON.parse(await readFile(stateFile, "utf8"));
    assert.equal(saved.status, "resolved");
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test("committed local fix (clean & ahead) transitions to unverified with verify button", async () => {
  const fixture = await mkdtemp(path.join(tmpdir(), "vietsage-repair-committed-"));
  const scripts = path.join(fixture, "scripts");
  const stateDir = path.join(fixture, "secrets", ".telegram-repairs");
  const stateFile = path.join(stateDir, `${id}.json`);
  const wt = path.join(fixture, "wt");
  const capture = path.join(fixture, "telegram.json");
  const git = (...args) => execFileSync("git", args, { cwd: wt, stdio: "pipe" });
  try {
    await mkdir(scripts);
    await mkdir(stateDir, { recursive: true });
    await mkdir(wt);
    for (const name of ["telegram-antigravity-bridge.mjs", "telegram-ci-repair.mjs", "telegram-repair-actions.mjs", "telegram-prod-incident.mjs"]) {
      await copyFile(new URL(name, import.meta.url), path.join(scripts, name));
    }
    git("init", "-b", session.fixBranch);
    await writeFile(path.join(wt, "change.txt"), "base\n");
    git("add", "change.txt");
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "base");
    const baseSha = git("rev-parse", "HEAD").toString().trim();
    await writeFile(path.join(wt, "change.txt"), "fixed\n");
    git("add", "change.txt");
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "fix");
    await writeFile(stateFile, JSON.stringify({
      ...session, status: "running", runner: "codex", workspace: wt, baseSha, threadId: 27,
    }));
    const fakeNetwork = `
      import { writeFileSync } from "node:fs";
      globalThis.fetch = async (url, options) => {
        if (!url.endsWith("/sendMessage")) throw new Error("unexpected network request");
        writeFileSync(process.env.FIXTURE_CAPTURE, options.body);
        return { ok: true, json: async () => ({ ok: true, result: { message_id: 1 } }) };
      };
    `;
    execFileSync(process.execPath, [
      "--import=data:text/javascript," + encodeURIComponent(fakeNetwork),
      path.join(scripts, "telegram-antigravity-bridge.mjs"), "--repair-report", id, "3",
      "🔧 Trạng thái nhánh & worktree\nĐã commit cục bộ\n🧪 Kiểm tra thực tế\nNode test PASS",
    ], {
      cwd: fixture, stdio: "pipe",
      env: { ...process.env, TELEGRAM_BOT_TOKEN: "fixture", TELEGRAM_ALLOWED_CHAT_ID: "-111", FIXTURE_CAPTURE: capture },
    });
    const payload = JSON.parse(await readFile(capture, "utf8"));
    const actions = payload.reply_markup.inline_keyboard.flat()
      .map((b) => b.callback_data ? parseRepairAction(b.callback_data)?.action : null).filter(Boolean);
    assert.deepEqual(actions, ["continue", "verify", "pause", "diff"]);
    assert.match(payload.text, /🛠 <b>Thay đổi<\/b>\nĐã commit cục bộ/);
    assert.match(payload.text, /🧪 <b>Kiểm tra<\/b>\nNode test PASS/);
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});
