import { createHmac, timingSafeEqual } from "node:crypto";
import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import { ApiHeader, ApiOkResponse, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { parseWithZod } from "../../../common/validation/parse-with-zod";
import { sepayEnvironment } from "../../direct-booking/direct-booking-public";
import { SePayPaymentReconciliationService } from "../application/sepay-payment-reconciliation.service";
import { sepayWebhookPayloadSchema } from "../domain/schemas/sepay-webhook.schema";

@ApiTags("sepay-webhooks")
@Controller("webhooks/sepay")
export class SePayWebhookController {
  constructor(private readonly reconciliation: SePayPaymentReconciliationService) {}

  @Post()
  @ApiHeader({ name: "X-SePay-Signature", required: true })
  @ApiHeader({ name: "X-SePay-Timestamp", required: true })
  @ApiOkResponse({ schema: { type: "object", properties: { success: { type: "boolean" } } } })
  @HttpCode(HttpStatus.OK)
  async receive(
    @Req() request: Request & { rawBody?: Buffer },
    @Headers("x-sepay-signature") signature: string | undefined,
    @Headers("x-sepay-timestamp") timestamp: string | undefined,
    @Body() body: unknown,
    @Res() response: Response,
  ) {
    const secret = process.env.SEPAY_WEBHOOK_SECRET?.trim();
    const { rawBody } = request;
    if (
      !sepayEnvironment() ||
      !secret ||
      !rawBody?.length ||
      !request.is("application/json") ||
      !signature ||
      !/^sha256=[0-9a-f]{64}$/.test(signature) ||
      !timestamp ||
      !/^\d{10}$/.test(timestamp) ||
      Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > 300
    )
      throw new UnauthorizedException("Webhook chưa được xác thực");

    const expected = createHmac("sha256", secret)
      .update(timestamp + ".")
      .update(rawBody)
      .digest();
    if (!timingSafeEqual(expected, Buffer.from(signature.slice(7), "hex"))) {
      throw new UnauthorizedException("Chữ ký webhook không hợp lệ");
    }

    const payload = parseWithZod(sepayWebhookPayloadSchema, body);
    const success = await this.reconciliation.reconcile(payload);
    // SePay requires the verdict at the top level, outside the app response envelope.
    response.status(HttpStatus.OK).json({ success });
  }
}
