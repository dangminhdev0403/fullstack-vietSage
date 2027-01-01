import { Injectable, Logger } from "@nestjs/common";
import { VietRadarBatchRepository } from "../infrastructure/batch.repository";
import { VietRadarServiceClient } from "../infrastructure/radar-service.client";

const SYNC_THROTTLE_MS = 10_000;

@Injectable()
export class VietRadarSyncService {
  private readonly logger = new Logger(VietRadarSyncService.name);
  private inFlight: Promise<void> | null = null;
  private lastCheckedAt = 0;

  constructor(
    private readonly client: VietRadarServiceClient,
    private readonly batches: VietRadarBatchRepository,
  ) {}

  async ensureFresh(force = false): Promise<void> {
    const now = Date.now();
    if (!force && this.lastCheckedAt > 0 && now - this.lastCheckedAt < SYNC_THROTTLE_MS) {
      return this.inFlight ?? undefined;
    }
    if (this.inFlight) return this.inFlight;
    this.inFlight = this.runSync()
      .catch(() => {
        this.logger.warn("VIETRADAR_SERVICE_SYNC_SKIPPED");
      })
      .finally(() => {
        this.lastCheckedAt = Date.now();
        this.inFlight = null;
      });
    return this.inFlight;
  }

  private async runSync(): Promise<void> {
    const last = await this.batches.lastRelease();
    const scan = await this.client.fetchLatestScan(last);
    if (!scan) return;
    // Bot service owns Zalo/Telegram delivery; ingest with destinationHash = null so core never double-sends.
    const batch = await this.batches.ingest(scan, null, new Date());
    if (batch) {
      this.logger.log(`VIETRADAR_SYNCED_BATCH ${batch.release} ${batch.newCount}`);
    }
  }
}
