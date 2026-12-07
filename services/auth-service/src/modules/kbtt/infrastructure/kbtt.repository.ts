import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import {
  Prisma,
  type CitizenshipKind,
  type KbttDeclarationStatus,
  type KbttGuestDeclaration,
  type KbttHotelConnection,
  type KbttAutoSubmitRun,
  type KbttAutoSubmitRunStatus,
} from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import type { KbttCatalogKind } from "../domain/schemas/kbtt.schema";
import { kbttUnavailable } from "./kbtt.config";

@Injectable()
export class KbttRepository {
  constructor(private readonly prisma: PrismaService) {}

  async saveUnknownContinuation(runId: string, checkpoint: Record<string, unknown>) {
    await this.prisma.$executeRaw`
      UPDATE "KbttAutoSubmitRun"
      SET "summaryJson" = COALESCE("summaryJson", '{}'::jsonb)
        || jsonb_build_object('unknownResume', ${JSON.stringify(checkpoint)}::jsonb)
      WHERE "id" = ${runId} AND "status" = 'RUNNING'
    `;
  }

  async find(hotelId: string) {
    try {
      return await this.prisma.kbttHotelConnection.findUnique({
        where: { hotelId },
        include: { hotel: true },
      });
    } catch {
      throw kbttUnavailable();
    }
  }

  async findConflictingFacilityConnections(csltId: string, excludeHotelId?: string) {
    const normalizedCsltId = csltId.trim();
    if (!normalizedCsltId) return [];
    try {
      const rows = await this.prisma.kbttHotelConnection.findMany({
        where: {
          csltId: normalizedCsltId,
          ...(excludeHotelId ? { hotelId: { not: excludeHotelId } } : {}),
        },
        select: {
          hotelId: true,
          csltId: true,
          status: true,
          lastConnectedAt: true,
        },
      });
      return Array.isArray(rows)
        ? rows.filter(
            (r) =>
              r &&
              r.csltId === normalizedCsltId &&
              (!excludeHotelId || r.hotelId !== excludeHotelId),
          )
        : [];
    } catch {
      throw kbttUnavailable();
    }
  }

  async save(connection: KbttHotelConnection, providerOrigin = "") {
    return this.saveExclusive(connection, providerOrigin);
  }

