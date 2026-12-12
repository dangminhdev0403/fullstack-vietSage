import { randomUUID } from "node:crypto";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { GuestStayStatus, HotelStatus, Prisma, RoomStatus } from "@prisma/client";
import { loadAppConfig } from "../../../common/config/env.config";
import { AppLogger } from "../../../common/logging/app-logger.service";
import { PrismaService } from "../../../prisma/prisma.service";
import type { AllowlistedHotelStructuralProfile } from "../domain/telemetry-sanitizer";
import { OpsTelemetryService } from "./ops-telemetry.service";

const ACTIVE_STAY_STATUSES: GuestStayStatus[] = [
  GuestStayStatus.CHECKED_IN,
  GuestStayStatus.ACTIVE,
  GuestStayStatus.CHECKOUT_PENDING,
];

const WATCHDOG_LOCK_NS = 941021;
const WATCHDOG_LOCK_KEY = 1;

export interface WatchdogScopeOptions {
  hotelIds?: string[];
  graceWindowMs?: number;
  maxHotelsPerRun?: number;
  maxRoomsPerRun?: number;
  queryBudgetMs?: number;
  now?: Date;
}

export interface WatchdogHotelFinding {
  hotelId: string;
  orphanedRoomIds: string[];
  occupiedCount: number;
  excludedTransitionalCount: number;
  profile: AllowlistedHotelStructuralProfile;
}

export interface OccupiedWatchdogRunReport {
  runRequestId: string;
  scannedHotels: number;
  scannedRooms: number;
  anomalyHotelCount: number;
  anomalyRoomCount: number;
  excludedTransitionalCount: number;
  queryDurationMs: number;
  budgetExhausted: boolean;
  skippedOverlap: boolean;
  dbStatementTimeoutApplied: boolean;
  findings: WatchdogHotelFinding[];
  healthyComparisonProfile: AllowlistedHotelStructuralProfile | null;
}

export const OPS_WATCHDOG_OPTIONS = Symbol("OPS_WATCHDOG_OPTIONS");

export interface OccupiedWatchdogOptions {
  enabled?: boolean;
  graceWindowMs?: number;
  maxHotelsPerRun?: number;
  maxRoomsPerRun?: number;
  queryBudgetMs?: number;
}

function isPostgresStatementTimeoutError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const rec = error as { code?: unknown; meta?: { code?: unknown }; message?: unknown };
  if (rec.code === "57014" || rec.meta?.code === "57014") return true;
  if (typeof rec.message === "string" && /statement timeout|57014/i.test(rec.message)) {
    return true;
  }
  return false;
}

/**
 * Pilot read-only watchdog scoped strictly to a single invariant:
 *   Room.status == OCCUPIED without any active GuestStay.
 *
 * Design guardrails:
 * - Strictly read-only enforced inside Postgres (`SET TRANSACTION READ ONLY`).
 * - Non-overlapping execution enforced both in-process and across instances via
 *   `pg_try_advisory_xact_lock`.
 * - Query budget enforced at Postgres via transaction-local `set_config('statement_timeout', ...)`.
 * - Excludes valid transitional states (rooms updated within graceWindowMs
 *   or with a GuestStay checked out within graceWindowMs).
 * - Emits measured query cost before any expansion to money/inventory watchdogs.
 */
