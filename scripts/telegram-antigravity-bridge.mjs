#!/usr/bin/env node
/**
 * Telegram <-> Antigravity Local Ops & Fix Bridge (with Auto-Launch & Slash Menu)
 *
 * Fast direct ops (no AI tokens, 2-4s via local SSH / gh CLI):
 *   /menu    - Interactive quick-action keyboard
 *   /health  - VPS containers, readiness checks, RAM & Disk
 *   /logs    - Recent container logs (auth | frontend | nginx | open-mrz)
 *   /runs    - Last 5 GitHub Actions runs (with Fix button on failures)
 *   /status  - VPS commit vs origin/master + Antigravity bridge status
 *
 * Deep AI commands (Antigravity CODE MODE, auto-launches Antigravity.exe if closed):
 *   /audit   - Mode Siêu Rà Soát (deep read-only audit of VPS + logs + CI/CD)
 *   /fix     - Fix latest failed GitHub Actions run (or `/fix <run_id>`)
 *
 * One-shot CLI modes:
 *   node scripts/telegram-antigravity-bridge.mjs --ensure-running
 *   node scripts/telegram-antigravity-bridge.mjs --notify "<b>HTML</b>"
 *   node scripts/telegram-antigravity-bridge.mjs --send-menu
 *   node scripts/telegram-antigravity-bridge.mjs --test-button
 */

import { execFile, spawn } from "node:child_process";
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
const CHAT_HISTORY_FILE = path.join(ROOT_DIR, "secrets", ".telegram-chat-history.json");
const PID_FILE = path.join(os.tmpdir(), "vietsage-telegram-bridge.pid.json");
const LOG_FILE = path.join(os.tmpdir(), "vietsage-telegram-bridge.log");
const WINDOWS_TASK_NAME = "VietSageTelegramAntigravityBridge";

