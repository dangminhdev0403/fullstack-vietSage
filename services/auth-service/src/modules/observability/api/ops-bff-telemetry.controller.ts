import { Body, Controller, Headers, HttpStatus, Post, Req, Res } from "@nestjs/common";
import { createHash, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { z } from "zod";
import { SkipAuthorization } from "../../../shared/decorators/skip-authorization.decorator";
import { OpsTelemetryService } from "../application/ops-telemetry.service";

import { nginxIngressSchema } from "../domain/schemas/nginx-ingress.schema";

const BFF_ROUTES_BY_OPERATION = new Map([
  ["create_and_check_in_stay", ["/api/hotel-ops/hotels/:id/stays"]],
  ["guest_service_request", ["/api/guest/requests"]],
  ["hotel_request_summary", ["/api/hotel-ops/hotels/:id/requests"]],
  ["revenue_book", ["/api/hotel-ops/hotels/:id/reports/revenue-book"]],
  [
    "upload_booking_media",
    [
      "/api/owner/hotels/:id/channel-manager/direct-booking/media",
      "/api/admin/hotels/:id/channel-manager/direct-booking/media",
    ],
  ],
]);

const requestMetadata = {
  requestId: z.string().regex(/^[A-Za-z0-9._:-]{8,128}$/),
  operation: z.string().max(80),
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "UNKNOWN"]),
  routeTemplate: z.string().max(100),
};

const bffIncidentSchema = z
  .discriminatedUnion("origin", [
    z.strictObject({
      ...requestMetadata,
      origin: z.literal("bff_validation"),
      status: z.literal(400),
      errorCode: z.literal("BFF_SCHEMA_UNRECOGNIZED_KEYS"),
    }),
    z.strictObject({
      ...requestMetadata,
      origin: z.literal("bff_unhandled"),
      status: z.literal(500),
      errorCode: z.enum(["INTERNAL_SERVER_ERROR", "HTTP_500"]),
    }),
  ])
  .refine(
    ({ operation, routeTemplate }) =>
      BFF_ROUTES_BY_OPERATION.get(operation)?.includes(routeTemplate) === true,
  );

type IntakeRequest = Request & { __opsTelemetryRecorded?: boolean };

function tokenDigest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

@Controller("internal/ops/telemetry")
export class OpsBffTelemetryController {
  private readonly expectedToken: Buffer | null;

  constructor(private readonly telemetry: OpsTelemetryService) {
    const token = process.env.OPS_TELEMETRY_INGEST_TOKEN?.trim();
    this.expectedToken = token ? tokenDigest(token) : null;
  }

  @Post("bff")
  @SkipAuthorization()
  ingest(
    @Headers("x-ops-telemetry-token") token: string | undefined,
    @Body() body: unknown,
    @Req() request: IntakeRequest,
    @Res() response: Response,
  ): void {
    // The intake's own status must not generate another telemetry event.
    request.__opsTelemetryRecorded = true;

    const denied = this.checkToken(token);
    if (denied) {
      response.status(denied).end();
      return;
    }

    const result = bffIncidentSchema.safeParse(body);
    if (!result.success) {
      response.status(HttpStatus.BAD_REQUEST).end();
      return;
    }

    const { requestId, origin, operation, method, routeTemplate, status } = result.data;
    const isBffSchemaDefect = origin === "bff_validation";

    this.telemetry.recordHttpOutcomeNonBlocking({
      requestId,
      method,
      url: routeTemplate,
      action: operation,
      statusCode: status,
      isBffSchemaDefect,
      errorCode: isBffSchemaDefect ? "BFF_SCHEMA_UNRECOGNIZED_KEYS" : "INTERNAL_SERVER_ERROR",
    });
    response.status(HttpStatus.ACCEPTED).end();
  }

  @Post("nginx")
  @SkipAuthorization()
  async ingestNginx(
    @Headers("x-ops-telemetry-token") token: string | undefined,
    @Body() body: unknown,
    @Req() request: IntakeRequest,
    @Res() response: Response,
  ): Promise<void> {
    request.__opsTelemetryRecorded = true;
    const denied = this.checkToken(token);
    if (denied) {
      response.status(denied).end();
      return;
    }

    const result = nginxIngressSchema.safeParse(body);
    if (!result.success) {
      response.status(HttpStatus.BAD_REQUEST).end();
      return;
    }

    try {
      await this.telemetry.recordNginxIngress(result.data);
      response.status(HttpStatus.NO_CONTENT).end();
    } catch {
      // The collector retries. Keep the input and credentials out of error diagnostics.
      response.status(HttpStatus.SERVICE_UNAVAILABLE).end();
    }
  }

  private checkToken(token?: string): HttpStatus | undefined {
    if (!this.expectedToken) return HttpStatus.NOT_FOUND;
    if (
      typeof token !== "string" ||
      !token ||
      token.length > 256 ||
      !timingSafeEqual(this.expectedToken, tokenDigest(token))
    ) {
      return HttpStatus.UNAUTHORIZED;
    }
    return undefined;
  }
}