@Injectable()
export class OccupiedRoomIntegrityWatchdogService {
  private readonly enabled: boolean;
  private readonly defaultGraceWindowMs: number;
  private readonly defaultMaxHotels: number;
  private readonly defaultMaxRooms: number;
  private readonly defaultBudgetMs: number;
  private isScanning = false;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly opsTelemetry?: OpsTelemetryService,
    @Optional() private readonly logger: AppLogger = new AppLogger(),
    @Optional() @Inject(OPS_WATCHDOG_OPTIONS) options?: OccupiedWatchdogOptions,
  ) {
    const config = options ? null : loadAppConfig();
    this.enabled = options?.enabled ?? config?.opsWatchdog.occupiedEnabled ?? false;
    this.defaultGraceWindowMs =
      options?.graceWindowMs ?? config?.opsWatchdog.occupiedGraceMs ?? 120_000;
    this.defaultMaxHotels =
      options?.maxHotelsPerRun ?? config?.opsWatchdog.occupiedMaxHotels ?? 50;
    this.defaultMaxRooms = options?.maxRoomsPerRun ?? config?.opsWatchdog.occupiedMaxRooms ?? 500;
    this.defaultBudgetMs = options?.queryBudgetMs ?? config?.opsWatchdog.occupiedBudgetMs ?? 3_000;
  }

  @Cron("0 */10 * * * *")
  async runScheduledPilot(): Promise<void> {
    if (!this.enabled) return;
    try {
      await this.scanOnce();
    } catch (error) {
      this.logger.warn("Pilot occupied-room watchdog scheduled run failed non-blocking", {
        module: "observability",
        service: "OccupiedRoomIntegrityWatchdogService",
        operation: "runScheduledPilot",
        event: "OPS_WATCHDOG_FAILED",
        reason: error instanceof Error ? error.name : "unknown",
      });
    }
  }

  async scanOnce(options: WatchdogScopeOptions = {}): Promise<OccupiedWatchdogRunReport> {
    const runRequestId = `wd-occ-${randomUUID().slice(0, 12)}`;

    if (this.isScanning) {
      this.logger.info("Pilot occupied-room watchdog skipped overlapping in-process run", {
        module: "observability",
        service: "OccupiedRoomIntegrityWatchdogService",
        operation: "scanOnce",
        event: "OPS_WATCHDOG_OCCUPIED_SKIPPED_OVERLAP",
        requestId: runRequestId,
        reason: "in_process_overlap",
      });
      return {
        runRequestId,
        scannedHotels: 0,
        scannedRooms: 0,
        anomalyHotelCount: 0,
        anomalyRoomCount: 0,
        excludedTransitionalCount: 0,
        queryDurationMs: 0,
        budgetExhausted: false,
        skippedOverlap: true,
        dbStatementTimeoutApplied: false,
        findings: [],
        healthyComparisonProfile: null,
      };
    }

    this.isScanning = true;
    const startedAt = Date.now();
    const now = options.now ?? new Date();
    const graceWindowMs = Math.max(0, options.graceWindowMs ?? this.defaultGraceWindowMs);
    const maxHotels = Math.max(1, options.maxHotelsPerRun ?? this.defaultMaxHotels);
    const maxRooms = Math.max(1, options.maxRoomsPerRun ?? this.defaultMaxRooms);
    const queryBudgetMs = Math.max(50, options.queryBudgetMs ?? this.defaultBudgetMs);
    const graceCutoff = new Date(now.getTime() - graceWindowMs);

    let scannedHotels = 0;
    let scannedRooms = 0;
    let excludedTransitionalCount = 0;
    let budgetExhausted = false;
    let skippedOverlap = false;
    let dbStatementTimeoutApplied = false;
    const findings: WatchdogHotelFinding[] = [];
    let healthyComparisonProfile: AllowlistedHotelStructuralProfile | null = null;

    try {
      try {
        await this.prisma.$transaction(
          async (tx) => {
            // PostgreSQL requires SET TRANSACTION READ ONLY before any query in the transaction.
            await tx.$executeRaw(Prisma.sql`SET TRANSACTION READ ONLY`);

            const lockRows = await tx.$queryRaw<Array<{ acquired: boolean }>>(
              Prisma.sql`SELECT pg_try_advisory_xact_lock(${WATCHDOG_LOCK_NS}, ${WATCHDOG_LOCK_KEY}) AS acquired`,
            );
            if (!lockRows[0]?.acquired) {
              skippedOverlap = true;
              return;
            }

            const applyDbRemainingBudget = async (): Promise<boolean> => {
              const remainingMs = Math.floor(queryBudgetMs - (Date.now() - startedAt));
              if (remainingMs <= 0) {
                budgetExhausted = true;
                return false;
              }
              const boundedMs = Math.max(50, remainingMs);
              await tx.$queryRaw(
                Prisma.sql`SELECT set_config('statement_timeout', ${String(boundedMs)}, true)`,
              );
              dbStatementTimeoutApplied = true;
              return true;
            };

            if (!(await applyDbRemainingBudget())) {
              return;
            }

            const hotels = await tx.hotel.findMany({
              where: {
                status: HotelStatus.ACTIVE,
                ...(options.hotelIds?.length ? { id: { in: options.hotelIds } } : {}),
              },
              select: {
                id: true,
                status: true,
                staffScopeMode: true,
                directBookingConfig: { select: { isPublished: true } },
                _count: { select: { rooms: true, channelConnections: true } },
              },
              orderBy: { id: "asc" },
              take: maxHotels,
            });

            for (const hotel of hotels) {
              if (scannedRooms >= maxRooms || !(await applyDbRemainingBudget())) {
                budgetExhausted = true;
                break;
              }

              const remainingRooms = Math.max(1, maxRooms - scannedRooms);
              const occupiedRooms = await tx.room.findMany({
                where: {
                  hotelId: hotel.id,
                  status: RoomStatus.OCCUPIED,
                },
                select: {
                  id: true,
                  updatedAt: true,
                  guestStays: {
                    where: {
                      OR: [
                        { status: { in: ACTIVE_STAY_STATUSES } },
                        {
                          status: GuestStayStatus.CHECKED_OUT,
                          checkedOutAt: { gte: graceCutoff },
                        },
                      ],
                    },
                    select: { id: true, status: true, checkedOutAt: true },
                    take: 2,
                  },
                },
                orderBy: { id: "asc" },
                take: remainingRooms,
              });

              scannedHotels += 1;
              scannedRooms += occupiedRooms.length;

              const orphanedRoomIds: string[] = [];
              let hotelTransitional = 0;

              for (const room of occupiedRooms) {
                const hasActiveStay = room.guestStays.some((stay) =>
                  ACTIVE_STAY_STATUSES.includes(stay.status),
                );
                if (hasActiveStay) continue;

                const isRecentlyUpdated = room.updatedAt.getTime() >= graceCutoff.getTime();
                const hasRecentCheckout = room.guestStays.some(
                  (stay) =>
                    stay.status === GuestStayStatus.CHECKED_OUT &&
                    stay.checkedOutAt !== null &&
                    stay.checkedOutAt.getTime() >= graceCutoff.getTime(),
                );

                if (isRecentlyUpdated || hasRecentCheckout) {
                  hotelTransitional += 1;
                  excludedTransitionalCount += 1;
                  continue;
                }

                orphanedRoomIds.push(room.id);
              }

              const profile: AllowlistedHotelStructuralProfile = {
                hotelId: hotel.id,
                hotelStatus: hotel.status,
                staffScopeMode: hotel.staffScopeMode,
                hasDirectBookingConfig: Boolean(hotel.directBookingConfig?.isPublished),
                hasChannexConnection: hotel._count.channelConnections > 0,
                roomCountBucket: bucketRooms(hotel._count.rooms),
                occupiedCount: occupiedRooms.length,
                anomalyCount: orphanedRoomIds.length,
              };

              if (orphanedRoomIds.length > 0) {
                findings.push({
                  hotelId: hotel.id,
                  orphanedRoomIds,
                  occupiedCount: occupiedRooms.length,
                  excludedTransitionalCount: hotelTransitional,
                  profile,
                });
              } else if (!healthyComparisonProfile && occupiedRooms.length > 0) {
                healthyComparisonProfile = profile;
              }
            }
          },
          { timeout: queryBudgetMs + 1_000 },
        );
      } catch (error) {
        if (isPostgresStatementTimeoutError(error)) {
          budgetExhausted = true;
        } else {
          throw error;
        }
      }

      const queryDurationMs = Date.now() - startedAt;
      const anomalyRoomCount = findings.reduce((sum, f) => sum + f.orphanedRoomIds.length, 0);

      if (skippedOverlap) {
        this.logger.info("Pilot occupied-room watchdog skipped overlapping DB lock run", {
          module: "observability",
          service: "OccupiedRoomIntegrityWatchdogService",
          operation: "scanOnce",
          event: "OPS_WATCHDOG_OCCUPIED_SKIPPED_OVERLAP",
          requestId: runRequestId,
          reason: "db_advisory_lock_held",
        });
        return {
          runRequestId,
          scannedHotels: 0,
          scannedRooms: 0,
          anomalyHotelCount: 0,
          anomalyRoomCount: 0,
          excludedTransitionalCount: 0,
          queryDurationMs,
          budgetExhausted: false,
          skippedOverlap: true,
          dbStatementTimeoutApplied: false,
          findings: [],
          healthyComparisonProfile: null,
        };
      }

      const watchdogCost = {
        scannedHotels,
        scannedRooms,
        excludedTransitionalCount,
        queryDurationMs,
        budgetExhausted,
      };

      this.logger.info("Pilot occupied-room integrity watchdog scan completed", {
        module: "observability",
        service: "OccupiedRoomIntegrityWatchdogService",
        operation: "scanOnce",
        event: "OPS_WATCHDOG_OCCUPIED_COMPLETED",
        requestId: runRequestId,
        anomalyHotelCount: findings.length,
        anomalyRoomCount,
        dbStatementTimeoutApplied,
        ...watchdogCost,
      });

      if (this.opsTelemetry && findings.length > 0) {
        for (const finding of findings) {
          await this.opsTelemetry
            .recordInvariantViolation({
              flowKey: "watchdog.occupied_without_stay",
              action: "occupied_room_missing_active_stay",
              errorCode: "OCCUPIED_WITHOUT_ACTIVE_STAY_CONFLICT",
              hotelId: finding.hotelId,
              anomalyCount: finding.orphanedRoomIds.length,
              requestId: runRequestId,
              affectedProfile: finding.profile,
              comparisonProfile: healthyComparisonProfile ?? undefined,
              entityShape: {
                roomStatus: "OCCUPIED",
                activeStayCount: 0,
                recentCheckoutWithinGrace: false,
              },
              watchdogCost,
            })
            .catch(() => {
              // Non-blocking: watchdog reporting failure must not crash scheduler.
            });
        }
      }

      return {
        runRequestId,
        scannedHotels,
        scannedRooms,
        anomalyHotelCount: findings.length,
        anomalyRoomCount,
        excludedTransitionalCount,
        queryDurationMs,
        budgetExhausted,
        skippedOverlap: false,
        dbStatementTimeoutApplied,
        findings,
        healthyComparisonProfile,
      };
    } finally {
      this.isScanning = false;
    }
  }
}

function bucketRooms(count: number): string {
  if (count === 0) return "0";
  if (count <= 10) return "1-10";
  if (count <= 30) return "11-30";
  if (count <= 80) return "31-80";
  return "81+";
}
