import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../../prisma/prisma.service";
import type { ZaloResult } from "../../notifications/notifications-public";
import type { RadarRow } from "./bigquery-reader";
import { nextDigestTime } from "../domain/digest";

type Scan = { release: string; jobId: string; rows: RadarRow[] };

@Injectable()
export class VietRadarBatchRepository {
  constructor(private readonly db: PrismaService) {}

  async lastRelease() {
    const last = await this.db.vietRadarBatch.findFirst({
      orderBy: { createdAt: "desc" },
      select: { release: true },
    });
    return last?.release;
  }

  async ingest(scan: Scan, destinationHash: string | null, now: Date) {
    return this.db.$transaction(
      async (tx) => {
        // Serialize the check and create across replicas. A repeated release may not reset a lead.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(681905710)`;
        const last = await tx.vietRadarBatch.findFirst({
          orderBy: { createdAt: "desc" },
          select: { release: true },
        });
        if (last) {
          const [date, revision] = scan.release.split(".");
          const [latestDate, latestRevision] = last.release.split(".");
          if (
            date < latestDate ||
            (date === latestDate && Number(revision) <= Number(latestRevision))
          )
            return null;
        }
        const batch = await tx.vietRadarBatch.create({
          data: { release: scan.release, jobId: scan.jobId, sourceCount: scan.rows.length },
        });
        let newCount = 0;
        for (let start = 0; start < scan.rows.length; start += 500) {
          const inserted = await tx.vietRadarLead.createMany({
            data: scan.rows.slice(start, start + 500).map((row) => ({
              ...row,
              batchId: batch.id,
              firstSeen: new Date(row.firstSeen),
            })),
            skipDuplicates: true,
          });
          newCount += inserted.count;
        }
        const queued = newCount > 0 && destinationHash !== null;
        return tx.vietRadarBatch.update({
          where: { id: batch.id },
          data: {
            newCount,
            deliveryState: newCount === 0 ? "EMPTY" : queued ? "READY" : "PREVIEW",
            destinationHash: queued ? destinationHash : null,
            dueAt: queued ? nextDigestTime(now) : null,
          },
        });
      },
      { timeout: 30000 },
    );
  }

  async claim(now: Date) {
    // Never replay a send interrupted after the provider may have received it.
    await this.db.vietRadarBatch.updateMany({
      where: { deliveryState: "SENDING", dueAt: { lte: now } },
      data: { deliveryState: "REVIEW", lastError: "DELIVERY_INTERRUPTED", dueAt: null },
    });
    const due = { deliveryState: { in: ["READY", "RETRY"] }, dueAt: { lte: now } };
    const batch = await this.db.vietRadarBatch.findFirst({
      where: due,
      orderBy: { dueAt: "asc" },
      select: { id: true },
    });
    if (!batch) return null;
    const claim = await this.db.vietRadarBatch.updateMany({
      where: { id: batch.id, ...due },
      data: {
        deliveryState: "SENDING",
        attempts: { increment: 1 },
        dueAt: new Date(now.getTime() + 5 * 60000),
      },
    });
    if (claim.count !== 1) return null;
    return this.db.vietRadarBatch.findUniqueOrThrow({
      where: { id: batch.id },
      include: { leads: { select: { market: true, phone: true, roomCount: true } } },
    });
  }

  finish(batch: { id: string; attempts: number }, result: ZaloResult, now: Date) {
    const retry = result.state === "RETRY" && batch.attempts < 3;
    return this.db.vietRadarBatch.updateMany({
      where: { id: batch.id, deliveryState: "SENDING", attempts: batch.attempts },
      data: {
        deliveryState: result.state === "RETRY" && !retry ? "BLOCKED" : result.state,
        messageId: result.state === "SENT" ? result.messageId : null,
        lastError: result.state === "SENT" ? null : result.reason,
        dueAt: retry ? new Date(now.getTime() + (batch.attempts === 1 ? 5 : 30) * 60000) : null,
      },
    });
  }
}
