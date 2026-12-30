import { ReservationStatus } from "@prisma/client";
import { ChannexAriSyncTrigger } from "../../../shared/events";
import { DirectBookingPaymentTimeoutService } from "./direct-booking-payment-timeout.service";

describe(DirectBookingPaymentTimeoutService.name, () => {
  afterEach(() => jest.useRealTimers());

  it("refreshes only future nights released by the atomic expiry updates", async () => {
    const now = new Date("2026-12-24T01:00:00Z");
    jest.useFakeTimers().setSystemTime(now);
    const checkInAt = new Date("2026-12-23T07:00:00Z");
    const checkOutAt = new Date("2026-12-26T05:00:00Z");
    const hotelId = "hotel-qa";
    const reservation = jest
      .fn()
      .mockResolvedValue([{ hotelId, plannedCheckInAt: checkInAt, plannedCheckOutAt: checkOutAt }]);
    const hold = jest.fn().mockResolvedValue([
      { hotelId, checkInAt, checkOutAt },
      { hotelId: "past-hotel", checkInAt, checkOutAt: now },
    ]);
    const prisma = {
      reservation: { updateManyAndReturn: reservation },
      directBookingHold: { updateManyAndReturn: hold },
      $transaction: jest.fn((updates: Array<Promise<unknown>>) => Promise.all(updates)),
    };
    const trigger = new ChannexAriSyncTrigger();
    const sync = jest.spyOn(trigger, "triggerAvailabilitySync");
    await new DirectBookingPaymentTimeoutService(prisma as never, trigger).expireUnpaidBookings();

    expect(reservation).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: ReservationStatus.PAYMENT_PENDING, paymentExpiresAt: { lte: now } },
      }),
    );
    expect(hold).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: "PENDING", expiresAt: { lte: now } },
      }),
    );
    expect(sync).toHaveBeenCalledTimes(1);
    expect(sync).toHaveBeenCalledWith(hotelId, "2026-12-24", "2026-12-25");
  });
});
