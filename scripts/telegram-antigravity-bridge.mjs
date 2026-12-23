#!/usr/bin/env node
/**
 * Telegram <-> Antigravity / Codex CI repair bridge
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
 *   /fix     - Fix failed GitHub Actions run with Antigravity (/fix [run_id])
 *   /fixcodex - Fix failed GitHub Actions run with Codex (/fixcodex [run_id])
 *
 * One-shot CLI modes:
 *   node scripts/telegram-antigravity-bridge.mjs --ensure-running
 *   node scripts/telegram-antigravity-bridge.mjs --notify "<b>HTML</b>"
 *   node scripts/telegram-antigravity-bridge.mjs --send-menu
 *   node scripts/telegram-antigravity-bridge.mjs --test-button
 */

import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import {
  MAX_AUTO_FIX_ATTEMPTS,
  canDispatchRepair,
  evaluateAutoFixStep,
  parseFixCallback,
  prepareRepairWorktree,
  repairPrompt,
  runCodexRepair,
  selectAutoFixCandidate,
  verifiedFailure,
  repairRoundLabel,
  MAX_REPAIR_ROUNDS,
  parseRepairResult,
  repairJobs,
  verifiedRepairDeployment,
} from "./telegram-ci-repair.mjs";
import {
  canPublishRepair,
  formatRepairReportHtml,
  parseRepairAction,
  repairActions,
} from "./telegram-repair-actions.mjs";
import {
  PROD_ALERT_DEFAULT_CHAT_ID,
  buildProdIncidentDiagnosisPrompt,
  canHandleProdIncident,
  createProdIncidentActionGuard,
  extractAlertSummaryText,
  isProdAlertMessage,
  parseAllowedChatIds,
  parseProdIncidentCallback,
  prepareProdIncidentWorktree,
  readProdIncidentRelease,
  telegramBotIdFromToken,
} from "./telegram-prod-incident.mjs";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const ROOT_DIR = path.resolve(path.dirname(SCRIPT_PATH), "..");
const DEFAULT_ENV_FILE = path.join(ROOT_DIR, "secrets", "telegram-bridge.env");
const SESSION_FILE = path.join(ROOT_DIR, "secrets", ".antigravity-session.json");
const QUEUE_FILE = path.join(ROOT_DIR, "secrets", ".pending-fix-queue.json");
const CHAT_HISTORY_FILE = path.join(ROOT_DIR, "secrets", ".telegram-chat-history.json");
const REPAIR_DIR = path.join(ROOT_DIR, "secrets", ".telegram-repairs");
const AUTO_FIX_STATE_FILE = path.join(ROOT_DIR, "secrets", ".telegram-autofix-state.json");
const AUTO_FIX_ENABLED = process.env.TELEGRAM_AUTO_FIX_ENABLED !== "false";
const HOOKS_FILE = path.join(ROOT_DIR, ".agents", "hooks.json");
const PID_FILE = process.env.TELEGRAM_BRIDGE_PID_FILE || path.join(os.tmpdir(), "vietsage-telegram-bridge.pid.json");
const LOG_FILE = process.env.TELEGRAM_BRIDGE_LOG_FILE || path.join(os.tmpdir(), "vietsage-telegram-bridge.log");
const WINDOWS_TASK_NAME = "VietSageTelegramAntigravityBridge";
const HOOK_MODE = process.argv.includes("--ensure-running");

function logLine(level, msg) {
  const line = `[${new Date().toISOString()}] [${level}] ${msg}`;
  try {
    fs.appendFileSync(LOG_FILE, `${line}\n`, "utf8");
  } catch {
    // ignore
  }
  if (HOOK_MODE) return;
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
const BOT_ID = telegramBotIdFromToken(BOT_TOKEN);
let ALLOWED_CHAT_ID = (process.env.TELEGRAM_ALLOWED_CHAT_ID || "").trim();
const OPS_ALERT_CHAT_ID = (
  process.env.OPS_ALERT_TELEGRAM_CHAT_ID || PROD_ALERT_DEFAULT_CHAT_ID
).trim();
const ALLOWED_CHAT_IDS = parseAllowedChatIds(
  ALLOWED_CHAT_ID,
  process.env.TELEGRAM_ALLOWED_CHAT_IDS
);
const ENV_FILE_PATH = process.env.TELEGRAM_BRIDGE_ENV_FILE || DEFAULT_ENV_FILE;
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
const AGY_CLI_MODEL = (process.env.ANTIGRAVITY_CLI_MODEL || "").trim();
const AGY_CLI_EXE = (
  process.env.ANTIGRAVITY_CLI_EXE ||
  process.env.AGY_EXE ||
  path.join(
    os.homedir(),
    ".gemini",
    "bin",
    process.platform === "win32" ? "agy.exe" : "agy"
  )
).trim();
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
  { command: "fix", description: "Sửa run lỗi gần nhất bằng Antigravity (/fix [id])" },
  { command: "fixcodex", description: "Sửa run lỗi gần nhất bằng Codex (/fixcodex [id])" },
  { command: "fixdeploy", description: "Sửa đến deploy liên tục đến khi thành công (Antigravity)" },
  { command: "fixdeploycodex", description: "Sửa đến deploy liên tục đến khi thành công (Codex)" },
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
      { text: "🚀 Sửa đến deploy theo PR", callback_data: "post_fix:push_ask" },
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
  const payload = JSON.stringify(obj, null, 2);
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tempPath, payload, "utf8");
    fs.renameSync(tempPath, filePath);
  } catch {
    try {
      fs.unlinkSync(tempPath);
    } catch {
      // ignore
    }
    fs.writeFileSync(filePath, payload, "utf8");
  }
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

