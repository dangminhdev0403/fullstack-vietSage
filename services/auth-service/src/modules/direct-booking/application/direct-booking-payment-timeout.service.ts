import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { ReservationStatus } from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";

@Injectable()
export class DirectBookingPaymentTimeoutService {
  private readonly logger = new Logger(DirectBookingPaymentTimeoutService.name);

  constructor(private readonly prisma: PrismaService) {}

  @Cron(CronExpression.EVERY_MINUTE, { name: "direct-booking-payment-timeout" })
  async expireUnpaidBookings() {
    const now = new Date();
    const [result, holdResult] = await Promise.all([
      this.prisma.reservation.updateMany({
        where: { status: ReservationStatus.PAYMENT_PENDING, paymentExpiresAt: { lte: now } },
        data: { status: ReservationStatus.PAYMENT_EXPIRED },
      }),
      typeof (this.prisma as any).directBookingHold?.updateMany === "function"
        ? this.prisma.directBookingHold.updateMany({
            where: { status: "PENDING", expiresAt: { lte: now } },
            data: { status: "EXPIRED" },
          })
        : Promise.resolve({ count: 0 }),
    ]);
    const total = result.count + holdResult.count;
    if (total > 0) this.logger.log(`Expired ${total} unpaid direct bookings`);
  }
}
