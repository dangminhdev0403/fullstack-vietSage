import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { setTimeout as delay } from "node:timers/promises";
import { formatLocalDateTime } from "../../../common/time/vietnam-temporal";
import { PrismaService } from "../../../prisma/prisma.service";
import {
  DirectBookingPublicService,
  sepayEnvironment,
} from "../../direct-booking/direct-booking-public";
import {
  sepayTransactionPageSchema,
  type SePayWebhookPayload,
} from "../domain/schemas/sepay-webhook.schema";

const apiHosts = {
  sandbox: "https://userapi-sandbox.sepay.vn/v2/transactions",
  production: "https://userapi.sepay.vn/v2/transactions",
} as const;
const RECONCILIATION_LOOKBACK_MS = 2 * 60 * 60_000;

@Injectable()
export class SePayPaymentReconciliationService {
  private readonly logger = new Logger(SePayPaymentReconciliationService.name);
  private nextPollAt = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly booking: DirectBookingPublicService,
  ) {}

  async reconcile(payload: SePayWebhookPayload, source: "webhook" | "api" = "webhook") {
    const environment = sepayEnvironment();
    if (!environment) return false;
    const code = this.extractBookingCode(payload);
    // API UUIDs and webhook numeric IDs are independent. The booking service
    // records the verdict and claims the hold in one DB transaction.
    return this.booking.confirmSePay({
      code: payload.transferType === "in" ? code : "",
      amount: payload.transferAmount,
      receivedAt: payload.transactionDate,
      bank: payload.gateway,
      account: payload.accountNumber,
      eventId: environment + ":" + source + ":" + payload.id,
      reference: payload.referenceCode,
    });
  }

  private extractBookingCode(payload: SePayWebhookPayload) {
    const candidates = [payload.code, payload.content, payload.description]
      .map((value) => value?.trim().toUpperCase() ?? "")
      .filter(Boolean);
    for (const candidate of candidates) {
      const compact = candidate.replace(/[^A-Z0-9]/g, "");
      const match = compact.match(/VSB(\d{6})([A-Z0-9]{4})/);
      if (match) return `VSB-${match[1]}-${match[2]}`;
    }
    return candidates[0] ?? "";
  }

  @Cron(CronExpression.EVERY_MINUTE, { name: "sepay-deposits", waitForCompletion: true })
  async pollActiveHolds() {
    const environment = sepayEnvironment();
    const token = process.env.SEPAY_API_TOKEN?.trim();
    const now = new Date();
    if (!environment || !token || now.getTime() < this.nextPollAt) return;

    // Repeat a bounded recent window to catch late indexing, including the
    // final poll after expiration. An expired hold can only go to review and
    // must never be auto-confirmed.
    const oldest = await this.prisma.directBookingHold.findFirst({
      where: {
        environment,
        status: { in: ["PENDING", "EXPIRED"] },
        expiresAt: { gt: new Date(now.getTime() - RECONCILIATION_LOOKBACK_MS) },
      },
      orderBy: { createdAt: "asc" },
      select: { createdAt: true },
    });
    if (!oldest) return;
    const url = new URL(apiHosts[environment]);
    url.search = new URLSearchParams({
      transaction_date_from: formatLocalDateTime(oldest.createdAt),
      transaction_date_to: formatLocalDateTime(now),
      transaction_date_sort: "asc",
      transfer_type: "in",
      per_page: "100",
    }).toString();

    for (let page = 1; ; page++) {
      if (page > 1) await delay(400);
      url.searchParams.set("page", String(page));
      const response = await fetch(url.toString(), {
        headers: { Authorization: "Bearer " + token },
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        if (response.status === 429) {
          const seconds = Number(response.headers.get("retry-after"));
          this.nextPollAt =
            Date.now() + (Number.isFinite(seconds) && seconds > 0 ? seconds : 60) * 1000;
        }
        await response.body?.cancel();
        this.logger.error("SePay transaction lookup failed (HTTP " + response.status + ")");
        return;
      }
      const parsed = sepayTransactionPageSchema.safeParse(await response.json());
      if (!parsed.success || parsed.data.meta.pagination.current_page !== page) {
        this.logger.error("SePay returned an invalid transaction page");
        return;
      }
      const { data, meta } = parsed.data;
      if (!data.length) return;
      const known = await this.prisma.sePayEvent.findMany({
        where: { id: { in: data.map((row) => environment + ":api:" + row.id) } },
        select: { id: true },
      });
      const seen = new Set(known.map((entry) => entry.id));
      for (const row of data) {
        if (seen.has(environment + ":api:" + row.id)) continue;
        await this.reconcile(
          {
            id: row.id,
            gateway: row.bank_brand_name,
            accountNumber: row.account_number,
            transactionDate: row.transaction_date,
            transferType: row.amount_out === 0 ? row.transfer_type : "out",
            transferAmount: row.amount_in,
            referenceCode: row.reference_number,
            code: row.code,
            content: row.code,
            description: row.code,
          },
          "api",
        );
      }
      if (!meta.pagination.has_more) return;
    }
  }
}
