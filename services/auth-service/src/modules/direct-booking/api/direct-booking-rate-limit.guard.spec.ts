import { ExecutionContext, HttpException, HttpStatus } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import {
  DirectBookingRateLimitGuard,
  PUBLIC_RESERVATION_RATE_LIMIT,
} from "./direct-booking-rate-limit.guard";

function expectRateLimit(action: () => unknown): HttpException {
  try {
    action();
  } catch (error) {
    if (!(error instanceof HttpException)) throw error;
    expect(error.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    return error;
  }
  throw new Error("Expected the booking rate limiter to reject the request");
}

describe("DirectBookingRateLimitGuard for reservation creation", () => {
  const request = { ip: "192.0.2.20", headers: {} } as Request;
  const booking = { slug: "test-hotel", guestPhone: "0900000100" };
  const context = {
    getHandler: () => undefined,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  let guard: DirectBookingRateLimitGuard;

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date("2026-12-23T10:00:00Z"));
    const reflector = new Reflector();
    jest.spyOn(reflector, "get").mockReturnValue(PUBLIC_RESERVATION_RATE_LIMIT);
    guard = new DirectBookingRateLimitGuard(reflector);
  });

  afterEach(() => jest.useRealTimers());

  it("accepts more than ten distinct guests on the same network and hotel", () => {
    for (let index = 0; index < 15; index += 1) {
      expect(guard.canActivate(context)).toBe(true);
      guard.assertReservationContactLimit(request, {
        ...booking,
        guestPhone: `09000001${String(index).padStart(2, "0")}`,
      });
    }
  });

  it("limits repeated new attempts for one contact and preserves other guests and hotels", () => {
    for (let index = 0; index < 4; index += 1) {
      guard.assertReservationContactLimit(request, booking, `attempt-${index}`);
    }

    const limited = expectRateLimit(() =>
      guard.assertReservationContactLimit(request, {
        ...booking,
        guestPhone: "+84 900 000 100",
      }),
    );
    expect(limited.getResponse()).toMatchObject({ retryAfterSeconds: 900 });

    guard.assertReservationContactLimit(request, { ...booking, guestPhone: "0900000101" });
    guard.assertReservationContactLimit(request, { ...booking, slug: "another-hotel" });
    const otherNetwork = { ip: "192.0.2.21", headers: {} } as Request;
    guard.assertReservationContactLimit(otherNetwork, booking);
  });

  it("preserves an exact request retry after the contact reaches its limit", () => {
    for (let index = 0; index < 4; index += 1) {
      guard.assertReservationContactLimit(request, booking, `attempt-${index}`);
    }

    guard.assertReservationContactLimit(request, booking, "attempt-0");
    expectRateLimit(() => guard.assertReservationContactLimit(request, booking, "new-attempt"));

    jest.advanceTimersByTime(PUBLIC_RESERVATION_RATE_LIMIT.ttlSeconds * 1000);
    guard.assertReservationContactLimit(request, booking, "new-attempt");
  });

  it("keeps an independent network limit for all requests, including retries", () => {
    for (let index = 0; index < PUBLIC_RESERVATION_RATE_LIMIT.limit; index += 1) {
      expect(guard.canActivate(context)).toBe(true);
      guard.assertReservationContactLimit(request, booking, "same-reservation");
    }
    expectRateLimit(() => guard.canActivate(context));
  });
});
