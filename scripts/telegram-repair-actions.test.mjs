import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { canPublishRepair, parseRepairAction, repairActions } from "./telegram-repair-actions.mjs";

const id = "9876543210abcdef";
const sha = "a".repeat(40);
const repo = "owner/project";
const session = { id, version: 3, runId: "42", attempt: 2, branch: "master", fixBranch: "fix/telegram-run-42" };
const actionsFor = (state) => repairActions({ ...session, ...state }, repo).inline_keyboard.flat()
  .flatMap((button) => button.callback_data ? [parseRepairAction(button.callback_data).action] : []);

test("actions reflect the current repair state", () => {
  assert.deepEqual(actionsFor({ status: "running" }), ["diff"]);
  assert.deepEqual(actionsFor({ status: "unverified", dirty: true }), ["continue", "prepare", "pause", "diff"]);
  assert.deepEqual(actionsFor({ status: "unverified", dirty: false }), ["continue", "verify", "pause", "diff"]);
  assert.deepEqual(actionsFor({ status: "paused" }), ["continue", "diff"]);
  assert.deepEqual(actionsFor({ status: "ready" }), ["review", "verify", "pause", "diff"]);
  const published = repairActions({ ...session, status: "published" }, repo);
  assert.equal(published.inline_keyboard[0][0].url, "https://github.com/owner/project/compare/master...fix%2Ftelegram-run-42?expand=1");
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
    for (const name of ["telegram-antigravity-bridge.mjs", "telegram-ci-repair.mjs", "telegram-repair-actions.mjs"]) {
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
