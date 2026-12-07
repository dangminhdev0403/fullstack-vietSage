#!/usr/bin/env node
/**
 * Telegram <-> Antigravity Local Fix Bridge (with Auto-Launch)
 *
 * - Runs lightweight Telegram Long Polling (`callback_query` only, ~25MB RAM, a few KB/min).
 * - Can be started at Windows Logon (Task Scheduler) AND synced automatically by
 *   Antigravity's `SessionStart` hook (`--ensure-running`).
 * - When an authorized user clicks "🔧 Fix bằng Antigravity":
 *     * If Antigravity is already open -> immediately creates a CODE MODE conversation.
 *     * If Antigravity is closed -> auto-launches Antigravity.exe for this workspace,
 *       queues the fix request, and dispatches it as soon as Antigravity is ready.
 *
 * One-shot CLI modes:
 *   node scripts/telegram-antigravity-bridge.mjs --ensure-running
 *   node scripts/telegram-antigravity-bridge.mjs --notify "<b>HTML</b>"
 *   node scripts/telegram-antigravity-bridge.mjs --test-button
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const ROOT_DIR = path.resolve(path.dirname(SCRIPT_PATH), "..");
const DEFAULT_ENV_FILE = path.join(ROOT_DIR, "secrets", "telegram-bridge.env");
const SESSION_FILE = path.join(ROOT_DIR, "secrets", ".antigravity-session.json");
const QUEUE_FILE = path.join(ROOT_DIR, "secrets", ".pending-fix-queue.json");
const PID_FILE = path.join(os.tmpdir(), "vietsage-telegram-bridge.pid.json");

function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const raw = fs.readFileSync(filePath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadDotEnv(process.env.TELEGRAM_BRIDGE_ENV_FILE || DEFAULT_ENV_FILE);

const BOT_TOKEN = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
const ALLOWED_CHAT_ID = (process.env.TELEGRAM_ALLOWED_CHAT_ID || "").trim();
const ALLOWED_USER_IDS = new Set(
  (process.env.TELEGRAM_ALLOWED_USER_IDS || "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean)
);
const GITHUB_REPO = (
  process.env.GITHUB_REPO || "dangminhdev0403/fullstack-vietSage"
).trim();
const MODEL_TIER = (process.env.ANTIGRAVITY_MODEL || "pro").trim();
const ANTIGRAVITY_EXE = (
  process.env.ANTIGRAVITY_EXE ||
  path.join(
    os.homedir(),
    "AppData",
    "Local",
    "Programs",
    "antigravity",
    "Antigravity.exe"
  )
).trim();

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function writeJsonSafe(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(obj, null, 2), "utf8");
}

function isPidAlive(pid) {
  if (!pid || typeof pid !== "number") return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function saveLiveSessionFromEnv() {
  const lsAddress = (process.env.ANTIGRAVITY_LS_ADDRESS || "").trim();
  const csrfToken = (process.env.ANTIGRAVITY_CSRF_TOKEN || "").trim();
  const projectId = (process.env.ANTIGRAVITY_PROJECT_ID || "").trim();
  if (!lsAddress || !csrfToken) return null;

  const session = {
    lsAddress,
    csrfToken,
    projectId,
    updatedAt: new Date().toISOString(),
  };
  writeJsonSafe(SESSION_FILE, session);
  return session;
}

function getCurrentSession() {
  const fromEnv = saveLiveSessionFromEnv();
  if (fromEnv) return fromEnv;
  return readJsonSafe(SESSION_FILE);
}

async function telegramApi(method, payload = {}) {
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(
      `Telegram API ${method} failed: ${res.status} ${JSON.stringify(data)}`
    );
  }
  return data.result;
}

async function sendTelegramHtml(text, extra = {}) {
  const payload = {
    chat_id: ALLOWED_CHAT_ID,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...extra,
  };
  if (process.env.TELEGRAM_THREAD_ID) {
    payload.message_thread_id = Number(process.env.TELEGRAM_THREAD_ID);
  }
  return telegramApi("sendMessage", payload);
}

function buildFixPrompt({ runId, kind, requestedBy }) {
  const isTest = runId === "test";
  const workflowLabel =
    kind === "ci" ? "CI Gate" : kind === "deploy" ? "Deploy Production" : "CI/CD";

  return {
    title: isTest
      ? "Telegram Fix Bridge — Self Test"
      : `Fix ${workflowLabel} Run #${runId}`,
    promptText: isTest
      ? `CODE MODE. Telegram fix bridge test (${requestedBy}). Reply in Vietnamese and run: node scripts/telegram-antigravity-bridge.mjs --notify "✅ <b>Antigravity nhận lệnh test OK!</b>" (no code edits).`
      : [
          `CODE MODE. Fix failed GitHub Actions run #${runId} (${workflowLabel}) in ${GITHUB_REPO}.`,
          `1. Inspect: gh run view ${runId} -R ${GITHUB_REPO} --log-failed`,
          `2. Fix root cause locally and run scoped verification.`,
          `3. Do NOT git push or deploy.`,
          `4. Reply in Vietnamese and notify Telegram: node scripts/telegram-antigravity-bridge.mjs --notify "<short Vietnamese HTML summary: root cause, files changed, verify result>"`,
        ].join("\n"),
  };
}

async function createAntigravityConversation({ runId, kind, requestedBy }, session) {
  if (!session?.lsAddress || !session?.csrfToken) {
    const err = new Error("ANTIGRAVITY_OFFLINE");
    err.code = "ANTIGRAVITY_OFFLINE";
    throw err;
  }

  const { title, promptText } = buildFixPrompt({ runId, kind, requestedBy });
  const body = {
    title,
    model: MODEL_TIER,
    tags: ["telegram-fix", "ci-cd"],
    prompt: [{ text: promptText }],
  };
  if (session.projectId) {
    body.projectId = session.projectId;
  }

  let res;
  try {
    res = await fetch(
      `http://${session.lsAddress}/product.v1.ConversationService/CreateConversation`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Connect-Protocol-Version": "1",
          "x-antigravity-csrf-token": session.csrfToken,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
      }
    );
  } catch (networkErr) {
    const err = new Error(`ANTIGRAVITY_UNREACHABLE: ${networkErr.message}`);
    err.code = "ANTIGRAVITY_OFFLINE";
    throw err;
  }

  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`ConversationService error (${res.status}): ${text}`);
    if (res.status === 401 || res.status === 403) {
      err.code = "ANTIGRAVITY_OFFLINE";
    }
    throw err;
  }
  return JSON.parse(text);
}

function enqueuePendingFix(item) {
  const queue = readJsonSafe(QUEUE_FILE) || [];
  if (!queue.some((q) => q.runId === item.runId && q.kind === item.kind)) {
    queue.push({ ...item, createdAt: new Date().toISOString() });
    writeJsonSafe(QUEUE_FILE, queue);
  }
}

async function drainPendingQueue(session) {
  const queue = readJsonSafe(QUEUE_FILE);
  if (!Array.isArray(queue) || queue.length === 0) return;
  if (!session?.lsAddress || !session?.csrfToken) return;

  const remaining = [];
  for (const item of queue) {
    try {
      const created = await createAntigravityConversation(item, session);
      const convId = created?.conversation?.id || "unknown";
      console.log(
        `[BRIDGE] Drained queued fix run=${item.runId} -> conversation=${convId}`
      );
      if (BOT_TOKEN && ALLOWED_CHAT_ID) {
        await sendTelegramHtml(
          `🤖 <b>Antigravity đã mở xong và tiếp nhận Run #${escapeHtml(item.runId)}!</b>\n` +
            `• Hội thoại: <code>${escapeHtml(convId)}</code>\n` +
            `• Chế độ: CODE MODE (sửa local + verify, chờ duyệt trước khi push).`
        ).catch(() => {});
      }
    } catch (err) {
      console.error("[BRIDGE] Failed draining queued fix:", err.message);
      remaining.push(item);
    }
  }

  if (remaining.length === 0) {
    try {
      fs.unlinkSync(QUEUE_FILE);
    } catch {
      // ignore
    }
  } else {
    writeJsonSafe(QUEUE_FILE, remaining);
  }
}

function launchAntigravityApp() {
  if (!fs.existsSync(ANTIGRAVITY_EXE)) {
    throw new Error(`Antigravity.exe not found at ${ANTIGRAVITY_EXE}`);
  }
  const child = spawn(ANTIGRAVITY_EXE, [ROOT_DIR], {
    cwd: ROOT_DIR,
    detached: true,
    stdio: "ignore",
  });
  child.unref();
  return child.pid;
}

// CLI one-shot modes
const args = process.argv.slice(2);

if (args[0] === "--ensure-running") {
  // Hook-safe mode for Antigravity SessionStart: always outputs valid JSON and exits 0.
  try {
    const session = saveLiveSessionFromEnv();

    if (BOT_TOKEN && ALLOWED_CHAT_ID) {
      const pidState = readJsonSafe(PID_FILE);
      if (!pidState || !isPidAlive(Number(pidState.pid))) {
        const child = spawn(process.execPath, [SCRIPT_PATH], {
          cwd: ROOT_DIR,
          env: process.env,
          detached: true,
          stdio: "ignore",
          windowsHide: true,
        });
        child.unref();
        writeJsonSafe(PID_FILE, {
          pid: child.pid,
          startedAt: new Date().toISOString(),
        });
      }

      if (session) {
        await drainPendingQueue(session);
      }
    }
  } catch {
    // Keep SessionStart hook non-blocking
  }
  process.stdout.write("{}\n");
  process.exit(0);
}

if (args[0] === "--notify") {
  if (!BOT_TOKEN || !ALLOWED_CHAT_ID) {
    console.error("[ERROR] Missing TELEGRAM_BOT_TOKEN or TELEGRAM_ALLOWED_CHAT_ID");
    process.exit(1);
  }
  const msg = args.slice(1).join(" ").replace(/\\n/g, "\n");
  if (!msg) {
    console.error("Usage: node scripts/telegram-antigravity-bridge.mjs --notify '<HTML text>'");
    process.exit(2);
  }
  await sendTelegramHtml(msg);
  console.log("[TELEGRAM] Notification sent.");
  process.exit(0);
}

if (args[0] === "--test-button") {
  if (!BOT_TOKEN || !ALLOWED_CHAT_ID) {
    console.error("[ERROR] Missing TELEGRAM_BOT_TOKEN or TELEGRAM_ALLOWED_CHAT_ID");
    process.exit(1);
  }
  await sendTelegramHtml(
    "🧪 <b>VietSage CI/CD — Test nút Fix từ Telegram về Antigravity</b>\n" +
      "• Bridge đã sẵn sàng (hỗ trợ tự mở Antigravity.exe nếu chưa bật).\n" +
      "• Bấm thử nút bên dưới để kiểm tra nhé!",
    {
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: "🔧 Fix bằng Antigravity (Test)",
              callback_data: "fix_run:test:test",
            },
          ],
        ],
      },
    }
  );
  console.log("[TELEGRAM] Test button sent.");
  process.exit(0);
}

// Daemon polling mode (works both from Windows Logon Task Scheduler and SessionStart)
if (!BOT_TOKEN || !ALLOWED_CHAT_ID) {
  console.error(
    "[ERROR] Missing TELEGRAM_BOT_TOKEN or TELEGRAM_ALLOWED_CHAT_ID in env or secrets/telegram-bridge.env"
  );
  process.exit(1);
}

// Prevent duplicate bridge daemons
const existingPid = readJsonSafe(PID_FILE);
if (
  existingPid &&
  Number(existingPid.pid) !== process.pid &&
  isPidAlive(Number(existingPid.pid))
) {
  console.log(
    `[BRIDGE] Another bridge instance is already running (PID=${existingPid.pid}); exiting.`
  );
  process.exit(0);
}
writeJsonSafe(PID_FILE, {
  pid: process.pid,
  startedAt: new Date().toISOString(),
});

// Save env session if launched from inside Antigravity
saveLiveSessionFromEnv();

const recentTriggers = new Map();
const DEDUPE_MS = 10 * 60 * 1000;

async function handleCallbackQuery(cq) {
  const data = String(cq.data || "");
  const match = data.match(/^fix_run:(\d+|test)(?::([a-zA-Z0-9_-]+))?$/);
  if (!match) return;

  const [, runId, kind = "deploy"] = match;
  const chatId = String(cq.message?.chat?.id ?? "");
  const userId = String(cq.from?.id ?? "");
  const userName =
    cq.from?.username
      ? `@${cq.from.username}`
      : [cq.from?.first_name, cq.from?.last_name].filter(Boolean).join(" ") ||
        userId;

  if (chatId !== ALLOWED_CHAT_ID) {
    await telegramApi("answerCallbackQuery", {
      callback_query_id: cq.id,
      text: "⛔ Chat này không được cấp quyền gọi Antigravity.",
      show_alert: true,
    });
    return;
  }
  if (ALLOWED_USER_IDS.size > 0 && !ALLOWED_USER_IDS.has(userId)) {
    await telegramApi("answerCallbackQuery", {
      callback_query_id: cq.id,
      text: "⛔ Tài khoản của bạn chưa nằm trong danh sách cho phép.",
      show_alert: true,
    });
    return;
  }

  const dedupeKey = `${kind}:${runId}`;
  const now = Date.now();
  const prevTs = recentTriggers.get(dedupeKey);
  const windowMs = runId === "test" ? 15_000 : DEDUPE_MS;
  if (prevTs && now - prevTs < windowMs) {
    await telegramApi("answerCallbackQuery", {
      callback_query_id: cq.id,
      text: "⏳ Lệnh sửa cho run này đang được Antigravity xử lý rồi.",
      show_alert: false,
    });
    return;
  }
  recentTriggers.set(dedupeKey, now);

  await telegramApi("answerCallbackQuery", {
    callback_query_id: cq.id,
    text: "🤖 Đã nhận lệnh! Đang kết nối Antigravity...",
    show_alert: false,
  });

  const item = { runId, kind, requestedBy: userName };
  const runUrl =
    runId === "test"
      ? null
      : `https://github.com/${GITHUB_REPO}/actions/runs/${runId}`;

  try {
    const session = getCurrentSession();
    const created = await createAntigravityConversation(item, session);
    const convId = created?.conversation?.id || "unknown";
    console.log(
      `[BRIDGE] Triggered Antigravity conversation=${convId} for run=${runId} (${kind}) by ${userName}`
    );

    await sendTelegramHtml(
      `🤖 <b>Antigravity đã tiếp nhận lệnh sửa lỗi!</b>\n` +
        `• Run: <code>#${escapeHtml(runId)}</code> (${escapeHtml(kind)})\n` +
        `• Người bấm: <code>${escapeHtml(userName)}</code>\n` +
        `• Hội thoại: <code>${escapeHtml(convId)}</code>\n` +
        (runUrl
          ? `• Logs: <a href="${escapeHtml(runUrl)}">GitHub Actions #${escapeHtml(runId)}</a>\n`
          : "") +
        `• Chế độ: CODE MODE (sửa local + verify, chờ duyệt trước khi push).`
    );
  } catch (err) {
    if (err.code === "ANTIGRAVITY_OFFLINE") {
      try {
        enqueuePendingFix(item);
        const launchedPid = launchAntigravityApp();
        console.log(
          `[BRIDGE] Antigravity offline; auto-launched Antigravity.exe (PID=${launchedPid}) and queued run=${runId}`
        );
        await sendTelegramHtml(
          `🚀 <b>Antigravity đang tắt — đã tự bật Antigravity.exe!</b>\n` +
            `• Run: <code>#${escapeHtml(runId)}</code> (${escapeHtml(kind)})\n` +
            `• Lệnh sửa đã xếp hàng và sẽ tự chạy ngay khi IDE mở xong.`
        );

        // Background retry poll for up to 60s in case SessionStart refreshes session file
        setTimeout(async () => {
          for (let i = 0; i < 20; i++) {
            await new Promise((r) => setTimeout(r, 3000));
            const fresh = readJsonSafe(SESSION_FILE);
            if (fresh) {
              await drainPendingQueue(fresh);
              if (!fs.existsSync(QUEUE_FILE)) break;
            }
          }
        }, 3000);
        return;
      } catch (launchErr) {
        recentTriggers.delete(dedupeKey);
        console.error("[BRIDGE] Failed to auto-launch Antigravity:", launchErr);
        await sendTelegramHtml(
          `❌ <b>Không thể tự mở Antigravity.exe</b>\n` +
            `• Run: <code>#${escapeHtml(runId)}</code>\n` +
            `• Lỗi: <code>${escapeHtml(launchErr.message || String(launchErr))}</code>`
        );
        return;
      }
    }

    recentTriggers.delete(dedupeKey);
    console.error("[BRIDGE] Failed to create Antigravity conversation:", err);
    await sendTelegramHtml(
      `❌ <b>Không gọi được Antigravity trên máy local</b>\n` +
        `• Run: <code>#${escapeHtml(runId)}</code>\n` +
        `• Lỗi: <code>${escapeHtml(err.message || String(err))}</code>`
    );
  }
}

async function runBridge() {
  console.log(
    `[BRIDGE] Running Telegram -> Antigravity bridge (PID=${process.pid}, chat=${ALLOWED_CHAT_ID}, repo=${GITHUB_REPO})`
  );

  // Drain stale updates on startup so old clicks are not replayed
  let offset = 0;
  try {
    const initial = await telegramApi("getUpdates", {
      offset: -1,
      timeout: 0,
      allowed_updates: ["callback_query"],
    });
    if (Array.isArray(initial) && initial.length > 0) {
      offset = initial[initial.length - 1].update_id + 1;
    }
  } catch (err) {
    console.warn("[BRIDGE] Initial drain warning:", err.message);
  }

  console.log(`[BRIDGE] Listening for callback_query updates (offset=${offset})...`);

  while (true) {
    try {
      const updates = await telegramApi("getUpdates", {
        offset,
        timeout: 30,
        allowed_updates: ["callback_query"],
      });

      for (const upd of updates) {
        offset = upd.update_id + 1;
        if (upd.callback_query) {
          await handleCallbackQuery(upd.callback_query);
        }
      }
    } catch (err) {
      console.error("[BRIDGE] Poll error:", err.message || err);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

runBridge();
