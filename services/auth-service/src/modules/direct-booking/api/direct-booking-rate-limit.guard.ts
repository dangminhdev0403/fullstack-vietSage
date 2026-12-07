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

export const DIRECT_BOOKING_RATE_LIMIT_KEY = "direct_booking_rate_limit";

export interface DirectBookingRateLimitOptions {
  key: string;
  limit: number;
  ttlSeconds: number;
}

export const DirectBookingRateLimit = (options: DirectBookingRateLimitOptions) =>
  SetMetadata(DIRECT_BOOKING_RATE_LIMIT_KEY, options);

interface RateLimitBucket {
  count: number;
  resetAt: number;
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
    const now = Date.now();
    this.removeExpiredBuckets(now);

    const bucketKey = `${options.key}:${this.resolveClientId(request)}`;
    const existing = this.buckets.get(bucketKey);

    if (!existing || existing.resetAt <= now) {
      if (existing) {
        this.buckets.delete(bucketKey);
      }
      this.ensureBucketCapacity();
      this.buckets.set(bucketKey, {
        count: 1,
        resetAt: now + options.ttlSeconds * 1000,
      });
      return true;
    }

    if (existing.count >= options.limit) {
      throw new HttpException(
        "Quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    existing.count += 1;
    return true;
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
            return address;
          }
        }
      }
    }
    return peerAddress;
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