function logLine(level, msg) {
  const line = `[${new Date().toISOString()}] [${level}] ${msg}`;
  try {
    fs.appendFileSync(LOG_FILE, `${line}\n`, "utf8");
  } catch {
    // ignore
  }
  if (level === "ERROR") console.error(line);
  else console.log(line);
}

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
const VPS_SSH_ALIAS = (process.env.VPS_SSH_ALIAS || "vietsage").trim();
const VPS_APP_DIR = (
  process.env.VPS_APP_DIR || "/var/www/fullstack-vietSage"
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

const BOT_COMMANDS = [
  { command: "ask", description: "Chat trực tiếp với Antigravity (/ask <yêu cầu>)" },
  { command: "new", description: "Bắt đầu phiên chat mới (xóa ngữ cảnh cũ)" },
  { command: "menu", description: "Bảng điều khiển nhanh (nút bấm 1 chạm)" },
  { command: "health", description: "Kiểm tra sức khỏe VPS, Docker, RAM & Disk" },
  { command: "logs", description: "Xem log gần đây (auth / frontend / nginx / mrz)" },
  { command: "runs", description: "Xem 5 lần chạy CI & Deploy gần nhất" },
  { command: "status", description: "Xem commit VPS vs GitHub & trạng thái Bridge" },
  { command: "audit", description: "Mode Siêu Rà Soát (Antigravity kiểm tra tổng thể)" },
  { command: "fix", description: "Gọi Antigravity sửa run lỗi gần nhất (/fix [id])" },
];

const QUICK_MENU_KEYBOARD = {
  inline_keyboard: [
    [
      { text: "🩺 Health Check VPS", callback_data: "ops:health" },
      { text: "📊 Trạng thái & Commit", callback_data: "ops:status" },
    ],
    [
      { text: "📜 Log Auth", callback_data: "ops:logs:auth-service" },
      { text: "📜 Log Frontend", callback_data: "ops:logs:frontend" },
      { text: "📜 Log Nginx", callback_data: "ops:logs:nginx" },
    ],
    [
      { text: "🔁 CI / Deploy gần đây", callback_data: "ops:runs" },
      { text: "🔧 Fix run lỗi gần nhất", callback_data: "ops:fix_latest" },
    ],
    [{ text: "🔎 Mode Siêu Rà Soát (Antigravity)", callback_data: "ops:audit" }],
  ],
};

const POST_FIX_KEYBOARD = {
  inline_keyboard: [
    [
      { text: "🔍 Xem file đã sửa", callback_data: "post_fix:diff" },
      { text: "🚀 Duyệt & Push master", callback_data: "post_fix:push_ask" },
    ],
    [
      { text: "🧪 Kiểm tra lại", callback_data: "post_fix:verify" },
      { text: "↩️ Hoàn tác sửa", callback_data: "post_fix:revert_ask" },
    ],
    [
      {
        text: "✏️ Nhập yêu cầu khác (Type another)",
        callback_data: "post_fix:custom",
      },
    ],
  ],
};

const CHAT_FOOTER_KEYBOARD = {
  inline_keyboard: [
    [
      {
        text: "✏️ Trả lời tiếp (Type another)",
        callback_data: "post_fix:custom",
      },
      { text: "🎛 Menu", callback_data: "ops:menu" },
    ],
  ],
};

async function reactEyes(chatId, messageId) {
  if (!chatId || !messageId) return;
  try {
    await telegramApi("setMessageReaction", {
      chat_id: chatId,
      message_id: messageId,
      reaction: [{ type: "emoji", emoji: "👀" }],
    });
  } catch {
    // Ignore if reactions are disabled in chat
  }
}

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

function execCmd(file, cmdArgs, timeoutMs = 15000) {
  return new Promise((resolve) => {
    execFile(
      file,
      cmdArgs,
      { cwd: ROOT_DIR, timeout: timeoutMs, maxBuffer: 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        resolve({
          ok: !error,
          code: error?.code ?? 0,
          stdout: String(stdout || "").trim(),
          stderr: String(stderr || "").trim(),
        });
      }
    );
  });
}

function runVpsCommand(remoteCmd, timeoutMs = 15000) {
  return execCmd(
    "ssh",
    ["-o", "BatchMode=yes", "-o", "ConnectTimeout=8", VPS_SSH_ALIAS, remoteCmd],
    timeoutMs
  );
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
  if (!payload.message_thread_id && process.env.TELEGRAM_THREAD_ID) {
    payload.message_thread_id = Number(process.env.TELEGRAM_THREAD_ID);
  }
  return telegramApi("sendMessage", payload);
}

async function registerBotMenu() {
  try {
    await telegramApi("setMyCommands", {
      commands: BOT_COMMANDS,
      scope: { type: "chat", chat_id: Number(ALLOWED_CHAT_ID) },
    });
    await telegramApi("setMyCommands", {
      commands: BOT_COMMANDS,
      scope: { type: "default" },
    });
    console.log("[BRIDGE] Registered Telegram slash command menu.");
  } catch (err) {
    console.warn("[BRIDGE] Failed to register Telegram menu:", err.message);
  }
}

function appendChatHistory(role, text) {
  const clean = String(text || "")
    .replace(/<[^>]+>/g, "")
    .trim()
    .slice(0, 600);
  if (!clean) return;
  const history = readJsonSafe(CHAT_HISTORY_FILE) || [];
  history.push({ role, text: clean, ts: new Date().toISOString() });
  writeJsonSafe(CHAT_HISTORY_FILE, history.slice(-6));
}

function clearChatHistory() {
  try {
    if (fs.existsSync(CHAT_HISTORY_FILE)) fs.unlinkSync(CHAT_HISTORY_FILE);
  } catch {
    // ignore
  }
}

function formatRecentHistory() {
  const history = readJsonSafe(CHAT_HISTORY_FILE) || [];
  if (history.length === 0) return "";
  return history
    .map((h) => `[${h.role === "user" ? "User" : "Antigravity"}]: ${h.text}`)
    .join("\n");
}

const MOBILE_FORMAT_RULE =
  `Telegram Mobile HTML format (STRICT — optimized for narrow phone screens): NO horizontal divider lines (no ━━━). Put each section as a bold emoji label on its own line, value on the next line, separated by 1 blank line (e.g. "✅ <b>TITLE</b>\\n\\n🎯 <b>Nguyên nhân</b>\\n1 short sentence\\n\\n🛠 <b>Đã sửa</b>\\nN files — chưa push\\n\\n🧪 <b>Kiểm tra</b>\\nFE PASS • BE PASS"). Put all long file lists, logs, or caveats inside <blockquote expandable><b>📂 Chi tiết</b>\\n...</blockquote> with blank lines between sub-groups.`;

function buildAntigravityTask({ runId, kind, requestedBy, userPrompt, replyContext, threadId }) {
  const threadFlag = threadId ? ` --thread ${threadId}` : "";

  if (kind === "chat") {
    const historyBlock = formatRecentHistory();
    const lines = [
      `CODE MODE. Remote Telegram prompt from ${requestedBy} (${GITHUB_REPO}).`,
    ];
    if (historyBlock) {
      lines.push(`Recent Telegram context:\n${historyBlock}`);
    }
    if (replyContext) {
      lines.push(`Replied message: ${replyContext.slice(0, 400)}`);
    }
    lines.push(
      `User request: ${userPrompt}`,
      `Rules: Keep edits scoped; do NOT git push or deploy unless explicitly requested above. ${MOBILE_FORMAT_RULE}`,
      `Send final Vietnamese HTML reply via: node scripts/telegram-antigravity-bridge.mjs --chat-reply${threadFlag} "<HTML>"`
    );
    return {
      title: `Telegram: ${String(userPrompt || "Chat").slice(0, 48)}`,
      promptText: lines.join("\n"),
    };
  }

  if (kind === "audit") {
    return {
      title: "Remote Super Audit (Telegram)",
      promptText: [
        `CODE MODE (Read-Only Deep Audit). Remote super-audit requested via Telegram (${requestedBy}) for ${GITHUB_REPO}.`,
        `1. Inspect VPS containers, RAM/Disk, and recent errors via: ssh -o BatchMode=yes ${VPS_SSH_ALIAS} "cd ${VPS_APP_DIR} && docker compose -f docker-compose.prod.yml ps && free -h && df -h / && docker compose -f docker-compose.prod.yml logs --no-color --since=6h --tail=80 auth-service frontend nginx"`,
        `2. Inspect recent GitHub Actions runs via: gh run list -R ${GITHUB_REPO} --limit 5`,
        `3. Identify anomalies, errors, or resource risks (read-only; do NOT modify production or git push).`,
        `4. ${MOBILE_FORMAT_RULE}`,
        `5. Send Vietnamese HTML report via: node scripts/telegram-antigravity-bridge.mjs --notify${threadFlag} "<HTML>"`,
      ].join("\n"),
    };
  }

  if (runId === "test") {
    return {
      title: "Telegram Fix Bridge — Self Test",
      promptText: `CODE MODE. Telegram fix bridge test (${requestedBy}). Reply in Vietnamese and run: node scripts/telegram-antigravity-bridge.mjs --notify${threadFlag} "✅ <b>Antigravity nhận lệnh test OK!</b>" (no code edits).`,
    };
  }

  const workflowLabel =
    kind === "ci" ? "CI Gate" : kind === "deploy" ? "Deploy Production" : "CI/CD";

  return {
    title: `Fix ${workflowLabel} Run #${runId}`,
    promptText: [
      `CODE MODE. Fix failed GitHub Actions run #${runId} (${workflowLabel}) in ${GITHUB_REPO}.`,
      `1. Inspect: gh run view ${runId} -R ${GITHUB_REPO} --log-failed`,
      `2. Fix root cause locally and run scoped verification.`,
      `3. Do NOT git push or deploy.`,
      `4. ${MOBILE_FORMAT_RULE}`,
      `5. Send Vietnamese HTML report via: node scripts/telegram-antigravity-bridge.mjs --fix-done${threadFlag} "<HTML>"`,
    ].join("\n"),
  };
}

async function createAntigravityConversation(item, session) {
  if (!session?.lsAddress || !session?.csrfToken) {
    const err = new Error("ANTIGRAVITY_OFFLINE");
    err.code = "ANTIGRAVITY_OFFLINE";
    throw err;
  }

  const { title, promptText } = buildAntigravityTask(item);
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

function enqueuePendingTask(item) {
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
        `[BRIDGE] Drained queued task kind=${item.kind} run=${item.runId} -> conversation=${convId}`
      );
      if (BOT_TOKEN && ALLOWED_CHAT_ID) {
        const label =
          item.kind === "audit" ? "Mode Siêu Rà Soát" : `Run #${item.runId}`;
        await sendTelegramHtml(
          `🤖 <b>Antigravity đã mở xong và tiếp nhận ${escapeHtml(label)}!</b>\n` +
            `• Hội thoại: <code>${escapeHtml(convId)}</code>`
        ).catch(() => {});
      }
    } catch (err) {
      console.error("[BRIDGE] Failed draining queued task:", err.message);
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

async function dispatchToAntigravity(item, { quietAck = false } = {}) {
  const label =
    item.kind === "audit"
      ? "Mode Siêu Rà Soát"
      : item.kind === "chat"
        ? `Yêu cầu chat: "${String(item.userPrompt || "").slice(0, 45)}"`
        : `Run #${item.runId} (${item.kind})`;
  const threadExtra = item.threadId
    ? { message_thread_id: Number(item.threadId) }
    : {};

  try {
    const session = getCurrentSession();
    const created = await createAntigravityConversation(item, session);
    const convId = created?.conversation?.id || "unknown";
    console.log(
      `[BRIDGE] Triggered Antigravity conversation=${convId} for ${label} by ${item.requestedBy}`
    );

    if (!quietAck) {
      await sendTelegramHtml(
        `⏳ Đang xử lý: <b>${escapeHtml(label)}</b>...`,
        threadExtra
      );
    }
  } catch (err) {
    if (err.code === "ANTIGRAVITY_OFFLINE") {
      try {
        enqueuePendingTask(item);
        const launchedPid = launchAntigravityApp();
        console.log(
          `[BRIDGE] Antigravity offline; auto-launched Antigravity.exe (PID=${launchedPid}) and queued ${label}`
        );
        await sendTelegramHtml(
          `🚀 <b>Antigravity đang tắt — đã tự bật Antigravity.exe!</b>\n` +
            `• Tác vụ: <code>${escapeHtml(label)}</code>\n` +
            `• Đã xếp hàng và sẽ tự chạy ngay khi IDE mở xong.`,
          threadExtra
        );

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
        console.error("[BRIDGE] Failed to auto-launch Antigravity:", launchErr);
        await sendTelegramHtml(
          `❌ <b>Không thể tự mở Antigravity.exe</b>\n` +
            `• Lỗi: <code>${escapeHtml(launchErr.message || String(launchErr))}</code>`
        );
        return;
      }
    }

    console.error("[BRIDGE] Failed to create Antigravity conversation:", err);
    await sendTelegramHtml(
      `❌ <b>Không gọi được Antigravity trên máy local</b>\n` +
        `• Tác vụ: <code>${escapeHtml(label)}</code>\n` +
        `• Lỗi: <code>${escapeHtml(err.message || String(err))}</code>`
    );
  }
}

// ============================================================
// Fast Offline/Direct Remote Ops Handlers (Zero AI tokens)
// ============================================================

async function handleOpsMenu() {
  await sendTelegramHtml(
    "🎛 <b>VietSage Remote Ops — Bảng điều khiển nhanh</b>\n" +
      "• Chọn nhanh nút bên dưới hoặc gõ <code>/</code> để xem danh sách lệnh:",
    { reply_markup: QUICK_MENU_KEYBOARD }
  );
}

async function handleOpsHealth() {
  const remote = [
    `cd ${VPS_APP_DIR}`,
    `MEM=$(free -h | awk 'NR==2 {print $3"/"$2" (trống "$7")"}')`,
    `DISK=$(df -h / | awk 'NR==2 {print $3"/"$2" ("$5", trống "$4")"}')`,
    `UP=$(uptime -p 2>/dev/null || uptime)`,
    `echo "MEM=$MEM"`,
    `echo "DISK=$DISK"`,
    `echo "UP=$UP"`,
    `echo "---PS---"`,
    `docker compose -f docker-compose.prod.yml ps --format "{{.Service}}: {{.Status}}"`,
  ].join(" && ");

  const res = await runVpsCommand(remote, 15000);
  if (!res.ok) {
    await sendTelegramHtml(
      `❌ <b>Health Check VPS thất bại</b>\n━━━━━━━━━━━━━━\n<blockquote expandable>${escapeHtml((res.stderr || res.stdout).slice(-1200))}</blockquote>`
    );
    return;
  }

  const [metaPart, psPart = ""] = res.stdout.split("---PS---");
  const getVal = (k) =>
    (metaPart.match(new RegExp(`^${k}=(.*)$`, "m"))?.[1] || "n/a").trim();
  const psLines = psPart
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => (/healthy|running|up/i.test(l) ? `🟢 ${l}` : `🔴 ${l}`));

  const unhealthy = psLines.filter((l) => l.startsWith("🔴")).length;
  const headerIcon = unhealthy === 0 ? "🩺" : "⚠️";

  await sendTelegramHtml(
    `${headerIcon} <b>VPS HEALTH CHECK</b>\n\n` +
      `🖥 <b>Tài nguyên</b>\n` +
      `RAM: <code>${escapeHtml(getVal("MEM"))}</code>\n` +
      `Disk /: <code>${escapeHtml(getVal("DISK"))}</code>\n\n` +
      `📦 <b>Containers</b>\n` +
      `${unhealthy === 0 ? `✅ Tất cả ổn (${psLines.length}/${psLines.length})` : `🔴 ${unhealthy} lỗi / ${psLines.length}`}\n\n` +
      `<blockquote expandable><b>Chi tiết containers</b>\n\n${escapeHtml(psLines.join("\n"))}\n\n⏱ ${escapeHtml(getVal("UP"))}</blockquote>`,
    {
      reply_markup: {
        inline_keyboard: [
          [
            { text: "📜 Log Auth", callback_data: "ops:logs:auth-service" },
            { text: "📜 Log Frontend", callback_data: "ops:logs:frontend" },
            { text: "🔎 Siêu Rà Soát", callback_data: "ops:audit" },
          ],
        ],
      },
    }
  );
}

async function handleOpsStatus() {
  const [vpsRes, ghRes] = await Promise.all([
    runVpsCommand(
      `cd ${VPS_APP_DIR} && echo "VPS_BRANCH=$(git branch --show-current)" && echo "VPS_SHA=$(git rev-parse --short HEAD)" && echo "VPS_MSG=$(git log -1 --pretty=%s)" && echo "VPS_DIRTY=$(git status --short --untracked-files=no | wc -l)"`,
      12000
    ),
    execCmd("git", ["ls-remote", "origin", "refs/heads/master"], 10000),
  ]);

  const remoteSha = (ghRes.stdout.split(/\s+/)[0] || "").slice(0, 8) || "unknown";
  const session = readJsonSafe(SESSION_FILE);
  const agyStatus = session?.lsAddress
    ? `online (${session.updatedAt?.slice(0, 19) || "synced"})`
    : "chưa đồng bộ phiên (sẽ tự mở khi bấm Fix)";

  const vpsBlock = vpsRes.ok
    ? vpsRes.stdout
    : `SSH lỗi: ${vpsRes.stderr || vpsRes.stdout}`;

  await sendTelegramHtml(
    `📊 <b>VietSage System Status</b>\n` +
      `• GitHub <code>origin/master</code>: <code>${escapeHtml(remoteSha)}</code>\n` +
      `• Bridge PID: <code>${process.pid}</code>\n` +
      `• Antigravity: <code>${escapeHtml(agyStatus)}</code>\n` +
      `<pre>${escapeHtml(vpsBlock.slice(0, 1800))}</pre>`,
    { reply_markup: QUICK_MENU_KEYBOARD }
  );
}

async function handleOpsLogs(serviceArg) {
  const aliasMap = {
    auth: "auth-service",
    backend: "auth-service",
    api: "auth-service",
    "auth-service": "auth-service",
    web: "frontend",
    fe: "frontend",
    frontend: "frontend",
    nginx: "nginx",
    mrz: "open-mrz",
    "open-mrz": "open-mrz",
    n8n: "n8n",
  };
  const service = aliasMap[(serviceArg || "auth-service").toLowerCase()];
  if (!service) {
    await sendTelegramHtml(
      "⚠️ Service không hợp lệ. Dùng: <code>/logs auth</code>, <code>/logs frontend</code>, <code>/logs nginx</code>, <code>/logs mrz</code>, hoặc <code>/logs n8n</code>."
    );
    return;
  }

  const res = await runVpsCommand(
    `cd ${VPS_APP_DIR} && docker compose -f docker-compose.prod.yml logs --no-color --tail=30 ${service}`,
    15000
  );
  const output = (res.stdout || res.stderr || "(trống)").slice(-3000);
  const lineCount = output.split(/\r?\n/).filter(Boolean).length;
  await sendTelegramHtml(
    `📜 <b>LOGS — <code>${escapeHtml(service)}</code></b>\n\n` +
      `Hiển thị <b>${lineCount} dòng</b> gần nhất (chạm khung dưới để mở).\n\n` +
      `<blockquote expandable>${escapeHtml(output)}</blockquote>`,
    {
      reply_markup: {
        inline_keyboard: [
          [
            { text: "🔄 Tải lại", callback_data: `ops:logs:${service}` },
            { text: "🩺 Health", callback_data: "ops:health" },
            { text: "🔎 Siêu Rà Soát", callback_data: "ops:audit" },
          ],
        ],
      },
    }
  );
}

async function handleOpsRuns() {
  const res = await execCmd(
    "gh",
    [
      "run",
      "list",
      "-R",
      GITHUB_REPO,
      "--limit",
      "5",
      "--json",
      "databaseId,workflowName,status,conclusion,headSha,displayTitle,url",
    ],
    15000
  );

  if (!res.ok) {
    await sendTelegramHtml(
      `❌ <b>Không lấy được danh sách GitHub Actions</b>\n<pre>${escapeHtml(res.stderr.slice(0, 800))}</pre>`
    );
    return;
  }

  const runs = JSON.parse(res.stdout || "[]");
  if (runs.length === 0) {
    await sendTelegramHtml("ℹ️ Chưa có workflow run nào.");
    return;
  }

  const lines = runs.map((r) => {
    const icon =
      r.status !== "completed"
        ? "⏳"
        : r.conclusion === "success"
          ? "✅"
          : r.conclusion === "failure"
            ? "❌"
            : "⚪";
    const sha = (r.headSha || "").slice(0, 7);
    const title = (r.displayTitle || "").slice(0, 55);
    return `${icon} <a href="${escapeHtml(r.url)}">#${r.databaseId}</a> <b>${escapeHtml(r.workflowName)}</b> (<code>${escapeHtml(sha)}</code>)\n   ${escapeHtml(title)}`;
  });

  const failedRun = runs.find((r) => r.conclusion === "failure");
  const keyboard = [];
  if (failedRun) {
    const kind = /deploy/i.test(failedRun.workflowName) ? "deploy" : "ci";
    keyboard.push([
      {
        text: `🔧 Fix #${failedRun.databaseId} bằng Antigravity`,
        callback_data: `fix_run:${failedRun.databaseId}:${kind}`,
      },
    ]);
  }
  keyboard.push([
    { text: "🔄 Làm mới", callback_data: "ops:runs" },
    { text: "🎛 Menu", callback_data: "ops:menu" },
  ]);

  await sendTelegramHtml(
    `🔁 <b>5 lần chạy CI/CD gần nhất</b>\n\n${lines.join("\n\n")}`,
    { reply_markup: { inline_keyboard: keyboard } }
  );
}

async function handleFixCommand(explicitRunId, userName, threadId = null, quietAck = false) {
  let runId = (explicitRunId || "").replace(/^#/, "").trim();
  let kind = "ci";

  if (!runId) {
    const res = await execCmd(
      "gh",
      [
        "run",
        "list",
        "-R",
        GITHUB_REPO,
        "--status",
        "failure",
        "--limit",
        "1",
        "--json",
        "databaseId,workflowName",
      ],
      12000
    );
    const failed = res.ok ? JSON.parse(res.stdout || "[]") : [];
    if (!failed.length) {
      await sendTelegramHtml(
        "✅ Không có GitHub Actions run nào đang lỗi gần đây!",
        threadId ? { message_thread_id: Number(threadId) } : {}
      );
      return;
    }
    runId = String(failed[0].databaseId);
    kind = /deploy/i.test(failed[0].workflowName) ? "deploy" : "ci";
  }

  if (!/^\d+$/.test(runId)) {
    await sendTelegramHtml(
      "⚠️ Run ID không hợp lệ. Dùng: <code>/fix</code> (lấy run lỗi gần nhất) hoặc <code>/fix 47722170967</code>.",
      threadId ? { message_thread_id: Number(threadId) } : {}
    );
    return;
  }

  await dispatchToAntigravity(
    { runId, kind, requestedBy: userName, threadId },
    { quietAck }
  );
}

// ============================================================
// CLI one-shot modes
// ============================================================
const args = process.argv.slice(2);

if (args[0] === "--ensure-running") {
  try {
    const session = saveLiveSessionFromEnv();

    if (BOT_TOKEN && ALLOWED_CHAT_ID) {
      const pidState = readJsonSafe(PID_FILE);
      if (!pidState || !isPidAlive(Number(pidState.pid))) {
        let startedViaTask = false;
        if (process.platform === "win32") {
          const res = await execCmd(
            "schtasks",
            ["/Run", "/TN", WINDOWS_TASK_NAME],
            5000
          );
          if (res.ok) {
            startedViaTask = true;
          }
        }
        if (!startedViaTask) {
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

if (
  args[0] === "--notify" ||
  args[0] === "--chat-reply" ||
  args[0] === "--fix-done"
) {
  if (!BOT_TOKEN || !ALLOWED_CHAT_ID) {
    console.error("[ERROR] Missing TELEGRAM_BOT_TOKEN or TELEGRAM_ALLOWED_CHAT_ID");
    process.exit(1);
  }
  const mode = args[0];
  let restArgs = args.slice(1);
  const extra = {};
  if (restArgs[0] === "--thread" && restArgs[1]) {
    extra.message_thread_id = Number(restArgs[1]);
    restArgs = restArgs.slice(2);
  }
  const msg = restArgs.join(" ").replace(/\\n/g, "\n");
  if (!msg) {
    console.error("Usage: node scripts/telegram-antigravity-bridge.mjs --notify|--chat-reply|--fix-done [--thread <id>] '<HTML text>'");
    process.exit(2);
  }
  if (mode === "--fix-done") {
    extra.reply_markup = POST_FIX_KEYBOARD;
  } else if (mode === "--chat-reply") {
    extra.reply_markup = CHAT_FOOTER_KEYBOARD;
  }
  await sendTelegramHtml(msg, extra);
  if (mode === "--chat-reply") {
    appendChatHistory("assistant", msg);
  }
  console.log("[TELEGRAM] Notification sent.");
  process.exit(0);
}

if (args[0] === "--send-menu") {
  if (!BOT_TOKEN || !ALLOWED_CHAT_ID) {
    console.error("[ERROR] Missing TELEGRAM_BOT_TOKEN or TELEGRAM_ALLOWED_CHAT_ID");
    process.exit(1);
  }
  await registerBotMenu();
  await handleOpsMenu();
  console.log("[TELEGRAM] Menu registered and sent.");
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

// ============================================================
// Daemon polling mode
// ============================================================
if (!BOT_TOKEN || !ALLOWED_CHAT_ID) {
  console.error(
    "[ERROR] Missing TELEGRAM_BOT_TOKEN or TELEGRAM_ALLOWED_CHAT_ID in env or secrets/telegram-bridge.env"
  );
  process.exit(1);
}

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

saveLiveSessionFromEnv();

const recentTriggers = new Map();
const inFlightOps = new Set();
const DEDUPE_MS = 10 * 60 * 1000;

function checkCooldown(key, windowMs) {
  const now = Date.now();
  const prev = recentTriggers.get(key);
  if (prev && now - prev < windowMs) {
    return Math.ceil((windowMs - (now - prev)) / 1000);
  }
  recentTriggers.set(key, now);
  return 0;
}

async function markButtonAsSent(cq, targetCallbackData, sentLabel) {
  const chatId = cq.message?.chat?.id;
  const messageId = cq.message?.message_id;
  const oldRows = cq.message?.reply_markup?.inline_keyboard;
  if (!chatId || !messageId || !Array.isArray(oldRows)) return;

  const newRows = oldRows.map((row) =>
    row.map((btn) =>
      btn.callback_data === targetCallbackData
        ? { text: sentLabel, callback_data: "noop:processing" }
        : btn
    )
  );

  try {
    await telegramApi("editMessageReplyMarkup", {
      chat_id: chatId,
      message_id: messageId,
      reply_markup: { inline_keyboard: newRows },
    });
  } catch {
    // Ignore if message is too old or markup unchanged
  }
}

function isAuthorized(chatId, userId) {
  if (String(chatId) !== ALLOWED_CHAT_ID) return false;
  if (ALLOWED_USER_IDS.size > 0 && !ALLOWED_USER_IDS.has(String(userId))) {
    return false;
  }
  return true;
}

function formatUser(from) {
  if (!from) return "unknown";
  return from.username
    ? `@${from.username}`
    : [from.first_name, from.last_name].filter(Boolean).join(" ") ||
        String(from.id);
}

async function handleCallbackQuery(cq) {
  const data = String(cq.data || "");
  const chatId = String(cq.message?.chat?.id ?? "");
  const userId = String(cq.from?.id ?? "");
  const userName = formatUser(cq.from);

  if (!isAuthorized(chatId, userId)) {
    await telegramApi("answerCallbackQuery", {
      callback_query_id: cq.id,
      text: "⛔ Bạn không có quyền thực thi lệnh này.",
      show_alert: true,
    });
    return;
  }

  if (data === "noop:processing") {
    await telegramApi("answerCallbackQuery", {
      callback_query_id: cq.id,
      text: "⏳ Lệnh này đã gửi sang Antigravity rồi, vui lòng chờ kết quả!",
      show_alert: false,
    });
    return;
  }

  // Direct ops buttons (with in-flight lock + 5s cooldown to prevent spam clicks)
  if (data === "ops:menu") {
    if (checkCooldown("ops:menu", 3000)) {
      await telegramApi("answerCallbackQuery", { callback_query_id: cq.id });
      return;
    }
    await telegramApi("answerCallbackQuery", { callback_query_id: cq.id });
    await handleOpsMenu();
    return;
  }
  if (
    data === "ops:health" ||
    data === "ops:status" ||
    data === "ops:runs" ||
    data.startsWith("ops:logs:")
  ) {
    if (inFlightOps.has(data)) {
      await telegramApi("answerCallbackQuery", {
        callback_query_id: cq.id,
        text: "⏳ Đang tải dữ liệu, vui lòng chờ...",
      });
      return;
    }
    const waitSec = checkCooldown(data, 5000);
    if (waitSec > 0) {
      await telegramApi("answerCallbackQuery", {
        callback_query_id: cq.id,
        text: `⏳ Vừa kiểm tra xong, chờ ${waitSec}s rồi bấm lại nhé.`,
      });
      return;
    }

    inFlightOps.add(data);
    try {
      if (data === "ops:health") {
        await telegramApi("answerCallbackQuery", {
          callback_query_id: cq.id,
          text: "🩺 Đang kiểm tra sức khỏe VPS...",
        });
        await handleOpsHealth();
      } else if (data === "ops:status") {
        await telegramApi("answerCallbackQuery", {
          callback_query_id: cq.id,
          text: "📊 Đang lấy trạng thái hệ thống...",
        });
        await handleOpsStatus();
      } else if (data === "ops:runs") {
        await telegramApi("answerCallbackQuery", {
          callback_query_id: cq.id,
          text: "🔁 Đang tải danh sách CI/CD...",
        });
        await handleOpsRuns();
      } else {
        const svc = data.slice("ops:logs:".length);
        await telegramApi("answerCallbackQuery", {
          callback_query_id: cq.id,
          text: `📜 Đang lấy log ${svc}...`,
        });
        await handleOpsLogs(svc);
      }
    } finally {
      inFlightOps.delete(data);
    }
    return;
  }

  const threadId = cq.message?.message_thread_id || null;
  const threadExtra = threadId ? { message_thread_id: Number(threadId) } : {};

  // Post-Fix action buttons
  if (data === "post_fix:diff") {
    if (checkCooldown("post_fix:diff", 4000) > 0) {
      await telegramApi("answerCallbackQuery", { callback_query_id: cq.id });
      return;
    }
    await telegramApi("answerCallbackQuery", {
      callback_query_id: cq.id,
      text: "🔍 Đang kiểm tra git status & diff...",
    });
    const [st, df] = await Promise.all([
      execCmd("git", ["status", "--short"], 10000),
      execCmd("git", ["diff", "--stat"], 10000),
    ]);
    const stLines = (st.stdout || "").split(/\r?\n/).filter(Boolean);
    const body = [
      "--- git status --short ---",
      (st.stdout || "(clean)").slice(0, 1400),
      "",
      "--- git diff --stat ---",
      (df.stdout || "(no tracked diff)").slice(0, 1400),
    ].join("\n");
    await sendTelegramHtml(
      `🔍 <b>THAY ĐỔI Ở LOCAL</b>\n\n` +
        `Tổng cộng <b>${stLines.length} mục</b> (chạm khung dưới để xem chi tiết).\n\n` +
        `<blockquote expandable>${escapeHtml(body)}</blockquote>`,
      { ...threadExtra, reply_markup: POST_FIX_KEYBOARD }
    );
    return;
  }

  if (data === "post_fix:push_ask") {
    await telegramApi("answerCallbackQuery", { callback_query_id: cq.id });
    await sendTelegramHtml(
      "🚀 <b>Xác nhận Commit &amp; Push lên <code>master</code>?</b>\n" +
        "• Antigravity sẽ chỉ commit các file fix hợp lệ (không commit secrets/file rác) rồi push lên <code>master</code> để kích hoạt CI/CD.",
      {
        ...threadExtra,
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: "✅ Xác nhận Push master",
                callback_data: "post_fix:push_confirm",
              },
              { text: "❌ Hủy", callback_data: "post_fix:cancel" },
            ],
          ],
        },
      }
    );
    return;
  }

  if (data === "post_fix:push_confirm") {
    if (checkCooldown("post_fix:push_confirm", 30_000) > 0) {
      await telegramApi("answerCallbackQuery", {
        callback_query_id: cq.id,
        text: "⏳ Lệnh Push đã được gửi rồi!",
      });
      return;
    }
    await telegramApi("answerCallbackQuery", {
      callback_query_id: cq.id,
      text: "🚀 Đã giao Antigravity commit & push lên master!",
    });
    await markButtonAsSent(cq, data, "⏳ Đang commit & push...");
    await dispatchToAntigravity(
      {
        runId: String(Date.now()),
        kind: "chat",
        requestedBy: userName,
        userPrompt:
          "Review the current local fix changes in git status, stage only the valid fix files (never secrets or unrelated untracked junk), commit with a concise message, push to origin master, and report the pushed commit SHA to Telegram.",
        threadId,
      },
      { quietAck: true }
    );
    return;
  }

  if (data === "post_fix:verify") {
    if (checkCooldown("post_fix:verify", 30_000) > 0) {
      await telegramApi("answerCallbackQuery", {
        callback_query_id: cq.id,
        text: "⏳ Lệnh kiểm tra lại đã gửi rồi!",
      });
      return;
    }
    await telegramApi("answerCallbackQuery", {
      callback_query_id: cq.id,
      text: "🧪 Đang chạy kiểm tra lại...",
    });
    await markButtonAsSent(cq, data, "⏳ Đang kiểm tra lại...");
    await dispatchToAntigravity(
      {
        runId: String(Date.now()),
        kind: "chat",
        requestedBy: userName,
        userPrompt:
          "Re-run scoped verification for the current modified files in git status and report pass/fail results concisely to Telegram. Do NOT git push.",
        threadId,
      },
      { quietAck: true }
    );
    return;
  }

  if (data === "post_fix:revert_ask") {
    await telegramApi("answerCallbackQuery", { callback_query_id: cq.id });
    await sendTelegramHtml(
      "⚠️ <b>Xác nhận hoàn tác các thay đổi đang sửa ở local?</b>",
      {
        ...threadExtra,
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: "⚠️ Xác nhận hoàn tác",
                callback_data: "post_fix:revert_confirm",
              },
              { text: "❌ Hủy", callback_data: "post_fix:cancel" },
            ],
          ],
        },
      }
    );
    return;
  }

  if (data === "post_fix:revert_confirm") {
    if (checkCooldown("post_fix:revert_confirm", 30_000) > 0) {
      await telegramApi("answerCallbackQuery", {
        callback_query_id: cq.id,
        text: "⏳ Đang hoàn tác rồi!",
      });
      return;
    }
    await telegramApi("answerCallbackQuery", {
      callback_query_id: cq.id,
      text: "↩️ Đã giao Antigravity hoàn tác các thay đổi fix...",
    });
    await markButtonAsSent(cq, data, "⏳ Đang hoàn tác...");
    await dispatchToAntigravity(
      {
        runId: String(Date.now()),
        kind: "chat",
        requestedBy: userName,
        userPrompt:
          "Safely revert the recent fix edits in tracked files (do NOT delete untracked user files or secrets) and report git status to Telegram.",
        threadId,
      },
      { quietAck: true }
    );
    return;
  }

  if (data === "post_fix:cancel") {
    await telegramApi("answerCallbackQuery", {
      callback_query_id: cq.id,
      text: "Đã hủy.",
    });
    await markButtonAsSent(cq, data, "Đã hủy");
    return;
  }

  if (data === "post_fix:custom") {
    await telegramApi("answerCallbackQuery", { callback_query_id: cq.id });
    await sendTelegramHtml(
      "✏️ <b>Nhập yêu cầu của bạn cho Antigravity</b> (trả lời trực tiếp tin nhắn này):",
      {
        ...threadExtra,
        reply_markup: {
          force_reply: true,
          selective: true,
          input_field_placeholder: "Nhập yêu cầu cho Antigravity...",
        },
      }
    );
    return;
  }

  if (data === "ops:fix_latest") {
    const waitSec = checkCooldown("ops:fix_latest", 30_000);
    if (waitSec > 0) {
      await telegramApi("answerCallbackQuery", {
        callback_query_id: cq.id,
        text: `⏳ Đã gửi lệnh Fix gần đây, chờ ${waitSec}s nhé.`,
      });
      return;
    }
    await telegramApi("answerCallbackQuery", {
      callback_query_id: cq.id,
      text: "🔧 Đang tìm run lỗi gần nhất...",
    });
    await markButtonAsSent(cq, data, "⏳ Đã gửi Fix...");
    await handleFixCommand("", userName, threadId, true);
    return;
  }
  if (data === "ops:audit") {
    const waitSec = checkCooldown("ops:audit", 60_000);
    if (waitSec > 0) {
      await telegramApi("answerCallbackQuery", {
        callback_query_id: cq.id,
        text: `⏳ Mode Siêu Rà Soát vừa chạy, chờ ${waitSec}s nhé.`,
      });
      return;
    }
    await telegramApi("answerCallbackQuery", {
      callback_query_id: cq.id,
      text: "🔎 Đã gửi Mode Siêu Rà Soát sang Antigravity!",
    });
    await markButtonAsSent(cq, data, "⏳ Đang chạy Siêu Rà Soát...");
    await dispatchToAntigravity(
      {
        runId: String(Date.now()),
        kind: "audit",
        requestedBy: userName,
        threadId,
      },
      { quietAck: true }
    );
    return;
  }

  // Fix run button from GitHub Actions alerts
  const match = data.match(/^fix_run:(\d+|test)(?::([a-zA-Z0-9_-]+))?$/);
  if (!match) return;

  const [, runId, kind = "deploy"] = match;
  const dedupeKey = `${kind}:${runId}`;
  const windowMs = runId === "test" ? 15_000 : DEDUPE_MS;
  if (checkCooldown(dedupeKey, windowMs) > 0) {
    await telegramApi("answerCallbackQuery", {
      callback_query_id: cq.id,
      text: "⏳ Lệnh sửa cho run này đã gửi sang Antigravity rồi!",
      show_alert: false,
    });
    return;
  }

  await telegramApi("answerCallbackQuery", {
    callback_query_id: cq.id,
    text: `🤖 Đã giao Antigravity sửa #${runId} (chờ báo cáo kết quả).`,
    show_alert: false,
  });
  await markButtonAsSent(cq, data, "✅ Đã gửi Antigravity (đang sửa...)");

  await dispatchToAntigravity(
    { runId, kind, requestedBy: userName, threadId },
    { quietAck: true }
  );
}

