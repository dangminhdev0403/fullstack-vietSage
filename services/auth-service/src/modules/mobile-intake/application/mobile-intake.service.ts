import { randomUUID } from "node:crypto";
import { BadRequestException, Injectable, UnprocessableEntityException } from "@nestjs/common";
import {
  RequestRealtimeEmitter,
  type MobileIntakeGuestItem,
  type MobileIntakeReceivedEvent,
} from "../../../request-realtime.emitter";
import type { MobileIntakePushBodyInput } from "../domain/schemas/mobile-intake.schema";
import { parseSoftIdentityInput } from "./mobile-intake-parser.util";

export type MobileIntakePushResponse = {
  transferId: string;
  delivered: boolean;
  deliveredCount: number;
  targetLabel: string | null;
  targetContext: string | null;
  reason: "NO_ACTIVE_CHECKIN_BOX" | null;
  guestCount: number;
  guests: MobileIntakeGuestItem[];
};

@Injectable()
export class MobileIntakeService {
  pushScan(input: {
    hotelId: string;
    userId: string;
    userEmail?: string;
    dto: MobileIntakePushBodyInput;
  }): MobileIntakePushResponse {
    const candidateItems =
      input.dto.items && input.dto.items.length > 0
        ? input.dto.items
        : [{ rawQr: input.dto.rawQr, guest: input.dto.guest }];

    const guests: MobileIntakeGuestItem[] = [];
    let vneidDynamicDetected = false;

    for (const item of candidateItems) {
      const parsed = parseSoftIdentityInput({
        rawQr: item.rawQr,
        guest: item.guest,
      });
      if (parsed.vneidDynamicDetected) {
        vneidDynamicDetected = true;
      }
      if (parsed.guest) {
        guests.push(parsed.guest);
      }
    }

    if (guests.length === 0) {
      if (vneidDynamicDetected) {
        throw new UnprocessableEntityException({
          code: "MOBILE_INTAKE_VNEID_DYNAMIC_QR",
          message:
            "Mã QR động VNeID không chứa thông tin CCCD. Vui lòng quét mã QR góc phải trên thẻ CCCD gắn chip hoặc nhập tay.",
        });
      }
      throw new BadRequestException({
        code: "MOBILE_INTAKE_EMPTY_PAYLOAD",
        message: "Cần ít nhất một thông tin giấy tờ khách hoặc chuỗi rawQr.",
      });
    }

    const eventId = randomUUID();
    const transferId = input.dto.transferId?.trim() || randomUUID();
    const capturedAt = input.dto.capturedAt || new Date().toISOString();
    const scope = input.dto.scope ?? "SELF";

    const payload: MobileIntakeReceivedEvent = {
      eventId,
      transferId,
      hotelId: input.hotelId,
      senderUserId: input.userId,
      ...(input.userEmail !== undefined ? { senderEmail: input.userEmail } : {}),
      deviceName: input.dto.deviceName ?? null,
      scope,
      capturedAt,
      guests,
    };

    const delivery = RequestRealtimeEmitter.emitMobileIntakePush({
      hotelId: input.hotelId,
      userId: input.userId,
      scope,
      payload,
    });

    return {
      transferId,
      delivered: delivery.delivered,
      deliveredCount: delivery.deliveredCount,
      targetLabel: delivery.targetLabel,
      targetContext: delivery.targetContext,
      reason: delivery.delivered ? null : "NO_ACTIVE_CHECKIN_BOX",
      guestCount: guests.length,
      guests,
    };
  }

  getStatus(hotelId: string, userId: string) {
    return RequestRealtimeEmitter.getMobileIntakeStatus(hotelId, userId);
  }
}
