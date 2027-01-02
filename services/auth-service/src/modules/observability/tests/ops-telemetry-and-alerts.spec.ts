import { Prisma } from "@prisma/client";
import type { PrismaService } from "../../../prisma/prisma.service";
import { RequestContext } from "../../../common/logging/request-context";
import { ChannexAriSyncTrigger } from "../../../shared/events/channex-ari-sync-trigger";
import { OpsTelegramAlertService } from "../application/ops-telegram-alert.service";
import { OpsTelemetryService } from "../application/ops-telemetry.service";
import { classifyOperationalOutcome } from "../domain/incident-classifier";
import { buildAllowlistedSnapshot, sanitizeRouteTemplate } from "../domain/telemetry-sanitizer";

function createMockLogger() {
  return {
    debug: jest.fn(),
    log: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };
}

interface SimulatedCluster {
  id: string;
  fingerprint: string;
  status: string;
  severity: string;
  classification: string;
  flowKey: string;
  action: string;
  routeTemplate: string;
  errorCode: string;
  httpStatus: number | null;
  releaseSha: string;
  roleCode: string;
  primaryHotelId: string | null;
  affectedHotelIds: string[];
  sampleRequestId: string;
  occurrenceCount: number;
  windowStartedAt: Date;
  firstSeenAt: Date;
  lastSeenAt: Date;
  snapshotJson: unknown;
  telegramChatId: string | null;
  telegramMessageId: string | null;
  lastAlertedAt: Date | null;
  alertedCount: number;
  alertDeliveryState: string;
  alertRevision: number;
  alertDeliveredRevision: number;
  alertAttemptCount: number;
  alertNextRetryAt: Date | null;
  alertClaimedAt: Date | null;
  alertClaimToken: string | null;
  alertLastError: string | null;
  mutedUntil: Date | null;
  expiresAt: Date;
}

interface SimulatedRollup {
  hotelId: string;
  releaseSha: string;
  flowKey: string;
  roleCode: string;
  successCount: number;
  failureCount: number;
  expected4xxCount: number;
}

/**
 * Simulates PostgreSQL atomic single-statement semantics for OpsIncidentCluster
 * (ON CONFLICT atomic upsert, conditional DB claim with lease expiry, token-guarded finalize).
 */
