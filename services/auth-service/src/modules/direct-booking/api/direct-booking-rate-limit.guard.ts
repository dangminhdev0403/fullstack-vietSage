import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { loadAppConfig } from "../../../common/config/env.config";
import { resolveCanonicalPhoneForStorage } from "../application/direct-booking-config.helper";

export const DIRECT_BOOKING_RATE_LIMIT_KEY = "direct_booking_rate_limit";

export interface DirectBookingRateLimitOptions {
  key: string;
  limit: number;
  ttlSeconds: number;
}

export const PUBLIC_RESERVATION_RATE_LIMIT: DirectBookingRateLimitOptions = {
  key: "public-create-reservation",
  limit: 60,
  ttlSeconds: 900,
};

const RESERVATION_CONTACT_RATE_LIMIT: DirectBookingRateLimitOptions = {
  key: "reservation-contact",
  limit: 4,
  ttlSeconds: 900,
};

export const DirectBookingRateLimit = (options: DirectBookingRateLimitOptions) =>
  SetMetadata(DIRECT_BOOKING_RATE_LIMIT_KEY, options);

interface RateLimitBucket {
  count: number;
  resetAt: number;
  reservationKeys?: Set<string>;
}

@Injectable()
export class DirectBookingRateLimitGuard implements CanActivate {
  private static readonly MAX_BUCKETS = 10_000;
  private static readonly CLEANUP_BATCH_SIZE = 100;
  private readonly buckets = new Map<string, RateLimitBucket>();
  private readonly appConfig = loadAppConfig();

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const options = this.reflector.get<DirectBookingRateLimitOptions | undefined>(
      DIRECT_BOOKING_RATE_LIMIT_KEY,
      context.getHandler(),
    );
    if (!options) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const bucketKey = `${options.key}:${this.resolveClientId(request)}`;
    this.consume(bucketKey, options);
    return true;
  }

  assertReservationContactLimit(
    request: Request,
    booking: { slug: string; guestPhone: string },
    idempotencyKey?: string,
  ): void {
    const client = this.resolveClientId(request);
    const phone = resolveCanonicalPhoneForStorage(booking.guestPhone);
    const options = RESERVATION_CONTACT_RATE_LIMIT;
    const replayKey = idempotencyKey?.trim();
    this.consume(
      `${options.key}:${client}:${booking.slug}:${phone}`,
      options,
      replayKey && replayKey.length <= 120 ? replayKey : undefined,
    );
  }

  private consume(
    bucketKey: string,
    options: DirectBookingRateLimitOptions,
    reservationKey?: string,
  ): void {
    const now = Date.now();
    this.removeExpiredBuckets(now);
    let bucket = this.buckets.get(bucketKey);
    if (!bucket || bucket.resetAt <= now) {
      this.buckets.delete(bucketKey);
      this.ensureBucketCapacity();
      bucket = {
        count: 0,
        resetAt: now + options.ttlSeconds * 1000,
      };
      this.buckets.set(bucketKey, bucket);
    }

    if (reservationKey && bucket.reservationKeys?.has(reservationKey)) return;

    if (bucket.count >= options.limit) {
      throw new HttpException(
        {
          message: "Quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.",
          retryAfterSeconds: Math.ceil((bucket.resetAt - now) / 1000),
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    bucket.count += 1;
    if (reservationKey) {
      bucket.reservationKeys ??= new Set();
      bucket.reservationKeys.add(reservationKey);
    }
  }

  private resolveClientId(request: Request): string {
    const peerAddress = request.ip ?? request.socket?.remoteAddress ?? "unknown";
    const forwardedFor = request.headers["x-forwarded-for"];
    const trustedProxies = new Set(
      this.appConfig.trustedProxies.map((address) => this.normalizeIp(address)),
    );
    if (trustedProxies.has(this.normalizeIp(peerAddress))) {
      const chain = (Array.isArray(forwardedFor) ? forwardedFor.join(",") : forwardedFor)
        ?.split(",")
        .map((address) => address.trim())
        .filter(Boolean);
      if (chain) {
        for (let index = chain.length - 1; index >= 0; index -= 1) {
          const address = chain[index];
          if (address && !trustedProxies.has(this.normalizeIp(address))) {
            return this.normalizeIp(address);
          }
        }
      }
    }
    return this.normalizeIp(peerAddress);
  }

  private removeExpiredBuckets(now: number): void {
    const limit = Math.min(this.buckets.size, DirectBookingRateLimitGuard.CLEANUP_BATCH_SIZE);
    let checked = 0;
    for (const [key, bucket] of this.buckets.entries()) {
      if (++checked > limit) {
        break;
      }
      this.buckets.delete(key);
      if (bucket.resetAt <= now) {
        continue;
      }
      this.buckets.set(key, bucket);
    }
  }

  private ensureBucketCapacity(): void {
    while (this.buckets.size >= DirectBookingRateLimitGuard.MAX_BUCKETS) {
      const oldestKey = this.buckets.keys().next().value;
      if (!oldestKey) {
        break;
      }
      this.buckets.delete(oldestKey);
    }
  }

  private normalizeIp(address: string): string {
    return address.startsWith("::ffff:") ? address.slice(7) : address;
  }
}
