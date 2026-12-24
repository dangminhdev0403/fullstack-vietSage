import { Injectable, Logger, Optional } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { ReservationStatus } from "@prisma/client";
import { addDaysYmd, toYmd, VIETNAM_TIME_ZONE } from "../../../common/time/vietnam-temporal";
import { PrismaService } from "../../../prisma/prisma.service";
import { ChannexAriSyncTrigger } from "../../../shared/events";

@Injectable()
export class DirectBookingPaymentTimeoutService {
  private readonly logger = new Logger(DirectBookingPaymentTimeoutService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly channexAriSyncTrigger?: ChannexAriSyncTrigger,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE, { name: "direct-booking-payment-timeout" })
  async expireUnpaidBookings() {
    const now = new Date();
    const [reservations, holds] = await this.prisma.$transaction([
      this.prisma.reservation.updateManyAndReturn({
        where: { status: ReservationStatus.PAYMENT_PENDING, paymentExpiresAt: { lte: now } },
        data: { status: ReservationStatus.PAYMENT_EXPIRED },
        select: { hotelId: true, plannedCheckInAt: true, plannedCheckOutAt: true },
      }),
      this.prisma.directBookingHold.updateManyAndReturn({
        where: { status: "PENDING", expiresAt: { lte: now } },
        data: { status: "EXPIRED" },
        select: { hotelId: true, checkInAt: true, checkOutAt: true },
      }),
    ]);
    const today = toYmd(now, VIETNAM_TIME_ZONE);
    const changedStays = [
      ...holds,
      ...reservations.map(({ hotelId, plannedCheckInAt, plannedCheckOutAt }) => ({
        hotelId,
        checkInAt: plannedCheckInAt,
        checkOutAt: plannedCheckOutAt,
      })),
    ];
    const syncedWindows = new Set<string>();
    for (const { hotelId, checkInAt, checkOutAt } of changedStays) {
      const checkIn = toYmd(checkInAt, VIETNAM_TIME_ZONE);
      const start = checkIn < today ? today : checkIn;
      const end = addDaysYmd(toYmd(checkOutAt, VIETNAM_TIME_ZONE), -1);
      const window = `${hotelId}:${start}:${end}`;
      if (end < start || syncedWindows.has(window)) continue;
      syncedWindows.add(window);
      this.channexAriSyncTrigger?.triggerAvailabilitySync(hotelId, start, end);
    }

    const total = changedStays.length;
    if (total > 0) this.logger.log(`Expired ${total} unpaid direct bookings`);
  }
}
