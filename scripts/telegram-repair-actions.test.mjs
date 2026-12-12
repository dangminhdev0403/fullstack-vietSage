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