function createAtomicObsPrisma(initialRollups: SimulatedRollup[] = []) {
  const clustersByFp = new Map<string, SimulatedCluster>();
  const clustersById = new Map<string, SimulatedCluster>();
  const rollups = [...initialRollups];

  const isMutedAt = (row: SimulatedCluster, now: Date) =>
    row.status === "MUTED" && row.mutedUntil !== null && row.mutedUntil.getTime() > now.getTime();

  const isClaimable = (row: SimulatedCluster, now: Date, leaseExpiredBefore: Date) => {
    if (isMutedAt(row, now)) return false;
    if (
      row.alertDeliveryState === "PENDING" &&
      (row.alertNextRetryAt === null || row.alertNextRetryAt.getTime() <= now.getTime())
    ) {
      return true;
    }
    if (
      row.alertDeliveryState === "SENDING" &&
      (row.alertClaimedAt === null || row.alertClaimedAt.getTime() <= leaseExpiredBefore.getTime())
    ) {
      return true;
    }
    return false;
  };

  const prisma = {
    clustersById,
    clustersByFp,
    opsTelemetryRollup: {
      findMany: jest
        .fn()
        .mockImplementation(async ({ where }: { where: Record<string, any> }) =>
          rollups.filter(
            (r) =>
              r.releaseSha === where.releaseSha &&
              r.flowKey === where.flowKey &&
              r.roleCode === where.roleCode,
          ),
        ),
    },
    $executeRaw: jest.fn().mockImplementation(async (query: Prisma.Sql) => {
      const sql = query.strings.join(" ");
      if (sql.includes('INSERT INTO "OpsTelemetryRollup"')) {
        return 1;
      }
      return 0;
    }),
    $queryRaw: jest.fn().mockImplementation(async (query: Prisma.Sql) => {
      const sql = query.strings.join(" ");
      const v = query.values;

      if (sql.includes('INSERT INTO "OpsIncidentCluster"')) {
        const [
          id,
          fingerprint,
          severity,
          classification,
          flowKey,
          action,
          routeTemplate,
          errorCode,
          httpStatus,
          releaseSha,
          roleCode,
          hotelId,
          initialHotelsJson,
          sampleRequestId,
          delta,
          windowStartedAt,
          firstSeenAt,
          lastSeenAt,
          snapshotJsonRaw,
          alertNextRetryAt,
          expiresAt,
          ,
          ,
          clusterWindowMs,
        ] = v as [
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          number | null,
          string,
          string,
          string | null,
          string,
          string,
          number,
          Date,
          Date,
          Date,
          string | null,
          Date,
          Date,
          Date,
          Date,
          number,
        ];

        const snapshot = snapshotJsonRaw ? JSON.parse(snapshotJsonRaw) : null;
        const existing = clustersByFp.get(fingerprint);
        if (!existing) {
          const created: SimulatedCluster = {
            id,
            fingerprint,
            status: "OPEN",
            severity,
            classification,
            flowKey,
            action,
            routeTemplate,
            errorCode,
            httpStatus,
            releaseSha,
            roleCode,
            primaryHotelId: hotelId,
            affectedHotelIds: JSON.parse(initialHotelsJson) as string[],
            sampleRequestId,
            occurrenceCount: delta,
            windowStartedAt,
            firstSeenAt,
            lastSeenAt,
            snapshotJson: snapshot,
            telegramChatId: null,
            telegramMessageId: null,
            lastAlertedAt: null,
            alertedCount: 0,
            alertDeliveryState: "PENDING",
            alertRevision: 1,
            alertDeliveredRevision: 0,
            alertAttemptCount: 0,
            alertNextRetryAt,
            alertClaimedAt: null,
            alertClaimToken: null,
            alertLastError: null,
            mutedUntil: null,
            expiresAt,
          };
          clustersByFp.set(fingerprint, created);
          clustersById.set(id, created);
          return [{ ...created, affectedHotelIds: [...created.affectedHotelIds] }];
        }

        const withinWindow =
          lastSeenAt.getTime() <= existing.windowStartedAt.getTime() + clusterWindowMs;
        existing.status = isMutedAt(existing, lastSeenAt) ? "MUTED" : "OPEN";
        existing.occurrenceCount = withinWindow ? existing.occurrenceCount + delta : delta;
        existing.windowStartedAt = withinWindow ? existing.windowStartedAt : windowStartedAt;
        existing.lastSeenAt = lastSeenAt;
        existing.sampleRequestId = sampleRequestId;
        existing.primaryHotelId = existing.primaryHotelId ?? hotelId;
        if (
          hotelId &&
          !existing.affectedHotelIds.includes(hotelId) &&
          existing.affectedHotelIds.length < 50
        ) {
          existing.affectedHotelIds.push(hotelId);
        }
        if (snapshot !== null) existing.snapshotJson = snapshot;
        if (expiresAt.getTime() > existing.expiresAt.getTime()) {
          existing.expiresAt = expiresAt;
        }
        return [{ ...existing, affectedHotelIds: [...existing.affectedHotelIds] }];
      }

      if (sql.includes('"alertRevision" = "alertRevision" + 1')) {
        const [severity, , classification, snapshotRaw, now, , incidentId] = v as [
          string,
          string,
          string,
          string | null,
          Date,
          Date,
          string,
          Date,
        ];
        const row = clustersById.get(incidentId);
        if (!row || isMutedAt(row, now)) return [];
        row.severity = row.severity === "P0" || severity === "P0" ? "P0" : severity;
        row.classification = classification;
        if (snapshotRaw) row.snapshotJson = JSON.parse(snapshotRaw);
        row.alertRevision += 1;
        row.alertAttemptCount = 0;
        row.alertNextRetryAt = now;
        if (row.alertDeliveryState !== "SENDING") {
          row.alertDeliveryState = "PENDING";
        }
        return [{ ...row, affectedHotelIds: [...row.affectedHotelIds] }];
      }

      if (/^\s*UPDATE "OpsIncidentCluster"\s+SET\s+"alertDeliveryState" = 'SENDING'/.test(sql)) {
        const [now, claimToken, , incidentId, , , leaseExpiredBefore] = v as [
          Date,
          string,
          Date,
          string,
          Date,
          Date,
          Date,
        ];
        const row = clustersById.get(incidentId);
        if (!row || !isClaimable(row, now, leaseExpiredBefore)) return [];
        row.alertDeliveryState = "SENDING";
        row.alertClaimedAt = now;
        row.alertClaimToken = claimToken;
        return [{ ...row, affectedHotelIds: [...row.affectedHotelIds] }];
      }

      if (sql.includes('"alertDeliveredRevision" = GREATEST')) {
        const [chatId, messageId, now, sentRev, , , , , incidentId, claimToken] = v as [
          string | null,
          string | null,
          Date,
          number,
          number,
          number,
          Date,
          Date,
          string,
          string,
        ];
        const row = clustersById.get(incidentId);
        if (!row || row.alertClaimToken !== claimToken) return [];
        row.telegramChatId = chatId ?? row.telegramChatId;
        row.telegramMessageId = messageId ?? row.telegramMessageId;
        row.lastAlertedAt = now;
        row.alertedCount += 1;
        row.alertDeliveredRevision = Math.max(row.alertDeliveredRevision, sentRev);
        const hasNewerRev = row.alertRevision > sentRev;
        row.alertDeliveryState = hasNewerRev ? "PENDING" : "SENT";
        row.alertNextRetryAt = hasNewerRev ? now : null;
        row.alertClaimedAt = null;
        row.alertClaimToken = null;
        row.alertLastError = null;
        return [{ ...row, affectedHotelIds: [...row.affectedHotelIds] }];
      }

      if (sql.includes('"alertAttemptCount" =')) {
        const [nextState, nextAttempt, nextRetryAt, lastError, , incidentId, claimToken] = v as [
          string,
          number,
          Date | null,
          string,
          Date,
          string,
          string,
        ];
        const row = clustersById.get(incidentId);
        if (!row || row.alertClaimToken !== claimToken) return [];
        row.alertDeliveryState = nextState;
        row.alertAttemptCount = nextAttempt;
        row.alertNextRetryAt = nextRetryAt;
        row.alertClaimedAt = null;
        row.alertClaimToken = null;
        row.alertLastError = lastError;
        return [{ ...row, affectedHotelIds: [...row.affectedHotelIds] }];
      }

      if (sql.includes('SELECT "id"') && sql.includes('FROM "OpsIncidentCluster"')) {
        const [now, , leaseExpiredBefore, limit] = v as [Date, Date, Date, number];
        const due = Array.from(clustersById.values())
          .filter((row) => isClaimable(row, now, leaseExpiredBefore))
          .sort((a, b) => a.lastSeenAt.getTime() - b.lastSeenAt.getTime())
          .slice(0, limit)
          .map((row) => ({ id: row.id }));
        return due;
      }

      return [];
    }),
  };

  return prisma;
}

