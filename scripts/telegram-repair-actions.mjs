import { MAX_REPAIR_ROUNDS } from "./telegram-ci-repair.mjs";

export function repairActions(session, repo) {
  const button = (text, action) => ({
    text, callback_data: `repair:${session.id}:${session.version}:${action}`,
  });
  const logButton = {
    text: "↗️ Log GitHub",
    url: `https://github.com/${repo}/actions/runs/${session.runId}/attempts/${session.attempt}`,
  };
  const rows = [];
  if (session.automatic) {
    if (session.status === "running") {
      rows.push([button("⏸ Dừng sau bước hiện tại", "pause")]);
    } else if (session.status === "blocked" && session.repairRound < MAX_REPAIR_ROUNDS) {
      rows.push([button("▶️ Tiếp tục vòng sửa", "continue"), { text: "🔁 Xem runs CI/CD", callback_data: "ops:runs" }]);
    } else if (["blocked", "exhausted", "deployed", "resolved"].includes(session.status)) {
      rows.push([{ text: "🔁 Xem runs CI/CD", callback_data: "ops:runs" }]);
    } else if (session.status === "ready" && !session.deliveryAuthorized) {
      rows.push([button("🚀 Sửa đến deploy liên tục đến khi thành công", "deliver")]);
    } else if (session.status === "paused" && session.repairRound < MAX_REPAIR_ROUNDS) {
      rows.push([button("▶️ Tiếp tục", "continue")]);
    }
    rows.push([button("📄 Xem thay đổi", "diff"), logButton]);
    return { inline_keyboard: rows };
  }
  if (session.status === "paused") {
    rows.push([button("▶️ Tiếp tục sửa", "continue")]);
  } else if (session.status === "resolved") {
    rows.push([
      button("🔧 Tiếp tục kiểm tra / sửa", "continue"),
      { text: "🔁 Xem runs CI/CD", callback_data: "ops:runs" },
    ]);
    rows.push([
      { text: "📊 Trạng thái VPS", callback_data: "ops:status" },
      logButton,
    ]);
    return { inline_keyboard: rows };
  } else if (session.status === "ready") {
    rows.push([button("📤 Duyệt push nhánh sửa", "review")]);
    rows.push([button("🧪 Chạy lại Fast Preflight", "verify"), button("⏸ Tạm dừng", "pause")]);
  } else if (session.status === "published" || session.status === "auto_watching_pr") {
    const branch = encodeURIComponent(session.fixBranch);
    const prUrl = session.prUrl || `https://github.com/${repo}/compare/${session.branch}...${branch}?expand=1`;
    rows.push([{ text: "🔀 Mở PR", url: prUrl }]);
  } else if (!["running", "auto_verify_pending"].includes(session.status)) {
    rows.push([button("🔧 Tiếp tục sửa", "continue")]);
    rows.push([button(
      session.dirty ? "🧪 Commit cục bộ & kiểm tra" : "🧪 Chạy Fast Preflight",
      session.dirty ? "prepare" : "verify",
    ), button("⏸ Tạm dừng", "pause")]);
  }
  rows.push([
    button("📄 Xem thay đổi", "diff"),
    logButton,
  ]);
  return { inline_keyboard: rows };
}

function escapeTelegramHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function normalizeAgentReportText(raw) {
  return String(raw ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/<blockquote[^>]*>/gi, "\nChi tiết:\n")
    .replace(/<\/blockquote>/gi, "\n")
    .replace(/<(?:b|strong)>([^<\n]*)<\/(?:b|strong)>/gi, "**$1**")
    .replace(/<code>([^<\n]*)<\/code>/gi, "`$1`")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?(?:b|strong|code|i|em|u|s|pre|a\b[^>]*|p|div|span)>/gi, "")
    .replace(/^[━─═]{3,}\s*$/gm, "")
    .trim();
}

