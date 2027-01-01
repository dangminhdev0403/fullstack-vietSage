import { VietRadarSyncService } from "../application/radar-sync.service";
import type { VietRadarBatchRepository } from "../infrastructure/batch.repository";
import type { VietRadarServiceClient } from "../infrastructure/radar-service.client";

describe("VietRadarSyncService BigQuery scan synchronization", () => {
  const client = {
    fetchLatestScan: jest.fn(),
  };
  const batches = {
    lastRelease: jest.fn(),
    ingest: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("ingests a newly published BigQuery scan release without duplicate bot scheduling", async () => {
    const sync = new VietRadarSyncService(
      client as unknown as VietRadarServiceClient,
      batches as unknown as VietRadarBatchRepository,
    );
    batches.lastRelease.mockResolvedValueOnce(undefined);
    client.fetchLatestScan.mockResolvedValueOnce({
      release: "2026-12-16.0",
      jobId: "bigquery_catalog_2026-12-16.0_hash",
      rows: [
        {
          overtureId: "ov-100",
          market: "Hà Nội",
          hotelName: "Khách sạn A",
          address: "1 Phố Huế",
          phone: "0901234567",
          website: null,
          firstSeen: "2026-12-16",
          roomCount: 45,
          roomCountSourceUrl: null,
          businessStatus: "OPERATIONAL",
        },
      ],
    });
    batches.ingest.mockResolvedValueOnce({ release: "2026-12-16.0", newCount: 1 });

    await sync.ensureFresh(true);

    expect(batches.ingest).toHaveBeenCalledWith(
      expect.objectContaining({ release: "2026-12-16.0" }),
      null,
      expect.any(Date),
    );
  });

  it("stops immediately when no newer scan release is published", async () => {
    const sync = new VietRadarSyncService(
      client as unknown as VietRadarServiceClient,
      batches as unknown as VietRadarBatchRepository,
    );
    batches.lastRelease.mockResolvedValueOnce("2026-12-16.0");
    client.fetchLatestScan.mockResolvedValueOnce(null);

    await sync.ensureFresh(true);
    expect(batches.ingest).not.toHaveBeenCalled();
  });
});
