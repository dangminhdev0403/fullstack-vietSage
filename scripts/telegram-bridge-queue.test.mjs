import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

test("local hooks config binds both SessionStart and PreInvocation when present", async () => {
  const hooksPath = path.join(REPO_ROOT, ".agents", "hooks.json");
  if (!existsSync(hooksPath)) return;
  const hooks = JSON.parse(await readFile(hooksPath, "utf8"));
  const bridgeHook = hooks["telegram-fix-bridge"];
  assert.ok(bridgeHook, "missing telegram-fix-bridge hook");
  assert.equal(bridgeHook.SessionStart?.[0]?.command, "node ../scripts/telegram-antigravity-bridge.mjs --ensure-running");
  assert.equal(bridgeHook.PreInvocation?.[0]?.command, "node ../scripts/telegram-antigravity-bridge.mjs --ensure-running");
});

test("--ensure-running syncs live session, drains queued repair, and keeps hook stdout strictly valid JSON", async () => {
  const fixture = await mkdtemp(path.join(tmpdir(), "vietsage-bridge-hook-"));
  const scripts = path.join(fixture, "scripts");
  const secrets = path.join(fixture, "secrets");
  const fakeWorktree = path.join(fixture, "worktree");
  const pidFile = path.join(fixture, "bridge.pid.json");
  const logFile = path.join(fixture, "bridge.log");
  const capturePath = path.join(fixture, "calls.json");

  try {
    await mkdir(scripts, { recursive: true });
    await mkdir(secrets, { recursive: true });
    await mkdir(fakeWorktree, { recursive: true });
    for (const name of ["telegram-antigravity-bridge.mjs", "telegram-ci-repair.mjs", "telegram-repair-actions.mjs", "telegram-prod-incident.mjs"]) {
      await copyFile(new URL(name, import.meta.url), path.join(scripts, name));
    }

    await writeFile(
      path.join(secrets, ".antigravity-session.json"),
      JSON.stringify({ lsAddress: "localhost:1", csrfToken: "stale", projectId: "", updatedAt: "2020-01-01T00:00:00.000Z" }),
    );
    await writeFile(
      path.join(secrets, ".pending-fix-queue.json"),
      JSON.stringify([
        {
          id: "0123456789abcdef",
          version: 1,
          runId: "999",
          kind: "deploy",
          sha: "a".repeat(40),
          branch: "master",
          attempt: 1,
          event: "workflow_run",
          workspace: fakeWorktree,
          requestedBy: "@tester",
          threadId: 55,
          createdAt: "2026-12-07T07:00:00.000Z",
        },
      ]),
    );
    await writeFile(pidFile, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));

    const fakeFetch = `
      import { writeFileSync } from "node:fs";
      const calls = [];
      globalThis.fetch = async (url, options) => {
        calls.push({ url: String(url), headers: options?.headers || {}, body: JSON.parse(options?.body || "{}") });
        writeFileSync(process.env.FIXTURE_CAPTURE, JSON.stringify(calls));
        if (String(url).includes("/CreateConversation")) {
          return { ok: true, text: async () => JSON.stringify({ conversation: { id: "conv-123" } }) };
        }
        if (String(url).endsWith("/sendMessage")) {
          return { ok: true, json: async () => ({ ok: true, result: { message_id: 2 } }) };
        }
        throw new Error("unexpected url: " + url);
      };
    `;

    const stdout = execFileSync(
      process.execPath,
      [
        "--import=data:text/javascript," + encodeURIComponent(fakeFetch),
        path.join(scripts, "telegram-antigravity-bridge.mjs"),
        "--ensure-running",
      ],
      {
        cwd: fixture,
        encoding: "utf8",
        env: {
          ...process.env,
          TELEGRAM_BOT_TOKEN: "fixture-token",
          TELEGRAM_ALLOWED_CHAT_ID: "-100",
          TELEGRAM_BRIDGE_PID_FILE: pidFile,
          TELEGRAM_BRIDGE_LOG_FILE: logFile,
          ANTIGRAVITY_LS_ADDRESS: "localhost:64387",
          ANTIGRAVITY_CSRF_TOKEN: "fresh-csrf",
          ANTIGRAVITY_PROJECT_ID: "proj-1",
          FIXTURE_CAPTURE: capturePath,
        },
      },
    );

    assert.equal(stdout.trim(), "{}");
    assert.deepEqual(JSON.parse(stdout), {});
    assert.equal(existsSync(path.join(secrets, ".pending-fix-queue.json")), false);

    const session = JSON.parse(await readFile(path.join(secrets, ".antigravity-session.json"), "utf8"));
    assert.equal(session.lsAddress, "localhost:64387");
    assert.equal(session.csrfToken, "fresh-csrf");
    assert.equal(session.projectId, "proj-1");

    const calls = JSON.parse(await readFile(capturePath, "utf8"));
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, "http://localhost:64387/product.v1.ConversationService/CreateConversation");
    assert.equal(calls[0].headers["x-antigravity-csrf-token"], "fresh-csrf");
    assert.equal(calls[1].body.message_thread_id, 55);
    assert.match(calls[1].body.text, /Run #999/);
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});
