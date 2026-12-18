// One Telegram poller. Radar updates must never reach Ops commands or its logs.
export function createRadarRoute(env, log, post = fetch) {
  const group = env.RADAR_TELEGRAM_GROUP_ID?.trim();
  const secret = env.RADAR_BRIDGE_SECRET?.trim();
  delete env.RADAR_BRIDGE_SECRET;
  if (!group && !secret) return () => false;
  if (!/^-100\d+$/.test(group)) throw new Error("Invalid Radar supergroup ID");

  return async (update) => {
    const message = update.message ?? update.callback_query?.message;
    if (String(message?.chat?.id) !== group) return false;
    if (!update.message || message.chat.type !== "supergroup" ||
        message.from?.is_bot || !message.text) return true;
    if (!secret) {
      log("ERROR", "Missing Radar bridge secret");
      return true;
    }
    try {
      const response = await post("http://127.0.0.1:8097/telegram", {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
        headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
        body: JSON.stringify(update),
      });
      await response.body?.cancel();
      log(response.ok ? "INFO" : "ERROR", "Radar HTTP " + response.status);
    } catch {
      log("ERROR", "Radar unavailable");
    }
    return true;
  };
}