async function handleMessage(msg) {
  const text = String(msg?.text || "").trim();
  if (!text) return;

  const chatId = String(msg.chat?.id ?? "");
  const userId = String(msg.from?.id ?? "");
  if (!isAuthorized(chatId, userId)) return;

  const userName = formatUser(msg.from);
  const threadId = msg.message_thread_id || null;

  // Direct reply to any bot message -> continue chatting with Antigravity without needing /ask
  if (!text.startsWith("/")) {
    const replied = msg.reply_to_message;
    if (replied?.from?.is_bot) {
      if (checkCooldown(`chat:${userId}`, 3000) > 0) return;
      await reactEyes(chatId, msg.message_id);
      const replyContext = String(replied.text || replied.caption || "").trim();
      appendChatHistory("user", text);
      await dispatchToAntigravity({
        runId: String(Date.now()),
        kind: "chat",
        requestedBy: userName,
        userPrompt: text,
        replyContext,
        threadId,
      });
    }
    return;
  }

  const [rawCmd, ...rest] = text.split(/\s+/);
  const cmd = rawCmd.toLowerCase().replace(/@[a-z0-9_]+$/i, "");
  const arg = rest.join(" ").trim();

  switch (cmd) {
    case "/ask":
      if (!arg) {
        await sendTelegramHtml(
          "💬 Dùng: <code>/ask &lt;yêu cầu của bạn&gt;</code>\nHoặc <b>Reply trực tiếp</b> vào bất kỳ tin nhắn nào của bot để chat tiếp.",
          threadId ? { message_thread_id: Number(threadId) } : {}
        );
        return;
      }
      await reactEyes(chatId, msg.message_id);
      appendChatHistory("user", arg);
      await dispatchToAntigravity({
        runId: String(Date.now()),
        kind: "chat",
        requestedBy: userName,
        userPrompt: arg,
        threadId,
      });
      break;
    case "/new":
      clearChatHistory();
      await sendTelegramHtml(
        "✨ Đã xóa ngữ cảnh cũ — bắt đầu phiên chat Telegram mới tinh! Dùng <code>/ask &lt;yêu cầu&gt;</code> hoặc reply tin nhắn này để chat với Antigravity.",
        threadId ? { message_thread_id: Number(threadId) } : {}
      );
      break;
    case "/menu":
    case "/help":
    case "/start":
      await handleOpsMenu();
      break;
    case "/health":
      await handleOpsHealth();
      break;
    case "/status":
      await handleOpsStatus();
      break;
    case "/logs":
      await handleOpsLogs(arg || "auth-service");
      break;
    case "/runs":
      await handleOpsRuns();
      break;
    case "/audit":
      await dispatchToAntigravity({
        runId: String(Date.now()),
        kind: "audit",
        requestedBy: userName,
      });
      break;
    case "/fix":
      await handleFixCommand(arg, userName);
      break;
    default:
      break;
  }
}