describe("Observability telemetry, concurrency, durable delivery & mocked Telegram", () => {
  it("strips URL query strings, entity IDs, and PII from telemetry and snapshots", () => {
    const template = sanitizeRouteTemplate(
      "/api/v1/hotels/cmq2k2lm0003f2oui3ifqp808/stays/c12345678901234567890?phone=0909&token=sec#f",
    );
    expect(template).toBe("/api/v1/hotels/:hotelId/stays/:stayId");
    expect(template).not.toContain("0909");
    expect(template).not.toContain("sec");

    const snapshot = buildAllowlistedSnapshot({
      releaseSha: "0d708ed6",
      flowKey: "booking.write",
      roleCode: "HOTEL_FRONTDESK",
      affectedHotel: { hotelId: "hotel-b", failureCount: 4, successCount: 0, roomCount: 25 },
      comparisonHotel: { hotelId: "hotel-a", failureCount: 0, successCount: 18, roomCount: 24 },
      entityShape: {
        roomStatus: "OCCUPIED",
        activeStayCount: 0,
        guestPhone: "0909123456",
        requestBody: "{ secret: true }",
        authorization: "Bearer xyz",
      },
    });

    const serialized = JSON.stringify(snapshot);
    expect(snapshot.affectedHotel?.roomCountBucket).toBe("11-30");
    expect(snapshot.entityShape).toEqual({ roomStatus: "OCCUPIED", activeStayCount: 0 });
    expect(serialized).not.toMatch(/0909123456|requestBody|Bearer|secret/);
  });

  it("classifies expected 403/404/409 as stats-only and does not default single 5xx to P0", () => {
    expect(
      classifyOperationalOutcome({
        httpStatus: 500,
        errorCode: "INTERNAL_SERVER_ERROR",
        action: "RoomsController.list",
        impact: "LOW",
        windowFailureCount: 1,
      }),
    ).toMatchObject({ classification: "SYSTEM_FAILURE", severity: "P1", alertable: true });

    expect(
      classifyOperationalOutcome({
        httpStatus: 500,
        errorCode: "INTERNAL_SERVER_ERROR",
        action: "BillingController.checkout",
        impact: "HIGH",
        windowFailureCount: 3,
      }),
    ).toMatchObject({ classification: "SYSTEM_FAILURE", severity: "P0", alertable: true });

    for (const status of [403, 404, 409]) {
      expect(
        classifyOperationalOutcome({
          httpStatus: status,
          errorCode: status === 403 ? "FORBIDDEN" : "BUSINESS_CONFLICT",
          action: "ReservationsController.create",
          impact: "HIGH",
          authzDecisionReason: status === 403 ? "insufficient_business_permission" : undefined,
        }),
      ).toMatchObject({ alertable: false, statsOnly: true });
    }

    expect(
      classifyOperationalOutcome({
        errorCode: "CHANNEX_ARI_SYNC_FAILED",
        action: "channex_availability_sync",
        impact: "HIGH",
        isPostCommitAsyncFailure: true,
      }),
    ).toMatchObject({
      classification: "POST_COMMIT_ASYNC_FAILURE",
      severity: "P0",
      alertable: true,
    });
  });

  it("keeps exact count and avoids duplicate alerts under concurrent requests", async () => {
    const prisma = createAtomicObsPrisma([
      {
        hotelId: "hotel-a",
        releaseSha: "0d708ed6",
        flowKey: "billing.checkout",
        roleCode: "HOTEL_FRONTDESK",
        successCount: 18,
        failureCount: 0,
        expected4xxCount: 0,
      },
    ]);

    const telegramCalls: Array<{ url: string; body: Record<string, any> }> = [];
    const mockFetch = jest.fn(async (url: string, init?: RequestInit) => {
      // Introduce async delay so concurrent workers contend on DB claim.
      await new Promise((resolve) => setTimeout(resolve, 10));
      if (typeof init?.body !== "string") throw new Error("Expected a JSON request body");
      const body = JSON.parse(init.body);
      telegramCalls.push({ url, body });
      return new Response(JSON.stringify({ ok: true, result: { message_id: 778899 } }), {
        status: 200,
      });
    });

    const alertService = new OpsTelegramAlertService(createMockLogger() as never, {
      botToken: "mock-deploy-bot-token",
      chatId: "-1005830729638",
      fetchImpl: mockFetch,
      maxRetries: 2,
      baseBackoffMs: 0,
    });

    const telemetry = new OpsTelemetryService(
      prisma as unknown as PrismaService,
      alertService,
      createMockLogger() as never,
      { enabled: true, releaseSha: "0d708ed6", retryBaseMs: 1_000, claimLeaseMs: 60_000 },
    );

    const fixedNow = new Date("2026-12-11T15:00:00.000Z");
    await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        telemetry.recordHttpOutcome({
          requestId: `req-race-${String(idx + 1).padStart(3, "0")}`,
          method: "POST",
          url: "/api/v1/hotels/hotel-b/billing/checkout?token=hidden",
          statusCode: 500,
          errorCode: "PRISMA_CLIENT_KNOWN_REQUEST_ERROR",
          action: "BillingController.checkout",
          hotelId: "hotel-b",
          roleCode: "HOTEL_FRONTDESK",
          releaseSha: "0d708ed6",
          now: fixedNow,
        }),
      ),
    );

    const stored = Array.from(prisma.clustersById.values());
    expect(stored).toHaveLength(1);
    expect(stored[0].occurrenceCount).toBe(10);
    expect(stored[0].severity).toBe("P0");
    expect(stored[0].affectedHotelIds).toEqual(["hotel-b"]);

    // Exactly one sendMessage happened during the concurrent burst; if revision bumped mid-send,
    // flushPendingAlerts delivers the updated editMessageText cleanly.
    const sends = telegramCalls.filter((c) => c.url.endsWith("/sendMessage"));
    expect(sends).toHaveLength(1);

    if (stored[0].alertDeliveryState === "PENDING") {
      const flush = await telemetry.flushPendingAlerts(new Date(fixedNow.getTime() + 1_000));
      expect(flush.delivered).toBe(1);
    }

    expect(stored[0].alertDeliveryState).toBe("SENT");
    expect(stored[0].telegramMessageId).toBe("778899");
    const lastBody = telegramCalls[telegramCalls.length - 1].body;
    expect(lastBody.chat_id).toBe("-1005830729638");
    expect(String(lastBody.text)).toContain("#PROD_INCIDENT");
    expect(String(lastBody.text)).toContain("hotel-a");
    expect(String(lastBody.text)).not.toContain("hidden");
  });

  it("reclaims stale SENDING leases after restart without waiting for new requests", async () => {
    const prisma = createAtomicObsPrisma();
    let failMode = true;
    const mockFetch = jest.fn(async () => {
      if (failMode) {
        return new Response(JSON.stringify({ ok: false, description: "Bad Gateway" }), {
          status: 502,
        });
      }
      return new Response(JSON.stringify({ ok: true, result: { message_id: 990011 } }), {
        status: 200,
      });
    });

    const alertService = new OpsTelegramAlertService(createMockLogger() as never, {
      botToken: "mock-deploy-bot-token",
      chatId: "-1005830729638",
      fetchImpl: mockFetch,
      maxRetries: 1,
      baseBackoffMs: 0,
    });

    const telemetry = new OpsTelemetryService(
      prisma as unknown as PrismaService,
      alertService,
      createMockLogger() as never,
      {
        enabled: true,
        releaseSha: "0d708ed6",
        maxDeliveryAttempts: 3,
        retryBaseMs: 10_000,
        claimLeaseMs: 60_000,
      },
    );

    const t0 = new Date("2026-12-11T15:00:00.000Z");
    const first = await telemetry.recordHttpOutcome({
      requestId: "req-retry-0001",
      method: "POST",
      url: "/api/v1/hotels/hotel-b/stays",
      statusCode: 500,
      errorCode: "INTERNAL_SERVER_ERROR",
      action: "StaysController.checkIn",
      hotelId: "hotel-b",
      roleCode: "HOTEL_FRONTDESK",
      releaseSha: "0d708ed6",
      now: t0,
    });

    expect(first?.alertDelivered).toBe(false);
    expect(first?.alertDeliveryState).toBe("PENDING");
    const row = prisma.clustersById.get(first!.id)!;
    expect(row.alertAttemptCount).toBe(1);
    expect(row.alertNextRetryAt).toEqual(new Date(t0.getTime() + 10_000));

    // Before backoff elapses, scanner skips it cleanly.
    const tooEarly = await telemetry.flushPendingAlerts(new Date(t0.getTime() + 5_000));
    expect(tooEarly.scanned).toBe(0);

    // Simulate runner crash mid-send: row stuck in SENDING with stale claim timestamp.
    row.alertDeliveryState = "SENDING";
    row.alertClaimedAt = t0;
    row.alertClaimToken = "crashed-worker-token";
    failMode = false;

    // Independent scanner after claim lease expires reclaims and delivers with ZERO new HTTP reqs.
    const recovered = await telemetry.flushPendingAlerts(new Date(t0.getTime() + 65_000));
    expect(recovered).toMatchObject({ scanned: 1, delivered: 1, deadLettered: 0 });
    expect(row.alertDeliveryState).toBe("SENT");
    expect(row.telegramMessageId).toBe("990011");
  });

  it("stops retrying at maxDeliveryAttempts by transitioning to DEAD_LETTER", async () => {
    const prisma = createAtomicObsPrisma();
    const mockFetch = jest.fn(
      async () =>
        new Response(JSON.stringify({ ok: false, description: "Service Unavailable" }), {
          status: 503,
        }),
    );

    const alertService = new OpsTelegramAlertService(createMockLogger() as never, {
      botToken: "mock-deploy-bot-token",
      chatId: "-1005830729638",
      fetchImpl: mockFetch,
      maxRetries: 1,
      baseBackoffMs: 0,
    });

    const telemetry = new OpsTelemetryService(
      prisma as unknown as PrismaService,
      alertService,
      createMockLogger() as never,
      {
        enabled: true,
        releaseSha: "0d708ed6",
        maxDeliveryAttempts: 3,
        retryBaseMs: 5_000,
        retryMaxMs: 60_000,
      },
    );

    const t0 = new Date("2026-12-11T16:00:00.000Z");
    const rec = await telemetry.recordHttpOutcome({
      requestId: "req-dlq-0001",
      method: "POST",
      url: "/api/v1/hotels/hotel-b/stays",
      statusCode: 500,
      errorCode: "INTERNAL_SERVER_ERROR",
      action: "StaysController.checkIn",
      hotelId: "hotel-b",
      now: t0,
    });
    const row = prisma.clustersById.get(rec!.id)!;
    expect(row.alertAttemptCount).toBe(1);
    expect(row.alertDeliveryState).toBe("PENDING");

    // Attempt 2 -> rescheduled
    const flush2 = await telemetry.flushPendingAlerts(new Date(t0.getTime() + 10_000));
    expect(flush2).toMatchObject({ scanned: 1, delivered: 0, rescheduled: 1, deadLettered: 0 });
    expect(row.alertAttemptCount).toBe(2);

    // Attempt 3 -> hits maxDeliveryAttempts => DEAD_LETTER
    const flush3 = await telemetry.flushPendingAlerts(new Date(t0.getTime() + 40_000));
    expect(flush3).toMatchObject({ scanned: 1, delivered: 0, rescheduled: 0, deadLettered: 1 });
    expect(row.alertDeliveryState).toBe("DEAD_LETTER");
    expect(row.alertNextRetryAt).toBeNull();

    // Subsequent sweep makes zero additional Telegram calls.
    const callsBefore = mockFetch.mock.calls.length;
    const flush4 = await telemetry.flushPendingAlerts(new Date(t0.getTime() + 300_000));
    expect(flush4.scanned).toBe(0);
    expect(mockFetch.mock.calls.length).toBe(callsBefore);
  });

  it("never throws or blocks main flow when telemetry DB or Telegram fails", async () => {
    const failingPrisma = {
      $executeRaw: jest.fn().mockRejectedValue(new Error("DB_DOWN")),
      $queryRaw: jest.fn().mockRejectedValue(new Error("DB_DOWN")),
    };
    const failingFetch = jest.fn().mockRejectedValue(new Error("ECONNRESET"));
    const alertService = new OpsTelegramAlertService(createMockLogger() as never, {
      botToken: "mock-token",
      chatId: "-1005830729638",
      fetchImpl: failingFetch,
      maxRetries: 2,
      baseBackoffMs: 0,
    });
    const telemetry = new OpsTelemetryService(
      failingPrisma as unknown as PrismaService,
      alertService,
      createMockLogger() as never,
      { enabled: true, releaseSha: "0d708ed6" },
    );

    expect(() =>
      telemetry.recordHttpOutcomeNonBlocking({
        requestId: "req-nonblock-01",
        method: "POST",
        url: "/api/v1/hotels/hotel-b/stays",
        statusCode: 500,
      }),
    ).not.toThrow();

    const alertResult = await alertService.sendOrUpdateAlert({
      incidentId: "inc-net-fail",
      severity: "P1",
      classification: "SYSTEM_FAILURE",
      flowKey: "front_desk.stay_ops",
      action: "StaysController.checkIn",
      routeTemplate: "/api/v1/hotels/:hotelId/stays",
      errorCode: "INTERNAL_SERVER_ERROR",
      httpStatus: 500,
      releaseSha: "0d708ed6",
      roleCode: "HOTEL_FRONTDESK",
      sampleRequestId: "req-nonblock-01",
      occurrenceCount: 1,
      affectedHotelIds: ["hotel-b"],
    });
    expect(alertResult.delivered).toBe(false);
    expect(alertResult.attempts).toBe(2);
  });

  it("propagates x-request-id into async ChannexAriSyncTrigger failures", async () => {
    const trigger = new ChannexAriSyncTrigger();
    const hookCalls: Array<{ hotelId: string; requestId: string; errorCode: string }> = [];

    trigger.registerHandler(async () => {
      const ctx = RequestContext.get();
      expect(ctx?.requestId).toBe("req-parent-booking-999");
      throw new Error("CHANNEX_503");
    });
    trigger.registerFailureHook((failure) => {
      hookCalls.push({
        hotelId: failure.hotelId,
        requestId: failure.requestId,
        errorCode: failure.errorCode,
      });
    });

    RequestContext.run(
      {
        requestId: "req-parent-booking-999",
        hotelId: "hotel-b",
        roleCode: "HOTEL_FRONTDESK",
        releaseSha: "0d708ed6",
      },
      () => {
        trigger.triggerAvailabilitySync("hotel-b", "2026-12-11", "2026-12-12");
      },
    );

    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));

    expect(hookCalls).toEqual([
      {
        hotelId: "hotel-b",
        requestId: "req-parent-booking-999",
        errorCode: "CHANNEX_ARI_SYNC_FAILED",
      },
    ]);
  });
});
