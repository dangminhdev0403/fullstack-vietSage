import { randomUUID } from "node:crypto";
import { AppLogger } from "../src/common/logging/app-logger.service";
import { OpsTelegramAlertService } from "../src/modules/observability/application/ops-telegram-alert.service";
import { OpsTelemetryService } from "../src/modules/observability/application/ops-telemetry.service";
import { PrismaService } from "../src/prisma/prisma.service";

describe("Ops alerts on PostgreSQL", () => {
  const logger = new AppLogger();
  const database = new PrismaService(logger);
  const releaseSha = `qa-ops-${randomUUID()}`;

  beforeAll(async () => {
    await database.$connect();
  });

  afterAll(async () => {
    try {
      await database.opsIncidentCluster.deleteMany({ where: { releaseSha } });
      await database.opsTelemetryRollup.deleteMany({ where: { releaseSha } });
    } finally {
      await database.$disconnect();
    }
  });

  it("retains concurrent failures and commits the alert ID when a restarted worker retries", async () => {
    const settings = { enabled: true, releaseSha, retryBaseMs: 1_000 };
    const recorder = new OpsTelemetryService(database, undefined, logger, settings);

    await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        recorder.recordHttpOutcome({
          requestId: `qa-upload-${index.toString().padStart(2, "0")}`,
          method: "POST",
          url: "/hotels/qa-hotel/rooms",
          action: "qa_concurrent_room_errors",
          statusCode: 500,
          errorCode: "QA_SYNTHETIC_FAILURE",
          roleCode: "HOTEL_FRONTDESK",
          hotelId: index % 2 === 0 ? "qa-hotel-a" : "qa-hotel-b",
        }),
      ),
    );

    const incidents = await database.opsIncidentCluster.findMany({ where: { releaseSha } });
    expect(incidents).toHaveLength(1);
    const [incident] = incidents;
    expect(incident).toMatchObject({
      occurrenceCount: 12,
      affectedHotelIds: expect.arrayContaining(["qa-hotel-a", "qa-hotel-b"]),
      alertDeliveryState: "PENDING",
    });

    const sender = new OpsTelegramAlertService(logger, {
      botToken: "synthetic-test",
      chatId: "-12345",
    });
    const delivery = jest
      .spyOn(sender, "sendOrUpdateAlert")
      .mockResolvedValueOnce({
        delivered: false,
        skippedReason: "synthetic_unavailable",
        attempts: 1,
      })
      .mockResolvedValueOnce({ delivered: true, chatId: "-12345", messageId: "42", attempts: 1 });

    const firstWorker = new OpsTelemetryService(database, sender, logger, settings);
    const failed = await firstWorker.claimAndDeliverIncident(incident.id, new Date());
    expect(failed).toMatchObject({ claimed: true, delivered: false, finalState: "PENDING" });

    const pending = await database.opsIncidentCluster.findUniqueOrThrow({
      where: { id: incident.id },
    });
    expect(pending.alertNextRetryAt).toBeInstanceOf(Date);
    const retryAt = new Date(pending.alertNextRetryAt!.getTime() + 1);
    const retryWorker = new OpsTelemetryService(database, sender, logger, settings);
    const results = await Promise.all([
      retryWorker.claimAndDeliverIncident(incident.id, retryAt),
      new OpsTelemetryService(database, sender, logger, settings).claimAndDeliverIncident(
        incident.id,
        retryAt,
      ),
    ]);
    expect(results.filter((result) => result.delivered)).toHaveLength(1);
    expect(delivery).toHaveBeenCalledTimes(2);
    await expect(
      database.opsIncidentCluster.findUnique({ where: { id: incident.id } }),
    ).resolves.toMatchObject({ alertDeliveryState: "SENT", telegramMessageId: "42" });
    const expiredAt = new Date(0);
    await database.opsIncidentCluster.update({
      where: { id: incident.id },
      data: { expiresAt: expiredAt },
    });
    await database.opsTelemetryRollup.updateMany({
      where: { releaseSha },
      data: { expiresAt: expiredAt },
    });
    await retryWorker.pruneExpiredTelemetry();
    expect(await database.opsIncidentCluster.count({ where: { releaseSha } })).toBe(0);
    expect(await database.opsTelemetryRollup.count({ where: { releaseSha } })).toBe(0);
  }, 15_000);

  it("ignores expected input and access failures in the hotel comparison while retaining real 4xx defects", async () => {
    const recorder = new OpsTelemetryService(database, undefined, logger, {
      enabled: true,
      releaseSha,
    });
    const roomRequest = {
      method: "POST",
      url: "/hotels/qa-hotel/rooms",
      action: "qa_room_request_validation",
      roleCode: "HOTEL_FRONTDESK",
      hotelId: "qa-hotel-peer",
    };
    const defectsBefore = await database.opsIncidentCluster.count({ where: { releaseSha } });
    for (const statusCode of [200, 400, 401, 403, 404, 409, 422, 429]) {
      await expect(recorder.recordHttpOutcome({ ...roomRequest, statusCode })).resolves.toBeNull();
    }
    expect(await database.opsIncidentCluster.count({ where: { releaseSha } })).toBe(defectsBefore);

    const affectedHotel = "qa-hotel-affected";
    await recorder.recordHttpOutcome({
      ...roomRequest,
      hotelId: affectedHotel,
      statusCode: 400,
      errorCode: "PRISMA_NULL_CONSTRAINT_VIOLATION",
    });
    await expect(
      recorder.compareHotelsOnSameSlice({
        releaseSha,
        flowKey: "property.rooms",
        roleCode: roomRequest.roleCode,
        failedHotelId: affectedHotel,
      }),
    ).resolves.toMatchObject({
      affectedHotel: { hotelId: affectedHotel, successCount: 0, failureCount: 1 },
      comparisonHotel: { hotelId: roomRequest.hotelId, successCount: 1, failureCount: 0 },
    });
    await expect(
      database.opsIncidentCluster.count({
        where: {
          releaseSha,
          classification: "APP_CONFIG_DEFECT",
          errorCode: "PRISMA_NULL_CONSTRAINT_VIOLATION",
        },
      }),
    ).resolves.toBe(1);
  });

  it("counts each restricted ingress event once across parallel retries", async () => {
    const recorder = new OpsTelemetryService(database, undefined, logger, {
      enabled: true,
      releaseSha,
    });
    const eventId = randomUUID().replaceAll("-", "");
    try {
      const event = {
        eventId,
        requestId: "ingress-qa-502",
        status: 502 as const,
        routeTemplate: "/api/:route" as const,
      };
      await Promise.all([
        recorder.recordNginxIngress(event),
        recorder.recordNginxIngress(event),
        recorder.recordNginxIngress(event),
      ]);
      const incident = await database.opsIncidentCluster.findFirstOrThrow({
        where: { releaseSha, flowKey: "nginx.ingress" },
      });
      expect(incident).toMatchObject({
        occurrenceCount: 1,
        alertDeliveryState: "PENDING",
        errorCode: "NGINX_BAD_GATEWAY",
        sampleRequestId: "ingress-qa-502",
      });
      expect(await database.opsNginxIngressReceipt.count({ where: { id: eventId } })).toBe(1);
    } finally {
      await database.opsNginxIngressReceipt.deleteMany({ where: { id: eventId } });
    }
  });
});