  async saveExclusive(connection: KbttHotelConnection, providerOrigin = "") {
    const normalizedCsltId = connection.csltId.trim();
    const lockKey = `kbtt-facility:${providerOrigin.trim().toLowerCase()}:${normalizedCsltId}`;
    const doSave = async (client: any) => {
      if (client.$queryRaw) {
        await client.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text`;
      }
      if (client.kbttHotelConnection?.findMany) {
        const existingConflicts = await client.kbttHotelConnection.findMany({
          where: {
            csltId: normalizedCsltId,
            hotelId: { not: connection.hotelId },
          },
          select: { hotelId: true, csltId: true },
        });
        if (
          Array.isArray(existingConflicts) &&
          existingConflicts.some(
            (r) => r && r.csltId === normalizedCsltId && r.hotelId !== connection.hotelId,
          )
        ) {
          throw new ConflictException({
            code: "KBTT_FACILITY_CONFLICT",
            message:
              "Cơ sở lưu trú BCA này đã được liên kết với một khách sạn khác trên hệ thống. Không thể dùng chung một cơ sở BCA cho nhiều khách sạn.",
          });
        }
      }
      const {
        autoSubmitEnabled: _enabled,
        autoSubmitTime: _time,
        hotel: _hotel,
        ...connectionData
      } = connection as any;
      return await client.kbttHotelConnection.upsert({
        where: { hotelId: connection.hotelId },
        create: {
          ...connectionData,
          autoSubmitEnabled: connection.autoSubmitEnabled,
          autoSubmitTime: connection.autoSubmitTime,
        },
        update: connectionData,
      });
    };

    try {
      if (typeof this.prisma.$transaction === "function") {
        return await this.prisma.$transaction(async (tx) => doSave(tx));
      }
      return await doSave(this.prisma);
    } catch (error: any) {
      if (error instanceof ConflictException) throw error;
      if (error?.code === "P2002") {
        throw new ConflictException({
          code: "KBTT_FACILITY_CONFLICT",
          message:
            "Cơ sở lưu trú BCA này đã được liên kết với một khách sạn khác trên hệ thống. Không thể dùng chung một cơ sở BCA cho nhiều khách sạn.",
        });
      }
      throw kbttUnavailable();
    }
  }

  async findHotelName(hotelId: string): Promise<string | null> {
    try {
      const hotel = await this.prisma.hotel.findUnique({
        where: { id: hotelId },
        select: { name: true },
      });
      return hotel?.name ?? null;
    } catch {
      return null;
    }
  }

  async update(
    connection: KbttHotelConnection,
    data: Partial<
      Omit<KbttHotelConnection, "hotelId" | "ciphertext" | "iv" | "authTag" | "keyVersion">
    >,
  ) {
    try {
      const result = await this.prisma.kbttHotelConnection.updateMany({
        where: { hotelId: connection.hotelId, ciphertext: connection.ciphertext },
        data,
      });
      if (result.count !== 1) throw kbttUnavailable();
      return { ...connection, ...data };
    } catch {
      throw kbttUnavailable();
    }
  }

  async remove(hotelId: string) {
    try {
      await this.prisma.kbttHotelConnection.deleteMany({ where: { hotelId } });
    } catch {
      throw kbttUnavailable();
    }
  }

  async removeIfCurrent(hotelId: string, ciphertext: string): Promise<boolean> {
    try {
      const result = await this.prisma.kbttHotelConnection.deleteMany({
        where: { hotelId, ciphertext },
      });
      return result.count === 1;
    } catch {
      throw kbttUnavailable();
    }
  }

  async findDeclarationsByHotel(
    hotelId: string,
    occupantIds?: string[],
  ): Promise<KbttGuestDeclaration[]> {
    if (occupantIds && occupantIds.length === 0) {
      return [];
    }
    try {
      return await this.prisma.kbttGuestDeclaration.findMany({
        where: {
          hotelId,
          ...(occupantIds ? { occupantId: { in: occupantIds } } : {}),
        },
        distinct: ["occupantId"],
        orderBy: [{ occupantId: "asc" }, { revision: "desc" }, { createdAt: "desc" }],
      });
    } catch {
      throw kbttUnavailable();
    }
  }

  async findLatestDeclaration(
    hotelId: string,
    occupantId: string,
  ): Promise<KbttGuestDeclaration | null> {
    try {
      return await this.prisma.kbttGuestDeclaration.findFirst({
        where: { hotelId, occupantId },
        orderBy: [{ revision: "desc" }, { createdAt: "desc" }],
      });
    } catch {
      throw kbttUnavailable();
    }
  }

  async findOccupant(hotelId: string, occupantId: string) {
    try {
      return await this.prisma.guestStayOccupant.findFirst({
        where: { id: occupantId, hotelId },
        include: {
          stay: {
            include: {
              room: true,
            },
          },
        },
      });
    } catch {
      throw kbttUnavailable();
    }
  }

  async getDeliverySnapshot(hotelId: string, allowedRoomId: string | null) {
    const [summary] = await this.prisma.$queryRaw<
      Array<{
        pendingCount: number;
        reviewCount: number;
        lastSucceededAt: Date | null;
        recentIssues: Array<{
          id: string;
          kind: "INITIAL" | "EXTEND" | "CHECKOUT" | "RECOVER";
          status: "FAILED" | "REJECTED" | "UNKNOWN" | "BLOCKED";
          providerCode: string | null;
          roomNumber: string;
          fullName: string;
          updatedAt: string;
        }>;
      }>
    >`WITH scoped_declarations AS (
      SELECT d.*, o."fullName", r."roomNumber"
      FROM "KbttGuestDeclaration" d
      JOIN "GuestStay" s ON s.id = d."stayId"
      JOIN "GuestStayOccupant" o ON o.id = d."occupantId"
      JOIN "Room" r ON r.id = s."roomId"
      WHERE d."hotelId" = ${hotelId} AND
        (${allowedRoomId}::text IS NULL OR s."roomId" = ${allowedRoomId})
    ), latest_declarations AS (
      SELECT DISTINCT ON ("occupantId") * FROM scoped_declarations
      ORDER BY "occupantId", revision DESC, "createdAt" DESC, id DESC
    ), scoped_operations AS (
      SELECT p.*, o."fullName", r."roomNumber"
      FROM "KbttStayOperation" p
      JOIN "GuestStay" s ON s.id = p."stayId"
      JOIN "GuestStayOccupant" o ON o.id = p."occupantId"
      JOIN "Room" r ON r.id = s."roomId"
      WHERE p."hotelId" = ${hotelId} AND
        (${allowedRoomId}::text IS NULL OR s."roomId" = ${allowedRoomId})
    ), latest_operations AS (
      SELECT DISTINCT ON (p."occupantId", p.kind) p.* FROM scoped_operations p
      JOIN latest_declarations d ON d.id = p."declarationId"
      ORDER BY p."occupantId", p.kind,
        CASE WHEN p.status IN ('UNKNOWN') THEN 0 ELSE 1 END,
        p."createdAt" DESC, p.id DESC
    ), current_operations AS (
      SELECT p.* FROM latest_operations p WHERE p.status <> 'SUPERSEDED'
      AND NOT EXISTS (SELECT 1 FROM latest_operations c WHERE c."occupantId" = p."occupantId"
        AND c."declarationId" = p."declarationId" AND c.kind = 'CHECKOUT'
        AND c.status = 'SUCCEEDED' AND p.kind <> 'CHECKOUT'
        AND p.status NOT IN ('UNKNOWN'))
      AND NOT EXISTS (SELECT 1 FROM latest_operations c WHERE c."occupantId" = p."occupantId"
        AND c."declarationId" = p."declarationId" AND c.kind = 'RECOVER'
        AND c.status = 'SUCCEEDED' AND p.kind = 'EXTEND' AND p.status = 'REJECTED'
        AND c."createdAt" >= p."createdAt" AND c."desiredDepartureAt" >= p."desiredDepartureAt")
    ), issues AS (
      SELECT id, 'INITIAL'::text AS kind,
        CASE WHEN status = 'READY' AND "providerCode" = 'LOCAL_QUEUED' THEN 'FAILED' ELSE status::text END AS status,
        "providerCode", "roomNumber", "fullName", "updatedAt"
      FROM latest_declarations WHERE status IN ('FAILED', 'UNKNOWN')
        OR (status = 'READY' AND "providerCode" = 'LOCAL_QUEUED')
      UNION ALL
      SELECT id, kind::text, status::text, "providerCode", "roomNumber", "fullName", "updatedAt"
      FROM current_operations WHERE status IN ('REJECTED', 'UNKNOWN', 'BLOCKED')
    ) SELECT
      (SELECT count(*) FROM current_operations WHERE status = 'PENDING')::int AS "pendingCount",
      (SELECT count(*)::int FROM issues) AS "reviewCount",
      (SELECT max(success.at) FROM (
        SELECT "submittedAt" AS at FROM scoped_declarations WHERE status = 'SUBMITTED'
        UNION ALL SELECT "resolvedAt" AS at FROM scoped_operations WHERE status = 'SUCCEEDED'
      ) success) AS "lastSucceededAt",
      COALESCE((SELECT jsonb_agg(to_jsonb(recent) ORDER BY recent."updatedAt" DESC, recent.id DESC)
        FROM (SELECT * FROM issues ORDER BY "updatedAt" DESC, id DESC LIMIT 20) recent), '[]'::jsonb)
        AS "recentIssues"`;
    return summary;
  }

  findDeclarationForDispatch(hotelId: string, id: string) {
    return this.prisma.kbttGuestDeclaration.findFirst({
      where: { id, hotelId },
      include: { stay: true },
    });
  }

  async findOccupantsByStay(hotelId: string, stayId: string) {
    try {
      return await this.prisma.guestStayOccupant.findMany({
        where: { hotelId, stayId },
        include: {
          stay: {
            include: {
              room: true,
            },
          },
        },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      });
    } catch {
      throw kbttUnavailable();
    }
  }

  async findStayForOccupantCreation(hotelId: string, stayId: string) {
    try {
      return await this.prisma.guestStay.findFirst({
        where: { id: stayId, hotelId },
        include: { room: true },
      });
    } catch {
      throw kbttUnavailable();
    }
  }

  async createDefaultStayOccupant(
    hotelId: string,
    stay: {
      id: string;
      guestDisplayName: string;
      guestPhone?: string | null;
      guestIdentityNumber?: string | null;
      guestDateOfBirth?: string | null;
      guestGender?: string | null;
      guestNationality?: string | null;
      guestResidencePlace?: string | null;
      room?: { roomNumber: string } | null;
    },
  ) {
    try {
      const normalizedNat = (stay.guestNationality ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/gi, "D")
        .trim()
        .toUpperCase();
      const isVietnamese =
        !normalizedNat ||
        [
          "VN",
          "VNM",
          "VIET NAM",
          "VIETNAM",
          "VIETNAMESE",
          "CHXHCN VIET NAM",
          "CONG HOA XA HOI CHU NGHIA VIET NAM",
        ].includes(normalizedNat);
      return await this.prisma.guestStayOccupant.create({
        data: {
          hotelId,
          stayId: stay.id,
          fullName: stay.guestDisplayName.trim(),
          phone: stay.guestPhone,
          identityNumber: stay.guestIdentityNumber,
          dateOfBirth: stay.guestDateOfBirth,
          gender: stay.guestGender,
          nationality: stay.guestNationality,
          residencePlace: stay.guestResidencePlace,
          citizenshipKind: isVietnamese ? "VIETNAMESE" : "FOREIGN",
          isPrimary: true,
        },
        include: {
          stay: {
            include: {
              room: true,
            },
          },
        },
      });
    } catch {
      throw kbttUnavailable();
    }
  }

  async findActiveSubmittedOccupantByIdentity(
    hotelId: string,
    identityNumber: string,
    excludeOccupantId: string,
  ) {
    try {
      return await this.prisma.guestStayOccupant.findFirst({
        where: {
          hotelId,
          identityNumber,
          id: { not: excludeOccupantId },
          stay: {
            status: { in: ["ACTIVE", "CHECKED_IN", "CHECKOUT_PENDING"] },
            checkedOutAt: null,
          },
          kbttGuestDeclarations: { some: { status: { in: ["SUBMITTED", "UNKNOWN"] } } },
        },
        select: {
          stay: { select: { room: { select: { roomNumber: true } } } },
        },
      });
    } catch {
      throw kbttUnavailable();
    }
  }

  async createDeclaration(data: {
    hotelId: string;
    stayId: string;
    occupantId: string;
    declarationKind: CitizenshipKind;
    revision?: number;
    status?: KbttDeclarationStatus;
    draftPayloadJson: Prisma.InputJsonValue;
    submittedPayloadFingerprint?: string | null;
    providerCode?: string | null;
    providerMessage?: string | null;
  }): Promise<KbttGuestDeclaration> {
    try {
      return await this.prisma.kbttGuestDeclaration.create({
        data: {
          hotelId: data.hotelId,
          stayId: data.stayId,
          occupantId: data.occupantId,
          declarationKind: data.declarationKind,
          revision: data.revision ?? 1,
          status: data.status ?? "DRAFT",
          draftPayloadJson: data.draftPayloadJson,
          submittedPayloadFingerprint: data.submittedPayloadFingerprint ?? null,
          providerCode: data.providerCode ?? null,
          providerMessage: data.providerMessage ?? null,
          version: 1,
        },
      });
    } catch (error: any) {
      if (
        error instanceof ConflictException ||
        error?.code === "P2002" ||
        error?.message?.includes("Unique constraint")
      ) {
        throw new ConflictException({
          code: "DECLARATION_CONFLICT",
          message: "Hồ sơ khai báo đã tồn tại hoặc đang có thao tác tạo đồng thời.",
        });
      }
      throw kbttUnavailable();
    }
  }

  async deleteDeclaration(hotelId: string, occupantId: string) {
    return this.prisma.kbttGuestDeclaration.deleteMany({
      where: { hotelId, occupantId },
    });
  }

  async updateDeclaration(params: {
    id: string;
    hotelId: string;
    expectedVersion: number;
    expectedClaimToken?: string | null;
    expectedStatus?: KbttDeclarationStatus | KbttDeclarationStatus[];
    data: Prisma.KbttGuestDeclarationUpdateManyMutationInput;
  }): Promise<KbttGuestDeclaration> {
    try {
      const { version: _, ...restData } = (params.data ?? {}) as any;
      const where: Prisma.KbttGuestDeclarationWhereInput = {
        id: params.id,
        hotelId: params.hotelId,
        version: params.expectedVersion,
      };
      if (params.expectedClaimToken !== undefined) {
        where.claimToken = params.expectedClaimToken;
      }
      if (params.expectedStatus !== undefined) {
        where.status = Array.isArray(params.expectedStatus)
          ? { in: params.expectedStatus }
          : params.expectedStatus;
      }
      const result = await this.prisma.kbttGuestDeclaration.updateMany({
        where,
        data: {
          ...restData,
          version: params.expectedVersion + 1,
        },
      });
      if (result.count !== 1) {
        throw new ConflictException({
          code: "DECLARATION_CONFLICT",
          message: "Xung đột phiên bản hoặc trạng thái hồ sơ khai báo (CAS conflict).",
        });
      }
      const updated = await this.prisma.kbttGuestDeclaration.findFirst({
        where: { id: params.id, hotelId: params.hotelId },
      });
      if (!updated) {
        throw new NotFoundException("Hồ sơ khai báo không tồn tại.");
      }
      return updated;
    } catch (error) {
      if (error instanceof ConflictException || error instanceof NotFoundException) {
        throw error;
      }
      throw kbttUnavailable();
    }
  }

  async settleAcceptedDeclaration(params: {
    id: string;
    hotelId: string;
    expectedVersion: number;
    expectedClaimToken?: string | null;
    data: Prisma.KbttGuestDeclarationUpdateManyMutationInput;
  }): Promise<KbttGuestDeclaration> {
    try {
      return await this.updateDeclaration(params);
    } catch (error) {
      if (!(error instanceof ConflictException)) {
        throw error;
      }
      // Proof of positive provider acceptance must never be discarded because an intermediate reader incremented version.
      try {
        const current = await this.prisma.kbttGuestDeclaration.findFirst({
          where: { id: params.id, hotelId: params.hotelId },
        });
        if (!current) {
          throw new NotFoundException("Hồ sơ khai báo không tồn tại.");
        }
        if (current.status === "SUBMITTED") {
          return current;
        }
        const { version: _, ...restData } = (params.data ?? {}) as any;
        await this.prisma.kbttGuestDeclaration.updateMany({
          where: {
            id: params.id,
            hotelId: params.hotelId,
            version: current.version,
          },
          data: {
            ...restData,
            version: current.version + 1,
          },
        });
        return (
          (await this.prisma.kbttGuestDeclaration.findFirst({
            where: { id: params.id, hotelId: params.hotelId },
          })) ?? current
        );
      } catch (innerError) {
        if (innerError instanceof NotFoundException) throw innerError;
        throw kbttUnavailable();
      }
    }
  }

  async recoverInterruptedDeclarations(
    hotelId?: string,
    cutoff = new Date(Date.now() - 5 * 60 * 1000),
  ): Promise<number> {
    try {
      if (!this.prisma.kbttGuestDeclaration?.updateMany) return 0;
      const result = await this.prisma.kbttGuestDeclaration.updateMany({
        where: {
          ...(hotelId ? { hotelId } : {}),
          status: "UNKNOWN",
          claimToken: { not: null },
          attemptedAt: { lt: cutoff },
        },
        data: {
          claimToken: null,
          providerCode: "INTERRUPTED_DELIVERY",
          providerMessage:
            "Lần gửi tới BCA bị gián đoạn trước khi xác nhận kết quả; cần đối soát trên cổng BCA trước khi gửi lại.",
        },
      });
      return result?.count ?? 0;
    } catch {
      return 0;
    }
  }

  async updateOccupantCitizenship(
    occupantId: string,
    hotelId: string,
    citizenshipKind: CitizenshipKind,
  ): Promise<void> {
    try {
      await this.prisma.guestStayOccupant.updateMany({
        where: { id: occupantId, hotelId },
        data: { citizenshipKind },
      });
    } catch {
      throw kbttUnavailable();
    }
  }

  async listCatalogItems(params: {
    kind: KbttCatalogKind;
    parentCodeNormalized?: string;
    includeInactive?: boolean;
    limit?: number;
  }) {
    try {
      const where: any = {
        kind: params.kind,
      };
      if (params.parentCodeNormalized !== undefined) {
        where.parentCodeNormalized = params.parentCodeNormalized;
      }
      if (!params.includeInactive) {
        where.isActive = true;
      }
      const limit = Math.min(1000, Math.max(1, params.limit ?? 500));
      return await (this.prisma as any).kbttCatalogItem.findMany({
        where,
        take: limit,
        orderBy: [{ nameVi: "asc" }, { code: "asc" }],
      });
    } catch {
      throw kbttUnavailable();
    }
  }

  async syncCatalogItems(
    kind: KbttCatalogKind,
    parentCodeNormalized: string,
    candidateItems: Array<{
      code: string;
      nameVi: string;
      nameEn: string | null;
      parentCodeNormalized: string;
    }>,
  ) {
    try {
      const now = new Date();
      const candidateCodes = candidateItems.map((i) => i.code);
      return await this.prisma.$transaction(async (tx) => {
        const client = (tx as any).kbttCatalogItem ?? (this.prisma as any).kbttCatalogItem;
        for (const item of candidateItems) {
          await client.upsert({
            where: {
              kind_code_parentCodeNormalized: {
                kind,
                code: item.code,
                parentCodeNormalized: item.parentCodeNormalized,
              },
            },
            create: {
              kind,
              code: item.code,
              parentCodeNormalized: item.parentCodeNormalized,
              nameVi: item.nameVi,
              nameEn: item.nameEn,
              isActive: true,
              fetchedAt: now,
            },
            update: {
              nameVi: item.nameVi,
              nameEn: item.nameEn,
              isActive: true,
              fetchedAt: now,
            },
          });
        }
        await client.updateMany({
          where: {
            kind,
            parentCodeNormalized,
            code: { notIn: candidateCodes },
            isActive: true,
          },
          data: {
            isActive: false,
            fetchedAt: now,
          },
        });
        return {
          kind,
          parentCodeNormalized,
          total: candidateItems.length,
          syncedAt: now,
        };
      });
    } catch {
      throw kbttUnavailable();
    }
  }

  async findHotelsForDailyAutoSubmitSweep() {
    try {
      return await this.prisma.kbttHotelConnection.findMany({
        where: {
          autoSubmitEnabled: true,
          status: "CONNECTED",
        },
        select: {
          hotelId: true,
          autoSubmitTime: true,
          hotel: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      });
    } catch {
      throw kbttUnavailable();
    }
  }

  async findHotelsForTokenRecovery(now: Date = new Date()) {
    try {
      return await this.prisma.kbttHotelConnection.findMany({
        where: {
          autoSubmitEnabled: true,
          status: "DISCONNECTED",
          lastErrorCode: "KBTT_TEMP_DISCONNECTED",
          lastCheckedAt: { lte: new Date(now.getTime() - 60_000) },
        },
        select: { hotelId: true },
        orderBy: [{ lastCheckedAt: "asc" }, { hotelId: "asc" }],
        take: 100,
      });
    } catch {
      throw kbttUnavailable();
    }
  }

  async findDueHotelsForAutoSubmit(_currentHHmm?: string) {
    return this.findHotelsForDailyAutoSubmitSweep();
  }

  async findHotelsWithPendingErrorDeclarations() {
    try {
      return await this.prisma.kbttHotelConnection.findMany({
        where: {
          status: "CONNECTED",
          autoSubmitEnabled: true,
          hotel: {
            kbttGuestDeclarations: {
              some: {
                status: "FAILED",
                stay: {
                  status: { in: ["ACTIVE", "CHECKED_IN", "CHECKOUT_PENDING"] },
                  checkedOutAt: null,
                },
              },
            },
          },
        },
        select: {
          hotelId: true,
          autoSubmitTime: true,
          hotel: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      });
    } catch {
      throw kbttUnavailable();
    }
  }

  async claimAutoSubmitRunLease(
    hotelId: string,
    scheduledForDate: Date,
    dryRun = true,
    leaseTimeoutMinutes = 10,
  ): Promise<KbttAutoSubmitRun | null> {
    try {
      const existing = await this.prisma.kbttAutoSubmitRun.findUnique({
        where: {
          hotelId_scheduledFor: {
            hotelId,
            scheduledFor: scheduledForDate,
          },
        },
      });

      const now = new Date();
      const leaseExpiresAt = new Date(now.getTime() + leaseTimeoutMinutes * 60 * 1000);

      if (existing) {
        if (existing.status !== "RUNNING") {
          return null;
        }
        if (existing.leaseExpiresAt > now) {
          return null;
        }
        const claimed = await this.prisma.kbttAutoSubmitRun.updateMany({
          where: {
            id: existing.id,
            status: "RUNNING",
            leaseExpiresAt: { lte: now },
          },
          data: {
            leaseExpiresAt,
            dryRun,
          },
        });
        if (claimed.count !== 1) return null;
        return await this.prisma.kbttAutoSubmitRun.findUnique({
          where: { id: existing.id },
        });
      }

      return await this.prisma.kbttAutoSubmitRun.create({
        data: {
          hotelId,
          scheduledFor: scheduledForDate,
          status: "RUNNING",
          leaseExpiresAt,
          dryRun,
        },
      });
    } catch (error: any) {
      if (error?.code === "P2002") {
        return null;
      }
      throw kbttUnavailable();
    }
  }

  async renewAutoSubmitRunLease(runId: string, leaseTimeoutMinutes = 10): Promise<boolean> {
    try {
      const now = new Date();
      const leaseExpiresAt = new Date(now.getTime() + leaseTimeoutMinutes * 60 * 1000);
      const res = await this.prisma.kbttAutoSubmitRun.updateMany({
        where: {
          id: runId,
          status: "RUNNING",
          leaseExpiresAt: { gt: now },
        },
        data: {
          leaseExpiresAt,
        },
      });
      return res.count === 1;
    } catch {
      return false;
    }
  }

  async createScheduledAutoSubmitRun(
    hotelId: string,
    scheduledFor: Date,
    dryRun: boolean,
    trigger = "MANUAL_DELAYED",
    extraSummary?: Record<string, unknown>,
  ) {
    try {
      return await this.prisma.kbttAutoSubmitRun.create({
        data: {
          hotelId,
          scheduledFor,
          status: "RUNNING",
          leaseExpiresAt: new Date(scheduledFor.getTime() - 1),
          dryRun,
          summaryJson: { trigger, ...(extraSummary ?? {}) },
        },
      });
    } catch (error: any) {
      if (error?.code === "P2002") {
        if (trigger !== "MANUAL_DELAYED") {
          const existing = await this.prisma.kbttAutoSubmitRun.findUnique({
            where: {
              hotelId_scheduledFor: {
                hotelId,
                scheduledFor,
              },
            },
          });
          if (existing) return existing;
        }
        throw new ConflictException("Đã có một phiên KBTT đang được hẹn.");
      }
      throw kbttUnavailable();
    }
  }

  async findDueScheduledRuns(now: Date = new Date()) {
    try {
      return await this.prisma.kbttAutoSubmitRun.findMany({
        where: {
          status: "RUNNING",
          scheduledFor: { lte: now },
          leaseExpiresAt: { lte: now },
        },
        orderBy: { scheduledFor: "asc" },
        take: 50,
      });
    } catch {
      throw kbttUnavailable();
    }
  }

  async findPendingScheduledAutoSubmitRuns(hotelId?: string) {
    try {
      return await this.prisma.kbttAutoSubmitRun.findMany({
        where: { ...(hotelId ? { hotelId } : {}), status: "RUNNING" },
        orderBy: { scheduledFor: "asc" },
        take: 100,
      });
    } catch {
      throw kbttUnavailable();
    }
  }

  async finalizeAutoSubmitRun(
    runId: string,
    data: {
      status: KbttAutoSubmitRunStatus;
      totalCount: number;
      successCount: number;
      failedCount: number;
      unknownCount: number;
      telegramSent?: boolean;
      summaryJson?: Prisma.InputJsonValue;
    },
  ): Promise<KbttAutoSubmitRun> {
    try {
      return await this.prisma.kbttAutoSubmitRun.update({
        where: { id: runId },
        data: {
          status: data.status,
          totalCount: data.totalCount,
          successCount: data.successCount,
          failedCount: data.failedCount,
          unknownCount: data.unknownCount,
          telegramSent: data.telegramSent ?? false,
          summaryJson: data.summaryJson ?? Prisma.JsonNull,
        },
      });
    } catch {
      throw kbttUnavailable();
    }
  }

  async getAutoSubmitRunHistory(hotelId: string, limit = 20): Promise<KbttAutoSubmitRun[]> {
    try {
      return await this.prisma.kbttAutoSubmitRun.findMany({
        where: { hotelId },
        orderBy: { scheduledFor: "desc" },
        take: Math.min(100, Math.max(1, limit)),
      });
    } catch {
      throw kbttUnavailable();
    }
  }

  async resetAllDeclarationsToDraft(hotelId: string): Promise<number> {
    try {
      const result = await this.prisma.kbttGuestDeclaration.updateMany({
        where: { hotelId },
        data: {
          status: "DRAFT",
          submittedAt: null,
          providerCode: null,
          providerMessage: null,
          submittedPayloadJson: Prisma.DbNull,
          submittedPayloadFingerprint: null,
          providerResponseJson: Prisma.DbNull,
          version: { increment: 1 },
        },
      });
      return result.count;
    } catch {
      throw kbttUnavailable();
    }
  }

  async resetSingleDeclarationToDraft(hotelId: string, occupantId: string): Promise<void> {
    try {
      await this.prisma.kbttGuestDeclaration.updateMany({
        where: { hotelId, occupantId },
        data: {
          status: "DRAFT",
          submittedAt: null,
          providerCode: null,
          providerMessage: null,
          submittedPayloadJson: Prisma.DbNull,
          submittedPayloadFingerprint: null,
          providerResponseJson: Prisma.DbNull,
          version: { increment: 1 },
        },
      });
    } catch {
      throw kbttUnavailable();
    }
  }

  async saveCanonicalDraft(params: {
    hotelId: string;
    stayId: string;
    occupantId: string;
    expectedOccupantUpdatedAt?: Date;
    existing: { id: string; version: number } | null;
    declarationKind: CitizenshipKind;
    draftPayloadJson: Prisma.InputJsonValue;
    profile: {
      fullName?: string;
      phone?: string | null;
      identityNumber?: string;
      gender?: string;
      dateOfBirth?: string;
      nationality?: string;
      residencePlace?: string | null;
      citizenshipKind: CitizenshipKind;
    };
  }): Promise<KbttGuestDeclaration> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const stays = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "GuestStay" WHERE id = ${params.stayId} AND "hotelId" = ${params.hotelId} FOR UPDATE
        `;
        if (!stays.length)
          throw new NotFoundException("Không tìm thấy lượt lưu trú trong khách sạn này.");
        const occupant = await tx.guestStayOccupant.findFirst({
          where: { id: params.occupantId, hotelId: params.hotelId, stayId: params.stayId },
        });
        if (
          !occupant ||
          (params.expectedOccupantUpdatedAt &&
            occupant.updatedAt.getTime() !== params.expectedOccupantUpdatedAt.getTime())
        ) {
          throw new ConflictException({
            code: "DECLARATION_CONFLICT",
            message: "Thông tin khách đã thay đổi. Vui lòng làm mới trước khi lưu.",
          });
        }
        const declarationData = {
          declarationKind: params.declarationKind,
          draftPayloadJson: params.draftPayloadJson,
          status: "DRAFT" as const,
          providerCode: null,
          providerMessage: null,
          providerResponseJson: Prisma.JsonNull,
          submittedAt: null,
        };
        let declaration: KbttGuestDeclaration;
        if (params.existing) {
          const changed = await tx.kbttGuestDeclaration.updateMany({
            where: {
              id: params.existing.id,
              hotelId: params.hotelId,
              stayId: params.stayId,
              occupantId: params.occupantId,
              version: params.existing.version,
              status: { in: ["DRAFT", "READY", "FAILED"] },
            },
            data: { ...declarationData, version: { increment: 1 } },
          });
          if (changed.count !== 1)
            throw new ConflictException({
              code: "DECLARATION_CONFLICT",
              message: "Hồ sơ đã thay đổi hoặc đang gửi. Vui lòng làm mới trước khi lưu.",
            });
          declaration = (await tx.kbttGuestDeclaration.findFirst({
            where: { id: params.existing.id, hotelId: params.hotelId },
          }))!;
        } else {
          declaration = await tx.kbttGuestDeclaration.create({
            data: {
              ...declarationData,
              hotelId: params.hotelId,
              stayId: params.stayId,
              occupantId: params.occupantId,
              revision: 1,
              version: 1,
            },
          });
        }
        const changedProfile = await tx.guestStayOccupant.updateMany({
          where: {
            id: params.occupantId,
            hotelId: params.hotelId,
            stayId: params.stayId,
            updatedAt: occupant.updatedAt,
          },
          data: params.profile,
        });
        if (changedProfile.count !== 1)
          throw new ConflictException({
            code: "DECLARATION_CONFLICT",
            message: "Thông tin khách đã thay đổi. Vui lòng làm mới trước khi lưu.",
          });
        if (occupant.isPrimary) {
          const p = params.profile;
          await tx.guestStay.updateMany({
            where: { id: params.stayId, hotelId: params.hotelId },
            data: {
              guestDisplayName: p.fullName,
              guestPhone: p.phone,
              guestIdentityNumber: p.identityNumber,
              guestGender: p.gender,
              guestDateOfBirth: p.dateOfBirth,
              guestNationality: p.nationality,
              guestResidencePlace: p.residencePlace,
            },
          });
        }
        return declaration;
      });
    } catch (error: any) {
      if (error instanceof ConflictException || error instanceof NotFoundException) throw error;
      if (error?.code === "P2002")
        throw new ConflictException({
          code: "DECLARATION_CONFLICT",
          message: "Hồ sơ khai báo đã tồn tại. Vui lòng làm mới trước khi lưu.",
        });
      throw kbttUnavailable();
    }
  }

  async updateOccupantDetails(
    occupantId: string,
    hotelId: string,
    data: {
      identityNumber?: string;
      fullName?: string;
      gender?: string;
      dateOfBirth?: string;
      nationality?: string;
      residencePlace?: string;
    },
  ): Promise<void> {
    try {
      const updateData: any = {};
      if (data.identityNumber !== undefined) updateData.identityNumber = data.identityNumber;
      if (data.fullName !== undefined) updateData.fullName = data.fullName;
      if (data.gender !== undefined) updateData.gender = data.gender;
      if (data.dateOfBirth !== undefined) updateData.dateOfBirth = data.dateOfBirth;
      if (data.nationality !== undefined) updateData.nationality = data.nationality;
      if (data.residencePlace !== undefined) updateData.residencePlace = data.residencePlace;

      if (Object.keys(updateData).length > 0) {
        await this.prisma.guestStayOccupant.updateMany({
          where: { id: occupantId, hotelId },
          data: updateData,
        });
      }
    } catch {
      throw kbttUnavailable();
    }
  }
}
