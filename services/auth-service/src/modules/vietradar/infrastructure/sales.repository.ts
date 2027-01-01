import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import {
  BUSINESS_STATUS_LABELS,
  type SalesMutation,
  type SalesQuery,
} from "../domain/schemas/sales.schema";

const leadSelect = {
  id: true,
  batchId: true,
  overtureId: true,
  market: true,
  hotelName: true,
  address: true,
  phone: true,
  website: true,
  firstSeen: true,
  roomCount: true,
  roomCountSourceUrl: true,
  businessStatus: true,
  status: true,
  assigneeId: true,
  assigneeName: true,
  notes: true,
  nextFollowUpAt: true,
} satisfies Prisma.VietRadarLeadSelect;

export type SalesLead = Prisma.VietRadarLeadGetPayload<{ select: typeof leadSelect }>;

@Injectable()
export class VietRadarSalesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list({
    q,
    market,
    status,
    businessStatus,
    firstSeenFrom,
    firstSeenTo,
    batchId,
    page,
    limit,
  }: SalesQuery) {
    const where: Prisma.VietRadarLeadWhereInput = {};
    if (status) where.status = status;
    if (market) where.market = market;
    if (batchId) where.batchId = batchId;
    if (firstSeenFrom || firstSeenTo) {
      where.firstSeen = {
        ...(firstSeenFrom ? { gte: new Date(`${firstSeenFrom}T00:00:00.000Z`) } : {}),
        ...(firstSeenTo ? { lte: new Date(`${firstSeenTo}T00:00:00.000Z`) } : {}),
      };
    }
    if (q) {
      // Prisma contains uses LIKE. Treat wildcards in a sales search as literal text.
      const search = {
        contains: q.replace(/[\\%_]/g, "\\$&"),
        mode: Prisma.QueryMode.insensitive,
      };
      where.OR = [{ hotelName: search }, { address: search }, { phone: search }];
    }
    if (businessStatus) {
      const statusClause: Prisma.VietRadarLeadWhereInput =
        businessStatus === "UNKNOWN"
          ? {
              OR: [
                { businessStatus: null },
                { businessStatus: "" },
                { businessStatus: BUSINESS_STATUS_LABELS.UNKNOWN },
              ],
            }
          : {
              businessStatus: {
                in: [businessStatus, BUSINESS_STATUS_LABELS[businessStatus]],
              },
            };
      if (where.OR) {
        where.AND = [{ OR: where.OR }, statusClause];
        delete where.OR;
      } else {
        Object.assign(where, statusClause);
      }
    }

    const [items, total] = await Promise.all([
      this.prisma.vietRadarLead.findMany({
        where,
        select: leadSelect,
        orderBy: [{ firstSeen: "desc" }, { id: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.vietRadarLead.count({ where }),
    ]);
    return { items, total };
  }

  async exists(id: string) {
    return Boolean(
      await this.prisma.vietRadarLead.findUnique({ where: { id }, select: { id: true } }),
    );
  }

  saveWithActivity(id: string, actorId: string, assigneeName: string | null, input: SalesMutation) {
    return this.prisma.$transaction(async (tx) => {
      // The write itself checks the owner so concurrent claimants cannot both succeed.
      const [lead] = await tx.vietRadarLead.updateManyAndReturn({
        where:
          input.action === "claim"
            ? { id, status: "NEW", assigneeId: null }
            : { id, assigneeId: actorId },
        data:
          input.action === "claim"
            ? { status: "CLAIMED", assigneeId: actorId, assigneeName }
            : {
                status: input.status,
                notes: input.notes,
                nextFollowUpAt: input.nextFollowUpAt
                  ? new Date(input.nextFollowUpAt)
                  : input.nextFollowUpAt,
              },
        select: leadSelect,
      });
      if (!lead) return null;

      await tx.vietRadarActivity.create({
        data: {
          leadId: lead.id,
          actorId,
          action: input.action,
          status: lead.status,
          notes: lead.notes,
          nextFollowUpAt: lead.nextFollowUpAt,
        },
        select: { id: true },
      });
      return lead;
    });
  }
}
