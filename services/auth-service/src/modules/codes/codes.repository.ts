import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";

type PrismaClientLike = PrismaService | Prisma.TransactionClient;
type CodeSequenceSnapshot = {
  id: string;
  name: string;
  sequenceNext: number;
};

@Injectable()
export class CodesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async generateEntityCode(name: string, tx?: Prisma.TransactionClient, count = 1) {
    if (tx) {
      return this.reserveCodeSequence(name, tx, count);
    }

    return this.prisma.$transaction((transaction) =>
      this.reserveCodeSequence(name, transaction, count),
    );
  }

  async reserveCodeSequence(name: string, client: PrismaClientLike, count = 1) {
    const step = Math.max(1, Math.floor(count));
    const rows = await client.$queryRaw<CodeSequenceSnapshot[]>(Prisma.sql`
      SELECT "id", "name", "sequenceNext"
      FROM "Code"
      WHERE "name" = ${name} AND "isActive" = true
      FOR UPDATE
    `);

    let code = rows[0] ?? null;
    if (!code) {
      code = await client.code.create({
        data: {
          name,
          sequenceNext: 1,
          isActive: true,
        },
        select: {
          id: true,
          name: true,
          sequenceNext: true,
        },
      });
    }

    await client.code.update({
      where: { id: code.id },
      data: {
        sequenceNext: {
          increment: step,
        },
      },
      select: {
        id: true,
        name: true,
        sequenceNext: true,
      },
    });

    return code;
  }
}
