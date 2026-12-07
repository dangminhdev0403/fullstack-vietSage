export function repairActions(session, repo) {
  const button = (text, action) => ({
    text, callback_data: `repair:${session.id}:${session.version}:${action}`,
  });
  const rows = [];
  if (session.status === "paused") {
    rows.push([button("▶️ Tiếp tục sửa", "continue")]);
  } else if (session.status === "ready") {
    rows.push([button("📤 Duyệt push nhánh sửa", "review")]);
    rows.push([button("🧪 Chạy lại CI local", "verify"), button("⏸ Tạm dừng", "pause")]);
  } else if (session.status === "published") {
    const branch = encodeURIComponent(session.fixBranch);
    rows.push([{ text: "🔀 Mở PR", url: `https://github.com/${repo}/compare/${session.branch}...${branch}?expand=1` }]);
  } else if (session.status !== "running") {
    rows.push([button("🔧 Tiếp tục sửa", "continue")]);
    rows.push([button(
      session.dirty ? "🧪 Commit cục bộ & kiểm tra" : "🧪 Chạy CI local",
      session.dirty ? "prepare" : "verify",
    ), button("⏸ Tạm dừng", "pause")]);
  }
  rows.push([
    button("📄 Xem thay đổi", "diff"),
    { text: "↗️ Log GitHub", url: `https://github.com/${repo}/actions/runs/${session.runId}/attempts/${session.attempt}` },
  ]);
  return { inline_keyboard: rows };
}

export function parseRepairAction(value) {
  const match = /^repair:([a-f0-9]{16}):([1-9]\d{0,8}):(continue|prepare|verify|diff|pause|review|cancel|push)$/.exec(value);
  return match ? { id: match[1], version: Number(match[2]), action: match[3] } : null;
}

export function canPublishRepair(session, state) {
  return session.status === "ready" && /^[a-f0-9]{40}$/.test(state.sha) &&
    state.clean && state.ahead && state.branch === session.fixBranch && session.verifiedSha === state.sha;
}
