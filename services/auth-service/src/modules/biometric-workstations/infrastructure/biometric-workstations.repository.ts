import { Injectable } from "@nestjs/common";
import { HotelFeatureStatus, Prisma } from "@prisma/client";
import { FRONTDESK_HN2N_CCCD_SCANNER } from "../../../common/config/hotel-features.registry";
import { PrismaService } from "../../../prisma/prisma.service";
import { verifyVerifierChallenge } from "../domain/pkce.util";

const enabledScannerFeature = {
  some: {
    featureKey: FRONTDESK_HN2N_CCCD_SCANNER,
    status: HotelFeatureStatus.ENABLED,
  },
} as const;

function activeWorkstationWhere(hotelId: string, at: Date): Prisma.BiometricWorkstationWhereInput {
  return {
    hotelId,
    revokedAt: null,
    OR: [{ expiresAt: null }, { expiresAt: { gt: at } }],
  };
}

@Injectable()
export class BiometricWorkstationsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createPairing(input: {
    codeHash: string;
    hotelId: string;
    operatorId: string;
    expiresAt: Date;
    verifierChallenge?: string | null;
  }) {
    await this.prisma.biometricWorkstationPairing.create({
      data: {
        codeHash: input.codeHash,
        hotelId: input.hotelId,
        operatorId: input.operatorId,
        expiresAt: input.expiresAt,
        verifierChallenge: input.verifierChallenge ?? null,
      },
    });
  }

  async hasBoundWorkstation(hotelId: string, at: Date) {
    return Boolean(await this.prisma.biometricWorkstation.findFirst({
      where: activeWorkstationWhere(hotelId, at),
      select: { id: true },
    }));
  }

  async consumePairing(input: {
    codeHash: string;
    consumedAt: Date;
    workstationTokenHash: string;
    workstationExpiresAt: Date;
  }) {
    const { codeHash, consumedAt, workstationTokenHash, workstationExpiresAt } = input;

    try {
      return await this.prisma.$transaction(
        async (prisma) => {
          const pairing = await prisma.biometricWorkstationPairing.findFirst({
            where: {
              codeHash,
              consumedAt: null,
              expiresAt: { gt: consumedAt },
              hotel: { featureEntitlements: enabledScannerFeature },
            },
            select: { id: true, hotelId: true, verifierChallenge: true },
          });
          if (!pairing) return null;

          // Rule: Challenge-bound codes cannot use legacy pair
          if (pairing.verifierChallenge !== null && pairing.verifierChallenge !== undefined) {
            return null;
          }

          const durable = await prisma.biometricWorkstation.findFirst({
            where: { hotelId: pairing.hotelId, revokedAt: null, expiresAt: null },
            select: { id: true },
          });
          if (durable) return { conflict: true } as const;

          const consumed = await prisma.biometricWorkstationPairing.updateMany({
            where: {
              id: pairing.id,
              consumedAt: null,
              hotel: { featureEntitlements: enabledScannerFeature },
            },
            data: { consumedAt },
          });
          if (consumed.count !== 1) return null;

          await prisma.biometricWorkstation.create({
            data: {
              tokenHash: workstationTokenHash,
              hotelId: pairing.hotelId,
              lastSeenAt: consumedAt,
              expiresAt: workstationExpiresAt,
            },
          });
          return { hotelId: pairing.hotelId };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
        return null;
      }
      throw error;
    }
  }

  async consumeEnrollment(input: {
    codeHash: string;
    consumedAt: Date;
    workstationTokenHash: string;
    verifier: string;
  }) {
    const { codeHash, consumedAt, workstationTokenHash, verifier } = input;

    try {
      return await this.prisma.$transaction(
        async (prisma) => {
          const pairing = await prisma.biometricWorkstationPairing.findFirst({
            where: {
              codeHash,
              consumedAt: null,
              expiresAt: { gt: consumedAt },
              hotel: { featureEntitlements: enabledScannerFeature },
            },
            select: { id: true, hotelId: true, verifierChallenge: true },
          });
          if (!pairing) return null;

          // Rule: Legacy codes (without challenge) cannot use the new exchange
          if (!pairing.verifierChallenge) {
            return null;
          }

          // Rule: constant-time or hash-based verifier check
          if (!verifyVerifierChallenge(verifier, pairing.verifierChallenge)) {
            return null;
          }

          const bound = await prisma.biometricWorkstation.findFirst({
            where: activeWorkstationWhere(pairing.hotelId, consumedAt),
            select: { id: true },
          });
          if (bound) return { conflict: true } as const;

          const consumed = await prisma.biometricWorkstationPairing.updateMany({
            where: {
              id: pairing.id,
              consumedAt: null,
              hotel: { featureEntitlements: enabledScannerFeature },
            },
            data: { consumedAt },
          });
          if (consumed.count !== 1) return null;

          // Rule: Durable credentials use expiresAt null
          const workstation = await prisma.biometricWorkstation.create({
            data: {
              tokenHash: workstationTokenHash,
              hotelId: pairing.hotelId,
              lastSeenAt: consumedAt,
              expiresAt: null,
            },
            select: { id: true, hotelId: true },
          });
          return { hotelId: pairing.hotelId, workstationId: workstation.id };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
        return null;
      }
      throw error;
    }
  }

  async authenticate(tokenHash: string, seenAt: Date, renewUntil: Date) {
    return this.prisma.$transaction(async (prisma) => {
      const workstation = await prisma.biometricWorkstation.findFirst({
        where: {
          tokenHash,
          revokedAt: null,
          OR: [{ expiresAt: null }, { expiresAt: { gt: seenAt } }],
          hotel: { featureEntitlements: enabledScannerFeature },
        },
        select: { id: true, hotelId: true, expiresAt: true },
      });
      if (!workstation) return null;

      // Durable credentials keep expiresAt null across offline periods; legacy credentials renew
      const updateData: { lastSeenAt: Date; expiresAt?: Date } = { lastSeenAt: seenAt };
      if (workstation.expiresAt !== null && workstation.expiresAt !== undefined) {
        updateData.expiresAt = renewUntil;
      }

      const authenticated = await prisma.biometricWorkstation.updateMany({
        where: {
          id: workstation.id,
          revokedAt: null,
        },
        data: updateData,
      });
      return authenticated.count === 1 ? { id: workstation.id, hotelId: workstation.hotelId } : null;
    });
  }

  async getWorkstationStatus(hotelId: string, cutoff: Date, at: Date) {
    const latest = await this.prisma.biometricWorkstation.findFirst({
      where: activeWorkstationWhere(hotelId, at),
      orderBy: { lastSeenAt: "desc" },
      select: { lastSeenAt: true },
    });
    return { bound: Boolean(latest), online: Boolean(latest && latest.lastSeenAt >= cutoff) };
  }

  async revokeWorkstation(tokenHash: string, revokedAt: Date) {
    return this.prisma.$transaction(async (prisma) => {
      const workstation = await prisma.biometricWorkstation.findFirst({
        where: {
          tokenHash,
        },
        select: { id: true, hotelId: true, revokedAt: true, expiresAt: true },
      });
      // Return null if not found, already revoked, or expired legacy token
      if (!workstation || workstation.revokedAt !== null) return null;
      if (
        workstation.expiresAt !== null &&
        workstation.expiresAt !== undefined &&
        workstation.expiresAt <= revokedAt
      ) {
        return null;
      }

      const updated = await prisma.biometricWorkstation.updateMany({
        where: {
          id: workstation.id,
          revokedAt: null,
        },
        data: { revokedAt },
      });
      return updated.count === 1 ? { id: workstation.id, hotelId: workstation.hotelId } : null;
    });
  }

  async revokeHotel(hotelId: string, revokedAt: Date) {
    const [workstations] = await this.prisma.$transaction([
      this.prisma.biometricWorkstation.updateMany({
        where: { hotelId, revokedAt: null },
        data: { revokedAt },
      }),
      this.prisma.biometricWorkstationPairing.deleteMany({ where: { hotelId, consumedAt: null } }),
    ]);
    return workstations.count;
  }
}
