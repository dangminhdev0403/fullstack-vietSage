import { Injectable } from "@nestjs/common";
import { createHash } from "node:crypto";
import { z } from "zod";

const ack = z.object({
  ok: z.literal(true),
  result: z.object({ message_id: z.string().min(1).max(160) }),
});
const rejected = z.object({ ok: z.literal(false), error_code: z.number().int().positive() });

export type ZaloResult =
  { state: "SENT"; messageId: string } | { state: "BLOCKED" | "REVIEW" | "RETRY"; reason: string };

@Injectable()
export class ZaloNotificationService {
  // The destination is deployment configuration, never a field from an API request or lead.
  private settings() {
    const token = process.env.VIETRADAR_ZALO_TOKEN?.trim();
    const group = process.env.VIETRADAR_ZALO_GROUP_ID?.trim();
    if (!token || !/^\d+:[\w-]+$/.test(token) || !group || !/^[\w.-]{3,128}$/.test(group)) {
      return null;
    }
    const hash = createHash("sha256")
      .update(token.split(":")[0] + ":" + group)
      .digest("hex");
    return { token, group, hash };
  }

  destinationHash() {
    return this.settings()?.hash ?? null;
  }

  async sendSummary(text: string, destinationHash: string): Promise<ZaloResult> {
    const config = this.settings();
    if (!config || config.hash !== destinationHash) {
      return { state: "BLOCKED", reason: "DESTINATION_MISMATCH" };
    }
    if (!text.trim() || text.length > 2000) {
      return { state: "BLOCKED", reason: "INVALID_LENGTH" };
    }

    // The URL contains a credential. Never log request errors, redirects or raw provider bodies.
    try {
      const response = await fetch(
        "https://bot-api.zaloplatforms.com/bot" + config.token + "/sendMessage",
        {
          method: "POST",
          redirect: "error",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: config.group, text }),
          signal: AbortSignal.timeout(8000),
        },
      );
      const data: unknown = await response.json();
      const accepted = ack.safeParse(data);
      if (response.ok && accepted.success) {
        return { state: "SENT", messageId: accepted.data.result.message_id };
      }
      const failure = rejected.safeParse(data);
      if (failure.success) {
        const code = failure.data.error_code;
        // Zalo's provider code 403 denotes a transient server rejection. 429 is a monthly quota.
        return { state: code === 403 ? "RETRY" : "BLOCKED", reason: "ZALO_" + code };
      }
    } catch {
      // Zalo may already have accepted a timed-out request. Require reconciliation.
    }
    return { state: "REVIEW", reason: "UNKNOWN_DELIVERY" };
  }
}
