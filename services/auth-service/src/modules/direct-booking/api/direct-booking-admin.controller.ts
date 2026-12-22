import { Body, Controller, Get, Param, Patch, Post, Put, Query, Req } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { parseWithZod } from "../../../common/validation/parse-with-zod";
import { RequirePermission } from "../../../shared/decorators/require-permission.decorator";
import { RequireActiveRole } from "../../../shared/decorators/require-active-role.decorator";
import type { RequestWithRequiredUser } from "../../../shared/security/request-with-authenticated-user";
import { DirectBookingAdminService } from "../application/direct-booking-admin.service";
import {
  adminCancelPayoutBatchSchema,
  adminDirectPayHotelSchema,
  adminHotelIdParamSchema,
  adminPayPayoutBatchSchema,
  adminPayoutBatchIdParamSchema,
  adminUpdateHotelPayoutAccountSchema,
  collectionPolicySchema,
  depositSettlementSchema,
  depositsQuerySchema,
} from "../domain/schemas/direct-booking-admin.schema";

@ApiTags("booking-deposits")
@ApiBearerAuth()
@RequireActiveRole("SUPER_ADMIN")
@RequirePermission("platform.billing.manage")
@Controller("platform-billing/booking-deposits")
export class DirectBookingAdminController {
  constructor(private readonly service: DirectBookingAdminService) {}

  @Get()
  async list(@Req() req: RequestWithRequiredUser, @Query() query: unknown) {
    return this.service.list(req.user, parseWithZod(depositsQuerySchema, query));
  }

  @Patch("policy")
  async configure(@Req() req: RequestWithRequiredUser, @Body() body: unknown) {
    return this.service.configure(req.user, parseWithZod(collectionPolicySchema, body));
  }

  @Post("settlements")
  async settle(@Req() req: RequestWithRequiredUser, @Body() body: unknown) {
    return this.service.settle(req.user, parseWithZod(depositSettlementSchema, body));
  }

  @Put("hotels/:hotelId/payout-account")
  async updateHotelPayoutAccount(
    @Req() req: RequestWithRequiredUser,
    @Param("hotelId") hotelIdParam: unknown,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(adminHotelIdParamSchema, hotelIdParam);
    return this.service.updateHotelPayoutAccount(
      req.user,
      hotelId,
      parseWithZod(adminUpdateHotelPayoutAccountSchema, body),
    );
  }

  @Get("payout-batches/:batchId")
  async getPayoutBatchDetail(
    @Req() req: RequestWithRequiredUser,
    @Param("batchId") batchIdParam: unknown,
  ) {
    const batchId = parseWithZod(adminPayoutBatchIdParamSchema, batchIdParam);
    return this.service.getPayoutBatchDetail(req.user, batchId);
  }

  @Post("payout-batches/direct-pay")
  async directPayHotel(@Req() req: RequestWithRequiredUser, @Body() body: unknown) {
    return this.service.directPayHotel(req.user, parseWithZod(adminDirectPayHotelSchema, body));
  }

  @Post("payout-batches/:batchId/pay")
  async payPayoutBatch(
    @Req() req: RequestWithRequiredUser,
    @Param("batchId") batchIdParam: unknown,
    @Body() body: unknown,
  ) {
    const batchId = parseWithZod(adminPayoutBatchIdParamSchema, batchIdParam);
    return this.service.payPayoutBatch(
      req.user,
      batchId,
      parseWithZod(adminPayPayoutBatchSchema, body),
    );
  }

  @Post("payout-batches/:batchId/cancel")
  async cancelPayoutBatch(
    @Req() req: RequestWithRequiredUser,
    @Param("batchId") batchIdParam: unknown,
    @Body() body: unknown,
  ) {
    const batchId = parseWithZod(adminPayoutBatchIdParamSchema, batchIdParam);
    return this.service.cancelPayoutBatch(
      req.user,
      batchId,
      parseWithZod(adminCancelPayoutBatchSchema, body),
    );
  }
}