async function runBridge() {
  logLine(
    "INFO",
    `Running Telegram Ops & Fix bridge (PID=${process.pid}, chat=${ALLOWED_CHAT_ID}, repo=${GITHUB_REPO})`
  );

  await registerBotMenu();

  let offset = 0;
  try {
    const initial = await telegramApi("getUpdates", {
      offset: -1,
      timeout: 0,
      allowed_updates: ["callback_query", "message"],
    });
    if (Array.isArray(initial) && initial.length > 0) {
      offset = initial[initial.length - 1].update_id + 1;
    }
  } catch (err) {
    logLine("WARN", `Initial drain warning: ${err.message}`);
  }

  logLine("INFO", `Listening for commands & callbacks (offset=${offset})...`);

  while (true) {
    try {
      const updates = await telegramApi("getUpdates", {
        offset,
        timeout: 30,
        allowed_updates: ["callback_query", "message"],
      });

      for (const upd of updates) {
        offset = upd.update_id + 1;
        if (upd.callback_query) {
          logLine("INFO", `Callback: ${upd.callback_query.data} from ${upd.callback_query.from?.id}`);
          await handleCallbackQuery(upd.callback_query);
        } else if (upd.message) {
          logLine("INFO", `Message from ${upd.message.from?.id}: ${(upd.message.text || "").slice(0, 60)}`);
          await handleMessage(upd.message);
        }
      }
    } catch (err) {
      logLine("ERROR", `Poll error: ${err.message || err}`);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

runBridge();
