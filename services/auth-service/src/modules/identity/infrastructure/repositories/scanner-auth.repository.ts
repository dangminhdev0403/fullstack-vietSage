import { Injectable } from "@nestjs/common";
import {
  AuthSessionRevokeReason,
  AuthSessionStatus,
  RoleStatus,
  ScannerAuthTicketPurpose,
  UserRoleStatus,
  UserStatus,
} from "@prisma/client";
import { PrismaService } from "../../../../prisma/prisma.service";

export interface CreateScannerTicketData {
  id: string;
  ticketHash: string;
  purpose: ScannerAuthTicketPurpose;
  challenge?: string | null;
  sourceSessionId?: string | null;
  userId: string;
  roleId: string;
  expiresAt: Date;
}

export interface ScannerAuthTicketRecord {
  id: string;
  ticketHash: string;
  purpose: ScannerAuthTicketPurpose;
  challenge: string | null;
  sourceSessionId: string | null;
  userId: string;
  roleId: string;
  expiresAt: Date;
  consumedAt: Date | null;
  createdAt: Date;
  user?: {
    id: string;
    email: string;
    status: string;
  };
}

export interface CreateScannerSessionInput {
  id: string;
  userId: string;
  roleId: string;
  currentRefreshHash: string;
  refreshFamilyId: string;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
  scannerClient: boolean;
  scannerTrustedAt: Date | null;
  sourceScannerSessionId: string | null;
}

@Injectable()
export class ScannerAuthRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createScannerAuthTicket(data: CreateScannerTicketData): Promise<ScannerAuthTicketRecord> {
    return this.prisma.scannerAuthTicket.create({
      data: {
        id: data.id,
        ticketHash: data.ticketHash,
        purpose: data.purpose,
        challenge: data.challenge ?? null,
        sourceSessionId: data.sourceSessionId ?? null,
        userId: data.userId,
        roleId: data.roleId,
        expiresAt: data.expiresAt,
      },
      select: {
        id: true,
        ticketHash: true,
        purpose: true,
        challenge: true,
        sourceSessionId: true,
        userId: true,
        roleId: true,
        expiresAt: true,
        consumedAt: true,
        createdAt: true,
      },
    });
  }

  async findScannerAuthTicketByHash(
    ticketHash: string,
    purpose: ScannerAuthTicketPurpose,
  ): Promise<ScannerAuthTicketRecord | null> {
    return this.prisma.scannerAuthTicket.findFirst({
      where: { ticketHash, purpose },
      select: {
        id: true,
        ticketHash: true,
        purpose: true,
        challenge: true,
        sourceSessionId: true,
        userId: true,
        roleId: true,
        expiresAt: true,
        consumedAt: true,
        createdAt: true,
        user: {
          select: {
            id: true,
            email: true,
            status: true,
          },
        },
      },
    });
  }

  async redeemScannerAuthTicket(
    ticketId: string,
    input: CreateScannerSessionInput,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      // Coordinate with linked logout before revalidating the source and creating a session.
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${input.userId} FOR UPDATE`;
      const now = new Date();
      const source = await tx.authSession.findFirst({
        where: {
          id: input.sourceScannerSessionId ?? "",
          userId: input.userId,
          roleId: input.roleId,
          scannerClient: !input.scannerClient,
          status: AuthSessionStatus.ACTIVE,
          idleExpiresAt: { gt: now },
          absoluteExpiresAt: { gt: now },
          ...(!input.scannerClient && { scannerTrustedAt: { not: null } }),
          user: {
            status: UserStatus.ACTIVE,
            userRoles: {
              some: {
                roleId: input.roleId,
                status: UserRoleStatus.ACTIVE,
                role: { status: RoleStatus.ACTIVE },
              },
            },
          },
        },
        select: { id: true },
      });
      if (!source) return false;

      const redeemed = await tx.scannerAuthTicket.updateMany({
        where: { id: ticketId, consumedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now },
      });
      if (redeemed.count !== 1) return false;

      await tx.authSession.create({ data: input });
      return true;
    });
  }

  async createScannerAuthSession(input: CreateScannerSessionInput) {
    return this.prisma.authSession.create({ data: input });
  }

  async findWorkstationBindingsByHotelIds(hotelIds: string[], now: Date) {
    if (hotelIds.length === 0) return [];
    return this.prisma.biometricWorkstation.findMany({
      where: {
        hotelId: { in: hotelIds },
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      orderBy: { lastSeenAt: "desc" },
      select: {
        hotelId: true,
        authSessionId: true,
        lastSeenAt: true,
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
        authSession: {
          select: { roleId: true },
        },
      },
    });
  }

  async findAuthSessionById(sessionId: string) {
    return this.prisma.authSession.findUnique({
      where: { id: sessionId },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            status: true,
          },
        },
      },
    });
  }

}
