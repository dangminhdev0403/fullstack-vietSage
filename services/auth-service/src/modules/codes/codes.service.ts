import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { CodesRepository } from "./codes.repository";

@Injectable()
export class CodesService {
  constructor(private readonly codesRepository: CodesRepository) {}

  async generateEntityCode(name: string, tx?: Prisma.TransactionClient): Promise<string> {
    const [code] = await this.generateEntityCodes(name, 1, tx);
    return code;
  }

  async generateEntityCodes(
    name: string,
    count: number,
    tx?: Prisma.TransactionClient,
  ): Promise<string[]> {
    if (count <= 0) return [];
    const normalizedName = name.trim().toUpperCase();
    const updated =
      count > 1
        ? await this.codesRepository.generateEntityCode(normalizedName, tx, count)
        : await this.codesRepository.generateEntityCode(normalizedName, tx);
    if (!updated) {
      throw new NotFoundException("Không tìm thấy chuỗi mã: " + normalizedName);
    }

    const startSequence = updated.sequenceNext;
    return Array.from({ length: count }, (_, idx) => {
      const seq = startSequence + idx;
      if (normalizedName === "RESERVATION") {
        return `${seq.toString().padStart(6, "0")}V`;
      }
      return `VSH_${normalizedName}_${seq.toString().padStart(4, "0")}`;
    });
  }
}
