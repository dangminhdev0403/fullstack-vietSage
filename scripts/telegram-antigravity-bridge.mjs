#!/usr/bin/env node
/**
 * Telegram <-> Antigravity Local Fix Bridge
 *
 * Polls Telegram `callback_query` updates (no public webhook/port needed).
 * When an authorized user clicks "🔧 Fix bằng Antigravity" on a failed CI/CD alert,
 * this bridge calls the local Antigravity ConversationService API to spawn a new
 * conversation in the current workspace to investigate, fix locally, verify, and
 * report the result back to Telegram (without auto-pushing).
 *
 * Also supports one-shot notification mode:
 *   node scripts/telegram-antigravity-bridge.mjs --notify "<b>Message HTML</b>"
 *   node scripts/telegram-antigravity-bridge.mjs --test-button
 *
 * Configuration is loaded from environment variables and/or `secrets/telegram-bridge.env`
 * (gitignored).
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
const STATE_FILE = path.join(os.tmpdir(), "vietsage-telegram-bridge.json");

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
const LS_ADDRESS = (process.env.ANTIGRAVITY_LS_ADDRESS || "").trim();
const CSRF_TOKEN = (process.env.ANTIGRAVITY_CSRF_TOKEN || "").trim();
const PROJECT_ID = (process.env.ANTIGRAVITY_PROJECT_ID || "").trim();
const MODEL_TIER = (process.env.ANTIGRAVITY_MODEL || "pro").trim();

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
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

async function createAntigravityConversation({ runId, kind, requestedBy }) {
  if (!LS_ADDRESS || !CSRF_TOKEN) {
    throw new Error(
      "Missing ANTIGRAVITY_LS_ADDRESS or ANTIGRAVITY_CSRF_TOKEN. Start this bridge from Antigravity."
    );
  }

  const isTest = runId === "test";
  const workflowLabel =
    kind === "ci" ? "CI Gate" : kind === "deploy" ? "Deploy Production" : "CI/CD";

  const promptText = isTest
    ? `CODE MODE. Telegram fix bridge test (${requestedBy}). Reply in Vietnamese and run: node scripts/telegram-antigravity-bridge.mjs --notify "✅ <b>Antigravity nhận lệnh test OK!</b>" (no code edits).`
    : [
        `CODE MODE. Fix failed GitHub Actions run #${runId} (${workflowLabel}) in ${GITHUB_REPO}.`,
        `1. Inspect: gh run view ${runId} -R ${GITHUB_REPO} --log-failed`,
        `2. Fix root cause locally and run scoped verification.`,
        `3. Do NOT git push or deploy.`,
        `4. Reply in Vietnamese and notify Telegram: node scripts/telegram-antigravity-bridge.mjs --notify "<short Vietnamese HTML summary: root cause, files changed, verify result>"`,
      ].join("\n");

  const body = {
    title: isTest
      ? "Telegram Fix Bridge — Self Test"
      : `Fix ${workflowLabel} Run #${runId}`,
    model: MODEL_TIER,
    tags: ["telegram-fix", "ci-cd"],
    prompt: [{ text: promptText }],
  };
  if (PROJECT_ID) {
    body.projectId = PROJECT_ID;
  }

  const res = await fetch(
    `http://${LS_ADDRESS}/product.v1.ConversationService/CreateConversation`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Connect-Protocol-Version": "1",
        "x-antigravity-csrf-token": CSRF_TOKEN,
      },
      body: JSON.stringify(body),
    }
  );

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`ConversationService error (${res.status}): ${text}`);
  }
  return JSON.parse(text);
}

// CLI one-shot modes
const args = process.argv.slice(2);

function isPidAlive(pid) {
  if (!pid || typeof pid !== "number") return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

if (args[0] === "--ensure-running") {
  // Hook-safe mode for Antigravity SessionStart: never fail the session, always print valid JSON.
  try {
    if (!BOT_TOKEN || !ALLOWED_CHAT_ID || !LS_ADDRESS || !CSRF_TOKEN) {
      process.stdout.write("{}\n");
      process.exit(0);
    }

    let state = null;
    if (fs.existsSync(STATE_FILE)) {
      try {
        state = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
      } catch {
        state = null;
      }
    }

    if (
      state &&
      state.lsAddress === LS_ADDRESS &&
      isPidAlive(Number(state.pid))
    ) {
      process.stdout.write("{}\n");
      process.exit(0);
    }

    // Stop stale bridge bound to an older Antigravity session
    if (state && isPidAlive(Number(state.pid))) {
      try {
        process.kill(Number(state.pid));
      } catch {
        // ignore
      }
    }

    const child = spawn(process.execPath, [SCRIPT_PATH], {
      cwd: ROOT_DIR,
      env: process.env,
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    child.unref();

    fs.writeFileSync(
      STATE_FILE,
      JSON.stringify({
        pid: child.pid,
        lsAddress: LS_ADDRESS,
        startedAt: new Date().toISOString(),
      }),
      "utf8"
    );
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
      "• Bridge trên máy local đã online.\n" +
      "• Bạn bấm thử nút bên dưới để kiểm tra lệnh bắn về Antigravity nhé!",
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

// Daemon polling mode
if (!BOT_TOKEN || !ALLOWED_CHAT_ID) {
  console.error(
    "[ERROR] Missing TELEGRAM_BOT_TOKEN or TELEGRAM_ALLOWED_CHAT_ID in env or secrets/telegram-bridge.env"
  );
  process.exit(1);
}
if (!LS_ADDRESS || !CSRF_TOKEN) {
  console.error(
    "[ERROR] Missing ANTIGRAVITY_LS_ADDRESS or ANTIGRAVITY_CSRF_TOKEN. Run this bridge from inside Antigravity."
  );
  process.exit(1);
}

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

  // Authorization check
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

  // Deduplicate rapid double-clicks (except test button which uses 15s window)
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
    text: "🤖 Đã nhận lệnh! Đang gọi Antigravity...",
    show_alert: false,
  });

  try {
    const created = await createAntigravityConversation({
      runId,
      kind,
      requestedBy: userName,
    });
    const convId = created?.conversation?.id || "unknown";
    console.log(
      `[BRIDGE] Triggered Antigravity conversation=${convId} for run=${runId} (${kind}) by ${userName}`
    );

    const runUrl =
      runId === "test"
        ? null
        : `https://github.com/${GITHUB_REPO}/actions/runs/${runId}`;

    await sendTelegramHtml(
      `🤖 <b>Antigravity đã tiếp nhận lệnh sửa lỗi!</b>\n` +
        `• Run: <code>#${escapeHtml(runId)}</code> (${escapeHtml(kind)})\n` +
        `• Người bấm: <code>${escapeHtml(userName)}</code>\n` +
        `• Hội thoại Antigravity: <code>${escapeHtml(convId)}</code>\n` +
        (runUrl
          ? `• Logs: <a href="${escapeHtml(runUrl)}">GitHub Actions #${escapeHtml(runId)}</a>\n`
          : "") +
        `• Chế độ: Sửa local + verify, chờ bạn duyệt trước khi push.`
    );
  } catch (err) {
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
    `[BRIDGE] Starting Telegram -> Antigravity bridge (chat=${ALLOWED_CHAT_ID}, repo=${GITHUB_REPO}, project=${PROJECT_ID || "default"})`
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
