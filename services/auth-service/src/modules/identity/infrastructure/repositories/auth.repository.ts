import { Injectable } from "@nestjs/common";
import {
  AuthSessionRevokeReason,
  AuthSessionStatus,
  HotelFeatureStatus,
  HotelStaffAssignmentStatus,
  HotelStatus,
  HttpMethod,
  Prisma,
  RoleStatus,
  TenantUserStatus,
  UserRoleStatus,
  UserStatus,
  UserType,
} from "@prisma/client";
import { PrismaService } from "../../../../prisma/prisma.service";

interface CreateAuthSessionInput {
  id: string;
  userId: string;
  roleId: string;
  currentRefreshHash: string;
  refreshFamilyId: string;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
}

interface RotateAuthSessionInput {
  sessionId: string;
  expectedVersion: number;
  currentRefreshHash: string;
  nextRefreshHash: string;
  nextIdleExpiresAt: Date;
  rotatedAt: Date;
  historyExpiresAt: Date;
  idempotencyKey: string;
  requestFingerprint: string;
  encryptedResult: string;
  idempotencyExpiresAt: Date;
}

@Injectable()
export class AuthRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findUserByEmail(email: string) {
    return this.prisma.user.findUnique({
      where: { email },
    });
  }

  async findUserById(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
    });
  }

  async findPrimaryActiveRoleIdByUserId(userId: string) {
    return this.prisma.userRole.findFirst({
      where: {
        userId,
        status: UserRoleStatus.ACTIVE,
        role: {
          status: RoleStatus.ACTIVE,
        },
      },
      orderBy: [{ assignedAt: "asc" }],
      select: {
        roleId: true,
      },
    });
  }

  async countActiveRoleByUserId(userId: string, roleId: string) {
    return this.prisma.userRole.count({
      where: {
        userId,
        roleId,
        status: UserRoleStatus.ACTIVE,
        role: {
          status: RoleStatus.ACTIVE,
        },
      },
    });
  }

  async findActiveRoleCode(userId: string, roleId: string): Promise<string | null> {
    const userRole = await this.prisma.userRole.findFirst({
      where: {
        userId,
        roleId,
        status: UserRoleStatus.ACTIVE,
        role: {
          status: RoleStatus.ACTIVE,
        },
      },
      select: {
        role: {
          select: {
            code: true,
          },
        },
      },
    });

    return userRole?.role.code ?? null;
  }

  async upsertUserByEmail(data: {
    email: string;
    passwordHash: string;
    fullName: string;
    status: UserStatus;
    userType: UserType;
  }) {
    return this.prisma.user.upsert({
      where: {
        email: data.email,
      },
      update: {
        passwordHash: data.passwordHash,
        fullName: data.fullName,
        status: data.status,
        userType: data.userType,
      },
      create: data,
    });
  }

  async updateUserPasswordHash(userId: string, passwordHash: string) {
    return this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash },
    });
  }

  async changePasswordAndRevokeSessions(userId: string, passwordHash: string) {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash },
      });
      await tx.authSession.updateMany({
        where: { userId, status: AuthSessionStatus.ACTIVE },
        data: {
          status: AuthSessionStatus.REVOKED,
          revokeReason: AuthSessionRevokeReason.SECURITY_EVENT,
          revokedAt: now,
        },
      });
      await tx.biometricWorkstation.updateMany({
        where: {
          revokedAt: null,
          OR: [{ linkedByUserId: userId }, { authSession: { userId } }],
        },
        data: { revokedAt: now },
      });
      await tx.refreshToken.deleteMany({ where: { userId } });
    });
  }

  async revokeUserSessionsAndRefreshTokens(userId: string, reason: AuthSessionRevokeReason) {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      await tx.authSession.updateMany({
        where: { userId, status: AuthSessionStatus.ACTIVE },
        data: {
          status: AuthSessionStatus.REVOKED,
          revokeReason: reason,
          revokedAt: now,
        },
      });
      await tx.biometricWorkstation.updateMany({
        where: {
          revokedAt: null,
          OR: [{ linkedByUserId: userId }, { authSession: { userId } }],
        },
        data: { revokedAt: now },
      });
      await tx.refreshToken.deleteMany({ where: { userId } });
    });
  }

  async updateUserLastLogin(userId: string, lastLoginAt: Date) {
    return this.prisma.user.update({
      where: { id: userId },
      data: { lastLoginAt },
    });
  }

  async findRefreshTokenWithUserByHash(tokenHash: string) {
    return this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });
  }

  async rotateRefreshTokenById(
    tokenId: string,
    currentTokenHash: string,
    nextTokenHash: string,
    expiresAt: Date,
  ) {
    return this.prisma.refreshToken.updateMany({
      where: {
        id: tokenId,
        tokenHash: currentTokenHash,
      },
      data: {
        tokenHash: nextTokenHash,
        expiresAt,
      },
    });
  }

  async deleteRefreshTokenByHash(tokenHash: string) {
    return this.prisma.refreshToken.deleteMany({ where: { tokenHash } });
  }

  async deleteRefreshTokensByUserId(userId: string) {
    return this.prisma.refreshToken.deleteMany({ where: { userId } });
  }

  async createRefreshToken(userId: string, tokenHash: string, expiresAt: Date) {
    return this.prisma.refreshToken.create({
      data: {
        userId,
        tokenHash,
        expiresAt,
      },
    });
  }

  async createAuthSession(input: CreateAuthSessionInput) {
    return this.prisma.authSession.create({ data: input });
  }

  async findAuthSessionById(sessionId: string) {
    return this.prisma.authSession.findUnique({
      where: { id: sessionId },
      include: { user: true },
    });
  }

  async findAuthSessionByCurrentRefreshHash(tokenHash: string) {
    return this.prisma.authSession.findUnique({
      where: { currentRefreshHash: tokenHash },
      include: { user: true },
    });
  }

  async findAuthSessionByHistoricalRefreshHash(tokenHash: string) {
    return this.prisma.authRefreshTokenHistory.findUnique({
      where: { tokenHash },
      include: {
        session: {
          include: { user: true },
        },
      },
    });
  }

  async findRefreshIdempotency(sessionId: string, idempotencyKey: string) {
    return this.prisma.authRefreshIdempotency.findUnique({
      where: {
        sessionId_idempotencyKey: {
          sessionId,
          idempotencyKey,
        },
      },
    });
  }

  async rotateAuthSession(input: RotateAuthSessionInput): Promise<boolean> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const rotated = await tx.authSession.updateMany({
          where: {
            id: input.sessionId,
            status: AuthSessionStatus.ACTIVE,
            version: input.expectedVersion,
            currentRefreshHash: input.currentRefreshHash,
          },
          data: {
            currentRefreshHash: input.nextRefreshHash,
            version: { increment: 1 },
            idleExpiresAt: input.nextIdleExpiresAt,
            lastUsedAt: input.rotatedAt,
            rotatedAt: input.rotatedAt,
          },
        });

        if (rotated.count !== 1) {
          return false;
        }

        await tx.authRefreshTokenHistory.create({
          data: {
            sessionId: input.sessionId,
            tokenHash: input.currentRefreshHash,
            expiresAt: input.historyExpiresAt,
          },
        });
        await tx.authRefreshIdempotency.create({
          data: {
            sessionId: input.sessionId,
            idempotencyKey: input.idempotencyKey,
            requestFingerprint: input.requestFingerprint,
            encryptedResult: input.encryptedResult,
            expiresAt: input.idempotencyExpiresAt,
          },
        });

        return true;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return false;
      }
      throw error;
    }
  }

  async migrateLegacyRefreshToken(input: {
    legacyTokenId: string;
    legacyTokenHash: string;
    session: CreateAuthSessionInput;
    historyExpiresAt: Date;
    idempotencyKey: string;
    requestFingerprint: string;
    encryptedResult: string;
    idempotencyExpiresAt: Date;
  }): Promise<boolean> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const consumed = await tx.refreshToken.deleteMany({
          where: {
            id: input.legacyTokenId,
            tokenHash: input.legacyTokenHash,
          },
        });
        if (consumed.count !== 1) {
          return false;
        }

        await tx.authSession.create({ data: input.session });
        await tx.authRefreshTokenHistory.create({
          data: {
            sessionId: input.session.id,
            tokenHash: input.legacyTokenHash,
            expiresAt: input.historyExpiresAt,
          },
        });
        await tx.authRefreshIdempotency.create({
          data: {
            sessionId: input.session.id,
            idempotencyKey: input.idempotencyKey,
            requestFingerprint: input.requestFingerprint,
            encryptedResult: input.encryptedResult,
            expiresAt: input.idempotencyExpiresAt,
          },
        });
        return true;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return false;
      }
      throw error;
    }
  }

  async revokeAuthSession(
    sessionId: string,
    reason: AuthSessionRevokeReason,
    status: AuthSessionStatus = AuthSessionStatus.REVOKED,
  ) {
    if (reason === AuthSessionRevokeReason.LOGOUT) {
      return this.prisma.$transaction(async (tx) => {
        const target = await tx.authSession.findUnique({
          where: { id: sessionId },
          select: { id: true, userId: true, scannerClient: true, sourceScannerSessionId: true },
        });
        if (!target) return { count: 0 };
        // Use the same lock as scanner ticket redemption so sign-out also catches a
        // restored session that was created immediately before it.
        await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${target.userId} FOR UPDATE`;

        const relatedScannerSessions = await tx.authSession.findMany({
          where: {
            userId: target.userId,
            scannerClient: true,
            OR: [
              { id: { in: [target.id, target.sourceScannerSessionId ?? target.id] } },
              { sourceScannerSessionId: target.id },
            ],
          },
          select: { id: true },
        });
        const linkedIds = relatedScannerSessions.map((session) => session.id);

        const now = new Date();
        await tx.authSession.updateMany({
          where: { id: { in: linkedIds } },
          data: { scannerTrustedAt: null },
        });
        const revokedSessions = await tx.authSession.updateMany({
          where: {
            userId: target.userId,
            status: AuthSessionStatus.ACTIVE,
            OR: [
              {
                id: {
                  in: [
                    target.id,
                    ...(target.scannerClient && target.sourceScannerSessionId
                      ? [target.sourceScannerSessionId]
                      : []),
                  ],
                },
              },
              { scannerClient: false, sourceScannerSessionId: { in: linkedIds } },
            ],
          },
          data: { status, revokeReason: reason, revokedAt: now },
        });
        // Only desktop app logout revokes bound BiometricWorkstation; web logout keeps station running for frontdesk.
        if (target.scannerClient) {
          await tx.biometricWorkstation.updateMany({
            where: {
              revokedAt: null,
              authSessionId: { in: Array.from(new Set([target.id, ...linkedIds])) },
            },
            data: { revokedAt: now },
          });
        }
        return revokedSessions;
      });
    }
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const revoked = await tx.authSession.updateMany({
        where: { id: sessionId, status: AuthSessionStatus.ACTIVE },
        data: { status, revokeReason: reason, revokedAt: now },
      });
      await tx.biometricWorkstation.updateMany({
        where: { authSessionId: sessionId, revokedAt: null },
        data: { revokedAt: now },
      });
      return revoked;
    });
  }

  async revokeAuthSessionFamily(refreshFamilyId: string, reason: AuthSessionRevokeReason) {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const revoked = await tx.authSession.updateMany({
        where: { refreshFamilyId, status: AuthSessionStatus.ACTIVE },
        data: {
          status: AuthSessionStatus.COMPROMISED,
          revokeReason: reason,
          revokedAt: now,
        },
      });
      await tx.biometricWorkstation.updateMany({
        where: { revokedAt: null, authSession: { refreshFamilyId } },
        data: { revokedAt: now },
      });
      return revoked;
    });
  }

  async revokeAuthSessionsByUserId(userId: string, reason: AuthSessionRevokeReason) {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const revoked = await tx.authSession.updateMany({
        where: { userId, status: AuthSessionStatus.ACTIVE },
        data: { status: AuthSessionStatus.REVOKED, revokeReason: reason, revokedAt: now },
      });
      await tx.biometricWorkstation.updateMany({
        where: {
          revokedAt: null,
          OR: [{ linkedByUserId: userId }, { authSession: { userId } }],
        },
        data: { revokedAt: now },
      });
      return revoked;
    });
  }

  async revokeAuthSessionsByUserRole(userId: string, roleId: string) {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const revoked = await tx.authSession.updateMany({
        where: { userId, roleId, status: AuthSessionStatus.ACTIVE },
        data: {
          status: AuthSessionStatus.REVOKED,
          revokeReason: AuthSessionRevokeReason.ROLE_CHANGED,
          revokedAt: now,
        },
      });
      await tx.biometricWorkstation.updateMany({
        where: { revokedAt: null, authSession: { userId, roleId } },
        data: { revokedAt: now },
      });
      return revoked;
    });
  }

  async revokeAuthSessionsByRoleId(roleId: string) {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const revoked = await tx.authSession.updateMany({
        where: { roleId, status: AuthSessionStatus.ACTIVE },
        data: {
          status: AuthSessionStatus.REVOKED,
          revokeReason: AuthSessionRevokeReason.ROLE_CHANGED,
          revokedAt: now,
        },
      });
      await tx.biometricWorkstation.updateMany({
        where: { revokedAt: null, authSession: { roleId } },
        data: { revokedAt: now },
      });
      return revoked;
    });
  }

  async touchAuthSession(sessionId: string, staleBefore: Date, idleExpiresAt: Date, now: Date) {
    return this.prisma.authSession.updateMany({
      where: {
        id: sessionId,
        status: AuthSessionStatus.ACTIVE,
        lastUsedAt: { lt: staleBefore },
      },
      data: { lastUsedAt: now, idleExpiresAt },
    });
  }

  async deleteExpiredAuthArtifacts(now: Date) {
    return this.prisma.$transaction([
      this.prisma.authRefreshIdempotency.deleteMany({ where: { expiresAt: { lte: now } } }),
      this.prisma.authRefreshTokenHistory.deleteMany({ where: { expiresAt: { lte: now } } }),
      this.prisma.scannerAuthTicket.deleteMany({ where: { expiresAt: { lte: now } } }),
    ]);
  }

  async findUserProfileWithRelations(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        userRoles: {
          where: {
            status: UserRoleStatus.ACTIVE,
            role: {
              status: RoleStatus.ACTIVE,
            },
          },
          include: {
            role: {
              include: {
                baseRole: true,
                rolePermissions: {
                  include: {
                    permission: true,
                  },
                },
              },
            },
          },
        },
        tenantUsers: {
          where: { status: TenantUserStatus.ACTIVE },
          include: {
            tenant: {
              include: {
                hotel: {
                  include: {
                    featureEntitlements: {
                      where: { status: HotelFeatureStatus.ENABLED },
                      select: { featureKey: true },
                    },
                  },
                },
              },
            },
          },
        },
        hotelAssignments: {
          where: {
            status: HotelStaffAssignmentStatus.ACTIVE,
            hotel: { status: HotelStatus.ACTIVE },
          },
          include: {
            hotel: {
              include: {
                featureEntitlements: {
                  where: { status: HotelFeatureStatus.ENABLED },
                  select: { featureKey: true },
                },
              },
            },
          },
        },
      },
    });
  }

  async countUserWithBusinessPermission(userId: string, roleId: string, permissionKey: string) {
    return this.prisma.user.count({
      where: {
        id: userId,
        userRoles: {
          some: {
            roleId,
            status: UserRoleStatus.ACTIVE,
            role: {
              status: RoleStatus.ACTIVE,
              OR: [
                { code: "SUPER_ADMIN" },
                {
                  rolePermissions: {
                    some: {
                      permission: {
                        method: HttpMethod.OPTIONS,
                        path: permissionKey,
                      },
                    },
                  },
                },
              ],
            },
          },
        },
      },
    });
  }

  async countUserWithAnyBusinessPermission(
    userId: string,
    roleId: string,
    permissionKeys: string[],
  ) {
    if (permissionKeys.length === 0) return 0;
    if (permissionKeys.length === 1) {
      return this.countUserWithBusinessPermission(userId, roleId, permissionKeys[0]);
    }
    return this.prisma.user.count({
      where: {
        id: userId,
        userRoles: {
          some: {
            roleId,
            status: UserRoleStatus.ACTIVE,
            role: {
              status: RoleStatus.ACTIVE,
              OR: [
                { code: "SUPER_ADMIN" },
                {
                  rolePermissions: {
                    some: {
                      permission: {
                        method: HttpMethod.OPTIONS,
                        path: { in: permissionKeys },
                      },
                    },
                  },
                },
              ],
            },
          },
        },
      },
    });
  }

  async upsertBusinessPermission(data: { key: string; description: string; moduleKey: string }) {
    return this.upsertPermission(HttpMethod.OPTIONS, data.key, data.description, data.moduleKey);
  }

  async upsertPermission(method: HttpMethod, path: string, description: string, moduleKey: string) {
    return this.prisma.permission.upsert({
      where: {
        method_path: {
          method,
          path,
        },
      },
      update: {
        description,
        moduleKey,
      },
      create: {
        method,
        path,
        description,
        moduleKey,
      },
    });
  }

  async upsertRoleByCode(data: Prisma.RoleCreateInput) {
    return this.prisma.role.upsert({
      where: {
        code: data.code,
      },
      update: { type: data.type },
      create: data,
    });
  }

  async upsertActiveUserRole(userId: string, roleId: string) {
    return this.prisma.userRole.upsert({
      where: {
        userId_roleId: {
          userId,
          roleId,
        },
      },
      update: {
        status: UserRoleStatus.ACTIVE,
        revokedAt: null,
        revokedById: null,
      },
      create: {
        userId,
        roleId,
        status: UserRoleStatus.ACTIVE,
      },
    });
  }

  async listBusinessPermissionIds(permissionKeys: string[]) {
    const permissions = await this.prisma.permission.findMany({
      where: {
        method: HttpMethod.OPTIONS,
        path: { in: permissionKeys },
      },
      select: { id: true },
    });
    return permissions.map(({ id }) => id);
  }

  async createRolePermissions(roleId: string, permissionIds: string[]) {
    if (permissionIds.length === 0) {
      return { count: 0 };
    }

    return this.prisma.rolePermission.createMany({
      data: permissionIds.map((permissionId) => ({ roleId, permissionId })),
      skipDuplicates: true,
    });
  }
}