function formatInlineTelegramHtml(escapedText) {
  const codeSpans = [];
  let text = escapedText.replace(/`([^`\n]+)`/g, (_, inner) => {
    const idx = codeSpans.push(`<code>${inner}</code>`) - 1;
    return `\u0000CODE${idx}\u0000`;
  });
  text = text.replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>");
  text = text.replace(/^\s*-\s+/gm, "• ");
  return text.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeSpans[Number(idx)]);
}

const SECTION_LABELS = [
  { re: /^(?:📌\s*)?(?:kết luận|outcome)(?:\s*:\s*(.*))?$/i, title: "📌 <b>Kết luận</b>" },
  { re: /^(?:🎯\s*)?(?:nguyên nhân|cause)(?:\s*:\s*(.*))?$/i, title: "🎯 <b>Nguyên nhân</b>" },
  { re: /^(?:🛠\s*|🔧\s*)?(?:thay đổi|đã sửa|changes|trạng thái nhánh(?:\s*&\s*worktree)?)(?:\s*:\s*(.*))?$/i, title: "🛠 <b>Thay đổi</b>" },
  { re: /^(?:🧪\s*)?(?:kiểm tra(?:\s*thực tế)?|checks?)(?:\s*:\s*(.*))?$/i, title: "🧪 <b>Kiểm tra</b>" },
  { re: /^(?:⚠️?\s*)?(?:lưu ý(?:\s*\/\s*chặn)?|chặn|blocker|cảnh báo)(?:\s*:\s*(.*))?$/i, title: "⚠️ <b>Lưu ý</b>" },
];
const DETAIL_HEADING_RE = /^(?:📂\s*|📁\s*)?(?:chi tiết(?:\s*&\s*lưu ý)?|details?|worktree)(?:\s*:\s*(.*))?$/i;

export function formatRepairReportHtml(session, bannerHtml, rawMessage) {
  const name = session.runner === "codex" ? "Codex" : "Antigravity";
  const header = `<b>${name} · Run #${escapeTelegramHtml(session.runId)} · lần ${escapeTelegramHtml(session.attempt)}</b>`;
  const normalized = normalizeAgentReportText(rawMessage).slice(0, 3200);
  const lines = normalized.split("\n");

  const mainSections = [];
  const detailLines = [];
  let currentBlock = null;
  let inDetails = false;
  let mainChars = 0;

  const flushBlock = () => {
    if (!currentBlock) return;
    const rawBody = currentBlock.lines.join("\n").trim();
    const room = Math.max(0, 2200 - mainChars);
    if ((rawBody || currentBlock.title) && room > 0) {
      const clipped = rawBody.length > room ? `${rawBody.slice(0, Math.max(0, room - 1))}…` : rawBody;
      mainChars += clipped.length;
      const htmlBody = formatInlineTelegramHtml(escapeTelegramHtml(clipped));
      mainSections.push(currentBlock.title ? `${currentBlock.title}\n${htmlBody}`.trim() : htmlBody);
    }
    currentBlock = null;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    const cleaned = trimmed.replace(/^\*\*(.+?)\*\*$/, "$1");
    const detailMatch = DETAIL_HEADING_RE.exec(cleaned);
    if (detailMatch) {
      flushBlock();
      inDetails = true;
      if (detailMatch[1]?.trim()) detailLines.push(detailMatch[1].trim());
      continue;
    }
    if (inDetails) {
      detailLines.push(rawLine);
      continue;
    }
    let matchedSection = null;
    let inlineRest = "";
    for (const spec of SECTION_LABELS) {
      const m = spec.re.exec(cleaned);
      if (m) {
        matchedSection = spec.title;
        inlineRest = (m[1] || "").trim();
        break;
      }
    }
    if (matchedSection) {
      flushBlock();
      currentBlock = { title: matchedSection, lines: inlineRest ? [inlineRest] : [] };
      continue;
    }
    if (!currentBlock) currentBlock = { title: "", lines: [] };
    currentBlock.lines.push(rawLine);
  }
  flushBlock();

  const parts = [header];
  if (bannerHtml) parts.push(bannerHtml);
  const mainText = mainSections.filter(Boolean).join("\n\n");
  if (mainText) parts.push(mainText);

  const metaDetails = [];
  const detailBudget = Math.max(120, 3600 - parts.join("\n\n").length);
  const rawDetails = detailLines.join("\n").trim();
  if (rawDetails) {
    const clippedDetails = rawDetails.length > detailBudget - 120
      ? `${rawDetails.slice(0, Math.max(60, detailBudget - 121))}…`
      : rawDetails;
    metaDetails.push(formatInlineTelegramHtml(escapeTelegramHtml(clippedDetails)));
  }
  if (session.workspace) metaDetails.push(`📁 Worktree: <code>${escapeTelegramHtml(session.workspace)}</code>`);
  if (session.fixBranch) metaDetails.push(`🌿 Nhánh: <code>${escapeTelegramHtml(session.fixBranch)}</code>`);

  if (metaDetails.length > 0) {
    parts.push(`<blockquote expandable><b>📂 Chi tiết &amp; Worktree</b>\n${metaDetails.join("\n")}</blockquote>`);
  }

  return parts.join("\n\n");
}

export function parseRepairAction(value) {
  const match = /^repair:([a-f0-9]{16}):([1-9]\d{0,8}):(continue|prepare|verify|diff|pause|review|cancel|push|deliver)$/.exec(value);
  return match ? { id: match[1], version: Number(match[2]), action: match[3] } : null;
}

export function canPublishRepair(session, state) {
  return session.status === "ready" && /^[a-f0-9]{40}$/.test(state.sha) &&
    state.clean && state.ahead && state.branch === session.fixBranch && session.verifiedSha === state.sha;
}
