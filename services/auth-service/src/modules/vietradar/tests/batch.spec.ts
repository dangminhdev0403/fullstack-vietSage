import { PrismaService } from "../../../prisma/prisma.service";
import { VietRadarBatchRepository } from "../infrastructure/batch.repository";
import type { RadarRow } from "../infrastructure/bigquery-reader";

const now = new Date("2026-12-17T00:00Z");
const release = "2026-12-16.1";
const row: RadarRow = {
  overtureId: "oid",
  hotelName: "Test",
  market: "Sa Pa",
  firstSeen: "2026-12-16",
  address: null,
  phone: null,
  website: null,
  roomCount: null,
  roomCountSourceUrl: null,
};
function fixture() {
  const batch = {
    findFirst: jest.fn(),
    create: jest.fn().mockResolvedValue({ id: "batch" }),
    update: jest.fn().mockImplementation(({ data }: { data: unknown }) => data),
    updateMany: jest.fn(),
    findUniqueOrThrow: jest.fn(),
  };
  const insert = jest.fn().mockResolvedValue({ count: 1 });
  const tx = {
    vietRadarBatch: batch,
    vietRadarLead: { createMany: insert },
    $executeRaw: jest.fn(),
  };
  const db = Object.assign(Object.create(PrismaService.prototype) as PrismaService, {
    vietRadarBatch: batch,
    $transaction: jest.fn((fn: (value: typeof tx) => unknown) => fn(tx)),
  });
  return { batch, insert, repo: new VietRadarBatchRepository(db) };
}

describe("VietRadar delivery persistence", () => {
  it.each([release, "2026-12-16.10", "2027-01-01.0"])(
    "skips an old or duplicate scan if latest is %s",
    async (latest) => {
      const { batch, repo } = fixture();
      batch.findFirst.mockResolvedValue({ release: latest });
      expect(await repo.ingest({ release, jobId: "job", rows: [row] }, "target", now)).toBeNull();
      expect(batch.create).not.toHaveBeenCalled();
    },
  );
  it("only queues newly inserted IDs after a complete scan", async () => {
    const { insert, repo } = fixture();
    const rows = Array.from({ length: 501 }, (_, i) => ({ ...row, overtureId: String(i) }));
    insert.mockResolvedValueOnce({ count: 2 }).mockResolvedValueOnce({ count: 1 });
    const saved = await repo.ingest({ release, jobId: "job", rows }, "target", now);
    expect(insert).toHaveBeenCalledTimes(2);
    expect(insert).toHaveBeenLastCalledWith({
      data: [{ ...rows[500], firstSeen: new Date(row.firstSeen), batchId: "batch" }],
      skipDuplicates: true,
    });
    expect(saved).toMatchObject({
      newCount: 3,
      deliveryState: "READY",
      destinationHash: "target",
      dueAt: new Date("2026-12-17T01:30Z"),
    });
  });
  it("never schedules an empty, all-duplicate or preview batch", async () => {
    const { insert, repo } = fixture();
    const scan = { release, jobId: "job", rows: [row] };
    expect(await repo.ingest(scan, null, now)).toMatchObject({
      deliveryState: "PREVIEW",
      dueAt: null,
    });
    insert.mockResolvedValueOnce({ count: 0 });
    expect(await repo.ingest(scan, "target", now)).toMatchObject({
      deliveryState: "EMPTY",
      dueAt: null,
    });
    expect(await repo.ingest({ ...scan, rows: [] }, "target", now)).toMatchObject({
      deliveryState: "EMPTY",
      dueAt: null,
    });
  });
  it("quarantines ambiguous sends and loses a concurrent claim without sending", async () => {
    const { batch, repo } = fixture();
    batch.findFirst.mockResolvedValue({ id: "b" });
    batch.updateMany.mockResolvedValue({ count: 0 });
    expect(await repo.claim(now)).toBeNull();
    expect(batch.updateMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: { deliveryState: "SENDING", dueAt: { lte: now } },
        data: expect.objectContaining({ deliveryState: "REVIEW", dueAt: null }),
      }),
    );
    expect(batch.updateMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: { id: "b", deliveryState: { in: ["READY", "RETRY"] }, dueAt: { lte: now } },
      }),
    );
    expect(batch.findUniqueOrThrow).not.toHaveBeenCalled();
  });
  it("caps retry attempts and records confirmed delivery once", async () => {
    const { batch, repo } = fixture();
    for (const attempts of [1, 2, 3]) {
      await repo.finish({ id: "b", attempts }, { state: "RETRY", reason: "ZALO_403" }, now);
      expect(batch.updateMany).toHaveBeenLastCalledWith({
        where: { id: "b", deliveryState: "SENDING", attempts },
        data: expect.objectContaining({
          deliveryState: attempts === 3 ? "BLOCKED" : "RETRY",
          dueAt: attempts === 3 ? null : expect.any(Date),
        }),
      });
    }
    await repo.finish({ id: "b", attempts: 1 }, { state: "SENT", messageId: "receipt" }, now);
    expect(batch.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: { deliveryState: "SENT", messageId: "receipt", lastError: null, dueAt: null },
      }),
    );
  });
});
