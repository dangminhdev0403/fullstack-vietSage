import { Inject, Injectable, Optional } from "@nestjs/common";
import { loadAppConfig } from "../../../common/config/env.config";
import { AppLogger } from "../../../common/logging/app-logger.service";
import type { IncidentClassification, IncidentSeverity } from "../domain/incident-classifier";
import {
  formatSupportLookupCode,
  type AllowlistedIncidentSnapshot,
} from "../domain/telemetry-sanitizer";

export interface OpsAlertPayload {
  incidentId: string;
  severity: IncidentSeverity;
  classification: IncidentClassification;
  flowKey: string;
  action: string;
  routeTemplate: string;
  errorCode: string;
  httpStatus?: number | null;
  releaseSha: string;
  roleCode: string;
  sampleRequestId: string;
  occurrenceCount: number;
  affectedHotelIds: string[];
  existingTelegramChatId?: string | null;
  existingTelegramMessageId?: string | null;
  snapshot?: AllowlistedIncidentSnapshot | null;
}

export interface OpsAlertSendResult {
  delivered: boolean;
  skippedReason?: string;
  chatId?: string;
  messageId?: string;
  edited?: boolean;
  attempts: number;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const OPS_TELEGRAM_ALERT_OPTIONS = Symbol("OPS_TELEGRAM_ALERT_OPTIONS");

export interface OpsTelegramAlertOptions {
  botToken?: string | null;
  chatId?: string | null;
  fetchImpl?: FetchLike;
  maxRetries?: number;
  baseBackoffMs?: number;
  timeoutMs?: number;
  circuitFailureThreshold?: number;
  circuitCooldownMs?: number;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Outbound-only Telegram ops alert sender.
 *
 * Strictly uses OPS_ALERT_TELEGRAM_BOT_TOKEN and OPS_ALERT_TELEGRAM_CHAT_ID
 * (independent of hotel TELEGRAM_BOT_TOKEN and independent of the Windows bridge).
 * Never polls getUpdates and never registers webhooks.
 */
@Injectable()
export class OpsTelegramAlertService {
  private readonly botToken: string | null;
  private readonly chatId: string | null;
  private readonly fetchImpl: FetchLike;
  private readonly maxRetries: number;
  private readonly baseBackoffMs: number;
  private readonly timeoutMs: number;
  private readonly circuitFailureThreshold: number;
  private readonly circuitCooldownMs: number;
  private consecutiveFailures = 0;
  private circuitOpenedUntil = 0;

  constructor(
    @Optional() private readonly logger: AppLogger = new AppLogger(),
    @Optional() @Inject(OPS_TELEGRAM_ALERT_OPTIONS) options?: OpsTelegramAlertOptions,
  ) {
    const config = options ? null : loadAppConfig();
    this.botToken = options?.botToken ?? config?.opsAlert.telegramBotToken ?? null;
    this.chatId = options?.chatId ?? config?.opsAlert.telegramChatId ?? null;
    this.fetchImpl = options?.fetchImpl ?? ((input, init) => fetch(input, init));
    this.maxRetries = Math.max(1, options?.maxRetries ?? 3);
    this.baseBackoffMs = Math.max(0, options?.baseBackoffMs ?? 200);
    this.timeoutMs = Math.max(500, options?.timeoutMs ?? 5_000);
    this.circuitFailureThreshold = Math.max(1, options?.circuitFailureThreshold ?? 5);
    this.circuitCooldownMs = Math.max(1_000, options?.circuitCooldownMs ?? 60_000);
  }

  isConfigured(): boolean {
    return Boolean(this.botToken && this.chatId);
  }

  formatAlertHtml(payload: OpsAlertPayload): string {
    const badge = payload.severity === "P0" ? "🚨 P0" : "⚠️ P1";
    const lookupCode = formatSupportLookupCode(payload.sampleRequestId);
    const affectedCount = payload.affectedHotelIds.length;
    const lines = [
      `${badge} <b>[PROD-ALERT] ${escapeHtml(payload.flowKey)}</b> #PROD_INCIDENT`,
      `• <b>Phân loại:</b> <code>${escapeHtml(payload.classification)}</code> (${escapeHtml(payload.errorCode)}${payload.httpStatus ? ` · HTTP ${payload.httpStatus}` : ""})`,
      `• <b>Bước / Route:</b> <code>${escapeHtml(payload.action)}</code> · <code>${escapeHtml(payload.routeTemplate)}</code>`,
      `• <b>Bản triển khai / Vai trò:</b> <code>${escapeHtml(payload.releaseSha.slice(0, 12))}</code> · <code>${escapeHtml(payload.roleCode)}</code>`,
      `• <b>Cụm sự cố:</b> <b>${payload.occurrenceCount}</b> lần · <b>${affectedCount}</b> khách sạn · Mã tra cứu <code>${escapeHtml(lookupCode)}</code>`,
    ];

    const affected = payload.snapshot?.affectedHotel;
    const peer = payload.snapshot?.comparisonHotel;
    if (affected || peer) {
      const affectedLine = affected
        ? `KS lỗi <code>${escapeHtml(affected.hotelId)}</code> (fail=${affected.failureCount ?? affected.anomalyCount ?? payload.occurrenceCount}, ok=${affected.successCount ?? 0})`
        : "n/a";
      const peerLine = peer
        ? `KS đối chiếu <code>${escapeHtml(peer.hotelId)}</code> (ok=${peer.successCount ?? 0}, fail=${peer.failureCount ?? 0})`
        : "chưa có mẫu thành công cùng lát cắt";
      lines.push(`• <b>Đối chiếu A/B (cùng luồng/bản/vai trò):</b> ${affectedLine} vs ${peerLine}`);
    }

    const cost = payload.snapshot?.watchdogCost;
    if (cost) {
      lines.push(
        `• <b>Chi phí Watchdog:</b> ${cost.scannedHotels} KS · ${cost.scannedRooms} phòng · ${cost.queryDurationMs}ms${cost.budgetExhausted ? " (đạt ngưỡng budget)" : ""}`,
      );
    }

    lines.push(
      `<i>Chỉ chẩn đoán/tái hiện local bằng nút bên dưới; reply vào tin này không tự chạy agent.</i>`,
    );

    return lines.join("\n");
  }

