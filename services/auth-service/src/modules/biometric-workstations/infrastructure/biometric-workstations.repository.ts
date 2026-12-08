import { Injectable } from "@nestjs/common";
import {
  AuthSessionStatus,
  HotelFeatureStatus,
  Prisma,
  UserRoleStatus,
  UserStatus,
} from "@prisma/client";
import {
  CANONICAL_HOTEL_FEATURE_KEYS,
  FRONTDESK_CAMERA_INTEGRATION,
  FRONTDESK_HN2N_CCCD_SCANNER,
  type HotelFeatureKey,
} from "../../../common/config/hotel-features.registry";
import { PrismaService } from "../../../prisma/prisma.service";
import { verifyVerifierChallenge } from "../domain/pkce.util";

const STATION_FEATURE_KEYS: HotelFeatureKey[] = [
  FRONTDESK_HN2N_CCCD_SCANNER,
  FRONTDESK_CAMERA_INTEGRATION,
];

const enabledStationFeature = {
  some: {
    featureKey: { in: STATION_FEATURE_KEYS },
    status: HotelFeatureStatus.ENABLED,
  },
} as const;

function activeWorkstationWhere(
  hotelId: string | undefined,
  at: Date,
): Prisma.BiometricWorkstationWhereInput {
  return {
    ...(hotelId === undefined ? {} : { hotelId }),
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
    verifierChallenge: string;
  }) {
    await this.prisma.biometricWorkstationPairing.create({
      data: {
        codeHash: input.codeHash,
        hotelId: input.hotelId,
        operatorId: input.operatorId,
        expiresAt: input.expiresAt,
        verifierChallenge: input.verifierChallenge,
      },
    });
  }

  async hasBoundWorkstation(hotelId: string, at: Date) {
    return Boolean(
      await this.prisma.biometricWorkstation.findFirst({
        where: activeWorkstationWhere(hotelId, at),
        select: { id: true },
      }),
    );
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
              hotel: { featureEntitlements: enabledStationFeature },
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
              hotel: { featureEntitlements: enabledStationFeature },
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

  async bindForAccount(input: {
    hotelId: string;
    userId: string;
    sessionId: string | null;
    workstationTokenHash: string;
    consumedAt: Date;
    replaceExisting?: boolean;
  }) {
    const { hotelId, userId, sessionId, workstationTokenHash, consumedAt, replaceExisting } = input;
    try {
      return await this.prisma.$transaction(
        async (prisma) => {
          const hotel = await prisma.hotel.findFirst({
            where: { id: hotelId, featureEntitlements: enabledStationFeature },
            select: {
              id: true,
              name: true,
              featureEntitlements: {
                where: { status: HotelFeatureStatus.ENABLED },
                select: { featureKey: true },
              },
            },
          });
          if (!hotel) return null;

          const existing = await prisma.biometricWorkstation.findFirst({
            where: activeWorkstationWhere(hotelId, consumedAt),
            select: {
              id: true,
              linkedByUser: {
                select: {
                  email: true,
                  userRoles: {
                    where: { status: UserRoleStatus.ACTIVE },
                    select: { role: { select: { name: true } } },
                    take: 1,
                  },
                },
              },
            },
          });
          if (existing) {
            if (!replaceExisting) {
              return {
                conflict: true as const,
                boundByEmail: existing.linkedByUser?.email ?? null,
                boundByRoleName: existing.linkedByUser?.userRoles[0]?.role.name ?? null,
              };
            }
            await prisma.biometricWorkstation.updateMany({
              where: activeWorkstationWhere(hotelId, consumedAt),
              data: { revokedAt: consumedAt },
            });
          }

          const workstation = await prisma.biometricWorkstation.create({
            data: {
              tokenHash: workstationTokenHash,
              hotelId,
              authSessionId: sessionId,
              linkedByUserId: userId,
              lastSeenAt: consumedAt,
              expiresAt: null,
            },
            select: { id: true, hotelId: true },
          });

          const enabledSet = new Set(hotel.featureEntitlements.map((f) => f.featureKey));
          const enabledFeatures = CANONICAL_HOTEL_FEATURE_KEYS.filter((k) => enabledSet.has(k));

          return {
            hotelId: hotel.id,
            hotelName: hotel.name,
            workstationId: workstation.id,
            enabledFeatures,
          };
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

  async findActiveByToken(tokenHash: string, at: Date) {
    return this.prisma.biometricWorkstation.findFirst({
      where: {
        ...activeWorkstationWhere(undefined, at),
        tokenHash,
        hotel: { featureEntitlements: enabledStationFeature },
        AND: [
          {
            OR: [
              { authSessionId: null },
              {
                authSession: {
                  status: AuthSessionStatus.ACTIVE,
                  idleExpiresAt: { gt: at },
                  absoluteExpiresAt: { gt: at },
                  user: { status: UserStatus.ACTIVE },
                },
              },
            ],
          },
        ],
      },
      select: { hotelId: true },
    });
  }

  async authenticate(tokenHash: string, seenAt: Date, renewUntil: Date) {
    return this.prisma.$transaction(async (prisma) => {
      const workstation = await prisma.biometricWorkstation.findFirst({
        where: {
          ...activeWorkstationWhere(undefined, seenAt),
          tokenHash,
          hotel: { featureEntitlements: enabledStationFeature },
        },
        select: {
          id: true,
          hotelId: true,
          expiresAt: true,
          authSessionId: true,
          authSession: {
            select: {
              status: true,
              idleExpiresAt: true,
              absoluteExpiresAt: true,
              user: { select: { status: true } },
            },
          },
          hotel: {
            select: {
              featureEntitlements: {
                where: { status: HotelFeatureStatus.ENABLED },
                select: { featureKey: true },
              },
            },
          },
        },
      });
      if (!workstation) return null;

      if (workstation.authSessionId) {
        const sess = workstation.authSession;
        const sessionValid =
          sess &&
          sess.status === AuthSessionStatus.ACTIVE &&
          sess.idleExpiresAt > seenAt &&
          sess.absoluteExpiresAt > seenAt &&
          sess.user.status === UserStatus.ACTIVE;
        if (!sessionValid) {
          await prisma.biometricWorkstation.updateMany({
            where: { id: workstation.id, revokedAt: null },
            data: { revokedAt: seenAt },
          });
          return null;
        }
      }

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
      if (authenticated.count !== 1) return null;

      const enabledSet = new Set(workstation.hotel.featureEntitlements.map((f) => f.featureKey));
      const enabledFeatures = CANONICAL_HOTEL_FEATURE_KEYS.filter((k) => enabledSet.has(k));

      return { id: workstation.id, hotelId: workstation.hotelId, enabledFeatures };
    });
  }

  async getWorkstationStatus(hotelId: string, cutoff: Date, at: Date) {
    const latest = await this.prisma.biometricWorkstation.findFirst({
      where: activeWorkstationWhere(hotelId, at),
      orderBy: { lastSeenAt: "desc" },
      select: {
        lastSeenAt: true,
        authSession: { select: { roleId: true } },
        linkedByUser: {
          select: {
            email: true,
            userRoles: {
              where: { status: UserRoleStatus.ACTIVE },
              select: { role: { select: { id: true, name: true } } },
              take: 1,
            },
          },
        },
      },
    });
    const roleMatch = latest?.linkedByUser?.userRoles.find(
      (ur) => ur.role.id === latest.authSession?.roleId,
    );
    const fallbackRole = latest?.linkedByUser?.userRoles[0];
    const linkedBy = latest?.linkedByUser
      ? {
          email: latest.linkedByUser.email,
          roleName: roleMatch?.role.name ?? fallbackRole?.role.name ?? "",
        }
      : null;
    return {
      bound: Boolean(latest),
      online: Boolean(latest && latest.lastSeenAt >= cutoff),
      ...(linkedBy ? { linkedBy } : {}),
    };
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
