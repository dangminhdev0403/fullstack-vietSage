import { Body, Controller, Get, Patch, Post, Query, Req } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { parseWithZod } from "../../../common/validation/parse-with-zod";
import { RequirePermission } from "../../../shared/decorators/require-permission.decorator";
import { RequireActiveRole } from "../../../shared/decorators/require-active-role.decorator";
import type { RequestWithRequiredUser } from "../../../shared/security/request-with-authenticated-user";
import { DirectBookingAdminService } from "../application/direct-booking-admin.service";
import { collectionPolicySchema, depositSettlementSchema, depositsQuerySchema } from "../domain/schemas/direct-booking-admin.schema";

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
}