  buildInlineKeyboard(incidentId: string) {
    if (!/^[A-Za-z0-9_-]{4,43}$/.test(incidentId)) return { inline_keyboard: [] };
    const safeId = incidentId;
    return {
      inline_keyboard: [
        [
          { text: "🔍 Xem đối chiếu A/B", callback_data: `prod_inc:${safeId}:summary` },
        ],
        [
          {
            text: "🧪 Tái hiện local (Antigravity)",
            callback_data: `prod_inc:${safeId}:repro:agy`,
          },
          {
            text: "🧪 Tái hiện local (Codex)",
            callback_data: `prod_inc:${safeId}:repro:codex`,
          },
        ],
      ],
    };
  }

  async sendOrUpdateAlert(payload: OpsAlertPayload): Promise<OpsAlertSendResult> {
    if (!this.botToken || !this.chatId) {
      return { delivered: false, skippedReason: "not_configured", attempts: 0 };
    }

    const now = Date.now();
    if (this.circuitOpenedUntil > now) {
      return { delivered: false, skippedReason: "circuit_open", attempts: 0 };
    }

    const targetChatId = this.chatId;
    const html = this.formatAlertHtml(payload);
    const replyMarkup = this.buildInlineKeyboard(payload.incidentId);

    // A Telegram message ID is scoped to the configured chat.
    if (payload.existingTelegramChatId === targetChatId && payload.existingTelegramMessageId) {
      const editResult = await this.callWithRetry("editMessageText", {
        chat_id: targetChatId,
        message_id: Number(payload.existingTelegramMessageId),
        text: html,
        parse_mode: "HTML",
        disable_web_page_preview: true,
        reply_markup: replyMarkup,
      });

      if (editResult.ok || editResult.notModified) {
        return {
          delivered: true,
          chatId: targetChatId,
          messageId: payload.existingTelegramMessageId,
          edited: true,
          attempts: editResult.attempts,
        };
      }

      if (!editResult.messageMissing) {
        return {
          delivered: false,
          skippedReason: editResult.errorReason ?? "edit_failed",
          attempts: editResult.attempts,
        };
      }
    }

    const sendResult = await this.callWithRetry("sendMessage", {
      chat_id: targetChatId,
      text: html,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: replyMarkup,
    });

    if (!sendResult.ok) {
      return {
        delivered: false,
        skippedReason: sendResult.errorReason ?? "send_failed",
        attempts: sendResult.attempts,
      };
    }

    return {
      delivered: true,
      chatId: targetChatId,
      messageId: sendResult.messageId,
      edited: false,
      attempts: sendResult.attempts,
    };
  }

  private async callWithRetry(
    method: "sendMessage" | "editMessageText",
    body: Record<string, unknown>,
  ): Promise<{
    ok: boolean;
    messageId?: string;
    notModified?: boolean;
    messageMissing?: boolean;
    errorReason?: string;
    attempts: number;
  }> {
    let attempts = 0;
    let lastErrorReason = "unknown";

    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      attempts = attempt;
      try {
        const endpoint = `https://api.telegram.org/bot${this.botToken}/${method}`;
        const res = await this.fetchImpl(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(this.timeoutMs),
        });

        const parsed = (await res.json().catch(() => null)) as {
          ok?: boolean;
          description?: string;
          result?: { message_id?: number };
        } | null;

        if (res.ok && parsed?.ok) {
          this.consecutiveFailures = 0;
          this.circuitOpenedUntil = 0;
          const msgId = parsed.result?.message_id;
          return {
            ok: true,
            messageId: msgId !== undefined ? String(msgId) : undefined,
            attempts,
          };
        }

        const description = parsed?.description ?? `http_${res.status}`;
        if (description.toLowerCase().includes("message is not modified")) {
          this.consecutiveFailures = 0;
          return { ok: true, notModified: true, attempts };
        }
        if (
          description.toLowerCase().includes("message to edit not found") ||
          description.toLowerCase().includes("message_id_invalid")
        ) {
          return { ok: false, messageMissing: true, errorReason: description, attempts };
        }

        lastErrorReason = description;
        const retryable = res.status >= 500 || res.status === 429;
        if (!retryable || attempt === this.maxRetries) {
          break;
        }
      } catch (error) {
        lastErrorReason = error instanceof Error ? error.name : "network_error";
        if (attempt === this.maxRetries) {
          break;
        }
      }

      await sleep(this.baseBackoffMs * attempt);
    }

    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= this.circuitFailureThreshold) {
      this.circuitOpenedUntil = Date.now() + this.circuitCooldownMs;
    }

    this.logger.warn("Outbound ops Telegram alert delivery failed non-blocking", {
      module: "observability",
      service: "OpsTelegramAlertService",
      operation: method,
      event: "OPS_TELEGRAM_ALERT_FAILED",
      attempts,
      reason: lastErrorReason,
    });

    return { ok: false, errorReason: lastErrorReason, attempts };
  }
}