function execCmd(file, cmdArgs, timeoutMs = 15000, cwd = ROOT_DIR, env = process.env) {
  return new Promise((resolve) => {
    execFile(
      file,
      cmdArgs,
      { cwd, env, timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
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

  const existing = readJsonSafe(SESSION_FILE);
  const existingUpdatedMs = existing?.updatedAt ? Date.parse(existing.updatedAt) : 0;
  if (
    existing &&
    existing.lsAddress === lsAddress &&
    existing.csrfToken === csrfToken &&
    (existing.projectId || "") === projectId &&
    Number.isFinite(existingUpdatedMs) &&
    Date.now() - existingUpdatedMs < 5 * 60 * 1000
  ) {
    return existing;
  }

  const session = {
    lsAddress,
    csrfToken,
    projectId,
    updatedAt: new Date().toISOString(),
  };
  writeJsonSafe(SESSION_FILE, session);
  return session;
}

function markSessionStale(session, reason = "offline") {
  if (!session?.lsAddress) return;
  const current = readJsonSafe(SESSION_FILE);
  if (!current || current.lsAddress !== session.lsAddress) return;
  if (current.stale) return;
  writeJsonSafe(SESSION_FILE, {
    ...current,
    stale: true,
    staleAt: new Date().toISOString(),
    staleReason: String(reason || "offline").slice(0, 120),
  });
}

function ensureBridgeHooksConfig(hooksPath = HOOKS_FILE) {
  const hookCommand = "node ../scripts/telegram-antigravity-bridge.mjs --ensure-running";
  const handler = [{ type: "command", command: hookCommand, timeout: 10 }];
  const current = readJsonSafe(hooksPath);
  const existing = current && typeof current === "object" && !Array.isArray(current) ? current : {};
  const bridge = existing["telegram-fix-bridge"];
  if (
    bridge?.SessionStart?.[0]?.command === hookCommand &&
    bridge?.PreInvocation?.[0]?.command === hookCommand &&
    !bridge?.PreToolUse
  ) {
    return false;
  }
  writeJsonSafe(hooksPath, {
    ...existing,
    "telegram-fix-bridge": {
      ...(bridge && typeof bridge === "object" ? bridge : {}),
      SessionStart: handler,
      PreInvocation: handler,
      PreToolUse: undefined,
    },
  });
  return true;
}

function getCurrentSession() {
  const fromEnv = saveLiveSessionFromEnv();
  if (fromEnv) return fromEnv;
  const saved = readJsonSafe(SESSION_FILE);
  if (saved?.stale) return null;
  return saved;
}

function persistMigratedChatId(newChatId) {
  const nextId = String(newChatId || "").trim();
  if (!nextId || nextId === ALLOWED_CHAT_ID) return false;
  const prevId = ALLOWED_CHAT_ID;
  ALLOWED_CHAT_ID = nextId;
  ALLOWED_CHAT_IDS.add(nextId);
  process.env.TELEGRAM_ALLOWED_CHAT_ID = nextId;
  try {
    if (fs.existsSync(ENV_FILE_PATH)) {
      const raw = fs.readFileSync(ENV_FILE_PATH, "utf8");
      const updated = /^TELEGRAM_ALLOWED_CHAT_ID=.*$/m.test(raw)
        ? raw.replace(/^TELEGRAM_ALLOWED_CHAT_ID=.*$/m, `TELEGRAM_ALLOWED_CHAT_ID=${nextId}`)
        : `${raw.trimEnd()}\nTELEGRAM_ALLOWED_CHAT_ID=${nextId}\n`;
      fs.writeFileSync(ENV_FILE_PATH, updated, "utf8");
    }
  } catch (err) {
    logLine("WARN", `Failed persisting migrated chat_id=${nextId}: ${err.message || err}`);
  }
  logLine("INFO", `Telegram group migrated: ${prevId} -> ${nextId}`);
  return true;
}

async function telegramApi(method, payload = {}, { timeoutMs, _retriedMigration, allowChatMigration = true } = {}) {
  const effectiveTimeout =
    timeoutMs ?? (method === "getUpdates" ? 45000 : 15000);
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(effectiveTimeout),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    const migratedId = data?.parameters?.migrate_to_chat_id;
    if (migratedId && allowChatMigration && !_retriedMigration) {
      persistMigratedChatId(migratedId);
      const nextPayload = { ...payload };
      if ("chat_id" in nextPayload) nextPayload.chat_id = String(migratedId);
      if (nextPayload.scope?.chat_id) {
        nextPayload.scope = { ...nextPayload.scope, chat_id: Number(migratedId) };
      }
      return telegramApi(method, nextPayload, { timeoutMs, _retriedMigration: true });
    }
    throw new Error(
      `Telegram API ${method} failed: ${res.status} ${JSON.stringify(data)}`
    );
  }
  return data.result;
}

async function sendTelegramHtml(text, extra = {}, { incident = false } = {}) {
  const payload = {
    chat_id: ALLOWED_CHAT_ID,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...extra,
  };
  if (!incident && !payload.message_thread_id && process.env.TELEGRAM_THREAD_ID) {
    payload.message_thread_id = Number(process.env.TELEGRAM_THREAD_ID);
  }
  return telegramApi("sendMessage", payload, { allowChatMigration: !incident });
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

function buildAntigravityTask(repair) {
  const { runId, kind, requestedBy, userPrompt, replyContext, threadId } = repair;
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
        `SIÊU RÀ SOÁT — READ ONLY. Remote super-audit requested via Telegram (${requestedBy}) for ${GITHUB_REPO}. Do not edit files.`,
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

  const workflowLabel = kind === "ci" ? "CI Gate" : "Deploy Production";
  if (!repair.workspace) throw new Error("Missing verified repair worktree");

  return {
    title: `Check/Fix ${workflowLabel} Run #${runId}`,
    promptText: [
      repairPrompt(repair, GITHUB_REPO),
      `CRITICAL: Do NOT call --notify, --chat-reply, or --fix-done. Never write report temp files inside the worktree. Write your plain-text Vietnamese report (using the sections above) to a temp file in the OS temp folder (or pipe via stdin \`-\`) and send it ONLY via: node "${SCRIPT_PATH}" --repair-report ${repair.id} ${repair.version} --file "<temp_report_path>". That command renders the Telegram mobile card and attaches the state-based action buttons automatically.`,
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

function formatTaskLabel(item) {
  if (item.kind === "audit") return "Mode Siêu Rà Soát";
  if (item.kind === "prod_incident") {
    return `Sự cố Prod #${item.incidentId || item.runId}`;
  }
  if (item.kind === "chat") {
    return `Yêu cầu chat: "${String(item.userPrompt || "").slice(0, 45)}"`;
  }
  return `Run #${item.runId} (${item.kind})`;
}

function enqueuePendingTask(item) {
  const queue = readJsonSafe(QUEUE_FILE) || [];
  const isDuplicate = queue.some((q) => {
    if (q.kind !== item.kind) return false;
    if (item.kind === "chat") {
      return (
        String(q.userPrompt || "") === String(item.userPrompt || "") &&
        (q.threadId || null) === (item.threadId || null)
      );
    }
    return q.runId === item.runId;
  });
  if (!isDuplicate) {
    queue.push({ ...item, createdAt: new Date().toISOString() });
    writeJsonSafe(QUEUE_FILE, queue);
  }
}

function isQueuedTask(runId, kind) {
  const queue = readJsonSafe(QUEUE_FILE);
  return Array.isArray(queue) && queue.some((q) => q.runId === runId && q.kind === kind);
}

let activeQueueDrain = null;

async function drainPendingQueue(session) {
  if (activeQueueDrain) return activeQueueDrain;
  activeQueueDrain = (async () => {
    const queue = readJsonSafe(QUEUE_FILE);
    if (!Array.isArray(queue) || queue.length === 0) return;
    if (!session?.lsAddress || !session?.csrfToken) return;

    const remaining = [];
    for (const item of queue) {
      if (item.kind === "prod_incident" || (["ci", "deploy"].includes(item.kind) && !item.workspace)) continue;
      try {
        const created = await createAntigravityConversation(item, session);
        const convId = created?.conversation?.id || "unknown";
        logLine(
          "INFO",
          `Drained queued task kind=${item.kind} run=${item.runId} -> conversation=${convId}`
        );
        if (BOT_TOKEN && ALLOWED_CHAT_ID) {
          const label = formatTaskLabel(item);
          await sendTelegramHtml(
            `🤖 <b>Antigravity đã đồng bộ phiên và tiếp nhận ${escapeHtml(label)}!</b>\n` +
              `• Hội thoại: <code>${escapeHtml(convId)}</code>`,
            {
              ...(item.chatId ? { chat_id: item.chatId } : {}),
              ...(item.threadId ? { message_thread_id: Number(item.threadId) } : {}),
            }
          ).catch(() => {});
        }
      } catch (err) {
        if (err.code === "ANTIGRAVITY_OFFLINE") {
          markSessionStale(session, err.message);
        }
        logLine("WARN", `Failed draining queued task run=${item.runId}: ${err.message}`);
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
  })().finally(() => {
    activeQueueDrain = null;
  });
  return activeQueueDrain;
}

async function isAntigravityRunning() {
  if (process.platform === "win32") {
    const res = await execCmd(
      "powershell",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "if (Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue) { 'RUNNING' }",
      ],
      4000
    );
    if (!res.ok) return false;
    return res.stdout.includes("RUNNING");
  }
  return false;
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

function resolveAgyCliExe() {
  if (fs.existsSync(AGY_CLI_EXE)) return AGY_CLI_EXE;
  return process.platform === "win32" ? "agy.exe" : "agy";
}

async function dispatchToAntigravity(item, { quietAck = false } = {}) {
  const label = formatTaskLabel(item);
  const threadExtra = {
    ...(item.chatId ? { chat_id: item.chatId } : {}),
    ...(item.threadId ? { message_thread_id: Number(item.threadId) } : {}),
  };

  try {
    const { promptText } = buildAntigravityTask(item);
    const agyExe = resolveAgyCliExe();
    const cwd = item.workspace || ROOT_DIR;
    const args = [
      "--dangerously-skip-permissions",
      "--output-format",
      "text",
      "--print-timeout",
      "30m",
    ];
    if (AGY_CLI_MODEL) {
      args.push("--model", AGY_CLI_MODEL);
    }
    args.push(`-p=${promptText}`);

    const child = spawn(agyExe, args, {
      cwd,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk) => {
      if (stdout.length < 32000) stdout += chunk.toString("utf8");
    });
    child.stderr?.on("data", (chunk) => {
      if (stderr.length < 16000) stderr += chunk.toString("utf8");
    });

    logLine(
      "INFO",
      `Spawned agy CLI (PID=${child.pid}) for ${label} by ${item.requestedBy} in ${cwd}`
    );

    if (!quietAck) {
      await sendTelegramHtml(
        `⏳ Đang xử lý qua CLI: <b>${escapeHtml(label)}</b>...`,
        threadExtra
      ).catch(() => {});
    }

    child.on("error", async (err) => {
      logLine("ERROR", `agy CLI spawn error for ${label}: ${err.message || err}`);
      if (["ci", "deploy"].includes(item.kind) && item.id) {
        const current = loadRepair(item.id);
        if (current?.status === "running") {
          await finishRepair(
            item.id,
            item.version,
            `Không chạy được Antigravity CLI (${err.message || err}).`
          ).catch(() => {});
        }
        return;
      }
      await sendTelegramHtml(
        `❌ <b>Không chạy được Antigravity CLI</b>\n` +
          `• Tác vụ: <code>${escapeHtml(label)}</code>\n` +
          `• Lỗi: <code>${escapeHtml(err.message || String(err))}</code>`,
        threadExtra
      ).catch(() => {});
    });

    child.on("close", async (code) => {
      logLine("INFO", `agy CLI exited code=${code} for ${label}`);
      if (["ci", "deploy"].includes(item.kind) && item.id) {
        const current = loadRepair(item.id);
        if (current?.status === "running") {
          const fallbackMsg =
            stdout.trim().slice(-3000) ||
            stderr.trim().slice(-1500) ||
            `Antigravity CLI kết thúc (code=${code}).`;
          await finishRepair(item.id, item.version, fallbackMsg).catch(() => {});
        }
        return;
      }
      if (code !== 0) {
        const detail = (stderr.trim() || stdout.trim() || `exit code ${code}`).slice(-1200);
        await sendTelegramHtml(
          `⚠️ <b>Antigravity CLI dừng với mã lỗi ${code}</b>\n` +
            `• Tác vụ: <code>${escapeHtml(label)}</code>\n` +
            `<blockquote expandable>${escapeHtml(detail)}</blockquote>`,
          threadExtra
        ).catch(() => {});
      }
    });

    return true;
  } catch (err) {
    logLine("ERROR", `Failed to dispatch via agy CLI: ${err.message || err}`);
    await sendTelegramHtml(
      `❌ <b>Không gọi được Antigravity CLI</b>\n` +
        `• Tác vụ: <code>${escapeHtml(label)}</code>\n` +
        `• Lỗi: <code>${escapeHtml(err.message || String(err))}</code>`,
      threadExtra
    ).catch(() => {});
    return false;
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
  const agyCli = resolveAgyCliExe();
  const agyStatus = fs.existsSync(agyCli)
    ? `CLI ready (${path.basename(agyCli)})`
    : `CLI fallback (${agyCli})`;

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

  const failedRun = runs.find((r) => r.conclusion === "failure" &&
    ["CI Gate", "Deploy Production"].includes(r.workflowName));
  const keyboard = [];
  if (failedRun) {
    const kind = failedRun.workflowName === "Deploy Production" ? "deploy" : "ci";
    const callback = `fix_run:${failedRun.databaseId}:${kind}`;
    keyboard.push([
      { text: "🔧 Fix bằng Antigravity", callback_data: callback },
      { text: "🔧 Fix bằng Codex", callback_data: `${callback}:codex` },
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

async function handleFixCommand(explicitRunId, userName, threadId, runner = "antigravity", deliveryAuthorized = false) {
  let runId = (explicitRunId || "").replace(/^#/, "").trim();
  const extra = threadId ? { message_thread_id: Number(threadId) } : {};

  if (!runId) {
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
        "databaseId,workflowName,status,conclusion,headSha,headBranch,event,url",
      ],
      12000
    );
    if (!res.ok) {
      await sendTelegramHtml("❌ Không đọc được lịch sử GitHub Actions.", extra);
      return;
    }
    const runs = JSON.parse(res.stdout || "[]").filter(
      (run) => ["CI Gate", "Deploy Production"].includes(run.workflowName) &&
        ["master", "main"].includes(run.headBranch) && run.event !== "pull_request"
    );
    const latestRun = runs[0];
    if (latestRun && latestRun.conclusion === "success") {
      await sendTelegramHtml(
        `✅ <b>Run mới nhất đã PASS</b>\n\n` +
          `🔁 <b>Workflow</b>\n<a href="${escapeHtml(latestRun.url)}">#${latestRun.databaseId}</a> ${escapeHtml(latestRun.workflowName)} (<code>${escapeHtml((latestRun.headSha || "").slice(0, 7))}</code>)\n\n` +
          `💡 Kiểm tra run lỗi cũ bằng <code>/${runner === "codex" ? "fixcodex" : "fix"} &lt;run_id&gt;</code>.`,
        extra
      );
      return;
    }
    const failed = runs.filter((r) => r.conclusion === "failure");
    if (!failed.length) {
      await sendTelegramHtml(
        "✅ Không có GitHub Actions run nào đang lỗi gần đây!",
        extra
      );
      return;
    }
    runId = String(failed[0].databaseId);
  }

  if (!/^\d+$/.test(runId)) {
    await sendTelegramHtml(
      "⚠️ Run ID không hợp lệ. Dùng <code>/fix [id]</code> hoặc <code>/fixcodex [id]</code>.",
      extra
    );
    return;
  }

  await dispatchRepair({ runId, runner, requestedBy: userName, threadId, deliveryAuthorized });
}

const activeRepairs = new Set();
const repairOperations = new Set();

function loadRepair(id) {
  if (!/^[a-f0-9]{16}$/.test(id || "")) return null;
  const session = readJsonSafe(path.join(REPAIR_DIR, `${id}.json`));
  const stopped = readJsonSafe(path.join(REPAIR_DIR, `${id}.stop.json`));
  return session && stopped?.version >= session.version
    ? { ...session, status: "paused", version: stopped.version } : session;
}

function listRepairs() {
  if (!fs.existsSync(REPAIR_DIR)) return [];
  return fs
    .readdirSync(REPAIR_DIR)
    .filter((name) => /^[a-f0-9]{16}\.json$/.test(name))
    .map((name) => loadRepair(name.replace(/\.json$/, "")))
    .filter(Boolean);
}

function findRepair(repair, threadId) {
  return listRepairs().find(
    (session) =>
      session?.runId === repair.runId &&
      session.attempt === repair.attempt &&
      String(session.threadId || "") === String(threadId || "")
  );
}

function saveRepair(session) {
  const target = path.join(REPAIR_DIR, `${session.id}.json`);
  const staging = `${target}.${process.pid}.tmp`;
  writeJsonSafe(staging, session);
  fs.renameSync(staging, target);
}

function changeRepair(session, status, fields = {}) {
  const next = { ...session, approval: null, ...fields, status, version: session.version + 1 };
  saveRepair(next);
  return next;
}

// Report/round/check CLI calls run in separate processes from the polling bridge.
async function withRepairLock(id, operation) {
  const lock = path.join(REPAIR_DIR, `${id}.lock`);
  fs.mkdirSync(lock);
  try { return await operation(); }
  finally { fs.rmdirSync(lock); }
}

function currentAutomaticRepair(id, version) {
  const session = loadRepair(id);
  if (!session?.automatic || session.status !== "running" || session.version !== version) {
    throw new Error("Phiên đã đổi hoặc dừng; không tiếp tục thao tác.");
  }
  return session;
}

async function checkRepairCommit(session) {
  const git = (args, timeout) => repairCommand(session, "git", args, timeout);
  let state = await repairGitState(session);
  if (state.branch !== session.fixBranch) throw new Error("Nhánh sửa đã thay đổi.");
  currentAutomaticRepair(session.id, session.version);
  if (!state.clean) {
    await git(["add", "-A", "--", "."]);
    await git(["diff", "--cached", "--check"]);
    await git(["commit", "-m", `fix(ci): repair run ${session.runId}`], 120000);
    state = await repairGitState(session);
  }
  if (!state.clean || !state.ahead) throw new Error("Chưa có commit sửa sạch để kiểm tra.");
  const [workflow, changed] = await Promise.all([
    git(["show", `${state.sha}:.github/workflows/ci-gate.yml`]),
    git(["diff", "--name-only", session.baseSha, state.sha, "--"]),
  ]);
  const jobs = repairJobs(workflow, changed.split(/\r?\n/).filter(Boolean));
  currentAutomaticRepair(session.id, session.version);
  const launcher = path.join(session.workspace, "scripts", "fast-preflight.mjs");
  await repairCommand(session, process.execPath, [launcher, "--base", session.baseSha], 10 * 60_000);
  const final = await repairGitState(session);
  currentAutomaticRepair(session.id, session.version);
  if (!final.clean || final.sha !== state.sha || final.branch !== state.branch) {
    throw new Error("Worktree thay đổi trong lúc kiểm tra. Kết quả CI không còn hợp lệ.");
  }
  return { sha: final.sha, jobs };
}

async function repairCommand(session, file, args, timeout) {
  const result = await execCmd(file, args, timeout, session.workspace);
  if (!result.ok) {
    const error = new Error(`${path.basename(file)} · mã ${result.code || "lỗi"}`);
    const combined = `${result.stderr || ""}\n${result.stdout || ""}`;
    error.failedSteps = combined
      .split(/\r?\n/)
      .filter((line) =>
        /^Local CI failed step (changes|auth-service|frontend|compose|localmate-workflows|api-contract): /.test(line) ||
        /^\[fast-preflight\] ✖ (?:FAILED|Blocked):? /.test(line)
      )
      .slice(0, 5)
      .map((line) => line.slice(0, 180));
    error.details = combined.slice(-6000);
    throw error;
  }
  return result.stdout;
}

async function repairGitState(session) {
  const git = (args) => repairCommand(session, "git", args);
  const [sha, branch, changes, commits] = await Promise.all([
    git(["rev-parse", "HEAD"]),
    git(["branch", "--show-current"]),
    git(["status", "--porcelain"]),
    session.baseSha ? git(["rev-list", "--count", `${session.baseSha}..HEAD`]) : "0",
  ]);
  return { sha, branch, changes, clean: !changes, ahead: Number(commits) > 0 };
}

function sendRepairCard(session, message, replyMarkup = repairActions(session, GITHUB_REPO)) {
  const name = session.runner === "codex" ? "Codex" : "Antigravity";
  return sendTelegramHtml(
    `<b>${name} · Run #${session.runId} · lần ${session.attempt}</b>\n\n${escapeHtml(message.slice(0, 3400))}`,
    {
      ...(session.threadId ? { message_thread_id: Number(session.threadId) } : {}),
      reply_markup: replyMarkup,
    },
  );
}

async function finishRepair(id, version, message) {
  const session = loadRepair(id);
  if (!session || session.status !== "running" || session.version !== version) return false;
  if (session.automatic) {
    const { text, result } = parseRepairResult(message);
    const state = await repairGitState(session);
    let status = "blocked";
    let banner = "⚠️ Cần xử lý blocker hoặc bổ sung bằng chứng.";
    if (result?.status === "ready" && !session.deliveryAuthorized && state.clean && state.ahead &&
        state.branch === session.fixBranch && state.sha === session.verifiedSha) {
      status = "ready";
      banner = `✅ Local CI đạt trên ${state.sha.slice(0, 12)} · vòng ${repairRoundLabel(session.repairRound)}.`;
    } else if (result?.status === "resolved" && state.clean && !state.ahead) {
      status = "resolved";
      banner = "✅ Nhánh đích đã xử lý sự cố, không cần bản sửa mới.";
    } else if (result?.status === "exhausted" && session.repairRound >= MAX_REPAIR_ROUNDS) {
      status = "exhausted";
      banner = `⛔ Chưa deploy thành công sau ${MAX_REPAIR_ROUNDS - 1} lần retry; giữ phiên để kiểm tra blocker.`;
    } else if (result?.status === "deployed" && session.deliveryAuthorized &&
        state.clean && state.sha === session.verifiedSha && state.branch === session.fixBranch &&
        /^[a-f0-9]{40}$/.test(result.sha || "") && /^\d+$/.test(String(result.runId)) &&
        Number.isSafeInteger(result.pr) && result.pr > 0) {
      const [prText, runText, jobsText, logs] = await Promise.all([
        repairCommand(session, "gh", ["pr", "view", String(result.pr), "-R", GITHUB_REPO,
          "--json", "state,headRefOid,headRefName,baseRefName,mergeCommit"]),
        repairCommand(session, "gh", ["api", `repos/${GITHUB_REPO}/actions/runs/${result.runId}`]),
        repairCommand(session, "gh", ["api", `repos/${GITHUB_REPO}/actions/runs/${result.runId}/jobs?per_page=100`]),
        repairCommand(session, "gh", ["run", "view", String(result.runId), "-R", GITHUB_REPO, "--log"], 30000),
      ]);
      const run = JSON.parse(runText);
      if (verifiedRepairDeployment(session, result, JSON.parse(prText), run, JSON.parse(jobsText), logs, GITHUB_REPO)) {
        status = "deployed";
        banner = `✅ Deploy Production đạt cho ${result.sha.slice(0, 12)}.\n${run.html_url}`;
      }
    }
    const next = changeRepair(session, status, { dirty: !state.clean, ahead: state.ahead,
      lastReport: text.slice(0, 3200), outcome: result });
    await sendTelegramHtml(formatRepairReportHtml(next, escapeHtml(banner), next.lastReport), {
      ...(next.threadId ? { message_thread_id: Number(next.threadId) } : {}),
      reply_markup: repairActions(next, GITHUB_REPO),
    });
    return true;
  }
  const state = await repairGitState(session).catch(() => null);
  let status = "unverified";
  let dirty = state ? !state.clean : false;
  let ahead = state ? state.ahead : false;
  let bannerHtml = "🔎 <b>Chưa chạy Fast Preflight cho commit sẽ push.</b>";

  if (session.autoFix) {
    const step = evaluateAutoFixStep(session, {
      phase: "agent_done",
      clean: state ? state.clean : true,
      ahead: state ? state.ahead : false,
    });
    if (step.action === "stop_resolved") {
      const resolved = changeRepair(session, "resolved", {
        autoFix: false,
        dirty: false,
        ahead: false,
        verifiedSha: null,
        lastReport: message.slice(0, 3200),
      });
      const html = formatRepairReportHtml(
        resolved,
        `✅ <b>Auto-Fix (${step.attempt}/${step.maxAttempts}) — Không có thay đổi cục bộ cần push</b> (đã có trên nhánh đích hoặc gặp blocker ngoài).`,
        resolved.lastReport
      );
      await sendTelegramHtml(html, {
        ...(resolved.threadId ? { message_thread_id: Number(resolved.threadId) } : {}),
        reply_markup: repairActions(resolved, GITHUB_REPO),
      });
      return true;
    }

    const pending = changeRepair(session, "auto_verify_pending", {
      dirty,
      ahead,
      verifiedSha: null,
      lastReport: message.slice(0, 3200),
    });
    const html = formatRepairReportHtml(
      pending,
      `🤖 <b>Auto-Fix (${step.attempt}/${step.maxAttempts}) — Đã sửa xong, đang tự động commit, chạy Fast Preflight &amp; push PR...</b>`,
      pending.lastReport
    );
    await sendTelegramHtml(html, {
      ...(pending.threadId ? { message_thread_id: Number(pending.threadId) } : {}),
    });
    return true;
  }

  if (state && state.clean && !state.ahead) {
    status = "resolved";
    dirty = false;
    ahead = false;
    bannerHtml = "✅ <b>Không phát sinh thay đổi cục bộ cần push</b> (nhánh đích có thể đã có bản sửa hoặc đang chờ bước ngoài).";
  } else if (state && !state.clean) {
    bannerHtml = "🛠 <b>Đã sửa cục bộ (chưa commit)</b> — bấm <i>Commit cục bộ &amp; kiểm tra</i> để chạy Fast Preflight.";
  } else if (state && state.clean && state.ahead) {
    bannerHtml = `🔎 <b>Đã có commit cục bộ (<code>${escapeHtml(state.sha.slice(0, 7))}</code>)</b> — cần chạy Fast Preflight trước khi push.`;
  }

  const next = changeRepair(session, status, {
    dirty,
    ahead,
    verifiedSha: null,
    lastReport: message.slice(0, 3200),
  });
  const html = formatRepairReportHtml(next, bannerHtml, next.lastReport);
  await sendTelegramHtml(html, {
    ...(next.threadId ? { message_thread_id: Number(next.threadId) } : {}),
    reply_markup: repairActions(next, GITHUB_REPO),
  });
  return true;
}

async function startRepairAgent(session) {
  if (session.runner === "antigravity") {
    if (!await dispatchToAntigravity(session, { quietAck: true })) {
      await finishRepair(session.id, session.version, "Antigravity chưa nhận được yêu cầu. Bạn có thể gửi lại.");
    }
    return;
  }
  const commonDir = session.automatic
    ? await repairCommand(session, "git", ["rev-parse", "--path-format=absolute", "--git-common-dir"]) : null;
  void runCodexRepair(session.workspace, repairPrompt(session, GITHUB_REPO), process.env.CODEX_EXE,
    { timeoutMs: session.automatic ? 2 * 60 * 60_000 : 30 * 60_000,
      writableRoots: session.automatic ? [REPAIR_DIR, commonDir] : [] })
    .then((result) => withRepairLock(session.id, () => finishRepair(session.id, session.version, result || "Codex đã kết thúc, chưa đủ bằng chứng.")))
    .catch(() => withRepairLock(session.id, () => finishRepair(session.id, session.version, "Phiên Codex gặp lỗi hoặc hết thời gian. Giữ nguyên worktree để kiểm tra.")))
    .catch(() => logLine("WARN", `Could not report repair session ${session.id}`));
}

async function handleRepairAction(cq, request) {
  const userId = String(cq.from?.id || "");
  const session = loadRepair(request.id);
  const reject = (text) => telegramApi("answerCallbackQuery", { callback_query_id: cq.id, text, show_alert: true });
  if (!canRepair(cq.message?.chat, userId) || !session ||
      String(session.threadId || "") !== String(cq.message?.message_thread_id || "")) {
    await reject("Phiên sửa không có sẵn cho cuộc hội thoại này.");
    return;
  }
  if (session.version !== request.version || repairOperations.has(session.id)) {
    if (!(session.automatic && session.status === "running" && request.action === "pause" && session.version === request.version)) {
      await reject("Thao tác này đã cũ hoặc đang xử lý. Hãy dùng báo cáo mới nhất.");
      return;
    }
  }
  await telegramApi("answerCallbackQuery", { callback_query_id: cq.id });
  if (session.automatic && session.status === "running" && request.action === "pause") {
    // A separate stop marker stays writable while a CLI check holds the session lock.
    writeJsonSafe(path.join(REPAIR_DIR, `${session.id}.stop.json`), { version: session.version + 1 });
    await sendRepairCard(loadRepair(session.id), "⏸ Đã yêu cầu dừng. Check/lệnh đang chạy có thể kết thúc; không bắt đầu bước mới. Thao tác từ xa đã gửi có thể vẫn tiếp tục trên GitHub.");
    return;
  }
  repairOperations.add(session.id);
  void withRepairLock(session.id, () => processRepairAction(session, request.action, userId))
    .catch(async (error) => {
      const current = loadRepair(session.id) || session;
      await sendRepairCard(current, `⚠️ ${error.message}`);
    })
    .catch(() => logLine("WARN", `Could not report repair action for ${session.id}`))
    .finally(() => repairOperations.delete(session.id));
}

async function processRepairAction(session, action, userId) {
  const latest = loadRepair(session.id);
  if (latest?.version !== session.version) throw new Error("Thao tác đã cũ. Dùng báo cáo mới nhất.");
  const runGit = (args, timeout) => repairCommand(session, "git", args, timeout);
  const state = await repairGitState(session);
  if (state.branch !== session.fixBranch) throw new Error("Nhánh sửa đã thay đổi. Hãy kiểm tra lại worktree.");
  if (action === "diff") {
    const stats = await runGit(["diff", "--stat", session.baseSha, "--"]);
    await sendRepairCard(session, [`Worktree: ${session.workspace}`, stats, state.changes].filter(Boolean).join("\n\n"));
    return;
  }
  if (["running", "published", "deployed"].includes(session.status) ||
      (session.status === "paused" && action !== "continue") ||
      (session.status === "resolved" && !["continue", "diff"].includes(action))) {
    throw new Error(session.status === "resolved"
      ? "Phiên này chưa có thay đổi cục bộ cần kiểm tra hoặc push."
      : "Thao tác này không phù hợp với trạng thái hiện tại.");
  }
  if (action === "pause") {
    await sendRepairCard(changeRepair(session, "paused", { verifiedSha: null }), "⏸ Đã tạm dừng. Bản sửa được giữ trong worktree.");
    return;
  }
  if (action === "cancel") {
    await sendRepairCard(changeRepair(session, session.status), "Đã hủy xác nhận push.");
    return;
  }
  if (action === "continue") {
    if (session.automatic && session.repairRound >= MAX_REPAIR_ROUNDS) {
      throw new Error(`Đã dùng hết ${MAX_REPAIR_ROUNDS - 1} lần retry; cần xử lý blocker hoặc bắt đầu phiên mới.`);
    }
    const running = changeRepair(session, "running", { verifiedSha: null });
    await sendRepairCard(running, "⏳ Đang tiếp tục sửa trên worktree hiện tại.").catch(() => {});
    await startRepairAgent(running);
    return;
  }
  if (action === "deliver") {
    if (!session.automatic || session.deliveryAuthorized || session.repairRound >= MAX_REPAIR_ROUNDS) {
      throw new Error("Phiên không hỗ trợ tự động deploy hoặc đã được cấp quyền.");
    }
    const running = changeRepair(session, "running", {
      deliveryAuthorized: true, authorizedBy: userId, authorizedAt: new Date().toISOString(),
    });
    await sendRepairCard(running, "⏳ Đã nhận quyền push nhánh sửa → PR → deploy production theo bảo vệ GitHub; sẽ tiếp tục đến khi deploy thành công hoặc gặp blocker bên ngoài.");
    await startRepairAgent(running);
    return;
  }
  if (action === "review" || action === "push") {
    if (!canPublishRepair(session, state)) {
      const next = changeRepair(session, "unverified", { dirty: !state.clean, verifiedSha: null });
      await sendRepairCard(next, "Commit hoặc worktree đã thay đổi. Cần chạy lại CI trước khi push.");
      return;
    }
    if (action === "review") {
      const approval = changeRepair(session, "ready", { approval: { sha: state.sha, userId } });
      await sendRepairCard(approval, `Push commit ${state.sha.slice(0, 12)} lên nhánh ${state.branch}? Nếu đủ quy tắc CI bắt buộc, bot sẽ mở PR và bật tự merge khi GitHub CI xanh.`, {
        inline_keyboard: [[
          { text: "✅ Xác nhận push", callback_data: `repair:${approval.id}:${approval.version}:push` },
          { text: "↩️ Hủy xác nhận", callback_data: `repair:${approval.id}:${approval.version}:cancel` },
        ]],
      });
      return;
    }
    if (session.approval?.userId !== userId || session.approval.sha !== state.sha) {
      throw new Error("Push cần được xác nhận từ nút duyệt bởi cùng người yêu cầu.");
    }
    const origin = await runGit(["remote", "get-url", "--push", "origin"]);
    const remote = /^(?:https:\/\/github\.com\/|git@github\.com:)([^\/]+\/[^\/]+?)(?:\.git)?\/?$/.exec(origin);
    if (remote?.[1].toLowerCase() !== GITHUB_REPO.toLowerCase()) throw new Error("Remote push không trùng repo của phiên sửa.");
    await runGit(["push", "origin", `${state.sha}:refs/heads/${state.branch}`], 30 * 60_000);
    const published = changeRepair(session, "published");
    let result;
    let prUrl = null;
    try {
      const queued = await queueProtectedMerge(published, state.sha);
      result = queued.message;
      prUrl = queued.prUrl || null;
    } catch {
      result = "Chưa đăng ký được auto-merge. Bạn có thể kiểm tra PR bằng nút bên dưới.";
    }
    const finalPublished = prUrl ? (saveRepair({ ...published, prUrl }), { ...published, prUrl }) : published;
    await sendRepairCard(finalPublished, `✅ Đã push ${state.branch}.\n${result}`);
    return;
  }

  const running = changeRepair(session, "running", { verifiedSha: null });
  await sendRepairCard(running, action === "prepare" ? "⏳ Đang tạo commit cục bộ và chạy Fast Preflight." : "⏳ Đang chạy Fast Preflight.").catch(() => {});
  try {
    if (!state.clean && action === "prepare") {
      await runGit(["add", "-A", "--", "."]);
      await runGit(["diff", "--cached", "--check"]);
      await runGit(["commit", "-m", `fix(ci): repair run ${session.runId}`], 120000);
    }
    const candidate = await repairGitState(session);
    if (!candidate.clean || !candidate.ahead || candidate.branch !== session.fixBranch) {
      throw new Error("Cần một commit sửa lỗi trên nhánh riêng và worktree sạch trước khi chạy Fast Preflight.");
    }
    const preflightScript = fs.existsSync(path.join(session.workspace, "scripts", "fast-preflight.mjs"))
      ? path.join(session.workspace, "scripts", "fast-preflight.mjs")
      : path.join(ROOT_DIR, "scripts", "fast-preflight.mjs");
    await repairCommand(session, process.execPath, [preflightScript], 10 * 60_000);
    const result = await repairGitState(session);
    if (!result.clean || result.sha !== candidate.sha || result.branch !== candidate.branch) {
      throw new Error("Worktree đã thay đổi khi chạy Fast Preflight. Cần xác minh lại.");
    }
    const ready = changeRepair(running, "ready", { verifiedSha: result.sha, dirty: false });
    await sendRepairCard(ready, `✅ Fast Preflight đã đạt cho commit ${result.sha.slice(0, 12)}. Có thể duyệt push nhánh sửa.`).catch(
      () => logLine("WARN", `Could not report verified repair ${ready.id}`)
    );
  } catch (error) {
    const result = await repairGitState(session).catch(() => null);
    const failedSteps = error.failedSteps || [];
    const next = changeRepair(running, "unverified", { dirty: result ? !result.clean : !state.clean, failedSteps });
    await sendRepairCard(next, `❌ Chưa thể push. ${error.message}\n${failedSteps.join("\n")}\nBạn có thể tiếp tục sửa hoặc chạy lại Fast Preflight.`);
  }
}

async function queueProtectedMerge(session, sha) {
  if (session.branch !== "master" || !/^fix\/telegram-run-/.test(session.fixBranch)) {
    return { message: "Bạn có thể mở PR từ nút bên dưới.", prUrl: null };
  }
  const gh = (args) => repairCommand(session, "gh", args, 30000);
  const api = (resource) => gh(["api", `repos/${GITHUB_REPO}${resource}`]).then(JSON.parse);
  const [repo, rules] = await Promise.all([api(""), api("/rules/branches/master")]);
  if (!repo.allow_auto_merge || !rules.some((rule) => rule.type === "pull_request") ||
      !rules.some((rule) => rule.type === "required_status_checks" &&
        rule.parameters?.strict_required_status_checks_policy &&
        rule.parameters.required_status_checks?.some((check) =>
          check.context === "CI Required" && check.integration_id === 15368))) {
    return { message: "GitHub chưa bắt buộc CI Required cho master. Bạn có thể mở PR từ nút bên dưới.", prUrl: null };
  }
  const pr = await gh(["pr", "list", "-R", GITHUB_REPO, "--state", "open", "--head", session.fixBranch,
    "--base", "master", "--json", "url,headRefOid,isCrossRepository,autoMergeRequest"]).then(JSON.parse);
  const existing = pr.find((entry) => !entry.isCrossRepository && entry.headRefOid === sha);
  if (pr.length > 0 && !existing) throw new Error("PR hiện có không khớp SHA đã kiểm tra.");
  const url = existing?.url || await gh(["pr", "create", "-R", GITHUB_REPO, "--base", "master",
    "--head", session.fixBranch, "--title", `fix(ci): repair run ${session.runId}`,
    "--body", `Bản sửa CI/CD cho run #${session.runId}. Fast Preflight đã đạt trên commit ${sha}.`]);
  const prUrl = new URL(url);
  if (prUrl.origin !== "https://github.com" || !/\/pull\/\d+$/.test(prUrl.pathname) ||
      !prUrl.pathname.toLowerCase().startsWith(`/${GITHUB_REPO.toLowerCase()}/pull/`)) {
    throw new Error("GitHub chưa trả link PR.");
  }
  if (!existing?.autoMergeRequest) {
    await gh(["pr", "merge", url, "-R", GITHUB_REPO, "--auto", "--squash", "--match-head-commit", sha]);
  }
  return { message: `GitHub đã nhận yêu cầu auto-merge theo CI Required. PR: ${url}`, prUrl: url };
}

async function dispatchRepair({ runId, kind, runner, requestedBy, threadId, autoFix = false, deliveryAuthorized = false }) {
  const extra = threadId ? { message_thread_id: Number(threadId) } : {};
  const report = (text) => sendTelegramHtml(text, extra).catch(
    () => logLine("WARN", `Could not send repair status for run=${runId}`)
  );
  const runEndpoint = ["api", `repos/${GITHUB_REPO}/actions/runs/${runId}`];
  let run;
  for (let read = 0; read < 3; read += 1) {
    const response = await execCmd("gh", runEndpoint);
    if (!response.ok) break;
    run = JSON.parse(response.stdout);
    if (run.status === "completed" || read === 2) break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  if (!run) {
    await report(`❌ Không đọc được trạng thái GitHub Actions của run #${runId}.`);
    return;
  }
  if (run.status !== "completed") {
    await report(`⏳ Run #${runId} đang chạy. Có thể bấm Fix khi GitHub đã ghi kết quả.`);
    return;
  }
  const repair = verifiedFailure(run, GITHUB_REPO, runId, kind);
  if (!repair) {
    await report(`ℹ️ Run #${runId} không còn lỗi hoặc không thuộc luồng CI/CD được phép sửa.`);
    return;
  }

  const key = `${repair.runId}:${repair.attempt}`;
  const repairThread = threadId || process.env.TELEGRAM_THREAD_ID || null;
  const existing = findRepair(repair, repairThread);
  if (existing) {
    if (deliveryAuthorized && existing.automatic && !existing.deliveryAuthorized &&
        !["running", "published", "deployed", "resolved"].includes(existing.status)) {
      await withRepairLock(existing.id, () => processRepairAction(existing, "deliver", requestedBy));
      return;
    }
    if (existing.status === "running" && isQueuedTask(existing.runId, existing.kind)) {
      await drainPendingQueue(getCurrentSession());
      if (!isQueuedTask(existing.runId, existing.kind)) {
        return;
      }
      const ideRunning = await isAntigravityRunning();
      await sendRepairCard(
        existing,
        ideRunning
          ? "⏳ Phiên sửa đang nằm trong hàng chờ vì Antigravity chưa đồng bộ phiên kết nối mới (hãy mở hoặc gửi 1 lượt chat trong Antigravity để tự chạy)."
          : "⏳ Phiên sửa đang nằm trong hàng chờ mở Antigravity."
      );
      return;
    }
    await sendRepairCard(existing, "Phiên sửa của run này đã có worktree. Chọn thao tác bên dưới để xử lý tiếp.");
    return;
  }
  if (activeRepairs.has(key) || checkCooldown(key, DEDUPE_MS)) {
    await report(`⏳ Run #${runId} · lần ${repair.attempt} đã được gửi xử lý.`);
    return;
  }
  activeRepairs.add(key);
  const name = runner === "codex" ? "Codex" : "Antigravity";
  const label = `<b>${name} · Run #${runId} · lần ${repair.attempt}</b>`;
  try {
    repair.workspace = await prepareRepairWorktree(ROOT_DIR, repair, execCmd);
  } catch (error) {
    activeRepairs.delete(key);
    recentTriggers.delete(key);
    await report(`❌ ${label}\n${escapeHtml(error.message)}`);
    return;
  }
  try {
    const state = await repairGitState(repair);
    const session = {
      ...repair, id: randomBytes(8).toString("hex"), version: 1, status: "running",
      baseSha: state.sha, fixBranch: state.branch, runner, requestedBy,
      threadId: repairThread,
      autoFix: Boolean(autoFix),
      autoFixAttempt: autoFix ? 1 : 0,
      autoFixMaxAttempts: MAX_AUTO_FIX_ATTEMPTS,
      automatic: !autoFix, repairRound: 0, deliveryAuthorized, bridgeScript: SCRIPT_PATH,
      ...(deliveryAuthorized ? { authorizedBy: requestedBy, authorizedAt: new Date().toISOString() } : {}),
    };
    saveRepair(session);
    await sendRepairCard(session, autoFix
      ? `🤖 Auto-Fix (lần 1/${MAX_AUTO_FIX_ATTEMPTS}) — Đang tự động sửa trong worktree riêng.`
      : deliveryAuthorized
      ? `⏳ Đang sửa → CI → PR → deploy production; tối đa ${MAX_REPAIR_ROUNDS - 1} lần retry, giữ bảo vệ GitHub.`
      : "⏳ Đang sửa → commit cục bộ → CI local; không push/deploy.").catch(() => {});
    await startRepairAgent(session);
  } catch (error) {
    recentTriggers.delete(key);
    await report(`❌ ${label}\n${escapeHtml(error.message)}`);
  } finally {
    activeRepairs.delete(key);
  }
}

// ============================================================
// CLI one-shot modes
// ============================================================
const args = process.argv.slice(2);

if (["--repair-round", "--repair-check", "--repair-state"].includes(args[0])) {
  const [mode, id, version] = args;
  if (!/^[a-f0-9]{16}$/.test(id || "") || !/^[1-9]\d{0,8}$/.test(version || "")) process.exit(2);
  try {
    await withRepairLock(id, async () => {
      const session = currentAutomaticRepair(id, Number(version));
      if (mode === "--repair-state") {
        const state = await repairGitState(session);
        if (!session.deliveryAuthorized || !state.clean || state.sha !== session.verifiedSha || state.branch !== session.fixBranch) {
          throw new Error("Chưa có quyền phát hành hoặc HEAD không còn là commit sạch đã kiểm tra.");
        }
        console.log(JSON.stringify({ status: session.status, round: session.repairRound,
          deliveryAuthorized: session.deliveryAuthorized, verifiedSha: session.verifiedSha }));
        return;
      }
      if (mode === "--repair-round") {
        if (!Number.isInteger(session.repairRound) || session.repairRound < 0 || session.repairRound >= MAX_REPAIR_ROUNDS) {
          throw new Error(`Đã hết ${MAX_REPAIR_ROUNDS - 1} lần retry; dừng và báo cáo blocker.`);
        }
        saveRepair({ ...session, repairRound: session.repairRound + 1, verifiedSha: null });
        console.log(`Repair round ${session.repairRound + 1}/${MAX_REPAIR_ROUNDS}`);
        return;
      }
      if (!(session.repairRound > 0) || session.checkedRound === session.repairRound) {
        throw new Error("Cần dành vòng sửa mới trước khi kiểm tra lại.");
      }
      // Consume this verification before running commands, including failed/aborted attempts.
      const checking = { ...session, checkedRound: session.repairRound, verifiedSha: null };
      saveRepair(checking);
      try {
        const result = await checkRepairCommit(checking);
        saveRepair({ ...checking, verifiedSha: result.sha, verifiedJobs: result.jobs, failedSteps: [] });
        console.log(`Local CI PASS ${result.sha} (${result.jobs.join(", ")}); GitHub still enforces all required jobs/reviews.`);
      } catch (error) {
        saveRepair({ ...checking, failedSteps: error.failedSteps || [] });
        if (error.details) console.error(error.details);
        throw error;
      }
    });
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
  process.exit(0);
}

if (args[0] === "--ensure-running") {
  try {
    const session = saveLiveSessionFromEnv();
    if (!session) {
      logLine("DEBUG", "--ensure-running invoked without ANTIGRAVITY_LS_ADDRESS/CSRF_TOKEN in env");
    }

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

      if (session && fs.existsSync(QUEUE_FILE)) {
        await drainPendingQueue(session);
      }
    }
  } catch {
    // Keep SessionStart hook non-blocking
  }
  process.stdout.write("{}\n");
  process.exit(0);
}

if (args[0] === "--repair-report") {
  const [, id, version, ...report] = args;
  if (!BOT_TOKEN || !ALLOWED_CHAT_ID || !/^[a-f0-9]{16}$/.test(id || "") || !/^[1-9]\d{0,8}$/.test(version || "") || report.length === 0) {
    process.exit(2);
  }
  let reportText = "";
  if (report[0] === "--file" && report[1]) {
    reportText = fs.readFileSync(report[1], "utf8").trim();
  } else if (report.length === 1 && report[0] === "-") {
    reportText = fs.readFileSync(0, "utf8").trim();
  } else {
    reportText = report.join(" ").replace(/\\n/g, "\n").trim();
  }
  if (!reportText) process.exit(2);
  try {
    process.exit(await withRepairLock(id, () => finishRepair(id, Number(version), reportText)) ? 0 : 1);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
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
  while (restArgs.length >= 2 && (restArgs[0] === "--thread" || restArgs[0] === "--chat")) {
    if (restArgs[0] === "--thread") {
      extra.message_thread_id = Number(restArgs[1]);
    } else if (restArgs[0] === "--chat") {
      const targetChat = String(restArgs[1] || "").trim();
      if (!ALLOWED_CHAT_IDS.has(targetChat)) {
        console.error(`[ERROR] Refusing --chat outside ALLOWED_CHAT_IDS: ${targetChat}`);
        process.exit(2);
      }
      extra.chat_id = targetChat;
    }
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
try {
  ensureBridgeHooksConfig();
} catch (err) {
  logLine("WARN", `Failed ensuring bridge hooks config: ${err.message || err}`);
}

const recentTriggers = new Map();
const inFlightOps = new Set();
const pendingCustomPrompts = new Map();
const prodIncidentActionGuard = createProdIncidentActionGuard(30_000);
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
  if (!ALLOWED_CHAT_IDS.has(String(chatId))) return false;
  if (ALLOWED_USER_IDS.size > 0 && !ALLOWED_USER_IDS.has(String(userId))) {
    return false;
  }
  return true;
}

function canRepair(chat, userId) {
  return canDispatchRepair(chat, userId, ALLOWED_USER_IDS);
}

function formatUser(from) {
  if (!from) return "unknown";
  return from.username
    ? `@${from.username}`
    : [from.first_name, from.last_name].filter(Boolean).join(" ") ||
        String(from.id);
}

async function handleProdIncidentCallback(cq) {
  const incident = parseProdIncidentCallback(cq.data);
  const answer = (text, show_alert = false) => telegramApi("answerCallbackQuery", {
    callback_query_id: cq.id, text, show_alert,
  });
  if (!incident || !canHandleProdIncident({
    callback: cq, boundChatId: OPS_ALERT_CHAT_ID, allowedUserIds: ALLOWED_USER_IDS, botId: BOT_ID,
  })) {
    await answer("⛔ Nút sự cố không hợp lệ hoặc bạn chưa có quyền vận hành.", true);
    return;
  }

  const { incidentId, runner } = incident;
  const target = { chat_id: OPS_ALERT_CHAT_ID };
  if (cq.message.message_thread_id) target.message_thread_id = cq.message.message_thread_id;
  const send = (html) => sendTelegramHtml(html, target, { incident: true });
  const summaryText = extractAlertSummaryText(cq.message);
  const actionKey = [OPS_ALERT_CHAT_ID, incidentId, incident.action, runner ?? ""].join(":");
  const acquired = prodIncidentActionGuard.tryAcquire(actionKey);
  if (!acquired.ok) {
    await answer(acquired.reason === "in_flight"
      ? "⏳ Sự cố này đang được chẩn đoán."
      : `⏳ Vui lòng đợi ${acquired.retryAfterSeconds}s rồi thử lại.`);
    return;
  }

  if (incident.action === "summary") {
    try {
      await answer("🔍 Đang hiển thị thông tin sự cố.");
      await send(`🔍 <b>ĐỐI CHIẾU SỰ CỐ <code>${escapeHtml(incidentId)}</code></b>\n\n` +
        `<blockquote expandable>${escapeHtml(summaryText)}</blockquote>`);
    } finally {
      prodIncidentActionGuard.release(actionKey);
    }
    return;
  }

  const release = readProdIncidentRelease(cq.message);
  if (!release) {
    prodIncidentActionGuard.release(actionKey);
    await answer("⚠️ Cảnh báo thiếu SHA triển khai hợp lệ.", true);
    return;
  }
  try {
    await answer("🧪 Đang kiểm tra SHA và chuẩn bị worktree local.");
  } catch (error) {
    prodIncidentActionGuard.release(actionKey);
    throw error;
  }
  void (async () => {
    let checkout;
    try {
      checkout = await prepareProdIncidentWorktree(ROOT_DIR, incidentId, release, execCmd);
    } catch {
      await send("⚠️ Chưa xác minh được commit triển khai hoặc worktree local. Chưa chạy agent.");
      return;
    }
    const prompt = buildProdIncidentDiagnosisPrompt({
      incidentId, runner, requestedBy: String(cq.from.id), repo: GITHUB_REPO,
      workspace: checkout.workspace, releaseSha: checkout.sha, alertChatId: OPS_ALERT_CHAT_ID,
      alertSummaryText: summaryText,
    });
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
      /^(?:PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|USERPROFILE|HOME|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|TEMP|TMP|TMPDIR|LANG|LC_.+|SHELL|TERM|CODEX_HOME|CODEX_EXE|CODEX_MODEL)$/i.test(key),
    ));
    const runnerName = runner === "codex" ? "Codex" : "Antigravity";
    let report;
    try {
      if (runner === "codex") {
        report = await runCodexRepair(checkout.workspace, prompt, process.env.CODEX_EXE, { networkAccess: false, env });
      } else {
        const args = ["--output-format", "text", "--print-timeout", "30m"];
        if (AGY_CLI_MODEL) args.push("--model", AGY_CLI_MODEL);
        args.push(`-p=${prompt}`);
        const result = await execCmd(resolveAgyCliExe(), args, 30 * 60_000, checkout.workspace, env);
        if (!result.ok) throw new Error(result.stderr || "local repro runner failed");
        report = result.stdout;
      }
    } catch (err) {
      logLine("WARN", `prod_inc ${incidentId} runner=${runner} failed: ${err?.message || err}`);
      await send(`⚠️ ${runnerName} chưa hoàn tất chẩn đoán local cho <code>${escapeHtml(incidentId)}</code>.`);
      return;
    }
    await send(`🧪 <b>CHẨN ĐOÁN LOCAL (${runnerName}) · <code>${escapeHtml(incidentId)}</code></b>\n\n` +
      `<blockquote expandable>${escapeHtml((report || "Agent chưa trả về kết quả.").slice(0, 2800))}</blockquote>`);
  })().catch(() => logLine("WARN", `Could not complete prod_inc response ${incidentId}`))
    .finally(() => prodIncidentActionGuard.release(actionKey));
}

async function handleCallbackQuery(cq) {
  const data = String(cq.data || "");
  const chatId = String(cq.message?.chat?.id ?? "");
  const userId = String(cq.from?.id ?? "");
  if (data.startsWith("prod_inc:")) {
    await handleProdIncidentCallback(cq);
    return;
  }
  const userName = formatUser(cq.from);

  if (!isAuthorized(chatId, userId)) {
    await telegramApi("answerCallbackQuery", {
      callback_query_id: cq.id,
      text: "⛔ Bạn không có quyền thực thi lệnh này.",
      show_alert: true,
    });
    return;
  }

  const repairAction = parseRepairAction(data);
  if (repairAction) {
    await handleRepairAction(cq, repairAction);
    return;
  }

  if (data === "noop:processing") {
    await telegramApi("answerCallbackQuery", {
      callback_query_id: cq.id,
      text: "⏳ Lệnh này đã được gửi xử lý.",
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
      "🚀 <b>Xác nhận chạy quy trình sửa đến deploy?</b>\n" +
        "• Antigravity sẽ kiểm tra thay đổi local, tạo nhánh sửa riêng, chạy Fast Preflight, push nhánh, mở PR, chờ CI Required, merge theo bảo vệ GitHub và theo dõi Deploy Production đến khi thành công.",
      {
        ...threadExtra,
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: "✅ Xác nhận chạy đến deploy",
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
      text: "🚀 Đã giao Antigravity chạy protected-master workflow đến deploy!",
    });
    await markButtonAsSent(cq, data, "⏳ Đang commit & push...");
    await dispatchToAntigravity(
      {
        runId: String(Date.now()),
        kind: "chat",
        requestedBy: userName,
        userPrompt:
          "Run the complete protected-master workflow for the current local fix. Inspect git status and stage only valid fix files (never secrets or unrelated untracked junk). Preserve unrelated dirty work. Create/use a task branch from the intended base; never push directly to master/main. Commit the scoped fix, run node scripts/fast-preflight.mjs on the exact outgoing commit, and stop before push if it fails. If it passes, push only the task branch, create or reuse a PR into master, wait for CI Required and all applicable reviews on the exact PR head, squash-merge through normal protection, then follow the merged commit's CI, Deploy Production, and readiness checks. If any check/deploy fails, inspect the first failing log, fix the root cause in the same protected flow, rerun the required checks, and continue until deployment succeeds or a real external blocker is proven. Send one final Vietnamese report only after success or blocker; do not stop midway or ask for another continuation click.",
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
    const promptKey = `${cq.message?.chat?.id ?? ALLOWED_CHAT_ID}:${userId}`;
    pendingCustomPrompts.set(promptKey, {
      threadId,
      expiresAt: Date.now() + 10 * 60_000,
    });
    await sendTelegramHtml(
      "✏️ <b>Nhập yêu cầu của bạn cho Antigravity</b> (trả lời trực tiếp tin nhắn này):",
      {
        ...threadExtra,
        reply_markup: {
          force_reply: true,
          input_field_placeholder: "Nhập yêu cầu cho Antigravity...",
        },
      }
    );
    return;
  }

  if (data === "ops:fix_latest") {
    if (!canRepair(cq.message?.chat, userId)) {
      await telegramApi("answerCallbackQuery", {
        callback_query_id: cq.id,
        text: "⛔ Tài khoản này chưa được cấp quyền sửa lỗi CI/CD.",
        show_alert: true,
      });
      return;
    }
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
    await handleFixCommand("", userName, threadId);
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

  // Fix run buttons from GitHub Actions alerts.
  const fix = parseFixCallback(data);
  const selfTest = data === "fix_run:test:test";
  if (!fix && !selfTest) return;
  if (!canRepair(cq.message?.chat, userId)) {
    await telegramApi("answerCallbackQuery", {
      callback_query_id: cq.id,
      text: "⛔ Tài khoản này chưa được cấp quyền sửa lỗi CI/CD.",
      show_alert: true,
    });
    return;
  }
  if (selfTest) {
    await telegramApi("answerCallbackQuery", { callback_query_id: cq.id });
    if (!checkCooldown("fix-test", 15000)) {
      await dispatchToAntigravity({ runId: "test", kind: "test", requestedBy: userName, threadId });
    }
    return;
  }
  await telegramApi("answerCallbackQuery", {
    callback_query_id: cq.id,
    text: `🔎 Đang xác minh run #${fix.runId} trước khi giao sửa.`,
    show_alert: false,
  });
  await dispatchRepair({ ...fix, requestedBy: userName, threadId });
}

async function handleMessage(msg) {
  if (msg?.migrate_to_chat_id && String(msg.chat?.id ?? "") === ALLOWED_CHAT_ID) {
    persistMigratedChatId(msg.migrate_to_chat_id);
    return;
  }
  if (msg?.migrate_from_chat_id && String(msg.migrate_from_chat_id) === ALLOWED_CHAT_ID) {
    persistMigratedChatId(msg.chat?.id);
    return;
  }

  const text = String(msg?.text || "").trim();
  if (!text) return;

  const chatId = String(msg.chat?.id ?? "");
  const userId = String(msg.from?.id ?? "");
  if (!isAuthorized(chatId, userId)) return;

  const userName = formatUser(msg.from);
  const threadId = msg.message_thread_id || null;

  // Direct reply to any bot message (or pending custom prompt) -> continue chatting without needing /ask
  // Production alert messages are explicitly excluded so replying to an alert never auto-dispatches an agent.
  if (!text.startsWith("/")) {
    const replied = msg.reply_to_message;
    if (isProdAlertMessage(replied)) {
      logLine("INFO", `Ignored plain reply to production alert message in chat=${chatId}`);
      return;
    }
    const promptKey = `${chatId}:${userId}`;
    const pendingPrompt = pendingCustomPrompts.get(promptKey);
    const hasPendingCustom =
      pendingPrompt && pendingPrompt.expiresAt > Date.now();
    if (replied?.from?.is_bot || hasPendingCustom) {
      pendingCustomPrompts.delete(promptKey);
      if (checkCooldown(`chat:${userId}`, 3000) > 0) return;
      await reactEyes(chatId, msg.message_id);
      const replyContext = replied
        ? String(replied.text || replied.caption || "").trim()
        : "";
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
        threadId,
      });
      break;
    case "/fix":
    case "/fixcodex":
    case "/fixdeploy":
    case "/fixdeploycodex":
      if (!canRepair(msg.chat, userId)) {
        await sendTelegramHtml("⛔ Tài khoản này chưa được cấp quyền sửa lỗi CI/CD.",
          threadId ? { message_thread_id: Number(threadId) } : {});
        break;
      }
      await handleFixCommand(arg, userName, threadId, cmd.endsWith("codex") ? "codex" : "antigravity", cmd.startsWith("/fixdeploy"));
      break;
    default:
      break;
  }
}

async function runBridge() {
  const { createRadarRoute } = await import("./telegram-radar-route.mjs");
  const routeRadar = createRadarRoute(process.env, logLine);
  try {
    await telegramApi("getChat", { chat_id: ALLOWED_CHAT_ID });
  } catch (err) {
    logLine("WARN", `Initial chat verification warning: ${err.message || err}`);
  }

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

  let lastQueueSessionKey = "";
  const queueTimer = setInterval(async () => {
    if (!fs.existsSync(QUEUE_FILE)) return;
    const fresh = readJsonSafe(SESSION_FILE);
    if (!fresh?.lsAddress || !fresh?.csrfToken || fresh.stale) return;
    const sessionKey = `${fresh.lsAddress}|${fresh.updatedAt || ""}`;
    if (sessionKey === lastQueueSessionKey) return;
    lastQueueSessionKey = sessionKey;
    await drainPendingQueue(fresh);
  }, 5000);
  queueTimer.unref?.();

  let autoFixBusy = false;
  let lastRunPollMs = 0;

  function loadAutoFixSeen() {
    const raw = readJsonSafe(AUTO_FIX_STATE_FILE);
    return new Set(Array.isArray(raw?.seenKeys) ? raw.seenKeys : []);
  }

  function markAutoFixSeen(key) {
    const seen = loadAutoFixSeen();
    seen.add(key);
    const trimmed = [...seen].slice(-200);
    writeJsonSafe(AUTO_FIX_STATE_FILE, { seenKeys: trimmed, updatedAt: new Date().toISOString() });
  }

  async function retryOrExhaustAutoFix(session, phase, failedSteps, reason) {
    const decision = evaluateAutoFixStep(session, { phase, failedSteps, reason });
    if (decision.action === "retry") {
      const next = changeRepair(session, "running", {
        autoFix: true,
        autoFixAttempt: decision.nextAttempt,
        failedSteps,
        verifiedSha: null,
      });
      const detail = failedSteps.length ? `\n${failedSteps.join("\n")}` : reason ? `\n${reason}` : "";
      await sendRepairCard(
        next,
        `🔁 Auto-Fix (lần ${decision.nextAttempt}/${decision.maxAttempts}) — ${phase === "pr_ci_failed" ? "GitHub CI trên PR còn lỗi" : "Fast Preflight còn lỗi"}, đang tự giao Antigravity sửa tiếp.${detail}`
      ).catch(() => {});
      await startRepairAgent(next);
      return;
    }

    const stopped = changeRepair(session, "unverified", {
      autoFix: false,
      failedSteps,
      verifiedSha: null,
    });
    const detail = failedSteps.length ? `\n${failedSteps.join("\n")}` : reason ? `\n${reason}` : "";
    const prLine = stopped.prUrl ? `\nPR: ${stopped.prUrl}` : "";
    await sendRepairCard(
      stopped,
      `❌ Auto-Fix thất bại sau ${decision.attempt}/${decision.maxAttempts} lần thử — cần kiểm tra thủ công.${detail}${prLine}`
    ).catch(() => {});
  }

  async function processAutoVerifySession(session) {
    if (repairOperations.has(session.id)) return;
    repairOperations.add(session.id);
    try {
      const runGit = (args, timeout) => repairCommand(session, "git", args, timeout);
      const state = await repairGitState(session);
      if (state.branch !== session.fixBranch) {
        throw new Error("Nhánh sửa đã thay đổi ngoài dự kiến.");
      }
      if (!state.clean) {
        await runGit(["add", "-A", "--", "."]);
        await runGit(["diff", "--cached", "--check"]);
        await runGit(
          ["commit", "-m", `fix(ci): auto-repair run ${session.runId} (attempt ${session.autoFixAttempt || 1}/${session.autoFixMaxAttempts || MAX_AUTO_FIX_ATTEMPTS})`],
          120000
        );
      }
      const candidate = await repairGitState(session);
      if (!candidate.clean || !candidate.ahead) {
        throw new Error("Không có commit mới để push sau khi sửa.");
      }
      const preflightScript = fs.existsSync(path.join(session.workspace, "scripts", "fast-preflight.mjs"))
        ? path.join(session.workspace, "scripts", "fast-preflight.mjs")
        : path.join(ROOT_DIR, "scripts", "fast-preflight.mjs");
      await repairCommand(session, process.execPath, [preflightScript], 10 * 60_000);

      const verified = await repairGitState(session);
      await runGit(["push", "origin", `${verified.sha}:refs/heads/${verified.branch}`], 5 * 60_000);

      let prUrl = session.prUrl || null;
      let mergeMsg = "";
      try {
        const queued = await queueProtectedMerge(session, verified.sha);
        prUrl = queued.prUrl || prUrl;
        mergeMsg = queued.message;
      } catch (err) {
        mergeMsg = `Đã push nhưng chưa bật được auto-merge: ${err.message}`;
      }

      const watching = changeRepair(session, prUrl ? "auto_watching_pr" : "published", {
        dirty: false,
        ahead: true,
        verifiedSha: verified.sha,
        publishedSha: verified.sha,
        prUrl,
        autoFix: Boolean(prUrl),
      });
      await sendRepairCard(
        watching,
        `🚀 Auto-Fix (lần ${watching.autoFixAttempt || 1}/${watching.autoFixMaxAttempts || MAX_AUTO_FIX_ATTEMPTS}) đã pass Fast Preflight & push ${verified.branch}.\n${mergeMsg}`
      ).catch(() => {});
    } catch (error) {
      const failedSteps = error.failedSteps?.length ? error.failedSteps : [error.message];
      await retryOrExhaustAutoFix(session, "preflight_failed", failedSteps, error.message);
    } finally {
      repairOperations.delete(session.id);
    }
  }

  async function watchAutoFixPrSession(session) {
    if (!session.prUrl || repairOperations.has(session.id)) return;
    repairOperations.add(session.id);
    try {
      const res = await execCmd(
        "gh",
        ["pr", "view", session.prUrl, "-R", GITHUB_REPO, "--json", "state,statusCheckRollup,headRefOid"],
        20000
      );
      if (!res.ok) return;
      const pr = JSON.parse(res.stdout);
      if (pr.state === "MERGED") {
        const done = changeRepair(session, "published", { autoFix: false });
        await sendRepairCard(
          done,
          `🎉 Auto-Fix thành công (lần ${done.autoFixAttempt || 1}/${done.autoFixMaxAttempts || MAX_AUTO_FIX_ATTEMPTS})! PR đã tự động merge vào ${done.branch} và kích hoạt deploy.`
        ).catch(() => {});
        return;
      }
      if (pr.state === "CLOSED") {
        changeRepair(session, "paused", { autoFix: false });
        return;
      }
      if (session.publishedSha && pr.headRefOid && pr.headRefOid !== session.publishedSha) {
        return;
      }
      const checks = Array.isArray(pr.statusCheckRollup) ? pr.statusCheckRollup : [];
      const failedChecks = checks.filter(
        (c) =>
          (c.status === "COMPLETED" || c.state === "FAILURE" || c.state === "ERROR") &&
          ["FAILURE", "TIMED_OUT", "STARTUP_FAILURE", "ERROR"].includes(c.conclusion || c.state)
      );
      if (failedChecks.length > 0) {
        const failedSteps = failedChecks
          .slice(0, 5)
          .map((c) => `GitHub PR check failed: ${c.name || c.context || "CI"} (${c.conclusion || c.state})`);
        await retryOrExhaustAutoFix(session, "pr_ci_failed", failedSteps, failedSteps[0]);
      }
    } catch (err) {
      logLine("WARN", `Auto-fix PR watch error for ${session.id}: ${err.message}`);
    } finally {
      repairOperations.delete(session.id);
    }
  }

  async function pollFailedRunsForAutoFix() {
    if (!AUTO_FIX_ENABLED) return;
    const now = Date.now();
    if (now - lastRunPollMs < 45_000) return;
    lastRunPollMs = now;
    try {
      const res = await execCmd("gh", ["api", `repos/${GITHUB_REPO}/actions/runs?per_page=10`], 20000);
      if (!res.ok) return;
      const data = JSON.parse(res.stdout);
      const seen = loadAutoFixSeen();
      const candidate = selectAutoFixCandidate(data?.workflow_runs || [], GITHUB_REPO, seen, { nowMs: now });
      if (!candidate) return;
      markAutoFixSeen(candidate.key);
      logLine("INFO", `Auto-Fix detected failed ${candidate.kind} run #${candidate.runId} (attempt ${candidate.attempt})`);
      await dispatchRepair({
        runId: candidate.runId,
        kind: candidate.kind,
        runner: "antigravity",
        requestedBy: "Auto-Fix",
        threadId: process.env.TELEGRAM_THREAD_ID || null,
        autoFix: true,
      });
    } catch (err) {
      logLine("WARN", `Auto-Fix poll error: ${err.message}`);
    }
  }

  const autoFixTimer = setInterval(async () => {
    if (autoFixBusy) return;
    autoFixBusy = true;
    try {
      const sessions = listRepairs();
      for (const session of sessions) {
        if (session.autoFix && session.status === "auto_verify_pending") {
          await processAutoVerifySession(session);
        } else if (session.autoFix && session.status === "auto_watching_pr") {
          await watchAutoFixPrSession(session);
        }
      }
      await pollFailedRunsForAutoFix();
    } catch (err) {
      logLine("WARN", `Auto-Fix tick error: ${err.message}`);
    } finally {
      autoFixBusy = false;
    }
  }, 15_000);
  autoFixTimer.unref?.();

  while (true) {
    try {
      const updates = await telegramApi("getUpdates", {
        offset,
        timeout: 30,
        allowed_updates: ["callback_query", "message"],
      });

      for (const upd of updates) {
        offset = upd.update_id + 1;
        if (await routeRadar(upd)) continue;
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
