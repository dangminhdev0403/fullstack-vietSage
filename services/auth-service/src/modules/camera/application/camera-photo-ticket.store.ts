import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from "@nestjs/common";
import { randomBytes } from "node:crypto";

export type CameraPhotoTicket = {
  ticket: string;
  hotelId: string;
  eventId: string;
  workstationId: string;
  cameraId: string;
  createdAt: Date;
  expiresAt: Date;
  consumedAt: Date | null;
};

export const DEFAULT_PHOTO_TICKET_TTL_MS = 60_000;
export const MAX_PHOTO_TICKET_STORE_ENTRIES = 5_000;
export const PRUNE_GRACE_PERIOD_MS = 2 * 60_000;

@Injectable()
export class CameraPhotoTicketStore {
  private readonly tickets = new Map<string, CameraPhotoTicket>();
  private readonly maxEntries: number;

  constructor(@Optional() maxEntries?: number) {
    this.maxEntries = maxEntries ?? MAX_PHOTO_TICKET_STORE_ENTRIES;
  }

  createTicket(
    data: {
      hotelId: string;
      eventId: string;
      workstationId: string;
      cameraId: string;
      ttlMs?: number;
    },
    now = new Date(),
  ): CameraPhotoTicket {
    this.cleanupExpired(now);

    if (this.tickets.size >= this.maxEntries) {
      // Emergency prune of oldest consumed or expired entries
      for (const [key, t] of this.tickets.entries()) {
        if (t.consumedAt !== null || t.expiresAt.getTime() <= now.getTime()) {
          this.tickets.delete(key);
        }
      }
    }

    if (this.tickets.size >= this.maxEntries) {
      throw new ServiceUnavailableException(
        "Hệ thống vé xem ảnh camera đã đạt giới hạn tải, vui lòng thử lại sau",
      );
    }

    const ticketToken = randomBytes(32).toString("base64url");
    const ttlMs = data.ttlMs ?? DEFAULT_PHOTO_TICKET_TTL_MS;
    const expiresAt = new Date(now.getTime() + ttlMs);

    const ticketRecord: CameraPhotoTicket = {
      ticket: ticketToken,
      hotelId: data.hotelId,
      eventId: data.eventId,
      workstationId: data.workstationId,
      cameraId: data.cameraId,
      createdAt: now,
      expiresAt,
      consumedAt: null,
    };

    this.tickets.set(ticketToken, ticketRecord);
    return ticketRecord;
  }

  getTicket(ticket: string): CameraPhotoTicket | null {
    return this.tickets.get(ticket) ?? null;
  }

  redeemTicket(
    ticket: string,
    workstationHotelId: string,
    workstationId: string,
    now = new Date(),
  ): { hotelId: string; eventId: string } {
    const record = this.tickets.get(ticket);
    if (!record) {
      throw new NotFoundException("Vé xem ảnh không tồn tại");
    }

    if (record.expiresAt.getTime() <= now.getTime()) {
      throw new BadRequestException("Vé xem ảnh đã hết hạn");
    }

    if (record.consumedAt !== null) {
      throw new ConflictException("Vé xem ảnh đã được sử dụng");
    }

    if (record.hotelId !== workstationHotelId || record.workstationId !== workstationId) {
      throw new ForbiddenException("Trạm không có quyền sử dụng vé xem ảnh này");
    }

    record.consumedAt = now;
    return {
      hotelId: record.hotelId,
      eventId: record.eventId,
    };
  }

  cleanupExpired(now = new Date()): number {
    let pruned = 0;
    const cutoff = now.getTime() - PRUNE_GRACE_PERIOD_MS;

    for (const [key, t] of this.tickets.entries()) {
      if (t.expiresAt.getTime() < cutoff || (t.consumedAt && t.consumedAt.getTime() < cutoff)) {
        this.tickets.delete(key);
        pruned += 1;
      }
    }
    return pruned;
  }

  clear(): void {
    this.tickets.clear();
  }
}
