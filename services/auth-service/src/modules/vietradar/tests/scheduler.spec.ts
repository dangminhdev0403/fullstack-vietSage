import { Logger } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { ZaloNotificationService } from "../../notifications/notifications-public";
import { VietRadarScheduler } from "../application/radar.scheduler";
import { VietRadarBatchRepository } from "../infrastructure/batch.repository";
import { VietRadarBigQueryReader } from "../infrastructure/bigquery-reader";

describe("VietRadar scheduled scan and dispatch", () => {
  const original = process.env;
  const source = { readLatest: jest.fn() };
  const batches = {
    lastRelease: jest.fn(),
    ingest: jest.fn(),
    claim: jest.fn(),
    finish: jest.fn(),
  };
  const zalo = { destinationHash: jest.fn(), sendSummary: jest.fn() };
  const scan = { release: "2026-12-16.0", jobId: "job", rows: [] };
  const pending = {
    id: "batch",
    release: scan.release,
    newCount: 1,
    destinationHash: "groupHash",
    leads: [{ market: "Hà Nội", phone: "12345678", roomCount: null }],
  };
  let scheduler: VietRadarScheduler;

  beforeEach(async () => {
    process.env = {
      ...original,
      VIETRADAR_INGEST_ENABLED: "true",
      VIETRADAR_ZALO_ENABLED: "true",
      VIETRADAR_SALES_ORIGIN: "https://example.test",
    };
    const mod = await Test.createTestingModule({
      providers: [
        VietRadarScheduler,
        { provide: VietRadarBigQueryReader, useValue: source },
        { provide: VietRadarBatchRepository, useValue: batches },
        { provide: ZaloNotificationService, useValue: zalo },
      ],
    }).compile();
    scheduler = mod.get(VietRadarScheduler);
    jest.useFakeTimers().setSystemTime(new Date("2026-12-17T00:30Z"));
    jest.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    zalo.destinationHash.mockReturnValue("groupHash");
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    jest.resetAllMocks();
    process.env = original;
  });

  it("makes no external calls by default", async () => {
    delete process.env.VIETRADAR_INGEST_ENABLED;
    delete process.env.VIETRADAR_ZALO_ENABLED;
    await scheduler.ingest();
    await scheduler.deliver();
    expect(source.readLatest).not.toHaveBeenCalled();
    expect(batches.claim).not.toHaveBeenCalled();
  });
  it("skips unavailable, historical, future and broken releases", async () => {
    source.readLatest
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...scan, release: "2026-11-18.0" })
      .mockResolvedValueOnce({ ...scan, release: "2026-12-18.0" })
      .mockRejectedValueOnce(new Error("credential details"));
    for (let i = 0; i < 4; i++) await scheduler.ingest();
    expect(batches.ingest).not.toHaveBeenCalled();
    expect(Logger.prototype.error).toHaveBeenCalledWith("VIETRADAR_INGEST_FAILED");
  });
  it("does not send on ingest and can store a preview", async () => {
    batches.lastRelease.mockResolvedValue("2026-11-18.0");
    source.readLatest.mockResolvedValue(scan);
    process.env.VIETRADAR_ZALO_ENABLED = "false";
    await scheduler.ingest();
    expect(source.readLatest).toHaveBeenCalledWith("2026-11-18.0");
    expect(batches.ingest).toHaveBeenCalledWith(scan, null, expect.any(Date));
    expect(zalo.sendSummary).not.toHaveBeenCalled();
  });
  it("sends one claimed and reconciled batch and keeps its provider ID", async () => {
    batches.claim.mockResolvedValueOnce(pending).mockResolvedValueOnce(null);
    const result = { state: "SENT", messageId: "receipt" };
    zalo.sendSummary.mockResolvedValue(result);
    await scheduler.deliver();
    await scheduler.deliver();
    expect(zalo.sendSummary).toHaveBeenCalledTimes(1);
    expect(zalo.sendSummary).toHaveBeenCalledWith(
      expect.stringContaining("https://example.test/sales/radar?batchId=batch"),
      "groupHash",
    );
    expect(batches.finish).toHaveBeenCalledWith(pending, result, expect.any(Date));
  });
  it("does not send partial batches", async () => {
    batches.claim.mockResolvedValue({ ...pending, newCount: 2 });
    await scheduler.deliver();
    expect(zalo.sendSummary).not.toHaveBeenCalled();
    expect(batches.finish).toHaveBeenCalledWith(
      expect.anything(),
      { state: "BLOCKED", reason: "INCOMPLETE_SUMMARY" },
      expect.any(Date),
    );
  });
});
