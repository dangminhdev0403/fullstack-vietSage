import { Injectable, Logger, OnApplicationBootstrap, Optional } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { ZaloNotificationService } from "../../notifications/notifications-public";
import { digest, salesOrigin } from "../domain/digest";
import { VietRadarBatchRepository } from "../infrastructure/batch.repository";
import { VietRadarBigQueryReader } from "../infrastructure/bigquery-reader";
import { VietRadarSyncService } from "./radar-sync.service";

@Injectable()
export class VietRadarScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(VietRadarScheduler.name);

  constructor(
    private readonly source: VietRadarBigQueryReader,
    private readonly batches: VietRadarBatchRepository,
    private readonly zalo: ZaloNotificationService,
    @Optional() private readonly sync?: VietRadarSyncService,
  ) {}

  onApplicationBootstrap() {
    if (process.env.JEST_WORKER_ID || process.env.VIETRADAR_SERVICE_SYNC_ENABLED === "false") {
      return;
    }
    const timer = setTimeout(() => {
      void this.sync?.ensureFresh(true);
    }, 1500);
    timer.unref?.();
  }

  @Cron("30 */2 * * * *", {
    name: "vietradar-service-sync",
    timeZone: "Asia/Ho_Chi_Minh",
    waitForCompletion: true,
  })
  async syncFromBotService() {
    if (process.env.VIETRADAR_SERVICE_SYNC_ENABLED === "false") return;
    await this.sync?.ensureFresh(true);
  }

  @Cron("0 5 * * * *", {
    name: "vietradar-ingest",
    timeZone: "Asia/Ho_Chi_Minh",
    waitForCompletion: true,
  })
  async ingest() {
    if (process.env.VIETRADAR_INGEST_ENABLED !== "true") return;
    try {
      const last = await this.batches.lastRelease();
      const scan = await this.source.readLatest(last);
      if (!scan) return;
      const now = new Date();
      const today = new Date(now.getTime() + 7 * 3600000).toISOString().slice(0, 10);
      if (scan.release.slice(0, 10) > today || scan.release < "2026-12-01") {
        this.logger.warn("VIETRADAR_RELEASE_OUTSIDE_WINDOW");
        return;
      }
      const enabled = process.env.VIETRADAR_ZALO_ENABLED === "true";
      const destination = enabled ? this.zalo.destinationHash() : null;
      if (enabled && (!destination || !salesOrigin())) {
        this.logger.error("VIETRADAR_DESTINATION_NOT_CONFIGURED");
        return;
      }
      const batch = await this.batches.ingest(scan, destination, now);
      if (batch)
        this.logger.log(
          `VIETRADAR_BATCH ${batch.release} ${batch.newCount} ${batch.deliveryState}`,
        );
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      this.logger.error(
        /^VIETRADAR_BIGQUERY_(AUTH|CONFIG|MANIFEST|RESULT)$/.test(code)
          ? code
          : "VIETRADAR_INGEST_FAILED",
      );
    }
  }

  @Cron("0 */5 * * * *", {
    name: "vietradar-delivery",
    timeZone: "Asia/Ho_Chi_Minh",
    waitForCompletion: true,
  })
  async deliver() {
    if (process.env.VIETRADAR_ZALO_ENABLED !== "true") return;
    const origin = salesOrigin();
    if (!origin || !this.zalo.destinationHash()) {
      this.logger.error("VIETRADAR_DESTINATION_NOT_CONFIGURED");
      return;
    }
    try {
      const batch = await this.batches.claim(new Date());
      if (!batch) return;
      const message = digest(batch, batch.leads, origin);
      const result =
        message && batch.destinationHash
          ? await this.zalo.sendSummary(message, batch.destinationHash)
          : { state: "BLOCKED" as const, reason: "INCOMPLETE_SUMMARY" };
      await this.batches.finish(batch, result, new Date());
      if (result.state !== "SENT") this.logger.warn("VIETRADAR_DELIVERY_" + result.reason);
    } catch {
      this.logger.error("VIETRADAR_DELIVERY_FAILED");
    }
  }
}
