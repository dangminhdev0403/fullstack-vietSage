import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { parseWithZod } from "../../../common/validation/parse-with-zod";
import { SuccessMessage } from "../../../shared/decorators/success-message.decorator";
import { DirectBookingPublicService } from "../application/direct-booking-public.service";
import {
  bookingCodeParamSchema,
  publicCancelBodySchema,
  publicCreateReservationBodySchema,
  publicHotelDetailQuerySchema,
  publicHotelSlugParamSchema,
  publicHotelsQuerySchema,
  publicLookupBodySchema,
  publicMediaHeroParamsSchema,
  publicMediaRoomTypeParamsSchema,
  publicQuoteBodySchema,
} from "../domain/schemas/direct-booking.schema";
import {
  DirectBookingRateLimit,
  DirectBookingRateLimitGuard,
  PUBLIC_RESERVATION_RATE_LIMIT,
} from "./direct-booking-rate-limit.guard";

@ApiTags("public-booking")
@Controller("api/v1/public/booking")
@UseGuards(DirectBookingRateLimitGuard)
export class PublicBookingController {
  constructor(
    private readonly publicService: DirectBookingPublicService,
    private readonly rateLimit: DirectBookingRateLimitGuard,
  ) {}

  @Get("hotels")
  @DirectBookingRateLimit({ key: "public-hotels", limit: 60, ttlSeconds: 60 })
  @SuccessMessage("Lấy danh sách khách sạn thành công")
  async listHotels(@Query() query: unknown) {
    const parsed = parseWithZod(publicHotelsQuerySchema, query);
    return this.publicService.listHotels(parsed);
  }

  @Get("hotels/:slug")
  @DirectBookingRateLimit({ key: "public-hotel-detail", limit: 60, ttlSeconds: 60 })
  @SuccessMessage("Lấy thông tin khách sạn thành công")
  async getHotelBySlug(@Param("slug") slugParam: unknown, @Query() query: unknown) {
    const slug = parseWithZod(publicHotelSlugParamSchema, slugParam);
    const parsedQuery = parseWithZod(publicHotelDetailQuerySchema, query);
    return this.publicService.getHotelBySlug(slug, parsedQuery);
  }

  @Get("media/hotels/:hotelId/hero/:filename")
  @DirectBookingRateLimit({ key: "public-media", limit: 300, ttlSeconds: 60 })
  async getHeroMedia(
    @Param("hotelId") hotelId: unknown,
    @Param("filename") filename: unknown,
    @Res() res: Response,
  ) {
    const parsed = parseWithZod(publicMediaHeroParamsSchema, { hotelId, filename });
    const media = await this.publicService.readPublicMedia(
      `hotels/${parsed.hotelId}/hero/${parsed.filename}`,
    );
    res.setHeader("Content-Type", media.mimeType);
    res.setHeader("Content-Length", String(media.sizeBytes));
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(media.buffer);
  }

  @Get("media/hotels/:hotelId/room-types/:roomTypeId/:filename")
  @DirectBookingRateLimit({ key: "public-media", limit: 300, ttlSeconds: 60 })
  async getRoomTypeMedia(
    @Param("hotelId") hotelId: unknown,
    @Param("roomTypeId") roomTypeId: unknown,
    @Param("filename") filename: unknown,
    @Res() res: Response,
  ) {
    const parsed = parseWithZod(publicMediaRoomTypeParamsSchema, {
      hotelId,
      roomTypeId,
      filename,
    });
    const media = await this.publicService.readPublicMedia(
      `hotels/${parsed.hotelId}/room-types/${parsed.roomTypeId}/${parsed.filename}`,
    );
    res.setHeader("Content-Type", media.mimeType);
    res.setHeader("Content-Length", String(media.sizeBytes));
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(media.buffer);
  }

  @Post("quote")
  @HttpCode(HttpStatus.OK)
  @DirectBookingRateLimit({ key: "public-quote", limit: 60, ttlSeconds: 60 })
  @SuccessMessage("Báo giá đặt phòng thành công")
  async quote(@Body() body: unknown) {
    const parsed = parseWithZod(publicQuoteBodySchema, body);
    return this.publicService.quote(parsed);
  }

  @Post("reservations")
  @DirectBookingRateLimit(PUBLIC_RESERVATION_RATE_LIMIT)
  @SuccessMessage("Đã tiếp nhận yêu cầu đặt phòng")
  async createReservation(
    @Body() body: unknown,
    @Headers("idempotency-key") idempotencyKeyHeader: string | undefined,
    @Headers("x-idempotency-key") xIdempotencyKeyHeader: string | undefined,
    @Req() request: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const parsed = parseWithZod(publicCreateReservationBodySchema, body);
    const idempotencyKey = idempotencyKeyHeader ?? xIdempotencyKeyHeader;
    this.rateLimit.assertReservationContactLimit(
      request,
      parsed,
      idempotencyKey?.trim() || parsed.idempotencyKey,
    );
    const result = await this.publicService.createReservation(parsed, idempotencyKey);
    res.status(result.isIdempotentReplay ? HttpStatus.OK : HttpStatus.CREATED);
    return result.data;
  }

  @Post("lookup")
  @HttpCode(HttpStatus.OK)
  @DirectBookingRateLimit({ key: "public-lookup", limit: 90, ttlSeconds: 60 })
  @SuccessMessage("Tra cứu đặt phòng thành công")
  async lookup(
    @Body() body: unknown,
    @Headers("x-lookup-token") lookupTokenHeader: string | undefined,
  ) {
    const parsed = parseWithZod(publicLookupBodySchema, body);
    return this.publicService.lookup(parsed, lookupTokenHeader);
  }

  @Post(":code/cancel")
  @HttpCode(HttpStatus.OK)
  @DirectBookingRateLimit({ key: "public-cancel", limit: 10, ttlSeconds: 900 })
  @SuccessMessage("Hủy đặt phòng thành công")
  async cancelByCode(
    @Param("code") codeParam: unknown,
    @Body() body: unknown,
    @Headers("x-lookup-token") lookupTokenHeader: string | undefined,
  ) {
    const code = parseWithZod(bookingCodeParamSchema, codeParam);
    const parsed = parseWithZod(publicCancelBodySchema, body ?? {});
    return this.publicService.cancelByCode(code, parsed, lookupTokenHeader);
  }
}
